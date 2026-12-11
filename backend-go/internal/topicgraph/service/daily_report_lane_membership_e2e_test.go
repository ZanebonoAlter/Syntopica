package service

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
	"syntopica-backend/internal/topicgraph/repository"
)

// ── 归属链路集成测试（topic-lane-subject-evidence tasks 5.1 / 5.3 共用基建） ──
//
// 链路取生产写路径的真实一段：ClusterTagsLane（LLM 打桩）→ orchestrator 的段落
// 盖章 → prepareLaneFallbacks → SaveReport（事务内 assignAndUpdateTopics）→
// GetReportByID。段落向量 / 标签 / 约束由夹具给定，只有 LLM 与 embedding 调用被替身。

// laneE2EEmbeddingModel is the model every fixture vector belongs to: no vendor
// switch inside one report, so the cross-vector-space exclusion never fires
// unless a test says so.
const laneE2EEmbeddingModel = "current-model"

// laneE2E wires one board + report day to the real write path and captures the
// structured logs the landing code emits (daily_report_lane_fallback /
// daily_report_lane_no_landing).
type laneE2E struct {
	db      *gorm.DB
	repo    *repository.TopicGraphRepository
	boardID uint
	day     time.Time
	logs    *bytes.Buffer
}

func newLaneE2E(t *testing.T) *laneE2E {
	t.Helper()
	db := testutil.SetupTestDB(t)
	repo := repository.NewTopicGraphRepository(db)
	previous := repository.Repo
	repository.Repo = repo
	t.Cleanup(func() { repository.Repo = previous })
	var logs bytes.Buffer
	original := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(original) })
	return &laneE2E{
		db:      db,
		repo:    repo,
		boardID: seedBoard(t, db),
		day:     repository.NormalizeReportDate(time.Now()),
		logs:    &logs,
	}
}

func (h *laneE2E) createTopic(t *testing.T, topic repository.BoardPersistentTopic) repository.BoardPersistentTopic {
	t.Helper()
	topic.SemanticBoardID = h.boardID
	topic.FirstSeenDate = h.day
	topic.LastSeenDate = h.day
	require.NoError(t, h.repo.CreateTopic(nil, &topic))
	return topic
}

// seedArticle writes one article. Each label becomes a live event tag mounted
// on it with a semantic embedding in the given space, so the production
// resolution path (section → thread → related_article_ids → article_topic_tags →
// topic_tags) sees exactly those tags. With no labels the article resolves to an
// empty valid-tag set. Returns the article id and the created tag ids in order.
func (h *laneE2E) seedArticle(t *testing.T, title string, embedding []float64, labels ...string) (uint, []uint) {
	t.Helper()
	article := models.Article{FeedID: 1, Title: title, Link: "https://example.com/" + strings.ReplaceAll(strings.ToLower(title), " ", "-")}
	require.NoError(t, h.db.Create(&article).Error)
	var tagIDs []uint
	for _, label := range labels {
		tag := models.TopicTag{Label: label, Slug: "slug-" + label, Status: "active", Category: "event"}
		require.NoError(t, h.db.Create(&tag).Error)
		require.NoError(t, h.db.Create(&models.ArticleTopicTag{ArticleID: article.ID, TopicTagID: tag.ID}).Error)
		require.NoError(t, h.db.Create(&tagmodels.TopicTagEmbedding{
			TopicTagID: tag.ID, EmbeddingType: "semantic",
			EmbeddingVec: repository.FloatsToPgVector(embedding), Model: laneE2EEmbeddingModel,
		}).Error)
		tagIDs = append(tagIDs, tag.ID)
	}
	return article.ID, tagIDs
}

// laneSectionSpec describes one section the orchestrator stamps from a
// ClusterTagsLane group: which group (cluster index), which intra-lane bucket,
// its content embedding (nil = the day's embed call failed → NULL) and the
// articles its thread cites. tags defaults to the whole group's tags; a
// bucketed section carries only its own threads' tags (daily_report_bucket.go).
type laneSectionSpec struct {
	cluster   int
	bucket    int
	title     string
	embedding []float64
	tags      []uint
	articles  []uint
}

