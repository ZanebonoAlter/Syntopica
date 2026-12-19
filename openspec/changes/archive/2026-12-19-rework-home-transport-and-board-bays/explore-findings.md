
## poll→场景数据流与 rebuild 契约
<!-- goal: G3 -->

poll → scene 链路：front/app/api/poll.ts:13 PollBundleData{schedulers,tag_queue,embedding_queue?,notifications}；front/app/composables/usePollBundle.ts 模块级单例把数据分发到 useState 键（poll:schedulers / scheduler:analysis-paused / tag-queue-progress:status / embedding-queue-progress:status / poll:sample）；front/app/features/home/composables/useHomeMapData.ts:131 读这些键 + 首屏端点组 snapshot，暴露 pollSample/ingestSample/snapshot(computed)。HomeMap.vue:115-124 只把 {poll, ingest, stageCut, report, readSnapshot} 传给 useHomeScene；useHomeScene.ts:127-191 watch 这些 ref 后调 applyThroughput/setStationHalt/setPrinting/dispatchPaper/updatePulse。场景只建一次：createSceneRuntime sceneRuntime.ts:102 buildCity 只调一次；useHomeScene 只在 container/enabled 变化时 boot/teardown（258-278），snapshot 变化绝不重建城市。movable 状态更新接口在 movers.ts Dynamics(134-184)：setDensity/setSpeed/setTone/setMark/applyFlow/syncVehicleCargo/setPrinting/dispatchPaper，applyThroughput(112-126) 是快照→车流入口。⑦版块区静态固定 12 跨（stationHall.ts:11 HALL.nb=12，一条线=一个版块，泳道牌数组 13 LANE_N），目前无按实际板块数隐藏/扩建的运行时接口。

**引用**：front/app/api/poll.ts:13、front/app/composables/usePollBundle.ts:88、front/app/features/home/components/HomeMap.vue:115、front/app/features/home/scene/useHomeScene.ts:127、front/app/features/home/scene/sceneRuntime.ts:102、front/app/features/home/scene/movers.ts:112、front/app/features/home/scene/stationHall.ts:11

<!-- pinned 2026-12-18T07:21:05Z -->

## 底栏版块卡 HomeBoardHoverCard 契约
<!-- goal: G3 -->

底栏版块卡组件是 front/app/features/home/components/HomeBoardHoverCard.vue（props 只有 {board: RadarBoard}，纯展示，无 hover 定位逻辑/不 Teleport，浮层定位由父级 AppTooltip tone="surface" 承担，见 HomeBoardRanking.vue:44-62）。字段取自 RadarBoard（api/normalizers/boardRadar.ts:132）：label/attention/tagCount/clueDays(14天矩阵)/lanes(取 threadCount14d 前3条，lines 15,44-57)/reportTitle；trendOf/tierLabel/attentionText 来自 boardRadarHelpers。注意现有卡有 `tagCount ?? '—'` 与 unknown 行占位横线（33,80），与首页红线 4「不写占位横线」冲突，复用需清理。HomeBoardHoverCard 本身不是 App* 外壳、底色/阴影/描边依赖 AppTooltip 的 surface tone。

**引用**：front/app/features/home/components/HomeBoardHoverCard.vue:7、front/app/features/home/components/HomeBoardHoverCard.vue:15、front/app/features/home/components/HomeBoardHoverCard.vue:44、front/app/features/home/components/HomeBoardRanking.vue:60、front/app/api/normalizers/boardRadar.ts:132

<!-- pinned 2026-12-18T07:21:05Z -->

## 阅读层按板块筛选现状与缺口
<!-- goal: G3 -->

