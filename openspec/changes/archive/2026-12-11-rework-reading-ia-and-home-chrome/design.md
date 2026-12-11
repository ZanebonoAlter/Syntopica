# design：阅读层信息架构 + 首页 chrome 调整

> 承接 `2026-12-11-rework-glass-panel-visual`（已归档）的玻璃视觉语言。本 change 改**信息架构、控件形态与导航行为**，不改表面语言、不改数据口径。

## 决策表

| ID | 决策 | 取舍与理由 | 落点 |
| --- | --- | --- | --- |
| D1 | **三栏阅读顶栏那行工具栏整行删除**（2026-12-12 用户实机验收后改道） | 原方案是「四个动作改 icon 留在顶栏」；实机看下来这行浮在地图上、位置尴尬，而它只有 4 个动作——不如各自回自己的地盘 | `FeedLayoutShell.vue` 的 `.embedded-list-tools`（删除） |
| D1b | **左栏折叠入口撤除**（2026-12-12 用户实机后二次改道） | 折叠钮独占一行太占地方，用户直接把它藏了。底层 `toggleSidebar` 与 48px 窄条视图**保留**（窄屏等既有调用不受影响），只是左栏顶部不再有这个按钮 | `AppSidebarView.vue` |
| D1c | 「全部标记已读」移到**列表面板标题行**（与刷新图标、范围指示并列） | 它作用于列表，不属于全局导航；拦截与原因说明（`aria-disabled` + `aria-describedby`）MUST 跟着搬过去 | `ArticleListPanelView.vue` |
| D1d | 「切换深浅主题」留在**首页顶栏控制条**右端；「返回地图」并入**左栏顶行那一个返回控件** | 2026-12-12 用户二次拍板：顶栏右端那个小地图图标「太隐蔽」。返回控件按**层级**统一：文件夹二级列表 → 返回文件夹；阅读层一级 → 返回地图（关阅读层）。顶栏控制条只留主题切换 | `AppSidebarView.vue` + `HomeControlBar.vue` |
| D2 | 左栏第一分区 h2「文件夹」→「我的关注」，收藏入口移入，顶部「全部/收藏」分段移除 | 收藏有更明确的位置；分段控件占顶行且与新结构重复。收藏机制（`favoritesOnly` → `favorite=true`）**不动** | `AppSidebarView.vue:220-317` |
| D2b | 分段控件移除后，其「回到全部」的职能 MUST 由左栏顶行的**返回键**承接 | 分段控件移除后，收藏态就退不出来了（`handleFavoritesClick` 只置 true，不清 `favoritesOnly`）。返回键的显隐扩成「在文件夹 / 关注标签 / 收藏 / 版块 视图下都出现」，点它回到全部文章 | `AppSidebarView.vue:129-139,229` |
| D3 | 「未分类」从「文件夹」区挪进「分类」区，**合并两份重复实现**；左栏各分区名称**单行省略不换行**（长版块名会把行撑成两行） | 现状 embedded（`:273-282`）与非 embedded（`:407-413`）各有一份未分类入口，条件还不一致；挪位时 MUST NOT 靠改条件糊过去 | `AppSidebarView.vue` |
| D4 | 移除分段控件后，列表标题行 MUST 常驻显示「当前范围 + 条数」 | 分段控件原来兼任「我在看什么」的指示器，移除后必须补偿，否则用户不知道自己在看收藏还是全部。范围短语在 shell 侧拼好再传下去 | `FeedLayoutShell.vue` → `ArticleListPanelView.vue` 的 `panelTitle` |
| D5 | 首页控制条改用 `AppGlassSurface`（`as="header"`），**删掉本地 `background`/`border`/`box-shadow`** | `AppGlassSurface` 已支持 `as` prop，无需改组件。两者 scoped 样式同特异性，靠产物顺序决定胜负是红线（`layout.md` 已有同类约束）——所以 MUST NOT 留本地背景样式 | `HomeControlBar.vue:80,178-197` |
| D6 | 控制条显式声明 `font-family: var(--font-sans)` | 现状未声明，继承的是 Tailwind 默认系统栈 → Windows 上落宋体 | `HomeControlBar.vue` |
| D7 | 四格左侧折叠竖条补 `AppTooltip` 动态气泡（展开态「点击收起」/ 折叠态「点击展开」） | 复用坞内既有两处 `AppTooltip` 用法（`:delay="400" multiline`），MUST NOT 改 56px 宽度与四格布局 | `HomeForegroundDock.vue:137-147` |
| D8 | 「读日报」改走既有独立日报页 `/tags/<boardId>/<date>`，**零额外请求** | `boardId` 与 `reportDate` 已在首屏快照 `overview.boards` 里（服务端已按 attention 降序），只需 `boards.find(b => b.reportDate === latestReportDate)` 配对；解析不出时才回落到既有的 `/daily-reports/today?date=` 兜底。**MUST NOT 新开端点** | `HomeForegroundDock.vue:112` → `HomeMap.vue:346-348` → `pages/index.vue:66,76-85` |
| D9 | 独立日报页保持现状（暖纸底 + 衬线 masthead），不玻璃化、不带 `?lane=` | tags 控制台在 N2 范围外；`lane` 是 topic id 且 desk 页**不消费**它，带上无意义 | 不改 `pages/tags/**` |
| D10 | 「返回地图」图标用 `mdi:map`，需重新生成 iconify 子集 | 用户 2026-12-11 拍板。本地子集里没有 `mdi:map`，运行时 MUST 零联网 ⇒ MUST 走 `pnpm generate:icons` 重新生成 | `front/app/assets/iconify-subset.json` |

