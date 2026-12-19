
## ⑥ 塔台几何与共面/穿模根因
<!-- goal: G1 -->

stationTower.ts:30-42 定位：x=26,z=-74；gy=TOWN_Y=6，ty=TOWN_Y+3.2=9.2（terrain.ts:15,17-23，该区地形 y=6，city.ts:220 grass1 地面 y=6.02）。
- 台地挡墙 :34 k.cyl('quayWall', x, gy-1=5, z, rt=10.6, rb=11.6, h=4.2, 16) → y∈[5.0, 9.2]，顶半径 10.6。
- 台地草盘 :35 k.cyl('grass2', x, ty-0.12=9.08, z, r=10.5, r=10.5, h=0.14, 16) → y∈[9.08, 9.22]，顶面 y=ty+0.02=9.22，半径 10.5（terrain.ts/city.ts 没有「台地圆盘」，只有 terrain.height=6 与 city.ts:220 ground grass1）。
- 坡道 :36-41：rampRun=8.4，rise=3.2，rampAngle=atan2(3.2,8.4)≈0.364；k.addGeom('shoulder', BoxGeometry(3, 0.34, hypot(8.4,3.2)=9.0), {x:27, y:7.441, z:-61.76, rx:0.364})。顶面沿中心线过 (y=7.6,z=-61.7)，端点：低端 (y=6.0,z≈-57.5)、高端 (y=9.2,z≈-65.9)。圆盘北缘在 x=27 处 z≈-63.55（半径 10.5），坡道高端伸入 z -63.55..-65.9 约 2.35 单位，y 8.3~9.2 落在挡墙圆柱体（y5~9.2, r10.6~11.6）内部 → 插进台地。
- 平台/台阶 :42 k.box('shoulder', 27, ty-0.08=9.12, -68, w=3, h=0.1, d=4.4) → box 底 9.12、顶 9.22(=ty+0.02)，z∈[-70.2,-65.8]；与草盘顶面 y=9.22 完全同高且完全在半径 10.5 内（最远角 r≈8.57）→ 与圆盘顶面整面共面（俯视 z-fighting）。
- 其余：围栏立柱 :90-94（17 根 curb，y=ty=9.2，半径 9.7，南侧留口）；控制屋 :74-80 直接以 ty 为底（无基座）；阴影 :95-97 在地面 y=6 上。

**引用**：front/app/features/home/scene/stationTower.ts:34、front/app/features/home/scene/stationTower.ts:35、front/app/features/home/scene/stationTower.ts:39、front/app/features/home/scene/stationTower.ts:42、front/app/features/home/scene/terrain.ts:15、front/app/features/home/scene/terrain.ts:17

<!-- pinned 2026-12-17T07:10:58Z -->

## 基座 plinth 统一写法与⑥复用坑
<!-- goal: G1 -->

唯一基座函数：terrain.ts:475-477 `plinth(k,x,z,w,d,h=0.45,lift=LIFT.grass) => k.box('base', x, surfaceY(x,z,lift,k.surfaces), z, w, h, d)`。GeoKit.box 的 y 是底面，角色 'base'（palette.ts:54 '#91816c'，B #ad9d85），默认带墨线；落脚 = height(x,z)+max(lift, 路面顶层)。
使用者 8 站（样式完全一致：同 helper、h=0.45、四周比建筑大一圈）：① stationsHarbor.ts:37 (12×9)、③ :118 (16×8.4)、④ :159 (12×9)、⑤ :189 (18×8)、⑦ stationHall.ts:49 (len+1.2=40.8 × 7.8)、⑧ stationsTown.ts:22 (14×11)、⑨ :80 (x-0.9, 12×8)、⑩ :188 (z-0.55, 15×7.9)。② 抓取码头 (:88-110) 也没有基座（门机直接坐 QUAY_Y）；⑥ 没有基座，改造成台地+草盘。
注意：其他站建筑底面 = 地形常量 y+0.45（略嵌进 plinth 顶面 ~0.02）；⑥ 若直接调 plinth(k,26,-74,...)，surfaceY 取 terrain height=TOWN_Y=6.0，会把 base 埋到 y=6.02（地面）而不是台地 ty=9.2。复用要么传 lift=ty-TOWN_Y=3.2，要么给 plinth 加显式 y 参数 / 直接 k.box('base', 26, ty, -74, w, 0.45, d)，并同步把 ⑥ 站内建筑/围栏/control house 等底面从 ty 抬到 ty+0.45 才与别站对齐。

