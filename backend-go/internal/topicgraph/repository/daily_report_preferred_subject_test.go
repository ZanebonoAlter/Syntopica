package repository

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ── preferred 仲裁 × 主体证据（change topic-lane-subject-evidence，10361 回归）────
//
// 生产实例：report 1740 / section 10361，主泳道 502 未配主体词，靠 preferred 仲裁被推进
// 配了「DeepSeek」的泳道 2888，落库 no_valid_tags。两个漏洞叠加：
//   ① sectionsWithLaneSubject 不看 LanePreferredHits → 挑战者拿 nil 标签算主体证据；
//   ② arbitratePrimaryWithPreferred 用 passes() 放行 indeterminate → 挑战者照样赢。
// 本文件两条都钉死：选段必须包含只被 preferred 命中的段；挑战者主体不成立就不得赢。

// productionTiebreakFixture mirrors 10361: lane 1 (primary, no subject words) at
// 0.140, lane 2 (preferred challenger, subject「DeepSeek」) at 0.145 — inside the
// default 0.01 arbitration window. Both pass the 0.30 range gate.
func productionTiebreakFixture(t *testing.T) (section DailyReportSection, topics []BoardPersistentTopic) {
	t.Helper()
	section, topics = tiebreakFixture(t, 0.140, 0.145)
	topics[1].SubjectTerms = []string{"DeepSeek"}
	section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"DeepSeek Harness"}}}
	return section, topics
}

// TestSectionsWithLaneSubject_IncludesPreferredHitLane pins ①: a section whose
// matched lane has no subject words but whose preferred hit points at a lane
// that does must be selected for tag resolution — the challenger's subject
// evidence is judged on this section's tags.
func TestSectionsWithLaneSubject_IncludesPreferredHitLane(t *testing.T) {
	topics := []BoardPersistentTopic{
		{ID: 1, Status: TopicStatusActive},                        // primary, no subject words
		{ID: 2, Status: TopicStatusActive, SubjectTerms: []string{"DeepSeek"}},
		{ID: 3, Status: TopicStatusActive, SubjectTerms: []string{"智谱"}, SubjectAliases: []string{"GLM"}}, // aliases only count on top of a term
		{ID: 4, Status: TopicStatusActive}, // preferred hit on a lane without subject words
	}
	primary := uint(1)
	section := func(id uint, hits []LanePreferredHit) DailyReportSection {
		return DailyReportSection{ID: id, LaneTier: "l2_llm", MatchedTopicID: &primary, LanePreferredHits: hits}
	}
	sections := []DailyReportSection{
		section(10, []LanePreferredHit{{TopicID: 2, Terms: []string{"DeepSeek"}}}), // term hit
		section(11, []LanePreferredHit{{TopicID: 3, Terms: []string{"GLM"}}}),      // alias hit
		section(12, []LanePreferredHit{{TopicID: 4, Terms: []string{"模型发布"}}}), // lane without subject words → no
		section(13, nil), // no preferred hit → unchanged
	}

	ids := sectionsWithLaneSubject(sections, topics)
	assert.ElementsMatch(t, []uint{10, 11}, ids)
}

