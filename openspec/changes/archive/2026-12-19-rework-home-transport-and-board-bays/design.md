<!-- quant-claims: none -->

# rework-home-transport-and-board-bays · 设计

## Context

动机见 `proposal.md`「Why」；行为契约见 `specs/home-pipeline-map/spec.md`（三条 MODIFIED：十站城市地图与拓扑 / 三栏阅读层：容器与入口 / 地面、道具与方向指标的正确渲染；两条 ADDED：板块工位与实际板块数挂钩 / 运输物件气泡）与 `specs/client-poll-budget/spec.md`（一条 ADDED：合并端点下发最近入站文章信号）；视觉与交互契约见 `ui-design.md`（D1–D18）与已批准原型 `ui-prototype/index.html`。

本 change 是**三个独立子系统的改动**（都落在首页）：① 场景里 ⑤→⑥ 换空中载体（纯前端 three.js）；② `/api/poll` 加一段「最近入站」+ 场景上冒气泡（Go + 前端数据流 + DOM 浮层）；③ ⑦ 版块区工位数据驱动（场景几何 + 锚点浮层 + 阅读层入口）；外加 D14–D18 的路网收口。实现前必读的现状代码事实（详见 `explore-findings.md` 六条 pin）：

- **⑤→⑥ 支线**：`flowSemantics.ts:29` `{ id: 'search-branch', carrier: 'path', entity: ['tag','embedding'], driver: null }`；`movers.ts:203-219` `searchBranchPath()` 是 2D 折线（y=0），`:434-453` `makeSearchBranch()` 造 `cargo`（tag + embedding 两件）与贴地 `shadow`；B 的停发三处：`:449-451`（`visible=false`）、`:1026-1030`（`branchPool.baseCount=0`）、`:1047-1058` 与 `:1115`（`search-branch` 分支恒 0）；`animate.ts:128-148` 每帧贴地走。`bindCarrierTones`（`movers.ts:646-700`）对所有非 sea 段登记色调通道，`path` 段 `aerial=false / width=1`。
- **⑦ 版块区**：`stationHall.ts:11` `HALL.nb=12` 写死；`:12-17` `LANE_N` 写死 12 项；`station07()` 的屋顶分组 `[0,3,7,9,12]`、钢柱 `[0,3,7,9,nb]`、通风筒 `[4,10]`、每跨窗与流水线主循环、`plinth` / `shadow` 整条画；静态几何进 `flushKit` 的「角色 × 站」单 Mesh **运行时不可单独显隐**；动态件（泳道牌 / 线上货）走 `k.dyn` → `instanceBatches.batch()`（桶 key = `tier | 顶点数`）。
- **锚点 / 点击 / 阅读层**：`scene.onFrame` 回调只给 10 站投影（`sceneRuntime.ts:256-258`，`buildCity.ts:310-323 projectStations`）；`HomeBadgesLayer.vue:37-39` 的 46px 偏移 + `:160-171` 24px 网格兜底**不复用**；`FeedLayoutShell.vue:330 openReading({feedId, articleId})` 且 `:336` 强制 `selectedBoard=null`，`:481-489 handleBoardClick(boardId)` 已有按板拉文章逻辑（`buildArticleFilters :210-213` → `filters.concept_id`）。
- **板块数据**：`snapshot.boards`（活跃板列表，`/api/semantic-boards`）与 `snapshot.overview.boards`（`RadarBoard`，`/api/semantic-boards/overview`）首屏都拉、随 poll 成功对账刷新；`HomeBoardHoverCard.vue` 只吃 `RadarBoard`，无定位 / 无外壳，有 2 处 `—` 占位（`:33`、`HomeBoardRanking.vue:80`）。本机实测 12 个活跃板、每板 lanes 0–3 条。
- **poll**：`poll_handler.go:20 GetPollBundle` 四段并列、无缓存、任一段失败整体 500；客户端 `usePollBundle` 失败保旧值 + `failed`；`articles.created_at` 有单列索引 `idx_articles_created_at`；口径先例 `reader/repository/repository.go:231 CountArticlesIngestedByFeed`（created_at、不过滤 archived、时间窗 Go 算）。
- **路网**：V3 `city.ts:297`、R8 `:291`、R8 西端收口 `:293-294`、北延路 `MIDGROUND_ROADS[0]` `:500`、V3 虚线 `:302`、R8 虚线 `:303`、R3 `:288`（东端 x=84）、R3 虚线 `:299`、V3 行道树避让 `:361/:370`（`Math.abs(x-82)<5`）、路灯 `:380`（`z=-48` 在 ⑧ 楼内）。V3 / R8 **无任何车流动线**（`movers.ts` 不引用）。`road()`（`terrain.ts:391-405`）三层截面：路肩外扩 0.62、路缘外扩 0.26、端头是开口；两路相交现在是「两条整带硬叠」。
- **`k.rnd()` 是共享固定种子序列**：删路 / 删灯 / 挪树都不消耗 `rnd`（`road/lamp/dashes` 不调 `k.rnd()`），但**行道树循环里的 `continue` 分支会改变后续 `plant()` 次数** → 改避让 predicate 必须保持 `plant` 调用次数不变。

