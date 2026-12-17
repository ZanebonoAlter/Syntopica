# rework-ai-model-manager-and-nav-badges · Design

## Context

动机见 `proposal.md`「Why」。现状约束：

- `ai_models` 只有 `name / model_kind / thinking_level / supports_xhigh_max / enabled / status / last_seen_at` 一组字段（`backend-go/internal/models/ai_models.go` `AIModel`）；模型更新走 `PUT /api/ai/models/:id`（`admin/handler/ai_handler.go` `UpdateAIModel` + `UpdateModelRequest`），持久化最终落到 `airouter.Store.UpsertModel`（`platform/airouter/store_vendor.go`）。
- 模型清单刷新 `Store.RefreshVendorModels` 只 `Updates(last_seen_at, status)`，天然不会覆盖其它列（新增字段无需改动刷新路径，只需测试锁住这条不变量）。
- AI 模型页当前是 `AIProviderManagement.vue` + 供应商卡片 `VendorCard.vue`（展开五行模型表），三态与 `VendorDialog`、`EmbeddingDimension`、自动拉起开关都在；仓库没有模型详情组件。
- 设置左导航是 `SettingsWorkspace.vue` 的 `sections` 数组 → `SettingsSidebar.vue` 渲染，`SectionMeta` 没有任何告警字段；仓库无 `AppBadge`，局部 dot 先例是 `NotificationBell.vue`。
- 能力三档表只在前端 `front/app/features/ai/composables/useAIRoutes.ts`（必填 = embedding + topic_tagging；关键 = digest_polish；其余可选）。后端只有 `aihealth.go` 的 `coreHealthCapabilities`。
- 模型元数据（上下文窗口 / 输出上限 / 图片输入）目前无数据源、靠手填；pi-web 通过 models.dev 公共目录（`https://models.dev/api.json`，约 7MB JSON / gzip 约 0.6MB）的「填入模型信息」导入。Syntopica 需要后端代理+缓存，避免浏览器直连跨域、每次拉大文件，并保留手填兜底。
- 数据库版本化迁移在 `backend-go/internal/platform/database/postgres_migrations.go` 的 `migrations` 注册链 + 独立 `*_migration.go` 文件（参照 `margin_notes_web_sources_migration.go` 的幂等 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 写法）。
- 新增字段本轮只落库与展示，不进 `airouter` 的请求参数、健康判定或绑定候选门槛。

## Goals / Non-Goals

**Goals**（契约见 `specs/ai-vendor-model/spec.md`、`specs/settings-workspace/spec.md`）

- `ai_models` 四个新字段（`display_name` / `context_window` / `max_output_tokens` / `supports_vision`）可读可改、有校验、刷新不丢；`metadata_source` 记录来源（`manual` / `models_dev`）。
- 模型级测试端点 `POST /api/ai/models/:id/test`。
- models.dev 元数据查询端点 `GET /api/ai/model-catalog/lookup`（后端代理+缓存）；模型详情「填入模型信息」按钮与来源展示。
- AI 模型页主从双栏 + 模型详情表单 + 供应商操作 popover；选中模型由 URL `model` 承载。
- 设置左导航「AI 模型」「能力路由」静态未配置红点，保存后即时更新。

**Non-Goals**

- 不做 ModelScope 下载 / 显存探测 / 一键启动引导（`add-local-model-bootstrap-wizard`）。
- 不做价格字段、模型级删除、手工新增模型、全局主侧栏红点。
- 不改 `airouter` 调用行为（`context_window` / `max_output_tokens` 不参与请求构造或健康判定）。
- 不改连接层架构：不引入 SSE / streaming；不搬 pi-web 的模型级高级覆盖（Base URL 覆盖 / API 覆盖 / Headers / 图片大小上限 / 兼容性开关 / 思考等级映射）；超时沿用供应商级，只有模型测试接口加 30 秒上限。
- 不做 models.dev 批量/定时自动导入，不在刷新供应商清单时自动覆盖模型元数据；仅用户点「填入模型信息」按需查询。

