# AI 调用记录规范（AI Call Logging）

<!--
doc-impact-applies: backend-go/internal/platform/airouter/, backend-go/internal/dataenrichment/ | section=Requirements
-->

> **权威源**：本文件是后端所有 AI/LLM 调用"必须记录什么、怎么记录"的唯一权威。
> 实现层在 `backend-go/internal/platform/airouter`（`Router.Chat` / `Router.Embed` → `AICallLog`）。

## 为什么必须有这条规范

每个新增 AI 功能（日报、摘要、标签聚类、未来的 agent 编排）都会产生 LLM 调用。
**若调用不被完整、统一地记录，调试时既看不见 prompt 也看不见响应**——出问题（幻觉、死循环、查错数据、token 超支）只能靠猜。
本规范把"AI 调用必须记什么"从"开发者自觉"提升为**硬约束**，让每一次 AI 调用都可观测、可回放、可审计。

> **2026-12-19 起（async-ai-call-logs-failures-only）**：落库从「每次尝试都写、同步写」收口为「**失败与非首次尝试即成功的行必记，其余成功行按开关** `ai_call_log_success_mode`」，且改为**异步批量写入**；`ai_call_logs` 表为 UNLOGGED（崩溃恢复后清空）。日志不再逐条对齐调用量，但每次逻辑调用仍计入小时计数表 `ai_call_stats_hourly`（观测统计口径不受影响）。

## Requirements

### Requirement: 所有 AI 调用必须经 airouter

**级别**: MUST

业务代码 SHALL 通过 `airouter.Router.Chat` / `Router.Embed` 调用 LLM。airouter 是唯一入口：负责按 capability 路由、provider failover、限流、写 `AICallLog`。绕过 airouter = 绕过日志 = 不可观测，等同于不合规。

> 现状：日报管线（`ClusterTags`/`GenerateHighlights`/`GenerateClusterThreads`/`llmArbitrateMerges`/section embedding）已全部走 airouter，无绕过。新增功能沿用此路径。

#### Scenario: 新增 LLM 调用

- **WHEN** 业务代码需要调用 LLM（chat / embedding）
- **THEN** 走 `airouter.Router.Chat(req)` / `Router.Embed(req)`
- **AND NOT** 绕过 airouter 直接 `http.Post("/chat/completions")` 或 `/embeddings`

### Requirement: 必记调用完整记录字段（成功行按开关）

**级别**: MUST

落行规则（所有模式下相同）：`success=false` 的失败行与「非首次尝试即成功」的成功行（供应商顺位迁移后成功 `is_fallback=true`，或同供应商结构化降级如 json_schema→json_object 后成功——这类行 `is_fallback=false`，靠 `request_meta.structured_stage` 区分）SHALL 无条件落库；**数据增强域调用（`operation` 以 `data_enrichment.` 开头）也始终全记**——成功行同样无条件落库、不受开关影响（该域切片的输入输出要能靠 `ai_call_logs` 全链路重建，且调用次数少）；判断由写入器 `Submit` 按 operation 前缀做，不走行的 `MustLog` 标记（`MustLog` 承担「非首次尝试即成功」的降级计数语义，混用会把每次数据增强调用都算成降级），因此它们不计入观测统计的降级数。其余成功行 SHALL 按 `ai_settings.ai_call_log_success_mode`（`off` 缺省 / `sampled` 每 10 条取 1 / `all` 全落）决定是否落行，并与其它逻辑调用一样计入小时计数表 `ai_call_stats_hourly`。落库行的 `AICallLog` SHALL 至少包含下表字段；`messages`（prompt）与 `response` SHALL **完整记录**（超长按「截断与脱敏策略」处理），不得只存摘要。