**引用**：front/app/features/home/scene/terrain.ts:475、front/app/features/home/scene/stationsHarbor.ts:37、front/app/features/home/scene/stationsHarbor.ts:118、front/app/features/home/scene/stationsHarbor.ts:159、front/app/features/home/scene/stationsHarbor.ts:189、front/app/features/home/scene/stationHall.ts:49、front/app/features/home/scene/stationsTown.ts:22、front/app/features/home/scene/stationsTown.ts:80、front/app/features/home/scene/stationsTown.ts:188、front/app/features/home/scene/stationTower.ts:28

<!-- pinned 2026-12-17T07:10:58Z -->

## 地表索引与树落位：现状无避让+20棵越界硬面
<!-- goal: G2 -->

terrain.ts 地表机制：LIFT 分层常量 :29-44；ground() :94-103（零厚度，按 role 进 groundBatch）；slab() :134-167（有侧壁）；SurfaceIndex :182-201 只有 {x0,x1,z0,z1,top}——只记「落脚高度层」，没有类型/硬质标记；road() :393,:396、westRefluxElbow :410,416,417、path() :432 往 k.surfaces 登记这些矩形。surfaceY :204-206 / GeoKit.surfaceY :440-442 = height(x,z)+max(lift, surfaces.liftAt)。tree() :487-494 只调用 surfaceY 就画（trunk + 2 cone），**无任何落位校验/避让**；现有「让开」全是 city.ts 手写坐标 if。
硬质面清单全部在 city.ts：slab1 :237 (x10..78,z-10..-2)、slab2 :238 (44..130,-26..-10)、slab3 :239 (14..108,-52..-39)；道路 road() :244-251（R3、R2街、R5、R8、V1、V2、V3 x80.5..83.5 z-53..2、R1）、westRefluxElbow :260 + :261-262；小径 path() :263、:374-377。软面：grass1/2/3 :211,215-220、fields :268-276、quay :212-214。
city.ts 手摆树共 163 棵（全城树只在 city.ts，stations 无树）。按 seed 实跑定位，20 棵落在硬质面：
- 水泥 slab3：6 棵 city.ts:266 (60.12,-43.32)(63.46,-43.37)(66.64,-43.01)(70.05,-43.06)(73.06,-42.71)(76.37,-42.53)；5 棵 city.ts:306-309 行道树 z=-40.8 中 x=60,69,87,96,105；2 棵 :311-312 (54.6,-42.2)(56.8,-46.6)（后者同时在 path4 小径上）。
- 水泥 slab2：5 棵 city.ts:386 (68.5,-24.22)(70.8,-23.91)(73.1,-23.7)(75.4,-24.36)(77.7,-24.1)（y=4.02 比 slab 顶 4.03 低 1cm，也是硬面上被埋）。
- 沥青 V3 路面：2 棵 city.ts:324-327 (81.68,-28.08)(81.45,-28.08)（y=4.9 被 surfaceY 抬到路面顶）。
其余 143 棵：B :294-297 16 棵西田边、C :298-301 12 棵东田边、D :302 22 棵后场 grass1、E 剩余 24 棵、F 1 棵 (13.4,-42.6)（slab3 西缘外 0.6）、G :313-316 34 棵 z=-30.4 坡带 grass3、H 剩余 8 棵坡带、I :328 12 棵（x -40..-16，最近 -18.7 距 V1 路肩仅 0.08）、J :329 8 棵、K :330 6 棵。total 6+16+12+22+29+3+34+10+12+8+6+5=163。测试 terrain.test.ts:118-127 只验 tree/plinth 等 y=height+lift，不验落位。

**引用**：front/app/features/home/scene/terrain.ts:182、front/app/features/home/scene/terrain.ts:487、front/app/features/home/scene/city.ts:237、front/app/features/home/scene/city.ts:266、front/app/features/home/scene/city.ts:324、front/app/features/home/scene/city.ts:386、front/app/features/home/scene/terrain.test.ts:118

<!-- pinned 2026-12-17T07:11:21Z -->

## k.rnd() 共享 LCG 顺序与可独立随机源
<!-- goal: G3 -->

