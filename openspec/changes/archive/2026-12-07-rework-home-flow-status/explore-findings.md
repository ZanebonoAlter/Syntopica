
## 首页「卡在X」判定链现状（deriveHomeMap.ts）
<!-- goal: none -->

现状判定链（要被本 change 重写的部分）：`stationAlerts()`（deriveHomeMap.ts 约 L125-L245）逐条判 topic_tagging_unreachable(③停摆) / analysis_paused(③④停摆) / embedding_unreachable(④停摆) / tag_failed(③关注, tag.failed>0) / tag_backlog(③关注, pending>200) / feed_errors(①关注, feeds.errors>0) / content_failed(②关注) / dock_idle(②关注) / no_report_today(⑧关注, latestReportDate!=null && hasReportToday===false，不看时刻) / feed_discovery_unreachable(⑨停摆)。`aggregateStageAlerts()`：阶段级 = 所属站最严重级，STAGE_STATIONS={1:[1,2],2:[3,4],3:[5,7],4:[8,10]}。`selectNextStep()`：第一个 level!=='normal' 的阶段拿「卡在X」文案与唯一主动作；全正常才给「全线就绪·读日报」。`alertedStationCount()` = 命中站数 = 顶栏 N。后果：feeds.errors>0 即阶段1常年异常 → 永远「卡在文章」并遮住下游；no_report_today 在 00:00–21:00 恒真；stageAlerts[3] 恒 normal（「卡在版块」是死分支）。高亮逻辑在 HomeForegroundDock.vue:64-71（highlighted = 第一个异常阶段）。

新模型（proposal 已拍板）：阶段三档 在流/关注/卡住；只有通断叫卡住并拿主动作；瑕疵降脚注不计数；日报按 next_run/scheduleDeadline/队列状态走日程态。

**引用**：front/app/features/home/composables/deriveHomeMap.ts:stationAlerts、front/app/features/home/composables/deriveHomeMap.ts:selectNextStep、front/app/features/home/composables/deriveHomeMap.ts:aggregateStageAlerts、front/app/features/home/components/HomeForegroundDock.vue

<!-- pinned 2026-12-06T14:24:46Z -->

## 首页面板数据口径：24h 冒充今日、源报错粘滞、failed 是终态、日报 poll 字段被裁、模型名已下发
<!-- goal: none -->

本 change 要用到的数据口径（已跟到后端）：
1. 「今日入库」实为近 24h 滚动总数（GET /api/feeds/ingest-stats?hours=24 → {hours,total,feeds[{feed_id,count}]}，无小时序列）；/articles/stats 只有 total/unread/favorite。
2. feeds 不走端点，来自 apiStore.feeds 的 summarizeFeeds()（useHomeMapData.ts:98-118），只数 refreshStatus==='error'；该标记粘滞（下次成功才清，无时长、无连续失败数）。
3. tagQueue.failed = tag_jobs status='failed' 行数（近 30 天终态，自动重试成功不减）；contentCompletion.failed = articles.summary_status='failed'（终态）→ 只能当「待办脚注」，不能当「等重试」。
4. 日报：poll.data.schedulers 里 daily_report 有 schedule_time / schedule_deadline / next_run(epoch) / is_executing / database_state(last_execution_time,last_error,success_rate) / last_run_summary(report_count,finished_at,trigger_source)；前端 DailyReportSchedulerRaw（normalizers/homeMap.ts:128-133）只留 isExecuting/status/scheduleTime/scheduleDeadline → 本 change 放开 next_run / last_run_summary / database_state.last_error 归一。后端流程（job_daily_report.go:261-306 waitForDailyReportWindow）：到点 → 等双队列清空 → 兜底时刻强制生成。
5. 引擎模型名已下发：aiHealthRoutes 每条 {routeName, capability, primaryModel, vendor, reachable}；capabilityState()（deriveHomeMap.ts:74-84）把「没配路由」与「全不可达」都判 unreachable，要拆成 未配置 / 连不上。
6. poll 节拍 idle 30s / 反馈 15s / 热 5s（usePollBundle.ts:25-34,111-145）；首页每次对账成功重拉 9 个轻量端点（useHomeMapData.ts:56-67,273-282）。
7. 2026-12-06 20:25 本机真实基线：ingest 302/24h、feeds 31（error 6）、tagQueue pending 0/completedToday 375/failed 4、embeddingQueue pending 0/completedToday 793/failed 1、topic_tagging → model\Qwen3.5-4B-UD-Q8_K_XL.gguf（vendor qwen）、embedding → qwen3-embedding、daily_report 21:00 / 兜底 23:30、overview 12 板（最高 attention 14；热点阈值 14.5、关注 2.3）。

