## 1. 后端模型字段与迁移 → G1

- [x] 1.1 新增版本化迁移 `20261214_0001`（独立文件 `ai_model_spec_fields_migration.go`）：为 `ai_models` 幂等加列 `display_name VARCHAR(200)`、`context_window INTEGER`、`max_output_tokens INTEGER`、`supports_vision BOOLEAN NOT NULL DEFAULT FALSE`、`metadata_source VARCHAR(32) NOT NULL DEFAULT 'manual'`，并用 `ensureNotNullDefault` 收口 NOT NULL（AutoMigrate 先建可空列）（postgres 限定 + tableExists 守卫 + `Down: nil`），并在 `postgres_migrations.go` 的 `migrations` 注册；补迁移测试（重复执行幂等 / 非 postgres no-op）→ `go test ./internal/platform/database -run TestAIModelSpecFieldsMigration` 通过
- [x] 1.2 `AIModel` 增加五字段（json tag：`display_name` / `context_window` / `max_output_tokens` / `supports_vision` / `metadata_source`），`modelPayload` 一并输出；handler 测试断言 `GET /api/ai/models` 新字段存在且旧数据为 null/false/`manual`
- [x] 1.3 `UpdateModelRequest` 增加指针字段（含 `metadata_source *string`，缺省/空串保持原值）、`UpdateAIModel` 按「空串 / 0=清除，正数=设置」拷贝；`UpsertModel` 增加校验（负数拒绝、`max_output_tokens > context_window` 拒绝、`display_name` 去空白超 200 拒绝、`metadata_source` 仅允许 `manual`/`models_dev`）；补 `ai_handler_test.go` 与 `store_vendor_test.go` 测试覆盖写入 / 清除 / 拒绝分支 → `go test ./internal/admin/handler ./internal/platform/airouter` 通过
- [x] 1.4 补刷新保留测试：给模型预置 `display_name` / `context_window` / `max_output_tokens` / `supports_vision` / `metadata_source` / `enabled` / `thinking_level` 后执行 `RefreshVendorModels`，断言手填字段与来源保持、新拉入模型字段空白且来源为 `manual` → 对应测试通过

## 2. 后端接口（模型测试 + models.dev 元数据查询）→ G1

- [x] 2.1 新增 `POST /api/ai/models/:id/test`（handler `TestAIModel`：加载 model + vendor；llm 发 `max_tokens=1` 最小 chat，embedding 发单输入 embed；请求超时取 `min(30s, vendor.timeout_seconds)`（≤ 0 时用 30s），用 `context.WithTimeout` 覆盖默认 600s；返回 `{success, message, data:{latency_ms, model_kind}}`；上游失败 200 + success=false；模型不存在 404；不写 `ai_call_logs`、不改库字段）并在 `backend-go/internal/admin/routes.go` 注册；补 handler 测试（llm 成功 / embedding 成功 / 上游失败 / 404 / 短超时——断言不绑死竞态文案：耗时上限 + `success=false` + 文案含 timeout/deadline）→ `go test ./internal/admin/handler` 通过
- [x] 2.2 新增 `backend-go/internal/platform/modelcatalog/modelsdev.go`：拉取 `https://models.dev/api.json`（HTTP 超时 30s，可注入 fetcher/base URL 供测试），解析 catalog；内存缓存 TTL 6h + 并发拉取合并 + 过期缓存失败兜底；`Lookup(model, vendor)` 按归一化 id/name 精确匹配、多 provider 时优先 vendor 匹配并映射 `context_window / max_output_tokens / supports_vision`（`supports_vision` 为 `*bool`：目录无图片信息时 null）
- [x] 2.3 新增 `GET /api/ai/model-catalog/lookup?model=&vendor=`（handler `LookupModelMetadata`，缺 model 返回 400；未命中 200 `{found:false,reason:"not_found",message}`；上游不可达 200 `{found:false,reason:"upstream_unavailable",message}`）并在 `admin/routes.go` 注册；补 handler 与 client 测试（命中映射 / 多供应商优先级 / 未命中 / 上游不可达 / 缓存命中不重拉 / 并发合并 / 缺参数 400，全部用 httptest 假目录不碰真实网络）→ `go test ./internal/admin/handler ./internal/platform/modelcatalog` 通过
- [x] 2.4 前端 `front/app/api/aiAdmin.ts` 增 `testModel(id)` 与 `lookupModelMetadata(model, vendor)` 方法、`front/app/types/ai.ts` 补类型（含五新字段、测试响应与 catalog 响应类型，catalog `supports_vision: boolean | null`）；`front/app/api/client.ts` 补「HTTP 200 + `success=false`」业务失败语义（不再伪造成 success=true；保留 data/message/error 与透传字段），补 `client.test.ts` 用例 → `pnpm exec nuxi typecheck` 通过

## 3. AI 模型页主从分栏与模型详情表单 → G1

