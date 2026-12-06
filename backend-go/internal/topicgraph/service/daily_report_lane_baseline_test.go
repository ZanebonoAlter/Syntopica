package service

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/topicgraph/repository"
)

// ── 回归基线（topic-lane-subject-evidence tasks 5.3） ─────────────────────────
//
// 固定夹具（同一组 section 输入 + 同一套话题定义）跑真实写链路，归属结果与
// **改动前**逐条一致。改动前的口径用两份冻结参照钉住：
//
//   - legacyPlanTopicAssignments：逐字移植本 change 之前的
//     repository.planTopicAssignments（git show 7e88d016:backend-go/internal/
//     topicgraph/repository/daily_report_assignment.go，仅去掉与本测试无关的
//     候选去重参数），是「改动前」的可执行定义——不是手抄的期望值；
//   - 分桶 golden：ClusterTagsLane 在无约束 / 无召回下的分组输出逐组冻结。
//
// 三条零变化同时落在夹具上，并在测试里逐条断言它们确实成立：
//
//	无主体词泳道：话题没有 subject_terms / subject_aliases；
//	无约束泳道：  话题没有约束行，段落 LaneFallback / LanePreferredHits 全空；
//	无供应商变更：段落、标签、话题锚全部是 current-model 的 3 维向量。

// legacyDecision is the pre-change per-section outcome (topicAssignmentDecision
// before laneEvidence / laneRejections existed).
type legacyDecision struct {
	sectionIdx            int
	topicID               uint
	distance              float64
	confidence            string
	laneTier              string
	newCandidateLabel     string
	newCandidateEmbedding string
	topicStatusAtReport   *string
}

func legacyParseVec(s string) []float64 {
	s = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(s, "["), "]"))
	if s == "" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]float64, len(parts))
	for i, p := range parts {
		v, err := strconv.ParseFloat(strings.TrimSpace(p), 64)
		if err != nil {
			return nil
		}
		out[i] = v
	}
	return out
}

func legacyCosine(a, b []float64) float64 {
	if len(a) == 0 || len(b) == 0 || len(a) != len(b) {
		return math.MaxFloat64
	}
	var dot, na, nb float64
	for i := range a {
		dot += a[i] * b[i]
		na += a[i] * a[i]
		nb += b[i] * b[i]
	}
	if na == 0 || nb == 0 {
		return math.MaxFloat64
	}
	return 1 - dot/(math.Sqrt(na)*math.Sqrt(nb))
}

func legacyAnchorVec(t repository.BoardPersistentTopic) []float64 {
	if v := legacyParseVec(t.Centroid); len(v) > 0 {
		return v
	}
	return legacyParseVec(t.Embedding)
}

// legacyPlanTopicAssignments is planTopicAssignments as it was before
// topic-lane-subject-evidence (lane outcome → confidence/distance mapping; no
// section re-review, no landing). Keep it verbatim: it is the baseline.
func legacyPlanTopicAssignments(sections []repository.DailyReportSection, existingTopics []repository.BoardPersistentTopic, today time.Time) []legacyDecision {
	type anchor struct {
		id     uint
		vec    []float64
		status string
	}
	var anchors []anchor
	byID := make(map[uint]anchor)
	for _, t := range existingTopics {
		if v := legacyAnchorVec(t); len(v) > 0 {
			a := anchor{t.ID, v, t.Status}
			anchors = append(anchors, a)
			byID[a.id] = a
		}
	}
	nearest := func(vec []float64) float64 {
		best := math.MaxFloat64
		for _, a := range anchors {
			if d := legacyCosine(vec, a.vec); d < best {
				best = d
			}
		}
		return best
	}
	out := make([]legacyDecision, 0, len(sections))
	for i := range sections {
		sec := &sections[i]
		vec := legacyParseVec(sec.Embedding)
		if len(vec) == 0 {
			out = append(out, legacyDecision{sectionIdx: i, confidence: repository.TopicConfUnmatched, laneTier: sec.LaneTier})
			continue
		}
		if (sec.LaneTier == "l1_direct" || sec.LaneTier == "l2_llm") && sec.MatchedTopicID != nil {
			if a, ok := byID[*sec.MatchedTopicID]; ok {
				status := a.status
				out = append(out, legacyDecision{
					sectionIdx: i, topicID: a.id, distance: legacyCosine(vec, a.vec),
					confidence: repository.TopicConfAnchorHit, laneTier: sec.LaneTier, topicStatusAtReport: &status,
				})
				continue
			}
		}
		status := repository.TopicStatusCandidate
		out = append(out, legacyDecision{
			sectionIdx: i, distance: nearest(vec),
			confidence: repository.TopicConfAutoNew, laneTier: "l3_new",
			newCandidateLabel: sec.ClusterLabel, newCandidateEmbedding: sec.Embedding,
			topicStatusAtReport: &status,
		})
	}
	return out
}

