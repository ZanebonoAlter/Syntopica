<!-- quant-claims: none -->

# rework-home-scene-modeling-and-midground · 设计

## Context

动机见 `proposal.md`「Why」；行为契约见 `specs/home-pipeline-map/spec.md` 的两条 MODIFIED requirement；视觉与交互契约见 `ui-design.md`（D1–D9）与已批准原型 `ui-prototype/index.html`。

本 change 是**纯几何 / 摆放改动**：不读接口、不写状态、不加轮询、不新增调色板角色、不新增可点物件。实现前必读的现状代码事实：

- **⑥ 塔台**（`scene/stationTower.ts`）：`x=26, z=-74, gy=TOWN_Y(6), ty=TOWN_Y+3.2=9.2`；台地挡墙 `cyl('quayWall', x, gy-1, z, 10.6, 11.6, 4.2, 16)` + 草盘 `cyl('grass2', x, ty-0.12, z, 10.5, 10.5, 0.14, 16)`；坡道 `addGeom('shoulder', BoxGeometry(3, 0.34, hypot(rampRun, rise)), { x: 27, y: …, z: -61.7 - …, rx: rampAngle })`（`rampRun=8.4`）；平台 `box('shoulder', 27, ty-0.08, -68, 3, 0.1, 4.4, { ink: false })`（顶面 9.22 = 草盘顶面，**共面**）；雷达 `cyl('stone', rx, ty, rz, 1.5, 1.8, 1.7, 10)` + `addGeom('plaster', new T.IcosahedronGeometry(2.1, 0), …)`（`rx=32.6, rz=-70.4`）；围栏 20 根 `curb`（半径 9.7），`if (Math.abs(a - Math.PI / 2) < 0.42) continue` 留南口；**十站里唯一没有基座的站**（其余九站用 `terrain.ts:475 plinth()`，`base` 角色、高 0.45）。
- **树**（`scene/terrain.ts:487 tree(k, x, z, s, kind?, lift?)`）：`kind ?? k.pick([...])` + `k.rnd()` 转角 → **给了 `kind` 消耗 1 次 `k.rnd()`，没给消耗 2 次**；落脚 `surfaceY(x, z, lift, k.surfaces)`。全城 163 棵手摆树都在 `city.ts:209-396`，其中 **20 棵落硬面**（slab3 13 = `:266` 的 6 + 行道树 x=60/69/87/96/105 的 5 + `(54.6,-42.2)`/`(56.8,-46.6)` 2；slab2 5 = `:386` x68.5…77.7 z−24.6…−23.7；V3 路面 2 = `(81.68,-28.08)`/`(81.45,-28.08)`）。
- **硬面登记**：`SurfaceIndex`（`terrain.ts:182`）只有 `add` / `liftAt` / `size`，`items` 是 private；`road()` / `path()` / `westRefluxElbow()` 会 `k.surfaces.add(...)`，但**三张水泥地坪是 `ground(k, 'slab1'|'slab2'|'slab3', …)` 铺的、不进 SurfaceIndex**（`city.ts:237-239`：slab1 x10…78 z−10…−2；slab2 x44…130 z−26…−10；slab3 x14…108 z−52…−39）。
- **回流道**：`terrain.ts:400 westRefluxElbow()` 是 L 形（东西段 x −64…30 / z −57…−53，与 R8 `road(k,'road',30,112,-57,-53)` 共线；南北段 x −64…−60 / z −53…5.4）+ `city.ts` 的港前段 `road(k,'road',turnWest,-44,5.4,9.4)`（`turnWest = -64 - ROAD.shoulder`）+ 北侧连接段 `road(k,'road',20,24,-55,-50,1)`；路线 `routes.ts` `TRUNK_POLYLINE` / `TRUNK_ARROW_SEGMENTS`，`movers.ts:229` `trunk: path3(T, TRUNK_POLYLINE, surfaceAt)`；`city.ts:264` 用 `TRUNK_ARROW_SEGMENTS` 铺 `chevrons`。西田块 x −200…−33、z −96…−64 与 −64…−42（`city.ts:268-276`）被东西段 x −64…−33 与南北段 z −53…−42 切过。
- **`k.rnd()` 是共享固定种子序列**：实跑 seed after texture = 3345488643；少调一次 `tree()` 后面的货箱堆 / 云 / 点景船会变脸。

