<!-- 2026-12-09 终止归档：地形高低排布 + 建筑间距调研（含 ui-prototype 功能原型与 before/after 截图）完成后，用户判定本轮首页场景整改整体无必要、投入产出低，决定不进入实现，作为历史调研归档至 openspec/changes/archive/2026-12-09-rework-home-scene-terrain-and-spacing/。本 change 无 tasks、零代码实现，specs/home-pipeline-map 的 MODIFIED delta 未生效、未同步主规格（openspec/specs/home-pipeline-map/spec.md 保持现状），仅作历史调研记录，勿据此开发。姊妹 change rework-home-scene-cinematic-lighting（光影）同日一并终止归档。ui-prototype/shots 4 张零引用 before/after 截图已于归档前清理，调研文字与可运行原型代码（index.html / fixture.json / skeleton/）保留。 -->
<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline -->
<!-- intent: pinned -->
<!-- diagrams: full(站位/占地/垫高/旋转收敛成一张表后，如何扇出到 9 个 station builder、连接端点、路网、落地影 seeds、徽章锚点、流动体路径、相机 clamp；「改一处是否真的一处生效」是本 change 的核心风险，光看文字容易漏掉，画出来才看得清) -->
<!-- ui-prototype-kind: functional -->

## Why

用户看真实首页场景后的判词是**「主要还是地形高低排布，建筑间的距离把控」**（intent U1）。探索数据把这句话直接指认成四个可测量的问题：

- **地形只有三档台阶，且完全不看东西方向**：`terrain.ts:24-32 height(x,z)` 是 5 段 z 阶梯（港岸 1.6 / 加工台地 4.0 / 城区 6.0 + 两条坡带），**同一排的站高程差 = 0**，所以「高低」读不出层次。
- **间距从 0.9 到 16.3 乱跳**：④ 向量炉 与 ⑤ 标签库 净间隙 **0.90**（④ 烟囱 x=52.7 vs ⑤ 货箱 x=53.6），⑨⑩ 隔 3.10，①② 隔 16.30；⑤ 北缘与版块街路肩间隙 **0**（贴死）。
- **像摆格子**：③④⑤ 全在 z=-6、心距 24 / 20；⑨⑩ 同在 z=-45.5、心距正好 20；**10 栋站体一栋都没旋转**，全部轴对齐。
- **重心偏西南**：⑦ 叙事工坊 是 40.8 宽的长板独占东侧、⑥ 文章搜索 独占北侧，其余 8 站挤在 x∈[-49.6, 78.8]。

还有一个决定改动方式的前提：**现在没有参数化入口**。站坐标在 `stations.ts:38-49 STATION_DEFS` 有一份，9 个 builder 内部**又各写死一份**（改一个站至少改 2 处）；占地没有表，散在 10 个 builder 的 `plinth(...)` 里；管廊 5 段、索道 2 段、4 个门套、4 组栈桥、8 条路、3 块地坪、4 条流动体路径**全是绝对坐标字面量**。不先收敛，改布局就是 20+ 个文件手改 + 靠截图回归。

## What Changes

