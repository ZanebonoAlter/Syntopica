package service

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/testutil"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
	"syntopica-backend/internal/topicgraph/repository"
)

// ── 辅助标签约束（topic-lane-auxiliary-label-constraint）─────────────────────────
//
// 本文件承载 tasks.md 第 12 组映射表里落在 service 的 Scenario：
//   短词计算锤向量并记录模型标识 / 不要求用户补充描述 / 计算失败不落库 /
//   双侧 required 被不同标签分腿覆盖 / 单侧 required 未覆盖判违反 /
//   纯单侧内容不因相对偏好误判为双侧 / preferred 未覆盖不拦截 /
//   跨向量空间的标签被跳过 / 无标签 section 跳过约束检查 /
//   单个标签不得独自满足多条 required 约束 / 单条可比约束按字面命中判定
//
// 判定部分全部是纯函数（不碰 DB / 网络 / 时钟）；只有「计算失败不落库」与
// 「不要求用户补充描述」两条落在写入工作流，用 testcontainer PG 验真实落库。

// --- fixtures ---------------------------------------------------------------

// 单位向量构造：距离 = 1 - cos，所以二维单位向量能让期望距离精确可控。
func unitVec(deg float64) []float64 {
	r := deg * math.Pi / 180
	return []float64{math.Cos(r), math.Sin(r)}
}

func laneConstraintFixture(term, mode string, vec []float64, margin, maxDistance *float64) repository.TopicLaneConstraint {
	return repository.TopicLaneConstraint{
		Term:           term,
		Mode:           mode,
		TermEmbedding:  repository.FloatsToPgVector(vec),
		EmbeddingModel: "qwen3-embedding",
		Margin:         margin,
		MaxDistance:    maxDistance,
	}
}

func floatPtr(v float64) *float64 { return &v }

func labelFixture(tagID uint, model string, vec []float64) repository.LaneLabelVector {
	return repository.LaneLabelVector{TagID: tagID, Model: model, Vector: vec}
}

func vectorJudgement(vectors ...repository.LaneLabelVector) laneGroupJudgement {
	return laneGroupJudgement{Vectors: vectors}
}

// constraintCfg is the default knob set (margin 0.05 / max_distance 0.55) —
// the values the migration seeds.
func constraintCfg() repository.PersistentTopicConfig {
	return repository.DefaultPersistentTopicConfig()
}

// 两个正交 required 锤：以色列 = (1,0)，黎巴嫩 = (0,1)。两个锤之间的余弦距离是
// 1（真实库实测 0.27~0.31，但「一个标签的锤距不可能同时对两个锤都占 margin 以上
// 的优势」是结构性质，与两锤间距无关——所以正交构造能让期望值精确可验）。
func bilateralConstraints() []repository.TopicLaneConstraint {
	return []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, []float64{1, 0}, nil, nil),
		laneConstraintFixture("黎巴嫩", repository.LaneConstraintModeRequired, []float64{0, 1}, nil, nil),
	}
}

// --- 3.1 相对偏好判定（表驱动） ---------------------------------------------

// TestConstraint_RelativePreference covers tasks 3.1：约束 i 被覆盖 ⟺ 存在 tag t
// 使 d(t,A_i)+margin_i < d(t,A_j)（∀ 其它 required j）；恰好等于 margin 的边界
// 不含（严格不等式）。
func TestConstraint_RelativePreference(t *testing.T) {
	cfg := constraintCfg()
	bilateral := bilateralConstraints()
	t.Run("margin boundary is exclusive (diff below margin is not covered)", func(t *testing.T) {
		// φ=43.5° → d(以色列)=0.274626、d(黎巴嫩)=0.311645，差 0.037020 < 0.05
		// → 以色列 未被覆盖 → 违反。
		cov := EvaluateLaneConstraintCoverage(vectorJudgement(
			labelFixture(1, "qwen3-embedding", unitVec(43.5)),
		), bilateral, cfg)
		assert.Equal(t, LaneConstraintViolated, cov.Verdict)
		// 锤距几乎相等 → 两条腿都拿不到 margin 优势，都不算覆盖。
		assert.ElementsMatch(t, []string{"以色列", "黎巴嫩"}, cov.Uncovered)
	})
	t.Run("diff above margin is covered", func(t *testing.T) {
		// φ=42.5° → 差 0.061687 > 0.05 → 以色列 被覆盖（黎巴嫩仍未被覆盖）。
		cov := EvaluateLaneConstraintCoverage(vectorJudgement(
			labelFixture(1, "qwen3-embedding", unitVec(42.5)),
		), bilateral, cfg)
		assert.Equal(t, LaneConstraintViolated, cov.Verdict)
		assert.Equal(t, []string{"以色列"}, cov.Covered)
		assert.Equal(t, []string{"黎巴嫩"}, cov.Uncovered)
	})
}

