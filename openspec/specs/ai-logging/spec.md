<!-- domain: ai-summary -->

# ai-logging Specification

## Purpose
TBD - created by archiving change ai-call-logging-schema. Update Purpose after archive.

## Requirements

### Requirement: AICallLog 完整记录字段

`ai_call_logs` 表 SHALL 包含以下字段以满足 [`ai-logging.md`](../../../../../docs/reference/standard/backend/ai-logging.md) R2：`id`、`created_at`、`operation`（业务操作名）、`capability`、`route_name`、`provider_name`、`model`、`success`、`is_fallback`、`latency_ms`、`error_code`、`error_message`、`prompt`（完整 messages 文本）、`response_snippet`、`token_usage`（prompt/completion/total 的 jsonb）、`trace_id`、`session_id`（编排分组键）、`request_meta`。

`operation` SHALL NOT NULL。`prompt`、`token_usage`、`session_id` SHALL nullable（兼容历史数据与非编排的单次调用）。表 SHALL 在 `(session_id)` 上建索引、在 `(operation, created_at)` 上建复合索引。

建表与加列 SHALL 通过显式迁移完成（开发执行规范 §10），不依赖 gorm AutoMigrate。

哪些调用会落行、怎么写、表的持久化属性见「日志落行规则」「日志异步写入与回放口径」「ai_call_logs 表的持久化与写入代价」要求；本要求只约束落库行的字段内容。

chat 调用成功且 provider 响应携带 `usage` 块时，系统 SHALL 按 OpenAI 兼容接口标准键（`prompt_tokens`、`completion_tokens`、`total_tokens`）解析用量，并将 `ai_call_logs.token_usage` 落库为 `{"prompt":N,"completion":N,"total":N}` 的 jsonb。基础三键形状 SHALL 保持不变（消费方如 session 聚合按此形状读取）；当 usage 块携带思考用量细分（如 `completion_tokens_details.reasoning_tokens`）时，系统 SHALL 附加 `reasoning` 可选键落库，SHALL NOT 因此改变基础三键。provider 响应不携带 `usage` 块（无论成功或失败）时，`token_usage` SHALL 为 NULL，SHALL NOT 落库全零值。

**调用失败但 provider 响应携带 `usage` 块时**（如 HTTP 200 但 content 为空被归一化为 `empty_response`、结构化解析失败 `parse_error`），失败行 SHALL 落库该 `token_usage`——provider 侧已实际消耗的 token（含被思考烧掉的 reasoning token）不得因调用失败而从账目中消失；网络错误、HTTP 4xx/5xx 等无响应体的失败 SHALL 保持 NULL。

失败行的归因信息：当 provider 响应携带 `finish_reason`（如 `length`、`stop`）时，失败行 SHALL 将其记入 `response_snippet`（前缀标注），使"预算耗尽型空响应"（finish_reason=length）与"服务端真空响应"可区分；无响应体的失败 SHALL 不携带该前缀。

#### Scenario: 完整 prompt 落库

- **WHEN** 成功记录模式为 `all`，airouter 执行一次 `Chat` 调用成功
- **THEN** 写入的 `ai_call_logs.prompt` SHALL 包含本次 system+user messages 的完整文本（超 20000 runes 时截断并标注 `[truncated]`），不得为空字符串或摘要

#### Scenario: token 用量记录

- **WHEN** 成功记录模式为 `all`，chat 调用成功且 provider 响应包含 `usage` 块（键为 `prompt_tokens`/`completion_tokens`/`total_tokens`）
- **THEN** `ai_call_logs.token_usage` SHALL 为 `{"prompt":N,"completion":N,"total":N}` 且 `total` 大于 0，与响应 `usage` 块数值一致

#### Scenario: 失败但响应携带 usage 块落库

- **WHEN** chat 调用返回 HTTP 200 且响应包含 `usage` 块（`completion_tokens` = `reasoning_tokens` > 0），但 content 为空被归一化为 `empty_response` 失败
- **THEN** 失败行 `ai_call_logs.token_usage` SHALL 落库该用量（含 `reasoning` 可选键），`success=false`，账目可据此核算空思考烧掉的 token

#### Scenario: 失败行携带 finish_reason

