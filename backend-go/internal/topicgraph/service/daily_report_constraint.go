package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/topicgraph/repository"
)

// 话题辅助标签约束（topic-lane-auxiliary-label-constraint）。
//
// 本文件只做两件事，都是可单测的纯/近纯逻辑：
//   - 约束锤向量的文本编码与计算（tasks 2.1~2.3，design D3/D8）；
//   - 约束覆盖判定（tasks 3.1~3.7，design D2/D7）——**不碰数据库**。
//
// 闸门接入（lane group 级）在 daily_report_lane.go；判定输入（section 的有效
// tag 集合 / tag 向量与模型标识）由 repository 提供，此处只消费。

// LaneConstraintVerdict is the three-state outcome of one coverage judgement
// (tasks 3.7). Only Violated blocks an anchor; Undecided means "无法判定" and
// SHALL NOT 参与拦截（spec「约束判定对不可判情况一律放行」）。
type LaneConstraintVerdict string

const (
	// LaneConstraintSatisfied — every required constraint is covered.
	LaneConstraintSatisfied LaneConstraintVerdict = "satisfied"
	// LaneConstraintViolated — at least one required constraint is decided
	// uncovered; the section SHALL NOT anchor the topic.
	LaneConstraintViolated LaneConstraintVerdict = "violated"
	// LaneConstraintUndecided — nothing violated, but at least one required
	// constraint could not be judged. Passes the gate.
	LaneConstraintUndecided LaneConstraintVerdict = "undecided"
)

// LaneConstraintCoverage is the per-constraint detail of one judgement. The
// verdict is the aggregate; the term lists feed the L2 rework prompt so the
// LLM sees which legs are missing (tasks 4.3「候选含各话题的约束状态」).
type LaneConstraintCoverage struct {
	Verdict LaneConstraintVerdict
	// Required is the number of required constraints on the topic.
	Required int
	// Covered / Uncovered / Undecided carry the terms of the required
	// constraints, partitioned by outcome.
	Covered       []string
	Uncovered     []string
	Undecided     []string
	literalMisses []string
}

// Blocks reports whether the coverage forbids anchoring the topic.
func (c LaneConstraintCoverage) Blocks() bool { return c.Verdict == LaneConstraintViolated }

// laneGroupJudgement keeps text-only labels out of the relative-preference track.
type laneGroupJudgement struct {
	Topic   repository.BoardPersistentTopic
	Vectors []repository.LaneLabelVector
	Texts   []string
	// LabelsMissing marks an unavailable text track: the group has tags but
	// none of their labels resolved. Literal anchors are then undecided
	// instead of violated; the vector track judges on as usual.
	LabelsMissing bool
}

// laneConstraintAnchor carries the inputs for both judgement tracks.
type laneConstraintAnchor struct {
	term           string
	vec            []float64
	model          string
	margin         float64
	maxDistance    float64
	hasMaxDistance bool
	literal        []string
}

const (
	LaneConstraintAnchorSourceTag  = "tag"
	LaneConstraintAnchorSourceTerm = "term"
	laneConstraintAnchorTermHint   = "该词没有对应的已打标签，命中可能偏移；建议改用标签里真实出现的词"
)

// laneConstraintAnchorText builds the fallback anchor text for a user-supplied
// short term: `term + " " + "event"`（design D3）. It is used only when no
// usable semantic vector exists on a matching board tag.
//
// 为什么拼 `event`：锤与**被测对象**同构——被测的是 section 的 event 类标签，
// 而 tag 向量文本是 buildTagEmbeddingText 的 `label . description aliases
// category` 模板。本地空间实测分离度：V1_prod×event 64.4% > V1_prod×keyword
// 53.6% > V2_bare×keyword 46.8% > V1_prod×裸词 26.2%（裸词锤两锚间距仅 0.139，
// 判别力坦塌）。
func laneConstraintAnchorText(term string) string {
	return strings.TrimSpace(term) + " " + "event"
}

// EmbedFn is the embedding call signature the anchor computation depends on
// (airouter.Router.Embed). Declared as a func type so tests can stub it and
// assert the exact input text / model pass-through（tasks 2.2）.
type EmbedFn func(ctx context.Context, req airouter.EmbeddingRequest, capability airouter.Capability) (*airouter.EmbeddingResult, error)

// laneConstraintEmbedFn is the swappable embedding hook (default: airouter's
// current ordered-failover route — design D8，不在业务层重复实现顺位逻辑).
var laneConstraintEmbedFn EmbedFn = func(ctx context.Context, req airouter.EmbeddingRequest, capability airouter.Capability) (*airouter.EmbeddingResult, error) {
	return airouter.NewRouter().Embed(ctx, req, capability)
}

