
## 本地模型自动拉起调用链（start_command 语义）
<!-- goal: G2 -->

链路：runtime.StartRuntime（internal/app/runtime.go:113-123）→ aisettings.LoadAutoStartModelsConfig()（ai_settings key `auto_start_models`，默认 false，internal/platform/aisettings/config_store.go:435-455）→ aihealth.RunStartupProbe(ctx, airouter.NewStore(DB), autoStart) 一次性 + aihealth.StartPeriodicReprobe（每 tick 重读开关，默认 60s）。
在 aihealth.runProbeLocked（aihealth.go:318-425）内，仅对每条 enabled 路由的「首位可用绑定」模型所属 vendor 探测：probeFn = airouter.TestVendorConnection（GET {base_url}/models，零 token，超时 vendor.timeout_seconds，默认 15s）。不可达 && autoStart && vendor.StartCommand 非空 时调 launchFn(vendor.StartCommand)。
start_command 语义：纯 shell 字符串，非 argv、无占位符/环境变量插值（后端不做任何替换）。defaultLaunch（launch_unix.go:17）`sh -c <cmd>` + SysProcAttr{Setsid:true} + Process.Release；Windows 走 `cmd /c`。fire-and-forget，不记 PID、不杀进程、不托管生命周期。
就绪探测：launch 成功后 pollProbe 轮询 probeFn，probePollTimeout=45s / probePollInterval=2s（aihealth.go:47-50）。冷却：launchCooldown=10min（recordLaunch/recentlyLaunched，进程内 map[uint]time.Time，不落库）——冷却期内跳过 re-launch 只继续轮询。
失败反馈：仅进程内日志 + 写进内存快照 RouteHealth.Error（"launch failed: ..."）/ LaunchedByBackend；快照不持久化。前端从 GET /api/ai/health（GetAIHealth）读快照，另有 PUT /api/ai/health/auto-start-models 切总开关、POST /api/ai/health/reprobe 手动重探。
测试：internal/platform/aihealth/aihealth_test.go、aihealth_launch_guard_test.go、heartbeat_degrade_test.go、reprobe_test.go。

**引用**：backend-go/internal/platform/aihealth/aihealth.go:runProbeLocked、backend-go/internal/platform/aihealth/launch_unix.go:defaultLaunch、backend-go/internal/app/runtime.go:StartRuntime、backend-go/internal/platform/aisettings/config_store.go:LoadAutoStartModelsConfig、backend-go/internal/platform/airouter/store_vendor.go:TestVendorConnection

<!-- pinned 2026-12-17T03:29:30Z -->

## vendor/model 注册表 API 字段与幂等创建约定
<!-- goal: G2 -->

模型：internal/models/ai_models.go:92 AIVendor{ID,Name(uniqueIndex,size100),PresetID,ProviderType(size50 注释 openai_compatible|ollama),BaseURL(size500),APIKey(text),TimeoutSeconds,StartCommand(text, 空=外部托管),ThinkingDialect(qwen-chat-template|deepseek|reasoning-effort|none),StructuredOutput(json_schema|json_object|none),LegacyProviderID,Enabled}；AIModel{VendorID+Name 复合唯一索引 idx_ai_models_vendor_name,DisplayName,ContextWindow,MaxOutputTokens,ModelKind(llm|embedding),ThinkingLevel(七档,embedding 恒 NULL),Enabled,Status(ok|stale),LastSeenAt,MetadataSource}。
Store 方法（internal/platform/airouter/store_vendor.go）：
- CreateVendor(v *models.AIVendor) error（:269）→ normalizeVendor（:213）：trim、Name/BaseURL 必填否则 "vendor fields are incomplete"；ProviderType 空默认 openai_compatible；TimeoutSeconds<=0 默认 600；ThinkingDialect 空→"none"；StructuredOutput 空→"json_schema"；BaseURL 仅 TrimRight("/")，无 scheme/可达性校验。唯一性：仅 name 全局唯一（checkVendorNameAvailable → 冲突返回 fmt.Errorf("vendor name %q already exists")）。base_url 不唯一、不去重（幂等创建须调用方按 name 查）。
- UpdateVendor(v, clearAPIKey)（:281）：同 normalize；APIKey 空串沿用已存值；改名校验排除自身。
- UpsertModel(m)（:349）：model_kind 必须 llm|embedding；ThinkingLevel 走 IsValidThinkingLevel；embedding 不能配思考档；embedding 要求 hostIsLocal(vendor.BaseURL)（localhost/127.0.0.0/8/::1/RFC1918 才放行，否则报「云端 vendor 不能配置 embedding 模型」）；同 vendor 下 name 唯一。context_window/max_output_tokens：0=清除、负数拒绝、max_output>context 拒绝。
- RefreshVendorModels(ctx, vendorID, fetch)（:461）：fetch 返回 /models 的 id 列表；新名字 INSERT 且 Enabled=false、kind=llm、status=ok；已有且可见更新 last_seen_at，stale→ok；库内有清单无 → status=stale 不删；fetch 失败库内零改动。
HTTP：internal/admin/routes.go 组 /api/ai：POST /vendors（CreateAIVendor，handler/ai_handler.go:146 —— 创建后自动调一次 RefreshVendorModels，刷新失败不回滚，200 带 models_refreshed:false+refresh_error；refresh_err 时 HTTP 200）、POST /vendors/:id/models/refresh（RefreshAIVendorModels :286，失败返回 502）、POST /vendors/:id/test、POST /vendors/test（TestAIVendorInline）。请求体 UpsertVendorRequest{name,preset_id,provider_type,base_url,api_key,timeout_seconds,start_command,thinking_dialect,structured_output,enabled,clear_api_key,clear_start_command}；start_command 只回传布尔 start_command_configured（ai_handler.go:91），更新时空串=沿用、clear_start_command=true 才清空。
model id 来源：/models 响应解析出的 id 字符串（TestVendorConnection/Refresh 的 names）——即模型名，也是 AIModel.Name。

