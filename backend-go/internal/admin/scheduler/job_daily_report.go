package scheduler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	repository "syntopica-backend/internal/admin/repository"
	dataenrichment "syntopica-backend/internal/dataenrichment"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/aisettings"
	"syntopica-backend/internal/platform/articlerefs"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/notification"
	"syntopica-backend/internal/platform/scheduler"
	"syntopica-backend/internal/platform/ws"
	tagging "syntopica-backend/internal/tagmanagement"
	daily_report "syntopica-backend/internal/topicgraph"
)

// generateAndSaveReport is the daily report generation entry point used by both
// the main pass and the backfill scan. A package-level variable so tests can
// substitute a stub: the real implementation drives the whole LLM pipeline.
var generateAndSaveReport = daily_report.GenerateAndSaveReport

// Generation gate seams (guard-daily-report-generate D1/D2): the process-wide
// daily-report mutual-exclusion gate, shared with the manual
// POST /api/daily-reports/generate endpoint (re-exported by the topicgraph
// root package). Package-level vars so tests can stub/observe the gate.
var (
	tryAcquireDailyReportGate = daily_report.TryAcquireDailyReportGeneration
	releaseDailyReportGate    = daily_report.ReleaseDailyReportGeneration
)

// Notification seam (add-notification-center 白盒 B; add-radar-pipeline-status
// D12 三态口径): package-level var so tests can capture the adjudication call
// without a notification database (same seam as generateAndSaveReport).
//
// 定时调度路径与手动 / 集合路径共用同一个三态写入口
// notification.DailyReportTerminal：文案里的「共 N 个版面」的 N == 本次运行
// 涉及的板块总数（**含**当日无内容的板块），成功数 == 产出日报的板块数、
// 失败数 == 生成报错的板块数；当日无内容的板块既不进成功数也不进失败数，
// 以「其中 M 个当日无内容」显式给出。
var notifyDailyReportTerminal = notification.DailyReportTerminal

// boardHealthCheckupBudget 是体检尾步的整轮预算（design D4）：10 分钟硬编
// 在 12 板 7.8 分钟的实测面前太紧（10-30 出现过 context deadline exceeded
// 把后面的板直接砍掉），放宽到 30 分钟。
const boardHealthCheckupBudget = 30 * time.Minute

// runPostReportBoardHealthCheckup is the board-health tail-step seam
// (add-board-health-checkup design D3): package-level var so tests can
// capture the call / inject failures without a real checkup. The real
// implementation runs a full round with zero freshness guard (the tail step
// is the day's primary checkup). The 30-minute budget is carved by the
// CALLER (runBoardHealthCheckupTailStep) so it is observable in tests.
var runPostReportBoardHealthCheckup = func(ctx context.Context) {
	tagging.RunBoardHealthCheckupWrapped(ctx, repository.Repo.DB())
}

// runPostBackfillBoardHealthCheckup is the backfill-triggered checkup seam
// (fix-board-health-triage-degrade D3): package-level var so tests can
// capture the call / inject failures. Unlike the tail step it carries the
// freshness guard, so a night whose main round already checked every board
// costs one SQL instead of a second LLM round.
var runPostBackfillBoardHealthCheckup = func(ctx context.Context) {
	tagging.RunBoardHealthCheckupWithOptions(ctx, repository.Repo.DB(), tagging.BoardHealthOptions{
		MinInterval: tagging.BoardHealthDefaultMinInterval,
	})
}

// runBoardHealthCheckupTailStep invokes the seam with panic isolation AT THE
// CALL SITE: even a replaced/panicking seam must never take down the
// daily-report job (design D3 — 体检 panic 仅日志不影响日报 job 返回值).
// The 30-minute round budget is derived here (from the caller's context, not
// the generation budget) so the tail step never inherits an exhausted
// deadline.
func runBoardHealthCheckupTailStep(parent context.Context) {
	defer func() {
		if r := recover(); r != nil {
			logging.Errorf("board-health: post-report checkup panicked (daily-report result untouched): %v", r)
		}
	}()
	ctx, cancel := context.WithTimeout(parent, boardHealthCheckupBudget)
	defer cancel()
	runPostReportBoardHealthCheckup(ctx)
}

