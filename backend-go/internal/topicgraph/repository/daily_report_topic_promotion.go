package repository

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"syntopica-backend/internal/platform/logging"
)

// auto 候选转正时的首义口径统一（topic-lane-subject-evidence task 4.3 / design
// D10）。
//
// auto 候选的首义原本是「生成该候选的那一条 section 原向量」（auto_new 建话题时
// 写入）；manual 话题的首义是「选中 section 集的均值」。两者在 α 混合里含义完全
// 不同，所以候选被用户转正时，首义按 manual 同口径重定一次：
//
//	首义 ← mean(转正时归属本话题、向量可用的全部 section)
//
// 并追加一行 topic_anchor_overrides 留痕（source=promotion_members，记实际参与
// 聚合的节点，operator=system）。只在**用户显式转正**这一刻做——质心刷新轮等
// 自动流程仍然只写 centroid 列（红线「算法 SHALL NOT 改写首义列」）。
//
// 不可考：转正时没有任何向量可用的成员段落（成员已被保留期回收 / 全部解除归属），
// 无法确定选中集 → 保留原首义、追加一行 source=promotion_untraceable 留痕作为
// 标记。SHALL NOT 用窗口均值回填、SHALL NOT 臆造选中集、SHALL NOT 批量重写存量
// 话题的首义（历史 auto 话题不回填）。
//
// 已有人工首义留痕（source=selected_sections）的话题首义已是用户定义，转正不改。

// Write-side trail sources for the promotion re-derivation (topic_anchor_overrides.source).
const (
	// TopicAnchorSourcePromotionMembers — 首义 = 转正时成员集均值，节点集见 input_summary。
	TopicAnchorSourcePromotionMembers = "promotion_members"
	// TopicAnchorSourcePromotionUntraceable — 选中集不可考，首义保留原值（old == new）。
	TopicAnchorSourcePromotionUntraceable = "promotion_untraceable"
)

// AnchorOperatorSystem is the operator recorded for the promotion-time
// re-derivation (triggered by the user's promotion, written by the system).
const AnchorOperatorSystem = "system"

// promotionAnchor is the member set and mean a promotion re-derives from.
type promotionAnchor struct {
	sectionIDs []uint
	mean       []float64
	skipped    int
}

// TopicPromotionAnchorOutcome records what the promotion did with the 首义.
type TopicPromotionAnchorOutcome struct {
	// Applied is true when the 首义 was re-derived from the member set.
	Applied bool
	// Untraceable is true when no usable member existed and the original anchor
	// was kept and marked.
	Untraceable bool
	// Skipped is true when nothing was done (manual anchor already defines it).
	Skipped    bool
	SectionIDs []uint
}

// loadPromotionAnchor reads every section currently owned by the topic (all of
// them — the candidate's whole collected material is what the user confirms
// when promoting) and aggregates the usable embeddings. Sections with no
// parseable vector, and those whose dimension differs from the first usable
// vector, do not participate (same rule as manual lane creation); only the
// participating ids reach the trail.
func (r *TopicGraphRepository) loadPromotionAnchor(topicID uint) (promotionAnchor, error) {
	var rows []struct {
		ID        uint
		Embedding string
	}
	if err := r.db.Raw(`
		SELECT s.id, s.embedding
		FROM daily_report_sections s
		JOIN board_daily_reports rpt ON rpt.id = s.report_id
		WHERE s.persistent_topic_id = ?
		ORDER BY rpt.period_date ASC, s.id ASC`, topicID).Scan(&rows).Error; err != nil {
		return promotionAnchor{}, fmt.Errorf("load promotion members for topic %d: %w", topicID, err)
	}
	out := promotionAnchor{sectionIDs: make([]uint, 0, len(rows))}
	vectors := make([][]float64, 0, len(rows))
	ids := make([]uint, 0, len(rows))
	for _, row := range rows {
		vec, err := repoParsePgVector(row.Embedding)
		if err != nil || len(vec) == 0 {
			out.skipped++
			continue
		}
		vectors = append(vectors, vec)
		ids = append(ids, row.ID)
	}
	if len(vectors) == 0 {
		return out, nil
	}
	dim := len(vectors[0])
	for i, vec := range vectors {
		if len(vec) != dim {
			out.skipped++
			continue
		}
		out.sectionIDs = append(out.sectionIDs, ids[i])
	}
	mean, _ := aggregateEmbeddings(vectors)
	out.mean = mean
	return out, nil
}

// hasManualAnchor reports whether a user-defined 首义 (selected_sections trail)
// exists for the topic — then the promotion must not touch the anchor.
func (r *TopicGraphRepository) hasManualAnchor(tx *gorm.DB, topicID uint) (bool, error) {
	var count int64
	if err := tx.Model(&TopicAnchorOverride{}).
		Where("topic_id = ? AND source = ?", topicID, TopicAnchorSourceSelectedSections).
		Count(&count).Error; err != nil {
		return false, fmt.Errorf("count manual anchor overrides for topic %d: %w", topicID, err)
	}
	return count > 0, nil
}

