# design — standardize-ui-primitives-and-motion

> 动机与范围见 `proposal.md`（Why / What Changes / Out of Scope）。本文只写「怎么做」：每条决策三行（结论 / 落点 / 取舍），伪代码节给实现与评审对账。事实依据见 `explore-findings.md`（库 API 与变量名、项目现状、试点页盘点、规范与门禁硬要求）。

## Context

- 库已装未用：`@nuxt/ui` 4.3.0（reka-ui 2.6.1、`@nuxt/icon` 2.2.0 为其传递依赖）、`tw-animate-css` 1.4.0、tailwindcss 4.1.18；`nuxt.config.ts:30` 只注册了 `motion-v/nuxt` 与 `@pinia/nuxt`，`main.css:1` 只 `@import "tailwindcss"`。
- 主题体系是自有的一套：`<html data-theme="editorial|dark">`（首帧脚本 + `useTheme.ts`），语义色全在 `main.css` 的两个 `[data-theme]` 块里。库的主题靠 `--ui-*` 变量 + `.dark` 类，两边不通。
- 公用组件只有四件且各带缺口：`AppButton`（60 文件 271 次）无 `:focus-visible`、active 只降不透明度；`AppToggle` 是 `<div @click>`；`AppDialog` 39 处调用里 18 处没传 `size`（12 处自由宽度）；`AppInput` 用 `:focus`。其余控件各写各的：裸 `<select>` 39 处、分页 6 套、骨架屏 25 种前缀、分段控件 3 份拷贝、`title=` 341 处对 `AppTooltip` 5 处。
- 两个试点页的现状：三栏阅读页（`FeedLayoutShell` + 24 个挂载组件）78 个裸按钮、9 处手写层级（60 / 60 / 10 / 10 / 8 / 30 / 9999 / 100 / 1000–1001）、自绘刷新 toast、3 个自绘菜单、无骨架屏、7 个组件没测试、4 个弹窗没传尺寸档（落默认 480px）；全局设置页（`SettingsWorkspace` + 7 个 section）7 个裸下拉、手搓子 tab、3 份分段控件、2 套骨架屏、2 套逐字重复的分页、自绘侧栏抽屉、即时保存与显式保存混用、自绘删除确认、9 个组件没测试。
- 图标是离线管线：557 处 `<Icon icon="mdi:…">` 走 `@iconify/vue` + 本地子集，`iconify-subset.test.ts` 守着「子集必须覆盖所有用到的 mdi 名」。库内图标走 `@nuxt/icon`，默认 lucide 名，集合没装就会在运行时联网取图。
- 约束：主题只经 `data-theme` 切换（`theme-system`）；组件只引用 Layer 2 语义 token（`theming.md:18`）；浮层层级只取 `Z_INDEX` 档位表（`layout.md:105`，遗留登记表在 `:238` 写明「主动重构该组件时改取档位表」——试点即主动重构）；交互位置必须归入词表并给判据（`interaction.md:21`），词表现在没有下拉 / 浮层条目；界面文字只承担三类职责（`interaction.md:55`）。

## Goals / Non-Goals

**Goals:**

- 立起公用前端组件体系：库管行为（焦点 / 键盘 / 定位 / 关闭 / aria），token 管手感（时长 / 缓动 / 按压 / 焦点环单一来源），页面只认 `App*` 外壳。
- 把规则写成可核对的条文（两份新 spec + 词表扩充 + 规范文档）和可执行的守卫（数个数测试）。
- 两个试点页整页收口，证明规则落地后长什么样，并把这两页的手写层级、裸控件、自绘菜单 / toast / 确认清零。
- 注册库对既有像素零意外：圆角、配色、字体、主题切换机制都不因为「多了一个模块」而变。

**Non-Goals:**

- 非试点页的控件迁移（含日报生成对话框的日期、关键事件「所属日期」、归档时间导航块的手输日期）——规则相同，另开 change 分批做。
- 不换 `AppDialog` 为 `<dialog>`，不修它已知的嵌套 Esc 连关缺陷；不迁 557 处 `<Icon>`；不迁 toast 到 `useToast`。
- 不动试点页的信息架构与布局（三栏宽度、设置页导航结构、阅读列版式）；不做设置页的脏标记 / 离开拦截。
- 不新增 lint 规则。

## Decisions

### D1. 注册 `@nuxt/ui` 模块，关掉它自动带入的字体与 color-mode

- **结论**：`nuxt.config.ts` 的 `modules` 加 `@nuxt/ui`，同文件 `ui: { fonts: false, colorMode: false }`（布尔，写 `false` 才不 installModule）；删掉手动的 `vite.plugins: [tailwindcss()]`（模块自己会 push 同一个插件，留着就是重复注册）；`main.css` 在 `@import "tailwindcss";` 之后加 `@import "@nuxt/ui";` 与 `@import "tw-animate-css";`（模块不 push 任何 css，这两行是唯一样式入口）。
- **落点**：`front/nuxt.config.ts:modules`、`front/app/assets/css/main.css:@theme`
- **取舍**：不启用 `@nuxt/fonts`（项目用本地 `@fontsource/noto-serif-sc`，`main.css:4-8`；开启会在构建期联网拉字体）；不启用 `@nuxtjs/color-mode`（它靠 `.dark` 类切换，项目靠 `data-theme` 且 spec 要求首绘前定主题，两套切换必然打架）；不选「不注册模块、直接 import reka-ui」——那样拿不到 `app.config.ts` 的主题槽位和别名工具类桥接，等于自己再维护一套等价物。

