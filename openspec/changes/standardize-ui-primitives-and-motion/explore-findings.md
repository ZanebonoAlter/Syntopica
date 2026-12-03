
## 决策记录：路线 C / 浏览器基线 2 / 单 change major + 待确认默认值
<!-- goal: none -->

探索轮（2026-12-02）用户已拍板：
1. 路线 C「混着来」：库管行为（Nuxt UI/Reka 管焦点/键盘/定位，页面只用 App* 外壳）、token 管手感（自有 @theme 时长/缓动/按压/焦点 token，库的 --ui-* 映射到现有语义色）、平台管白拿（只碰 Baseline ✅：`<dialog>`、Popover API、`@starting-style`+`allow-discrete`；invoker commands/field-sizing/scroll-driven 手机未齐只当糖并留 JS 兜底；base-select/anchor positioning/interesttarget/interpolate-size 只做增强；高度动画用 grid-template-rows 0fr→1fr）。
2. 浏览器基线 2：桌面 Chromium 为主，近两年 iPhone/安卓认真支持（375/390 窄屏是 mobile-viewport spec 要求），Firefox 不特别照顾。
3. 切法 1：一个 change 全包（基建 + AppButton + 日历 3 处 + AppSelect），ui-impact major，原型经用户批准后才动工；tasks 内部先基建后日历，保证中途停下前半截也可用。
默认值（已摆出、用户未明确逐条确认，design 阶段落定时再过）：动效性格「安静」；时长 fast 120ms / base 200ms / slow 320ms（Peel 0.5s 特例单列）；缓动进场 ease-out、出场 ease-in、不引入 spring；按压实心按钮 scale(.98)+加深、图标按钮只加深；焦点环 2px 带偏移且仅 :focus-visible；浮层透明度+6px 位移进场 200ms、出场 120ms，reduced-motion 下只留透明度；keyframes 58→3 个共享；守卫用「数个数」单测（layout-contract.test.ts 形态）不新增 lint。
明确不做：628 裸按钮全量迁、329 处 title= 换 Tooltip、Tabs/Pagination/Skeleton 多套合并、AppDialog 整体换 <dialog>（涉 40 处弹窗 + 嵌套 Esc 连关已知缺陷，另开 change）。
待原型轮定：日历形态（月视图是否标记有日报日期、窄屏表现、与文章筛选面板衔接）；注意关键事件视图的日期是「在已有日报日里选」，该换 AppSelect 而非日历。

<!-- pinned 2026-12-02T11:06:59Z -->

## 前端组件库现状：Nuxt UI / motion-v / tw-animate-css 装而未用
<!-- goal: none -->

`front/package.json` 依赖里有 `@nuxt/ui ^4.3.0`（底层 reka-ui 2.6.1）、`motion-v ^1.7.6`、`tw-animate-css ^1.4.0`、`gsap`、`@floating-ui/vue`。但：
- `front/nuxt.config.ts:30` `modules: ['motion-v/nuxt', '@pinia/nuxt']` —— `@nuxt/ui` 未注册为模块；无 `front/app/app.config.ts`；无 `#ui`/`useToast`/`useOverlay` 引用。
- 全仓 `<U[A-Z]…>` 组件 0 处；`<motion.` / `from 'motion-v'` 0 处；`tw-animate` 在 css/ts 0 处（`main.css:1` 只 `@import "tailwindcss"`）。
- gsap 仅 8 文件：7 个在 detective-wall 3D，1 个 `composables/usePeelTransition.ts`。
- reka-ui 2.6.1 依赖：`@floating-ui/dom`、`@floating-ui/vue`、`@internationalized/date`、`@tanstack/vue-virtual`、`@vueuse/core`、`aria-hidden`；其 dist 不用平台能力（`popover` 属性 / `<dialog>` / anchor positioning / `@starting-style` 均 0 文件，122 文件靠 `data-state`）。Nuxt UI 4.3 主题动效词表 = `transition-colors`×76、`transition-transform`×13、`ease-in`×41、`ease-out`×30、`duration-200`×23，keyframes 在 `dist/runtime/keyframes.css`；`dist/runtime/index.css` = `@import "#build/ui.css"; @import "./keyframes.css"; @source "./components"; @variant light/dark`。`@nuxt/ui` 的 dependencies 自动带入 `@nuxt/fonts`、`@nuxt/icon`、`@nuxtjs/color-mode`、tiptap、embla、motion-v、vaul-vue 等（注册时需禁用 fonts / color-mode，避免构建期联网拉字体与自有 `data-theme` 体系打架；`theme-system` spec 要求首绘前设 data-theme）。
- 浏览器基线未声明：无 browserslist；`nuxt.config.ts:5` `compatibilityDate: '2025-07-15'`，`ssr: false`（纯 SPA）。用户主环境推断为 Windows 桌面 Chromium + 手机窄屏兜底（mobile-viewport spec 要求 375/390）。
复现：`grep -rnoE '<U[A-Z][A-Za-z]+' front/app | wc -l` → 0；`grep -rn 'tw-animate' front/ --include=*.css --include=*.ts | grep -v node_modules` → 空。

**引用**：front/nuxt.config.ts:30、front/package.json、front/app/assets/css/main.css:1

<!-- pinned 2026-12-02T11:06:59Z -->

## 手搓 UI 基元清单与用量（button/select/dialog/日历/tooltip）
<!-- goal: none -->

所有基元手搓，住 `front/app/components/ui/`（16 个 .vue + `layout-contract.ts` + `overlayStack.ts`）：
- Button `ui/AppButton.vue`（裸 button + scoped CSS，4 variant × 3 size）175 处/59 文件；裸 `<button` 628 处/181 文件，其中 127 个文件完全不碰 AppButton。热点 Top5：`features/shell/components/AppHeaderView.vue`(18)、`features/tags/components/console/BoardArchiveView.vue`(16)、`features/tags/components/AuxiliaryLabelPool.vue`(15)、`features/shell/components/AppSidebarView.vue`(15)、`features/tags/components/TopicDetectiveWall.client.vue`(14)；6-15：BoardConsoleHeader(13)、UpgradeSuggestionPanel(11)、BoardComposeOverlay(11)、KeyEventTimelineView(10)、BoardBriefReport(10)、ArticleStatusMenu(10)、TagMergePreview(9)、DailyReportReader(9)、LaneCorrectionCanvas(9)、BoardRelationPanel(9)。
- Input `ui/AppInput.vue` 66 处/27 文件；裸 `<input` 52 处/28 文件（27 个不用 AppInput）。
- Switch `ui/AppToggle.vue`：`<div @click>`（:25），无 role=switch/aria-checked，22 处/15 文件。
- Dialog `ui/AppDialog.vue`：Teleport+Transition+自绘遮罩，非 `<dialog>`（全仓 `<dialog` 0 处），40 处/33 文件；各实例各自监听 document keydown，嵌套时 Esc 连宿主一起关（fix-confirm-dialog-layer Out of Scope 挂着未修）。全局确认 `ui/AppConfirmDialog.vue` + `composables/useConfirm.ts`。
- Toast `common/NotifyContainer.vue` + `composables/useNotify.ts`：硬编码 `bg-emerald-50/red-50/amber-50`（:17，违反 theming.md:18 语义 token 红线）。
- Tooltip `common/AppTooltip.vue`（floating-ui，400ms）仅 5 处/2 文件 vs `title=` 329 处。
- **无封装**：Select（裸 `<select` 35 处/22 文件，各带 `.native-select/.ai-select/.kev-select…` 自有类）、Tabs（手搓 role=tab 13 处/7 文件）、Pagination（4 套：TagQueuePanel / CandidateLibrary / EmbeddingQueuePanel / LegacyResearchHistory+search.vue）、Skeleton（7 套前缀类：obs-/mn-/rnb-/rail-/lch-/bsp-/slp-，共 148 处/31 文件）、Popover/DropdownMenu/CommandPalette/Accordion（`Teleport to="body"` 自绘浮层 20 文件）。
- **日历不存在**：`find front/app -iname '*calendar*' -o -iname '*datepicker*'` → 0。日期输入 3 处生产全是原生 `<input type="date">`：文章列表筛选 `features/shell/components/ArticleListPanelView.vue:271-295`（自绘 `position:absolute` 面板，无 Teleport/焦点陷阱/Esc，CSS `components/layout/ArticleListPanel.css:150-236`；对应 spec `reading-list-panel`「日期筛选并入标题栏」）、日报生成 `components/DailyReportGenerateDialog.vue:143`、关键事件日期 `features/tags/components/console/KeyEventTimelineView.vue:1396-1407`（裸 select 列 MM/DD，对应 spec `workshop-board-console`「视图头日期选择器写入同一个选中日」——是「在已有日报日里选」，应换 AppSelect 而非日历）。`WEEKDAYS` 常量在 `KeyEventDayCard.vue:44` 与 `KeyEventTimelineView.vue:558` 各抄一份。
- 唯一落代码的组件契约：`ui/layout-contract.ts` 的 `Z_INDEX`（dialog 1000/dialogNested 1100/readingDialog 9100/readingFullscreen 9200/readingTooltip 9099/confirm 9500/toast 9999）、`DIALOG_SIZES`(420/560/760/1040)、`nestedOverlayZ()`、`effectiveDialogWidth()`，有单测。
复现命令用 `/usr/bin/grep`（本机无 rg）。