- **WHEN** chat 调用返回 HTTP 200、`choices[0].finish_reason="length"` 且 content 为空
- **THEN** 失败行的 `response_snippet` SHALL 含 `finish_reason=length` 标注

#### Scenario: 无 usage 块不落全零

- **WHEN** chat 调用成功但 provider 响应不包含 `usage` 块，或调用因网络错误/HTTP 4xx/5xx 失败（无响应体 usage）
- **THEN** 落库行的 `token_usage` SHALL 为 NULL，SHALL NOT 写入 `{"prompt":0,"completion":0,"total":0}`

#### Scenario: 历史行回填

- **WHEN** 迁移执行后，历史已存在的 `ai_call_logs` 行
- **THEN** 其 `operation` SHALL 为 `unknown`（回填），`prompt`/`token_usage`/`session_id` SHALL 为 NULL，不报错

#### Scenario: operation 列约束

- **WHEN** 尝试插入 `operation=NULL` 或空字符串
- **THEN** 系统 SHALL 因 NOT NULL 约束拒绝（回填完成后）

### Requirement: airouter 强制 Operation 传参

`Router.Chat` / `Router.Embed` 的入参 SHALL 包含 `Operation` 字段。`Operation` 为空时，`Router.Chat` SHALL 返回错误、不执行调用、不入库日志。这是把"必记 operation"从开发者自觉提升为强制约束。

`SessionID` 字段 SHALL 可选（非编排的单次调用允许为空）；编排类调用（日报管线、agent loop）的多次调用 SHALL 共享同一个 SessionID。

#### Scenario: 漏填 Operation 被拒

- **WHEN** 调用 `Router.Chat` 时 `req.Operation` 为空
- **THEN** SHALL 返回 error，不发起 provider 调用，不写 AICallLog

#### Scenario: 编排 session 串联

- **WHEN** 一次日报生成（含 cluster_tags/highlights/threads/merge/embedding 多次调用）
- **THEN** 这些调用写入的 `ai_call_logs.session_id` SHALL 全部相同（由编排入口生成并通过 context 传递）

### Requirement: 现有 AI 调用补齐 Operation 与 SessionID

日报管线与 topic_watch 的所有 airouter 调用 SHALL 传语义化的 `Operation` 值：`daily_report.cluster_tags`、`daily_report.highlights`、`daily_report.threads`、`daily_report.merge_arbitration`、`section.embedding`、`topic_watch.evaluate`。

日报编排入口 SHALL 生成统一 SessionID（格式 `daily_report_{board_id}_{uuid8}`；用 board_id 因 report.ID 在 SaveReport 后才填充，而 SessionID 须在 LLM 调用前注入）并通过 context 传给当期所有调用。

#### Scenario: 日报调用可按编排重建

- **WHEN** 成功记录模式为 `all`，查询 `GET /api/ai/call-logs?session_id=daily_report_42_<uuid>`
- **THEN** SHALL 返回该日报生成期间的全部 LLM 调用（cluster_tags + highlights + threads + merge + embedding），按 created_at 正序

#### Scenario: 关闭成功记录时日报回放只剩失败与降级

- **WHEN** 成功记录模式为 `off`，查询同一日报 `session_id`
- **THEN** SHALL 返回该 session 已落库的行（失败行与降级行必在、普通成功行缺失），按 created_at 正序，响应 `success_mode` 为 `off`

### Requirement: AI 调用日志查询 API

系统 SHALL 暴露 `GET /api/ai/call-logs`，支持查询参数 `operation`、`session_id`、`capability`、`from`、`to`、`limit`（默认 50，上限 200）、`offset`。响应 SHALL 为 `gin.H{"success":true,"data":[...],"success_mode":"off|sampled|all"}`，每条记录包含 id/operation/session_id/capability/provider_name/model/success/latency_ms/token_usage/prompt（截断预览）/response_snippet/created_at。`success_mode` SHALL 反映当前的「成功调用记录模式开关」，提示 `data` 里的成功行是否完整。

#### Scenario: 按 session 回放编排

- **WHEN** `GET /api/ai/call-logs?session_id=<某编排id>`
- **THEN** SHALL 返回该 session 下已落库的全部调用，按 created_at 正序，用于回放一次编排的全过程

