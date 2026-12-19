# AI 调用路由流程（AI Router / AI Summary）

<!-- doc-impact-applies: backend-go/internal/platform/airouter/, backend-go/internal/platform/aihealth/, backend-go/internal/platform/aisettings/, backend-go/internal/admin/repository/, backend-go/internal/admin/handler/ai_handler.go, backend-go/internal/admin/handler/ai_health_handler.go, front/app/features/ai/, front/app/api/aiAdmin.ts, front/app/features/settings/components/SettingsSectionAiHealth.vue, front/app/features/settings/components/SettingsSectionCapabilityRoutes.vue | section=业务约束与不变量 -->
> 大功能：统一 AI 调用路由——按 capability 选模型（vendor/model 两层注册表）、失败自动降级、per-capability 并发限流、思考七档与结构化输出适配、失败与降级必记的异步调用审计 + 小时计数。
> 跨端（后端 airouter + 前端 AI 设置页）。互补：`flow/content-enrichment.md`（文章级整理稿走 `CapabilitySummary`）、`flow/daily-report.md`（日报管线走 `CapabilityDigestPolish`）。

## 需求说明

系统里有大量 AI 调用（文章整理稿、日报聚类/线程、标签提取、embedding、整理稿润色），早期各自直连 LLM、缺统一治理。AI 路由层（airouter）解决：

- **能力路由**：按「能力」（summary / topic_tagging / digest_polish / open_notebook / embedding / feed_discovery / ai_detection）把请求路由到配置好的模型绑定链，不同能力可用不同模型/供应商。业务用途绑定：`summary` 文章整理、`topic_tagging` 标签提取与版块体检评分（`tagmanagement.board_health_checkup`，版块评分徽章/评语来源）、`digest_polish` 日报润色（含日报关键节点 AI 推荐 `daily_report.key_event_recommend`）、`embedding` 向量化、`open_notebook` 日报页边注问答（回答调用 `daily_report.margin_note_qa` + 搜索词生成轻量调用 `daily_report.margin_note_search_query`（margin-note-llm-search-query），daily-report-margin-notes，2026-09 从预留槽转为首个实际调用方）、`ai_detection` 文章级 AI 生成疑似度判定（operation `tagmanagement.ai_detection`，只供血疑似 AI 标记，不与日报生成/标签提取共用路由）。
- **失败降级**：同一能力下多个模型绑定按序尝试，主绑定失败自动切备用，调用方无感。
- **并发限流**：每能力独立并发上限，避免单能力打爆 LLM 配额。
- **调用审计**：失败调用与非首次尝试即成功的调用必落 `ai_call_logs`（含 operation、prompt、token 用量、供应商、延迟、session），其余成功调用按开关 `ai_call_log_success_mode`（默认 `off`，可切 `sampled` / `all`）决定是否落行；写入异步批量，不阻塞 AI 调用。同一调用的全部尝试共享 trace_id，可还原降级链。每次逻辑调用（无论是否落行）另计入小时计数表 `ai_call_stats_hourly`，供降级观测统计。
- **配置可视**：在设置 → 配置 →「AI 模型」管理供应商与模型清单，在「能力路由」调整各能力的降级顺序和思考档，在诊断 → 运行状态 → AI 健康查看降级观测。

### 能力路由：先看缺口，再配模型

左侧按「必填 / 关键 / 可选」列出九条能力（路由层七类加上数据增强域的两条），每项常驻显示「已配 N」或「未配置」。右侧只显示选中能力的详情，原来放在泳道行头的供血说明（`routeDescriptions`）移到详情标题下。窄屏在列表与详情之间切换。URL 用 `capability` 记录选中项，兼容观测面板的 `focus_capability`，缺省或非法值选中向量嵌入。

没有路由记录或绑定已清空都视为未配置。**只有未配置时才显示后果**：必填和关键用警示色，可选用中性说明。三档都不拦截保存。

| 档 | 能力及供血对象 | 缺配后果 |
| --- | --- | --- |
| 必填 | 向量嵌入 `embedding`：语义检索 | 全局暂停；语义搜索退回纯关键词，标签向量生成失败后延迟重试 |
| 必填 | 主题提取 `topic_tagging`：打标签、版块体检评分和文章翻译共用绑定 | 全局暂停；文章没有新标签，也无法生成译文 |
| 关键 | 日报润色 `digest_polish`：日报聚类、要闻、叙事、关键节点 AI 推荐及泳道趋势「近 14 天」档 | 聚类失败导致整份日报生成失败，不触发全局暂停。单独生成线程失败时改用标签锚定，要闻失败时返回空列表 |
| 可选 | 文章总结 `summary` | 尝试备用配置直至任一已启用的模型；都不可用时不生成总结，计入配置阻塞统计 |
| 可选 | 页边注问答 `open_notebook` | 整轮问答报错；若只是联网搜索失败，仍可继续问答 |
| 可选 | 订阅源发现 `feed_discovery` | 配置预检失败，不调用模型；首页提示「发现引擎没配」 |
| 可选 | 新闻总结 `data_enrichment_news`：话题生命线周期归档，与日报无关 | 归档摘要生成失败，泳道趋势「月」「年」档没有新数据 |
| 可选 | 数据分析 `data_enrichment_analysis` | 手动发起解读、分析、评审时直接报错 |
| 可选 | AI 生成检测 `ai_detection`：文章级 AI 生成疑似度判定 | 文章保持「未判定」，不影响打标签 |

只有两条必填能力进入 `coreHealthCapabilities`。缺任一条，打标、嵌入、翻译、AI 判定停止领取新任务，分析类定时任务跳过。模型从详情的「添加模型」菜单点选加入链尾，支持上移、下移、移除和拖拽调序；向量链不提供思考档。

保存只提交有变动的能力，每条路由的绑定与顺位一起写入。向量绑定列表变化（含调序）且新列表非空时，写入前提示：首次调用前无法预知新维度；已有向量需全量重算，维度不一致时新写入会被拒绝；索引需按新维度重建，否则语义检索退化为精确扫描。取消不发请求，向量草稿恢复为已保存的绑定，其他能力的编辑保留。清空向量链不弹确认。