// ErrLaneConstraintAnchor is the sentinel for anchor computation failures
// (embedding unavailable / unparseable / dimension mismatch). The write path
// answers 5xx and MUST NOT persist a row (spec「计算失败不落库」).
//
// 具体失败一律包成 LaneConstraintAnchorError 返回，调用方用 errors.As 取
// 可读原因；errors.Is 仍然命中本 sentinel（多链 Unwrap）。
var ErrLaneConstraintAnchor = errors.New("lane constraint anchor failed")

// LaneConstraintAnchorError is a structured anchor failure: which short term
// failed and a **用户可照做的中文原因**（不含内部 URL / provider 原文——原始
// 错误只进日志）。
//
// 为什么要结构体而不是裸 fmt.Errorf：写端点要把这类失败答成 503 并直接展示
// 原因（2026-11-25 事故：embedding 服务挂了只回 "failed to compute constraint
// anchors"，用户无从判断是短词填错还是服务不可用）。
type LaneConstraintAnchorError struct {
	Term   string
	Reason string
	// Cause 是原始错误（网络错误 / 维度不符等），仅用于日志与诊断。
	Cause error
}

// Error keeps the log line greppable: the sentinel prefix plus term, reason
// and the raw cause.
func (e *LaneConstraintAnchorError) Error() string {
	if e.Cause == nil {
		return fmt.Sprintf("%v: %q: %s", ErrLaneConstraintAnchor, e.Term, e.Reason)
	}
	return fmt.Sprintf("%v: %q: %s: %v", ErrLaneConstraintAnchor, e.Term, e.Reason, e.Cause)
}

// Unwrap exposes two chains: the sentinel (errors.Is back-compat) and the raw
// cause (errors.Is / diagnostics on the underlying network error).
func (e *LaneConstraintAnchorError) Unwrap() []error {
	if e.Cause == nil {
		return []error{ErrLaneConstraintAnchor}
	}
	return []error{ErrLaneConstraintAnchor, e.Cause}
}

// UserMessage is the client-facing text: 前端原样展示（toast / 行内提示），
// 所以只说「哪个短词、什么原因、下一步做什么」，不夹内部地址。
func (e *LaneConstraintAnchorError) UserMessage() string {
	return fmt.Sprintf("约束「%s」锚向量计算失败：%s", e.Term, e.Reason)
}

// Anchor failure reasons. 每个都写成「现象 + 下一步」，因为这是用户唯一能
// 看到的说明；改动时保持不含内部主机名/URL。
const (
	laneConstraintReasonEmbedFailed    = "embedding 服务不可用或调用失败，请确认 embedding 服务已启动后重试"
	laneConstraintReasonEmptyVector    = "embedding 服务返回了空向量，请稍后重试"
	laneConstraintReasonNonFinite      = "embedding 服务返回的向量含非法数值，请检查 embedding 服务"
	laneConstraintReasonNoModel        = "embedding 服务未返回模型名，请检查 embedding 服务配置"
	laneConstraintReasonDimensionSpace = "向量维度 %d 与既有向量空间 %q 的 %d 维不一致（更换 embedding 模型后需重算该话题的全部约束）"
)

// LaneConstraintValidationError marks a client-side payload problem (400).
type LaneConstraintValidationError struct {
	Message string
}

func (e *LaneConstraintValidationError) Error() string { return e.Message }

func laneConstraintBadRequest(format string, args ...any) *LaneConstraintValidationError {
	return &LaneConstraintValidationError{Message: fmt.Sprintf(format, args...)}
}

