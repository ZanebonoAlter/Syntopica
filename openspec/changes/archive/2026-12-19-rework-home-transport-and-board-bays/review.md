# 代码审查 · rework-home-transport-and-board-bays

审查范围：`git status --short` 中 `front/app/features/home/**`、`front/app/features/shell/components/FeedLayoutShell.vue`、`front/app/pages/index.vue`、`front/app/api/poll.ts`、`front/app/composables/usePollBundle.ts`、`front/app/composables/useHomeMapData.ts`、`backend-go/internal/admin/handler/poll_handler.go` + `poll_test.go`、`backend-go/internal/reader/repository/repository.go`（31 文件 +740/−253，另 2 个新组件 + 2 个新组件测试）
对照：`specs/home-pipeline-map/spec.md`（3 MODIFIED + 2 ADDED）、`specs/client-poll-budget/spec.md`（1 ADDED）、`design.md` D1–D18 + 风险表、`tasks.md` §1–§6、红线 1 / 4 / 6 / 8 / 12 / 14 / 16
审查人：code-review 子线程 2026-12-19

## 怎么审的（实测口径）

- **实测**：用 `jiti` 直接加载仓库里的同一份 TS 模块（`buildCity.ts` / `city.ts` / `geometry.ts`），在 node 里建城后量投影 / 拾取 / 路口顶点（探针在 `/tmp/syntopica-review-rtb.pfKCpi/probe*.mjs`，审查完已删）。预算护栏同款计数：**draw call 484 / 三角形 77,646**（上限 600 / 120,000，通过）。
- **未实测**：vitest 与 Go 测试套件本次**没跑**——审查期间本机 load 15–18（两套无头 Chromium 在做 ui-取证 + go compile），按 `AGENTS.md`「树莓派不叠加」不掺和；tasks 7.1–7.3 的「全绿」按主线程自报采信，本报告结论全部来自读码 + 探针。

## 发现

### R-1 2026-12-19【High】工位热区固定 72px 宽且按跨序堆叠，默认视角下 11/12 跨的悬停卡和点击落到东邻跨

- **状态**：已修复
- 修复：`HomeBoardBaysLayer.vue:38-73` 热区宽改按相邻跨投影点间距 − 4px（最小 6px，末跨借前一间距），`HomeMap.vue:onCanvasClick` 删掉 `pickBay` 画布兜底（热区 DOM 按钮直接点击/悬停）；`HomeBoardBaysLayer.test.ts` 加「间距 28px → 宽 24px、点第 4 跨 emit `{ boardId: '4' }`」
- 位置：`front/app/features/home/components/HomeBoardBaysLayer.vue:117`（`v-for="index in slots"` 同层绝对定位，后渲染者在上）、`:142-143`（`.bay-hit { width: 72px; height: 120px }`）
- 现象：热区以跨锚点为中心固定 ±36px。探针在默认机位（`DEFAULT_ORBIT` r=160，1440×900）量得 12 跨锚点相邻间距 **27.1–31.2px**，小于 36px，于是「悬停在第 i 跨中心时顶层热区所属跨 = 1,2,3,4,5,6,7,8,9,10,11,11」——除最西跨外，鼠标停在哪跨，接事件的都是它东边那跨的按钮；`pointerenter` 与 `click` 都归东邻跨，卡显示东邻板、点开也是东邻板的文章。r=90（间距 56–74px）才不重叠。
- 违反：spec「板块工位与实际板块数挂钩」Scenario「悬停工位出泳道汇总卡」（THEN *该跨*旁出现*该板块*的卡）与「点击工位在三栏阅读层按板块筛选」；G3「悬停出泳道汇总、点击才出文章」
- 建议：热区宽度按相邻锚点间距自适应（`min(72, 间距×0.9)`，在 `applyLayout` 里顺带算），或者干脆不用堆叠 DOM 热区、改走 `scene.pickBay` + `onMapPointerMove`（任务 4.4 原本就是这么写的）；补一条「默认机位下悬停第 i 跨出第 i 块板」的组件 / 集成用例。

### R-2 2026-12-19【Medium】poll 失败后气泡照冒——design 的「failed → 不冒泡」没有落成代码

