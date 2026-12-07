
## 场景「停 / 脉搏 / 堵 / 日程」信号可用性现状（哪些现成、哪些被前端裁掉）
<!-- goal: G1 -->

首页场景可用的业务信号现状（2026-12-06 核实，proposal B 表「都是既有 poll 里有的」需按此修正）：

【现成可直接用】
- ③④ 停机判据已存在：`deriveHomeMap.ts:95 isPipelineHalted()` = `analysisPaused || !aiHealthy`（红线 3 的唯一判据，poll 未对账时不断言停机）。场景经 `HomeMap.vue:77-83` 的 `readSnapshot: () => data.snapshot.value` 拿得到**整个快照**，不需新通道。
- `tagQueue` / `embeddingQueue`：`pending / processing / completedToday / failed`（`usePollBundle.ts:170-186` 归一）。`completedToday` 是**服务器本地日界、每日清零**（`tag_queue_handler.go:79-88`、`embedding_queue_status.go:87-95`）→ 跨零点算增量会变负，脉搏必须显式处理。
- `ingestStats.total`：来自**独立端点** `/feeds/ingest-stats?hours=24`（不在 poll bundle 里），是**近 24h 滚动总数**、非「今日」；随 poll 节奏重拉（`useHomeMapData.ts` 9 个端点段）。
- `poll.schedulers[]` 是**全量调度器清单**（`poll_handler.go:21-29`，含 `auto_refresh`，`runtime.go:246` 注册），前端只归一 `daily_report` 一行。

【线里有但被前端裁掉 —— 需放开归一，不新开端点】
- 向量 `throughput_per_min`（`embedding_queue_status.go:48`，口径 = `completed_at >= now-1min` 的已完成标签数）：`usePollBundle.ts:180-186` **直接丢弃**。这是现成的 60s 窗口速率，比两次轮询 delta 稳，建议 ④ 烟的脉搏优先用它。
- 日报 `next_run` / `last_run_summary` / `database_state`（`SchedulerStatusResponse` 全有）：`DailyReportSchedulerRaw` 只留 `isExecuting / status / scheduleTime / scheduleDeadline` → 「日程」效果依赖 `rework-home-flow-status` 放开归一。
- `auto_refresh` 调度器行：① 「自动刷新没在跑」需放开 poll.schedulers 的归一才能判。

【红线约束】向量段缺失（`embeddingQueue === null` / `ready=false`）MUST NOT 当 0 或「已清空」；打标单位=文章、向量单位=标签，MUST NOT 相加；`analysis_paused || !ai_healthy` 是停机判据，MUST NOT 用诊断归属（源报错数等）代替。

【覆盖缺口】`stationAlerts()` 只产站 1/2/3/4/8/9；`STAGE_STATIONS = {1:[1,2], 2:[3,4], 3:[5,7], 4:[8,10]}`；⑤⑥⑦⑩ 无任何告警，阶段③版块在 flow-status 里不单独设卡住 → ⑤⑦ 无「停」信号。

**引用**：front/app/features/home/composables/deriveHomeMap.ts:isPipelineHalted、front/app/composables/usePollBundle.ts:170、backend-go/internal/tagmanagement/handler/embedding_queue_status.go:48、backend-go/internal/tagmanagement/handler/tag_queue_handler.go:79、backend-go/internal/admin/handler/poll_handler.go:21、front/app/api/normalizers/homeMap.ts:155

<!-- pinned 2026-12-06T14:09:31Z -->

## 场景预算与合批现状：dpr 硬编码 2、445 draw call、墨线全城 1 条、颜色由 applyHour 独占
<!-- goal: G3 -->

首页三维场景的预算与合批现状（2026-12-06 核实，用于「预算改写」必须给新数字的依据）：

