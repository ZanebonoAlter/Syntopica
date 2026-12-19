## 1. ⑤→⑥ 空中航线：载体 / 路线 / 动画 / 点击 → G1

- [x] 1.1 `scene/flowSemantics.ts`：`Carrier` 加 `'air'`，`search-branch.carrier` 由 `'path'` 改 `'air'`（实体仍 `['tag','embedding']`、`driver: null`）；`flowSemantics.test.ts` 断言同步；验证：单测绿，`FLOWS` 里 `search-branch` 的 carrier 为 `air`
- [x] 1.2 `scene/routes.ts` + `scene/movers.ts`：新增 `AIR_ROUTE` 常量（3D 点列，巡航 y≈16.5，起点 ⑤ 屋顶上方、终点 ⑥ 塔身东北侧）；`searchBranchPath()` 改用 `CatmullRomCurve3` 吃 3D 点；`makeSearchBranch()` 改成折纸滑翔机（两片三角翼 `sign` 纸面 + 中脊 / 前缘 `iron` 细条，只用既有角色），翼下挂既有 tag + embedding 两件；删贴地 `shadow` 与 `SEARCH_SHADOW_RX/RZ`；验证：单测断言全程 y > 13.35（高于 ⑤ 灯座）且空中段距 ⑥ 塔心 ≥ 4.5（塔身 y=15.5 处半径 3.6）
- [x] 1.3 `scene/movers.ts`：去掉 B 的停发三处（`:449-451` `visible=false`、`:1026-1030` `baseCount=0`、`:1047-1058` 与 `:1115` 的 `search-branch` 恒 0 分支）；`bindCarrierTones` 里 `air` 段 `aerial=true / width=2.5`；`movers.test.ts` 的「⑤→⑥ 停发」用例改成「恒可见 1 件、阶段裁剪不清」；验证：单测绿
- [x] 1.4 `scene/animate.ts` `animateSearchBranch`：`u=(anim/28)%1`，首尾各 4% 缩放淡入淡出（不瞬移闪现），机头沿切线俯仰、转弯 bank，不再用 `surfaceY` 贴地；验证：单测断言不同 anim 位置变化、`u` 近 0 / 1 时 `visible=false`
- [x] 1.5 `scene/buildCity.ts` + `scene/useHomeScene.ts`：`CityModel` 增 `pickGlider(clientX, clientY)`（滑翔机包围盒 `Raycaster.intersectBox`），`useHomeScene` 暴露 `onGliderPick(cb)`；`HomeMap.vue` 接进 canvas 点击（优先级在 `pickStation` 之后）；验证：单测 mock 射线命中

## 2. 运输物件气泡（DOM 浮层） → G1

- [x] 2.1 新 `components/HomeMoverBubbles.vue`：两类气泡——① 滑翔机点击说明泡「只读检索支线 · 标签 + 向量一组 → 文章搜索」（3.5s 自动消，再点 / Esc / 点空白关，`role="status"` + `aria-live="polite"`）；② ②→③ 卡车气泡（文案 `<feed_title> · <title>`，长标题**自动换行**不截断，`pointer-events:none`，约 7s 一条、同时 1 条、3.2s 生命周期，节拍用场景 `anim` 算不新开定时器）；外壳用统一玻璃（`AppGlassSurface`），淡入 120ms / 淡出 200ms 用时长 token，不用 `transition-all`；锚点走 `scene.onFrame` 的 `view.anchors`（见 3.4）；验证：`primitives-contract.test.ts` 基线不升，组件单测覆盖「无数据不冒 / 同时只 1 条 / 换行样式」
- [x] 2.2 `HomeMap.vue`：挂 `HomeMoverBubbles`（`narrow` 时不挂），透传 `recentIngests` 与 `scene`；Esc 关说明泡接进既有键盘层；验证：实机点滑翔机出泡、Esc 关

## 3. poll 加「最近入站」段 + 锚点投影 → G1

