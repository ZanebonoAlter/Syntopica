package app

import (
	"os"

	"github.com/gin-gonic/gin"
	"syntopica-backend/internal/admin"
	"syntopica-backend/internal/dataenrichment"
	wiring "syntopica-backend/internal/datasources/wiring"
	"syntopica-backend/internal/discovery"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/imageproxy"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/middleware"
	"syntopica-backend/internal/platform/tracing"
	"syntopica-backend/internal/platform/ws"
	"syntopica-backend/internal/reader"
	tagmanagement "syntopica-backend/internal/tagmanagement"
	"syntopica-backend/internal/topicgraph"
)

// BuildBootstrapRouter 建 degraded 期的极简路由：就绪门 + /health（两态）+ /admin/shutdown。
// 域初始化（dataenrichment.Init / InitDescriptionRepairChain）完成前完整路由还建不起来
// （handler 注册会解引用域单例），先用它在监听上顶住：就绪门拦截一切业务请求，只放行
// 这两条路径；域初始化完成后由 main 经 SwapHandler 原子切换到完整路由。
func BuildBootstrapRouter(gate *ReadinessGate) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(ReadinessMiddleware(gate))
	// 未就绪期也要把页面发出去：前端靠它显示「正在准备本地数据库」启动屏（/api 仍被门
	// 拦为 503）。静态文件不依赖数据库，提前挂无副作用；换到完整路由后同一套静态中间件。
	SetupStaticFiles(r)
	r.GET("/health", healthHandler(gate))
	r.POST("/admin/shutdown", adminShutdownHandler(requestShutdown))
	return r
}

// SetupRoutes 注册完整路由；gate 的就绪门须在调用前挂在 r 上（Compress 之内、紧贴路由）。
func SetupRoutes(r *gin.Engine, gate *ReadinessGate) {
	// Serve locally downloaded feed icons at /icons — independent of the
	// frontend build output (static.go) so dev and production both reach them
	// through the backend origin (port 5000).
	iconDir := reader.IconStorageDir()
	if err := os.MkdirAll(iconDir, 0o750); err != nil {
		logging.Warnf("Failed to create icon storage dir %q: %v", iconDir, err)
	}
	// Serve /icons through a wrapped FileServer (not r.Static) so every
	// response carries the security headers that neutralize stored SVG XSS.
	r.GET("/icons/*filepath", iconsFileHandler(iconDir))

	r.GET("/health", healthHandler(gate))
	r.POST("/admin/shutdown", adminShutdownHandler(requestShutdown))

	r.GET("/api/tasks/status", admin.GetTasksStatus)

	// In public read-only demo mode, the WebSocket endpoint is unused (the
	// frontend degrades silently) and background schedulers are disabled, so we
	// skip registering it to avoid an unused connection surface.
	if !middleware.IsDemoReadOnly() {
		r.GET("/ws", ws.HandleWebSocket)
	}

	api := r.Group("/api")
	// Enforce read-only access when DEMO_READ_ONLY=1; no-op in production.
	api.Use(middleware.ReadOnly())
	{
		reader.RegisterRoutes(api)
		topicgraph.RegisterRoutes(api)
		admin.RegisterRoutes(api)
		discovery.RegisterRoutes(api)
		imageproxy.RegisterRoutes(api)

		tagmanagement.RegisterRoutes(api)
		dataenrichment.RegisterRoutes(api)
		wiring.RegisterRoutes(api)

		traceHandler := tracing.NewTraceHandler(database.DB)
		traces := api.Group("/traces")
		{
			traces.GET("", traceHandler.GetTraceByTraceID)
			traces.GET("/recent", traceHandler.GetRecentTraces)
			traces.GET("/search", traceHandler.SearchTraces)
			traces.GET("/stats", traceHandler.GetTraceStats)
			traces.GET("/:trace_id/timeline", traceHandler.GetTraceTimeline)
			traces.GET("/:trace_id/otlp", traceHandler.ExportTraceOTLP)
		}
	}
}
