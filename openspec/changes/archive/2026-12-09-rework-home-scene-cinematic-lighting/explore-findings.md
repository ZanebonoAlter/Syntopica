
## 光照 / 材质 / 渲染管线现状
<!-- goal: none -->

灯只有两盏且全天静态（flush.ts:121-123，style==='B' 才加；buildCity.ts:256-258 硬编码 'B'，setStyle 全仓无调用方，A 是死路径）：
- key DirectionalLight #fff2d8（palette.ts:130）、强度 0.72π（palette.ts:137）、位置 (-35,70,45) 仰角 50.8°、target 未设、castShadow 从未开
- ambient AmbientLight #b9c8df（palette.ts:131）、0.38π（palette.ts:138）
- ×π 是 r183 Lambert BRDF 带 1/π 的归一补丁（palette.ts:132-136）
- applyHour（dayNight.ts:277-392）从不写灯的 intensity/color/position；灯句柄未暴露（FlushResult flush.ts:130-139 / DayNightCtx dayNight.ts:243-274 都没有灯字段）→ 调灯第一刀是扩这两个接口
- 唯一「补光」是 flush.ts:37-44 setQuayFill 的 onBeforeCompile 后门（背光面 max(outgoing, diffuse*1.22)）

材质：静态底料与所有动态件是 MeshBasicMaterial（geometry.ts:291 / partMat geometry.ts:400-402，unlit）；仅 style B 静态面是 MeshLambertMaterial（flush.ts:82-91 / stationLambert geometry.ts:359-371），vertexColors+polygonOffset，lit.color 与 Basic 共用同一 Color 实例。无 MeshStandard/Toon/Physical → roughness/metalness 不适用；flatShading 未写（默认 false）但法线是逐三角形叉积（pushTri geometry.ts:465-480），全仓无 computeVertexNormals、无 normalMap/bumpMap/aoMap。纸艺感来自：六档 faceFactor 烘进顶点色（geometry.ts:145-151：上 1.10 / 下 0.70 / +z 0.97 / -z 0.78 / -x 0.88 / 其余 0.92）+ EdgesGeometry 墨线 + 平涂色板 PAL/PAL_B（palette.ts:24-127）+ 零贴图。B 下是「顶点色 × Lambert」双重变暗，故有 PAL_B 亮色板补偿（palette.ts:105-127）。

墨线：EdgesGeometry(g, 28)（geometry.ts:735 / 动态 shaded() :840），按站/环境各一条 LineSegments（flush.ts:104-119），LineBasicMaterial #3f3a31 opacity 0.72（geometry.ts:257），linewidth 未设=1px，完全不受光；昼夜只改色与 opacity（dayNight.ts:366-370）。

假影与发光：flush.ts:132-165 落地影贴片 + 外扩 0.3 的静态接触阴影（共用 shadowMat）；22 个落地影随 sunY 平移伸缩（dayNight.ts:377-388，reach 0.16→1.02→0.42）。窗灯 winLit 只是颜色 lerp 到 #ffcb78×night*0.92（dayNight.ts:332-337），neon/ember/screen 同理；路灯光晕是加色平面贴片 + 128px 径向渐变 CanvasTexture（flush.ts:166-206，opacity=night*0.85）；灯塔光束两片 DoubleSide 梯形加色（movers.ts:305-315）。无 bloom。

renderer：WebGLRenderer antialias（sceneRuntime.ts:89），只设 outputColorSpace=SRGB；无 toneMapping、无 shadowMap、无 composer，直接 renderer.render（sceneRuntime.ts:171）；dpr=min(devicePixelRatio,2,3840/w,2160/h)（:137-140）。雾：线性 Fog（buildCity.ts:38-40），色每帧被 applyHour 覆写成地平线天空色；海面不走 scene.fog，在 shader 里按观察方向自混（sky.ts:96-108）。相机 near 5 / far 2600，无 logarithmicDepthBuffer。

改造挂钩点：建灯处 flush.ts:121 → FlushResult → DayNightCtx → applyHour 在 :377 前挂 key.position 到 sc.sunDir（:294 已算好）；轮廓光=同处加一盏不投影 DirectionalLight；动件受光=partMat（geometry.ts:400）换 Lambert；后期=sceneRuntime.ts:171 换 composer.render，:90 旁加 toneMapping，:140 resize 同步 composer，范本 WallPostProcessing.ts:1-33。

**引用**：front/app/features/home/scene/flush.ts:121、front/app/features/home/scene/dayNight.ts:277、front/app/features/home/scene/geometry.ts:400、front/app/features/home/scene/sceneRuntime.ts:171、front/app/features/home/scene/palette.ts:130

<!-- pinned 2026-12-07T16:44:17Z -->

## 昼夜关键帧 / 预算红线 / spec bloom 禁令
<!-- goal: none -->

