package modelcatalog

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// testCatalog 覆盖映射与消歧所需的形态：按 name / id 匹配、attachment、image 输入、缺失 limit、
// 同名模型分布在多个供应商。provider 按文档顺序：anthropic → openai → azure。
const testCatalog = `{
  "anthropic": {
    "id": "anthropic", "name": "Anthropic",
    "models": {
      "claude-sonnet-4-20250514": {
        "id": "claude-sonnet-4-20250514", "name": "Claude Sonnet 4", "attachment": false,
        "modalities": {"input": ["text", "image"], "output": ["text"]},
        "limit": {"context": 200000, "output": 64000}
      },
      "claude-3-haiku": {"name": "Claude 3 Haiku", "modalities": {"input": ["text"]}, "limit": {"context": 200000}},
      "no-modality-model": {"name": "No Modality Model", "limit": {"context": 8192}}
    }
  },
  "openai": {
    "id": "openai", "name": "OpenAI",
    "models": {
      "gpt-4o": {"name": "GPT-4o", "attachment": true, "limit": {"context": 128000, "output": 16384}}
    }
  },
  "azure": {
    "name": "Azure OpenAI",
    "models": {
      "gpt-4o": {"name": "GPT-4o", "modalities": {"input": ["text", "image"]}, "limit": {"context": 128000, "output": 4096}}
    }
  }
}`

// fakeCatalog 是 httptest 假目录：统计请求数，可切换为返回错误状态码，或在响应前阻塞。
type fakeCatalog struct {
	mu     sync.Mutex
	hits   int
	status int
	block  chan struct{}
}

func newFakeCatalog(t *testing.T, body string) (*Client, *fakeCatalog) {
	t.Helper()
	f := &fakeCatalog{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.hits++
		status, block := f.status, f.block
		f.mu.Unlock()
		if block != nil {
			<-block
		}
		if status != 0 {
			w.WriteHeader(status)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return New(WithBaseURL(srv.URL)), f
}

func (f *fakeCatalog) set(status int, block chan struct{}) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.status, f.block = status, block
}

func (f *fakeCatalog) requests() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.hits
}

func intPtr(v int) *int { return &v }

func boolPtr(v bool) *bool { return &v }

func TestLookupMapsCatalogEntry(t *testing.T) {
	client, f := newFakeCatalog(t, testCatalog)

	// 按模型 name 匹配（去空白 + 小写）：limit 映射、image 输入 → 支持图片。
	result := client.Lookup(context.Background(), "  Claude Sonnet 4 ", "")
	require.True(t, result.Found)
	require.Empty(t, result.Reason)
	require.Equal(t, &Data{
		Source: "models.dev", ProviderID: "anthropic", ProviderName: "Anthropic",
		ModelID: "claude-sonnet-4-20250514", ModelName: "Claude Sonnet 4",
		ContextWindow: intPtr(200000), MaxOutputTokens: intPtr(64000), SupportsVision: boolPtr(true),
	}, result.Data)

	// 按模型 key 匹配。
	result = client.Lookup(context.Background(), "CLAUDE-SONNET-4-20250514", "anthropic")
	require.True(t, result.Found)
	require.Equal(t, "claude-sonnet-4-20250514", result.Data.ModelID)

	// attachment=true 即便没声明输入模态也按支持图片。
	result = client.Lookup(context.Background(), "gpt-4o", "OpenAI")
	require.True(t, result.Found)
	require.Equal(t, boolPtr(true), result.Data.SupportsVision)

	// 目录缺 output limit / 有输入模态但不含 image：输出为 nil / 图片支持为 false，不臆造。
	result = client.Lookup(context.Background(), "Claude 3 Haiku", "Anthropic")
	require.True(t, result.Found)
	require.Equal(t, intPtr(200000), result.Data.ContextWindow)
	require.Nil(t, result.Data.MaxOutputTokens)
	require.Equal(t, boolPtr(false), result.Data.SupportsVision)

	// 目录未提供图片模态信息（无 modalities / attachment）：nil，不输出 false。
	result = client.Lookup(context.Background(), "No Modality Model", "Anthropic")
	require.True(t, result.Found)
	require.Nil(t, result.Data.SupportsVision)

	require.Equal(t, 1, f.requests(), "TTL 内多次查询只拉一次上游")
}

func TestLookupVendorDisambiguation(t *testing.T) {
	client, _ := newFakeCatalog(t, testCatalog)

	// 同名模型在多个供应商下：vendor 参数匹配供应商 name（大小写不敏感）。
	result := client.Lookup(context.Background(), "gpt-4o", " Azure OpenAI ")
	require.True(t, result.Found)
	require.Equal(t, "azure", result.Data.ProviderID)
	require.Equal(t, 4096, *result.Data.MaxOutputTokens)

	// vendor 参数匹配供应商 id。
	result = client.Lookup(context.Background(), "gpt-4o", "OPENAI")
	require.Equal(t, "openai", result.Data.ProviderID)
	require.Equal(t, 16384, *result.Data.MaxOutputTokens)

	// 不传 vendor 或 vendor 谁都不匹配：取目录首个（文档顺序）。
	for _, vendor := range []string{"", "unknown-vendor"} {
		result = client.Lookup(context.Background(), "gpt-4o", vendor)
		require.True(t, result.Found)
		require.Equal(t, "openai", result.Data.ProviderID, vendor)
	}
}