## 决策与实现映射

| ID | 改动 | 文件 / 位置 | 要点 |
| --- | --- | --- | --- |
| D1 | `Carrier` 加 `'air'` | `scene/flowSemantics.ts` | `type Carrier = 'sea' \| 'road' \| 'pipe' \| 'rope' \| 'path' \| 'air'`；`search-branch.carrier = 'air'`；`flowSemantics.test.ts` 断言同步 |
| D2 | 折纸滑翔机 | `scene/movers.ts`（新 `makeGlider()`） | 两片三角翼（`sign` 纸面，`k.dyn('sign', …)`）+ 中脊 / 前缘折线（`iron` 细条）；**只用既有角色**，无新材质 / 贴图 |
| D3 | 3D 航线 | `scene/movers.ts`（`searchBranchPath()` 改 3D）+ `scene/routes.ts`（新 `AIR_ROUTE` 常量） | `CatmullRomCurve3` 点列：`(66, 14.3, −6)` 起飞 → `(60.4, 16.5, −10.4)` → `(56.4, 16.5, −30)` → `(56.4, 16.5, −56)` → `(54, 16.2, −63)` → `(44, 16, −66)` → `(36, 15.8, −69)` → `(29.5, 15.5, −70.5)` 收；巡航 y≈16.5 高于 ⑤ 穹顶 12.9 / 灯座 13.35，避开 ⑥ 塔身（台基半径 12.4） |
| D4 | 飞行动画 | `scene/animate.ts`（`animateSearchBranch`） | `u = (anim / 28) % 1`；首尾各 4% 缩放淡入淡出（`smoothstep`）；机头沿切线、转弯 bank（按切线变化率）；**不画贴地影子**（`SearchBranch.shadow` 删除，`SEARCH_SHADOW_*` 常量一并删） |
| D5 | 恢复可见 | `scene/movers.ts` | 删 `:449-451`、`:1026-1030`、`:1047-1058` 的 `search-branch` 分支、`:1115` 的三元；`driver: null` 语义不变（`flowStateOf` 只按站点 / 阶段判 halted；`bindCarrierTones` 里 `air` 段 `aerial=true, width=2.5`） |
| D6 | 点击说明气泡 | `scene/buildCity.ts`（`pickGlider`）+ `useHomeScene.ts`（`onGliderPick`）+ 新 `components/HomeMoverBubbles.vue` | 射线拾取滑翔机包围盒（每帧更新 `Box3`）；点中 → 气泡 3.5s 自动消；再点 / Esc / 点空白关；**不发请求** |
| D7 | 卡车气泡 | 新 `components/HomeMoverBubbles.vue` + `useHomeScene.ts`（`onFrame` 里透出卡车 / 滑翔机锚点投影） | 只挂 `dynamics.trucks`（3 辆）；文案 `<feed_title> · <title>`；约 7s 一条、同时 1 条、3.2s 生命周期；`pointer-events:none`；长标题**自动换行** |
| D8 | poll 加段 | `backend-go/internal/reader/repository`（新 `ListRecentlyIngested`）+ `admin/handler/poll_handler.go` + `front/app/api/poll.ts` + `usePollBundle.ts` + `useHomeMapData.ts` | `ORDER BY articles.created_at DESC, articles.id DESC LIMIT 8`，join `feeds.title`，窄投影，不过滤 archived；前端 `recent_ingests?` 可选；缺段 / 空 / `failed` → 不冒泡 |
| D9 | 工位跨数数据驱动 | `scene/stationHall.ts`（重构 `station07` 为「每跨一个可显隐组」）+ `scene/buildCity.ts`（`CityModel.setBoardBays(boards)`）+ `useHomeScene.ts`（`flow.boards` watcher） | 预建 12 跨；每跨静态几何**不再进 `flushKit` 的站批**，改为 `k.dyn`（`shaded()` 补顶点色）挂进**每跨一个 `Group`**（`bays[i]`），`setBoardBays` 只切 `group.visible`；屋顶分组改成**按跨**画（每跨一片 `shed`/`gable`，`rise` 按原分组表映射到跨），钢柱 / 通风筒 / 窗 / 流水线 / 货架 / 泳道牌 / 线上货全部进该跨组；`plinth` / `shadow` 改按显示跨数动态缩放（单件 `dyn`，`scale.x = N / 12`，锚在西端） |
| D10 | 泳道牌数据驱动 | `scene/stationHall.ts` + `buildCity.ts` + `animate.ts` | 每跨三档牌**统一几何**（单块 `BoxGeometry(PW,1,0.12)`），牌数用**实例缩放 / 显隐**表达：每跨每档预建 1 块（最多 1 块 / 档，因 lanes ≤ 3 且三档各一块）→ 实际上每跨牌数 = lanes 数（0–3），第 j 热的泳道落第 j 档；`LANE_N` 删除；`batchStationMovers` 的桶 key 回到 `tier`（同形几何） |
| D11 | 工位悬停卡 | 新 `components/HomeBoardBaysLayer.vue`（复用 `HomeBoardHoverCard`）+ `HomeBoardHoverCard.vue`（清 `—`） | 卡内容零新请求；清掉 `tagCount ?? '—'` → `v-if`；`HomeBoardRanking.vue:80` 同步 |
| D12 | 点击工位进阅读层 | `pages/index.vue`、`HomeMap.vue`、`HomeReadingLayer.vue`、`FeedLayoutShell.vue` | `open-reading` payload 增 `boardId?: string`；`openReading({ feedId, articleId, boardId })`：给了 `boardId` 就 `selectedBoard = boardId` 并走 `handleBoardClick` 的拉取逻辑（不给才清空）；`handleBoardClick` 抽 `applyBoardFilter(boardId)` 共用 |
| D13 | 锚点投影 | `scene/buildCity.ts` + `sceneRuntime.ts` + `types.ts` | `FrameCallback` 第二参 `view` 增 `anchors?: { bays: ProjectedAnchor[], trucks: ProjectedAnchor[], glider?: ProjectedAnchor }`（`projectStations` 同时投影，每帧一次）；`CityModel` 增 `pickBay(clientX, clientY)` / `pickGlider(...)`；**不复用**徽章偏移 / 网格 |
| D14 | 删 V3 | `scene/city.ts` | 删 `:297` 道路、`:302` 虚线；行道树避让 predicate `Math.abs(x-82)<5` **保留**（保持 `plant` 次数 = 共享序列不变）；`V3_RELOC` / `SLAB2_RELOC` 不动 |
| D15 | ④ 烟囱不改 | — | 用户拍板保持现状 |
| D16 | 删 R8 + 北延路接 R5 | `scene/city.ts` | 删 `:291` 道路、`:293-294` 西端收口、`:303` 虚线；`MIDGROUND_ROADS[0].z1` −56 → **−39**（伸到 R5 北缘路面边缘，`road()` 带 `mouth` 让口，见 D18）；北端 `z0` −122 → −108 + 路缘收口（`slab('curb', …)` 横一条）+ `MIDGROUND_VILLAGES` 加「北带东村落」3 户；东侧围栏 `z1 −120 → −104` |
| D17 | 删 ⑧ 里路灯 | `scene/city.ts:380` | `for (const z of [-48, -12.5])` → 只留 `-12.5`；`lamp()` 不消耗 `k.rnd()` |
| D18 | 路口净接 | `scene/terrain.ts`（`road()` 加 `mouths` 参数 / 新 `roadMouth()`）+ `scene/city.ts` | 干路在支路口处跳过路肩 / 路缘的让口段（让口宽 = 支路外缘宽），支路端头止于干路路面边缘；先铺全部路肩 / 路缘、再铺全部路面（`groundBatch` 内按 role 顺序已满足：`shoulder` / `curb` 在 `road` / `street` 之前 flush 即可，若不是则调 flush 顺序）；R3 东端 84 → 78 + 收口；覆盖路口：北延路×R5、V1×R5、V1×R3、V1×R1、V2×R5、V2×R2、中带北延路×R5、北带横路×中带北延路、R5×回流道口 |