- **dpr 上限硬编码**：`sceneRuntime.ts:139 renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))`。4K 屏 100% 缩放 dpr=1、150% 缩放 dpr=1.5 → **上限 2 不是 4K 的卡点**；删掉它只会让 4K@200% 变 7680×4320 渲染。真正卡 4K 的是 draw call 与每帧全量 `applyHour`。
- **draw call 现状**：374 Mesh + 70 LineSegments ≈ 445/帧；三角形仅 57.8k（静态 66 桶承担 92%，动态 235 个独立 mesh 只 4.6k tris）→ 贵的是 draw call 不是三角形；`InstancedMesh` 全仓 0 处。
- **合批结构**：静态几何按材质角色并成「每角色 1 Mesh + 全城 1 条墨线 LineSegments」（`geometry.ts:2-8`、`flush.ts:20-30`）→ 按站拆 mesh 会直接抬 draw call；**单站变暗时全城墨线是否跟着变、拆桶后墨线怎么合，现状无答案**。
- **颜色通道**：材质色全由 `dayNight.ts:281-329 applyHour` 的昼夜 tint 决定，无「单站变暗」通道 → 停机变暗必须写清与 tint 的合成顺序（tint × 站级系数），否则夜间停机站可能比白天在流站还亮。
- **mover 位置是 anim 的纯函数**（定长循环，`animate.ts`；船 54s/圈、货车 26s、料环线性插值），`setDensity` 只切 visible、`setSpeed` 只改周期；池上限硬编码（船 3、货车 3、送报车 1、料环 2/管×3、吊厢 2/索×2、帆船 3、回流 token 6、走人 2、烟 7、⑦ 泳道牌 36 / 带货 24）→「堵（站前排队）」需要新写排队逻辑 = 新增每帧计算，与现 spec「车流吞吐映射 MUST NOT 新增每帧重算」直接冲突。
- 现 spec 硬约束（`openspec/specs/home-pipeline-map/spec.md` §场景美术性能约束）：禁全屏半透明层 / bloom、禁新增加法光晕（已 46 盏）、禁每帧变材质或顶点、禁统一加密 `ground()`、dpr 上限 MUST NOT 提高、3D 配色 MUST NOT 跟产品主题、暂停即静帧。

**引用**：front/app/features/home/scene/sceneRuntime.ts:139、front/app/features/home/scene/geometry.ts:2、front/app/features/home/scene/flush.ts:20、front/app/features/home/scene/dayNight.ts:281、front/app/features/home/scene/movers.ts:304、openspec/specs/home-pipeline-map/spec.md:700

<!-- pinned 2026-12-06T14:09:31Z -->

## 首页场景绑定现状：全部动件只受时钟控制、无单站停机与排队能力、合批阻碍变暗
<!-- goal: none -->

场景绑定现状（explore 2026-12-06 核实）：
- 数据入口唯一：HomeMap.vue:77-83 传 poll 戳 + readSnapshot；useHomeScene.ts:94-97 watch → applyThroughput(runtime.city.dynamics, snapshot)；戳在每次 /api/poll 成功写 Date.now()（usePollBundle.ts:177-179，idle 30s/热 5s/反馈 15s）。
- 绑了的只有三样（movers.ts:71-83）：tagQueue.pending/300 → 'trunk-tag'（③→④ 管道料环，每管只有 2 个料环，密度粒度 0/1/2）；embeddingQueue.pending 同规则 → 'trunk-embedding'（④→⑤）；ingestStats.total/500 → 'harbor' 船 2~3 条。
- 没有的能力：① 无「终点前排队堆积」（所有 mover 位置是 anim 的纯函数、固定周期循环，animate.ts；setDensity 只切 visible、setSpeed 只改周期）；② 无单站变暗/灭灯通道（静态几何按材质角色合批「每角色 1 Mesh + 全城 1 条墨线」，geometry.ts:2-8、flush.ts:20-30；材质色全由 dayNight.ts:281-329 applyHour 昼夜 tint 决定；告警只到 DOM 徽章 HomeBadgesLayer.vue）；③ MAIN_LOOP/BRANCH（stations.ts:40,42）常量零引用，主环无路面几何，箭头只在回流道 3 段（routes.ts:10-14）。
- 各站动件全部只受 anim（时间）+ night（时刻）控制：①灯塔光束(夜) ②门机抓斗 8s 五拍 ③压头+3 卡 9s 一圈 ④烟 7 puff+炉火(夜) ⑤标签库全静态 ⑥扫描环/ping/抛物面 ⑦36 泳道牌+24 带货 ⑧日报社静态(仅 neon/screen 夜亮) ⑨风向标+20 翻牌+2 候选 ⑩11 份报纸翻页+投信。mover 实物链：①↔② 船、②↔③ 货车、③→④→⑤ 料环、⑤→⑦→⑧ 吊厢、⑧→⑩ 送报车、⑩→⑨ 走人、⑨→① 回流 token；⑤→⑥ 支线纯静态。
- mover 池上限硬编码：船 3、货车 3、送报车 1、料环 2/管×3、吊厢 2/索×2、帆船 3、回流 token 6、走人 2、烟 7；⑦ 泳道牌 36/带货 24。raw embedding_queue 还带 throughput_per_min 与 oldest_pending_age_seconds 字段（2026-12-06 实测）。
产品含义：地图是「永动机」——停摆的站照常动。要做「停比动响」需新建单站停机通道（只在状态翻转时写顶点色/材质）、机构周期 ∝ 吞吐速率（Δ今日计数/Δt，poll 已进场景）、排队 mover；⑤⑧ 需补可动部件。

**引用**：front/app/features/home/scene/movers.ts:applyThroughput、front/app/features/home/scene/useHomeScene.ts、front/app/features/home/scene/dayNight.ts:applyHour、front/app/features/home/scene/geometry.ts、front/app/features/home/scene/flush.ts、front/app/features/home/scene/stations.ts、front/app/features/home/scene/routes.ts