昼夜真源 = dayNight.ts 顶部三张关键帧表 + sampleKeys() 线性插值（:99-124）：SKY（:19-32 天顶/地平线 12 行）、TINT（:34-48 全局乘色，夜里 0.25/0.32/0.54）、WATER（:50-64）。派生：sunDirection()（:132-140）、nightFactor(sunY)=1-smoothstep(-0.10,0.16,sunY)（:155-157）、moonDirection()（:159-165）、hillSilhouette()（:143-148）。applyHour（:277-392）每帧全量重写（sceneRuntime.ts:172），改天顶/地平线/辉光、雾色、深浅水+太阳高光、日月星、12 类材质色（base/win/winLit/screen/lamp/ember/neon/flow/lane/ink/cloud/hill）、光晕/光束/影子不透明度、22 个落地影。

时刻分布（48 个半点采样按 nightFactor 分档）：深夜 >0.9 占 48%（11.5h）、夜 0.5–0.9 占 4%、黄昏/黎明 0.1–0.5 只占 2%（0.5h）、白天 <0.1 占 46%。19:00 时 sunY=-0.197 → night 已等于 1。演示模式 DAY_SECONDS=96（clock.ts:1）。

测试锁：dayNight.test.ts:12-96 锁 tint 0.25/0.32/0.54、15:00 / 17:30 / 21:30 三态、-0.10/0.16 阈值、13.8 中点插值 → 改表必红，须同步改测试。

预算（docs/reference/flow/home-pipeline.md 不变量 14 + openspec/specs/home-pipeline-map/spec.md「场景美术性能约束」）：draw call ≤600（实测 458）、三角形 ≤120k（实测约 6.1 万）、dpr ≤2、绘图缓冲 ≤3840×2160、每帧材质/顶点色写 0（唯一例外 hill +1）、4K 帧时间中位数 ≤16.7ms 且无持续 >50ms（MUST 在 Windows 实机测）。不变量 15：树莓派只验加载完成 + 可交互，不承诺帧率。

spec 禁令（home-pipeline-map/spec.md:877,881）：**MUST NOT 引入全屏半透明层（雾片 / 霾 / bloom / 镜头光晕）、MUST NOT 新增加法混合光晕贴片、MUST NOT 引入贴图 / shadow map / 外部模型**；光晕只减不增；暂停即全静帧。→ 本 change 的轻量后期必须改写这条 delta。

既有美术底线（改关键帧表时 MUST 保住）：夜景明度分层「城镇带 > 海面 > 天空 > 远山」；黄昏 17:30–18:30 山与天空 |ΔL| ≥ 40（hillFar ≥30）；晨昏可分辨（6:00 vs 18:00 天顶/地平线色相与海面明度可分辨、投影方向与长度随时刻变化）。

依赖：three ^0.183.2、postprocessing ^6.39.1 已在 front/package.json（:63/:60），postprocessing 已被 front/app/features/tags/components/detective-wall/WallPostProcessing.ts 使用（Bloom→Vignette→Noise，EffectPass 包法）。

**引用**：front/app/features/home/scene/dayNight.ts:19、front/app/features/home/scene/dayNight.test.ts:12、openspec/specs/home-pipeline-map/spec.md:877、docs/reference/flow/home-pipeline.md:107、front/app/features/tags/components/detective-wall/WallPostProcessing.ts:1

<!-- pinned 2026-12-07T16:44:17Z -->

## 假影几何 / 22 seeds / 轮廓可得性
<!-- goal: none -->

落地影（现行）三层结构，全部无光照、无贴图、无 polygonOffset：
1) 22 块落地影：`flushKit`（flush.ts:134-155）共用一份 `shadowMat = MeshBasicMaterial{ color SHADOW_HEX '#262b36', transparent, opacity 0.2(初值，applyHour 每帧覆写 0.11–0.46), depthWrite:false, fog:false }` + 共用 `shadowGeo = PlaneGeometry(1,1).rotateX(-π/2)`；每个 seed 一个 Mesh：`scale=(w,d,1)`、`position=(x, groundY(x,z)+0.11, z)`、`renderOrder=3`。22 个独立 mesh = 22 draw call（未实例化/未合并）。
2) 静态接触阴影：flush.ts:156-164 把 22 个 seed 各生成一块 (w/2+0.3, d/2+0.3) 的地面四边形（2 tri/块，共 44 tri）合并成 1 个 mesh（`contactShadow|env`，y=groundY+0.115，`matrixAutoUpdate=false`，同 shadowMat）→ 1 draw call，不随时刻移动。
3) 流动体自带影（另一套）：movers.ts:413-431 `makeSearchBranch` 的 CircleGeometry(1,16) 压成 (1.3,1,0.53) 椭圆 + 独立 MeshBasicMaterial(INK_HEX, opacity .48)，animate.ts `animateSearchBranch` 每帧贴地倾斜。

