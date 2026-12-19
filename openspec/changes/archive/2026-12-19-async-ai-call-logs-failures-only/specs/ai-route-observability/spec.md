## MODIFIED Requirements

### Requirement: 降级统计与事件流查询 API

系统 SHALL 提供 `GET /api/ai/observability/degradations?window=24h|7d&capability=<可选过滤>`：返回窗口内统计（调用总数、降级次数、失败次数）与降级事件流列表。

`stats` 的口径为逻辑调用（与变更前按 `trace_id` 分组计数一致）：`calls`＝逻辑调用数、`failures`＝全链失败（没有任何成功尝试）的逻辑调用数、`degradations`＝非首次尝试即成功的逻辑调用数。`stats` SHALL 优先取「调用计数小时聚合」（`ai_call_stats_hourly`）在窗口内的小时桶求和——该计数与成功记录模式无关，调用总数不因少记成功行而失真；没有计数桶的小时（部署本变更之前的历史）SHALL 回退按 `ai_call_logs` 行按 `trace_id` 分组后的组数计。 回退时段的 `degradations` 按迁移事件数计（与变更前一致），有桶时段按 `degraded` 逻辑调用数计。

`events` SHALL 仍来自既有 `ai_call_logs`（只读，不改其 schema）：失败行与非首次尝试即成功（顺位迁移、结构化降级）的成功行在所有成功记录模式下都必记，因此结构化降级与顺位迁移两类事件流都不丢。观测窗口 SHALL 受 `ai_call_logs` 保留期约束（默认 7 天清理，7d 窗口按现存日志计算事件）。响应 SHALL 带 `success_mode`（当前成功记录模式），让面板能说明统计口径。

#### Scenario: 24h 窗口统计

- **WHEN** 调用 GET /api/ai/observability/degradations?window=24h
- **THEN** 返回 SHALL 含 { window, stats: { calls, degradations, failures }, events: [...], success_mode }，`stats` 来自窗口内小时计数求和，`events` 来自窗口内 ai_call_logs

#### Scenario: 关闭成功记录时调用数不失真

- **WHEN** 成功记录模式为 `off`，窗口内发生 1000 次逻辑调用（10 次全链失败、10 次降级后成功、980 次首次尝试即成功）
- **THEN** `stats.calls` SHALL 为 1000（而不是只剩约 30 行日志的 30），`stats.failures` SHALL 为 10，`stats.degradations` SHALL 为 10，事件流 SHALL 含这 10 次降级事件

#### Scenario: 结构化降级事件不丢

- **WHEN** 成功记录模式为 `off`，窗口内某调用 json_schema 档失败后 json_object 档成功
- **THEN** events SHALL 含该次 `type=structured` 事件，SHALL NOT 把它判成全链失败

#### Scenario: 部署前的历史小时回退按行数

- **WHEN** 窗口覆盖部署本变更之前、没有小时计数桶的时段
- **THEN** 该时段的 `stats` SHALL 按 `ai_call_logs` 现存行按 `trace_id` 分组计，不报错、不当作 0

#### Scenario: 按 capability 过滤事件流

- **WHEN** 调用同一 API 带 capability=topic_tagging
- **THEN** events SHALL 只含该能力的事件，stats SHALL 保持全窗口口径