// TestPreferredTiebreak_IndeterminateChallengerCannotWin pins ② on the 10361
// geometry: whichever way the challenger's subject ends up indeterminate, it
// must not take the section from the matched candidate that passed admission.
// The matched candidate's own evidence is untouched (no subject words → its
// snapshot stays subject_not_configured / range passed, exactly as before).
func TestPreferredTiebreak_IndeterminateChallengerCannotWin(t *testing.T) {
	cases := []struct {
		name   string
		patch  func(*DailyReportSection, *[]BoardPersistentTopic)
		tags   map[uint][]laneSubjectTag
		reason string // what the challenger's evidence WOULD have said
	}{
		{"no tags resolved → no_valid_tags (the 10361 write)",
			func(*DailyReportSection, *[]BoardPersistentTopic) {}, nil, "no_valid_tags"},
		{"challenger has no subject words → subject_not_configured",
			func(_ *DailyReportSection, topics *[]BoardPersistentTopic) { (*topics)[1].SubjectTerms = nil },
			map[uint][]laneSubjectTag{10: {{ID: 3, Label: "DeepSeek"}}}, "subject_not_configured"},
		{"tags outside the section's vector space → cross_vector_space",
			func(s *DailyReportSection, _ *[]BoardPersistentTopic) { s.EmbeddingModel = "text-v3" },
			map[uint][]laneSubjectTag{10: {{ID: 3, Label: "DeepSeek", Model: "other-model"}}}, "cross_vector_space"},
		{"tags present but none hit the subject → not_established",
			func(*DailyReportSection, *[]BoardPersistentTopic) {},
			map[uint][]laneSubjectTag{10: {{ID: 318341, Label: "开源模型"}, {ID: 318342, Label: "推理成本"}}}, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := DefaultPersistentTopicConfig()
			section, topics := productionTiebreakFixture(t)
			tc.patch(&section, &topics)

			// What the challenger's subject evidence looks like with these inputs —
			// the case must really exercise the indeterminate / not_established branch.
			vec, _ := repoParsePgVector(section.Embedding)
			challenger := parseTopicAnchors(topics)[1]
			challengerEvidence := evaluateLaneAdmission(cosineDistance(vec, challenger.Anchor), tc.tags[10], challenger.SubjectPatterns,
				laneVectorSpace{model: section.EmbeddingModel, dimension: len(vec)}, laneSectionTitle(&section), cfg)
			require.True(t, challengerEvidence.RangePassed, "挑战者范围证据要通过，主体才是唯一拒因")
			if tc.reason != "" {
				assert.Equal(t, laneSubjectIndeterminate, challengerEvidence.Subject.State)
				assert.Equal(t, tc.reason, challengerEvidence.Subject.Reason)
			} else {
				assert.Equal(t, laneSubjectNotEstablished, challengerEvidence.Subject.State)
			}

			decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), tc.tags)
			require.Len(t, decisions, 1)
			d := decisions[0]
			assert.Equal(t, uint(1), d.topicID, "挑战者主体不成立 → 段落留在已通过准入的 matched 候选")
			assert.Equal(t, TopicConfAnchorHit, d.confidence)
			anchorA, _ := repoParsePgVector(topics[0].Centroid)
			assert.Equal(t, cosineDistance(vec, anchorA), d.distance, "入库距离 = 到主泳道锚的真实距离")
			require.NotNil(t, d.laneEvidence)
			assert.Equal(t, uint(1), d.laneEvidence.CandidateTopicID)
			assert.Nil(t, d.laneEvidence.Tiebreak, "未改写归属 SHALL NOT 留仲裁记录")
			assert.Empty(t, d.laneEvidence.RejectedAt)
			assert.Equal(t, laneSubjectIndeterminate, d.laneEvidence.Section.Subject.State)
			assert.Equal(t, "subject_not_configured", d.laneEvidence.Section.Subject.Reason, "主泳道自己的证据按原逻辑，不受挑战者影响")
		})
	}
}