阅读层按板块筛选现状：HomeReadingLayer.vue:10 只接收 target {feedId?, articleId?}，调 FeedLayoutShell 的 openReading(props.target)(line 20)。FeedLayoutShell.vue:330 openReading({feedId,articleId}) 仅在 embedded 生效，会 selectedBoard=null(336) 并 loadArticles；defineExpose line 365 只暴露 openReading/dismissReadingStep。板块筛选是组件内部 ref selectedBoard(68)，不是 query param/store composable；buildArticleFilters line 212-213 映射到 filters.concept_id=Number(selectedBoard)，loadArticles(266-268)；handleBoardClick(481-489) 切换 selectedBoard 后重拉；embedded 下 boards 由 loadBoards()(72-85, 277) 调 useSemanticBoardsApi().getBoardsNormalized() 拉取，传给 AppSidebarView:750。无按 boardId 打开阅读层的现成入口；需给 openReading(target) 增加 boardId/conceptId 分支并保留 selectedBoard。首页底栏版块卡 HomeBoardRanking.vue:46 目前是 NuxtLink to `/tags/${boardId}`（跳走），不是阅读层。

**引用**：front/app/features/home/components/HomeReadingLayer.vue:10、front/app/features/shell/components/FeedLayoutShell.vue:330、front/app/features/shell/components/FeedLayoutShell.vue:365、front/app/features/shell/components/FeedLayoutShell.vue:481、front/app/features/shell/components/FeedLayoutShell.vue:212、front/app/features/home/components/HomeBoardRanking.vue:46

<!-- pinned 2026-12-18T07:21:22Z -->

## 场景浮层逐帧定位与点击入口
<!-- goal: G3 -->

场景 DOM 浮层与逐帧定位 API：useHomeScene 返回 onFrame(cb)(useHomeScene.ts:313-322)，cb 签名 FrameCallback(sceneRuntime.ts:22) = (points: StationPoints, view: {r,phi}) => void；points 只有 10 个站的投影（stations.ts:65 Record<StationId,StationPoint>），不含版块工位/任意锚点；runtime 每帧 frame() sceneRuntime.ts:246-261 先 city.projectStations 再触发回调，再 render。HomeBadgesLayer.vue:245 用 scene.onFrame(layout) 逐帧定位徽章，layout(117-207) 做 45/46 水平偏移数组 OFFSETS(37-39) + 24px 网格兜底搜索(160-171) + 避让顶栏/控制条。scene.onStationPick(cb)(HomeMap.vue:318-326) 点击 → openStation(station.id)；画布拾取 pickStationAt(sceneRuntime.ts:349-355) 走 city.pickStation 射线 AABB；DOM 热区是 data-home-station 徽章 + canvasHost @click.self。若点工位打开阅读层按板块筛，最近入口是 HomeMap.openStation / emit('open-reading') 与 FeedLayoutShell.openReading，需扩展 payload+FeedLayoutShell 内部 selectedBoard。工位锚点不能在现有 onFrame points 里拿到，需在 city/projectStations 侧新增工位投影或由城市暴露工位 anchor。

**引用**：front/app/features/home/scene/useHomeScene.ts:313、front/app/features/home/scene/sceneRuntime.ts:22、front/app/features/home/components/HomeBadgesLayer.vue:245、front/app/features/home/components/HomeMap.vue:318、front/app/features/home/components/HomeMap.vue:199

<!-- pinned 2026-12-18T07:21:22Z -->

## ⑤→⑥ 运输支线现状（语义/路线/停发/动画）
<!-- goal: none -->

⑤→⑥ 段：FLOWS 条目为 { id:'search-branch', from:5, to:6, carrier:'path', entity:['tag','embedding'], driver:null }（flowSemantics.ts:29；Carrier 枚举 line 4；实体组合 line 15）。路线为 CurvePath：LineCurve3 (60.4,-10.4)→(56.9,-10.4)、QuadraticBezier 拐角到 (56.4,-10.9)、直线到 (56.4,-62.5)、拐角到 (55.9,-63)、直线到 (26.1,-63)，所有点 y=0（movers.ts:203-219，注释 line 204 明写小径已删/停发/待本 change 换空中载体复用路线）。makeSearchBranch 构一组 tag+embedding：cargo Group 两个子 Mesh 各 scale 0.73、x 偏移 (0.5-i)*1.04=±0.52；共用椭圆投影 CircleGeometry 半径 SEARCH_SHADOW_RX=1.3 / RZ=0.53，INK_HEX opacity 0.48（movers.ts:434-453）；当前停发：cargo/shadow.visible=false（449-451）、route('search-branch',[cargo]) 后 baseCount=0/visible=0（1026-1030）、syncVisibility 对 search-branch 强制 count=0 且 visible=false（1047-1058）、setDensity 强制 baseCount=0（1115）。保留下来的：searchBranchPath 路线常量、FLOW_SEMANTICS 行、entityParts 的 tag/embedding 造型、bindFlowVisualScale 的 branch 缩放/朝向逻辑（832-878）、animateSearchBranch 每帧仍按 u=(anim/30)%1 驱动（animate.ts:67,128-148，位置在 surfaceY+0.3+0.12*sin(u*8π)）。无 InstancedMesh，全部普通 Mesh/Group。