// runBoardHealthCheckupAfterBackfill invokes the backfill checkup seam with
// the same panic isolation + budget discipline as the tail step, but in its
// own goroutine (spec: 「手动端点与回填的触发 SHALL 异步执行」——回填触发
// MUST NOT 把日报 job 的返回拖住：主轮有失败版面时尾步被跳过，回填这一轮
// 会真跑最多 30 分钟 LLM，不能算在 job 时长里）。
func runBoardHealthCheckupAfterBackfill(parent context.Context) {
	// parent 仅用于日志/测试注入；goroutine 内自派生 budget，避免继承
	// 已结束的 job ctx。
	_ = parent
	//nolint:gosec // G118: 体检是跨请求的后台任务，必须活过 job ctx（回填写完 job 就返回）
	go func() {
		defer func() {
			if r := recover(); r != nil {
				logging.Errorf("board-health: post-backfill checkup panicked (daily-report result untouched): %v", r)
			}
		}()
		ctx, cancel := context.WithTimeout(context.Background(), boardHealthCheckupBudget)
		defer cancel()
		runPostBackfillBoardHealthCheckup(ctx)
	}()
}

// ── Lifeline heal tail step（daily-report-lifeline-heal 决策①③⑤）──
//
// 日报成功生成本身就证明 LLM 通路健康，是月/年归档缺口自愈的天然挂载点：
// 断供窗口从「一个月/一年」（定时 job 被不健康窗口 skip 即丢整期）缩到「一天」。
// 失败语义与 backfillMissingReports 对齐：顺延不丢（当日没补上的缺口次日
// 日报成功后再试）、不阻塞日报 job、单点失败不扩散（HealMissingTolerant 逐
// (topic, period) 容错）。稳态零成本：归档行齐全时扫描零缺口零 LLM 调用。
var (
	// lifelineHealGranularities 每轮扫描的粒度：month+year 各一轮。week 维持
	// 禁用不动（Non-Goal），不进每日补齐。
	lifelineHealGranularities = []string{
		dataenrichment.GranularityMonth,
		dataenrichment.GranularityYear,
	}
	// runLifelineHealRound 同步跑一轮 month+year 缺口扫描补齐。无全局超时上限
	// （回填量不定，首轮回填可达 10-30 分钟；单次 LLM 超时由 airouter 自管），
	// 进程优雅停机中断回填靠「只补缺行」幂等 + 次日重试覆盖（设计决策①④）。
	// 包级 seam 供测试注入 fake（不接真实 dataenrichment 单例）。
	runLifelineHealRound = func() {
		svc := dataenrichment.GetLifelineService()
		lister := dataenrichment.GetTopicLister()
		if svc == nil || lister == nil {
			logging.Warnf("lifeline heal: dataenrichment service/lister not wired; skipping this round")
			return
		}
		now := time.Now()
		for _, gran := range lifelineHealGranularities {
			started := time.Now()
			healed, failed, err := svc.HealMissingTolerant(context.Background(), gran, now, lister)
			if err != nil {
				logging.Errorf("lifeline heal: %s sweep aborted after %s: %v", gran, time.Since(started).Round(time.Second), err)
				continue
			}
			logging.Infof("lifeline heal: %s sweep finished in %s (healed=%d failed=%d)", gran, time.Since(started).Round(time.Second), healed, failed)
		}
	}
	// launchLifelineHealAsync 把 heal 轮放进独立 goroutine：recover 在
	// goroutine 边界兑底，任何 panic 都不影响日报 job 返回值；异步启动即返回，
	// 不等待结果（设计决策①⑤）。
	launchLifelineHealAsync = func() {
		go func() {
			defer func() {
				if r := recover(); r != nil {
					logging.Errorf("lifeline heal: panicked (daily-report result untouched): %v", r)
				}
			}()
			runLifelineHealRound()
		}()
	}
)

