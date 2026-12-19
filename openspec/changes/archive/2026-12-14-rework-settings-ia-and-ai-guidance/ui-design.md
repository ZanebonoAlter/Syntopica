<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-acceptance-contract: v1 -->

# rework-settings-ia-and-ai-guidance · UI 设计契约

## User Journey

**入口**：首页 → 设置（`/settings`）；首页「去配 AI」告警、顶栏 AI 健康心跳图标、通知面板「去配置」等既有深链继续作为入口。

**主任务**
1. 打开能力路由页，在左侧列表一眼看出哪几条必填 / 关键 / 可选，选中某条后在右侧详情看「它供血什么、没配会怎样」，并就地补齐绑定。
2. 打开设置页，判断「哪些入口是要我填的、哪些只是给我看的」，不在诊断面板里找配置项。
3. 打开 AI 模型页，确认当前向量维度；更换向量模型时知道要全量重算。

**次任务**
- 在配置区完成订阅源、数据源、代理、日报生成时刻等常规配置。
- 在诊断区查看 AI 健康快照、队列积压、调度器状态、数据源连通性。

## Information Architecture

### 壳体

设置页 SHALL 走 `AppPageShell` 的**全高 split** 模式（`as="main"`）：`aside` 承载三区导航侧栏，`main` 承载内容区。SHALL NOT 继续使用自建全高 flex 壳。

- `AppPageShell` SHALL 新增全高能力：shell 自管高度（`100dvh` 减去头部）、主栏与从栏各自独立滚动、栏高随容器确定。现有 `split` 只声明栏宽上下限与从栏 overflow，本轮补齐高度与主栏滚动。
- 侧栏宽度 SHALL 自适应（container query），不再固定 200px；`--aside-min` / `--aside-max` 由容器决定。
- 内容区内的主从型页面（如能力路由）SHALL 复用同一 split 能力，以 `as="section"` 嵌套、`gutter=0` 避免双层内边距。

### 三区导航

| 区 | 导航项 | section key | 内容 |
| --- | --- | --- | --- |
| 内容 | 订阅源 | `feeds` | 不变，仍为默认落点（本轮不重排版式） |
| 内容 | 兴趣画像 | `preferences` | 不变 |
| 内容 | 页边注 | `margin-notes` | 不变（本轮不重排版式） |
| 配置 | AI 模型 | `ai-providers` | 供应商与模型清单；**新增**「自动拉起本地模型」开关；**新增**当前向量维度只读块 |
| 配置 | 能力路由 | `capability-routes` | **主从分栏**（见下） |
| 配置 | 数据源与网络 | `datasources-network` | 复合 section，tabs：Firecrawl / 博查 / 网页搜索 / RSSHub / 出站代理 / 研究数据源（仅 Key 配置） |
| 配置 | 定时与自动化 | `schedule-settings`（新增） | 日报生成时刻 |
| 诊断 | 运行状态 | `runtime-status` | 复合 section，tabs：AI 健康 / 队列 / 调度器状态 / 数据源连通状态 |

区标题固定为「内容 / 配置 / 诊断」，SHALL 不可点击。

### 能力路由页：主从分栏

| 栏 | 内容 |
| --- | --- |
| **左：能力列表** | 九条能力按档分组（必填 / 关键 / 可选），每项一行：能力名 + 状态（`已配 N` / `未配置`）+ 未配置时的警示标记。列表项可选中，当前选中项高亮。 |
| **右：能力详情** | 选中能力的完整信息与配置：① 头部（能力名 + 档位 + 健康状态）；② 供血对象说明；③ 缺配后果（**仅未配置时渲染**）；④ 降级链（有序列表：序号 + 模型名 + 供应商 + 思考档 + 上移/下移 + 移除）；⑤ 「添加模型」入口（popover 列出可选模型）。 |

**分档（文案不得写错）**

| 档 | 能力 | 档说明 |
| --- | --- | --- |
| 必填 | `embedding` 向量嵌入、`topic_tagging` 主题提取 | 缺任意一条，分析流水线整体停摆 |
| 关键 | `digest_polish` 日报润色 | 缺了日报生成不出来，其余不受影响 |
| 可选 | `summary`、`open_notebook`、`feed_discovery`、`data_enrichment_news`、`data_enrichment_analysis`、`ai_detection` | 未配置不阻断保存 |