// ComputeLaneConstraintAnchor computes one short term's anchor vector with the
// current embedding route and returns the model name reported by the provider
// (persisted as embedding_model so judgement can skip cross-space tags).
//
// 失败一律返回错误、SHALL NOT 返回零向量（spec「计算失败不落库」）：不可解析 /
// 空向量 / NaN / 模型名为空都归为失败——没有模型名的锤无法识别向量空间，留着
// 只会让判定默默失效。
func ComputeLaneConstraintAnchor(ctx context.Context, term string) (vector []float64, model string, err error) {
	text := laneConstraintAnchorText(term)
	result, err := laneConstraintEmbedFn(ctx, airouter.EmbeddingRequest{
		Input:     []string{text},
		Operation: "topicgraph.lane_constraint_anchor",
		SessionID: SessionIDFromContext(ctx),
		Metadata: map[string]any{
			"operation": "lane_constraint_anchor",
			"term":      term,
		},
	}, airouter.CapabilityEmbedding)
	if err != nil {
		return nil, "", &LaneConstraintAnchorError{Term: term, Reason: laneConstraintReasonEmbedFailed, Cause: err}
	}
	if result == nil || len(result.Embeddings) == 0 || len(result.Embeddings[0]) == 0 {
		return nil, "", &LaneConstraintAnchorError{Term: term, Reason: laneConstraintReasonEmptyVector}
	}
	vec := result.Embeddings[0]
	for i, v := range vec {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return nil, "", &LaneConstraintAnchorError{
				Term:   term,
				Reason: laneConstraintReasonNonFinite,
				Cause:  fmt.Errorf("non-finite component %d", i),
			}
		}
	}
	if strings.TrimSpace(result.Model) == "" {
		return nil, "", &LaneConstraintAnchorError{Term: term, Reason: laneConstraintReasonNoModel}
	}
	return vec, result.Model, nil
}

// laneConstraintEffectiveMargin resolves the relative-preference strictness:
// the row override when set, else the ai_settings global default (design D4).
func laneConstraintEffectiveMargin(margin *float64, cfg repository.PersistentTopicConfig) float64 {
	if margin != nil {
		return *margin
	}
	if cfg.ConstraintMarginDefault > 0 {
		return cfg.ConstraintMarginDefault
	}
	return repository.DefaultPersistentTopicConfig().ConstraintMarginDefault
}

// laneConstraintEffectiveMaxDistance resolves the relative-preference ceiling.
// A non-positive value means no ceiling.
func laneConstraintEffectiveMaxDistance(maxDistance *float64, cfg repository.PersistentTopicConfig) (float64, bool) {
	if maxDistance != nil {
		if *maxDistance > 0 {
			return *maxDistance, true
		}
		return 0, false
	}
	if cfg.ConstraintMaxDistanceDefault > 0 {
		return cfg.ConstraintMaxDistanceDefault, true
	}
	return 0, false
}

// laneConstraintAnchors normalises the required constraints of one topic into
// judgement anchors, dropping the ones with an unusable anchor vector (an empty
// / unparseable vector cannot judge anything — the row is only reachable if the
// write path bypassed validation).
func laneConstraintAnchors(topic repository.BoardPersistentTopic, constraints []repository.TopicLaneConstraint, cfg repository.PersistentTopicConfig) []laneConstraintAnchor {
	return laneConstraintAnchorsWhere(topic, constraints, cfg, func(mode string) bool { return mode == repository.LaneConstraintModeRequired })
}

// laneConstraintAnchorsWhere drops unusable anchors before determining peers.
func laneConstraintAnchorsWhere(topic repository.BoardPersistentTopic, constraints []repository.TopicLaneConstraint, cfg repository.PersistentTopicConfig, keep func(mode string) bool) []laneConstraintAnchor {
	anchors := make([]laneConstraintAnchor, 0, len(constraints))
	for _, c := range constraints {
		mode := c.Mode
		if mode == "" {
			mode = repository.LaneConstraintModeRequired
		}
		// preferred 约束 SHALL NOT 参与拦截判定（spec）：它既不拦截也不参与
		// 「相对偏好」的参照集——否则软约束会悄悄把硬门的判定口径收紧。
		if !keep(mode) {
			continue
		}
		vec, err := parsePgVector(c.TermEmbedding)
		if err != nil || len(vec) == 0 {
			continue
		}
		margin := laneConstraintEffectiveMargin(c.Margin, cfg)
		maxDistance, hasMax := laneConstraintEffectiveMaxDistance(c.MaxDistance, cfg)
		anchors = append(anchors, laneConstraintAnchor{
			term:           c.Term,
			vec:            vec,
			model:          c.EmbeddingModel,
			margin:         margin,
			maxDistance:    maxDistance,
			hasMaxDistance: hasMax,
			literal:        repository.LaneTermLiteralPatterns(topic, c.Term),
		})
	}
	return anchors
}

// hasRequiredConstraints reports whether any row is a required constraint
// (empty mode = the column default, required).
func hasRequiredConstraints(constraints []repository.TopicLaneConstraint) bool {
	for _, c := range constraints {
		mode := c.Mode
		if mode == "" {
			mode = repository.LaneConstraintModeRequired
		}
		if mode == repository.LaneConstraintModeRequired {
			return true
		}
	}
	return false
}