### D2. 库的主题变量映射到 Layer 2 语义 token，dark 变体改判 `data-theme`，圆角标尺零副作用

- **结论**：在 `main.css` 的 `[data-theme="editorial"]` 与 `[data-theme="dark"]` 两个块里各加同一组映射（这两个块没有 `@layer`，特异度与库的 `:root` 相同且在后，稳赢）：`--ui-bg → --color-bg-base`、`--ui-bg-elevated → --color-bg-elevated`、`--ui-bg-muted → --color-bg-sunken`、`--ui-bg-accented → --color-bg-hover`、`--ui-bg-inverted → --color-text-primary`、`--ui-text / --ui-text-highlighted → --color-text-primary`、`--ui-text-muted → --color-text-secondary`、`--ui-text-dimmed / --ui-text-toned → --color-text-muted`、`--ui-text-inverted → --color-text-inverted`、`--ui-border / --ui-border-accented → --color-border-medium`、`--ui-border-muted → --color-border-subtle`、`--ui-border-inverted → --color-border-strong`、`--ui-primary → --color-accent`（editorial 下 accent 与 `--color-input-focus` 同为 red-500，dark 下同为橙色，所以库的 `focus-visible:ring-primary` 与项目焦点环同色）、`--ui-color-error-400/500 → --color-error`（danger 按钮不吃库默认红）、`--ui-radius: 0.5rem`。库的 dark 变体在 `main.css` 里用 `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));` 改判。圆角：紧跟库的 `@import` 之后用 `@theme inline`（保证产物是字面量）把 `--radius-sm: 0.25rem`、`--radius-md: 0.375rem`、`--radius-3xl: 1.5rem` 覆盖回 Tailwind 默认——库的 `@theme default inline` 会把 `rounded-md` 从 6px 悄悄改成 4px，而全站有 `rounded-lg` 64 处、`rounded-xl` 12 处、`rounded-md` 6 处，必须零变化。两个主题块同时补 `color-scheme: light` / `dark`（剩余的原生控件在暗色下不再是一块白）。
- **落点**：`front/app/assets/css/main.css:[data-theme="editorial"]`
- **取舍**：不同步给 `<html>` 加 `.dark` 类（`theme-system` 的唯一真相是 `data-theme`，多一个开关就多一处会不同步的状态）；不保留库的圆角标尺（静默改全站圆角正是「手搓感」的反面——被人一眼看出的全局漂移）；不让组件直接写 `--ui-*`（组件只引用 Layer 2，库变量只在 `main.css` 两主题块出现一次）。

### D3. 动效 token：三个时长 + 复用 Tailwind 缓动 + 覆盖默认 transition + 全局减动兜底

- **结论**：`main.css` 用 `@theme static` 声明 `--duration-fast: 120ms`、`--duration-base: 200ms`、`--duration-slow: 320ms`（Tailwind v4 没有 `--duration-*` 命名空间，这三个不产生工具类，用时写 `duration-(--duration-fast)` 或 CSS 里 `var(--duration-base)`；写 `static` 是因为普通 `@theme` 只输出被引用的变量）；同一 `@theme` 覆盖 `--default-transition-duration: 200ms` 与 `--default-transition-timing-function: var(--ease-out)`，于是库里和存量代码里所有裸 `transition-colors` 自动落进 base 时长与 ease-out。缓动不新造曲线：进场 `ease-out`、出场 `ease-in`、位移 `ease-in-out`。浮层进出场 = 透明度 + 6px 位移，进场 base、出场 fast；自写弹层用 `@starting-style` + `transition-behavior: allow-discrete`，库的 Popover / Select / DropdownMenu 弹层通过 `app.config.ts` 把对应 content 槽位的进出场类换成同一套（库默认是 100ms scale-in/out，且库与 tw-animate-css 都不处理减动）。减动 = 一条全局兜底规则：`@media (prefers-reduced-motion: reduce)` 把 animation / transition 时长压到 0.01ms、迭代次数 1。共享 keyframes 不新写：Tailwind 内置 `spin` / `pulse`，淡入用 tw-animate-css 的 `animate-in fade-in`，骨架屏 shimmer 收敛成一个 `--animate-skeleton`（`@theme`）。Peel 翻页（gsap 0.5s 时间线）是唯一登记在册的例外。
- **落点**：`front/app/assets/css/main.css:@theme`
- **取舍**：不定义 `--ease-enter / --ease-exit` 语义别名（多两个名字换不来可读性，直接写 `ease-out` / `ease-in`）；不做逐组件的 `motion-reduce:` 分支（库弹层、gsap、工具类各走各的，逐处写必漏，全局兜底一处生效且一条测试可测）；不选 spring / bounce（阅读研究工具要安静）；不新造时长工具类（`duration-*` 本就接受任意值）。

