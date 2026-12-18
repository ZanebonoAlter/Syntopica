## 1. ⑥ 塔台：删坡道 / 平台、围栏整圈、圆台基座、抛物面天线 → G1

- [x] 1.1 `scene/stationTower.ts`：删坡道 `addGeom('shoulder', BoxGeometry(3, 0.34, hypot(rampRun, rise)), …)` 与平台 `box('shoulder', 27, ty - 0.08, -68, 3, 0.1, 4.4, …)`；`rampRun` / `rise` / `rampAngle` 无其他引用则一并删；验证：台地顶面只剩 `cyl('grass2', …)` 草盘，文件内不再出现 `rampRun`
- [x] 1.2 `scene/stationTower.ts`：围栏删掉 `if (Math.abs(a - Math.PI / 2) < 0.42) continue`，整圈 20 根；验证：源码守卫 / 单测断言 20 根 `curb` 全部生成
- [x] 1.3 `scene/stationTower.ts`：补圆台基座 `k.cyl('base', 26, TOWN_Y + 0.02, -74, 12.4, 12.4, 0.45, 24)`；验证：角色 `base`、高 0.45 与 `plinth()` 一致（不抬升台上物件）
- [x] 1.4 `scene/stationTower.ts` + `scene/animate.ts`：删 `IcosahedronGeometry(2.1, 0)` 球罩，保留 `stone` 石座；加 `iron` 支架 + `k.dyn('plaster', new T.LatheGeometry(抛物线点列, 24), dish2, false)` 抛物面碗（开口朝上、仰角 ≈ 35°）+ 馈源；`TowerParts` 增 `dish2: Group`（独立 group，不塞进现有 `dish`）；`animate.ts` 加 `tower.dish2.rotation.y = (anim * Math.PI) / 4`；验证：单测断言无 `IcosahedronGeometry`、`dish2` 存在且随 anim 转动

## 2. 植被：硬面清单 + 20 棵重落位 → G2

- [x] 2.1 `scene/terrain.ts`：`SurfaceIndex` 加**只读** `covers(x, z, margin = 0): boolean`（遍历 `items` 判矩形带余量，**不动 `liftAt` / `surfaceY` 语义**）；`scene/city.ts` 导出三张 slab 的矩形常量（与 `ground(k, 'slab1'|'slab2'|'slab3', …)` 同源）；验证：`terrain.test.ts` 既有 `surfaceY` / `liftAt` 用例全绿
- [x] 2.2 `scene/city.ts`：20 棵硬面树（slab3 13 = `:266` 的 6 + 行道树 x=60/69/87/96/105 的 5 + `(54.6,-42.2)`/`(56.8,-46.6)` 2；slab2 5 = `:386`；V3 路面 2 = `(81.68,-28.08)`/`(81.45,-28.08)`）改成显式新坐标（最近软地，禁区：站体包围盒 / ⑥ 台地半径 12.4+余量 / 岸线海面 / 既有树间距 ≥ 2.5），`lift` 从 `LIFT.plaza` 改回草地；**其余 143 棵坐标与 `k.rnd()` 调用次数一律不动**；验证：单测（2.3）
- [x] 2.3 新增单测（`front/app/features/home/scene/`）：① 所有手摆树坐标都不落硬面清单（含 1.0 余量）；② 树总数仍 163；③ 改动前后 `k.rnd()` 末值一致（seed after texture 不变）

## 3. 中景加密 → G3

- [x] 3.1 `scene/city.ts`：新增 `midground(k, rng)`，`rng` 用独立种子 PRNG（**不复用 `k.rnd()`**）；补树林簇、田埂、村落（复用农舍变体）、围栏、外延道路，**只用既有调色板角色与既有原语**；落点不压既有路 / 地坪 / 站体 / ⑥ 台地 / 岸线 / 既有树；默认机位视野梯形内优先，**东侧 x>126 不落**（等 `rework-home-transport-and-board-bays`）；新增物件不可点、无 hover、无 tooltip；验证：单测断言新增摆放不落硬面 / 禁区、不新增调色板角色
- [x] 3.2 预算实测（首轮静态计数 480 draw calls / 73,620 tris；5b 修复后 +约 4.3k 三角 → 约 78k；上限 600 / 120,000；精确 `renderer.info` 口径见 review）：默认机位 `renderer.info.render.calls` / `.triangles`（临时探针取数，不进产品代码）改动前后各记一次，写进 review；上限 600 / 120,000

## 4. 回流道改走 R5 → G3