**引用**：front/app/components/ui/AppButton.vue、front/app/components/ui/AppDialog.vue、front/app/components/ui/AppToggle.vue、front/app/components/ui/layout-contract.ts、front/app/components/common/NotifyContainer.vue、front/app/features/shell/components/ArticleListPanelView.vue

<!-- pinned 2026-12-02T11:06:59Z -->

## 动效现状：零 token、keyframes 碎裂、active/focus 覆盖率低
<!-- goal: none -->

- `main.css:70` `@theme` 只有 `--color-*`（语义色）/`--font-serif`/`--shadow-subtle|medium|strong|print`；全仓 `--(duration|ease|transition)-*` 自定义属性 0 条。时长散写：`AppButton.vue:44` `transition: background .15s, color .15s, opacity .15s`、AppToggle .2s、AppDialog .2s、Peel .5/.55s。
- `@keyframes` 58 处/47 文件，命名完全碎裂（obs-skel / mgPulse / alpPulse / bns-pulse / rnb-pulse / rail-pulse / rail-now-pulse / omx-pulse / rd-pulse / ar-spin / lh-rotate / mnFlash / drtPulse / drtEnter / drmInkFade …），无共享集；代表 `BoardRail.vue:409`、`DailyReportTopicSection.vue:586`。
- Vue `<Transition>` 16 处/11 文件，9 种各自命名（dialog/fade/toast/sidebar-overlay/sidebar-drawer/drm-reader-transition/drm-notes-rail/tdw-panel/slp-slide）；`<TransitionGroup>` 1。
- Tailwind：`animate-spin` 56 处/33 文件；`transition-colors` 22；`transition-all` 6 处/4 文件（`ArticleContentToolbar.vue:49`、`EmbeddingQueuePanel.vue:183`、`EditCategoryDialog.vue:95,121`、`AddCategoryDialog.vue:94,120`）。
- `prefers-reduced-motion` 仅 9 文件（`BoardRail.vue:437`、`MarginNotesRail.vue:265`…），其余 ~224 个 .vue 无降级。
- 状态覆盖：`:hover` 374 处/129 文件；`:focus-visible` 66 处/36 文件；`:active` 仅 22 处/15 文件；`outline: none` 51 处/39 文件；全局 `.focus-visible-ring`（`main.css:663`）0 使用者；`main.css` 无 button/input/select 元素级 reset。AppButton：hover 换 bg（:75）、active 只 `opacity:.85`（:76）、无 focus-visible；AppInput 用 `:focus`；AppToggle 无 hover/active/focus。
- 平台动效能力 0 使用：`<ViewTransition` / `@starting-style` / `transition-behavior` / `interpolate-size`；现代 CSS 仅 `dvh` 20 处。
- 文档失实：`docs/reference/architecture/frontend.md:271` 写「2D overlay 用项目已装的 motion-v」，实际引用 0。
复现：`grep -rE --include='*.vue' --include='*.css' '@keyframes' front/app | wc -l` → 58；`grep -rlE --include='*.vue' --include='*.css' 'prefers-reduced-motion' front/app | wc -l` → 9。

**引用**：front/app/assets/css/main.css:70、front/app/components/ui/AppButton.vue:44、docs/reference/architecture/frontend.md:271

<!-- pinned 2026-12-02T11:06:59Z -->

## 既有规范对组件/动效的覆盖缺口 + 守卫测试先例
<!-- goal: none -->

- `docs/reference/standard/frontend/theming.md:37`「## 统一组件（必须复用，禁止各写一套）」表仅 7 行（:41-47）：AppPageShell / AppDialog / AppButton / AppToggle / AppInput / AppSectionHeader / `.scroll-thin` —— 无 Calendar、Select、Tooltip、Toast、Tabs、Pagination、Skeleton、Menu。`:18` 硬约束「组件只引用 Layer 2 语义 token，不直接使用原始色值」；`:49` 内部滚动区一律 `.scroll-thin`（实际只 10 文件用）；`:52` 图标只用 Iconify。
- `docs/reference/standard/frontend/layout.md:256`「## 组件速查」8 行（页面骨架/弹窗/浮层层级/窄屏抽屉/右侧抽屉/右栏状态块/窄屏断点/按钮输入开关标题）；`:101-105` 浮层层级 SHALL 取 `layout-contract.ts` 的 `Z_INDEX`，禁止手写层级数字；`:232` 存量迁移登记 11 个组件不迁。
- `docs/reference/standard/frontend/interaction.md:18` 交互模式固定词表 7 模式（page/panel/drawer/dialog/inline-edit/canvas/command）+ P1–P5 判据；`:43` 选择理由不得写「组件已有」「弹窗好写」；`:135` 原型「反馈」列 MUST 写清动效与吸附规则（如「松手后 120ms 归位」）—— 全仓唯一含具体动效时长的规范句，且只约束原型文档。
- `docs/reference/standard/frontend/prototype-content.md:81` V5 动效 MUST 响应 prefers-reduced-motion、SHALL NOT 无限循环脉冲、>5s 须可暂停；`:82` V6 glass ≤2 / glow ≤2 / 同页 radius ≤3 档 —— 只约束原型，不约束实现。
- `docs/reference/standard/frontend/code-style.md:167` 禁止组件内手写 echarts/CSS/SVG 图表；`:171-175` 图表必须走 `useEcharts` + `chart-options.ts` —— 全仓唯一「禁止手搓」类组件红线，仅覆盖图表。
- `docs/reference/` 全目录 `grep -iE 'UButton|UCalendar|UModal|@nuxt/ui|reka'` 0 命中：规范从未提及任何组件库。
- 相关 spec：`frontend-interaction-contract`（7 模式词表 + 界面文字三职责 + 原型预算 + 视觉与动效最低否决项）、`ui-design-workflow`（ui-impact 三档 + major 原型审批）、`mobile-viewport`（<768 抽屉 / 单栏互斥 / 100dvh / 375 无溢出）、`theme-system`（Global theme ownership / First-paint theme / Semantic surfaces / Accessible controls 等 7 条；`--color-bg-overlay` 仅用于模态遮罩）。
- 归档先例：`2026-10-30-fix-nested-dialog-layering`（建 Z_INDEX 档位表）、`2026-11-29-fix-confirm-dialog-layer`（confirm: 9500，Esc 连关缺陷挂着）、`2026-09-04-make-ui-design-first-class`（布局契约 + 组件复用要求）、`2026-11-15-add-ui-contract-ladder`（interaction.md 词表）。
- 现有守卫测试先例：`front/app/components/ui/layout-contract.test.ts`、`assets/css/scrollbar-style.test.ts`（vitest）；前端测试共 287 个 `*.test.ts`。