seed 数量与出处（crit 22）：city.ts:122 ropeStation(w,d,h+1)、:187 ropeway、:349 顶置投料立管；stationHall.ts:123；stationTower.ts:95/96/97；stationsHarbor.ts:81/82/83/108/109/150/180/181/210/211；stationsTown.ts:46/135/136/246/247。`k.shadow(x,z,w,d,h)`（geometry.ts:870-872）只存轴对齐矩形 + 高度 h（2–20，用作投影长度乘子），无旋转、无轮廓。

每帧算法（dayNight.ts:377-388）：`l=hypot(sunDir.x,sunDir.z)`；`reach = lerp(0.16, lerp(1.02,0.42,smoothstep(0,0.8,sunY)), smoothstep(-0.19,0,sunY))/l`；`dx=-sunDir.x*reach, dz=-sunDir.z*reach`；每 seed `ex=dx*h, ez=dz*h` → `scale=(w+|ex|, d+|ez|)`、`position=(x+ex/2, groundY+0.11, z+ez/2)`（矩形只沿轴伸缩、不旋转；夜里 reach 收到 0.16/l 成短影）。22 mesh × 2 次写 = 每次 applyHour 44 次 transform 写。

**轮廓（footprint）可得性**：现在只有包围矩形，没有每个 caster 的真实轮廓。三条可行来源：
(a) `GeoKit.batch` 桶自带世界坐标（`pushTri` 写入前 `addGeom` 已 `applyMatrix4`，geometry.ts:750-775），key 为 `role|station`；flushKit 里可直接对某站/某 role 的顶点算 XZ 凸包或 bbox —— 零调用点改动、零新几何采集，但粒度是「桶」或「站」，不是单栋楼。
(b) `captureStation`（buildCity.ts:88-110）已经在建站时算出每站静态几何 AABB（`box`）与 `topY`（pickRadius 内最高点）；这些值在 buildCity.ts:138-149 生成 `StationNode`，而 `flushKit` 在 :151 才调用 → 想用「每站轮廓 + 站顶高」只需把 station 的 box/topY 传进 flushKit（现有数据，无需重算）；10 站 + env。
(c) 要在 22 个 caster 上做真轮廓：要么在 `GeoKit.shadow()` 记录当前 `this.station` 并事后按站/role 求凸包，要么在 22 个调用点改传多边形（现调用点多数只有 w/d，部分带 ry 旋转，未传）——成本最高，不建议。
柔边没有贴图时只能走顶点 alpha（three 支持 `color` 属性 itemSize 4 的 USE_COLOR_ALPHA）或自写 ShaderMaterial 的边距衰减；现有 glow 的 128px CanvasTexture 是唯一贴图，属存量。

**引用**：front/app/features/home/scene/flush.ts:134 flushKit shadowMat、front/app/features/home/scene/dayNight.ts:377 applyHour shadow loop、front/app/features/home/scene/geometry.ts:870 GeoKit.shadow、front/app/features/home/scene/geometry.ts:39 ShadowSeed、front/app/features/home/scene/buildCity.ts:88 captureStation、front/app/features/home/scene/movers.ts:413 makeSearchBranch

<!-- pinned 2026-12-08T16:44:35Z -->

## 材质桶 / PAL vs PAL_B / 回退 unlit 影响面
<!-- goal: none -->

材质桶结构（style B 的 Lambert 全在这三处）：
- 角色材质：`GeoKit.matOf(role, ground)`（geometry.ts:282-320）按 `ground?`+role 缓存**一个共享** `MeshBasicMaterial{vertexColors:true}`；`pipeGlass` 额外 transparent .26/depthWrite:false；polygonOffset 来自 `GROUND_LAYER`（ground 桶按层 0–6）与 `ROLE_OFFSET`（quayWall [-1,-1]）。同时登记 `MatReg{m, base, kind, role}` 进 `k.reg`（applyHour 逐条写 color）。
- 色板双份：`paint` Map 存 `{base, a, b}`；`setStylePalette` 把 base 在 `PAL`(a) / `PAL_B`(b) 间切（PAL 98 键；PAL_B ~30 条覆盖，未覆盖回落 PAL）。PAL_B 是「顶点色 × Lambert」双重变暗后的提亮补偿，注释写明。
- flushKit 分桶（flush.ts:69-98）：遍历 `k.batch` + `k.groundBatch`，每个 `role|station` 桶建 1 个 Mesh（材质 `a`：env 用共享 matOf，halt 站用 `k.stationMat` clone 但色仍共享）；非 hill 桶再建 Lambert `b`：halt 站 → `k.stationLambert`（geometry.ts:364-380，按 `l:station|g:role` 缓存 + 绑站级开关），env → **每桶 new 一个** `MeshLambertMaterial{vertexColors, polygonOffset 从 Basic 抄}`。`styles[]={mesh,a,b}`，`setStyle` 只切 `mesh.material` 并 add/remove key+ambient（flush.ts:121-131）。draw call 数 = 桶数，不随 a/b 切换变化。
- 动件：`partMat(station, role)`（geometry.ts:405-407）= halt 站走 stationMat、其余直接返回 matOf 的**共享 Basic** → 动件与静态 env 同 role 桶**共用同一个材质实例**，且在 B 下仍 unlit（这是「车船像贴在城上的色块」的根因）。动件几何的顶点色由 `shaded()` 用同一 `faceFactor` 现算，与静态各有一份 buffer、不共用顶点色。
- hill/hillFar 永远 Basic（flush.ts:88-92 setHillFog 分支），B 下不吃方向光；这也是 spec 里「唯一已批准 +1 材质写」的来源。

