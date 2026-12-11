package repository

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
)

// tenTagsWithOneHit 构造「1 个主体词标签 + 9 个无关标签」的标签集，
// 复现 2026-12-05 生产实测的稀释场景（比例 0.1，但确实是该泳道内容）。
func tenTagsWithOneHit(hit, filler laneSubjectTag) []laneSubjectTag {
	tags := make([]laneSubjectTag, 0, 10)
	tags = append(tags, hit)
	for i := 0; i < 9; i++ {
		copy := filler
		copy.ID = filler.ID + uint(i+1)
		tags = append(tags, copy)
	}
	return tags
}

func TestLaneSubjectEvidence(t *testing.T) {
	patterns := laneSubjectPatterns(BoardPersistentTopic{SubjectTerms: []string{" DeepSeek "}, SubjectAliases: []string{"深度求索", "dsh"}})
	space := laneVectorSpace{model: "current-model", dimension: 3}
	alias := laneSubjectTag{ID: 1, Label: "DSH-superagent-fleet", Model: "current-model", Dimension: 3}
	literal := laneSubjectTag{ID: 2, Label: "DeepSeek-V4", Model: "current-model", Dimension: 3}
	miss := laneSubjectTag{ID: 3, Label: "unrelated"}
	modelMismatch := laneSubjectTag{ID: 4, Label: "unrelated", Model: "old-model", Dimension: 3}
	dimMismatch := laneSubjectTag{ID: 5, Label: "unrelated", Model: "current-model", Dimension: 2}
	for _, tc := range []struct {
		name, state, reason string
		tags                []laneSubjectTag
		numeric             bool
		ratio               float64
		hits                []laneSubjectTag
		diluted             bool
	}{
		{name: "zero percent despite title", tags: []laneSubjectTag{miss}, state: laneSubjectNotEstablished, numeric: true},
		{name: "partial", tags: []laneSubjectTag{alias, miss}, state: laneSubjectEstablished, numeric: true, ratio: 0.5, hits: []laneSubjectTag{alias}},
		{name: "full", tags: []laneSubjectTag{literal, alias}, state: laneSubjectEstablished, numeric: true, ratio: 1, hits: []laneSubjectTag{literal, alias}},
		{name: "zero tags", state: laneSubjectIndeterminate, reason: "no_valid_tags"},
		{name: "all cross space", tags: []laneSubjectTag{modelMismatch, dimMismatch}, state: laneSubjectIndeterminate, reason: "cross_vector_space"},
		// 2026-12-05 口径修正：1 个主体标签 / 3 个总标签（0.333）也成立，
		// 比例只作诊断。旧口径（≥0.4）会把它判为 not_established。
		{name: "mixed space keeps denominator", tags: []laneSubjectTag{alias, modelMismatch, dimMismatch}, state: laneSubjectEstablished, numeric: true, ratio: 1.0 / 3.0, hits: []laneSubjectTag{alias}, diluted: true},
		// 复现 2026-12-05 生产实测：段落挂了 10 个标签，其中 1 个主体词标签，
		// 比例 0.1 但其确实是该泳道的内容。命中即成立。
		{name: "one hit among ten tags", tags: tenTagsWithOneHit(alias, miss), state: laneSubjectEstablished, numeric: true, ratio: 0.1, hits: []laneSubjectTag{alias}, diluted: true},
		// 比例达阈值的命中不标 diluted。
		{name: "hit above threshold is not diluted", tags: []laneSubjectTag{literal, alias}, state: laneSubjectEstablished, numeric: true, ratio: 1, hits: []laneSubjectTag{literal, alias}, diluted: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := evaluateLaneSubject(tc.tags, patterns, space, "DeepSeek Harness 发布", DefaultPersistentTopicConfig().LaneSubjectThreshold)
			require.Equal(t, tc.state, e.State)
			require.Equal(t, tc.reason, e.Reason)
			require.True(t, e.TitleHit)
			if tc.numeric {
				require.NotNil(t, e.Ratio)
				assert.InDelta(t, tc.ratio, *e.Ratio, 1e-9)
			} else {
				assert.Nil(t, e.Ratio)
			}
			assert.ElementsMatch(t, tc.hits, e.MatchedTags)
			assert.Equal(t, tc.diluted, e.Diluted, "diluted 只作诊断：低于阈值不改变 State")
		})
	}
}

