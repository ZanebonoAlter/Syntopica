# ui-design：阅读层信息架构 + 首页 chrome 调整

<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-stage: data -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-approved-at: 2026-12-11 -->
<!-- ui-approval-note: 2026-12-12 用户实机验收后改道（顶栏工具栏整行删除、四个动作分流、主题切换与返回地图进顶栏控制条），改道后的形态由用户当场拍板确认，原型对应部分作废 -->
<!-- constraint-domains: home-pipeline, reading -->

> 承接 `2026-12-11-rework-glass-panel-visual`（已归档）的**玻璃视觉语言**：玻璃 token、字号阶梯、状态四态、动效纪律全部沿用，本 change 只改**信息架构、控件形态与导航行为**，不重画一套表面。

## User Journey

| # | 路径 | 用户此刻要什么 | 本 change 改了什么 |
| --- | --- | --- | --- |
| 1 | 首页 → 点「读文章」→ 阅读层 | 尽快看清这篇文章，同时还能切换范围 | 阅读层顶部那行工具栏整行删除，动作分流（全部标记已读→列表标题行、主题切换→顶栏控制条、返回地图→左栏顶行返回控件、左栏折叠入口撤除）；左栏第一分区改「我的关注」并把收藏放进去 |
| 2 | 首页 → 点 04 格「读日报」 | ** uninterrupted 地读日报** | 不再进带首页顶栏的三栏阅读层，改跳独立日报页（全屏、无导航） |
| 3 | 首页 → 悬停四格左侧折叠条 | 知道那条窄竖条是干什么的 | 补动态说明气泡：「点击收起」/「点击展开」 |
| 4 | 首页（任意时刻） | 顶部控制条和整体是一套东西 | 控制条从奶油底 + 系统字体栈改成冷白玻璃 + `Noto Sans SC` |

## Information Architecture

### 阅读层顶栏（`FeedLayoutShell.vue` 的 `.embedded-list-tools`）—— **整行删除**

> 2026-12-12 用户实机验收后改道：原方案是「四个动作改 icon 留在顶栏」，实机看下来这行浮在地图上、位置尴尬。四个动作各有去处：

| 动作 | 新位置 | 形态 | 行为 |
| --- | --- | --- | --- |
| ~~折叠左栏 / 展开左栏~~ | **入口撤除**（2026-12-12 用户二次改道） | — | 左栏顶部不再有折叠钮（它独占一行太占地方）；底层 `toggleSidebar` 与 48px 窄条视图保留，窄屏等既有调用不受影响 |
| 全部标记已读 | **列表面板标题行**（`ArticleListPanelView.vue`） | icon `check-all` | 沿用 `handleMarkAllRead`（含版块 / 收藏 / 关注标签 / 日期范围下的拦截与原因说明，`aria-disabled` + `aria-describedby`） |
| 切换深浅主题 | **首页顶栏控制条右端**（`HomeControlBar.vue`） | `ThemeToggle`（状态化 `aria-label`） | 全局主题切换，始终显示 |
| 返回地图 | **左栏顶行的返回控件**（与「返回文件夹」同一控件，按层级决定目标） | icon `map` | 文件夹二级列表 → 返回文件夹；阅读层一级 → 返回地图（关阅读层）；非阅读层 → 返回全部文章。顶栏控制条那个小地图图标已移除（太隐蔽） |

窄屏的抽屉入口（`mdi:menu`）保留——它管的是窄屏侧栏。

### 阅读层左栏（`AppSidebarView.vue`）

现状顺序：全部/收藏分段 → 叙事工坊 → 发现订阅源 → 文章搜索 → **文件夹**（h2 + 「未分类」按钮）→ 关注标签子区 → 版块 → 分类。

改后：

```
叙事工坊
发现订阅源
文章搜索
──────────────
♥ 我的关注            ← 原「文件夹」h2 改名
  ★ 收藏                ← 从顶部「全部/收藏」分段移入
  ♥ 全部关注
  ♥ RSI
  ♥ DeepSeek Harness
  ♥ Harness
──────────────
▦ 版块
🏷 分类
  └ 未分类             ← 从原「文件夹」区挪进「分类」区
  └ 各分类…
```