- [x] 3.1 Go：`backend-go/internal/reader/repository` 新 `ListRecentlyIngested(ctx, limit)`（`Select("articles.id, articles.feed_id, articles.title, articles.created_at, feeds.title AS feed_title")`，`Joins("JOIN feeds ON feeds.id = articles.feed_id")`，`Order("articles.created_at DESC, articles.id DESC")`，`Limit(limit)`，**不过滤 archived**，窄投影不带正文）；`admin/handler/poll_handler.go` 在 `data` 加 `recent_ingests`（N=8）；验证：`go test ./internal/admin/handler/ -run TestPollBundle`（testcontainers，本机 Docker）断言字段齐、含 archived 文章、无文章时为空数组
- [x] 3.2 前端：`front/app/api/poll.ts` `PollBundleData` 加 `recent_ingests?: RecentIngest[]`（`{id, feed_id, feed_title, title, created_at}`）；`usePollBundle.ts` 新 state 键 `poll:recent-ingests`（`null` = 缺段 / 未知，`[]` = 明确无数据），分发与 `acceptResult` 淘汰口径同其它键；`useHomeMapData.ts` 透出 `recentIngests`；验证：`usePollBundle` 单测补「缺段 → null」「迟到结果被淘汰」
- [x] 3.3 `scene/buildCity.ts` + `scene/sceneRuntime.ts` + `scene/types.ts`：`FrameView` 增 `anchors?: { bays: ProjectedAnchor[], trucks: ProjectedAnchor[], glider?: ProjectedAnchor }`，`projectStations` 每帧顺带投影（卡车 `dynamics.trucks[i].g` 世界坐标、滑翔机 `cargo`、可见跨锚点）；老消费者（徽章 / 站面板 / 导览）签名不变；验证：`sceneRuntime.test.ts` 补「anchors 随相机变化」

## 4. ⑦ 板块工位数据驱动 → G3

- [x] 4.1 `scene/stationHall.ts` 重构：`station07()` 改为每跨一个 `Group`（墙段 / 窗 / 柱 / 屋顶 / 流水线 / 货架 / 泳道牌 / 线上货全部 `k.dyn` 进该跨组），屋顶分组改按跨查表（原 `[0,3,'indRoofA',…]` 四段映射到跨），钢柱 / 通风筒按跨落位；`plinth` / 阴影改单件 `dyn` 可按 N 缩放（锚在西端）；`HallParts` 增 `bays: BayGroup[]`；**只用既有调色板角色 / 原语**；验证：单测断言 12 跨组、每组角色集合一致、`k.rnd()` 末值不变
- [x] 4.2 `scene/stationHall.ts` + `scene/animate.ts` + `scene/instanceBatches.ts`：泳道牌改「每跨每档 1 块单牌」统一几何，删 `LANE_N`；`setBoardBays` 时第 j 热的泳道落第 j 档（`scale.y = LANE_G[j]`，`visible = j < lanes.length`）；`animateLanes` 的结算抖动照旧；`batchStationMovers` 泳道牌桶按 tier 分组；验证：单测断言 lanes 0 / 2 / 3 时牌可见数为 0 / 2 / 3
- [x] 4.3 `scene/buildCity.ts` + `scene/useHomeScene.ts`：`CityModel.setBoardBays(boards)`（N=min(len,12)，切跨组 `visible`、牌可见数、`plinth.scale.x=N/12`、更新 `bayAnchors`）；`HomeSceneOptions.flow` 增 `boards`，`watch` 引用变化时调用（不每拍跑）；验证：单测「12 → 9 → 0 → 12」跨组可见数与 `plinth` 缩放正确、相机不动
- [x] 4.4 新 `components/HomeBoardBaysLayer.vue`：`scene.onFrame` 里取 `view.anchors.bays` 渲染 12 个透明热区 `<button data-home-bay>`（可见跨才 `tabindex`），hover / focus → `HomeBoardHoverCard` 放进 `AppGlassSurface`（跟锚点上方 12px，越界翻转，只 clamp 不进徽章偏移 / 网格），click → `emit('open-reading', { boardId })`；`HomeMap.vue` 挂载并把 `scene.pickBay` 接进 `onMapPointerMove` / click；验证：组件单测（热区数 = 可见跨数、hover 出卡、click emit payload）
- [x] 4.5 `HomeBoardHoverCard.vue` + `HomeBoardRanking.vue`：清掉 2 处 `—` 占位（`tagCount` 为 `null` 时该项不渲染；`:80` unknown 行同步）；验证：组件单测快照 / grep 无 `'—'`

## 5. 点击工位进阅读层（按板块筛选） → G3