// adjudicateDailyReportTerminal is the single adjudication point for the
// scheduled daily-report terminal-state notification (白盒 B):
// 一次运行至多一条终态通知——有失败板块 → 一条失败汇总，无失败板块 → 一条
// 完成通知，两条通道互斥（互斥规则由 notification.DailyReportTerminal 按
// Failed>0 单点实现，调度路径与手动 / 集合路径同一入口）。
//
// 计数口径与 daily_report_done 终态消息同源（add-radar-pipeline-status D12）：
// TotalBoards == 本次运行的板块总数（**含**当日无内容的板块），
// Saved == 产出日报的板块数、Failed == 生成报错的板块数、
// Empty == 当日无内容的板块数。当日无内容的板块（report==nil）计入总版面数，
// 但既不算成功也不算失败（版面无内容≠失败）。
func adjudicateDailyReportTerminal(date time.Time, counts notification.DailyReportCounts) {
	notifyDailyReportTerminal(date, counts)
}

// backfillScanTimeout bounds the backfill pass on its own budget. The main pass
// owns the job's 30-minute context for today's reports; a shared budget would
// leave the backfill of up to retentionDays × boards reports with whatever is
// left (usually nothing), silently failing every generation.
const backfillScanTimeout = 30 * time.Minute

// ── 队列感知调度缝（night-window-alignment D4）──
//
// 等待循环状态机：等待(墙钟到) → [复查] 双队列清空? →生成→结束｜非空→ [=deadline?]
// 是→强制生成→结束｜否→sleep 复查周期→复查。所有外部依赖都走包级缝，单测替换后
// 无需真实等待/墙钟：
var (
	// dailyReportQueueDrained 双队列清空判定：tag_jobs 无 pending/leased 且
	// embedding_queues 无 pending/processing。lane 分桶依赖 tag embedding 对
	// 质心的距离，embedding 未完成时生成会退化为 unmatched 桶，故双零才出报告。
	dailyReportQueueDrained = countQueuesDrained
	// dailyReportExistsForDate 当日任意版面已有报告（单版完整制幂等判定）。
	dailyReportExistsForDate = func(date time.Time) (bool, error) {
		return daily_report.Repo.ReportExistsForDate(date)
	}
	// dailyReportDeadlineFn 兜底时刻解析（每次现读配置，更新即时生效）。
	dailyReportDeadlineFn = func(now time.Time) time.Time {
		_, deadline := dailyReportWindow(now)
		return deadline
	}
	// dailyReportPollInterval 复查周期（spec：分钟级周期复查）。
	dailyReportPollInterval = 60 * time.Second
)

// dailyReportWindow resolves today's wall-clock start time and fallback
// deadline in local time (night-window-alignment D4/D5). AISettings keys:
// daily_report_time (default 21:00) and daily_report_deadline (default 23:30);
// a deadline earlier than the wall-clock time already fell back to 23:30 in
// the loader, and a still-earlier deadline after fallback clamps to the wall
// time (墙钟=兜底合法，等价单时刻).
func dailyReportWindow(now time.Time) (wall, deadline time.Time) {
	timeStr, deadlineStr, err := aisettings.LoadDailyReportWindowConfig()
	if err != nil {
		logging.Warnf("daily_report: failed to load window config, using defaults: %v", err)
		timeStr, deadlineStr = "21:00", "23:30"
	}
	wall = parseDailyReportClock(now, timeStr, 21, 0)
	deadline = parseDailyReportClock(now, deadlineStr, 23, 30)
	if deadline.Before(wall) {
		deadline = wall
	}
	return wall, deadline
}

// parseDailyReportClock builds today at the given HH:MM in local time, with a
// defensive fallback to the default clock on parse failure (the loader already
// validated the format).
func parseDailyReportClock(now time.Time, hhmm string, defH, defM int) time.Time {
	h, m := defH, defM
	if _, err := fmt.Sscanf(hhmm, "%d:%d", &h, &m); err != nil {
		logging.Warnf("daily_report: failed to parse time %q, using default %02d:%02d: %v", hhmm, defH, defM, err)
		h, m = defH, defM
	}
	return time.Date(now.Year(), now.Month(), now.Day(), h, m, 0, 0, now.Location())
}

