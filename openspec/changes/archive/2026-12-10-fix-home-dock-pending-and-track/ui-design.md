<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约：首页前景坞两处读数修正

范围只在既有两个主视觉内部调整呈现，**不新增结构、不改布局模式、不动坞高与折叠**。

## 入口与变更

- **入口不变**：首页 `/` → 前景坞（四阶段串行条）；展开态。
- **① 文章格**：待修托盘的结构不变（同高 32px 凹槽、图标降饱和 + 右上红点、右端「待修 N」）。变更只在浮层：托盘内每枚图标各自绑定 `AppTooltip`（内容取该源的 `detail(feed)`），汇总浮层改挂在右端「待修 N」标签上——两者是兄弟节点，**不嵌套**（嵌套 trigger 实测会在悬停图标时同时弹出两层并互相压字）。
- **④ 日报格**：轨道结构不变（淡墨底线 2px、实墨段 3px、投递口 / 末班节点、信件、邮筒、叠纸、邮戳）。变更只在实墨段左端：从轨道最左端起画，不再内缩 8%。

## 受影响状态

| 状态 | ① 待修托盘 | ④ 实墨段 |
| --- | --- | --- |
| success | 无报错源 → 托盘不出现，行为与现状一致 | 未到点：实墨 0 → 信件；已出报：0 → 投递口 |
| 有报错源（attention / halted） | 托盘出现；悬停单个图标 → 该源一枚浮层（≤ 5 行，不跨格） | 不变判据，只改起点 |
| refreshing（扫光） | 扫光仍在托盘层；悬停图标仍出该源浮层 | — |
| loading / 段缺失 | 浮层内容缺项照旧（拿不到的不列，不造 0） | 日程缺失 → 不出轨道（现状） |
| error（AI 未配） | — | 整条 40% 不透明不变 |
| overdue / failed | 返回戳不变 | 实墨 0 → 信件（退回戳在同一位置） |
| empty（无源） | 整格走空态，不出托盘 | — |

## 复用组件与布局模式

- 布局模式沿用前景坞既有 `dock` 格内布局，**零新增布局模式、零新增栏宽**。
- 复用：`AppTooltip`（`delay=400`、`multiline`）、`FeedIcon`、`.dock-source-tile--pending`、`.report-route__fill`。
- 不新增颜色 token、不新增基础组件；`primitives-contract` 基线不上升。
- 视口：1440×900 与 1920×1080 下浮层宽度沿用 `AppTooltip` 既有 `max-width`（此前 4 条长报错叠加才会高过坞，拆单后不再出现）；实墨段两端在两种视口下都与轨道端点和信件对齐。

## Data Provenance

- ① 浮层内容：`snapshot.feeds.items[]` 中 `refreshStatus === 'error'` 的源——`title` / `refreshStatus` / `lastRefreshAt` / `refreshError`；`近 24 小时入库 N 篇` 取自 `snapshot.ingestStats.feeds[]`（缺失则整条不列）。
- ① 托盘汇总：`errorFeeds.length`（与右端「待修 N」同源）。
- ④ 实墨段：`nowPosition`（服务器时间 → 0..90 映射）、`duePosition = 52`、`state === 'out'`；不引入新字段。

## 验收映射

- 组件测试：`front/app/features/home/components/HomeForegroundDock.test.ts`——① 托盘内每枚 `[data-testid="pending-tile-tooltip"]` 只含本源的报错、悬停「待修 N」标签才出汇总、托盘容器不作为浮层宿主；② `.report-route__fill` 的样式为 `left: 0` 且 `width` = 信件/投递口百分比。
- 实机：`ui-verification/report.md` 两条目——悬停 4 个报错图标各自只弹一条；2000 宽视口下实墨段左端与轨道左端重合、右端压在信件中心。