## 决策与实现映射

| ID | 改动 | 文件 / 位置 | 要点 |
| --- | --- | --- | --- |
| D1 | 删坡道与平台 | `scene/stationTower.ts` | 删坡道 `addGeom('shoulder', BoxGeometry(3, 0.34, hypot(rampRun, rise)), …)` 与平台 `box('shoulder', 27, ty-0.08, -68, 3, 0.1, 4.4, …)`；`rampRun` / `rise` / `rampAngle` 若无其他引用一并删；台地顶面只剩草盘 |
| D2 | 围栏整圈 | `scene/stationTower.ts` | 删 `if (Math.abs(a - Math.PI / 2) < 0.42) continue` |
| D3 | 圆台基座 | `scene/stationTower.ts` | `k.cyl('base', 26, TOWN_Y + 0.02, -74, 12.4, 12.4, 0.45, 24)`（`base` 角色、高 0.45 与 `plinth()` 一致；台地是圆的所以不用矩形）；不抬升台上物件 |
| D7 | 抛物面天线 | `scene/stationTower.ts` + `scene/animate.ts` | 删 `IcosahedronGeometry(2.1, 0)` 球罩；保留 `stone` 石座；加 `iron` 支架 + `k.dyn('plaster', new T.LatheGeometry(抛物线点列, 24), dish2, false)` 碗（开口朝上、仰角 ≈ 35°）+ 馈源；`TowerParts` 增 `dish2: Group`（**独立 group**：现有 `dish` 原点在控制屋，不能塞进去）；`animate.ts` 加 `tower.dish2.rotation.y = (anim * Math.PI) / 4` |
| D8 | 删 ⑤→⑥ 小径 | `scene/city.ts:374-377` | 四次 `path()` 全删；连带删只依附该小径的斑马线 / 虚线；`movers.ts` 的 `searchBranch` 轨迹暂留草地上（载体改空中归 `rework-home-transport-and-board-bays`）；`city.ts:263` 的「阅览室 → 咨询处」保留；`path()` 不消耗 `k.rnd()` |
| D9 | 回流道改走 R5 | `scene/terrain.ts` `westRefluxElbow()`、`scene/city.ts`、`scene/routes.ts` | 见「回流道改线」 |
| D4 | 树不落硬面 | `scene/terrain.ts`（硬面查询）+ `scene/city.ts`（20 棵坐标） | 见「树避让」 |
| D5 | 中景加密 | `scene/city.ts`（新 `midground(k, rng)`） | 见「中景加密」 |
| D6 | 预算 | 实测记入 review | 默认机位 `renderer.info.render.calls` / `.triangles`（临时探针取数，不进产品代码），改动前后各记一次 |

## 关键实现细节

### 树避让（D4）

- **硬面清单 = 两部分**：① `SurfaceIndex` 覆盖查询——给它加一个**只读**方法（如 `covers(x, z, margin = 0): boolean`，遍历 `items` 判矩形带余量），**不改 `liftAt` / `surfaceY` 语义**（把 slab 登记进 SurfaceIndex 会连带改落脚高度，风险大，不做）；② `city.ts` 里三张 slab 的显式矩形常量（slab1 / slab2 / slab3，与 `ground()` 调用同源，改一处即可）。
- **余量**：树冠半径 + 路缘（`ROAD.curb` 0.26 / `ROAD.shoulder` 0.62）→ 树心距硬面矩形边界 ≥ 1.0。
- **20 棵写死新坐标**（不进随机），落在最近软地；`lift` 从 `LIFT.plaza` 改回默认草地；其余 143 棵坐标与 `k.rnd()` 调用次数**一律不动** → 共享序列不变。
- **挪位禁区**：站体包围盒、⑥ 台地（基座半径 12.4 + 余量）、岸线 / 海面、既有树占位（间距 ≥ 2.5）；优先草坡 / 路旁绿地，不放田块正中。
- **单测**（新增，落在 `front/app/features/home/scene/`）：① 所有手摆树坐标都不落硬面清单（含余量）；② 树总数仍 163；③ 改动前后 `k.rnd()` 末值一致（seed 不变）。