## Decisions

### D0. 前端 API client 尊重 HTTP 200 + `success=false` 业务失败语义

- **结论**：`front/app/api/client.ts` 在 HTTP 2xx 且响应体 `success === false` 时返回 `success=false`（透传 `error` / `message` / `data` 与顶层额外字段），不再伪造成 `success=true`。既有 `/ai/vendors/:id/test`、`/ai/vendors/test` 与新增 `/ai/models/:id/test` 都用这个约定表达「测试失败是业务结果而非服务端错误」，之前的 client 会把这类响应包装成成功，调用方按 `res.success` 分支处理才真正生效。
- **落点**：front/app/api/client.ts:ApiClient.request、front/app/api/client.test.ts
- **取舍**：不在每个调用点单独判 body（容易漏）；不改后端改用 5xx（与既有供应商测试接口语义不一致、会被当成网络错误）。

### D1. 新字段采用可空列 + 「空串 / 0 = 清除」语义

- **结论**：`ai_models` 加 `display_name`（可空文本）、`context_window`（可空 int）、`max_output_tokens`（可空 int）、`supports_vision`（bool default false）、`metadata_source`（varchar(32) default `manual`）。`UpdateModelRequest` 用指针字段：`display_name` 空串=清除，`context_window` / `max_output_tokens` 传 `0`=清除，正数=设置；`supports_vision` 为 `*bool`；`metadata_source` 为 `*string`，缺省或空串保持原值，仅允许 `manual` / `models_dev`。与既有 `thinking_level`（空串=清除）约定同构。
- **落点**：backend-go/internal/admin/handler/ai_handler.go:UpdateModelRequest
- **取舍**：不做 PATCH 缺省 vs null 的三态合并语义（要自定义可空包装类型），前端表单整表单提交，`0/空串=清除` 足够且与现有接口一致。

### D2. 版本化迁移幂等加列，不依赖 AutoMigrate

- **结论**：新增迁移 `20261214_0001`，独立文件 `ai_model_spec_fields_migration.go`，`ALTER TABLE ai_models ADD COLUMN IF NOT EXISTS ...`（`display_name VARCHAR(200)`、`context_window INTEGER`、`max_output_tokens INTEGER`、`supports_vision BOOLEAN NOT NULL DEFAULT FALSE`、`metadata_source VARCHAR(32) NOT NULL DEFAULT 'manual'`），并用既有 `ensureNotNullDefault` 收口（启动顺序 AutoMigrate 先建可空列，`ADD COLUMN ... NOT NULL` 对已存在列是空操作；回填 NULL → SET NOT NULL，幂等且不覆盖已有值），`Down: nil`，只对 postgres 生效且表不存在时 no-op（沿用 `tableExists` 守卫）。
- **落点**：任务 1.1
- **取舍**：不依赖 AutoMigrate 自动补列——仓库既有加列都走版本化迁移，迁移有测试与可回溯记录；也不改旧迁移版本（已入库的变更不会重跑）。

### D3. 校验收敛在 `UpsertModel`

- **结论**：在 `UpsertModel` 增加对新字段的校验：`context_window < 0` / `max_output_tokens < 0` 拒绝；两者都 > 0 且 `max_output_tokens > context_window` 拒绝（中文错误信息）；`display_name` 去空白后超过 200 字符拒绝。`UpdateAIModel` 只负责把请求字段拷贝到实体；所有写路径（含将来其它调用方）共享同一校验。
- **落点**：backend-go/internal/platform/airouter/store_vendor.go:UpsertModel
- **取舍**：不在 handler 单点校验——`UpsertModel` 已是 model_kind / thinking_level / embedding 约束的唯一闸门，放这里才能防止其它写入口绕过。

### D4. 模型级测试不经 Router，不写调用日志