必填档两条在后端核心健康判定内（`aihealth.go` `coreHealthCapabilities`），缺任一条 → `healthy=false` → 暂停门生效 → 打标/嵌入/翻译/AI 判定 worker 全部停领作业、定时任务被跳过。关键档的 `digest_polish` **不在**核心健康判定内，缺它**不**触发全局暂停，仅日报生成链路失败。

- 模型池 SHALL 收进详情区（作为「添加模型」popover 的候选来源），SHALL NOT 作为页面级常驻条。
- 选中状态 SHALL 可由 URL 承载（`?section=capability-routes&capability=<key>`），使深链与刷新可还原；未指定时默认选中列表首项。
- 既有 `focus_capability` 深链（观测面板「定位」跳转）SHALL 改为选中对应能力而非滚动 + 脉冲高亮。
- SHALL NOT 出现「3/7 已配」类完成度计数。

### URL 与旧键兼容

- 既有 section key（`feeds` / `preferences` / `margin-notes` / `ai-providers` / `capability-routes` / `datasources-network` / `runtime-status`）SHALL 保持不变。
- 旧键重定向继续有效：`proxy/firecrawl/bocha/rsshub` → `datasources-network&tab=<旧键>`；`ai-health/queues` → `runtime-status&tab=<旧键>`；`searxng` → `datasources-network&tab=web-search`。
- `schedulers` 旧键 SHALL 重定向到 `runtime-status&tab=schedulers`（只读调度器状态），日报生成时刻改由 `section=schedule-settings` 承载。
- `datasources` 旧键 SHALL 重定向到 `runtime-status&tab=datasource-status`（原面板主体是连通状态卡）。
- 非法 tab 值回退该复合 section 的默认子 tab 并清除非法参数。

## Interaction Contract

**主操作**
- 能力路由：点击左侧列表项选中能力 → 右侧详情切换（View Transition）；详情区「添加模型」→ popover 列出可选模型 → 点选加入降级链；降级链内「上移 / 下移」调整优先级；「移除」从链中摘除；「保存路由」提交。
- 降级链 SHALL 支持拖拽排序作为**辅助**手段，拖拽不是唯一入口。
- AI 模型页：新增供应商、启用模型、刷新清单、删除供应商（现有交互不变）；「自动拉起本地模型」开关（保存走既有 `PUT /api/ai/health/auto-start-models`）。

**次操作**
- 诊断区：重新检测、探测连通、切换 24h/7d 窗口等只读刷新操作（现有交互不变）。
- 诊断区允许**既有运维操作**：调度器状态 tab 每条调度器的手动「执行」按钮 SHALL 保留（用户 2026-12-12 拍板）。它不是配置控件。

**危险操作**
- 更换 embedding 能力绑定的模型：保存时 SHALL 先弹确认对话框说明后果（维度可能变化、需全量重算、索引需重建），用户确认后才写入。SHALL NOT 静默通过。
- **触发条件**：保存前后 embedding 绑定列表不同 **且** 保存后非空时弹框。**清空** embedding 绑定不弹框——走必填警示、不拦截。
- **取消行为**：用户取消确认框时，embedding 的本地编辑草稿 SHALL 回退到保存前状态（使「取消则绑定不变」在界面上直接可见），而非仅不写入。