geometry.ts:241 `private seed = 20261127`，:263-266 `rnd()` = LCG (seed*1664525+1013904223)>>>0 / 4294967296，全局唯一序列，无独立种子 API/无 reset。pick() :268-270 也消耗 rnd。
消耗顺序（buildCity.ts 调用序）：
① 站体 :139-148 依次 ①..⑩ —— 窗灯选择：①facadeWindows 5×3×2(:46,47) → ③windowOpenings 6×2(:121) → ④facadeWindows 2×1(:179) → ⑤windowOpenings 7×3(:192) → ⑥facadeWindows 2×2(:79) → ⑦stationHall :63(5次)/:71(12次) → ⑧:37(5×4) → ⑨:89(3×2) → ⑩:193(6×2)；站内 crateStack：①:55(4×2)、②:106(2×2)、⑤:209(2×3)、⑧:41(2×3)（crateStack 每格先 1 次 skip 判定，未跳过再 2 次色/转角）。实跑 seed after stations = 4160080909。
② buildCityTexture（city.ts:209-396），顺序：:265 crateStack(4×2) → :266 6 棵(每棵 5 rnd) → :294-297 16 棵(每棵 4 rnd，kind 定死不 pick) → :298-301 12 棵(4 rnd) → :302 22 棵(5 rnd) → :303 uplands() 山体 peaks 12+11 颗×5 rnd = 115（terrain.ts:309-317）→ :306-309 E 行道树（每棵 3 rnd：s + tree pick + turn，跳过的不耗）→ :310-312 3 棵（各 2 rnd）→ :313-316 G 行道树(每棵 3 rnd) → :324-327 10 棵(4 rnd) → :328 12 棵(4) → :329 8 棵(4) → :330 6 棵(4) → 管线/索道/栈桥无 rnd → :382-383 crateStack(5×3, 4×2) → :386 5 棵(每棵 3 rnd)。实跑 seed after texture = 3345488643。
③ buildSky（sky.ts）：buildCloudSheets :95-112 9 朵云×33 rnd（:100 注释明确为保留后续序列而保留取样次数）；星星 :183-188 900×2 rnd。
④ createDynamics（movers.ts）：:595 port-road 货物处显式空耗 1 次（注释「保留后面的点景船随机序列」）；:992-994 3 艘点景船×2 rnd。
改树数量/顺序的影响：凡是改动 buildCityTexture 里的 rnd 调用次数，其后所有消费者都会换脸——同段后续树、后续树段、若在 :303 之前还会改 uplands 山形、:382-383 货箱堆、:386 树、全部云形、全部星位、点景船角度/相位（窗灯与站体在此之前不受影响）。现成「先消耗再决定」写法：geometry.ts:683-684 windowOpenings skip 先 rnd 再跳过（:676 注释）、terrain.ts:499 crateStack 先 rnd 再 continue、movers.ts:595 空耗、sky.ts:100 注释。独立随机源现成只有 mathx.ts:20-24 `hash1(a,b)`（注释「不占建城的 rnd 序列」，被 stationHall.ts:120 / stationsTown.ts:120,212 / animate.ts 使用）；要整段独立序列需新增 seed 字段/方法。

**引用**：front/app/features/home/scene/geometry.ts:241、front/app/features/home/scene/geometry.ts:263、front/app/features/home/scene/mathx.ts:20、front/app/features/home/scene/terrain.ts:309、front/app/features/home/scene/sky.ts:95、front/app/features/home/scene/movers.ts:595

<!-- pinned 2026-12-17T07:11:21Z -->

## 三尺度边界、默认镜头视野与中景现状
<!-- goal: G3 -->