**引用**：docs/reference/standard/frontend/theming.md:37、docs/reference/standard/frontend/layout.md:256、docs/reference/standard/frontend/interaction.md:18、docs/reference/standard/frontend/code-style.md:167

<!-- pinned 2026-12-02T11:06:59Z -->

## 平台能力 Baseline 快照 + Web Interface Guidelines 要点
<!-- goal: none -->

【平台能力 Baseline】取自 web-features data.json（2026-12-02 拉取；格式 Chrome/Firefox/Safari 首版）：
- Popover API：116/125/17，Baseline low 2025-01 → ✅ 可靠。`popover="hint"`：Chrome 151，非 baseline。
- `<dialog>`+showModal：Baseline high（2024-09）。`closedby`：134/141/— 非 baseline。
- Invoker commands（`command`/`commandfor`）：135/144/26.2，Baseline low 2025-12 → 桌面可用，手机 Safari 26.2 才有。
- `<details name>` 互斥手风琴：120/130/17.2，low 2024-09 → ✅；`::details-content`：131/143/18.4，low 2025-09。
- `@starting-style` 与 `transition-behavior: allow-discrete`：117/129/17.5，low 2024-08 → ✅（display:none 进出场动画）。
- 同文档 view transitions：111/144/18，low 2025-10。
- `field-sizing`：123/152/26.2，low 2026-06；scroll-driven animations：115/159/26，low 2026-10；`scrollbar-width`/`scrollbar-gutter`/`scrollbar-color`：low。
- `:has()`、`light-dark()`、`text-wrap: balance`、`:focus-visible`、`inert`：Baseline high。
- ⚠️ Firefox 缺：customizable `<select>`（`appearance: base-select`，135/—/27）、anchor positioning（Chrome 有/Safari 27/FF 无）、`text-wrap: pretty`（117/—/26）。
- ⚠️ 仅 Chrome：interest invokers `interesttarget`（149）、`interpolate-size`（129）、`reading-flow`（137）。

【Web Interface Guidelines skill】用户所指「Google Chrome 的 skill」= Adam Argyle 的 Web Interface Guidelines，原仓库 `GoogleChrome/web-design-guidelines` 已迁到 `vercel-labs/web-interface-guidelines`（主页 https://vercel.com/design/guidelines；raw：`https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/AGENTS.md`，156 行）。可抄进规范的条目：
- 键盘/焦点：`:focus-visible` + `:focus-within`，NEVER `outline: none` 无替代；焦点陷阱/归还按 WAI-ARIA APG。
- 目标：命中区 ≥24px（移动 ≥44px）；`touch-action: manipulation`；`-webkit-tap-highlight-color` 配色。
- 动效：MUST 响应 `prefers-reduced-motion`；优先 CSS > WAAPI > JS 库；只动 transform/opacity，NEVER 布局属性；NEVER `transition: all`；只在解释因果或刻意愉悦时动；可被输入打断；正确 transform-origin。
- 反馈：loading 按钮保留原标签 + spinner；spinner/skeleton 加 150–300ms 出现延迟与 300–500ms 最短展示；tooltip 组内首个延迟、同级即时；`overscroll-behavior: contain` 用于 modal/drawer；`aria-live` polite 播报 toast。
- 语义：优先原生语义（button/a/label/table）再 ARIA；原生 `<select>` 显式设 background-color/color（Windows 修复）；`color-scheme` 与 `theme-color`；`font-variant-numeric: tabular-nums`。
仓库未安装该 skill；全局已装 antislop 系列，主题有重叠。

<!-- pinned 2026-12-02T11:06:59Z -->

## 规范与门禁硬要求：交互词表判据、原型预算、ui-design 产物链与检查项
<!-- goal: none -->

【写 ui-design.md / 原型必须照此执行的硬要求（2026-12-02 摸底）】
交互词表 `interaction.md:23-31`：page / panel / drawer / dialog / inline-edit / canvas / command；`:21` 需要新模式 MUST 先扩充词表并给判据；`:43` 选择理由 MUST 是一条判据。强制判据 `:35-41`：P1 依赖多对象空间关系→canvas 禁 dialog；P2 改单个字段且需看见上下文→inline-edit 禁 dialog；P3 破坏性不可逆或需二次确认→dialog(sm/md)；P4 保留列表上下文前提下多选/批量→panel 或 inline-edit 禁 dialog；P5 多对象并列比较→禁 dialog。`inline-edit` 禁用条件 = 字段之间存在联动校验（起止日期区间属此类，单字段「日期区间」触发器可视为单字段）。**词表里没有下拉/浮层/popover 条目**，浮层只归 `layout.md` 层级契约。界面文字三职责 `:55`；原型 `反馈` 列 MUST 写动效与吸附规则 `:135`。
原型预算 `interaction.md:111-121`：非画布类设计说明 md ≤1 份且 ≤300 行；界面可见文字 ≤12 短语/屏、禁 >40 字句；数据 MUST 来自 `fixture.json`、禁内联 >50KB script；禁 `revision-*/`；截图只留被引用的。决策表不进 ui-prototype/，唯一落脚点 `ui-design.md` 的 `## Interaction Decisions`。
`prototype-content.md`：原型类别声明在 proposal 头部 `<!-- ui-prototype-kind: functional -->`（未声明按 functional）`:108-115`；可操作性下限（人核）热区 ≥24×24 / 焦点 / 悬停 / 键盘 `:117-126`；占位白名单封闭五个（`Your Name` / `email@example.com` / `[REAL DATA]` / `—` / `示例数据`）`:30`；V1–V6 `:75-82`（V3 禁 `outline: none`；V5 MUST 响应 reduced-motion、禁无限脉冲；V6 glass ≤2 / glow ≤2 / 同页 radius ≤3 档）。
门禁实现（`lib/ui-design-gate.ts`）：三条 marker 各恰好一条 `:529-540`；major 八节只判存在不判顺序 `:382-398`；三节结构化声明**无机器校验**（纯文字要求：`openspec/schemas/syntopica-ui/schema.yaml:118-133`、`templates/ui-design.md`）；`ui-prototype` marker 路径须在 `ui-prototype/` 且真实存在 `:432-450`。产物链（写 `ui-prototype/**` 任一文件即触发，block）：`design.md` 的 `## 核心逻辑（伪代码）`（标题常量 `:651`，N/A 须带理由）→ ui-design.md 八节 → `ui-prototype/skeleton/` ≥1 文件 → `ui-prototype/index.html` → `ui-prototype/fixture.json`；豁免写法 `<!-- ui-skip: skeleton(理由) -->` / `<!-- ui-skip: data(理由) -->` `:728-740`。approval=pending 时 block：非白名单档派发、越出 change 目录的写入；放行：explore / plan / change-review / ui-design 派发与 change 目录内任意写入 `:900-916`。重置 pending 无机器检测（靠人/review）。
`scripts/harness/ui-prototype-check.sh`：只查 major + functional；扫顶层 `*.html` 与 `skeleton/**/*.html`；可点元素文本含 `删除|清空|重置|移除|彻底|销毁` 或 `data-destructive` 视为破坏性，须有 `data-confirm` / `confirm(` / 文件内 `<dialog` / 3 行内「确认」，否则 exit 1 `:140-166`。`diagrams-trace.sh <change-dir>`：`full` 须 change 根 `design-diagram.md` 且含 ```mermaid 块。
`ui-verification-trace-gate`：证据写 `ui-verification/report.md`，条目 `### A-<N> <场景>【pass|fail|未覆盖】` + 下一行依据（未覆盖 MUST 写原因）；Acceptance 节须写 agent-browser 主链路断言 + 1440×900 / 1920×1080（触窄屏加 375×667 / 390×844）+ 与批准原型差异说明。
`theming.md:12-18`：Layer1 `--raw-*` / Layer2 `--color-*`（组件只能引用这层）/ Layer3 `--dialog-*`；全文无组件库、`--ui-*`、第三方变量映射相关句子。