**反馈**
- 必填 / 关键能力未配置：左侧列表项 SHALL 有常驻警示标记（不依赖 hover），右侧详情渲染后果块；两者权重 SHALL 可区分于可选能力。
- 可选能力未配置：左侧列表项显示中性「未配置」，右侧详情渲染中性后果说明，不阻断保存。
- 保存失败的既有 `AppSaveStatus` 错误态与 retry 保持不变。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 必填 / 关键 / 可选用**分档分组 + 位置**表达，不靠每行常驻徽章；缺配后果仅在未配置时渲染 | panel | 不得改回九条平铺 + 徽章区分；不得改为 hover 才可见；不得改为保存时校验报错 | pinned |
| D2 | 必填 / 关键未配置用警示态，可选未配置用中性说明，权重 SHALL 可区分 | panel | 不得两者同权重；不得对可选能力用警示色；不得把日报润色写成「缺了全局暂停」 | pinned |
| D3 | 更换 embedding 绑定模型时用确认对话框（md 档）说明重算后果，确认后才保存 | dialog | 不得静默保存；不得用 toast 事后告知；不得在保存成功后补弹 | pinned |
| D4 | 「自动拉起本地模型」开关迁入「AI 模型」页，AI 健康面板移除该开关 | panel | 不得在诊断区保留任何可编辑开关 | pinned |
| D5 | 日报生成时刻迁入新 section「定时与自动化」，诊断区「调度器状态」tab 只读 | panel | 不得在诊断 tab 内保留时刻输入框 | pinned |
| D6 | 研究数据源订阅 Key 留配置区，连通状态卡迁到诊断区 tab | panel | 不得在同一面板混放 Key 输入与状态卡 | pinned |
| D7 | 向量维度为只读展示，不提供输入框 | panel | 不得出现任何维度设置控件 | pinned |
| D8 | 设置页壳体走 `AppPageShell` 全高 split，侧栏宽度自适应（**撤销**原「不得改侧栏宽度 / 断点 / 抽屉形态」——变更来源：用户 2026-12-12） | page | 不得继续使用自建全高 flex 壳；不得在业务组件自写居中限宽 | pinned |
| D9 | 能力路由页为主从分栏：左侧九条分档列表 + 右侧选中能力详情（变更来源：用户 2026-12-12） | split | 不得回到九条平铺泳道；不得让详情区窄到需要横向滚动才能读完说明 | pinned |
| D10 | 交互以点选为主、拖拽为辅（变更来源：用户 2026-12-12） | panel | 不得让拖拽成为添加模型或调整顺序的唯一入口 | pinned |
| D11 | 模型池收进详情区，作为「添加模型」popover 的候选来源（变更来源：用户 2026-12-12） | dialog | 不得保留页面级常驻模型池条 | pinned |
| D12 | 调度器状态 tab 的手动「执行」按钮保留（用户 2026-12-12 拍板） | panel | 不得以「诊断区只读」为由删除该按钮 | pinned |
| D13 | 选中能力可由 URL 承载（`capability=<key>`），刷新与深链可还原 | page | 不得把选中态做成仅内存态 | pinned |
| D14 | 浮层用 anchor positioning + popover，替代手写 fixed 定位 + clamp | dialog | 不得新增手写坐标计算的浮层 | pinned |
| D15 | 列表 ↔ 详情、section 切换用 View Transitions 做过渡 | page | 不得为过渡引入动画库；不得让过渡阻塞交互 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 能力路由绑定链 | api `/api/ai/routes` | 现有接口，返回已存在路由及其模型绑定 |
| 能力三档分类 | 派生 `前端常量表，必填档与后端 aihealth.go coreHealthCapabilities 对齐` | 必填 = embedding + topic_tagging；关键 = digest_polish；其余六条可选 |
| 能力缺配后果文案 | 派生 `前端文案表，逐条对齐后端实际降级行为` | 九条各一条，仅未配置时渲染 |
| 能力供血对象说明 | 派生 `前端文案表（现有 routeDescriptions）` | 现有能力，渲染位置由行内改为详情区 |
| 当前向量维度 | 表 `topic_tag_embeddings.dimension` | 读存量聚合；本 change 新增只读接口暴露 |
| 维度对应的模型 | 表 `topic_tag_embeddings.model` | 与维度同源聚合 |
| 向量存量为空 | 派生 `维度查询返回空集` | 显示「尚未产生向量」而非报错 |
| 自动拉起本地模型开关 | api `/api/ai/health/auto-start-models` | 现有接口，迁移入口不改数据源 |
| 日报生成时刻 | api `/api/ai/settings` | 现有接口，迁移入口不改数据源 |
| 研究数据源订阅 Key | 表 既有 Key 字段 | 现有配置项，迁移入口不改数据源 |
| 数据源连通状态 | api 既有探测结果 | 现有状态卡，迁移入口不改数据源 |