### D4. 公用组件家族：四件补齐、九件新增，层级表加 `header` / `popover` 两档

- **结论**：
  - 已有四件：`AppButton` 对外 props（`variant: primary|secondary|ghost|danger`、`size: sm|md|lg`、`disabled`、`loading`、`type`）与尺寸数值不变（sm `4px 10px / 13px`、md `6px 14px / 14px`、lg `8px 18px / 15px`、圆角 8px，写进 `app.config.ts` 的 `ui.button` 尺寸槽位作单一来源），内部改为渲染 `UButton`：`variant` 与 `size` 原样透传——`app.config.ts` 的 `ui.button` 里登记了同名四个 variant（primary / secondary / ghost / danger，实心 primary / 描边 neutral / ghost / 实心 error）与三档尺寸，页面不直接用 `U*`；`AppToggle` 内部换 reka `SwitchRoot` / `SwitchThumb` 前先把 `reka-ui` 加为项目直接依赖（pnpm 严格模式下它只在 `@nuxt/ui` 的依赖里，项目代码 import 不到；版本与库用的一致 2.6.1）；外壳组件对 `U*` 走 Nuxt 自动导入、不显式 import `@nuxt/ui`（其运行时依赖 `#build/ui/*` 虚拟模块，vitest 下解析不了），单测用 `global.components` 注册同名桩断言透传的 props / 事件 / aria，真实渲染靠实机验收。按压 = 实心 / 描边 `active:scale-[.98]` + 颜色加深，ghost / 纯图标只加深；焦点环 = 2px `--color-input-focus`、偏移 2px、仅 `:focus-visible`；`loading` 保留原标签 + 内联 spinner。`AppToggle` 对外 API 不变，内部从 `<div @click>` 换成 reka `SwitchRoot` / `SwitchThumb`。`AppInput` 把 `:focus` 改成 `:focus-visible`（文本框的 `:focus-visible` 在鼠标点击时也命中，行为不变）。`AppDialog` 不改内胆，但试点页里 4 处没传 `size` 的调用（`AddFeedDialog:73`、`EditCategoryDialog:71`、`AddCategoryDialog:66`、`ImportOpmlDialog:71`，现落默认 480px）改为尺寸档。
  - 新增九件（都住 `front/app/components/ui/`）：`AppSelect`（包 `USelect`；`modelValue` / `items: { label, value }[] | string[]` / `placeholder` / `disabled` / `size`，`aria-label` 与 `data-testid` 透传）；`AppDatePicker`（包 `UCalendar`；`modelValue: 'YYYY-MM-DD' | [start, end] | null`、`range`、`min`、`max`、`embedded`——`true` 只渲染日历本体，`false` 再包一层 `UPopover`；对外一律 `YYYY-MM-DD` 字符串，内部用 `parseDate` / `toString` 与 `CalendarDate` 互转，日期口径沿用 `utils/todayKey` 的本地日历日，禁 `toISOString`）；`AppTabs`（reka `TabsRoot` / `TabsList` / `TabsTrigger`，只渲染触发器列表、内容仍由宿主渲染，替换手搓 `role="tab"`；实现期纠正：`UTabs` 强制渲染内容面板，做不到「只触发器」）；`AppSegmentedControl`（reka `RadioGroupRoot` / `RadioGroupItem`——`role="radio"` + `aria-checked`，互斥筛选用，替换 3 份拷贝的分段控件；实现期纠正：`ToggleGroup` 渲染的是 `aria-pressed` 切换按钮语义，与「互斥单选」和 ui-design 合同的 `aria-checked` 不符）；`AppDropdownMenu`（包 `UDropdownMenu`，锚定菜单：顶栏溢出菜单、订阅源更多、文章状态菜单的「更多操作」）；`AppPopover`（包 `UPopover`，自定义内容的锚定浮层：行处理状态、订阅源状态筛选、通知面板、文章列表的两个 `.head-pop` 面板）；`AppTooltip`（现有 floating-ui 内胆换 `UTooltip`，延迟经 `<UApp :tooltip="{ delayDuration: 400 }">` 保持 400ms）；`AppSkeleton`（`text` / `rect` / `circle` 三形态，统一 shimmer）；`AppPagination`（「第 x / y 页 · 共 z 条」+ 上一页 / 下一页，参照 `CandidateLibrary.vue:346-372` 的现有形态）。
  - toast：`NotifyContainer` 的硬编码调色板改语义 token、层级取 `Z_INDEX.toast`；阅读页 `AppHeaderView.vue:301-341` 的自绘刷新 toast 改走 `useNotify`。
  - 层级：`layout-contract.ts` 的 `Z_INDEX` 新增 `header: 900`（窄屏顶栏现值）、`popover: 950`（页内锚定浮层：高于顶栏、低于弹窗 1000）与 `inplaceFullscreen: 100`（阅读页原地全屏层的现值——红线 reading 14 要求保持 100、低于弹窗，弹窗宿主才经 prop 抬到 `readingFullscreen`）；弹窗内的浮层用既有 `nestedOverlayZ(hostZ)`（dialog 内 = 1200）。