// buildLaneSections mirrors orchestrator.go's section stamping (ClusterIndex /
// ClusterLabel / ClusterTagIDs / LaneTier / MatchedTopicID / EmbeddingModel)
// and thread batch for the given specs.
func buildLaneSections(groups []repository.ClusterGroup, specs []laneSectionSpec) ([]repository.DailyReportSection, [][]repository.DailyReportThread) {
	sections := make([]repository.DailyReportSection, 0, len(specs))
	threads := make([][]repository.DailyReportThread, 0, len(specs))
	for _, spec := range specs {
		group := groups[spec.cluster]
		tagIDs := spec.tags
		if tagIDs == nil {
			tagIDs = group.TagIDs
		}
		section := repository.DailyReportSection{
			ClusterIndex:   spec.cluster,
			BucketIndex:    spec.bucket,
			BucketTitle:    spec.title,
			ClusterLabel:   spec.title,
			ClusterTagIDs:  marshalJSONArray(tagIDs),
			LaneTier:       clusterLaneToTier(group.Lane),
			MatchedTopicID: group.MatchedTopicID,
			EmbeddingModel: laneE2EEmbeddingModel,
		}
		if spec.embedding != nil {
			section.Embedding = repository.FloatsToPgVector(spec.embedding)
		}
		sections = append(sections, section)
		var batch []repository.DailyReportThread
		if spec.articles != nil {
			batch = append(batch, repository.DailyReportThread{
				Title: spec.title, Summary: "summary",
				TagIDs:            marshalJSONArray(tagIDs),
				RelatedArticleIDs: marshalJSONArray(spec.articles),
			})
		}
		threads = append(threads, batch)
	}
	return sections, threads
}

// save runs the write half of the chain exactly as orchestrator.go does after
// bucketing: prepareLaneFallbacks, then SaveReport (the assignment happens
// inside its transaction), then the detail read the report API serves.
func (h *laneE2E) save(t *testing.T, sections []repository.DailyReportSection, threads [][]repository.DailyReportThread,
	groups []repository.ClusterGroup, tags []repository.TagInput, topics []repository.BoardPersistentTopic,
	opt LaneOption, cfg repository.PersistentTopicConfig) *repository.BoardDailyReport {
	t.Helper()
	prepareLaneFallbacks(sections, groups, tags, topics, opt, cfg)
	report := &repository.BoardDailyReport{SemanticBoardID: h.boardID, PeriodDate: h.day, Status: "completed"}
	require.NoError(t, h.repo.SaveReport(report, sections, threads))
	detail, err := h.repo.GetReportByID(report.ID)
	require.NoError(t, err)
	return detail
}

// logRecords returns the captured structured-log records with the given msg.
func (h *laneE2E) logRecords(t *testing.T, msg string) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(h.logs.String()), "\n") {
		if line == "" {
			continue
		}
		var record map[string]any
		if err := json.Unmarshal([]byte(line), &record); err != nil {
			t.Fatalf("undecodable log line %q: %v", line, err)
		}
		if record["msg"] == msg {
			out = append(out, record)
		}
	}
	return out
}

// hitCount reads a topic's hit_count as stored (a freshly created topic already
// carries the column default 1, so "no hit" is asserted as before == after).
func (h *laneE2E) hitCount(t *testing.T, topicID uint) int {
	t.Helper()
	var topic repository.BoardPersistentTopic
	require.NoError(t, h.db.Select("hit_count").First(&topic, topicID).Error)
	return topic.HitCount
}

