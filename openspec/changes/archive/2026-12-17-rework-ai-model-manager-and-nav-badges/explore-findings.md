
## 设置导航数据结构（无徽标机制）
<!-- goal: none -->

导航单一来源在 SettingsWorkspace.vue：
- `SectionKey` 联合类型（L22-30）：feeds | preferences | margin-notes | ai-providers | capability-routes | datasources-network | schedule-settings | runtime-status（8 项）。
- `SectionMeta`（L32-40）：{ key, zone: 'content'|'config'|'diagnostics', label, description, icon: string(Iconify 名), component: Component }。`sections` 数组 L42-51（ai-providers→AIProviderManagement，capability-routes→SettingsSectionCapabilityRoutes）。
- activeSection 由 `route.query.section` 决定（L76-82，`ai-models` 别名重定向到 ai-providers）；navigateSection 用 `router.replace({query:{...query, section:key, tab:undefined}})` + startViewTransition（L87-95）。
- 布局：AppPageShell mode="split" full-height aside-side="left" aside-min="200px" gutter=0（L133-149）；桌面侧栏宽 clamp(200px,20cqw,280px)，aside 背景 --color-bg-elevated + 右边框（style L205-215）；<768px 隐藏 aside 走 AppSidebarDrawer。

SettingsSidebar.vue：
- props 仅 `{ sections: SectionMeta[], activeSection: SectionKey, mobileOpen: boolean }`（L13-17），emits `select(key)` / `close()`。
- zones 硬编码 {content:'内容', config:'配置', diagnostics:'诊断'}（L24-28），groups = 按 zone 分组（L30-33），组标题 `.settings-sidebar__group-title` 不可点。
- 每个 nav item 是 `AppButton variant="ghost"` 内含 `<Icon :icon="section.icon" width="18" height="18" />` + `<span>{{ section.label }}</span>`（桌面 L42-54，移动抽屉 L65-77 结构同构）。
- 现状零徽标能力：无 badge/dot/count 字段、无 warning 视觉，SectionMeta 里也没有 optional 计数属性；`.settings-sidebar__item--active` 只用 --color-accent-subtle。仓库无 AppBadge 组件（front/app/components/ui/ 无此文件）；唯一 dot 先例是 NotificationBell.vue 的 `badge?: 'count'|'dot'` + `.notif-dot`/`.notif-badge`（L7, L78-88, L108-125）。

**引用**：front/app/features/settings/components/SettingsWorkspace.vue:22-51、front/app/features/settings/components/SettingsSidebar.vue:13-77、front/app/components/ui/NotificationBell.vue:7-88

<!-- pinned 2026-12-14T13:22:15Z -->

## AI 模型页现状 + vendor/model 后端契约
<!-- goal: none -->