## 关键实现细节

### 空中航线（D1–D6）

- **路线常量**放 `scene/routes.ts`（与回流道同一真源文件）：`export const AIR_ROUTE = [[66,14.3,-6],[60.4,16.5,-10.4],[56.4,16.5,-30],[56.4,16.5,-56],[54,16.2,-63],[44,16,-66],[36,15.8,-69],[29.5,15.5,-70.5]] as const`；`searchBranchPath(T)` = `new T.CatmullRomCurve3(AIR_ROUTE.map(...), false, 'catmullrom', 0.12)`。
- **`makeTracks` / `bindCarrierTones`**：`search-branch` 的 track 换成同一条 3D 曲线；`air` 段 `aerial = true`（它本来就不贴地），`width = 2.5`；不再给它做地面去饱和色带（`makeStaleMarks` 本来就跳过 `driver: null`）。
- **滑翔机几何**：翼 = 两片直角三角形（`BufferGeometry` 手写 3 顶点 × 2，翼展 2.4、后掠），左右各一片带折角（左右翼面绕中脊各抬 12°）；中脊 = 细长盒（`iron`）；尾翼一片小三角。翼下挂点：`cargo` Group 里 tag / embedding 两件 `position.y = -0.55`、`x = ±0.52`（与现状一致）。整组 `scale 1.0`，与索道吊厢体量相当。
- **动画**：`u = (anim / 28) % 1`；`s = smoothstep(0, 0.04, u) * (1 - smoothstep(0.96, 1, u))`，`group.scale.setScalar(max(0.001, s))`、`visible = s > 0.02`；`yaw = atan2(tangent.x, tangent.z)`、`pitch = -asin(tangent.y / |tangent|)`（机头沿切线）、`roll = clamp(-(dYaw / dt) * 0.6, -0.35, 0.35)`。
- **拾取**：`CityModel.pickGlider(clientX, clientY)`：每帧 `group.updateMatrixWorld()` 后 `Box3.setFromObject(cargo)` 存起来（或直接用当前点 ± 1.5 的固定盒，更便宜）；`Raycaster.intersectBox`。
- **DOM 气泡**（`HomeMoverBubbles.vue`）：两类气泡都在这一个组件里，`scene.onFrame((_, view) => …)`；说明气泡 = `AppGlassSurface` + 一行文字 + 三角引线（CSS `clip-path` 或伪元素，不用新贴图）；`aria-live="polite"`、`role="status"`；Esc 监听在 `HomeMap.vue` 的既有键盘层加一条。