// laneEvidence mirrors the persisted lane_membership_evidence snapshot
// (repository.laneMembershipSnapshot) field by field.
type laneEvidence struct {
	CandidateTopicID uint `json:"candidate_topic_id"`
	Section          struct {
		RangeDistance *float64 `json:"range_distance"`
		RangePassed   bool     `json:"range_passed"`
		Subject       struct {
			State       string   `json:"state"`
			Reason      string   `json:"reason"`
			Ratio       *float64 `json:"ratio"`
			MatchedTags []struct {
				ID    uint   `json:"id"`
				Label string `json:"label"`
			} `json:"matched_tags"`
			TitleHit bool `json:"title_hit"`
		} `json:"subject"`
	} `json:"section"`
	RejectedAt string `json:"rejected_at"`
	Landing    string `json:"landing"`
	Tiebreak   *struct {
		Reason string `json:"reason"`
	} `json:"tiebreak"`
}

func decodeLaneEvidence(t *testing.T, raw repository.JSON) laneEvidence {
	t.Helper()
	var evidence laneEvidence
	require.NoError(t, json.Unmarshal(raw, &evidence), "lane_membership_evidence: %s", raw)
	return evidence
}

func sectionAt(t *testing.T, sections []repository.DailyReportSection, cluster, bucket int) repository.DailyReportSection {
	t.Helper()
	for _, section := range sections {
		if section.ClusterIndex == cluster && section.BucketIndex == bucket {
			return section
		}
	}
	t.Fatalf("section cluster=%d bucket=%d not found", cluster, bucket)
	return repository.DailyReportSection{}
}

func cosineDistanceAt(degrees float64) float64 {
	return 1 - math.Cos(degrees*math.Pi/180)
}