// --- 3.2 分腿覆盖 -----------------------------------------------------------

// TestConstraint_SplitLegCoverage covers Scenario「双侧 required 被不同标签分腿
// 覆盖」：以色列侧的标签满足以色列锤、黎巴嫩侧的标签满足黎巴嫩锤 → 满足。
func TestConstraint_SplitLegCoverage(t *testing.T) {
	cov := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)), // d以色列=0.049, d黎巴嫩=0.691
		labelFixture(2, "qwen3-embedding", unitVec(72)), // d黎巴嫩=0.049, d以色列=0.691
	), bilateralConstraints(), constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
	assert.ElementsMatch(t, []string{"以色列", "黎巴嫩"}, cov.Covered)
	assert.Empty(t, cov.Uncovered)
	assert.False(t, cov.Blocks())
}

// TestConstraint_SingleSidedViolates covers Scenario「单侧 required 未覆盖判违反」
// and 「纯单侧内容不因相对偏好误判为双侧」: every tag is pure one-side content, so
// the other leg stays uncovered.
func TestConstraint_SingleSidedViolates(t *testing.T) {
	cfg := constraintCfg()

	t.Run("only the israel leg present", func(t *testing.T) {
		cov := EvaluateLaneConstraintCoverage(vectorJudgement(
			labelFixture(1, "qwen3-embedding", unitVec(18)),
		), bilateralConstraints(), cfg)
		assert.Equal(t, LaneConstraintViolated, cov.Verdict)
		assert.Equal(t, []string{"黎巴嫩"}, cov.Uncovered)
	})
	t.Run("a whole set of pure israel tags", func(t *testing.T) {
		cov := EvaluateLaneConstraintCoverage(vectorJudgement(
			labelFixture(1, "qwen3-embedding", unitVec(10)),
			labelFixture(2, "qwen3-embedding", unitVec(20)),
			labelFixture(3, "qwen3-embedding", unitVec(30)),
		), bilateralConstraints(), cfg)
		assert.Equal(t, LaneConstraintViolated, cov.Verdict)
		assert.Equal(t, []string{"黎巴嫩"}, cov.Uncovered)
	})
}

// TestConstraint_SingleTagCannotSatisfyBothRequired covers Scenario
// 「单个标签不得独自满足多条 required 约束」——几何上分腿覆盖必须由不同标签实现。
func TestConstraint_SingleTagCannotSatisfyBothRequired(t *testing.T) {
	cov := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)),
	), bilateralConstraints(), constraintCfg())
	assert.Equal(t, LaneConstraintViolated, cov.Verdict)
	assert.NotContains(t, cov.Covered, "黎巴嫩")
}

// --- 3.3 跨向量空间跳过 -----------------------------------------------------

// TestConstraint_CrossSpaceLabelsSkipped covers Scenario「跨向量空间的标签被跳过」：
// 模型标识与锤不一致的 tag 既不判满足也不判违反。
func TestConstraint_CrossSpaceLabelsSkipped(t *testing.T) {
	cfg := constraintCfg()

	// 全部标签在另一个空间：无法判定，但 SHALL NOT 判违反。
	cov := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "local-gguf-q4", unitVec(18)),
		labelFixture(2, "local-gguf-q4", unitVec(72)),
	), bilateralConstraints(), cfg)
	assert.Equal(t, LaneConstraintUndecided, cov.Verdict)
	assert.False(t, cov.Blocks(), "cross-space tags SHALL NOT 判违反")

	// 一条同空间标签覆盖一侧、另一条腿只有异空间证据：未覆盖腿记
	// Undecided 并整体放行，不能把异空间标签当成反证。
	withForeign := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)),
		labelFixture(2, "local-gguf-q4", unitVec(72)),
	), bilateralConstraints(), cfg)
	assert.Equal(t, LaneConstraintUndecided, withForeign.Verdict)
	assert.Equal(t, []string{"以色列"}, withForeign.Covered)
	assert.Empty(t, withForeign.Uncovered, "uncovered with skipped cross-space labels is undecided, not violated")
	assert.Equal(t, []string{"黎巴嫩"}, withForeign.Undecided)
	assert.False(t, withForeign.Blocks())

	// 没有任何跳过标签时，未覆盖仍然是真违反，行为不变。
	withoutForeign := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)),
	), bilateralConstraints(), cfg)
	assert.Equal(t, LaneConstraintViolated, withoutForeign.Verdict)
	assert.Equal(t, []string{"黎巴嫩"}, withoutForeign.Uncovered)
}

