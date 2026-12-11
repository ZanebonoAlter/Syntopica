# Review: rework-glass-panel-visual

> code-review 档，2026-12-10。范围：`git diff -- front/` 中属于本 change 的文件 × `ui-design.md`（approved）/ 四个 delta spec / `design.md` D1–D10 / `tasks.md`。
> 实测手段：只读 `git diff` / `grep` / `openspec validate` / `scenario-trace.sh`，以及两段**内存内**探针（happy-dom + vue/compiler-sfc 直接加载 SFC，mock 接口；不写文件、不碰后端）。`front/app/features/home/scene/**` 的改动属于另一个 change（`2026-12-09-rework-home-scene-flow-semantics` 的后续），未纳入。区外红测试（`scrollbar-style.test.ts` 的 `settings-tabs-nav__track`）按 brief 不报。

## 结论：修完 High 再看

High 四条都是「写了但没生效 / 生效了但违反契约」。H-1 到 H-3 改动量都很小；H-4 需要主线程定一次口径。

---

### R-1 2026-12-10【High】队列抽屉「筛选后为空」仍显示三数卡、筛选 chip 和「重试失败 (N)」读数
- **状态**：已修复（`queueEmpty` 拆成 `listSettled` → `queueEmpty`（真空库）/ `filterEmpty`（筛选后为空）→ `readingsHidden`；筛选空态下三数卡、「重试失败 (N)」、总体进度全部收起，只留「没有符合当前筛选」+「看全部」）
- **位置**：`front/app/features/settings/components/TagQueuePanel.vue:166-186, 248-253`；`front/app/features/ai/components/EmbeddingQueuePanel.vue:181-183, 236-241`
- **问题**：`queueEmpty` 要求 `!statusFilter.value`，所以只要带了筛选，空态分支（`tasks.length === 0`）成立时三数卡、筛选行、「重试失败 (N)」照常渲染，与「没有符合当前筛选」的空因文案同屏。
- **证据**：探针实测两个面板，点「已完成」后输出 `calls: all/completed`、`has empty: true`、`has retry count: true`、`cards: 0/0/1`。
- **违反**：home-pipeline-map「面板空态降级不填 0」：「空态下……队列三数卡、筛选 chip、「重试失败 (N)」……MUST NOT 显示具体读数，MUST NOT 填 0」。
- **建议**：`queueEmpty` 去掉 `!statusFilter.value` 条件（或另拆一个 `listEmpty` 专管「列表为空」），让 `status && !statusError && !queueEmpty` 这类守卫对筛选空态同样生效；「看全部」按钮保留。

### R-2 2026-12-10【High】左栏「版块」计数显示的是标签数，delta spec 写的是文章数
- **状态**：已修复（主线程 2026-12-10 定口径 = 标签数，与已批准原型一致；同步改 `ui-design.md` §Information Architecture + §Data Provenance、`specs/home-pipeline-map/spec.md` 三处「文章数 → 标签数」）
- **位置**：`front/app/features/shell/components/AppSidebarView.vue:363`（`board.tagCount`）；数据源 `getBoardsNormalized` → `tag_count`（`board_crud_handler.go:95`）
- **问题**：`ui-design.md` Interaction Contract 与 Data Provenance 两处都写「右侧数字是该版块的**标签数**……**不是文章数**」，实现也照此做了；但 `specs/home-pipeline-map/spec.md`「三栏阅读层……」的 MODIFIED 正文写的是「列出活跃版块与各自文章数」。归档后 main spec 会与已批准的 UI 合同、与实现三方不一致。`tasks.md` §3 该项写的是「标签数」，与 spec 自己也不一致。
- **证据**：三处原文对照如上；`normalizeHomeBoard` 把 `tag_count` 映射为 `tagCount`。
- **违反**：跨模块一致性（同一概念三种说法）。这不是实现 bug，是 spec 文本错了。
- **建议**：主线程裁定后统一。按已批准合同，应把 delta spec 那句改成「各自标签数」，再把 `tasks.md` §3 这一条勾上（见 R-6）。

