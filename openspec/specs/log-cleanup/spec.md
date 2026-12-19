<!-- domain: db, scheduler -->

## Purpose

统一管理数据库日志表的保留与清理，通过 scheduler 系统定时删除过期数据，替代散落在各模块内的手动清理逻辑。

## Requirements

### Requirement: Scheduled log table cleanup
The system SHALL run a `LogCleanupScheduler` that executes every 24 hours and deletes expired rows from `ai_call_logs` (fixed 7-day window) followed by `otel_spans` (configurable, default 3 days — see `otel-business-tracing`).

两表的保留期**必须分开说**：`ai_call_logs` 固定 7 天（AI 审计红线 10），**不跟随** `otel_spans` 的可配值；可配保留期只作用于 `otel_spans`。

删除 MUST 分批执行：单批行数上限 5000 行，每批独立提交，批间等待 2 秒，单次作业总时长有上限。

理由：单条无分批的 `DELETE` 作用于 647MB / 66.8 万行的 `otel_spans` 表时，本身就是一次巨型写事务；而 2026-12-10 事故的机制正是「大量脏页 → checkpoint fsync 次数激增 → 每次 fsync 约 970ms」。

#### Scenario: Cron cleanup removes expired rows from both tables
- **WHEN** the scheduler ticker fires (every 24h)
- **THEN** the system deletes rows from `ai_call_logs` older than **7 days** (fixed), followed by rows from `otel_spans` older than the **configured** retention (default 3 days)

#### Scenario: Startup delay before first cleanup
- **WHEN** the scheduler starts
- **THEN** the first execution SHALL occur after a 5-minute delay, not immediately

#### Scenario: No rows to clean
- **WHEN** the cleanup runs and no rows are expired
- **THEN** the scheduler logs "no rows to clean" and reports zero rows affected

#### Scenario: 大表删除按批进行
- **WHEN** 待删除行数超过 5000 行
- **THEN** 删除 MUST 分成多批执行，每批不超过 5000 行
- **AND** 每批 MUST 独立提交（不得攒成一个大事务）

#### Scenario: 队列表的既有保留期不受影响
- **WHEN** 本 change 引入分批删除与可配保留期
- **THEN** 队列表（`embedding_queues` / `tag_jobs` / `firecrawl_jobs` / `translation_jobs`）的保留窗口 MUST 保持既有语义（completed 24h、failed 30d）
- **AND** MUST NOT 因共享清理函数而改变这些窗口

### Requirement: Manual trigger support
The `LogCleanupScheduler` SHALL support manual triggering via the scheduler API (`POST /api/schedulers/log_cleanup/trigger`).

#### Scenario: Manual trigger from API
- **WHEN** a POST request is sent to `/api/schedulers/log_cleanup/trigger`
- **THEN** the cleanup executes immediately and returns the number of rows deleted per table

#### Scenario: Manual trigger while already running
- **WHEN** a manual trigger is requested while a cleanup cycle is executing
- **THEN** the request returns 409 with `accepted: false` and reason `already_running`

### Requirement: ai_call_logs created_at index
The `ai_call_logs` table SHALL have a btree index on the `created_at` column to support efficient range deletes.

#### Scenario: Index exists for cleanup query
- **WHEN** the cleanup DELETE executes on `ai_call_logs`
- **THEN** the query uses the `created_at` index (no sequential scan)

### Requirement: Scheduler status observable via API
The `LogCleanupScheduler` SHALL report its status through `GetStatus()` following the existing scheduler interface, including: status, check_interval, is_executing, last execution time, rows cleaned per table, and any errors.

#### Scenario: Status response includes cleanup metrics
- **WHEN** `GET /api/schedulers/log_cleanup` is called
- **THEN** the response includes `last_ai_call_logs_deleted` and `last_otel_spans_deleted` counts

### Requirement: embedding_queues completed 保留策略

既有 scheduled log cleanup 作业 SHALL 同时清理 `embedding_queues` 中 status='completed' 且创建时间早于保留期（默认 **1 天**）的行，防止 completed 历史行无限累积。清理查询 MUST 有 created_at（或等价时间列）索引支撑。

#### Scenario: 定时清理移除过期 completed 行
- **WHEN** scheduled cleanup 运行且存在 status='completed'、创建时间早于 1 天的行
- **THEN** 这些行被删除，1 天内的 completed 行保留

#### Scenario: 无过期行时正常空跑
- **WHEN** scheduled cleanup 运行且无过期行
- **THEN** 作业正常完成，不报错

### Requirement: 队列表 completed/failed 行保留清理
既有 scheduled log cleanup 作业 SHALL 同时清理 `tag_jobs` 与 `firecrawl_jobs`：status='completed' 且创建时间早于 1 天的行（每日重置语义）、status='failed' 且创建时间早于 30 天的行（保留近期失败供面板重试）。清理查询 MUST 有 created_at 索引支撑。

#### Scenario: 定时清理移除过期 completed 行
- **WHEN** scheduled cleanup 运行且 tag_jobs/firecrawl_jobs 存在 status='completed'、创建时间早于 1 天的行
- **THEN** 这些行被删除，今日 completed 行保留

#### Scenario: failed 行保留 30 天
- **WHEN** scheduled cleanup 运行且存在 failed 行创建时间在 30 天内
- **THEN** 这些行保留，TagQueuePanel 重试入口可用

#### Scenario: 存量堆积一次性自动淘汰
- **WHEN** 清理任务上线后首次运行（存量约 1.9w tag_jobs / 7.2w embedding / 2.6k firecrawl completed 行）
- **THEN** 过期行全部删除，无需手工 SQL

#### Scenario: 无过期行时正常空跑
- **WHEN** scheduled cleanup 运行且无过期行
- **THEN** 作业正常完成，不报错

### Requirement: 批间让行受 IO 压力约束
清理作业在批与批之间 MUST 让出 IO：每批删除完成后 MUST 等待约 2 秒再执行下一批。

单次作业的总时长 MUST 有上限，不得因让行导致作业跨天悬挂。

#### Scenario: 批次之间有等待
- **WHEN** 清理作业需要执行多批删除
- **THEN** 相邻两批之间 MUST 存在约 2 秒的可观测等待间隔

#### Scenario: 单批即完成时无需等待
- **WHEN** 待删除行数在单批上限（5000 行）之内
- **THEN** 作业 MUST 一次性完成，不额外等待

#### Scenario: 总时长有上限
- **WHEN** 清理作业因批次过多而接近总时长上限
- **THEN** 作业 MUST 停止并记录剩余未清理量，留待下次执行