- **落点**：`front/app/components/ui/AppButton.vue`、`front/app/components/ui/AppToggle.vue`、`front/app/components/ui/AppSelect.vue`（新建）、`front/app/components/ui/AppDatePicker.vue`（新建）、`front/app/components/ui/AppTabs.vue`（新建）、`front/app/components/ui/AppSegmentedControl.vue`（新建）、`front/app/components/ui/AppDropdownMenu.vue`（新建）、`front/app/components/ui/AppPopover.vue`（新建）、`front/app/components/ui/AppSkeleton.vue`（新建）、`front/app/components/ui/AppPagination.vue`（新建）、`front/app/components/common/AppTooltip.vue`、`front/app/components/common/NotifyContainer.vue`、`front/app/components/ui/layout-contract.ts:Z_INDEX`
- **取舍**：`AppButton` 不保留手写 CSS（`.app-button` 类名在它自己之外零引用，切换没有选择器债务，唯一例外是 `AppConfirmDialog.test.ts` 里的一个选择器，随改）；页面不直接用 `U*`（页面只认 `App*` 外壳，库将来可换）；`AppToggle` 不手写 role / 键盘事件（reka Switch 现成，手写正是这次的病根）；`AppDatePicker` 不接受原生 `Date`（API、`todayKey`、`rebuildWindow.ts` 全是字符串，转换只在组件内一处）；`AppSegmentedControl` 不用 `AppTabs` 顶替（tab 是分区切换、分段控件是互斥筛选，语义不同，混用会把 `role=tab` 贴到筛选器上）；`AppTooltip` 不保留 floating-ui（库的 Tooltip 与其它浮层同一套定位与关闭逻辑，留两套定位库没有收益）；层级不沿用 `popover: 1200` 一档打天下（Teleport 到 body 的页内浮层若取 1200 会盖在弹窗之上，而页内浮层本该被弹窗压住）。

### D5. 图标：库内图标走 `@nuxt/icon` 但强制离线

- **结论**：`nuxt.config.ts` 加 `icon: { fallbackToApi: false, clientBundle: { scan: { globInclude: ['app/app.config.ts', 'app/components/ui/**'] } } }`（**实现期纠正**：已装的 `@nuxt/icon@2.2.0` 只认 `globInclude`，写成 `include` 会被静默忽略、打包退回全量）；`app.config.ts` 的 `ui.icons` 把库用到的默认图标改指 mdi（`chevronDown` / `chevronLeft` / `chevronRight` / `close` / `calendar` / `check` / `loading` / `ellipsis` / `search` 等，以实际用到的为准），名字必须已在 `iconify-subset.json` 里，缺就 `pnpm generate:icons`（`iconify-subset.test.ts` 扫 app 下所有 `.ts`，`app.config.ts` 自然在内）；新增 devDependency `@iconify-json/mdi`（`@nuxt/icon` 打包图标数据只认 `@iconify-json/<集合>` 或 `@iconify/json`，现有的 `@iconify-icons/mdi` 它不认）。业务代码里 557 处 `<Icon>` 不动。
- **落点**：`front/nuxt.config.ts:icon`、`front/app/app.config.ts`（新建）、`front/package.json`
- **取舍**：不用库默认的 lucide（集合没装 → `@nuxt/icon` 运行时向 api.iconify.design 取图，正踩「运行时零联网」红线）；不做全局 `Icon` 组件覆盖（Nuxt UI 的图标包装器靠全局组件名解析，覆盖是隐式契约，库一升级就静默变空白）；不把 557 处迁到 `@nuxt/icon`（两套管线并存是代价，但迁移是另一个 change 的量）。

### D6. 根组件挂 `<UApp>`

- **结论**：`app.vue` 用 `<UApp :locale="zh_cn" :tooltip="{ delayDuration: 400 }">` 包住 `<NuxtPage>`（`NotifyContainer` / `AppConfirmDialog` 保持并列，不包进去）；`zh_cn` 从 `@nuxt/ui/locale` 导入（不设 locale 时 `UCalendar` 的星期 / 月份是英文）。不使用 UApp 自带的 toast。
- **落点**：`front/app/app.vue:NuxtPage`
- **取舍**：不用裸 `ConfigProvider`（UApp 同时给出 TooltipProvider 与 overlay provider，少写两层）；不迁 toast 到 `useToast`（两套 toast 同时存在会重复播报）。

### D7. 试点一 · 三栏阅读页：整页收口、行为不变、层级归零

