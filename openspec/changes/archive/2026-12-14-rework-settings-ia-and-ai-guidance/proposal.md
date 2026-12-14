<!-- intent: pinned -->
<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- diagrams: none(设置页信息架构与能力路由主从分栏的布局、状态矩阵已由 ui-design.md 的原型与 State Matrix / Layout Contract 表达，无跨模块调用链变化，不需要额外架构图) -->

## Why

首页改完后，订阅源、AI 配置、能力路由这三块核心配置在设置页里缺少「该配什么、配了管什么」的引导，用户只能靠猜：不知道必须配哪几条能力、不知道某条能力没配会连累哪条业务链路（翻译、润色这类隐式依赖尤其看不出来），也不知道当前向量维度是多少、换模型会有什么后果。

同时设置页把「要填的配置」和「用来看状态的诊断信息」混在同一个面板里；更根本的是，**现有版式没有给文字留空间**——能力路由行头固定 172px、侧栏固定 200px、整个设置页是自建全高 flex 壳（不在 `layout.md` 四模式内、也未登记例外），中文说明只能竖着挤成三四行。在固定窄栏里堆文案，怎么排都难受。

因此本 change 不再「在旧版式上补文字」，而是**重做设置页的壳体、导航与能力路由页版式**，用位置、密度与空间表达层级，用现代浏览器特性替代手写定位与展开态。

## What Changes

- **设置页壳体改走 `AppPageShell`**：为 `AppPageShell` 增加全高 split 能力（shell 自管 height + 主从栏各自滚动），设置页以 split 模式承载「侧栏 + 内容区」，不再自建 flex 壳。
- **导航重排为三区**：侧栏由「内容管理 / AI 配置 / 数据源与网络 / 运行状态」四组 7 项，重排为「内容 / 配置 / 诊断」三区；侧栏宽度由固定 200px 改为自适应。旧 section 键与 tab 键的深链重定向 SHALL 继续可用。
- **能力路由页改为主从分栏**：左侧九条能力紧凑列表（按必填 / 关键 / 可选分档分组），右侧为选中能力的详情（供血说明、缺配后果、降级链、健康状态）；**模型池收进详情区**；交互由「拖拽为主」改为「点选为主、拖拽为辅」。
- **必填/关键分层用位置表达**：`embedding`、`topic_tagging` 为必填档（缺任一条触发全局暂停），`digest_polish` 为关键档（缺了日报生成失败但不触发暂停），其余六条为可选；可选能力默认收起为摘要行。
- **向量维度只读可见 + 换模型重算提醒**：新增后端只读接口，从向量存量数据返回当前生效维度；AI 模型页展示该维度；更换 embedding 绑定模型时 SHALL 弹出确认对话框说明需全量重算。界面 SHALL NOT 提供设置维度的输入项。
- **混合型面板拆分**：把夹在诊断面板里的可编辑配置项拆出来归位到配置区——日报生成时刻（迁入新 section「定时与自动化」）、研究数据源订阅 Key（留配置区，连通状态卡迁诊断区）、AI 健康的「自动拉起本地模型」开关（迁入 AI 模型页）。诊断面板内 SHALL NOT 再含可编辑配置项。
- **引入现代浏览器特性**：container queries（栏宽自适应）、`:has()`（状态联动）、anchor positioning + popover（思考档与添加模型浮层，替代手写 fixed 定位 + clamp）、原生 `<dialog>`（确认框）、View Transitions（列表 ↔ 详情过渡）、content-visibility（长列表渲染）。兼容边界为用户自用浏览器，不做降级。
- **同步修订 spec**：`settings-workspace` 的「四分组 7 项」与壳体描述、`ai-capability-routing` 的「九条能力行内均须渲染供血说明」（主从后仅选中能力渲染详情）。

**范围边界（分两批）**：本 change 覆盖壳体、三区导航、能力路由主从分栏、AI 模型页维度、诊断区去配置控件与拆分、换模型确认框。**其余面板的版式重做**（订阅源主从、数据源与网络各面板、诊断区各面板、页边注）留后续 change，本轮仅保证它们在新壳体下正常承载、不重排。

## Capabilities

### New Capabilities
- `embedding-dimension-visibility`: 当前生效向量维度的只读可见性，含后端只读查询接口、AI 模型页展示、换绑 embedding 模型时的重算确认；明确维度不可配置、换绑时无法预知新模型维度故提醒只能是风险提示而非精确数值。

### Modified Capabilities
- `settings-workspace`: 壳体由自建全高 flex 壳改为 `AppPageShell` 全高 split；导航由「四组 7 项」改为「内容 / 配置 / 诊断」三区且侧栏宽度自适应；混合型面板的可编辑配置项拆出归位，诊断面板内不再含配置项；旧键深链重定向行为保持不变；spec 尾部与实现不符的旧式章节清理。
- `ai-capability-routing`: 能力路由页由「九条平铺泳道」改为主从分栏（左侧分档列表 + 右侧详情）；交互由拖拽为主改为点选为主、拖拽为辅；模型池收进详情区；「供血对象」说明的渲染位置由「每条能力行内」改为「选中能力的详情区」，分档（必填 / 关键 / 可选）与缺配后果文案 SHALL 与后端实际降级行为一致。

## Impact

- **基础组件**：`front/app/components/ui/AppPageShell.vue` 增加全高 split 能力（shell 自管高度与主从栏滚动）；`docs/reference/standard/frontend/layout.md` 同步该能力描述。
- **前端**：`front/app/features/settings/components/`（`SettingsWorkspace.vue` 壳体与分区元数据、`SettingsSidebar.vue`、`SettingsSidebar.test.ts`、`SettingsSectionSchedulers.vue`、`SettingsSectionDatasources.vue`、`SettingsSectionAiHealth.vue`、`SettingsSectionDatasourcesNetwork.vue`、`SettingsSectionRuntimeStatus.vue`、`legacyRedirects.ts`）；`front/app/features/ai/`（`composables/useAIRoutes.ts`、`components/AIRouterCapabilityRoutes.vue` 重写、`components/CapabilitySwimlane.vue` 重写、`components/ModelPoolStrip.vue` 收进详情区、`components/AIProviderManagement.vue`）。
- **后端**：新增只读接口（`backend-go/internal/admin/routes.go` + handler），从向量存量（`topic_tag_embeddings.dimension` 等）聚合当前生效维度；不新增任何维度配置键。
- **Specs**：`settings-workspace`（修订）、`ai-capability-routing`（修订）、`embedding-dimension-visibility`（新增）。
- **测试面**：`AIRouterCapabilityRoutes.test.ts`（542 行选择器级断言，主从分栏后基本重写）、`SettingsSidebar.test.ts`（分组标题字面量）、`SettingsWorkspace.test.ts`（section 模块路径 mock）、`primitives-contract.test.ts`（裸控件基线，新代码须走 `App*` 组件）。
- **不受影响**：`embedding-dimension-contract` 的维度真相源契约不变；能力枚举九条保持原样。