前端（front/app/features/ai/components/）：
- AIProviderManagement.vue：AppSectionHeader「AI 模型」+ 右上「新增供应商」按钮（L229-236）→ 一个圆角框内「自动拉起本地模型」AppToggle（读 useAIAdminApi().getHealth() 的 auto_start_models，写 setAutoStartModels，L188-215/L237-257）+ EmbeddingDimension（L257）→ 三态：loading 单 Icon spinner（L261，`loading && vendors.length===0`）、error `.error-bar` + 重试（L266-271）、empty `.empty-state` 文案「还没有供应商 / 点击右上角「新增供应商」，启用模型后即可在「能力路由」中绑定」（L273-279）。列表 = VendorCard v-for + 展开态 expandedIds（L281-296）。所有变更动作 emit 到父层：onUpdateModel→modelsCtx.updateModel（L174-178）、onRefresh→vendorsCtx.refreshModels（L87-105）、增改走 VendorDialog（L298-300）。
- VendorCard.vue：卡片头（logo/name/base_url/`N 模型` chip/`承载 N 能力` 或「未接入路由」fanout-badge/展开 caret，L160-175）。展开面板为 CSS grid 五行表 role="table"（列宽 `52px minmax(0,1fr) 108px 168px 56px`，L349）：启用 AppToggle（L186）| 模型名 + 「新」/stale 标（L189-193）| 类型 AppSelect（llm/embedding，仅本地 base_url 可改，L195-199）| 默认思考档 AppSelect（`inherit`=默认 medium，七档，钳掉 xh/max 当 !supports_xhigh_max，L203-207）| xh/max 原生 checkbox（L209-211）。操作行：刷新模型列表 / 测试连接 / 编辑 / 删除（L217-228）。所有行内改动 emit('update-model', m, patch) → PUT /ai/models/:id；无独立「模型详情」面板（全仓库 grep 不到 ModelDetail）。
- VendorDialog.vue：两段式。段1 预设目录（44 项五组 + 搜索框，claim 49 处 `id: '` 字面量）；段2 表单字段：名称*、类型（仅 custom，openai_compatible|ollama）、Base URL*、API Key（预设只露 needsApiKey；编辑态 prefill「已配置」+ 清除勾选）、启动命令（llamacpp/custom）、`<details>` 高级折叠 = 超时秒数 + 思考方言 + 结构化输出（L309-333）；footer 有内联测试连接 + AppSaveStatus + 保存并拉取模型。

后端：
- 模型 backend-go/internal/models/ai_models.go：AIVendor（L96-112，表 ai_vendors；Name uniqueIndex、PresetID、ProviderType、BaseURL、APIKey text、TimeoutSeconds、StartCommand text、ThinkingDialect、StructuredOutput、LegacyProviderID *uint、Enabled index）、AIModel（L116-136，表 ai_models；VendorID+Name 复合 uniqueIndex idx_ai_models_vendor_name、ModelKind default llm、ThinkingLevel *string（七档，embedding 恒 null）、SupportsXhighMax、Enabled、Status ok|stale、LastSeenAt *time.Time、Vendor 关联）、AIRouteModel（L140-152，表 ai_route_models；RouteID+ModelID 复合 unique idx_air_route_model_link、Priority、ThinkingLevel *string 空=继承、Enabled、Model 关联）。
- 路由 backend-go/internal/admin/routes.go L16-44：GET/POST /ai/vendors、POST /ai/vendors/test、GET/PUT/DELETE /ai/vendors/:id、POST /ai/vendors/:id/models/refresh、POST /ai/vendors/:id/test、GET /ai/models、PUT /ai/models/:id、GET /ai/routes、PUT /ai/routes/:capability、GET /ai/embedding-dimension、GET/PUT .../health、PUT /ai/health/auto-start-models。
- 「更新模型」= PUT /api/ai/models/:id → handler.UpdateAIModel（admin/handler/ai_handler.go L421-460）：请求体 UpdateModelRequest（L43-48）= {enabled *bool, model_kind string, thinking_level *string（空串=清除→NULL）, supports_xhigh_max *bool}；实现先 First 读实体、逐字段覆盖、再 airouter.Store.UpsertModel（校验：kind 白名单、thinking_level 合法七档、embedding 不得带档、云端 vendor 不得配 embedding，store_vendor.go L348-382）。
- 刷新模型列表 = handler.RefreshAIVendorModels（ai_handler.go L277-307）→ airouter.Store.RefreshVendorModels（platform/airouter/store_vendor.go L403-478）：单事务内 **新增**（Enabled:false / ModelKind:llm / Status:ok / LastSeenAt:now）+ 已存在只 `Updates{last_seen_at, status:ok(若 stale)}` + 库内有清单无的标 stale（不删、绑定保留）。**对账不会重置已有 model 的 enabled / thinking_level / supports_xhigh_max**（只动 last_seen_at 与 status）。fetch 失败 → 返回错误、库内零改动（W7-3）。
- 供应商新增/更新：CreateAIVendor（L151-200）创建后自动触发一次 RefreshVendorModels，失败不回滚返回 models_refreshed:false+refresh_error；UpdateAIVendor（L243-...）start_command 空串=沿用、clear_* 显式清除、enabled 仅在 req.Enabled!=nil 时覆盖；vendorPayload 只回 api_key_configured/start_command_configured 布尔（L70-84）。ListAIVendors 附加 models_count 与去重 capabilities_count（L87-131）。ListModels 排序 vendor_id ASC, name ASC（store_vendor.go L336-342）。
- 数据库版本化迁移：backend-go/internal/platform/database/postgres_migrations.go，每个迁移一个 `func xxxMigration() Migration`，Migration struct 在 migrator.go L15-27 {Version "YYYYMMDD_NNNN", Description, Up, RunOutsideTx}；在 runPostgresMigrations 里 `migrations = append(migrations, xxxMigration())` 注册（L2473-2492 可见密集区）。最近加列范例 = marginNotesWebSourcesMigration（L4175-4196，`ALTER TABLE annotation_qas ADD COLUMN IF NOT EXISTS cited_web_sources JSONB NOT NULL DEFAULT '[]'::jsonb`，幂等、Down 留 nil）；配套测试 margin_notes_web_sources_migration_test.go。