**引用**：backend-go/internal/models/ai_models.go:AIVendor、backend-go/internal/platform/airouter/store_vendor.go:CreateVendor、backend-go/internal/platform/airouter/store_vendor.go:RefreshVendorModels、backend-go/internal/admin/handler/ai_handler.go:CreateAIVendor、backend-go/internal/admin/routes.go

<!-- pinned 2026-12-17T03:29:44Z -->

## 长任务与进度推送现有通道（WS hub + SSE 先例 + scheduler）
<!-- goal: G1 -->

① WebSocket 单例 hub：internal/platform/ws/hub.go —— GetHub()（:145）单例，BroadcastRaw([]byte)（:202）向所有连接广播；路由 r.GET("/ws", ws.HandleWebSocket)（internal/app/router.go:58，主 router 非 /api 组）。事件消息均为「结构体带 Type 字段 + json.Marshal + BroadcastRaw」模式（例：ws.TagCompletedMessage/FirecrawlProgressMessage/OrganizeProgressMessage 冒号 :38-140；发布点：tag_queue.go:357/375、notification/service.go:251、scheduler/job_firecrawl.go:322、reader/service/translation_queue.go:252 等）。前端订阅：app/composables/useEventStream.ts —— 单例 WebSocket（url = getApiOrigin() 换 ws + '/ws'），on(type, handler) 引用计数、指数退避重连（1s→30s×1.5），按消息 type 分发；无内建请求-响应或按连接鉴权，只有广播。
② SSE 先例（更贴近「单任务进度流」）：internal/tagmanagement/handler/tag_merge_preview_handler.go:321 ScanStreamHandler / :361 EvaluateStreamHandler —— 设 Content-Type: text/event-stream + Cache-Control no-cache + Connection keep-alive，service.WaitForScanChannel(ctx) 拿 channel，c.Stream(func(w) bool{ 从 channel 收 msg → c.SSEvent("progress", msg) })。前端对应 app/features/tags/composables/useTagMergePreview.ts:103/114（api.createEvaluateEventSource → new EventSource(`${origin}/api/.../stream`)）；前端 API 封装见 app/api/tagMergePreview.ts:50-80。配套：POST /scan 触发返回 202 + 409（已在跑）；压缩中间件 internal/platform/middleware/compress.go:24 已识别 text/event-stream，且 :104 对带 Range 的请求跳过压缩。
③ scheduler：internal/platform/scheduler（base.go:Config/BaseScheduler/JobFunc/JobResult/StatusDetailFunc/TaskPersistence），registry.go:38 Register(name, s) 重名 panic；仅提供 /api/schedulers/status 与触发/改间隔端点，**没有任务进度端点**；长任务自身状态靠 DB 表（如 tag job 表、翻译作业表）或内存。
④ HTTP 文件下载/断点续传：**未找到**现成实现。全仓无 Content-Range / Range 续传下载、无模型/权重下载器（grep "Content-Range"、`resume` 下载相关、`io.Copy(` 命中仅 imageproxy/handler.go:160/211 的反向代理与落盘缓存、runtime.go:807 的 io.Discard）。可参考：internal/platform/modelcatalog/modelsdev.go:204 fetch（httpclient + 解析 JSON，带 TTL cache）。
⑤ Redis：**未找到**——backend-go 下 grep "redis" 零命中，go.mod 无 redis 依赖，config 无 Redis 配置。当前无 Redis 可用。
判断：给前端推下载进度最省事的可复用通道 = WS hub BroadcastRaw + 前端 useEventStream.on(type)（与 tag/firecrawl 进度同构，广播型进度够用）；若要「按任务查询/断线补状态」则用 SSE 先例（handler c.Stream + service 内存 channel）或最简单的 GET 状态端点轮询。

