package airouter

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/baggage"
	otelCodes "go.opentelemetry.io/otel/codes"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/tracing"
)

const maxResponseSnippet = 10000
const maxPromptRunes = 20000
const maxCachePreviewRunes = 200

var defaultConcurrency = map[Capability]int{
	CapabilityTopicTagging: 3,
	CapabilityDigestPolish: 2,
	CapabilityOpenNotebook: 2,
	CapabilityEmbedding:    5,
	// CapabilityFeedDiscovery: 推荐精排 LLM，低频突发（手动刷新/问答），与总结同档并发。
	CapabilityFeedDiscovery: 2,
	// CapabilityAIDetection: 疑似 AI 判定（add-ai-generated-article-detection design D5）。
	// 独立配额——信号量按 capability 分桶，判定与打标互不挤占；判定池量级远小于
	// 打标池（实测约 98 篇/天），2 并发足够且不与打标抢位。
	CapabilityAIDetection: 2,
}

func truncateSnippet(s string) string {
	runes := []rune(s)
	if len(runes) > maxResponseSnippet {
		return string(runes[:maxResponseSnippet]) + "..."
	}
	return s
}

// formatMessages joins ChatRequest messages into a human-readable prompt string
// for logging. Format: [role]\n{content}\n\n[role]\n{content}. If the result
// exceeds 20000 runes, the first 18000 and last 2000 are kept with a truncation
// marker in between.
func formatMessages(messages []Message) string {
	var b strings.Builder
	for i, m := range messages {
		b.WriteString("[")
		b.WriteString(m.Role)
		b.WriteString("]\n")
		b.WriteString(m.Content)
		if i < len(messages)-1 {
			b.WriteString("\n\n")
		}
	}
	raw := b.String()
	runes := []rune(raw)
	if len(runes) <= maxPromptRunes {
		return raw
	}
	keptHead := runes[:18000]
	keptTail := runes[len(runes)-2000:]
	truncated := len(runes) - 18000 - 2000
	return fmt.Sprintf("%s\n...[truncated %d runes]...\n%s", string(keptHead), truncated, string(keptTail))
}

// encodeTokenUsage marshals a TokenUsage pointer into a JSON string suitable for
// a jsonb column. Returns empty string when usage is nil.
func encodeTokenUsage(u *TokenUsage) string {
	if u == nil {
		return ""
	}
	b, _ := json.Marshal(u)
	return string(b)
}

// isEmptyChatResponse reports whether a transport-successful provider call
// carries no usable assistant content: a nil response or blank content
// (whitespace-only counts as blank). Router.Chat normalizes such results into
// a retryable ProviderError{Code:"empty_response"} so the ordered-fallback
// chain treats them like any other provider failure — observed in production
// as glm board_synthesize returning HTTP 200 with empty assistant content.
func isEmptyChatResponse(resp *ChatResponse) bool {
	return resp == nil || strings.TrimSpace(resp.Content) == ""
}

// chatUsage safely extracts the usage payload from a possibly-nil ChatResponse
// (the nil case means "no body to account for", leaving the failure row's
// token_usage SQL NULL).
func chatUsage(resp *ChatResponse) *TokenUsage {
	if resp == nil {
		return nil
	}
	return resp.Usage
}

// chatFinishReason safely extracts choices[0].finish_reason from a possibly-nil
// ChatResponse for failure-row attribution.
func chatFinishReason(resp *ChatResponse) string {
	if resp == nil {
		return ""
	}
	return resp.FinishReason
}

type Router struct {
	store   *Store
	clients map[string]ProviderClient
	semMap  sync.Map // map[Capability]chan struct{}
}

func NewRouter() *Router {
	store := NewStore(database.DB)
	return &Router{
		store: store,
		clients: map[string]ProviderClient{
			ProviderTypeOpenAICompatible: NewOpenAICompatibleClient(),
			ProviderTypeOllama:           NewOpenAICompatibleClient(),
		},
	}
}

func NewRouterWithStore(store *Store) *Router {
	return &Router{
		store: store,
		clients: map[string]ProviderClient{
			ProviderTypeOpenAICompatible: NewOpenAICompatibleClient(),
			ProviderTypeOllama:           NewOpenAICompatibleClient(),
		},
	}
}

func (r *Router) RegisterClient(providerType string, client ProviderClient) {
	if client == nil {
		return
	}
	r.clients[providerType] = client
}