- **状态**：已修复
- 修复：`useHomeMapData.ts` 透出 `failed`（poll 对账失败态），`HomeMoverBubbles.vue:onFrame` 读 `props.failed`：失败时不冒新泡且当前泡立刻收起，`HomeMap.vue` 传 `:failed="data.failed"`；`HomeMoverBubbles.test.ts` 补「failed 不冒 / 立刻收起」用例
- 位置：`front/app/features/home/components/HomeMoverBubbles.vue:75-84`（只看 `props.recentIngests.value`）、`front/app/features/home/components/HomeMap.vue:479`（`:recent-ingests="data.recentIngests"`，没按 `failed` 门控）、`front/app/composables/usePollBundle.ts:229-231`
- 现象：`usePollBundle` 失败时保旧值（设计如此），`HomeMoverBubbles` 又只认数组非空，于是 `/api/poll` 连续失败期间卡车仍每 7s 冒一条旧入站。全链路没有任何一处读 `failed` 来关气泡——design D8「缺段 / 空 / `failed` → 不冒泡」三缺一。
- 违反：spec「运输物件气泡」Scenario「没数据不冒泡」（WHEN …**或 poll 请求失败** THEN 一个气泡都不冒）；design D8
- 建议：`HomeMap.vue` 传 `data.pollSample.value.failed ? null : data.recentIngests`（或给组件加 `failed` prop），`HomeMoverBubbles.test.ts` 补「failed 时不冒」用例。

### R-3 2026-12-19【Medium】滑翔机右翼与尾翼是单面材质且绕序朝下 / 朝外，默认机位被背面剔除，只剩左翼 + 中脊

- **状态**：已修复
- 修复：`movers.ts:makeGlider` 两片翼与尾翼各写正反 6 顶点双面三角（不动共享 `sign` 材质），右翼绕序翻转使正面法线朝上；`movers.test.ts` 断言三片均 6 顶点且翼面法线 y > 0、正反面相反
- 位置：`front/app/features/home/scene/movers.ts:426-442`（`makeGlider`：`wing(1)` / `wing(-1)` / `tail` 三组裸三角形，`k.dyn('sign', …)`）
- 现象：`sign` 角色材质是 `FrontSide`（`geometry.ts` 全文无 `DoubleSide`），`pushTri` 不翻绕序。探针算得 `wing(1)` 面法线 n.y=−0.97（朝下）、`wing(-1)` n.y=+0.97（朝上）、`tail` 法线朝 −x；在默认机位采样 u=0.1/0.3/0.5/0.8，右翼与尾翼四处都是「面向相机=false」。用户从默认俯视角看到的是半架滑翔机。
- 违反：spec「十站城市地图与拓扑」「载体 SHALL 是折纸滑翔机」；Scenario「⑤→⑥ 空中航线与点击说明」（THEN 两者之间有…折纸滑翔机）
- 建议：`wing(1)` 顶点绕序反过来（或两片翼都按「法线朝上」生成），尾翼给正反两片；或者滑翔机专用一个 `side: DoubleSide` 的 `own()` 材质（会多 1 个材质，不新增角色）。加一条单测：翼面法线 y > 0。

### R-4 2026-12-19【Medium】板块数据未知（`null`）时 ⑦ 画满 12 跨、每跨 3 块假牌

- **状态**：已修复
- 修复：`buildCity.ts:setBoardBays` 在 `boards === null` 时泳道牌 `count = 0`（跨仍全显，不画示意牌，红线 4）；`sceneRework.test.ts` 那条改为「null → 12 跨可见、0 牌」
- 位置：`front/app/features/home/scene/buildCity.ts:311`（`boards?.length ?? nb`）、`:317`（`boards === null ? 3 : …`）；`front/app/features/home/components/HomeMap.vue:121`（`if (!active) return null`）；`sceneRework.test.ts:268-272`（把「null → 12 跨 + 牌全显」断言成了预期）
- 现象：首屏 `getBoards()` 回来之前、以及快照拉取失败时，`bayBoards` 为 `null` → `setBoardBays(null)` → 12 跨全显 + 36 块牌。这正是 spec 点名禁止的「写死的泳道牌」；首帧到数据到达之间还有一次 36 块牌 → 真实牌数的「跳变」。
- 违反：spec「板块工位与实际板块数挂钩」（跨数 SHALL 等于活跃板块数；**该板块没有泳道数据时 MUST NOT 画假牌**）；红线 11「不可信时保留上次节奏，不补 0、不猜」
- 建议：`null`（未知）→ 牌全隐（`count = 0`），跨数沿用上一次已知值（首次未知时至少别画牌）；`sceneRework.test.ts` 那条断言同步改。