// countQueuesDrained reports whether both consumer queues are fully drained:
// tag_jobs has no pending/leased rows AND embedding_queues has no
// pending/processing rows (night-window-alignment D4). skipped 是终态、不计入
// 活跃量（pending+leased），天然不阻塞生成。
func countQueuesDrained() (bool, error) {
	db := repository.Repo.DB()
	var tagBacklog int64
	if err := db.Model(&models.TagJob{}).
		Where("status IN ?", []string{string(models.JobStatusPending), string(models.JobStatusLeased)}).
		Count(&tagBacklog).Error; err != nil {
		return false, fmt.Errorf("count tag job backlog: %w", err)
	}
	var embeddingBacklog int64
	if err := db.Model(&models.EmbeddingQueue{}).
		Where("status IN ?", []string{models.EmbeddingQueueStatusPending, models.EmbeddingQueueStatusProcessing}).
		Count(&embeddingBacklog).Error; err != nil {
		return false, fmt.Errorf("count embedding queue backlog: %w", err)
	}
	return tagBacklog == 0 && embeddingBacklog == 0, nil
}

// waitForDailyReportWindow blocks until today's report can be generated
// (night-window-alignment D4 单版完整制):
//   - 当日报告已存在 → "already_exists"（当日不重复生成，进入即返回）；
//   - 双队列清空 → ""（正常生成；首查即查，双空不等复查周期）；
//   - 到达兜底时刻 → ""（强制生成，队列未清也出）；
//   - ctx 取消（停机） → "cancelled"（等待循环内状态不持久化，重启后按
//     next_execution 逻辑重新进入等待，幂等）。
func waitForDailyReportWindow(ctx context.Context, date time.Time) string {
	if exists, err := dailyReportExistsForDate(date); err != nil {
		logging.Warnf("daily-report: report existence check failed: %v; assuming not generated", err)
	} else if exists {
		return "already_exists"
	}

	for {
		drained, err := dailyReportQueueDrained()
		if err != nil {
			logging.Warnf("daily-report: queue drain check failed: %v; treating as not drained", err)
		}
		if drained {
			return ""
		}
		// 兜底判定在复查周期检查之后：deadline 恰落在 sleep 中时，醒后首查
		// 仍会先看队列再看兜底，两个出口都不会错过。
		if !time.Now().Before(dailyReportDeadlineFn(time.Now())) {
			logging.Infof("daily-report: deadline reached with queues not drained; forcing generation")
			return ""
		}
		select {
		case <-ctx.Done():
			return "cancelled"
		case <-time.After(dailyReportPollInterval):
		}
	}
}

// NextDailyReportTime computes the next trigger time for the daily report
// (night-window-alignment D4 队列感知语义):
//
//   - 当日报告已生成 → 明日墙钟时刻（单版完整制，当日不再重复生成；
//     手动提前生成的日子也直接顺延，避免无谓的空转触发）；
//   - 未到今日墙钟时刻 → 今日墙钟时刻（服务提前启动场景）；
//   - 墙钟已过、未到兜底 → now+复查周期（重启落在窗口内时重新进入等待
//     循环——SHALL NOT 因重启退化为 24h；暂停期 skip 后按分钟级周期重试，
//     既不热循环也不丢当日）；
//   - 兜底时刻已过 → 明日墙钟时刻（当日缺档由既有补档机制兑住，SHALL NOT
//     启动后立即触发）。
func NextDailyReportTime(now time.Time) time.Time {
	wall, deadline := dailyReportWindow(now)
	tomorrow := wall.Add(24 * time.Hour)

	if generated, err := dailyReportExistsForDate(now); err != nil {
		logging.Warnf("daily_report: report existence check failed (%v); assuming not generated", err)
	} else if generated {
		return tomorrow
	}

	switch {
	case now.Before(wall):
		return wall
	case now.Before(deadline):
		return now.Add(dailyReportPollInterval)
	default:
		return tomorrow
	}
}