| 字段 | 必填 | 说明 |
| ------ | ------ | ------ |
| `operation` | ✅ | 业务操作名（如 `daily_report.cluster_tags`、`daily_report.highlights`、`agent.tool_use`）。**必须语义化、可分组查询**，不能只填 capability |
| `capability` | ✅ | airouter capability 常量（`digest_polish`/`embedding`/未来的 `agent_tool_use` 等） |
| `provider_name` / `model` | ✅ | 实际调用的供应商 + 模型名 |
| `messages`（prompt） | ✅ | **完整 system+user prompt**，不再是只存 Metadata 摘要 |
| `response` | ✅ | 完整响应文本（超长可按「截断与脱敏策略」处理） |
| `token_usage` | ✅ | 存储 `{"prompt":N,"completion":N,"total":N}` jsonb（基础三键形状不变；携带思考细分时附加 `reasoning` 可选键）；解析接受 OpenAI 兼容标准键（`prompt_tokens`/`completion_tokens`/`total_tokens` + `completion_tokens_details.reasoning_tokens`）与历史键。失败但 HTTP 200 响应携带 usage 块时（empty_response/parse_error）SHALL 落库该用量、失败行 `response_snippet` 带 `finish_reason=` 前缀归因；无响应体失败（网络/HTTP 4xx-5xx）或响应无 usage 块时为 NULL，不落全零（fix-deepseek-thinking-empty-response） |
| `latency_ms` | ✅ | 单次调用耗时 |
| `success` / `error` | ✅ | 成功标志 + 失败时的错误码与信息 |
| `session_id` | ⚠️见下一 Requirement | 一次编排内多次调用的分组键 |

#### Scenario: 写 AICallLog

- **WHEN** 一次 AI 调用经 airouter 执行且该行需要落库（失败行、非首次尝试即成功的成功行，或成功记录模式允许落行的成功行）
- **THEN** `AICallLog` 写入上表全部 ✅ 字段（`messages` / `response` 完整）
- **AND NOT** 只存 capability + 响应摘要、不存 prompt（这是历史最大缺口）
- **AND NOT** `operation` 留空或填无意义值（如 `"chat"`）

#### Scenario: 默认 off 模式下普通成功行不落库

- **WHEN** 成功记录模式为 `off`（缺省），一次未发生降级的成功调用
- **THEN** `ai_call_logs` 不出现该次调用的行，但 `ai_call_stats_hourly` 的 `calls` 加 1、`unlogged` 加 1

#### Scenario: 失败行与降级行无条件落库

- **WHEN** 成功记录模式为 `off`，一次调用失败，或供应商顺位迁移 / 结构化降级后成功
- **THEN** 对应行 SHALL 落库（失败行 `success=false`；降级成功行 `success=true`，`is_fallback=true` 或 `request_meta.structured_stage` 标明档位）

#### Scenario: 数据增强调用不受开关影响

- **WHEN** 成功记录模式为 `off`，一次 operation 为 `data_enrichment.board_synthesize` 的调用首次尝试即成功
- **THEN** `ai_call_logs` SHALL 出现该次调用的成功行（含完整 `prompt` 与 `response_snippet`），小时计数的 `unlogged` SHALL NOT 增加、`degraded` SHALL NOT 增加

> **空响应按失败记录（empty_response）**：provider 边界（`Router.Chat`，`isEmptyChatResponse`）把「HTTP 成功但 assistant content 为空/纯空白或响应为 nil」统一规范化为可重试 `ProviderError{Code:"empty_response"}`，走既有失败日志（记 `error_code=empty_response`，不先记 success）+ attemptErrors 聚合 + ordered fallback——真实事故：glm-5.3-flash `board_synthesize` 两次 HTTP 200 但 content=""，旧逻辑 `callErr==nil` 即记 success 直接消费空文本，导致下游 parser 报 empty text 且不 fallback（board-level-deep-analysis 2026-08-31 修复）。

### Requirement: 编排类调用必须带 session_id（串联同一次编排）

**级别**: MUST

agent loop / 多步管线（如日报 7 步管线、数据增强编排）一次产生 N 次 LLM 调用 + M 次工具调用。**同一次编排内的所有调用 SHALL 共享同一个 `session_id`**，否则事后无法 GROUP BY 重建"一次编排的全过程"。session_id 由编排入口生成（如 `daily_report_{report_id}_{uuid}`），通过 context 传给每一次 airouter 调用。

> 现状缺口：当前靠 OTel `trace_id`，但 goroutine fork 会断 span，且 trace_id 是链路追踪概念、不是业务编排分组键。**新增编排功能必须显式传 session_id**。