- 顶部「全部 / 收藏」分段**移除**——收藏有了更明确的位置。
- 「未分类」**MUST NOT 消失**：它是 embedded 下未分类订阅源的唯一入口（分类区底部的同类块目前只对非 embedded 渲染，需放开）。
- 「我的关注」区里**收藏**与**关注标签**是两类不同的东西，用 `mdi:star`（收藏）与 `mdi:heart-outline`（关注）区分，不共用图标。

### 列表顶部的范围指示（新增，一行）

顶部「全部/收藏」分段移除后，**当前范围必须仍然可见**，否则用户不知道自己正在看收藏还是全部。列表标题行显示范围短语 + 条数：

| 范围 | 显示 |
| --- | --- |
| 全部 | `全部文章 2449` |
| 收藏 | `收藏 · 215 篇` |
| 关注标签 | `关注 · RSI · 142 篇` |
| 分类 / 源 | 分类名或源名 + 条数 |

这是**移除分段控件的必要补偿**，不算新增交互路径。

### 首页控制条（`HomeControlBar.vue`）

表面从 `--bar-surface: var(--color-bg-elevated)`（editorial `#f5f0e6` 奶油 / dark `rgba(17,27,38,.98)`）改为**冷白玻璃**（与前景坞同一套 `--glass-bg` + `blur(24px)` + 双线描边 + 单层软阴影），并显式声明 `font-family: var(--font-sans)`（现在没声明，继承的是 Tailwind 默认系统栈）。

控制条是**浮在地图上**的（`inset: 16px 48px auto`），与前景坞不重叠（坞在底部），两处玻璃互不叠压。

### 首页四格左侧折叠竖条

`.dock-controls` 是 `.dock-track` grid 的第一列（56px），窄屏不渲染坞。折叠开关已有 `aria-expanded` / `aria-label`，**缺 tooltip**。补一个动态说明气泡：展开态「点击收起」/ 折叠态「点击展开」。

### 「读日报」的目标页面

首页 04 格「读日报」→ 跳**独立日报页** `/tags/<boardId>/<date>`，全屏、无首页导航、无三栏。

- 该路由**已存在**（`pages/tags/[boardId]/[date].vue`），渲染 `DailyReportDeskShell` → `DailyReportReader`，页内自带 masthead 与「返回」。
- **MUST NOT** 带 `?lane=`——desk 页不消费 lane（只在返回版块矩阵时原样带回），带上无意义。
- 页面本体**保持现状**（暖纸底 + 衬线 masthead），**不做玻璃化**——tags 控制台在 N2 范围外，只从首页跳进去。

## 美术指导（Art Direction）

沿用上一轮已批准的玻璃语言，本 change **不引入新表面、不引入新颜色**：

| 项 | 值 | 说明 |
| --- | --- | --- |
| 玻璃底 | `--glass-bg`（editorial `rgba(255,255,255,.78)` / dark `rgba(17,27,38,.80)`） | 与坞 / HUD / 抽屉 / 阅读层两栏同一档 |
| 玻璃模糊 | `blur(24px)` + `saturate(1.4)` | 沿用 |
| 描边 | 外侧 `border` + `::before` 内侧高光（`--glass-highlight` / `--glass-edge`） | 沿用 |
| 阴影 | **单层**软阴影（`--glass-shadow`） | 沿用；双线描边 MUST NOT 写进阴影 |
| 面板内卡片 | 不透明冷白 `--glass-card` | 沿用 |
| 阅读区纸面 | 不透明 `--panel-paper` | 沿用 |
| 字体 | 面板 / 坞 / HUD / 抽屉 / 列表 / 标题 / 导语一律 `var(--font-sans)`（自托管 Noto Sans SC） | 沿用；**衬线只留文章正文** |
| 圆角 | 16 / 12 / 6 三档 | 沿用 |
| 禁用 | 米黄底、MUST NOT 回退 `--color-bg-elevated`、霓虹、大面积渐变、第二强调色、<12px 文字、新颜色字面量 | 沿用 |

icon 按钮的尺寸与描边沿用现有 `AppButton` 的 `ghost` 变体；气泡沿用 `AppTooltip`（`tone='surface'`）。

## 动效（现代化）