// rederiveAutoAnchorOnPromotion runs inside the promotion transaction with the
// topic row locked. auto candidates get their 首义 re-derived (or marked
// untraceable); every other topic is left alone. The centroid itself is not
// touched here — the flag routes it to the post-commit refresh.
func (r *TopicGraphRepository) rederiveAutoAnchorOnPromotion(tx *gorm.DB, topic *BoardPersistentTopic) (TopicPromotionAnchorOutcome, error) {
	if topic.Source != TopicSourceAuto {
		return TopicPromotionAnchorOutcome{Skipped: true}, nil
	}
	manual, err := r.hasManualAnchor(tx, topic.ID)
	if err != nil {
		return TopicPromotionAnchorOutcome{}, err
	}
	if manual {
		return TopicPromotionAnchorOutcome{Skipped: true}, nil
	}
	anchor, err := r.loadPromotionAnchor(topic.ID)
	if err != nil {
		return TopicPromotionAnchorOutcome{}, err
	}
	old := strings.TrimSpace(topic.Embedding)
	override := TopicAnchorOverride{
		TopicID:  topic.ID,
		Source:   TopicAnchorSourcePromotionUntraceable,
		Operator: AnchorOperatorSystem,
	}
	var oldPtr *string
	if old != "" {
		oldPtr = &old
	}
	if len(anchor.mean) == 0 {
		// 不可考：没有可用的成员向量，选中集无法确定。保留原首义，留痕作标记。
		override.NewEmbedding = topic.Embedding
		override.OldEmbedding = oldPtr
		override.InputSummary = "[]"
		if err := tx.Create(&override).Error; err != nil {
			return TopicPromotionAnchorOutcome{}, fmt.Errorf("append promotion trail for topic %d: %w", topic.ID, err)
		}
		logging.Warnf("persistent-topic: topic %d promoted but its auto anchor is untraceable (no usable member section); original anchor kept and marked", topic.ID)
		return TopicPromotionAnchorOutcome{Untraceable: true}, nil
	}
	newEmbedding := FloatsToPgVector(anchor.mean)
	if err := tx.Model(&BoardPersistentTopic{}).Where("id = ?", topic.ID).
		Update("embedding", newEmbedding).Error; err != nil {
		return TopicPromotionAnchorOutcome{}, fmt.Errorf("re-derive topic %d anchor on promotion: %w", topic.ID, err)
	}
	topic.Embedding = newEmbedding
	override.Source = TopicAnchorSourcePromotionMembers
	override.NewEmbedding = newEmbedding
	override.OldEmbedding = oldPtr
	override.InputSummary = anchorInputSummary(anchor.sectionIDs)
	if err := tx.Create(&override).Error; err != nil {
		return TopicPromotionAnchorOutcome{}, fmt.Errorf("append promotion trail for topic %d: %w", topic.ID, err)
	}
	logging.Infof("persistent-topic: topic %d promoted; auto anchor re-derived from %d member section(s) (%d skipped)", topic.ID, len(anchor.sectionIDs), anchor.skipped)
	return TopicPromotionAnchorOutcome{Applied: true, SectionIDs: anchor.sectionIDs}, nil
}

// promoteCandidateTopic performs a candidate → active transition in ONE
// transaction: status (and an optional rename), the auto anchor re-derivation
// (task 4.3) and the centroid recompute flag, plus the trail row. The centroid
// is refreshed right after the commit (same pattern as the manual 首义
// rewrite). Hit counters are not touched — the status machine stays
// planLifecycle-free here (red line).
func (r *TopicGraphRepository) promoteCandidateTopic(topicID uint, threshold int, label *string) (*BoardPersistentTopic, error) {
	var promoted BoardPersistentTopic
	err := r.db.Transaction(func(tx *gorm.DB) error {
		var topic BoardPersistentTopic
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&topic, topicID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTopicNotFound
			}
			return fmt.Errorf("load topic %d for promotion: %w", topicID, err)
		}
		if topic.Status != TopicStatusCandidate {
			return fmt.Errorf("话题需累计命中至少 %d 次后才能人工确认（当前 %d 次）", threshold, topic.HitCount)
		}
		if _, err := r.rederiveAutoAnchorOnPromotion(tx, &topic); err != nil {
			return err
		}
		updates := map[string]interface{}{
			"status":                     TopicStatusActive,
			"centroid_pending_recompute": true,
			"updated_at":                 time.Now(),
		}
		if label != nil {
			if trimmed := strings.TrimSpace(*label); trimmed != "" {
				updates["label"] = trimmed
				topic.Label = trimmed
			}
		}
		if err := tx.Model(&BoardPersistentTopic{}).Where("id = ?", topicID).Updates(updates).Error; err != nil {
			return fmt.Errorf("promote topic %d: %w", topicID, err)
		}
		topic.Status = TopicStatusActive
		topic.CentroidPendingRecompute = true
		promoted = topic
		return nil
	})
	if err != nil {
		return nil, err
	}
	// 首义可能已改，质心必须立刻重算，否则下一次 lane 判定仍用旧质心。
	r.refreshCentroidsAfterCommit(promoted.SemanticBoardID, topicID)
	var reloaded BoardPersistentTopic
	if err := r.db.First(&reloaded, topicID).Error; err != nil {
		return nil, fmt.Errorf("reload topic %d after promotion: %w", topicID, err)
	}
	return &reloaded, nil
}