- **结论**：新增 `POST /api/ai/models/:id/test`：按 vendor.provider_type 选现有 `ProviderClient`（`NewOpenAICompatibleClient`，与 `NewRouter` 注册表同款）；llm 发一条 `max_tokens=1` 的最小 chat，embedding 发一条单输入 embed；返回 `{success, message, data:{latency_ms, model_kind}}`（业务失败 200 + success=false，与 `TestAIVendor` 同语义）。测试请求使用独立短超时：`min(30s, vendor.timeout_seconds)`（vendor 超时 ≤ 0 时用 30s），用 `context.WithTimeout` 覆盖 client 默认 600s。直接调用 client，不走 `Router.Chat` / `Router.Embed`，不写 `ai_call_logs`，不消耗路由链路/降级。
- **落点**：backend-go/internal/platform/airouter/openai_compatible.go:ProviderClient
- **取舍**：不复用 `Router.Chat`（会多一次路由解析、绑定检查与日志落库，且模型可能尚未启用/绑定）；不新增抽象接口——现有 `ProviderClient` 的 `Chat`/`Embed` 已够用；不改连接层为 SSE/流式（本轮只做管理界面，流式属于 airouter 独立改造）。

### D5. 侧栏红点由前端聚合现有接口，不加后端汇总端点

- **结论**：新增 `front/app/features/settings/composables/useSettingsNavAlerts.ts`，并发拉取既有 `GET /api/ai/models` 与 `GET /api/ai/routes` 计算两份红点布尔：`ai-providers` = `!models.some(m => m.usable)`；`capability-routes` = 必填/关键键（复用 `useAIRoutes.ts` 的 `routeTiers`）任一在 routes 中对应 `route_models` 为空。不新增后端 API。
- **落点**：任务 4.1
- **取舍**：不加后端 `/ai/setup-status` 端点——能力分档表已在前端，后端再加一份会漂移；两接口已有且列表数据量小。

### D6. 红点口径为静态未配置，加载/失败 fail-open

- **结论**：红点只看 DB 侧字段（`usable` 已由后端从 enabled/status/vendor.enabled 派生，无网络探测）；数据加载中或请求失败时不显示红点（不误报）。红点仅在 `SettingsSidebar` 呈现为局部 `span`（`--color-error`），带 `title="未配置"` 与视觉隐藏文本；不新增 `AppBadge`。
- **落点**：Scenario「红点不因加载失败或网络波动误报」
- **取舍**：不用 `/api/ai/health` 实时健康（网络抖动会闪红点、与「未配置」字面不一致）；不做后端兜底默认亮或默认灭的「乐观红点」。

### D7. 红点即时更新用子组件 emit，不引入全局 store

- **结论**：`AIProviderManagement` 与 `AIRouterCapabilityRoutes` 在成功写操作（模型保存/启用、供应商增删、刷新、路由保存）后 `emit('changed')`；`SettingsSectionCapabilityRoutes` 透传；`SettingsWorkspace` 监听 `@changed="alerts.refresh()"`，并在 `activeSection` 变化时 refresh。
- **落点**：任务 4.3
- **取舍**：不新建 Pinia store / 全局单例（只这页用，多一层共享状态反而引入清理与测试成本）；不改用轮询。

### D8. 选中模型由 URL `model=<id>` 承载

- **结论**：AI 模型页从 `route.query.model` 解析选中模型 id（数字）；非法/缺省回退为按「供应商顺序 → 模型名」排序后的首个模型，并用 `router.replace` 把地址栏改写为实际选中的 id（仅在 `section=ai-providers` 内生效，跳去其它 section 时不回写）；点选模型用 `router.replace` 写 query，同时保留 section/tab 等其它参数；窄屏列表↔详情切换沿用 `data-view` 模式。
- **落点**：Scenario「选中模型由 URL 承载并在刷新后还原」
- **取舍**：不照搬 pi-web 的纯内存选中态（Syntopica 设置页已有 capability 的 URL 选中先例，深链/刷新一致性更好）。

### D9. AI 模型页组件切分：树 + 详情，旧 VendorCard 退场