1. **地形：保留三档台地 + 每站单独垫高**（intent U3）。不加东西向起伏（`height` 仍与 x 无关，不动 `ground()/slab()` 的左前角采样与 `terrain.test.ts` 的 step 一致性假设）；层次来自「每站不一样高」，做法学 ⑥ 文章搜索 已有的自建台地先例（`stationTower.ts:35-44`，圆台地 + 坡道）。
2. **间距：按功能分组疏密**。相关站靠拢成组、无关站拉开；修掉三处贴死（④⑤ 0.90、⑨⑩ 3.10、⑤ 北缘贴路肩 0）；同排站心距不再相等。
3. **朝向：允许站体小角度旋转**（±8° 内）。`plinth` / 窗带 / 附属物 / 落地影 seeds / `pickRadius` / 徽章锚点一起跟。
4. **参数化收敛（前置工作）**：把站位 / 占地 / 垫高 / 旋转收敛到一张表，连接端点、路网、落地影 seeds、徽章锚点、流动体路径从它派生——让「改一处即生效」（intent G4）。
5. **连带重算**：徽章锚点（`buildCity.ts:206-224`，抬升上限 18）、聚焦遮挡退让（`cameraRig.ts:focusStationOrbit`，6 次失败返回 false）、相机 clamp（`TARGET_X ∈ [-80,120]`、`TARGET_Z ∈ [-70,20]`）、22 块落地影的 x/z/w/d、流动体路径点。
6. **spec 修订**：`home-pipeline-map` 里「各站坐标以 HANDOFF.md §1 为唯一真源，MUST NOT 另造」这条 requirement 要改——HANDOFF 是 2026-12-05 归档原型里的文件，且已与代码漂移（⑦ 西端文档 2.5 / 实测 1.9；⑤ 东北角文档 0.3 / 实测 0）。真源改为代码内的站位表。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- **`home-pipeline-map`**（`openspec/specs/home-pipeline-map/spec.md`）——三条 requirement 出 delta：
  - **MODIFIED「十站城市地图与拓扑」**：站坐标 / 占地 / 垫高 / 旋转的唯一真源从 `ui-prototype/coastal-daynight/HANDOFF.md` §1 改为代码内的**站位布局表**；站名集合（恰好 10 个）与数据流拓扑（主环 + 支线）不变。
  - **MODIFIED「场景美术三尺度底线」**：在近景底线里加**布局判据**——同排站高程不全相同、任意两站净间隙 ≥ 下限、同排站心距不全相等、至少半数站体带非零旋转；「聚焦到任一站不被相邻建筑整块遮挡」保留并按新站位重测。
  - **MODIFIED「场景美术性能约束」**：预算表不变（≤600 draw / ≤12 万三角 / 每帧写 0 / 缓冲 ≤3840×2160）；加一条场景——布局改动后垫高台地与旋转落在既有合批桶内，MUST NOT 新增 draw call 与每帧材质写。

站名徽章、站点层条件表、诊断归属、前景坞、停机画面通道等 requirement **不动**（布局只改几何，不改徽章语义与业务判据；intent N5）。

## Impact

- **改动面**：`terrain.ts`、`stations.ts`、9 个 station builder（`stationsHarbor.ts` / `stationsTown.ts` / `stationTower.ts` / `stationHall.ts`）、`city.ts`（路网 / 地坪 / `FLOW_GEOMETRY` / `FURNACE_RISER` / `BOARD_ROPE` / `pipePortal` / `dock`+`gangway` / `quayWall`）、`routes.ts:TRUNK_POLYLINE`、`movers.ts:makeCurves`、`cameraRig.ts`（`DEFAULT_ORBIT` + clamp）、`buildCity.ts`（徽章锚点）、`flush.ts`（落地影 seeds）、`geometry.ts`（shadow 形状 / 旋转）。
- **会红的测试**：`cameraRig.test.ts:40`（`DEFAULT_ORBIT` 六个数字全等）、`terrain.test.ts`（5 点高程 + 单调性；本方案只加站点垫高时是否触碰需在 design 确认）。其余场景测试（`flowSemantics` / `movers` / `useHomeScene` / `cameraRig` 聚焦用例）用假包围盒或自洽曲线，不受布局数值影响。
- **预算**：红线 14（≤600 draw call / ≤12 万三角形 / DPR 2 / 缓冲 ≤3840×2160）。当前 445 draws / 61.7k 三角形，余量约 +150 / +58k；垫高台地与旋转在同一合批桶内，不增加 draw call。
- **并行冲突**：`rework-home-scene-flow-semantics` 正在 implement 且拥有 `movers.ts`（实体造型 + 三态门控），而布局必须重算 `movers.ts` 的手写路径点 → **本 change 先走 planning，实现排到它归档之后**（intent N7）。
- **不做**：东西向地形起伏（N1）、光照 / 昼夜 / 材质（N2）、流动体造型与路段语义（N3）、场景配色归属（N4）、徽章语义与顶栏判据（N5）、树莓派帧率承诺（N6）。
- **验收（major）**：真实场景截图对照（默认机位 + 逐站聚焦）+ `ui-verification/report.md` 双视口（1440×900 / 1920×1080）；三条美术底线重测——聚焦到任一站不被相邻建筑整块遮挡、主体带占画面高度 ≥35%、徽章不淹没主体且互不压字。