**引用**：front/app/api/normalizers/homeMap.ts:HomeMapSnapshot、front/app/features/home/composables/useHomeMapData.ts、backend-go/internal/admin/handler/scheduler_handler.go、backend-go/internal/admin/scheduler/job_daily_report.go:waitForDailyReportWindow、backend-go/internal/reader/handler/feed_ingest_stats_handler.go、backend-go/internal/tagmanagement/handler/tag_queue_handler.go

<!-- pinned 2026-12-06T14:24:46Z -->

## poll schedulers[] 真实 JSON 形状（daily_report / auto_refresh）与 next_run 单位"
<!-- goal: G3 -->

2026-12-06 23:00 本机 GET /api/poll 实测（只读）：
- 顶层 `server_time` = RFC3339 带服务器时区偏移（`2026-12-06T23:00:26+08:00`）；`data.schedulers` 共 17 行，`name` 即注册键（`daily_report` / `auto_refresh` 已核对 runtime.go:246,283）。
- 每行 `next_run` 是 **数字 epoch 秒**（如 1796648400），不是 ISO 字符串——`SchedulerStatusResponse.NextRun int64`（scheduler_handler.go:60），前端 `types/scheduler.ts` 的 `next_run?: string | null` 是错的类型，归一层按 number|string 都收、0/null → null。
- `daily_report` 行：`status: idle|running|stopped`、`is_executing`、`schedule_time: 21:00`、`schedule_deadline: 23:30`、`database_state: {last_error: "", last_execution_time, success_rate, ...}`（BaseScheduler.GetTaskStatusDetails base.go:376-427）、`last_run_summary: {started_at, finished_at, report_count, trigger_source: scheduled, backfilled_count, ...}`。`last_error` 在每次执行开始时清空、失败才写（base.go:472-505）；`last_run_summary.report_count` 在 skip 运行（already_exists / cancelled）时缺失，不能当 0。
- `auto_refresh` 行：`last_run_summary: {started_at, scanned_feeds, due_feeds, triggered_feeds, trigger_source, reason}`；后端没有 enabled 标志，「已关闭」= `status: stopped`。
- 后端 NextDailyReportTime：未到墙钟 → 今日墙钟；墙钟到兜底之间 → now+复查周期（所以 next_run 在窗口内是「一分钟内」，不能拿它判「未到点」，未到点必须比 schedule_time 墙钟）；兜底后 → 明日墙钟（所以兜底后 next_run 是明天，也不能用它判 overdue）。
- usePollBundle 在同一 apply 里写 serverTime / schedulers / aiHealthRoutes / tag-queue-progress:last / embedding-queue-progress:ready（usePollBundle.ts:155-187），因此 pollReconciled=true 时 schedulers 列表一定已落地，「列表里没有 auto_refresh」可安全判为没在跑。

**引用**：backend-go/internal/admin/handler/scheduler_handler.go:SchedulerStatusResponse、backend-go/internal/platform/scheduler/base.go:GetTaskStatusDetails、backend-go/internal/admin/scheduler/job_daily_report.go:NextDailyReportTime、backend-go/internal/admin/scheduler/job_auto_refresh.go:AutoRefreshSummary、front/app/types/scheduler.ts:SchedulerStatus、front/app/composables/usePollBundle.ts

<!-- pinned 2026-12-06T15:07:59Z -->