// DailyReportJob generates daily reports for all active semantic boards.
// When no targetDate is provided (nil) — the wall-clock scheduled path — the
// job first waits for the queue-aware window (night-window-alignment D4):
// today's report absent, both queues drained, or the fallback deadline
// reached. A manual TriggerNowWithDate is a deliberate single-date rebuild
// and keeps the existing run-immediately semantics.
func DailyReportJob(targetDate ...time.Time) scheduler.JobFunc {
	return func(ctx context.Context) (*scheduler.JobResult, error) {
		// Generation gate (guard-daily-report-generate D1/D2): at most ONE
		// daily-report pipeline process-wide — the manual endpoint shares this
		// same gate. Acquired BEFORE waitForDailyReportWindow: the window wait
		// (queue-drain polling) holds the gate too, so a manual click during the
		// wait cannot double-run (the 2026-09-30 incident). A failed acquire is
		// a skip (existing skip mechanism), not an error: the sibling manual
		// pipeline owns the terminal notification.
		if !tryAcquireDailyReportGate() {
			return &scheduler.JobResult{
				Data:    map[string]interface{}{"skipped": "already_running"},
				Summary: "daily report skipped: already_running",
			}, nil
		}
		defer releaseDailyReportGate()

		startTime := time.Now()

		date := time.Now().In(time.Local)
		if len(targetDate) > 0 {
			date = targetDate[0]
		}

		// 队列感知等待（night-window-alignment D4）：仅定时路径等待；等待在
		// 主生成 30min 预算之外（WithTimeout 之前），不蚕食生成预算。等待期
		// 内 runJob 持有 isExecuting，手动 TriggerNowWithDate 命中 409 重入
		// 保护（既有同 job 不并发语义）；域闸在等待之前已持有（见闭包开头），
		// 手动端点同期待 409 already_running（guard-daily-report-generate）。
		if len(targetDate) == 0 {
			if skip := waitForDailyReportWindow(ctx, date); skip != "" {
				return &scheduler.JobResult{
					Data:    map[string]interface{}{"skipped": skip},
					Summary: fmt.Sprintf("daily report skipped: %s", skip),
				}, nil
			}
		}

		boardIDs, err := daily_report.CollectBoardIDsForDate(date)
		if err != nil {
			// 收集阶段即失败：一条失败汇总（fail-open，不改变作业本身的错误返回）。
			// 三态口径与手动路径同源：这次收集失败记作「共 1 个版面，0 成功
			// 1 失败」（TotalBoards=1 / Saved=0 / Failed=1 / Empty=0），
			// 恒等式 Saved+Failed+Empty == TotalBoards 仍成立。
			notifyDailyReportTerminal(date, notification.DailyReportCounts{
				TotalBoards: 1,
				Saved:       0,
				Failed:      1,
				Empty:       0,
			})
			return nil, fmt.Errorf("failed to collect board IDs: %w", err)
		}

		// baseCtx survives the main-pass timeout so the backfill gets its own
		// budget instead of whatever the main pass left (< design D5).
		baseCtx := ctx
		ctx, cancel := context.WithTimeout(ctx, 30*time.Minute)
		defer cancel()

		// 三态计数（add-radar-pipeline-status D12）：每个板块恰好落入
		// saved（产出日报）/ failed（生成报错）/ empty（当日无内容）之一，
		// 三者互斥且穷尽于本次运行的板块集合——reportCount + failedCount +
		// emptyCount == len(boardIDs) 恒成立，与终态通知、WS 终态消息同口径。
		reportCount := 0
		failedCount := 0
		emptyCount := 0
		writtenTags := dailyReportWrittenTags{complete: true}
		for _, boardID := range boardIDs {
			report, genErr := generateAndSaveReport(ctx, boardID, date)
			if genErr != nil {
				logging.Warnf("daily-report: generate/save failed for board %d: %v", boardID, genErr)
				failedCount++
				continue
			}
			if report == nil {
				// 当日无内容正常返回 (nil, nil)：既不算成功也不算失败，
				// 但计入总版面数（对齐 handler 路径口径：版面无内容≠失败）。
				emptyCount++
				continue
			}
			reportCount++
			writtenTags.add(report.WrittenSectionTags)
		}

		// Broadcast completion.
		// 协议不变（不扩字段）：report_count == 产出日报的板块数（成功侧），
		// 与手动路径的 daily_report_done 是两种消息类型（本消息当前无消费方）。
		// 三态计数只在终态通知里给出——通知与 WS 终态消息的口径已由
		// notification.DailyReportTerminal 统一（见 adjudicateDailyReportTerminal）。
		msg := map[string]interface{}{
			"type":         "daily_report_complete",
			"report_count": reportCount,
			"date":         date.Format("2006-01-02"),
			"timestamp":    time.Now().Format(time.RFC3339),
		}
		data, _ := json.Marshal(msg)
		ws.GetHub().BroadcastRaw(data)

		healTriggered := false
		// Terminal-state notification (add-notification-center, 白盒 B): the
		// scheduled run is the 定时日报 users miss overnight — notify here.
		// The backfill sweep below is deliberately silent (no per-day spam).
		// failed 口径 = genErr != nil 的版面数（非 totalBoards-reportCount：
		// 空版面不是失败）。总版面数含当日无内容的板块（== len(boardIDs)），
		// 失败汇总与完成通知互斥（adjudicateDailyReportTerminal → 三态写入口）。
		if totalBoards := len(boardIDs); totalBoards > 0 {
			adjudicateDailyReportTerminal(date, notification.DailyReportCounts{
				TotalBoards: totalBoards,
				Saved:       reportCount,
				Failed:      failedCount,
				Empty:       emptyCount,
			})

			// Board-health checkup tail step (add-board-health-checkup design D3):
			// chained synchronously after the SUCCESS adjudication only — the
			// daily report owns this run's outcome, the checkup is a best-effort
			// follow-up whose errors/panics are logged and never alter the job
			// result.
			//
			// 口径边界（fix-board-health-triage-degrade 4.6）：本尾步只覆盖
			// 「调度器触发的日报主轮」。HTTP 手动端点 POST
			// /api/daily-reports/generate 走的是 topicgraph handler 的
			// generate* 路径（不经过本尾步），它在自己的路径上异步触发体检。
			if failedCount == 0 {
				runBoardHealthCheckupTailStep(baseCtx)
				// Lifeline heal tail step（daily-report-lifeline-heal 决策①）：
				// 同步 tail steps 之后异步启动，日报成功=模型通路健康的隐含判断。
				launchLifelineHealAsync()
				healTriggered = true
			}
		}

		resultData := map[string]interface{}{
			"report_count":   reportCount,
			"trigger_source": "scheduled",
			"started_at":     startTime.Format(time.RFC3339),
			"finished_at":    time.Now().Format(time.RFC3339),
		}
		summary := fmt.Sprintf("generated %d reports for %s", reportCount, date.Format("2006-01-02"))

		// Backfill is a scheduled-only follow-up: a manual TriggerNowWithDate is a
		// deliberate single-date rebuild, not a sweep (design D5).
		backfilled := 0
		if len(targetDate) == 0 {
			count, backfillData := backfillMissingReports(baseCtx, date, &writtenTags)
			backfilled = count
			for key, value := range backfillData {
				resultData[key] = value
			}
			summary = fmt.Sprintf("%s (backfilled %d)", summary, backfilled)
			// 回填补出日报 → 追加一次体检（fix-board-health-triage-degrade D3）：
			// 补出来的日报是用户可见的新依据，体检必须跟上。该触发带新鲜度
			// 守卫 —— 同一晚主轮已经体检过的板全部跳过（成本≈一次 SQL），
			// 没体检过的板才真跑一轮。
			if backfilled > 0 {
				runBoardHealthCheckupAfterBackfill(baseCtx)
			}
		}
		// Set last so the scheduled merge above cannot be overwritten by it.
		resultData["backfilled_count"] = backfilled
		observeDailyReportTagRates(baseCtx, startTime.In(time.Local), writtenTags, resultData)

		// 痕迹字段（决策⑤）：异步启动即记 triggered，不等 heal 结果；调度
		// scheduler_tasks 的 last_execution_result 由此可查当日是否触发过补齐轮。
		if healTriggered {
			resultData["lifeline_heal"] = map[string]interface{}{"triggered": true}
		}

		// Article references dangle when a delete path runs against an already
		// written report, or when a path nobody wired runs at all. Read-only
		// probe: it never deletes, so an unknown deleter stays visible instead of
		// being silently papered over (heal-dangling-article-refs D6).
		if dangling, danglingErr := articlerefs.CountDanglingArticleRefs(repository.Repo.DB()); danglingErr != nil {
			logging.Warnf("daily-report: dangling article ref check failed: %v", danglingErr)
		} else if dangling > 0 {
			logging.Warnf("daily-report: dangling article refs=%d (threads reference deleted articles; repair runs on the next startup migration)", dangling)
		} else {
			logging.Infof("daily-report: dangling article refs=0")
		}

		return &scheduler.JobResult{
			Data:    resultData,
			Summary: summary,
		}, nil
	}
}

