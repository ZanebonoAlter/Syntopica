# 首页场景布局（地形高低 + 建筑间距）探索事实
> 待布局 change 建档后搬进它自己的 `explore-findings.md`。

<!-- pinned 2026-12-08T16:56:35Z -->

## 地形高程模型：height 是纯 z 阶梯，无 x 依赖、无站点高程表
<!-- goal: none -->

## 高程真源
`terrain.ts:24-32 height(x,z)` **完全忽略 x**，是 5 段 z 阶梯：
- z ≥ 6 → `QUAY_Y = 1.6`（港岸）
- z ∈ [2,6) → 4.0 → 1.6 的 smooth 缓坡（4 单位内降 2.4）
- z ∈ [-26,2) → `DECK_Y = 4.0`（加工台地，纯平）
- z ∈ [-32,-26) → 6.0 → 4.0 的 smooth 缓坡（6 单位内降 2.0）
- z < -32 → `TOWN_Y = 6.0`（城区/田野，纯平）

可调常量只有 3 个导出值 `QUAY_Y / DECK_Y / TOWN_Y` + 4 个**硬编码在函数体里的**带边界 `6 / 2 / -26 / -32`。**没有站点高程表**，也没有任何按 x 抬升的机制。
`terrain.ts:52 SLOPE_ROWS = [[-33,-32,-31.2,-31,-30.4,-30,-29,-28,-27,-26],[2,2.7,3,4,5,6]]` 是坡带逐格采样线，供 `zCuts()` 切面用。

## 全局落差
陆地可站范围 1.6 → 6.0，落差 **4.4**。远山 `uplands()`（`terrain.ts:388+`）另起一套：近山 base 8~12 + rise 22~44，远山 base 4~12 + rise 29~58，都从 `z=-122`（`LAND.back`）往北。

## 各点实测高程
港口(①②) 1.60｜台地带(③④⑤⑦) 4.00｜城区带(⑧⑨⑩⑥) 6.00｜坡 z=-29 → 5.00｜沙滩 1.60｜田野 6.00。

## ⚠️ 结构约束（改地形的最大风险）
`ground()` / `slab()` 的取样是 `sampledHeight(x0, za)`——**一个格子只取左前角那个点的 x 与 z**（`terrain.ts:104-118, 155-172`）。整条管线都建立在「height 与 x 无关」上（代码注释原话：「height 与 x 无关，x 方向按 step 走不会裂缝」）。一旦给 height 加上 x 依赖：
- x 方向必须逐格采样（cell 宽 min 2，`step` 默认 2，田野 `step:12`）；
- `coast()` 侧缘斜坡 / `quayWall()` / `beach()` / `chevrons()` 都直接调 `height()` 取点，也要一起改；
- `terrain.test.ts:56` 断言「同一多边形 step 1 与 step 2 在平地的采样高度一致」会立刻红（平地变成非平地）。
**便宜路线：不碰 height() 的 x 维度，改成「站点台地」模式**——⑥ 已有现成先例：`stationTower.ts:35-44` 用 `k.cyl('quayWall', x, gy-1, z, 10.6, 11.6, 4.2, 16)` 造了一个自抬 +3.2 的圆台地 + `k.addGeom('shoulder', ...rx: rampAngle)` 一条 8.4 水平跨度的坡道。同一套做法可以复制到其他站（方形台地 + 坡道 + 挡墙）。

**引用**：front/app/features/home/scene/terrain.ts:height、front/app/features/home/scene/terrain.ts:ground、front/app/features/home/scene/terrain.ts:slab、front/app/features/home/scene/terrain.ts:SLOPE_ROWS、front/app/features/home/scene/stationTower.ts:station06、front/app/features/home/scene/terrain.test.ts

<!-- pinned 2026-12-09T00:40:33Z -->

## 10 站站位/占地/间距数据画像 + 坐标双写
<!-- goal: none -->

## 10 站坐标/占地/间距画像（占地 = 主体+plinth+紧贴附属物的 AABB；gap = AABB 最短距离）