// EvaluateLaneConstraintCoverage judges all required anchors independently.
// An anchor with comparable peers uses relative preference; otherwise only
// the group's label text can cover it. Preferred anchors never gate coverage.
func EvaluateLaneConstraintCoverage(in laneGroupJudgement, constraints []repository.TopicLaneConstraint, cfg repository.PersistentTopicConfig) LaneConstraintCoverage {
	anchors := laneConstraintAnchors(in.Topic, constraints, cfg)
	out := LaneConstraintCoverage{
		Verdict:  LaneConstraintSatisfied,
		Required: len(anchors),
	}
	if len(anchors) == 0 {
		// 话题确实绑了 required 约束、但锤向量读不出来（脏行）：无法判定，放行。
		// 没有 required 约束（或全是 preferred）才是真正的「满足」。
		if hasRequiredConstraints(constraints) {
			out.Verdict = LaneConstraintUndecided
		}
		return out
	}
	if len(in.Vectors) == 0 && len(in.Texts) == 0 && !in.LabelsMissing {
		return out // 无标签 section → 跳过检查
	}

	var vectorMisses []string
	skippedCrossSpace := false
	for i := range anchors {
		// Comparable peers: the *other required* anchors in the same vector
		// space (different model / dimension cannot be compared at all).
		peers := make([]laneConstraintAnchor, 0, len(anchors))
		for j := range anchors {
			if j == i || anchors[j].model != anchors[i].model || len(anchors[j].vec) != len(anchors[i].vec) {
				continue
			}
			peers = append(peers, anchors[j])
		}
		coverage, skipped := judgeLaneConstraintAnchor(anchors[i], peers, in)
		skippedCrossSpace = skippedCrossSpace || skipped
		switch coverage {
		case anchorCovered:
			out.Covered = append(out.Covered, anchors[i].term)
		case anchorUndecided:
			out.Undecided = append(out.Undecided, anchors[i].term)
		default:
			out.Uncovered = append(out.Uncovered, anchors[i].term)
			if len(peers) == 0 {
				out.literalMisses = append(out.literalMisses, anchors[i].term)
			} else {
				vectorMisses = append(vectorMisses, anchors[i].term)
			}
		}
	}
	if skippedCrossSpace && len(vectorMisses) > 0 {
		// 跨空间缺的是向量证据，不影响已看完全部标签文字的字面判定。
		out.Undecided = append(out.Undecided, vectorMisses...)
		out.Uncovered = out.literalMisses
	}
	if len(out.Uncovered) > 0 {
		out.Verdict = LaneConstraintViolated
	} else if len(out.Undecided) > 0 {
		out.Verdict = LaneConstraintUndecided
	}
	return out
}

// anchorCoverage is the three-state judgement of one constraint anchor against a
// label set.
type anchorCoverage int

const (
	anchorUncovered anchorCoverage = iota
	anchorCovered
	anchorUndecided
)

// judgeLaneConstraintAnchor applies the relative-preference rule to one anchor
// (spec「约束覆盖判定语义」): the anchor is covered ⟺ some label t has
// d(t,A)+margin < d(t,P) for every peer P (strict — equality is not coverage)
// and d(t,A) < max_distance when a ceiling is in play. Without peers, only
// literal label text matters. Both required and preferred use this rule.
func judgeLaneConstraintAnchor(anchor laneConstraintAnchor, peers []laneConstraintAnchor, in laneGroupJudgement) (anchorCoverage, bool) {
	if len(peers) == 0 {
		if in.LabelsMissing {
			// 标签文字读不出来是字面轨缺证据，不是「没命中」：不可判，不判违反。
			return anchorUndecided, false
		}
		for _, text := range in.Texts {
			if repository.MatchesLaneTermLiteral(text, anchor.literal) {
				return anchorCovered, false
			}
		}
		return anchorUncovered, false
	}

	labels := in.Vectors
	type candidate struct {
		toAnchor   float64
		toPeerBest []float64
	}
	cands := make([]candidate, 0, len(labels))
	skippedCrossSpace := false
	for _, label := range labels {
		if label.Model == "" || label.Model != anchor.model || len(label.Vector) != len(anchor.vec) {
			skippedCrossSpace = true
			continue // 跨向量空间 → 跳过（不判满足也不判违反）
		}
		d := cosineFloats(label.Vector, anchor.vec)
		if !isFiniteDistance(d) {
			continue
		}
		peersD := make([]float64, len(peers))
		usable := true
		for k := range peers {
			pd := cosineFloats(label.Vector, peers[k].vec)
			if !isFiniteDistance(pd) {
				usable = false
				break
			}
			peersD[k] = pd
		}
		if !usable {
			continue
		}
		cands = append(cands, candidate{toAnchor: d, toPeerBest: peersD})
	}
	if len(cands) == 0 {
		// 场上找不到可比 tag（跨空间 / 空向量）：无法判定。
		return anchorUndecided, skippedCrossSpace
	}
	for _, c := range cands {
		if anchor.hasMaxDistance && c.toAnchor >= anchor.maxDistance {
			continue // 绝对上限：离锤太远，相对偏好的优势不具判别意义
		}
		better := true
		for _, pd := range c.toPeerBest {
			if !(c.toAnchor+anchor.margin < pd) {
				better = false
				break
			}
		}
		if better {
			return anchorCovered, skippedCrossSpace
		}
	}
	return anchorUncovered, skippedCrossSpace
}