#### Scenario: 新增编排功能

- **WHEN** 新增多步编排功能（agent loop / 管线，一次产生多次 AI 调用）
- **THEN** 编排入口生成 `session_id`，通过 context 传给该次编排内每一次 airouter 调用
- **AND NOT** agent loop 的多次调用各传各的、事后无法重建编排过程

### Requirement: 工具调用也要记录（agent 编排专用）

**级别**: MUST

agent loop 里的**工具调用**（非 LLM 调用）SHALL 留痕，至少记：工具名、参数、返回结果摘要、耗时、成功失败。可单独存表，也可复用 `AICallLog` 加 `call_type='tool'` 区分——实现层自定，但**不能不记**。

#### Scenario: agent 工具调用留痕

- **WHEN** agent loop 执行工具调用（非 LLM 调用）
- **THEN** 记录工具名 / 参数 / 结果摘要 / 耗时 / 成功失败（单独表 或 `AICallLog` + `call_type='tool'`）

### Requirement: 成功记录模式开关（ai_call_log_success_mode）

**级别**: MUST

系统 SHALL 在 `ai_settings` 提供 `ai_call_log_success_mode`，取值 `off`（默认）/ `sampled`（进程内顺序计数每 10 条取 1）/ `all`；键缺失或值非法时按 `off` 处理。开关 SHALL 经既有 `GET /api/ai/settings`（响应字段 `ai_call_log_success_mode`）与 `POST /api/ai/settings`（同名字段，非法值 400 且不改现值）读写，保存后 30 秒内生效、无需重启（保存路径即时刷新进程内缓存，写入器每 30 秒兜底刷新）。UI 落点：设置页 AI 健康 tab「调用日志记录」小节（`AppSelect`，改选即保存）。

#### Scenario: 非法取值被拒

- **WHEN** `POST /api/ai/settings` 带 `ai_call_log_success_mode="sometimes"`
- **THEN** 返回 400，现值不变

#### Scenario: 改开关不重启生效

- **WHEN** `POST /api/ai/settings` 把模式从 `off` 改为 `all`
- **THEN** 30 秒内新产生的成功行开始落库，无需重启进程

### Requirement: 日志异步批量写入与丢弃语义

**级别**: MUST

日志行 SHALL 异步批量落库：`Store.LogCall` 只把行投进进程级有界缓冲（2048），调用方 SHALL NOT 等待数据库写入；后台单 goroutine 攒批（满 50 条或每 1 秒）一条多行 INSERT（批内按 `token_usage` 是否为空分两组，空组保持 SQL NULL），行在正常负载下于调用结束后 5 秒内可见。刷批 SHALL 带 10 秒超时（后台 ctx），SHALL NOT 无限等待数据库。缓冲满或刷批失败时系统 SHALL 丢弃受影响的行、计入小时计数 `dropped` 并打一条带数量的 WARN，SHALL NOT 阻塞调用方、不做无限重试。进程正常停止时缓冲区 SHALL 在有界时间内（≤5 秒，`airouter.FlushCallLogs`，在 workers 停止后、`logging.Close` 之前）排空落库。

#### Scenario: 异步落库不阻塞调用方

- **WHEN** 一次 AI 调用完成并提交日志行
- **THEN** 调用方在日志行写库之前返回；该行 5 秒内可见于 `ai_call_logs`（成功记录模式允许落行的前提下）

#### Scenario: 缓冲区满不阻塞调用方

- **WHEN** 日志缓冲区已满又有新的日志行提交
- **THEN** 调用方不被阻塞，该行被丢弃，`ai_call_stats_hourly.dropped` 加 1，日志出现一条含丢弃数量的 WARN

#### Scenario: 停服排空有界

- **WHEN** 进程正常停止
- **THEN** 缓冲区在 5 秒内排空（含末次计数 UPSERT），进程不会因数据库卡住而挂死

### Requirement: ai_call_logs 表的持久化属性与索引

**级别**: MUST

