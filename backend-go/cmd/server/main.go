package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
	"syntopica-backend/internal/admin"
	appbootstrap "syntopica-backend/internal/app"
	"syntopica-backend/internal/dataenrichment"
	"syntopica-backend/internal/datasources"
	"syntopica-backend/internal/datasources/wiring"
	"syntopica-backend/internal/platform/aisettings"
	"syntopica-backend/internal/platform/config"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/middleware"
	"syntopica-backend/internal/platform/tracing"
	"syntopica-backend/internal/reader"
	taggingdomain "syntopica-backend/internal/tagmanagement"
	"syntopica-backend/internal/topicgraph"
)

func main() {
	if err := config.LoadConfig("./configs"); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to load config: %v\n", err)
	}

	if config.AppConfig != nil {
		logging.Init(
			config.AppConfig.Log.Level,
			logging.FileConfig{
				Enabled:    config.AppConfig.Log.File.Enabled,
				Path:       config.AppConfig.Log.File.Path,
				MaxSizeMB:  config.AppConfig.Log.File.MaxSizeMB,
				MaxBackups: config.AppConfig.Log.File.MaxBackups,
				MaxAgeDays: config.AppConfig.Log.File.MaxAgeDays,
				Compress:   config.AppConfig.Log.File.Compress,
			},
		)
		defer logging.Close()

		// Gin 的访问/恢复日志默认直写 os.Stdout，而 dev 栈把 stdout 重定向到
		// 无轮转的 backend-go/nohup.out。指向同一个 lumberjack 实例，让访问日志
		// 也落在 logs/app.log 里（fix-log-stdout-rotation D1/D3）。
		if w := logging.FileWriter(); w != nil {
			gin.DefaultWriter = w
			gin.DefaultErrorWriter = w
			fmt.Printf("[logging] 运行日志 → %s（轮转 %dMB×%d 份×%d 天）；nohup.out 仅启动兜底\n",
				config.AppConfig.Log.File.Path,
				config.AppConfig.Log.File.MaxSizeMB,
				config.AppConfig.Log.File.MaxBackups,
				config.AppConfig.Log.File.MaxAgeDays)
		}
	}

	if config.AppConfig != nil && config.AppConfig.Server.Mode == "release" {
		gin.SetMode(gin.ReleaseMode)
	} else {
		gin.SetMode(gin.DebugMode)
	}

	// 启动顺序「连接 → 监听 → 初始化 → 置 ready」（sidecar-process-contract）：
	// 慢启动项（AutoMigrate / 域初始化 / 运行时）都在监听之后跑，/health 在此期间报
	// degraded；各阶段耗时进 ready 事件的 stages。stage 让 /health 的 stage 字段与
	// 阶段计时共用同一个阶段名。
	timer := appbootstrap.NewStageTimer()
	gate := appbootstrap.NewReadinessGate()
	stage := func(name string, fn func()) {
		gate.SetStage(name)
		timer.Run(name, fn)
	}

	// db-connect：监听前快速失败（DB 连不上 → 非零退出，无 listening 事件）。
	stage("db-connect", func() {
		if err := database.Connect(config.AppConfig); err != nil {
			logging.Fatalf("Failed to initialize database: %v", err)
		}
	})

	// 先以 bootstrap 路由（就绪门 + /health + /admin/shutdown）监听：壳从 listening 事件
	// 取实际端口，degraded 期用户关窗也能经 /admin/shutdown 优雅退出。
	swapper := appbootstrap.NewSwapHandler(appbootstrap.BuildBootstrapRouter(gate))
	addr := config.AppConfig.Server.ResolveListenAddr()

	//nolint:gosec // G112：与 gin r.Run 的历史启动语义一致（本 change 只改关停协议，不动协议层超时）
	srv := &http.Server{Addr: addr, Handler: swapper}

	var ln net.Listener
	var serveErr <-chan error
	stage("listen", func() {
		ln, serveErr = appbootstrap.ListenAndServe(srv, addr)
	})
	if ln == nil {
		logging.Fatalf("Failed to start server: %v", <-serveErr)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	logging.Infof("Server listening on %s (port %d)", addr, port)
	logging.Infof("Environment: %s", config.AppConfig.Server.Mode)
	appbootstrap.EmitLifecycle("listening", map[string]any{"port": port})

	// degraded 期到达的关停请求（/admin/shutdown）在阶段之间被感知：当前阶段跑完后跳过
	// 后续阶段，四步序列由 RequestShutdown 在 SetupGracefulShutdown 之后执行。
	if !appbootstrap.ShutdownRequested() {
		stage("automigrate", func() {
			if err := database.RunAutoMigrate(database.DB); err != nil {
				logging.Warnf("AutoMigrate warning (non-fatal): %v", err)
			}
		})
	}
	if !appbootstrap.ShutdownRequested() {
		stage("migrate", func() {
			if err := database.RunMigrations(database.DB); err != nil {
				logging.Fatalf("Failed to initialize database: %v", err)
			}
		})
	}

	// flushTracer 在 main 结束时刷新遥测尾部（provider 在 domain 阶段建成）。
	var flushTracer func()
	if !appbootstrap.ShutdownRequested() {
		stage("domain", func() {
			// Initialize feature repositories
			admin.InitRepository(database.DB)
			reader.InitRepository(database.DB)
			taggingdomain.InitRepository(database.DB)
			topicgraph.InitRepository(database.DB)

			// Wire data-enrichment domain (repo + cycle-A/B services + HTTP handler)
			// BEFORE SetupRoutes: handler.RegisterRoutes dereferences the handler
			// singleton and panics if Init hasn't run. StartRuntime is too late.
			dataenrichment.Init(database.DB)

			// Wire the auxiliary-label description-repair chain (board-health-triage-
			// advice tasks 2.6): the repair service AND its background executor, over
			// the ready database (AutoMigrate + migrations already ran). BEFORE
			// SetupRoutes — the repair routes and the worker must use the SAME
			// service instance. A failure here is fatal: it must not degrade into a
			// nil service or silently missing routes.
			if err := taggingdomain.InitDescriptionRepairChain(database.DB); err != nil {
				logging.Fatalf("Failed to initialize the description-repair chain: %v", err)
			}

			// Seed the research data sources catalog (idempotent upsert; non-fatal —
			// a failure logs a warning and the endpoints degrade to an empty catalog).
			// The LIVE key resolver (UI DB > env/config) decides status seeding: a
			// config-only resolver ignored UI-configured keys and left the catalog
			// stuck on disabled (2026-09-23 实战校准 §10.4).
			datasources.Init(database.DB, wiring.DataSourcesKeyResolver())

			// Ensure semantic_labels.embedding vector dimension matches the embedder model.
			// Runs once at startup on the global DB (not inside any transaction) to avoid DDL lock contention.
			taggingdomain.EnsureVectorDimensionOnce(context.Background())

			traceCfg := tracing.DefaultConfig()
			if config.AppConfig != nil {
				traceCfg.SampleRatio = config.AppConfig.Tracing.SampleRatio
				traceCfg.InstrumentGORM = config.AppConfig.Tracing.InstrumentGORM
				traceCfg.InstrumentHTTP = config.AppConfig.Tracing.InstrumentHTTP
			}
			httpclient.SetInstrumentation(traceCfg.InstrumentHTTP)
			// 启动时把已保存的全局出站代理注入 httpclient，使 feed 抓取 / Firecrawl / LLM 等外部请求走代理。
			if cfg, _, err := aisettings.LoadProxyConfig(); err == nil {
				if u, ok := cfg["http_proxy_url"].(string); ok {
					if perr := httpclient.SetProxy(u); perr != nil {
						logging.Warnf("Invalid saved http_proxy_url %q ignored: %v", u, perr)
					} else if trimmed := strings.TrimSpace(u); trimmed != "" {
						logging.Infof("Outbound proxy enabled: %s", trimmed)
					}
				}
			}
			tp, err := tracing.InitTracerProvider(database.DB, traceCfg)
			if err != nil {
				logging.Warnf("Failed to initialize tracing: %v", err)
				return
			}
			flushTracer = func() {
				// 关停时刷新遥测尾部：带 5s 超时（替换原 context.Background() 的可能无限等待）。
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				if err := tp.Shutdown(ctx); err != nil {
					logging.Warnf("Failed to shutdown tracer: %v", err)
				}
			}

			// 域初始化完成后才建得起完整路由（handler 注册解引用域单例）；就绪门紧贴路由
			// （Compress / CORS / Recovery 之内），直到 SetReady 前拦掉一切业务请求。
			r := gin.Default()
			r.Use(otelgin.Middleware(tracing.ServiceName))
			if config.AppConfig != nil {
				r.Use(middleware.CORS(config.AppConfig))
			}
			r.Use(gin.Recovery())
			// Response compression lives in the app process (not any reverse proxy):
			// public paths reach the Go binary directly, so gzip negotiation must be
			// mounted above every route — static files, /api, /icons and /health alike.
			// WebSocket upgrades and whitelisted SSE streams bypass inside the middleware.
			r.Use(middleware.Compress())
			r.Use(appbootstrap.ReadinessMiddleware(gate))

			appbootstrap.SetupStaticFiles(r)
			appbootstrap.SetupRoutes(r, gate)
			swapper.Swap(r)
		})
	}
	if flushTracer != nil {
		defer flushTracer()
	}

	// In public read-only demo mode (DEMO_READ_ONLY=1) we skip all background
	// schedulers (RSS refresh, LLM daily reports, firecrawl crawling, etc.) so
	// they cannot mutate the sanitized snapshot or burn non-existent AI credits.
	// SetReady 必须在 StartRuntime 返回之后：放行时不存在半初始化的单例。
	var runtime *appbootstrap.Runtime
	if !appbootstrap.ShutdownRequested() {
		stage("runtime", func() {
			if os.Getenv("DEMO_READ_ONLY") != "1" {
				runtime = appbootstrap.StartRuntime()
			}
		})
	}

	// 关停信号处理总是注册：demo 模式（runtime 为 nil）也要优雅摘端口，只是跳过 Registry 步骤。
	// 这里同时标记「初始化结束」——degraded 期挂起的关停请求自此才会执行四步序列。
	done := appbootstrap.SetupGracefulShutdown(runtime, srv)

	if !appbootstrap.ShutdownRequested() {
		gate.SetReady()
		appbootstrap.EmitLifecycle("ready", map[string]any{
			"port":   port,
			"stages": timer.Stages(),
		})
	}

	// 父进程监视（opt-in）：SYNTOPICA_PARENT_PID 为正整数时父死自退；未设置不监视。
	if pid := appbootstrap.ParentPID(); pid > 0 {
		appbootstrap.WatchParent(pid)
	}

	if err := appbootstrap.RunServer(srv, done); err != nil {
		// 端口占用等真实启动失败：保持 Fatalf（错误日志 + 非 0 退出码）行为不变。
		logging.Fatalf("Failed to start server: %v", err)
	}
}