## 实现要点

### 顶栏工具栏删除、四个动作分流（D1 / D1b / D1c / D1d）

2026-12-12 用户实机验收后改道：原方案「四个动作改 icon 留在顶栏」作废，**那行工具栏整行删掉**。

- **删除** `.embedded-list-tools`（`FeedLayoutShell.vue:701` 起的整块）与它的 CSS（`:904-912`、`:931-932`）。窄屏的 `mdi:menu` 抽屉入口（`:702-707`）**保留**——它管的是窄屏侧栏，不是这四件事，且窄屏没有顶栏可用。
- **左栏折叠入口撤除**（`AppSidebarView.vue`）：左栏顶部**不再有**折叠钮（它独占一行太占地方）。底层 `toggleSidebar`、48px 窄条视图与折叠偏好存储**保留**（窄屏等既有调用继续可用），只是左栏顶部没有这个入口。窄屏阅读层右上角那两颗小按钮里**也不放**折叠钮。
- **全部标记已读 → 列表面板标题行**（`ArticleListPanelView.vue` 的 `.panel-header`）：与刷新图标、范围指示、条数并列；`aria-label`「全部标记已读」；`markAllReadBlock` / `aria-disabled` / `aria-describedby` / `handleMarkAllRead` 整套拦截机制**原样搬过去**，MUST NOT 退化成原生 `disabled`。图标用 `mdi:check-all`（子集里已有）。
- **返回地图 → 左栏顶行的返回控件**（`AppSidebarView.vue`）：与「返回文件夹」**同一个控件**，按层级决定目标——
  - 在文件夹二级列表 → 「返回文件夹」（回一级，既有行为不变）；
  - 在阅读层一级列表 → 「返回地图」（关闭阅读层回到地图，用 `mdi:map`）。
  - 非阅读层（独立阅读页）→ 保持既有「返回全部文章」。
  - 控件的显隐条件 MUST 覆盖这三种状态；`handleReadingBack` 的分支随之扩展。
  - 顶栏控制条那个小地图图标**移除**（用户嫌隐蔽）。