func TestLaneWithoutSubjectMatchesLegacyAssignmentsRowForRow(t *testing.T) {
	day := NormalizeReportDate(time.Now())
	active, candidate, absent := uint(1), uint(2), uint(3)
	topics := []BoardPersistentTopic{
		{ID: active, Centroid: "[1,0,0]", Status: TopicStatusActive},
		{ID: candidate, Embedding: "[1,0,0]", Status: TopicStatusCandidate, SubjectTerms: []string{"  "}, SubjectAliases: []string{"alias alone"}},
	}
	sections := []DailyReportSection{
		{ID: 1, Embedding: "[1,0,0]", MatchedTopicID: &active, LaneTier: "l1_direct"},
		{ID: 2, Embedding: "[0,1,0]", MatchedTopicID: &candidate, LaneTier: "l2_llm"},
		{ID: 3, Embedding: "[0,0,1]", MatchedTopicID: &absent, LaneTier: "l2_llm", ClusterLabel: "missing target"},
		{ID: 4, Embedding: "[1,0,0]", LaneTier: "l3_new", ClusterLabel: "new lane"},
		{ID: 5, MatchedTopicID: &active, LaneTier: "l1_direct"},
	}
	// Frozen pre-evidence outputs: even the distant L2 section was attached.
	legacy := []topicAssignmentDecision{
		{sectionIdx: 0, topicID: active, confidence: TopicConfAnchorHit, laneTier: "l1_direct", topicStatusAtReport: topicStatusPtr(TopicStatusActive)},
		{sectionIdx: 1, topicID: candidate, distance: 1, confidence: TopicConfAnchorHit, laneTier: "l2_llm", topicStatusAtReport: topicStatusPtr(TopicStatusCandidate)},
		{sectionIdx: 2, distance: 1, confidence: TopicConfAutoNew, laneTier: "l3_new", topicStatusAtReport: topicStatusPtr(TopicStatusCandidate), newCandidate: &candidateTopicSpec{label: "missing target", embedding: "[0,0,1]", firstSeen: day}},
		{sectionIdx: 3, confidence: TopicConfAutoNew, laneTier: "l3_new", topicStatusAtReport: topicStatusPtr(TopicStatusCandidate), newCandidate: &candidateTopicSpec{label: "new lane", embedding: "[1,0,0]", firstSeen: day}},
		{sectionIdx: 4, confidence: TopicConfUnmatched, laneTier: "l1_direct"},
	}
	got := planTopicAssignments(sections, topics, DefaultPersistentTopicConfig(), day, nil)
	require.Len(t, got, len(legacy))
	for i, want := range legacy {
		decision := got[i]
		if want.confidence == TopicConfAnchorHit {
			require.NotNil(t, decision.laneEvidence)
			assert.Equal(t, laneSubjectIndeterminate, decision.laneEvidence.Section.Subject.State)
			assert.Equal(t, "subject_not_configured", decision.laneEvidence.Section.Subject.Reason)
			assert.Nil(t, decision.laneEvidence.Section.Subject.Ratio)
			decision.laneEvidence = nil
		}
		assert.Equal(t, want, decision, "section %d", sections[i].ID)
	}
}