// TestPreferredTiebreak_EstablishedChallengerWins guards ② against
// over-tightening: once the challenger's subject is established on real tags,
// the arbitration still moves the section and records the trail verbatim.
func TestPreferredTiebreak_EstablishedChallengerWins(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	section, topics := productionTiebreakFixture(t)
	// The 10361 tags — had one of them been a DeepSeek tag, the move to 2888
	// would have been legitimate; the geometry below says exactly that.
	tags := map[uint][]laneSubjectTag{10: {{ID: 318341, Label: "DeepSeek Harness"}, {ID: 318342, Label: "推理成本"}}}

	decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), tags)
	require.Len(t, decisions, 1)
	d := decisions[0]
	assert.Equal(t, uint(2), d.topicID)
	assert.Equal(t, TopicConfAnchorHit, d.confidence)
	assert.Equal(t, "l2_llm", d.laneTier)

	vec, _ := repoParsePgVector(section.Embedding)
	anchorB, _ := repoParsePgVector(topics[1].Centroid)
	anchorA, _ := repoParsePgVector(topics[0].Centroid)
	trueB, trueA := cosineDistance(vec, anchorB), cosineDistance(vec, anchorA)
	assert.Equal(t, trueB, d.distance, "入库距离 = 到 B 锚的真实距离，未被改写")

	require.NotNil(t, d.laneEvidence)
	assert.Equal(t, uint(2), d.laneEvidence.CandidateTopicID)
	assert.Equal(t, laneSubjectEstablished, d.laneEvidence.Section.Subject.State)
	require.Len(t, d.laneEvidence.Section.Subject.MatchedTags, 1)
	assert.Equal(t, "DeepSeek Harness", d.laneEvidence.Section.Subject.MatchedTags[0].Label, "命中的是标签本身，不是模式词")
	assert.Equal(t, trueB, *d.laneEvidence.Section.RangeDistance)
	assert.Empty(t, d.laneEvidence.Landing, "仲裁路径的快照不带 Landing")

	record := d.laneEvidence.Tiebreak
	require.NotNil(t, record)
	assert.Equal(t, laneTiebreakReasonPreferred, record.Reason)
	assert.Equal(t, uint(2), record.WinnerTopicID)
	assert.Equal(t, uint(1), record.LoserTopicID)
	assert.Equal(t, trueB, record.WinnerDistance)
	assert.Equal(t, trueA, record.LoserDistance)
	assert.Equal(t, []string{"DeepSeek Harness"}, record.PreferredTerms)
}

// TestPreferredTiebreak_NoSubjectNoHitUnchanged is the byte-for-byte
// regression: a section on a lane without subject words and without any
// preferred hit is not selected for tag resolution, and its decision is
// exactly what it was before — even if tags happen to be resolved for it.
func TestPreferredTiebreak_NoSubjectNoHitUnchanged(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	section, topics := tiebreakFixture(t, 0.140, 0.145)
	assert.Empty(t, sectionsWithLaneSubject([]DailyReportSection{section}, topics), "无主体词、无 preferred 命中 → 不选段，不查标签")

	vec, _ := repoParsePgVector(section.Embedding)
	anchorA, _ := repoParsePgVector(topics[0].Centroid)
	trueA := cosineDistance(vec, anchorA)
	expected := &laneMembershipSnapshot{
		CandidateTopicID: 1,
		Section: laneAdmissionEvidence{
			RangeDistance: &trueA, RangePassed: true,
			Subject: laneSubjectEvidence{State: laneSubjectIndeterminate, Reason: "subject_not_configured", MatchedTags: []laneSubjectTag{}},
		},
	}

	for _, name := range []string{"no tags", "tags resolved anyway"} {
		t.Run(name, func(t *testing.T) {
			var tags map[uint][]laneSubjectTag
			if name != "no tags" {
				tags = map[uint][]laneSubjectTag{10: {{ID: 3, Label: "DeepSeek"}}}
			}
			decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), tags)
			require.Len(t, decisions, 1)
			d := decisions[0]
			assert.Equal(t, uint(1), d.topicID)
			assert.Equal(t, TopicConfAnchorHit, d.confidence)
			assert.Equal(t, "l2_llm", d.laneTier)
			assert.Equal(t, trueA, d.distance)
			assert.Equal(t, topicStatusPtr(TopicStatusActive), d.topicStatusAtReport)
			assert.Equal(t, expected, d.laneEvidence, "快照逐字段与改前一致")
			raw, err := json.Marshal(d.laneEvidence)
			require.NoError(t, err)
			// 落库列 lane_membership_evidence 就是这段 JSON；距离用同一个渲染器出，避免手拼浮点格式。
			dist, err := json.Marshal(trueA)
			require.NoError(t, err)
			assert.JSONEq(t, `{"candidate_topic_id":1,"section":{"range_distance":`+string(dist)+
				`,"range_passed":true,"subject":{"state":"indeterminate","reason":"subject_not_configured","ratio":null,"matched_tags":[]}}}`,
				string(raw), "落库列的 JSON（rejected_group 为 nil 时 omitempty 省略）")
		})
	}
}