- **结论**：`AIProviderManagement.vue` 负责取数、页头/工具条、供应商 popover 菜单与 VendorDialog 编排；新增 `AIModelDetail.vue` 负责右栏表单与保存/测试状态；左栏模型树可直接在 `AIProviderManagement.vue` 渲染（或抽 `VendorModelTree.vue`）。`VendorCard.vue` 与 `VendorCard.test.ts` 删除（其 capabilities 依赖计数与展开表格被能力路由页覆盖）。
- **落点**：任务 3.1
- **取舍**：不保留旧卡片开关模式「两者并存」——两套布局并存会让维护面翻倍，且契约明确旧布局退场。

### D10. 表单保存失败保留草稿，测试与保存互不阻塞

- **结论**：`AIModelDetail` 内维护表单草稿 vs 已提交值（`dirty` 计算），保存失败不走页面级 `loadError`，仅在 `AppSaveStatus` 错误态显示并可重试，草稿保留；测试按钮独立 loading，不锁定表单字段与保存。
- **落点**：任务 3.5
- **取舍**：不做乐观保存回滚（保存失败直接不改缓存，保持简单）；不在保存成功前更新本地 models 缓存（`useAIModels.updateModel` 已成功后 `fetchModels`）。

### D11. 宽容器详情两栏：左表单 + 右只读信息卡

- **结论**：详情容器设 `container-type: inline-size`，内容宽 ≥1080px 时 `.detail__layout` 两栏（左表单 `minmax(0, 1fr)` + 右信息卡 280–340px），否则单栏且信息卡排在表单下方；信息卡展示模型概览（含数据来源 models.dev / 手工填写）、使用此模型的能力路由（来自 `/ai/routes` 按 `model_id` 过滤，点击跳能力路由页）、供应商与端点（含供应商超时只读）；不新增后端接口（models.dev 查询走新的 catalog lookup 端点，复用同一响应数据）、不显示 call logs。
- **落点**：任务 3.2
- **取舍**：不放「最近调用 / 延迟」——`/api/ai/call-logs` 没有按模型过滤参数，要加后端接口，留后续；也不把表单简单拉满整宽（宽输入框可读性差且下方仍空）。

### D12. 模型元数据按需从 models.dev 查询，后端代理+内存缓存+来源落库

- **结论**：新增 `backend-go/internal/platform/modelcatalog` 包（`modelsdev.go`）：拉取 `https://models.dev/api.json`（HTTP 超时 30s，Go 默认 gzip），解析为按 provider 分组的模型表；内存缓存 TTL 6 小时，in-flight 请求合并（并发只拉一次），拉取失败时若有未过期缓存则继续使用，过期缓存可作最后一次兜底。新增 `GET /api/ai/model-catalog/lookup?model=&vendor=`（handler `LookupModelMetadata`）：按归一化（去空白、小写）后的模型 `id`/`name` 精确匹配；多 provider 命中同一模型名时优先 provider `id`/`name` 与 `vendor` 参数匹配者，否则取目录首个；映射 `context_window = limit.context`、`max_output_tokens = limit.output`、`supports_vision = modalities.input 含 image 或 attachment=true（目录未提供图片信息时为 null，不覆盖草稿）`。返回 `{found, data?, reason?, message}`；未命中 `reason="not_found"`、上游不可达 `reason="upstream_unavailable"`（都返回 HTTP 200）；缺 `model` 参数 400。前端「填入模型信息」命中后把非 null 值写入表单草稿并把 `metadata_source` 置为 `models_dev`；用户手改上下文/输出/图片输入任一字段时重置来源为 `manual`；保存走既有 PUT。
- **落点**：backend-go/internal/platform/modelcatalog/modelsdev.go、backend-go/internal/admin/handler/ai_handler.go:LookupModelMetadata、backend-go/internal/admin/routes.go、front/app/features/ai/components/AIModelDetail.vue
- **取舍**：不走浏览器直连（跨域 + 7MB 下载、无缓存、离线无兜底）；不做刷新模型清单时自动补元数据（来源不可控、会覆盖手填值）；不做模糊匹配（错填规格比留空更糟），匹配不到仍可手填；目录只做内存缓存不落盘（避免新增持久化文件；重启后首次点击重拉，可接受）；查询不写库（只填草稿，保存前用户可见可改）；本地自建 / 不在 models.dev 的模型返回 not_found，不阻断手动填写。