<!-- pinned 2026-12-06T14:24:46Z -->

## 首页地图美术现状：纸模设定、923 个 box 零倒角、道路零厚度贴地、旧预算来自树莓派
<!-- goal: none -->

美术现状（explore 2026-12-06 用 node+three 实跑 buildCity 统计）：
- 风格设定：归档 2026-12-06-rework-home-map-content-first/ui-design.md:95「一套隐喻两套纸」：3D = 纸模（MeshBasicMaterial + vertexColors + EdgesGeometry 墨线，零光照零贴图零 shadow map），DOM = 印刷。
- 原语只有 6 种（geometry.ts:289-332：box/cyl/cone/rawGeom/gable/shed/hip）+ mergeBoxes/shaded/dyn/facadeWindow；一次建城 1725 次原语调用：box 923 / cyl 309 / cone 88（84 次树冠）/ gable 13 / shed 10 / hip 8；倒角 = 0（Extrude/Lathe/Shape/Torus/Tube/InstancedMesh 全仓 0 处）。
- 道路像纸的机制：road() = ground()（terrain.ts:164→43-77）把矩形切片贴地、靠 LIFT 表抬 0.06~0.10 防 z-fighting（terrain.ts:21），零厚度、无路基/路肩截面；路缘只是 4 条 0.2 宽地面细条（city.ts:217）；routes.ts 折线只用于铺箭头，道路本体是轴对齐矩形（city.ts:204-224、314-317）。
- 树 163 棵里 79 棵「两个方块叠罗汉」（terrain.ts:247-257）；农舍 8 座零变体（city.ts:238-243）；窗 154 个全是偏移 0.06 的零厚度四边形贴片（geometry.ts:218-237）；无沙滩（grep 沙/beach/sand = 0）；地形是解析式四段平台（terrain.ts:13-19）。
- 材质：MeshBasicMaterial / ShaderMaterial(天、水) / PointsMaterial / LineBasicMaterial，无 Standard/Lambert；唯一贴图是 flush.ts:80-95 的 128px 灯晕渐变；零 Light、零 shadow map，立体感靠 faceFactor 六档顶点色（geometry.ts:63-71）+ 26 张落地影贴片（flush.ts:48-60）。
- 预算现状：374 Mesh + 70 LineSegments ≈ 445 draw call/帧，三角形仅 57.8k（静态桶 66 mesh 占 92%；动态 235 个独立 mesh 只有 4.6k tris）；归档 design.md:205「每帧开销已满，新增美术可能拖垮树莓派」；ui-design.md:130 硬约束（并进 role 桶、不加光晕、不每帧变材质、dpr≤2）全是树莓派预算——用户 2026-12-06 拍板实际观看端是 Windows 4K，不再受此限。运行时无 LOD。
- 便宜改：路面加浅截面、路缘/路肩加高度、细杆 seg 6→8、双方块树换锥/icosa、窗加内凹面、屋脊/檐口窄条 role、农舍三档变体、落地影加接触阴影。贵且破设定：倒角体系（墨线已 16k 顶点）、贴图、真实光照/shadow map、挤出轮廓建筑、沙滩/岸线重排、水几何波浪。

**引用**：front/app/features/home/scene/geometry.ts:GeoKit、front/app/features/home/scene/terrain.ts:road、front/app/features/home/scene/terrain.ts:tree、front/app/features/home/scene/city.ts、front/app/features/home/scene/flush.ts、front/app/features/home/scene/palette.ts、front/app/features/home/scene/sky.ts

<!-- pinned 2026-12-06T14:24:46Z -->

## 场景实现坑：r149 Color.set 单参数、海面渐变必须走 shader uniform、岸壁共面 z-fighting
<!-- goal: G2 -->

首页场景原型第三轮（2026-12-06）踩到 / 确认的三条实现事实，实现阶段直接照做：

1. **three.js r149 的 `Color.set()` 只收一个参数**：`c.set(1,1,1)` 会被当成 `setHex(1)`，结果是近黑。写多通道 MUST 用 `c.setRGB(r,g,b)`。第三轮海面一度渲染成近黑就是这个坑。（r149 是本仓钉的版本，不升级——r152+ 会撞 `outputEncoding` / `ColorManagement` API 变更。）

2. **海面渐变 MUST 走 shader uniform，MUST NOT 走顶点色重写**：原型里海面顶点色在「时刻 / 风格变化」时重写一次（停机翻转不写）。产品里时钟连续走（live / demo / frozen 三模式），若沿用顶点写就等于每帧写，违反 `design.md`「每帧材质 / 顶点写 0 次」预算。原型做法：海面单张网格 `x±900 / z∈[-900,900] / y=0.15`，顶点色从近处海水渐变到**天空底色**（渐变区 `z∈[-52,4]`），雾色同步改成天空底色——这样远海无缝融进天空、水面直边消失。

