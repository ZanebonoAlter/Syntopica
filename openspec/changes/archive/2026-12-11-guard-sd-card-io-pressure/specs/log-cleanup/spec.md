## MODIFIED Requirements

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

## ADDED Requirements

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
