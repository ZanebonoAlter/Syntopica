package service

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/topicgraph/repository"
)

func TestConstraintGate_LiteralVerdictsAndLogs(t *testing.T) {
	const (
		labelsMissing = "daily_report_lane_constraint_labels_missing"
		literalMiss   = "daily_report_lane_constraint_literal_miss"
	)
	topic := repository.BoardPersistentTopic{
		ID: 2888, SemanticBoardID: 3030, Centroid: "[1,0]",
		SubjectTerms: []string{"DeepSeek"}, SubjectAliases: []string{"dsh"},
	}
	for _, tc := range []struct {
		name, mode, label string
		tagIDs            []uint
		vectors           map[uint]repository.LaneLabelVector
		wantWarn          bool
		wantL2            bool
	}{
		{name: "alias with no vector keeps L1", label: "dsh-market-pro", tagIDs: []uint{1}},
		{name: "no matching text degrades", label: strings.Repeat("图", 201) + "未记录的尾部", tagIDs: []uint{1}, wantL2: true},
		{
			name: "missing text passes even with vectors", label: " ", tagIDs: []uint{1, 2}, wantWarn: true,
			vectors: map[uint]repository.LaneLabelVector{1: labelFixture(1, "qwen3-embedding", unitVec(90))},
		},
		{name: "preferred miss neither blocks nor logs", mode: repository.LaneConstraintModePreferred, label: "模型发布", tagIDs: []uint{1}},
		{name: "no tag IDs skips quietly"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var logs bytes.Buffer
			prev := slog.Default()
			slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
			t.Cleanup(func() { slog.SetDefault(prev) })

			topicID := topic.ID
			opt := WithLaneConstraints(map[uint][]repository.TopicLaneConstraint{
				topicID: {laneConstraintFixture("DeepSeek", tc.mode, unitVec(0), nil, nil)},
			}, tc.vectors)
			opt.reportDate = "2026-12-09"
			groups := []repository.ClusterGroup{{TagIDs: tc.tagIDs, Lane: "l1", MatchedTopicID: &topicID}}
			tags := []repository.TagInput{{ID: 1, Label: tc.label}}
			calls := stubLaneChat(t, `{"decisions":[{"tag_id":1,"decision":"keep"}]}`)
			got := ApplyLaneConstraintGate(context.Background(), groups, tags, []repository.BoardPersistentTopic{topic}, nil, laneCfg(), opt)

			require.Len(t, got, 1)
			if tc.wantL2 {
				assert.Equal(t, []string{"daily_report.constraint_l2_rework"}, *calls)
				assert.Nil(t, got[0].MatchedTopicID, "LLM keep must not bypass the literal miss")
				assert.Equal(t, "l3", got[0].Lane)
				assert.Equal(t, 1, strings.Count(logs.String(), literalMiss), "do not repeat the miss on L2 recheck")
				assert.Contains(t, logs.String(), "level=INFO msg="+literalMiss+" board_id=3030 report_date=2026-12-09 topic_id=2888 term=DeepSeek tag_count=1")
				assert.Contains(t, logs.String(), "label_text_sample="+strings.Repeat("图", 200)+"\n")
				assert.NotContains(t, logs.String(), "未记录的尾部")
			} else {
				assert.Empty(t, *calls)
				require.NotNil(t, got[0].MatchedTopicID)
				assert.Equal(t, topicID, *got[0].MatchedTopicID)
				assert.Equal(t, "l1", got[0].Lane)
				assert.NotContains(t, logs.String(), literalMiss)
			}
			if tc.wantWarn {
				assert.Equal(t, 1, strings.Count(logs.String(), labelsMissing))
				assert.Contains(t, logs.String(), "level=WARN msg="+labelsMissing+" board_id=3030 report_date=2026-12-09 topic_id=2888 tag_count=2")
			} else {
				assert.NotContains(t, logs.String(), labelsMissing)
			}
		})
	}
}