// 「目录首个」按文档顺序取，而不是 Go map 的随机顺序。
func TestLookupFirstMatchFollowsDocumentOrder(t *testing.T) {
	reordered := `{
  "azure": {"name": "Azure OpenAI", "models": {"gpt-4o": {"name": "GPT-4o"}}},
  "openai": {"id": "openai", "name": "OpenAI", "models": {"gpt-4o": {"name": "GPT-4o"}}}
}`
	client, _ := newFakeCatalog(t, reordered)
	for i := 0; i < 5; i++ {
		result := client.Lookup(context.Background(), "gpt-4o", "")
		require.True(t, result.Found)
		require.Equal(t, "azure", result.Data.ProviderID)
	}
}

func TestLookupNotFound(t *testing.T) {
	client, f := newFakeCatalog(t, testCatalog)

	result := client.Lookup(context.Background(), "no-such-model", "anthropic")
	require.False(t, result.Found)
	require.Nil(t, result.Data)
	require.Equal(t, ReasonNotFound, result.Reason)
	require.NotEmpty(t, result.Message)

	// 空模型名直接未命中，不触发上游拉取。
	result = client.Lookup(context.Background(), "   ", "anthropic")
	require.Equal(t, ReasonNotFound, result.Reason)
	require.Equal(t, 1, f.requests())
}

func TestLookupUpstreamUnavailable(t *testing.T) {
	cases := []struct {
		name    string
		arrange func(t *testing.T) *Client
	}{
		{"http 500", func(t *testing.T) *Client {
			client, f := newFakeCatalog(t, testCatalog)
			f.set(http.StatusInternalServerError, nil)
			return client
		}},
		{"not json", func(t *testing.T) *Client {
			client, _ := newFakeCatalog(t, "<html>gateway timeout</html>")
			return client
		}},
		{"connection refused", func(t *testing.T) *Client {
			srv := httptest.NewServer(http.NotFoundHandler())
			srv.Close()
			return New(WithBaseURL(srv.URL))
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			result := tc.arrange(t).Lookup(context.Background(), "gpt-4o", "openai")
			require.False(t, result.Found)
			require.Nil(t, result.Data)
			require.Equal(t, ReasonUpstreamUnavailable, result.Reason)
			require.NotEmpty(t, result.Message)
		})
	}
}

func TestLookupConcurrentCallsShareOneFetch(t *testing.T) {
	client, f := newFakeCatalog(t, testCatalog)
	release := make(chan struct{})
	f.set(0, release)

	const callers = 20
	results := make(chan Result, callers)
	for i := 0; i < callers; i++ {
		go func() {
			results <- client.Lookup(context.Background(), "gpt-4o", "openai")
		}()
	}
	// 等首个调用真正进入上游拉取再放行，保证其余调用落在 in-flight 合并路径上。
	require.Eventually(t, func() bool { return f.requests() == 1 }, 5*time.Second, 5*time.Millisecond)
	close(release)

	for i := 0; i < callers; i++ {
		select {
		case result := <-results:
			require.True(t, result.Found)
			require.Equal(t, "openai", result.Data.ProviderID)
		case <-time.After(5 * time.Second):
			t.Fatal("lookup did not return")
		}
	}
	require.Equal(t, 1, f.requests(), "并发查询合并为一次上游拉取")
}

// 过期缓存是最后兜底：过期后每次都重试上游，失败就继续用旧目录，成功才替换。
func TestLookupFallsBackToStaleSnapshot(t *testing.T) {
	client, f := newFakeCatalog(t, testCatalog)
	now := time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC)
	c := New(WithBaseURL(client.baseURL), WithClock(func() time.Time { return now }))

	require.True(t, c.Lookup(context.Background(), "claude-3-haiku", "anthropic").Found)
	require.Equal(t, 1, f.requests())

	f.set(http.StatusBadGateway, nil)
	for attempt := 2; attempt <= 3; attempt++ {
		now = now.Add(DefaultTTL + time.Minute)
		result := c.Lookup(context.Background(), "claude-3-haiku", "anthropic")
		require.True(t, result.Found, "过期缓存兜底")
		require.Equal(t, intPtr(200000), result.Data.ContextWindow)
		require.Equal(t, attempt, f.requests(), "过期后每次查询都重试上游")
	}

	// 上游恢复：重新拉取并替换缓存，之后 TTL 内不再请求。
	f.set(0, nil)
	now = now.Add(DefaultTTL + time.Minute)
	require.True(t, c.Lookup(context.Background(), "claude-3-haiku", "anthropic").Found)
	require.Equal(t, 4, f.requests())
	require.True(t, c.Lookup(context.Background(), "claude-3-haiku", "anthropic").Found)
	require.Equal(t, 4, f.requests())
}

func TestParseCatalogRejectsUnexpectedLayout(t *testing.T) {
	for _, body := range []string{"", "[]", "true"} {
		_, err := parseCatalog(strings.NewReader(body))
		require.Error(t, err, body)
	}
	cat, err := parseCatalog(strings.NewReader(`{"p": {"models": {"m": {}}}}`))
	require.NoError(t, err)
	require.Equal(t, "p", cat.Providers[0].ID, "provider 缺 id 字段时用文档 key")
}
