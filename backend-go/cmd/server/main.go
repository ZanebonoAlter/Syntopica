package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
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
	"syntopica-backend/internal/platform/localpg"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/middleware"
	"syntopica-backend/internal/platform/tracing"
	"syntopica-backend/internal/reader"
	taggingdomain "syntopica-backend/internal/tagmanagement"
	"syntopica-backend/internal/topicgraph"
)

func main() {
	if code := run(); code != 0 {
		os.Exit(code)
	}
}

func run() int {
	if err := config.LoadConfig("./configs"); err != nil {
		// YAML/DSN parser errors can quote configuration contents.
		fmt.Fprintln(os.Stderr, "Failed to load config; check config.yaml and DATABASE_MODE (auto, embedded, external)")
		return 1
	}
	cfg := config.AppConfig
	envDSN := os.Getenv("DATABASE_DSN")
	var dataDir string
	var sidecarLog *os.File
	var logErr error
	stdout, stderr := os.Stdout, os.Stderr
	if wantsBundledPostgres(cfg.Database.Mode, envDSN) {
		dataDir, logErr = localpg.ResolveDataDir()
		if logErr == nil {
			sidecarLog, logErr = localpg.OpenLog(dataDir)
		}
		if logErr == nil {
			defer func() { _ = sidecarLog.Close() }()
			// 先告诉壳日志在哪，再找 pgsql；事件仍走包初始化时保存的原 stdout。
			os.Stdout, os.Stderr = sidecarLog, sidecarLog
			appbootstrap.EmitLifecycle("stage", map[string]any{"stage": localpg.StageInitDB, "log_path": sidecarLog.Name()})
		}
	}

	binDir, locateErr := bundledPostgres(cfg.Database.Mode, envDSN, localpg.ResolveBinDir)
	embedded := binDir != ""
	if logErr != nil && (embedded || cfg.Database.Mode == config.DatabaseEmbedded) {
		fmt.Fprintf(os.Stderr, "Failed to open local sidecar log: %v\n", logErr)
		return 1
	}
	if locateErr != nil && cfg.Database.Mode == config.DatabaseEmbedded {
		fmt.Fprintf(os.Stderr, "Failed to locate embedded PostgreSQL: %v\n", locateErr)
		return 1
	}
	if embedded {
		gin.DefaultWriter, gin.DefaultErrorWriter = sidecarLog, sidecarLog
	} else if sidecarLog != nil {
		// auto 回退外部库后，沿用服务器装法的日志出口。
		os.Stdout, os.Stderr = stdout, stderr
	}

	configureLogging(cfg.Log, embedded)
	defer logging.Close()

	if locateErr != nil {
		logging.Warnf("Embedded PostgreSQL unavailable; using configured external DSN: %v", locateErr)
	}

	if cfg.Server.Mode == "release" {
		gin.SetMode(gin.ReleaseMode)
	} else {
		gin.SetMode(gin.DebugMode)
	}

	timer := appbootstrap.NewStageTimer()
	stage := timer.Run
	gate := appbootstrap.NewReadinessGate()
	if embedded {
		gate = appbootstrap.NewEmbeddedReadinessGate()
	}
	swapper := appbootstrap.NewSwapHandler(appbootstrap.BuildBootstrapRouter(gate))
	addr := cfg.Server.ResolveListenAddr()
	//nolint:gosec // G112: preserve the existing HTTP server timeout policy.
	srv := &http.Server{Addr: addr, Handler: swapper}
	port := 0
	startHTTP := func() error {
		var ln net.Listener
		var serveErr <-chan error
		stage("listen", func() { ln, serveErr = appbootstrap.ListenAndServe(srv, addr) })
		if ln == nil {
			return <-serveErr
		}
		port = ln.Addr().(*net.TCPAddr).Port
		logging.Infof("Server listening on %s (port %d)", addr, port)
		logging.Infof("Environment: %s", cfg.Server.Mode)
		appbootstrap.EmitLifecycle("listening", map[string]any{"port": port})
		return nil
	}

	var progress func(string)
	var stopProgress func()
	if embedded {
		// 先监听，再跑 initdb；起库时也能查健康状态和请求关停。
		appbootstrap.WatchShutdownSignals()
		if err := startHTTP(); err != nil {
			logging.Errorf("Failed to start server: %v (log: %s)", err, sidecarLog.Name())
			return 1
		}
		progress, stopProgress = reportStartup(gate, sidecarLog.Name())
		defer stopProgress()
		if pid := appbootstrap.ParentPID(); pid > 0 {
			appbootstrap.WatchParent(pid)
			appbootstrap.WatchParentPipe()
			appbootstrap.WatchParentProcess(pid)
		}
		pg, err := localpg.Ensure(appbootstrap.StartupContext(), localpg.Options{
			BinDir: binDir, DataDir: dataDir, Logger: sidecarLog, OnStage: progress,
			Extensions: []string{"vector"},
		})
		if err != nil {
			if !appbootstrap.ShutdownRequested() {
				logging.Errorf("Failed to start embedded PostgreSQL: %v", err)
				return 1
			}
			logging.Infof("Local PostgreSQL startup interrupted: %v", err)
		}
		if pg != nil {
			stop := sync.OnceFunc(func() { stopLocalDatabase(pg) })
			defer stop()
			appbootstrap.SetLocalDatabaseShutdown(stop)
			cfg.Database.DSN = pg.DSN()
		}
	}

	if !appbootstrap.ShutdownRequested() {
		var connectErr error
		stage("db-connect", func() {
			// Reject malformed DSNs before GORM can log parser errors that quote them.
			if _, err := pgx.ParseConfig(cfg.Database.DSN); err != nil {
				connectErr = fmt.Errorf("invalid database connection configuration")
				return
			}
			connectErr = database.Connect(cfg)
		})
		if connectErr != nil && !appbootstrap.ShutdownRequested() {
			logging.Errorf("Failed to initialize database; check the connection settings and server availability")
			return 1
		}
		if connectErr == nil {
			gate.SetDatabaseConnected()
		}
	}
	if !embedded {
		// Preserve S0's fail-before-listening contract for external databases.
		if err := startHTTP(); err != nil {
			logging.Errorf("Failed to start server: %v", err)
			return 1
		}
	}

	if !appbootstrap.ShutdownRequested() {
		if progress != nil {
			progress(appbootstrap.StageMigrate)
		}
		stage("automigrate", func() {
			if err := database.RunAutoMigrate(database.DB); err != nil {
				logging.Warnf("AutoMigrate warning (non-fatal): %v", err)
			}
		})
	}
	if !appbootstrap.ShutdownRequested() {
		var err error
		stage("migrate", func() { err = database.RunMigrations(database.DB) })
		if err != nil {
			logging.Errorf("Failed to initialize database: %v", err)
			return 1
		}
	}

	// flushTracer 在 main 结束时刷新遥测尾部（provider 在 domain 阶段建成）。
	var flushTracer func()
	if !appbootstrap.ShutdownRequested() {
		var initErr error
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
				initErr = err
				return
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
			// 启动与运行期共用 SetProxy；仅抓取域消费此配置，AI 与数据增强直连。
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
		if initErr != nil {
			logging.Errorf("Failed to initialize the description-repair chain: %v", initErr)
			return 1
		}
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

	if stopProgress != nil {
		stopProgress()
	}
	// 关停信号处理总是注册：demo 模式（runtime 为 nil）也要优雅摘端口，只是跳过 Registry 步骤。
	// 这里同时标记「初始化结束」——启动期挂起的关停请求自此才执行关停序列。
	done := appbootstrap.SetupGracefulShutdown(runtime, srv)

	if !appbootstrap.ShutdownRequested() {
		gate.SetReady()
		appbootstrap.EmitLifecycle("ready", map[string]any{
			"port":   port,
			"stages": timer.Stages(),
		})
	}

	if !embedded {
		if pid := appbootstrap.ParentPID(); pid > 0 {
			appbootstrap.WatchParent(pid)
			appbootstrap.WatchParentPipe()
			appbootstrap.WatchParentProcess(pid)
		}
	}

	if err := appbootstrap.RunServer(srv, done); err != nil {
		logging.Errorf("Failed to start server: %v", err)
		return 1
	}
	return 0
}

func configureLogging(cfg config.LogConfig, embedded bool) {
	logging.Init(cfg.Level, logging.FileConfig{
		Enabled: !embedded && cfg.File.Enabled, Path: cfg.File.Path,
		MaxSizeMB: cfg.File.MaxSizeMB, MaxBackups: cfg.File.MaxBackups,
		MaxAgeDays: cfg.File.MaxAgeDays, Compress: cfg.File.Compress,
	})
	// The dev stack sends stdout to non-rotating nohup.out; reuse the app log for Gin.
	if w := logging.FileWriter(); w != nil {
		gin.DefaultWriter, gin.DefaultErrorWriter = w, w
		fmt.Printf("[logging] 运行日志 → %s（轮转 %dMB×%d 份×%d 天）；nohup.out 仅启动兜底\n",
			cfg.File.Path, cfg.File.MaxSizeMB, cfg.File.MaxBackups, cfg.File.MaxAgeDays)
	}
}

func reportStartup(gate *appbootstrap.ReadinessGate, logPath string) (update func(string), stop func()) {
	var mu sync.Mutex
	report := func(name string) {
		mu.Lock()
		defer mu.Unlock()
		if name != "" {
			gate.SetStage(name)
		}
		appbootstrap.EmitLifecycle("stage", map[string]any{"stage": gate.Stage(), "log_path": logPath})
	}
	cancel, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-cancel:
				return
			case <-ticker.C:
				report("")
			}
		}
	}()
	return report, sync.OnceFunc(func() {
		close(cancel)
		<-done
	})
}

func wantsBundledPostgres(mode, envDSN string) bool {
	return mode == config.DatabaseEmbedded || (mode == config.DatabaseAuto && strings.TrimSpace(envDSN) == "")
}

func bundledPostgres(mode, envDSN string, locate func() (string, error)) (string, error) {
	if !wantsBundledPostgres(mode, envDSN) {
		return "", nil
	}
	dir, err := locate()
	if err != nil {
		return "", err
	}
	return dir, nil
}

func stopLocalDatabase(pg *localpg.Runtime) {
	defer func() {
		if err := pg.Stop(context.Background()); err != nil {
			logging.Warnf("Local PostgreSQL shutdown: %v", err)
		}
	}()
	if database.DB != nil {
		pool, err := database.DB.DB()
		if err == nil {
			err = pool.Close()
		}
		if err != nil {
			logging.Warnf("Database pool close: %v", err)
		}
	}
}