// LanePreferredHit reports whether a label set hits a topic's preferred
// constraints, and which preferred terms were hit. It is the input of the
// 同距仲裁 (spec topic-lane-constraint / design D7) and nothing else: preferred
// constraints never block, never count as required and are never used as a
// reference for the required gate. Here the reference set is every *other*
// constraint of the topic (required or preferred) in the same vector space —
// the relative-preference rule reads the same way for both modes; an anchor
// without comparable peers matches literal label text.
func LanePreferredHit(in laneGroupJudgement, constraints []repository.TopicLaneConstraint, cfg repository.PersistentTopicConfig) (hit bool, terms []string) {
	preferred := laneConstraintAnchorsWhere(in.Topic, constraints, cfg, func(mode string) bool { return mode == repository.LaneConstraintModePreferred })
	if len(preferred) == 0 || (len(in.Vectors) == 0 && len(in.Texts) == 0) {
		return false, nil
	}
	all := laneConstraintAnchorsWhere(in.Topic, constraints, cfg, func(string) bool { return true })
	for _, p := range preferred {
		peers := make([]laneConstraintAnchor, 0, len(all))
		for _, a := range all {
			if a.term == p.term || a.model != p.model || len(a.vec) != len(p.vec) {
				continue
			}
			peers = append(peers, a)
		}
		if coverage, _ := judgeLaneConstraintAnchor(p, peers, in); coverage == anchorCovered {
			hit = true
			terms = append(terms, p.term)
		}
	}
	return hit, terms
}

// isFiniteDistance guards against the MaxFloat64 sentinel cosineFloats returns
// for mismatched / zero-norm vectors.
func isFiniteDistance(d float64) bool {
	return !math.IsNaN(d) && !math.IsInf(d, 0) && d < math.MaxFloat64
}

// LaneConstraintRequest is one entry of the PUT body. The client supplies only
// the short term (and optionally mode / margin / max_distance) — SHALL NOT be
// asked for a description（spec「不要求用户补充描述」）.
type LaneConstraintRequest struct {
	Term        string   `json:"term"`
	Mode        string   `json:"mode"`
	Margin      *float64 `json:"margin"`
	MaxDistance *float64 `json:"max_distance"`
}

// LaneSubjectTermsRequest is the optional subject-term part of the lane
// configuration PUT body. A nil request leaves the lane's subject columns
// untouched; a present (even empty) one replaces them.
type LaneSubjectTermsRequest struct {
	Terms   []string `json:"subject_terms"`
	Aliases []string `json:"subject_aliases"`
}

// LaneConfigurationResult is the outcome of a lane configuration write.
type LaneConfigurationResult struct {
	Constraints    []repository.TopicLaneConstraint
	SubjectTerms   []string
	SubjectAliases []string
	// Feedback is the literal hit-rate feedback over the lane's rolling window
	// (task 4.2). Never nil.
	Feedback *repository.LaneSubjectTermsFeedback
}

// ReplaceTopicLaneConstraints performs the full-replacement PUT workflow:
// normalise + validate the payload (400 on any invalid entry, no partial
// write), reuse stored anchors for unchanged terms, compute anchors for new
// terms with the current embedding route (5xx on failure, nothing written),
// then commit the whole set in one transaction.
func ReplaceTopicLaneConstraints(ctx context.Context, topicID uint, reqs []LaneConstraintRequest) ([]repository.TopicLaneConstraint, error) {
	result, err := ReplaceTopicLaneConfiguration(ctx, topicID, reqs, nil)
	if err != nil {
		return nil, err
	}
	return result.Constraints, nil
}