### R-3 2026-12-10【High】HUD 动作按钮被 `slice(0, 3)` 硬截，第 4 个起的动作无入口
- **状态**：已修复（去掉 `panelActions.slice(0, 3)`，动作全部上卡靠 `flex-wrap`；hover 浮层按旧合同是零按钮、动作不是数据分组、不占「≤3 组 × ≤3 行」配额）
- **位置**：`front/app/features/home/components/HomeStationPanel.vue:420`
- **问题**：`panelActions` 会合并告警动作、脚注动作、「阅读全部文章」「进叙事工坊」「补填入口」与「重试」，但模板只渲染前 3 个。上限针对的是「分组」，不是「动作」；spec 明确脚注级问题 MUST NOT 因为没打徽章而消失，被截掉的那个动作既不在 hover 明细里（`hoverDetails` 只收文案），也不在任何别处。
- **证据**：静态阅读，未构造满 4 个动作的 fixture 实测。
- **违反**：home-pipeline-map「点站完整卡 = 数字 + 一句话状态 + 动作」：「脚注级问题……在完整卡里以次操作出现……MUST NOT 因为没打徽章而消失」。
- **建议**：去掉 `slice(0, 3)`，让 `.station-panel__actions` 靠 `flex-wrap` 自然换行；若担心 360px 下过长，改为保底保留全部告警与脚注动作、只对通用动作做取舍，并把取舍后的动作名补进 `hoverDetails`。

### R-4 2026-12-10【High】版块过滤期间，「全部已读」会把整个站的文章标成已读
- **状态**：已修复（选方案 a：新增 `markAllReadBlock`，版块 / 收藏 / 关注标签 / 日期范围等过滤态下「全部已读」禁用 + tooltip 说明原因；`handleMarkAllRead` 兜底 `notify.warn` 后返回。bulk 接口只有 ids/feed_id/category_id/uncategorized/all、无 concept_id，未改后端）
- **位置**：`front/app/features/shell/components/FeedLayoutShell.vue:564-586`
- **问题**：`handleMarkAllRead` 只认 `selectedFeed` / `selectedCategory`，不认 `selectedBoard`。选中某个版块后，两者都被清成 `null`（`handleBoardClick`），于是走无参分支 → `markAllAsRead()` → 请求体 `{ read: true, all: true }`。用户看着一个版块的列表点「全部已读」，实际全站生效，且不可撤销。这是本次新增的版块分区带来的新路径，不是既有行为。
- **证据**：静态阅读 + `stores/articles.ts:163-166`（无 options 时显式 `all = true`）。未实测真实请求。
- **违反**：home-pipeline 红线「首页不得自动触发……成稿，只能通过已有入口承接用户主动动作」的精神，以及 N4「不新增写操作」——新增了一个语义错误的写路径。
- **建议**：`selectedBoard` 有值且无 `selectedFeed` / `selectedCategory` 时，`handleMarkAllRead` 直接返回并把按钮 `disabled`（后端 bulk 接口没有 `concept_id` scope，不要硬塞）。同时给该按钮补 `disabled` 条件。

### R-5 2026-12-10【Medium】阅读层三栏没有按「进入阅读层」来取文章列表
- **状态**：误报丢弃（主线程 2026-12-10 核实：`FeedLayoutShell.openReading()`（:305-329）每次都 `await loadArticles()`；首页唯一入口是 `HomeReadingLayer.vue:13` → `openReading(props.target)`，非 embedded 路径在 `onMounted` 里取列表。列表不会空）
- **位置**：`front/app/features/shell/components/FeedLayoutShell.vue:246`
- **问题**：`onMounted` 里 `props.embedded ? undefined : loadArticles()`，embedded（首页阅读层）挂载时不取列表，只能等首页的 `openReading` 触发。若阅读层是经别的既有入口打开的（不是 `open-reading` 事件），列表会停在空态。
- **证据**：静态阅读，未追全所有打开阅读层的入口，所以定 Medium 不是 High。
- **违反**：reading-list-panel「面板单一 surface」场景的前提是列表有内容可渲染。
- **建议**：主线程确认阅读层的全部入口后决定：要么 embedded 也调 `loadArticles()`，要么在报告里注明「所有入口都走 `openReading`」并关闭本条。

### R-6 2026-12-10【Medium】`tasks.md` 有两条勾选与实际不符，另有三条未完成
- **状态**：已修复（主线程 2026-12-10 核对 tasks.md：pill 遗留行改为批次 B 已做；版块分区行勾上；其余三条按批次 D 落地情况同步）
- **位置**：`openspec/changes/rework-glass-panel-visual/tasks.md:19, 25, 33`
- **问题**：
  - `:19` 批次 A 最后一条勾了 `[x]`，但括号里自己写着「属批次 B」，且末尾没有动词，读不出这条到底做没做。
  - `:25`「空态降级：……三数卡、筛选 chip、「重试失败 (N)」……不显示读数」勾了 `[x]`，与 R-1 的实测相反。
  - `:33` 版块分区未勾，但 `FeedLayoutShell.vue` / `AppSidebarView.vue` 里实现已经在。按 R-2 定完口径后应勾上。