#### Scenario: 分页上限

- **WHEN** `GET /api/ai/call-logs?limit=500`
- **THEN** SHALL 被截断为 200 条（上限），不报错

#### Scenario: 响应标明成功记录模式

- **WHEN** 成功记录模式为 `off`，查询 `GET /api/ai/call-logs`
- **THEN** 响应 SHALL 带 `"success_mode":"off"`，`data` 中 SHALL 只有失败行与降级行

### Requirement: embedding 调用 token 用量记录

airouter 的 embedding 调用（`Router.Embed`）SHALL 与 chat 调用同等记录 token 用量：provider 响应携带 `usage` 块且调用成功时，落库的 `ai_call_logs.token_usage` SHALL 为 `{"prompt":N,"completion":N,"total":N}` 的 jsonb（按 OpenAI 兼容标准键解析）；响应无 `usage` 块或调用失败时 SHALL 为 NULL。命中本地 embedding 缓存（`ai_embedding_cache`）直接返回、未发起 provider 调用时不产生用量，落库行的 `token_usage` SHALL 为 NULL。embedding 成功行与其他成功行一样受「成功调用记录模式开关」约束；无论是否落行，用量 SHALL 计入「调用计数小时聚合」。

#### Scenario: embedding 成功调用记录用量

- **WHEN** 成功记录模式为 `all`，`Router.Embed` 调用 provider 成功且响应包含 `usage` 块
- **THEN** 写入的 `ai_call_logs.token_usage` SHALL 为非零的 `{"prompt":N,"completion":N,"total":N}`，与响应 `usage` 块数值一致

#### Scenario: embedding 缓存命中不记用量

- **WHEN** 成功记录模式为 `all`，embedding 请求命中本地缓存（未发起 provider 调用）
- **THEN** 对应 `ai_call_logs` 行的 `token_usage` SHALL 为 NULL

#### Scenario: session 聚合涵盖 embedding 用量

- **WHEN** 成功记录模式为 `all`，按同一 `session_id` 聚合（如 `GET /api/ai/sessions/:session_id`）
- **THEN** `summary.total_tokens` SHALL 同时累加该 session 下 chat 与 embedding 调用的用量

#### Scenario: 关闭成功记录时 session 用量为下界

- **WHEN** 成功记录模式为 `off`，按同一 `session_id` 聚合
- **THEN** `summary.total_tokens` SHALL 只累加已落库的行，响应 SHALL 带 `success_mode:"off"` 标明该值是下界

### Requirement: 日志落行规则

并非每次调用都落一行。`success=false` 的失败行 SHALL **无条件落库**；一次逻辑调用（同一 `trace_id`）只要不是首次尝试即成功——供应商顺位迁移后成功（`is_fallback=true`）或结构化输出降级（如 json_schema→json_object）后成功——其成功行 SHALL 同样**无条件落库**；operation 以 `data_enrichment.` 开头的数据增强调用（版块调查 / 综述 / 评审 / 关系侦察 / 信号研究等）其成功行也 SHALL **无条件落库**——这类结果的全链路重建依赖日志里的 prompt，且不因「必记」而计入 `degraded`（真发生降级时照常计）；其余成功行（首次尝试即成功的 chat 调用、命中 embedding 缓存或直接成功的 embedding 调用）SHALL 按「成功调用记录模式开关」处理，且仍 SHALL 计入「调用计数小时聚合」。以上规则在所有模式下相同。

#### Scenario: 关闭成功记录时普通成功行不落库

- **WHEN** 成功记录模式为 `off`，一次未发生降级的 `Chat` 调用成功
- **THEN** `ai_call_logs` SHALL NOT 出现该次调用的行，且小时计数的 `unlogged` 列 SHALL 加 1

#### Scenario: 失败行无条件落库

- **WHEN** 成功记录模式为 `off`，一次 `Chat` 调用失败（如 provider 超时）
- **THEN** `ai_call_logs` SHALL 出现该次调用 `success=false` 的行，带 `error_code` 与完整 `prompt`

#### Scenario: 降级后成功无条件落库

