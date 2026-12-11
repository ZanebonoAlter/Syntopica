package repository

import (
	"encoding/json"
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ── preferred 同距仲裁（topic-lane-subject-evidence task 4.1, design D7）────
//
// 纯函数测试：planTopicAssignments 不碰库。两条候选话题的范围证据差距小于
// preferred_tiebreak_margin（默认 0.01）时，section 标签命中 preferred 约束的一方
// 优先；差距超窗 / 无 preferred 命中 / 挑战者不合格时结论与改动前逐字一致；入库
// 距离永远是到所归话题锚的真实距离，仲裁不改写任何数值。

// unitAtAngle renders a 2-D unit vector at the given angle as a pgvector literal.
func unitAtAngle(rad float64) string {
	return FloatsToPgVector([]float64{math.Cos(rad), math.Sin(rad)})
}

// tiebreakFixture builds the spec scenario geometry: lane A at angle 0, the
// section at distance dA from A, lane B at distance dB from the section.
// Every distance is a cosine distance between unit vectors, so the numbers
// are exactly the scenario's 0.140 / 0.145 (or 0.080 / 0.200).
func tiebreakFixture(t *testing.T, dA, dB float64) (section DailyReportSection, topics []BoardPersistentTopic) {
	t.Helper()
	thetaS := math.Acos(1 - dA)
	topics = []BoardPersistentTopic{
		{ID: 1, Status: TopicStatusActive, Centroid: FloatsToPgVector([]float64{1, 0})},
		{ID: 2, Status: TopicStatusActive, Centroid: unitAtAngle(thetaS + math.Acos(1-dB))},
	}
	section = DailyReportSection{
		ID: 10, LaneTier: "l2_llm", Embedding: unitAtAngle(thetaS), ClusterLabel: "真主党与以军交火",
		MatchedTopicID: &topics[0].ID,
	}
	// Sanity: the fixture reproduces the scenario's range evidence.
	vec, err := repoParsePgVector(section.Embedding)
	require.NoError(t, err)
	for _, tc := range []struct {
		topic BoardPersistentTopic
		want  float64
	}{{topics[0], dA}, {topics[1], dB}} {
		anchor, err := repoParsePgVector(tc.topic.Centroid)
		require.NoError(t, err)
		assert.InDelta(t, tc.want, cosineDistance(vec, anchor), 1e-5, "fixture distance to topic %d", tc.topic.ID)
	}
	return section, topics
}

// TestPreferredTiebreak_ArbitratesWithinWindow covers spec scenario「preferred 命中在
// 同距仲裁中生效」: A=0.140 / B=0.145, B's preferred constraint hit → B wins, the
// record says so, and the stored distance is B's real distance (never adjusted).
// B must also establish its subject on the section's tags: a preferred hit alone
// never takes a section from a matched candidate that passed (see
// TestPreferredTiebreak_IndeterminateChallengerCannotWin).
func TestPreferredTiebreak_ArbitratesWithinWindow(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	require.InDelta(t, 0.01, cfg.PreferredTiebreakMargin, 1e-12, "默认仲裁窗口 0.01")
	section, topics := tiebreakFixture(t, 0.140, 0.145)
	topics[1].SubjectTerms = []string{"真主党"}
	section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}
	tags := map[uint][]laneSubjectTag{10: {{ID: 3, Label: "真主党"}, {ID: 4, Label: "以军"}}}

	decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), tags)
	require.Len(t, decisions, 1)
	d := decisions[0]
	assert.Equal(t, TopicConfAnchorHit, d.confidence)
	assert.Equal(t, uint(2), d.topicID, "差距 0.005 < margin → 命中 preferred 的泳道 B 优先")

	vec, err := repoParsePgVector(section.Embedding)
	require.NoError(t, err)
	anchorB, err := repoParsePgVector(topics[1].Centroid)
	require.NoError(t, err)
	anchorA, err := repoParsePgVector(topics[0].Centroid)
	require.NoError(t, err)
	trueB, trueA := cosineDistance(vec, anchorB), cosineDistance(vec, anchorA)

	// 入库距离 = 到所归话题锚的真实距离，未被改写（没有减偏好加成）。
	assert.Equal(t, trueB, d.distance, "入库距离 SHALL 是到 B 锚的真实距离")
	assert.InDelta(t, 0.145, d.distance, 1e-5)
	require.NotNil(t, d.laneEvidence)
	assert.Equal(t, uint(2), d.laneEvidence.CandidateTopicID)
	require.NotNil(t, d.laneEvidence.Section.RangeDistance)
	assert.Equal(t, trueB, *d.laneEvidence.Section.RangeDistance)
	assert.Equal(t, "l2_llm", d.laneTier, "仲裁不改写 lane_tier")

	// 判定记录注明「同距仲裁命中 preferred」，两侧距离原值留痕。
	record := d.laneEvidence.Tiebreak
	require.NotNil(t, record, "判定记录 SHALL 注明同距仲裁")
	assert.Equal(t, laneTiebreakReasonPreferred, record.Reason)
	assert.Equal(t, "同距仲裁命中 preferred", record.Note)
	assert.Equal(t, uint(2), record.WinnerTopicID)
	assert.Equal(t, uint(1), record.LoserTopicID)
	assert.Equal(t, trueB, record.WinnerDistance)
	assert.Equal(t, trueA, record.LoserDistance)
	assert.InDelta(t, 0.140, record.LoserDistance, 1e-5)
	assert.InDelta(t, 0.01, record.Margin, 1e-12)
	assert.Equal(t, []string{"真主党"}, record.PreferredTerms)

	// 快照可序列化（落 lane_membership_evidence 列）。
	raw, err := json.Marshal(d.laneEvidence)
	require.NoError(t, err)
	assert.Contains(t, string(raw), `"tiebreak"`)
	assert.Contains(t, string(raw), "同距仲裁命中 preferred")
}