// ReplaceTopicLaneConfiguration is ReplaceTopicLaneConstraints plus the
// lane's subject terms / aliases, written in the same transaction, and the
// 主体术语命中率反馈 the endpoint returns (spec「主体术语配置的命中率反馈」):
// hit / decidable section counts over the current candidate window for every
// subject term, alias and constraint short term, a hint when the rate is low,
// 「无法评估」 when nothing is decidable. The feedback is advisory — a low rate
// never rejects the write (spec: SHALL NOT 静默接受 ≠ 拒绝).
func ReplaceTopicLaneConfiguration(ctx context.Context, topicID uint, reqs []LaneConstraintRequest, subject *LaneSubjectTermsRequest) (*LaneConfigurationResult, error) {
	inputs, err := laneConstraintInputsFromRequests(reqs)
	if err != nil {
		return nil, err
	}
	var subjectInput *repository.LaneSubjectTermsInput
	if subject != nil {
		subjectInput = &repository.LaneSubjectTermsInput{Terms: append([]string(nil), subject.Terms...), Aliases: append([]string(nil), subject.Aliases...)}
		if err := repository.ValidateLaneSubjectTermsInput(subjectInput); err != nil {
			return nil, laneConstraintBadRequest("%s", err.Error())
		}
	}
	existing, err := repository.Repo.ListTopicLaneConstraints(topicID)
	if err != nil {
		return nil, err
	}
	stored := make(map[string]repository.TopicLaneConstraint, len(existing))
	for _, row := range existing {
		stored[row.Term] = row
	}

	topic, err := repository.Repo.GetTopic(topicID)
	if err != nil {
		return nil, err
	}
	for i := range inputs {
		in := &inputs[i]
		if err := resolveLaneConstraintAnchor(ctx, topic.SemanticBoardID, in, stored[in.Term]); err != nil {
			return nil, err
		}
	}

	if err := repository.Repo.ReplaceTopicLaneConfiguration(topicID, inputs, subjectInput); err != nil {
		return nil, err
	}
	rows, err := repository.Repo.ListTopicLaneConstraints(topicID)
	if err != nil {
		return nil, err
	}
	// Echo what is persisted (the normalised lists when they were written, the
	// stored ones when the request left them untouched).
	topic, err = repository.Repo.GetTopic(topicID)
	if err != nil {
		return nil, err
	}
	result := &LaneConfigurationResult{
		Constraints: rows, SubjectTerms: stringOrEmpty(topic.SubjectTerms), SubjectAliases: stringOrEmpty(topic.SubjectAliases),
	}
	// 命中率是读侧统计：算不出来不应把已经落库的写答成失败，降级为「无法评估」
	// 并记日志。
	probes := laneTermProbes(result.SubjectTerms, result.SubjectAliases, rows)
	feedback, fErr := repository.Repo.ComputeLaneTermHitFeedback(topicID, probes)
	if fErr != nil {
		logging.Warnf("daily-report: subject term hit feedback for topic %d unavailable: %v", topicID, fErr)
		feedback = &repository.LaneSubjectTermsFeedback{
			State: repository.LaneTermFeedbackUndecidable, Hint: repository.LaneTermFeedbackUndecidableHint,
			Terms: make([]repository.LaneTermHitFeedback, 0, len(probes)),
		}
		for _, probe := range probes {
			feedback.Terms = append(feedback.Terms, repository.LaneTermHitFeedback{
				Term: probe.Term, Source: probe.Source, State: repository.LaneTermFeedbackUndecidable, Hint: repository.LaneTermFeedbackUndecidableHint,
			})
		}
	}
	result.Feedback = feedback
	return result, nil
}

func stringOrEmpty(items []string) []string {
	if items == nil {
		return []string{}
	}
	return items
}

// laneTermProbes lists every term the feedback measures: subject terms, their
// aliases and the constraint short terms (spec「泳道主体词（含约束短词）」).
func laneTermProbes(terms, aliases []string, constraints []repository.TopicLaneConstraint) []repository.LaneTermProbe {
	probes := make([]repository.LaneTermProbe, 0, len(terms)+len(aliases)+len(constraints))
	for _, term := range terms {
		probes = append(probes, repository.LaneTermProbe{Term: term, Source: repository.LaneTermSourceSubject})
	}
	for _, alias := range aliases {
		probes = append(probes, repository.LaneTermProbe{Term: alias, Source: repository.LaneTermSourceAlias})
	}
	for _, c := range constraints {
		probes = append(probes, repository.LaneTermProbe{Term: c.Term, Source: repository.LaneTermSourceConstraint})
	}
	return probes
}