### R-5 2026-12-19【Medium】V1 路口让口按 1.5 算，V1 实宽 4（半宽 2）：三处路口的路肩 / 路缘与 V1 的硬叠 0.5 宽

- **状态**：已修复
- 修复：`city.ts` R3 / R5 / R1 三处 `at: -16` 让口 `half: 1.5 → 2`（V1 宽 4）；`terrain.test.ts` 加「R3×V1 路肩/路缘顶点不落进 V1 让口」断言
- 位置：`front/app/features/home/scene/city.ts:289`（R3 `half: 1.5`）、`:295`（R5 `{ at: -16, half: 1.5 }`）、`:299`（R1 `half: 1.5`）；V1 定义 `road(k, 'road', -18, -14, -32, 9.4, 1)` 在 `:297`
- 现象：`road()` 的让口半宽 = `mouths.half + 该层外扩`，V1 半宽是 2 却传了 1.5，于是干路路肩 / 路缘在 [−18.12, −13.38] 与 [−17.76, −13.74] 之外的那 0.5 没让掉。探针扫 `groundBatch`：R3×V1 / R1×V1 / R5×V1 三处的 shoulder、curb 都出现两套顶点层（R3/R1/R5 strip 0 与 V1 strip 1 差 5mm）在 x 方向重叠 0.5；对照组 R5×V2（half 1.5 正确）两层均为空。靠 strip 抬高 5mm 才没闪，但「两条带子硬叠」仍在，且 V2 / 北延路 / 中带北延路 / 回流道都按真实半宽给了，只有 V1 漏了。
- 违反：spec「地面、道具与方向指标」「路口净接」（让口宽度 **= 支路含路缘外缘**；MUST NOT 出现「两条带子硬叠」的接缝）；design D18
- 建议：三处 `half: 1.5` → `2`；`terrain.test.ts` 的 mouths 用例改成带真实干支路宽度的组合（现在只测了孤立 `road(…, half: 3)`），并加一条「路口区域同角色不出现两层顶点」断言。

### R-6 2026-12-19【Medium】点滑翔机被站包围盒无条件优先截走：默认机位 47% 航程点不出说明泡（末段 28% 全被 ⑥ 吃掉）

- **状态**：已修复
- 修复：`HomeMap.vue:onCanvasClick` 先 `pickGlider`，命中就出说明泡并 return，未命中才 `pickStationAt`；`HomeMap.test.ts` 补「pickGlider 命中（站拾取仍返回 6）→ 出说明泡、不开站面板」
- 位置：`front/app/features/home/components/HomeMap.vue:338`（`if (scene.pickStationAt(…) !== null) return`）、`:339-342`（之后才 `pickGlider`）
- 现象：探针沿航线采样 200 点，`pickStation` 先命中 93 点（u∈[0,0.05] ∪ [0.21,0.34] ∪ [0.72,0.99]），这些位置点滑翔机只会打开 ⑤ / ⑥ 等站面板；可点 107 点。design D13 / 任务 1.5 写的「优先级在 pickStation 之后」是设计决策，但落地结果是「点滑翔机 SHALL 冒出说明气泡」在接近 ⑥ 的整段不成立。
- 违反：spec「⑤→⑥ 空中航线与点击说明」（WHEN …点击在飞的滑翔机 THEN 冒出说明气泡）
- 建议：`pickStation` 与 `pickGlider` 比射线距离取近者（`raycaster.ray.intersectBox` 已返回距离，`pickStation` 内部就算了），而不是无条件让站赢；或至少滑翔机盒命中时不走站面板。design D13 同步改口径。

### R-7 2026-12-19【Low】北延路北端收口路缘离路面留 0.1 缝

- **状态**：已修复
- 修复：`city.ts:578` 北端收口 slab 与 surfaces 的 `z1: -108.1 → -108`，贴住路面端头（`z0 = -108`）不再留 0.1 缝
- 位置：`front/app/features/home/scene/city.ts:578`（`slab(k, 'curb', 108.38, 112.62, -108.62, -108.1, …)`），路面 `z0 = -108`（`:501`）
- 现象：路缘 slab 南沿 −108.1、路面北沿 −108，中间 0.1 宽没东西盖；探针 `surfaces.covers(110.5, -108.05) = false`（−108.3 / −107.9 都 true）。沿Z 的路 `grow()` 只扩 x，路肩也不补这段。对照 R3 东端写法（77.74..78.26 压住路面 0.26）没这个问题。
- 违反：spec「路网收口」（北端 MUST 有路缘收口）；Scenario「路网删改与收口」
- 建议：`-108.1` → `-107.74`（与 R3 东端同款压住路面 0.26）。

