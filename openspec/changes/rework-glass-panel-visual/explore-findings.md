
## 面板现状落点与旧视觉合同
<!-- goal: none -->

四界面样式落点（只读盘点，2026-12-10）：
- 坞壳 `front/app/features/home/components/HomeForegroundDock.vue:207-219`（absolute inset auto 0 0、高 var(--home-dock-height,200px)、border-block-start 1px border-strong、background --color-bg-base、无圆角无阴影；:210-212 作用域内 --ui-primary 重绑墨色；:295 font-family var(--font-sans, ui-sans-serif...)）；坞高来自 `HomeMap.vue:348`（窄屏 0 / 折叠 52 / 展开 200），折叠偏好存 localStorage（HomeForegroundDock.vue:42-58）。
- 建筑 HUD `HomeStationPanel.vue` 样式段：252px（preview）/360px（full），1px border-strong + radius 10px + shadow-strong + 12px 字号，body `gap:8px; padding:10px 12px`，行 `padding-block:2px`，块间只有 border-top；十几组 dl 键值行连排。样式段开头注释记录「外层只负责定位与裁切，滚动和焦点交给内层，否则 Chromium 会把浅蓝条重绘到 WebGL 画布上」。
- 队列抽屉：宿主 `HomeMap.vue:386-392`（AppDrawer width="420px"，标题「③ 打标车间 · 打标队列」），内容 `front/app/features/settings/components/TagQueuePanel.vue`（表格 `table w-full text-sm`、th/td `py-2 px-3`、行分隔只有 border-bottom、每列 max-w-[100px]/[120px]/[200px] + truncate，7 列）与 `EmbeddingQueuePanel.vue`。
- 阅读层三栏唯一实现 `front/app/features/shell/components/FeedLayoutShell.vue`，挂在首页阅读层（`HomeReadingLayer.vue:37-44`）；三栏同底色 + 0.5rem 外距 + 12px 圆角 + hairline，靠间隙与圆角分离，不靠阴影。
- 旧合同：`openspec/changes/archive/2026-12-10-rework-home-dock-visual-first/ui-design.md`（major/approved，「现代杂志 + 活的仪表」，其「明确不做」明写「不出现玻璃拟态」）；阅读区旧合同 `archive/2026-09-17-redesign-reading-pane/ui-design.md`（标题/导语衬线）。两者表面部分在本次 change 作废，IA/字号阶梯/四格主视觉/动效纪律继续有效。
- 主题：`front/app/assets/css/main.css` Layer 2，editorial 与 dark 两套（data-theme），面板全走 token、零十六进制字面量；现有 `.paper-card` / `.paper-card-strong` / `.article-preview` 四个界面都没用。

**引用**：front/app/features/home/components/HomeForegroundDock.vue:207、front/app/features/home/components/HomeStationPanel.vue、front/app/features/settings/components/TagQueuePanel.vue:249、front/app/features/shell/components/FeedLayoutShell.vue、front/app/assets/css/main.css:167

<!-- pinned 2026-12-10T06:00:17Z -->

## 字体栈现状：只自托管宋体，无衬线靠系统兜底
<!-- goal: none -->

全站只自托管 `@fontsource/noto-serif-sc`（`front/package.json:41`，`main.css:33-37` 按 unicode-range 分片 300–700）；`main.css:119` 只定义 `--font-serif: "Noto Serif SC", Georgia, serif`，**没有 `--font-sans` / `--font-display` / `--font-body` 定义**（`main.css:836-858` 的 .text-display/.text-body 引用未定义变量，落 Tailwind 默认栈）。
- 面板的「无衬线」全靠系统兜底：只有 `HomeForegroundDock.vue:295` 显式写 `var(--font-sans, ui-sans-serif, system-ui, sans-serif)`，建筑 HUD / 队列抽屉 / 阅读层都不写、纯继承。
- 用户从 Windows 访问，系统 CJK 栈不可控 → 落到宋体，这是「黑宋体居多」的直接来源。树莓派本机 `fc-list :lang=zh` 只有 Droid Sans Fallback。
- 阅读区衬线来自 `front/app/components/article/ArticleContent.css:85`（--font-serif-display）与 `:150`（.article-title-full 标题）、`:172`（.lede 导语）、`:469/:477`；本次只把标题与导语改无衬线，正文保留衬线。
- 结论：本次需新增 `@fontsource/noto-sans-sc`（400/500/600/700）并定义 `--font-sans`，面板一律显式引用，不再靠继承。