改回全 unlit 的影响面：
1) 删 flush.ts 的 `styles`/`setStyle`/`key`/`ambient`/`lit` 创建（约 40 行）+ `FlushResult.setStyle`、`CityModel.setStyle`（buildCity.ts:68/258/269-273，仓内无外部调用者，`style='A'` 是死路径）；2) `PAL_B` 与 `paint` 的 a/b 双色机制失去意义，可整块删（palette.ts:105-127 + geometry.ts:296-310/326-334）；3) **唯一功能回退**：`setQuayFill`（flush.ts:34-45，仅 quayWall 非 halt 桶的 Lambert 挂 `onBeforeCompile`，`fill = uFarBand * smoothstep(0.08,0.28,diffuse.g)`，把背光面 `max(outgoing, diffuse*1.22)`）在 unlit 下消失 → 远景（r>240）岸壁暗面会掉一档亮度；该判据靠 diffuseColor 的**绿通道**当「分面系数代理」，本身脆弱；4) polygonOffset 不受影响（Basic 本就带）；5) 墨线（LineBasicMaterial）不受影响；6) 测试面：仓内没有任何测试断言 Lambert / setStyle / 灯，`dayNight.test.ts` 只测纯数据表；`useHomeScene.test.ts` mock 掉 buildCity，movers.test 只碰 matOf 路径。
7) 站级停机补丁 `bindStationBody`/`STATION_LAMP_FRAG` 重写 `diffuseColor = uStationBase * uStationTint` 对 Basic 同样生效（今天 stationMat 就是 Basic），删 Lambert 不影响停机去饱和。

**引用**：front/app/features/home/scene/geometry.ts:282 matOf、front/app/features/home/scene/geometry.ts:364 stationLambert、front/app/features/home/scene/geometry.ts:405 partMat、front/app/features/home/scene/flush.ts:69 flushKit buckets、front/app/features/home/scene/palette.ts:105 PAL_B、front/app/features/home/scene/flush.ts:34 setQuayFill

<!-- pinned 2026-12-08T16:44:53Z -->

## 发光体现状（窗灯/路灯/炉火/霓虹/信标/光束/光晕贴片）
<!-- goal: none -->

发光体全部靠「材质 color / opacity 改色」，全仓**零 `emissive`、零 MeshStandard/Phong、零 toneMapping、零 shadowMap**（grep 已确认），所以不存在可复用的 emissive 通路。
1) 窗灯：`win` / `winLit` 两个 role 共用 `MeshBasicMaterial`（kind 区分），applyHour `case 'winLit'`（dayNight.ts:332-334）= `base*tint` 再 `lerp(WARM_HEX #ffcb78, night*0.92)`，win = 向暖色 0.34×night*0.75 混。窗玻璃几何由 `facadeWindow`（geometry.ts:505-540）/`boxOpenings`（:640 附近 `quad(o.role,...)`）推进桶；动件也用同一 role：movers.ts:541 船舱窗、:567 车头灯（`k.dynBox('winLit',…)`）→ 夜里与建筑窗同色。
2) 路灯：`lampHead` role（kind 'lamp' → lerp GLOW_HEX #fff2c8，night 全额）+ `k.glow(x,y+0.14,z,5.4)` 贴片（terrain.ts:479-484）。城市里 7 个循环调 `lamp()`（city.ts:317-323）共 **42 盏**。
3) 光晕贴片：flush.ts:141-164 造 1 份 `glowMat`（MeshBasicMaterial + AdditiveBlending + depthWrite:false + opacity 0，applyHour 写 `night*0.85`）+ 1 份 128px 径向渐变 CanvasTexture（sRGB），每个 glow 一个 mesh（共用 geo/mat）→ **共 47 个 mesh = 47 draw call**（42 路灯 + 防波堤灯 city.ts:394 + ⑧ 檐下三盏 stationsTown.ts:198-203 + ⑩ 报刊亭 1 盏 :239）。站内 glow 记 `stationGlows`，停机时 `visible=false`（buildCity.ts:280-285）。
4) 炉火：`ember` role（kind 'ember' → EMBER_GLOW_HEX #ff7a3d × night*0.92）×2 处（stationsHarbor.ts:166/167）+ 7 个烟团各自独立 Basic（sky.ts:222-230，`bindStationBody(mat,4)`，animate.ts 每帧写 opacity/位置）。
5) 霓虹：`neon` kind（NEON_GLOW_HEX ×night*0.92），4 处 box（stationsTown 报头/旗/亭 + stationsHarbor 塔顶）。
6) 扫描环/屏：`screen` kind（SCREEN_GLOW_HEX ×night*0.9），stationsTown.ts:30 + stationTower 扫描环。
7) 航空灯 / ping：stationTower.ts:63 `beacon` 自带 Basic（BEACON_HEX, vertexColors），animate.ts `animateTower` 每帧写 color（乘 tint + 呼吸）与 ping 的 scale/opacity/color；ping 是 RingGeometry Basic（PING_HEX, DoubleSide, opacity 0）。
8) 灯塔光束：movers.ts:952-968 `beamMat`（BEAM_HEX, vertexColors 两端 1→0, AdditiveBlending, DoubleSide, fog:false, opacity=night*0.42），2 片梯形 mesh，animate 里绕 y 转。
9) 日/月/星：sky.ts Basic（太阳 Circle）与 PointsMaterial；applyHour 写 position / opacity / visible。
10) 语义色 `flow` 9 个 role：applyHour 只向原色靠 0.4×night，无亮度上限。