- [x] 4.1 `scene/terrain.ts` `westRefluxElbow()`：删东西段（x −64…30、z −57…−53 及其外露路缘）；南北段改为 z 从 R5 南缘 **−32** 到 5.4，沿用「只铺外露路缘、不留横穿开口的侧壁」写法；`scene/city.ts`：删北侧连接段 `road(k,'road',20,24,-55,-50,1)`；R8 西端（x=30）补横跨路宽的收口；验证：源码守卫 + 实机看两个路口无横穿路缘、R8 无断头开口
- [x] 4.2 `scene/routes.ts`：`TRUNK_POLYLINE = [[17.4,-41.7],[17.4,-36.8],[-62,-36.8],[-62,-6],[-62,7.4],[-46,7.4]]`（起点 = ⑨ 回流口）、`TRUNK_ARROW_SEGMENTS = [[[17.4,-36.8],[-62,-36.8]], [[-62,-32],[-62,6]], [[-62,7.4],[-46,7.4]]]`；`movers.ts` 不改（只换点列）；验证：方向指标与车流同向（既有 spec scenario）
- [x] 4.3 实机验证（`ui-verification/report.md` A-9 / A-10 / A-11；小车动态未覆盖：headless 页签动画节流）：西田块上无任何路面；回流小车从 ⑨ 回流口出来沿 R5 北侧车道西行、再南下到港；与送报车（x 42…86）无重叠；旧路线走廊（x −64…30、z −57…−53）上无物件悬空 / 半埋

## 5. 删 ⑤→⑥ 小径 → G1

- [x] 5.1 `scene/city.ts:374-377`：四段 `path()` 全删（⑤ 门口 x 57.4…61 / z −11.4…−9.4；x 55.4…57.4 南北两段；台地脚下 x 25.5…57.4 / z −64…−62）；连带删掉只依附该小径的斑马线与三段虚线（否则悬空在草上）；`movers.ts` 的 `searchBranch`（⑤→⑥ 支线）轨迹暂留草地上，载体改空中归 `rework-home-transport-and-board-bays`；`city.ts:263` 的「阅览室 → 咨询处」小径保留；验证：实机无断头路 / 悬空路缘，`path()` 不消耗 `k.rnd()` 故序列不变

## 5b. 实机走查修复（ui-verification 首轮移交） → G1

- [x] 5b.1 `scene/stationTower.ts`：抛物面碗加壳厚（Lathe 外壁 + 内壁反向或双层点列，背面不再被剔除成两片薄弧）；验证：实机从台地侧面看碗是完整壳体
- [x] 5b.2 `scene/city.ts` `midground()`：围栏加横杆（两根 `curb` 细条沿围栏走向连通立柱），不再是一排孤立柱；验证：实机拉近围栏是完整栅栏
- [x] 5b.3 `scene/city.ts`：V3 纵街旁四根路灯 `lamp(k, 84.3, z)` 外挪到 x≈85.4（⑦ 西山墙人行道侧，离路缘 ≥1.9），不再贴路牙像立在路中央；验证：实机俯视灯杆在路外
- [x] 5b.4 `scene/city.ts` + `scene/routes.ts`：回流道方向指标由箭头 `chevrons` 改为与全城一致的虚线 `dashes`（R5 北侧车道 z=−36.8 一条、南北段 x=−62 一条、港前段一条），`TRUNK_ARROW_SEGMENTS` 改名为 `TRUNK_DASH_SEGMENTS`；主 spec「方向指标与车流同向」scenario 口径随改（标线与车流共线、全城统一虚线）；验证：R5 上不再一条路两种标线
- [x] 5b.5 `scene/city.ts`：G 排行道树让开 ⑦ 索道站房（x 84…92）与 V3 路口，挡在站房入口的那棵挪到站房北侧；**只改坐标不改调用次数**（`k.rnd()` 序列不变）；验证：单测 seed 不变 + 实机站房入口无树

- [x] 5b.6 `scene/routes.ts`：`TRUNK_DASH_SEGMENTS` 去掉 R5 段——借道主干道不另起平行虚线，沿用全城车道中线（U-5 Low，用户 2026-12-18 选定「R5 不单独画线」）；专用段（南北段 / 港前段）虚线保留；验证：单测「虚线段采样点落在折线上」仍绿、实机 R5 只有中线

## 6. 测试 → G1

- [x] 6.1 `cd front && pnpm test:unit app/features/home/scene/terrain.test.ts app/features/home/scene/movers.test.ts app/features/home/scene/sceneRework.test.ts app/features/home/scene/flowSemantics.test.ts app/features/home/components/HomeMap.test.ts --maxWorkers=2` → 5 文件 80 tests 全绿（sceneRework 9 / terrain 6 / movers 25 / flowSemantics 3 / HomeMap 37）
- [x] 6.2 `cd front && pnpm lint && NODE_OPTIONS=--max-old-space-size=4096 pnpm exec nuxi typecheck` → 无 error
- [x] 6.3 `cd front && NODE_OPTIONS=--max-old-space-size=4096 pnpm build` → 构建成功（`deploy-frontend.sh --no-restart` 铺盘后 `http://localhost:5100/` HTTP 200）
- [x] 6.4 `cd front && pnpm test:unit primitives-contract --maxWorkers=2` → 基线不升（本 change 不新增控件）

## 7. 文档 → G1