沿用上一轮合同（进场 `--ease-spring` / 退场 `--ease-standard`、只动 `transform` / `opacity` / `box-shadow`、`backdrop-filter` 不做动画、无 `transition-all`、基态可见、`prefers-reduced-motion` 下停在终态可见）。

本 change **新增**的动效只有一处：

- **icon 按钮的气泡**：hover / 聚焦后出现，160ms 淡入 + 4px 上浮（`--duration-fast` + `--ease-standard`），离开即消失（不留残影）。气泡 MUST NOT 有无限循环动效。

## Interaction Contract

- **不新增交互路径**：折叠左栏、全部标记已读、切换主题、返回地图、读日报、左栏各项筛选全部沿用既有实现与口径。左栏顶行的返回键在分段控件移除后**扩展**为「文件夹 / 关注标签 / 收藏 / 版块 视图下都出现、点了回到全部」——这是分段控件退出职能的迁移，不是新增一条业务路径。
- **动作搬家不丢动作**：改道后那行工具栏整行删除，四个动作各自搬家——折叠左栏 → 左栏顶部，全部标记已读 → 列表面板标题行，主题切换与返回地图 → 首页顶栏控制条右端（窄屏另有两个小按钮）。搬家 **MUST NOT** 改变任何一个动作的行为、文案语义与拦截规则（`markAllReadBlock`），只是位置变了。
- **可达性**：每个按钮 MUST 有 `aria-label`（全名）；气泡 MUST 在**键盘聚焦**时也能出现（不只 hover）；Tab 顺序 MUST 与视觉顺序一致（各区域内：左栏顶部折叠钮 → 列表标题行全部标记已读；顶栏控制条右端主题切换 → 返回地图）。MUST NOT 用原生 `disabled` 表达「当前不可用」——那样键盘用户与读屏都拿不到原因。
- **范围指示**：移除分段控件后，当前范围 MUST 在列表标题行常驻可见，且 MUST 与实际过滤一致（不许显示「全部」却在看收藏）。
- **收藏**：从 `favoritesOnly` ref 迁到左栏入口后，行为 MUST NOT 变——仍是 `GET /api/articles?favorite=true`，仍与「分类区」的收藏互不干扰。
- **读日报跳转**：解析出「版块 id + 日期」后 MUST 走 `router.push` 到既有路由，MUST NOT 新开路由、MUST NOT 新增后端端点。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 阅读层顶栏那行工具栏整行删除，动作分流到列表标题行 / 顶栏控制条 / 左栏顶行返回控件；左栏折叠入口撤除 | `panel` | 顶栏还留一行孤零零的图标、动作搬家后行为变了、返回地图藏得太深 | pinned（用户 2026-12-12 实机验收后两度改道） |
| D2 | 左栏第一分区改名「我的关注」，收藏移入，顶部「全部/收藏」分段移除 | `page` | 分段与左栏两处收藏并存、收藏条目消失 | pinned（用户 2026-12-11） |
| D3 | 「未分类」从「文件夹」区挪进「分类」区 | `page` | 未分类入口消失 | pinned（实现约束） |
| D4 | 移除分段控件后，列表标题行 MUST 常驻显示当前范围 + 条数 | `panel` | 范围不可见 | pinned（实现约束） |
| D5 | 首页控制条改冷白玻璃 + 显式 `--font-sans` | `panel` | 奶油底 / 系统字体栈 / 新表面 | pinned（用户 2026-12-11） |
| D6 | 四格左侧折叠竖条补动态气泡（「点击收起」/「点击展开」） | `panel` | 改竖条宽度、占位文案 | pinned（用户 2026-12-11） |
| D7 | 「读日报」跳既有独立日报页 `/tags/<boardId>/<date>`，不带 lane | `page` | 新开路由 / 新端点 / 给日报页玻璃化 | pinned（用户 2026-12-11 给出的路由形态） |
| D8 | 独立日报页保持现状（暖纸底 + 衬线 masthead），不做玻璃化 | `page` | 玻璃化 tags 控制台页面 | pinned（N2 范围外） |

## Data Provenance

零新接口、零新后端端点。