### 卡车气泡与 poll 段（D7–D8）

- **Go**：`repository.ListRecentlyIngested(ctx, limit int) ([]RecentlyIngested, error)`，`RecentlyIngested{ID uint; FeedID uint; FeedTitle string; Title string; CreatedAt time.Time}`，`Select("articles.id, articles.feed_id, articles.title, articles.created_at, feeds.title AS feed_title").Joins("JOIN feeds ON feeds.id = articles.feed_id").Order("articles.created_at DESC, articles.id DESC").Limit(limit)`；poll handler 在既有四段之后加 `data.RecentIngests`（`json:"recent_ingests"`）；**查询失败沿用既有口径**（整包 500）——保持与其它段一致，客户端本来就保旧值。
- **前端**：`PollBundleData.recent_ingests?: RecentIngest[]`；`usePollBundle` 新 `useState<RecentIngest[] | null>('poll:recent-ingests')`（`null` = 未知 / 缺段；`[]` = 明确无数据），分发同其它键；`useHomeMapData` 透出 `recentIngests`；`useHomeScene` 的 `flow` 增 `recentIngests`，组件里用 `setInterval`？**不**——气泡节拍用场景时钟（`anim`）在 `onFrame` 里算（`floor(anim / 7)` 变化时从 `recent_ingests` 顺序取下一条），不新开定时器。
- **气泡文案**：`<feed_title> · <title>`；CSS `max-width: 220px; white-space: normal; overflow-wrap: anywhere;`（长标题自动换行，不截断）；淡入 120ms / 淡出 200ms（用 `--duration-*` token，不用 `transition-all`）。
- **锚点**：卡车 `dynamics.trucks[i].g` 的 `getWorldPosition()` 投影（每帧）；选哪辆：按 `hash1(bubbleIndex, 7) % trucks.length`。