// TestPreferredTiebreak_ClearGapKeepsNearest covers spec scenario「preferred 不改变
// 明显差距的归属」: A=0.080 / B=0.200 with B's preferred hit → A keeps the section
// and no arbitration record is written.
func TestPreferredTiebreak_ClearGapKeepsNearest(t *testing.T) {
	section, topics := tiebreakFixture(t, 0.080, 0.200)
	section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}

	decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), time.Now(), nil)
	require.Len(t, decisions, 1)
	d := decisions[0]
	assert.Equal(t, uint(1), d.topicID, "差距 0.12 超出仲裁窗口 → 结论不变")
	vec, err := repoParsePgVector(section.Embedding)
	require.NoError(t, err)
	anchorA, err := repoParsePgVector(topics[0].Centroid)
	require.NoError(t, err)
	assert.Equal(t, cosineDistance(vec, anchorA), d.distance)
	require.NotNil(t, d.laneEvidence)
	assert.Nil(t, d.laneEvidence.Tiebreak, "无仲裁 SHALL NOT 留仲裁记录")
}

// TestPreferredTiebreak_WindowBoundary pins the strict "< margin" rule on the
// picker with explicit, exactly representable distances (the pgvector fixture
// rounds to 6 decimals, and 0.01 is not a binary fraction, so an exact-equal
// gap cannot be built through either): a gap of exactly the margin is outside
// the window, a hair inside is not, and a wider ai_settings window includes it.
func TestPreferredTiebreak_WindowBoundary(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	cfg.PreferredTiebreakMargin = 0.0078125 // 1/128, exact in binary
	cands := func(a, b float64) []laneRangeCandidate {
		return []laneRangeCandidate{
			{anchor: topicAnchor{ID: 1, Status: TopicStatusActive}, distance: a},
			{anchor: topicAnchor{ID: 2, Status: TopicStatusActive}, distance: b},
		}
	}
	hits := []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}

	winner, record := pickLaneCandidate(cands(0.5, 0.5078125), hits, cfg)
	assert.Equal(t, uint(1), winner.anchor.ID, "差距 == margin 不算同距")
	assert.Nil(t, record)

	winner, record = pickLaneCandidate(cands(0.5, 0.507), hits, cfg)
	assert.Equal(t, uint(2), winner.anchor.ID, "差距 < margin → 仲裁生效")
	require.NotNil(t, record)
	assert.InDelta(t, 0.0078125, record.Margin, 1e-12)

	// ai_settings override widens the window: the same gap now arbitrates.
	cfg.PreferredTiebreakMargin = 0.015625 // 1/64
	winner, record = pickLaneCandidate(cands(0.5, 0.5078125), hits, cfg)
	assert.Equal(t, uint(2), winner.anchor.ID)
	require.NotNil(t, record)
	assert.InDelta(t, 0.015625, record.Margin, 1e-12)
}