func (r *Router) resolveConcurrency(capability Capability, route *models.AIRoute) int {
	if route != nil && route.MaxConcurrency > 0 {
		return route.MaxConcurrency
	}
	if n, ok := defaultConcurrency[capability]; ok {
		return n
	}
	return 3
}

func (r *Router) getSemaphore(capability Capability, route *models.AIRoute) chan struct{} {
	n := r.resolveConcurrency(capability, route)
	ch, _ := r.semMap.LoadOrStore(capability, make(chan struct{}, n))
	return ch.(chan struct{})
}

func (r *Router) acquireSem(ctx context.Context, sem chan struct{}) error {
	select {
	case sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (r *Router) releaseSem(sem chan struct{}) {
	select {
	case <-sem:
	default:
	}
}

// levelPtr 把字符串档位转 *string（空串=nil 未指定），适配 effectiveThinkingLevel 的三级指针入参。
func levelPtr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// structuredStageMeta clone 调用方 metadata 并附加 structured_stage（观测还原降级方向
// 的错点，D6）。返回新 map，不修改调用方数据。
func structuredStageMeta(base map[string]any, stage string) map[string]any {
	meta := make(map[string]any, len(base)+1)
	for k, v := range base {
		meta[k] = v
	}
	meta["structured_stage"] = stage
	return meta
}

// correctStructuredJSON 校验结构化响应内容（W5 解析纠错，Router 在拿到 2xx 内容后、
// 返回 ChatResult 前执行）：原文合法 JSON → 原样；否则提取首个平衡 JSON 块再校验。
// 均失败 → false（调用方按 parse_error 尝试失败处理，不把非 JSON 原文冒充结果返回）。
func correctStructuredJSON(content string) (string, bool) {
	trimmed := strings.TrimSpace(content)
	if json.Valid([]byte(trimmed)) {
		return trimmed, true
	}
	extracted, ok := extractBalancedJSON(trimmed)
	if !ok || !json.Valid([]byte(extracted)) {
		return "", false
	}
	return extracted, true
}

func (r *Router) Chat(ctx context.Context, req ChatRequest) (result *ChatResult, err error) {
	ctx, out := beginCall(ctx, req.Capability)
	defer callLogs.RecordCall(out)
	if req.Operation == "" {
		return nil, errors.New("airouter: Operation is required")
	}

	ctx, span := otel.Tracer(tracing.ServiceName).Start(ctx, "Router.Chat")
	defer span.End()
	ctx = ensureTraceID(ctx)
	defer func() {
		if err != nil {
			span.SetStatus(otelCodes.Error, "error")
			span.RecordError(err)
		}
	}()
	span.SetAttributes(attribute.String("ai.capability", string(req.Capability)))
	span.SetAttributes(attribute.String("ai.operation", req.Operation))
	if req.SessionID != "" {
		span.SetAttributes(attribute.String("ai.session_id", req.SessionID))
	}
	if b := baggage.FromContext(ctx); b.Len() > 0 {
		for _, m := range b.Members() {
			span.SetAttributes(attribute.String("baggage."+m.Key(), m.Value()))
		}
	}
	route, bindings, err := r.store.LoadRouteWithModels(req.Capability)
	if err != nil {
		return nil, err
	}

	out.key.route = route.Name
	sem := r.getSemaphore(req.Capability, route)
	if err := r.acquireSem(ctx, sem); err != nil {
		out.skip = true
		return nil, err
	}
	defer r.releaseSem(sem)

	structured := req.JSONMode && req.JSONSchema != nil
	var attemptErrors []error
	for idx, b := range bindings {
		client := r.clients[b.Vendor.ProviderType]
		if client == nil {
			attemptErrors = append(attemptErrors, fmt.Errorf("provider type %s unsupported", b.Vendor.ProviderType))
			continue
		}

		// 四级解析（请求级>绑定级>模型默认>medium）+ 按模型支持度钳制（钳制发生在 wire 之前）。
		effLevel := clampLevel(effectiveThinkingLevel(levelPtr(req.ThinkingLevel), levelPtr(b.ThinkingLevel), b.Model.ThinkingLevel), b.Model.SupportsXhighMax)

		start := time.Now()
		chatResp, attempts, callErr := client.Chat(ctx, b.Vendor, b.Model, effLevel, req)
		latencyMs := int(time.Since(start).Milliseconds())

		// 降级链失败档逐行审计（红线5：每档真实 HTTP 尝试各留一行；W4 RequestMeta
		// 带 structured_stage 供观测还原降级方向）。
		// attempts 含成功档；只有出现失败档才是结构化降级。
		structuredFallback := false
		for _, at := range attempts {
			if at.ErrorCode == "" {
				continue // 成功档由下方常规成功行覆盖
			}
			structuredFallback = true
			out.addUsage(at.Usage)
			r.store.LogCall(ctx, &models.AICallLog{
				Operation:       req.Operation,
				Capability:      string(req.Capability),
				RouteName:       route.Name,
				ProviderName:    b.Vendor.Name,
				Model:           b.Model.Name,
				Success:         false,
				IsFallback:      idx > 0,
				LatencyMs:       at.LatencyMs,
				TokenUsage:      encodeTokenUsage(at.Usage),
				ErrorCode:       at.ErrorCode,
				ErrorMessage:    at.ErrorMsg,
				Prompt:          formatMessages(req.Messages),
				RequestMeta:     encodeMeta(structuredStageMeta(req.Metadata, at.Stage)),
				ResponseSnippet: truncateSnippet(at.ErrorMsg),
				SessionID:       req.SessionID,
			})
		}
		// 降级链穷尽（最后一档仍 4xx）时失败档已逐行留痕，HTTP 层无未记录调用，
		// 不再补一行笼统失败行（1 次 HTTP = 1 行，D5）。
		chainExhausted := len(attempts) > 0 && attempts[len(attempts)-1].ErrorCode != ""

		if callErr == nil && isEmptyChatResponse(chatResp) {
			// Provider boundary normalization: HTTP success with no usable
			// assistant content is a retryable provider failure, not a success.
			// Applies to every provider type uniformly (no per-client special
			// casing) and flows into the existing failure log / fallback path.
			// Observability payloads (fix-deepseek-thinking-empty-response):
			// an HTTP 200 body may still carry a usage block (tokens already
			// consumed, e.g. reasoning burn) and a finish_reason (e.g. "length"
			// for budget exhaustion) — they ride on the error so the failure
			// row can account for them. chatResp may be nil (defensive), and
			// network/HTTP-error paths have neither by construction.
			callErr = &ProviderError{
				Code:         "empty_response",
				Retryable:    true,
				Message:      "provider returned empty response content",
				Usage:        chatUsage(chatResp),
				FinishReason: chatFinishReason(chatResp),
			}
		}

		if callErr == nil {
			content := chatResp.Content
			// 输出清理跟随生效档（specs/ai-thinking-levels）：off 保留原文（含 <think>
			// 标签），非 off 剥离后 TrimSpace。清理在解析纠错之前（先剥标签再提取 JSON）；
			// reasoning_content 独立字段行为保持（client 解析只取 content）。
			if effLevel != ThinkingOff {
				content = stripThinkTags(content)
			}
			if structured {
				if cleaned, ok := correctStructuredJSON(content); ok {
					content = cleaned
				} else {
					// Structured parse failure on an HTTP 200 response: same
					// usage/finish_reason payload rules as empty_response above —
					// the provider did consume the tokens it reported.
					callErr = &ProviderError{
						Code:         "parse_error",
						Retryable:    true,
						Message:      "response does not contain extractable valid JSON",
						Usage:        chatUsage(chatResp),
						FinishReason: chatFinishReason(chatResp),
					}
				}
			}
			if callErr == nil {
				chatResp.Content = content
				out.addUsage(chatResp.Usage)
				meta := req.Metadata
				if structured {
					// 降级链成功时取成功档；单档时取 vendor 声明档位（观测识别结构化调用）。
					stage := b.Vendor.StructuredOutput
					if n := len(attempts); n > 0 {
						stage = attempts[n-1].Stage
					}
					meta = structuredStageMeta(req.Metadata, stage)
				}
				r.store.LogCall(ctx, &models.AICallLog{
					Operation:       req.Operation,
					Capability:      string(req.Capability),
					RouteName:       route.Name,
					ProviderName:    b.Vendor.Name,
					Model:           b.Model.Name,
					Success:         true,
					MustLog:         idx > 0 || structuredFallback,
					IsFallback:      idx > 0,
					LatencyMs:       latencyMs,
					Prompt:          formatMessages(req.Messages),
					RequestMeta:     encodeMeta(meta),
					ResponseSnippet: truncateSnippet(chatResp.Content),
					TokenUsage:      encodeTokenUsage(chatResp.Usage),
					SessionID:       req.SessionID,
				})

				return &ChatResult{
					Content:      chatResp.Content,
					ProviderID:   b.Vendor.ID,
					ProviderName: b.Vendor.Name,
					ModelName:    b.Model.Name,
					RouteName:    route.Name,
					UsedFallback: idx > 0,
					AttemptCount: idx + 1,
					Usage:        chatResp.Usage,
					FinishReason: chatResp.FinishReason,
				}, nil
			}
		}

		providerErr := &ProviderError{}
		code := "provider_error"
		if errors.As(callErr, &providerErr) {
			if providerErr.Code != "" {
				code = providerErr.Code
			}
		}
		// Failure-row accounting (fix-deepseek-thinking-empty-response):
		// token_usage falls back to the error's payload when present (HTTP 200
		// bodies with a usage block), else stays empty → SQL NULL (network /
		// HTTP 4xx-5xx failures have no body usage by construction). The snippet
		// gets a finish_reason= prefix so budget-exhausted empty responses are
		// distinguishable from genuinely-empty server responses.
		errSnippet := callErr.Error()
		if providerErr.FinishReason != "" {
			errSnippet = "finish_reason=" + providerErr.FinishReason + "; " + errSnippet
		}
		if !chainExhausted {
			out.addUsage(providerErr.Usage)
			r.store.LogCall(ctx, &models.AICallLog{
				Operation:       req.Operation,
				Capability:      string(req.Capability),
				RouteName:       route.Name,
				ProviderName:    b.Vendor.Name,
				Model:           b.Model.Name,
				Success:         false,
				IsFallback:      idx > 0,
				LatencyMs:       latencyMs,
				ErrorCode:       code,
				ErrorMessage:    callErr.Error(),
				Prompt:          formatMessages(req.Messages),
				RequestMeta:     encodeMeta(req.Metadata),
				ResponseSnippet: truncateSnippet(errSnippet),
				TokenUsage:      encodeTokenUsage(providerErr.Usage),
				SessionID:       req.SessionID,
			})
		}
		attemptErrors = append(attemptErrors, fmt.Errorf("%s: %w", b.Vendor.Name, callErr))
	}

	finalErr := errors.Join(attemptErrors...)

	return nil, finalErr
}

// LocalFailure 描述一次「本地判定失败」的细节：请求已构造但结论不可用
// （路由缺失、无可用绑定、响应无法解析）。由 LogLocalFailure 落成审计行。
type LocalFailure struct {
	// Code 是错误码（route_not_found / no_providers / parse_error …）。
	Code string
	// Message 是人类可读原因，落 ai_call_logs.error_message。
	Message string
	// ResponseSnippet 是失败现场的可选载荷（如无法解析的模型原文）。
	ResponseSnippet string
	// RouteName / ProviderName / ModelName 在已有 ChatResult 时回填，便于按模型归因。
	RouteName    string
	ProviderName string
	ModelName    string
}

// LogLocalFailure 写一条「本地判定失败」的审计行到 ai_call_logs。
//
// 为什么需要它：Router.Chat 在 LoadRouteWithModels 失败（路由缺失 / 无可用绑定）时
// 早退，不写任何审计行——但「能力未绑定模型 → 判定失败并记入 AI 调用审计」是硬契约
// （add-ai-generated-article-detection spec「判定失败的静默降级」）。同一出口也用于
// 「HTTP 200 但响应不可解析」这类本地判定失败：此时 Router 已写过一行成功行
// （provider 侧确实成功），本地判定失败需额外一行说明，否则审计里看不到失败原因。
//
// prompt / response_snippet 的截断上限与 Chat 路径同款（prompt 20000 runes 保头尾、
// response_snippet 10000 runes），避免两套截断口径。
func (r *Router) LogLocalFailure(ctx context.Context, req ChatRequest, failure LocalFailure) {
	if r == nil || r.store == nil {
		return
	}
	ctx = ensureTraceID(ctx)
	meta := make(map[string]any, len(req.Metadata)+1)
	for k, v := range req.Metadata {
		meta[k] = v
	}
	meta["local_failure"] = true

	snippet := failure.ResponseSnippet
	if snippet == "" {
		snippet = failure.Message
	}

	r.store.LogCall(ctx, &models.AICallLog{
		Operation:       req.Operation,
		Capability:      string(req.Capability),
		RouteName:       failure.RouteName,
		ProviderName:    failure.ProviderName,
		Model:           failure.ModelName,
		Success:         false,
		ErrorCode:       failure.Code,
		ErrorMessage:    failure.Message,
		Prompt:          formatMessages(req.Messages),
		RequestMeta:     encodeMeta(meta),
		ResponseSnippet: truncateSnippet(snippet),
		SessionID:       req.SessionID,
	})
}

// saveEmbeddingCache persists a successful embedding result. Best-effort:
// failures are logged and swallowed so the provider result still returns.
func (r *Router) saveEmbeddingCache(req EmbeddingRequest, model string, res *EmbeddingResult) {
	if !embeddingCacheable(req.Operation) {
		return
	}
	payload := models.EncodeEmbeddingVectors(res.Embeddings)
	rec := &models.AIEmbeddingCache{
		CacheKey:     embeddingCacheKey(model, req.Input),
		Model:        model,
		Operation:    req.Operation,
		Embedding:    payload,
		Dimensions:   res.Dimensions,
		InputPreview: truncateRunes(strings.Join(req.Input, " "), maxCachePreviewRunes),
		CreatedAt:    time.Now(),
	}
	if err := r.store.SaveEmbeddingCache(context.Background(), rec); err != nil {
		logging.Warnf("airouter: embedding cache write failed (key=%s): %v", rec.CacheKey, err)
	}
}

func (r *Router) ResolvePrimaryModel(capability Capability) (*models.AIModel, *models.AIVendor, *models.AIRoute, error) {
	return r.store.ResolvePrimaryModel(capability)
}

// embeddingCacheOperations is the allowlist of operations whose results are
// persisted to ai_embedding_cache. Only operations with recurring identical
// inputs benefit from caching. One-shot content embeddings (article section
// text, aux-label "label + article context" combos, route backfill) are
// effectively write-only: production data showed ~0-10% hit rates while each
// row costs ~30KB, so they are excluded.
var embeddingCacheOperations = map[string]struct{}{
	"tagmanagement.embedding": {},
	// add-article-search：搜索查询 embedding——同查询重复搜索是常态
	// （会话内回查/翻页重查），命中缓存免重复 provider 调用（design D3）。
	"article_search_query": {},
}

// embeddingCacheable reports whether an operation participates in the
// embedding cache (both lookup and save sides).
func embeddingCacheable(operation string) bool {
	_, ok := embeddingCacheOperations[operation]
	return ok
}

// embeddingCacheKey derives the ai_embedding_cache primary key for an
// embedding request. The route's effective model participates in the key so
// different models (or fallback providers with different models) never share
// vectors across incompatible spaces. NUL-separated inputs make the join
// unambiguous.
func embeddingCacheKey(model string, inputs []string) string {
	h := sha256.New()
	h.Write([]byte(model))
	h.Write([]byte{0})
	h.Write([]byte(strings.Join(inputs, "\x00")))
	return hex.EncodeToString(h.Sum(nil))
}

// truncateRunes keeps at most max runes of s.
func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) > max {
		return string(runes[:max])
	}
	return s
}