- **结论**：`FeedLayoutShell` 挂载的全部组件按下表收口，页面结构、三栏宽度、阅读列版式与所有既有行为不变：

  | 现状 | 收口到 |
  | --- | --- |
  | 78 个裸 `<button>`（`AppHeaderView` 18、`AppSidebarView` 15、`ArticleStatusMenu` 10、`ArticleContentToolbar` 7、`NotificationPanel` 5…） | `AppButton`（图标按钮带 `aria-label`） |
  | 2 个 `<input type="date">`（`ArticleListPanelView.vue:287/291`） | `AppDatePicker range`，内嵌在筛选面板里（用户 R0 拍板） |
  | `.head-pop` 两个面板（日期筛选 / 订阅源状态，`ArticleListPanel.css:150-167`，手写 z 6 / 10） | `AppPopover` 承载容器，层级取档位表 |
  | 行处理状态 popover（`RowStatusPopover.vue`，z 8）、通知面板（`NotificationPanel.vue`，z 60） | `AppPopover`，层级 `popover` 档 |
  | 顶栏「⋯」溢出菜单（`AppHeaderView.vue:118-123`，z 60）、订阅源更多（`FeedActionMenu.vue`，floating-ui + z 9999）、文章状态菜单的「更多操作」（`ArticleStatusMenu.vue:228/256`，z 30） | `AppDropdownMenu`，层级 `popover` 档 |
  | 自绘刷新 toast（`AppHeaderView.vue:301-341`） | `useNotify` |
  | 4 个弹窗没传尺寸档（`AddFeedDialog:73`、`EditCategoryDialog:71`、`AddCategoryDialog:66`、`ImportOpmlDialog:71`，现落默认 480px） | `AppDialog size="md"`（560） |
  | 阅读全屏层 `fullscreenZIndex` 默认 100（`ArticleContentView.vue:32`）、`AppSidebarDrawer` 1000 / 1001、`AppTooltip` 9999 | 默认值改取 `Z_INDEX.inplaceFullscreen`（值仍 100，红线 reading 14：原地全屏保持 100，弹窗宿主传 `readingFullscreen` 的现状不变）/ `Z_INDEX.dialog` + `nestedOverlayZ` / `Z_INDEX.toast`；顶栏窄屏 z 900 取 `Z_INDEX.header` |
  | 删分类 / 删订阅源用浏览器原生 `confirm()` 与 `alert()`（`FeedLayoutShell.vue:547-551`） | `useConfirm`（danger）与 `useNotify().error`，文案逐字保留（红线 reading 6：删分类的连带语义必须对用户可见） |
  | `title=` 上的悬浮提示（试点文件内交互元素） | 图标按钮 `aria-label` + 需要提示时 `AppTooltip` |

  补 7 个缺失的组件测试（`ArticleListPanelView` / `ArticleContentToolbar` / `RowStatusPopover` / `FeedEmptyGuide` / `FeedActionMenu` / `AddFeedDialog` / `EditCategoryDialog`）：只测 API 主线（挂载 + 关键交互 + 禁用条件），不做快照。
- **落点**：`front/app/features/shell/components/ArticleListPanelView.vue:localStartDate`、`front/app/features/articles/components/ArticleStatusMenu.vue`、`front/app/features/shell/components/AppHeaderView.vue`、`front/app/components/layout/ArticleListPanel.css:.head-pop`
- **取舍**：不重排页面与三栏（信息架构不动，改的是控件与层级）；不把阅读页换成 `AppPageShell`（壳是 `layout.md:187` 登记在案的主工作台，换壳是另一个 change）；不顺手改快速选项的 `toISOString()` 口径（见 Open Questions）；不给阅读页加页边注栏（它本来就不在这页）。

### D8. 试点二 · 全局设置页：整页收口、保存语义不变

- **结论**：`SettingsWorkspace` 及 7 个 section、复合子 tab、订阅源主从按下表收口，导航结构（左栏 200px + 内容）与保存语义不变：

  | 现状 | 收口到 |
  | --- | --- |
  | 7 个裸 `<select>`（`FeedDetailEditor.vue:188/212/224/258`、`FeedMasterList.vue:149`、`SettingsSectionMarginNotes.vue:93`、`FirecrawlConfigPanel.vue:78`） | `AppSelect` |
  | 9 个 `AppToggle`、6 个 `AppInput`、约 60 个裸 `<button>` | 换内胆后的 `AppToggle` / `AppInput`、`AppButton` |
  | 手搓子 tab `SettingsTabsNav.vue:24`（`role="tab"`） | `AppTabs` |
  | 3 份零 role 的分段控件（`FeedMasterList.vue:141`、`FeedSourceQualityBlock.vue:110`、`SettingsSectionQueues.vue:20/27`） | `AppSegmentedControl` |
  | 2 套骨架屏（`fsq-skeleton`、`obs-skeleton`） | `AppSkeleton` |
  | 2 套逐字重复的分页（`TagQueuePanel.vue:291-311`、`EmbeddingQueuePanel.vue:253-270`） | `AppPagination` |
  | 自绘窄屏侧栏抽屉（`SettingsWorkspace` 的 `settings-sidebar-drawer`） | `AppSidebarDrawer` |
  | 显式保存的行内「保存中.../已保存」8 处（Proxy / Rsshub / Datasources / Schedulers / Firecrawl / Bocha / SchedulerStatusPanel / AIRouterCapabilityRoutes） | 共享的保存状态行（`AppSaveStatus`，保存中 / 已保存 / 失败 + 重试） |
  | 自绘删除确认 `SettingsSectionMarginNotes.vue:168`（内联 `AppDialog size="sm"`） | 全局 `useConfirm` |

  即时保存（`FeedDetailEditor` 的开关与下拉 `@change`）保持即时，但失败才 toast；补 9 个缺失的组件测试（`SettingsTabsNav` / `Preferences` / `Proxy` / `Rsshub` / `Schedulers` / `Queues` / `FirecrawlConfigPanel` / `BochaConfigPanel` / `SchedulerStatusPanel`），只测 API 主线。