> **范围说明（已确认过时，仅留路由层）**：本 flow 早期标题为「AI 总结批量生成（队列 + WebSocket 进度推送）」，描述的 `submitQueueSummary` / `AISummariesListView` / `useSummaryWebSocket` 等 feed 级批量总结功能在后端 router 与前端代码中**已不存在**。批量总结能力已被 **`content_completion` 调度器**（兼容别名 `ai_summary`）+ 文章级整理稿 API 取代（见 `flow/content-enrichment.md`）；版块级叙事走日报（见 `flow/daily-report.md`）。当前 `internal/platform/airouter/` + `front/app/features/ai/` 实际承载的是 **AI 调用路由层（airouter）**，本 flow 围绕此真实功能描述。

## 链路设计

### Chat / Embed 路由

```mermaid
sequenceDiagram
  participant Caller as 业务调用方<br/>(content_completion / daily_report / tagger / ...)
  participant R as airouter.Router
  participant S as Store (ai_routes/ai_vendors/ai_models)
  participant M1 as 绑定#1 (主模型@vendor)
  participant M2 as 绑定#2 (备用模型@vendor)
  participant Log as ai_call_logs
  Caller->>R: Chat(req) / Embed(req)<br/>req.Capability + req.Operation(必填)
  R->>S: LoadRouteWithModels(capability)
  R->>R: 取 per-capability 信号量<br/>(限并发)
  R->>R: 四级解析 + 钳制 → 生效思考档
  R->>M1: client.Chat(vendor, model, effLevel, req)
  alt 主成功
    M1-->>R: ChatResponse
    R->>Log: LogCall(success, IsFallback=false)
    R-->>Caller: ChatResult(UsedFallback=false)
  else 主失败
    M1-->>R: error
    R->>Log: LogCall(failed, error_code)
    R->>M2: client.Chat(vendor, model, effLevel, req) (自动降级)
    alt 备用成功
      M2-->>R: ChatResponse
      R->>Log: LogCall(success, IsFallback=true)
      R-->>Caller: ChatResult(UsedFallback=true)
    else 备用也失败
      M2-->>R: error
      R-->>Caller: errors.Join(全部尝试错误)
    end
  end
```

### 前端配置链路

```text
AI 设置页 (front/app/features/ai/ + front/app/features/settings/)
  → AIProviderManagement: 「AI 模型」主从分栏（左供应商/模型树 + 右模型详情），保留「自动拉起本地模型」开关与「新增供应商」入口
    → AIModelDetail: 模型详情表单（显示名称/类型/启用/图片输入/思考档/上下文窗口/最大输出 tokens）+ 测试与保存（保存失败保留草稿）；「填入模型信息」调 models.dev 目录查询（命中只填草稿并标来源 models_dev，手改字段重置 manual，不自动保存）；宽容器 ≥1080px 右栏只读信息卡（模型概览含数据来源 / 使用此模型的能力路由可点跳能力路由页 / 供应商与端点含供应商超时只读）
    → EmbeddingDimension: GET /api/ai/embedding-dimension 只读展示存量中行数最多的维度、来源模型及该组行数，不调用模型。维度由模型实际输出决定，不能手填。刚换绑还没重算时，看到的仍是旧存量；没有存量时显示「尚未产生向量」，查询失败可就地重试。
  → VendorDialog: 供应商新增/编辑两段式弹窗（可搜索分组预设卡片 + 接入配置 + 高级折叠含超时默认 600 秒 / 思考方言 / 结构化输出），底部测试连接内联结果与保存状态；超时只在供应商级编辑，模型详情只读展示
  → AIRouterCapabilityRoutes: 按 URL 选中能力，管理草稿、向量换绑确认和逐能力保存
    → CapabilityListItem / CapabilityDetail: 三档列表、供血说明、未配置时的影响
    → CapabilitySwimlane / ModelPoolStrip / ThinkingLevelSelect: 降级链、添加模型菜单、非向量绑定的思考档覆盖
  → EmbeddingQueuePanel: embedding 队列状态
  → SettingsSectionAiHealth + DegradationPanel: 健康快照 + 降级观测面板
  → SettingsWorkspace / SettingsSidebar: 左导航「AI 模型」「能力路由」未配置红点（useSettingsNavAlerts 拉 /ai/models 与 /ai/routes 静态判定，fail-open，保存后即时刷新）
  → useAIVendors / useAIModels / useAIRoutes: 分域读写
```

## 业务约束与不变量

> 本节同时是 constraint-injection extension 的注入数据源——改 `internal/platform/airouter/` 代码前会被自动注入 system prompt，必读。