func (r *Router) Embed(ctx context.Context, req EmbeddingRequest, capability Capability) (result *EmbeddingResult, err error) {
	ctx, out := beginCall(ctx, capability)
	defer callLogs.RecordCall(out)
	if req.Operation == "" {
		return nil, errors.New("airouter: Operation is required")
	}

	ctx, span := otel.Tracer(tracing.ServiceName).Start(ctx, "Router.Embed")
	defer span.End()
	ctx = ensureTraceID(ctx)
	span.SetAttributes(attribute.String("ai.capability", string(capability)))
	span.SetAttributes(attribute.String("ai.operation", req.Operation))
	if req.SessionID != "" {
		span.SetAttributes(attribute.String("ai.session_id", req.SessionID))
	}

	route, bindings, err := r.store.LoadRouteWithModels(capability)
	if err != nil {
		return nil, err
	}

	// 批量请求（input>1，speed-up-tag-embedding D3）：按单条 key 批查/批调/批写，
	// 单条路径（else 分支及下方）key 口径完全不变（历史缓存兼容）。
	out.key.route = route.Name
	if embeddingCacheable(req.Operation) && len(req.Input) > 1 {
		return r.embedBatch(ctx, req, capability, route, bindings)
	}

	// Cache lookup happens BEFORE the semaphore: a hit is a local DB read and
	// must neither queue behind real provider calls nor consume a slot.
	// Operations outside embeddingCacheOperations skip the lookup entirely
	// (their rows are never written, so lookup would always miss) and go
	// straight to the provider below.
	// The cache key intentionally uses the route binding's Model name, not
	// req.Model: no call site sets req.Model today, and the client layer
	// falls back to the binding's model when req.Model is empty. If a future
	// call site starts setting req.Model, normalize the effective model before
	// it participates in the key, otherwise the cached Model field observability
	// becomes inaccurate.
	var lookupStart time.Time
	var cacheKey string
	var cached *models.AIEmbeddingCache
	var lookupErr error
	if embeddingCacheable(req.Operation) {
		lookupStart = time.Now()
		cacheKey = embeddingCacheKey(bindings[0].Model.Name, req.Input)
		cached, lookupErr = r.store.LookupEmbeddingCache(ctx, cacheKey)
	}
	if lookupErr != nil {
		// A broken cache (e.g. table missing) must never block real calls.
		logging.Warnf("airouter: embedding cache lookup failed (key=%s): %v", cacheKey, lookupErr)
	} else if cached != nil {
		vectors, err := models.DecodeEmbeddingVectors(cached.Embedding)
		if err != nil {
			logging.Warnf("airouter: embedding cache decode failed (key=%s): %v", cacheKey, err)
		} else {
			hitMeta := map[string]any{}
			for k, v := range req.Metadata {
				hitMeta[k] = v
			}
			// Set after copying so upstream metadata can never shadow the marker.
			hitMeta["cache_hit"] = true
			r.store.LogCall(ctx, &models.AICallLog{
				Operation:    req.Operation,
				Capability:   string(capability),
				RouteName:    route.Name,
				ProviderName: bindings[0].Vendor.Name,
				Model:        cached.Model,
				Success:      true,
				IsFallback:   false,
				LatencyMs:    int(time.Since(lookupStart).Milliseconds()),
				RequestMeta:  encodeMeta(hitMeta),
				SessionID:    req.SessionID,
			})
			return &EmbeddingResult{
				Embeddings: vectors,
				Model:      cached.Model,
				Dimensions: cached.Dimensions,
				Provider:   bindings[0].Vendor.Name,
			}, nil
		}
	}

	return r.embedSingle(ctx, req, capability, route, bindings)
}