- **落点**：`front/app/features/settings/components/FeedDetailEditor.vue`、`front/app/features/settings/components/SettingsTabsNav.vue`、`front/app/features/settings/components/SettingsWorkspace.vue`、`front/app/features/settings/components/SettingsSectionMarginNotes.vue`
- **取舍**：不统一成一种保存模式（即时保存与显式保存各有既有 spec 场景，改语义是行为变更，不属本次；只统一反馈形态）；不把分段控件做成 `AppTabs`（语义不同，见 D4）；不引入脏标记 / 离开拦截（新能力，另开 change）；不动其余 4 套非试点页的分页。

### D9. 层级：页内浮层 950、弹窗内取嵌套档、sticky 不算浮层

- **结论**：`Z_INDEX` 新增 `header: 900`、`popover: 950` 与 `inplaceFullscreen: 100`。取值规则：Teleport 到 body 的页内浮层（下拉、菜单、气泡面板）一律 `popover`——高于窄屏顶栏 900、低于弹窗 1000；原地全屏层取 `inplaceFullscreen`（100，红线 reading 14 的登记值），弹窗宿主内的全屏层才取 `readingFullscreen`；在 `AppDialog`（1000）/ 嵌套弹窗（1100）/ 阅读层（≥9099）内的浮层用 `nestedOverlayZ(hostZ)`（跳过已占档，不越过 toast）；tooltip 与 toast 取 `toast` 档；抽屉遮罩 / 面板取 `dialog` + `nestedOverlayZ(Z_INDEX.dialog)`。层级只由组件内联绑定注入，样式表里不写第二个数字；页面内的 `position: sticky`（如 `SettingsTabsNav` 的 z 5）不是浮层，不在本规则内。
- **落点**：`front/app/components/ui/layout-contract.ts:Z_INDEX`
- **取舍**：不给页内浮层取 1200（会盖在弹窗之上）；不为每个旧数字单设一档（60 / 30 / 10 / 8 都是局部堆叠上下文里的相对值，换成档位表里的值即可，相对关系由宿主上下文保证）；不把 `sticky` 当浮层管（它不脱离文档流，不会盖住别的东西）。

### D10. 交互词表补 `popover` 模式与判据 P6

- **结论**：`interaction.md` 的 7 模式词表新增第 8 行 `popover`——「锚定在触发控件旁的瞬时浮层（菜单 / 下拉 / 气泡 / 日期选择）：非模态、点外部或 Esc 即关、不遮挡主区上下文」；何时禁止：「需要停留与主区并列可见（用 panel）、破坏性确认（用 dialog）、操作本身就是主任务（用 drawer）」；本项目实例：文章处理状态菜单、通知面板、日期筛选面板、所属日期下拉。判据表加一行 **P6：在触发控件旁就地呈现一组候选项或状态细节，且不需要与主区并列停留 → `popover`；SHALL NOT 用 `dialog`**。同步进 `frontend-interaction-contract` 的 delta spec。
- **落点**：`docs/reference/standard/frontend/interaction.md`、`openspec/specs/frontend-interaction-contract/spec.md`
- **取舍**：不把下拉 / 菜单硬归 `inline-edit`（菜单不一定在改字段，通知面板只是看）；不归 `panel`（panel 要求与其他分区并列可见，浮层是瞬时遮挡）；不为此新增第二模式（下拉、菜单、气泡、日期选择的关闭与定位行为完全一致，一个模式够用）。

### D11. 保存反馈与破坏性确认

- **结论**：规则两条——① 即时保存：成功不提示，失败 toast（`useNotify().error`）；② 显式保存：按钮旁固定一行共享状态 `AppSaveStatus`（保存中… / 已保存 / 失败 · 重试），不再各写各的行内文案。破坏性操作（删除页边注、清空通知等）一律 `useConfirm()` 走全局 `AppConfirmDialog`，不自绘确认弹窗。
- **落点**：`front/app/components/ui/AppSaveStatus.vue`（新建）、`front/app/features/settings/components/SettingsSectionMarginNotes.vue`
- **取舍**：不做「已保存」自动消失的计时器（状态行常驻直到下一次编辑，读屏可随时读到）；不把即时保存改成显式保存（行为变更，见 D8）。

### D12. 可访问名：图标按钮必须有 `aria-label`

- **结论**：试点页里所有只含图标的按钮补 `aria-label`（原有 `title=` 的把文字挪到 `aria-label`，`title` 可留可删）；需要悬浮提示的用 `AppTooltip`，不挂原生 `title`；非交互元素上的 `title=`（如截断提示）不动。
- **落点**：`front/app/features/shell/components/AppHeaderView.vue`、`front/app/features/articles/components/ArticleContentToolbar.vue`
- **取舍**：不把 341 处 `title=` 全站换 Tooltip（试点之外交给守卫与后续批次）；不用 `title` 充当可访问名（读屏支持不稳定，触屏没有 hover）。

### D13. 守卫：一个「数个数」测试，基线只减不增