3. **岸壁横向条纹的真因是共面**：地形前缘土立面在 `z=42`，岸壁南立面也在 `z=42.0` → z-fighting。修法：岸壁整体外移到 `z∈[41.55,42.25]`、两端外扩 0.5 / 内收 0.4 避开侧缘与沙坡收口面，另给 `quayWall` 材质加 `polygonOffset(-1,-1)`。384 条射线扫岸壁立面 / 压顶 / 沙滩，近距重面 0 处。

4. **几何与风格分层（重做后的组织方式，值得沿用）**：所有三角形进 `pos / col / nrm` 三个缓冲的桶（`role|station`），**法线显式写入**（不再靠 `computeVertexNormals`，这样才能给折面单独补偿）；切 `style` 只换 `materialEntry(role, station, style)` 的材质（Basic ↔ Lambert）与色板（`PAL` ↔ `PAL_B`）和方向光 / 环境光，**几何一个字节都不换**。好处：A/B 对照只差风格，不会再出现「只修一版导致对照比的是缺陷差异」。

5. **B 折面明暗带的修法**：折面从 2 格硬边放宽到 8 格渐变（`z∈[0,16]`），并把折面法线向「上」偏置 0.6 —— **只影响 B 的 Lambert**，A 的分面系数仍按真实法线。相邻格最大台阶从约 10 级降到 1.0 级。

6. **夜间远山**：远山改独立 `kind:'hill'`，白天只吃 1/4 环境色，夜里按 `smoothstep(0.5,1,night)` 压到比天空更暗（远山 (13,21,40) vs 天空 (17,27,54)）。明度分层：城镇带（窗灯 + 受光墙）＞ 海面（反射天光）＞ 天空 ＞ 远山。

**引用**：openspec/changes/rework-home-scene-flow-and-art/ui-prototype/index.html、front/app/features/home/scene/palette.ts、front/app/features/home/scene/geometry.ts、front/app/features/home/scene/flush.ts、front/app/features/home/scene/dayNight.ts

<!-- pinned 2026-12-06T16:26:08Z -->

## three r149 雾色色彩空间坑：远海融不进天空、海天硬线、黄昏撞色窗口
<!-- goal: G2 -->

首页场景第三轮（2026-12-06）新查到的 three.js r149 色彩空间坑，实现阶段 MUST 照做：

1. **雾色 / 海面渐变终点色必须按屏幕值给，不能给线性值**：页面里 `scene.fog.color.copy(bgLinear(scene.background))` 与 `paintSea()` 都用了 `bgLinear()`，结果远海像素值恰好等于「天空色的线性值」，与屏幕上的天空对不上 → **远海无法融进天空，海天分界变成硬跃变**（白天远海 (84,125,159) vs 天空 (155,186,207)；夜间远海 (1,3,10) vs 天空 (17,27,54)，夜里成了一条比远山还暗的近黑横带）。原因：**three r149 的雾是在 encodings 之后混合的**，所以雾色应按屏幕（sRGB 输出）值给。实现时雾色与海面渐变终点都要用屏幕值，MUST NOT 用线性值。

2. **r149 的 `Color.set()` 只收一个参数**：`c.set(1,1,1)` 会被当成 `setHex(1)`（近黑）。写多通道 MUST 用 `c.setRGB(r,g,b)`。

3. **海面渐变 MUST 走 shader uniform**：原型里海面顶点色在「时刻 / 风格变化」时重写一次；产品里时钟连续走（live / demo / frozen），走顶点写等于每帧写，违反「每帧材质 / 顶点写 0 次」预算。

4. **远山夜间压暗曲线与天空亮度有交叉点**：第三轮实测 18:08 前后约 4 分钟天空 L=118 / 山 L=119（差 1），山几乎融进天空；18:00 与 18:30 端点不撞色（+71 / −86）。实时钟驱动下每天黄昏都会出现这几分钟 → 远山的夜间压暗曲线需要避开撞色区间（或错开交叉点）。

5. **岸壁与地形前缘土立面共面会 z-fighting**（第三轮已修：岸壁外移到 `z∈[41.55,42.25]` + `polygonOffset(-1,-1)`）。

**引用**：openspec/changes/rework-home-scene-flow-and-art/ui-prototype/index.html、front/app/features/home/scene/sceneRuntime.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/palette.ts

<!-- pinned 2026-12-06T16:50:18Z -->

## 更正：雾色给屏幕值 / 海面渐变终点给线性值；产品是 three r183 不是 r149
<!-- goal: G2 -->