// TestConstraint_SplitLegWithCrossSpaceEvidenceIsUndecided covers the mixed
// case explicitly: one required leg has same-space coverage, while the other
// has only a different-dimension vector. The uncovered leg is undecided and
// the aggregate verdict passes the gate.
func TestConstraint_SplitLegWithCrossSpaceEvidenceIsUndecided(t *testing.T) {
	cov := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)),
		labelFixture(2, "qwen3-embedding", []float64{0, 1, 0}),
	), bilateralConstraints(), constraintCfg())
	assert.Equal(t, LaneConstraintUndecided, cov.Verdict)
	assert.Equal(t, []string{"以色列"}, cov.Covered)
	assert.Empty(t, cov.Uncovered)
	assert.Equal(t, []string{"黎巴嫩"}, cov.Undecided)
	assert.False(t, cov.Blocks())
}

func TestConstraint_RelativePreferenceIgnoresTextOnlyLabels(t *testing.T) {
	constraints := bilateralConstraints()
	in := vectorJudgement(labelFixture(1, "qwen3-embedding", unitVec(18)))
	in.Texts = []string{"以色列空袭加沙"}
	want := EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	require.Equal(t, LaneConstraintViolated, want.Verdict)
	in.Texts = append(in.Texts, "黎巴嫩停火谈判")
	assert.Equal(t, want, EvaluateLaneConstraintCoverage(in, constraints, constraintCfg()))
}

func TestConstraint_RelativePreferenceUsesAbsoluteCeiling(t *testing.T) {
	constraints := bilateralConstraints()
	constraints[0].MaxDistance = floatPtr(0.02)
	in := vectorJudgement(labelFixture(1, "qwen3-embedding", unitVec(18)), labelFixture(2, "qwen3-embedding", unitVec(72)))
	cov := EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintViolated, cov.Verdict)
	assert.Equal(t, []string{"以色列"}, cov.Uncovered)
}

func TestConstraint_SingleConstraintUsesLiteralLabels(t *testing.T) {
	topic := repository.BoardPersistentTopic{SubjectTerms: []string{"DeepSeek"}, SubjectAliases: []string{"深度求索", "dsh"}}
	atDistance030 := labelFixture(1, "qwen3-embedding", []float64{0.7, 0.714142843})
	cfg := constraintCfg()
	cfg.ConstraintMaxDistanceDefault = 0
	for _, tc := range []struct {
		name, term, text string
		vectors          []repository.LaneLabelVector
		maxDistance      *float64
		want             LaneConstraintVerdict
	}{
		{"distance 0.30 is not a literal hit", "DeepSeek", "AI 图标设计", []repository.LaneLabelVector{atDistance030}, floatPtr(0.45), LaneConstraintViolated},
		{"distance 0.30 with a literal hit", "DeepSeek", "DeepSeek Flash 性能下降", []repository.LaneLabelVector{atDistance030}, floatPtr(0.45), LaneConstraintSatisfied},
		{"literal hit beyond the override", "DeepSeek", "DeepSeek Flash 性能下降", []repository.LaneLabelVector{atDistance030}, floatPtr(0.20), LaneConstraintSatisfied},
		{"literal hit with no ceiling", "DeepSeek", "DeepSeek Flash 性能下降", []repository.LaneLabelVector{atDistance030}, nil, LaneConstraintSatisfied},
		{"identical vector without a literal hit", "DeepSeek", "SVG 图标", []repository.LaneLabelVector{labelFixture(1, "qwen3-embedding", unitVec(0))}, nil, LaneConstraintViolated},
		{"alias ignores case", "DeepSeek", "DSH 插件市场上线", []repository.LaneLabelVector{atDistance030}, nil, LaneConstraintSatisfied},
		{"alias is a substring", "DeepSeek", "dsh-market-pro 插件市场上线", []repository.LaneLabelVector{atDistance030}, nil, LaneConstraintSatisfied},
		{"alias does not expand other terms", "图标", "DSH 插件市场上线", []repository.LaneLabelVector{atDistance030}, nil, LaneConstraintViolated},
		{"literal hit without a vector", "DeepSeek", "深度求索发布新模型", nil, nil, LaneConstraintSatisfied},
		{"literal hit across vector spaces", "DeepSeek", "深度求索发布新模型", []repository.LaneLabelVector{labelFixture(1, "foreign", unitVec(90))}, nil, LaneConstraintSatisfied},
	} {
		t.Run(tc.name, func(t *testing.T) {
			constraint := laneConstraintFixture(tc.term, repository.LaneConstraintModeRequired, unitVec(0), floatPtr(1), tc.maxDistance)
			in := laneGroupJudgement{Topic: topic, Vectors: tc.vectors, Texts: []string{tc.text}}
			cov := EvaluateLaneConstraintCoverage(in, []repository.TopicLaneConstraint{constraint}, cfg)
			assert.Equal(t, tc.want, cov.Verdict)
			if tc.want == LaneConstraintSatisfied {
				assert.Equal(t, []string{tc.term}, cov.Covered)
			} else {
				assert.Equal(t, []string{tc.term}, cov.Uncovered)
			}
		})
	}
}