### D13. 供应商新增/编辑沿用既有 VendorDialog 两段式弹窗，超时只在供应商级编辑

- **结论**：新增/编辑供应商继续用 `AppDialog size="lg"` 两段式：第 1 段可搜索分组预设卡片（含自定义 OpenAI 兼容，每次打开搜索框清空），第 2 段接入配置（名称 / Base URL 必填、类型仅自定义、API Key 保留/清除、启动命令、高级折叠：超时默认 600 秒且需 ≥ 1 / 思考方言 / 结构化输出）；底部测试连接内联三态 + `AppSaveStatus` + 取消 / 主按钮（新增「保存并拉取模型」/ 编辑「保存」）。保存中禁用整表单与关闭；模型详情信息卡只读展示供应商超时。原型同步覆盖弹窗交互。
- **落点**：front/app/features/ai/components/VendorDialog.vue（既有，按 ui-design 契约校差）
- **取舍**：不为超时另开模型级字段（模型级覆盖会绕过供应商级统一管理）；不重写预设选择为下拉（44 项预设需要搜索/分组卡片）；保持既有保存后主按钮变「关闭」交互，不改变已有测试语义。

## Risks / Trade-offs

- **[新字段前端/后端命名漂移]** → 统一在 `front/app/types/ai.ts` 与 `modelPayload` / `UpdateModelRequest` 同步新增并在 handler 测试断言 JSON 键名。
- **[迁移列类型/默认值与 GORM 模型不一致]** → 迁移与 `AIModel` gorm tag 同批改，加迁移测试（幂等执行两次、对非 postgres no-op）。
- **[`usable` 口径变化引起红点抖动]**：`usable` 已由后端计算；如果未来引入实时健康，本红点不跟随（静态口径已写进 spec）；测试锁定「断网时红点不变」。
- **[原有 VendorCard 行为回归]**（刷新 diff「新」标、删除确认级联、测试连接）→ 新左栏复用同一 `useAIVendors` / `useAIModels` 调用与 toast 文案；对应旧测试改写为 AIProviderManagement + 新树测试。
- **[models.dev 目录大 / 慢 / 不可达]**（约 7MB JSON，压缩约 0.6MB；首次拉取可能数秒）→ 后端 6h 内存缓存 + in-flight 合并 + 30s 超时 + 过期缓存兜底；失败返回 `upstream_unavailable` 内联提示；所有测试注入假目录不碰真实网络；本地模型匹配不到时保持手工填写兜底。
- **[同名模型跨供应商匹配歧义]** → 匹配时用 `vendor` 参数优先选供应商，返回 `provider_name` / `model_id` 供用户核对；匹配不到或匹配错可手工改三字段（改后来源重置 `manual`）。
- **[metadata_source 与手改不同步]** → 前端草稿内手改三字段（context_window / max_output_tokens / supports_vision）即重置 `manual`；后端 `UpsertModel` 拒绝非法枚举；刷新模型清单不覆盖该列。
- **[窄屏两栏并排导致横向溢出]** → 复用能力路由已验证的 `<768px` 线性化 `data-view` 方案，375px 验收必须过。
- **[展示字段被当成已生效配置]** → `ui-design.md` 明确不做「接入调用参数」；设计里写明本轮只落库展示，避免用户误会。

## Migration Plan

1. 部署时后端启动自动跑迁移 `20261214_0001` 加五列（幂等，无破坏性回填，不锁长表——`ai_models` 行数很小）。
2. 旧数据新字段为空/false、`metadata_source=manual`：界面按「未设置」渲染（空输入框、图片输入关闭），不显示假值；不要求用户回填；供应商 `timeout_seconds` 既有缺省 600 秒不变。
3. 回滚：代码回滚后列留在库里无害（旧代码不读）；迁移无需 Down（沿用项目惯例 `Down: nil`）。
4. 无 API 破坏性变更：`PUT /api/ai/models/:id` 新增可选字段，旧客户端不传不受影响；`GET /ai/models` 响应新增字段。