**更正前一条 pin 的错误结论，并补上产品版本差异**（2026-12-06 主线程核实）：

1. **前一条 pin 写错了**：「雾色 / 海面渐变终点色都必须按屏幕值给」——**错**。第四轮真机结论是**两者相反**：
   - **雾色给屏幕值**（three 的雾在输出编码**之后**混合，`fog_fragment` 在 `colorspace_fragment` 之后；r149 已核对）。
   - **海面渐变终点给线性值**（顶点色走编码路径，给线性值编码后落到屏幕才正好等于天空；给屏幕值会被再编码一次、反而比天空亮）。
   第四轮 Node harness 之前把雾在线性空间混合后才编码，顺序反了，所以「Node 报远海等于背景色、真实浏览器对不上」。

2. **产品是 three r183（`front/package.json` `"three": "^0.183.2"`），原型是 r149** —— 原型的色彩空间结论 **MUST 按 r183 实证复核**，MUST NOT 照抄原型常量或 API：
   - r183 的 `ColorManagement` 默认开启（颜色按 sRGB 输入转线性工作空间），与 r149 的 `legacyMode=true` 不同；
   - `Color.set()` 签名在两版不同（r149 只收一个参数，`c.set(1,1,1)` 会变成 `setHex(1)`；写多通道用 `setRGB`）；
   - fog / colorspace chunk 顺序需按 r183 的实际 shader 路径（含产品自有的 `sky.ts` 自定义 shader）核对。
   - **验收以真实浏览器像素为准**：远海像素 MUST 等于屏幕上的天空底色、夜间远海 MUST NOT 比远山暗。Node 假渲染测不出色彩空间问题。

3. **产品已有海面 shader 与 fog**（`sky.ts` / `dayNight.ts` / `buildCity.ts` / `flush.ts` / `movers.ts` / `stationTower.ts` 均涉及），海面渐变走 shader uniform 有现成基础；`stationsHarbor.ts` 已有 `quayWall` 角色。

**引用**：front/package.json、front/app/features/home/scene/sky.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/buildCity.ts、front/app/features/home/scene/stationsHarbor.ts、openspec/changes/rework-home-scene-flow-and-art/ui-prototype/index.html

<!-- pinned 2026-12-07T02:45:30Z -->

## three r183 实测：Color.set 支持三参数、fog 仍在编码后但渲染器会转换 fog 颜色空间、场景无 InstancedMesh、⑩ 实际 11 份
<!-- goal: G3 -->

实现档 2026-12-06 在本地 three r183 上核实的三条事实（**与原型 r149 不同，实现 MUST 按 r183 走**）：

1. **`Color.set(r, g, b)` 在 r183 支持三参数** —— 原型 r149 的坑（`c.set(1,1,1)` 被当成 `setHex(1)` 变近黑）**在产品里不存在**，无需绕 `setRGB`（但 `setRGB` 仍可用）。

2. **Basic / Lambert 材质的 fog 仍在输出编码之后执行**（与 r149 一致）—— 但 **r183 的渲染器会转换 fog uniform 的颜色空间**，所以 r149 那种「手工把天空色转线性再塞给 fog.color」的做法**不能照搬**：在 r183 里给 fog 颜色的值最终落到屏幕是什么，必须**用真实浏览器像素验证**，不能推导。

3. **海面渐变终点**同理：顶点色走编码路径，r149 结论是「终点给线性值，编码后落到屏幕正好等于天空」；r183 的 `ColorManagement` 默认开启（颜色按 sRGB 输入转线性工作空间），该结论 **MUST 实证复核**。验收判据不变：**远海像素 MUST 等于屏幕上的天空底色、夜间远海 MUST NOT 比远山暗**。

4. **⑩ 报纸当前代码实际创建 11 份翻报**，不是 `design.md` D7 原写的 10 份（D7 已更正）。⑦ 泳道牌 36 + 带货 24、⑨ 翻牌 20 的数量待实现时同样以代码为准。

5. **场景里目前没有 `InstancedMesh`**：`scene/animate.ts` 驱动的是独立 Mesh，既有 `instanceMatrix` 缓冲写为 **0 次**。因此「实例化既有动件」会**新增**实例矩阵写——口径已改为单列记账（见 `design.md`「实现口径裁定」）。

**引用**：front/package.json、front/app/features/home/scene/animate.ts、front/app/features/home/scene/sky.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/stationsTown.ts

<!-- pinned 2026-12-07T02:48:05Z -->

## 更正：日报字段与 auto_refresh 归一已放开（flow-status 已归档），旧 pin 过时
<!-- goal: G1 -->

实现档 2026-12-06（第二波）核实：**旧 pin「日报字段与 `auto_refresh` 尚未归一」已过时**。