**引用**：front/app/assets/css/main.css:119、front/app/features/home/components/HomeForegroundDock.vue:295、front/app/components/article/ArticleContent.css:85、front/package.json:41

<!-- pinned 2026-12-10T06:00:17Z -->

## 本 change 的 delta spec 口径与 token 落点
<!-- goal: G1 -->

实现/归档阶段必须遵守的修正口径（2026-12-10 主线程定）：

1. **阅读正文列宽不动**。`.reading-col` 现状 `max-width: 840px`（`front/app/components/article/ArticleContent.css:100`），`openspec/specs/reading-article-pane` 口径也是 840px（2026-09-17 archived change 有意从 760 上调）。`docs/reference/standard/frontend/layout.md` 的 `reader` 档 760px 是**页面壳档位**，不是文章正文列。本 change 是视觉 change，**不改列宽**、**不新加 880px 之类 max-width 约束**。原型里 `.pane` 880px / `.pane__col` 760px 只是示意值。

2. **`--panel-paper` 由主线程加进 main.css**（editorial `#f8f9fb` / dark `#0e161d`），批次 C 直接用，不要自己改 main.css。同理 `--color-warning-text`（`#805013` / `#f0b66a`）与 `--color-error-text`（`#a32130` / `#ff9aa3`）**原本已存在**，批次 B 不要新增。

3. **openspec delta 校验规则**（`@fission-ai/openspec` `dist/core/specs-apply.js`）：`MODIFIED` 段的 `### Requirement:` 头**必须与 `openspec/specs/<cap>/spec.md` 里的现有头逐字一致**，否则 archive 报 `MODIFIED failed ... not found`；且 MODIFIED 块**必须保留原 spec 该 requirement 的全部 `#### Scenario:`**（`diffScenarioNames` 会报 missing）。`RENAMED` 时 MODIFIED 必须引用**新头**。所以本 change 的四个 delta 里，home-pipeline-map / reading-list-panel / reading-article-pane / theme-system 全部走 MODIFIED+ADDED 混合，标题已按现有 spec 逐字对齐。

4. **delta spec 最终版**：
- `specs/home-pipeline-map/spec.md` — MODIFIED「前景坞：现代视觉语言与动效」「点站完整卡 = 数字 + 一句话状态 + 动作」「三栏阅读层：左栏信息架构与工具栏（保留三项跳转）」+ ADDED「坞内队列抽屉用卡片行替代表格」「面板空态降级不填 0」
- `specs/reading-list-panel/spec.md` — MODIFIED「文章列表采用行式布局与统一 surface」+ ADDED「列表与左栏的空态错误态按区给原因」
- `specs/reading-article-pane/spec.md` — MODIFIED「主体背景为暖米色微渐变、无纹理」「文章主体采用 reader 阅读列版式」
- `specs/theme-system/spec.md` — MODIFIED「Semantic surfaces」+ ADDED「面板内冷灰与徽章文字 token」「无衬线中文字体自托管」

5. **scenario-trace 归档门禁**：37 个 Scenario 必须在 tasks.md `## 8. 验证` 节用 `| Scenario | 测试文件 |` 表逐条映射，测试文件须真实存在（或单元格以「人工」开头留痕）。

<!-- pinned 2026-12-10T09:26:55Z -->

## Vue Transition 退场的三条实测事实（HUD/抽屉退场实现依据）
<!-- goal: G3 -->

Vue 3.5.26（@vue/runtime-dom）实现退场时踩实的三点，后续改 HUD / 抽屉动效直接用：