`ai_call_logs` SHALL 为 **UNLOGGED** 表（不写 WAL，迁移 `20261219_0001`，`RunOutsideTx`）；Postgres 崩溃恢复后该表内容 SHALL 被视为空，系统正常启动、不报错、不阻断任何 AI 调用。小时计数表 `ai_call_stats_hourly` SHALL 为普通 logged 表，崩溃后既有计数不受影响。没有任何查询使用的索引 `idx_ai_call_logs_success` SHALL 删除（模型不再声明该索引，避免 AutoMigrate 重建），其余 6 个索引保留。保留期仍为 `job_log_cleanup.go` 7 天清理。

#### Scenario: 崩溃恢复后日志表为空但不影响运行

- **WHEN** Postgres 非正常退出后恢复启动，`ai_call_logs` 作为 UNLOGGED 表被清空
- **THEN** 系统正常启动并继续记录新的调用，`ai_call_stats_hourly` 的既有计数保持不变

#### Scenario: 迁移后持久化属性为 unlogged

- **WHEN** 迁移 `20261219_0001` 执行完成
- **THEN** `pg_class.relname='ai_call_logs'` 的 `relpersistence` 为 `u`，原有行与索引可用；重启（AutoMigrate 再跑）后 `pg_indexes` 中无 `idx_ai_call_logs_success`，其余 6 个索引仍在

### Requirement: 查询入口口径（success_mode）

**级别**: MUST

`GET /api/ai/call-logs` 与 `GET /api/ai/sessions/:session_id` 的响应顶层（与 `success` 平级）以及 `GET /api/ai/observability/degradations` 的 `data.success_mode` SHALL 带 `success_mode`（当前成功记录模式），提示返回数据里的成功行是否完整。`off` / `sampled` 模式下按 session 回放只剩失败行与降级行，session 的 `summary.total_tokens` 是下界；全部调用都首次即成功的 session 在 `off` 模式下 SHALL 返回 `success=true` + 空数组 + `success_mode`（不是 404）。降级观测的 `stats` SHALL 取小时计数表 `ai_call_stats_hourly`（逻辑调用口径），无桶小时（部署前历史）回退按 `ai_call_logs` 行按 `trace_id` 分组计；`events` 仍来自 `ai_call_logs`（失败行与非首次尝试即成功的成功行所有模式下必记，两类事件不丢）。观测块仍无任何写操作。

#### Scenario: off 模式下回放只剩失败与降级

- **WHEN** 成功记录模式为 `off`，`GET /api/ai/call-logs?session_id=<编排 id>`
- **THEN** 只返回已落库的行（失败行与降级行必在、普通成功行缺失），响应 `success_mode` 为 `off`

#### Scenario: 全成功 session 是空态而非 404

- **WHEN** 成功记录模式为 `off`，`GET /api/ai/sessions/:session_id` 查询一个所有调用都首次即成功的 session
- **THEN** 返回 `success=true`、空数组与 `success_mode:"off"`，不报 404 / 500

#### Scenario: 关闭成功记录时观测统计不失真

- **WHEN** 成功记录模式为 `off`，窗口内发生 1000 次逻辑调用（10 次全链失败、10 次降级后成功、980 次首次即成功）
- **THEN** `stats.calls` 为 1000、`stats.failures` 为 10、`stats.degradations` 为 10，事件流含这 10 次降级事件

### Requirement: 规范清单维护

**级别**: SHOULD

新增 AI/LLM 调用功能 SHALL 在本规范「已接入 AI 调用的功能清单」登记 operation 名 + 补齐状态，保持补齐跟踪表最新。

#### Scenario: 新增 AI 功能登记

- **WHEN** 新增 AI/LLM 调用功能并接入 airouter
- **THEN** 在「已接入 AI 调用的功能清单」表新增一行（operation 名 + 经 airouter / 记 prompt / 记 token / 带 session_id / 状态）

## 截断与脱敏策略

- **prompt / response 完整记录**，但超长（默认 > 20000 runes）时截断并标注 `[truncated]`，保留头尾。不能因为"可能很长"就一律只存摘要。
- **敏感信息脱敏**：API key、用户私密字段在入库前脱敏。Prompt 正文属于调试必需信息，**不脱敏**（这是本地单用户系统，不存在跨用户泄露）。
- 保留期：当前由 `job_log_cleanup.go` 7 天后清理。如需更长留存，在配置里调，不在此规范约束。