// backfillMissingReports rebuilds the reports missing inside the retention
// window (offline-catchup design D5).
//
// Precondition: the tagging queue must be drained. While tag_jobs still holds
// pending/leased rows the resumed drain has not attached the missing edges yet,
// so a backfill now would write reports with incomplete candidates. Skipping
// the whole pass costs at most one day — the missing days are still inside the
// window and the next run retries (顺延不丢).
//
// The scan covers [today-retentionDays, today-1] inclusive: today is already
// produced by the main pass, and the window is the same
// tag_edge_retention_days key the edge GC uses, so "an edge exists" and
// "the day is rebuildable" can never drift apart.
func backfillMissingReports(ctx context.Context, today time.Time, writtenTags *dailyReportWrittenTags) (int, map[string]interface{}) {
	data := map[string]interface{}{}

	pending, leased, failed, err := countUnfinishedTagJobs()
	if err != nil {
		logging.Warnf("daily-report: backfill queue check failed: %v; skipping backfill this round", err)
		data["backfill_skipped_reason"] = "tag_queue_check_failed"
		return 0, data
	}
	// failed jobs do NOT block the backfill (a permanently failing article must
	// not freeze the catch-up forever), but their edges are missing, so the
	// candidate set may be incomplete — report the count and say so.
	data["backfill_failed_jobs"] = failed
	if failed > 0 {
		logging.Warnf("daily-report: %d tag job(s) failed; their articles may lack edges, so this backfill round's candidates may be incomplete", failed)
	}
	if pending+leased > 0 {
		logging.Warnf("daily-report: backfill deferred — tagging queue not drained (pending=%d leased=%d); retrying next run",
			pending, leased)
		data["backfill_skipped_reason"] = "tag_queue_not_empty"
		data["backfill_pending_jobs"] = pending
		data["backfill_leased_jobs"] = leased
		return 0, data
	}

	retentionDays := tagging.LoadTagEdgeRetentionDays(repository.Repo.DB())

	ctx, cancel := context.WithTimeout(ctx, backfillScanTimeout)
	defer cancel()

	backfilled := 0
	start := today.AddDate(0, 0, -retentionDays)
	end := today.AddDate(0, 0, -1)
	for day := start; !day.After(end); day = day.AddDate(0, 0, 1) {
		// Budget guard: the scan shares the job context, and each day can cost
		// several LLM pipeline runs. Once the budget is gone there is no point
		// starting another day — defer the rest to the next run (顺延不丢).
		if ctx.Err() != nil {
			remainingDays := int(end.Sub(day).Hours()/24) + 1
			logging.Warnf("daily-report: backfill budget exhausted after %s; %d day(s) remaining deferred to the next run",
				day.Format("2006-01-02"), remainingDays)
			break
		}
		boardIDs, collectErr := daily_report.CollectBoardIDsForDate(day)
		if collectErr != nil {
			logging.Warnf("daily-report: backfill board collection failed for %s: %v", day.Format("2006-01-02"), collectErr)
			continue
		}
		for _, boardID := range boardIDs {
			exists, existsErr := daily_report.Repo.ReportExistsForBoardDate(boardID, day)
			if existsErr != nil {
				logging.Warnf("daily-report: backfill existence check failed for board %d on %s: %v",
					boardID, day.Format("2006-01-02"), existsErr)
				continue
			}
			if exists {
				continue // 只补缺不重建已有：重生成是整条 LLM 流水线且会覆盖既有报告
			}
			report, genErr := generateAndSaveReport(ctx, boardID, day)
			if genErr != nil {
				logging.Warnf("daily-report: backfill failed for board %d on %s: %v",
					boardID, day.Format("2006-01-02"), genErr)
				continue // 单板块失败不阻塞兄弟板块
			}
			if report == nil {
				continue
			}
			backfilled++
			writtenTags.add(report.WrittenSectionTags)
		}
	}

	data["backfilled_count"] = backfilled
	data["backfill_window_start"] = start.Format("2006-01-02")
	data["backfill_window_end"] = end.Format("2006-01-02")
	return backfilled, data
}