- **证据**：见 R-1、R-2。
- **违反**：tasks 自洽。
- **建议**：`:19` 改写成可验证的一句或删掉；`:25` 等 R-1 修完再勾；`:33` 随 R-2 处理。

### R-7 2026-12-10【Medium】四个玻璃面板里仍有 `transition: all`，落在本次改动的文件上
- **状态**：已修复（`AppSidebar.css` 4 处 + `ArticleListPanel.css` 1 处改为显式属性列表 background-color / color / box-shadow + `var(--ease-standard)`，时长仍引用 token）
- **位置**：`front/app/components/layout/AppSidebar.css:59, 119, 162, 189`；`front/app/components/layout/ArticleListPanel.css:57`
- **问题**：`.sidebar-item` / `.action-btn` / `.feed-item` / `.header-icon-btn` 都是 `transition: all`。`AppSidebarView.vue:152-154` 只对五类选择器做了 `transition: none` 覆盖，`.action-btn` 与 `.header-icon-btn` 不在覆盖范围内。两个文件本次都动过（删掉了旧的 `backdrop-filter: blur(10px)`），所以算本次范围内的残留。`AppSidebar.css:15, 30, 152` 另有三处 `background-color / opacity` 过渡未进减动效覆盖。
- **证据**：grep 结果如上。
- **违反**：home-pipeline-map「前景坞」：「MUST NOT 用 `transition-all`」；ui-design 硬约束同句。tasks §4 也把它列为禁项。
- **建议**：五处 `all` 改成显式属性列表（如 `background-color, color`）；`AppSidebarView.vue:154` 的选择器补上 `.action-btn, .header-icon-btn`，并把三处单属性过渡一并纳入减动效关闭。

### R-8 2026-12-10【Medium】批次 D（动效）四条全未勾，但实现已经落在批次 B / C 里
- **状态**：已修复（主线程 2026-12-10 按批次 D 子线程落地情况勾选 tasks.md §4 四条）
- **位置**：`openspec/changes/rework-glass-panel-visual/tasks.md:38-41`
- **问题**：面板入场（`AppGlassSurface.vue:32`）、抽屉（`AppDrawer.vue:189-199`）、hover（各卡片 `translateY(-1px)`）、状态交叉淡入（`glass-state`）、数字轻闪（`station-number-flash`）、列表行错落（`reading-row-enter` / `queue-row-enter`）、减动效分支都已实现。四条却都是 `[ ]`，归档时会被 `openspec status` 记成未完成。
- **违反**：tasks 自洽。
- **建议**：逐条核对后勾上，或把实现位置写进条目。

### R-9 2026-12-10【Low】`design.md` D7 与 State Matrix「玻璃回退」写的是回退到 elevated，和已批准实现相反
- **状态**：已修复（主线程 2026-12-10 改 `design.md` 回退口径 + `ui-design.md` D7 表行与合成异常行 → 一律回退不透明 `--glass-card` 冷白，MUST NOT 回退米黄 elevated）
- **位置**：`openspec/changes/rework-glass-panel-visual/design.md`（D7 取舍列）；`ui-design.md:133`（Interaction Decisions D7）、`:175`（合成异常行）
- **问题**：三处仍写「回退到不透明 elevated」。theme-system spec、State Matrix 的「玻璃回退」行与实现（`AppGlassSurface.vue:51-62` 回退到 `--glass-card`）都是「MUST NOT 回退到 `--color-bg-elevated`」。
- **证据**：原文对照。
- **建议**：三处改成「回退到不透明 `--glass-card`」。

### R-10 2026-12-10【Low】HUD ④ 站的「最老任务年龄」行，在新布局下没有位置
- **状态**：误报丢弃（实现子线程核实：该字段一直在 ④ 完整卡第 3 行（`HomeStationPanel.vue:91` 取前 2 + 末行），既有测试 `:124` 已断言；被挤到 hover 的是「失败」。顺带把 hover 明细去重改成按标签比较并补断言）
- **位置**：`front/app/features/home/components/HomeStationPanel.vue:100-102`；`homeStationSummary.ts:95-102`
- **问题**：④ 完整卡 `rows` 取 `slice(0, 2)` + 末行，而 `summary.rows` 是 4 行（在岗 / 今日完成 / 失败 / 最老任务年龄），于是「最老任务年龄」既不在卡上，也不在 hover 明细里（`hoverDetails` 用 `rows.value.includes(row)` 过滤，而 `rows` 是新数组）。detailRows 对 ④ 返回空。
- **证据**：静态阅读，未实测。
- **违反**：home-pipeline-map「完整卡……」：「超出部分 MUST 进 hover 浮层或既有动作」。
- **建议**：`hoverDetails` 改用标签比较（`rows.value.some(([l]) => l === label)`），或 ④ 改为 `slice(0, 3)`。