- **退出收藏筛选改为「再点一次收藏」**：返回键已被「返回地图」占位，收藏是**筛选**不是层级，退出方式 MUST NOT 依赖返回键——收藏入口做成 toggle（再点一次取消 `favorite=true`），点「全部关注」同样复位。
- **切换深浅主题 → 首页顶栏控制条右端**（`HomeControlBar.vue`）：用 `ThemeToggle`（状态化 `aria-label`），**始终显示**——它是全局动作，且控制条本身就随产品主题。
  - 控制条是**首页**的组件，阅读层打开时它仍浮在最上面（实机确认），所以这个按钮在阅读层态下要能用。
  - 这**推翻了主 spec 的「顶栏不放主题切换」**（原意是主题切换只随阅读层）——本次把主题切换提到全局导航栏，`home-pipeline-map` 的「顶栏控制条与今日态势三态」与「双主题与控制条同色」MUST 一并 MODIFIED，写明新口径与原因。

### 左栏 IA（D2 / D3）

- h2「文件夹」（`:272`，embedded only）改「我的关注」；其下依次：收藏入口 → 关注标签小标题 → 全部关注 → 各标签。
- **收藏入口**复用既有 `favoritesClick` emit（`:48`）与 `handleFavoritesClick`（`FeedLayoutShell.vue:440-448`）——embedded 分支目前走 `favoritesOnly` ref（非 embedded 走 `selectedCategory='favorites'`），两条路径都指向 `favorite=true`，MUST NOT 引入第三套状态。
- 收藏与关注标签 MUST 用**不同图标**区分（`mdi:star` vs `mdi:heart-outline`），MUST NOT 共用一个心形图标。
- 顶部「全部/收藏」分段（`:220-226`）移除；**`favoritesOnly` 这个 ref MUST NOT 删**——它仍是非 embedded 分段的 modelValue 来源，且 `buildArticleFilters`（`FeedLayoutShell.vue:232`）用它决定 `favorite=true`。
- **返回键承接「回到全部」**（D2b）：左栏顶行的返回入口显隐条件 MUST 覆盖「在文件夹 / 关注标签 / 收藏 / 版块 视图下」，点它 MUST 回到全部文章（清掉 `favoritesOnly` / `selectedBoard` / `selectedCategory` / 关注标签选择）。没有它，收藏态就退不出。
- 「未分类」合并成一份：现状 `:273-282`（embedded，条件含 `!activeFolder`）与 `:407-413`（非 embedded，条件含 `activeFolder || (!embedded && uncategorizedFeeds.length > 0)`）是两份重复实现。挪进「分类」区后 MUST 只有一份渲染逻辑，条件覆盖两种模式与 `activeFolder` 两种状态。
- 「关注标签」小标题（`:283-286`）**两种模式都有**，本次不改它的显隐条件；只是它现在落在「我的关注」分区下。

### 范围指示（D4）

- 范围短语在 `FeedLayoutShell` 侧拼好，作为 prop 传给 `ArticleListPanelView`（它的 props 目前**不含** `selectedBoard` / `favoritesOnly` / `selectedWatchedTagId` / `watchedTags`）。
- 优先级：版块 > 关注标签 > 收藏 > 分类 / 源 > 全部（与左栏从上到下的层级一致）。
- 条数沿用既有 `props.total`（`paginationState.total`），**MUST NOT** 为这条另开请求。
- 显示形如「全部文章 2449」「收藏 · 215 篇」「关注 · RSI · 142 篇」；无标签名时（如未分类）用既有 `panelTitle` 文案。

### 控制条玻璃化（D5 / D6）

- 根元素换 `<AppGlassSurface as="header" class="home-control-bar" :data-control-theme="theme">`，**删掉**本地 `background: var(--bar-surface)` / `border` / `box-shadow`（否则与 `.app-glass-surface` 同特异性，靠产物顺序决胜 = 红线）。
- 保留 `border-radius: 16px`（控制条要圆角；坞用 `style="--glass-surface-radius: 0px"` 关圆角是另一处，别抄）。
- 显式 `font-family: var(--font-sans)`；`--bar-surface` 这个局部变量若别处还在用，MUST NOT 顺手删定义。
- 控制条浮在地图上（`inset: 16px 48px auto`），与底部坞不重叠，两处玻璃互不叠压。
- 可读性沿用上一轮口径：主/次文字对面板底 ≥ 4.5:1，弱化 ≥ 3:1。