// resolveLaneConstraintAnchor prefers a matching board tag's semantic vector.
// A saved term with no matching tag keeps its stored anchor; a tag match with
// no usable semantic vector falls back to the bare-term approximation.
func resolveLaneConstraintAnchor(ctx context.Context, boardID uint, in *repository.LaneConstraintInput, stored repository.TopicLaneConstraint) error {
	candidates, err := repository.Repo.FindLaneTagAnchorCandidates(boardID, in.Term)
	if err != nil {
		return err
	}
	if len(candidates) == 0 && stored.TermEmbedding != "" {
		in.TermEmbedding = stored.TermEmbedding
		in.EmbeddingModel = stored.EmbeddingModel
		in.AnchorSource = stored.AnchorSource
		if in.AnchorSource == "" {
			in.AnchorSource = LaneConstraintAnchorSourceTerm
		}
		in.AnchorHint = stored.AnchorHint
		return nil
	}
	if embedding, model, ok := usableLaneTagAnchor(candidates, in.Term); ok {
		in.TermEmbedding = embedding
		in.EmbeddingModel = model
		in.AnchorSource = LaneConstraintAnchorSourceTag
		in.AnchorHint = nil
		return nil
	}
	if len(candidates) > 0 {
		logging.Warnf("daily-report: constraint %q matches board tags but none has a usable semantic vector; falling back to bare term", in.Term)
	}
	vec, model, err := ComputeLaneConstraintAnchor(ctx, in.Term)
	if err != nil {
		return err
	}
	if err := validateLaneConstraintDimension(in.Term, model, len(vec)); err != nil {
		return err
	}
	in.TermEmbedding = repository.FloatsToPgVector(vec)
	in.EmbeddingModel = model
	in.AnchorSource = LaneConstraintAnchorSourceTerm
	hint := laneConstraintAnchorTermHint
	in.AnchorHint = &hint
	return nil
}

func usableLaneTagAnchor(candidates []repository.LaneTagAnchorCandidate, term string) (string, string, bool) {
	liveModel, liveDim, spaceErr := repository.Repo.SampleLiveTagEmbeddingSpace()
	if spaceErr != nil {
		logging.Warnf("daily-report: sample live tag embedding space failed (skipping model check): %v", spaceErr)
	}
	for _, candidate := range candidates {
		if candidate.Embedding == nil || strings.TrimSpace(*candidate.Embedding) == "" || strings.TrimSpace(candidate.Model) == "" {
			logging.Warnf("daily-report: constraint %q matched tag %d (%q) without a semantic vector; trying next candidate", term, candidate.TagID, candidate.Label)
			continue
		}
		vec, err := parsePgVector(*candidate.Embedding)
		if err != nil || len(vec) == 0 {
			logging.Warnf("daily-report: constraint %q matched tag %d with invalid semantic vector: %v", term, candidate.TagID, err)
			continue
		}
		valid := true
		for _, v := range vec {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				valid = false
				break
			}
		}
		if !valid || (candidate.Dimension > 0 && candidate.Dimension != len(vec)) {
			logging.Warnf("daily-report: constraint %q matched tag %d with invalid semantic vector values/dimension; trying next candidate", term, candidate.TagID)
			continue
		}
		if spaceErr == nil && liveModel != "" && (candidate.Model != liveModel || (liveDim > 0 && liveDim != len(vec))) {
			logging.Warnf("daily-report: constraint %q matched tag %d in an incompatible vector space (tag=%s/%d, live=%s/%d); trying next candidate", term, candidate.TagID, candidate.Model, len(vec), liveModel, liveDim)
			continue
		}
		return *candidate.Embedding, candidate.Model, true
	}
	return "", "", false
}

func validateLaneConstraintDimension(term, model string, dimension int) error {
	expectedDim, err := repository.Repo.SampleLiveTagEmbeddingDimension(model)
	if err != nil {
		logging.Warnf("daily-report: sample tag embedding dimension for %q failed (skipping dimension check): %v", model, err)
		return nil
	}
	if expectedDim > 0 && expectedDim != dimension {
		return &LaneConstraintAnchorError{
			Term:   term,
			Reason: fmt.Sprintf(laneConstraintReasonDimensionSpace, dimension, model, expectedDim),
		}
	}
	return nil
}