// TestLaneMembershipEndToEnd covers tasks 5.1 — the three landing paths of
// spec lane-membership-evidence「未锚定内容的落点」and「主体证据的判定口径与不可判定放行」
// end to end through the real write chain (ClusterTagsLane with a stubbed LLM →
// section stamping → prepareLaneFallbacks → SaveReport → assignAndUpdateTopics):
//
//  1. 约束违例 + 版块归属存在 → 回落：the violating section returns to the board
//     channel grouping (landing=board_channel), or — without a board seat — to
//     another lane whose range and subject evidence hold (landing=other_lane);
//     never to the violating lane, never gone. The persisted snapshot carries the
//     rejection reason.
//  2. 仅召回无落点 → candidate：a lane-recalled tag the LLM adjudicates "new"
//     with no seat anywhere becomes a candidate (landing=candidate); with no
//     usable section embedding it stays in the report as unmatched and the lost
//     landing is logged as daily_report_lane_no_landing with reason + subject
//     ratio.
//  3. 零标签段落 → 放行：a section whose resolvable tag set is empty anchors with
//     subject state=indeterminate / ratio=null, while a 0% sibling in the same
//     report is rejected as not_established.
func TestLaneMembershipEndToEnd(t *testing.T) {
	ctx := context.Background()

	t.Run("constraint violation with a board seat falls back to the board channel", func(t *testing.T) {
		h := newLaneE2E(t)
		f := newConstraintGateFixture()
		f.topics[0].Embedding = f.topics[0].Centroid // pgvector rejects an empty 首义 literal
		lane := h.createTopic(t, f.topics[0])
		opt := WithLaneConstraints(
			map[uint][]repository.TopicLaneConstraint{lane.ID: f.option.ConstraintsByTopic[f.topics[0].ID]}, f.labelVectors)
		topics := []repository.BoardPersistentTopic{lane}
		tags := []repository.TagInput{{ID: f.tags[0].ID, Label: f.tags[0].Label, MatchReason: "weighted"}}
		// The rework LLM insists on the violating lane; the gate must still refuse.
		stubLaneChat(t, `{"decisions":[{"tag_id":1,"decision":"keep"}]}`)
		laneHitsBefore := h.hitCount(t, lane.ID)

		groups, err := ClusterTagsLane(ctx, tags, topics, f.emb, nil, constraintCfg(), opt)
		require.NoError(t, err)
		require.Len(t, groups, 1)
		assert.Nil(t, groups[0].MatchedTopicID, "violating group lost its anchor")
		assert.Equal(t, []repository.LaneRejection{{TopicID: lane.ID, Reason: laneConstraintRejected}}, groups[0].LaneRejections)

		sections, threads := buildLaneSections(groups, []laneSectionSpec{{cluster: 0, title: "以色列空袭加沙", embedding: f.emb[1]}})
		detail := h.save(t, sections, threads, groups, tags, topics, opt, constraintCfg())

		require.Len(t, detail.Sections, 1, "约束违例的内容 SHALL NOT 从当日日报中消失")
		section := detail.Sections[0]
		assert.Equal(t, "l3_new", section.LaneTier)
		assert.Equal(t, repository.TopicConfAutoNew, section.TopicMatchConfidence)
		require.NotNil(t, section.PersistentTopicID)
		assert.NotEqual(t, lane.ID, *section.PersistentTopicID, "SHALL NOT 锚定到违例泳道")
		var landed repository.BoardPersistentTopic
		require.NoError(t, h.db.First(&landed, *section.PersistentTopicID).Error)
		assert.Equal(t, repository.TopicStatusCandidate, landed.Status)
		assert.Equal(t, "以色列空袭加沙", landed.Label, "board-channel grouping kept as a new narrative")

		evidence := decodeLaneEvidence(t, section.LaneMembershipEvidence)
		assert.Equal(t, lane.ID, evidence.CandidateTopicID)
		assert.Equal(t, laneConstraintRejected, evidence.RejectedAt, "回落原因随段落落库")
		assert.Equal(t, "board_channel", evidence.Landing)

		assert.Equal(t, laneHitsBefore, h.hitCount(t, lane.ID), "the violating lane is not credited with a hit")

		records := h.logRecords(t, "daily_report_lane_fallback")
		require.Len(t, records, 1)
		assert.Equal(t, "board_channel", records[0]["landing"])
		assert.Equal(t, float64(section.ID), records[0]["section_id"])
		assert.Equal(t, []any{float64(lane.ID)}, records[0]["matched_lane_ids"])
		assert.Empty(t, h.logRecords(t, "daily_report_lane_no_landing"))
	})

	t.Run("constraint violation without a board seat lands on another evidenced lane", func(t *testing.T) {
		h := newLaneE2E(t)
		f := newConstraintGateFixture()
		f.topics[0].Embedding = f.topics[0].Centroid // pgvector rejects an empty 首义 literal
		violating := h.createTopic(t, f.topics[0])
		alternate := h.createTopic(t, repository.BoardPersistentTopic{
			Label: "SDK 动态", Status: repository.TopicStatusActive,
			Embedding: repository.FloatsToPgVector(unitVec(20)), Centroid: repository.FloatsToPgVector(unitVec(20)),
			SubjectTerms: []string{"sdk"},
		})
		violatingHitsBefore, alternateHitsBefore := h.hitCount(t, violating.ID), h.hitCount(t, alternate.ID)
		topics := []repository.BoardPersistentTopic{violating, alternate}
		opt := WithLaneConstraints(
			map[uint][]repository.TopicLaneConstraint{violating.ID: f.option.ConstraintsByTopic[f.topics[0].ID]}, f.labelVectors)
		article, sdkTag := h.seedArticle(t, "sdk 2.0 发布", unitVec(20), "sdk-release")
		require.Len(t, sdkTag, 1)
		// Lane-recalled only (MatchReason=lane_recall): no board seat to return to.
		tags := []repository.TagInput{{ID: 1, Label: "以色列空袭加沙 sdk", MatchReason: laneRecallTagReason, LaneRecallTopicID: violating.ID}}
		stubLaneChat(t, `{"decisions":[{"tag_id":1,"decision":"keep"}]}`)

		groups, err := ClusterTagsLane(ctx, tags, topics, f.emb, nil, constraintCfg(), opt)
		require.NoError(t, err)
		require.Len(t, groups, 1)
		assert.Equal(t, "l3", groups[0].Lane)
		assert.Equal(t, []uint{1}, groups[0].TagIDs)
		assert.Equal(t, []repository.LaneRejection{{TopicID: violating.ID, Reason: laneConstraintRejected}}, groups[0].LaneRejections)

		sections, threads := buildLaneSections(groups, []laneSectionSpec{
			{cluster: 0, title: "以色列空袭加沙 sdk", embedding: f.emb[1], articles: []uint{article}},
		})
		detail := h.save(t, sections, threads, groups, tags, topics, opt, constraintCfg())

		require.Len(t, detail.Sections, 1)
		section := detail.Sections[0]
		assert.Equal(t, repository.TopicConfAnchorHit, section.TopicMatchConfidence)
		require.NotNil(t, section.PersistentTopicID)
		assert.Equal(t, alternate.ID, *section.PersistentTopicID, "落到同版块满足约束与主体证据的另一条泳道")
		require.NotNil(t, section.TopicStatusAtReport)
		assert.Equal(t, repository.TopicStatusActive, *section.TopicStatusAtReport)
		assert.InDelta(t, cosineDistanceAt(40), section.TopicMatchDistance, 1e-6, "distance to the lane that took the section")

		evidence := decodeLaneEvidence(t, section.LaneMembershipEvidence)
		assert.Equal(t, alternate.ID, evidence.CandidateTopicID)
		assert.Equal(t, "other_lane", evidence.Landing)
		assert.Empty(t, evidence.RejectedAt)
		assert.Nil(t, evidence.Tiebreak)
		require.NotNil(t, evidence.Section.RangeDistance)
		assert.True(t, evidence.Section.RangePassed)
		assert.Equal(t, "established", evidence.Section.Subject.State)
		require.NotNil(t, evidence.Section.Subject.Ratio)
		assert.InDelta(t, 1.0, *evidence.Section.Subject.Ratio, 1e-9)
		require.Len(t, evidence.Section.Subject.MatchedTags, 1)
		assert.Equal(t, "sdk-release", evidence.Section.Subject.MatchedTags[0].Label)

		assert.Equal(t, violatingHitsBefore, h.hitCount(t, violating.ID), "the violating lane is not credited with a hit")
		assert.Equal(t, alternateHitsBefore+1, h.hitCount(t, alternate.ID), "the lane that took the section is credited once")

		records := h.logRecords(t, "daily_report_lane_fallback")
		require.Len(t, records, 1)
		assert.Equal(t, "other_lane", records[0]["landing"])
		assert.Equal(t, []any{float64(violating.ID)}, records[0]["matched_lane_ids"], "判定顺序：被拒泳道留痕")
		assert.Empty(t, h.logRecords(t, "daily_report_lane_no_landing"))
	})

	// recallOnlyFixture: a lane-recalled tag in the L2 band that the LLM
	// adjudicates "new", next to two board-channel tags it keeps. The lane has
	// neither subject terms nor constraints, so no other lane can take the
	// recalled tag and the only question is where it lands.
	recallOnlyFixture := func(t *testing.T, h *laneE2E, sectionEmbedding []float64) (*repository.BoardDailyReport, repository.BoardPersistentTopic) {
		t.Helper()
		lane := h.createTopic(t, repository.BoardPersistentTopic{
			Label: "lane", Status: repository.TopicStatusActive,
			Embedding: repository.FloatsToPgVector(unitVec(0)), Centroid: repository.FloatsToPgVector(unitVec(0)),
		})
		topics := []repository.BoardPersistentTopic{lane}
		far := unitVec(40)
		tags := []repository.TagInput{
			{ID: 1, Label: "recall-only", MatchReason: laneRecallTagReason, LaneRecallTopicID: lane.ID},
			{ID: 2, Label: "board two", MatchReason: "weighted"},
			{ID: 3, Label: "board three", MatchReason: "weighted"},
		}
		emb := map[uint][]float64{1: far, 2: far, 3: far}
		opt := WithLaneRecalledTags(map[uint]bool{1: true})
		stubLaneChat(t, `{"decisions":[{"tag_id":1,"decision":"new"},{"tag_id":2,"decision":"keep"},{"tag_id":3,"decision":"keep"}]}`)

		groups, err := ClusterTagsLane(ctx, tags, topics, emb, nil, constraintCfg(), opt)
		require.NoError(t, err)
		require.Len(t, groups, 2)
		assert.Equal(t, []uint{2, 3}, groups[0].TagIDs)
		require.NotNil(t, groups[0].MatchedTopicID)
		assert.Equal(t, lane.ID, *groups[0].MatchedTopicID)
		assert.Equal(t, []uint{1}, groups[1].TagIDs)
		assert.Nil(t, groups[1].MatchedTopicID)
		assert.Equal(t, []repository.LaneRejection{{TopicID: lane.ID, Reason: "l2_new"}}, groups[1].LaneRejections)

		sections, threads := buildLaneSections(groups, []laneSectionSpec{
			{cluster: 0, title: "board group", embedding: far},
			{cluster: 1, title: "recall-only", embedding: sectionEmbedding},
		})
		return h.save(t, sections, threads, groups, tags, topics, opt, constraintCfg()), lane
	}

	t.Run("lane-recalled tag adjudicated new with no seat becomes a candidate", func(t *testing.T) {
		h := newLaneE2E(t)
		detail, lane := recallOnlyFixture(t, h, unitVec(40))

		require.Len(t, detail.Sections, 2, "仅召回的内容 SHALL NOT 从当日日报中消失")
		recalled := sectionAt(t, detail.Sections, 1, 0)
		assert.Equal(t, "l3_new", recalled.LaneTier)
		assert.Equal(t, repository.TopicConfAutoNew, recalled.TopicMatchConfidence)
		require.NotNil(t, recalled.PersistentTopicID)
		assert.NotEqual(t, lane.ID, *recalled.PersistentTopicID)
		var candidate repository.BoardPersistentTopic
		require.NoError(t, h.db.First(&candidate, *recalled.PersistentTopicID).Error)
		assert.Equal(t, repository.TopicStatusCandidate, candidate.Status, "candidate 累积门禁：SHALL NOT 直接落 active")
		assert.Equal(t, "recall-only", candidate.Label)
		assert.Equal(t, 1, candidate.HitCount)
		assert.Equal(t, 1, candidate.ConsecutiveHits)

		evidence := decodeLaneEvidence(t, recalled.LaneMembershipEvidence)
		assert.Equal(t, lane.ID, evidence.CandidateTopicID)
		assert.Equal(t, "l2_new", evidence.RejectedAt)
		assert.Equal(t, "candidate", evidence.Landing)

		board := sectionAt(t, detail.Sections, 0, 0)
		assert.Equal(t, repository.TopicConfAnchorHit, board.TopicMatchConfidence)
		require.NotNil(t, board.PersistentTopicID)
		assert.Equal(t, lane.ID, *board.PersistentTopicID, "the board-channel group anchors as before")

		records := h.logRecords(t, "daily_report_lane_fallback")
		require.Len(t, records, 1)
		assert.Equal(t, "candidate", records[0]["landing"])
		assert.Equal(t, float64(recalled.ID), records[0]["section_id"])
		assert.Equal(t, []any{float64(lane.ID)}, records[0]["matched_lane_ids"])
		assert.Empty(t, h.logRecords(t, "daily_report_lane_no_landing"))
	})

	t.Run("lane-recalled tag without a usable embedding is kept and logged as no_landing", func(t *testing.T) {
		h := newLaneE2E(t)
		detail, lane := recallOnlyFixture(t, h, nil)

		require.Len(t, detail.Sections, 2, "无落点也不得从日报消失")
		recalled := sectionAt(t, detail.Sections, 1, 0)
		assert.Equal(t, repository.TopicConfUnmatched, recalled.TopicMatchConfidence)
		assert.Nil(t, recalled.PersistentTopicID)
		assert.Equal(t, "l3_new", recalled.LaneTier)

		evidence := decodeLaneEvidence(t, recalled.LaneMembershipEvidence)
		assert.Equal(t, lane.ID, evidence.CandidateTopicID)
		assert.Equal(t, "l2_new", evidence.RejectedAt)
		assert.Equal(t, "none", evidence.Landing)

		var minted int64
		require.NoError(t, h.db.Model(&repository.BoardPersistentTopic{}).Where("label = ?", "recall-only").Count(&minted).Error)
		assert.Zero(t, minted, "a section without a vector cannot seed a candidate")

		records := h.logRecords(t, "daily_report_lane_no_landing")
		require.Len(t, records, 1)
		assert.Equal(t, "no_usable_section_embedding", records[0]["reason"])
		assert.Equal(t, float64(recalled.ID), records[0]["section_id"])
		assert.Equal(t, []any{float64(lane.ID)}, records[0]["matched_lane_ids"])
		assert.Equal(t, "indeterminate", records[0]["subject_state"])
		assert.Nil(t, records[0]["subject_ratio"])
		assert.Empty(t, h.logRecords(t, "daily_report_lane_fallback"))
	})

	t.Run("zero-tag section is indeterminate and anchors while a zero-percent sibling is rejected", func(t *testing.T) {
		h := newLaneE2E(t)
		deepseek := h.createTopic(t, repository.BoardPersistentTopic{
			Label: "DeepSeek 生态", Status: repository.TopicStatusActive,
			Embedding: repository.FloatsToPgVector(unitVec(0)), Centroid: repository.FloatsToPgVector(unitVec(0)),
			SubjectTerms: []string{"deepseek"},
		})
		openai := h.createTopic(t, repository.BoardPersistentTopic{
			Label: "OpenAI 生态", Status: repository.TopicStatusActive,
			Embedding: repository.FloatsToPgVector(unitVec(90)), Centroid: repository.FloatsToPgVector(unitVec(90)),
			SubjectTerms: []string{"openai"},
		})
		topics := []repository.BoardPersistentTopic{deepseek, openai}
		openaiHitsBefore := h.hitCount(t, openai.ID)
		// The zero-tag section's tag was already removed by EdgeGC: the cluster
		// snapshot keeps the bare id, its article has no surviving edge.
		const dangling = 999999
		noTags, _ := h.seedArticle(t, "DeepSeek Harness 发布 v0.2.3", unitVec(0))
		hitArticle, hitTags := h.seedArticle(t, "DeepSeek 编码智能体发布", unitVec(0), "DeepSeek-V4", "unrelated")
		zeroArticle, claudeTags := h.seedArticle(t, "Claude Code 更新", unitVec(90), "claude-code", "gemini")
		require.Len(t, claudeTags, 2)
		tags := []repository.TagInput{
			{ID: dangling, Label: "DeepSeek Harness 发布 v0.2.3", MatchReason: "weighted"},
			{ID: hitTags[0], Label: "DeepSeek-V4", MatchReason: "weighted"},
			{ID: claudeTags[0], Label: "claude-code", MatchReason: "weighted"},
		}
		emb := map[uint][]float64{dangling: unitVec(0), hitTags[0]: unitVec(5), claudeTags[0]: unitVec(90)}

		groups, err := ClusterTagsLane(ctx, tags, topics, emb, nil, constraintCfg())
		require.NoError(t, err)
		require.Len(t, groups, 2)
		require.NotNil(t, groups[0].MatchedTopicID)
		assert.Equal(t, deepseek.ID, *groups[0].MatchedTopicID)
		require.NotNil(t, groups[1].MatchedTopicID)
		assert.Equal(t, openai.ID, *groups[1].MatchedTopicID)

		// Two theme buckets inside the DeepSeek lane (same cluster, BucketIndex 0/1).
		sections, threads := buildLaneSections(groups, []laneSectionSpec{
			{cluster: 0, bucket: 0, title: "DeepSeek Harness 发布 v0.2.3", embedding: unitVec(0), tags: []uint{dangling}, articles: []uint{noTags}},
			{cluster: 0, bucket: 1, title: "DeepSeek 编码智能体", embedding: unitVec(5), tags: []uint{hitTags[0]}, articles: []uint{hitArticle}},
			{cluster: 1, title: "Claude Code 更新", embedding: unitVec(90), tags: []uint{claudeTags[0]}, articles: []uint{zeroArticle}},
		})
		detail := h.save(t, sections, threads, groups, tags, topics, LaneOption{}, constraintCfg())

		require.Len(t, detail.Sections, 3)
		zeroTag := sectionAt(t, detail.Sections, 0, 0)
		assert.Equal(t, repository.TopicConfAnchorHit, zeroTag.TopicMatchConfidence, "不可判定 → 放行")
		require.NotNil(t, zeroTag.PersistentTopicID)
		assert.Equal(t, deepseek.ID, *zeroTag.PersistentTopicID)
		evidence := decodeLaneEvidence(t, zeroTag.LaneMembershipEvidence)
		assert.Equal(t, deepseek.ID, evidence.CandidateTopicID)
		assert.Empty(t, evidence.RejectedAt)
		assert.Empty(t, evidence.Landing)
		assert.True(t, evidence.Section.RangePassed)
		assert.Equal(t, "indeterminate", evidence.Section.Subject.State)
		assert.Equal(t, "no_valid_tags", evidence.Section.Subject.Reason)
		assert.Nil(t, evidence.Section.Subject.Ratio, "不可判定 SHALL NOT 记成 0")
		assert.Empty(t, evidence.Section.Subject.MatchedTags)
		assert.True(t, evidence.Section.Subject.TitleHit, "标题命中只是弱证据，不单独构成主体成立")

		hit := sectionAt(t, detail.Sections, 0, 1)
		assert.Equal(t, repository.TopicConfAnchorHit, hit.TopicMatchConfidence)
		require.NotNil(t, hit.PersistentTopicID)
		assert.Equal(t, deepseek.ID, *hit.PersistentTopicID)
		hitEvidence := decodeLaneEvidence(t, hit.LaneMembershipEvidence)
		assert.Equal(t, "established", hitEvidence.Section.Subject.State)
		require.NotNil(t, hitEvidence.Section.Subject.Ratio)
		assert.InDelta(t, 0.5, *hitEvidence.Section.Subject.Ratio, 1e-9)
		require.Len(t, hitEvidence.Section.Subject.MatchedTags, 1)
		assert.Equal(t, "DeepSeek-V4", hitEvidence.Section.Subject.MatchedTags[0].Label)

		zeroPercent := sectionAt(t, detail.Sections, 1, 0)
		assert.Equal(t, repository.TopicConfAutoNew, zeroPercent.TopicMatchConfidence, "主体不成立 → 不锚定")
		require.NotNil(t, zeroPercent.PersistentTopicID)
		assert.NotEqual(t, openai.ID, *zeroPercent.PersistentTopicID)
		rejected := decodeLaneEvidence(t, zeroPercent.LaneMembershipEvidence)
		assert.Equal(t, openai.ID, rejected.CandidateTopicID)
		assert.Equal(t, "section", rejected.RejectedAt)
		assert.Equal(t, "not_established", rejected.Section.Subject.State)
		require.NotNil(t, rejected.Section.Subject.Ratio)
		assert.Zero(t, *rejected.Section.Subject.Ratio)
		assert.Equal(t, "board_channel", rejected.Landing)

		assert.Equal(t, openaiHitsBefore, h.hitCount(t, openai.ID), "主体不成立的段落不给该泳道记命中")
	})
}