// TestPreferredTiebreak_ChallengerNearerWithinWindow: the matched candidate was
// chosen at tag level; at section level the preferred lane may be the nearer
// one. Inside the window that is still a 同距仲裁 and the trail records the
// matched candidate as the loser.
func TestPreferredTiebreak_ChallengerNearerWithinWindow(t *testing.T) {
	section, topics := tiebreakFixture(t, 0.145, 0.140)
	topics[1].SubjectTerms = []string{"真主党"}
	section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}
	tags := map[uint][]laneSubjectTag{10: {{ID: 3, Label: "真主党"}}}

	decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), time.Now(), tags)
	require.Len(t, decisions, 1)
	d := decisions[0]
	assert.Equal(t, uint(2), d.topicID)
	require.NotNil(t, d.laneEvidence.Tiebreak)
	assert.Equal(t, uint(1), d.laneEvidence.Tiebreak.LoserTopicID, "matched 候选落败也要留痕")
}

// TestPreferredTiebreak_NoChangeWithoutHit: a section that hits no preferred
// constraint keeps the legacy decision byte for byte, and a matched candidate
// that already hits its own preferred constraint is never challenged.
func TestPreferredTiebreak_NoChangeWithoutHit(t *testing.T) {
	for _, name := range []string{"no preferred hit at all", "matched candidate already hits its own preferred"} {
		t.Run(name, func(t *testing.T) {
			section, topics := tiebreakFixture(t, 0.140, 0.145)
			switch name {
			case "no preferred hit at all":
				section.LanePreferredHits = nil
			default:
				section.LanePreferredHits = []LanePreferredHit{{TopicID: 1, Terms: []string{"以色列"}}, {TopicID: 2, Terms: []string{"真主党"}}}
			}
			decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), time.Now(), nil)
			require.Len(t, decisions, 1)
			assert.Equal(t, uint(1), decisions[0].topicID)
			require.NotNil(t, decisions[0].laneEvidence)
			assert.Nil(t, decisions[0].laneEvidence.Tiebreak)
		})
	}
}

// TestPreferredTiebreak_IneligibleChallenger: the candidate gate and the vacuum
// flag are not bypassed by the arbitration, and a challenger failing its own
// admission (range / subject) cannot take the section.
func TestPreferredTiebreak_IneligibleChallenger(t *testing.T) {
	cases := []struct {
		name  string
		patch func(*BoardPersistentTopic)
		tags  map[uint][]laneSubjectTag
	}{
		{"candidate lane under the L1 gate", func(t *BoardPersistentTopic) { t.Status = TopicStatusCandidate }, nil},
		{"vacuum lane", func(t *BoardPersistentTopic) { t.IsVacuum = true }, nil},
		{"challenger subject not established", func(t *BoardPersistentTopic) { t.SubjectTerms = []string{"黎巴嫩"} },
			map[uint][]laneSubjectTag{10: {{ID: 3, Label: "真主党"}, {ID: 4, Label: "以军"}}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			section, topics := tiebreakFixture(t, 0.140, 0.145)
			tc.patch(&topics[1])
			section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}
			decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), time.Now(), tc.tags)
			require.Len(t, decisions, 1)
			assert.Equal(t, uint(1), decisions[0].topicID)
			assert.Nil(t, decisions[0].laneEvidence.Tiebreak)
		})
	}
}