- [x] 3.1 `AIProviderManagement.vue` 改造：页头 + 工具条（自动拉起本地模型开关 / 向量维度只读块保留）+ 嵌套全高 `AppPageShell` split；左栏供应商 / 模型树（分组、已启用/总数、模型行与选中态、`stale` / 未启用标、供应商 ⋯ popover 菜单：刷新模型列表 / 测试连接 / 编辑 / 删除，复用现有编排与 toast / 确认框）；删除 `VendorCard.vue` 与 `VendorCard.test.ts`
- [x] 3.2 新增 `AIModelDetail.vue`：右栏表单（模型 ID 只读、显示名称、启用开关、模型类型、图片输入、默认思考档、支持 xhigh / max、上下文窗口、最大输出 tokens）；模型规格区提供「填入模型信息」按钮（调 `lookupModelMetadata`：loading / 内联提示已填入（models.dev）/ 未找到匹配 / models.dev 暂时不可用；命中将非 null 值写入草稿并置来源 `models_dev`（含 `supports_vision`：null 不覆盖用户值），不自动保存；手改上下文 / 输出 / 图片输入任一字段重置来源 `manual`）；所有字段由「保存」统一提交 `PUT /api/ai/models/:id`；显示「未保存」/ 保存中 / 已保存 / 失败可重试并保留草稿；embedding 不渲染思考字段；「测试」按钮内联结果；不出现价格字段。详情容器设 `container-type: inline-size`：内容宽 ≥1080px 时两栏（左表单 + 右只读信息卡：模型概览（含数据来源 models.dev / 手工填写）/ 使用此模型的能力路由（来自 `/api/ai/routes`，点击跳能力路由页 `capability=<key>`）/ 供应商与端点（含供应商超时只读，缺省 600 秒）），窄容器信息卡折到表单下方；不显示 call logs
- [x] 3.3 选中模型由 URL `model=<id>` 承载：合法选中、缺省 / 非法回退首模型（供应商顺序 → 模型名），切换写 query 并保留 `section`，回退首模型时把地址栏改写为实际选中 id（仅 `section=ai-providers` 内，跳其它 section 不携带 `model`）；窄屏 `<768px` 用 `data-view` 做列表 ↔ 详情互斥切换与「返回模型列表」
- [x] 3.4 `AIProviderManagement` 在成功写操作（模型保存 / 启用、供应商增删、刷新）后 `emit('changed')`；`AIModelDetail` 保存成功刷新模型缓存并同步选中态
- [x] 3.5 重写 `AIProviderManagement.test.ts` 为新布局断言（两栏渲染 / 选中切换 / 保存 / 测试内联 / 填入模型信息命中·未匹配·不可用 / 信息卡数据来源与供应商超时 / 供应商菜单 / 错误态 / 信息卡能力路由列表与空态），新增 `AIModelDetail.test.ts`，更新受影响测试 → `pnpm test:unit AIProviderManagement AIModelDetail VendorDialog --maxWorkers=2` 全绿
- [x] 3.6 `VendorDialog.vue` 按 ui-design「供应商新增 / 编辑弹窗」与 spec 契约校差（AppDialog lg 两段式：可搜预设卡片 + 接入配置 + 高级折叠含超时默认 600/min 1、思考方言、结构化输出；字段校验内联；测试连接内联三态；保存中锁定表单与关闭；主按钮新增「保存并拉取模型」/编辑「保存」且成功后变「关闭」；每次打开预设搜索框清空）；补 `VendorDialog.test.ts` 覆盖超时默认与 <1 校验、校验错误、测试连接内联、saving 锁定，受影响测试全绿

## 4. 设置侧栏未配置红点 → G2

- [x] 4.1 新增 `front/app/features/settings/composables/useSettingsNavAlerts.ts`：并发拉取 `GET /ai/models` 与 `GET /ai/routes`，按静态口径返回 `{'ai-providers': bool, 'capability-routes': bool}`（无 `usable=true` 模型；必填 / 关键键任一绑定为空；复用 `useAIRoutes.ts` 的 `routeTiers`；加载中 / 失败 fail-open）；补 `useSettingsNavAlerts.test.ts` 覆盖无模型 / 有可用模型 / 必填缺 / 关键缺 / 可选缺 / 失败
- [x] 4.2 `SettingsWorkspace.vue` / `SettingsSidebar.vue` 接入红点：`SectionMeta` 增告警字段并由 workspace 按 composable 结果注入；侧栏 nav item 渲染 6px 红点（`--color-error` token，`title` 与无障碍文本「未配置」），仅 `ai-providers` 与 `capability-routes` 两项会亮；补 `SettingsSidebar.test.ts` / `SettingsWorkspace.test.ts` 断言
- [x] 4.3 红点即时刷新：workspace 监听子组件 `@changed` 调用 `alerts.refresh()`，`SettingsSectionCapabilityRoutes.vue` 透传 `AIRouterCapabilityRoutes` 保存成功后的 `changed`；`activeSection` 变化时 refresh；测试覆盖保存后红点消失
- [x] 4.4 断言其它导航项与可选能力不亮红点、加载失败不误报 → `pnpm test:unit SettingsSidebar SettingsWorkspace useSettingsNavAlerts AIRouterCapabilityRoutes --maxWorkers=2` 全绿