func TestConstraint_NoPeerPerVectorSpace(t *testing.T) {
	constraints := bilateralConstraints()
	constraints[1].EmbeddingModel = "foreign"
	in := laneGroupJudgement{Texts: []string{"以色列空袭加沙", "黎巴嫩停火谈判"}}
	cov := EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
	assert.Equal(t, []string{"以色列", "黎巴嫩"}, cov.Covered)

	// A cross-space vector can make a relative leg undecidable, but cannot
	// excuse a literal miss on a leg in a different space.
	in.Texts = in.Texts[:1]
	in.Vectors = []repository.LaneLabelVector{labelFixture(1, "foreign", unitVec(90)), labelFixture(2, "qwen3-embedding", unitVec(0))}
	constraints = append(constraints, laneConstraintFixture("加沙", repository.LaneConstraintModeRequired, unitVec(90), nil, nil))
	cov = EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintViolated, cov.Verdict)
	assert.Equal(t, []string{"黎巴嫩"}, cov.Uncovered)
	assert.Equal(t, []string{"加沙"}, cov.Undecided)
}

// --- 3.5 preferred 不参与拦截 ----------------------------------------------

// TestConstraint_PreferredNeverBlocks covers Scenario「preferred 未覆盖不拦截」.
func TestConstraint_PreferredNeverBlocks(t *testing.T) {
	constraints := []repository.TopicLaneConstraint{
		laneConstraintFixture("真主党", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil),
	}
	in := laneGroupJudgement{Texts: []string{"以色列空袭加沙"}}
	cov := EvaluateLaneConstraintCoverage(in, constraints, constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
	assert.Equal(t, 0, cov.Required, "preferred 不计入 required 数")
}

// TestConstraint_PreferredDoesNotJoinTheReferenceSet pins the reading of
// 「preferred SHALL NOT 参与拦截判定」: a preferred anchor must not become a
// competitor that tightens a required leg's relative preference.
func TestConstraint_PreferredDoesNotJoinTheReferenceSet(t *testing.T) {
	requiredOnly := []repository.TopicLaneConstraint{
		laneConstraintFixture("以色列", repository.LaneConstraintModeRequired, []float64{1, 0}, nil, nil),
	}
	withPreferred := append(requiredOnly,
		laneConstraintFixture("黎巴嫩", repository.LaneConstraintModePreferred, []float64{0, 1}, nil, nil))

	in := vectorJudgement(labelFixture(1, "qwen3-embedding", unitVec(18)))
	in.Texts = []string{"以色列空袭加沙"}
	a := EvaluateLaneConstraintCoverage(in, requiredOnly, constraintCfg())
	b := EvaluateLaneConstraintCoverage(in, withPreferred, constraintCfg())
	assert.Equal(t, a.Verdict, b.Verdict, "adding a preferred constraint SHALL NOT change a required leg's verdict")
}

// --- 3.6 无标签 section ---------------------------------------------------

// TestConstraint_NoLabelsSkipsCheck covers Scenario「无标签 section 跳过约束检查」.
func TestConstraint_NoLabelsSkipsCheck(t *testing.T) {
	cov := EvaluateLaneConstraintCoverage(laneGroupJudgement{}, bilateralConstraints(), constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
	assert.False(t, cov.Blocks())
}

// --- 3.7 纯函数（无约束 → 满足，零开销） -----------------------------------

func TestConstraint_NoConstraintsIsSatisfied(t *testing.T) {
	cov := EvaluateLaneConstraintCoverage(vectorJudgement(
		labelFixture(1, "qwen3-embedding", unitVec(18)),
	), nil, constraintCfg())
	assert.Equal(t, LaneConstraintSatisfied, cov.Verdict)
}

// --- 2.1 锤文本编码 -------------------------------------------------------

func TestConstraint_AnchorTextMatchesTagEmbeddingTemplate(t *testing.T) {
	assert.Equal(t, "以色列 event", laneConstraintAnchorText("以色列"))
	assert.Equal(t, "黎巴嫩 event", laneConstraintAnchorText(" 黎巴嫩 "))
}

// --- 2.2 锤向量计算 -------------------------------------------------------

func stubEmbed(t *testing.T, wantText string, vec []float64, model string, calls *int) func() {
	t.Helper()
	prev := laneConstraintEmbedFn
	laneConstraintEmbedFn = func(_ context.Context, req airouter.EmbeddingRequest, capability airouter.Capability) (*airouter.EmbeddingResult, error) {
		*calls++
		assert.Equal(t, airouter.CapabilityEmbedding, capability)
		require.Len(t, req.Input, 1)
		assert.Equal(t, wantText, req.Input[0], "锚文本 SHALL 等于 term + \" event\"")
		assert.NotEmpty(t, req.Operation, "ai_call_logs 需要 operation")
		return &airouter.EmbeddingResult{
			Embeddings: [][]float64{vec},
			Model:      model,
			Dimensions: len(vec),
		}, nil
	}
	return func() { laneConstraintEmbedFn = prev }
}

// TestConstraint_ComputeAnchorPassesTextAndModel covers Scenario
// 「短词计算锤向量并记录模型标识」.
func TestConstraint_ComputeAnchorPassesTextAndModel(t *testing.T) {
	calls := 0
	restore := stubEmbed(t, "黎巴嫩 event", []float64{0.1, 0.2, 0.3}, "qwen3-embedding", &calls)
	defer restore()

	vec, model, err := ComputeLaneConstraintAnchor(context.Background(), "黎巴嫩")
	require.NoError(t, err)
	assert.Equal(t, 1, calls)
	assert.Equal(t, []float64{0.1, 0.2, 0.3}, vec)
	assert.Equal(t, "qwen3-embedding", model, "provider 返回的模型名 SHALL 被透传为 embedding_model")
}

// --- 2.3 失败路径 ---------------------------------------------------------

// TestConstraint_AnchorFailuresReturnError covers Scenario「计算失败不落库」的
// 纯函数半边：embedding 报错 / 返回不可解析（空） / 模型名缺失 一律返回错误，
// SHALL NOT 返回零向量。
// 同时锁定「失败带可读原因」：每个分支必须是 *LaneConstraintAnchorError，
// Reason 指向具体现象（写端点把它当 503 文案展示给用户）。
func TestConstraint_AnchorFailuresReturnError(t *testing.T) {
	cases := []struct {
		name   string
		stub   func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error)
		reason string
	}{
		{
			name: "embedding error",
			stub: func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
				return nil, errors.New("network_error")
			},
			reason: laneConstraintReasonEmbedFailed,
		},
		{
			name: "empty embedding",
			stub: func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
				return &airouter.EmbeddingResult{Embeddings: [][]float64{{}}, Model: "qwen3-embedding"}, nil
			},
			reason: laneConstraintReasonEmptyVector,
		},
		{
			name: "missing model name",
			stub: func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
				return &airouter.EmbeddingResult{Embeddings: [][]float64{{0.1, 0.2}}, Model: "  "}, nil
			},
			reason: laneConstraintReasonNoModel,
		},
		{
			name: "non-finite component",
			stub: func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
				return &airouter.EmbeddingResult{Embeddings: [][]float64{{math.NaN()}}, Model: "qwen3-embedding"}, nil
			},
			reason: laneConstraintReasonNonFinite,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			prev := laneConstraintEmbedFn
			laneConstraintEmbedFn = tc.stub
			defer func() { laneConstraintEmbedFn = prev }()

			vec, model, err := ComputeLaneConstraintAnchor(context.Background(), "黎巴嫩")
			require.Error(t, err)
			assert.ErrorIs(t, err, ErrLaneConstraintAnchor)
			assert.Empty(t, vec, "SHALL NOT 返回零向量")
			assert.Empty(t, model)

			var anchorErr *LaneConstraintAnchorError
			require.ErrorAs(t, err, &anchorErr, "失败必须是结构化错误，携可读原因")
			assert.Equal(t, "黎巴嫩", anchorErr.Term)
			assert.Equal(t, tc.reason, anchorErr.Reason)
			msg := anchorErr.UserMessage()
			assert.Contains(t, msg, "黎巴嫩")
			assert.Contains(t, msg, tc.reason)
			assert.NotContains(t, msg, "http://", "客户端文案 SHALL NOT 带内部地址")
		})
	}
}

