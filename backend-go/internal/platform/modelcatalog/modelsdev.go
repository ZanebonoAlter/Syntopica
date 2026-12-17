// Package modelcatalog 查询模型元数据目录（models.dev），供 AI 模型页「填入模型信息」使用。
//
// rework-ai-model-manager-and-nav-badges design D12：后端代理 + 内存缓存（TTL 6 小时）
// + 并发合并（同一时刻只拉一次上游）+ 拉取失败时旧缓存兜底。只读目录，不落盘、不写库。
package modelcatalog

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"syntopica-backend/internal/platform/logging"
)

const (
	// SourceModelsDev 是命中数据的来源标识，落库时写 ai_models.metadata_source。
	SourceModelsDev = "models.dev"
	// DefaultBaseURL 是 models.dev 的全量目录（约 7MB，仅在缓存未命中时拉取）。
	DefaultBaseURL = "https://models.dev/api.json"
	// DefaultTTL 是内存缓存的有效期。
	DefaultTTL = 6 * time.Hour
	// DefaultTimeout 是单次上游拉取的 HTTP 超时。
	DefaultTimeout = 30 * time.Second

	// ReasonNotFound：目录可用但没有匹配的模型。
	ReasonNotFound = "not_found"
	// ReasonUpstreamUnavailable：目录拉取失败且没有任何缓存可用。
	ReasonUpstreamUnavailable = "upstream_unavailable"

	// maxCatalogBytes 限制单次响应的读取量，防御异常巨大的响应体。
	maxCatalogBytes = 64 << 20
)

// Data 是一条命中的模型元数据；目录未提供的规格为 nil（前端不覆盖草稿）。
type Data struct {
	Source          string `json:"source"`
	ProviderID      string `json:"provider_id"`
	ProviderName    string `json:"provider_name"`
	ModelID         string `json:"model_id"`
	ModelName       string `json:"model_name"`
	ContextWindow   *int   `json:"context_window"`
	MaxOutputTokens *int   `json:"max_output_tokens"`
	SupportsVision  *bool  `json:"supports_vision"`
}

// Result 是一次查询的结论：Found 为 true 时 Data 非空；否则 Reason 说明原因。
type Result struct {
	Found   bool   `json:"found"`
	Data    *Data  `json:"data,omitempty"`
	Reason  string `json:"reason,omitempty"`
	Message string `json:"message,omitempty"`
}

type catalogModel struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Attachment bool   `json:"attachment"`
	Modalities struct {
		Input []string `json:"input"`
	} `json:"modalities"`
	Limit struct {
		Context *int `json:"context"`
		Output  *int `json:"output"`
	} `json:"limit"`
}

type catalogProvider struct {
	ID     string                  `json:"id"`
	Name   string                  `json:"name"`
	Models map[string]catalogModel `json:"models"`
}

// catalog 按文档顺序保存 provider，「目录首个」才是确定性的。
type catalog struct {
	Providers []catalogProvider
}

type snapshot struct {
	catalog   *catalog
	fetchedAt time.Time
}

// call 是一次进行中的上游拉取；并发调用方共享同一个 call，完成后读取 snap / err。
type call struct {
	done chan struct{}
	snap *snapshot
	err  error
}

// Client 是 models.dev 目录的带缓存只读查询器。零值不可用，用 New 构造。
type Client struct {
	baseURL string
	http    *http.Client
	ttl     time.Duration
	now     func() time.Time

	mu       sync.Mutex
	snap     *snapshot
	inflight *call
}

type Option func(*Client)

func WithBaseURL(url string) Option { return func(c *Client) { c.baseURL = url } }

func WithHTTPClient(hc *http.Client) Option { return func(c *Client) { c.http = hc } }

func WithTTL(ttl time.Duration) Option { return func(c *Client) { c.ttl = ttl } }

func WithClock(now func() time.Time) Option { return func(c *Client) { c.now = now } }

func New(opts ...Option) *Client {
	c := &Client{baseURL: DefaultBaseURL, http: &http.Client{Timeout: DefaultTimeout},
		ttl: DefaultTTL, now: time.Now}
	for _, opt := range opts {
		opt(c)
	}
	return c
}

