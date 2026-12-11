package repository

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ── 主体术语命中率反馈（topic-lane-subject-evidence task 4.2, design D11）────
//
// 纯函数：labels = 窗口内每段的 live 标签文字（缺省/空 = 不可判定）。三种状态：
// ok / low（提示「术语可能与标签用词不一致」）/ undecidable（可判定段落为 0 →
// 「无法评估」，hit_rate 为 null，绝不是 0%）。

func TestComputeLaneTermHitFeedback_ThreeStates(t *testing.T) {
	probes := []LaneTermProbe{{Term: "DeepSeek", Source: LaneTermSourceSubject}, {Term: "dsh", Source: LaneTermSourceAlias}}
	patterns := []string{"deepseek", "dsh"}

	t.Run("normal hit rate", func(t *testing.T) {
		labels := map[uint][]string{
			1: {"DeepSeek-V4 发布", "工具"},
			2: {"dsh 新版本 DeepSeek", "评测"},
			3: {"unrelated"},
		}
		got := computeLaneTermHitFeedback(labels, 3, patterns, probes, 0.4)
		assert.Equal(t, 3, got.DecidableSections)
		assert.Equal(t, 2, got.HitSections)
		require.NotNil(t, got.HitRate)
		assert.InDelta(t, 2.0/3, *got.HitRate, 1e-9)
		assert.Equal(t, LaneTermFeedbackOK, got.State)
		assert.Empty(t, got.Hint, "ok 不带提示")
		require.Len(t, got.Terms, 2)
		assert.Equal(t, 2, got.Terms[0].HitSections)
		assert.Equal(t, LaneTermFeedbackOK, got.Terms[0].State)
		assert.Empty(t, got.Terms[0].Hint)
		assert.Equal(t, 3, got.Terms[1].DecidableSections, "分母对每个术语相同")
		// 别名只命中 1/3：逐术语如实报低（汇总已 ok），提示只挂在低的那条上。
		assert.Equal(t, LaneTermFeedbackLow, got.Terms[1].State)
		assert.Contains(t, got.Terms[1].Hint, "术语可能与标签用词不一致")
	})

	t.Run("low hit rate hints at vocabulary mismatch", func(t *testing.T) {
		labels := map[uint][]string{
			1: {"智谱发布 GLM-5.4 模型", "工具"},
			2: {"GLM-5.4 发布"},
			3: {"DeepSeek 发布"},
		}
		got := computeLaneTermHitFeedback(labels, 3, []string{"模型发布"}, []LaneTermProbe{{Term: "模型发布", Source: LaneTermSourceSubject}}, 0.4)
		assert.Equal(t, 3, got.DecidableSections)
		assert.Equal(t, 0, got.HitSections)
		require.NotNil(t, got.HitRate, "可判定段落 > 0 时 0 命中是真实的 0%，不是 null")
		assert.InDelta(t, 0.0, *got.HitRate, 1e-9)
		assert.Equal(t, LaneTermFeedbackLow, got.State)
		assert.Contains(t, got.Hint, "术语可能与标签用词不一致")
		require.Len(t, got.Terms, 1)
		assert.Equal(t, LaneTermFeedbackLow, got.Terms[0].State)
		assert.Contains(t, got.Terms[0].Hint, "术语可能与标签用词不一致")
	})

	t.Run("no decidable sections reports undecidable instead of 0%", func(t *testing.T) {
		labels := map[uint][]string{1: nil, 2: {}} // 标签悬空 / 为空
		got := computeLaneTermHitFeedback(labels, 2, patterns, probes, 0.4)
		assert.Equal(t, 0, got.DecidableSections)
		assert.Equal(t, 0, got.HitSections)
		assert.Nil(t, got.HitRate, "SHALL NOT 返回 0% 命中率")
		assert.Equal(t, LaneTermFeedbackUndecidable, got.State)
		assert.Contains(t, got.Hint, "无法评估")
		assert.NotContains(t, got.Hint, "不一致", "无法评估 SHALL NOT 据此提示术语无效")
		require.Len(t, got.Terms, 2)
		for _, term := range got.Terms {
			assert.Equal(t, LaneTermFeedbackUndecidable, term.State)
			assert.Nil(t, term.HitRate)
			assert.Contains(t, term.Hint, "无法评估")
		}
		raw, err := json.Marshal(got)
		require.NoError(t, err)
		assert.Contains(t, string(raw), `"hit_rate":null`)
		assert.NotContains(t, string(raw), `"hit_rate":0`)
	})

	t.Run("empty window", func(t *testing.T) {
		got := computeLaneTermHitFeedback(nil, 0, patterns, probes, 0.4)
		assert.Equal(t, LaneTermFeedbackUndecidable, got.State)
		assert.Nil(t, got.HitRate)
		assert.Equal(t, 0, got.Window)
	})

	t.Run("alias counts and no vector fallback", func(t *testing.T) {
		// 别名「深度求索」字面命中才算；「DeepInfer」在向量上很近但没有字面命中 → 不算。
		labels := map[uint][]string{1: {"深度求索发布新模型", "DeepInfer 推理框架"}}
		got := computeLaneTermHitFeedback(labels, 1, []string{"deepseek", "深度求索"},
			[]LaneTermProbe{{Term: "DeepSeek", Source: LaneTermSourceSubject}, {Term: "深度求索", Source: LaneTermSourceAlias}}, 0.4)
		assert.Equal(t, 1, got.HitSections, "别名命中计入汇总")
		assert.Equal(t, 0, got.Terms[0].HitSections, "术语本身未字面命中")
		assert.Equal(t, 1, got.Terms[1].HitSections)
	})

	t.Run("no subject patterns leaves aggregate undecidable but measures constraint terms", func(t *testing.T) {
		labels := map[uint][]string{1: {"真主党与以军交火"}}
		got := computeLaneTermHitFeedback(labels, 1, nil, []LaneTermProbe{{Term: "真主党", Source: LaneTermSourceConstraint}}, 0.4)
		assert.Equal(t, LaneTermFeedbackUndecidable, got.State)
		assert.Nil(t, got.HitRate)
		assert.Equal(t, 1, got.DecidableSections)
		require.Len(t, got.Terms, 1)
		assert.Equal(t, LaneTermFeedbackOK, got.Terms[0].State)
		assert.Equal(t, LaneTermSourceConstraint, got.Terms[0].Source)
	})
}

func TestValidateLaneSubjectTermsInput(t *testing.T) {
	in := &LaneSubjectTermsInput{
		Terms:   []string{"  DeepSeek ", "", "deepseek", "模型发布"},
		Aliases: []string{" 深度求索", "D SH"},
	}
	require.NoError(t, ValidateLaneSubjectTermsInput(in))
	assert.Equal(t, []string{"DeepSeek", "模型发布"}, in.Terms, "trim、去空、大小写不敏感去重")
	assert.Equal(t, []string{"深度求索", "D SH"}, in.Aliases)

	tooLong := &LaneSubjectTermsInput{Terms: []string{string(make([]rune, LaneSubjectTermMaxLen+1))}}
	assert.ErrorContains(t, ValidateLaneSubjectTermsInput(tooLong), "exceeds")

	many := make([]string, LaneSubjectTermMaxCount+1)
	for i := range many {
		many[i] = string(rune('a'+i)) + "-x"
	}
	assert.ErrorContains(t, ValidateLaneSubjectTermsInput(&LaneSubjectTermsInput{Terms: many}), "at most")
}