### 中景加密（D5）

- 新增 `midground(k, rng)`，`rng` 用**独立种子** PRNG（不复用 `k.rnd()`）→ 后面货箱堆 / 云 / 点景船不变脸。
- 只用既有原语与角色：`tree()`、`ground(k, 'field1'|'field2'|'field3', …)`、`k.box('plaster'|'brick', …)` + `k.gable(roofRed|roofGrey|roofGreen|roofMetal, …)` + `k.facadeDoor` / `k.facadeWindow`（复用 `city.ts:277-293` 农舍变体）、`k.box('curb', …)` 围栏、`road()` 外延道路（自动登记 surface）。
- 落位范围：默认机位视野梯形内优先（z=−122 处可见 x −204…145、z=−64 处 x −138…137、z=−42 处 x −113…134）；**东侧 x>126 暂不落**（等 `rework-home-transport-and-board-bays` 定工位上限）。
- 不得压：既有路 / 地坪 / 站体 / ⑥ 台地 / 岸线 / 既有树；新增物件不可点、无 hover、无 tooltip。

### 回流道改线（D9）

- `westRefluxElbow()`：删东西段（`slab(k,'road', west, east, north, join, …)` 与其外露路缘）；南北段改为 z 从 **R5 南缘 −32** 到 `south` 5.4，沿用既有「只铺外露路缘、不留横穿开口的侧壁」写法；**路口处 R5 南侧路缘不得横穿开口**（R5 路面顶 `LIFT.road` 高于 shoulder / curb 层，南北段路面从 R5 路面边缘起即可盖住；实机拉近确认）。
- `city.ts`：删北侧连接段 `road(k,'road',20,24,-55,-50,1)`；R8 西端（x=30）补一条横跨路宽的收口（`road()` 只沿长轴长路缘，两端是开口）。
- `routes.ts`：`TRUNK_POLYLINE = [[17.4,-41.7],[17.4,-36.8],[-62,-36.8],[-62,-6],[-62,7.4],[-46,7.4]]`（起点 = ⑨ 回流口 `stationsTown.ts:127` 的 `(17.4, -41.7)`）；`TRUNK_ARROW_SEGMENTS = [[[17.4,-36.8],[-62,-36.8]], [[-62,-32],[-62,6]], [[-62,7.4],[-46,7.4]]]`。
- `movers.ts` 的 `trunk: path3(T, TRUNK_POLYLINE, surfaceAt)` 不改（只换点列）；R5 上 x ≤ 17.4 无其他动件（送报车 `curves.paper` 只在 x 42…86 跑 z −36.8 / −34.6）。
- 旧路线走廊（x −64…30、z −57…−53）变回草地：`k.surfaces` 不再登记该矩形 → 实机扫一遍确认其上无物件悬空 / 半埋。

## 核心逻辑（伪代码）