| 数据项 | source | 说明 |
| --- | --- | --- |
| 四个动作（折叠左栏 / 全部标记已读 / 主题 / 返回地图） | 既有 `toggleSidebar` / `handleMarkAllRead` / `ThemeToggle` / 返回地图 | 只换位置，行为不动 |
| 左栏「我的关注」区的收藏 | 既有 `favoritesOnly` → `GET /api/articles?favorite=true` | 机制不动，只换入口位置 |
| 左栏「我的关注」区的关注标签 | 既有 `GET /topic-tags/watched`（`loadWatchedTags`） | 数据源不动 |
| 「未分类」条数 | 既有 `feedsStore.feeds` 无分类项 | 数据源不动 |
| 列表范围指示的条数 | 当前列表已取回的文章总数（既有分页统计） | MUST NOT 为这条另开请求 |
| 读日报的目标 boardId + date | 既有 `GET /api/semantic-boards/:id/daily-reports` / `GET /api/daily-reports/today` / `GET /api/semantic-boards/overview` | 复用 `HomeDailyReportLayer.vue:30-53` 已有的组合逻辑（boardId+date / boardId→最近一期 / date→today / 兜底 overview 最新），MUST NOT 新开端点 |
| 控制条 / 折叠条 | 无新数据 | 纯呈现 |
| 原型 fixture | `tools/export-fixture.mjs` 只读导出本地 PostgreSQL | **真实数据快照**（33 源 / 12 版块 / 3 关注标签 / 215 收藏 / 2449 活跃文章 / 版块 1980 的 2026-12-10 日报），非占位；MUST NOT 编造读数 |

## 明确不做

- 不新增接口、后端端点、路由（读日报跳转复用**既有** `/tags/[boardId]/[date]`）
- 不动 tags 控制台的任何界面（雷达 / 版块矩阵 / 研究台 / 日报阅读台）——**独立日报页保持现状，不玻璃化**
- 不动数据口径（版块计数 = 标签数）、接口契约、地图 3D 场景、四格主视觉形态与信息架构、坞高（200 / 52）与折叠行为
- 不动文章列表字段与行高契约、不动阅读层正文版式与 840px 列宽
- 不引入新表面 / 新颜色 / 新字族；不改全局 `--color-bg-*` 取值（只改局部用法）
- 不做 `backdrop-filter` 动画、不做 `transition-all`、不做布局属性过渡
- 不改窄屏（`<768px`）行为
- 不给 icon 按钮做「点击后展开文字常驻」的形态——文案只在气泡里出现

## State Matrix

沿用上一轮四态合同（loading / empty / error / normal）+ 玻璃三态（回退 / 可读性下限 / 合成异常）。本 change 新增关注点：

| 场景 | 要求 |
| --- | --- |
| 按钮 hover / 聚焦 | 气泡出现（160ms 淡入 + 4px 上浮），文案 = 全名；离开即消失；`prefers-reduced-motion` 下无位移只淡入 |
| 「全部标记已读」被拦 | 沿用 `markAllReadBlock`：按钮 `aria-disabled` + `aria-describedby` 指向原因文本，**MUST NOT** 变成原生 `disabled`（那样气泡与键盘用户都拿不到原因） |
| 焦点可见性 | 左栏折叠钮、列表标题行「全部标记已读」、顶栏控制条的主题切换与返回地图 MUST 有可见 `:focus-visible` 轮廓（2px，沿用 `AppTabs` 写法），MUST NOT 只靠气泡提示焦点；轮廓 MUST NOT 被容器 `overflow` 裁掉 |
| 窄屏阅读层 | 窄屏首页会自动打开阅读层而导航栏不渲染 → 阅读层右上角 MUST 保留「返回地图」与「切换深浅主题」两个小按钮（触屏没有 Esc 键） |
| 控制条压在地图上 | 玻璃底不透明度 ≥ `.78`；主/次文字对面板底 ≥ 4.5:1，弱化 ≥ 3:1（沿用上一轮实测口径） |
| 控制条玻璃不可用 | 回退不透明 `--glass-card`（冷白），MUST NOT 回退米黄 |
| 左栏「我的关注」为空 | 无收藏且无关注标签时给一句空因（沿用既有「关注标签」空态文案），MUST NOT 编造动作 |
| 「未分类」为空 | 沿用既有分类区空态口径（0 个源时给原因，MUST NOT 填 0 当数量） |
| 读日报跳转失败 | 解析不到 boardId / date 时 MUST NOT 跳空白页：沿用既有日报入口的失败处理（留在首页 + 提示） |
| 读日报独立页 | 沿用该页既有四态（其自身实现，不在本 change 范围） |