代码里没有「核心区/中景/远景」常量（docs 明确「运行时无 LOD，三尺度是验收口径」）。相关边界只有：terrain.ts:210 LAND={left:-240,right:320,back:-122,front:14,dockLeft:-66,dockRight:84}；buildCity.ts:43-45 FOG_NEAR=170/FOG_FAR=470，:199-213 FAR_BAND={from:240,to:260}（雾带开关）；cameraRig.ts:11-12 r 钳制 26..330；山体 uplands rows 从 z=-140 起（terrain.ts:331-339，远山/岛 :358-378 属远景不动）。
默认机位：cameraRig.ts:30-37 DEFAULT_ORBIT target(42,12,-22), r=160, yaw=0.35, phi=0.47；:124-131 orbitPosition → 相机≈(90.9, 84.5, 112.0) 看向 (42,12,-22)；fovForAspect :221-223 横屏 42°/竖屏 52°；near5 far2600（buildCity.ts:116）。1440×900 实测投影：画面中心射线落 y=6 地面≈(38,-33)；左缘中点≈(-62,3)、右缘中点≈(138,-70)；LAND 后边 z=-122 在 x=0/±100 的 NDC y≈0.44/0.32-0.53，x=0 处 z=-122 横向可见约 x∈[-147,156]（±1 NDC）。所以「两侧与上方那圈」对应地块：左侧=西侧田野 x≈[-150,-66], z∈[-122,-42]；右侧=⑦ 以东 x≈[130,160](可见范围), z∈[-122,-10]；上方=北侧 z∈[-122,-64]（两排田块 + -122..-96 后场草带），再往上 z<-122 是海岸/海面/远山（远景，N2 不动）。
现有中景内容：田块 56 块（city.ts:268-276：14 迭代×4；西 x -200..-33、东 x 124..291，各 z -96..-64 与 -64..-42，宽 11，role field1/2/3 轮换）；农舍 8 栋（city.ts:277-293 FARMS=[-150,-72],[-96,-78],[-40,-72],[150,-74],[206,-68],[-180,-112],[250,-106],[20,-100]，有变体、to 无村落集群）；树 163 棵中，田/后场 50 棵（B16+C12+D22）+ 东西行道树两排（E29+G34，横贯 x -120..195）；围栏=0（只有 ⑥ 台地 curb 立柱 17 根 stationTower.ts:90-94）；田埂=0；外延道路=只有 R5 主干道横贯 LAND 全宽（city.ts:246 x -240..320, z -39..-32），z<-64 无路（仅到 ⑥ 的小径 city.ts:374-377 止于 z=-64，R5 以北还有 R8 z -57..-53 x30..112、V3 x80.5..83.5 z -53..2）。远景另有 uplands 山/岛。

**引用**：front/app/features/home/scene/cameraRig.ts:30、front/app/features/home/scene/cameraRig.ts:124、front/app/features/home/scene/cameraRig.ts:221、front/app/features/home/scene/terrain.ts:210、front/app/features/home/scene/city.ts:268、front/app/features/home/scene/city.ts:277、front/app/features/home/scene/buildCity.ts:199

<!-- pinned 2026-12-17T07:11:43Z -->

## 调色板角色、静态合批机制与预算测量/测试现状
<!-- goal: G3 -->