结论：做「窗灯柔光」只能在 (i) 现成 47 个加色贴片（位置在灯/亭，不在窗上）(ii) winLit 材质 color 曲线 (iii) 给窗面加程序化软边（需给窗 quad 补 UV 或拆细顶点）三者里选；新增加色贴片/新贴图正撞现行 spec 禁令。

**引用**：front/app/features/home/scene/flush.ts:141 glow patches、front/app/features/home/scene/dayNight.ts:330 applyHour light lerps、front/app/features/home/scene/terrain.ts:479 lamp、front/app/features/home/scene/movers.ts:952 beam、front/app/features/home/scene/stationTower.ts:63 beacon、front/app/features/home/scene/animate.ts:229 animateTower

<!-- pinned 2026-12-08T16:45:13Z -->

## applyHour 每帧写入清单与 diff 守卫现状
<!-- goal: none -->

`applyHour`（dayNight.ts:277-392）**没有任何内部 diff 守卫**，被调用就全量写。写入清单（逐行）：
uniform：`skyU.uTop/uHor`(282/283)、`waterU.uDeep/uShallow`(285/286)、`skyU.uSun`(290)、`skyU.uGlow`(292/294)、`waterU.uSunDir/uSunCol/uSky`(296-298)；`sc.sunDir/sc.moonDir`(288/289) 是 Vector3 暂存。
CPU 色/状态：`sc.tint.setRGB`(284，就是 GeoKit.stationTint 同一实例 → 站级补丁 uniform 白拿，无需另写)、`sc.horizon`→`fog.color`(306)、`sunMesh.position/lookAt`(308/309)、`sunMat.color`(310)、`sunMesh.visible`(311)、`moonMesh.position/lookAt`(312/313)、`moonMat.opacity`(314)、`starMat.opacity`(315)、`stars.position`(316)。
`ctx.reg` 循环（321-368）：每个 MatReg 写 `m.color`（约 98 个 role 级材质，含 ground 变体），`kind:'ink'` 额外写 `opacity`(356)；hill 分支按 `hillSilhouette(hour)` 写。
烟：7 个 `mat.color`(371-373)。贴片：`glowMat.opacity`(374)、`beamMat.opacity`(375)、`shadowMat.opacity`(376)。假影：22 mesh × (scale+position)=44 写(377-388)。末尾 `ctx.night`(390)。
真正的守卫在外面：`sceneRuntime.applyClockHour`（:161-166）只在 `clock.hour !== appliedHour` 时调 applyHour（暂停 → 一次都不调，`useHomeScene.test.ts:322-340` 锁这个）；`sceneRuntime.frame`（:167-171）只在 `clock.playing` 时调 `city.animate`；`buildCity.syncFarBand`（:202-217）把 r 240–260 量化成 32 档，只有档变才写 `fog.near/far`+`waterU.uFogNear/uFogFar`+`farBand.value`+`dayNight.hillLift`（这是全仓唯一的变更检测写）。
播放中 96 秒/天 → 每帧 hour 变 ~0.00417h，applyHour 实际**每帧全量跑**（所以「新增每帧写 MUST 带 diff 守卫」正是 spec 对灯/后期限定的口径）。
海面/天空联动：`TINT` 不是 uniform，是乘进每个材质 color 的共享 Color；海面走 `sky.ts:96-108` shader（uDeep/uShallow/uSky + 与天穹共用的 uTop/uHor/uSun/uGlow + uSunDir/uSunCol，雾终点 `skyColor(-v)`）；`scene.fog`（buildCity.ts:38-40，near 170/far 470）只被 applyHour 写颜色、被 syncFarBand 写距离。

**引用**：front/app/features/home/scene/dayNight.ts:277 applyHour、front/app/features/home/scene/sceneRuntime.ts:161 applyClockHour、front/app/features/home/scene/buildCity.ts:202 syncFarBand、front/app/features/home/scene/sceneRuntime.ts:167 frame