### ⑦ 工位数据驱动（D9–D13）

- **每跨一组**：`station07()` 返回 `HallParts { bays: BayGroup[], plinth: Mesh, shadow: Mesh, lanePlates, beltItems }`，`BayGroup { g: Group, index, cx }`；跨内所有几何用 `k.dyn(role, geometry, g, ink)`（`shaded()` 会补顶点色与 `ink` 线），**不走 `k.box`**（那是进站批的）。`k.dyn` 的材质用 `partMat(station, role)`，⑦ 不是停机站，所以就是共享 `matOf(role)` → 同 role 的跨组仍是同材质；draw call 数 = 每跨的 role 数 × 可见跨数（预估每跨 ~10 role → 12 跨 120 call，比现状 ~5 个站批多约 115，仍在 600 内；若超，改用 `instanceBatches.batch` 对「同 role 同形几何」合批）。
- **屋顶分组**：原 `[0,3,'indRoofA',1.1,1]` 等四段改成「每跨一片」：跨 i 的 role / rise / rows 查同一张表 `ROOF_OF_BAY(i)`；`shed()` / `gable()` 改为生成 `BufferGeometry` 再 `k.dyn`（或把 `k.shed` 内部的 `addGeom` 抽成返回几何的 `shedGeometry()`——优先后者，避免重复实现）。
- **`plinth` / `shadow`**：`plinth` 改成单件 `k.dynBox('base', len + 1.2, 0.45, d + 0.8, bayRoot)`，原点移到西端（`geometry.translate((len+1.2)/2, 0.225, 0)`），`scale.x = N / 12`；`k.shadow` 的 `shadowSeeds` 是静态数组，`setBoardBays` 时改对应 seed 的 `w`（`shadowSeeds` 在 `flushKit` 后才栅格化？—— 若已栅格化则改用单独的 `dyn` 阴影或接受阴影不缩；实现时核，验收看 9 跨时东侧没有悬空阴影）。
- **泳道牌（D10）**：每跨预建 3 块单牌（`k.dyn(LANE_TIER[g], BoxGeometry(PW,1,0.12), bayGroup)`，`position` = 组内第 g 个位置），`setBoardBays` 时 `visible = j < lanes.length`，`scale.y = LANE_G[g]`（档位高度），`animateLanes` 的结算抖动照旧（`p.bay` 不变）。`LANE_N` 删除；`batchStationMovers` 的泳道牌桶按 `tier` 分组（同形）。
- **`setBoardBays(boards)`**：`boards = snapshot.boards`（active）按 `display_order`；`N = min(boards.length, 12)`；`for i: bays[i].g.visible = i < N; lanePlates[i][j].visible = i < N && j < lanesOf(boards[i]).length`；`plinth.scale.x = max(0.001, N / 12)`；`plinth.visible = N > 0`；锚点 `bayAnchors[i] = Vector3(cx_i, 8.2, −22.1)`。**只在 boards 引用变化时调用**（`watch(() => flow.boards?.value, …, { immediate: true })`），不每拍跑。
- **锚点投影**：`buildCity.ts` 增 `bayAnchors: Vector3[]`（12 个，`setBoardBays` 时按可见填），`projectStations` 里顺带投影成 `view.anchors.bays`（只含可见跨）；同理 `trucks`（3）、`glider`（1）。`FrameView` 类型扩展，老消费者（徽章 / 站面板 / 导览）不受影响。
- **拾取**：`pickBay(clientX, clientY)`：对可见跨用固定盒 `Box3(min(cx−1.6, 4, −26), max(cx+1.6, 9.5, −10.8))`（含流水线）做 `intersectBox`，取最近。
- **`HomeBoardBaysLayer.vue`**：`onFrame` 里 `bays` 投影 → 渲染 12 个透明热区 `<button>`（`data-home-bay`，`aria-label=<板名>`），`tabindex` 只给可见跨；hover / focus → 卡（`HomeBoardHoverCard` 放进 `AppGlassSurface`，跟锚点上方 12px，越界翻转，**不进徽章避让**）；click → `emit('open-reading', { boardId })`。`HomeMap.vue` 把 `scene.pickBay` 接进 `onMapPointerMove` / click（canvas 上优先级在 `pickStation` 之后）。
- **`HomeBoardHoverCard`** 清 `—`：`tagCount` 为 `null` 时整段 `v-if` 不渲染；`HomeBoardRanking.vue:80` 同步。