### R-8 2026-12-19【Low】②/③ 停机货车整组隐藏时，气泡仍按隐藏货车的旧位置冒出

- **状态**：已修复
- 修复：`buildCity.ts:projectStations` 货车锚点 `visible = inFrustum && g.visible`，`HomeMoverBubbles.vue:onFrame` 只在可见货车里挑（都不见就不冒）；`HomeMoverBubbles.test.ts` 补「货车整组不可见不冒泡」用例
- 位置：`front/app/features/home/scene/buildCity.ts:411`（`trucks: dynamics.trucks.map(…)` 不看 `g.visible`）、`front/app/features/home/components/HomeMoverBubbles.vue:67,80`
- 现象：`SceneAnchor.visible` 只是视锥判断；`port-road` halted 时三辆 `truck.g.visible=false`，锚点照投、气泡照出，画面上是一条没有货车的悬空泡。
- 违反：spec「运输物件气泡」（**货车**旁冒出气泡）
- 建议：投影时对 `!g.visible` 的货车标 `visible:false`（或从 `anchors.trucks` 里剔除），选车只在可见车里挑。

### R-9 2026-12-19【Low】任务 1.2 的验证口径（离 ⑥ 塔心 ≥ 12.4）与实际断言（≥ 4.5）不一致，且只校验控制点

- **状态**：已修复
- 修复：`tasks.md:4`（1.2 验证口径）改为「全程 y > 13.35 且空中段距 ⑥ 塔心 ≥ 4.5（塔身 y=15.5 处半径 3.6）」，与实际单测断言对齐
- 位置：`front/app/features/home/scene/sceneRework.test.ts:392-408`
- 现象：tasks 1.2 / design D3 写「水平距 ⑥ 塔心 ≥ 12.4（不穿塔身）」，单测按「y=15.5 处塔身半径 3.6」改成 ≥ 4.5（终点 (29.5, −70.5) 离塔心 4.95）。实现本身合理（12.4 是台基半径，滑翔机在 y≥15.5 不可能碰台基），但任务打了 [x] 而口径对不上；另外 `for (const [x,y,z] of AIR_ROUTE)` 只走 8 个控制点，Catmull-Rom 采样点没查。
- 违反：tasks 1.2 验证项；design D3
- 建议：tasks / design 把口径改成「≥ 塔身在该高度半径 + 余量」，测试改成对 `curve.getSpacedPoints(200)` 断言。

### R-10 2026-12-19【Low】气泡节拍用 `performance.now()` 而非场景时钟 `anim`，与 design / 任务 2.1 不符

- **状态**：已采纳
- 采纳：`performance.now()` 只是气泡 UI 节拍（3.5s 自动消 / 7s 冒一条），不发请求、不触红线 8（红线 8 管轮询），留档不改代码
- 位置：`front/app/features/home/components/HomeMoverBubbles.vue:65`（`const now = performance.now()`）
- 现象：design D7 / 任务 2.1 写「节拍用场景 `anim` 在 `onFrame` 里算」。实现用墙钟：场景暂停时节拍照走；标签页切走再回来 `now` 跳变 → 立刻冒一条。红线 8（不新开定时拉取）没破——`setTimeout` 只是说明泡 3.5s 自灭的 UI 计时，不发请求。
- 违反：design D7、tasks 2.1（口径漂移，非行为红线）
- 建议：二选一——改回 `d.anim`，或把 design / tasks 的「anim」改成「墙钟」并说明理由。

### R-11 2026-12-19【Low】Go 单测没有「无文章返回空数组」用例，design 风险表却声称已覆盖

- **状态**：已采纳
- 采纳：Go 侧 `ListRecentlyIngested` 用 `make([]RecentlyIngested, 0, limit)` 已保证 JSON `[]`，testcontainers 里造「全库无文章」成本高，留档不动 Go（本轮验证不含 Go 测试）
- 位置：`backend-go/internal/admin/handler/poll_test.go`（新增段只种了 2 篇文章、断 `Len 2`）；`design.md` 风险表「poll 加段」行
- 现象：`ListRecentlyIngested` 用 `make([]RecentlyIngested, 0, limit)` 保证 `[]` 而非 `null`，代码对；但 design 说的「单测覆盖…无文章返回空数组」在测试里找不到（testcontainers 里也不好造「全库无文章」，至少 repository 层可以用 `limit<=0` 或空库断言）。
- 违反：design 风险表（自报覆盖）
- 建议：repository 层补一条空结果断言，或把 design 那句删掉。