func TestConstraintGate_L2SwitchUsesAllLabelTexts(t *testing.T) {
	fromID, toID := uint(7), uint(8)
	topics := []repository.BoardPersistentTopic{
		{ID: fromID, Label: "以色列", Centroid: "[1,0]"},
		{ID: toID, Label: "DeepSeek", Centroid: "[0,1]", SubjectTerms: []string{"DeepSeek"}, SubjectAliases: []string{"DSH"}},
	}
	groups := []repository.ClusterGroup{{TagIDs: []uint{1, 2, 3, 4, 5, 6}, MatchedTopicID: &fromID, Lane: "l1"}}
	tags := []repository.TagInput{
		{ID: 1, Label: "模型发布"}, {ID: 2, Label: "产品更新"}, {ID: 3, Label: "技术分享"},
		{ID: 4, Label: "性能下降"}, {ID: 5, Label: "插件市场"}, {ID: 6, Label: "dsh-market-pro"},
	}
	opt := WithLaneConstraints(map[uint][]repository.TopicLaneConstraint{
		fromID: {laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, unitVec(0), nil, nil)},
		toID:   {laneConstraintFixture("DeepSeek", repository.LaneConstraintModeRequired, unitVec(90), nil, nil)},
	}, nil)

	previous := clusterChatFn
	clusterChatFn = func(_ context.Context, _, user string, _ *airouter.JSONSchema, operation string) (string, error) {
		assert.Equal(t, "daily_report.constraint_l2_rework", operation)
		assert.NotContains(t, user, "dsh-market-pro", "the hit is beyond the five labels shown to the LLM")
		assert.Contains(t, user, "- [topic:8] 要求:DeepSeek → 已全部覆盖")
		return `{"decisions":[{"tag_id":1,"decision":"switch","target_topic_id":8}]}`, nil
	}
	t.Cleanup(func() { clusterChatFn = previous })

	got := ApplyLaneConstraintGate(context.Background(), groups, tags, topics, nil, laneCfg(), opt)
	require.Len(t, got, 1)
	require.NotNil(t, got[0].MatchedTopicID)
	assert.Equal(t, toID, *got[0].MatchedTopicID)
	assert.Equal(t, "l2", got[0].Lane)
}

// ── code-review 修复（2026-12-09）：两轨独立降级 / 来源组文本 / 挑战者 required ────

// laneConstraintSourceFake stands in for the package Repo so the loader's
// per-track failure branches run without a database.
type laneConstraintSourceFake struct {
	constraints   map[uint][]repository.TopicLaneConstraint
	constraintErr error
	vectorErr     error
}

func (s laneConstraintSourceFake) ListTopicLaneConstraintsByTopicIDs([]uint) (map[uint][]repository.TopicLaneConstraint, error) {
	return s.constraints, s.constraintErr
}

func (s laneConstraintSourceFake) ListLaneConstraintLabelVectors([]uint) (map[uint]repository.LaneLabelVector, error) {
	return nil, s.vectorErr
}

// 标签向量查询失败不整单关闭约束：已读到的约束行照常生效，向量轨自己降级为不可判，
// 字面轨（无参照锚的单条约束）继续给出明确结论。
func TestLoadLaneConstraintOption_VectorFailureKeepsLiteralTrack(t *testing.T) {
	topics := []repository.BoardPersistentTopic{{ID: 1}, {ID: 2888}}
	rows := map[uint][]repository.TopicLaneConstraint{
		2888: {laneConstraintFixture("DeepSeek", repository.LaneConstraintModeRequired, unitVec(0), nil, nil)},
	}
	opt := loadLaneConstraintOption(topics, []uint{11}, laneConstraintSourceFake{constraints: rows, vectorErr: errors.New("pg down")})
	assert.False(t, opt.ConstraintLoadFailed)
	assert.Equal(t, rows, opt.ConstraintsByTopic, "向量查询失败不得连带丢弃已读到的约束行")
	assert.Empty(t, opt.LabelVectors)

	topicID := uint(2888)
	groups := []repository.ClusterGroup{{TagIDs: []uint{11}, Lane: "l1", MatchedTopicID: &topicID}}
	tags := []repository.TagInput{{ID: 11, Label: "AI 图标设计"}}
	calls := stubLaneChat(t, `{"decisions":[{"tag_id":11,"decision":"keep"}]}`)
	got := ApplyLaneConstraintGate(context.Background(), groups, tags, topics, nil, laneCfg(), opt)
	require.Len(t, got, 1)
	assert.Equal(t, []string{"daily_report.constraint_l2_rework"}, *calls, "字面轨仍在工作")
	assert.Nil(t, got[0].MatchedTopicID, "LLM keep 不得越过字面未命中")
}