palette.ts:30-113 PAL 角色（全部）：stone plaster brick brickDark roofGreen roofGrey roofMetal roofRed roofMetalA roofMetalB roofMetalC scan laneL1 laneL2 laneL3 indWall steel belt indRoofA indRoofB indRoofC iron base sign red pipe pipeGlass hazard embeddingValve slate ember neon flowA flowB flowC semanticFeed semanticArticle semanticTag semanticEmbedding semanticClue semanticReport semanticReader semanticCandidateFeed semanticStaleMark leaf leaf2 leaf3 trunk quay quayDark quayWall cap slab1 slab2 slab3 seam road street walkway curb shoulder mark grass1 grass2 grass3 field1 field2 field3 crateA crateB crateC hullA hullB hullC deck hill hillFar win winLit screen lampHead。PAL_B :116-133 是 B 风格提亮覆盖；另 :139-185 导出常量（HILL_NIGHT 等）与 CRATES :152。
合批（非 Instanced）：GeoKit.batch / groundBatch 是 Map<`${role}|${station??'env'}`, Bucket>（geometry.ts:224-226, :429-437），addGeom/box/cyl/cone/ground 都往对应 role 桶 push 顶点（addGeom :725-747，pushTri :470-485）；flushKit（flush.ts:69-104）对每个非空桶生成 1 个 Mesh/BufferGeometry（name=`${role}|${station??'env'}`），材质经 matOf(role,ground) 缓存共享（geometry.ts:282-311）。所以「同 role 静态物只涨三角不涨 draw call」前提：同 role、同 station 上下文（city.ts env=station null）且走同样 batch/groundBatch——注意 ground() 走 groundBatch，k.box 走 batch，若同 role（如 mark）两路都用会多出 1 个 mesh（city.ts:385 确实用 k.box('mark'...)）。墨线按 station/env 合成 1 条 LineSegments（flush.ts:105-119）。InstancedMesh 只用于动态件（instanceBatches.ts:16-92：⑦ 泳道牌/带货、⑨ 翻牌、⑩ 报纸），不是静态物合批。
预算：无任何统计函数/测试断言 budget；renderer 在 sceneRuntime.ts:89-90 闭包内未暴露给 SceneRuntime 接口（:43-63）。唯一三角数断言是 movers.test.ts:171-175（信源牌 ≤150 tris）。docs/reference/flow/home-pipeline.md:110 记预算 600 draw call/12万三角/DPR2/3840×2160（本轮实测 458/约6.1万）。DPR 上限实现在 sceneRuntime.ts:138-140 bufferDpr=min(devicePixelRatio,2,3840/w,2160/h)，:160 setDrawingBufferSize。要数 draw call/三角只能外部用 renderer.info（需临时挂/自测）或遍历 buildCity 返回的 model.scene（CityModel.scene 可见 buildCity.ts:59-80）数 Mesh/LineSegments/Points 与 position count。
既有测试（scene 目录）：terrain.test.ts（地形采样高度/坡带/箭头朝向/回落角/抬层/plinth·tree·lamp·crateStack 落脚 y=height+lift，:118-127）；cameraRig.test.ts（默认机位/钳制/聚焦/fov）；dayNight.test.ts（小时关键帧）；flowSemantics.test.ts（路段与站号）；movers.test.ts（含 buildCityTexture+station03/06/07/08/09/10 装配、管线/索道/动件，:19,235,454,519）；sceneRuntime.test.ts（缓冲节流/DPR）；useHomeScene.test.ts（订阅/送料/渲染恢复）；HomeMap.test.ts 用 buildCity。stationTower.ts / city.ts / palette.ts 无直接单测，也无树落位/几何共面/预算断言。

**引用**：front/app/features/home/scene/palette.ts:30、front/app/features/home/scene/geometry.ts:429、front/app/features/home/scene/flush.ts:69、front/app/features/home/scene/instanceBatches.ts:16、front/app/features/home/scene/sceneRuntime.ts:138、front/app/features/home/scene/movers.test.ts:171、front/app/features/home/scene/terrain.test.ts:118

<!-- pinned 2026-12-17T07:11:43Z -->

## ⑥ 塔台几何与共面/穿插根因
<!-- goal: G1 -->

stationTower.ts:28-42（x=26,z=-74，TOWN_Y=6，ty=9.2）。GeoKit 的 box/cyl/cone 的 y 是底面。
- 台地挡墙 cyl('quayWall', x, gy-1=5, z, rt 10.6, rb 11.6, h 4.2) → 顶 9.2；
- 草盘 cyl('grass2', x, ty-0.12=9.08, z, 10.5, 10.5, 0.14) → 顶 9.22；
- 坡道 addGeom('shoulder', Box(3,0.34,8.99)) @(27,7.44,-61.7) rx=atan2(3.2,8.4)：底段 z≈-57.5，顶段到 z≈-65.9（圆盘南缘在 x=27 处 z≈-63.55 → 插入台地约 2.4）；
- 平台 box('shoulder', 27, ty-0.08=9.12, -68, 3, 0.1, 4.4) → 顶 9.22 与草盘顶面 9.22 完全共面（z-fighting），范围 z -70.2…-65.8；
- 无 plinth()：其他 9 站都用 terrain.ts:475 的 plinth(k,x,z,w,d,h=0.45)（base 角色）；⑥ 自砌圆台；控制屋/雷达罩/围栏/塔身全都从 ty 起；
- 围栏 20 根 curb 立柱半径 9.7，南侧留坡道口（|a-π/2|<0.42 跳过）；
- ⑥ 塔身 TOWER_SEGS 高 31，屋面不得抬过 y≈13（给 ⑦ 风格用的注释，stationTower.ts:3）。

**引用**：front/app/features/home/scene/stationTower.ts:28-42、front/app/features/home/scene/terrain.ts:475

<!-- pinned 2026-12-17T07:20:07Z -->

## 手摆树落位与硬质面（20 棵）
<!-- goal: G2 -->