1. `<Transition :css="false">` 时 runtime-dom 直接返回裸 hooks（`resolveTransitionProps` 里 `if (rawProps.css === false) return baseProps`），BaseTransition 的 `leave()` 在没有用户 onLeave 时同步 `done()`——卸载、`after-leave`、滚动锁释放都在同一个更新周期内完成。所以「未开启动效」与「系统减少动效」两条路径都是即时的，不需要定时器兜底。
2. Vue 探结束只看**过渡根节点自己**的 computed `animationDuration`（`getTransitionInfo(el)`），不看后代。首页玻璃抽屉把淡出拆到遮罩/玻璃面/各内容层（祖先 opacity<1 会让 backdrop-filter 只模糊到抽屉内部遮罩，先发灰再淡出），根节点 `animation: none` 探不到结束，所以 AppDrawer 用 `:duration="MOTION_MS"`（=200，与 --duration-base 同值）显式收尾；改 --duration-base 时要同步改这个常量。
3. 测试里 VTU 默认桩掉 `<Transition>`：`before-leave` / `after-leave` 都不会触发，依赖 `closed` 事件收尾的用例必须 `stubs.transition: false` 再 `vi.waitFor` 等卸载（happy-dom 的 rAF 是 setImmediate，真实动画探不到 CSS 时 2 帧后 resolve）。

落点：`front/app/components/ui/AppDrawer.vue`（animated / closed / :duration / inert）、`front/app/features/home/components/HomeMap.vue`（`finishQueueClose`、玻璃抽屉分层淡出 CSS、`home-station` Transition）、`front/app/components/ui/AppGlassSurface.vue`（`.home-station-leave-active` 的 `glass-panel-out`）。

**引用**：front/app/components/ui/AppDrawer.vue:Transition、front/app/features/home/components/HomeMap.vue:finishQueueClose、front/app/components/ui/AppGlassSurface.vue:glass-panel-out

<!-- pinned 2026-12-10T10:59:04Z -->

## 前景坞 56px 折叠竖条：渲染、状态与可复用 tooltip
<!-- goal: G3 -->

首页前景坞最左窄竖条 = `HomeForegroundDock.vue` 的 `.dock-controls`（:137-147），是 `.dock-track` grid 的第一列：`grid-template-columns: 56px repeat(4, minmax(0,1fr))`（:240-244，min-width 1016px），不是绝对定位；列内含折叠 AppButton（:138-143，图标 `mdi:chevron-down` 展开态 / `mdi:chevron-up` 折叠态，已有 aria-expanded / aria-controls / aria-label「展开|折叠前景坞」，无 tooltip / title）与失败重试按钮（:144-146）。四格容器 `.dock-stages` 是 `repeat(4, minmax(0,1fr))`（:262-270），每格 `.dock-stage` flex column + 16px padding + border-inline-end（:272-282）。折叠态（坞高 52px）竖条仍在，`.is-collapsed .dock-track{min-width:0}`、`.is-collapsed .dock-controls{flex-wrap:nowrap;align-content:center;padding-block-start:0}`（:256-258），唯一区别是 grid 列宽仍是 56px。窄屏 <768px（useIsNarrowViewport）整个坞不渲染（HomeMap.vue:445 v-if="!narrow"，:363 高度 0px）。折叠状态：`defineModel<boolean>('collapsed')`（:38）+ 本地 `requestedCollapsed`，localStorage key `syntopica-home-dock`，值 `collapsed|expanded`，onMounted :43-47 读取、`toggle()` :51-58 写入；父组件 HomeMap.vue:58 `dockCollapsed = ref(false)`，:445 `v-model:collapsed`，:363 映射 52/200px。注意初始 ref 为 false，onMounted 才纠正 → 首帧可能先展开再折叠。tooltip 复用：AppTooltip 已 import（:5），坞内既有用例 :153-155（折叠摘要阶段名）与 :180-190（阶段动作按钮），参数 `:delay="400" multiline`，组件在 `front/app/components/common/AppTooltip.vue`（UTooltip 包装，props: content/placement/delay/multiline/tone，tone='surface' 给纸色浮层）。
控制条：`HomeControlBar.vue` `<header class="home-control-bar">`（:80），挂在 HomeMap.vue:381-390，容器 `.home-control{position:absolute;inset:16px 48px auto;max-width:980px}`（HomeMap.vue:470），常驻不随滚动；背景 `--bar-surface: var(--color-bg-elevated)`（HomeControlBar.vue:179-180），editorial = `--raw-stone-100 #f5f0e6`（main.css:61,191），dark = `rgba(17,27,38,.98)`（main.css:327）；1px `--color-border-medium`、radius 16px、shadow-strong、font-size 13px（:194-201）；**未声明 font-family**，继承 Tailwind 默认系统栈（`--font-sans: "Noto Sans SC"...` 只在 main.css:142 body 上作变量、坞壳 :235 才显式引用），时钟用 ui-monospace（:273）。