**引用**：backend-go/internal/platform/ws/hub.go:GetHub、backend-go/internal/platform/ws/hub.go:BroadcastRaw、front/app/composables/useEventStream.ts、backend-go/internal/tagmanagement/handler/tag_merge_preview_handler.go:ScanStreamHandler、backend-go/internal/platform/scheduler/base.go:BaseScheduler

<!-- pinned 2026-12-17T03:31:25Z -->

## AI 模型页空态与导航红点约定
<!-- goal: G2 -->

空态：front/app/features/ai/components/AIProviderManagement.vue
- 顶层结构 `<div class="ai-page">`：AppSectionHeader（title="AI 模型"，右上「新增供应商」按钮）→ `.ai-toolbar`（含「自动拉起本地模型」AppToggle，读/写 GET|PUT /api/ai/health[/auto-start-models]，错误时 AppButton 重试；内含 <EmbeddingDimension />）→ 空态或主从分栏。
- 空态判定 `showEmptyPage`（:57）= `!initialLoading && !listError && vendors.length === 0`；渲染 `<div v-if="showEmptyPage" class="empty-state">`（:398-402）：mdi:brain 图标 + `<p>还没有供应商</p>` + `<p class="empty-hint">点击右上角「新增供应商」，启用模型后即可在「能力路由」中绑定</p>`。这是挂「零配置引导卡」的天然位置（就在 .ai-toolbar 下方）。
- 零模型但有供应商：树顶部 `<p v-if="models.length === 0" class="hint-box">还没有模型</p>`（:425）、每个 vendor 组内也有同款 hint（:457）；右栏无选中模型时 `empty-state--inline`（:485，「还没有可选模型，刷新供应商模型列表后可在此编辑」）。
- 数据源 composables：useAIVendors / useAIModels / useAIRoutes（../composables/）；`emit('changed')` 在增删改后触发；`reload()` :351、onMounted :357。
- 预设：front/app/features/ai/presets.ts AI_VENDOR_PRESETS 含 ollama（provider_type=ollama，base_url http://localhost:11434/v1，isLocal）与 llamacpp（provider_type=openai_compatible，base_url http://10.11.12.111:8080/v1，thinkingDialect=qwen-chat-template，structuredOutput=json_schema，isLocal）；分组 PRESET_GROUPS 含 'local'；isLocalBaseUrl() 镜像后端 hostIsLocal。

红点：front/app/features/settings/composables/useSettingsNavAlerts.ts
- SettingsNavAlertMap 只有两个 key：'ai-providers' | 'capability-routes'（导航项 id 即 settings section key；SettingsWorkspace.vue:49 ai-providers label「AI 模型」、:50 capability-routes）。 
- ai-providers 红点口径（computeAlerts :45）：`!models.some(m => m.usable === true)` —— 来源 GET /api/ai/models；usable 由后端 modelPayload 计算 `m.Enabled && m.Status == ok && vendor.Enabled`（internal/admin/handler/ai_handler.go:406；前端类型 app/types/ai.ts:110 `usable?: boolean`）。
- capability-routes 口径：必填(embedding/topic_tagging)+关键(digest_polish) 任一能力在 GET /ai/routes 中 route_models 为空（ALERT_CAPABILITIES 来自 useAIRoutes.routeTiers）。
- 刷新时机：SettingsWorkspace.vue:64 创建，:73 / :97 / :101 调 `navAlerts.refresh()`（进入工作区、切换 section、子组件 changed 事件）；loading 或请求失败 fail-open（visibleAlerts 全 false）；requestSeq 防竞态。不探测实时健康。