## Layout Contract

- **页面**：`/` 不变；新增的是**跳转到既有页面**（`/tags/<boardId>/<date>`），MUST NOT 新增页面壳 / 页面级纵向分区。
- **目标视口**：1440×900、1920×1080（双视口验收）。
- **阅读层顶栏**：高度收窄（文案不再常驻），按钮用固定尺寸（icon 按钮方形），MUST NOT 改变三栏列宽。
- **阅读层左栏**：默认 256px / 折叠 48px 不变；「我的关注」区按内容高度排布，MUST NOT 改左栏整体宽度。
- **列表标题行**：新增范围短语 + 条数，占位沿用现有标题行（MUST NOT 新增一整行）。
- **控制条**：尺寸、位置（`inset: 16px 48px auto`）、`max-width: 980px` 不变，只换表面与字体。
- **折叠竖条**：56px 宽度不变；气泡展开态向上、折叠态向右，MUST NOT 挤占四格内容。
- **dialog**：无新增。

## Component Reuse

| 用途 | 组件 | 说明 |
| --- | --- | --- |
| 气泡 | `AppTooltip`（`tone='surface'`） | 沿用；坞内已有两处用法（`:delay="400" multiline`）照抄形态 |
| 玻璃面板 | `AppGlassSurface` | 沿用（控制条改用同一实现，MUST NOT 各写一套玻璃 CSS） |
| 按钮 / 图标按钮 | `AppButton`（`ghost` 变体） | 沿用；控件只用 `App*` 外壳（`primitives-contract.test.ts` 基线） |
| 主题切换 | `ThemeToggle` | 沿用 |
| 抽屉 / 骨架 / 进度 | `AppDrawer` / `AppSkeleton` / `AppProgress` | 沿用 |
| 图标 | mdi 本地子集（`front/app/assets/iconify-subset.json`） | 新增 `mdi:map`（返回地图）需 `pnpm generate:icons` 重新生成子集；运行时 MUST 零联网（用户 2026-12-11 拍板用 `mdi:map`） |

## Prototype

- 产物：`ui-prototype/index.html`（可点原型，3 界面 × 2 主题 × 2 视口）+ `ui-prototype/fixture.js`（真实数据快照）+ `ui-prototype/tools/export-fixture.mjs`（只读导出脚本，可复现）+ `ui-prototype/refs/map-band.png`（沿用上一轮已批准的地图底图）。
- 打开：浏览器直接打开 `ui-prototype/index.html`（`file://` 可用，不联网、不连 API）。
- **数据全部真实**（从本地 PostgreSQL 只读导出），无占位、无编造读数。
- 原型控件（不进产品，放原型顶栏并标注「原型控件 · 示例数据」）：界面切换（首页 / 阅读层三栏 / 独立日报页）、主题、视口、状态、hover / 聚焦演示态。
- 必须能演示：顶栏四个 icon 按钮的 hover 与键盘聚焦气泡；左栏「我的关注」新结构与各筛选项；控制条冷白玻璃；折叠竖条气泡；04 格「读日报」→ 独立日报页。

### 本轮记录（2026-12-11，原型首轮）

- **覆盖**：3 界面 × 2 主题 × 2 视口 × 4 状态全部渲染正常；`agent-browser errors` / `console` 为空；网络请求只有 3 个 `file://` 资源（零联网）；11 步交互脚本全通过。
- **G1**：顶栏 4 个 icon 按钮（路径取自仓内 `iconify-subset.json`）；真 hover 与真键盘聚焦都出气泡（已实测 `opacity 0→1`），另有原型控件强制 hover / 聚焦态供截图。
- **G2**：左栏第一分区「我的关注」= 收藏 + 全部关注 + 3 个标签；顶部「全部/收藏」分段已移除；「未分类」挪进「分类」区（真实计数 0，点进去是空态）。
- **G3**：控制条改冷白玻璃 + 显式 `var(--font-sans)`，与前景坞同一套 token。
- **G4**：56px 折叠竖条补动态气泡（展开态「点击收起」/ 折叠态「点击展开」，400ms 延迟照坞内 `AppTooltip` 用法）。
- **G5**：04 格「读日报」→ 独立日报页（全屏、无首页导航、无三栏，masthead +「返回」），原型条显示路由 `/tags/1980/2026-12-10`。