<!-- doc-impact: standard, flow -->
<!-- doc-impact-excuse: database=本 change 零 Go / 零 DB 改动；verify 启发式命中的 backend-go/internal/platform/database/*_unit_test.go 来自并发会话误归进本 change 的 edit.map（concurrency-status --check 干净），非本 change 编辑 -->
<!-- constraint-domains 见 stage.md：home-pipeline -->

- [x] 7.1 `docs/reference/flow/home-pipeline.md`：代码入口节 `routes.ts`「车流与路面箭头」→「车流折线与路面虚线标线」；路段承载实体段 ⑤→⑥ 支线标「2026-12-18 起停发」；§变更溯源补本 change 行（archive 后把路径改成 `archive/2026-12-18-…`）
- [x] 7.2 `docs/reference/standard/frontend/*`：核对无需改（不新增控件 / 动效 / 主题色；`primitives-contract.test.ts` 基线不变）

## 8. 验证 → G1

- [x] 8.1 `openspec validate rework-home-scene-modeling-and-midground` → valid
- [x] 8.2 `bash scripts/harness/doc-impact.sh verify` → 文档节声明的域全部对账通过
- [x] 8.3 `bash scripts/harness/review-trace.sh openspec/changes/rework-home-scene-modeling-and-midground` → 通过（`review.md` 8 条 R-1…R-8 全部已修复：R-1/R-2 High、R-3/R-4 Medium、R-5…R-8 Low）
- [x] 8.4 `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-scene-modeling-and-midground` → 通过（`report.md` 15 条：pass 12 / 未覆盖 3（A-7 天线缓转、A-9 回流车动态、A-15 预算实测——headless 动画节流 / 不重建，复核方法已写）；1440×900 + 1920×1080 截图 14 张在 `ui-verification/`）
- [x] 8.5 `bash scripts/dev/deploy-frontend.sh --no-restart` → 静态产物铺盘成功、`http://localhost:5100/` HTTP 200
- [x] 8.6 派 `ui-review` 子线程对照 `ui-design.md` 八节与批准原型验收（⑥ 塔台 / 树避让 / 中景 / 回流道 / 删小径）：首轮 U-1…U-4 + 旧账 O-1/O-2，第二轮复验 10/10 pass，三轮 U-5 修复后 pass；全场景走查旧账移交 change C（见 `ui-verification/ui-review.md`）

### 目标对账

- G1：到了——⑥ 台地顶面只剩草盘（坡道 / 平台删除，俯视连拍 3 帧像素差 0，不再穿模与共面闪烁）；脚下圆台 `base` 基座与其他九站同角色同高 0.45；雷达换抛物面天线（闭合壳体 + 支架 + 馈源，缓转）；围栏整圈无缺口。附带删了 ⑤→⑥ 步行小径并停发其支线实体。report A-4 / A-5 / A-6 / A-8，ui-review 复验 5b.1 pass
- G2：到了——硬面清单 = 三张水泥地坪 + `SurfaceIndex` 登记的全部道路 / 小径，余量 1.0；20 棵重落位（显式常量表），163 棵不减，`k.rnd()` 末值 3345488643 不变；单测断言 0 棵落硬面 + 中景路不套树。report A-12，ui-review 走查硬面无树
- G3：到了——独立种子 `midground()`：7 组树林簇 / 18 条田埂 / 3 处村落（10 户）/ 5 段栅栏（立柱 + 双横杆）/ 3 条外延道路，全部在默认机位视野梯形内、x ≤ 126，只用既有调色板角色，不可点无 hover。report A-1 / A-2 / A-3；**回流道改走 R5**：东西段与北侧连接段删除，南北段从 R5 南缘起，R8 西端收口，`TRUNK_POLYLINE` 走 R5 北侧车道，借道段沿用车道中线（不另起平行虚线），西田块零路面；report A-10 / A-11 / A-16，ui-review 复验 5b.4 pass
- 多做了：ui-verification 首轮走查 + 两轮审查回流的 10 条修复——天线壳厚 / 围栏横杆 / V3 旁路灯（挪 2 删 1）/ ⑤→⑥ 支线停发 / 中带北延路让开行道树 / 入口树改挪不改跳 / 中景三路接驳 / 重落位树避开索道塔腿；`chevrons()` 死代码与其保活单测删除；预算护栏单测（静态 460 calls / 77,512 tris）
- 未到：A-7 天线缓转、A-9 回流车走新线两项**动态证据**未覆盖（headless 页签动画节流，连拍 md5 相同；几何 / 标线 / 路线已静态验证，`animate.ts` 单测覆盖转速）；A-15 预算 `renderer.info` 实机口径未取（静态计数替代，口径已注明）。4K 帧时间按红线 15 只在 Windows 实机验
- 移交：O-1 ⑧ 日报社主楼骑压 V3 纵街（旧账 High）、O-2 V3 路灯 (85.4,−48) 在 ⑧ 楼体内（旧账 Medium）、④ 烟囱切断 ③④ 通路、北延路两端走向 —— 已记入 `rework-home-transport-and-board-bays/intent.md`「来源」