### R-12 2026-12-19【Low】`HomeMap.vue` 新接的三条点击 / 键盘路径没有单测

- **状态**：已修复
- 修复：`HomeMap.test.ts` 补滑翔机点击出说明泡 + Esc 关泡两条（含 R-6 的「滑翔机优先于站体」）；原建议的 `pickBayAt → 3` 一条随 R-1 删掉画布 `pickBay` 兜底不再适用，跨点击由 `HomeBoardBaysLayer.test.ts` 的 DOM 热区点击用例覆盖
- 位置：`front/app/features/home/components/HomeMap.vue:335-349`（`onCanvasClick`：滑翔机 → `toggleGliderNote`、画布点跨 → `pickBay` → `emit('open-reading', { boardId })`、点空白 → `bubbles.hide()`）、`:371-375`（Esc → `bubbles.hide()`）；`HomeMap.test.ts:143-144` 只给了 `pickBayAt: () => null / pickGliderAt: () => false` 的 mock 默认值
- 现象：任务 1.5「单测 mock 射线命中」、2.2「Esc 关」在 `HomeMap.test.ts` 里没有对应用例，只有组件层的 `showGliderNote/hide` 测试；读码看接线是对的，但 R-1 / R-6 这类问题正是这条链路没测才漏的。
- 违反：tasks 1.5 / 2.2 验证项
- 建议：补三条：mock `pickGliderAt → true` 点画布后 `[data-home-glider-note]` 出现；mock `pickBayAt → 3` 点画布后 emit payload `{ boardId: '<第 4 块板 id>' }`；Esc 关泡。

## 核对通过（有证据，不列问题）