// baselineRow is the comparable form of one section's assignment outcome.
type baselineRow struct {
	clusterIndex int
	label        string
	confidence   string
	laneTier     string
	// topic identifies the landing: "topic:<id>" for anchor_hit, "new:<label>"
	// for auto_new, "none" for unmatched. status is topic_status_at_report
	// (already "candidate" for both an auto_new landing and a candidate lane).
	topic  string
	status string
}

func (d legacyDecision) baselineRow(section repository.DailyReportSection) baselineRow {
	row := baselineRow{clusterIndex: section.ClusterIndex, label: section.ClusterLabel, confidence: d.confidence, laneTier: d.laneTier, topic: "none"}
	if d.topicStatusAtReport != nil {
		row.status = *d.topicStatusAtReport
	}
	switch d.confidence {
	case repository.TopicConfAnchorHit:
		row.topic = fmt.Sprintf("topic:%d", d.topicID)
	case repository.TopicConfAutoNew:
		row.topic = "new:" + d.newCandidateLabel
	}
	return row
}

func TestLegacyLaneConfiguration_AssignmentMatchesPreChangeBaseline(t *testing.T) {
	h := newLaneE2E(t)
	cfg := constraintCfg()
	vec3 := func(deg float64) []float64 {
		r := deg * math.Pi / 180
		return []float64{math.Cos(r), math.Sin(r), 0}
	}

	// ── 话题定义：无主体词、无约束 ──
	laneA := h.createTopic(t, repository.BoardPersistentTopic{Label: "A", Status: repository.TopicStatusActive,
		Embedding: repository.FloatsToPgVector([]float64{1, 0, 0}), Centroid: repository.FloatsToPgVector([]float64{1, 0, 0})})
	laneB := h.createTopic(t, repository.BoardPersistentTopic{Label: "B", Status: repository.TopicStatusActive,
		Embedding: repository.FloatsToPgVector([]float64{0, 1, 0})}) // 首义兜底锚（无质心）
	laneC := h.createTopic(t, repository.BoardPersistentTopic{Label: "C", Status: repository.TopicStatusCandidate,
		Embedding: repository.FloatsToPgVector([]float64{0, 0, 1}), LastSeenDate: h.day.AddDate(0, 0, -1)})
	archived := h.createTopic(t, repository.BoardPersistentTopic{Label: "X", Status: repository.TopicStatusArchived,
		Embedding: repository.FloatsToPgVector([]float64{-1, 0, 0})})
	anchorable, stats, err := h.repo.ListAnchorableTopicsByBoard(h.boardID, h.day, cfg)
	require.NoError(t, err)
	assert.Equal(t, 2, stats.ActiveCount)
	assert.Equal(t, 1, stats.CandidateCount)
	for _, topic := range append(anchorable, archived) {
		assert.Empty(t, topic.SubjectTerms)
		assert.Empty(t, topic.SubjectAliases)
	}

	// ── 无供应商变更：存活标签的向量与段落 / 话题锚同模型同维 ──
	articleLive, liveTags := h.seedArticle(t, "live tags in the same space", []float64{1, 0, 0}, "tag-a", "tag-b")
	articleEmpty, _ := h.seedArticle(t, "no tags", nil)
	require.Len(t, liveTags, 2)

	// ── 分桶输入：只有版块通道，无召回，无约束 ──
	tags := []repository.TagInput{
		{ID: 1, Label: "l1 near A", MatchReason: "weighted"},
		{ID: 2, Label: "l1 near A too", MatchReason: "weighted"},
		{ID: 3, Label: "l2 keep A", MatchReason: "weighted"},
		{ID: 4, Label: "l2 keep B", MatchReason: "weighted"},
		{ID: 9, Label: "l2 switch to A", MatchReason: "weighted"},
		{ID: 5, Label: "l2 new", MatchReason: "weighted"},
		{ID: 6, Label: "l3 far", MatchReason: "weighted"},
		{ID: 7, Label: "l3 no embedding", MatchReason: "weighted"},
	}
	emb := map[uint][]float64{
		1: vec3(0), 2: vec3(10), 3: vec3(40), // A: 0.000 / 0.015 / 0.234
		4: vec3(50), 9: vec3(50), // nearest B (0.234); A at 0.357
		5: {0, 0, 1},  // nearest C (candidate gate → L2)
		6: {-1, 0, 0}, // farther than L2 from every anchor
	}
	previous := clusterChatFn
	t.Cleanup(func() { clusterChatFn = previous })
	clusterChatFn = func(_ context.Context, _, _ string, _ *airouter.JSONSchema, operation string) (string, error) {
		switch operation {
		case "daily_report.decide_l2_tags":
			return `{"decisions":[{"tag_id":3,"decision":"keep"},{"tag_id":4,"decision":"keep"},` +
				`{"tag_id":9,"decision":"switch","target_topic_id":` + fmt.Sprint(laneA.ID) + `},{"tag_id":5,"decision":"new"}]}`, nil
		case "daily_report.cluster_new_narrative":
			return `{"groups":[{"group_name":"far and new","tag_ids":[6,5]},{"group_name":"l3 no embedding","tag_ids":[7]}]}`, nil
		}
		return "", fmt.Errorf("unexpected LLM operation %q", operation)
	}

	groups, err := ClusterTagsLane(context.Background(), tags, anchorable, emb, nil, cfg)
	require.NoError(t, err)

	// ── 分桶 golden（改动前口径下的分组，顺序在内） ──
	type groupRow struct {
		name    string
		tagIDs  []uint
		topicID uint
		lane    string
	}
	project := func(groups []repository.ClusterGroup) []groupRow {
		out := make([]groupRow, 0, len(groups))
		for _, g := range groups {
			row := groupRow{name: g.GroupName, tagIDs: g.TagIDs, lane: g.Lane}
			if g.MatchedTopicID != nil {
				row.topicID = *g.MatchedTopicID
			}
			assert.Empty(t, g.LaneRejections)
			out = append(out, row)
		}
		return out
	}
	assert.Equal(t, []groupRow{
		{name: "", tagIDs: []uint{1, 2, 3, 9}, topicID: laneA.ID, lane: "l1"},
		{name: "", tagIDs: []uint{4}, topicID: laneB.ID, lane: "l2"},
		{name: "far and new", tagIDs: []uint{6, 5}, lane: "l3"},
		{name: "l3 no embedding", tagIDs: []uint{7}, lane: "l3"},
	}, project(groups))

	// ── 段落：四个分组各一段（orchestrator 盖章）+ 三条边界段落 ──
	sections, threads := buildLaneSections(groups, []laneSectionSpec{
		{cluster: 0, title: "A today", embedding: []float64{1, 0, 0}, articles: []uint{articleLive}},
		{cluster: 1, title: "B weak signal", embedding: []float64{0.8, 0.6, 0}}, // d(B)=0.40：改动前照样锚定
		{cluster: 2, title: "far and new", embedding: []float64{0, 0, 1}, articles: []uint{articleEmpty}},
		{cluster: 3, title: "l3 no embedding", embedding: nil},
	})
	// 边界：锚定目标在分桶后被归档（不在可锚定集）/ 落到 candidate 泳道 / 泳道丢了话题。
	sections = append(sections,
		repository.DailyReportSection{ClusterIndex: 4, ClusterLabel: "stale lane", ClusterTagIDs: marshalJSONArray(nil),
			LaneTier: "l2_llm", MatchedTopicID: &archived.ID, Embedding: repository.FloatsToPgVector([]float64{-1, 0, 0}), EmbeddingModel: laneE2EEmbeddingModel},
		repository.DailyReportSection{ClusterIndex: 5, ClusterLabel: "candidate lane", ClusterTagIDs: marshalJSONArray(nil),
			LaneTier: "l2_llm", MatchedTopicID: &laneC.ID, Embedding: repository.FloatsToPgVector([]float64{0, 0, 1}), EmbeddingModel: laneE2EEmbeddingModel},
		repository.DailyReportSection{ClusterIndex: 6, ClusterLabel: "lane lost its topic", ClusterTagIDs: marshalJSONArray(nil),
			LaneTier: "l1_direct", Embedding: repository.FloatsToPgVector([]float64{1, 0, 0}), EmbeddingModel: laneE2EEmbeddingModel},
	)
	threads = append(threads, nil, nil, nil)
	for i := range sections {
		require.Equal(t, i, sections[i].ClusterIndex)
	}

	// ── 无约束泳道：服务层不给任何段落挂回落 / 偏好输入 ──
	prepareLaneFallbacks(sections, groups, tags, anchorable, LaneOption{}, cfg)
	for i := range sections {
		assert.Nil(t, sections[i].LaneFallback, "section %d", sections[i].ClusterLabel)
		assert.Empty(t, sections[i].LanePreferredHits, "section %d", sections[i].ClusterLabel)
	}
	// 标签可解析且与段落同空间（无供应商变更），但无主体词的泳道不消费它们——
	// 落库后在下方核对。

	// ── 改动前口径的期望（同一组 section + 同一套可锚定话题） ──
	expected := legacyPlanTopicAssignments(sections, anchorable, h.day)
	require.Len(t, expected, len(sections))
	expectedRows := make([]baselineRow, 0, len(expected))
	for i, decision := range expected {
		expectedRows = append(expectedRows, decision.baselineRow(sections[i]))
	}

	// ── 真实写链路 ──
	archivedLastSeen := repository.NormalizeReportDate(archived.LastSeenDate)
	report := &repository.BoardDailyReport{SemanticBoardID: h.boardID, PeriodDate: h.day, Status: "completed"}
	require.NoError(t, h.repo.SaveReport(report, sections, threads))

	var rows []repository.DailyReportSection
	require.NoError(t, h.db.Where("report_id = ?", report.ID).Order("cluster_index ASC").Find(&rows).Error)
	require.Len(t, rows, len(sections))
	actualRows := make([]baselineRow, 0, len(rows))
	for i, row := range rows {
		require.Equal(t, i, row.ClusterIndex)
		actual := baselineRow{clusterIndex: row.ClusterIndex, label: row.ClusterLabel, confidence: row.TopicMatchConfidence, laneTier: row.LaneTier, topic: "none"}
		if row.TopicStatusAtReport != nil {
			actual.status = *row.TopicStatusAtReport
		}
		if row.PersistentTopicID != nil {
			var landed repository.BoardPersistentTopic
			require.NoError(t, h.db.First(&landed, *row.PersistentTopicID).Error)
			if expected[i].confidence == repository.TopicConfAutoNew {
				actual.topic = "new:" + landed.Label
				// 改动前 auto_new 开出的 candidate 形状：标签 / 向量 / 首见日 / 计数。
				assert.Equal(t, repository.TopicStatusCandidate, landed.Status, "cluster %d", row.ClusterIndex)
				assert.Equal(t, expected[i].newCandidateLabel, landed.Label, "cluster %d", row.ClusterIndex)
				assertVecLiteralEqual(t, expected[i].newCandidateEmbedding, landed.Embedding, "cluster %d", row.ClusterIndex)
				assert.Equal(t, h.day, repository.NormalizeReportDate(landed.FirstSeenDate), "cluster %d", row.ClusterIndex)
				assert.Equal(t, h.day, repository.NormalizeReportDate(landed.LastSeenDate), "cluster %d", row.ClusterIndex)
				assert.Equal(t, 1, landed.HitCount, "cluster %d", row.ClusterIndex)
				assert.Equal(t, 1, landed.ConsecutiveHits, "cluster %d", row.ClusterIndex)
			} else {
				actual.topic = fmt.Sprintf("topic:%d", landed.ID)
			}
		}
		actualRows = append(actualRows, actual)

		// Numeric distance is compared apart from the key set (float round-trip).
		assert.InDelta(t, expected[i].distance, row.TopicMatchDistance, 1e-9, "cluster %d distance", row.ClusterIndex)

		// The new evidence column is purely additive on legacy lanes: anchored
		// rows carry the inert "subject_not_configured" snapshot, every other
		// row carries nothing; no landing / rejection / tiebreak is ever written.
		if expected[i].confidence == repository.TopicConfAnchorHit {
			evidence := decodeLaneEvidence(t, row.LaneMembershipEvidence)
			assert.Equal(t, expected[i].topicID, evidence.CandidateTopicID, "cluster %d", row.ClusterIndex)
			assert.Empty(t, evidence.RejectedAt)
			assert.Empty(t, evidence.Landing)
			assert.Nil(t, evidence.Tiebreak)
			assert.Equal(t, "indeterminate", evidence.Section.Subject.State, "cluster %d", row.ClusterIndex)
			assert.Equal(t, "subject_not_configured", evidence.Section.Subject.Reason, "cluster %d", row.ClusterIndex)
			assert.Nil(t, evidence.Section.Subject.Ratio, "cluster %d", row.ClusterIndex)
		} else {
			assert.Empty(t, string(row.LaneMembershipEvidence), "cluster %d: legacy rows carry no evidence", row.ClusterIndex)
		}
	}

	// ── 结果集合完全相等（不做模糊比较）：逐条 + 排序后的集合 ──
	assert.Equal(t, expectedRows, actualRows)
	keys := func(rows []baselineRow) []string {
		out := make([]string, 0, len(rows))
		for _, r := range rows {
			out = append(out, fmt.Sprintf("%d|%s|%s|%s|%s|%s", r.clusterIndex, r.label, r.confidence, r.laneTier, r.topic, r.status))
		}
		sort.Strings(out)
		return out
	}
	assert.Equal(t, keys(expectedRows), keys(actualRows))

	// 标签确实可解析且与段落同空间——只是无主体词的泳道不消费它们。
	resolved, err := h.repo.ResolveSectionValidTagIDs([]uint{rows[0].ID})
	require.NoError(t, err)
	assert.Equal(t, liveTags, resolved[rows[0].ID])

	// ── 生命周期计数是改动前就有的归属副产品：命中一次（同日多段只记一次） ──
	for _, tc := range []struct {
		topic       repository.BoardPersistentTopic
		hit, consec int
		lastSeen    time.Time
	}{
		{laneA, 2, 1, h.day}, {laneB, 2, 1, h.day}, {laneC, 2, 1, h.day}, {archived, 1, 0, archivedLastSeen},
	} {
		var topic repository.BoardPersistentTopic
		require.NoError(t, h.db.First(&topic, tc.topic.ID).Error)
		assert.Equal(t, tc.hit, topic.HitCount, "topic %s hit_count", tc.topic.Label)
		assert.Equal(t, tc.consec, topic.ConsecutiveHits, "topic %s consecutive_hits", tc.topic.Label)
		assert.Equal(t, tc.lastSeen, repository.NormalizeReportDate(topic.LastSeenDate), "topic %s last_seen", tc.topic.Label)
		assert.Equal(t, tc.topic.Status, topic.Status, "topic %s status", tc.topic.Label)
	}
	assert.Empty(t, h.logRecords(t, "daily_report_lane_fallback"), "legacy lanes never fall back")
	assert.Empty(t, h.logRecords(t, "daily_report_lane_no_landing"), "legacy lanes never drop a landing")
}

// assertVecLiteralEqual compares two pgvector literals element-wise.
func assertVecLiteralEqual(t *testing.T, expected, actual string, msgAndArgs ...any) {
	t.Helper()
	want := legacyParseVec(expected)
	require.NotNil(t, want)
	got := legacyParseVec(actual)
	require.NotNil(t, got)
	require.Len(t, got, len(want))
	for i := range want {
		assert.InDelta(t, want[i], got[i], 1e-6, msgAndArgs...)
	}
}