**引用**：docs/reference/standard/frontend/interaction.md:21、docs/reference/standard/frontend/interaction.md:111、docs/reference/standard/frontend/layout.md:105、docs/reference/standard/frontend/prototype-content.md:103、.pi/extensions/lib/ui-design-gate.ts:651、.pi/extensions/lib/ui-design-gate.ts:706、scripts/harness/ui-prototype-check.sh:140

<!-- pinned 2026-12-02T12:00:35Z -->

## 库 API 与变量名：模块禁用项、UApp/locale、--ui-* 变量、圆角副作用、组件 props、Tailwind v4 命名空间
<!-- goal: none -->

【已装依赖的确切 API 与变量名（@nuxt/ui 4.3.0 / reka-ui 2.6.1 / tailwindcss 4.1.18 / tw-animate-css 1.4.0 / @nuxt/icon 2.2.0 / @internationalized/date 3.10.1）】
模块选项（`@nuxt/ui/dist/module.d.mts`）：`ui: { fonts: false, colorMode: false }`（布尔，`module.mjs:55/62` 只在 truthy 时 installModule）；**无 `icon` 选项**——`@nuxt/icon` 无条件安装（`module.mjs:51-53`），配置走 nuxt.config 顶层 `icon`。模块自己 push tailwind vite 插件（`module.mjs:36-41`，项目 `nuxt.config.ts:20-25` 已手动挂了 `tailwindcss()`，注册后应去掉手动的避免重复）并给根节点加 class `isolate`。模块**不 push 任何 css**：须在 `main.css` 的 `@import "tailwindcss";` 之后 `@import "@nuxt/ui";`（= `dist/runtime/index.css`：`@import "#build/ui.css"; @import "./keyframes.css"; @source "./components"; @variant light/dark; @layer theme { --ui-* 默认值 }`）。默认色 primary=green、neutral=slate（appConfig）。
`<UApp>`（`dist/runtime/components/App.vue:35-44`）= ConfigProvider(locale) + TooltipProvider(默认 700ms) + UToaster + UOverlayProvider。非必需：portal 无注入时落 body（`composables/usePortal.js`）；但 **locale 缺省 `en` → UCalendar 星期/月份英文**（`composables/useLocale.js:7`、`components/Calendar.vue:60`），中文须 `<UApp :locale="zh_cn">`（`@nuxt/ui/locale` 导出 `zh_cn`，`dist/runtime/locale/zh_cn.js`）。reka 无 `reka-ui/locale`，ConfigProvider `locale` 是 BCP47 字符串。
主题变量（全在 `@layer theme`，`:root,:host,.light` 与 `.dark` 两组）：`--ui-text`、`--ui-text-dimmed/-muted/-toned/-highlighted/-inverted`、`--ui-bg`、`--ui-bg-muted/-elevated/-accented/-inverted`、`--ui-border/-muted/-accented/-inverted`、`--ui-radius: .25rem`、`--ui-container`；`--ui-primary` = `--ui-color-primary-500`（light）/ `-400`（dark），由 `plugins/colors.js:11-33` 按 app.config `ui.colors` 生成；**没有 `--ui-neutral` 裸变量**。别名工具类靠 Tailwind v4 namespace 派生（`#build/ui.css` 的 `@theme default inline`：`--text-color-default: var(--ui-text)`、`--background-color-default: var(--ui-bg)`、`--background-color-elevated/-muted/-accented`、`--border-color-default/-muted`、`--ring-color-*`、`--color-primary: var(--ui-primary)`）→ 改 `--ui-*` 即全量跟随主题。**副作用**：同一 `@theme default inline` 还重定义圆角标尺 `--radius-xs = --ui-radius*.5`、`sm = --ui-radius - 4px`、`md = --ui-radius`、`lg = +4px`、`xl = +8px`、`3xl = +16px` → 注册库后 `rounded-sm` 变 0、`rounded-md` 4px（Tailwind 默认 6px）、`rounded-3xl` 20px（默认 24px）；项目用量 `rounded-lg` 64 / `rounded-xl` 12 / `rounded-md` 6 / `rounded-full` 13 / 其余 0。非 default 的 `@theme { --radius-md: .375rem … }` 可覆盖回默认。库的 dark 变体 = `@variant dark (&:where(.dark, .dark *))`，项目用 `[data-theme="dark"]`。
库动效：Popover / Select / DropdownMenu / ContextMenu / SelectMenu content = `data-[state=open]:animate-[scale-in_100ms_ease-out] data-[state=closed]:animate-[scale-out_100ms_ease-in]`（`shared/ui.DegC4tw1.mjs:4394/4983`）；Modal 200ms；Tooltip 100ms；Button 仅 `transition-colors`；**库与 tw-animate-css 都没有 `prefers-reduced-motion` 处理**。`theme.transitions: true` 控制是否注入 transition 类。`keyframes.css` 自带 fade-in/out、scale-in/out、slide-in-from-*、accordion、collapsible、toast、carousel 等。
组件 API：UButton（`color` primary/secondary/success/info/warning/error/neutral；`variant` solid|outline|soft|subtle|ghost|link；`size` xs|sm|md|lg|xl；`loading`、`loadingAuto`、`square`、`block`、`to`/`href`、`icon`/`leading`/`trailing`）。USelect 底座 = reka `SelectRoot`（非 Combobox/Listbox；无 `virtualized`，虚拟化只在 SelectMenu）；`items`（`{label, value, disabled, type:'label'|'separator'|'item', …}`）、`valueKey='value'`、`labelKey='label'`、`placeholder`、`loading`、`variant` 默认 `outline`、`content` 默认 `{side:'bottom', sideOffset:8, collisionPadding:8, position:'popper'}`、`portal` 默认 true；键盘：Enter/Space/↓/↑ 打开、方向键移焦、单字符 typeahead、Esc 关。UCalendar：`modelValue` 是 `@internationalized/date` 的 `DateValue`（`CalendarDate`，非原生 Date），`range` → `[start, end] | null`，`minValue` / `maxValue` / `numberOfMonths` / `weekdayFormat` / `locale` / `weekStartsOn`(0-6，无 firstDayOfWeek) / `disabled` / `readonly`；格子 xs/sm 28px、md 32px、lg 36px × 7 列。UPopover：`mode` click|hover、`modal`（仅 click，reka 注释：外部不可交互、只对读屏可见 content）、`content` 默认 `{side:'bottom', sideOffset:8, collisionPadding:8}`、`arrow` 默认 false、`portal` true、`dismissible` true；slots 仅 default/content/anchor。UTooltip 默认延迟 700ms。
Tailwind v4.1：`--ease-in/out/in-out`（`theme.css:386-388`）、`--animate-spin/ping/pulse/bounce`、`--default-transition-duration: 150ms`、`--default-transition-timing-function`（`:444-445`，可在 `@theme` 覆盖 → 所有裸 `transition-*` 跟随）；**没有 `--duration-*` 命名空间**（`duration-*` 是字面/任意值）；自定义 `--ease-foo` → `ease-foo`、`--animate-foo` → `animate-foo`；有 `starting:` variant（`@starting-style`）与 `transition-behavior`。tw-animate-css 入口 `dist/tw-animate.css`，54 个 `@utility`（`animate-in/out`、`fade-in/out`、`zoom-*`、`slide-in-from-*`…，默认 150ms），**@nuxt/ui 未 import 它**。

**引用**：front/node_modules/@nuxt/ui/dist/module.d.mts:19、front/node_modules/@nuxt/ui/dist/runtime/components/App.vue:35、front/node_modules/@nuxt/ui/dist/runtime/index.css:1、front/node_modules/@nuxt/ui/dist/runtime/plugins/colors.js:28、front/node_modules/@nuxt/ui/dist/runtime/components/Calendar.d.vue.ts:83、front/node_modules/@nuxt/ui/dist/runtime/components/Select.d.vue.ts:91、front/node_modules/tailwindcss/theme.css:444

<!-- pinned 2026-12-02T12:00:35Z -->