// countUnfinishedTagJobs counts the tag_jobs rows awaiting processing: pending
// (queued) and leased (in flight), plus failed (terminally broken). Any
// pending/leased row means the drain has not completed yet; failed is reported
// separately because it never drains and must not block the catch-up.
func countUnfinishedTagJobs() (pending, leased, failed int64, err error) {
	db := repository.Repo.DB()
	if err := db.Model(&models.TagJob{}).
		Where("status = ?", models.JobStatusPending).
		Count(&pending).Error; err != nil {
		return 0, 0, 0, fmt.Errorf("count pending tag jobs: %w", err)
	}
	if err := db.Model(&models.TagJob{}).
		Where("status = ?", models.JobStatusLeased).
		Count(&leased).Error; err != nil {
		return 0, 0, 0, fmt.Errorf("count leased tag jobs: %w", err)
	}
	if err := db.Model(&models.TagJob{}).
		Where("status = ?", models.JobStatusFailed).
		Count(&failed).Error; err != nil {
		return 0, 0, 0, fmt.Errorf("count failed tag jobs: %w", err)
	}
	return pending, leased, failed, nil
}

// DailyReportSchedulerWrapper wraps scheduler.BaseScheduler to add TriggerNowWithDate.
type DailyReportSchedulerWrapper struct {
	*scheduler.BaseScheduler
	targetDateFn func() time.Time // default target date (today), overridable
}