**引用**：front/app/features/home/scene/flowSemantics.ts:15、front/app/features/home/scene/flowSemantics.ts:29、front/app/features/home/scene/movers.ts:203、front/app/features/home/scene/movers.ts:434、front/app/features/home/scene/movers.ts:1026、front/app/features/home/scene/movers.ts:1047、front/app/features/home/scene/movers.ts:1115、front/app/features/home/scene/animate.ts:128

<!-- pinned 2026-12-18T07:23:18Z -->

## 场景 onFrame 钩子与锚点 overlay 机制
<!-- goal: none -->

场景每帧钩子：SceneRuntime.onFrame(cb) 把回调放进 frameCallbacks Set 并返回删除函数（sceneRuntime.ts:472-475）；frame() 中顺序为 clock.tick → city.animate（仅 playing）→ city.updateCamera → applyClockHour → city.projectStations(cssW,cssH) → 对每个 cb 调 cb(points, {r: orbit.r, phi: orbit.phi}) → renderer.render → opts.onTick（sceneRuntime.ts:246-260）。useHomeScene.onFrame 包装并转发给 runtime，支持 runtime 前后注册（useHomeScene.ts:194-197,313-322）；内建 lateWatcher rt.onFrame(d.syncVehicleCargo)（245）。消费者：HomeBadgesLayer.vue:245（layout(points, view)，117-207 行）、HomeStationPanel.vue:356（place）、HomeTour.vue:118（update）。锚点投影：buildCity.projectStations(width,height) 对每站 updateAnchor 后调用 projectAnchor，用 tmp.copy(anchor).project(camera)，x=(tmp.x*0.5+0.5)*width、y=(-tmp.y*0.5+0.5)*height、inFrustum=frustum.containsPoint（buildCity.ts:247-254,310-323）；返回 StationPoint 含 roof/fallback 三个候选点（types.ts:24-36）。徽章层避让：OFFSETS 由 DX=[0,46,-46,92,-92] × DY=[0,-24,24,-48,48,-72,72,-96,96] 生成（HomeBadgesLayer.vue:33-39），fits 检查边界/引线/overview/已放盒子冲突（148-158），角落兜底按 24px 网格从 top 到 bottom 找最近空格（160-171）。新工位/气泡层应直接用 onFrame 投影点定位，不复用这套避让。

**引用**：front/app/features/home/scene/sceneRuntime.ts:246、front/app/features/home/scene/sceneRuntime.ts:472、front/app/features/home/scene/buildCity.ts:247、front/app/features/home/scene/useHomeScene.ts:313、front/app/features/home/components/HomeBadgesLayer.vue:37、front/app/features/home/components/HomeBadgesLayer.vue:117、front/app/features/home/components/HomeBadgesLayer.vue:245

<!-- pinned 2026-12-18T07:23:18Z -->

## ⑦ 板块工位数据/合批与 ⑦ 周边旧账坐标
<!-- goal: none -->