// embedSingle is the pre-batch Embed path for single-input (and
// non-cacheable) requests — behavior and cache-key口径 unchanged.
func (r *Router) embedSingle(ctx context.Context, req EmbeddingRequest, capability Capability, route *models.AIRoute, bindings []RouteModelBinding) (*EmbeddingResult, error) {
	// Cache lookup happens BEFORE the semaphore: a hit is a local DB read and
	// must neither queue behind real provider calls nor consume a slot.
	// Operations outside embeddingCacheOperations skip the lookup entirely
	// (their rows are never written, so lookup would always miss) and go
	// straight to the provider below.
	// The cache key intentionally uses the route binding's Model name, not
	// req.Model: no call site sets req.Model today, and the client layer
	// falls back to the binding's model when req.Model is empty. If a future
	// call site starts setting req.Model, normalize the effective model before
	// it participates in the key, otherwise the cached Model field observability
	// becomes inaccurate.
	var lookupStart time.Time
	var cacheKey string
	var cached *models.AIEmbeddingCache
	var lookupErr error
	if embeddingCacheable(req.Operation) {
		lookupStart = time.Now()
		cacheKey = embeddingCacheKey(bindings[0].Model.Name, req.Input)
		cached, lookupErr = r.store.LookupEmbeddingCache(ctx, cacheKey)
	}
	if lookupErr != nil {
		// A broken cache (e.g. table missing) must never block real calls.
		logging.Warnf("airouter: embedding cache lookup failed (key=%s): %v", cacheKey, lookupErr)
	} else if cached != nil {
		vectors, err := models.DecodeEmbeddingVectors(cached.Embedding)
		if err != nil {
			logging.Warnf("airouter: embedding cache decode failed (key=%s): %v", cacheKey, err)
		} else {
			hitMeta := map[string]any{}
			for k, v := range req.Metadata {
				hitMeta[k] = v
			}
			// Set after copying so upstream metadata can never shadow the marker.
			hitMeta["cache_hit"] = true
			r.store.LogCall(ctx, &models.AICallLog{
				Operation:    req.Operation,
				Capability:   string(capability),
				RouteName:    route.Name,
				ProviderName: bindings[0].Vendor.Name,
				Model:        cached.Model,
				Success:      true,
				IsFallback:   false,
				LatencyMs:    int(time.Since(lookupStart).Milliseconds()),
				RequestMeta:  encodeMeta(hitMeta),
				SessionID:    req.SessionID,
			})
			return &EmbeddingResult{
				Embeddings: vectors,
				Model:      cached.Model,
				Dimensions: cached.Dimensions,
				Provider:   bindings[0].Vendor.Name,
			}, nil
		}
	}

	return r.embedViaBindings(ctx, req, capability, route, bindings, func(model string, res *EmbeddingResult) {
		r.saveEmbeddingCache(req, model, res)
	})
}