// NewDailyReportSchedulerWrapper creates a DailyReportSchedulerWrapper that
// embeds scheduler.BaseScheduler and adds TriggerNowWithDate support.
func NewDailyReportSchedulerWrapper(bs *scheduler.BaseScheduler) *DailyReportSchedulerWrapper {
	return &DailyReportSchedulerWrapper{
		BaseScheduler: bs,
		targetDateFn:  func() time.Time { return time.Now().In(time.Local) },
	}
}

// TriggerNowWithDate triggers daily report generation for a specific date.
// This is accessed by the handler via type assertion on the Scheduler interface.
func (d *DailyReportSchedulerWrapper) TriggerNowWithDate(dateStr string) map[string]interface{} {
	if !d.TrySetExecuting() {
		return map[string]interface{}{
			"accepted":    false,
			"started":     false,
			"reason":      "already_running",
			"message":     "日报生成正在执行中，请稍后再试。",
			"status_code": http.StatusConflict,
		}
	}

	targetDate := d.targetDateFn()
	if dateStr != "" {
		parsed, err := time.ParseInLocation("2006-01-02", dateStr, time.Local)
		if err != nil {
			d.ClearExecuting()
			return map[string]interface{}{
				"accepted":    false,
				"started":     false,
				"reason":      "invalid_date",
				"message":     "日期格式无效，请使用 YYYY-MM-DD。",
				"status_code": http.StatusBadRequest,
			}
		}
		targetDate = parsed

		// Rebuild window guard (design D6): a date older than the retention
		// window has had its edges reclaimed, so rebuilding it would write an
		// empty-candidate report over a possibly good existing one. Same
		// predicate + wording as POST /api/daily-reports/generate.
		retentionDays := tagging.LoadTagEdgeRetentionDays(repository.Repo.DB())
		if daily_report.IsDateOutsideRebuildWindow(targetDate, time.Now(), retentionDays) {
			d.ClearExecuting()
			return map[string]interface{}{
				"accepted":    false,
				"started":     false,
				"reason":      "out_of_retention_window",
				"message":     daily_report.RebuildWindowRejectionMessage(retentionDays),
				"status_code": http.StatusBadRequest,
			}
		}
	}

	go func() {
		defer func() {
			d.ClearExecuting()
			if r := recover(); r != nil {
				logging.Errorf("PANIC in manual daily-report trigger: %v", r)
			}
		}()
		d.executeWithDate(targetDate)
	}()

	return map[string]interface{}{
		"accepted": true,
		"started":  true,
		"reason":   "manual_run_started",
		"message":  fmt.Sprintf("日报生成已经开始运行（目标日期: %s）。", targetDate.Format("2006-01-02")),
	}
}

func (d *DailyReportSchedulerWrapper) executeWithDate(targetDate time.Time) {
	job := DailyReportJob(targetDate)
	result, err := job(context.Background())
	if err != nil {
		logging.Errorf("Daily report job failed: %v", err)
	} else if result != nil {
		logging.Infof("Daily report: %s", result.Summary)
	}
}