// PrepareManualLaneConstraints validates the optional subject lists in place
// before resolving any constraint anchors or opening the create transaction.
func PrepareManualLaneConstraints(ctx context.Context, boardID uint, reqs []LaneConstraintRequest, subject *repository.LaneSubjectTermsInput) ([]repository.ManualTopicConstraint, error) {
	if subject != nil {
		if err := repository.ValidateLaneSubjectTermsInput(subject); err != nil {
			return nil, laneConstraintBadRequest("%s", err.Error())
		}
	}
	if len(reqs) == 0 {
		return nil, nil
	}
	inputs, err := laneConstraintInputsFromRequests(reqs)
	if err != nil {
		return nil, err
	}
	out := make([]repository.ManualTopicConstraint, 0, len(inputs))
	for _, in := range inputs {
		if err := resolveLaneConstraintAnchor(ctx, boardID, &in, repository.TopicLaneConstraint{}); err != nil {
			return nil, err
		}
		out = append(out, repository.ManualTopicConstraint{
			Term:         in.Term,
			Mode:         in.Mode,
			Anchor:       in.TermEmbedding,
			Model:        in.EmbeddingModel,
			Margin:       in.Margin,
			MaxDistance:  in.MaxDistance,
			AnchorSource: in.AnchorSource,
			AnchorHint:   in.AnchorHint,
		})
	}
	return out, nil
}

// laneConstraintInputsFromRequests normalises the PUT payload into repository
// inputs and validates it (400 on failure). Validation is delegated to the
// repository's single source of truth so the API and the DB rules cannot drift.
func laneConstraintInputsFromRequests(reqs []LaneConstraintRequest) ([]repository.LaneConstraintInput, error) {
	inputs := make([]repository.LaneConstraintInput, 0, len(reqs))
	for i, req := range reqs {
		term := strings.TrimSpace(req.Term)
		if term == "" {
			return nil, laneConstraintBadRequest("constraint #%d: term is required", i+1)
		}
		mode := strings.TrimSpace(req.Mode)
		if mode == "" {
			mode = repository.LaneConstraintModeRequired
		}
		inputs = append(inputs, repository.LaneConstraintInput{
			Term:        term,
			Mode:        mode,
			Margin:      req.Margin,
			MaxDistance: req.MaxDistance,
		})
	}
	if err := repository.ValidateLaneConstraintInputs(inputs); err != nil {
		return nil, laneConstraintBadRequest("%s", err.Error())
	}
	return inputs, nil
}

// LoadLaneConstraintOption loads the gate context for one report run: the
// constraint rows of every anchorable topic plus the day's tag vectors (with
// their embedding model, resolved through article_topic_tags — NOT
// cluster_tag_ids, which is 92.8% dangling on historical sections).
//
// 两条轨各自降级，互不拖累：约束行不可读时降级为「无约束」并记日志——回落到引入
// 约束前的行为（不是「拦下全部」），因为读不到约束就等于不知道该拦什么；这与存量
// 话题零约束的路径完全一致。标签向量不可读时约束照常生效：有可比锚的约束全部
// 判「不可判」放行，只有字面轨（无参照锚的单条约束）继续给出明确结论。
// laneConstraintSource is the read side the gate context needs; the package
// global Repo satisfies it and tests substitute a failing source.
type laneConstraintSource interface {
	ListTopicLaneConstraintsByTopicIDs(topicIDs []uint) (map[uint][]repository.TopicLaneConstraint, error)
	ListLaneConstraintLabelVectors(tagIDs []uint) (map[uint]repository.LaneLabelVector, error)
}

func LoadLaneConstraintOption(topics []repository.BoardPersistentTopic, tagIDs []uint) LaneConstraintOption {
	return loadLaneConstraintOption(topics, tagIDs, repository.Repo)
}

func loadLaneConstraintOption(topics []repository.BoardPersistentTopic, tagIDs []uint, repo laneConstraintSource) LaneConstraintOption {
	if len(topics) == 0 || len(tagIDs) == 0 {
		return LaneConstraintOption{}
	}
	topicIDs := make([]uint, 0, len(topics))
	for _, t := range topics {
		topicIDs = append(topicIDs, t.ID)
	}
	constraints, err := repo.ListTopicLaneConstraintsByTopicIDs(topicIDs)
	if err != nil {
		logging.Warnf("daily-report: load lane constraints failed (gate disabled this run): %v", err)
		return LaneConstraintOption{ConstraintLoadFailed: true}
	}
	if len(constraints) == 0 {
		return LaneConstraintOption{}
	}
	vectors, vErr := repo.ListLaneConstraintLabelVectors(tagIDs)
	if vErr != nil {
		logging.Warnf("daily-report: load lane constraint label vectors failed (vector track undecided this run, literal track active): %v", vErr)
		return WithLaneConstraints(constraints, nil)
	}
	return WithLaneConstraints(constraints, vectors)
}
