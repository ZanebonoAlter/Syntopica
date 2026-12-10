# proposal：阅读层信息架构 + 首页 chrome 调整

<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline, reading -->

## 为什么

`rework-glass-panel-visual` 把首页与阅读页的**表面**换成了玻璃 HUD，用户验收时认可了这个方向，但当场指出五处仍不顺手的地方：阅读层顶栏一排文字按钮挤占空间、左栏「文件夹」区名不副实（里面装的是关注标签）、首页控制条与整体视觉不同源、四格左侧折叠竖条突兀、「读日报」被首页导航栏挡住影响阅读。

这些都不是「表面好不好看」的问题，而是**信息架构、控件形态与导航行为**的问题，超出原 change 的范围，故另开本 change。

## 改什么

### 1. 阅读层顶栏改 icon 形态（G1）

阅读层顶栏现有三类动作：左端「折叠文件夹」「全部已读」，右端「切换主题」「返回地图」。改为：

- 全部换成 `mdi:*` icon 按钮，**hover 时展开文字气泡**说明全名（「折叠左栏」「全部标记已读」「切换深浅主题」「返回地图」）。
- 文案不出现在按钮本体上，顶栏高度随之收窄。
- **必须保留**：hover 与键盘聚焦都能拿到全名（`aria-label` + 可见/可访问的气泡），MUST NOT 只做鼠标 hover。

### 2. 左栏第一分区改名「我的关注」+ 收藏移入（G2）

现状：embedded 左栏第一分区 h2 是「文件夹」，其下只有「未分类」按钮，紧跟着才是「关注标签」子区；收藏则是**顶部「全部 / 收藏」分段**里的一项。

改后：

- 第一分区 h2 改「我的关注」，内容为：收藏入口 + 关注标签（全部关注 + 各标签）。
- 顶部的「全部 / 收藏」分段**移除**（收藏已有更明确的位置）。
- 「未分类」入口 MUST NOT 消失——它是 embedded 下未分类订阅源的唯一入口，需挪到「分类」区（该区底部同类块目前只对非 embedded 渲染，需放开）。

### 3. 首页控制条与整体同源（G3）

`HomeControlBar.vue` 现在的背景是 `--color-bg-elevated`（editorial `#f5f0e6` 奶油），且**未声明 font-family**（继承 Tailwind 默认系统栈）。改为冷白玻璃 / 冷白不透明 + 显式 `var(--font-sans)`，与前景坞同源。MUST NOT 改全局 `--color-bg-*` 取值。

### 4. 四格左侧折叠竖条补动态说明（G4）

该竖条是 `.dock-track` 的 grid 第一列（56px），折叠开关已有 `aria-expanded` / `aria-label` 但**无 tooltip**。补：hover 展开动态说明文字（展开态「点击收起」/ 折叠态「点击展开」），复用仓内既有的 `AppTooltip` 用法（坞内已有两处）。MUST NOT 改变竖条的 56px 宽度与四格布局。

### 5. 「读日报」跳独立阅读页（G5）

现状：首页 04 日报格点「读日报」→ `open-report` → `pages/index.vue` 打开 `HomeDailyReportLayer` 浮层（带首页顶栏）。

改为跳到**独立阅读页** `/tags/<boardId>/<date>`（可带 `?lane=`）——该路由已存在，渲染 `DailyReportDeskShell` → `DailyReportReader`，**全屏独立、无全局导航**。

需要：先解析出「版块 id + 日期」（复用 `HomeDailyReportLayer.vue:30-53` 已有的组合逻辑：boardId+date / boardId→最近一期 / date→today / 兜底 overview 最新），再 `router.push`。

MUST NOT 改日报内容渲染与 tags 控制台界面本身。

## 验证

- 组件测试：顶栏 icon 化的可访问名称、hover/聚焦气泡；左栏分区改名与收藏入口；控制条字体与背景 token；折叠条提示文案；读日报跳转的路由参数。
- 人工 / agent-browser：走通「首页 → 点读日报 → 独立页」「首页 → 点读文章 → 阅读层顶栏 hover」「左栏收藏筛选」「四格折叠条 hover」「控制条双主题」五条路径，1440×900 与 1920×1080 双视口。

## 不做

见 `intent.md` 的 N1–N5。
