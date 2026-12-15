package app

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"syntopica-backend/internal/admin"
	"syntopica-backend/internal/admin/scheduler"
	"syntopica-backend/internal/dataenrichment"
	"syntopica-backend/internal/discovery"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/aihealth"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/aisettings"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/logging"
	psched "syntopica-backend/internal/platform/scheduler"
	content "syntopica-backend/internal/reader"
	tagging "syntopica-backend/internal/tagmanagement"
)

type Runtime struct {
	Registry *admin.SchedulerRegistry
	// appCtx is the APPLICATION lifetime context of the background workers.
	// The description-repair worker runs on it (never on the context of the
	// HTTP request that created a task — closing the page must not cancel a
	// confirmed task). It is cancelled during the graceful shutdown, BEFORE
	// the database is released.
	appCtx    context.Context
	appCancel context.CancelFunc
}

func resetStaleStates() {
	resetCount := 0

	result := database.DB.Model(&psched.SchedulerTask{}).
		Where("status = ?", "running").
		Updates(map[string]interface{}{
			"status":     "idle",
			"last_error": "reset on startup: previous process terminated unexpectedly",
		})
	resetCount += int(result.RowsAffected)

	if resetCount > 0 {
		logging.Infof("Reset %d scheduler task(s) stuck in 'running' state", resetCount)
	}

	feedResult := database.DB.Model(&models.Feed{}).
		Where("refresh_status = ?", "refreshing").
		Updates(map[string]interface{}{
			"refresh_status": "idle",
			"refresh_error":  "reset on startup: previous process terminated unexpectedly",
		})
	if feedResult.RowsAffected > 0 {
		logging.Infof("Reset %d feed(s) stuck in 'refreshing' state", feedResult.RowsAffected)
	}

	articleResult := database.DB.Model(&models.Article{}).
		Where("firecrawl_status = ?", "processing").
		Updates(map[string]interface{}{
			"firecrawl_status": "pending",
			"firecrawl_error":  "reset on startup: previous process terminated unexpectedly",
		})
	if articleResult.RowsAffected > 0 {
		logging.Infof("Reset %d article(s) stuck in 'processing' firecrawl state", articleResult.RowsAffected)
	}

	jobResult := database.DB.Model(&models.FirecrawlJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	if jobResult.RowsAffected > 0 {
		logging.Infof("Reset %d firecrawl job(s) stuck in 'leased' state", jobResult.RowsAffected)
	}

	tagJobResult := database.DB.Model(&models.TagJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	if tagJobResult.RowsAffected > 0 {
		logging.Infof("Reset %d tag job(s) stuck in 'leased' state", tagJobResult.RowsAffected)
	}

	// 判定作业与 tag job 同款启动收敛：租约最长 10min，不重置的话崩溃重启后
	// 残留作业要等租约自然过期才能重领（add-ai-generated-article-detection）。
	detectionJobResult := database.DB.Model(&models.DetectionJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	if detectionJobResult.RowsAffected > 0 {
		logging.Infof("Reset %d detection job(s) stuck in 'leased' state", detectionJobResult.RowsAffected)
	}

	translationJobResult := database.DB.Model(&models.TranslationJob{}).
		Where("status = ?", models.TranslationJobStatusLeased).
		Updates(map[string]any{
			"status":           models.TranslationJobStatusPending,
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	if translationJobResult.Error != nil {
		logging.Warnf("Reset translation job leases: %v", translationJobResult.Error)
	} else if translationJobResult.RowsAffected > 0 {
		logging.Infof("Reset %d translation job(s) stuck in 'leased' state", translationJobResult.RowsAffected)
	}
}

func StartRuntime() *Runtime {
	resetStaleStates()

	// Sequence drift self-heal（fix-feed-delete-and-sequence-drift D4/D5）：启动期
	// 扫描「id 列 + <table>_id_seq」的表，把「下一次 nextval 将分配的值 ≤ max(id)」
	// 的序列 setval 对齐到 max(id)+1。选点与 resetStaleStates 同处 StartRuntime 开头——
	// 此刻调度器与 HTTP 未起、无并发写，max(id) 是稳定快照；DEMO_READ_ONLY 不进本函数，
	// 演示只读快照零写入保证不变。setval 不受事务回滚保护，失败仅记日志不阻塞启动
	// （D7）；无漂移不写，幂等。
	if healed := database.HealSequenceDrift(database.DB); healed > 0 {
		logging.Infof("Sequence drift self-heal repaired %d sequence(s) on startup", healed)
	}

	// 孤儿进展收敛（board-signal-reports tasks 4.10；design §10.4）：选点
	// StartRuntime 开头（resetStaleStates 同类时点）而非 main.go——①这正是
	// 「上一进程残留的进行中状态」启动收敛的既有家（调度任务/订阅/Firecrawl
	// 同类归位都在这）；②此刻调度器/worker 未起、HTTP 未监听，内存必然无活
	// 研究 job，残留 running 行都是孤儿；③DEMO_READ_ONLY 不进本函数，演示快
	// 照零写入保证不变。失败仅记日志不阻塞启动；幂等。
	if converged, err := dataenrichment.SweepOrphanedSignalResearchProgress(context.Background()); err != nil {
		logging.Warnf("Sweep orphaned signal research progress failed (non-fatal): %v", err)
	} else if converged > 0 {
		logging.Infof("Swept %d orphaned signal research progress row(s) -> abandoned (orphaned_by_restart)", converged)
	}

	// Fire the one-shot AI model health probe asynchronously so it never blocks
	// startup. The in-memory snapshot starts not-ready (Healthy()==false), so
	// workers/IsPaused treat the startup-race window as paused until the probe
	// completes and flips the snapshot to its real verdict (spec: 启动竞态期分析不跑).
	autoStart, _ := aisettings.LoadAutoStartModelsConfig()
	go aihealth.RunStartupProbe(context.Background(), airouter.NewStore(database.DB), autoStart)
	// Background self-heal timer: while the snapshot is not healthy it
	// re-probes at reprobeInterval (default 60s) until the model layer comes up
	// (slow-loading local models can outlast the startup probe's poll window),
	// then idles. autoStart is re-read per tick so a mid-run switch change
	// takes effect without restart.
	go aihealth.StartPeriodicReprobe(context.Background(), airouter.NewStore(database.DB), func() bool {
		v, _ := aisettings.LoadAutoStartModelsConfig()
		return v
	})

	tagging.StartAllWorkers()

	// 疑似 AI 判定 worker（add-ai-generated-article-detection task 3.2）：独立队列 +
	// 独立 worker 循环，与标签打标互不影响。启动失败只记日志（作业表持久化，不丢
	// 作业）；不阻塞应用启动。
	if err := content.StartAIDetectionWorker(); err != nil {
		logging.Warnf("Failed to start the AI detection worker: %v", err)
	}

	// 文章翻译队列（add-feed-auto-translate task 3.1）：独立作业表 + 独立 worker 循环，
	// 与打标 / 判定互不影响。启动失败只记日志（作业表持久化，不丢作业）。
	if err := content.StartTranslationQueue(); err != nil {
		logging.Warnf("Failed to start the translation queue: %v", err)
	}

	// 辅助标签描述修复链的后台执行器（board-health-triage-advice tasks 2.6）：
	// worker 绑**应用生命周期** ctx（不是提交请求的 ctx——关页面不取消已确认
	// 任务）；关停时先 cancel 再 join，DB 释放前必须收束。
	appCtx, appCancel := context.WithCancel(context.Background())
	if err := startRepairExecutorFn(appCtx); err != nil {
		// 初始化错误不静默：记错误日志（app 启动路径的链初始化失败已在
		// InitDescriptionRepairChain 处 Fatalf，这里只剩 ctx/配置类的启动失败）。
		logging.Errorf("Failed to start the description-repair executor: %v", err)
	}

	registry := admin.NewSchedulerRegistry()

	// Register each scheduler using the BaseScheduler factory pattern.
	// Each scheduler is configured with its JobFunc, interval, startup delay,
	// and optional TaskPersistence for DB state tracking.

	registry.Register("log_cleanup", psched.New(psched.Config{
		Name:         "Log Cleanup",
		Description:  "Clean up expired ai_call_logs and ai_embedding_cache rows",
		Interval:     86400 * time.Second,
		StartupDelay: 5 * time.Minute,
		Job:          admin.LogCleanupJob,
		Persistence: admin.NewTaskPersistence("log_cleanup",
			"清理过期的 AI 调用日志和向量缓存"),
	}))

	registry.Register("aux_label_cleanup", psched.New(psched.Config{
		Name:         "Aux Label Cleanup",
		Description:  "Clean up auxiliary labels with no active topic_tag references",
		Interval:     3600 * time.Second,
		StartupDelay: 10 * time.Minute,
		Job:          admin.AuxLabelCleanupJob,
		Persistence: admin.NewTaskPersistence("aux_label_cleanup",
			"清理无活跃标签引用的辅助标签"),
	}))

	registry.Register("blocked_article_recovery", psched.New(psched.Config{
		Name:        "Blocked Article Recovery",
		Description: "Recover articles stuck in blocked state",
		Interval:    3600 * time.Second,
		Job:         admin.BlockedArticleRecoveryJob,
		Persistence: admin.NewTaskPersistence("blocked_article_recovery",
			"恢复被阻塞的文章"),
	}))

	// Medium schedulers: with SchedulerTask DB persistence

	// preference-vector-feed-discovery: 偏好向量画像重算（D1，零 LLM/embedding）。
	registry.Register("preference_profile_update", psched.New(psched.Config{
		Name:        "Preference Profile Update",
		Description: "重算偏好向量画像（行为加权标签向量质心，按版块分桶）",
		Interval:    3600 * time.Second,
		Job:         admin.PreferenceProfileUpdateJob,
		Persistence: admin.NewTaskPersistence("preference_profile_update",
			"重算偏好向量画像"),
	}))

	// preference-vector-feed-discovery: RSSHub 路由目录同步（D2/D8，自建实例 /api/namespace）。
	registry.Register("rsshub_catalog_sync", psched.New(psched.Config{
		Name:        "RSSHub Catalog Sync",
		Description: "同步 RSSHub 路由目录（自建实例 /api/namespace）",
		Interval:    24 * time.Hour,
		Job:         admin.RSSHubCatalogSyncJob,
		Persistence: admin.NewTaskPersistence("rsshub_catalog_sync",
			"同步 RSSHub 路由目录"),
	}))

	// improve-discovery-recommendations 4.6：发现 v2 后台任务（可用性检查 / 向量回补 /
	// 运行维护）。开关 ai_settings.discovery_v2 默认启用；关闭时不注册这三个任务
	// （回滚边界：只停后台任务，ask/refresh 推荐主链与已发布推荐不受影响）。
	registerDiscoveryV2Jobs(registry, discovery.LoadDiscoveryV2Enabled(database.DB))

	registry.Register("topic_tag_maintenance", psched.New(psched.Config{
		Name:        "Topic Tag Maintenance",
		Description: "Reconcile tag feed counts, auxiliary label ref counts and remove orphan auxiliary labels",
		Interval:    3600 * time.Second,
		Job:         admin.TopicTagMaintenanceJob,
		Persistence: admin.NewTaskPersistence("topic_tag_maintenance",
			"Reconcile tag feed counts, auxiliary label ref counts and remove orphan auxiliary labels"),
	}))

	registry.Register("auto_refresh", psched.New(psched.Config{
		Name:        "Auto Refresh",
		Description: "Auto-refresh RSS feeds",
		Interval:    60 * time.Second,
		Job:         admin.AutoRefreshJob,
		Persistence: admin.NewTaskPersistence("auto_refresh",
			"Auto-refresh RSS feeds"),
	}))

	// Complex schedulers
	content.InitContentCompletionHandler()
	registry.Register("content_completion", psched.New(psched.Config{
		Name:        "Content Completion",
		Description: "Complete article content and generate article summaries",
		TaskName:    "ai_summary",
		Aliases:     []string{"ai_summary"},
		Interval:    60 * time.Second,
		Job:         psched.PauseAware(admin.ContentCompletionJob(content.GetContentCompletionService())),
		Persistence: admin.NewTaskPersistence("ai_summary",
			"Complete article content and generate article summaries"),
	}))

	// DailyReport: wrapped with TriggerNowWithDate support
	dailyReportNextRunFn := scheduler.NextDailyReportTime
	dailyReportBase := psched.New(psched.Config{
		Name:        "Daily Report",
		Description: "Generate daily reports for all active semantic boards",
		NextRun:     dailyReportNextRunFn,
		Job:         psched.PauseAware(admin.DailyReportJob()), // uses current time at each execution
		Persistence: admin.NewTaskPersistenceWithNextRun("daily_report",
			"Generate daily reports for all active semantic boards",
			dailyReportNextRunFn),
	})
	dailyReportWrapper := admin.NewDailyReportSchedulerWrapper(dailyReportBase)
	registry.Register("daily_report", dailyReportWrapper)

	// BoardUpgradeSuggest: daily discover_new generation + watch GC (design D4).
	// Loosely coupled fixed-time trigger (default 06:30), not chained to the
	// daily report. Manual trigger via POST /upgrade-suggestions/generate.
	boardUpgradeNextRunFn := scheduler.NextBoardUpgradeSuggestTime
	registry.Register("relation_expire", psched.New(psched.Config{
		Name:         "Cross-Board Relation Expire",
		Description:  "Batch-mark expired confirmed cross-board relations",
		Interval:     3600 * time.Second,
		StartupDelay: 30 * time.Minute,
		Job:          dataenrichment.RelationExpireJob(dataenrichment.GetRepo()),
		Persistence: admin.NewTaskPersistence("relation_expire",
			"批量标记过期的已确认跨版块关系"),
	}))

	registry.Register("board_upgrade_suggest", psched.New(psched.Config{
		Name:        "Board Upgrade Suggest",
		Description: "每日生成版块升级建议 + 观察池 watch GC",
		NextRun:     boardUpgradeNextRunFn,
		Job:         psched.PauseAware(admin.BoardUpgradeSuggestJob()),
		Persistence: admin.NewTaskPersistenceWithNextRun("board_upgrade_suggest",
			"每日生成版块升级建议(discover_new)+观察池GC",
			boardUpgradeNextRunFn),
	}))

	// Firecrawl: with custom status enricher. 不包暂停包裹（night-window-alignment
	// D1）：正文抓取是纯抓取算力、零 LLM 调用，不受 analysis_paused/健康门管制，
	// 与 auto_refresh 同列；下游 tag_jobs 照常入队，worker 暂停期间天然不消费。
	firecrawlQueue := content.NewFirecrawlJobQueue(database.DB)
	registry.Register("firecrawl", psched.New(psched.Config{
		Name:         "Firecrawl Crawler",
		Description:  "Auto-crawl full content for articles",
		Interval:     300 * time.Second,
		StartupDelay: 0,
		Job:          admin.FirecrawlJob(firecrawlQueue, "scheduled"),
		StatusDetail: admin.FirecrawlStatusEnricher(),
		Persistence: admin.NewTaskPersistence("firecrawl",
			"自动爬取文章全文"),
	}))

	// ── Lifeline context schedulers (cycle A) ──────────────────────────────────
	// The repository, cycle-A service, cycle-B orchestrator, and HTTP handler
	// singleton are all wired by dataenrichment.Init in main.go (which runs
	// BEFORE SetupRoutes). StartRuntime only registers the schedulers below.
	lifelineSvc := dataenrichment.GetLifelineService()
	lister := dataenrichment.GetTopicLister()

	// Weekly lifeline: DISABLED (fix-board-analysis-material 7.3). Near-
	// horizon memory is served by the 14-day section window injected with
	// every analysis; long-horizon memory by month/year archives maintained
	// by the monthly/yearly jobs + the analysis-time completeness gate. The
	// weekly fleet-wide heal was also a burst risk (hundreds of LLM calls).
	// Registration stays commented for reference; existing week rows remain
	// consumable via the situation-card chain.
	_ = dataenrichment.NextWeeklyLifelineTime // keep helper referenced
	// registry.Register("lifeline_weekly", psched.New(psched.Config{
	// 	Name:        "Lifeline Weekly Refresh",
	// 	Description: "每周一刷新所有活跃话题的周度新闻汇总（循环A，含历史回填）",
	// 	NextRun:     dataenrichment.NextWeeklyLifelineTime,
	// 	Job:         psched.PauseAware(dataenrichment.WeeklyLifelineJob(lifelineSvc, lister)),
	// 	Persistence: admin.NewTaskPersistenceWithNextRun("lifeline_weekly",
	// 		"每周一刷新所有活跃话题的周度新闻汇总上下文", dataenrichment.NextWeeklyLifelineTime),
	// }))

	// Monthly lifeline: every 1st of month 03:30 Asia/Shanghai.
	monthlyNextRun := dataenrichment.NextMonthlyLifelineTime
	registry.Register("lifeline_monthly", psched.New(psched.Config{
		Name:        "Lifeline Monthly Refresh",
		Description: "每月1号刷新所有活跃话题的月度新闻汇总（循环A，含历史回填）",
		NextRun:     monthlyNextRun,
		Job:         psched.PauseAware(dataenrichment.MonthlyLifelineJob(lifelineSvc, lister)),
		Persistence: admin.NewTaskPersistenceWithNextRun("lifeline_monthly",
			"每月1号刷新所有活跃话题的月度新闻汇总上下文", monthlyNextRun),
	}))

	// Yearly lifeline: every Jan 1 04:00 Asia/Shanghai.
	yearlyNextRun := dataenrichment.NextYearlyLifelineTime
	registry.Register("lifeline_yearly", psched.New(psched.Config{
		Name:        "Lifeline Yearly Refresh",
		Description: "每年1月1号刷新所有活跃话题的年度新闻汇总（循环A，含历史回填）",
		NextRun:     yearlyNextRun,
		Job:         psched.PauseAware(dataenrichment.YearlyLifelineJob(lifelineSvc, lister)),
		Persistence: admin.NewTaskPersistenceWithNextRun("lifeline_yearly",
			"每年1月1号刷新所有活跃话题的年度新闻汇总上下文", yearlyNextRun),
	}))

	// Set global registry for handler access
	admin.SetRegistry(registry)
	content.SetSchedulerLookup(func(name string) interface{} {
		s, _ := registry.Get(name)
		return s
	})

	registry.StartAll()

	return &Runtime{Registry: registry, appCtx: appCtx, appCancel: appCancel}
}

// registerDiscoveryV2Jobs 注册发现 v2 的三个后台任务（improve-discovery-recommendations 4.6,
// design D9 / 迁移计划 5-6）：
//
//   - candidate_availability_check 候选实际端点的周期可用性检查——维护类（纯 HTTP 检查），
//     不包 PauseAware（design D9：纯 HTTP 检查不受分析暂停影响）；
//   - candidate_embedding_backfill 候选有效介绍向量增量回补——分析类，包 PauseAware
//     （embedding 属分析工作，总闸/模型未就绪时优雅停）；
//   - discovery_run_maintenance 僵尸 run 清理——维护类（只改本库状态，不算分析）。
//
// enabled=false（ai_settings.discovery_v2）时一个都不注册：停后台任务与检查端点属回滚
// 手段；ask/refresh 推荐主链不经此开关（引擎已整体切 v2，无旧引擎可回落）。
func registerDiscoveryV2Jobs(registry *admin.SchedulerRegistry, enabled bool) {
	if !enabled {
		logging.Infof("ai_settings.discovery_v2 disabled: skipping discovery v2 background schedulers")
		return
	}

	registry.Register("candidate_availability_check", psched.New(psched.Config{
		Name:         "Candidate Availability Check",
		Description:  "周期检查候选实际端点可用性（维护类，不受分析暂停影响）",
		Interval:     3600 * time.Second,
		StartupDelay: 5 * time.Minute,
		Job:          admin.CandidateAvailabilityCheckJob,
		Persistence: admin.NewTaskPersistence("candidate_availability_check",
			"周期检查候选实际端点可用性"),
	}))

	registry.Register("candidate_embedding_backfill", psched.New(psched.Config{
		Name:         "Candidate Embedding Backfill",
		Description:  "候选有效介绍向量增量回补（分析类，遵守 analysis_paused）",
		Interval:     3600 * time.Second,
		StartupDelay: 5 * time.Minute,
		Job:          psched.PauseAware(admin.CandidateEmbeddingBackfillJob),
		Persistence: admin.NewTaskPersistence("candidate_embedding_backfill",
			"候选有效介绍向量增量回补"),
	}))

	registry.Register("discovery_run_maintenance", psched.New(psched.Config{
		Name:         "Discovery Run Maintenance",
		Description:  "把卡死 running 超过 1 小时的发现运行置 failed（维护类）",
		Interval:     3600 * time.Second,
		StartupDelay: 5 * time.Minute,
		Job:          admin.DiscoveryRunMaintenanceJob,
		Persistence: admin.NewTaskPersistence("discovery_run_maintenance",
			"清理僵尸发现运行"),
	}))
}

// ---- 优雅关停（graceful-shutdown-hardening）----
//
// 关停协议：收到 SIGTERM/SIGINT 后按固定顺序执行四步，端口最先释放——
//
//	① srv.Shutdown：关 listener（端口立即释放）并排空在途请求（httpShutdownTimeout）
//	② Registry.StopAll（registryShutdownTimeout，维持历史 30s 上限）
//	③ stopWorkersFn 外包超时（workersShutdownTimeout），workers.go 本体零改动
//	④ 单行耗时汇总，使关停慢的构成可被单次关停直接采集
//
// 任一步骤 panic/失败/超时都只记日志、不阻断后续步骤；序列结束后 close(done) 让 main
// 正常 return，使 tracer flush / logging.Close 等 defer 真实执行（不再绕过 defer 链硬退出）。

type shutdownTimings struct {
	HTTP     time.Duration
	Registry time.Duration
	Repair   time.Duration
	Workers  time.Duration
	PG       time.Duration
	Total    time.Duration
}

var (
	// 三个关停上限是包级 var（非 const）：单测覆写成短值，避免真实 5s/30s/10s 等待。
	httpShutdownTimeout     = 5 * time.Second
	registryShutdownTimeout = 30 * time.Second
	workersShutdownTimeout  = 10 * time.Second
	// repairShutdownTimeout bounds the join of the description-repair worker
	// (the same order of magnitude as the workers step): a worker stuck in a
	// call that ignores the context must not block the shutdown forever.
	repairShutdownTimeout = 10 * time.Second
)

var (
	// stopWorkersFn 是工作队列停止的注入缝（D4）：真身依赖 DB 单例，单测替换为记录型 fake 即可无 DB 运行。
	stopWorkersFn = func() {
		var translationDone sync.WaitGroup
		translationDone.Go(content.StopTranslationQueue)
		tagging.StopAllWorkers()
		content.StopAIDetectionWorker()
		translationDone.Wait()
	}
	// startRepairExecutorFn / stopRepairExecutorFn 是描述修复 worker 生命周期的注入缝：
	// 真身走 tagmanagement 域门面（域根持有 service+executor 单例），单测替换为记录型 fake 即可无 DB 运行。
	startRepairExecutorFn = tagging.StartDescriptionRepairExecutor
	stopRepairExecutorFn  = func() { tagging.StopDescriptionRepairExecutor() }
	// stopRegistryFn 是调度器注册表停止的注入缝：单测据此注入同步 panic/阻塞，验证步级隔离。
	stopRegistryFn = func(r *Runtime, timeout time.Duration) { r.Registry.StopAll(timeout) }
	// shutdownHTTPStepFn 是 ① HTTP 摘端口步的注入缝（test-cases A2：TC-11 用缝注入 panic，
	// 改动最小；默认实现即线上语义——httpShutdownTimeout ctx 的 srv.Shutdown）。
	shutdownHTTPStepFn = func(srv *http.Server) error {
		ctx, cancel := context.WithTimeout(context.Background(), httpShutdownTimeout)
		defer cancel()
		return srv.Shutdown(ctx)
	}
	// signalChanFactory 是信号注册的注入缝：单测注入假通道，不发真实信号。
	signalChanFactory = func() <-chan os.Signal {
		ch := make(chan os.Signal, 1)
		signal.Notify(ch, syscall.SIGINT, syscall.SIGTERM)
		return ch
	}
	// listenAndServeFn 是启动监听函数的注入缝：单测注入 http.ErrServerClosed / 自建 listener。
	listenAndServeFn = func(srv *http.Server) error { return srv.ListenAndServe() }
)

// shutdownController 是进程内唯一的关停控制器：once 保证关停序列只跑一次（信号、
// /admin/shutdown、父进程监视共用），started 在请求到达时置位（main 据此在启动阶段之间
// 跳过后续阶段），done 在序列结束后关闭。initDone 由 SetupGracefulShutdown 关闭（初始化
// 结束）：degraded 期到达的关停请求等 main 跑完当前阶段、跳过后续阶段后再执行序列，
// 这样已经启动的 runtime 也会被 registry/workers 步骤停掉；此前 rt 为 nil，序列对尚未
// 初始化的组件 nil 安全。srv 在监听建立后登记；serveErrCh 由 ListenAndServe 写入、RunServer 消费。
type shutdownController struct {
	once          sync.Once
	initOnce      sync.Once
	signalOnce    sync.Once
	initDone      chan struct{}
	done          chan struct{}
	started       atomic.Bool
	startupCtx    context.Context
	cancelStartup context.CancelFunc

	mu          sync.Mutex
	rt          *Runtime
	srv         *http.Server
	serveErrCh  <-chan error
	stopLocalDB func()
}

var shutdown = newShutdownController()

func newShutdownController() *shutdownController {
	ctx, cancel := context.WithCancel(context.Background())
	return &shutdownController{
		initDone: make(chan struct{}), done: make(chan struct{}),
		startupCtx: ctx, cancelStartup: cancel,
	}
}

func StartupContext() context.Context { return shutdown.startupCtx }

// SetLocalDatabaseShutdown registers pool close + PG stop after the workers step.
func SetLocalDatabaseShutdown(stop func()) {
	shutdown.mu.Lock()
	defer shutdown.mu.Unlock()
	shutdown.stopLocalDB = stop
}

func (c *shutdownController) setTargets(rt *Runtime, srv *http.Server) {
	c.mu.Lock()
	c.rt = rt
	c.srv = srv
	c.mu.Unlock()
}

func (c *shutdownController) setServeErrCh(ch <-chan error) {
	c.mu.Lock()
	c.serveErrCh = ch
	c.mu.Unlock()
}

func (c *shutdownController) targets() (*Runtime, *http.Server, <-chan error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.rt, c.srv, c.serveErrCh
}

// RequestShutdown 触发优雅关停（幂等）：HTTP 端点、信号、父进程监视共用，序列只跑一次。
// 返回的 done 在关停序列结束后关闭；重复调用返回同一 done。调用方须在独立 goroutine 里调
// （handler 先应答再 go）：序列同步执行，且初始化结束前会阻塞等待。
func RequestShutdown(reason string) <-chan struct{} {
	shutdown.once.Do(func() {
		shutdown.started.Store(true)
		shutdown.cancelStartup() // cancel initdb/readiness before waiting for main to finish initialization
		// defer 兜底：序列外层（事件输出 / 目标读取）panic 时 done 也必须关闭——否则 main 在
		// RunServer 永久阻塞，而 sync.Once 已视为完成，后续调用拿到的就是这个永不关闭的 done。
		defer close(shutdown.done)
		<-shutdown.initDone
		rt, srv, _ := shutdown.targets()
		EmitLifecycle("shutdown", map[string]any{"step": "start", "reason": reason})
		runShutdownSequence(rt, srv)
		EmitLifecycle("shutdown", map[string]any{"step": "done", "reason": reason})
	})
	return shutdown.done
}

// ShutdownRequested 报告关停是否已请求（degraded 期 init 各阶段之间据此跳过后续阶段）。
func ShutdownRequested() bool {
	return shutdown.started.Load()
}

// runShutdownStep 执行一个关停步骤并返回其耗时。
// 每步独立 recover：panic 只记 warn 不向外传播，保证后续步骤照走；
// 耗时用命名返回值 + defer 赋值，panic 路径同样计入。
func runShutdownStep(name string, fn func()) (elapsed time.Duration) {
	start := time.Now()
	defer func() {
		elapsed = time.Since(start)
		if r := recover(); r != nil {
			logging.Warnf("Shutdown step %q panicked: %v", name, r)
		}
	}()
	fn()
	return elapsed
}

// runShutdownSequence 同步执行关停并返回各步耗时。
// 任一步骤 panic/失败/超时都不阻断后续步骤；汇总行固定格式且跳过步骤字段照打（值 0.0s）。
func runShutdownSequence(rt *Runtime, srv *http.Server) shutdownTimings {
	startedAt := time.Now()
	var timings shutdownTimings

	if srv != nil {
		timings.HTTP = runShutdownStep("http", func() {
			if err := shutdownHTTPStepFn(srv); err != nil {
				// 在途请求没排完属预期路径（有界优先），记 warn 后继续，不 Fatal。
				logging.Warnf("HTTP shutdown did not complete cleanly: %v", err)
			}
		})
	}

	// ② 描述修复 worker：先 cancel 应用生命周期 ctx，再 join worker——DB 释放前
	// 不允许还有 worker 在写。demo 模式（rt==nil）时 worker 从未启动，这里是 no-op。
	//
	// join 有界：worker 可能卡在不响应 ctx 的外部调用里（引擎/Provider），
	// 那时不能把关停无限挂住——超时只告警并继续后面的 registry/workers 步，
	// 且**不谎称已 join**。
	timings.Repair = runShutdownStep("repair", func() {
		if rt != nil && rt.appCancel != nil {
			rt.appCancel()
		}
		finished := make(chan struct{})
		go func() {
			defer close(finished)
			defer func() {
				if r := recover(); r != nil {
					logging.Warnf("Repair worker shutdown panicked: %v", r)
				}
			}()
			stopRepairExecutorFn()
		}()
		select {
		case <-finished:
		case <-time.After(repairShutdownTimeout):
			logging.Warnf("Repair worker shutdown timed out after %v, continuing without retry", repairShutdownTimeout)
		}
	})

	if rt != nil && rt.Registry != nil {
		timings.Registry = runShutdownStep("registry", func() {
			stopRegistryFn(rt, registryShutdownTimeout)
		})
	}

	timings.Workers = runShutdownStep("workers", func() {
		// 同步段先捕获当前实现，避免单测还原包级 var 时与下方 goroutine 竞态。
		fn := stopWorkersFn
		finished := make(chan struct{})
		go func() {
			defer close(finished)
			defer func() {
				if r := recover(); r != nil {
					logging.Warnf("Workers shutdown panicked: %v", r)
				}
			}()
			fn()
		}()
		select {
		case <-finished:
		case <-time.After(workersShutdownTimeout):
			// 超时只告警不重试：卡死的 worker 随进程退出，队列持久化保证可恢复。
			logging.Warnf("Workers shutdown timed out after %v, continuing without retry", workersShutdownTimeout)
		}
	})

	shutdown.mu.Lock()
	stopLocalDB := shutdown.stopLocalDB
	shutdown.mu.Unlock()
	if stopLocalDB != nil {
		timings.PG = runShutdownStep("pg", stopLocalDB)
	}

	timings.Total = time.Since(startedAt)
	logging.Infof("shutdown steps: http=%.1fs repair=%.1fs registry=%.1fs workers=%.1fs total=%.1fs pg=%dms",
		timings.HTTP.Seconds(), timings.Repair.Seconds(), timings.Registry.Seconds(),
		timings.Workers.Seconds(), timings.Total.Seconds(), timings.PG.Milliseconds())
	return timings
}

// SetupGracefulShutdown 登记关停目标、标记初始化结束、注册 SIGINT/SIGTERM 信号处理，并
// 返回关停完成信号通道 done。
func SetupGracefulShutdown(rt *Runtime, srv *http.Server) <-chan struct{} {
	shutdown.setTargets(rt, srv)
	shutdown.initOnce.Do(func() { close(shutdown.initDone) })
	WatchShutdownSignals()
	return shutdown.done
}

// WatchShutdownSignals can run before initialization so signals cancel local PG startup.
func WatchShutdownSignals() {
	shutdown.signalOnce.Do(func() {
		sigChan := signalChanFactory()
		done := shutdown.done
		go func() {
			defer func() {
				if r := recover(); r != nil {
					logging.Errorf("Graceful shutdown panicked: %v", r)
				}
			}()
			select {
			case sig := <-sigChan:
				logging.Infof("Received signal: %v, shutting down gracefully...", sig)
				RequestShutdown("signal")
			case <-done:
			}
		}()
	})
}

// SwapHandler 允许 degraded 期先以 bootstrap 路由（/health + /admin/shutdown + 就绪门）
// 监听，待域初始化完成后原子切换到完整路由。Gin 不支持 Serve 期间并发增删路由，
// 切换整棵 handler 树是安全的最小化做法。
type SwapHandler struct {
	mu sync.RWMutex
	h  http.Handler
}

// NewSwapHandler 创建初始 handler 为 h 的可切换 handler。
func NewSwapHandler(h http.Handler) *SwapHandler { return &SwapHandler{h: h} }

func (s *SwapHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.RLock()
	h := s.h
	s.mu.RUnlock()
	h.ServeHTTP(w, r)
}

// Swap 原子切换到完整路由。
func (s *SwapHandler) Swap(h http.Handler) {
	s.mu.Lock()
	s.h = h
	s.mu.Unlock()
}

// ListenAndServe 建立 TCP 监听并立即在独立 goroutine 里驱动 srv.Serve(ln)，返回实际
// listener（端口经 ln.Addr() 读取）与启动错误通道（仅上报非 ErrServerClosed 的 Serve
// 错误；ErrServerClosed 是 Shutdown 引发的正常退出）。监听失败时 ln 为 nil、错误已预置。
func ListenAndServe(srv *http.Server, addr string) (net.Listener, <-chan error) {
	shutdown.setTargets(nil, srv)

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		errCh := make(chan error, 1)
		errCh <- err
		return nil, errCh
	}

	errCh := make(chan error, 1)
	shutdown.setServeErrCh(errCh)
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()
	return ln, errCh
}

// RunServer 等待关停完成或启动错误。走 ListenAndServe 的调用方（先监听后初始化）经
// shutdown.serveErrCh 上报启动错误；未走 ListenAndServe 的调用方（既有单测）回退到
// listenAndServeFn。仅当返回非 http.ErrServerClosed 的错误时返回该错误（main 据此
// Fatalf，端口占用行为不变）；ErrServerClosed 不回报、也不解除等待。
func RunServer(srv *http.Server, done <-chan struct{}) error {
	_, _, serveErr := shutdown.targets()

	errCh := make(chan error, 1)
	if serveErr != nil {
		go func() {
			// serveErrCh 由 Serve goroutine 写入、从不关闭：正常关停路径无值可读，须随 done
			// 退出，否则每次 RunServer 泄漏一个 goroutine。
			select {
			case err, ok := <-serveErr:
				if ok {
					errCh <- err
				}
			case <-done:
			}
		}()
	} else {
		go func() {
			if err := listenAndServeFn(srv); err != nil && !errors.Is(err, http.ErrServerClosed) {
				errCh <- err
			}
		}()
	}

	select {
	case err := <-errCh:
		return err
	case <-done:
		return nil
	}
}

// ParentPID 读取 SYNTOPICA_PARENT_PID（正整数）作为父进程监视目标。未设置返回 0（不
// 监视，服务器装法由 nohup/systemd/容器拉起，父进程先退属正常）；非整数或 ≤0 记 Warn
// 并返回 0（不监视）。
func ParentPID() int {
	raw := strings.TrimSpace(os.Getenv("SYNTOPICA_PARENT_PID"))
	if raw == "" {
		return 0
	}
	pid, err := strconv.Atoi(raw)
	if err != nil {
		logging.Warnf("SYNTOPICA_PARENT_PID=%q is not an integer; parent watch disabled", raw)
		return 0
	}
	if pid <= 0 {
		logging.Warnf("SYNTOPICA_PARENT_PID=%d must be positive; parent watch disabled", pid)
		return 0
	}
	return pid
}

// WatchParent 在 expected > 0 时启动父进程监视：每秒比较 getppid()，不一致即触发
// RequestShutdown("parent-exited")。expected ≤ 0 时只记 Warn 不监视。
func WatchParent(expected int) {
	if expected <= 0 {
		logging.Warnf("SYNTOPICA_PARENT_PID=%d ignored (must be a positive integer)", expected)
		return
	}
	go watchParent(expected, os.Getppid, time.Second, func(reason string) {
		RequestShutdown(reason)
	})
}

// WatchParentPipe 只读壳接过来的 stdin 管道。壳退出就会关掉写端；Windows 的父进程号
// 不会跟着变，靠这条管道判断。TTY 和 /dev/null 不监视，免得服务器一启动就关停。
func WatchParentPipe() {
	pid := ParentPID()
	if pid <= 0 {
		return
	}
	stdin := os.Stdin
	if info, err := stdin.Stat(); err != nil || !shouldWatchParentPipe(info, pid) {
		return
	}
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		RequestShutdown("parent-exited")
	}()
}

func shouldWatchParentPipe(info os.FileInfo, pid int) bool {
	return pid > 0 && info != nil && info.Mode()&os.ModeNamedPipe != 0
}

// Unix 上壳退出后边车会被其他进程接管，getppid() 因此变化；Windows 不会。
func watchParent(expected int, getppid func() int, tick time.Duration, exit func(string)) {
	for range time.Tick(tick) {
		if getppid() != expected {
			exit("parent-exited")
			return
		}
	}
}