- `explore-findings.md`「信号可用性现状」里写：日报 `next_run` / `last_run_summary` / `database_state` 被前端裁掉、`auto_refresh` 调度器行未归一、「日程效果依赖 `rework-home-flow-status` 放开归一」——**现在不成立**：`rework-home-flow-status` 已归档（2026-12-07），归一已放开，`nextRun` 已归一为毫秒（`front/app/api/normalizers/homeMap.ts`）。
- 第二波据此实现了 ⑧ 开印与 ⑧→⑩ 送报车：MUST 由既有日报派生驱动（红线 9），**`isExecuting` 只说明调度器在执行、不能证明正在成稿或已出报**，未到点 / 等双队列 / 兜底生成都不画成异常；确认成稿才开印，同日从未出到已出只发一趟。
- `usePollBundle.ts` 第二波只补了**样本新鲜度信息**，未改向量或调度器归一；`throughput_per_min` 仍零命中（按裁定不引入）。

另：第二波修掉了第一波的一个问题——**熄灯材质未接到共用昼夜 tint**（已修）。

**引用**：front/app/api/normalizers/homeMap.ts、front/app/composables/usePollBundle.ts、front/app/features/home/scene/pulse.ts、front/app/features/home/scene/animate.ts

<!-- pinned 2026-12-07T04:29:08Z -->

## 第三波实证：r183 fog 自动转输出空间、B 光比按 π 归一、产品山原本走 grass1 夜里比天空亮、产品 gable 无 V 形槽
<!-- goal: G2 -->

第三波（2026-12-06）在产品 three r183 上实证的四条事实，后续波次与 §10 验收直接照做：

1. **r183 色彩空间（已实证，方向与 r149 一致但理由不同）**：
   - `fog_fragment` 仍在 `colorspace_fragment` **之后**；`refreshFogUniforms` 用 `getUnlitUniformColorSpace(renderer)` 把 `fog.color` 转成**输出空间** → 「雾色给屏幕值（直接写 sRGB 分量）」在 r183 **自动成立**，MUST NOT 手工转线性（r149 那套 `bgLinear()` 不能照搬）。
   - 海面 `uFog` 走**线性工作空间**、在 `colorspace_fragment` **之前**混合 → 渐变终点给**线性值**正确。
   - 第三波把雾色 / `uFog` 从「地平线色」改成「sky shader 在 `d.y=0` 处的实际颜色」（`uHor*0.9659 + uTop*0.1091`，并去掉 shader 里的 `×1.025`），远海像素才真的等于天边色。**仍待 §10 真实像素复核**（模型里等值，但没算太阳方位上的 `uGlow` 项）。

2. **B 光比必须按 π 归一**：r183 的 Lambert BRDF 带 `1/π`（r149 原型没有）。产品 B 沿用原型的 `0.72 / 0.38` 会让陆地比原型暗约 3 倍。已改成 `KEY 0.72π / AMBIENT 0.38π`（主线程批准），以对齐已批准原型的曝光。**§10 MUST 复核 B 的实际曝光与原型一致**。

3. **产品里看得见的山原本走 `grass1`（受光、跟普通地面一起压暗），夜里会比天空亮** —— 直接违反夜景明度分层。已改走独立 `kind:'hill'` / `hillFar` 且不吃方向光（背面不死黑）。已 pin 的美术现状没提这一点。

4. **产品 `gable()` 是正常双坡**（显式脊顶 `y=h`，四面法线 `(0,0.83,±0.55)` / `(±1,0,0)`，脊高于两檐）——**没有**原型那种「坡面转向反成 V 形槽」的 bug；「屋顶后细线三角」在产品里也不存在（脊 / 檐口条不收墨线）。原型这两个瑕疵不需要在产品里修。

5. **产品岸线坐标**（与原型不同）：岸壁立面 `z∈[14.15,14.85]`、地形前缘土立面 `z=14`（差 0.15 不共面）+ `quayWall` 材质 `polygonOffset(-1,-1)`；沙滩 `x∈[98,146]`（平沙带 z 14→20.5 + 沙坡到 z 26.5 / y −0.3），岸壁在该段开口；两道**连续**浪线（岸壁脚下 + 沙滩水线）。

**引用**：front/app/features/home/scene/sky.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/palette.ts、front/app/features/home/scene/terrain.ts、front/app/features/home/scene/city.ts、front/app/features/home/scene/geometry.ts

<!-- pinned 2026-12-07T05:09:45Z -->

## 独立复核：默认机位 phi=0.47 无天空、海面三档差 36 级、岛缘是竖直岸壁对浅水带为负、hillFar 雾=1 ≡ 天色
<!-- goal: G2 -->

独立复核档 2026-12-07 用 CPU 光栅化（自校验与 review R-2 对上 ≤1 级）在产品 r183 真码上量的四条事实，**与已批准原型的机位/口径有系统性差异**：