// embedBatch handles multi-input cacheable requests (speed-up-tag-embedding
// design D3): per-item cache keys (same single-item key derivation) are looked
// up in one IN query, only misses go to the provider in one batch call, and
// results are written back under per-item keys. Cache failures degrade to
// miss and never block the real call.
func (r *Router) embedBatch(ctx context.Context, req EmbeddingRequest, capability Capability, route *models.AIRoute, bindings []RouteModelBinding) (*EmbeddingResult, error) {
	model := bindings[0].Model.Name
	keys := make([]string, len(req.Input))
	for i, input := range req.Input {
		keys[i] = embeddingCacheKey(model, []string{input})
	}

	lookupStart := time.Now()
	hits, lookupErr := r.store.LookupEmbeddingCacheBatch(ctx, keys)
	if lookupErr != nil {
		// A broken cache must never block real calls: treat as all-miss.
		logging.Warnf("airouter: embedding batch cache lookup failed: %v", lookupErr)
		hits = nil
	}

	out := make([][]float64, len(req.Input))
	dims := 0
	cachedModel := ""
	hitCount := 0
	var missIdx []int
	for i, key := range keys {
		rec, ok := hits[key]
		if !ok {
			missIdx = append(missIdx, i)
			continue
		}
		vectors, err := models.DecodeEmbeddingVectors(rec.Embedding)
		if err != nil || len(vectors) == 0 {
			logging.Warnf("airouter: embedding cache decode failed (key=%s): %v", key, err)
			missIdx = append(missIdx, i)
			continue
		}
		out[i] = vectors[0]
		dims = rec.Dimensions
		cachedModel = rec.Model
		hitCount++
	}

	if hitCount > 0 {
		hitMeta := map[string]any{"cache_hit": true, "batch_hits": hitCount, "batch_size": len(req.Input)}
		for k, v := range req.Metadata {
			hitMeta[k] = v
		}
		r.store.LogCall(ctx, &models.AICallLog{
			Operation:    req.Operation,
			Capability:   string(capability),
			RouteName:    route.Name,
			ProviderName: bindings[0].Vendor.Name,
			Model:        model,
			Success:      true,
			IsFallback:   false,
			LatencyMs:    int(time.Since(lookupStart).Milliseconds()),
			RequestMeta:  encodeMeta(hitMeta),
			SessionID:    req.SessionID,
		})
	}

	if len(missIdx) == 0 {
		return &EmbeddingResult{Embeddings: out, Model: cachedModel, Dimensions: dims, Provider: bindings[0].Vendor.Name}, nil
	}

	missReq := req
	missReq.Input = make([]string, len(missIdx))
	for j, idx := range missIdx {
		missReq.Input[j] = req.Input[idx]
	}

	res, err := r.embedViaBindings(ctx, missReq, capability, route, bindings, func(m string, provRes *EmbeddingResult) {
		// 按单条 key 批写 miss 部分（单条路径的 key 口径，历史缓存兼容）。
		recs := make([]*models.AIEmbeddingCache, len(missIdx))
		for j, idx := range missIdx {
			recs[j] = &models.AIEmbeddingCache{
				CacheKey:     keys[idx],
				Model:        m,
				Operation:    req.Operation,
				Embedding:    models.EncodeEmbeddingVectors([][]float64{provRes.Embeddings[j]}),
				Dimensions:   provRes.Dimensions,
				InputPreview: truncateRunes(req.Input[idx], maxCachePreviewRunes),
				CreatedAt:    time.Now(),
			}
		}
		if err := r.store.SaveEmbeddingCacheBatch(context.Background(), recs); err != nil {
			logging.Warnf("airouter: embedding batch cache write failed: %v", err)
		}
	})
	if err != nil {
		return nil, err
	}
	for j, idx := range missIdx {
		out[idx] = res.Embeddings[j]
	}
	return &EmbeddingResult{Embeddings: out, Model: res.Model, Dimensions: res.Dimensions, Provider: res.Provider}, nil
}