## 项目现状补充：基元 props/尺寸、主题 token 清单、日期控件全貌（含 RangeDateForm）、图标管线、构建配置
<!-- goal: none -->

【项目现状补充事实（2026-12-02 摸底，写 design/实现以此为准）】
基元：`ui/AppButton.vue` props(:2-16) `variant: primary|secondary|ghost|danger`、`size: sm|md|lg`、`disabled`、`loading`、`type`；无 block/icon；CSS `:43` `border-radius: 8px` + `transition: background/color/opacity .15s`；尺寸 `:71-73` sm `4px 10px/13px`、md `6px 14px/14px`、lg `8px 18px/15px`；hover `:75`、active `:76` 仅 `opacity:.85`、**无 focus-visible 规则**。`.app-button` 类名在 AppButton.vue 之外零引用（样式/选择器无外部依赖；1 个测试文件引用）。`AppInput.vue` props `modelValue/type/placeholder/disabled/error(不是 invalid)/step/min/max/maxlength/inputId`，focus 用 `:focus`（`:76-79` border `--color-input-focus` + `box-shadow 0 0 0 2px var(--color-accent-subtle)`），无 icon。`AppToggle.vue` 模板 `:23-30` `<label><div class="app-toggle__track" @click>`，无 role/aria/tabindex/键盘，尺寸 36×20。`AppDialog.vue` props `:5-21`，z-index 内联 `:78`，`<Teleport to="body">` + `<Transition name="dialog">`，无焦点陷阱，Esc 走 `document.addEventListener('keydown')` `:61`。`layout-contract.ts` 导出 `Z_INDEX`(:17-31) / `nestedOverlayZ`(:51，步长 100) / `ShellMode` / `DialogSize` / `SHELL_MAX_WIDTH`(:70-75) / `DIALOG_SIZES`(:78-83) / `DIALOG_VIEWPORT_RATIO`(:86) / `effectiveContentWidth`(:92) / `effectiveDialogWidth`(:103)；`layout-contract.test.ts` 是纯数值锚断言；`scrollbar-style.test.ts` 用 `readFileSync(new URL(rel, import.meta.url))` + 正则读源码做守卫；`DailyReportEvents.layout.test.ts:118` 有 `readdirSync` 递归扫目录先例。
`main.css`（770 行）：`@theme` `:70-92` 只含 success/warning/error/info、border-subtle/medium/strong、`--font-serif`、`--shadow-*`；语义色全在 `[data-theme="editorial"]` `:106-191` 与 `[data-theme="dark"]` `:194-276`（主题取值仅 editorial/dark）：`--color-bg-base/-elevated/-sunken/-overlay/-hover/-active/-elevated-strong`、`--color-text-primary/-secondary/-muted/-inverted`、`--color-border-subtle/-medium/-strong/-soft/-faint`、`--color-accent/-hover/-subtle`、`--color-secondary`、`--color-tertiary`、`--color-success/warning/error/info(-subtle)`、`--color-input-bg/-border/-focus`、`--color-dialog-bg/-header/-divider`、tag/event/match/thread-status/link 系列。**无 `--radius*` token、无 `color-scheme`、无 button/input/select 元素 reset**。`.focus-visible-ring` `:663-666` = `outline: 2px solid var(--color-input-focus); outline-offset: 2px`（0 使用者）。字体 `@fontsource/noto-serif-sc` 在 `main.css:4-8`。
日期控件全貌（比探索轮多发现 1 处）：① `features/tags/components/DailyReportGenerateDialog.vue:143` `<AppInput v-model="selectedDate" type="date" :min="dateMin" />`（只有 min 无 max；`dateMin = rebuildWindowFloorKey(retentionDays)` `:60`，`retentionDays` ← `getDailyReportGaps().data.retention_days` `:62-66`，算法 `app/utils/rebuildWindow.ts:16-22` 本地日期）；二次确认 `useConfirm` `:90-98`（仅 `targetReportExists()` 为真时弹，查 `getBoardDailyReports(boardId,{days:retentionDays+1})` `:74-82`）；生成 `generateDailyReport({date, board_id?})` → POST `/daily-reports/generate`（`api/dailyReports.ts:586-588`）；保留窗口只读 `GET /daily-reports/gaps`（`:596-598`，字段 `retention_days` `:498`）。② `features/shell/components/ArticleListPanelView.vue:271-298` 面板：触发 `mdi:calendar-filter` `:261-269`、`showDateFilter` `:116`、快速选择 1/3/7/30 天内 `:90-95`、两个 `<input type="date" class="date-input">` `:287/:291`（v-model `localStartDate/localEndDate` `:117-118`）、清除/应用 AppButton `:294-297`；`applyQuickDateFilter` `:193-208` 用 `toISOString()`（UTC 口径，与 `utils/todayKey` 本地口径不一致——既有问题）；面板 CSS `layout/ArticleListPanel.css:150-161` `.head-pop{position:absolute; z-index:10}` 相对 `.panel-header{position:relative; z-index:6}`（**手写层级数字**，违反 layout.md:105），`.article-list-panel{width:20rem}`，全文件无 `@media`；筛选激活 `span.filter-chip` `:241-247`。③ `console/KeyEventTimelineView.vue:1396-1406` 原生 `<select aria-label="所属日期">`，options `v-for="date in axis"`。④（新发现）`console/BoardArchiveView.vue:616-664` 时间导航块 = `ObservationRangeControls` + 子组件 `console/RangeDateForm.vue:66-85` **两个文本 AppInput（placeholder YYYY-MM-DD）+ 应用范围按钮 + 平移按钮**，不是 type=date。`BoardConsoleHeader.vue` 无日期选择器，只有「重生成 {短日期}」按钮 `:138-146`。生产代码 `type="date"` 3 处 / `<select` 27 处。
其它：`NotifyContainer.vue:17-21` colorMap 硬编码 `border-emerald-500 bg-emerald-50 …`；`useNotify.ts:37-66` 返回 success/error/warn/dismiss/toasts；`AppTooltip.vue:5-17`（content/disabled/placement/delay=400）12 处 / 2 文件。API：文章列表 `GET /articles` 参数 `start_date` / `end_date`（`types/article.ts:87-88`）；版块日报日列表 `GET /semantic-boards/{id}/daily-reports`（`dailyReports.ts:619-627`）。测试基建 `front/vitest.config.ts`（happy-dom、globals、alias `~`→app、include `app/**/*.test.ts`），`test:unit = vitest run`。
构建：`nuxt.config.ts` `compatibilityDate '2025-07-15'`、`ssr:false`、`css:['~/assets/css/main.css']` `:28`、`modules:['motion-v/nuxt','@pinia/nuxt']` `:30`、首帧主题脚本 `:46-49`（设 `data-theme`）、`useTheme.ts:32-42`（`setAttribute('data-theme')` + `useHead`）；无 `app.config.ts`；`app.vue` 模板 `:66` 起：loading/error 分支、`<NuxtPage>` `:115`、并列全局挂载点 `<NotifyContainer />` `:118`、`<AppConfirmDialog />` `:121`，无 provider 包裹。
图标管线：557 处 `<Icon icon="mdi:…">` 全部显式 `import { Icon } from '@iconify/vue'`（150 个文件，单/双引号都有）；本地子集 `app/assets/iconify-subset.json` 由 `plugins/iconify-local.ts` `addCollection` 注册；`scripts/iconify-scan.mjs` 扫 app 下 `.vue/.ts`，`iconify-subset.test.ts` 断言子集覆盖全部用到的 mdi 名（**app.config.ts 若写 mdi 名也会被扫到**）；`@iconify-json/*` 未安装（只有 `@iconify-icons/mdi`、`@iconify/utils`、`@iconify/vue`）。Nuxt UI 的 `Icon.vue` 包装器渲染全局 `<Icon name>`（= `@nuxt/icon` 组件，props 是 `name/size/mode`，与 `@iconify/vue` 的 `icon` prop 不同）→ 库内图标走 `@nuxt/icon`，默认 lucide 名；`@nuxt/icon` 选项有 `fallbackToApi`、`clientBundle.scan/include/sizeLimitKb`、`serverBundle`（`dist/module.d.mts:119-279`）。