- [x] 5.1 `front/app/features/shell/components/FeedLayoutShell.vue`：`openReading({ feedId, articleId, boardId })`——给了 `boardId` 就 `selectedBoard = boardId` 并复用 `handleBoardClick` 的拉取逻辑（抽 `applyBoardFilter(boardId)`），不给才清空；`HomeReadingLayer.vue` target 类型加 `boardId?`；`pages/index.vue` `ReadingTarget` 与 `HomeMap.vue` `open-reading` emit 类型同步；验证：单测「带 boardId 打开 → 左栏选中该板、filters.concept_id 正确」「不带 → 行为不变」
- [x] 5.2 `HomeMap.vue`：`HomeBoardBaysLayer` 的 `open-reading` 接到既有 emit；验证：实机点一跨 → 三栏阅读层打开、左栏选中该板块、列表只含该板文章、地址栏 `/`

## 6. 路网收口与路口净接 → G3

- [x] 6.1 `scene/city.ts`：删 V3 纵街（`:297` road + `:302` dashesZ）与 R8 北后场道（`:291` road + `:293-294` 西端收口 + `:303` dashes）；行道树避让 predicate（`Math.abs(x-82)<5`）**保留**（`plant` 次数不变 → `k.rnd()` 序列不变）；删 ⑧ 楼内路灯 `lamp(k, 85.4, -48)`（`-12.5` / `-4` 两根保留）；验证：单测 `k.rnd()` 末值不变、`k.surfaces` 不再含 V3 / R8 矩形
- [x] 6.2 `scene/city.ts`：R3 东端 84 → 78（`road` + `dashes`），东端补 `curb` 收口并登记 surfaces；北延路 `MIDGROUND_ROADS[0]` 改 `{ z0:-108, z1:-39 }`（南止于 R5 北缘成路口），北端 `curb` 收口，`MIDGROUND_VILLAGES` 追加「北带东村落」3 户（约 (103.5,−107.5) / (117.5,−109) / (117,−114.5)），东侧围栏 `z0 −120 → −104`；验证：单测断言北延路南端 z=−39 落在 R5 北缘外 0、收口 slab 存在、村落在 `inMidgroundView` 内
- [x] 6.3 `scene/terrain.ts` + `scene/city.ts`：`road()` 加可选 `mouths?: number[]`（沿长轴让口中点），路肩 / 路缘层在让口 ±(支路半宽 + 外扩) 内不铺、路面层照常；给干路传 mouths：R5 `[−16, 37.5, 110.5, −62, −7.5]`、R3 `[−16]`、R1 `[−16]`、R2 `[37.5]`、中带北延路 `[−99.5]`；确认 `flushKit` 的 `groundBatch` flush 顺序为 shoulder → curb → road/street → mark（否则给 Bucket 加 order）；验证：单测「让口处无路肩 / 路缘顶点、路面顶点连续」+ 既有 `terrain.test.ts` 全绿

## 7. 测试 → G1

- [x] 7.1 `cd backend-go && go test ./internal/admin/handler/ ./internal/reader/repository/ -run 'TestPollBundle|RecentlyIngested'`（本机 Docker；只跑影响包）
- [x] 7.2 `cd front && pnpm test:unit app/features/home/scene/flowSemantics.test.ts app/features/home/scene/movers.test.ts app/features/home/scene/terrain.test.ts app/features/home/scene/sceneRework.test.ts app/features/home/scene/sceneRuntime.test.ts app/features/home/scene/animate.test.ts app/features/home/components/HomeMap.test.ts app/composables/usePollBundle.test.ts --maxWorkers=2`（文件名按实际存在调整）→ 全绿；新增用例覆盖 1.1–6.3 的「验证」项
- [x] 7.3 `cd front && pnpm test:unit primitives-contract --maxWorkers=2` → 基线不升（新组件只用 `App*` 壳 / 统一玻璃）
- [x] 7.4 `cd front && pnpm lint && NODE_OPTIONS=--max-old-space-size=4096 pnpm exec nuxi typecheck` → 无 error
- [x] 7.5 `cd front && NODE_OPTIONS=--max-old-space-size=4096 pnpm build` → 构建成功；`bash scripts/dev/deploy-frontend.sh`（本次有 Go 改动，需重启后端）→ `http://localhost:5100/` HTTP 200、`/api/poll` 响应含 `recent_ingests`

## 8. 文档 → G1

<!-- doc-impact: api, flow -->
<!-- constraint-domains 见 stage.md：home-pipeline -->