**引用**：front/app/features/ai/components/AIProviderManagement.vue:showEmptyPage、front/app/features/settings/composables/useSettingsNavAlerts.ts:useSettingsNavAlerts、front/app/features/ai/presets.ts:AI_VENDOR_PRESETS、backend-go/internal/admin/handler/ai_handler.go:modelPayload

<!-- pinned 2026-12-17T03:32:17Z -->

## 配置与磁盘目录约定（数据根、模型目录、备份/排除、磁盘空间）
<!-- goal: G1 -->

配置：backend-go/internal/platform/config/config.go（viper + 环境变量覆盖，默认值在 :159-210）。
- **没有** model_dir / models_dir / llama 二进制路径 / 下载源相关 key（grep "model_dir|ModelDir|BinDir|gguf" 零命中）。
- 唯一存储类 key：`storage.icon_dir` 默认 `"data/icons"`（:183，环境变量 STORAGE_ICON_DIR）；其余硬编码默认 `data/image-cache`（internal/platform/imageproxy/cache.go:26）、`data/icons`（internal/reader/service/icon_store.go:28）。
- 数据根（本地数据目录）不是 config.go 管：internal/platform/localpg/paths.go:11 `ResolveDataDir()` —— 环境变量 `SYNTOPICA_DATA_DIR` 优先，Windows 回落 `%LOCALAPPDATA%\Syntopica`，否则 `~/.syntopica`；只用在内嵌 PG 边车（cmd/server/main.go:46-53,135）；`ResolveBinDir()` 用 `SYNTOPICA_PG_BIN` 或 exe 同目录 `pgsql/bin`。文档口径 docs/reference/configuration.md:19。
- **模型与 llama 二进制的既有落盘约定（来自文档/历史事实，不在 config.go）**：模型 `~/.syntopica/models/*.gguf`，llama.cpp 可执行 `~/.syntopica/bin/llama/`（docs/srs/syntopica-client/iter0-findings.md:385；docs/research/hosted-pool-client-architecture/explore-findings.md:199 有既有 systemd 服务 ExecStart `~/.syntopica/bin/llama serve --model ~/.syntopica/models/Qwen3-Embedding-4B-Q6_K.gguf ... --port 8808`）。仓库内唯一引用路径常量：embedding_model_column_width_test.go:32 `/home/zanebono/.syntopica/models/Qwen3-Embedding-4B-Q6_K.gguf`（61 字符，见下条）。
- ⚠️ 关键约束：本地 llama.cpp 的**模型「名字」是 GGUF 文件绝对路径**（llama-server /v1/models 返回文件路径作 id），ai_models.name 上限 VARCHAR(100)（internal/platform/database/postgres_migrations.go:4648 附近注释 + embedding_model_column_width_test.go:16-32）。向导生成 vendor/models 时 model name 很可能就是绝对路径，必须 ≤100 字符。
- 已验证的端口/命令范式（docs/reference/deployment.md:595-630）：文本 `llama-server -m model/Qwen3.5-*-UD-Q6*.gguf -c 49152 -ngl 999 --port 8080 --host 0.0.0.0 --jinja --reasoning-format deepseek ...`；embedding `llama-server -m model/Qwen3-Embedding-4B-Q6_K.gguf -c 8192 --embeddings --pooling mean --host 0.0.0.0 --port 8081`；同文档有「显存参考」表（4GB/6-8GB/12GB 对应模型档位）。
- `./data/` 与备份：scripts/deploy/deploy-remote.sh:61,166 rsync `--exclude 'data/'`（同 .gitignore 口径，另有 backups/、logs/）；备份脚本 scripts/db/backup-key-tables.sh 只 dump PostgreSQL 到 `backups/pg-key-*.dump`（:40-44,277），**不备份 data/**（即 `data/` 下的大文件不受备份；`~/.syntopica/` 更不在其中）。
- 磁盘空间：Go 侧 **未找到** syscall.Statfs/disk free 工具（grep Statfs 零命中）。shell 侧有 `df -B1 --output=size,avail` 用法：scripts/harness/sd-card-io-guard.sh:255、scripts/deploy/sync-demo-weekly.sh:73（可作为「下载前查剩余空间」的参照写法）。

**引用**：backend-go/internal/platform/config/config.go、backend-go/internal/platform/localpg/paths.go:ResolveDataDir、backend-go/internal/platform/database/postgres_migrations.go:embeddingModelColumnWidthMigration、docs/reference/deployment.md、scripts/db/backup-key-tables.sh

<!-- pinned 2026-12-17T03:33:50Z -->

## 测试约定（后端 handler/airouter/aihealth 与前端组件测试指针）
<!-- goal: none -->

后端：
- internal/admin/handler/ai_handler_test.go —— 标准套路：`setupAIAdminTestDB(t)` 用 `glebarez/sqlite` 内存库（`file:<t.Name()>?mode=memory&cache=shared`）+ gorm AutoMigrate 模型集合，并赋值 `database.DB`、`repository.InitRepository(db)`；`invokeHandler(t, gin.HandlerFunc, method, path, params, body)` 用 `httptest.NewRecorder()` + `gin.CreateTestContext` 直调 handler（不起 router）；假上游用 `httptest.NewServer(http.HandlerFunc(...))`（:144/169/284/308/329 等）返回 `/models` JSON。
- internal/platform/airouter/store_vendor_test.go —— store 层 CRUD/Refresh 契约（用 sqlite 同模式或 testutil）；`TestVendorConnection` 假上游见 internal/platform/airouter/model_connection_test.go:24-32（读 body + 丢弃）。
- internal/platform/aihealth/aihealth_test.go / aihealth_launch_guard_test.go / heartbeat_degrade_test.go / reprobe_test.go —— 用包级 seam 替换副作用：`SetProbeFnForTest`、`launchFn`（var，测试可替换计次 `launchCalled`）、`reprobeInterval`/`degradeFailures`/`launchCooldown`/`listRoutesRetryInterval` 都是 var 可缩小；`SetSnapshotForTest`、`resetSnapshot`；seedVendorModel helper（aihealth_test.go:544+，例：`seedVendorModel(t, db, "emb-local", "embedding", "llama-server --port 8081", true)`）。无真实 sleep、无真实网络。
- 时钟：internal/platform/modelcatalog 通过 `WithClock(now func() time.Time)` / `WithHTTPClient` / `WithBaseURL` 注入（modelsdev.go:110-118）——这是项目里「假时间 + 假上游」的典型构造器选项式写法；aihealth/airouter 未见 clock 注入（用真实 time + 可缩 var）。
前端 vitest（front/）：
- app/features/ai/components/AIProviderManagement.test.ts —— `mount(AIProviderManagement, ...)`（:40 起）+ `createRouter/createMemoryHistory` + `flushPromises`；模块 mock 用 `vi.hoisted` + `vi.mock('~/api', () => ({ useAIAdminApi: () => admin }))`，`vi.mock('@iconify/vue')` stub 掉 Icon，mock 三个 composable（useAIVendors/useAIModels/useAIRoutes）与子组件/useConfirm/useNotify。共 21 个 it，已覆盖空态、自动拉起开关等。
- app/features/ai/components/VendorDialog.test.ts（含 start_command / clear_start_command 用例 :301-314）、front/app/features/ai/composables/useAIVendors.test.ts（请求体透传 :82-105）、front/app/features/ai/presets.test.ts（预设锚点断言）。

**引用**：backend-go/internal/admin/handler/ai_handler_test.go:setupAIAdminTestDB、backend-go/internal/platform/aihealth/aihealth_test.go、backend-go/internal/platform/modelcatalog/modelsdev.go:WithClock、front/app/features/ai/components/AIProviderManagement.test.ts、front/app/features/ai/components/VendorDialog.test.ts

<!-- pinned 2026-12-17T03:34:05Z -->

## 显存探测缺口与向导落库/收尾可用挂点
<!-- goal: G2 -->

① 显存探测：**未找到**任何 GPU/VRAM 探测实现 —— 全仓 grep `nvidia-smi|vram|VRAM|显存|lspci|cuda`（backend-go/internal、front/app、scripts）零命中；前端只有 WebGL 可用性检测（app/features/tags/components/TopicDetectiveWall.client.vue:93 hasWebGL），不要误当显存来源。即「显存自动探测」需新写；文档侧仅有静态参考表（docs/reference/deployment.md 显存参考 4GB/6-8GB/12GB 对应模型档位）。
② 持久化挂点：ai_settings 表（internal/models/ai_models.go:8 AISettings{Key unique size100, Value text(JSON), Description size200}），读写 helper internal/platform/aisettings/config_store.go:58 loadConfigByKey / :81 saveConfigByKey（key 常量风格见 :35 `const autoStartModelsKey = "auto_start_models"`；Load/Save 成对函数 :435/:450）。适合放向导自己的状态（如下载进度/显存探测结果/向导是否已完成），无需新增表；系统级 ai_settings 端点：GET/POST /api/ai/settings（GetSettings/SaveSettings）。
③ 收尾「拉起」：POST /api/ai/health/reprobe → handler ReprobeAIHealth（internal/admin/handler/ai_health_handler.go:93）读 auto_start_models 开关后 aihealth.TryStartProbe(background ctx, store, autoStart)：已在跑则 triggered=false/skipped=true（不排队），否则异步跑一轮「探测→不可达且有 start_command 就 launch→轮询 45s」。GET /api/ai/health 返回 {healthy, checked_at(autoStart...), auto_start_models, routes[{route_name,capability,primary_model,vendor,model_kind,reachable,launched_by_backend,last_checked,error}]}。→ 向导建完 vendor/model 后调 reprobe 即可触发拉起，前端轮询 /health 读进度/结果（或走 WS）。
④ 路由绑定（若向导要顺手绑能力）：PUT /api/ai/routes/:capability → handler UpdateAIRoute（ai_handler.go:601），body {name,description,max_concurrency,enabled,bindings:[{model_id,thinking_level}]}；校验（model_kind 与 capability 匹配、embedding 不得带思考档）在 store.UpsertRouteModels（airouter/store_vendor.go:120），错误文案原样 400 透传前端 toast。注意：能力路由红点（capability-routes）以 embedding/topic_tagging/digest_polish 是否绑定为空判定（见「AI 模型页空态与导航红点约定」）。

**引用**：backend-go/internal/platform/aisettings/config_store.go:loadConfigByKey、backend-go/internal/admin/handler/ai_health_handler.go:ReprobeAIHealth、backend-go/internal/admin/handler/ai_handler.go:UpdateAIRoute、backend-go/internal/platform/airouter/store_vendor.go:UpsertRouteModels、backend-go/internal/models/ai_models.go:AISettings

<!-- pinned 2026-12-17T03:34:50Z -->

## 前端 WS 事件订阅接入点约定（新增事件类型的接法）
<!-- goal: G1 -->

订阅机制：front/app/composables/useEventStream.ts —— onmessage 时 `JSON.parse(event.data)` 取 `msg.type`，命中 handlers map 就分发（:90-110），即**后端广播消息必须自带 type 字段**，且一个连接只建一次（getApiOrigin 换 ws + '/ws'，引用计数归零断开）。
事件名常量单一来源：front/app/utils/eventTypes.ts `EVENT_TYPES`（含 TAG_COMPLETED / FIRECRAWL_PROGRESS / DAILY_REPORT_PROGRESS / SCAN_PROGRESS / NOTIFICATION 等）——新增下载进度事件应在此加一个 key，后端广播的 type 字符串与之逐字一致。
既有消费者范例：front/app/features/articles/composables/useTagWebSocket.ts:53（`stream.on<T>(EVENT_TYPES.X, handler)` + 返回 unsubscribe，组件卸载时调）；front/app/features/tags/composables/useRadarPipelineStatus.ts:531；front/app/composables/useDailyReportProgress.ts:10。
SSE 侧（如选 SSE 而非 WS）：front/app/api/tagMergePreview.ts:50-80 用 `new EventSource(`${origin}/api/.../stream`)`（origin 来自 ~/utils/api）；消费方 front/app/features/tags/composables/useTagMergePreview.ts:103/114。
注意：WS 是全域广播、无鉴权、无按任务过滤（详见「长任务与进度推送现有通道」）；SSE 端点需经 /api 前缀（router.go 挂载）。

**引用**：front/app/composables/useEventStream.ts、front/app/utils/eventTypes.ts、front/app/features/articles/composables/useTagWebSocket.ts:useTagWebSocket、front/app/api/tagMergePreview.ts

<!-- pinned 2026-12-17T03:35:25Z -->