### 折叠竖条气泡（D7）

- `.dock-controls`（`HomeForegroundDock.vue:137-147`）的 chevron 按钮加 `AppTooltip`，文案随 `collapsed` 变：「点击收起」/「点击展开」。
- 该按钮已有 `aria-expanded` / `aria-label`，保留。
- 气泡 MUST NOT 挤占四格内容：**展开态向上展开、折叠态向右展开**（实机实测：展开态向右会压住 01 格第一排 feed 图标）；MUST NOT 改 56px 列宽。
- 坞内既有两处 `AppTooltip` 用法（`:153-155`、`:180-190`）用 `:delay="400" multiline`——新气泡照抄形态。

### 读日报跳转（D8 / D9）

- 现状链路：Dock 04 格 `emit('open-report')`（**无载荷**）→ `HomeMap.openLatestDailyReport()`（`:346-348`，只取 `derived.latestReportDate`）→ `pages/index.vue:76-85` 打开 `HomeDailyReportLayer` 浮层。
- 改后：Dock 仍发 `open-report`；`HomeMap` 侧解析出 `{ boardId, date }`：
  - 数据已在首屏快照 `snapshot.overview.boards`（每行有 `boardId` + `reportDate`），**零额外请求**；
  - 配对规则 `boards.find(b => b.reportDate === latestReportDate)`（与 `HomeDailyReportLayer` 的兜底同口径）；
  - 配不到时回落到既有 `/daily-reports/today?date=`（`HomeDailyReportLayer.vue:29-48` 的既有分支），MUST NOT 新开端点；
  - 仍解析不出 → **留在首页 + 提示**（MUST NOT 跳空白页）。
- `pages/index.vue` 收到后 `router.push('/tags/<boardId>/<date>')`；不带 `lane`。
- `HomeDailyReportLayer`（首页内浮层）**保留组件与既有入口**——它还有别的调用方（如 ⑧ 站详情行带 `boardId` + `reportDate` 的 `open-daily-report`），MUST NOT 连带删掉。
- ⑩ 站（日报社）没有 boardId / date，**不动**。

### 图标子集（D10）

- `mdi:map` 不在 `front/app/assets/iconify-subset.json` 里 → MUST 走 `pnpm generate:icons` 重新生成（生成脚本会扫源码里用到的 mdi 名称）。
- 生成后 MUST 核验子集里确实有 `mdi:map`，且运行时零联网（不引 CDN）。

## 风险与边界

| 风险 | 处置 |
| --- | --- |
| 移除分段控件后用户不知道当前范围 | D4 的范围指示行补偿（实现期 MUST 落测试） |
| 「未分类」两份重复实现合并时漏条件 | 合并后 MUST 覆盖 embedded / 非 embedded × `activeFolder` / 非 `activeFolder` 四种组合，各有断言 |
| 控制条玻璃后与地图的对比度 | 实机双主题验（上一轮的口径：主/次 ≥ 4.5:1、弱化 ≥ 3:1），不达标 MUST 报契约修订，MUST NOT 私自调色 |
| 图标子集漏 `mdi:map` | 生成后核验 + `primitives-contract.test.ts` 现有守卫 MUST NOT 退化 |
| 读日报跳转拿不到 boardId | 兜底链已定（`today` 端点 → 留首页提示），MUST NOT 静默失败 |
| 独立日报页被误玻璃化 | 明确不做（D9） |

## 不做

见 `intent.md` 的 N1–N5 与 `ui-design.md` 的「明确不做」。