// 约束行读不出来才是整单降级：不知道该拦什么，就回落到引入约束前的行为。
func TestLoadLaneConstraintOption_ConstraintFailureDisablesGate(t *testing.T) {
	opt := loadLaneConstraintOption(
		[]repository.BoardPersistentTopic{{ID: 2888}}, []uint{11},
		laneConstraintSourceFake{constraintErr: errors.New("pg down")},
	)
	assert.True(t, opt.ConstraintLoadFailed)
	assert.Nil(t, opt.ConstraintsByTopic)
}

// 缺文本只拖累字面分支：有可用向量时可比约束照旧按向量判定（该违反就违反）。
func TestConstraintGate_MissingTextKeepsVectorVerdict(t *testing.T) {
	isNearIsrael := labelFixture(1, "qwen3-embedding", unitVec(5))
	in := vectorJudgement(isNearIsrael)
	in.Topic = repository.BoardPersistentTopic{ID: 2, Centroid: "[1,0]"}

	in.LabelsMissing = true
	cov := EvaluateLaneConstraintCoverage(in, bilateralConstraints(), constraintCfg())
	assert.Equal(t, LaneConstraintViolated, cov.Verdict, "向量证据齐全：黎巴嫩未覆盖就是违反，不因缺文本放行")
	assert.Equal(t, []string{"以色列"}, cov.Covered)
	assert.Equal(t, []string{"黎巴嫩"}, cov.Uncovered)
	assert.Empty(t, cov.Undecided)

	// 可比约束都已覆盖时，缺文本只让字面那条（三维空间，无参照锚）变不可判。
	in = vectorJudgement(isNearIsrael, labelFixture(2, "qwen3-embedding", unitVec(85)))
	in.Topic = repository.BoardPersistentTopic{ID: 2, Centroid: "[1,0]"}
	constraints := append(bilateralConstraints(), laneConstraintFixture("真主党", repository.LaneConstraintModeRequired, []float64{0, 1, 0}, nil, nil))

	in.LabelsMissing = true
	cov = EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintUndecided, cov.Verdict)
	assert.Equal(t, []string{"以色列", "黎巴嫩"}, cov.Covered)
	assert.Equal(t, []string{"真主党"}, cov.Undecided)
	assert.Empty(t, cov.Uncovered)

	in.LabelsMissing = false
	in.Texts = []string{"真主党与以军交火"}
	cov = EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
	in.Texts = []string{"其它"}
	cov = EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintViolated, cov.Verdict, "文本读得到时字面未命中照旧判违反")
}

// 挑战者的 required 明确违反时不得进入同距仲裁：命中 preferred 不能给违反必须约束的
// 泳道开门；不可判（没有标签向量的可比约束）照旧放行。
func TestPrepareLaneFallbacks_ChallengerMustClearRequired(t *testing.T) {
	deepSeek := laneConstraintFixture("DeepSeek", repository.LaneConstraintModeRequired, unitVec(0), nil, nil)
	harness := laneConstraintFixture("Harness", repository.LaneConstraintModePreferred, []float64{0, 0, 1}, nil, nil)
	topics := []repository.BoardPersistentTopic{
		{ID: 1, Status: repository.TopicStatusActive, Centroid: "[1,0]"},
		{ID: 2, Status: repository.TopicStatusActive, Centroid: "[0,1]", SubjectTerms: []string{"DeepSeek"}},
	}
	run := func(labels []string, constraints map[uint][]repository.TopicLaneConstraint) []repository.LanePreferredHit {
		tags := make([]repository.TagInput, len(labels))
		ids := make([]uint, len(labels))
		for i, label := range labels {
			ids[i] = uint(11 + i)
			tags[i] = repository.TagInput{ID: ids[i], Label: label}
		}
		sections := []repository.DailyReportSection{{ClusterTagIDs: marshalJSONArray(ids)}}
		prepareLaneFallbacks(sections, nil, tags, topics, WithLaneConstraints(constraints, nil), constraintCfg())
		return sections[0].LanePreferredHits
	}

	got := run([]string{"Harness 插件"}, map[uint][]repository.TopicLaneConstraint{2: {deepSeek, harness}})
	assert.Nil(t, got, "单条 required「DeepSeek」字面未命中 = 违反：偏好「Harness」命中也不点亮仲裁")

	got = run([]string{"Harness 插件", "DeepSeek Flash"}, map[uint][]repository.TopicLaneConstraint{2: {deepSeek, harness}})
	assert.Equal(t, []repository.LanePreferredHit{{TopicID: 2, Terms: []string{"Harness"}}}, got, "required 已覆盖：照旧点亮")

	undecidable := map[uint][]repository.TopicLaneConstraint{2: {
		deepSeek,
		laneConstraintFixture("插件", repository.LaneConstraintModeRequired, unitVec(90), nil, nil), // 同空间同伴：无标签向量 → 不可判
		harness,
	}}
	got = run([]string{"Harness 插件"}, undecidable)
	assert.Equal(t, []repository.LanePreferredHit{{TopicID: 2, Terms: []string{"Harness"}}}, got, "不可判照旧放行")
}