- **WHEN** 成功记录模式为 `off`，某能力主模型失败、顺位迁移到第二模型并成功
- **THEN** `ai_call_logs` SHALL 同时出现失败行与 `is_fallback=true, success=true` 的降级成功行

#### Scenario: 结构化降级后成功也落库

- **WHEN** 成功记录模式为 `off`，某调用在同一供应商上 json_schema 档失败、降到 json_object 档后成功
- **THEN** `ai_call_logs` SHALL 同时出现 json_schema 档的失败行与 `success=true`、`request_meta` 标明 `structured_stage=json_object` 的成功行（不会被当成全链失败）

#### Scenario: 数据增强调用不受开关影响

- **WHEN** 成功记录模式为 `off`，一次 operation 为 `data_enrichment.board_synthesize` 的调用首次尝试即成功
- **THEN** `ai_call_logs` SHALL 出现该次调用的成功行（含完整 `prompt` 与 `response_snippet`），小时计数的 `unlogged` SHALL NOT 增加、`degraded` SHALL NOT 增加

### Requirement: 日志异步写入与回放口径

日志行 SHALL 异步批量落库：调用方 SHALL NOT 等待数据库写入完成；行 SHALL 在正常负载下于调用结束后 5 秒内可见；刷批 SHALL 带显式超时，SHALL NOT 无限等待数据库；进程正常停止时缓冲区 SHALL 在有界时间内排空落库。缓冲区满或刷批失败时系统 SHALL 丢弃受影响的行并计数，SHALL NOT 阻塞调用方，SHALL 记录含丢弃数量的 WARN。

按 session 回放的完整性受开关约束：`off` / `sampled` 模式下 SHALL 只返回已落库的行并带 `success_mode` 标明，不得让调用方误以为是完整过程；全部调用都首次即成功的 session 在 `off` 模式下 SHALL 返回空态（成功响应 + 空数组 + `success_mode`），SHALL NOT 报错。

#### Scenario: 异步落库不阻塞调用方

- **WHEN** 任意一次 AI 调用完成并提交日志行
- **THEN** 调用方 SHALL 在日志行写库之前返回；该行 SHALL 在 5 秒内可见于 `ai_call_logs`（成功记录模式允许落行的前提下）

#### Scenario: 缓冲区满不阻塞调用方

- **WHEN** 日志缓冲区已满又有新的日志行提交
- **THEN** 调用方 SHALL NOT 被阻塞，该行被丢弃，小时计数的 `dropped` 列加 1，日志出现一条含丢弃数量的 WARN

#### Scenario: 关闭成功记录时回放只剩失败与降级

- **WHEN** 成功记录模式为 `off`，按 `session_id` 查询日志
- **THEN** SHALL 返回该 session 已落库的行（失败行与降级行必在、普通成功行缺失），响应 `success_mode` 为 `off`

#### Scenario: 关闭成功记录时全成功 session 为空态

- **WHEN** 成功记录模式为 `off`，查询一个所有调用都首次即成功的 `GET /api/ai/sessions/:session_id`
- **THEN** SHALL 返回 `success=true`、空数组与 `success_mode:"off"`，SHALL NOT 返回 404 或 500

### Requirement: ai_call_logs 表的持久化与写入代价

`ai_call_logs` SHALL 为 UNLOGGED 表（不写 WAL），持久化属性 SHALL 通过版本迁移设置。Postgres 崩溃恢复后该表 SHALL 被视为空，系统 SHALL 正常启动，不报错、不阻断任何 AI 调用；「调用计数小时聚合」SHALL 为普通 logged 表，不受此影响。

没有任何查询使用的索引 `idx_ai_call_logs_success` SHALL 删除（模型不再声明该索引，避免 AutoMigrate 重建），减少每次写入的索引维护；其余索引保持不变。

#### Scenario: 崩溃恢复后日志表为空但不影响运行

- **WHEN** Postgres 在非正常退出后恢复启动，`ai_call_logs` 作为 UNLOGGED 表被清空
- **THEN** 系统 SHALL 正常启动并继续记录新的调用，`ai_call_stats_hourly` 的既有计数 SHALL 保持不变

#### Scenario: 迁移后持久化属性为 unlogged