全城树只在 city.ts 的 buildCityTexture（209-396），tree() 本体在 terrain.ts:487-493（每棵消耗：可选 pick 1 次（未给 kind 时）+ rnd 1 次转角；给了 kind 则只 1 次 rnd）。tree() 目前无任何硬质面避让，落脚 surfaceY(x,z,lift,k.surfaces) 只认 surfaces，而 surfaces 只登记 road()/path()/westRefluxElbow()（terrain.ts:393,396,410,416-417,432），三张水泥地坪 slab1/2/3（city.ts:237-239）是 ground() 铺的、不进 SurfaceIndex。
硬质面：slab1 x10..78 z-10..-2；slab2 x44..130 z-26..-10；slab3 x14..108 z-52..-39；道路 city.ts:244-251（R3/R2街/R5/R8/V1/V2/V3 x80.5..83.5 z-53..2/R1/回流道/小径）。
落硬质面共 20 棵：slab3 13（:266 的 6 棵 x60..75.5 z-43.4..-42.2；:306-309 行道树 x=60,69,87,96,105 5 棵 z-40.8；:310-312 的 54.6,-42.2 与 56.8,-46.6 2 棵）+ slab2 5（:386 x68.5..77.7 z-24.6..-23.7，比 slab 顶低 1cm 被埋）+ V3 沥青 2（:324-327 的 (81.68,-28.08),(81.45,-28.08)）。
树总数 163；rnd 序列严格：:266 6棵(各5)→:294 16(各4,kind定死)→:298 12(各4)→:302 22(各5)→:303 uplands 115→:306 行道树29(各3,被跳的不耗)→:310 3(各2)→:313 行道树34(各3)→:324 10(各4)→:328 12(各4)→:329 8(各4)→:330 6(各4)→管线0→:382 货箱→:386 5(各3)。实跑 seed after texture = 3345488643。

**引用**：front/app/features/home/scene/city.ts:266、front/app/features/home/scene/city.ts:306-330、front/app/features/home/scene/city.ts:386、front/app/features/home/scene/terrain.ts:487-493

<!-- pinned 2026-12-17T07:20:07Z -->

## 中景现状、预算与合批
<!-- goal: G3 -->

默认机位 cameraRig.ts:24 DEFAULT_ORBIT：target (42,12,-22)、r 160、yaw 0.35、phi 0.47（TARGET_X_MAX=120 注释说 ⑦ 东端 x≈126 要收进画面）。
LAND（terrain.ts:210）：x -240..320，z -122..14。无「核心区/中景/远景」代码常量（验收口径）。
中景现有内容：田块 field1/2/3（city.ts:268-276，14 列 × 2 z 段 × 东西两侧，x 从 -200 / 124 起，z -96..-64 与 -64..-42）；农舍 FARMS 8 栋（city.ts:277-293，变体：增/宽/高/屋顶/墙色/烟囱）；树：田边 16+12（:294p）、后场 22（:302）、东侧 8（:329）、行道树 29+34；围栏 0（除 ⑥ 台地 curb 17 根）；田埂 0；z<-64 无外延道路（只有 R5 干道 z-39..-32 横贯 x -240..320）。
合批：GeoKit 按 (role, station) 合并几何 → 同 role 静态物只涨三角不涨 draw call（flush.ts:62-103）；InstancedMesh 只用于动态件。预算：无现成统计函数/测试；红线 14 上限 600 draw call / 12 万三角 / DPR2 / 缓冲 ≤3840×2160（现测 458 / 6.1 万）。红线 15：4K 帧时间只在 Windows 实机验。红线 13：海面渐变走 shader uniform，场景色不登记 theming.md。
调色板角色名（palette.ts:30-113 PAL）：base, plaster, brick, brickDark, cap, stone, quay, quayWall, curb, shoulder, trunk, mark, chevron, road, street, slab1, slab2, slab3, seam, walkway, grass1, grass2, grass3, field1, field2, field3, leaf, leaf2, leaf3, roofRed, roofGrey, roofGreen, roofMetal, win, winLit, iron, scan, beacon, pipeGlass 等。
station 文件里没有树；无单测直测 stationTower/city/palette（terrain.test.ts 有 surfaceY/lift 等，terrain.test.ts:122 对 tree 签名有依赖）。