- **结论**：新增 `front/app/components/ui/primitives-contract.test.ts`：`readdirSync` 递归扫 `front/app` 下的 `.vue / .ts / .css`（排除 `*.test.ts`），断言裸 `<button` ≤ 基线 628、裸 `<select` ≤ 39、`type="date"` ≤ 3、`@keyframes` ≤ 58、`transition-all` ≤ 6；另对试点文件清单断言样式里不出现字面量 `z-index: <数字>` 与 `z-[<数字>]`（只允许 `var(--z-*)` / 内联绑定）；断言 `main.css` 含 `--duration-fast/base/slow` 与 `prefers-reduced-motion` 兜底块、`layout-contract.ts` 含 `header` 与 `popover` 且 `900 < 950 < 1000`、`nuxt.config.ts` 含 `fallbackToApi: false`。基线常量写在文件顶部，每迁一批就下调一次。
- **落点**：`front/app/components/ui/primitives-contract.test.ts`（新建）
- **取舍**：不加 lint 规则（AGENTS.md：未经要求不加 linter，计数类规则 lint 也写不了）；不守 `outline: none` 与缺 `aria-label`（静态扫 CSS / 模板误报多，留人核与 review）；不做「零裸按钮」一步到位（628 处，靠基线下压）。

### D14. 文档：组件表补全、规则入规范、失实描述修正

- **结论**：`theming.md`「统一组件」表补全 `App*` 家族、动效 token、`--ui-*` 映射规则与保存反馈规则；`layout.md`「组件速查」同步、层级档位表加 `header` / `popover`、遗留手写层级登记表划掉已收敛的 4 项；`code-style.md` 在「禁止手搓图表」旁加「控件只用 `App*` 外壳、图标按钮必有 `aria-label`」红线；`interaction.md` 词表与判据按 D10 扩充；`architecture/frontend.md:271` 删掉「2D overlay 用 motion-v」的失实句。
- **落点**：`docs/reference/standard/frontend/theming.md`、`docs/reference/standard/frontend/layout.md`、`docs/reference/standard/frontend/code-style.md`、`docs/reference/standard/frontend/interaction.md`、`docs/reference/architecture/frontend.md`
- **取舍**：不把 token 数值抄进文档正文（数值单一来源是 `main.css`，文档只指路径）；不为每个新组件单开文档（表里一行 + 组件自身 props 注释够用）。

## 核心逻辑（伪代码）

```text
数据结构
  Z_INDEX        = { inplaceFullscreen:100(new), header:900(new), dialog:1000, dialogNested:1100, popover:950(new),
                     readingTooltip:9099, readingDialog:9100, readingFullscreen:9200, confirm:9500, toast:9999 }
  MotionTokens   = { fast:120ms, base:200ms, slow:320ms }     // @theme static；--default-transition-duration = base
  AppDatePicker  = { modelValue:'YYYY-MM-DD' | [start,end] | null, range?:bool, min?:str, max?:str, embedded?:bool }
  GuardBaselines = { rawButton:628, rawSelect:39, nativeDate:3, keyframes:58, transitionAll:6 }

主流程 A：AppDatePicker 选区间（range = true，内嵌在筛选面板）
  pending = null
  onPick(d):
    if d < min or d > max: return                 // 禁用格不可点，无弹错
    if pending is null:     pending = d            // 第一下 = 起点，高亮
    else if d < pending:    pending = d            // 反着点 = 重设起点
    else:                   emit('update:modelValue', [pending, d]); pending = null
  onEsc / onPointerDownOutside: pending = null     // 面板由宿主 AppPopover 关闭

主流程 B：层级取值
  layerZ(layer, hostZ):
    if layer in {tooltip, toast}:            return Z_INDEX.toast
    if layer == fullscreen:                 return inplaceFullscreen(100)；仅弹窗宿主传 readingFullscreen(9200)
    if layer == drawer:                      return (Z_INDEX.dialog, nestedOverlayZ(Z_INDEX.dialog))   // 遮罩, 面板
    if hostZ is none (页面内 Teleport 浮层):  return Z_INDEX.popover            // 950：高于顶栏、低于弹窗
    else:                                    return nestedOverlayZ(hostZ)       // 弹窗/阅读层内：跳过已占档，不越 toast

主流程 C：保存反馈
  immediateSave(field):  ok = await api();  if (!ok) notify.error(后端文案)
  explicitSave(form):    state = 'saving' → await api() → 'saved' | 'error'(重试按钮)；状态行常驻
  destructive(action):   if (await useConfirm({ danger:true })) await action()

主流程 D：主题变量解析顺序（后者胜）
  库 @layer theme { :root{--ui-* 默认} .dark{--ui-* 默认} }              ← 最低
  运行时注入 #nuxt-ui-colors { --ui-color-primary-500: var(--color-green-500, …) }
  项目 [data-theme=editorial|dark] { --ui-*: var(--color-*) }           ← 无 layer、同特异度、在后
  组件类 text-default / bg-elevated / border-muted / ring-primary → var(--ui-*) → var(--color-*)

主流程 E：守卫
  files = walk(front/app, ext ∈ {.vue,.ts,.css}, 排除 *.test.ts)
  assert count(files, /<button\b/)        <= GuardBaselines.rawButton     // 排除 ui/AppButton.vue 自身
  assert count(files, /<select\b/)        <= GuardBaselines.rawSelect
  assert count(files, /type="date"/)      <= GuardBaselines.nativeDate
  assert count(files, /@keyframes\b/)     <= GuardBaselines.keyframes
  assert count(files, /transition-all/)   <= GuardBaselines.transitionAll
  for f in PILOT_FILES: assert no literal z-index number in f            // 只允许 var(--z-*) / 内联绑定
  assert main.css has --duration-fast/base/slow and 'prefers-reduced-motion'
  assert Z_INDEX: 100 < 900 < 950 < 1000；nuxt.config.ts has 'fallbackToApi: false'

失败与边界
  - 库图标没进打包：fallbackToApi=false → 渲染空白、不联网；iconify-subset.test 保证 mdi 名在子集里
  - 宿主 z ≥ 9099（阅读层）：浮层 z = nestedOverlayZ(hostZ)，不越过 toast
  - prefers-reduced-motion: reduce：全局兜底把时长压到 0.01ms；Peel（gsap）不受 CSS 影响，登记为例外
  - rounded-* 被库改标尺：@theme 覆盖回默认后 64 / 12 / 6 处像素不变（ui-verification 截图核对）
  - 即时保存失败：toast 原文案透出，字段值回滚到保存前（沿用各 section 现有错误处理）
```