// --- 1.3/2.3 写入工作流（PG） --------------------------------------------

func setupLaneConstraintWriteTest(t *testing.T) (*repository.TopicGraphRepository, uint) {
	t.Helper()
	db := testutil.SetupTestDB(t)
	repo := repository.NewTopicGraphRepository(db)
	previous := repository.Repo
	repository.Repo = repo
	t.Cleanup(func() { repository.Repo = previous })

	board := models.SemanticLabel{Label: "constraint-board", Slug: "constraint-board", LabelType: "board", Status: "active"}
	require.NoError(t, db.Create(&board).Error)
	now := repository.NormalizeReportDate(time.Now())
	topic := repository.BoardPersistentTopic{
		SemanticBoardID: board.ID,
		Label:           "以黎冲突升级：停火破裂与军事打击",
		Embedding:       repository.FloatsToPgVector([]float64{1, 0}),
		Status:          repository.TopicStatusActive,
		Source:          repository.TopicSourceAuto,
		FirstSeenDate:   now,
		LastSeenDate:    now,
		HitCount:        1,
	}
	require.NoError(t, db.Create(&topic).Error)
	return repo, topic.ID
}

// TestConstraint_AnchorFailurePersistsNothing covers Scenario「计算失败不落库」的
// 落库半边：锤计算失败时接口返回错误且表内零新增行。
func TestConstraint_AnchorFailurePersistsNothing(t *testing.T) {
	repo, topicID := setupLaneConstraintWriteTest(t)

	prev := laneConstraintEmbedFn
	laneConstraintEmbedFn = func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
		return nil, errors.New("network_error")
	}
	defer func() { laneConstraintEmbedFn = prev }()

	_, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "以色列"}})
	require.Error(t, err)

	rows, err := repo.ListTopicLaneConstraints(topicID)
	require.NoError(t, err)
	assert.Empty(t, rows, "计算失败 SHALL NOT 落库")
}