---

### R-11 2026-12-10【High】阅读层玻璃底下看不到地图——`.home-reading-layer` 自身仍是不透明底
- **状态**：已修复（根因是 CSS **specificity 打平 + 产物顺序**：`:global(.home-reading-layer:has(> .feed-layout--embedded))` 与 `HomeReadingLayer.vue` 自己的 `.home-reading-layer[data-v-…]` 都是 (0,2,0)，构建产物里后者靠后 ⇒ 米黄一直赢。修法：`HomeReadingLayer.vue` 本层不再铺底色（该组件只被 `pages/index.vue` 以 `embedded` 使用，独立阅读页不经过它，`overflow: hidden` 保留），并删掉 `FeedLayoutShell.vue` 里已失效的 `:global` 规则、只留 `.feed-layout--embedded { background: transparent }`。实机确认：地图透出来了（canvas 1440×700，阅读层 70..900 → 70..700 段底下是地图，栏间缝可见深蓝夜景）；正文区仍是不透明 `--panel-paper`（实测 rgb(248,249,251)））
- **证据**：实现期实机截图 `ui-verification/impl-reading-1440-editorial.png` —— 左栏与文章列表是玻璃，但底下**看不到地图**，整片是米黄 `#faf7f2`。`FeedLayoutShell.vue:891` 已加 `:global(.home-reading-layer:has(> .feed-layout--embedded)) { background: transparent; }` 与 `.feed-layout--embedded { background: transparent; }`，但 `HomeReadingLayer.vue:48-55` 的 scoped `background: var(--color-bg-base)` 仍生效，用户明确拍板的「阅读层透出地图」没兑现。
- **建议**：让阅读层底真正透明（或给 `--color-bg-base` 换成透明），并确保只影响 embedded 阅读层（MUST NOT 让独立阅读页变透明——独立阅读页没有地图垫底）。

### R-12 2026-12-10【Medium】1440 下文章大标题 breakout 溢出被裁，首字缺半边
- **状态**：已修复（`.preview-mode` 加 `container-type: inline-size`；标题 / 图片 / 表格三处 breakout 共用 `--breakout-effective: clamp(0, 100cqw − min(840px,100cqw), 200px)`，按面板内容宽收敛。顺带修了图片 / 表格原本同样未收敛的溢出——注释写着「窄面板归零」但代码没有。实测 1440：列 750 / h1 750（首字完整、`scrollWidth == clientWidth`）；1920：h1 = 1040（比列宽 840 各出 100），与改前完全一致。正文列宽 840 未动）
- **证据**：实现期实机截图 `ui-verification/impl-reading-1440-editorial.png` —— h1 实测盒宽 950px，父列仅 750px，右侧超出视口被切、左侧被面板边界切掉；1920 同一文章完整不裁。`ArticleContent.css:86` `--breakout-extra: 200px`、`:149-152` 标题 `width: calc(100% + var(--breakout-extra))` + 左右各 -100px。
- **建议**：图片 breakout 已有「窄面板归零」的处理（`ArticleContent.css:493-498`），标题这条漏了。窄视口 / 窄面板下把 `--breakout-extra` 收敛到 0，或按容器可用宽度钳制（MUST NOT 改正文列宽 840px）。

### R-13 2026-12-10【Low】退场缓动口径与 ui-design.md 不一致（`home-tooltip-out` 仍用 `--ease-spring`）
- **状态**：已修复（`AppGlassSurface.vue:89` `home-tooltip-out` 改 `var(--ease-standard)`；`home-tooltip-in` 保持 `--ease-spring`）
- **证据**：`AppGlassSurface.vue:89` `animation: home-tooltip-out var(--duration-base) var(--ease-spring) both;`。主线程 2026-12-10 裁决「进场 `--ease-spring` / 退场 `--ease-standard`」并已改 `ui-design.md` §动效 token 表，实现侧还有一处没跟上。
- **建议**：改为 `var(--ease-standard)`。