// TestLaneLandingLogsPreferredTiebreak pins ③: the arbitration path (snapshot
// without Landing) used to leave no log line at all. A tiebreak now always
// emits daily_report_lane_preferred_tiebreak with the record's fields; a
// decision the arbitration did not touch emits none.
func TestLaneLandingLogsPreferredTiebreak(t *testing.T) {
	var buf bytes.Buffer
	original := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(original) })
	day := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	type record struct {
		Msg            string   `json:"msg"`
		BoardID        uint     `json:"board_id"`
		ReportDate     string   `json:"report_date"`
		SectionID      uint     `json:"section_id"`
		WinnerTopicID  uint     `json:"winner_topic_id"`
		LoserTopicID   uint     `json:"loser_topic_id"`
		WinnerDistance float64  `json:"winner_distance"`
		LoserDistance  float64  `json:"loser_distance"`
		PreferredTerms []string `json:"preferred_terms"`
	}
	lines := func() []record {
		var out []record
		for _, line := range bytes.Split(bytes.TrimSpace(buf.Bytes()), []byte("\n")) {
			if len(line) == 0 {
				continue
			}
			var r record
			require.NoError(t, json.Unmarshal(line, &r), string(line))
			out = append(out, r)
		}
		return out
	}

	section, topics := productionTiebreakFixture(t)
	decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), day,
		map[uint][]laneSubjectTag{10: {{ID: 318341, Label: "DeepSeek Harness"}}})
	require.Len(t, decisions, 1)
	require.NotNil(t, decisions[0].laneEvidence.Tiebreak)

	logLaneLanding(1740, day, section, decisions[0])
	got := lines()
	require.Len(t, got, 1)
	assert.Equal(t, "daily_report_lane_preferred_tiebreak", got[0].Msg)
	assert.Equal(t, uint(1740), got[0].BoardID)
	assert.Equal(t, "2026-12-05", got[0].ReportDate)
	assert.Equal(t, uint(10), got[0].SectionID)
	assert.Equal(t, uint(2), got[0].WinnerTopicID)
	assert.Equal(t, uint(1), got[0].LoserTopicID)
	assert.InDelta(t, 0.145, got[0].WinnerDistance, 1e-5)
	assert.InDelta(t, 0.140, got[0].LoserDistance, 1e-5)
	assert.Equal(t, []string{"DeepSeek Harness"}, got[0].PreferredTerms)

	// No arbitration → no tiebreak line (and no landing line on this path).
	buf.Reset()
	section, topics = productionTiebreakFixture(t)
	section.LanePreferredHits = nil
	decisions = planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), day, nil)
	require.Len(t, decisions, 1)
	require.Nil(t, decisions[0].laneEvidence.Tiebreak)
	logLaneLanding(1740, day, section, decisions[0])
	assert.Empty(t, lines(), "仲裁未发生 SHALL NOT 出 tiebreak 日志")

	// alternateLane path: the tiebreak line comes on top of its landing line.
	buf.Reset()
	alt := DailyReportSection{ID: 10, LaneTier: "l3_new", Embedding: section.Embedding, ClusterLabel: section.ClusterLabel,
		LaneFallback: &LaneFallbackOptions{Rejections: []LaneRejection{{TopicID: 3, Reason: "l2_new"}}, ConstraintPassedIDs: []uint{1, 2}},
		LanePreferredHits: []LanePreferredHit{{TopicID: 2, Terms: []string{"DeepSeek Harness"}}},
	}
	topics[0].SubjectTerms = []string{"DeepSeek"}
	decisions = planTopicAssignments([]DailyReportSection{alt}, topics, DefaultPersistentTopicConfig(), day,
		map[uint][]laneSubjectTag{10: {{ID: 318341, Label: "DeepSeek Harness"}}})
	require.Len(t, decisions, 1)
	require.NotNil(t, decisions[0].laneEvidence.Tiebreak)
	logLaneLanding(1740, day, alt, decisions[0])
	msgs := make([]string, 0, 2)
	for _, r := range lines() {
		msgs = append(msgs, r.Msg)
	}
	assert.Equal(t, []string{"daily_report_lane_preferred_tiebreak", "daily_report_lane_fallback"}, msgs)
}