## 已接入 AI 调用的功能清单（含缺口）

> 本节是"补齐跟踪表"。新增 AI 功能必须在此登记。✅=符合本规范，⚠️=待补齐。

| 功能 | operation 名 | 经 airouter | 记 prompt | 记 token | 带 session_id | 状态 |
| ------ | ------------- | :---: | :---: | :---: | :---: | :---: |
| 日报-标签聚类 | `daily_report.cluster_tags` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 日报-高亮生成 | `daily_report.highlights` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 日报-线索生成 | `daily_report.threads` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 日报-合并仲裁 | `daily_report.merge_arbitration` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| section 向量化 | `section.embedding` | ✅ | N/A | ✅ | ✅ | 已补齐 |
| 话题关注评估 | `topic_watch.evaluate` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 日报-关键事件推荐 | `daily_report.key_event_recommend` | ✅ | ✅ | ✅ | ✅ | 已接入（add-topic-key-event-markers：日报尾部异步任务单次调用，候选≤40 指纹去重 + 三块素材 prompt，90s 超时失败不阻塞日报；只写 suggested 行） |
| 循环A-新闻汇总 | `data_enrichment.summarize_context` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 循环B-解读员 | `data_enrichment.interpret` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 循环B-查询员每轮 | `data_enrichment.tool_use` | ✅ | ✅ | ✅ | ✅ | 已补齐（board-level-deep-analysis 4.4 起版块调查共享研究循环复用同 operation，走调查 session） |
| 循环B-分析员 | `data_enrichment.analyze` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 循环B-review对比（topic 洞察 + 版块简报 + 同父同题调查） | `data_enrichment.review_judge` | ✅ | ✅ | ✅ | ✅ | 已补齐（board brief 按 kind、investigation 按 parent+question_key 分链复用同 operation 与各自 session） |
| 循环B-版块简报 | `data_enrichment.board_brief` | ✅ | ✅ | ✅ | ✅ | 已接入（board-level-deep-analysis：默认触发仅此一次 LLM，无工具循环） |
| 循环B-调查方法选择 | `data_enrichment.board_method_select` | ✅ | ✅ | ✅ | ✅ | 已接入（board-level-deep-analysis 4.1/4.3：按问题+父简报元数据选 0-2 张方法卡，不读正文；坏 JSON 降级 0 张不重试） |
| 循环B-调查假设生成 | `data_enrichment.board_hypothesize` | ✅ | ✅ | ✅ | ✅ | 已接入（board-level-deep-analysis 4.1/4.3：2-4 竞争假设+必含零假设，不预选赢家；方法正文只进此调用） |
| 循环B-调查最终综合 | `data_enrichment.board_synthesize` | ✅ | ✅ | ✅ | ✅ | 已接入（board-level-deep-analysis 4.5/4.6：研究结果→五态假设评估+有限结论+可核查证据链；坏 JSON 重试一次仍败则不落库，绝不机械编造调查结论） |
| 循环B-关系侦察计划 | `data_enrichment.relation_scout_plan` | ✅ | ✅ | ✅ | ✅ | 已接入（add-evidence-backed-cross-board-relations：source→检索 query 计划，两步程序化 scout 第一步，无工具循环） |
| 循环B-关系候选提取 | `data_enrichment.relation_scout_extract` | ✅ | ✅ | ✅ | ✅ | 已接入（同上第二步：web_search 结果→候选概念+证据引用，无自评分透传） |
| 循环B-关系盲验计划 | `data_enrichment.relation_verify_plan` | ✅ | ✅ | ✅ | ✅ | 已接入（独立 session 盲验第一步：生成反证检索 query） |
| 循环B-关系盲验裁决 | `data_enrichment.relation_verify_judge` | ✅ | ✅ | ✅ | ✅ | 已接入（盲验第二步：四竞争解释 H1因果/H2共同驱动/H3相关/H0无关，不预选赢家；输入不含 scout 自评分） |
| 个股辩论-结果提炼 | `data_enrichment.debate_distill` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 报告追问-查询员每轮 | `data_enrichment.qa_tool_use` | ✅ | ✅ | ✅ | ✅ | 已补齐 |
| 订阅源发现-推荐精排 | `discovery.recommendation_rerank` | ✅ | ✅ | ✅ | N/A | 已接入（手动刷新/问答共用，capability `feed_discovery`） |
| 订阅源发现-问答 embedding | `discovery.ask` | ✅ | N/A | ✅ | N/A | 已接入（capability `embedding`，单次调用非编排） |
| 站内搜索-查询向量化 | `article_search_query` | ✅ | N/A | ✅ | N/A | 已接入（add-article-search：语义路查询 embedding，airouter 持久缓存白名单已登记，失败/3s 超时降级纯关键词不报错） |
| 站内搜索-LLM 扩词 | `article_search_expand` | ✅ | ✅ | ✅ | N/A | 已接入（add-article-search：expand=on 时查询串→5~8 扩词 JSON，10min 内存 TTL 缓存，失败不影响主结果） |
| 订阅源发现-路由 embedding | `discovery.route_embedding` | ✅ | N/A | ✅ | N/A | 已接入（后台 worker 逐条 embed，capability `embedding`） |
| 相关事件索引刷新 | `tagmanagement.related_event.embedding` | ✅ | N/A | ✅ | N/A | 已接入（enable-story-cross-day-continuation：显式 CLI `cmd/related-events --refresh`/`--experiment` 批量 ≤32 条，capability `embedding`；**不在 embedding 缓存白名单**，每次刷新都是真实调用行；单次 CLI 运行不构成编排，session_id N/A） |
| 日报-同事件聚簇 | `topicgraph.daily_report.event_cluster.embedding` | ✅ | N/A | ✅ | N/A | 已接入（retire-story-adopt-event-metrics：日报生成时对内联现算的 related-event-v1 表示批量 embed，≤32 条/批、单批 30s，capability `embedding`；**不在 embedding 缓存白名单**，每次都是真实调用行；embedding 路径不记 prompt，RequestMeta 带 board_id/report_id/batch_size；单次日报生成内的聚簇不构成独立编排，session_id N/A） |
| 文章-疑似 AI 生成判定 | `tagmanagement.ai_detection` | ✅ | ✅ | ✅ | N/A | 已接入（add-ai-generated-article-detection：capability `ai_detection`，**第七类 capability**，独立路由与独立默认并发 2，不与 `topic_tagging` 抢位；一篇一作业一次调用，只输出 0-1 置信分；阈值/样本长度经 `ai_settings` 在线覆盖；失败（未绑模型/provider 全挂/分数解析不出）不改文章判定状态、只进本表审计，**判定失败不影响打标与摘要**；单次调用非编排，session_id N/A） |