1. **Chat/Embed 请求必须携带非空 Operation，空则报错不发请求；Capability 同样必填并决定路由**：`Chat`/`Embed` 要求 `req.Operation != ""`，空则直接 `errors.New("airouter: Operation is required")` 不发请求。`Capability` 同样必填，决定路由到哪条 `ai_routes` 记录。
2. **capability 枚举固定为七类（summary/topic_tagging/digest_polish/open_notebook/embedding/feed_discovery/ai_detection），新增属跨域语义变更**：`summary` / `topic_tagging` / `digest_polish` / `open_notebook` / `embedding` / `feed_discovery`（`store.go` 常量；feed_discovery 由 discovery 域引入）/ `ai_detection`（add-ai-generated-article-detection 引入，供血文章级 AI 生成疑似度判定，operation 恒为 `tagmanagement.ai_detection`；**判定必须独立成类**——路由按 capability 解析，复用 `topic_tagging` 会让判定共用打标的模型与并发位）。新增能力属于跨域语义变更，不是局部改动。业务用途并排：`topic_tagging` 同时供血**文章翻译**（add-feed-auto-translate 用户拍板复用，operation 恒为 `reader.article_translate`，思考档 `off`、不开结构化输出，与打标签共享路由绑定与 3 个并发位；不为翻译新增 capability / 供应商 / 密钥，代价与让路规则见约束 3）。
3. **并发必须按 capability 信号量限流，默认值可被 ai_routes.max_concurrency 覆盖**：默认并发 `topic_tagging:3 / digest_polish:2 / open_notebook:2 / embedding:5 / feed_discovery:2 / ai_detection:2`（其他默认 3），可由 `ai_routes.max_concurrency` 覆盖；`ai_detection` 的信号量与打标互不挤占（判定池实测约 98 篇/天，2 并发足够），判定作业失败、超时或未绑定模型都不影响打标与摘要链路；信号量按 capability 存于 `sync.Map`，`acquireSem` 用 `ctx.Done()` 抢占、避免无限等待。翻译 worker 并发恒为 1（不用 airouter 桶做业务限流，串行分段写完一篇再领下一篇），且 `tag_jobs` 有可立即执行（`pending` 且 `available_at <= now`）或已 `leased` 的作业时本轮必须让路不领取——打标签在摘要/检索关键链上，翻译只是增强。
4. **模型配置必须走 vendor/model 两层注册表，旧 ai_providers 单层实体已停写废弃**：`ai_vendors` 承载协议/认证/端点/进程拉起（`provider_type`/`base_url`/`api_key`/`timeout_seconds`/`start_command`）与适配声明（思考方言 `thinking_dialect`、结构化档 `structured_output`、预设标识 `preset_id`）；模型唯一挂 vendor 且 `unique(vendor_id, name)`（`ai_models`，vendor.name 仍全局唯一）。旧 `ai_providers` 由迁移 `20261005_0001` 拆解（每行 provider → 1 vendor + 1 model，`legacy_provider_id` 作判重锚点）后停写，物理表保留一个版本周期作回滚保险，拆解前全表快照落 `data/ai_providers_legacy_snapshot.json`；新代码一律走 `AIVendor`/`AIModel`/`AIRouteModel`，SHALL NOT 再读写旧表。
5. **模型清单刷新只标记不静默删除，stale/未启用模型不得进入绑定候选**：`RefreshVendorModels` 拉取 `GET {base_url}/models` 对账——上游新出现的 INSERT（默认未启用、kind=llm）、已可见的更新 `last_seen_at`（stale 复活为 ok）、库内有而清单无的标 `status=stale` 不删（路由绑定保留）；刷新失败库内零改动。`LoadRouteWithModels` 过滤绑定候选：绑定 enabled 且 `model.enabled` 且 `status=ok` 且 `vendor.enabled`，stale/未启用模型不可被绑定也不参与调用（`UpsertRouteModels` 保存时同样拒绝）。云端 vendor（`hostIsLocal(base_url)=false`，loopback/RFC1918 之外；解析失败一律视为云端，误判方向收紧）禁配 embedding 模型（`UpsertModel` 拒绝）；vendor 级联删除（`DeleteVendor`）在单事务内解绑→删模型→删 vendor，不因仍被路由引用而拒绝。
6. **provider 失败必须按列表顺序依次降级尝试，全部失败以 errors.Join 聚合所有错误返回**：`LoadRouteWithModels` 返回按 priority 有序的模型绑定列表，按 `idx` 依次尝试；成功的 `IsFallback = (idx > 0)`；全部失败用 `errors.Join` 聚合所有绑定错误返回。调用方据此决定是否还有下游 fallback（如 content_completion 在 router 失败后还回退 legacy `AIService`）。
7. **失败尝试与非首次尝试即成功的成功行必须写 ai_call_logs 审计，首次即成功按 ai_call_log_success_mode（off/sampled/all），每次逻辑调用计入 ai_call_stats_hourly**：落行规则（`store.LogCall`，所有模式下相同）——`success=false` 的失败行无条件写；一次逻辑调用不是首次尝试即成功的成功行也无条件写（供应商顺位迁移后成功 `is_fallback=true`，或同供应商结构化降级如 json_schema→json_object 后成功——后者 `is_fallback=false`，靠 `request_meta.structured_stage` 区分）；其余成功行按 `ai_settings.ai_call_log_success_mode` 处理：`off`（缺省，不落行）/ `sampled`（进程内顺序计数每 10 条取 1）/ `all`（全落）。开关经既有 `GET/POST /api/ai/settings` 读写，保存后即时刷新进程内缓存（写入器每 30 秒兜底刷新），不重启即生效。写入异步批量：`LogCall` 只把行投进进程级有界缓冲（容量 2048），调用方不等数据库；后台单 goroutine 攒批（满 50 条或每 1 秒）一条多行 INSERT，刷批带 10 秒超时，正常负载下 5 秒内可见；缓冲满或刷批失败 → 丢弃受影响的行并计入小时计数 `dropped` + 一条带数量的 WARN，不重试、不阻塞调用方；停服时排空 ≤5 秒。行字段照旧：`operation` / `capability` / `route_name` / `provider_name`（vendor 名）/ `model` / `success` / `is_fallback` / `latency_ms` / `error_code` / `session_id`，成功行记 `prompt`（`formatMessages`）+ `response_snippet` + `token_usage`。结构化输出的 400 降级链**每一档是一次真实 HTTP 调用、各写一行审计**（`RequestMeta` 带 `structured_stage` 标记档位，1 次 HTTP = 1 行；链穷尽时失败档已逐行留痕、不再补笼统失败行）。审计是调试幻觉 / 查错数据的回放源（`off` 模式下只剩失败与降级行，需要全量回放时把开关切 `all`）。每次逻辑调用（一次 `Router.Chat` / `Router.Embed`，含 embedding 缓存命中）无论是否落行都恰好计入一次 `ai_call_stats_hourly`（口径见 #15）。**唯一例外**：AI 模型页的模型级连通测试（`POST /api/ai/models/:id/test`，rework-ai-model-manager-and-nav-badges）直接调 ProviderClient 发 `max_tokens=1` 最小请求，不经 Router、不写 `ai_call_logs`、不改库——它是管理动作而非业务调用，超时取 `min(30s, vendor.timeout_seconds)`。
8. **审计日志必须做截断保护：response_snippet 截 10000 runes，prompt 截 20000 runes 保头尾**：`response_snippet` 截到 `maxResponseSnippet=10000` runes；`prompt` 截到 `maxPromptRunes=20000` runes（超长保头 18000 + 尾 2000 + 截断标记），避免长 prompt 撑爆日志列。
9. **vendor 类型只支持 openai_compatible/ollama 两种 client，未知类型记 unsupported 并跳过**：内置仅 `openai_compatible` / `ollama` 两种 client（均走 `OpenAICompatibleClient`，api_key 为空时不发 Authorization 头）；未知 `vendor.provider_type` 记为 `unsupported` 并跳过该绑定。
10. **ai_call_logs 默认 7 天周期清理，审计窗口有限，长期分析必须另行保存；表为 UNLOGGED，崩溃恢复后清空，小时计数不受影响**：`ai_call_logs` 由 `job_log_cleanup.go` 周期清理（默认 7 天），审计窗口有限，长期分析需另存。表为 **UNLOGGED**（迁移 `20261219_0001`，不写 WAL）——Postgres 崩溃恢复后该表内容被清空，业务路径不读日志行、不受影响；`ai_call_stats_hourly` 是普通 logged 表，崩溃后既有计数保留。
11. **思考档固定七档（off..max），四级解析优先级 + 按模型支持度钳制 + 方言映射必须在 wire 之前完成**：值域 `off/minimal/low/medium/high/xhigh/max`（全局默认 `medium`，`thinking.go`），扩展值域属跨域语义变更。生效档四级解析：请求级（`req.ThinkingLevel`）> capability 绑定覆盖级（`ai_route_models.thinking_level`，空=继承）> 模型默认档（`ai_models.thinking_level`，embedding 恒 NULL）> 全局默认 medium，空/非法值逐级回落。钳制发生在解析之后、wire 之前：模型未声明 `supports_xhigh_max` 时 xhigh/max 一律降 high。方言映射 `thinkingToWire(dialect, level, supportsXhighMax)` 集中单函数：`qwen-chat-template` 全档显式发 `chat_template_kwargs.enable_thinking`（off→false、其余→true——模板缺省默认开启思考，省略 ≠ off）；`deepseek` 发 `thinking={"type":"disabled"/"enabled"}`；`reasoning-effort` off 不发字段、minimal..high 直传档位（xhigh/max 钳 high 后直传）；`none` 及未知方言恒不发参数（档位仅影响输出清理）。输出清理跟随生效档：off 保留原文（含 `<think>` 标签），非 off 剥离 `<think>` 块（`stripThinkTags`）。
12. **结构化输出按 vendor 声明档位三档构造 payload，400 时同尝试内三档降级且档位不落库**：仅 `req.JSONMode` 生效，按 `vendor.structured_output` 构造——`json_schema` 发 `response_format={type:json_schema,...}`（ollama 特例发 `format=<schema>`）、不注入 prompt；`json_object` 发 `response_format={type:json_object}`（ollama 发 `format:"json"`）并把 schema 以指令文本注入最后一条 user message 末尾；`none`/plain 不发 response_format、schema 仍注入（json_schema 档无 schema 可带时降按 json_object）。降级链仅在「JSONMode+JSONSchema+vendor 声明 json_schema」时启用：`json_schema → json_object → plain` 同一尝试内三档，仅 4xx 且非 429 降档（429/5xx/网络错误不降级）；降级方向不持久化 vendor 档位、只靠审计行 `structured_stage` 还原。解析纠错（`correctStructuredJSON`）：2xx 内容先按生效档清理 `<think>` 再校验 JSON——原文合法原样返回，否则提取首个花括号平衡 JSON 块（`extractBalancedJSON`，引号内花括号/转义不计数）再校验，均失败按该次尝试失败（`parse_error`）走 provider 降级，不把非 JSON 原文冒充结果返回。
13. **model_kind 必须区分 llm/embedding 且与 vendor 协议类型正交，embedding 路由只接 embedding 模型（UpsertRouteModels 校验）**：与 `vendor.provider_type`（协议维度）正交——`model_kind` 表达功能类型（对话/推理 vs 向量嵌入），默认 `llm`。embedding 任务路由硬约束只接 `embedding` 模型、llm 路由只接 `llm` 模型（`UpsertRouteModels` 保存时校验，违反返回错误；embedding 绑定不得携带思考档覆盖）；vendor 可选 `start_command`（本地进程启动命令，启动健康检测时按总开关 `auto_start_models` 拉起，见 `flow/scheduler.md` §业务约束 #7 健康门）。
14. **Router.Embed 仅白名单 operation 可走持久化缓存，缓存读写失败一律降级为未命中、不得阻断真实调用**：只有 `embeddingCacheOperations` 白名单内的 operation（当前仅 `tagmanagement.embedding`，输入由 tag 固定属性构成、跨文章重复）参与缓存；白名单外（`section.embedding` 文章正文、`tagmanagement.auxlabel_embedding` 标签+文章上下文一次性组合、`discovery.route_embedding` 路由回填等）不查不写直接走 provider（实测命中率 0-10%，命中无收益纯占存储）。白名单内：route 加载后、**acquireSem 之前**按 `SHA-256(绑定首位模型名 + "\x00" + join(Input, "\x00"))` 查 `ai_embedding_cache`（命中不占信号量、不发 HTTP，直接反序列化返回，`ai_call_logs` 记 `Success=true` + `request_meta` 含 `"cache_hit":true`；该成功行与其它成功行一样受成功记录开关约束——`off` 模式不落行、只计入 `ai_call_stats_hourly`，见 #7）；provider 调用成功后按成功绑定的模型名 `ON CONFLICT DO NOTHING` 幂等落缓存（embedding 列存 bytea 二进制小端 float32 字节流，2026-08-28 起替代 jsonb 浮点文本，2560 维行 ~10KB vs 原 ~31.5KB，存量已无损转换；input_preview 截 200 runes，写失败仅 warn 不阻断）。缓存读写失败均降级为未命中，不得阻断真实调用。缓存记录由 `job_log_cleanup` 顺带清理 14 天前数据（命中集中在写入后 1-2 天的夜间窗口，更长保留无命中率贡献）。注意：缓存 key 的 model 取路由绑定的模型名（当前所有调用点均不设 `req.Model`；client 层绑定模型优先，未来新增调用点若设了 `req.Model` 需先归一 effective model 再参与 key）。
15. **降级观测必须是对 ai_call_logs 与 ai_call_stats_hourly 的纯读聚合，stats 与 events 口径分离且事件类型二分**：`QueryDegradations` 只读聚合（不写库、不改 schema；7d 窗口受 #10 的 7 天清理约束）。`stats`（`calls` / `failures` / `degradations`）优先取窗口内 `ai_call_stats_hourly` 小时桶求和——口径是逻辑调用（一次 `Router.Chat` / `Router.Embed` 恰好一次，含 embedding 缓存命中）：`calls`=逻辑调用数、`failures`=全链失败数、`degradations`=非首次尝试即成功数；该计数与成功记录模式无关，调用总数不因少记成功行而失真。窗口早于最早计数桶的时段（部署本变更之前的历史小时）回退按 `ai_call_logs` 存量行按 `trace_id` 分组计（非空 `trace_id` 共组、空 trace_id 每行自成组；组内找不到成功行=全链失败）。`events` 仍来自 `ai_call_logs` 只读——失败行与非首次尝试即成功的成功行在所有模式下必记，所以 `structured` / `fallback` 两类事件都不丢。`capability` 过滤只裁剪 events，stats 恒为全窗口口径。事件类型二分：`structured`（同 vendor+model 的相邻两行 `structured_stage` 不同 → 降档事件，code=「X→Y」降级方向；三档连降产生两条）/`fallback`（失败行→成功行的顺位迁移，from/to 为组内 0-based 序号；两者皆 nil 表达全链失败，code=最后错误码）。events 按 occurred_at 降序。响应带 `success_mode`（当前成功记录模式）。观测块（设置页 `DegradationPanel`）仍无任何写操作——「调用日志记录」开关放在 AI 健康 tab 观测块之外。
16. **健康探测对象是每条路由首位可用模型所属 vendor，快照字段为 primary_model+vendor**：探测用 `ResolvePrimaryModel` 取 capability 首位可用绑定，对其 vendor 发 `GET {base_url}/models` 零 token 探测；`GET /api/ai/health` 快照每条路由回 `primary_model` + `vendor`（取代旧 `primary_provider` 字段）。健康门判定（embedding+topic_tagging 核心路由硬条件）与心跳/拉起语义见 `flow/scheduler.md` §业务约束 #7。
17. **新路由绑定推理模型（deepseek/reasoning-effort 方言，max_tokens 含 reasoning）SHALL 在绑定级显式评估思考档，不得默认继承模型档了事**：DeepSeek 推理模型的 `max_tokens` 是**含 reasoning 的输出总预算**——思考烧满预算后 content 空（finish_reason=length），被归一化为 `empty_response` 后 token 照扣、产出为空（2026-09-25 至 10-01 digest_polish 路由 DeepSeek 失败率 60-88% 的根因）。绑定总结/聚类/抽取类不依赖深思考的任务时，绑定级或模型级 SHALL 显式配 `off`（`deepseek-flash` 两级均 off，双保险防回漂）；确需深思考的路由（如 `data_enrichment_analysis`×`deepseek-v4-pro`）显式保留。模型同步（`SyncModels`）只更新 `last_seen_at` 不回洗思考档，配置持久。
18. **失败行 token_usage 记账：HTTP 200 且响应携带 usage 块的失败（empty_response/parse_error）SHALL 落库该用量，无响应体失败（网络/HTTP 4xx-5xx）SHALL 保持 NULL**：usage/finish_reason 经 `ProviderError.Usage`/`ProviderError.FinishReason` 可选载荷携带（构造点在 Router 空响应归一化与结构化解析失败处，网络/HTTP 错误路径天然无值），失败行 `response_snippet` 前缀 `finish_reason=<值>` 使「预算耗尽型空响应」（length）与「服务端真空响应」可区分；`token_usage` 解析支持 `completion_tokens_details.reasoning_tokens` → 附加 `reasoning` 可选键（基础三键形状不变），session 聚合按行累加含失败行——账实相符，空思考烧掉的 token 在 session 视图直接可见。