<!-- pinned 2026-12-08T16:45:32Z -->

## 测试锁定值 / 场景测试面 / change-scope 判定
<!-- goal: none -->

`dayNight.test.ts`（97 行）只测纯函数，**不测 applyHour / 材质 / 灯 / 影**。锁定值：
- 12:00：`tint === {1,1,1}`、sky[0]=#6fa8d6、sky[1]=#d8e6ee、water[0]=#5d8d97、water[1]=#a9c4c0、night 0、day true；
- 0:00：`tint === {0.25,0.32,0.54}`、sky[0]=#0a1226、water[1]=#22405e、night 1、day false；
- 15:00 night=0、17:30 0<night<1、21:30 night=1；13.8 落在 12→15.6 中点（tint r=1, g=(1+0.97)/2, b=(1+0.92)/2；sky[0] 两端均值）；10.0 = 9→12 段 1/3；sampleKeys 长度 sky=2/tint=1/water=2；24h 回绕（24=0、25.5=1.5、49.25=1.25、-0.5=23.5）；sunDirection 归一化 + 6 时 y≈0 + 正午最高 + 0 时最低；`nightFactor` 0.2→0、-0.2→1、0.03 介于中间。
→ 只要动 `SKY/TINT/WATER` 三张表或 `sunDirection()` 时间映射，这几条必红，必须同步改锁定值（tasks 5.2 已有此约束）。

其它相关测试面（都不断言材质/Lambert/灯/假影几何）：
- `useHomeScene.test.ts`（440 行）：运行时生命周期；:322「暂停时钟只在首帧和 seek 时应用昼夜」用 `applyHour` mock 调用次数锁「暂停零写」；:390 上下文丢失恢复要重设尺寸+重 applyHour；另测 flow 映射/occlusion。
- `movers.test.ts`（515 行）：路段实体色、候选源 0.82 透明度、索道去程带载、三角数 ≤150、三态门控、:394「重复同一状态不写颜色」。
- 还有 `cameraRig.test.ts` / `clock.test.ts` / `terrain.test.ts`（fake kit 里 `glow(){}` 打桩）/ `flowSemantics.test.ts`。
- 无任何 perf/预算自动化测试（draw call / 三角形只在人工验收记 review）。

`change-scope.sh` 判定：`front/app/features/home/scene/**` 命中 `"$FRONTEND_ROOT"/*` 且非 .md → 只产出 `[frontend] cd front && pnpm lint`，并附提示「前端 typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁」；不会自动给出 typecheck / 单测命令（change-scope.sh:163-200）。

实现期自测口径（与 tasks 10.1 一致）：`cd front && pnpm exec nuxi typecheck`、`pnpm test:unit dayNight useHomeScene --maxWorkers=2`（参数不带 `--`）、最后单独 `pnpm build`。

**引用**：front/app/features/home/scene/dayNight.test.ts:12、front/app/features/home/scene/useHomeScene.test.ts:322、front/app/features/home/scene/movers.test.ts:394、scripts/harness/change-scope.sh:163

<!-- pinned 2026-12-08T16:45:46Z -->

## 首页场景投影覆盖范围（有影 / 无影清单）
<!-- goal: none -->

影的唯一入口是 `GeoKit.shadow(x,z,w,d,h)`（geometry.ts:870-872，只 push `{x,z,w,d,h}` 进 `shadowSeeds`），全仓共 **22 个调用点**，全部落在**静态站体/门架/烟囱**上。`flush.ts:134-158` 把每个 seed 建一个独立 Mesh（共用 `shadowMat` + 单位 `PlaneGeometry(1,1).rotateX(-π/2)`，scale=w/d，y=groundY+0.11），另用同一材质合出一块「贴地接触阴影」合并网格（外扩 0.3）。`applyHour`（dayNight.ts:376、383-388）每帧只改 `shadowMat.opacity`（lerp 0.11→0.46）+ 每 mesh 的 scale/position（世界轴伸长 `dx=-sunDir.x*reach`），**不写 rotation**。

有落地影（静态）：① 灯塔站 主楼/收纳棚/灯塔（stationsHarbor.ts:81-83）、② 门机 + 装卸棚（:108-109）、③ 打标车间（:150）、④ 向量炉 + 烟囱（:180-181）、⑤ 标签库 + 档案侧翼（:210-211）、⑥ 台地 + 塔核心 + 控制屋（stationTower.ts:95-97）、⑦ 版块大厅（stationHall.ts:123）、⑧ 印厂（stationsTown.ts:46）、⑨ 发现台 主屋 + 瞭望塔（:135-136）、⑩ 阅读馆 主屋 + 八角报刊亭（:246-247）、索道站房（city.ts:122）、跨街索道 span（city.ts:187）、04 顶置投料立管支撑柱对（city.ts:349）。