**引用**：front/app/components/ui/AppButton.vue:43、front/app/components/ui/AppInput.vue:76、front/app/components/ui/AppToggle.vue:25、front/app/features/tags/components/DailyReportGenerateDialog.vue:143、front/app/features/shell/components/ArticleListPanelView.vue:271、front/app/assets/css/main.css:106、front/app/plugins/iconify-local.ts:1、front/app/app.vue:115

<!-- pinned 2026-12-02T12:00:35Z -->

## 试点页盘点：三栏阅读页（78 裸按钮 / 9 处手写层级）与全局设置页（7 裸下拉 / 手搓 tabs / 混用保存反馈）
<!-- goal: none -->

【两个试点页的控件盘点（2026-12-02，用户纠偏后：整页收口）】
**三栏阅读页** = `pages/index.vue`(7 行) → 唯一壳 `features/shell/components/FeedLayoutShell.vue`(695 行，**不用 AppPageShell / layout mode**；layout.md:187 称「主工作台」)。栏 = 顶栏 `AppHeaderShell`→`AppHeaderView.vue`(342) + 侧栏 `AppSidebarShell`→`AppSidebarView.vue`(307，默认 256px 可拖 200–500，折叠 48) + 列表 `ArticleListPanelShell`→`ArticleListPanelView.vue`(391，20rem) + 正文 `ArticleContentView.vue`(221；阅读列 `components/article/ArticleContent.css:100-102` max-width 840px、注释写 760)。**本页没有页边注栏**（MarginNotesRail 只在 DailyReportReader/Desk）。挂载组件：`TagQueueProgressChip`(133)、`ui/NotificationBell`(120)→`NotificationPanel`(381)→`NotificationItem`(175)、`ArticleCardView`(219)→`RowStatusPopover`(58)、`feed/FeedIcon`(78)、`ArticleContentToolbar`(103)→`ArticleStatusMenu`(532)、`ArticleContentPreviewPanel`(194)→`ArticleTagList`(206)、`ArticleIframeView`(48)、`feeds/components/FeedEmptyGuide`(85)、`feed/FeedActionMenu`(161)、`dialog/AddFeedDialog`(191)/`EditCategoryDialog`(191)、`ui/AppSidebarDrawer`(121)。
控件合计：裸 `<button` **78**（AppHeaderView 18、AppSidebarView 15、ArticleStatusMenu 10、ArticleContentToolbar 7、NotificationPanel 5、ArticleListPanelView 4、FeedActionMenu 3、其余 1–2）、`<select` 1、`<input` 2、`<textarea` 1、`AppButton` 11、`AppInput` 2、`AppTooltip` 5、`title=` 静态 23 + 绑定约 17、`<Teleport` 4、`role=tab` 0。
**手写层级 9 处**（只有 AppDialog 家族取 `Z_INDEX`）：顶栏「⋯」溢出菜单 60（`AppHeaderView.vue:123`）、通知面板 60（`NotificationPanel.vue:217`，Teleport）、日期筛选面板 10（`ArticleListPanel.css:155`，宿主 `.panel-header` z 6）、订阅源状态 popover 10（同）、行处理状态 popover 8（`ArticleCard.css:190`）、ArticleStatusMenu `.asm-pop` 30（css:363-368）、FeedActionMenu 9999（`:127`，floating-ui+Teleport）、阅读全屏层 prop 默认 100（`ArticleContentView.vue:32`）、`AppSidebarDrawer` 1000/1001（`:66/:80/:95`）；AppTooltip 9999（`:94`）。其中 AppTooltip / FeedActionMenu / AppSidebarDrawer / NotifyContainer 已在 `layout.md:238` 遗留登记表（「主动重构该组件时改取 Z_INDEX」）——试点即主动重构。顶栏窄屏 z 900（`AppHeaderView.vue:150-171`）。
状态：**无骨架屏**（全部 `mdi:loading` + `animate-spin`）；空态在 `ArticleListPanelView.vue:316-361`、`ArticleContentView.vue:139-147`、`ArticleContentPreviewPanel.vue:170-172`；错误一律 toast / 行内；刷新 toast 自绘在 `AppHeaderView.vue:301-341`。3 个弹窗传数值 `width="16"`（`EditCategoryDialog:71`、`AddCategoryDialog:66`、`AddFeedDialog:73`）。**缺测试**：ArticleListPanelView、ArticleContentToolbar、RowStatusPopover、FeedEmptyGuide、FeedActionMenu、AddFeedDialog、EditCategoryDialog。
**全局设置页** = `pages/settings.vue`(10) → `SettingsWorkspace.vue`(306)：header(:104-137) + body(:140-154) = **左栏导航 200px（`SettingsSidebar.vue:97`）+ 内容 flex:1（无 max-width，padding 24/28）**，非 tab；sections 单一来源 `:38-46`（7 项 / 4 组）；窄屏 `:289-305` 转列 + 自绘 `settings-sidebar-drawer`（未用 AppSidebarDrawer）。`SettingsTabsNav.vue`(83) 只作复合 section 的子 tab（`role="tab"` `:24`，sticky z 5）。Sections：Feeds 320（主从：`FeedMasterList` 498 + `FeedDetailEditor` 627）、Preferences 169、MarginNotes 431、CapabilityRoutes→`ai/components/AIRouterCapabilityRoutes`(499)、DatasourcesNetwork 79（子 tab：`FirecrawlConfigPanel` 129 / `BochaConfigPanel` 92 / `WebSearchConfigPanel` 206 / `SettingsSectionRsshub` 82 / `SettingsSectionDatasources` 197 / `SettingsSectionProxy` 82）、RuntimeStatus 61（子 tab：`SettingsSectionAiHealth` 316 + `DegradationPanel` 371 / `SettingsSectionQueues` 37→`TagQueuePanel` 316 + `EmbeddingQueuePanel` 278 / `SettingsSectionSchedulers` 82→`SchedulerStatusPanel` 240）、`ai/components/AIProviderManagement`(274)。
控件：裸 `<select` **7**（`FeedDetailEditor.vue:188,212,224,258`、`FeedMasterList.vue:149`、`SettingsSectionMarginNotes.vue:93`、`FirecrawlConfigPanel.vue:78`；全仓 39）、AppToggle 9、AppInput 6、裸 button 约 60（FeedDetailEditor 5、FeedMasterList 5、TagQueuePanel 6、EmbeddingQueuePanel 5、SettingsSectionDatasources 5…）。**手搓 tabs / 分段控件**：`SettingsTabsNav.vue:24`（唯一带 role）；同形零 role 的分段控件 3 份拷贝：`FeedMasterList.vue:141`（`.feed-master__seg-btn`）、`FeedSourceQualityBlock.vue:110`（`.fsq-seg-btn`）、`tags/.../BoardSourcePanel.vue:45`；`SettingsSectionQueues.vue:20/27` 两个 button 切队列。保存模式混用：即时保存（FeedDetailEditor 5 个 AppToggle `:278-338` + 3 个 select `@change` `:215/:227/:261`）与显式保存 + 行内「保存中.../已保存」（Proxy `:75-77`、Rsshub `:75-77`、Datasources `:140-142,189-191`、Schedulers `:71-74`、Firecrawl `:122-124`、Bocha `:85-87`、SchedulerStatusPanel `:171-172`、AIRouterCapabilityRoutes `:295-308`）；**无脏标记 / 离开拦截**；toast 仅 2 处（`AIProviderManagement.vue:20`、`AIRouterCapabilityRoutes.vue:35`）；确认不用 useConfirm：`SettingsSectionMarginNotes.vue:168` 自绘 `AppDialog size="sm"`。骨架屏前缀 `fsq-skeleton`（FeedSourceQualityBlock）、`obs-skeleton`（DegradationPanel）。**缺测试**：SettingsTabsNav、Preferences、Proxy、Rsshub、Schedulers、Queues、FirecrawlConfigPanel、BochaConfigPanel、SchedulerStatusPanel。
**公用组件全貌**：`features/**/components` 没有任何组件被 ≥3 个 feature 引用；`components/layout/` 只有 3 个 CSS（AppHeader.css 147 / AppSidebar.css 254 / ArticleListPanel.css 324）；`components/common/` 仅 AppTooltip / NavLoadingOverlay / NotifyContainer。AppButton 60 文件 271 次、AppInput 27/110、AppToggle 15/46、AppDialog 32/94（39 处调用：sm 7 / md 8 / lg 4 / xl 2 / 未传 18，其中 12 处自由 `width=`、3 处数值 `width="16"`）、AppDrawer 1/8（z 60/61 手写）、AppSidebarDrawer 2/8、AppTooltip 2/9（floating-ui）、AppPageShell 9/30、AppSectionHeader 7/20、ThemeToggle 4/9。分页 **6 套**互不复用（`TagQueuePanel.vue:20,291-311` 与 `ai/components/EmbeddingQueuePanel.vue:18,253-270` 代码逐字重复；`discovery/.../CandidateLibrary.vue:346-372`；`AuxiliaryLabelPool.vue:218-309`；`AuxiliaryLabelPicker.vue:163-176`；`LegacyResearchHistory.vue:377-387`）。骨架屏前缀 **25 个**各写各的（slp13 / rnb11 / rail11 / obs7 / lch7 / otr6 / oev6 / ev6 / mn6 / fsq4 / alp4 / bsp4 / kev4 / omx4 / mx4 / bns3 / drt2 / …）。`<Teleport to="body">` 21 处 / 21 文件。`title=` 静态 160 / 绑定 181（合计 341，非测试 vue）。`useConfirm()` 调用点 6 处全在 tags/ai；`AppConfirmDialog` 唯一渲染在 `app.vue:121`。