### 路网收口（D14–D18）

- **删 V3 / R8 / 路灯**：三行 `road` / 两行 `dashes` / 两行收口 / 一处 `lamp` 删除；**不改行道树避让 predicate**（`Math.abs(x-82)<5` 保留，`plant` 次数不变 → `k.rnd()` 序列不变，单测断言末值）。删后 `k.surfaces` 少两个矩形 → 该处 `surfaceY` 回到草地高度，实机扫一遍无悬空件（V3 / R8 上原本无物件）。
- **R3 东端**：`road(k,'road',-16,84,-2,2)` → `-16, 78`；`dashes(k,-16,84,0)` → `-16, 78`；东端补一条 `slab('curb', 77.74, 78.26, -2.62, 2.62, { top: LIFT.curb })` 收口（同 B 的 R8 西端写法），并 `k.surfaces.add`。
- **北延路**：`MIDGROUND_ROADS[0] = { x0:109, x1:112, z0:-108, z1:-39, strip:0 }`；北端收口 `slab('curb', 108.38, 112.62, -108.62, -108.1, { top: LIFT.curb })`（在 `midground()` 里紧跟路后加）；村落 `{ wall: 'plaster', roof: 'roofMetal', houses: [[103.5,-107.5],[117.5,-109],[117,-114.5]] }` 追加到 `MIDGROUND_VILLAGES`；围栏 `{ x0:113.5, z0:-104, x1:113.5, z1:-68 }`。`inMidgroundView` 在 z=−108 处右界 = `min(126, 145 − 8×(14/58)) ≈ 143` → 126 封顶，x≤117 的村落在视野内。
- **路口净接（D18）**：`road()` 加可选参数 `mouths?: number[]`（沿长轴的让口中点坐标），路肩 / 路缘层在让口 ±(支路半宽 + 路肩外扩) 范围内**不铺**（`slab()` 已支持 `step` 切分，让 `forEachCell` 跳过让口区间即可）；路面层照常铺满。调用方（`city.ts`）给干路传 mouths：R5 `mouths=[-16(V1), 37.5(V2), 110.5(北延), -62(回流), -7.5(中带北延)]`、R3 `[−16]`、R1 `[−16]`、R2 `[37.5]`、中带北延路（作为干路）`[−99.5]`（北带横路口）。支路端头：V1 / V2 / 北延路 / 中带北延路的 `z` 端点止于干路路面边缘（V1 z −32 / V2 z −32 / 北延路 −39 / 中带北延路 −39 已是）。路面层顺序：确认 `flushKit` 的 `groundBatch` flush 顺序为 `shoulder → curb → road/street → mark`（按 role 名排序不一定如此，必要时给 Bucket 加 `order`）。
- **实机验收**：北延路×R5、V2×R2、V1×R5 三个路口俯视截图无横穿条带；R3 东端、北延路北端收口可见；⑧ 周围无 V3、⑥ 前无 R8。