**补齐状态**：以上日报管线 6 处调用已由 [`ai-call-logging-schema`](../../../../openspec/changes/ai-call-logging-schema) change 全部补齐（prompt/token/session_id 落地，operation 升级为一等字段且 airouter 强制校验非空），从"待补齐"转为 ✅。其他调用方（reader/tagmanagement）也已补 operation 字段。

**数据增强 SessionID 规则**：

- 循环B（`data_enrichment.interpret` / `tool_use` / `analyze` / `review_judge`）同一次增强内所有 LLM 调用共享 `data_enrichment_{topic_id}_{uuid8}`
- 版块链（`data_enrichment.board_brief` / `data_enrichment.review_judge`（3.5 起：第二份简报的同 kind 对比）/ legacy `board_interpret` 等）同一次版块触发内共享 `data_enrichment_board_{board_id}_{uuid8}`
- 版块调查链（`data_enrichment.board_method_select` / `data_enrichment.board_hypothesize` / research loop 复用 `data_enrichment.tool_use` / `data_enrichment.board_synthesize` / 同父同题重跑时的 `data_enrichment.review_judge`）同一次调查内共享同一 session，前缀沿用 `data_enrichment_board_{board_id}_{uuid8}`；由调查编排入口（`InvestigateBoardQuestion`）生成并传播
- 循环A（`data_enrichment.summarize_context`）一次汇总共享 `lifeline_context_{topic_id}_{granularity}_{uuid8}`
- 个股辩论提炼（`data_enrichment.debate_distill`）共享 `data_enrichment_debate_{topic_id}_{result_id}`
- 报告追问（`data_enrichment.qa_tool_use`）每次询问唯一，共享 `data_enrichment_qa_{result_id}_{uuid8}`（基于 result 而非 topic，同一报告多轮追问各自独立 session）

