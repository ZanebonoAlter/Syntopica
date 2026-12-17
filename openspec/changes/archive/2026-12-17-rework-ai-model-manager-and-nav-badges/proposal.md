<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- intent: pinned -->
<!-- constraint-domains: ai-summary -->
<!-- diagrams: none(无新增架构/数据流图：布局与交互契约由 ui-design.md 与 ui-prototype 承载，字段、接口与状态以 spec/design 表格描述) -->

## Why

AI 模型页现在是一摞供应商卡片，模型只能改启用、类型、思考档三项，想查看或填写模型的上下文长度、输出上限、图片能力只能干瞪眼；参考 pi-web 的「左供应商/模型树 + 右模型详情」才能把模型当作一等公民来配置与检查。设置页左导航目前没有任何未配置提示，用户不知道 AI 模型还没配、能力路由的必填/关键还缺着，没有引导入口。

## What Changes

- **AI 模型页改主从双栏**：左侧为供应商 / 模型树（供应商 logo 与名称、已启用/总数计数、组内模型、选中态；供应商的刷新模型列表 / 测试连接 / 编辑 / 删除收进该行的 popover 菜单），右侧为选中模型的详情表单。
- **模型详情表单**：模型 ID（只读）、显示名称、启用开关、模型类型、图片输入、默认思考档、支持 xhigh/max、上下文窗口（tokens）、最大输出 tokens、高级信息（所属供应商 / Base URL / 最近可见 / stale 状态），以及「测试」「保存」动作；模型测试结果内联展示。模型规格区提供「填入模型信息」：调 models.dev 目录查询并自动填入上下文窗口 / 最大输出 tokens / 图片输入（不自动保存，来源记为 `models_dev`；手工修改后来源重置为 `manual`），模型概览信息卡展示数据来源（models.dev / 手工填写）。宽容器时表单右侧显示只读信息卡（模型概览 / 使用此模型的能力路由可点击跳转 / 供应商与端点（含供应商超时只读）），窄容器折到表单下方。不展示价格四栏。
- **供应商新增/编辑弹窗设计**：沿用既有 `VendorDialog`（`AppDialog lg`）两段式——可搜索分组预设卡片 + 接入配置（名称/Base URL 必填、类型仅自定义、API Key 保留/清除、启动命令可选）+ 高级折叠（超时默认 600 秒且 ≥1、思考方言、结构化输出）；底部测试连接内联结果、`AppSaveStatus`、取消与主按钮（新增「保存并拉取模型」/ 编辑「保存」）。超时只在供应商级配置，模型详情信息卡只读展示。
- **模型级字段落库与接口**：`ai_models` 新增 `display_name`、`context_window`、`max_output_tokens`、`supports_vision`、`metadata_source`；`PUT /api/ai/models/:id` 扩展请求与校验（非负整数、最大输出不得大于上下文、空串/0 = 未设置、来源枚举 `manual`/`models_dev`）；新增 `POST /api/ai/models/:id/test`（llm 发最小 chat、embedding 发最小 embed，返回成功/失败/耗时/错误）；新增 `GET /api/ai/model-catalog/lookup`（后端代理并缓存 models.dev 目录，按模型名匹配返回规格元数据，未命中 / 上游不可达返回 `found=false`）；刷新模型清单 SHALL 保留用户手填字段不重置。
- **设置页左导航红点引导**（仅设置页左导航的「AI 模型」「能力路由」两项，静态未配置口径）：「AI 模型」无可用模型（无启用且非 stale 的模型，且所属供应商启用）时亮；「能力路由」必填（embedding、topic_tagging）或关键（digest_polish）任一能力绑定链为空时亮。保存模型 / 路由后红点即时更新。
- **范围外（另开 change）**：AI 模型零配置时的 ModelScope 下载 / 显存探测 / 一键启动引导由 `add-local-model-bootstrap-wizard` 承接；本 change 保持现有空态引导，只做壳与详情页。
- **范围外**：pi-web 式模型级高级覆盖（Base URL 覆盖 / API 覆盖 / Headers / 图片大小上限 / 兼容性开关 / 思考等级映射）本轮不搬；不动 `airouter` 连接层（无 SSE / streaming）；超时沿用供应商级，仅模型测试接口设 30 秒上限。

## Capabilities

### New Capabilities

无（不新建 capability，改动落在既有 `ai-vendor-model` 与 `settings-workspace`）。

### Modified Capabilities

- `ai-vendor-model`：模型新增显示名称 / 上下文窗口 / 最大输出 tokens / 图片输入支持 / 元数据来源字段及其更新校验、models.dev 目录查询与填入、模型级测试接口，以及刷新清单保留用户字段、模型详情主从界面契约。
- `settings-workspace`：AI 模型 section 改为主从双栏布局与模型详情表单；设置导航「AI 模型」「能力路由」两项增加未配置红点（静态口径与判定规则）。

## Impact

- 后端：`backend-go/internal/models/ai_models.go`（AIModel 新字段）、`backend-go/internal/admin/handler/ai_handler.go`（UpdateModelRequest / modelPayload / UpdateAIModel / 新增 TestAIModel 与 LookupModelMetadata）、`backend-go/internal/admin/routes.go`（注册 `POST /ai/models/:id/test`、`GET /ai/model-catalog/lookup`）、`backend-go/internal/platform/modelcatalog/`（models.dev 目录拉取与缓存）、`backend-go/internal/platform/database/`（版本化迁移加列）。
- 前端：`front/app/types/ai.ts`、`front/app/api/aiAdmin.ts`、`front/app/features/ai/components/`（AIProviderManagement / VendorCard 退场或重构、新增模型详情与模型树组件、VendorDialog 契约校差）、`front/app/features/ai/composables/`、`front/app/features/settings/components/SettingsWorkspace.vue` / `SettingsSidebar.vue`、新增 `useSettingsNavAlerts`。
- 依赖/数据库：新增五个 `ai_models` 列（可空/默认值，无破坏性回填）；外部依赖 models.dev 公共目录（带内存缓存与失败兜底，不阻断手工填写）；无需用户手工操作，旧数据字段为空时界面按未设置展示。
- 文档：`docs/reference/flow/ai-summary.md`、`docs/reference/api/`（AI 模型接口变更）。