## 核心逻辑（伪代码）

```ts
// 1) 空中航线（flowSemantics / routes / movers / animate）
type Carrier = 'sea' | 'road' | 'pipe' | 'rope' | 'path' | 'air'
FLOW_SEMANTICS: search-branch = { carrier: 'air', entity: ['tag','embedding'], driver: null }
AIR_ROUTE = [[66,14.3,-6],[60.4,16.5,-10.4],[56.4,16.5,-30],[56.4,16.5,-56],[54,16.2,-63],[44,16,-66],[36,15.8,-69],[29.5,15.5,-70.5]]
curves.searchBranch = new CatmullRomCurve3(AIR_ROUTE, false, 'catmullrom', 0.12)
searchBranch = { cargo: Group(滑翔机翼 + 中脊 + 翼下 tag/embedding) }        // 无 shadow
animate: u = (anim / 28) % 1; s = smoothstep(0,.04,u) * (1 - smoothstep(.96,1,u))
         cargo.position = curve.getPoint(u); yaw/pitch 沿切线; roll = clamp(-Δyaw*k, ±0.35)
         cargo.scale = max(0.001, s); cargo.visible = s > 0.02
syncVisibility / setDensity：search-branch 不再特判（恒可见 1 件）

// 2) 卡车气泡（poll → usePollBundle → HomeMoverBubbles）
Go:   recent_ingests = db.Select("articles.id, articles.feed_id, articles.title, articles.created_at, feeds.title AS feed_title")
                          .Joins("JOIN feeds ON feeds.id = articles.feed_id").Order("articles.created_at DESC, articles.id DESC").Limit(8)
前端: recentIngests = useState<RecentIngest[] | null>('poll:recent-ingests')   // null=缺段 → 不冒
onFrame: tick = floor(anim / 7); if tick !== lastTick && recentIngests?.length { bubble = recentIngests[tick % len]; show 3.2s on trucks[hash1(tick,7) % 3] }
DOM:   <AppGlassSurface class="mover-bubble" style="max-width:220px; white-space:normal; overflow-wrap:anywhere">{{ feed_title }} · {{ title }}</AppGlassSurface>

// 3) ⑦ 工位数据驱动（stationHall / buildCity / HomeBoardBaysLayer）
station07(k): for i in 0..11 { g = Group; 每跨的墙段 / 窗 / 柱 / 屋顶(查 ROOF_OF_BAY) / 流水线 / 货架 / 3 块单牌 / 2 个线上货 全 k.dyn(..., g); bays.push({ g, cx: 86 + 3.3(i+.5) }) }
setBoardBays(boards): N = min(boards.length, 12)
  for i: bays[i].g.visible = i < N
         for j in 0..2: plates[i][j].visible = i < N && j < boards[i].lanes.length; plates[i][j].scale.y = LANE_G[j]
  plinth.scale.x = max(0.001, N / 12); plinth.visible = N > 0
  bayAnchors = 可见跨的 (cx, 8.2, -22.1)
projectStations: view.anchors = { bays, trucks, glider }  // 每帧一次投影，不走徽章偏移/网格
pickBay(x, y): 对可见跨的 Box3 做 intersectBox，取最近
HomeBoardBaysLayer: hover/focus 热区 → HomeBoardHoverCard(AppGlassSurface)；click → emit('open-reading', { boardId })
FeedLayoutShell.openReading({ boardId }): if (boardId) applyBoardFilter(boardId) else selectedBoard = null

// 4) 路网收口（city / terrain）
删 V3 road + dashesZ；删 R8 road + dashes + 西端收口；删 lamp(85.4, -48)
R3: road(-16, 78) + dashes(-16, 78) + 东端 curb 收口
北延路: { x0:109, x1:112, z0:-108, z1:-39 } + 北端 curb 收口 + 东村落 3 户 + 围栏 z −104…−68
road(..., mouths?): 路肩 / 路缘层跳过 mouths ± (支路半宽 + 外扩)；路面层照常 → 路口整片路面、无横穿条带
```