| 站 | (x,z) | 占地 AABB (x / z) | 地面高程 | 最近邻 | 心距 | 面净间隙 |
|---|---|---|---|---|---|---|
| ① 订阅源 | (-38, 9.6) | [-49.6,-25.3] / [5.1,14.1] | 1.60 | ② | 33.1 | 16.30 |
| ② 抓取码头 | (-5, 7.2) | [-9,11.1] / [5.6,9.2] | 1.60 | ③ | 30.1 | 7.95 |
| ③ 打标车间 | (22, -6) | [14,30] / [-10.2,-1.8] | 4.00 | ② | 30.1 | 7.95 |
| ④ 向量炉 | (46, -6) | [40,52.7] / [-10.5,-1.5] | 4.00 | ⑤ | **20.0** | **0.90** |
| ⑤ 标签库 | (66, -6) | [53.6,78.8] / [-10.2,-2] | 4.00 | ④ | **20.0** | **0.90** |
| ⑥ 文章搜索 | (26, -74) | [14.4,37.6] / [-85.6,-62.4] | 6.00（台地再 +3.2） | ⑩ | 32.7 | 12.40 |
| ⑦ 叙事工坊 | (105.8, -22.1) | [85.4,126.2] / [-26,-11] | 4.00 | ⑤ | 42.9 | 6.65 |
| ⑧ 日报 | (86, -45.5) | [79,93] / [-51,-40] | 6.00 | ⑦ | 30.7 | 14.00 |
| ⑨ 发现订阅源 | (22, -45.5) | [15.1,31.4] / [-49.5,-41.1] | 6.00 | ⑩ | **20.0** | **3.10** |
| ⑩ 读日报 | (42, -45.5) | [34.5,53.6] / [-50,-39.85] | 6.00 | ⑨ | **20.0** | **3.10** |

全部相邻对（gap < 16）：④⑤ 0.90｜⑨⑩ 3.10｜⑤⑦ 6.65｜②③ 7.95｜③④ 10.00｜⑥⑩ 12.40｜⑥⑨ 12.90｜⑦⑧ 14.00。

## 三个可指认的症结
1. **同一行同高程、等间距**：③④⑤ 全在 z=-6 / 高程 4.00，中心距 24/20；⑨⑩ 同 z=-45.5 / 高程 6.00，中心距正好 20。整排像摆格子。
2. **密度极不均匀**：④⑤ 只隔 0.90（④ 烟囱 x=52.7 vs ⑤ 西侧货箱 x=53.6）；⑨⑩ 隔 3.10；而 ①②、⑧ 与邻居隔 14~16。眼睛读到的就是「一处挤成一坨、一处空得发慌」。
3. **⑦ 是一条 40.8 宽的长板**独占东侧（x 85.4~126.2），⑥ 独占北侧 23 宽的圆台地；其余 8 站挤在 x∈[-49.6,78.8] / z∈[-50,14] 的两行里。城市重心明显偏西南。

## 坐标双写（改站位的成本）
`stations.ts:38-49 STATION_DEFS` 有 `x / z / pickRadius`，但**每个 builder 内部又各自写死一遍** local const：`stationsHarbor.ts:29-31 (x=-38,z=9.6)`、`:93 (-5,7.2)`、`:114 (22,-6)`、`:154 (46,-6)`、`:186 (66,-6)`；`stationTower.ts:34 (26,-74)`；`stationsTown.ts:18 (86,-45.5)`、`:70 (22,-45.5)`、`:175 (42,-45.5)`；`stationHall.ts:10 HALL {x0:86, bw:3.3, nb:12, z:-22.1}`（中心 105.8 是算出来的）。
→ **改一个站的坐标至少要改 2 处**（STATION_DEFS + builder 内 const），否则徽章锚点与几何错位。占地尺寸（plinth w/d）则完全没有表，全部散在 builder 里。

**引用**：front/app/features/home/scene/stations.ts:STATION_DEFS、front/app/features/home/scene/stationsHarbor.ts、front/app/features/home/scene/stationsTown.ts、front/app/features/home/scene/stationTower.ts、front/app/features/home/scene/stationHall.ts:HALL

<!-- pinned 2026-12-09T00:40:48Z -->

## 连接层坐标全硬编码 + 三类隐含间距假设（悬挑接货口/锚点遮挡/聚焦退让）
<!-- goal: none -->

