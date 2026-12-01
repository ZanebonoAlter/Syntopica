package app

import (
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"syntopica-backend/internal/platform/config"
	"syntopica-backend/internal/platform/localpg"
)

// ReadinessGate 是两态健康检查的就绪门：未就绪（degraded）期间除 /health 与
// /admin/shutdown 外一律 503 + Retry-After，就绪后放行全部路由。置 ready 必须
// 在 StartRuntime 返回之后（放行时不存在半初始化的单例）。
type ReadinessGate struct {
	mu        sync.RWMutex
	ready     bool
	connected bool
	stage     string
	stageAt   time.Time
	pg        string
}

const StageMigrate = "migrate"

func NewReadinessGate() *ReadinessGate {
	return &ReadinessGate{pg: config.DatabaseExternal, stage: StageMigrate, stageAt: time.Now()}
}

func NewEmbeddedReadinessGate() *ReadinessGate {
	return &ReadinessGate{pg: config.DatabaseEmbedded, stage: localpg.StageInitDB, stageAt: time.Now()}
}

func (g *ReadinessGate) SetStage(stage string) {
	switch stage {
	case localpg.StageInitDB, localpg.StageStart, localpg.StageDatabase, StageMigrate:
	default:
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.ready && g.stage != stage {
		g.stage, g.stageAt = stage, time.Now()
	}
}

func (g *ReadinessGate) SetDatabaseConnected() {
	g.mu.Lock()
	g.connected = true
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

// ReadinessMiddleware 是就绪门：未就绪时 /health、/admin/shutdown 始终放行；页面与静态资源
// （GET/HEAD 且不以 /api 开头）也放行，让前端能显示「正在准备本地数据库」启动屏；其余
// （/api 与写请求）503 + Retry-After: 1，不执行任何业务逻辑。挂在 Compress / CORS / Recovery
// 之内、紧贴路由，保证放行前没有任何业务 handler 被触达。
func ReadinessMiddleware(gate *ReadinessGate) gin.HandlerFunc {
	return func(c *gin.Context) {
		p := c.Request.URL.Path
		if gate.Ready() || p == "/health" || p == "/admin/shutdown" || isStaticRead(c.Request) {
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

// isStaticRead：未就绪期放行页面与静态资源（读请求且不在 /api 下）。业务数据全部挂在 /api，
// 因此这条放行不会让半初始化的数据被读到。
func isStaticRead(r *http.Request) bool {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	p := r.URL.Path
	return p != "/api" && !strings.HasPrefix(p, "/api/")
}

func healthHandler(gate *ReadinessGate) gin.HandlerFunc {
	return func(c *gin.Context) {
		status, body := gate.health()
		c.JSON(status, body)
	}
}

func (g *ReadinessGate) health() (int, gin.H) {
	g.mu.RLock()
	defer g.mu.RUnlock()
	if g.ready {
		return http.StatusOK, gin.H{
			"status": "ready", "state": "ready", "database": "connected", "pg": g.pg,
		}
	}
	body := gin.H{
		"status": "starting", "state": "degraded", "stage": g.stage, "pg": g.pg,
		"stage_elapsed_ms": time.Since(g.stageAt).Milliseconds(),
	}
	if g.connected {
		body["database"] = "connected"
	}
	return http.StatusServiceUnavailable, body
}