## 风险与回退

| 风险 | 缓解 |
| --- | --- |
| ⑦ 改成每跨 `k.dyn` 后 draw call 涨（预估 +~115） | 预算护栏单测（`sceneRework.test.ts` 已有静态计数 ≤600 / ≤12 万）；超了就把「同 role 同形」件（窗 / 柱 / 流水线件）交给 `instanceBatches.batch` 合批 |
| `k.dyn` 走 `shaded()` 补顶点色，与 `k.box` 的站批在昼夜 tint 上不一致 | `partMat(7, role)` = 共享 `matOf(role)`，`k.reg` 同一注册表 → `applyHour` 同样覆盖；实机夜间截图核对 |
| `shadowSeeds` 是静态数组，工位缩跨后阴影不缩 | `setBoardBays` 改对应 seed 的 `w`；若已栅格化则阴影保持 12 跨宽（验收看 9 跨时东侧是否多出一块阴影，多则改为单独 `dyn` 阴影） |
| 泳道牌由「每档 N 块合并几何」改「每档 1 块」后视觉变稀 | 原本每跨 4–6 块分三档合并；新口径每跨 = lanes 数（0–3），与底栏「热度最高 3 条泳道」对齐，是用户要的「真实数据」；牌宽 / 档高不变 |
| 卡车气泡 / 滑翔机气泡被顶栏控制条或坞挡住 | 投影后 clamp 到控制条下、坞上的安全区（`HomeStationPanel` 的 `fitStationCard` 思路，但只做 clamp 不做网格搜索） |
| poll 加段后任一段失败整包 500（既有口径）→ 气泡与其它计数一起停更 | 与既有段一致，不单独降级；查询走索引、LIMIT 8，成本可忽略；单测覆盖「有 archived 文章仍返回」「无文章返回空数组」 |
| 删 V3 / R8 后 `surfaceY` 变化让原路上的物件悬空 | V3 / R8 上本无物件（路灯 `:380` 那根在 ⑧ 楼内、本就删）；实机扫 ⑧ / ⑥ 周围 |
| 路口让口改 `road()` 影响全城 | `mouths` 默认空 = 行为不变；只对列出的 9 个路口传参；`sceneRework.test.ts` 加「让口处无路肩 / 路缘顶点、路面顶点连续」断言 |
| 4K 帧时间 / 树莓派帧率 | 红线 15：树莓派只验加载 + 可交互；4K 留给 Windows 实机 |

## 不做

⑦ 超 12 跨的扩建；底栏 / 坞 / 源图标点击；中景密度与建模穿模；④ 烟囱；⑥ 台地停机坪；新增端点 / 定时器 / 调色板角色 / 贴图 / 外部模型；气泡可点 / hover 卡；改徽章避让算法；改 `HomeBoardRanking` 跳 `/tags/<id>` 的现有行为。
