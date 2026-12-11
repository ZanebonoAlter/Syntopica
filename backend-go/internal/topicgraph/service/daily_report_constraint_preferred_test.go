package service

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"syntopica-backend/internal/topicgraph/repository"
)

// TestConstraint_PreferredReachesL2PromptAsHint covers Scenario
// 「preferred 作为偏好提示进入 L2 提示词」: preferred constraints never gate
// anchoring, but they must not be a dead switch either — they show up in the
// constraint status block as a hint the LLM may use.
func TestConstraint_PreferredReachesL2PromptAsHint(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, []float64{1, 0}, nil, nil),
		laneConstraintFixture("黎巴嫩", repository.LaneConstraintModeRequired, []float64{0, 1}, nil, nil),
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
	}
	topicID := uint(2)
	groups := []repository.ClusterGroup{{
		TagIDs:         []uint{1},
		MatchedTopicID: &topicID,
		Lane:           "l1",
	}}
	opt := WithLaneConstraints(
		map[uint][]repository.TopicLaneConstraint{topicID: constraints},
		map[uint]repository.LaneLabelVector{1: labelFixture(1, "qwen3-embedding", unitVec(18))},
	)
	assigns := []LaneTagAssign{buildLaneConstraintAssign(
		groups[0],
		map[uint]repository.TagInput{1: {ID: 1, Label: "以色列空袭"}},
		opt.LabelVectors,
		map[uint][]float64{topicID: unitVec(0)},
		constraintCfg(),
	)}

	in := laneGroupJudgement{Vectors: []repository.LaneLabelVector{opt.LabelVectors[1]}, Texts: []string{"以色列空袭"}}
	block := buildLaneConstraintStatusBlock(assigns, []laneGroupJudgement{in}, nil, opt, constraintCfg())

	assert.Contains(t, block, "以色列, 黎巴嫩", "required legs are still listed")
	assert.Contains(t, block, "偏好:真主党", "preferred term reaches the prompt as a hint")
	assert.Contains(t, block, "仅提示不拦截", "the prompt states preferred does not gate")
}

// TestBuildL2Prompt_PreferredHint verifies the regular L2 path, while the
// no-preferred assertions pin the pre-change prompt byte-for-byte.
func TestBuildL2Prompt_PreferredHint(t *testing.T) {
	l2, topics, briefs := l2PromptFixture()
	const legacyPrompt = `## 待定标签与候选话题

### 标签 [ID:1] 中芯国际
候选话题:
- [topic:10] 半导体产业链（状态:正式，最近命中:2026-03-07，累计5天，距离0.220）
  近期 section 实际标签:
  - section (2026-03-06): 半导体国产替代 / 光刻机出口管制

请为以上每个标签给出 keep / switch / new 决策。
`

	baseSystem, withoutPreferred := buildL2Prompt(l2, topics, briefs)
	assert.Equal(t, legacyPrompt, withoutPreferred, "no preferred constraints must preserve the original prompt byte-for-byte")
	_, withEmptyMap := buildL2Prompt(l2, topics, briefs, map[uint][]repository.TopicLaneConstraint{})
	assert.Equal(t, legacyPrompt, withEmptyMap)

	constraints := map[uint][]repository.TopicLaneConstraint{
		10: {laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil)},
	}
	hintedSystem, withPreferred := buildL2Prompt(l2, topics, briefs, constraints)
	assert.Equal(t, baseSystem, hintedSystem)
	assert.Contains(t, withPreferred, "  偏好: 真主党（仅提示不拦截）\n")
	assert.NotContains(t, withPreferred, "要求:", "required constraints do not enter the regular L2 prompt")
	want := strings.Replace(legacyPrompt,
		"（状态:正式，最近命中:2026-03-07，累计5天，距离0.220）\n",
		"（状态:正式，最近命中:2026-03-07，累计5天，距离0.220）\n  偏好: 真主党（仅提示不拦截）\n", 1)
	assert.Equal(t, want, withPreferred, "only the preferred hint line is added")
}

// TestConstraint_PreferredAbsentLeavesBlockUnchanged pins that a topic without
// preferred constraints renders the original line shape (no empty hint label).
func TestConstraint_PreferredAbsentLeavesBlockUnchanged(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, []float64{1, 0}, nil, nil),
	}
	topicID := uint(2)
	groups := []repository.ClusterGroup{{
		TagIDs:         []uint{1},
		MatchedTopicID: &topicID,
		Lane:           "l1",
	}}
	opt := WithLaneConstraints(
		map[uint][]repository.TopicLaneConstraint{topicID: constraints},
		map[uint]repository.LaneLabelVector{1: labelFixture(1, "qwen3-embedding", unitVec(18))},
	)
	assigns := []LaneTagAssign{buildLaneConstraintAssign(
		groups[0],
		map[uint]repository.TagInput{1: {ID: 1, Label: "以色列空袭"}},
		opt.LabelVectors,
		map[uint][]float64{topicID: unitVec(0)},
		constraintCfg(),
	)}

	in := laneGroupJudgement{Vectors: []repository.LaneLabelVector{opt.LabelVectors[1]}, Texts: []string{"以色列空袭"}}
	block := buildLaneConstraintStatusBlock(assigns, []laneGroupJudgement{in}, nil, opt, constraintCfg())

	assert.NotContains(t, block, "偏好", "no preferred constraints → no hint label")
}
