package app

import (
	"net/http"
	"sync"

	"github.com/gin-gonic/gin"
)

// ReadinessGate 是两态健康检查的就绪门：未就绪（degraded）期间除 /health 与
// /admin/shutdown 外一律 503 + Retry-After，就绪后放行全部路由。置 ready 必须
// 在 StartRuntime 返回之后（放行时不存在半初始化的单例）。
type ReadinessGate struct {
	mu    sync.RWMutex
	ready bool
	stage string
}

// NewReadinessGate 创建未就绪（degraded）的就绪门。
func NewReadinessGate() *ReadinessGate {
	return &ReadinessGate{}
}

// SetStage 更新当前启动阶段名（degraded 期 /health 响应与 503 响应体报告）。
func (g *ReadinessGate) SetStage(stage string) {
	g.mu.Lock()
	g.stage = stage
	g.mu.Unlock()
}

// SetReady 置为就绪（此后 /health 200、业务路径放行）。
func (g *ReadinessGate) SetReady() {
	g.mu.Lock()
	g.ready = true
	g.stage = ""
	g.mu.Unlock()
}

// Ready 报告是否已就绪。
func (g *ReadinessGate) Ready() bool {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return g.ready
}

// Stage 返回当前启动阶段名。
func (g *ReadinessGate) Stage() string {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return g.stage
}

// ReadinessMiddleware 是就绪门：未就绪只放行 /health 与 /admin/shutdown，其余（含静态页与
// /api）503 + Retry-After: 1，不执行任何业务逻辑。挂在 Compress / CORS / Recovery 之内、
// 紧贴路由，保证放行前没有任何业务 handler 被触达。
func ReadinessMiddleware(gate *ReadinessGate) gin.HandlerFunc {
	return func(c *gin.Context) {
		p := c.Request.URL.Path
		if gate.Ready() || p == "/health" || p == "/admin/shutdown" {
			c.Next()
			return
		}
		c.Header("Retry-After", "1")
		c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
			"error": "starting",
			"stage": gate.Stage(),
		})
	}
}

// healthHandler 是两态 /health：degraded → 503 + state/stage；ready → 200 +
// state=ready，并保留既有 status/database 字段。
func healthHandler(gate *ReadinessGate) gin.HandlerFunc {
	return func(c *gin.Context) {
		if gate.Ready() {
			c.JSON(http.StatusOK, gin.H{
				"status":   "healthy",
				"database": "connected",
				"state":    "ready",
			})
			return
		}
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"status":   "starting",
			"database": "connected",
			"state":    "degraded",
			"stage":    gate.Stage(),
		})
	}
}
