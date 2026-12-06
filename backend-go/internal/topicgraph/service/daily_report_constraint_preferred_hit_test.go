package service

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/topicgraph/repository"
)

// ── preferred 同距仲裁输入（topic-lane-subject-evidence task 4.1, design D7）────
//
// LanePreferredHit 只回答「这组标签是否命中该话题的 preferred 约束」：不拦截、
// 不计入 required、不做 required 的参照锚；判定规则与 required 的相对偏好同一份
// 实现（judgeLaneConstraintAnchor），参照集是该话题其余约束（required 或
// preferred），孤立的 preferred 锚退化为绝对上限。

func TestLanePreferredHit_LoneAnchorUsesAbsoluteCeiling(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
	}
	cfg := constraintCfg() // max_distance 全局默认 0.55

	near := labelFixture(1, "qwen3-embedding", unitVec(80))    // 距 90° 锚约 0.015 < 0.55
	far := labelFixture(2, "qwen3-embedding", []float64{1, 0}) // d=1 > 0.55
	hit, terms := LanePreferredHit(constraints, []repository.LaneLabelVector{far, near}, cfg)
	assert.True(t, hit)
	assert.Equal(t, []string{"真主党"}, terms)

	hit, terms = LanePreferredHit(constraints, []repository.LaneLabelVector{far}, cfg)
	assert.False(t, hit, "唯一标签离锚太远 → 未命中（仲裁不生效，但不拦截）")
	assert.Nil(t, terms)
}

func TestLanePreferredHit_RelativePreferenceAgainstOtherConstraints(t *testing.T) {
	// required「以色列」(0°) 与 preferred「真主党」(90°)：标签按相对偏好判给谁。
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil),
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, unitVec(90), nil, nil),
	}
	cfg := constraintCfg()

	closerToIsrael := labelFixture(1, "qwen3-embedding", unitVec(5))
	closerToHezbollah := labelFixture(2, "qwen3-embedding", unitVec(80))

	hit, terms := LanePreferredHit(constraints, []repository.LaneLabelVector{closerToIsrael}, cfg)
	assert.False(t, hit, "标签更接近 required 锚 → 不算命中 preferred")
	assert.Nil(t, terms)

	hit, terms = LanePreferredHit(constraints, []repository.LaneLabelVector{closerToIsrael, closerToHezbollah}, cfg)
	assert.True(t, hit, "标签集合中存在一个 tag 满足即可")
	assert.Equal(t, []string{"真主党"}, terms)
}

func TestLanePreferredHit_SkipsCrossSpaceAndRequiredOnly(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
	}
	cfg := constraintCfg()

	crossSpace := labelFixture(1, "other-model", unitVec(10))
	hit, _ := LanePreferredHit(constraints, []repository.LaneLabelVector{crossSpace}, cfg)
	assert.False(t, hit, "跨向量空间的标签不可比 → 不命中（与 required 判定同口径）")

	hit, _ = LanePreferredHit(constraints, nil, cfg)
	assert.False(t, hit, "无标签 → 不命中")

	requiredOnly := []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil),
	}
	hit, terms := LanePreferredHit(requiredOnly, []repository.LaneLabelVector{labelFixture(1, "qwen3-embedding", unitVec(0))}, cfg)
	assert.False(t, hit, "话题没有 preferred 约束 → 永远不命中")
	assert.Nil(t, terms)
}

// TestLanePreferredHit_NeverFeedsRequiredGate pins that the preferred row is
// invisible to the required gate: coverage of the required set is unchanged by
// the preferred row's presence.
func TestLanePreferredHit_NeverFeedsRequiredGate(t *testing.T) {
	israel := laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil)
	lebanon := laneConstraintFixture("黎巴嫩", repository.LaneConstraintModeRequired, unitVec(90), nil, nil)
	preferred := laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, unitVec(90), nil, nil)
	labels := []repository.LaneLabelVector{labelFixture(1, "qwen3-embedding", unitVec(5)), labelFixture(2, "qwen3-embedding", unitVec(85))}

	without := EvaluateLaneConstraintCoverage([]repository.TopicLaneConstraint{israel, lebanon}, labels, constraintCfg())
	with := EvaluateLaneConstraintCoverage([]repository.TopicLaneConstraint{israel, lebanon, preferred}, labels, constraintCfg())
	assert.Equal(t, without, with, "preferred 行 SHALL NOT 成为 required 相对偏好的参照锚")
	assert.Equal(t, 2, with.Required, "preferred 不计入 required 条数")
	assert.Equal(t, LaneConstraintSatisfied, with.Verdict)
}

// TestPrepareLaneFallbacks_CarriesPreferredHits: the per-section arbitration
// input is judged from the section's tag vectors at pipeline time and is nil
// for sections that hit nothing.
func TestPrepareLaneFallbacks_CarriesPreferredHits(t *testing.T) {
	topics := []repository.BoardPersistentTopic{
		{ID: 1, Status: repository.TopicStatusActive, Centroid: "[1,0]"},
		{ID: 2, Status: repository.TopicStatusActive, Centroid: "[0,1]"},
	}
	opt := WithLaneConstraints(
		map[uint][]repository.TopicLaneConstraint{
			1: {laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil)},
			2: {laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, unitVec(90), nil, nil)},
		},
		map[uint]repository.LaneLabelVector{
			11: labelFixture(11, "qwen3-embedding", unitVec(0)),   // 以色列侧
			12: labelFixture(12, "qwen3-embedding", unitVec(80)),  // 真主党侧
			13: labelFixture(13, "qwen3-embedding", unitVec(180)), // 两边都远
		},
	)
	sections := []repository.DailyReportSection{
		{ID: 10, ClusterTagIDs: marshalJSONArray([]uint{11})},
		{ID: 11, ClusterTagIDs: marshalJSONArray([]uint{11, 12})},
		{ID: 12, ClusterTagIDs: marshalJSONArray([]uint{13, 999})}, // 999 悬空
	}
	prepareLaneFallbacks(sections, nil, nil, topics, opt, constraintCfg())

	assert.Nil(t, sections[0].LanePreferredHits, "只命中 required 侧 → 无 preferred 命中")
	require.Len(t, sections[1].LanePreferredHits, 1)
	assert.Equal(t, repository.LanePreferredHit{TopicID: 2, Terms: []string{"真主党"}}, sections[1].LanePreferredHits[0])
	assert.Nil(t, sections[2].LanePreferredHits, "离锚太远 / 悬空 → 无命中")

	// 无约束上下文（存量话题零约束）→ 整段跳过，不产生仲裁输入。
	prepareLaneFallbacks(sections, nil, nil, topics, LaneOption{}, constraintCfg())
	assert.Nil(t, sections[1].LanePreferredHits)
}