⑦ 工位：HALL={x0:86,bw:3.3,nb:12,z:-22.1,d:7,y:DECK_Y(4)}（stationHall.ts:11）；LANE_N=[5,4,6,5,4,6,5,4,6,5,4,5]（line13，注释 line12「风格化示意，不绑数据」）；LANE_TIER=['laneL1','laneL2','laneL3']（15），LANE_G=[2.1,1.5,0.95]（17）。12 跨循环在 81-122；屋顶分跨 [0,3,7,9,12]（51-53）、钢柱索引 [0,3,7,9,nb]（73）、通风筒 bay [4,10]（74）都硬编码 12。静态几何走 k.batch（key=`${role}|${station??'env'}`，geometry.ts:429-436），flushKit 每桶合并成一个 Mesh（flush.ts:69-104，name=`${role}|${station}`，matrixAutoUpdate=false）；lanePlates/beltItems 是 k.dyn 独立 Mesh（stationHall.ts:113,119），再由 batchStationMovers 转 InstancedMesh：lanePlates key=`${g}|${positionOf(m.geometry).count}`（instanceBatches.ts:70-78），batch() 每材质一个 InstancedMesh，DynamicDrawUsage，frustumCulled=false，按 source.visible 只填可见实例，setMatrixAt(index, source.matrix)，mesh.count=used（instanceBatches.ts:16-68）。所以「预建上限+显隐」有先例：visible=false 跳过提交（line 50）、movers syncVisibility 按 count 切 object.visible（movers.ts:1047-1068）、setDensity 管 baseCount（1110-1117）；lanePlates 也已有逐件 scale.y 驱动（animate.ts:249-252）。⑦ 占地（含厂房+南侧流水线）：x 86..125.6、z 约 -25.6..-10.75（plinth x 85.4..126.2/z -26..-18.2，stationHall.ts:49,89-97；HALL 计算 86..125.6），slab2 到 x=130（city.ts:282,285），R2 版块街 x14..108 z-14..-10（289）。B 移交旧账坐标：⑧ 主楼 plinth x79..93/z-51..-40（stationsTown.ts:18-23）骑在 V3 纵街 x80.5..83.5/z-53..2（city.ts:297）上；④ 烟囱 cx=46+5=51, cz=-6-2.8=-8.8（stationsHarbor.ts:170-175，高到 y+16.45≈20.45；④ 本体 x40..52/z-10.5..-1.5；04→05 管 trunk-embedding 特意走 z=-6.6 绕开，city.ts:65）；北延路 MIDGROUND_ROADS[0] x109..112 z-122..-56（city.ts:500，南端 1 伸进 R8 z-57..-53 line291、北端到 LAND.back=-122，东侧围栏 x113.5 z-120..-68 line509）；V3 路灯 (85.4,-48) 在 city.ts:380，落点落在 ⑧ 主楼包围盒 x79.8..92.2/z-50.2..-40.8 内。东侧预留：midgroundViewBounds 东沿 Math.min(126,...)（city.ts:477,481,483），注释 line486「东侧封顶 x=126」，inField 东田块 x>=124（494）；cameraRig 平移 TARGET_X_MAX=120/-80（cameraRig.ts:15-18）、DEFAULT_ORBIT {x:42,y:12,z:-22,r:160,yaw:0.35,phi:0.47}（30-37）、LAND {left:-240,right:320,back:-122,front:14,dockLeft:-66,dockRight:84}（terrain.ts:219）。

**引用**：front/app/features/home/scene/stationHall.ts:11、front/app/features/home/scene/stationHall.ts:13、front/app/features/home/scene/geometry.ts:429、front/app/features/home/scene/flush.ts:69、front/app/features/home/scene/instanceBatches.ts:70、front/app/features/home/scene/city.ts:289、front/app/features/home/scene/city.ts:297、front/app/features/home/scene/city.ts:380、front/app/features/home/scene/stationsTown.ts:18、front/app/features/home/scene/stationsHarbor.ts:170

<!-- pinned 2026-12-18T07:23:18Z -->

## ⑤→⑥ 支线现状与空中载体接入点
<!-- goal: none -->

