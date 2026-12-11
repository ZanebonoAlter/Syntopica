<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- constraint-domains: home-pipeline -->
<!-- intent: pinned -->
<!-- diagrams: none(只改浮层挂点与轨道填充起点的呈现层参数，不改任何流程/数据链路/架构拓扑，无图可画) -->

# Proposal: 首页前景坞两处读数修正（待修托盘浮层 / 日报实墨段起点）


## Why

首页前景坞有两个「读数与图形对不上」的小毛病，用户当场指出：

1. **① 文章格的待修托盘一 hover 就糊住半个首页**：托盘把全部报错源塞进**一只**浮层（`pendingDetail` 用 `\n` 拼完所有源的报错），4 个源的长报错叠加后浮层高过坞本身、盖住 02/03/04 三格。用户的期望是「指哪个展示哪个」——悬停单个报错图标只看这一个源。
2. **④ 日报轨道的实墨段起点写死在轨道中间**：`.report-route__fill` 用 `left: 8%` 内缩，实墨段左侧永远留一截灰（1440 下约 21px、2000 下约 33px 会随宽度变化），读起来像「黑色进度条长度是写死的」，与轨道左端、与「今天 状态」那一行都对不上。

两处都违反「数字/图形长在图上且自洽」的既有纪律（`home-pipeline-map`「前景坞：四阶段串行条」），改的是呈现契约而不是数据口径。

## What Changes

- **待修托盘浮层拆分**：托盘内**每个**报错源图标各自一枚 `AppTooltip`，内容 = 该源的 `detail(feed)`（源名 / 状态 / 最近刷新 / 报错 / 近 24h 入库）；托盘容器保留一枚汇总浮层，只写「N 个源待修 · 悬停图标看单个报错」。MUST NOT 再拼接全量报错列表。
- **实墨段起点归零**：`.report-route__fill` 从 `left: 8%` 改为 `left: 0`，`fill` 计算同步从 `nowPosition - 8` 改为 `nowPosition`（已出报时 `duePosition`），保证「起点 = 轨道左端」「终点 = 现在锚点（信件 / 投递口）」同源。节点位置（投递口 52% / 末班 84%）与信件公式（`8 + 44 × now ÷ due`）**不动**，避免牵动已验收的寄信语义。
- **spec 同步**：`home-pipeline-map` 修改「前景坞：hover 探究浮层」（托盘浮层契约），新增「前景坞：寄信轨道的实墨段与轨道同源」（起点/终点口径）。

不做：托盘容量策略（仍不横向滚动、溢出仍靠 `+N`）、报错数据来源与后端口径、坞高与折叠行为、节点百分比与信件心跳动效。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `home-pipeline-map`：①待修托盘的 hover 浮层从「整托盘列全部报错」改为「单图标只出该源明细 + 托盘一行汇总」；④寄信轨道新增「实墨段从轨道最左端起步、右端与现在锚点同源」的明确要求。

## Impact

- **前端（唯一改动面）**：`front/app/features/home/components/HomeDockArticles.vue`（托盘浮层拆分）、`front/app/features/home/components/HomeStepBar.vue`（实墨段起点与 `fill` 计算），以及 `front/app/features/home/components/HomeForegroundDock.test.ts` 的增量断言。
- **后端零改动**：`snapshot.feeds.items[]` 的 `refreshStatus` / `refreshError` 字段已够用。
- **用户可见**：悬停某个报错图标只弹这一个源的报错（不再遮住三格）；日报轨道的黑色实墨段从轨道最左端起画，和信件位置、投递口节点对齐。
- **兼容/降级**：无需数据迁移、无接口变更；旧行为（整托盘全量浮层）不做开关保留。