### R-14 2026-12-10【Medium】`AppDrawer` 的 `MOTION_MS = 200` 写死常量，与 `--duration-base` token 脱钩
- **状态**：已修复（选方案 b：`primitives-contract.test.ts`「基建断言」新增一条——解析 `main.css` 的 `--duration-base`（支持 ms/s）与 `AppDrawer.vue` 的 `MOTION_MS` 断言相等，并断言 `<Transition>` 仍绑 `:duration="MOTION_MS"`；token 一改守卫立刻红。退场播完才卸载的行为未动）
- **证据**：`front/app/components/ui/AppDrawer.vue:47-48` —— 常量旁只有注释说明「与 main.css 的 `--duration-base` 同值」；守卫 `primitives-contract.test.ts:439-450` 只扫样式里的 `transition/animation:`，抓不到 JS 常量。token 改成 240ms 时队列抽屉会在 200ms 被提前卸载。
- **建议**：改成从 CSS 变量读实际值（`getComputedStyle`），或加一条断言把 `MOTION_MS` 与 `--duration-base` 锁在一起（MUST NOT 只靠注释）。

### R-15 2026-12-10【Medium】R-4 拦下的「全部已读」用原生 `disabled`，tooltip 不可达、键盘用户拿不到原因
- **状态**：已修复（去掉原生 `disabled`，改 `aria-disabled` + `aria-describedby` 指向 `useId()` 的 `sr-only` 说明节点（文案即拦截原因）；`handleMarkAllRead` 拦截原样保留，键盘 Enter/Space 合成 click 只会 warn 不发 `markAllAsRead`。新增测试钉住「可聚焦 / describedby 文本 / 点击只 warn / 清筛选后恢复」。附：同步修了测试桩 `front/test/stubs/nuxt-ui.ts`——`UButton` 桩自己算的 `undefined` 盖掉了调用方传的 `aria-disabled`）
- **证据**：`front/app/features/shell/components/FeedLayoutShell.vue:704-706` —— `AppButton` 最终渲染原生 `disabled` 按钮（`AppButton.vue:64` → Nuxt `Button.vue:118`）；disabled 控件不派发指针事件、不可聚焦，外层 `AppTooltip` 大概率永远显示不出；无 `aria-disabled` / `title`。
- **建议**：改用 `aria-disabled` 保持可聚焦（handler 已拦点击），并把原因放进可访问名称（`aria-describedby` 或 `title`）。

### R-16 2026-12-10【Low】HUD 动作以 label 作 Map key，station 3/4 的「重试」可能被覆盖
- **状态**：已修复（去重键换成「动作 key@去向」：读失败的重试 = `retry@station-N`，告警/脚注 = `${action}@${path}`，固定动作用固定键；`v-for :key` 同步。新增 2 条参数化测试钉住③/④ 两个「重试」各占一个按钮。附裁决：真同时出现时会是两个都叫「重试」的按钮——保留同名（动作名统一、用户在别处也认识「重试」），因现有数据流下二者不同时出现）
- **证据**：`front/app/features/home/components/HomeStationPanel.vue:264-283` —— `panelActions` 以 label 为 key 去重；station 3/4 里读失败的「重试」（`:169`）与 note 的「重试」（`:278-280`）会撞 key，后者胜出变成「开队列」。概率极低。
- **建议**：去重 key 改用稳定标识（动作 key / 目标 id）而不是展示文案。


### R-17 2026-12-10【Low】两个空筛选之间切换时，三数卡会闪现一拍
- **状态**：已修复（选方案 b：两个队列抽屉在列表加载中隐藏读数、「重试失败 (N)」与向量进度条；空因文案仍等请求结束才显示，加载中只显示骨架。设置页自动刷新模式不受影响）
- **证据**：`front/app/features/settings/components/TagQueuePanel.vue:145`、`front/app/features/ai/components/EmbeddingQueuePanel.vue:114` —— `listSettled` 含 `!loading`，请求在途时读数重新出现、回来又消失（静态结论，两轮复审均指出，未实测）。
- **建议**：`listSettled` 去掉 `!loading`（加载中沿用上一帧的降级态），或在 `loading` 时保持 `readingsHidden`。

### R-18 2026-12-10【Low】② 站 hover 明细里「待补全」换个标签又出现一次
- **状态**：已修复（仅在②站去重时把「待补全（仅自动总结）」映射到「待补全」；卡面文案不变，④站仍按原标签去重）
- **证据**：`front/app/features/home/components/HomeStationPanel.vue:100` 按标签精确比较去重；卡面是「待补全」，`homeStationSummary.ts:75` 是「待补全（仅自动总结）」，两者不匹配 → hover 里重复出现。
- **建议**：② 不再把 `summary.rows` 推进 hover，或按前缀归一后比较。

### R-19 2026-12-10【Low】末页刷新后条数缩水，带筛选时误判为空
- **状态**：已修复（两个队列的非首页返回空列表时保留筛选并回第 1 页，只重取一次不递归；第 1 页仍空才显示空因。分页与「看全部」已验证）
- **证据**：`front/app/features/settings/components/TagQueuePanel.vue:150`、`front/app/features/ai/components/EmbeddingQueuePanel.vue:119` —— `totalTasks > 0` 但当前页越界、`tasks.length === 0`，于是显示「没有符合当前筛选」并收起读数。
- **建议**：加载后若空且 `currentPage > 1`，回第 1 页重取。