## 明确不做

- 不出现配置完成度清单、进度条、打卡式总览页。
- 不出现「3/7 已配」「必填 1/2」这类完成度计数。（供应商卡片上既有的「承载 N 能力」chip 是**依赖计数**——说明该供应商被多少能力路由依赖——不属于完成度计数，保留。）
- 不出现强制性的首次配置向导步骤条，也不出现阻塞使用的模态引导。
- 不出现「设置向量维度」的输入框、下拉或滑块。
- 不出现「云端 vs 本地模型」的选型推荐位或模型推荐列表。
- 不出现能力枚举的新增/删除入口，九条能力保持原样。
- 不出现在保存路由时对「可选能力未配置」的拦截或报错。
- 不出现在诊断区内的任何可编辑配置控件。
- 不出现页面级常驻的模型池条。
- 不出现第二个导航层级（不在侧栏内再嵌分组折叠树）。
- 本轮不重排订阅源、数据源与网络各面板、诊断区各面板、页边注的版式（留后续 change）。

## State Matrix

| 界面 | loading | empty | error | success |
| --- | --- | --- | --- | --- |
| 能力路由 · 列表 | 骨架占位，保持列表骨架形状 | 列表恒有九条（能力固定），无空态 | 加载失败：列表区显示错误 + 重试 | 三档分组 + 九条列表项渲染 |
| 能力路由 · 详情 | 详情区骨架，不清空列表 | 未选中（非法 capability 参数）：回退选中首项 | 加载失败：详情区错误 + 重试，列表保持可用 | 渲染头部 / 供血 / 后果（未配置时）/ 降级链 / 添加入口 |
| 能力路由 · 降级链 | — | 链为空：显示「未配置」+ 后果 + 添加入口（不显示空拖放槽） | 保存失败由 `AppSaveStatus` 承载 | 有序列表渲染 |
| AI 模型页 · 维度 | 维度区域骨架占位，不阻塞页面其余部分 | 存量为空：显示「尚未产生向量」 | 接口失败：维度区域显示不可用说明 + 重试入口 | 显示维度数值与来源模型 |
| AI 模型页 · 供应商列表 | 现有加载态 | 「还没有供应商」既有空态 | 现有错误态 | 正常渲染供应商卡片 |
| 换模型确认对话框 | 保存中禁用确认按钮 | 不适用 | 保存失败：对话框关闭后由 `AppSaveStatus` 承载 | 确认后保存成功并刷新绑定链 |
| 三区导航 | 无（非异步） | 无 | 无 | 三区标题与导航项渲染 |
| 诊断区各面板 | 现有加载态 | 现有各面板空态文案 | 现有错误态 | 正常渲染 |

**错误恢复路径**：维度查询失败不影响 AI 模型页其余功能，重试入口就地提供；路由保存失败沿用现有 retry；换模型确认后保存失败回到 `AppSaveStatus` 错误态，绑定链保持保存前状态。

## Layout Contract

**布局模式**：设置页壳体 = `AppPageShell` **全高 split**（`as="main"`，`aside-side="left"`）：从栏 = 三区导航侧栏（`--aside-min` 200px / `--aside-max` 280px，container query 自适应），主栏 = 内容区（`flex:1; min-width:0`）。shell 自管高度，主从栏各自独立滚动；页面本身不出现纵向滚动。

**嵌套 split**：能力路由页在主栏内再嵌一层 `AppPageShell` 全高 split（`as="section"`，`gutter=0`）：从栏 = 能力列表（`--aside-min` 240px / `--aside-max` 320px），主栏 = 能力详情。详情区宽度随容器自适应，SHALL 保证说明文字横向排布、不出现「一行断成三四行」的竖排挤压；详情区内容另设 `max-width: 980px`（宽屏下右侧留白，为长文可读性设）。

**目标视口**：桌面 1440×900、1920×1080。窄屏（<768px）沿用现有机制：侧栏收进 `AppSidebarDrawer` 抽屉；能力路由主从在窄屏线性化为单栏（列表 ↔ 详情互斥切换）。设置页 375px 不破版基线保持。