**引用**：front/app/features/home/components/HomeForegroundDock.vue:dock-controls、front/app/features/home/components/HomeForegroundDock.vue:toggle、front/app/features/home/components/HomeMap.vue:dockCollapsed、front/app/components/common/AppTooltip.vue:Props、front/app/features/home/components/HomeControlBar.vue:home-control-bar

<!-- pinned 2026-12-10T15:03:50Z -->

## 阅读层三栏结构：顶条/左栏/列表项/首页控制条落点
<!-- goal: none -->

阅读层唯一实例是首页 overlay：`front/app/pages/index.vue:99` → `HomeReadingLayer.vue`（absolute，inset 从 --home-control-height 起，透明底）→ `FeedLayoutShell.vue` 以 `embedded` 挂载；无独立阅读路由，FeedLayoutShell 的 `!embedded` 分支（LayoutAppHeader）当前无页面使用。

A. 顶部工具条（embedded）= `FeedLayoutShell.vue:701-721` 的 `.embedded-list-tools`（背景 `var(--panel-paper)`，padding .25rem .5rem，border-bottom 1px border-subtle，字体 `var(--font-sans)`，见 :925-928）：
- 左端：宽屏「折叠文件夹/展开文件夹」纯文字按钮（:707-711，toggleSidebar→sidebarCollapsed；折叠后侧栏 48px），窄屏换 mdi:menu 图标开 AppSidebarDrawer（:703-706）
- 左二：「全部已读」（:713-717，handleMarkAllRead；markAllReadBlock 命中版块/收藏/关注标签/日期时 aria-disabled + 原因）
- 右端 spacer + `#embedded-actions` slot（:719-720）；首页注入 ThemeToggle + 「返回地图」（`HomeReadingLayer.vue:39-42`，emit close）
- 窄屏阅读态另有「返回列表」条（`FeedLayoutShell.vue:798-807`，mdi:arrow-left，exitReadingMode）
- 非 embedded 顶栏 = `AppHeaderView.vue`（AppHeader.css：background var(--color-bg-elevated)=editorial #f5f0e6，宽屏无固定高度 padding .625rem 1rem，窄屏 56px）：左侧 menu 切侧栏+logo；右侧分析暂停/AI健康/刷新/全部标为已读/TagQueueProgressChip/NotificationBell/设置/主题；窄屏收进 mdi:dots-horizontal 溢出菜单（:253-275）。**无「切换话题」控件**——代码中不存在该文案，最接近的是叙事工坊(/tags)跳转、「全部/收藏」分段、「返回文件夹」。

B. 左栏 `AppSidebarView.vue`（AppGlassSurface aside，默认宽 256，embedded 折叠 48）渲染顺序：
1) embedded 顶（:220-236）：AppSegmentedControl「全部/收藏」（:221-225，readingFilters :75，→ update:favoritesOnly）+「返回文件夹」（:226-232，activeFolder 或 watched-tags 时出现）+ 文件夹名/N 个源（:233-236）
2) 叙事工坊 mdi:tag-multiple → /tags（:254-257，embedded 也保留）
3) 发现订阅源 mdi:compass-outline → /discovery（:259-262）
4) 文章搜索 mdi:magnify → /search（:265-268）
5) divider（:270）
6) h2「文件夹」（embedded only，:272）+ 未分类 mdi:folder-off（embedded only，:273-280）
7) 「关注标签」区（:281-317，两者都渲染）：mdi:heart-outline 小标题 +「全部关注」mdi:heart-multiple + 每个 tag（isAbstract 用 mdi:tag-multiple/--color-info，否则 mdi:tag）；空态文案+非 embedded「前往关注」
8) divider（:318）
9) h2「版块」（embedded only，:320-345）boards 来自 useSemanticBoardsApi().getBoardsNormalized（FeedLayoutShell.loadBoards），项含 label + tagCount
10) h2「分类」（:348-438）：feedsStore.categories，category-item（icon/name/feedCount + 编辑 mdi:pencil / 删除 mdi:delete），展开后 feeds-list（FeedIcon + 未读 badge + FeedActionMenu）；非 embedded 另有「全部文章」mdi:inbox（:238-242）与「收藏夹」mdi:star（:244-248）两项
11) 折叠态 collapsed-view 只列分类图标（:439-448）
收藏在 embedded 是分段控件的一项（不是左栏条目）；非 embedded 才是独立「收藏夹」条目。