- **WHEN** 迁移 `20261219_0001` 执行完成
- **THEN** `pg_class.relname='ai_call_logs'` 的 `relpersistence` SHALL 为 `u`，原有行与索引保持可用

#### Scenario: 死索引删除后不被重建

- **WHEN** 迁移执行完成且应用重启（AutoMigrate 再跑一遍）
- **THEN** `pg_indexes` 中 SHALL NOT 存在 `idx_ai_call_logs_success`，其余 6 个索引仍在

### Requirement: 成功调用记录模式开关

系统 SHALL 在 `ai_settings` 提供 `ai_call_log_success_mode`，取值 `off`（默认，仅失败行与降级行落库）/ `sampled`（其余成功行每 10 条落 1 条，按进程内顺序计数取模）/ `all`（全部落库）。键缺失或值非法时 SHALL 按 `off` 处理。

该开关 SHALL 经既有 `GET /api/ai/settings`（响应字段 `ai_call_log_success_mode`）与 `POST /api/ai/settings`（同名字段）读写；POST 带非法取值 SHALL 返回 400 且不改变现值。开关变更 SHALL 在 30 秒内生效，无需重启进程。

#### Scenario: 默认只记失败

- **WHEN** `ai_settings` 中没有 `ai_call_log_success_mode`
- **THEN** 系统按 `off` 运行：失败行与降级行落库，其余成功行不落库

#### Scenario: 抽样模式每十条一条

- **WHEN** 模式为 `sampled`，连续 100 次未降级的成功调用
- **THEN** 约 10 条落库（每 10 条取 1 条），其余 90 条只进小时计数

#### Scenario: 非法取值被拒

- **WHEN** `POST /api/ai/settings` 带 `ai_call_log_success_mode="sometimes"`
- **THEN** SHALL 返回 400，现值不变

#### Scenario: 改开关不重启生效

- **WHEN** `POST /api/ai/settings` 把模式从 `off` 改为 `all`
- **THEN** 30 秒内新产生的成功行开始落库，无需重启

### Requirement: 调用计数小时聚合

系统 SHALL 维护 `ai_call_stats_hourly`（普通 logged 表），按 `bucket_start`（整点）× `capability` × `route_name` × `provider_name` × `model`（取该次逻辑调用里起决定作用的尝试：成功＝应答的那次，全链失败＝最后尝试的那次）聚合，口径为逻辑调用（一次 `Router.Chat` / `Router.Embed`，含命中 embedding 缓存者）：`calls`、`failures`（全链失败）、`degraded`（非首次尝试即成功）、`latency_sum_ms`、`prompt_tokens` / `completion_tokens`（各次尝试 usage 之和）、`unlogged`（成功行被开关拦下的逻辑调用数）、`dropped`（被丢弃的行数）。每次逻辑调用 SHALL 恰好计入一次，与模式无关；服务层在 Chat 返回后补写的本地失败审计行（`LogLocalFailure`）SHALL NOT 再次计数；在信号量排队等待期间被取消、未产生任何日志行的调用 SHALL NOT 计入；其余未发起 provider 尝试即失败的调用（operation 为空、路由缺失等）SHALL 计入 `calls` 与 `failures`，桶键 `provider_name` / `model` 为空串；计数随日志批次 UPSERT 落库，崩溃恢复后既有计数 SHALL 不丢失。

#### Scenario: 关闭成功记录时计数仍准确

- **WHEN** 模式为 `off`，一小时内发生 100 次逻辑调用，其中 3 次全链失败、2 次降级后成功、95 次首次尝试即成功
- **THEN** 对应小时桶 `calls=100`、`failures=3`、`degraded=2`、`unlogged=95`

#### Scenario: token 汇总与 usage 一致

- **WHEN** 某小时内的逻辑调用里有的尝试携带 usage 块、有的没有
- **THEN** 小时桶的 `prompt_tokens` / `completion_tokens` SHALL 等于这些逻辑调用各次尝试 usage 之和，不因成功行未落库而少算

#### Scenario: 崩溃恢复后计数仍在

- **WHEN** Postgres 非正常退出后恢复
- **THEN** `ai_call_stats_hourly` 的既有行 SHALL 完整保留（与被清空的 `ai_call_logs` 不同）