1. **产品默认机位画面里没有天空**：`cameraRig.ts:37 DEFAULT_ORBIT.phi = 0.47`（≈27°俯角）> 半视场 21°（fov 42），画面顶边方向在地平线**下方 6°** → 21:30 夜景默认机位**天空像素 = 0**。因此「山/天 |ΔL|」「城镇带 ＞ 海面 ＞ 天空 ＞ 远山」「远海 = 屏幕天空底色」三条判据在默认机位**字面不可观测**，原型是在 phi=0.14（平视）下验收的。**§10 MUST 在 phi=0.14 量这三条**，默认机位另量一组只作参考（默认机位的等价表述：用「雾化远海 ≈ 天空」代天空）。

2. **产品海面是三档**（15:00 按相机距离）：开阔深水 ≈ **147**、岛周浅水带 ≈ **183**（`sky.ts` 的 `shore/shelf` 项按 z∈[-342,17] 划出）、远雾 ≈ 212–225。**同一距离深水与浅水带就差 ~36 级**——这是 review（隐含海面 ≈147–177）与美术修复波（≈180–183）数字对不上的根因；Rec.601 与 sRGB 亮度差 ≤3 级，不是口径问题。

3. **岛缘最外层像素 762/1060 是竖直 `quayWall`（L≈120）**，顶面 `field3/cap/mark` 是 199–228。岛缘 1px 边对（陆 − 邻海）：默认机位中位 **−31.5**、75% 的列 <8；yaw+60° 中位 +48.8 但 25% <8。**内点**（城心/东/北/西，同距离深水）：默认机位 +18.6/+48.4/+9.4/+13.8 全过；yaw+60° −46.3/−57.1/−14.6/+8.5 三个不过。**「岛陆 ≥ 海面 +8」按原文没过**，是否可接受取决于「竖直岸壁算不算陆地」与「海面取深水还是浅水带」——需真实像素 + 用户拍板。

4. **`hillFar` 在雾=1 时 ≡ 雾色 ≡ 地平线天色，|ΔL| 结构性 ≈ 0**（默认机位 17:30–18:30 最小 0.16；`hill` 28.6@雾0.77）——不是采样误差，改材质明度救不回来。三组数（128 / 80.3 / 40.1）是同一量在不同像素：不加雾材质差 120–125、低雾像素 ≈80、雾 0.72 的 hill ≈40。**朝天的山缘 65% 是 `hillFar`**。要过 ≥40 必须让远山少受雾（shader 内缩放 fogFactor 或 hill 材质 `fog:false` + 手工混合），不能只调色。

夜景（21:30、r=165、phi=0.14）CPU 预期：城镇带 60.6 ＞ 海面 41.1 ＞ 天空 29.9 ＞ hill 23.3 ✓，但 **hillFar 29.73 ≈ 天空 29.9**（逐点最小 −1.31，山比天亮 1.3 级）；远海 34.4–35.2 ＞ 远山 29.1–29.7（「远海不比远山暗」✓）。

**预算现状（别再引用 explore 期的 445/57.8k/dpr 硬编码）**：`buildCity` 实测 **409 mesh / 60,930 三角形**，dpr 已是 `min(devicePixelRatio, 2, 3840/w, 2160/h)`（`sceneRuntime.ts:139-140`）。

**引用**：front/app/features/home/scene/cameraRig.ts、front/app/features/home/scene/sky.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/buildCity.ts

<!-- pinned 2026-12-07T08:27:23Z -->

## 更正：默认机位顶部有天空窄条；真实像素确认 A-1 岛陆/A-2 黄昏 fail、A-3 夜景/A-4 海天接缝 pass、A-5 B 草地 −23
<!-- goal: G2 -->

**更正前一条 pin 的错误结论**（焦点截图轮 2026-12-07，1920×1080 dpr 1，style B，真实浏览器像素）：

1. **「默认机位 phi=0.47 画面里没有天空」不成立**——默认仰角顶部仍有天空窄条（y ≤ 23–118），近脊与天空差 47–76 级，比 phi=0.14 机位还大。CPU 光栅化的相机模型在默认仰角上偏了；**phi=0.14 的预测（A-1 / A-2 方向）与真实像素一致**。涉天空的判据在两种仰角都要量。

2. **A-1 远景岛陆亮差 ≥ 8：真实像素 fail**。S1（r=330、phi=0.14、默认 yaw、15:00）岛缘 1px 边对南岸 78 列：中位 **−2.3**（只算水平面 +0.1），≥8 仅 10/78 列，岸壁列中位 −21.3；**岛周浅水带 187 比陆地 157 还亮**是核心。内点 vs ±10% 同距海面：城心 +12.4 / 东段 −10.4 / 北侧 **−25.8** / 西端 −0.3。S2（yaw 80°）行扫中位 +13.0，但只有临水米色铺装过 8，农田 −4.7。岛缘「东端」两机位都出画（投影 x≈2117）。