### 2026-12-12 实机验收后的二次改道（同一轮实机反馈）

用户看过第一版实现后又提三条：

- **左栏折叠按钮撤除**——「占这么大一列太离谱了」。确认口径：只藏按钮，底层 `toggleSidebar` 与 48px 窄条视图保留。
- **返回地图并入左栏顶行的返回控件**——顶栏右端那个小地图图标「太隐蔽」；做成「返回文件夹」的上级：文件夹二级列表 → 返回文件夹，阅读层一级 → 返回地图。顶栏控制条只留主题切换。
- **左栏各分区名称单行省略不换行**——长名换行把行撑成两行。

### 2026-12-12 实机验收后的改道（原型与实现的差异）

用户实机看了一版实现后改了方向，原型相应作废，**实现 MUST NOT 照抄原型**：

- 原型把四个动作做成阅读层顶栏的四个 icon 按钮 → **实机改道**：那行工具栏整行删除，折叠左栏移到左栏顶部、全部标记已读移到列表面板标题行、主题切换与返回地图移到首页顶栏控制条右端。
- 原型顶栏控制条没有主题切换与返回地图 → 实机版必须加上（返回地图只在阅读层打开时显示）。
- 原型未覆盖的两处实机缺陷，实现期必须修掉：折叠竖条气泡向右展开时压住 01 格第一排图标（气泡 MUST NOT 挤占四格内容）；icon 按钮的焦点环不明显（新位置上的按钮 MUST 有可见焦点环）。

### 原型已知取舍（待实现期遵守）

- 控制条全局状态位按**加载态**展示（原型不重实现 `deriveHomeMap`，MUST NOT 编造「全线正常」）。
- 03 版块格用真实**标签数**代替热度（沿用上一轮口径：版块计数 = 标签数）。
- 独立日报页按产品现状渲染（暖纸底 + 衬线 masthead，**未玻璃化**，N2 范围外）。
- 列表顶部的范围行与「返回文件夹」是原型为补「分段控件移除后的范围指示」加的 → 已写进 D4 作为实现义务，不是新需求。
- 「返回地图」原型暂用 `mdi:routes`（本地子集里没有 `mdi:map`）→ 实现期 MUST 重新生成 iconify 子集并换成 `mdi:map`（用户 2026-12-11 拍板）。
- 原型**未覆盖**队列抽屉与建筑 HUD（上一轮 change 已验收，本轮不改它们）；02 / 03 格因此无动作按钮。

## Acceptance

### 组件测试

- `front/app/features/shell/components/FeedLayoutShell.test.ts` — 顶栏四个动作的行为不变（折叠左栏 / 全部标记已读含拦截 / 主题切换 / 返回地图）；范围指示与实际过滤一致。
- `front/app/features/shell/components/AppSidebarView.test.ts` — 左栏「我的关注」区含收藏与关注标签；顶部无「全部/收藏」分段；「未分类」在分类区且可点。
- `front/app/features/home/components/HomeForegroundDock.test.ts` — 折叠竖条有 tooltip 文案（展开态 / 折叠态两种）。
- `front/app/features/home/components/HomeControlBar.test.ts` — 控制条使用玻璃 surface 与 `--font-sans`。
- 读日报跳转的路由参数（boardId + date）解析逻辑单测。

### 人工 / agent-browser

- 走通五条路径：首页 → 点读文章 → 阅读层顶栏 hover / 键盘聚焦；首页 → 点读日报 → 独立日报页 → 返回；首页 → 折叠条 hover；首页 → 控制条双主题；左栏收藏 / 关注标签筛选。
- 双视口（1440×900、1920×1080）× 双主题（editorial、dark）。
- 减少透明 / 减少动效下顶栏气泡与控制条回退正确。

### 截图证据

`ui-verification/report.md` 条目须点名 `ui-verification/` 根目录下的实机截图（平铺，不递归）。