- [x] 8.1 `docs/reference/flow/home-pipeline.md`：代码入口节补 `HomeMoverBubbles.vue` / `HomeBoardBaysLayer.vue` 与 `AIR_ROUTE`；路段承载实体 ⑤→⑥ 改「空中航线（折纸滑翔机）」；⑦ 版块区「12 跨写死」改「跨数 = 活跃板块数（封顶 12）」；气泡数据流（poll `recent_ingests` → `usePollBundle` → 场景气泡）；V3 / R8 删除与北延路接 R5 的路网口径；§变更溯源补本 change 行（archive 后改 `archive/…`）
- [x] 8.2 `docs/reference/api/`（poll 端点文档，若存在）：`GET /api/poll` 响应 `data.recent_ingests` 字段与口径（`created_at DESC`、不过滤 archived、N=8、窄投影）
- [x] 8.3 `docs/reference/standard/frontend/*`：核对无需改（无新控件 / 动效 / 主题色）；若气泡引线用了新 CSS 手法，在 `interaction.md` 记一行

## 9. 验证 → G1

- [x] 9.1 `openspec validate rework-home-transport-and-board-bays` → valid
- [x] 9.2 `bash scripts/harness/doc-impact.sh verify openspec/changes/rework-home-transport-and-board-bays` → 声明域全部对账通过
- [x] 9.3 `bash scripts/harness/review-trace.sh openspec/changes/rework-home-transport-and-board-bays` → 通过（派 `code-review` 审契约兑现 + 跨模块一致性，`review.md` 建账并处置）
- [x] 9.4 `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-transport-and-board-bays --schema syntopica-ui` → 通过（派 `impl-light` 实机取证落 `ui-verification/report.md`：⑤→⑥ 空中航线连拍 / 点滑翔机气泡 / 卡车气泡换行与稀疏 / `/api/poll` 含段 / 工位 12→9→0 / hover 卡无 `—` / 点跨进阅读层 / 路口净接三处 / 删 V3、R8、北延路收口 / ⑧ 无路灯 / 预算前后 / 夜间 / 1440 & 1920）
- [x] 9.5 派 `ui-review` 子线程对照 `ui-design.md` 八节与批准原型验收，意见处置后 `ui-verification/ui-review.md` 建账
- [x] 9.6 `bash scripts/harness/check-standards.sh --change rework-home-transport-and-board-bays` → 通过
- [x] 9.7 `bash scripts/harness/archive-readiness.sh openspec/changes/rework-home-transport-and-board-bays --schema syntopica-ui` → 全绿后 `openspec archive`

### 目标对账