// TestConstraint_PayloadOnlyNeedsTerm covers Scenario「不要求用户补充描述」:
// the payload carries nothing but the short term and the constraint is accepted
// and stored (with the computed vector + model).
func TestConstraint_PayloadOnlyNeedsTerm(t *testing.T) {
	_, topicID := setupLaneConstraintWriteTest(t)

	calls := 0
	restore := stubEmbed(t, "黎巴嫩 event", []float64{0.3, 0.4}, "qwen3-embedding", &calls)
	defer restore()

	var reqs struct {
		Constraints []LaneConstraintRequest `json:"constraints"`
	}
	require.NoError(t, json.Unmarshal([]byte(`{"constraints":[{"term":"黎巴嫩"}]}`), &reqs))

	rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, reqs.Constraints)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "黎巴嫩", rows[0].Term)
	assert.Equal(t, repository.LaneConstraintModeRequired, rows[0].Mode, "mode 缺省落 required")
	assert.Equal(t, "qwen3-embedding", rows[0].EmbeddingModel)
	assert.NotEmpty(t, rows[0].TermEmbedding)
}

// TestConstraint_UnchangedTermReusesStoredAnchor pins the write-path idempotence:
// re-submitting the same term SHALL NOT re-embed (the anchor is a pure function of
// the term, and re-using it keeps the vector space stable when the route degrades).
func TestConstraint_UnchangedTermReusesStoredAnchor(t *testing.T) {
	repo, topicID := setupLaneConstraintWriteTest(t)

	calls := 0
	restore := stubEmbed(t, "以色列 event", []float64{1, 0}, "qwen3-embedding", &calls)
	defer restore()

	_, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "以色列"}})
	require.NoError(t, err)
	assert.Equal(t, 1, calls)

	rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{
		{Term: "以色列", Mode: repository.LaneConstraintModePreferred},
	})
	require.NoError(t, err)
	assert.Equal(t, 1, calls, "同短词重提 SHALL NOT 重算锤向量")
	require.Len(t, rows, 1)
	assert.Equal(t, repository.LaneConstraintModePreferred, rows[0].Mode)
	assert.Equal(t, "qwen3-embedding", rows[0].EmbeddingModel)

	// And the stored set is the caller's set (omission = deletion).
	rows, err = repo.ListTopicLaneConstraints(topicID)
	require.NoError(t, err)
	assert.Len(t, rows, 1)
}