// embedViaBindings runs the ordered provider fallback loop with semaphore
// limiting and per-attempt audit logging. onSuccess is invoked once with the
// winning binding's model name and result (used to persist the cache).
// ProviderError.Retryable=true gets one 200ms backoff retry per binding
// (speed-up-tag-embedding D4) before falling through to the next binding.
func (r *Router) embedViaBindings(ctx context.Context, req EmbeddingRequest, capability Capability, route *models.AIRoute, bindings []RouteModelBinding, onSuccess func(model string, res *EmbeddingResult)) (*EmbeddingResult, error) {
	out := ctx.Value(outcomeKey{}).(*callOutcome)
	sem := r.getSemaphore(capability, route)
	if err := r.acquireSem(ctx, sem); err != nil {
		out.skip = true
		return nil, err
	}
	defer r.releaseSem(sem)

	var attemptErrors []error
	for idx, b := range bindings {
		client := r.clients[b.Vendor.ProviderType]
		if client == nil {
			attemptErrors = append(attemptErrors, fmt.Errorf("provider type %s unsupported", b.Vendor.ProviderType))
			continue
		}

		start := time.Now()
		res, callErr := client.Embed(ctx, b.Vendor, b.Model, req)
		if callErr != nil {
			// D4：可重试 provider 错误（限流/瞬时故障）退避一次再试，仍失败才降级。
			if retryableEmbedError(callErr) {
				var pe *ProviderError
				if errors.As(callErr, &pe) {
					out.addUsage(pe.Usage)
				}
				select {
				case <-ctx.Done():
				case <-time.After(embedProviderRetryBackoff):
				}
				res, callErr = client.Embed(ctx, b.Vendor, b.Model, req)
			}
		}
		latencyMs := int(time.Since(start).Milliseconds())
		if callErr == nil {
			out.addUsage(res.Usage)
			r.store.LogCall(ctx, &models.AICallLog{
				MustLog:      idx > 0,
				Operation:    req.Operation,
				Capability:   string(capability),
				RouteName:    route.Name,
				ProviderName: b.Vendor.Name,
				Model:        b.Model.Name,
				Success:      true,
				IsFallback:   idx > 0,
				LatencyMs:    latencyMs,
				TokenUsage:   encodeTokenUsage(res.Usage),
				RequestMeta:  encodeMeta(req.Metadata),
				SessionID:    req.SessionID,
			})
			onSuccess(b.Model.Name, res)
			return res, nil
		}

		providerErr := &ProviderError{}
		code := "provider_error"
		if errors.As(callErr, &providerErr) {
			if providerErr.Code != "" {
				code = providerErr.Code
			}
		}
		out.addUsage(providerErr.Usage)
		r.store.LogCall(ctx, &models.AICallLog{
			Operation:    req.Operation,
			Capability:   string(capability),
			RouteName:    route.Name,
			ProviderName: b.Vendor.Name,
			Model:        b.Model.Name,
			Success:      false,
			IsFallback:   idx > 0,
			LatencyMs:    latencyMs,
			ErrorCode:    code,
			TokenUsage:   encodeTokenUsage(providerErr.Usage),
			ErrorMessage: callErr.Error(),
			RequestMeta:  encodeMeta(req.Metadata),
			SessionID:    req.SessionID,
		})
		attemptErrors = append(attemptErrors, fmt.Errorf("%s: %w", b.Vendor.Name, callErr))
	}

	return nil, errors.Join(attemptErrors...)
}

// embedProviderRetryBackoff is the single backoff before retrying a
// ProviderError.Retryable=true failure (speed-up-tag-embedding design D4).
const embedProviderRetryBackoff = 200 * time.Millisecond

// retryableEmbedError reports whether err is a ProviderError flagged Retryable
// (e.g. 429/timeout class) — those get one backoff retry per binding.
func retryableEmbedError(err error) bool {
	pe := &ProviderError{}
	return errors.As(err, &pe) && pe.Retryable
}