## Risks / Trade-offs

- [范围大：两个试点页约 50 个文件 + 10 个新组件] → tasks 按阶段切（基建 → 家族 → 试点一 → 试点二 → 守卫与文档），每阶段可独立 commit 与部署；家族里只有试点页用到的才进本 change，其余页面的迁移交给守卫与后续批次。
- [`ArticleStatusMenu.vue`（532 行）拆出菜单部分的回归风险] → 只把「更多操作」的菜单容器换成 `AppDropdownMenu`，处理详情面板与状态机逻辑不动；用现有 `ArticleStatusMenu.test.ts` 兜底，缺的测试先补再动。
- [`AppToggle` 换内胆波及 15 个文件 46 处] → 对外 API 与尺寸不变，视觉在原型 R2 定稿；验收对试点页外的 3 处抽样截图。
- [树莓派上 `pnpm build` 变慢或爆内存：`@nuxt/ui` 带入组件主题生成、`@nuxt/icon` 扫描打包、tw-animate-css 54 个工具类] → 实现第一步先量一次构建时长与峰值内存作基线，写进 tasks 验证节；超预算则收窄 `clientBundle.scan` 的 include。
- [层级数值变化（60 / 10 / 8 / 30 → 950）改变叠放结果] → 这些值都在各自的局部堆叠上下文里，换成档位值后相对关系不变；Teleport 的两处（通知面板、订阅源更多）从 60 / 9999 统一到 950，验收覆盖「通知面板打开时再开弹窗」的叠放。
- [圆角、`--default-transition-duration` 这类全局覆盖波及存量] → 圆角显式覆盖回默认；默认 transition 从 150ms 变 200ms 是有意为之，验收覆盖至少一处存量 hover。
- [两套图标管线并存] → 都离线、都有测试守；`clientBundle.scan` 限定目录，不重复打包 557 个 mdi 图标。
- [守卫基线被「顺手下调」掩盖新增] → 基线只能随迁移任务下调，review 对账 diff 里基线变动与新增裸标签不能同时出现。

## Migration Plan

1. 基建（可独立部署）：D1 注册 → D2 映射与圆角回正 → D3 token → D5 / D6 图标与 UApp → D13 守卫（先以当前实测数入基线）→ 量一次构建。
2. 家族：D4 的 `AppButton` / `AppToggle` / `AppInput` → `AppPopover` / `AppDropdownMenu` / `AppTooltip` → `AppSelect` / `AppDatePicker` → `AppTabs` / `AppSegmentedControl` / `AppSkeleton` / `AppPagination` / `AppSaveStatus` → D9 层级档位。
3. 试点一（D7）：先补 7 个缺失测试，再逐组件收口，每收一批下调基线。
4. 试点二（D8）：先补 9 个缺失测试，再逐 section 收口。
5. 文档 D14、词表 D10、规则 D11 / D12，验收证据进 `ui-verification/report.md`。
6. 回滚：模块注册、`@import`、映射块、`app.config.ts`、每个新组件、每个试点文件各自是独立提交，任何一步出问题单独 revert，不牵连其它；新组件未接入页面前对产品零影响。

## Open Questions

- 筛选面板快速选项用 `toISOString()`（UTC 日）而项目其它处用本地日历日——是不是缺陷取决于后端如何解释 `start_date` / `end_date` 的日界，需对照后端后再定，本 change 不动。
- `AppButton` 的 `secondary` 映射为 `neutral outline` 还是 `neutral soft`，在原型 R2 看实感后写回 `app.config.ts`，不影响任务拆分。
- 阅读列 `ArticleContent.css:100-102` 注释写 760px、实际 840px——是「正文 760 + 两侧留白」还是偏差，验收时量一次，不在本 change 改。