```ts
// 1) 硬面判定与树挪位（terrain.ts / city.ts）
const HARD_MARGIN = 1.0
const SLABS = [{ x0: 10, x1: 78, z0: -10, z1: -2 }, { x0: 44, x1: 130, z0: -26, z1: -10 }, { x0: 14, x1: 108, z0: -52, z1: -39 }]
const isHard = (k: GeoKit, x: number, z: number) =>
  SLABS.some(r => x > r.x0 - HARD_MARGIN && x < r.x1 + HARD_MARGIN && z > r.z0 - HARD_MARGIN && z < r.z1 + HARD_MARGIN)
  || k.surfaces.covers(x, z, HARD_MARGIN)          // 新增只读方法，不动 liftAt / surfaceY

const relocate = (k: GeoKit, x: number, z: number): [number, number] => {
  for (let ring = 1; ring <= 12; ring++)             // 螺旋向外找最近软地
    for (const [dx, dz] of ringOffsets(ring))
      if (!isHard(k, x + dx, z + dz) && !forbidden(k, x + dx, z + dz)) return [x + dx, z + dz]
  throw new Error('no soft ground')
}
// 20 棵硬面树：新坐标写成显式常量表（= relocate 的结果），lift 改回草地；
// 其余 143 棵坐标与 k.rnd() 调用次数不动 → 共享序列不变

// 2) 中景加密（独立种子，不碰 k.rnd()）
const rng = mulberry32(0x5eed)
midground(k, rng)   // 树林簇 / 田埂 / 村落 / 围栏 / 外延道路；落点先过 isHard 与禁区判定

// 3) 回流道改线（terrain.ts / city.ts / routes.ts）
westRefluxElbow(k)  // 删东西段；南北段 z: -32 → 5.4；只铺外露路缘
// city.ts：删 road(k,'road',20,24,-55,-50,1)；R8 西端补收口
TRUNK_POLYLINE = [[17.4,-41.7],[17.4,-36.8],[-62,-36.8],[-62,-6],[-62,7.4],[-46,7.4]]

// 4) ⑥ 塔台（stationTower.ts / animate.ts）
// 删坡道 addGeom 与平台 box；围栏去掉南口 continue
k.cyl('base', 26, TOWN_Y + 0.02, -74, 12.4, 12.4, 0.45, 24)      // 圆台基座
// 删 Icosahedron 球罩；dish2 = 支架 + LatheGeometry(抛物线点列, 24) 碗 + 馈源
animate: tower.dish2.rotation.y = (anim * Math.PI) / 4
```

## 风险与回退

| 风险 | 缓解 |
| --- | --- |
| 实机走查回流（首轮 5 条，tasks 5b） | 天线壳厚（闭合 Lathe profile）；围栏横杆（`curb` 两根连通柱）；V3 旁路灯外挪到 x 85.4；回流道箭头改虚线（`TRUNK_DASH_SEGMENTS`，全城统一）；G 排树让开 ⑦ 站房（跳过时补 3 次 `k.rnd()`，树 163 → 162） |
| 改树 / 删路扰动 `k.rnd()` → 后面货箱 / 云 / 船变脸 | 树只改坐标不改调用次数；中景用独立种子；单测断言 seed 末值不变 |
| 回流小车新路线与送报车抢道 | 送报车只在 x 42…86；回流走 x ≤ 17.4 的 R5 北侧车道；实机看 30s 无重叠 |
| 路口路缘横穿开口 | 实机拉近看 ⑨→R5 与 R5→南北段两个路口 |
| 删路后其上物件悬空 / 半埋 | 删完实机扫旧路线走廊（x −64…30、z −57…−53） |
| 预算超 600 / 12 万 | 同 role 合批只涨三角；实测前后对比，超了先砍中景密度 |
| 树莓派帧率不可作为验收 | 红线 15：只验加载完成 + 可交互；4K 帧时间留给 Windows 实机 |

## 不做

远景与默认机位；其他运输线路（船 / 货车 / 送报车 / 索道 / 管线）、气泡 / 板块工位 / 底栏；不预留停机坪或空中通道（归 `rework-home-transport-and-board-bays`）；不改 `city.ts:263` 小径；不新增调色板角色 / 贴图 / 外部模型 / 全屏半透明层。
