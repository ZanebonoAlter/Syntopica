<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- intent: pinned -->
<!-- diagrams: full(注册组件库会自动带进一串模块和一套 --ui-* 变量，要把它接进现有主题 token 层；日历弹层从点开、选日期到越界拒绝也有好几条分支——光看文字容易漏先后，画一张分层图和一张日历流程图能看清) -->
<!-- constraint-domains: daily-report, reading, semantic-board -->

## Why

手搓感的根子是**体系缺失**，不是缺哪一两个组件。公用组件只有按钮 / 输入 / 开关 / 弹窗四件，其余各写各的：全仓 628 个裸 `<button>` 对 175 个 `AppButton`，39 个裸 `<select>`，分页 6 套、骨架屏 25 种类名前缀、分段控件 3 份拷贝；浮层层级在 `layout-contract.ts` 有一张档位表，但只在弹窗家族里生效，试点两页就手写了 9 处数字。`@nuxt/ui` 4.3 装了没用，动效 0 条 token、58 个零散 `@keyframes`，也没有任何「必须用公用组件」的规则与守卫。换几个组件、修一个日历治不了本——用户要的是把全项目的公用前端组件体系立起来、规则写死，再用页面证明它好用。

## What Changes

- **体系基建（库管行为、token 管手感、平台管白拿）**：注册 `@nuxt/ui`（禁用它自动带入的字体与 color-mode 模块，保留 Iconify）；库的 `--ui-*` 变量映射到项目 Layer 2 语义 token，圆角标尺覆盖回默认保证既有像素零变化；`app.vue` 挂 `<UApp :locale="zh_cn">`；库内图标改指 mdi 并强制离线打包；`@theme` 新增时长 token（fast 120ms / base 200ms / slow 320ms）、默认 transition 跟随 token、全局减动兜底。
- **规则（写进 spec、规范文档与守卫）**：
  1. 动效与手感：时长 / 缓动单一来源；按压 `scale(.98)` + 加深；焦点环 2px 偏移 2px 仅 `:focus-visible`；浮层进出场透明度 + 6px 位移；`prefers-reduced-motion` 全局兜底；禁 `transition-all`、禁动画布局属性、禁无限脉冲。
  2. 控件状态：每个公用控件 default / hover / active / focus-visible / disabled / loading 齐全；容器四态（加载 / 空 / 错误 / 正常）给原因与下一步。
  3. 层级：所有浮层取 `Z_INDEX` 档位表（新增 `header` 900 与 `popover` 950 两档，弹窗内用 `nestedOverlayZ`），试点页手写数字归零。
  4. 可访问名：图标按钮 MUST 有 `aria-label`，悬浮提示走 `AppTooltip`；不得 `outline: none` 无替代。
  5. 保存反馈：即时保存只在失败时 toast；显式保存用统一的状态行（保存中 / 已保存 / 失败重试）。
  6. 破坏性操作一律走全局二次确认（`useConfirm`），不自绘确认弹窗。
- **公用组件家族（页面只认 `App*`）**：已有四件补齐——`AppButton` 内部换 `UButton`（对外 API 与尺寸不变）、`AppToggle` 换 reka `Switch`、`AppInput` 焦点改 `:focus-visible`、`AppDialog` 清掉数值 `width` 用法；新增——`AppSelect`、`AppDatePicker`（内嵌 / 弹层两种挂法）、`AppTabs`、`AppSegmentedControl`、`AppDropdownMenu`、`AppPopover`、`AppTooltip`（换 `UTooltip` 内胆）、`AppSkeleton`、`AppPagination`；toast（`NotifyContainer`）改语义 token 并取档位表。
- **试点一 · 三栏阅读页**（`FeedLayoutShell` 及其挂载的全部组件）：78 个裸按钮、2 个日期输入、9 处手写层级、自绘刷新 toast、3 个自绘菜单（顶栏溢出菜单 / 文章状态菜单 / 订阅源更多）、4 个没传尺寸档的弹窗全部收口到 `App*`；补齐 7 个缺失的组件测试。
- **试点二 · 全局设置页**（`SettingsWorkspace` 及 7 个 section、复合子 tab、订阅源主从）：7 个裸下拉、手搓子 tab 与 3 份分段控件、2 套骨架屏、2 套逐字重复的分页、自绘侧栏抽屉、混用的保存反馈、自绘删除确认全部收口；补齐 9 个缺失的组件测试。
- **交互词表补位**：`interaction.md` 的 7 模式词表新增 `popover`（锚定浮层：菜单 / 下拉 / 气泡 / 日期选择——瞬时、非模态、点外部即关）并给判据 P6，补上词表里一直没有的下拉 / 浮层归类。
- **守卫**：一个「数个数」单测——裸 `<button>`、裸 `<select>`、`type="date"`、`@keyframes`、`transition-all`、试点页手写 `z-index` 的出现数不得超过登记基线，只许减不许增；不新增 lint 规则。
- **非试点页**：只受守卫约束（不许新增裸控件与手写层级），其余页面（含日报生成对话框的日期、关键事件「所属日期」、归档时间导航块的手输日期）后续按同一规则分批迁。
- **文档**：`theming.md` 统一组件表补全、`layout.md` 组件速查与层级档位同步、`code-style.md` 增加基元复用红线、`interaction.md` 词表与判据扩充、修正 `architecture/frontend.md`「2D overlay 用 motion-v」的失实描述。

