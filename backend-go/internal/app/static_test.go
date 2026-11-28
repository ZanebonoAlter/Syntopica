package app

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

// newStaticTestEngine builds a gin engine serving a throwaway static root
// with the same layout SetupStaticFiles expects (frontend/ as cwd-relative
// root). Returns the engine so tests can hit routes without a real build.
func newStaticTestEngine(t *testing.T) (*gin.Engine, string) {
	t.Helper()
	dir := t.TempDir()
	mustWrite := func(rel, content string) {
		t.Helper()
		full := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			t.Fatalf("mkdir %s: %v", rel, err)
		}
		if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
			t.Fatalf("write %s: %v", rel, err)
		}
	}
	mustWrite("_nuxt/entry.ABC123.js", "console.log('hashed-entry')")
	mustWrite("robots.txt", "User-agent: *\nAllow: /")
	mustWrite("index.html", "<!doctype html><html><body>spa-shell</body></html>")

	gin.SetMode(gin.TestMode)
	r := gin.New()
	// Mirror SetupStaticFiles wiring against the temp root: the production
	// function hardcodes "frontend" as its cwd-relative root, so tests bind
	// the same handlers to the temp dir explicitly.
	r.Use(spaFallback(dir))
	h := http.StripPrefix("/_nuxt", http.FileServer(http.Dir(filepath.Join(dir, "_nuxt"))))
	r.GET("/_nuxt/*filepath", gin.WrapH(withCacheHeader(h, cacheHashedImmutable)))
	r.GET("/favicon.png", func(c *gin.Context) {
		c.Header("Cache-Control", cacheUnhashedDaily)
		c.File(filepath.Join(dir, "favicon.png"))
	})
	return r, dir
}

func get(r http.Handler, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestHashedAssetsImmutableCache(t *testing.T) {
	r, _ := newStaticTestEngine(t)
	w := get(r, "/_nuxt/entry.ABC123.js")
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	cc := w.Header().Get("Cache-Control")
	if !strings.Contains(cc, "immutable") || !strings.Contains(cc, "max-age=31536000") {
		t.Fatalf("Cache-Control = %q, want immutable + max-age=31536000", cc)
	}
}

func TestHTMLNoLongCache(t *testing.T) {
	r, _ := newStaticTestEngine(t)
	// /index.html is 301-redirected to / by http.FileServer itself; shells
	// served through the fallback (/ , /tags) are the paths that must carry
	// no-cache.
	for _, path := range []string{"/", "/tags"} {
		w := get(r, path)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d, want 200", path, w.Code)
		}
		cc := w.Header().Get("Cache-Control")
		if cc != cacheHTMLNoCache {
			t.Fatalf("GET %s Cache-Control = %q, want %q", path, cc, cacheHTMLNoCache)
		}
	}
}

func TestUnhashedStaticFilesDailyCache(t *testing.T) {
	r, _ := newStaticTestEngine(t)
	w := get(r, "/robots.txt")
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if cc := w.Header().Get("Cache-Control"); cc != cacheUnhashedDaily {
		t.Fatalf("Cache-Control = %q, want %q", cc, cacheUnhashedDaily)
	}
}

func TestFaviconCacheHeader(t *testing.T) {
	r, dir := newStaticTestEngine(t)
	if err := os.WriteFile(filepath.Join(dir, "favicon.png"), []byte("fake-png"), 0o600); err != nil {
		t.Fatalf("seed favicon: %v", err)
	}
	w := get(r, "/favicon.png")
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	cc := w.Header().Get("Cache-Control")
	if !strings.Contains(cc, "max-age=86400") {
		t.Fatalf("favicon Cache-Control = %q, want daily max-age=86400", cc)
	}
}

// 回归（2026-11-28 部署到 5100 实测）：frontend/ 存在时 spaFallback 是挂在路由之前的全局
// 中间件，没放行的路径会被它以 200 + index.html 吞掉——/admin/shutdown 曾因此拿到假 200，
// 桌面壳只能等 20s 后强杀 sidecar。进程级测试的 cwd 没有 frontend/（SetupStaticFiles 直接
// 返回），所以这条只能在这里锁。
func TestSPAFallbackLetsSystemRoutesThrough(t *testing.T) {
	r, _ := newStaticTestEngine(t)
	gate := NewReadinessGate()
	gate.SetReady()
	// handler 是先应答再 go request(...)，用通道等异步触发，避免与断言竞态。
	got := make(chan string, 1)
	r.GET("/health", healthHandler(gate))
	r.POST("/admin/shutdown", adminShutdownHandler(func(reason string) {
		got <- reason
	}))
	// 白名单之外随便一条新路由也必须直达 handler（结构性放行，不靠人记白名单）。
	r.GET("/admin/ping", func(c *gin.Context) { c.String(http.StatusOK, "pong") })
	post := func(remoteAddr, contentType, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/admin/shutdown", strings.NewReader(body))
		req.RemoteAddr = remoteAddr
		if contentType != "" {
			req.Header.Set("Content-Type", contentType)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// SPA 兜底本身仍对深路由生效。
	if w := get(r, "/articles/123"); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "spa-shell") {
		t.Fatalf("深路由 SPA 兜底失效: status=%d body=%q", w.Code, w.Body.String())
	}
	if w := get(r, "/admin/ping"); w.Code != http.StatusOK || strings.TrimSpace(w.Body.String()) != "pong" {
		t.Fatalf("已注册路由被 SPA 兜底劫持: status=%d body=%q", w.Code, w.Body.String())
	}
	// /health 走自己的 handler，不被静态中间件劫持。
	if w := get(r, "/health"); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"state":"ready"`) {
		t.Fatalf("/health 被静态中间件劫持: status=%d body=%q", w.Code, w.Body.String())
	}
	// /admin/shutdown：两道闸都生效，说明请求到了 handler 而不是被 SPA 兜底回 200。
	if w := post("127.0.0.1:5000", "text/plain", ""); w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("非 JSON 应 415: status=%d body=%q", w.Code, w.Body.String())
	}
	if w := post("192.0.2.1:5000", "application/json", `{}`); w.Code != http.StatusForbidden {
		t.Fatalf("非环回应 403: status=%d body=%q", w.Code, w.Body.String())
	}
	w := post("127.0.0.1:5000", "application/json", `{"reason":"window-close"}`)
	if w.Code != http.StatusOK || strings.Contains(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("环回 JSON 应由 handler 应答 200 JSON: status=%d content-type=%q body=%q",
			w.Code, w.Header().Get("Content-Type"), w.Body.String())
	}
	if !strings.Contains(w.Body.String(), `"accepted":true`) {
		t.Fatalf("环回 JSON 应答体应含 accepted:true: %q", w.Body.String())
	}
	select {
	case reason := <-got:
		if reason != "http:window-close" {
			t.Fatalf("关停原因 = %q, want http:window-close", reason)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("handler 应答后未异步触发关停请求")
	}
}