func seedLaneAnchorTag(t *testing.T, repo *repository.TopicGraphRepository, boardID uint, label, aliases string, vector []float64, model string) (uint, string) {
	t.Helper()
	db := repo.DB()
	tag := models.TopicTag{
		Label: label, Slug: "anchor-" + label + "-" + time.Now().Format("150405.000000000"),
		Aliases: aliases, Status: "active", Category: "event",
	}
	require.NoError(t, db.Create(&tag).Error)
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{TopicTagID: tag.ID, SemanticBoardID: boardID}).Error)
	embedding := ""
	if vector != nil {
		embedding = repository.FloatsToPgVector(vector)
		require.NoError(t, db.Create(&tagmodels.TopicTagEmbedding{
			TopicTagID: tag.ID, EmbeddingType: "semantic", EmbeddingVec: embedding,
			Dimension: len(vector), Model: model,
		}).Error)
		var stored tagmodels.TopicTagEmbedding
		require.NoError(t, db.Where("topic_tag_id = ? AND embedding_type = ?", tag.ID, "semantic").First(&stored).Error)
		embedding = stored.EmbeddingVec
	}
	return tag.ID, embedding
}

func TestConstraint_TagAnchorReusedByLabelAndAlias(t *testing.T) {
	for _, tc := range []struct {
		name, label, aliases, term string
	}{
		{"label ignores case and whitespace", "DeepSeek", `[]`, "  deepseek  "},
		{"alias ignores case and whitespace", "深度求索", `[" DSH "]`, "dsh"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo, topicID := setupLaneConstraintWriteTest(t)
			topic, err := repo.GetTopic(topicID)
			require.NoError(t, err)
			_, storedVector := seedLaneAnchorTag(t, repo, topic.SemanticBoardID, tc.label, tc.aliases, []float64{0.6, 0.8}, "tag-model")
			previous := laneConstraintEmbedFn
			laneConstraintEmbedFn = func(context.Context, airouter.EmbeddingRequest, airouter.Capability) (*airouter.EmbeddingResult, error) {
				t.Fatal("embedding service MUST NOT be called when a tag anchor is available")
				return nil, nil
			}
			defer func() { laneConstraintEmbedFn = previous }()

			rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: tc.term}})
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.Equal(t, storedVector, rows[0].TermEmbedding, "must reuse the tag vector byte-for-byte")
			assert.Equal(t, "tag-model", rows[0].EmbeddingModel)
			assert.Equal(t, repository.LaneConstraintModeRequired, rows[0].Mode)
			assert.Equal(t, LaneConstraintAnchorSourceTag, rows[0].AnchorSource)
			assert.Nil(t, rows[0].AnchorHint)
		})
	}
}

func TestConstraint_TermFallbackReceiptAndMissingSemanticVector(t *testing.T) {
	for _, withTag := range []bool{false, true} {
		t.Run(map[bool]string{false: "no matching tag", true: "tag without semantic vector"}[withTag], func(t *testing.T) {
			repo, topicID := setupLaneConstraintWriteTest(t)
			topic, err := repo.GetTopic(topicID)
			require.NoError(t, err)
			if withTag {
				seedLaneAnchorTag(t, repo, topic.SemanticBoardID, "DeepSeek", `[]`, nil, "")
			}
			calls := 0
			restore := stubEmbed(t, "DeepSeek event", []float64{0.3, 0.4}, "term-model", &calls)
			defer restore()
			rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.Equal(t, 1, calls)
			assert.Equal(t, LaneConstraintAnchorSourceTerm, rows[0].AnchorSource)
			require.NotNil(t, rows[0].AnchorHint)
			assert.Contains(t, *rows[0].AnchorHint, "命中可能偏移")
		})
	}
}

func TestConstraint_ResaveUpgradesOnlyWhenTagMatches(t *testing.T) {
	repo, topicID := setupLaneConstraintWriteTest(t)
	calls := 0
	restore := stubEmbed(t, "DeepSeek event", []float64{1, 0}, "term-model", &calls)
	defer restore()
	rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
	require.NoError(t, err)
	oldVector := rows[0].TermEmbedding

	topic, err := repo.GetTopic(topicID)
	require.NoError(t, err)
	tagID, tagVector := seedLaneAnchorTag(t, repo, topic.SemanticBoardID, "DeepSeek", `[]`, []float64{0, 1}, "tag-model")
	rows, err = ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
	require.NoError(t, err)
	assert.Equal(t, 1, calls, "matching tag MUST avoid embedding")
	assert.Equal(t, tagVector, rows[0].TermEmbedding)
	assert.Equal(t, LaneConstraintAnchorSourceTag, rows[0].AnchorSource)

	require.NoError(t, repo.DB().Delete(&tagmodels.TopicTagBoardLabel{}, "topic_tag_id = ?", tagID).Error)
	rows, err = ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
	require.NoError(t, err)
	assert.Equal(t, tagVector, rows[0].TermEmbedding, "unmatched saved term keeps its stored anchor")
	assert.Equal(t, LaneConstraintAnchorSourceTag, rows[0].AnchorSource)
	assert.NotEqual(t, oldVector, rows[0].TermEmbedding)
}