C. 列表 `ArticleListPanelView.vue`：面板头 `.panel-header`（:233-335）= 标题 panelTitle + 总数 + 日期 filter-chip（:237-243）+ 刷新 mdi:refresh（embedded only，:245-251）+ 订阅源状态 AppPopover mdi:information-slab-circle（:253-282）+ 日期筛选 AppPopover mdi:calendar-filter（:284-334，快捷 1/3/7/30 天 + AppDatePicker）。**面板头无「全部已读」**，只有顶部条有。行 = ArticleCardView.vue：整行 click 进阅读；右上常驻星标 mdi:star/mdi:star-outline（:255-263，absolute top 8 right 8，ArticleCard.css:158）；embedded 多一个 mdi:dots-horizontal 「文章操作」→「重新打标」（:265-275，absolute right .5rem、hover 才显形 :287-292）；行内状态图标 AppPopover→RowStatusPopover（:216-251）。列表项固定高 100 + gap 8 虚拟滚动（:48-53）。

D. 首页控制条 = `HomeControlBar.vue`，挂在 `HomeMap.vue:380-392` 的 `.home-control`（absolute inset 16px 48px auto，max-width 980px，zIndex header；HomeMap.vue:470）。背景 `--bar-surface: var(--color-bg-elevated)` → editorial `--raw-stone-100: #f5f0e6`（main.css:61/191），dark 为 rgba(17,27,38,.98)；border 1px --color-border-medium、radius 16、shadow-strong、font-size 13px、无 font-family 声明（继承 body/Tailwind 栈）。常驻不可折叠：宽屏 `v-if="!narrow"` 分支永远渲染，窄屏整体换成 `.home-narrow` 网格；阅读层/DailyReport 层靠 `--home-control-height`（index.vue:92 实测）从条下方开始。条内控件：身份「Syntopica · 脉络地图」、状态（全线正常/读取失败/N 处卡住/N 处留意 + 动作按钮）、播放 mdi:play/pause、演示加速、现在、AppRangeInput 时间轴、mono 时钟、新手指引 mdi:information-outline、设置 mdi:cog、NotificationBell、分析 mdi:pause/play、文章 mdi:book-open-outline（open-reading）、叙事工坊 mdi:monitor-dashboard（/tags）。

**引用**：front/app/features/shell/components/FeedLayoutShell.vue:701、front/app/features/home/components/HomeReadingLayer.vue:39、front/app/features/shell/components/AppSidebarView.vue:220、front/app/features/shell/components/ArticleListPanelView.vue:233、front/app/features/articles/components/ArticleCardView.vue:216、front/app/features/home/components/HomeControlBar.vue:1、front/app/components/layout/AppHeader.css:1

<!-- pinned 2026-12-10T15:06:28Z -->

## 阅读层压坞触发 Chromium 画布漏画（米色条）的实测根因与修法
<!-- goal: G1 -->

实测（2026-12-11，agent-browser 无头 Chromium，生产静态产物 :5100 + dev server 复验）：

现象：首页阅读层打开后，视口顶部 x∈[648..W−19]（1440 下 648–1421，1920 下 648–1901）、y∈[0..正文面板顶边 123] 一块是米色 `#faf7f2`（dark 下 `#080c12`），控制条盖在其上。`document.elementFromPoint(1000,5)` 返回的是 WebGL canvas，全文档没有任何 bg-base 元素盖在那里 —— 露出的是 `html/body/.home-map-shell` 的页面底色，即**地图画布在这一块没被合成**，不是 DOM 元素、也不是控制条露缝。

稳定复现：用深链 `/?article=<id>` 打开（阅读层在首屏挂载）必现；点坞「读文章」后打开不复现（8 种流程都没复现）。实现期 4 张 impl-reading 截图都是这个状态。

