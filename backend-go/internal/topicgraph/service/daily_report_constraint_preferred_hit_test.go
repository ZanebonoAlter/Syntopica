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
// preferred），没有可比锚时只看标签文字。

func TestLanePreferredHit_LoneAnchorUsesLiteralLabels(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
	}
	in := vectorJudgement(labelFixture(1, "qwen3-embedding", unitVec(80)))
	in.Texts = []string{"黎巴嫩政局"}
	hit, terms := LanePreferredHit(in, constraints, constraintCfg())
	assert.False(t, hit, "距离近但不含词，不点亮仲裁")
	assert.Nil(t, terms)

	in.Vectors = nil
	in.Texts = []string{"真主党与以军交火"}
	hit, terms = LanePreferredHit(in, constraints, constraintCfg())
	assert.True(t, hit, "含词且没有向量，仍能点亮仲裁")
	assert.Equal(t, []string{"真主党"}, terms)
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

	hit, terms := LanePreferredHit(vectorJudgement(closerToIsrael), constraints, cfg)
	assert.False(t, hit, "标签更接近 required 锚 → 不算命中 preferred")
	assert.Nil(t, terms)

	hit, terms = LanePreferredHit(vectorJudgement(closerToIsrael, closerToHezbollah), constraints, cfg)
	assert.True(t, hit, "标签集合中存在一个 tag 满足即可")
	assert.Equal(t, []string{"真主党"}, terms)
}

func TestLanePreferredHit_SkipsCrossSpaceAndRequiredOnly(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil),
	}
	cfg := constraintCfg()

	in := vectorJudgement(labelFixture(1, "other-model", unitVec(80)))
	in.Texts = []string{"真主党与以军交火"}
	hit, _ := LanePreferredHit(in, constraints, cfg)
	assert.False(t, hit, "跨向量空间的标签不可比 → 不命中（与 required 判定同口径）")

	hit, _ = LanePreferredHit(laneGroupJudgement{}, constraints, cfg)
	assert.False(t, hit, "无标签 → 不命中")

	requiredOnly := constraints[1:]
	in.Texts = []string{"以色列空袭加沙"}
	hit, terms := LanePreferredHit(in, requiredOnly, cfg)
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
	in := vectorJudgement(labelFixture(1, "qwen3-embedding", unitVec(5)), labelFixture(2, "qwen3-embedding", unitVec(85)))

	without := EvaluateLaneConstraintCoverage(in, []repository.TopicLaneConstraint{israel, lebanon}, constraintCfg())
	with := EvaluateLaneConstraintCoverage(in, []repository.TopicLaneConstraint{israel, lebanon, preferred}, constraintCfg())
	assert.Equal(t, without, with, "preferred 行 SHALL NOT 成为 required 相对偏好的参照锚")
	assert.Equal(t, 2, with.Required, "preferred 不计入 required 条数")
	assert.Equal(t, LaneConstraintSatisfied, with.Verdict)
}

// TestPrepareLaneFallbacks_CarriesPreferredHits: the per-section arbitration
// input includes a text hit even if the section has no label vectors.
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
			11: labelFixture(11, "qwen3-embedding", unitVec(80)), // 近，但文字不含词
			12: labelFixture(12, "qwen3-embedding", unitVec(0)),  // 远，但文字含词
		},
	)
	tags := []repository.TagInput{
		{ID: 11, Label: "以色列空袭加沙"},
		{ID: 12, Label: "真主党与以军交火"},
		{ID: 13, Label: "真主党宣布停火"},
	}
	sections := []repository.DailyReportSection{
		{ID: 10, ClusterTagIDs: marshalJSONArray([]uint{11})},
		{ID: 11, ClusterTagIDs: marshalJSONArray([]uint{11, 12})},
		{ID: 12, ClusterTagIDs: marshalJSONArray([]uint{13, 999})}, // 999 悬空
	}
	prepareLaneFallbacks(sections, nil, tags, topics, opt, constraintCfg())

	assert.Nil(t, sections[0].LanePreferredHits, "向量近但不含词 → 无 preferred 命中")
	want := []repository.LanePreferredHit{{TopicID: 2, Terms: []string{"真主党"}}}
	require.Equal(t, want, sections[1].LanePreferredHits)
	assert.Equal(t, want, sections[2].LanePreferredHits, "含词无向量也能命中")

	prepareLaneFallbacks(sections, nil, tags, topics, LaneOption{}, constraintCfg())
	assert.Nil(t, sections[1].LanePreferredHits)
}