**对话框尺寸档**：换模型确认对话框用 `md`（560，92vw 上限）。既有新增供应商等弹窗尺寸不变。`AppDialog` 内胆 SHALL 改用原生 `<dialog>`（焦点陷阱、top layer、Esc、backdrop 由浏览器提供），对外 API 不变。

**现代特性使用**（兼容边界：用户自用浏览器，不做降级）

| 特性 | 用途 |
| --- | --- |
| container queries | 侧栏与详情区宽度随容器自适应，摆脱固定像素栏宽 |
| `:has()` | 未配置状态联动列表项与详情区样式，不靠 JS 加 class |
| anchor positioning + popover | 思考档下拉、「添加模型」浮层，替代手写 fixed 定位 + clamp |
| 原生 `<dialog>` | `AppDialog` 内胆，提供焦点陷阱与 top layer |
| View Transitions | 列表 ↔ 详情、section 切换过渡 |
| content-visibility | 诊断区长列表渲染性能 |

## Component Reuse

**复用既有**
- 壳体：`AppPageShell`（新增全高 split 能力）、`AppSidebarDrawer`（窄屏导航抽屉）
- 浮层：`AppPopover` / `AppDropdownMenu`（锚定浮层底座）、`AppDialog(md)`、`AppConfirmDialog`
- 控件：`AppButton`、`AppInput`、`AppToggle`、`AppTooltip`、`AppTabs`、`AppSectionHeader`、`AppSaveStatus`、`AppSkeleton`
- 思考档下拉：按 D14 用 anchor positioning + popover 自建，**不复用 `AppSelect`**（`AppSelect` 内胆为 reka-ui Select，非锚定 popover；本轮现代特性优先）
- 业务：`VendorCard`、`FeedMasterList`、`FeedDetailEditor`、各 `SettingsSection*.vue`（本轮不重排版式）

**需要新增**
- `AppPageShell` 全高 split 能力（基础组件增强，非新组件）
- 能力列表项组件（左侧列表的单行：名称 + 状态 + 警示标记 + 选中态）
- 能力详情组件（右侧：头部 / 供血 / 后果 / 降级链 / 添加入口）
- 降级链项组件（序号 + 模型 + 供应商 + 思考档 + 上移下移 + 移除 + 拖拽手柄）
- disclosure 折叠能力：仓库无 accordion / collapsible 原语，可选区列表分组如需折叠，新增最小原语

**约束**：不得新增基础组件类型（新样式一律走 `theming.md` 统一组件与时长 token）；不得写裸 `<button>` / `<select>`（`primitives-contract.test.ts` 基线）；新浮层不得写死 z-index（走 `Z_INDEX` / `nestedOverlayZ`）。

## Prototype

见 `ui-prototype/index.html`（可点静态原型，独立 HTML + fixture 数据，不连真实 API、不改产品代码）。

**产物**

| 文件 | 说明 |
| --- | --- |
| `ui-prototype/index.html` | 唯一入口原型（功能原型 `functional`）。零依赖静态页，双击即可打开 |
| `ui-prototype/fixture.json` | 数据权威源。`index.html` 内联同一份 JSON（`<script type="application/json" id="fixture">`），因为 `file://` 下浏览器拒绝 fetch；改数据必须两处同步 |
| `ui-prototype/skeleton/` | 空目录，本轮未产出骨架页 |

**打开方式**：直接双击 `index.html`（`file://`，无需服务）。桌面看 1440×900 / 1920×1080；窄屏 375×667 看抽屉与主从线性化。深浅两套主题用页面上的「切换主题」。

**页面顶部的「原型工具条」不属于产品界面**，是评审辅助：向量维度四态切换（点按自动跳到「配置 · AI 模型」）、模拟保存失败、URL 回显、重置原型状态、切换主题。产品实现里没有这一条。

**fixture 口径**

- **业务事实（逐条照抄，不随示例数据改动）**
  - 九条能力枚举与中文名：照抄 `front/app/features/ai/composables/useAIRoutes.ts` 的 `routeLabels`。
  - 供血对象说明：照抄同文件 `routeDescriptions`，一字未改。
  - 三档分类与档说明：必填 = `embedding` + `topic_tagging`；关键 = `digest_polish`；其余六条可选。
  - 九条缺配后果文案：逐条对齐后端实际降级行为；`digest_polish` 明确写「不触发全局暂停」。
  - 复合 section 的 tab 键：数据源与网络六个、诊断区四个，与既有 section / tab 键一致。