## Open Questions

无（可延后项：新字段接入 `airrouter` 请求参数与预算计算，属于后续 change，不影响本 change 规格与任务拆分）。

## 核心逻辑（伪代码）

```text
// 1) 模型保存（AIModelDetail 保存按钮 → PUT /api/ai/models/:id）
onSave():
  payload = {
    display_name: trim(form.displayName) or "",       // 空串=清除
    context_window: form.contextWindow ?? 0,          // 0=清除
    max_output_tokens: form.maxOutputTokens ?? 0,     // 0=清除
    supports_vision: form.supportsVision,
    metadata_source: form.metadataSource,             // manual | models_dev
    enabled, model_kind, thinking_level, supports_xhigh_max
  }
  PUT /api/ai/models/:id payload
  if success: refresh models list; reset draft; saveStatus = saved; emit changed
  else: saveStatus = error(message); draft 保留可重试

// 1b) 填入模型信息（models.dev）
onFillModelInfo():
  GET /api/ai/model-catalog/lookup?model=<m.name>&vendor=<vendor.name>
  if loading: button loading, disable repeat click
  if found:
    if data.context_window != null: form.contextWindow = data.context_window
    if data.max_output_tokens != null: form.maxOutputTokens = data.max_output_tokens
    if data.supports_vision != null: form.supportsVision = data.supports_vision   // 目录无图片信息时保持用户值
    form.metadataSource = "models_dev"; dirty = true
    inline status = "已从 models.dev 填入"
  else:
    inline status = reason == "not_found" ? "未找到匹配" : "models.dev 暂时不可用"
  // 手工编辑 context_window / max_output_tokens / supports_vision 时：form.metadataSource = "manual"

// 2) 服务端校验（UpsertModel）
validateModel(m):
  if m.context_window < 0 or m.max_output_tokens < 0 -> 400
  if m.context_window > 0 and m.max_output_tokens > m.context_window -> 400 "最大输出不能大于上下文窗口"
  if len(trim(m.display_name)) > 200 -> 400
  if m.model_kind == embedding and m.thinking_level != null -> 400
  if m.model_kind == embedding and not hostIsLocal(vendor.base_url) -> 400

// 3) 模型清单刷新不变量（RefreshVendorModels）
existing + visible -> updates only {last_seen_at, status(if stale)}
  // display_name / context_window / max_output_tokens / supports_vision / enabled / thinking_level 全部保持

// 4) 模型级测试（POST /api/ai/models/:id/test）
testModel(id):
  m, vendor = load(model, vendor)
  client = clientFor(vendor.provider_type)
  t0 = now()
  if m.model_kind == embedding: client.Embed(ctx, vendor, m, {input:["ping"], operation:"admin.model_test"})
  else: client.Chat(ctx, vendor, m, effectiveLevel(m), {messages:[{role:"user",content:"ping"}], max_tokens:1, operation:"admin.model_test"})
  return {success, message, data:{latency_ms: now()-t0, model_kind}}

// 5) 侧栏红点（useSettingsNavAlerts，前端派生）
alerts:
  models = GET /ai/models
  routes = GET /ai/routes
  if loading or any fetch failed -> { ai-providers: false, capability-routes: false }  // fail-open
  aiDot = not models.some(m -> m.usable)
  requiredAndCritical = ["embedding", "topic_tagging", "digest_polish"]  // 来自 useAIRoutes routeTiers
  routeDot = requiredAndCritical.some(k -> (routes.find(k)?.route_models?.length ?? 0) == 0)
  return { "ai-providers": aiDot, "capability-routes": routeDot }

// 6) 模型选择（URL）
selected = parse route.query.model as int, valid if exists in models
if invalid: selected = first model ordered by (vendor order, model.name)
onSelect(m): router.replace({ query: { ...route.query, section: "ai-providers", model: String(m.id) } })
```