flowSemantics.ts:3-5 Carrier 枚举 sea|road|pipe|rope|path；:29 search-branch = {from:5,to:6,carrier:'path',entity:['tag','embedding'],driver:null}（flowSemantics.test.ts:24-27 断言 entity 为 ['tag','embedding']、8 类实体）。movers.ts:203-219 searchBranchPath() 2D 折线点 (60.4,-10.4)→(56.9,-10.4)→拐角(56.4,-10.9)→(56.4,-62.5)→拐角(55.9,-63)→(26.1,-63)，全部 y=0；:230 curves.searchBranch 挂上；:434-453 makeSearchBranch() 造 cargo Group（tag+embedding 两件缩 0.73，x 偏移 ±0.52，SEARCH_SHADOW_RX 1.3 / RZ 0.53）；change B 停发三处：movers.ts:449-451（cargo/shadow.visible=false）、:1026-1030（branchPool.baseCount=0）、:1047-1058 syncVisibility 强制 count 0、:1115 setDensity 恒 0；animate.ts:128-148 animateSearchBranch 每帧 u=(anim/30)%1，用 surfaceY 贴地 + 影子跟地形。flowStateOf/applyThroughput 对 driver:null 只按站点/阶段判 halted、不传速率（flowSemantics.ts:101-125）。无飞行器/无人机先例；空中只有索道吊厢（city.ts:67-68 FLOW_GEOMETRY board-cable y=9.2 / report-cable y=11.4；movers.ts:967-983 cabins；animate.ts:47-61）。path3() CatmullRomCurve3 在 movers.ts:198-201。⑤ 标签库 (66,-6) 台地 y=4，穹顶顶 y≈12.9、灯座 y≈13.35（stationsHarbor.ts:194-199）；⑥ 塔台 (26,-74) 台地顶 9.22、塔身 4 段收分共 31 高到 y≈40.2（stationTower.ts:11-12, TOWER_SEGS [[4.6,8.5],[3.6,8],[2.6,7.5],[1.6,7]]），台基半径 12.4。调色板角色：semanticTag #f2b34a、semanticEmbedding #a98bff（palette.ts:69-70）。

**引用**：front/app/features/home/scene/flowSemantics.ts:29、front/app/features/home/scene/movers.ts:203-219、front/app/features/home/scene/movers.ts:434-453、front/app/features/home/scene/animate.ts:128-148、front/app/features/home/scene/stationTower.ts:11-12

<!-- pinned 2026-12-18T08:13:34Z -->

## ⑦ 版块区硬编码 12 跨、合批与可显隐机制
<!-- goal: none -->

stationHall.ts:11 HALL = { x0:86, bw:3.3, nb:12, z:-22.1, d:7, y:DECK_Y }（x 86..125.6，z -25.6..-18.6）；:12-17 LANE_N=[5,4,6,5,4,6,5,4,6,5,4,5]（12 项，合计 59 块牌） 注释「风格化示意，不绑数据」、LANE_TIER ['laneL1','laneL2','laneL3']、LANE_G [2.1,1.5,0.95]；station07() 硬编码索引 nb：屋顶组 [0,3,7,9,12]（role indRoofA/B/C 各自 rise/rows）、钢柱 [0,3,7,9,nb]、通风筒 [4,10]、每跨窗（i%3===1?win:winLit，broad 变宽）、每跨主循环（流水线、龙门、溜槽、货架、传送带、2 个 crateA 线上货 id=i*2+q）、plinth 与 shadow 整条画。静态几何走 k.box → bucket key role|station → flushKit 合成单 Mesh/角色×站（flush.ts:69-104），运行时改不了单跨显隐。动态件走 k.dyn（geometry.ts:854-864 → shaded + partMat + add scene）→ buildCity.ts:155 batchStationMovers → instanceBatches.ts batch()（InstancedMesh per material，key :74 = g|positionOf(m.geometry).count；batch() 以 sources[0].geometry 作统一几何覆盖各源，跳过 !source.visible:50；source.matrix 写入 setMatrixAt；每帧 sync）。现有泳道牌 12×3 档用 mergeBoxes 合成每档几何（stationHall.ts:104-113），animate.ts:243-278 animateLanes 每 2.5s 结算一跨（scale.y = h0 + step）；belts 逐件改 position/scale/material。可复用先例：movers.ts syncVisibility/setDensity 预建池 + visible/scale 显隐。⚠ 无 setBoardBays API、无工位锚点投影（FrameCallback 只 10 站 StationPoints）、无按板开阅读层。

**引用**：front/app/features/home/scene/stationHall.ts:11-17、front/app/features/home/scene/stationHall.ts:49-140、front/app/features/home/scene/instanceBatches.ts:74、front/app/features/home/scene/instanceBatches.ts:16-68、front/app/features/home/scene/animate.ts:243-278

