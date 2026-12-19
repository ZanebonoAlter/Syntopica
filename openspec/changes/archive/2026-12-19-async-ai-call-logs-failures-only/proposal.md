<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- diagrams: full(改了两张表的结构与持久化属性，写入路径从调用方同步等库变成缓冲加单 goroutine 刷批，还有停服排空与缓冲满丢弃两条分支，光看文字容易漏掉先后顺序) -->
<!-- intent: pinned -->

## Why

2026-12-18 打标积压清库时，`INSERT INTO ai_call_logs` 是全站第一慢 SQL（3 小时 951 条慢插入，单行 `UPDATE scheduler_tasks` 被拖到 5 秒）：`airouter/store.go:LogCall` 在每次 AI 调用的主路径上**同步**单行 `Create`，树莓派 SD 卡每次 = 1 次 fsync + 7 个索引更新；平时每天 1.3～1.5 万行里 92% 是成功调用、约 80% 是 embedding 调用，这些行没有任何业务逻辑读它们（只有两个管理查询接口读）。用户拍板：改成异步写、默认只记失败、表改 UNLOGGED。

## What Changes

- **ai_call_logs 落库改为异步批量**：`Store.LogCall` 只把行投进内存缓冲，后台单 goroutine 攒批（满 50 条或每 1 秒）一条多行 INSERT 落库；AI 调用不再等数据库。缓冲满时丢行并计数告警，绝不阻塞调用方；停服时有界排空。
- **默认只记失败与降级**：`success=false` 的行必记；一次逻辑调用只要不是首次尝试即成功（供应商顺位迁移后成功、或结构化输出降级后成功），其成功行也必记——因为观测面板靠它们识别「降级事件」，少了会把每次降级误判成「全链失败」。其余成功行按开关 `ai_call_log_success_mode` 处理——`off`（默认，不记）/ `sampled`（每 10 条记 1 条）/ `all`（全记，排查时用）。开关存 `ai_settings`，经既有 `GET/POST /api/ai/settings` 读写，不重启即生效。。**例外（用户 2026-12-19 拍板）**：operation 以 `data_enrichment.` 开头的数据增强调用始终全记——该域靠日志 prompt 做全链路重建（`flow/data-enrichment.md` #7），且调用量很小
- **BREAKING（规范层）**：`docs/reference/standard/backend/ai-logging.md` 的 MUST「每次调用完整记 prompt + response」改为「失败与非首次尝试即成功的必记，成功可配」；`docs/reference/flow/ai-summary.md`「业务约束与不变量」两条注入红线同步改写——#7「每次 AI 调用尝试无论成败都必须写 ai_call_logs 审计」收口为「失败尝试与非首次尝试即成功的成功行必写，首次即成功按开关」，#15「降级观测必须是对 ai_call_logs 的纯读聚合」扩为「对 ai_call_logs 与 ai_call_stats_hourly 的纯读聚合」（#10 补 UNLOGGED 崩溃语义、#14 补缓存命中行在 off 模式只计数不落行）；`flow/data-enrichment.md` #7 靠「数据增强调用始终全记」保持成立，只补一句细节。`off` 模式下按 session 回放只能看到失败与降级调用，session 汇总的 token 是下界——两个查询接口的响应带 `success_mode` 提示，避免误读。
- **新增小时计数表 `ai_call_stats_hourly`**（普通 logged 表）：每次**逻辑调用**（一次 Chat/Embed，含缓存命中）无论是否落行都按「小时 × capability × route × 起决定作用的 provider/model」累加调用数 / 全链失败数 / 降级后成功数 / 耗时和 / token 和 / 被开关拦下的成功数，行级丢弃数另计；由 Router 在逻辑调用结束时记一次，随批次一起 UPSERT。观测面板的「调用 / 降级 / 失败」统计改从计数表取（口径与原来按 trace 分组一致；部署前的小时回退按日志行分组），数字不因少记成功而失真。
- **`ai_call_logs` 改 UNLOGGED**（不写 WAL）并删掉没人用的死索引：迁移 `ALTER TABLE ai_call_logs SET UNLOGGED` + `DROP INDEX idx_ai_call_logs_success`（全仓没有按 `success` 过滤的查询；模型同步去掉该索引声明，免得 AutoMigrate 建回来）。代价：Postgres 崩溃恢复后该表被清空（计数表不受影响）。
- 设置页「AI 健康状态」tab 的降级观测块下方新增「调用日志记录」小节：一个下拉选开关 + 一行说明，改选即保存。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ai-logging`：「AICallLog 完整记录字段」的成功场景按模式收口（失败场景不变）；「现有 AI 调用补齐 Operation 与 SessionID」「AI 调用日志查询 API」「embedding 调用 token 用量记录」三条里依赖「成功行必在」的场景按模式收口并带 `success_mode`；新增「日志落行规则」「日志异步写入与回放口径」「ai_call_logs 表的持久化与写入代价」「成功调用记录模式开关」「调用计数小时聚合」五条要求。
- `ai-route-observability`：「降级统计与事件流查询 API」的 `stats` 数据源改为小时计数表（逻辑调用口径，与原按 trace 分组一致；部署前小时回退日志行分组），事件流仍来自 `ai_call_logs`（失败行与非首次尝试即成功的成功行在所有模式下必记，两类事件都不丢）。

## Impact

- 后端：`backend-go/internal/platform/airouter/`（`store.go` 的 `LogCall`、新增后台写入器与计数器；`router.go` 9 处日志调用点只多传一个不入库的「必记」标记，Chat/Embed 入口各加一处逻辑调用计数）、`internal/platform/aisettings/`（新开关的读写）、`internal/admin/handler/ai_handler.go`（settings 请求/响应加字段）、`internal/admin/handler/ai_call_log_handler.go` 与 `session_handler.go`（响应加 `success_mode`）、`internal/platform/airouter/observability.go`（统计改读计数表）、`internal/app/runtime.go`（停服排空钩子）、`internal/models/ai_models.go`（新表模型、去掉死索引声明）、`internal/platform/database/`（迁移 `20261219_0001`，`RunOutsideTx`）。
- 前端：`front/app/api/aiAdmin.ts`（settings 类型加字段）、`front/app/features/settings/components/SettingsSectionAiHealth.vue`（新小节 + 下拉）。
- 规范与文档：`docs/reference/standard/backend/ai-logging.md`（MUST 降级为可配）、`docs/reference/flow/ai-summary.md`「业务约束与不变量」#7 / #10 / #14 / #15（注入红线改写）、`docs/reference/database/SCHEMA_CHANGELOG.md`（台账行）+ 表文档、AI settings / call-logs / sessions / observability API 文档。
- 数据：`ai_call_logs` 持久化属性变更（不可逆语义：崩溃后清空）；新表 `ai_call_stats_hourly`。旧应用连新库照常同步写 UNLOGGED 表、无兼容问题；新应用连未迁移的库时计数 UPSERT 报错只告警不阻断。