## 连接层：全是绝对坐标字面量，改站位要逐个手改
1. **路网（`city.ts:220-250`）** 8 条路 + 3 块地坪 + 4 段小径，全是字面量：
   R3 港后货运 `(-16..84, -2..2)`｜R2 版块街 `(14..108, -14..-10)`｜R5 主干道 `(-240..320, -39..-32)`｜R8 北后场道 `(30..112, -57..-53)`｜V1 纵街 `(-18..-14, -32..9.4)`｜V2 `(36..39, -32..-14)`｜V3 东脊纵街 `(80.5..83.5, -53..2)`｜R1 港前路 `(-24..34, 9.4..11.4)`；
   地坪 `slab1 (10..78, -10..-2)` / `slab2 (44..130, -26..-10)` / `slab3 (14..108, -52..-39)`；
   ⑤→⑥ 小径 `(55.4..57.4, -64..-39)` + `(25.5..57.4, -64..-62)`。
2. **管廊 / 索道（`city.ts:28-36 FLOW_GEOMETRY`）** 5 段全绝对值：`trunk-tag a[29,-8.6]→FURNACE_RISER[41.2,-8.6]`、`trunk-embedding [49.4,-6.6]→[58.3,-6.6]`、`furnace-feed [41.2,-8.6]→[44.4,-5.4]`、`board-cable [70,-10.8]→[84.9,-14.6]`、`report-cable [104,-29.6]→[94.5,-40.1]`；加 `BOARD_ROPE`、4 个 `pipePortal`、4 组 `dock`+`gangway`（`85.25 / 92.95 / 104` 等）也全是字面量。
3. **流动体路径（`movers.ts:221-233 makeCurves`）** 船（`[-38.6,17.6]…[-5,12.4]…`）、货车（`[-2,0.7]…[25,0.9]…`）、送报车（`[86,-41]…[42,-37]…`）、⑤→⑥ 支线（`searchBranchPath`，`56.9/60.4/26.1` 一串）全是按当前站位手写的点；只有回流转角走 `routes.ts:TRUNK_POLYLINE`（`[22,-50] → [-62,55] → 港` 9 个点）。
4. **没有「站间距 ≥ X」的硬约束**，但有三类隐含假设：
   - **悬挑接货口**：HANDOFF 写死「⑦ 西端离东脊纵街 2.5、⑧ 南侧离主干道 1、⑤ 东北角离版块街 0.3」，所以接货口一律 `dock()` 悬挑在立面上、不落地不压路（`city.ts:151-170`）。站一挪，dock 的绝对 x 就要重算，否则悬挑片扎进墙或飞在半空。
   - **视线遮挡**：`buildCity.ts:206-224 visibleFrom/updateAnchor`——锚点被别的站 AABB 挡住就抬，最多抬 18（步长 3）。站距变近/变矮 → 徽章被抬起甚至顶到 18 上限（飘）。
   - **聚焦退让**：`cameraRig.ts:focusStationOrbit` 从 r=44 起，被挡就 ×1.25、第 4 次起再 `phi += 0.12`，最多 6 次；6 次都失败返回 false。已知反例写在 spec 里：⑩ 与 ④ 烟囱。缩间距 = 更多站点不出 44 的特写。
5. **⑦ 的高度梯度纪律**（`stationHall.ts:29-32` 注释 + HANDOFF）：「默认相机从南往北看，越靠南（靠镜头）的元素必须越矮」。给 ⑦ 加高或把前排抬起来会直接挡死后面的货架。

**引用**：front/app/features/home/scene/city.ts:buildCityTexture、front/app/features/home/scene/city.ts:FLOW_GEOMETRY、front/app/features/home/scene/routes.ts:TRUNK_POLYLINE、front/app/features/home/scene/movers.ts:makeCurves、front/app/features/home/scene/buildCity.ts:visibleFrom、front/app/features/home/scene/cameraRig.ts:focusStationOrbit

<!-- pinned 2026-12-09T00:41:04Z -->

## 布局相关的美术底线、相机默认机位、阴影随地形但薄片不抗坡
<!-- goal: none -->