<!-- pinned 2026-12-18T08:13:34Z -->

## poll 合并端点与最近入站文章
<!-- goal: none -->

poll handler: backend-go/internal/admin/handler/poll_handler.go:20 GetPollBundle，路由 admin/routes.go:13 GET /poll；data = schedulers + tag_queue + embedding_queue + notifications.unread；无 boards 段、无缓存层（每次实时查，任何段 err → 500 整体返回 success:false）；顶层还有 analysis_paused / ai_healthy / ai_health_routes / server_time。既有「合并端点下发日报双队列计数」先例 = embedding_queue（embedding_queue_status.go:55；oldest_pending_age_seconds 无值 nil→null 不是 0；完成今日按本地日界算）。前端 front/app/api/poll.ts:13-26 PollBundleData（embedding_queue? 可选）；usePollBundle.ts 模块单例（5/15/30s 自适应、60s ≤4 次、acceptResult 按序号淘汰迟到）；失败保旧值+failed；client-poll-budget spec 有此 requirement。加 recent_ingests 新 repo 方法：articles 表（models/article.go:44: ID, FeedID, Title, CreatedAt, Archived）有 idx_articles_created_at（articles_created_at_index_migration.go:27 单列 created_at）；口径先例 CountArticlesIngestedByFeed（reader/repository/repository.go:231：created_at、不过滤 archived、时间窗 Go 算）；feeds.title = 源名（models/feed.go:7）。建议 N≤8：SELECT articles.id, articles.feed_id, articles.created_at, feeds.title AS feed_title FROM articles JOIN feeds ON feeds.id=articles.feed_id ORDER BY articles.created_at DESC, articles.id DESC LIMIT N（窄投影、走索引、不过滤 archived）。poll 测试：backend-go/internal/admin/handler/poll_test.go（testutil.SetupTestDB + httptest + fakeRegistry，testing.Short skip）。

**引用**：backend-go/internal/admin/handler/poll_handler.go:20、backend-go/internal/admin/handler/poll_test.go:47、front/app/api/poll.ts:13-26、front/app/composables/usePollBundle.ts

<!-- pinned 2026-12-18T08:13:34Z -->

## 板块数据现状与底栏版块卡
<!-- goal: none -->

GET /api/semantic-boards/overview（topicgraph/handler/board_radar_handler.go:19；repository board_radar_repository.go:47 RadarBoardRow / :23 RadarLane / :117 RadarOverview；只返回 status=active 的 board（:158），本机实测 12 个活跃板，每板 lanes 0–3 条（上限 3，按 thread_count_14d），字段 board_id/label/tag_count/report_date/report_title/report_article_count/report_event_count/anchor_date/today_clues/last3_clues/prev3_clues/attention/heat_rule_version/clue_days/data_delayed/data_unavailable/lanes[{topic_id,label,clue_counts,thread_count_14d}]）。前端归一 RadarBoard（front/app/api/normalizers/boardRadar.ts:123-156）。首屏同时拉 /api/semantic-boards（活跃板列表，useHomeMapData.ts:246-255）与 overview；HomeDockBoards.vue 过滤 active。HomeBoardHoverCard.vue props {board: RadarBoard}：label / tierLabel(attention) / attentionText / trendOf / tagCount / clueDays 14 格 / lanes(sorted threadCount14d, slice 3) / reportTitle；宽 296px、无自带定位与玻璃外壳（底色阴影由 AppTooltip tone=surface 提供）；有 2 处占位横线「—」（HomeBoardHoverCard.vue:33 挂 tagCount ?? '—'；HomeBoardRanking.vue:80）。

**引用**：front/app/features/home/components/HomeBoardHoverCard.vue:1-65、front/app/features/home/composables/useHomeMapData.ts:246-255、backend-go/internal/topicgraph/repository/board_radar_repository.go:47

<!-- pinned 2026-12-18T08:13:34Z -->

## 场景锚点/点击/阅读层入口机制
<!-- goal: none -->