无影：
- **树全部无影**。`tree()`（terrain.ts:487-496）= cyl trunk（ink:false）+ 两层 cone（有墨线），没有任何 shadow 调用；14 处调用点（city.ts:266/296/300/302/308/310-312/315/326/328-330/386，含循环共数十棵）。树现在只靠「墨线勾边 + 分面顶点色 faceFactor（faceFactor 见 geometry.ts:141-150）」跟地面区分。
- **流动体只有 `makeSearchBranch` 一个自带椭圆影**（movers.ts:413-431，`CircleGeometry(1,16)` scale SEARCH_SHADOW_RX 1.3 / RZ 0.53，独立 `MeshBasicMaterial` opacity 0.48；每帧跟地在 animate.ts:139-145 写 position + rotation）。其余全无影：船（makeShip）、货车/送报车/回流小车（makeTruck、backTokens）、管内货（makePipeMover）、索道吊厢（makeCabin）、帆船（boats）、走动小人（walkers）、灯塔光束（beam）、报纸飞片（report.sheet）。
- **站内机构全无影**：⑦ lanePlates/beltItems（stationHall.ts）、③ press/tags、⑨ vane/flaps/cands、⑩ papers/mail flag，以及 smoke/clouds。
- 静态小品无影：crateStack 货箱、lamp 灯柱（terrain.ts:476-485）、围栏、管线/管廊、栈桥、码头桩、柱廊、穹顶。
- 特例：② 门机的影是**静态地面片**——门机本体在 animate.ts:33 每帧摆动（x=-5±2.4），影不跟。

**引用**：front/app/features/home/scene/geometry.ts:GeoKit.shadow、front/app/features/home/scene/geometry.ts:ShadowSeed、front/app/features/home/scene/flush.ts:flushKit、front/app/features/home/scene/dayNight.ts:applyHour、front/app/features/home/scene/terrain.ts:tree、front/app/features/home/scene/movers.ts:makeSearchBranch、front/app/features/home/scene/animate.ts:animateSearchBranch

<!-- pinned 2026-12-08T16:56:21Z -->

## GeoKit.shadow 加 shape / ry 的可行性契约
<!-- goal: none -->

**现有契约**：`ShadowSeed {x,z,w,d,h}`（geometry.ts:39-45）、`ShadowDef = ShadowSeed + {groundY, m}`（dayNight.ts:191-199），均无 `shape` / `ry`。落地面是**一个共享几何**（flush.ts:135 `PlaneGeometry(1,1).rotateX(-π/2)`）+ **一个共享材质** `shadowMat`（:134）。改形状/旋转要动的三处耦合：

1. **几何共享 → 必须按形状分几何**：每个 seed 已是独立 Mesh（flush.ts:138-147），所以可以「形状 → 共享几何」表（rect=现有平面；circle=`CircleGeometry(1,16)`；round=圆角矩形多边形，16~24 顶点，半径按 min(w,d) 比例）。零贴图路线不用 uv。若走 shader alpha 路线则相反：共享 PlaneGeometry **自带 uv**，但共享材质 = 共享 uniform，做不了每 mesh 形状，除非按形状 clone 材质（2~3 份）。
2. **材质共享 → opacity 写入点要改**：`dayNight.ts:376` 只写 `ctx.shadowMat.opacity` 一处。一旦按形状/圆角拆材质，这里要改成遍历材质数组（`FlushResult.shadowMat` 是单数，需扩成列表或保留一个主材质 + 派生克隆同步 opacity）。
3. **rotation 与 applyHour 的伸长算法冲突**：`applyHour`（dayNight.ts:383-388）用**世界轴**算伸长 `ex=dx*h, ez=dz*h` 并 `scale.set(w+|ex|, d+|ez|)`、`position.set(x+ex/2, …)`。若影带 `ry`，本地 x 轴 = (cos ry, 0, -sin ry)、本地 z 轴 = (sin ry, 0, cos ry)，必须把 (ex,ez) 投影到本地轴再求绝对值（`exL=ex*cos+ez*... `），否则条状影会朝错误方向拉长。`ry` 本身在 build 时写一次 `m.rotation.y = ry` 即可（applyHour 不碰 rotation）。
4. **贴地接触阴影要跟着变**：flush.ts:148-158 用 w/d 外扩 0.3 生成**世界轴 AABB 四边形**合并成一块网格。形状变圆/加 ry 后这块方片会从圆影四角露出来，必须同步（circle→跳过或换成圆环；ry→同样旋转）。

**调用点可行性**（22 处）：可直接补 `shape`/`ry`（信息都在作用域内）——⑩ 八角报刊亭（stationsTown.ts:247，cyl 8 边，`'circle'`）、① 灯塔（stationsHarbor.ts:83，cyl 10 边 r1.35-2.0，`'circle'`）、④ 烟囱（:181，cyl 10 边 r1.05-1.7，`'circle'`）、⑥ 台地（stationTower.ts:95，16 边 cyl r10.6/11.6，现在是 21×21 方片，`'circle'` 最划算）、索道 span（city.ts:187，`ang`/`hlen` 在作用域，`ry=ang`、w≈hlen+2、d≈1.2）。其余 17 处的几何确实是**轴对齐矩形**（所有 k.box 都没传 ry；stationHall/city 站房也无旋转），`shape='rect'` + `ry=0` 就是正确值，只是「矩形要不要圆角」是设计选择而非信息缺失。city.ts:349 是**两根支撑柱**（rx±flank，0.18 见方）不是管本身，rect 合理。