## 布局必须守的美术底线（判据原话在 `openspec/specs/home-pipeline-map/spec.md:829-853` 「场景美术三尺度底线」）
与**间距 / 高程 / 遮挡 / 构图**直接相关的只有 5 条：
1. 近景（r ≤ 50）：「聚焦到任一站时该站 MUST NOT 被相邻建筑整块遮挡」；「建筑落地影在地面可读」。
2. 中景（r ≈ 165）：「**主体带占画面高度 ≥35%**」；「水面色域占画面 ≤ 1/2」。
3. 远景（r=330）：「徽章不淹没主体（远景 LOD）」；「地形边不露（陆/海延伸到雾或被远景遮）」。地形与岸线：「地形 MUST NOT 是零厚度薄板（前缘/侧缘 MUST 可见立面）」「岸壁立面与地形前缘土立面 MUST NOT 共面」「水陆之间 MUST 有沙滩过渡」「沙滩 MUST NOT 越出地形边界」。
4. 徽章：「徽章到建筑 SHALL 有引线或落点；非默认机位 MUST NOT 钉画面边缘或飘到天空」「被其他建筑遮挡的站…仍 SHALL 出徽章」「徽章互不压字」。
5. 「十站城市地图与拓扑」：**「各站坐标…以 HANDOFF.md §1 为唯一真源；实现 MUST NOT 另造一套坐标」** ← 改站位必须先改这条 requirement，否则直接违规。HANDOFF 现在躺在 `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/ui-prototype/coastal-daynight/HANDOFF.md`（站表在 §1，空间约束在 §1 末）。

## 业务红线
`docs/reference/flow/home-pipeline.md` 16 条里与布局有关的只有 **14（预算：≤600 draw / ≤12 万三角形 / DPR 2 / 缓冲 ≤3840×2160，每帧材质写 0）** 与 **15（4K 帧时间只在 Windows 验收）**；其余 14 条都是业务判据（含 13「海面渐变走 uniform」）。当前实测：archived change 记 **445 draws / 61.7k tris**，flow 文档 §14 记 458 draws / 6.1 万 → 加地形/加装饰的余量约 **+150 draws / +58k tris**。

## 相机与构图（布局改动的耦合点）
`cameraRig.ts:39-47 DEFAULT_ORBIT = { x:42, y:12, z:-22, r:160, yaw:0.35, phi:0.47 }`，fov 42°（竖屏 52°）→ 实际相机位约 `(90.9, 84.4, 112)`，从东南高空看西北。三条尺度：近景 r≤50（聚焦固定 44）/ 中景 r≈160 / 远景上限 r=330；`RADIUS_MIN=26`，`TARGET_X∈[-80,120]`、`TARGET_Z∈[-70,20]` ← **平移范围已经把相机锁在当前城区范围**，把城市往东/北扩就要一起放宽这两个 clamp，否则拖不到。
`cameraRig.test.ts:40` 断言 DEFAULT_ORBIT 六个数字全等（改机位必改测试）；`:122-151` 用**假包围盒**测聚焦，不受布局影响。

## 阴影会自己跟地形，但只在建城时算一次
`flush.ts:120-140`：每块落地影 y = `groundY(x,z) + 0.11`，`groundY` 就是 `height`（`buildCity.ts:150 flushKit(k, height, farBand)`）。**地形一变阴影自动跟着走**，不用手改；但 `applyHour`（`dayNight.ts:382-388`）只改 `scale` 与 `x/z` 位置，y 恒用 `sd.groundY`——若站体底下的地面从「纯平」变成「斜坡/台地边」，这张**水平薄片**会切进坡面（z-fighting / 半片埋地）。22 块落地影（①③②④⑤⑥⑦⑧⑨⑩ 各 1~3 块，`k.shadow(x,z,w,d,h)` 在 `geometry.ts:870`）全部有这个问题。

**引用**：openspec/specs/home-pipeline-map/spec.md、docs/reference/flow/home-pipeline.md、front/app/features/home/scene/cameraRig.ts:DEFAULT_ORBIT、front/app/features/home/scene/flush.ts:flushKit

<!-- pinned 2026-12-09T00:41:21Z -->