19. **实体归一二判走 `topic_tagging` capability + 语义化非空 operation（`tagmanagement.entity_subject.resolve`），技术失败不得降级为 none，每次尝试无论成败写审计**（normalize-event-subject-entities）：实体主体归一的二次选择题复用 `topic_tagging` 路由（**不新增 capability 枚举值、不借 `digest_polish`**），查询 embedding 用 `tagmanagement.entity_subject.query`。输出只允许候选集合内合法实体 ID 或 `none`；非法 ID/不可解析/服务失败/超时一律归**技术失败**——不降级 none、不新建实体、不留半实体、同一提及最多 2 次尝试、耗尽后保持「未归一」并记录失败原因（审计可按 operation 重建全部尝试）、不阻断标签入库、无业务等待队列。默认 `off`（2026-11-10 决策：影子实验后不接线，避免实体注册表只增不减成为黑洞；`shadow` 为实验态，需显式配置开启）；显式 `off` 态零二轮调用零写入；`entity_subject.mode=active` 本期显式报错。

## 代码入口

- **后端 airouter（核心）**：`backend-go/internal/platform/airouter/router.go`（`Router.Chat` / `Router.Embed` / 信号量 / 降级链 / 四级解析+钳制 / 结构化解析纠错 `correctStructuredJSON` / 逐行审计）、`store.go`（`Capability` 常量、`LogCall`→异步 `Submit`、embedding 缓存读写）、`call_log_writer.go`（进程级日志写入器：有界缓冲 2048 + 单 goroutine 攒批，满 50 条或每 1s 刷批、10s 超时、缓冲满/刷批失败只计 `dropped` 与 WARN、`FlushCallLogs` 停服排空 ≤5s）、`call_stats.go`（逻辑调用小时计数，随刷批 UPSERT 到 `ai_call_stats_hourly`）、`store_vendor.go`（vendor/model 两层数据面唯一 Store 实现：`LoadRouteWithModels` / `UpsertRouteModels` / `ResolvePrimaryModel` / `ListRoutesWithModels`，vendor CRUD `CreateVendor`/`UpdateVendor`/`DeleteVendor`/`ListVendors`，`UpsertModel`/`ListModels`，清单刷新 `RefreshVendorModels`，连通探测 `TestVendorConnection`，模型最小连通测试 `TestModelConnection`，本地判定 `hostIsLocal`）、`thinking.go`（七档常量/`effectiveThinkingLevel` 四级解析/`clampLevel`/`thinkingToWire` 方言映射纯函数）、`openai_compatible.go`（`OpenAICompatibleClient`、`buildPayload` 三档构造、`chatWithDegradeChain` 400 降级链、schema 注入 `injectSchemaInstruction`、`stripThinkTags`/`extractBalancedJSON`）、`observability.go`（`QueryDegradations` 只读聚合 + `restoreGroup` 事件还原，stats 取小时桶、无桶小时回退按行分组）、`fallback.go`（legacy `AIService`）、`embedding.go`（向量工具）；`backend-go/internal/platform/modelcatalog/modelsdev.go`（models.dev 目录代理：TTL 6h 内存缓存、并发合并、过期兜底、按模型名精确匹配 + vendor 优先）。
- **后端 AI 健康（ai-model-health-gate）**：`backend-go/internal/platform/aihealth/aihealth.go`（启动健康检测 + 自动拉起 + 心跳复检 + 内存快照；`Healthy()`/`GetSnapshot()`/`RunStartupProbe`，快照未就绪 fail-closed；`RouteHealth` 承载 `PrimaryModel`+`Vendor`），见 `flow/scheduler.md` §业务约束 #7 健康门。
- **后端配置/审计**：`internal/models/ai_models.go`（`AIVendor` / `AIModel`（含 display_name/context_window/max_output_tokens/supports_vision/metadata_source）/ `AIRouteModel` + 废弃保留的 `AIProvider` / `AIRouteProvider`，新 `AICallStatsHourly`）、`internal/platform/aisettings/call_log_mode.go`（`ai_call_log_success_mode` 读写 + 进程内缓存）、`backend-go/internal/admin/routes.go`（AI 端点注册，含 `POST /api/ai/models/:id/test`、`GET /api/ai/model-catalog/lookup`）、`backend-go/internal/admin/handler/ai_handler.go`（vendor/model/route/observability 管理端点、`TestAIModel`、`LookupModelMetadata`）、`ai_health_handler.go`（健康快照查询）、`ai_call_log_handler.go`（调用日志/会话查询）、`backend-go/internal/admin/scheduler/job_log_cleanup.go`（日志清理）、`backend-go/internal/platform/database/postgres_migrations.go`（`vendorModelMigration` = `20261005_0001` 两层表建表 + 存量拆解 + 快照；`ai_model_spec_fields_migration.go` = `20261214_0001` 模型规格/来源列幂等加列）、`backend-go/internal/platform/database/ai_call_stats_migration.go`（`20261219_0001`：`ai_call_logs` 改 UNLOGGED + 删死索引 `idx_ai_call_logs_success` + 建 `ai_call_stats_hourly`，`RunOutsideTx`）。
- **消费方**：`internal/reader/service/content_completion_service.go`（`CapabilitySummary`）、`internal/topicgraph/service/`（`CapabilityDigestPolish` 等日报 LLM）、`internal/tagmanagement/service/`（`CapabilityTopicTagging`）、`internal/reader/service/article_translation_service.go`（`CapabilityTopicTagging` + operation `reader.article_translate`，翻译服务；队列 `translation_queue.go`，入队 `article_translation_enqueue.go`，端点 `internal/reader/handler/article_handler.go:TranslateArticle`，审计落 `ai_call_logs`）。
- **前端**：`front/app/features/ai/components/`（AIProviderManagement 主容器（左供应商/模型树 + 右详情）/ AIModelDetail（新，详情表单 + models.dev 填入 + 信息卡）/ VendorDialog / ThinkingLevelSelect / AIRouterCapabilityRoutes / CapabilityListItem / CapabilityDetail / CapabilitySwimlane / ModelPoolStrip / EmbeddingQueuePanel）、`front/app/features/settings/components/`（SettingsWorkspace「AI 模型」分区、SettingsSidebar 未配置红点、SettingsSectionAiHealth + DegradationPanel 降级观测（SettingsSectionAiHealth 新增「调用日志记录」开关小节））、`front/app/features/ai/composables/`（useAIVendors / useAIModels / useAIRoutes）、`front/app/features/settings/composables/useSettingsNavAlerts.ts`（新，侧栏红点静态判定）、`front/app/types/ai.ts`、`front/app/api/aiAdmin.ts`。