func TestLaneGroupAndSectionEachMustPass(t *testing.T) {
	id := uint(1)
	topics := []BoardPersistentTopic{{ID: id, Centroid: "[1,0,0]", Status: TopicStatusActive, SubjectTerms: []string{"DeepSeek"}}}
	sections := []DailyReportSection{
		{ID: 1, Embedding: "[1,0,0]", MatchedTopicID: &id, LaneTier: "l1_direct"},
		{ID: 2, Embedding: "[0,1,0]", MatchedTopicID: &id, LaneTier: "l1_direct"},
		{ID: 3, ClusterIndex: 1, Embedding: "[1,0,0]", MatchedTopicID: &id, LaneTier: "l2_llm"},
		{ID: 4, ClusterIndex: 1, Embedding: "[1,0,0]", MatchedTopicID: &id, LaneTier: "l2_llm"},
	}
	tags := map[uint][]laneSubjectTag{
		1: {{ID: 1, Label: "deepseek"}},
		2: {{ID: 1, Label: "deepseek"}},
		// 组拒需要「段级过、组不过」：section 3 无可用标签（段级不可判定→放行），
		// 组聚合只看同组 section 4 的 a/b，无主体词命中 → 组拒。
		3: {},
		4: {{ID: 2, Label: "a"}, {ID: 3, Label: "b"}},
	}
	got := planTopicAssignments(sections, topics, DefaultPersistentTopicConfig(), time.Now(), tags)
	require.Len(t, got, 4)
	assert.Equal(t, TopicConfAnchorHit, got[0].confidence)
	assert.Equal(t, TopicConfAutoNew, got[1].confidence)
	assert.Equal(t, "section", got[1].laneEvidence.RejectedAt)
	assert.False(t, got[1].laneEvidence.Section.RangePassed)
	assert.Equal(t, laneSubjectEstablished, got[1].laneEvidence.Section.Subject.State)
	assert.Equal(t, TopicConfAutoNew, got[2].confidence)
	assert.Equal(t, "group", got[2].laneEvidence.RejectedAt)
	require.NotNil(t, got[2].laneEvidence.RejectedGroup)
	assert.True(t, got[2].laneEvidence.RejectedGroup.RangePassed)
	assert.Equal(t, laneSubjectNotEstablished, got[2].laneEvidence.RejectedGroup.Subject.State)
	assert.Equal(t, TopicConfAutoNew, got[3].confidence)
}

// TestLaneGroupPassesOnSingleSubjectHitAmongMany 钉住 2026-12-05 的口径修正：
// 组级聚合同样不应按比例拒。组内只要有一个主体词标签，整组就通过。
// 旧口径下 1 命中 / 4 标签 = 0.25 < 0.4，会把该组错拒；新口径命中即成立，
// 比例只作为 diluted 诊断。
func TestLaneGroupPassesOnSingleSubjectHitAmongMany(t *testing.T) {
	id := uint(1)
	sections := []DailyReportSection{
		{ID: 1, ClusterIndex: 1, Embedding: "[1,0,0]", MatchedTopicID: &id, LaneTier: "l2_llm"},
		{ID: 2, ClusterIndex: 1, Embedding: "[1,0,0]", MatchedTopicID: &id, LaneTier: "l2_llm"},
	}
	// 组聚合 = DeepSeek Harness + a + b + c = 1/4，旧口径 0.25 < 0.4 会拒组。
	tags := map[uint][]laneSubjectTag{
		1: {{ID: 1, Label: "DeepSeek Harness"}},
		2: {{ID: 2, Label: "a"}, {ID: 3, Label: "b"}, {ID: 4, Label: "c"}},
	}
	anchors := map[uint]topicAnchor{id: {
		ID: id, Anchor: []float64{1, 0, 0}, Status: TopicStatusActive,
		SubjectPatterns: []string{"deepseek"},
	}}
	groups := reviewLaneGroups(sections, anchors, tags, DefaultPersistentTopicConfig())
	require.Len(t, groups, 1)
	var group laneAdmissionEvidence
	for _, g := range groups {
		group = g
	}
	assert.Equal(t, laneSubjectEstablished, group.Subject.State, "组内命中一次即成立")
	assert.InDelta(t, 0.25, *group.Subject.Ratio, 1e-9, "比例仍为诊断值")
	assert.True(t, group.Subject.Diluted, "1/4 命中应标 diluted")
	assert.True(t, group.passes())
}