**引用**：front/app/features/ai/components/AIProviderManagement.vue:229-300、front/app/features/ai/components/VendorCard.vue:160-228、front/app/features/ai/components/VendorDialog.vue:309-355、backend-go/internal/models/ai_models.go:96-152、backend-go/internal/admin/handler/ai_handler.go:24-48、backend-go/internal/platform/airouter/store_vendor.go:403-478、backend-go/internal/platform/database/postgres_migrations.go:4175-4196

<!-- pinned 2026-12-14T13:22:15Z -->

## 能力路由未配置判定 / 档位定义 / 类型客户端 / 测试与可复用组件
<!-- goal: none -->

能力路由「未配置」判定 + 档位定义：
- 档位唯一前端来源 front/app/features/ai/composables/useAIRoutes.ts `routeTiers`（L21-28）：required「必填」hint「缺任意一条，分析流水线整体停摆」capabilities=['embedding','topic_tagging']；critical「关键」hint「缺了日报生成不出来」capabilities=['digest_polish']；optional「可选」hint「未配置不阻断保存」capabilities=['summary','open_notebook','feed_discovery','data_enrichment_news','data_enrichment_analysis','ai_detection']。`capabilityOrder` = flatMap（L31）兼作渲染白名单；routeLabels（L8-18）文案表；routeConsequences（L33-43，未配置后果文案）；routeDescriptions（L60+ 供血对象）。
- 侧栏项「未配置」在 CapabilityListItem.vue：`count` prop 来自 `draft[key]?.length ?? 0`，`v-if="count"` 显示「已配 N」，否则「未配置」；非 optional 档用 `:has(.empty)::before` 画 2px 左色条（required=--color-error-text，critical=--color-warning-text）。
- 详情页「未配置」在 CapabilityDetail.vue L35-38：`<span v-if="!chain.length" class="unbound">未配置</span>`，并据 tier 决定 --signal（required=error/critical=warning）；下方按 routeConsequences 渲染「未配置会怎样」区块，optional 用 data-tone="neutral"。
- SettingsSectionCapabilityRoutes.vue 只是挂载壳（3 行），全部取数在 AIRouterCapabilityRoutes.vue：AppPageShell mode="split" aside-side="left" aside-min="240px"（L175-190 主从），`data-view` 在 <720cqw 时单栏切换 + 返回按钮（style 尾部）。
- 后端档位/能力常量：backend-go/internal/platform/airouter/store.go L18-31 `type Capability string` + CapabilitySummary/TopicTagging/DigestPolish/OpenNotebook/Embedding/FeedDiscovery/AIDetection（注意：后端无 data_enrichment_news / data_enrichment_analysis 常量，前端白名单多出这两条）。硬性“必填”判定只在 backend-go/internal/platform/aihealth/aihealth.go L74-77 `coreHealthCapabilities = {embedding, topic_tagging}`（fail-closed 健康门，注释明确非核心路由不参与判定）；后端没有 critical/optional 分档表。