- **诚实占位（非业务事实）**
  - 供应商 / 模型：`示例供应商 A/B/C`、`示例模型-A1…`；路由 `示例路由 01`；调度器 `示例调度器 01`。
  - 时间戳、队列计数、下次运行、错误码、baseUrl 一律 `—`。
  - 向量维度块带「示例数据」标；健康文案 `示例数据 · 降级已兜底`；Key 输入框 placeholder `示例数据 · Key`。
  - 本轮不重排的面板（订阅源 / 兴趣画像 / 页边注 / 数据源与网络其余 tab）写「本轮不变，原型不覆盖」。

**与真实接口的解耦**：原型不 fetch 任何接口。保存路由、添加 / 移除模型、调序、切换思考档、删除供应商、探测连通、重新检测、刷新模型列表、执行调度器全部只改内存状态，点「重置原型状态」复原。真实数据源见 `## Data Provenance`；原型不回答「数据从哪来、怎么算」。

**主模式判断**：主模式是 **`split`（布局）+ `dialog`（危险确认）**，不是 `canvas`。理由：能力路由的操作对象是「一条能力 ↔ 一条有序模型链」，链内顺序用序号 + 上移 / 下移即可表达，不依赖多个对象的空间关系或相对位置（不满足 `interaction.md` 判据 P1），因此原型用可点 HTML，不采用画布类的「状态图 + 操作表」形态。`popover` 承载思考档下拉与「添加模型」候选（D11 / D14，判据 P6）；`dialog`（`md` 档）只用于换 embedding 绑定的破坏性确认（D3，判据 P3）。

**契约条目覆盖表**

| 契约条目 | 原型位置 | 状态 |
| --- | --- | --- |
| 壳体 = `AppPageShell` 全高 split，页面本身不出现纵向滚动 | `.shell`（`container-type: inline-size`，侧栏 `clamp(200px, 20cqw, 280px)`）；1440 / 1920 实测 `documentElement.scrollHeight === clientHeight` | 覆盖 |
| 三区导航「内容 / 配置 / 诊断」，区标题不可点击 | `.nav__zone` 是 `<p>`；八个 `.nav__item` | 覆盖 |
| 能力路由主从分栏，详情区够宽 | `.cap__body` = 列表（`clamp(240px, 26cqw, 320px)`）+ 详情；供血说明在 1440 / 1920 下实测单行 | 覆盖 |
| 左栏九条分三档 + 状态 + 未配置警示标记 | `.cap-group` / `.cap-item`；`:has()` 联动左侧 2px 竖线与告警色文字，常驻不依赖 hover | 覆盖 |
| 右栏详情：头部 / 供血 / 后果（仅未配置）/ 降级链 / 添加模型 | `.detail__head` / `.detail__block` / `.consequence` / `.chain` / `[data-action="open-add"]` | 覆盖 |
| 必填 = 警示、关键 = 关注、可选 = 中性，权重可区分 | `.consequence--alert / --warn / --neutral` + 档位名写进标签；列表项左竖线按档取色 | 覆盖 |
| 模型池收进「添加模型」popover，无页面级常驻条 | `#pop-add`（`popover` + anchor positioning） | 覆盖 |
| 点选为主、拖拽为辅 | 上移 / 下移 / 移除按钮为主入口；`draggable` 行是辅助 | 覆盖 |
| 选中态由 URL 承载 | `?section=capability-routes&capability=<key>`（`history.replaceState`；另接受 `focus_capability` 别名） | 覆盖 |
| 换 embedding 绑定弹确认框（`md` 560） | `#dlg-embed`：原生 `<dialog>`，三条后果 + 「取消则绑定不变」 | 覆盖 |
| 清空 embedding 不弹框 | 保存只在「保存前后不同 且 保存后非空」时弹 | 覆盖 |
| AI 模型页：供应商卡片 + 自动拉起开关 + 维度只读块 | `renderAiProviders()`；维度四态由原型工具条切换 | 覆盖 |
| 定时与自动化 = 日报生成时刻 | `renderSchedule()` | 覆盖 |
| 诊断区四 tab 无可编辑配置控件，调度器「执行」保留 | `renderRuntime()`；实测四 tab 内 `input/select/textarea = 0`、`role=switch = 0`，调度器 tab 保留 2 个「执行」 | 覆盖 |
| 现代特性 | container queries / `:has()` / anchor positioning + popover / 原生 `<dialog>` / View Transitions / content-visibility | 覆盖 |
| 明确不做（完成度计数、维度输入框、页面级模型池、诊断区配置控件、强制向导、第二个导航层级） | 原型内均无 | 覆盖 |
| 本轮不重排版式的面板 | 用「本轮不变，原型不覆盖」占位 | 占位 |