## 变更溯源

| 日期 | 变更 | 摘要 | 归档位置 |
|------|------|------|----------|
| 2026-12-19 | async-ai-call-logs-failures-only | `ai_call_logs` 落库改异步批量（有界缓冲 2048 + 单 goroutine 攒批、刷批 10s 超时、缓冲满/失败丢行计 `dropped` + WARN、停服排空 ≤5s）、默认只记失败与非首次尝试即成功的行（成功行按 `ai_call_log_success_mode` off/sampled/all，开关在设置页 AI 健康 tab）、表改 UNLOGGED（迁移 `20261219_0001`）并删死索引 `idx_ai_call_logs_success`（剩 6 个）、新增 logged 小时计数表 `ai_call_stats_hourly` 喂降级观测 stats（无桶小时回退按 `trace_id` 分组），call-logs/sessions/observability 响应带 `success_mode` | [archive/2026-12-19-async-ai-call-logs-failures-only](../../../openspec/changes/archive/2026-12-19-async-ai-call-logs-failures-only/) |
| 2026-12-14 | rework-ai-model-manager-and-nav-badges | 「AI 模型」改主从双栏（左供应商/模型树 + 右模型详情），`ai_models` 新增显示名称 / 上下文窗口 / 最大输出 tokens / 图片输入 / 元数据来源（迁移 `20261214_0001`）；「填入模型信息」按需查 models.dev 目录（后端代理缓存，命中只填草稿、来源 `models_dev`、手改回 `manual`）；新增模型级连通测试 `POST /api/ai/models/:id/test`（**红线 7 的唯一例外**：不写审计）与 `GET /api/ai/model-catalog/lookup`；设置左导航「AI 模型」「能力路由」未配置红点（静态口径、fail-open）。超时仍只在供应商级配置，模型详情只读展示。 | [archive/2026-12-17-rework-ai-model-manager-and-nav-badges](../../../openspec/changes/archive/2026-12-17-rework-ai-model-manager-and-nav-badges/) |
| 2026-12-14 | rework-settings-ia-and-ai-guidance | 能力路由改为三档列表与单条详情，缺配时说明影响；向量换绑保存前确认重算与重建索引。「AI 模型」新增存量维度只读展示，自动拉起开关从「AI 健康」迁入。 | [当前变更](../../../openspec/changes/archive/2026-12-14-rework-settings-ia-and-ai-guidance/) |
| 2026-12-11 | guard-sd-card-io-pressure | `ai_call_logs` 的**保留期不变**（仍 7 天，红线 10），但删除改为分批：≤5000 行/批、批间 2s、总时长上限 10min（超时回剩余量到 `JobResult.Data`）。同时新增 `TRACE_RETENTION_DAYS` 只作用于 `otel_spans`（默认 3 天、上限 30），两表保留期必须分开理解。 | [archive/2026-12-11-guard-sd-card-io-pressure](../../../openspec/changes/archive/2026-12-11-guard-sd-card-io-pressure/) |
| 2026-12-10 | add-feed-auto-translate | `topic_tagging` capability 增一个业务用途：文章翻译（operation `reader.article_translate`，思考档 `off`、不开结构化输出，共享打标路由绑定与 3 并发位，不新增 capability）；翻译 worker 并发 1 且打标有活让路；每次尝试无论成败写 `ai_call_logs` 审计 | [`openspec/changes/archive/2026-12-10-add-feed-auto-translate`](../../../openspec/changes/archive/2026-12-10-add-feed-auto-translate) |
| 2026-11-21 | add-ai-generated-article-detection | capability 枚举由六类扩为七类（新增 `ai_detection`，独立路由与独立默认并发 2，不与 `topic_tagging` 抢位）：供血文章级 AI 生成疑似度判定（operation `tagmanagement.ai_detection`，阈值/样本长度经 `ai_settings` 在线覆盖）；判定走独立 `detection_jobs` 队列，失败只进 `ai_call_logs` 审计、不改文章判定状态、不影响打标 | [`openspec/changes/archive/2026-11-25-add-ai-generated-article-detection`](../../../openspec/changes/archive/2026-11-25-add-ai-generated-article-detection) |
| 2026-11-11 | normalize-event-subject-entities | 实体二判走统一路由 `topic_tagging` capability + 语义化 operation；技术失败不得降级 none、不得新建、不得半写（有限重试耗尽保持未归一）；每次尝试（成败）写 `ai_call_logs` 审计；稳定短身份说明随第一轮同次产出（仅影子态请求） | [`openspec/changes/archive/2026-11-11-normalize-event-subject-entities`](../../../openspec/changes/archive/2026-11-11-normalize-event-subject-entities) |
| 2026-11-06 | enable-unbound-jit-injection | 约束标签辖区补全：补后端漏网目录与前端业务区信号，修 5 条孤儿标签；未激活档编辑路径 JIT 注入见 change（本 flow 无业务行为变更） | [`openspec/changes/archive/2026-11-06-enable-unbound-jit-injection`](../../../openspec/changes/archive/2026-11-06-enable-unbound-jit-injection) |
| 2026-07-05 | ai-call-logging-schema | `AICallLog` 补 4 列（`operation` / `prompt` / `token_usage` / `session_id`），把 prompt 真正落库、补查询 API 与前端视图，让 AI 调用可观测/可回放/可审计 | [`openspec/changes/archive/2026-07-05-ai-call-logging-schema`](../../../openspec/changes/archive/2026-07-05-ai-call-logging-schema) |
| 2026-08-04 | ai-model-health-gate | AI provider 增 `model_kind`（llm/embedding）区分 + `start_command`（本地模型自动拉起配置）；路由绑定按 capability 校验 provider 类型（embedding 路由只接 embedding provider，llm 路由只接 llm），冲突拒绝；启动探针与健康门禁见 scheduler 流程 | [`openspec/changes/archive/2026-08-04-ai-model-health-gate`](../../../openspec/changes/archive/2026-08-04-ai-model-health-gate) |
| 2026-08-21 | nightly-throughput-embedding-cache-parallel-crawl | `Router.Embed` 增持久化缓存（白名单制，仅 `tagmanagement.embedding`；TTL 14 天，命中不占信号量，`ai_call_logs` 记 cache_hit）；firecrawl 队列串行→3 worker 并行（atomic 计数+500ms 限速），夜间窗口吞吐 ×3 | [`openspec/changes/archive/2026-08-21-nightly-throughput-embedding-cache-parallel-crawl`](../../../openspec/changes/archive/2026-08-21-nightly-throughput-embedding-cache-parallel-crawl) |
| 2026-08-31 | optimize-pg-storage | 缓存 embedding 列 jsonb→bytea（float32 小端字节流，~31.5KB→~10KB/行，存量无损预迁移）；tracing 默认采样 1.0→0.05（`TRACE_SAMPLE_RATIO` 可调，otel_spans 日增降 ~96%）；docker-compose autovacuum 调优 | [`openspec/changes/archive/2026-08-31-optimize-pg-storage`](../../../openspec/changes/archive/2026-08-31-optimize-pg-storage) |
| 2026-09-04 | constraint-declaration-redline | 约束节红线句格式化：本域「业务约束与不变量」节每条约束改写为首行加粗自含红线句 + 细节跟后（语义不变），declaration 注入降为红线层（上线后实测 bytes 降约 60%），细节层经关键词/JIT 全节注入按需补全；本域为格式改写，无业务行为变更 | [`openspec/changes/archive/2026-09-04-constraint-declaration-redline`](../../../openspec/changes/archive/2026-09-04-constraint-declaration-redline) |
| 2026-09-16 | ai-health-heartbeat-reprobe | 健康快照从「健康即停探测」改为双向心跳：每 60s 无条件复检、连续 2 次失败降级 not healthy、单次探通恢复；分析门禁（IsPaused）随快照降级自动暂停任务，AI 调用侧（airouter）行为不变 | [`openspec/changes/archive/2026-09-16-ai-health-heartbeat-reprobe`](../../../openspec/changes/archive/2026-09-16-ai-health-heartbeat-reprobe) |
| 2026-09-19 | fix-ai-call-log-token-usage | `token_usage` 自上线首次真实生效：`TokenUsage.UnmarshalJSON` 双键族解析（OpenAI 兼容标准键 `prompt_tokens` 等为准，兼容历史存储键），存储 jsonb 形状不变；embedding 调用补齐 usage 解析→`EmbeddingResult.Usage`→LogCall 管道，缓存命中记 NULL、失败/无 usage 块不落全零 | [`openspec/changes/archive/2026-09-19-fix-ai-call-log-token-usage`](../../../openspec/changes/archive/2026-09-19-fix-ai-call-log-token-usage) |
| 2026-09-19 | merge-tag-extraction-branches | mono 打标双分支提取合并为单次调用双数组：`tagmanagement.extractor_enhanced` 每篇文章调用数 2→1、prefill 减半（~950 篇/晚 → 1890→950 次），晚间批处理打标段墙钟预期压缩 ~35-45%；airouter `topic_tagging` capability 吞吐画像随之变化，观测口径见 ai_call_logs `meta.operation=tag_extraction_merged` | [`openspec/changes/archive/2026-09-19-merge-tag-extraction-branches`](../../../openspec/changes/archive/2026-09-19-merge-tag-extraction-branches) |
| 2026-09-23 | fix-provider-delete-route-deadlock | Provider 删除从「挂线路即 409 拒绝」改为单事务级联解绑（先删 `ai_route_provider` 关联再删 provider，响应带解绑数）；被摘空线路保留、调用走既有无 provider 报错；前端删除按钮移除挂线路 disabled（原禁用致级联解绑在 UI 上点不到）、行内提示改解绑告知、确认弹窗换全局 `useConfirm`/`AppConfirmDialog` | [`openspec/changes/archive/2026-09-23-fix-provider-delete-route-deadlock`](../../../openspec/changes/archive/2026-09-23-fix-provider-delete-route-deadlock) |
| 2026-09-26 | daily-report-margin-notes | `open_notebook` capability 首个业务绑定生效：日报页边注问答（operation `daily_report.margin_note_qa`，JSONMode 单次调用产出 answer/cited_article_ids/terms/web_sources，cited 与 web_sources 双白名单校验、搜索失败静默降级）；配置键 `searxng_config`（endpoint+enabled，DB>env>config.yaml）对齐 bocha_config 动态现读语义 | [`openspec/changes/archive/2026-09-26-daily-report-margin-notes`](../../../openspec/changes/archive/2026-09-26-daily-report-margin-notes) |
| 2026-10 | ai-provider-model-overhaul | vendor/model 两层注册表取代 ai_providers 单层（迁移 `20261005_0001` 拆解停写、快照落 data/）：思考七档（四级解析+按模型支持度钳制+四方言 wire 映射+输出清理跟随生效档）、结构化输出三档构造 + 400 同尝试三档降级链（每档一行审计、`structured_stage` 还原方向）+ 解析纠错、模型清单刷新（stale 不删）、降级观测纯读面板（trace_id 分组统计+事件流）、admin API 面 vendors/models/routes/observability 全量替换 providers 端点、健康快照字段 primary_model+vendor | [`openspec/changes/archive/2026-09-29-ai-provider-model-overhaul`](../../../openspec/changes/archive/2026-09-29-ai-provider-model-overhaul)（2026-10 实施完成，2026-09-29 归档） |
| 2026-10-01 | fix-deepseek-thinking-empty-response | DeepSeek 空 content 事故根因修复：推理模型思考烧满 max_tokens 总预算致 content 空（finish_reason=length）→空响应降级烧钱。`deepseek-flash` 模型级+digest_polish 绑定级思考档改 `off`（v4-pro 保留思考）；失败行记账补强——`ProviderError` 携带 `Usage`/`FinishReason` 可选载荷，HTTP 200 带 usage 块的失败（empty_response/parse_error）落库 token_usage（含 reasoning 可选键）且 snippet 带 `finish_reason=` 前缀，空思考烧掉的钱在账上直接可见；运维约定见约束 #17/#18。**部署后量化（2026-10-02）**：当晚 21:06 日报全版面 DeepSeek 零失败零降级，对照前夜同管线失败 157 行（empty_response，qwen 降级接管） | [`openspec/changes/archive/2026-10-02-fix-deepseek-thinking-empty-response`](../../../openspec/changes/archive/2026-10-02-fix-deepseek-thinking-empty-response) |