// Lookup 按归一化（去空白、小写）后的模型 id 或 name 精确匹配。多个供应商都有同名模型时，
// 优先供应商 id / name 与 vendor 参数匹配者，否则取目录首个。不做模糊匹配——错填规格
// 比留空更糟，匹配不到仍可手填。
func (c *Client) Lookup(ctx context.Context, model, vendor string) Result {
	key := normalize(model)
	if key == "" {
		return Result{Reason: ReasonNotFound, Message: "模型目录中没有找到匹配的模型"}
	}
	snap, err := c.snapshotFor(ctx)
	if snap == nil {
		logging.Warnf("modelcatalog: models.dev unavailable: %v", err)
		return Result{Reason: ReasonUpstreamUnavailable, Message: "模型目录暂时不可用，请稍后重试"}
	}
	vendorKey := normalize(vendor)
	var first, matched *Data
	for i := range snap.catalog.Providers {
		p := &snap.catalog.Providers[i]
		for _, modelKey := range sortedKeys(p.Models) {
			m := p.Models[modelKey]
			if key != normalize(modelKey) && key != normalize(m.ID) && key != normalize(m.Name) {
				continue
			}
			data := toData(p, modelKey, m)
			if first == nil {
				first = data
			}
			if matched == nil && vendorKey != "" &&
				(vendorKey == normalize(p.ID) || vendorKey == normalize(p.Name)) {
				matched = data
			}
		}
	}
	if matched == nil {
		matched = first
	}
	if matched == nil {
		return Result{Reason: ReasonNotFound, Message: "模型目录中没有找到匹配的模型"}
	}
	return Result{Found: true, Data: matched, Message: "已从 models.dev 匹配到模型信息"}
}

// snapshotFor 返回可用目录：未过期的缓存直接用；否则只让一个调用方去拉，其余等待同一次
// 结果。拉取失败时回退到旧缓存（含已过期的，作为最后兜底）；从来没有成功拉取过才返回
// nil 快照与错误。
func (c *Client) snapshotFor(ctx context.Context) (*snapshot, error) {
	c.mu.Lock()
	if c.snap != nil && c.now().Sub(c.snap.fetchedAt) < c.ttl {
		snap := c.snap
		c.mu.Unlock()
		return snap, nil
	}
	if pending := c.inflight; pending != nil {
		c.mu.Unlock()
		select {
		case <-pending.done:
			return pending.snap, pending.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	pending := &call{done: make(chan struct{})}
	c.inflight = pending
	c.mu.Unlock()

	fresh, err := c.fetch(ctx)

	c.mu.Lock()
	c.inflight = nil
	if err == nil {
		c.snap = fresh
	}
	pending.snap, pending.err = c.snap, err
	c.mu.Unlock()
	close(pending.done)
	return pending.snap, pending.err
}

func (c *Client) fetch(ctx context.Context) (*snapshot, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL, nil)
	if err != nil {
		return nil, fmt.Errorf("创建请求失败: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("拉取模型目录失败: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		// 排干响应体，让底层连接可以复用。
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		return nil, fmt.Errorf("模型目录返回 HTTP %d", resp.StatusCode)
	}
	cat, err := parseCatalog(io.LimitReader(resp.Body, maxCatalogBytes))
	if err != nil {
		return nil, fmt.Errorf("解析模型目录失败: %w", err)
	}
	return &snapshot{catalog: cat, fetchedAt: c.now()}, nil
}

// parseCatalog 逐个 key 读顶层对象以保留 provider 的文档顺序。
func parseCatalog(r io.Reader) (*catalog, error) {
	dec := json.NewDecoder(r)
	tok, err := dec.Token()
	if err != nil || tok != json.Delim('{') {
		return nil, fmt.Errorf("unexpected top-level layout")
	}
	cat := &catalog{}
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return nil, err
		}
		id, ok := tok.(string)
		if !ok {
			return nil, fmt.Errorf("provider key is not a string")
		}
		var p catalogProvider
		if err := dec.Decode(&p); err != nil {
			return nil, fmt.Errorf("provider %q: %w", id, err)
		}
		if p.ID == "" {
			p.ID = id
		}
		cat.Providers = append(cat.Providers, p)
	}
	return cat, nil
}

func toData(p *catalogProvider, modelKey string, m catalogModel) *Data {
	id, name := modelKey, m.Name
	if m.ID != "" {
		id = m.ID
	}
	if name == "" {
		name = modelKey
	}
	// 目录未提供图片模态信息时保持 nil（序列化为 JSON null），前端填入时不覆盖草稿开关：
	// attachment=true → true；否则 modalities.input 非空 → 是否含 image；否则 → nil。
	var vision *bool
	switch {
	case m.Attachment:
		v := true
		vision = &v
	case len(m.Modalities.Input) > 0:
		v := false
		for _, modality := range m.Modalities.Input {
			if strings.EqualFold(strings.TrimSpace(modality), "image") {
				v = true
				break
			}
		}
		vision = &v
	}
	return &Data{
		Source: SourceModelsDev, ProviderID: p.ID, ProviderName: p.Name,
		ModelID: id, ModelName: name,
		ContextWindow: m.Limit.Context, MaxOutputTokens: m.Limit.Output, SupportsVision: vision,
	}
}

func normalize(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}

// sortedKeys 让同一供应商内的模型遍历顺序稳定（models 在目录里是无序对象）。
func sortedKeys[M ~map[string]V, V any](m M) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