### R-20 2026-12-10【Medium】左栏选了版块后再点某个源，列表仍按版块过滤，界面上像没反应
- **状态**：已修复（点订阅源或进入收藏分类时清掉版块选中态，普通分类沿用已有复位；点版块切换、再点复位与「全部已读」拦截行为不变）
- **证据**：`front/app/features/shell/components/FeedLayoutShell.vue:413-417` —— 点源时未清 `selectedBoard`，列表仍按版块过滤，用户以为点击无效。
- **建议**：点源 / 点分类等换源动作时同步清掉版块选中态（与「点版块切换列表」「再点一次复位」对称）。


## 目标对账

- G1：到了
  - 面板底色不再是淡黄：玻璃面用 `--glass-bg`（editorial `rgba(255,255,255,.78)` / dark `rgba(17,27,38,.80)`），面板内卡片用不透明冷白 `--glass-card`、阅读区用不透明冷白纸面 `--panel-paper`，全局 `--color-bg-*` 未动（范围外界面不受影响）。实机截图 `ui-verification/impl-home-1440-editorial.png`、`impl-reading-1440-editorial.png`。
  - 不再是黑宋体：新增自托管 `@fontsource/noto-sans-sc` 400/500/600/700 与 `--font-sans`，面板 / 坞 / HUD / 抽屉 / 列表 / 标题 / 导语一律显式引用；**衬线只留文章正文**。实机字体解析为 `"Noto Sans SC"`，无系统字体回落。
  - 层次清楚：`AppGlassSurface` 统一「外侧 border 描边 + `::before` 内侧高光 + 单层软阴影」，面板与卡片靠描边与留白分层。
- G2：到了
  - HUD 从十几组键值行改为「一句结论 + 一个主视觉 + ≤3 组 × ≤3 行」，组距 16px、行高 28–32px，超出部分进 hover 浮层；脚注级动作全部上卡不丢（复审 R-3 已确认）。实机截图 `ui-verification/impl-hud-1440-editorial.png`。
  - 队列抽屉从 7 列表格改为三段卡片行（标题 ≤2 行 / 来源·时间 / 状态徽章 + 重试 + 错误摘要截断），行高 72–76px、底部渐隐遮罩。实机截图 `ui-verification/impl-queue-1440-editorial.png`。
- G3：到了
  - 进场 / 退场都有动效：进场 `--ease-spring`、退场 `--ease-standard`，只动 `transform` / `opacity`，`backdrop-filter` 不做动画，`transition-all` 已清零；HUD 与队列抽屉关闭时先播 200ms 淡出再卸载（`AppDrawer` 的 `animated` / `closed`，退场期 `inert`，焦点回触发控件）。
  - 「不吵」：无无限循环脉冲（除旧合同允许的三类）、骨架静止、`prefers-reduced-motion: reduce` 下全部停在终态可见。
  - 留痕：真实 WebGL 画布上的持续动画帧率按红线只应在 Windows 实机验收，本机未记帧率（`ui-verification/report.md` A-7 标未覆盖）。


### R-21 2026-12-10【High】阅读层底部 200px 罩住的是首页坞，玻璃压着坞内容变近白且有横向接缝
- **状态**：已修复（根因是阅读层按整视口高算，不透明正文面板伸出地图画布底边（画布只到坞顶）——面板一伸出画布，Chromium 把画布上方一块当成「已遮挡」不画，于是底部变近白且地图被拦腰截断。修法：`HomeReadingLayer.vue` 的 `.home-reading-layer` 改成 `top: var(--home-control-height); right/bottom/left: 0`，底边锚在定位父级 `.home-map` 底边（它本就是 `100% − var(--home-dock-height)`）——坞展开 200px 时阅读层 `[70..700]`、折叠 52px 时 `[70..848]`，随变量自动走。三个内滚容器（左栏/列表/正文）都能滚到底，页面级不滚；坞上 8 个按钮仍可点）
- **证据**：实现期实机截图 `ui-verification/impl-reading-1440-editorial.png` —— 阅读层左栏与列表**最下面约 200px** 变成近白（`#fffffe`），y=700（1920 下 y=880）处一条横向接缝把深色地图拦腰截断。
- **根因**：阅读层 `position: absolute; inset: var(--home-control-height) 0 auto; height: calc(100dvh - var(--home-control-height))` 覆盖整视口高度，而首页前景坞是 `inset: auto 0 0`、高 200px 的玻璃面板且还在地图上 ⇒ 玻璃底下压的是坞的白内容而非地图。
- **建议**：让阅读层不压坞（高度收在坞顶边，且与坞的实际可见高度一致——坞有 200px / 52px 折叠两档），MUST NOT 破坏坞的折叠展开、坞上交互与阅读层自身可滚动。