根因（逐项 CSS 开关定位）：
- 阅读层 `height: calc(100dvh - 控制条高)` 盖到视口底，而不透明正文面板 `.content-panel`（圆角 16px）因此伸到 y=888，越过地图画布底边（画布只到坞顶 y=700）。面板底边 ≤701 不出洞、≥712 出洞；把面板各层背景改透明、或把阅读层高度收到坞顶（面板底 688）就不出洞；隐藏坞、去掉所有 backdrop-filter、`.main-content` overflow、工具条背景都无关。
- 结论：不透明圆角面板伸出 WebGL 画布底边后，Chromium 的遮挡计算把画布上方一块（面板左 +36px 到面板右 −7px、从视口顶到面板顶）当成「已被遮挡」不画。露出的就是页面底色。

修法：`HomeReadingLayer.vue` 改 `top: var(--home-control-height); right/bottom/left: 0`，底边锚在定位父级 `.home-map`（高度本就是 `100% − var(--home-dock-height)`）的底边 = 坞顶。坞展开 200px 时阅读层 [70..700]、折叠 52px 时 [70..848]，随变量自动走；面板底边恒在画布底边上方 12px，洞消失。同时解决了「玻璃压坞变近白 + y=700 接缝」。坞按钮 `elementFromPoint` 全部命中自身（可交互）；左栏 / 列表 / 正文三个内滚容器都能滚到底；页面级不滚。

遗留观察：`HomeDailyReportLayer.vue` 是同样的 `inset … auto + height: calc(100dvh − 控制条高)` 且不透明铺 bg-base，也会伸出画布底边并盖住坞；因不透明所以即使有洞也看不见，本次未动。

注意：阅读层不再盖坞后，坞上的按钮在阅读层打开时可以直接点（包括「读文章」会以空目标重开阅读层，与顶栏「文章」按钮同一路径，属既有行为）。

**引用**：front/app/features/home/components/HomeReadingLayer.vue:.home-reading-layer、front/app/features/home/HomeReadingLayer.test.ts:阅读层顶边让开控制条、front/app/features/home/components/HomeMap.vue:.home-map、front/app/features/home/components/HomeForegroundDock.vue:.foreground-dock、front/app/features/home/components/HomeDailyReportLayer.vue:.home-daily-report-layer

<!-- pinned 2026-12-10T15:33:53Z -->

## Nuxt UI 按钮底色变量与面板内局部重绑机制（R-24 落点）
<!-- goal: G1 -->

**映射链**：`front/app/components/ui/AppButton.vue` 的 `LIB_VARIANT` 把 secondary → `UButton color="neutral" variant="outline"`、ghost → `neutral/ghost`、primary → `primary/solid`。@nuxt/ui 4.3.0 的 button compoundVariants（`front/node_modules/@nuxt/ui/dist/shared/ui.DegC4tw1.mjs` 约 912–924 行）：
- outline = `ring ring-inset ring-accented text-default bg-default hover:bg-elevated active:bg-elevated disabled:bg-default`
- ghost = `text-default hover:bg-elevated active:bg-elevated`
- primary solid = `bg-primary text-inverted`（文字读 `--ui-text-inverted`，**不读 `--ui-bg`**）

全局桥接（`front/app/assets/css/main.css` editorial 块）：`--ui-bg: var(--color-bg-base)` = #faf7f2（暖）、`--ui-bg-elevated: var(--color-bg-elevated)` = #f5f0e6（暖）、`--ui-border-accented: var(--color-border-medium)`。R-24 实测的 `rgb(250,247,242)` 就是 `bg-default` → `--ui-bg`。

**为什么局部重绑可行**：Nuxt UI 走 `@theme default inline`（`front/.nuxt/ui.css:25`），产物工具类直接内联变量——`backend-go/frontend/_nuxt/entry.*.css` 里是 `.bg-default{background-color:var(--ui-bg)}`、`.hover\:bg-elevated:hover{background-color:var(--ui-bg-elevated)}`。所以在按钮元素自身声明 `--ui-bg` / `--ui-bg-elevated` 即可换色：不必和工具类比特异性 / 层叠层，也不动全局 `--color-bg-*`。