func TestSaveReportLaneEvidenceUsesResolvedTagsAndSnapshotsRecheck(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repo := NewTopicGraphRepository(db)
	previous := Repo
	Repo = repo
	t.Cleanup(func() { Repo = previous })
	day := NormalizeReportDate(time.Now())
	boardID := seedTestBoard(t, db)
	topic := BoardPersistentTopic{SemanticBoardID: boardID, Label: "DeepSeek", Status: TopicStatusActive,
		Embedding: "[1,0,0]", FirstSeenDate: day, LastSeenDate: day, SubjectTerms: []string{"DeepSeek"}, SubjectAliases: []string{"dsh"}}
	require.NoError(t, repo.CreateTopic(nil, &topic))

	primaryArticle := seedThreadCopyArticle(t, db, 1, "generic tools", "https://example.com/tools")
	for i := range 24 {
		label, vector := fmt.Sprintf("tool-%d", i), "[0,1,0]"
		if i == 0 {
			label, vector = "dsh-superagent", "[1,0,0]"
		}
		tagID := seedTestTopicTag(t, db, label, "active")
		require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: primaryArticle, TopicTagID: tagID}).Error)
		require.NoError(t, db.Create(&tagmodels.TopicTagEmbedding{TopicTagID: tagID, EmbeddingType: "semantic", EmbeddingVec: vector, Model: "current-model"}).Error)
	}

	retained := seedTestTopicTag(t, db, "DeepSeek-V4", "active")
	other := seedTestTopicTag(t, db, "unrelated fallback tag", "active")
	const missing = 999999
	sections := []DailyReportSection{
		{ClusterIndex: 0, ClusterLabel: "DeepSeek tools", ClusterTagIDs: JSON(fmt.Sprintf("[%d,%d]", retained, missing)),
			Embedding: "[1,0,0]", EmbeddingModel: "current-model", LaneTier: "l1_direct", MatchedTopicID: &topic.ID},
		{ClusterIndex: 1, ClusterLabel: "literal hit", ClusterTagIDs: JSON(fmt.Sprintf("[%d,%d,%d,%d]", retained, retained, other, missing)),
			Embedding: "[1,0.2,0]", LaneTier: "l2_llm", MatchedTopicID: &topic.ID},
		{ClusterIndex: 2, ClusterLabel: "no tags", ClusterTagIDs: JSON(`[999999]`),
			Embedding: "[1,0,0]", LaneTier: "l2_llm", MatchedTopicID: &topic.ID},
	}
	threads := [][]DailyReportThread{{{Title: "all 24 article tags", RelatedArticleIDs: JSON(fmt.Sprintf("[%d]", primaryArticle))}}}
	report := &BoardDailyReport{SemanticBoardID: boardID, PeriodDate: day, Status: "completed"}
	require.NoError(t, repo.SaveReport(report, sections, threads))

	var rows []DailyReportSection
	require.NoError(t, db.Where("report_id = ?", report.ID).Order("cluster_index").Find(&rows).Error)
	require.Len(t, rows, 3)
	// 2026-12-05 口径修正：该段有 24 个文章标签、1 个主体标签（比例 1/24），
	// 旧口径（≥0.4）会把它错拒。命中即成立，比例保留为 diluted 诊断。
	assert.Equal(t, TopicConfAnchorHit, rows[0].TopicMatchConfidence)
	require.NotNil(t, rows[0].PersistentTopicID)
	assert.Equal(t, topic.ID, *rows[0].PersistentTopicID)
	var diluted laneMembershipSnapshot
	require.NoError(t, json.Unmarshal(rows[0].LaneMembershipEvidence, &diluted))
	assert.Empty(t, diluted.RejectedAt)
	assert.True(t, diluted.Section.RangePassed)
	assert.True(t, diluted.Section.Subject.TitleHit)
	assert.Equal(t, laneSubjectEstablished, diluted.Section.Subject.State)
	assert.True(t, diluted.Section.Subject.Diluted, "1/24 命中应标 diluted")
	require.NotNil(t, diluted.Section.Subject.Ratio)
	assert.InDelta(t, 1.0/24.0, *diluted.Section.Subject.Ratio, 1e-9)

	for _, row := range rows[1:] {
		assert.Equal(t, TopicConfAnchorHit, row.TopicMatchConfidence)
		require.NotNil(t, row.PersistentTopicID)
		assert.Equal(t, topic.ID, *row.PersistentTopicID)
	}
	var accepted, indeterminate laneMembershipSnapshot
	require.NoError(t, json.Unmarshal(rows[1].LaneMembershipEvidence, &accepted))
	require.NotNil(t, accepted.Section.Subject.Ratio)
	assert.InDelta(t, 0.5, *accepted.Section.Subject.Ratio, 1e-9, "fallback excludes duplicate and dangling IDs")
	assert.Equal(t, []laneSubjectTag{{ID: retained, Label: "DeepSeek-V4"}}, accepted.Section.Subject.MatchedTags)
	require.NoError(t, json.Unmarshal(rows[2].LaneMembershipEvidence, &indeterminate))
	assert.Equal(t, laneSubjectIndeterminate, indeterminate.Section.Subject.State)
	assert.Nil(t, indeterminate.Section.Subject.Ratio)

	require.NoError(t, db.Delete(&models.TopicTag{}, retained).Error)
	reread, err := repo.GetReportByID(report.ID)
	require.NoError(t, err)
	wireJSON, err := json.Marshal(reread)
	require.NoError(t, err)
	var detail struct {
		Sections []struct {
			ID       uint
			Evidence laneMembershipSnapshot `json:"lane_membership_evidence"`
		}
	}
	require.NoError(t, json.Unmarshal(wireJSON, &detail))
	require.Len(t, detail.Sections, 3)
	for _, section := range detail.Sections {
		switch section.ID {
		case rows[1].ID:
			assert.Equal(t, accepted, section.Evidence)
			require.NotNil(t, section.Evidence.Section.RangeDistance)
			assert.InDelta(t, 0.019419, *section.Evidence.Section.RangeDistance, 1e-6)
		case rows[2].ID:
			assert.Equal(t, laneSubjectIndeterminate, section.Evidence.Section.Subject.State)
			assert.Nil(t, section.Evidence.Section.Subject.Ratio)
		}
	}

	require.NoError(t, db.Model(&models.AISettings{}).
		Where("key = ?", "persistent_topic_lane_subject_threshold").Update("value", "0.6").Error)
	assert.InDelta(t, 0.6, LoadPersistentTopicConfig(db).LaneSubjectThreshold, 1e-9)
}

// TestLaneSectionRejectedWhenNoSubjectHit 保留「段级可判且确实不命中」的拒绝覆盖：
// 2026-12-05 口径修正只放宽了「命中比例」，没放宽「零命中」——段落一个主体词标签
// 都没有时仍判 not_established 并拒绝。
func TestLaneSectionRejectedWhenNoSubjectHit(t *testing.T) {
	patterns := laneSubjectPatterns(BoardPersistentTopic{SubjectTerms: []string{"DeepSeek"}})
	space := laneVectorSpace{model: "current-model", dimension: 3}
	miss := []laneSubjectTag{
		{ID: 1, Label: "unrelated-a", Model: "current-model", Dimension: 3},
		{ID: 2, Label: "unrelated-b", Model: "current-model", Dimension: 3},
	}
	e := evaluateLaneSubject(miss, patterns, space, "AI 工具合集", DefaultPersistentTopicConfig().LaneSubjectThreshold)
	assert.Equal(t, laneSubjectNotEstablished, e.State)
	assert.False(t, e.Diluted, "零命中不标 diluted")
	require.NotNil(t, e.Ratio)
	assert.InDelta(t, 0.0, *e.Ratio, 1e-9)
	assert.Empty(t, e.MatchedTags)
}