- G1：到了——⑤→⑥ 改空中航线：`flowSemantics` 载体加 `air`，`routes.ts` `AIR_ROUTE` 8 个 3D 控制点（⑤ 屋顶上方起飞 → 巡航 y≈16.5 → ⑥ 塔东北侧收），`movers.ts` 折纸滑翔机（`sign` 双面三角翼 ×2 + `iron` 中脊 + 尾翼，翼下挂琥珀标签 + 紫向量，`userData.entity` 可辨），`animate.ts` 28s 单向循环、首尾 4% 缩放淡入淡出、机头沿切线俯仰 + 转弯压坡、无贴地影子；`applyFlow('search-branch')` 短路让阶段 / 密度都清不掉（红线 12）；点击 `pickGlider` 优先于站体（R-6）→ 说明泡「只读检索支线 · 标签 + 向量一组 → 文章搜索」3.5s 自动消、Esc 关、不发请求。report A-2（截图 `02-glider-air` / `02b-glider-closeup`：翼下两件清晰可辨）；A-3 点滑翔机**单测覆盖**（`HomeMap.test.ts` 滑翔机优先 / Esc 关泡、`sceneRuntime.test.ts` anchors 随相机变），实机点击因 headless rAF 节流未取到动态证据（report 写了复核方法）
- G2：到了——`/api/poll` 新增 `data.recent_ingests`（Go `reader.Repo.ListRecentlyIngested`：`created_at DESC, id DESC` LIMIT 8，INNER JOIN `feeds` 取源名，**不过滤 archived**，窄投影；`poll_test.go` 断言字段齐 / 倒序 / 含 archived）；前端 `usePollBundle` state `poll:recent-ingests`（`null`=缺段或失败保旧 → 不冒，`[]`=明确无数据），`HomeMoverBubbles.vue` ②→③ 货车上方约 7s 一条、同时 1 条、3.2s 生命周期、`<源名> · <文章标题>`、长标题自动换行（≤220px）不截断、`pointer-events:none`、poll `failed` 时不冒并立刻收起（R-2）、货车整组隐藏时不冒（R-8）；节拍用 `performance.now()` 不新开轮询（红线 8）。report A-4 两条不同时刻各 1 条真实气泡、A-5 折成 2–3 行无省略号、A-15 实测 `/api/poll` 下发 8 条
- G3：到了——⑦ 每跨一个 `Group`（墙 / 屋顶 / 流水线 / 货架全 `k.dyn`），`CityModel.setBoardBays(boards)` 按 `snapshot.boards` 数切可见跨（封顶 12，`null` 全显、`[]` 全隐），基座 `scale.x = N/12` + 阴影随缩；泳道牌 = 该板 `lanes.length`（0–3，第 j 热落第 j 档），**三档溜槽与同档牌同显隐**（A-9 修复：固定溜槽曾把牌的视觉信号淹没）；板块未知时牌与溜槽全隐不画示意值（红线 4，R-4）；`FrameView.anchors`（bays / trucks / glider）每帧投影；`HomeBoardBaysLayer.vue` 热区宽按相邻跨投影间距（R-1，原 72px 固定宽指哪错哪）→ hover 出 `HomeBoardHoverCard`（零新请求、无 `—`，`HomeBoardHoverCard` / `HomeBoardRanking` 清掉 2 处占位）→ click `open-reading { boardId }` → `FeedLayoutShell.applyBoardFilter` 选中该板按 `concept_id` 筛。report A-7 12 跨、A-8 悬停卡（板块名 + 档位 + 关注度 + 环比 + 挂标签数 + 热度最高 3 条泳道，无 `—`）、A-10 点跨进阅读层左栏选中该板地址栏仍 `/`
- 多做了：ui-review 10 条全处置（U-1 工位卡抬层 `homeBayCard` / U-2 画布点跨接回 `pickBay` / U-3 缺数字段整项不列 / U-4 **建造动画 + 烟**（用户拍板：未拿到板块数据不画空厂房，拿到后逐跨立起 + 烟散）/ U-5 滑翔机 DOM 热区键盘可达 + 引线 + 260px 旁侧 16px / U-6 A-9 合并 / U-7 原型 fixture 改「换行不截断」/ U-8 不画航线注明 / U-10 Acceptance 交付表 + R 轮次账）；code-review 12 条全处置（10 修复 + 2 已采纳）——R-1 热区宽度 / R-2 failed 门控 / R-3 滑翔机双面顶点 / R-4 null 态不画假牌 / R-5 V1 让口半宽 2 / R-6 滑翔机拾取优先 / R-7 北延路北端 0.1 缝 / R-8 隐藏货车不冒泡 / R-9 tasks 口径对齐 / R-12 HomeMap 三条路径单测；取证发现 A-9 溜槽淹没泳道牌一并修；路网收口四笔旧账（删 V3 / R8 / ⑧ 楼内路灯，R3 东端收 78，北延路南接 R5 成路口 + 北端收口 + 北带东村落 3 户 + 围栏缩到 −104）与 9 处路口净接（`road(mouths)`：干路在支路口断开路肩 / 路缘让口）；预算 478 draw calls / 76,776 tris（红线 600 / 12 万）
- 未到（终版补拍前口径，补拍结果见 `ui-verification/report.md` R-2）：A-2 28s 循环与淡入淡出、A-15 建造动画中间帧**动态证据**未在 headless 实机取到（rAF 节流，canvas 连拍 diff=0；几何 / 拾取 / 动画逻辑由单测覆盖，report 写了实机 Chrome 复核方法）；A-12c 北延路北端收口 + 3 户村落完整入画未拍到（`12d-northroad-junction-r5-after.png` 拍到南端路口与围栏，北端留在画外）；A-9 修后俯视特写待补拍（report 批 1 那条已写明）。4K 帧时间按红线 15 只在 Windows 实机验
- 移交：无新 change 移交；`cameraRig.test.ts` / `useHomeScene.test.ts` 5 个红测试与 `reader/service` 的 `topic_tag_semantic_labels` 缺表均为他人旧账，已 `test-patrol --register` 登记（context = 本 change）