**引用**：front/app/features/shell/components/FeedLayoutShell.vue、front/app/features/shell/components/ArticleListPanelView.vue、front/app/features/settings/components/SettingsWorkspace.vue、front/app/features/settings/components/FeedDetailEditor.vue、docs/reference/standard/frontend/layout.md:238

<!-- pinned 2026-12-02T14:11:47Z -->

## 阅读页/设置页数据溯源清单（API 契约地基）
<!-- goal: none -->

阅读页（三栏）与设置页的用户可见数据全部由 ~20 个 api 模块函数供给，组件层零直连 fetch，链式为 组件 → composable/store → api/<mod>.ts。关键集成点：
1) 常驻状态（调度器 / 标签队列计数 / embedding 队列计数 / 未读数 / analysis_paused / ai_healthy）统一走 `GET /poll`（api/poll.ts:34，usePollBundle 单例分发到 useState 键 poll:schedulers / tag-queue-progress:status / embedding-queue-progress:* / notifications:unread-count）。TagQueueProgressChip、AppHeaderView、NotificationBell 的角标都来自 /poll，不是各自端点。
2) 文章列表 = features/articles/composables/useArticlePagination → useArticlesApi().getArticles → `GET /articles`（api/articles.ts:15）；详情 `GET /articles/:id`（articles.ts:28，api 层收口 ai_detection_* → camelCase）；stats `GET /articles/stats`（articles.ts:57，供全局未读 / 收藏徽标）。
3) 文章内动作：PUT /articles/:id（articles.ts:45）、POST /articles/:id/tags（:49）、POST /articles/:id/ai-detection/recheck（:41）、POST /articles/bulk-update（:53）、POST /firecrawl/article/:id（firecrawl.ts:27）、POST /topic-tags/:id/watch|unwatch（watchedTags.ts:40,43）、POST /reading-behavior/track-batch（reading_behavior.ts:10）。
4) 订阅源/分类：GET /feeds（feeds.ts:14，含 unread_count/icon/tagging_enabled/ai_detection_enabled/firecrawl_enabled/article_summary_enabled/max_articles/refresh_interval/max_completion_retries）、PUT /feeds/:id（:26）、POST /feeds/:id/refresh（:34）、POST /feeds/refresh-all（:38）、GET /feeds/board-hit-stats?window=（:46）、GET /categories（categories.ts:28）。stores/api.ts 是唯一映射层（snake_case → camelCase，feeds.ts id 字符串化）。
5) 设置页 section → api：AI 供应商/模型/路由/健康/降级 = api/aiAdmin.ts（GET /ai/settings:31, POST:41, GET /ai/vendors:47, /ai/models:84, /ai/routes:94, PUT /ai/routes/:cap:98, GET /ai/observability/degradations:105, GET /ai/health:111, POST /ai/health/reprobe:115, PUT /ai/health/auto-start-models:119）；数据源 GET /datasources:59 + POST /datasources/:code/probe:63 + /settings/comtrade:67/71 + /settings/fred:75/79；网络 GET|POST /settings/proxy:15/19、/settings/rsshub:20/24、/firecrawl/status|settings:31/35、/settings/bocha:22/26、/settings/web-search:90 + /settings/web-search/health:97；队列 GET /tag-queue/status|tasks（createQueueApi.ts:32/37）、POST /tag-queue/retry:41、POST /tag-queue/retag-today（api/tagQueue.ts:54）、GET /embedding/queue/status|tasks（createQueueApi.ts:32/37）；偏好画像 GET /preference-profile（preferenceProfile.ts:34）+ POST /preference-profile/recompute:41；边注 GET /annotations（marginNotes.ts:188）+ DELETE /annotations/:id:180 + GET /semantic-boards（semanticBoards.ts:513）；通知 GET /notifications（notifications.ts:48）、POST /:id/read:67、/read-all:71、DELETE /notifications:75。
6) 抽屉：AppSidebarDrawer props = open（components/ui/AppSidebarDrawer.vue:11）+ side（:14，默认 left），emit close（:20），宽度契约 min(80vw,320px)（:25）；FeedLayoutShell.vue:667 只传 :open / @close。设置页不复用该组件，自绘 `settings-sidebar-drawer` 于 features/settings/components/SettingsSidebar.vue:64-91（Teleport → overlay 67 → aside 73 → 复用 settings-sidebar__nav / groups），props = sections/activeSection/mobileOpen（:11-15），emit select/close（:17-20）。
7) 四个旧对话框（AddFeedDialog/EditCategoryDialog/AddCategoryDialog/ImportOpmlDialog）均未传 AppDialog 的 width/size，落 AppDialog 默认 width='480px'（components/ui/AppDialog.vue:25；size 优先注入 --dialog-w，width 为 @deprecated 兼容，:40-44）。

**引用**：front/app/api/poll.ts:34、front/app/api/articles.ts:15、front/app/api/articles.ts:28、front/app/api/feeds.ts:14、front/app/api/feeds.ts:46、front/app/api/aiAdmin.ts:31、front/app/api/tagQueue.ts:54、front/app/api/createQueueApi.ts:32、front/app/composables/usePollBundle.ts:146、front/app/features/articles/composables/useArticlePagination.ts:62、front/app/components/ui/AppSidebarDrawer.vue:11、front/app/features/settings/components/SettingsSidebar.vue:73、front/app/components/ui/AppDialog.vue:40、front/app/stores/api.ts:121

<!-- pinned 2026-12-02T14:16:05Z -->

## 试点页数据来源 API 清单 + 弹窗/抽屉现状（四弹窗未传 size）
<!-- goal: none -->