## Out of Scope

- 非试点页面的控件迁移（628 个裸按钮的大头在 tags / discovery / ai 域）与另外三处日期入口（日报生成对话框、关键事件所属日期、归档时间导航块）——规则相同，另开 change 分批做。
- `AppDialog` 整体改用 `<dialog>` 及其已知的嵌套 Esc 连关缺陷。
- 557 处 `<Icon>` 迁到 `@nuxt/icon`；toast 迁到库的 `useToast`。
- 试点页的信息架构与布局调整（三栏宽度、设置页导航结构、阅读列版式都不动）；设置页的脏标记 / 离开拦截（新能力，不属本次）。

## Capabilities

### New Capabilities

- `ui-primitives`: 公用前端组件体系——页面只通过 `App*` 外壳使用控件；组件家族清单与各自状态契约；层级 / 可访问名 / 保存反馈 / 破坏性确认四条规则；组件库变量映射与平台能力使用边界；守卫基线与只减不增。
- `frontend-motion-contract`: 动效 token 与动效纪律——时长 / 缓动 / 按压 / 焦点 token 的唯一来源，浮层进出场规则，`prefers-reduced-motion` 降级，共享 keyframes，禁止 `transition-all` 与布局属性动画。

### Modified Capabilities

- `frontend-interaction-contract`: 交互模式固定词表新增 `popover` 与判据 P6（锚定浮层的归类与禁用条件）。

## Impact

- **代码**：
  - 基建：`front/nuxt.config.ts`、`front/app/app.config.ts`（新建）、`front/app/assets/css/main.css`、`front/app/app.vue`、`front/package.json`（新增 `@iconify-json/mdi`）。
  - 组件家族：`front/app/components/ui/`（`AppButton` / `AppToggle` / `AppInput` / `AppDialog` 改造，新增 `AppSelect` / `AppDatePicker` / `AppTabs` / `AppSegmentedControl` / `AppDropdownMenu` / `AppPopover` / `AppSkeleton` / `AppPagination`，`layout-contract.ts` 加档）、`common/AppTooltip.vue`、`common/NotifyContainer.vue`。
  - 试点一：`front/app/features/shell/components/`（`FeedLayoutShell` / `AppHeaderView` / `AppSidebarView` / `ArticleListPanelView` / `TagQueueProgressChip`）、`features/articles/components/`（`ArticleCardView` / `RowStatusPopover` / `ArticleContentView` / `ArticleContentToolbar` / `ArticleStatusMenu` / `ArticleContentPreviewPanel` / `ArticleTagList`）、`components/ui/Notification*.vue`、`components/feed/FeedActionMenu.vue`、`features/feeds/components/FeedEmptyGuide.vue`、`components/dialog/{AddFeed,EditCategory,AddCategory}Dialog.vue`、`components/layout/{AppHeader,AppSidebar,ArticleListPanel,ArticleCard}.css`。
  - 试点二：`front/app/features/settings/components/`（`SettingsWorkspace` / `SettingsSidebar` / `SettingsTabsNav` / 7 个 `SettingsSection*` / `FeedMasterList` / `FeedDetailEditor` / `FeedSourceQualityBlock` / `TagQueuePanel` / `DegradationPanel`）、`features/ai/components/{AIProviderManagement,AIRouterCapabilityRoutes,EmbeddingQueuePanel}.vue`、`components/dialog/{FirecrawlConfigPanel,BochaConfigPanel,WebSearchConfigPanel,SchedulerStatusPanel}.vue`。
- **依赖**：激活已安装的 `@nuxt/ui` 4.3（间接带入 reka-ui 2.6、tw-animate-css、`@nuxt/icon`）；新增 devDependency `@iconify-json/mdi`（库内图标离线打包的数据源）。
- **构建**：Nuxt UI 带入组件主题生成与图标打包，树莓派上的 `pnpm build` 时长与内存需实测并写入 tasks 验证节。
- **兼容**：桌面 Chromium 为主、近两年 iOS / 安卓认真支持；Firefox 不特别照顾，仅 Baseline 内能力可直接依赖。
- **行为**：试点两页的控件外观与反馈统一（按钮有按压与焦点环、下拉与日历跟随主题、骨架屏与分页同款）；部分浮层层级数值从手写改为档位表（相对关系不变）；4 个弹窗从默认宽度改为尺寸档（宽度可能变）；设置页分段控件获得键盘可达与 role；toast 配色跟随主题。无数据迁移、无接口变更。