**引用**：front/app/features/home/scene/cameraRig.ts:24、front/app/features/home/scene/city.ts:268-302、front/app/features/home/scene/flush.ts:62-103、front/app/features/home/scene/terrain.ts:210

<!-- pinned 2026-12-17T07:20:07Z -->

## 用户拍板的三项重做（坡道/雷达/删小径）
<!-- goal: G1 -->

2026-12-17 用户对 L2 原型拍板：
1) 坡道重做为贴台地弧形坡道（不是原来 D1 的「直坡收到边缘」）。几何：台地中心 (26,−74)；环带内缘 r 12.6 / 外缘 r 15.6（宽 3，中心线 r 14.1）；极角 0（正东 (40.1,−74)，y 6.0）→ π/2（正南 (26,−59.9)，y 9.2）；12 段 box 沿弧排布逐段抬升；弧长 ≈ 22.1、坡度 ≈ 8.3°（原直坡 20.8°）。坡顶接正南石墩 `box('quayWall', 26, 6.0, −62.45, 3.4, 3.2, 2.1)`（顶 9.2，填住台地南缘 r10.5 与坡道内缘 r12.6 之间空当）。铺装 `shoulder` 底 9.2 / 厚 0.12 / 顶 9.32，z −70.2…−61.4、x 24.5…27.5（塔基 → 石墩顶），不得与草盘顶 9.22 共面。
2) 基座因台地是圆的改圆台：`cyl('base', 26, 6.02, −74, 12.4, 12.4, 0.45, 24)`（顶 6.47，半径 > 挡墙底 11.6，< 坡道内缘 12.6），角色/高度与其他九站 plinth 一致但不用矩形 plinth()。
3) 雷达（现 `IcosahedronGeometry(2.1, 0)` 二十面体 + `cyl('stone', rx, ty, rz, 1.5, 1.8, 1.7, 10)`，位置 (32.6,−70.4)）重做为抛物面天线：石座保留 + iron 支架 + 抛物面碗（r≈2.4、24 段、仰角≈35°）+ 馈源；绕竖轴缓转，独立 group 复用 `animate.ts:233` 的 `tower.dish.rotation.y = anim*π/4` 写法（现有 dish group 原点在控制屋 (hx+3.6, ty+1.83, hz−2.8)，不能直接把大锅塞进去否则会绕控制屋转）。
4) 删除 ⑤ 标签库 → ⑥ 搜索整条步行小径：`city.ts:374-377` 四次 `path()` 全删（375: x57.4..61 z−11.4..−9.4；374: x55.4..57.4 z−32..−9.4；376: 同 x z−64..−39；377: x25.5..57.4 z−64..−62）。`city.ts:263` 的阅览室→咨询处小径保留。`path()` 不消耗 `k.rnd()`，删除不扰动共享序列；站在该小径上的两棵树 (54.6,−42.2)/(56.8,−46.6) 本来就在 20 棵待挪位清单里。

**引用**：front/app/features/home/scene/stationTower.ts:33-42、front/app/features/home/scene/stationTower.ts:71-74、front/app/features/home/scene/city.ts:374-377、front/app/features/home/scene/animate.ts:233

<!-- pinned 2026-12-17T09:26:21Z -->

## ⑥ 最终方案：删坡道、围栏整圈、圆台基座、抛物面天线
<!-- goal: G1 -->

2026-12-17 用户最终拍板（**覆盖前一条「弧形坡道」决定**）：弧形坡道仍然割裂，**⑥ 台地不再要任何地面坡道 / 台阶**（理由：后续走空中交通，归 rework-home-transport-and-board-bays）。
⑥ 最终改动只剩四项：
1) 删除 `stationTower.ts` 的直坡 `k.addGeom('shoulder', BoxGeometry(3,0.34,hypot), {x:27, y:…, z:-61.7-…, rx:rampAngle})` 与平台 `k.box('shoulder', 27, ty-0.08, -68, 3, 0.1, 4.4, {ink:false})` 两行 —— 台地顶面只留草盘（`cyl('grass2', x, ty-0.12, z, 10.5, 10.5, 0.14, 16)`，顶 9.22），共面 z-fighting 与穿模一并消失；不预留停机坪。
2) 围栏补齐：`for i<20` 里去掉 `if (Math.abs(a - Math.PI/2) < 0.42) continue`，整圈 20 根 `curb`（半径 9.7）。
3) 圆台基座 `k.cyl('base', 26, 6.02, -74, 12.4, 12.4, 0.45, 24)`（顶 6.47，base 角色/高 0.45 与其他九站一致；台地是圆的所以不用矩形 plinth）。
4) 雷达（(32.6,−70.4)）换抛物面天线：保留 `cyl('stone', rx, ty, rz, 1.5, 1.8, 1.7, 10)` 石座，删掉 `addGeom('plaster', new T.IcosahedronGeometry(2.1, 0), …)` 二十面体；加 iron 支架 + 抛物面碗（r≈2.4、24 段、仰角≈35°）+ 馈源；独立 group 缓转（不能塞进现有 `dish` group，其原点在控制屋 (hx+3.6, ty+1.83, hz−2.8)，`animate.ts:233` 绕它转）。
另：⑤→⑥ 四段小径 `city.ts:374-377` 全删（`city.ts:263` 保留）；`path()` 不耗 `k.rnd()`。