### R-22 2026-12-10【Medium】阅读层打开时视口最顶露出一条 11px 高的米色条
- **状态**：已修复（与 R-21 同根因：`elementFromPoint(1000,5)` 返回 WebGL canvas，全文档无元素盖在那里——露出的是 html/body 页面底色，即**画布那一块没被合成**。深链 `/?article=<id>` 打开必现、点「读文章」不复现。用 CSS 开关逐项定位：面板底边 ≤701 不出洞、≥712 出洞；面板透明或阅读层收到坞顶则不出洞。随 R-21 一并修掉：阅读层不再伸出画布底边，洞消失、顶部无米色条、y=700/880 无接缝）
- **证据**：实机截图 `ui-verification/impl-reading-1440-editorial.png` —— 视口最顶 11px 米色条（1440 在 x 648–1421，1920 在 x 648–1901）；首页 / HUD / 队列抽屉截图里没有。
- **建议**：用 `document.elementFromPoint(x, 5)` 定位那 11px 是什么再修根因（MUST NOT 用「涂成冷白」掩盖露缝）。

### R-23 2026-12-10【Low】减少透明回退态下，HUD 内的主视觉 / 明细卡与面板同为白底，看不出卡片边界
- **状态**：已修复（用**描边**（非阴影）：`HomeStationPanel.vue` 的 `.station-panel__visual` / `.station-panel__rows` 加 `border: 1px solid var(--glass-edge)`，规则**只写在** `@supports not (backdrop-filter: blur(1px))` 与 `@media (prefers-reduced-transparency: reduce)` 两个回退分支内（条件与 `AppGlassSurface.vue` 一字不差），基态无描边；已加用例断言「基态无描边、两个回退块各有一条」。正常玻璃态表现与几何不变）
- **证据**：实测（`prefers-reduced-transparency: reduce`）HUD 面板为 `rgb(255,255,255)`、`backdropFilter: none`；`HomeStationPanel.vue:467` 的主视觉与明细卡同为白底、无描边无阴影 ⇒ 白上白。
- **建议**：回退态给这些内层卡片补一层细描边或极浅阴影区分层级（只在该回退分支内加，MUST NOT 改正常玻璃态）。

### R-24 2026-12-10【Low】面板内次级按钮底色仍偏暖（`rgb(250,247,242)`）
- **状态**：已修复（统一换冷白 token：静息/禁用底色 `--ui-bg` → `--panel-paper`，hover/按下 `--ui-bg-elevated` → `--glass-card`。落点：HUD 动作按钮加 `.station-panel__action`；两个队列面板的「重试」×2 与「看全部」加 `.queue-panel__secondary`；分页「上一页/下一页」来自白名单外的 `AppPagination`，故类挂在它的根 `<nav>` 上向下继承。全局 `--color-bg-*` 未动，交互与文案未动。hover 一并重绑——只改静息色的话鼠标一放上去会变回米黄）
- **证据**：HUD「看队列 / 重试」、队列抽屉「上一页 / 下一页」的次级按钮底色实测 `rgb(250,247,242)`（= `--color-bg-base` 米黄），在冷白面板上略偏暖；契约口径是「暖色只留在范围外」。
- **建议**：面板内次级按钮底色改冷白 token（MUST NOT 改全局 `--color-bg-base` 取值，只改面板内用法）。


### R-25 2026-12-10【Low】面板内 ghost 按钮 hover 底色仍偏暖
- **状态**：已修复（元素级重绑，MUST NOT 上移到面板根：`HomeStationPanel.vue` 新增 `.station-panel__row-button { --ui-bg-elevated: var(--panel-paper) }`（明细行卡本身是 `--glass-card` 白，hover 用白色看不出反馈，故取下一档冷白）；两个队列面板新增 `.queue-panel__ghost { --ui-bg-elevated: var(--glass-card) }`，绑到刷新按钮与未选中的筛选 chip（选中态是 primary 不受影响）。`AppSegmentedControl` 未动——它被设置页/侧栏共用，改它会动到范围外界面。已加断言固定「重绑规则只有这两条」这一约束。设置页那处 hover 冷白后亮度差约 2–5%，不突兀但很淡）
- **证据**：实现子线程在修 R-24 时发现：HUD 明细行、队列「刷新队列」、未选中的筛选 chip 用的是 ghost 变体，hover 底色仍是米黄 `#f5f0e6`。不在 R-24 的证据面内，未动。
- **建议**：与 R-24 同口径处理（面板内 ghost 按钮 hover 底色改冷白 token，MUST NOT 改全局取值）。