- **⑤→⑥ 停发三处已删干净**：`applyFlow('search-branch')` 在 `movers.ts:1130-1136` 短路回 `normal`；`syncVisibility` 的 `count = state==='halted' ? 0 : baseCount` 对它恒为 1（池初始 `state:'normal', baseCount:1`，无别处写 `pool.state`）；`setDensity` 的 `search-branch → 1` 只是防御。`animate.ts:135` 每帧写 `cargo.visible = s > 0.02`，`applyFlow` 从不碰 `cargo.visible`——两条路径不打架（淡入淡出唯一由 animate 管）。`movers.test.ts:451-470` 覆盖「密度 0 / halted / 阶段切开都不清」。
- **`bindCarrierTones` air 段已登记**：`movers.ts:661-663` `aerial=true / width=2.5`，与 D5 一致。观察：air 段 `getSpacedPoints(1)` 只有起止两点（弦线），弯曲航线可能把别段的 `iron/pipe` 三角形归到 `search-branch`（tone 恒 normal，当前无害，未实测）。
- **路网删改**：V3 / R8 的 `road` / `dashes` / 收口已删，`k.surfaces` 由 `road()` 自动少两矩形，`sceneRework.test.ts:356-366` 断言 `(82,*)`、`(60,−55)` 不再 covers；R3 东端 78 + 收口并登记（探针 `covers(78.1,0)=true`、`covers(78.5,0)=false`）；北延路 `z1=−39` 与 R5 北缘 −39 精确相接；`MIDGROUND_ROAD_MOUTHS` 下标对得上三条路。
- **`road(mouths)` 路面层没被切**：`terrain.ts:421-426` 只对 shoulder / curb 两层做 `cutMouths`，`slab(k, role, x0, x1, z0, z1)` 在循环外整铺；`k.surfaces.add` 仍登记完整外扩矩形（`terrain.test.ts:101-129` 断言路面 0..40 连续、`liftAt(20,2.5)` 不变）。flush 顺序：`flush.ts:69` 按 Map 插入序，首个 `road()`（R3）先插 shoulder → curb → road，mark 由 dashes 后插——顺序成立；实际共面靠 `stripIndex` 5mm 与 `GROUND_LAYER` polygonOffset，不靠 flush 序。
- **⑦ 每跨 `k.dyn` 走共享材质**：`station07` 在 `captureStation(7)` 内执行，`dyn()` → `partMat(7, role)`，⑦ 非 `HaltStation` → `matOf(role)`（`k.reg` 同一注册表，`applyHour` 覆盖）；墨线用 `k.inkMat`；`parts = new GeoKit()` 只攒 batch、`dispose()` 释放自己的 inkMat。`plinth` 原点西端 + `scale.x = n/nb`，`hallShadow.w/x` 同步改并由 `applyHour` 重排（`dayNight.ts:383-388` 每次都按 `sd.w` 设 scale）。`undefined` 进不了 `setBoardBays`（`HomeMap.vue:121` 先归 `null`，`BoardBays` 类型不含 undefined）。
- **bayBoards 与 anchors 顺序一致**：`bayAnchors[index]` ↔ `hall.bays[index]` ↔ `bayBoards[index]`（`HomeBoardBaysLayer.vue:30-37` 用 `bayBoards[index].id` 查 `RadarBoard.boardId`，两侧都是 string，`normalizers/boardRadar.ts:219` `id(...)`）。观察：本机 `/api/semantic-boards` 12 个板 `display_order` 全是 0，`toSorted` 实际等于接口顺序。
- **实例合批认父组显隐**：`instanceBatches.ts:27-28,53-62` 在 `removeFromParent()` 之前记 `parents`，隐藏跨的货不浮出（`sceneRework.test.ts:262-264` 断 `count` 0/12）。
- **poll 段**：Go `Select/Joins/Order/Limit` 与 D8 一字不差，无 archived 过滤，`[]RecentlyIngested{}` 保证 JSON `[]`；INNER JOIN 与 design 一致（文章对 feeds 是 FK 级联，无悬挂行；LEFT JOIN 反而会出「 · 标题」空源名）。前端缺段 → `null`、失败保旧值、`acceptResult` 淘汰覆盖新键（`usePollBundle.test.ts` 两条新用例）。
- **气泡样式**：`.home-mover-bubbles` 与 `.mover-bubble` 两层 `pointer-events: none`，`AppGlassSurface` 无 `white-space` 规则（`max-width:220px; white-space:normal; overflow-wrap:anywhere` 不会被盖）；`grep transition-all` 两个新组件 + HomeMap = 0；时长用 `--duration-*` token。
- **阅读层**：`applyBoardFilter` 被 `openReading({boardId})` 与 `handleBoardClick` 共用（`FeedLayoutShell.vue:487-501`），不带 `boardId` 仍 `selectedBoard = null`；`open-reading` payload 在 `HomeMap.vue:47` / `index.vue:11` / `HomeReadingLayer.vue:10` / `FeedLayoutShell.vue:330` 四处都是 `{ feedId?, articleId?, boardId? }`；`FeedLayoutShell.test.ts` 新用例断 `concept_id: 42` / `{}`。
- **预算**：探针同款计数 484 call / 77.6k tri（null 态 12 跨 × 3 牌、12 板、0 板三态都 < 600 / 120k）。

## 移交 / 观察（不判定）

- **→ 主线程**：`FeedLayoutShell.vue` 的 diff 混进了别的 change 的 4 个 hunk（`handleEditFeed` / `handleDrawerEditFeed` / 两处 `@edit-feed` 删除，`git diff -U0` 的 `@@ -681 / -699 / -779 / -907`），提交时按 change 拆开。
- **→ ui-review**：⑦ 每跨一片屋顶导致原 4 跨连成一片的天窗被切成 4 个窄窗（`bw*0.69`）、钢柱从 5 根变每跨一根、牌宽 0.36 → 0.72；`HomeBoardBaysLayer.applyLayout` 每帧 `querySelectorAll` + 写 `style.transform`；`HomeMoverBubbles` 只 clamp 顶不 clamp 坍。
- `onMapPointerMove` 没接 `scene.pickBay`（任务 4.4 写了），悬停卡全靠 DOM 热区——这正是 R-1 的根因，修 R-1 时一并定。

## 汇总

| 严重度 | 数量 | 编号 |
| --- | --- | --- |
| High | 1 | R-1 |
| Medium | 5 | R-2、R-3、R-4、R-5、R-6 |
| Low | 6 | R-7、R-8、R-9、R-10、R-11、R-12 |

**「写了但没生效」**：R-2（`failed → 不冒泡` 全链路无门控）、R-3（右翼 / 尾翼几何在但默认视角不渲染）、R-6（`pickGlider` 在但近半航程被站截走）、R-1（热区在但默认视角指哪错哪）。