// TestPreferredTiebreak_ZeroMarginDisables: ai_settings override 0 is a kill
// switch for the arbitration.
func TestPreferredTiebreak_ZeroMarginDisables(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	cfg.PreferredTiebreakMargin = 0
	section, topics := tiebreakFixture(t, 0.140, 0.145)
	section.LanePreferredHits = []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}
	decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), nil)
	require.Len(t, decisions, 1)
	assert.Equal(t, uint(1), decisions[0].topicID)
	assert.Nil(t, decisions[0].laneEvidence.Tiebreak)
}

// TestAlternateLanePreferredTiebreak: the unanchored path picks among
// constraint-passing lanes by range evidence; the same arbitration applies there.
func TestAlternateLanePreferredTiebreak(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	new := func(dA, dB float64, hits []LanePreferredHit) DailyReportSection {
		section, _ := tiebreakFixture(t, dA, dB)
		section.LaneTier = "l3_new"
		section.MatchedTopicID = nil
		section.LaneFallback = &LaneFallbackOptions{
			Rejections:          []LaneRejection{{TopicID: 3, Reason: "l2_new"}},
			ConstraintPassedIDs: []uint{1, 2},
		}
		section.LanePreferredHits = hits
		return section
	}
	topics := func(dA, dB float64) []BoardPersistentTopic {
		_, t := tiebreakFixture(t, dA, dB)
		for i := range t {
			t[i].SubjectTerms = []string{"真主党"} // alternate lanes require established subject
		}
		return t
	}
	tags := map[uint][]laneSubjectTag{10: {{ID: 3, Label: "真主党"}, {ID: 4, Label: "以军"}}}

	section := new(0.140, 0.145, []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}})
	decisions := planTopicAssignments([]DailyReportSection{section}, topics(0.140, 0.145), cfg, time.Now(), tags)
	require.Len(t, decisions, 1)
	d := decisions[0]
	assert.Equal(t, TopicConfAnchorHit, d.confidence)
	assert.Equal(t, uint(2), d.topicID, "两条都通过准入、差距 0.005 → 命中 preferred 的泳道优先")
	assert.Equal(t, laneLandingOther, d.laneEvidence.Landing)
	require.NotNil(t, d.laneEvidence.Tiebreak)
	assert.Equal(t, uint(1), d.laneEvidence.Tiebreak.LoserTopicID)
	vec, _ := repoParsePgVector(section.Embedding)
	anchorB, _ := repoParsePgVector(topics(0.140, 0.145)[1].Centroid)
	assert.Equal(t, cosineDistance(vec, anchorB), d.distance, "入库距离仍是真实距离")

	section = new(0.140, 0.145, nil)
	decisions = planTopicAssignments([]DailyReportSection{section}, topics(0.140, 0.145), cfg, time.Now(), tags)
	require.Len(t, decisions, 1)
	assert.Equal(t, uint(1), decisions[0].topicID, "无 preferred 命中 → 最近者（改动前行为）")
	assert.Nil(t, decisions[0].laneEvidence.Tiebreak)

	section = new(0.080, 0.200, []LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}})
	decisions = planTopicAssignments([]DailyReportSection{section}, topics(0.080, 0.200), cfg, time.Now(), tags)
	require.Len(t, decisions, 1)
	assert.Equal(t, uint(1), decisions[0].topicID, "差距超窗 → 最近者")
	assert.Nil(t, decisions[0].laneEvidence.Tiebreak)
}