帧回调：sceneRuntime.ts:472-475 onFrame(cb) 加 Set；每帧 :256-258 projectStations(cssW,cssH) → cb(points, {r,phi}) → render；FrameCallback 签名 (points: StationPoints, view: FrameView)，points 仅 10 站可选锚点 StationPoint { x,y,inFrustum, fallback?, roof? }（types.ts:25-36, stations.ts:65）。消费方：HomeBadgesLayer.vue:245（layout；:37-39 DX [0,46,-46,92,-92] / DY [0,-24,24,-48,48,-72,72,-96,96] 偏移 + :160-171 24px 网格兜底 —— C 新层 MUST NOT 复用该偏移/网格）、HomeStationPanel.vue:356、HomeTour.vue:118。投影：buildCity.ts:247-254 projectAnchor（Vector3.project → css 像素 + frustum.containsPoint）；310-323 projectStations。场景点击：sceneRuntime.pickStationAt → buildCity.pickStation 射线 vs 站盒；DOM 徽章 button[data-home-station]。阅读层：HomeReadingLayer.vue:10 props target {feedId?, articleId?} → shell.openReading(target)；FeedLayoutShell.vue:330 openReading({feedId, articleId}) 且 :336 强制 selectedBoard.value=null，:365 defineExpose；板块筛选是 local ref selectedBoard（:68），buildArticleFilters :210-213 写 filters.concept_id=Number(selectedBoard)；:481-489 handleBoardClick(boardId) 按板重拉；页面链路 pages/index.vue:48-52 → HomeMap.vue:43-46 emit('open-reading', payload)。

**引用**：front/app/features/home/components/HomeBadgesLayer.vue:37-39、front/app/features/shell/components/FeedLayoutShell.vue:330-365、front/app/features/shell/components/FeedLayoutShell.vue:481-489、front/app/features/home/scene/buildCity.ts:247-254

<!-- pinned 2026-12-18T08:13:34Z -->

## C 移交四笔旧账坐标定位
<!-- goal: none -->

① ⑧ 日报社主楼骑压 V3：⑧ 主楼 stationsTown.ts:23 k.box('stone',86, y+0.45, -45.5, 12.4, 4.8, 9.4) → x 79.8..92.2 / z -50.2..-40.8，plinth(86,-45.5,14,11) → x 79..93 / z -51..-40；V3 city.ts:297 road(k,'road',80.5,83.5,-53,2,1)（含路肩 79.88..84.12），虚线 city.ts:302 dashesZ(k,-53,2,82)；行道树避让 city.ts:361/370 Math.abs(x-82)<5；V3 无 ambient vehicles（无 movers 引用）。② ④ 烟囱：stationsHarbor.ts:170-175 cx=x+5.0=51, cz=z-2.8=-8.8，底半径 1.7 → 覆 x 49.3..52.7 / z -10.5..-7.1；④ 基座 x 40..52 / z -10.5..-1.5；⑤ 基座 x 57..75；slab1 南缘 z=-10；即烟囱立在 ④→⑤ 5 单位宽的过道南端并越出地坪南缘 0.5 压进 R2 步行带，且与 ④→⑤ trunk-embedding 管（z=-6.6）仅 0.624 净距（city.ts:73-78）。③ 北延路：city.ts:500 MIDGROUND_ROADS[0] = {x0:109,x1:112,z0:-122,z1:-56,strip:0}，南端伸进 R8（z -57..-53）1 单位盖住端墙、北端顶到 LAND.back=-122（terrain.ts:219）无任何东西；东侧围栏 city.ts:509 {x0:113.5,z0:-120,x1:113.5,z1:-68}。④ V3 路灯 (85.4,-48)：city.ts:380 for z of [-48,-12.5] lamp(k,85.4,z,...) 落在 ⑧ 主楼盒内。

**引用**：front/app/features/home/scene/city.ts:297-302、front/app/features/home/scene/city.ts:380、front/app/features/home/scene/city.ts:500-509、front/app/features/home/scene/stationsTown.ts:18-23、front/app/features/home/scene/stationsHarbor.ts:170-175

<!-- pinned 2026-12-18T08:13:34Z -->