**现有落点**（均只挂在次级按钮上）：HUD 动作按钮 `.station-panel__action`（`HomeStationPanel.vue`）；队列面板 `.queue-panel__secondary`（`TagQueuePanel.vue` / `EmbeddingQueuePanel.vue`：两处「重试」、「看全部」直接挂类，分页挂在 `AppPagination` 根 `<nav>` 上往下继承）。取值：`--ui-bg: var(--panel-paper)`（静息 / 禁用）、`--ui-bg-elevated: var(--glass-card)`（hover / 按下）。hover 没选 `--color-panel-sunken` 是因为 dark 下它与 `--panel-paper` 对比仅 1.03，hover 会看不见。

**未重绑、待裁决**：ghost 按钮的 hover / 按下仍读全局 `--ui-bg-elevated`（米黄）——HUD 明细行 `.station-panel__row-button`、队列面板「刷新队列」图标按钮与未选中的筛选 chip。主按钮文字色按 `ui-design.md`「面板内暖色 token 重绑轮」裁决保持不动。

**测试侧**：守卫写在三个组件的 `.test.ts` 里——断言 scoped 样式中声明 `--ui-bg` 的规则只有那一条选择器（防止上移到面板根波及 ghost 与主按钮），并断言 DOM 上类名 / `closest()` 作用域。

**引用**：front/app/components/ui/AppButton.vue:LIB_VARIANT、front/app/assets/css/main.css:editorial --ui-bg、front/app/features/home/components/HomeStationPanel.vue:.station-panel__action、front/app/features/settings/components/TagQueuePanel.vue:.queue-panel__secondary、front/app/features/ai/components/EmbeddingQueuePanel.vue:.queue-panel__secondary

<!-- pinned 2026-12-10T16:02:17Z -->

## happy-dom 20.8.4 样式断言的可靠读法（border 简写会被拆坏）
<!-- goal: none -->

**范式可用**：把 SFC 的 `<style scoped>` 原文喂给 `<style>` 再读 `sheet.cssRules`（既有用例 `front/app/components/ui/AppGlassSurface.test.ts`、`front/app/features/home/HomeReadingLayer.test.ts`）。
- `@supports not (backdrop-filter: blur(1px))` → `CSSSupportsRule`，`conditionText` 原样；`@media (prefers-reduced-transparency: reduce)` → `CSSMediaRule`，`conditionText` = `(prefers-reduced-transparency: reduce)`。
- 选择器列表的 `selectorText` 是 `".a, .b"`（逗号后带空格）；比对前 `.replace(/\s/g, '')` 更稳。
- `:deep(...)` 等规则不会让整张表解析失败。

**`border: 1px solid var(--x)` 会被拆坏**（R-23 用例首次跑红的原因）：
- `getPropertyValue('border')` → `"1px solid"`（丢了颜色）
- `getPropertyValue('border-width')` / `('border-style')` → 返回 `"var(--x)"`（张冠李戴）
- `cssText` 同样被改写成 `border: 1px solid; border-width: var(--x); …`
- **可靠读法只有**：`border-color` → `"var(--x)"`，以及四边长效属性 `border-top-width` → `"1px"`、`border-top-style` → `"solid"`。

**其它**：逻辑属性（如 `border-block-start`）整条丢弃，读值全空；`box-shadow`、`background: var(--token)` 原样保留；`color-mix()` 值被静默丢弃（见 `standard/frontend/testing.md` §常见陷阱）。

**DOM 侧**：`front/test/stubs/nuxt-ui.ts` 的 `UButton` 桩把 `class` 等 attrs 落到根 `<button>`，可直接断言类名与 `closest('.作用域类')`；图标按钮没有文字（如队列面板「刷新队列」），要按 `aria-label` 取，不能按 text 找。`AppSectionHeader` 在 `TagQueuePanel.test.ts` 里未注册，会有 `Failed to resolve component` 警告，属既有噪声。

**引用**：front/app/components/ui/AppGlassSurface.test.ts、front/app/features/home/components/HomeStationPanel.test.ts、front/test/stubs/nuxt-ui.ts:UButton

<!-- pinned 2026-12-10T16:02:17Z -->