**数据增强 Capability 映射**：

| Capability | 归属的 Operation |
| --- | --- |
| `data_enrichment_news` | `data_enrichment.summarize_context`（循环A 纯新闻汇总） |
| `data_enrichment_analysis` | `data_enrichment.interpret`（解读员，含形态判断+视角候选）/ `data_enrichment.tool_use`（查询员每轮，含版块调查共享研究循环）/ `data_enrichment.analyze`（分析员，分层见解）/ `data_enrichment.review_judge`（认知更新复盘：topic 洞察 + board_brief 按 kind + board_investigation 按 parent/question_key 分链共用）/ `data_enrichment.board_brief`（版块简报，默认版块触发）/ `data_enrichment.board_method_select`（调查方法卡选择）/ `data_enrichment.board_hypothesize`（调查竞争假设生成）/ `data_enrichment.board_synthesize`（调查最终综合）/ `data_enrichment.debate_distill`（FinGenius 提炼）/ `data_enrichment.qa_tool_use`（报告追问每轮，复用工具循环）/ `data_enrichment.board_interpret`（v1 版块命题生成，写路径已退役，仅函数保留） |

**订阅源发现 Capability 映射**（preference-vector-feed-discovery）：

| Capability | 归属的 Operation |
| --- | --- |
| `feed_discovery` | `discovery.recommendation_rerank`（推荐精排，手动刷新 + 问答共用，低频突发并发 2） |
| `embedding` | `discovery.ask`（问答问题 embedding）/ `discovery.route_embedding`（路由元数据 embedding，后台 worker） |

> 订阅源发现的调用均为单次 request-response（非 agent loop / 多步管线），session_id 按规范豁免（N/A）；`operation` 为语义化一等字段，已强制非空。

## 查询入口（规范要求，实现可排期）

记录是为了能看。规范要求至少提供：

- `GET /api/ai/call-logs`（支持按 operation / session_id / capability / 时间范围过滤）
- 前端查看视图（按 session 分组回放一次编排）

> 现状：`GET /api/ai/call-logs` 已由 [`ai-call-logging-schema`](../../../../openspec/changes/ai-call-logging-schema) change 实现（支持 operation/session_id/capability/时间范围过滤），`GET /api/ai/sessions/:session_id` 与 `GET /api/ai/observability/degradations` 也已上线；三个响应都带 `success_mode`（当前成功记录模式）。`off` / `sampled` 下查询结果只含已落库的行，不能当完整过程；前端查看视图（按 session 分组回放）待后续 change。

## 资料来源

基于 `backend-go/internal/platform/airouter/router.go`（`Chat`:102 / `Embed`:188）、`backend-go/internal/models/ai_models.go`（`AICallLog`:122）现状调研，
以及 2026-07-04 关于"日报 AI 调用 prompts 看不见 / agent 编排记录缺口"的评审讨论；
2026-07-07 补 `data_enrichment.debate_distill`（FinGenius 辩论结果提炼）及 Capability 映射表；
2026-08-31 补版块简报/调查链 4 个 operation、版块 session 规则与 `empty_response` 空响应失败边界（board-level-deep-analysis）。
2026-10-12 登记日报关键事件推荐 `daily_report.key_event_recommend`（add-topic-key-event-markers：日报尾部异步、非阻塞、AI 只产 suggested）。
2026-12-19 落行规则改「失败与非首次尝试即成功必记、其余成功按 `ai_call_log_success_mode`（off/sampled/all）」+ 异步批量写入 + `ai_call_logs` 改 UNLOGGED + 新增小时计数表 `ai_call_stats_hourly`（async-ai-call-logs-failures-only）。