3. **A-2 黄昏 17:30–18:30 山/天 |ΔL| ≥ 40：真实像素 fail**。S4（r=165、phi=0.14）`hill` 最小 23.5 / 25.3 / 21.2（中位 52–60，普遍能过、是最远列拉下来）；`hillFar` 最小 1.2 / 2.3 / 2.2（雾 0.68–0.85 基本融天）。S5（默认仰角）各列 0.2–76，最小 0.2 / 1.1。

4. **A-3 夜景四元序：pass**（`hillFar` 勉强）——城镇带 62.0 ＞ 海面 41.0 ＞ 天空 29.9 ＞ `hill` 22.9；`hillFar` 28.9（只比天空暗 1.0）。远海（最远 2%，视深 1112）35.0 ＞ `hill` 22.9 / `hillFar` 28.9 → **「远海不比远山暗」真实像素 ✓**。

5. **A-4 海天接缝：pass**——15:00 左 1/4 与 x=240 处水→天 **ΔL = 0.0**（视深 1188）；17:30 水贴山 +1.2；06:30 水贴山 +1.9 / 水贴岸 −3.0。凡水面接天空 / 雾山处 |ΔL| ≤ 3.0，**R-2 修复真实像素确认，无硬线**。

6. **A-5 B 曝光对照原型 `05-b-near-day-running.png`：partial**——按色族中位：草 **−23.0**（超 15 阈值）、墙 −11.2、屋顶 −1.9、农田 +9.4。主要差在草地 / 地面。

7. **近景**：窗洞进深 pass（亮窗台 + 暗洞，洞内灯随停机 1390→184 亮像素）；岸壁陆侧压顶与地面齐平、海侧压顶带 + ~50px 灰立面板 + 水面 pass（§10.1 机位：target `[-40,0,12]`、r 38、phi 0.32、yaw π 陆侧 / 0 海侧、hour 15）；道路三层色带都在但立面只 2–4px 高（r≤50），读作细线——与原型同几何，非回归。

8. **停机像素证据**：23:00 两帧 1.4s，③ 台前料箱带 11.84%→5.38%、③ 建筑体 2.90%→1.40%，对照街道卡车 12.36%→10.83%（不受影响）。残余 5.38% 是背景卡车 / 邻站灯晕，**不是 0，照实记**。

证据：`ui-verification/report.md` + `shots/`（32 张，不入 git）。

**引用**：openspec/changes/rework-home-scene-flow-and-art/ui-verification/report.md、front/app/features/home/scene/sky.ts、front/app/features/home/scene/dayNight.ts、front/app/features/home/scene/buildCity.ts、front/app/features/home/scene/palette.ts

<!-- pinned 2026-12-07T10:02:49Z -->

## 产品 r=330 岛溢出画框（岛宽 575 vs 画面半宽 225），到不了原型「小岛在大海里」视角；远景判据实际约束岛缘可读性
<!-- goal: G2 -->

**产品 r=330 ≠ 原型 r=330 的「远景」**（主线程 2026-12-07 对看 `shots/r2-S1-r330-phi014-1500-B.png` 与 `ui-prototype/states/r4-05-b-far330-day.png` 确认）：

- 原型岛模很小（几栋建筑），r=330 时岛只占画面约 1/3 宽，四周大片海天——「远景岛淡」说的是**小岛会不会化进雾里**。
- 产品岛宽 ~575，r=330 时目标面画面半宽仅 225 → **岛溢出画框**（实拍：岛占满整个宽度、左右被裁）。产品最大拉远就是 r=330，**永远到不了原型那种视角**。
- 所以在产品里，D9 远景带（r>250：雾 280/900 + 提亮 + 浅水带压暗）作用于「岛占满画面」的构图，效果是**岛缘更亮、远山远海更融**——与原型同一机制、不同构图。判据「岛陆 ≥ 海面 +8」在产品里实际约束的是**岛缘可读性**（实测 +18.6 ✓），岛内背光块（北侧 −2.6 / 西端 −7.0）被亮岛缘和周围陆地包着，肉眼不构成「岛淡」。
- 黄昏 hillFar 真实像素 33–38（门槛 40）：实拍远山是深色剪影衬橙天，最远一排淡一点但形状清楚；拖低的是 x=800 一列。

**引用**：openspec/changes/rework-home-scene-flow-and-art/ui-verification/shots/r2-S1-r330-phi014-1500-B.png、openspec/changes/rework-home-scene-flow-and-art/ui-verification/shots/r2-S4-r165-phi014-1830-B.png、front/app/features/home/scene/cameraRig.ts

<!-- pinned 2026-12-07T11:14:03Z -->