## 5. 测试 → G1

- [x] 5.1 后端受影响包测试（串行 `-p 1`，树莓派并行启动多套测试容器会打满 SD 卡 IO）：`cd backend-go && go test -count=1 -p 1 ./internal/admin/handler ./internal/platform/airouter ./internal/platform/database ./internal/platform/modelcatalog` → 全绿
- [x] 5.2 前端受影响测试：`cd front && pnpm test:unit AIProviderManagement AIModelDetail VendorDialog SettingsSidebar SettingsWorkspace useAIModels useSettingsNavAlerts AIRouterCapabilityRoutes --maxWorkers=2` → 全绿
- [x] 5.3 `cd front && pnpm test:unit primitives-contract --maxWorkers=2` → 裸控件基线不升
- [x] 5.4 `cd front && pnpm lint && pnpm exec nuxi typecheck && pnpm build` → 通过
- [x] 5.5 `cd backend-go && golangci-lint run ./... && go vet ./... && go build ./...` → 通过
- [x] 5.6 `openspec validate rework-ai-model-manager-and-nav-badges` → valid
- [x] 5.7 agent-browser 走查 `ui-design.md` Acceptance A-1～A-12 + 1440×900 / 1920×1080 视觉检查 + 375×812 窄屏，证据建账 `ui-verification/report.md`；派 `code-review` 与 `ui-review` 子线程并按意见处置，记录 `review.md`
- [x] 5.8 `bash scripts/dev/deploy-frontend.sh` → 静态产物部署成功、后端健康检查通过

## 6. 文档 → G1

<!-- doc-impact: flow, api -->

- [x] 6.1 更新 `docs/reference/flow/ai-summary.md`：AI 模型页主从分栏、模型规格 / 能力字段（显示名称、上下文窗口、最大输出 tokens、图片输入、元数据来源）、models.dev 填入、模型级测试、供应商弹窗（超时配置与测试连接）与设置侧栏红点引导
- [x] 6.2 更新 `docs/reference/api/`：`GET /api/ai/models` 新字段、`PUT /api/ai/models/:id` 新字段与校验、新增 `POST /api/ai/models/:id/test` 与 `GET /api/ai/model-catalog/lookup`
- [x] 6.3 归档前运行 `bash scripts/harness/doc-impact.sh verify` → 声明域对账通过

## 7. 验证 → G2

- [x] 7.1 `cd front && pnpm lint` → 无 error
- [x] 7.2 `cd front && pnpm exec nuxi typecheck` → 无类型错误
- [x] 7.3 `cd front && pnpm test:unit --maxWorkers=2`（先停其它 pi 会话）→ 受影响用例全绿；域外红测试已按 `test-patrol.sh --register` 登记
- [x] 7.4 `cd front && pnpm build` → 构建成功
- [x] 7.5 `cd backend-go && go test -count=1 -p 1 ./internal/admin/handler ./internal/platform/airouter ./internal/platform/database ./internal/platform/modelcatalog` → 全绿
- [x] 7.6 `cd backend-go && golangci-lint run ./... && go vet ./... && go build ./...` → 全绿
- [x] 7.7 `openspec validate rework-ai-model-manager-and-nav-badges` → valid
- [x] 7.8 `bash scripts/harness/doc-impact.sh verify` → 通过
- [x] 7.9 `bash scripts/harness/intent-check.sh openspec/changes/rework-ai-model-manager-and-nav-badges --phase archive` → 通过
- [x] 7.10 `bash scripts/harness/archive-readiness.sh rework-ai-model-manager-and-nav-badges`（归档前）→ 全绿，或列明缺口并处置

### 目标对账

- G1：到了 ——AI 模型页已是左供应商/模型树 + 右模型详情双栏，点左切右、`?model=` 还原；显示名称 / 上下文窗口 / 最大输出 tokens / 图片输入 / 来源落库，改完保存刷新后值还在，上下文 < 输出上限被拒；模型级测试内联结果；「填入模型信息」命中 models.dev 只填草稿（null 不覆盖）。证据：后端 `internal/admin/handler` / `airouter` / `database` / `modelcatalog` 测试全绿（database 包一次测试容器连接抖动，单独重跑通过）；前端受影响 11 个测试文件 145 用例全绿、typecheck / lint 0 error；实机取证 `ui-verification/report.md` A-1～A-5、A-9～A-12 全 pass。
- G2：到了 ——无可用模型时「AI 模型」亮红点，必填 / 关键能力路由缺配时「能力路由」亮红点，配齐后保存即时消失，可选能力缺配不亮，加载 / 失败不误报。证据：`useSettingsNavAlerts` / `SettingsSidebar` / `SettingsWorkspace` 测试全绿；实机取证 A-6 pass。