## 17 项核查结论

| # | 项 | 结论 |
| --- | --- | --- |
| 1 | 玻璃实现唯一 | ✅ `backdrop-filter` 只在 `AppGlassSurface.vue`（范围内）；`FeedLayoutShell.vue:892` 是显式 `none`，`HomeMap.vue` 用 `:has()` 替换抽屉表面，没有第二套实现 |
| 2 | 统一一档 | ✅ 仅 `.78` / `.80`，无 `.62` |
| 3 | `box-shadow` 单层、描边不入阴影 | ✅ `--glass-shadow` 单层；描边走 `border` + `::before` |
| 4 | 面板内卡片不用米黄、不双层玻璃 | ✅ 坞引擎卡 / HUD 卡 / 队列行 / 列表行 / 侧栏选中行都是 `--glass-card`。观察（不判问题）：队列三数卡用的是内联 `var(--color-border-subtle)` 描边而非 `--glass-edge`，建议顺手统一 |
| 5 | 徽章 / pill 用 `-text` 系 | ✅ 队列 pill、engine pill、`station-panel__cause`、`dock-problem` 全是 `-text`；`--color-error` 只用作点与竖线（非文字） |
| 6 | 动效硬约束 | ❌ 无 `backdrop-filter` 动画、无布局属性过渡、基态 `opacity: 1`、减动效分支齐；但 R-7 有 5 处 `transition: all` |
| 7 | 字体显式 `var(--font-sans)` | ✅ 坞 / HUD / 抽屉 / 列表 / 侧栏 / 标题 / 导语都显式；衬线只剩 `.markdown-body`、正文 h2/h3、`.markdown-summary` 与 ④ 日期邮戳（spec 允许的一处） |
| 8 | 阅读层版式红线 | ✅ `.reading-col` 仍 840px 居中、未改；去卡片化保持；工具栏位置未动；纸面 `--panel-paper`、骨架 `--color-pane-skeleton` |
| 9 | 列表内容口径 | ✅ 本次没碰 `articles` 接口与 normalizer；导语仍受 `excerptMaxRunes = 200` 约束（后端 `article_excerpt.go:13`） |
| 10 | 数据口径红线 | ✅ 拿不到的数为 `null` 不渲染、不填 0；`embeddingQueue` 段缺失仍为 `null`；打标与向量分卡展示不相加。队列抽屉的 R-1 属空态降级，已单列 |
| 11 | 首页只读 | ✅ 无新定时器；抽屉传 `:auto-refresh="false"`；无自动触发的写操作。R-4 是用户主动点击后的错误作用域，已单列 |
| 12 | 版块分区 | ✅ 数据源 `GET /semantic-boards?status=active`，过滤走既有 `concept_id`，无新轮询；loading / error / empty 三态按区给原因并带重试。计数口径见 R-2 |
| 13 | 坞 IA 不变 | ✅ `52px / 200px`、localStorage 偏好、四格、字号阶梯未动 |
| 14 | HUD 分组 | ✅ 结构是结论 + 主视觉 + 两个 ≤3 行的分组，行高 30px、组距 16px；超出进 hover。动作截断见 R-3，④ 末行见 R-10 |
| 15 | 队列抽屉 | ✅ 无 `<table>`，行高 76px 固定，最小 12px，标题两行 clamp、其余 ellipsis、错误带 `title`，渐隐遮罩、关闭按钮、Esc 齐，整行不可点 |
| 16 | token 纪律 | ✅ 无颜色字面量新增；`--ui-primary` 重绑是旧合同既有做法。范围外观察：`AppSegmentedControl` 选中项仍用 `--color-bg-elevated`（米黄），落在玻璃左栏上，建议改 `--glass-card`，归 ui-review 判定 |
| 17 | tasks 自洽 | ❌ R-6、R-8 |

## 未实测声明

- 没跑 `pnpm build` / `pnpm test:unit`（brief 禁止）；`tasks.md` 里「lint / typecheck / 32 文件 260 用例全绿」的勾选未复核。
- R-3、R-4、R-5、R-10 是静态阅读结论，没有在浏览器里复现。
- 对比度数值取自 `ui-verification/report.md`（原型实测），实现未重新量。

## 移交

- ui-review：`AppSegmentedControl` 选中项米黄底压在玻璃左栏上（位置见上表 #16）。