**可点主链路**

1. 打开即落在「配置 · 能力路由」：左栏九条分三档，右栏详情渲染首项（向量嵌入）。
2. 点「主题提取」（必填 · 未配置）→ 详情切换（View Transition），URL 变 `?section=capability-routes&capability=topic_tagging`，右栏渲染警示态后果块 + 「未配置」。
3. 详情「添加模型」→ popover 列候选（向量模型对非 embedding 能力标「不收该类型」，已在链中标「已在链中」）→ 点「示例模型-A1」加入降级链。
4. 再加「示例模型-B1」→ 「下移 / 上移」调序 → 拖拽行同样可调序 → 思考档下拉选「高」→ 「移除」摘除。
5. 「保存路由」→ `AppSaveStatus` 走 保存中… → 已保存；先开工具条「模拟保存失败」可看错误态 + 重试。
6. 选「向量嵌入」→ 移除原模型 → 加「示例模型-C2」→ 保存 → 弹「更换向量模型」确认框（三条后果）→ 取消则绑定回到保存前，确认则写入。
7. 清空「向量嵌入」→ 保存 → 不弹框直接保存（必填警示常驻，不拦截）。
8. 侧栏「AI 模型」→ 维度块四态、自动拉起开关、供应商卡片展开 / 删除（删除走确认框）。
9. 侧栏「诊断 · 运行状态」→ 四个 tab 切换；调度器 tab 的「执行」按钮保留。
10. 窄屏（<768px）：汉堡 → 抽屉导航；能力路由列表 ↔ 详情互斥切换（「返回能力列表」）。

**原型侧取舍（不属契约，实现时不照抄）**

- 取消换绑确认框时，原型把 embedding 草稿回退到保存前，让「取消则绑定不变」在界面上直接可见；契约要求取消时不写入，并将 embedding 草稿回退到保存前状态。
- 浮层在浏览器不支持 anchor positioning 时退回矩形定位，仅为原型自检兜底；产品实现走 `AppPopover`。
- 原型工具条的「模拟保存失败」「维度四态」是评审开关，产品里没有。

## Acceptance

### Delivery Contract（v1 交付合同）

> 归档对账由 `scripts/harness/ui-verification-trace.sh` 机检：`ui-verification/report.md` 里每个 A-ID 的最新判定必须是 `pass`，且该条依据必须点名本行声明的**每个视口**的真实 PNG（读 IHDR 宽高，不信文件名）。
> 取证环境走**临时库 + 临时后端实例**（不往真库写路由变更——A-7 / A-8 会真的清空必填能力、换 embedding 模型，在真库上做会触发全局暂停），种子从真库只读 dump `ai_vendors` / `ai_models` / `ai_routes` / `ai_route_models`。模型不可达时相关项按「未覆盖 + 原因」记账，由组件测试兜底。