**引用**：front/app/features/home/scene/geometry.ts:ShadowSeed、front/app/features/home/scene/dayNight.ts:ShadowDef、front/app/features/home/scene/flush.ts:flushKit、front/app/features/home/scene/dayNight.ts:applyHour

<!-- pinned 2026-12-08T16:56:21Z -->

## 窗面 UV 现状与窗灯柔边最小改动路径
<!-- goal: none -->

**结论：全场景零 UV。** `Bucket = {role, station, pos, col, nrm, line}`（geometry.ts:52-59），`createBucket` 只建这四个数组；`flush.ts:73-75` / `geometry.ts:839-841`（shaded）/ `flush.ts:114`（墨线）落地时只 setAttribute `position` / `color` / `normal`。逐顶点可用属性只有：`position`、`color`（faceFactor 线性化的标量广播到 RGB，geometry.ts:141-150 `linearFactor`）、`normal`（Lambert 要用）。没有任何 uv / 第二个空间属性。

**窗面现状**：
- `facadeWindow`（geometry.ts:505-540）玻璃 = **单个 quad**（`facing(role, -half, 0, half, h, glass, glass, 0,0,1)` → `quad` → `pushTri` ×2，共 6 顶点），四周是 `iron` 框条/边壁（十几个 quad）。
- `boxOpenings`（quad 调用在 geometry.ts:648 附近，经 `private openFace` :605-670）玻璃同样是**单 quad**，走 `pushQuadFacing`（:110-120，也会换绕序）。
- 玻璃和「方块窗 / 屏幕 / 灯头」共桶：`box('winLit'|'win')` 也被调用（city.ts:117/362/366/370、stationsHarbor.ts:206），所以 `win|env` / `winLit|env` 是**一个合并 mesh 一个材质**（`matOf` 按 role 唯一）；站级停机另 clone 出 `stationMat` / `stationLambert`（geometry.ts:354-390）。
- `win` / `winLit` 的「亮」是 **material.color** 每帧 lerp（dayNight.ts:329-336，`winLit → ctx.warm`，night×0.92），不是 emissive；style B 下这批材质是 `MeshLambertMaterial`。

**三条最小改动路线**（都由 uv=0 现状倒推）：
1. **加逐顶点属性（真渐变，改动最大）**：`Bucket` 加 `aux: number[]`；`pushTri`（private，调用点仅 geometry.ts:450/494-498/732/831，全是内部）加可选逐顶点 aux（默认 1.0 = 不变）；`quad` 与 `pushQuadFacing` **必须把 aux 按同一套绕序重排**（这是唯一有坑的地方）；flush 时 `setAttribute('aWinEdge', 1)`，再给 win/winLit 材质加 `onBeforeCompile` 做 `smoothstep` 渐隐。
2. **不碰属性，用「多圈四边形 + 新调色板角色」做 2~3 档硬边**：玻璃拆成中心 quad（role 不变）+ 1~2 圈边框 quad（新 role 如 `winLitEdge`，PAL/PAL_B 给更暗值、kind 仍登记 `'winLit'` 让 `applyHour` 照旧动画）。零 shader、零属性；代价是每窗多 6~18 顶点（窗数：`facadeWindows` nx×nz×2 面，全城约数百扇），且边是台阶不是渐变。
3. **不改几何，靠 shader 用 role 级 uniform**：能做「整批窗统一柔边」但做不了「每窗中心亮」，除非补 uv → 回到路线 1。

**关键冲突**：`win`/`winLit` 材质已经各自挂了一个 `onBeforeCompile` + `customProgramCacheKey`（geometry.ts:337-349 `bindStationBody`，站级停机去饱和/熄灯 `STATION_LAMP_FRAG` 会在 `diffuseColor` 上重写颜色）。塞第二条 `onBeforeCompile` 赋值会**覆盖**停机逻辑，正确做法是在 `patchStation` 的注入串里追加（decl/before/after 已有三个插槽），并同步扩展 `customProgramCacheKey`——这是实现时最容易踩的一处。

**引用**：front/app/features/home/scene/geometry.ts:Bucket、front/app/features/home/scene/geometry.ts:pushTri、front/app/features/home/scene/geometry.ts:quad、front/app/features/home/scene/geometry.ts:facadeWindow、front/app/features/home/scene/geometry.ts:boxOpenings、front/app/features/home/scene/flush.ts:flushKit、front/app/features/home/scene/dayNight.ts:applyHour