// 字面轨读分桶前的来源组：小节只是一个桶，兄弟桶的标签文字同属闸门判过的那组证据。
func TestPrepareLaneFallbacks_LiteralTrackReadsSourceGroup(t *testing.T) {
	topics := []repository.BoardPersistentTopic{
		{ID: 1, Status: repository.TopicStatusActive, Centroid: "[1,0]"},
		{ID: 2, Status: repository.TopicStatusActive, Centroid: "[0,1]"},
		{ID: 3, Status: repository.TopicStatusActive, Centroid: "[0,1]", SubjectTerms: []string{"DeepSeek"}},
	}
	opt := WithLaneConstraints(map[uint][]repository.TopicLaneConstraint{
		2: {laneConstraintFixture("DeepSeek", repository.LaneConstraintModePreferred, unitVec(90), nil, nil)},
		3: {laneConstraintFixture("DeepSeek", repository.LaneConstraintModeRequired, unitVec(90), nil, nil)},
	}, map[uint]repository.LaneLabelVector{11: labelFixture(11, "qwen3-embedding", unitVec(85))})
	groups := []repository.ClusterGroup{{
		TagIDs: []uint{11, 12}, Lane: "l1",
		LaneRejections: []repository.LaneRejection{{TopicID: 1, Reason: "membership_range"}},
	}}
	tags := []repository.TagInput{
		{ID: 11, Label: "Harness 插件", MatchReason: laneRecallTagReason},
		{ID: 12, Label: "DeepSeek Flash", MatchReason: laneRecallTagReason},
	}
	sections := []repository.DailyReportSection{
		{ID: 10, ClusterIndex: 0, ClusterTagIDs: marshalJSONArray([]uint{11}), LaneSourceTagIDs: []uint{11, 12}},
		{ID: 11, ClusterIndex: 0, ClusterTagIDs: marshalJSONArray([]uint{11})},  // 未标来源组：回退到所在 lane group
		{ID: 12, ClusterIndex: -1, ClusterTagIDs: marshalJSONArray([]uint{11})}, // 不在任何 lane group：只认自己的标签
	}
	prepareLaneFallbacks(sections, groups, tags, topics, opt, constraintCfg())

	wantHits := []repository.LanePreferredHit{{TopicID: 2, Terms: []string{"DeepSeek"}}}
	for i := range 2 {
		require.NotNil(t, sections[i].LaneFallback)
		assert.Equal(t, wantHits, sections[i].LanePreferredHits, "section %d", i)
		assert.Equal(t, []uint{3}, sections[i].LaneFallback.ConstraintPassedIDs, "section %d", i)
	}
	require.NotNil(t, sections[2].LaneFallback)
	assert.Nil(t, sections[2].LanePreferredHits)
	assert.Empty(t, sections[2].LaneFallback.ConstraintPassedIDs)
}

// 同日合并保留每个来源组：合并段的字面证据是各来源组的并集。
func TestMergeSimilarSections_KeepsSourceGroups(t *testing.T) {
	a := mergeSection(1, "A", topicPtr(7), "l1_direct", "[1,0,0]")
	b := mergeSection(2, "B", topicPtr(7), "l2_llm", "[0.99,0.01,0]")
	a.LaneSourceTagIDs = []uint{11, 12}
	b.LaneSourceTagIDs = []uint{12, 13}
	got, _, err := MergeSimilarSections(context.Background(),
		[]repository.DailyReportSection{a, b}, nil, nil, true)
	require.NoError(t, err)
	require.Len(t, got, 1)
	assert.Equal(t, []uint{11, 12, 13}, got[0].LaneSourceTagIDs)
}
