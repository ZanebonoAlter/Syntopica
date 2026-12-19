<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline -->
<!-- diagrams: none(只挪了一个按钮、删掉坞最左那一列、给源图标加了点击，没有状态机也没有跨层回退，画出来跟现在一模一样) -->

## Why

前景坞左端那条 56px 控制列只放一枚折叠按钮，却让四个阶段格各少 14px 宽度、坞的最小宽度多出 56px；而 ① 文章格里的订阅源图标只能看不能点，想读某个源的文章得先开三栏阅读、再在左栏里找源。用户在一轮首页美术讨论里点了这两处（截图标注 + 第 3 点）。

## What Changes

- 折叠按钮从左端 56px 控制列移出，改成骑在前景坞**上沿正中**的把手；左端控制列删除，四格铺满整条坞，坞最小宽度随之下降。**BREAKING**（spec 契约：`home-pipeline-map` 明写「该竖条的 56px 列宽、四格布局 MUST NOT 变」）
- 读取失败时的全局重试入口跟着搬到把手旁，仍然是全坞唯一的全局重试入口；四格内 MUST NOT 各自多出重试。
- 坞高（展开 200px / 折叠 52px）、折叠偏好存储、气泡展开方向（展开态向上 / 折叠态向右）**不变**。
- ① 文章格里**正常源**的图标瓦片变成可点（同时进 tab 序列、带可访问名）：点击打开三栏阅读层，列表只看该源的文章。
- 报错源与「N 个源报错 →」**仍去设置页修源**，不开阅读层；瓦片悬停浮层保持只读预览不变（源名 / 状态 / 最近一跑 / 报错 / 近 24h 入库篇数）。
- 三栏阅读层自身结构与尺寸不动，只是多一个入口。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `home-pipeline-map`：
  - 前景坞：四阶段串行条 —— 左端控制列改为上沿正中把手，四格宽度与坞最小宽度随之变化
  - 前景坞：主动作归属与按钮强调 —— 全局重试入口的位置
  - 前景坞：hover 探究浮层 —— 瓦片由「MUST NOT 可点、MUST NOT 进 tab 序列」改为正常源可点
  - 前景坞折叠竖条补动态说明 —— 「56px 列宽 MUST NOT 变」一条改写为上沿把手形态
  - 三栏阅读层：容器与入口 —— 入口清单 +1（① 格正常源瓦片，带来源筛选）

## Impact

- 前端：`HomeForegroundDock.vue`（栅格 / 模板 / 折叠态）、`HomeDockArticles.vue`（瓦片可点 + 事件）、`HomeMap.vue`（`open-reading` 透传 payload）、`pages/index.vue`（`ReadingTarget` 已支持 `feedId`，实现时核）；单测 `HomeForegroundDock.test.ts` 里有精确 CSS 断言要跟着改
- 后端：无。无新端点、无轮询改动、不碰 `/api/poll`。
- 布局契约：`standard/frontend/layout.md` 登记的坞解剖 `56px | 4 × minmax(0,1fr)` 需同步更新。
- 明确不做：三维场景（线路 / 气泡 / 板块工位 / 建模 / 中景）、坞高与折叠偏好存储、三栏阅读层内部结构。