**引用**：front/app/features/home/scene/stationTower.ts:33-42、front/app/features/home/scene/stationTower.ts:71-96、front/app/features/home/scene/city.ts:374-377、front/app/features/home/scene/animate.ts:233

<!-- pinned 2026-12-17T13:42:18Z -->

## 回流道改走 R5 的几何与路线口径
<!-- goal: G4 -->

2026-12-17 用户拍板（并入本 change，intent G4 / D9）：回流道（⑨→①）不再切西田块，改走 R5。
现状几何：terrain.ts:400 westRefluxElbow() 的 L 形 —— 东西段 slab x −64…30 / z −57…−53（与 R8 x30…112 z−57…−53 共线，是 R8 往西延长），南北段 slab x −64…−60 / z −53…5.4，港前段 city.ts:263? 实为 city.ts 的 road(k,'road',turnWest=−64−ROAD.shoulder,−44,5.4,9.4)；另有北侧连接段 city.ts:262 road(k,'road',20,24,−55,−50,1)。西田块 x −200…−33（14 列 × 12 宽）、z −96…−64 与 −64…−42 → 东西段 x −64…−33 切南带 3 列，南北段 z −53…−42 切第 12 列（x −68…−57）。
路线：routes.ts TRUNK_POLYLINE = [(22,−50),(22,−55),(−20,−55),(−62,−55),(−62,−30),(−62,−6),(−62,7.4),(−46,7.4)]；TRUNK_ARROW_SEGMENTS 三段；movers.ts:229 `trunk: path3(T, TRUNK_POLYLINE, surfaceAt)`，回流小车 backTokens 用它（movers.ts:1009-1020）。
改法：① 删东西段 + 删北侧连接段；② 南北段缩为 z −32…5.4（从 R5 南缘起，R5 = city.ts:246 road(k,'road',L,R,−39,−32) 横贯全境，路面顶 LIFT.road 高于 shoulder/curb 层，路口不会被 R5 南侧路缘横穿——实现时确认）；③ R8 西端 x=30 需收口（road() 只沿长轴长路缘，两端开口）；④ 新 TRUNK_POLYLINE = [(17.4,−41.7) 回流口,(17.4,−36.8),(−62,−36.8),(−62,−6),(−62,7.4),(−46,7.4)]，走 R5 北侧车道（送报车 curves.paper 用 z −36.8 西行 / −34.6 东行，但只在 x 42…86；R5 x<42 无其他动件）；⑤ TRUNK_ARROW_SEGMENTS = [(17.4,−36.8)→(−62,−36.8)], [(−62,−32)→(−62,6)], [(−62,7.4)→(−46,7.4)]；⑥ 箭头/路线改后 city.ts:264 chevrons(k, segment) 自动跟随。回流口位置：stationsTown.ts:127 box('base',17.4,y,rz=−45.5+3.8=−41.7)（⑨ 南侧，plinth 12×8 @(21.1,−45.5) 南缘）。

**引用**：front/app/features/home/scene/terrain.ts:400-418、front/app/features/home/scene/city.ts:246、front/app/features/home/scene/city.ts:260-264、front/app/features/home/scene/routes.ts:1-18、front/app/features/home/scene/movers.ts:229、front/app/features/home/scene/stationsTown.ts:127

<!-- pinned 2026-12-17T14:04:25Z -->