| A-ID | 必验故事与打开状态 | 必验视口 |
| --- | --- | --- |
| A-1 | 打开 `/settings`：页面本身无纵向滚动条，侧栏「内容 / 配置 / 诊断」三区 8 项渲染正确且区标题不可点击；旧键 `?section=proxy` 落到 `datasources-network&tab=proxy`，`?section=datasources` 落到 `runtime-status&tab=datasource-status` | 1440x900, 375x812 |
| A-2 | 打开 `/settings?section=capability-routes`：左侧九条按必填 / 关键 / 可选三档分组，每条显示已配 N 或未配置；右侧为选中能力详情；页面无九条同屏平铺、无常驻模型池条 | 1440x900, 1920x1080 |
| A-3 | 点选某能力后 URL 携带 `capability=<key>`，刷新后仍选中同一能力；`?capability=不存在值` 回退列表首项；`?section=capability-routes&focus_capability=ai_detection` 改为选中 ai_detection | 1440x900 |
| A-4 | 详情区「添加模型」popover 锚定按钮打开、按供应商分组、已在链中 / 类型不匹配置灰并标原因；点选一个可选模型加入降级链末尾；上移 / 下移可调序；移除可摘除 | 1440x900 |
| A-5 | 降级链拖拽排序可用（辅助入口）：用拖拽手柄把第 2 项拖到第 1 位，顺序变化 | 1440x900 |
| A-6 | 未配置能力详情区渲染后果块：必填（如 topic_tagging 摘空）为红色警示态，可选（如 summary 摘空）为中性态，两者视觉权重可区分；已配置能力不渲染后果块 | 1440x900 |
| A-7 | 清空必填能力（topic_tagging）全部绑定并保存：列表项与详情区出现警示态且保存成功（不拦截） | 1440x900 |
| A-8 | 更换 embedding 绑定模型并保存：弹出确认对话框（维度可能变化 / 需全量重算 / 索引需重建），取消则绑定保持保存前状态，确认则保存成功；清空 embedding 保存不弹框 | 1440x900 |
| A-9 | 打开 `/settings?section=ai-providers`：显示当前生效向量维度、来源模型与存量行数，标明只读不可配置；维度块内无任何输入控件；「自动拉起本地模型」开关在本页 | 1440x900, 1920x1080 |
| A-10 | 诊断区四个子 tab（AI 健康 / 队列 / 调度器状态 / 数据源连通状态）内无任何可编辑配置控件（调度器「执行」按钮除外）；日报生成时刻只在 `/settings?section=schedule-settings` | 1440x900 |
| A-11 | 详情区说明文字横向排布：供血说明与后果条目自然成行，不出现逐字竖排挤压 | 1440x900, 1920x1080 |
| A-12 | 窄屏 375：侧栏收进抽屉；能力路由列表与详情互斥切换可往返；无横向溢出 | 375x812 |

- 组件 / 单元测试（真实存在的文件）：`front/app/components/ui/AppPageShell.test.ts`（全高 split）、`AppDialog.test.ts`、`front/app/features/ai/components/AIRouterCapabilityRoutes.test.ts`（主从分栏 / 三档 / 后果 / 点选 / URL 选中态 / 换绑确认）、`ThinkingLevelSelect.test.ts`、`front/app/features/ai/composables/useAIRoutes.test.ts`、`front/app/features/ai/components/AIProviderManagement.test.ts`（自动拉起 + 维度四态）、`front/app/features/settings/components/SettingsWorkspace.test.ts` / `SettingsSidebar.test.ts` / `SettingsTabsNav.test.ts`（三区 / 旧键重定向 / 默认子 tab）、`SettingsSectionScheduleSettings.test.ts`、`SettingsSectionSchedulers.test.ts`（只读 + 执行）、`SettingsSectionDatasourceStatus.test.ts`、`SettingsSectionRuntimeStatus.test.ts`、`SettingsSectionAiHealth.test.ts`、`backend-go/internal/admin/handler/embedding_dimension_test.go`。
- **agent-browser 实机取证**在 `openspec/changes/rework-settings-ia-and-ai-guidance/ui-verification/report.md` 建账：条目格式 `### A-<N> <场景>【pass|fail|未覆盖】` + 依据行 + 截图点名；截图平铺 `ui-verification/` 根目录、文件名带视口后缀；轮次账按 `### R-<N>` 块记 `mode / items / budget / shots / reason / convergence`。
- **与批准原型的差异说明**：报告里逐项记录与 `ui-prototype/index.html` 的差异；重大差异（信息架构 / 主流程 / 布局模式）需回到用户重新审批。