前端类型/客户端：
- front/app/types/ai.ts：ThinkingLevel L22、AIVendor L37-54（含 models_count?/capabilities_count?/api_key_configured）、AIVendorUpsertRequest L55-72、AIVendorCreateResult L74-79、AIModel L81-98（status ok|stale、usable?、vendor? 摘要）、AIRouteModelBinding L100-118、AIRoute L120-130、RouteSaveRequest、AIModelUpdateRequest L140-146、VendorModelsRefreshResult L148-152、VendorDeleteResult。
- front/app/api/aiAdmin.ts（147 行，`useAIAdminApi()` 单例工厂，L30-124）：getSettings/saveSettings/listVendors/createVendor/updateVendor/deleteVendor/refreshVendorModels/testVendor/testVendorInline/listModels/updateModel/listRoutes/saveRoute/getDegradations/getEmbeddingDimension/getHealth/reprobeHealth/setAutoStartModels。
- composables：useAIVendors（fetchVendors/createVendor/updateVendor/removeVendor/refreshModels/testConnection/testInline）、useAIModels（fetchModels/usableModelsForCapability/updateModel/usableModels computed）、useAIRoutes（fetchRoutes/saveRoute + 上面常量）、useRouteHealth。

测试模式（同目录 *.test.ts，无共享 fixture 文件，均就地 makeVendor/makeModel 工厂）：
- AIProviderManagement.test.ts：`vi.mock('~/api')` 提供 admin（getHealth/setAutoStartModels/getEmbeddingDimension）+ `vi.mock` 三个 composable（useAIVendors/useAIModels/useAIRoutes，hoisted mocks），stubs `{Icon:true}`，mount 真实子组件。
- VendorCard.test.ts：只 mock ~/api（testVendor/testVendorInline），stubs Icon，断言 emit('update-model', …)；删除走 AppConfirmDialog + useConfirm。
- VendorDialog.test.ts：mock ~/api（testVendorInline），用内联 AppDialogStub（template 渲染 slot）+ stubs AppDialog/Icon。
- SettingsSidebar.test.ts：mock '@iconify/vue' 为 icon-stub（避免真实出网拉图标 ~130s），本地手写 sections 数组，断言 3 分组标题 + 8 导航项 + data-onboarding 锚。
- SettingsWorkspace.test.ts：mock vue-router（useRoute 返回 reactive query / useRouter.replace）、useTheme、useOnboarding，并逐个 vi.mock 全部 section 组件为 stub。
- AIRouterCapabilityRoutes.test.ts：mock '~/api' + '~/api/aiAdmin' + useNotify，用 createRouter(createMemoryHistory) 真实路由 + enableAutoUnmount，makeModel 带 vendor 摘要。

可复用 UI 组件（settings 目录 import 频次统计）：AppButton(16) > AppSaveStatus(4) ≈ AppSkeleton(3)/AppSelect(3)/AppSegmentedControl(3)/AppInput(3) > AppPageShell(2)，AppToggle/AppTabs/AppSidebarDrawer/AppSectionHeader/AppPagination(1 各)。仓库 **不存在 AppBadge**；AppSectionHeader props = {title, description?, icon?: Component, iconName?: string}。两栏主从唯一现成范例 = 能力路由页（AppPageShell mode="split" + #aside 列表 + 主区详情 + 窄容器 data-view 单栏切换）；设置页外层本身也是 split（侧栏+内容）。