func TestConstraint_IncompatibleTagVectorFallsBackToTerm(t *testing.T) {
	for _, tc := range []struct {
		name, model string
		dimension   int
	}{
		{"dimension mismatch", "current-model", 2},
		{"model mismatch", "retired-model", 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo, topicID := setupLaneConstraintWriteTest(t)
			topic, err := repo.GetTopic(topicID)
			require.NoError(t, err)
			seedLaneAnchorTag(t, repo, topic.SemanticBoardID, "DeepSeek", `[]`, make([]float64, tc.dimension), tc.model)
			db := repo.DB()
			liveTag := models.TopicTag{Label: "live", Slug: "live-" + time.Now().Format("150405.000000000"), Status: "active", Category: "event"}
			require.NoError(t, db.Create(&liveTag).Error)
			require.NoError(t, db.Create(&tagmodels.TopicTagEmbedding{TopicTagID: liveTag.ID, EmbeddingType: "semantic", EmbeddingVec: "[1,0,0]", Dimension: 3, Model: "current-model"}).Error)
			article := models.Article{FeedID: 1, Title: "live", Link: "https://example.com/live-" + time.Now().Format("150405.000000000")}
			require.NoError(t, db.Create(&article).Error)
			require.NoError(t, db.Create(&models.ArticleTopicTag{ArticleID: article.ID, TopicTagID: liveTag.ID}).Error)
			calls := 0
			restore := stubEmbed(t, "DeepSeek event", []float64{1, 0, 0}, "current-model", &calls)
			defer restore()
			rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
			require.NoError(t, err)
			assert.Equal(t, 1, calls)
			assert.Equal(t, LaneConstraintAnchorSourceTerm, rows[0].AnchorSource)
			assert.Equal(t, "current-model", rows[0].EmbeddingModel)
		})
	}
}

func TestConstraint_TagLookupIsScopedToBoard(t *testing.T) {
	repo, topicID := setupLaneConstraintWriteTest(t)
	otherBoard := models.SemanticLabel{Label: "other", Slug: "other-anchor-board", LabelType: "board", Status: "active"}
	require.NoError(t, repo.DB().Create(&otherBoard).Error)
	seedLaneAnchorTag(t, repo, otherBoard.ID, "DeepSeek", `[]`, []float64{0, 1}, "tag-model")
	calls := 0
	restore := stubEmbed(t, "DeepSeek event", []float64{1, 0}, "term-model", &calls)
	defer restore()
	rows, err := ReplaceTopicLaneConstraints(context.Background(), topicID, []LaneConstraintRequest{{Term: "DeepSeek"}})
	require.NoError(t, err)
	assert.Equal(t, 1, calls)
	assert.Equal(t, LaneConstraintAnchorSourceTerm, rows[0].AnchorSource)
}

// TestConstraint_InvalidPayloadRejectedBeforeWrite covers the service-side
// validation contract（400 且 SHALL NOT 部分写入）。
func TestConstraint_InvalidPayloadRejectedBeforeWrite(t *testing.T) {
	repo, topicID := setupLaneConstraintWriteTest(t)
	bad := 1.5
	cases := []struct {
		name string
		reqs []LaneConstraintRequest
	}{
		{"duplicate term", []LaneConstraintRequest{{Term: "以色列"}, {Term: " 以色列 "}}},
		{"empty term", []LaneConstraintRequest{{Term: "  "}}},
		{"invalid mode", []LaneConstraintRequest{{Term: "以色列", Mode: "optional"}}},
		{"margin out of range", []LaneConstraintRequest{{Term: "以色列", Margin: &bad}}},
		{"max_distance out of range", []LaneConstraintRequest{{Term: "以色列", MaxDistance: &bad}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ReplaceTopicLaneConstraints(context.Background(), topicID, tc.reqs)
			require.Error(t, err)
			var badRequest *LaneConstraintValidationError
			assert.ErrorAs(t, err, &badRequest, "客户端载荷问题 SHALL 归为 400 类错误")

			rows, listErr := repo.ListTopicLaneConstraints(topicID)
			require.NoError(t, listErr)
			assert.Empty(t, rows, "非法载荷 SHALL NOT 部分写入")
		})
	}
}