【试点页数据来源（写 Data Provenance / 验收用；路径按 front/app/api/** 写法，不带 /api 前缀）】
三栏阅读页：文章列表 `GET /articles`（`api/articles.ts:15`，日期参数 `start_date`/`end_date`，列表不带正文类字段）、详情 `GET /articles/:id`（`:28`）、更新 `PUT /articles/:id`（`:45`，收藏/已读/手动总结）、重打标 `POST /articles/:id/tags`（`:49`）、AI 判定重查 `POST /articles/:id/ai-detection/recheck`（`:41`）、手动抓正文 `POST /firecrawl/article/:id`（`api/firecrawl.ts:27`）、未读统计 `GET /articles/stats`（`:57`）、全部已读 `PUT /articles/bulk-update`（`:53`）、分类 `GET /categories`（`api/categories.ts:28`）、订阅源 `GET /feeds`（`api/feeds.ts:14`）、刷新 `POST /feeds/:id/refresh` / `POST /feeds/refresh-all`（`:34/:38`）、关注标签 `GET /topic-tags/watched`（`api/watchedTags.ts:26`）、`POST /topic-tags/:id/watch|unwatch`（`:40/:43`）、暂停分析 `POST /analysis/pause`（`api/scheduler.ts:41`）、轮询 `GET /poll`（`api/poll.ts:34`：tag_queue / notifications.unread / analysis_paused / ai_healthy / schedulers[]）、通知 `GET /notifications`（`api/notifications.ts:48`）、`POST /notifications/:id/read` / `POST /notifications/read-all` / `DELETE /notifications`（`:67/:71/:75`）、阅读行为 `POST /reading-behavior/track-batch`（`api/reading_behavior.ts:10`）。`ArticleListPanelView` / `ArticleCardView` / `ArticleContentToolbar` / `ArticleStatusMenu` / `RowStatusPopover` / `FeedActionMenu` 自身不调 API（props + emit 到 `useArticleContentView` / 父级）。收藏数徽标 = 前端派生 `articlesStore.favoriteCount`。
全局设置页：订阅源 `GET /feeds` · `PUT /feeds/:id`（`api/feeds.ts:14/:26`）、`DELETE /feeds/:id`（`:30`）、分类 `POST /categories`（`api/categories.ts:39`）、OPML `GET /export-opml`（`api/opml.ts:12`）、质量块 `GET /feeds/board-hit-stats?window=`（`api/feeds.ts:46`）；兴趣画像 `GET /preference-profile` / `POST /preference-profile/recompute`（`api/preferenceProfile.ts:34/:41`）；页边注 `GET /annotations` / `DELETE /annotations/:id`（`api/marginNotes.ts:188/:180`）+ 版块 `GET /semantic-boards`（`api/semanticBoards.ts:513`）；数据源 `GET /datasources` / `POST /datasources/:code/probe` / `GET·POST /settings/comtrade|fred`（`api/datasources.ts:59-79`）；Firecrawl `GET /firecrawl/status` / `POST /firecrawl/settings`（`api/firecrawl.ts:31/:35`）；博查 `GET·POST /settings/bocha`（`api/bocha.ts:22/:26`）；网页搜索 `GET /settings/web-search` + `/health`（`api/webSearch.ts:90/:97`）；RSSHub `GET·POST /settings/rsshub`（`api/rsshub.ts:20/:24`）；代理 `GET·POST /settings/proxy`（`api/proxy.ts:15/:19`）；AI 健康 `GET /ai/health` / `POST /ai/health/reprobe` / `PUT /ai/health/auto-start-models`（`api/aiAdmin.ts:111/:115/:119`）；降级 `GET /ai/observability/degradations?window=24h|7d`（`:105`）；定时 `GET·POST /ai/settings`（`:31/:41`）、`POST /schedulers/:name/trigger`（`api/scheduler.ts:30`）、`PUT /schedulers/:name/schedule-time`（`:34`）；队列 `GET /tag-queue/status|tasks`（`createQueueApi.ts:32/:37`）、`POST /tag-queue/retry`（`:41`）、`POST /tag-queue/retag-today`（`tagQueue.ts:54`）、向量队列同前缀 `embedding/queue/...`；AI 供应商 / 模型 / 路由 `GET /ai/vendors|models|routes`（`api/aiAdmin.ts:47/:51/:55`）、`PUT /ai/routes/:capability`（`:98`）。
弹窗与抽屉：`FeedLayoutShell.vue:667-688` 用 `<AppSidebarDrawer :open @close>`（props 定义 `components/ui/AppSidebarDrawer.vue:11/:14`，宽 `min(80vw,320px)` `:25`）；设置页自绘抽屉在 `SettingsSidebar.vue:64-74`（`<Teleport to="body">` → `.settings-sidebar-overlay` + `aside.settings-sidebar-drawer`，样式 `:168`），宿主 `SettingsWorkspace.vue:142-147`。**四个弹窗都未传 `width`/`size`**（`AddFeedDialog.vue:73`、`EditCategoryDialog.vue:71`、`AddCategoryDialog.vue:66`、`ImportOpmlDialog.vue:71`），落 `AppDialog` 默认 `width: '480px'`（`AppDialog.vue:25`；`width` 为 @deprecated，size 优先注入 `--dialog-w` `:40-44`）——此前摸底说的「`width="16"`」是误读。

**引用**：front/app/api/articles.ts:15、front/app/api/notifications.ts:48、front/app/api/poll.ts:34、front/app/api/aiAdmin.ts、front/app/features/shell/components/FeedLayoutShell.vue:667、front/app/features/settings/components/SettingsSidebar.vue:64

<!-- pinned 2026-12-02T14:19:56Z -->

## Nuxt UI 浮层 z-index 与触发器 attrs 落点
<!-- goal: none -->

Nuxt UI 的 UPopover/UDropdownMenu 通过 content prop 把属性传给 reka Content。reka PopperContent 会读取内层 content 的计算后 z-index 并写到自身 data-reka-popper-content-wrapper 外层，因此外壳应传 :content="{ style: { zIndex: contentZ } }"，只给内容层写 style 不会漏掉 wrapper。UTooltip 同样支持 content.style。UPopover/UDropdownMenu 的 attrs 不会自动落到 Trigger，外壳需 clone 默认槽首个 VNode 合并 $attrs；UTooltip 自己已 v-bind=$attrs 到 Trigger。

**引用**：front/node_modules/@nuxt/ui/dist/runtime/components/Popover.vue:Component.Content、front/node_modules/@nuxt/ui/dist/runtime/components/DropdownMenuContent.vue:DropdownMenu.Content、front/node_modules/.pnpm/reka-ui@2.6.1*/node_modules/reka-ui/dist/Popper/PopperContent.js:contentZIndex

<!-- pinned 2026-12-02T16:28:48Z -->

## 试点一外壳 API 与层级落点
<!-- goal: none -->

useConfirm().confirm(options) 返回 Promise<boolean>，true 才继续；danger 控制确认按钮语气。AppPopover/AppDropdownMenu 未传 hostZ 时自动用 Z_INDEX.popover，传 hostZ 时用 nestedOverlayZ(hostZ)。AppSidebarDrawer 当前手写 1000/1001，需改为遮罩 Z_INDEX.dialog、面板 nestedOverlayZ(Z_INDEX.dialog)。

**引用**：front/app/composables/useConfirm.ts:confirm、front/app/components/ui/AppPopover.vue:contentZ、front/app/components/ui/layout-contract.ts:Z_INDEX

<!-- pinned 2026-12-03T00:06:11Z -->

## 试点二保存反馈与测试兼容的文件边界 blocker
<!-- goal: none -->

试点二 4.1 的即时保存失败反馈与回滚不能只在 FeedDetailEditor.vue 完成：该组件 emit update-feed，实际 async 更新在 front/app/composables/useGlobalSettings.ts:updateFeedSetting；成功设置 success='设置已更新' 并 2 秒清除，失败只设置 error，不发 toast。父组件 front/app/features/settings/components/SettingsSectionFeeds.vue 渲染 error/success。字段本身由 props.feed 受控，后端失败且父级不更新 props 时视觉值自然保持旧值。要严格落实 S-2（失败 useNotify().error、成功不提示）需改 useGlobalSettings 与 SettingsSectionFeeds，超出本子线程四文件硬边界。另四个现有测试直接查原生 select / .feed-master__seg-btn / 自绘 mg-confirm-*，且 mount 未注册 Nuxt UButton/USelect/UTooltip 自动导入；与迁移后外壳不兼容，测试文件同样不在允许修改边界。

<!-- pinned 2026-12-03T00:12:22Z -->