**引用**：front/app/features/ai/composables/useAIRoutes.ts:8-31、front/app/features/ai/components/CapabilityListItem.vue、front/app/features/ai/components/CapabilityDetail.vue:35-38、backend-go/internal/platform/aihealth/aihealth.go:60-77、front/app/api/aiAdmin.ts:30-124、front/app/types/ai.ts:37-152

<!-- pinned 2026-12-14T13:22:28Z -->

## 启动顺序：AutoMigrate 先于版本化迁移，ADD COLUMN IF NOT EXISTS 里的 NOT NULL 落不到已有库
<!-- goal: G1 -->

`internal/platform/database/db.go:InitDB` 分两阶段：Phase 1 `RunAutoMigrate`（按 model tag 建表/加列，每次启动都跑）→ Phase 2 `runDatabaseMigrations`（版本化迁移链）。后果：凡 model 上已声明的新列，真实库启动时先被 AutoMigrate 建成「可空 + default」列，随后迁移里的 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS x ... NOT NULL DEFAULT ...` 是 no-op，**NOT NULL 不会生效**；只有在表存在但列完全不存在时（如 tag 被删）才按迁移定义建列。仓库标准收口：加列后对需要 NOT NULL 的列调用 `ensureNotNullDefault(db, table, col, defaultLit)`（postgres_migrations.go:124，内部先 `columnIsNullable`（只看 public schema）再 `UPDATE ... SET col = default WHERE col IS NULL` 回填、再 `SET NOT NULL`，已 NOT NULL 时 no-op，幂等）。先例：迁移 `20260723_0001`。本 change 的 `aiModelSpecFieldsMigration`（20261214_0001）即按此对 `ai_models.supports_vision` / `metadata_source` 收口。验证该路径的测试写法：在 `testutil.SetupTestDB(t).Begin()` 事务内先 `ALTER COLUMN ... DROP NOT NULL` 重现迁移前状态并插入含 NULL 的行，跑 Up 后只读查 `information_schema.columns.is_nullable` 断言，最后 Rollback；注意不要在同一事务里故意用 `UPDATE ... SET NULL` 撞约束（PG 会中止整个事务，后续语句全部 25P02）。

**引用**：backend-go/internal/platform/database/db.go:InitDB、backend-go/internal/platform/database/postgres_migrations.go:ensureNotNullDefault、backend-go/internal/platform/database/ai_model_spec_fields_migration.go:aiModelSpecFieldsMigration

<!-- pinned 2026-12-14T15:25:02Z -->

## 模型测试与目录查询两个新端点的实际返回形态（前端 2.4 对接用）
<!-- goal: G1 -->

路由（`internal/admin/routes.go`，经 `admin/wire.go` 的同名变量绑定 handler）：`POST /api/ai/models/:id/test` → `handler.TestAIModel`；`GET /api/ai/model-catalog/lookup?model=&vendor=` → `handler.LookupModelMetadata`。与既有 `PUT /api/ai/models/:id`、`POST /api/ai/vendors/:id/test` 共存无冲突（gin 注册即验证，见 `internal/admin/routes_test.go`）。

模型测试：参数 id 非数字 → 400 `{success:false,error:"invalid model id"}`；模型不存在 → 404 `error:"model not found"`；所属 vendor 行缺失 → 404。成功 → 200 `{success:true,message:"连接成功",data:{latency_ms,model_kind}}`；业务失败（上游 4xx/5xx、网络、超时、provider_type 未知）→ **同为 200** `{success:false,message:<原因>,error:<同 message>,data:{latency_ms,model_kind}}`（`error` 是与 `TestAIVendor` 对齐的同值字段，前端二选一读即可）。`latency_ms` 为 `time.Duration.Milliseconds()`，极快时可为 0。实现：`airouter.TestModelConnection(ctx, vendor, model)`（openai_compatible.go）——按 `vendor.provider_type` 选 client（openai_compatible / ollama 同一个 client，其余 `unsupported provider_type`），llm 发 `ChatRequest{Capability:summary, Operation:"admin.model_test", Messages:[{user,"ping"}], MaxTokens:&1}`，生效思考档 = `effectiveThinkingLevel(nil,nil,model.ThinkingLevel)`（模型默认档，未配则全局默认 medium，再由 `thinkingToWire` 钳制+方言映射）；embedding 发 `EmbeddingRequest{Input:["ping"],Operation:"admin.model_test"}`。超时 `min(modelTestTimeout=30s, vendor.timeout_seconds>0?该值:30s)`，用 `context.WithTimeout` 压过 client 默认 600s/60s。不写 ai_call_logs、不改模型/路由。

目录查询：缺 `model` → 400；其余一律 200，顶层平铺 `{success:true,found,message,data?,reason?}`。命中时 `data` = `modelcatalog.Data`（json：`source="models.dev"`、`provider_id`、`provider_name`、`model_id`、`model_name`、`context_window`、`max_output_tokens`（目录未给为 null）、`supports_vision`），无 `reason`；未命中 `{found:false,reason:"not_found",message}`；上游不可达且无任何缓存 `{found:false,reason:"upstream_unavailable",message}`，均不带 `data`。handler 依赖是包级变量 `lookupModelMetadata`（默认 `modelcatalog.New().Lookup`，测试替换）。

**引用**：backend-go/internal/admin/handler/ai_handler.go:TestAIModel、backend-go/internal/admin/handler/ai_handler.go:LookupModelMetadata、backend-go/internal/platform/airouter/openai_compatible.go:TestModelConnection、backend-go/internal/platform/modelcatalog/modelsdev.go:Lookup

<!-- pinned 2026-12-14T15:25:28Z -->

## 验证本 change 时的三个测试环境陷阱（SD 卡 IO / -count>1 / httptest 关闭阻塞）
<!-- goal: none -->

1) **树莓派上不要把含 Docker 集成用例的包并行跑**：`go test ./internal/admin/handler ./internal/platform/airouter ./internal/platform/modelcatalog ./internal/platform/database` 一条命令会并行起多个测试二进制，各自启动 pgvector 测试容器，SD 卡 IO 被打满（`sd-card-io-guard.sh` 实测繁忙度 92.9%、每次 IO 1.3s）→ 容器 80s 内未就绪 → 每个包里**第一个用 Docker 的用例**失败约 80 秒，之后同包其余用例瞬间全红（`testutil.SetupTestDB` 是进程级单例，失败后快速失败）。症状签名：包耗时约 80s + `wait until ready ... matched 0 times, expected 2`。同包单独串行跑即绿（handler 23s / airouter 43s / database 72~134s）。2) **`-count>1` 会误报**：handler/airouter 的 sqlite 测试用 `file:<t.Name()>?mode=memory&cache=shared` 命名库，同进程第二轮复用上轮数据 → `session_handler_test.go` 等既有用例行数翻倍（期望 2 实际 4）。巡检分片都是 `-count=1`，不受影响；这不是欠账，不要登记。3) **httptest 假上游模拟慢响应时**：若 handler 不读请求体，Go 服务端不会后台监听连接，客户端超时断开后 `r.Context()` 不触发，`httptest.Server.Close()` 永久阻塞（测试主体早已返回）。写法：handler 里先 `io.Copy(io.Discard, r.Body)` 再 `select { <-r.Context().Done() / <-time.After(10s) }`。另：`-race` 在本机内核不可用（ThreadSanitizer: unsupported VMA range）。测试容器回收全靠 Ryuk 边车，异常中断的运行可能留下容器，处置走 `bash scripts/harness/sd-card-io-guard.sh`（不带 `--apply` 只报；运行中的满 2 小时才算候选），不要手敲 `docker rm`。

**引用**：backend-go/internal/platform/testutil/testutil.go:SetupTestDB、docs/reference/standard/backend/testing.md、scripts/harness/sd-card-io-guard.sh

<!-- pinned 2026-12-14T15:25:28Z -->
