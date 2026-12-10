> 实施顺序：第 1 节先立路段语义表（单一真源），后面造型 / 门控 / 速率都读它；第 2 节修几何 bug（独立、可先做、可单独验收）；第 3–5 节是流动体语义与门控主线；第 6 节是几何穿帮收尾；第 7–11 节收口。所有探针和验收机位只供验证，不进产品 UI；有契约歧义先停下报主线程，不以任务清单改契约。
> **与光影 change 的边界**：材质受光 / 光照 / 后期 / 关键帧表归 `rework-home-scene-cinematic-lighting`，本 change 不碰。两个 change 若并行实现，`palette.ts` 只**新增**语义色角色、不改既有色值，避免冲突。

## 0. 动工前已对齐的口径（主线程 2026-12-08 裁定） → G1 G2 G3

> 权威源 = `design.md` D1–D10 + `ui-design.md` Prototype 节。实现时直接按本节执行，不必再回主线程；若发现与 delta / `design.md` 冲突，停下报主线程。

- **§0.1 停机判据不变**：MUST 复用 `useHomeScene.ts` 既有站点级 `halted` 表。③④ 沿用 `isPipelineHalted()`（`analysis_paused || !ai_healthy`，未对账恒 false）；⑨ 沿用订阅发现能力不可达判据，采样门控不变。引擎告警仍可经既有 `stageCut` 通道让路段停料，但不替代这张表；场景路段不直接读取 `stationAlerts()`（守红线 3 / 10）。
- **§0.2 只有确认态才清路段**：两端任一在站点 `halted` 表为 true，或 `stageCut !== null` 且（接收站阶段 > cut 或两端同属 cut）→ 流动体归零 + 段级去饱和（不新增灯、不灭灯）。cut=2 保留 ②→③，清 ③→④ 与 ④ 自环并保留原有下游裁剪；⑨→①、⑩→⑨、⑤→⑥ 永不因 `stageCut` 被清。逐档对照 `design.md` D3 清单。
- **§0.3 非确认态保留密度下限 0.4**：`pending=0` 且未停机 → 该段仍有 ≥1 个流动体；MUST NOT 把排队 0 猜成队列已清空（守红线 11）。
- **§0.4 读取失败保留节奏**：按 `design.md` 伪代码读取驱动过期信号（入库 `stale.ingestStats`、两条队列 `pollFailed`、无 driver 不判过期）。未命中确认态时，保留上次密度与速度，只更新过期表现；不归零、不补 0。
- **§0.5 速率口径**：沿用现有 `createPulse()`（两次有效样本增量 → 0.4–2 倍 → EMA α=0.5 → |Δ|<0.05 不改 → 首次单样本 `null`），**不引入 `throughput_per_min`**。密度与速率**分开绑**：密度 = 队列量级归一（既有口径），速率 = pulse 倍率。映射：`harbor` ← 入库；`port-road`（货车）密度沿打标排队、速率 ← 打标 pulse；`trunk-tag` 与 `furnace-feed` ← 打标 pulse（速率与密度都跟随 `trunk-tag`）；`trunk-embedding` ← 向量 pulse；其余速率恒 1.0。调速只改周期、不跳相位。
- **§0.6 三态段级视觉**：在流按既有节奏；确认停机或确认阶段卡住 → 停料 + 段级去饱和（**不新增灯、不灭灯**，守既有「零光照设定」与「阶段通断只做弱表达」），站体是否停机按独立通道判；读取失败只加冷灰蓝 `#6f86ad` 静态贴地色带（不流动，不露字段名、接口名或判据）。
- **§0.7 造型与色值以原型定稿为准**（`ui-design.md` Prototype 节）：日夜亮度与候选源按 `design.md` D2，`report` 用玫红 `#ee6f9c`，`embedding` 连杆与底座同语义色，`reader` 身色深暖褐。管道实体**嵌在管外侧滑行**（鞍环 0.56 贴管径 0.5）；索道吊厢**四面开窗露出实体**。
- **§0.8 预算**：draw call ≤ 600、三角形 ≤ 120k、每帧材质 / 顶点色写 0（守红线 14）；新造型 MUST 走现有合批路径（`k.dyn*` / `instanceBatches.ts`），状态翻转才写材质。**「每帧写 0」指段级状态通道**（`setSegmentTone` / `setSegmentMark` / 顶点色缓冲）；昼夜 `applyHour` 随时刻变化的写入属光影 change 范畴，本 change 只要求**时刻不变（时钟暂停）时为 0**（接入侧 `sceneRuntime.ts` 守卫，不改 `dayNight.ts`）。原型 feed 造型 296 三角形偏高，实现时降弧的细分。
- **§0.9 语义色夜间自发光移交光影 change**（2026-12-08 用户拍板 P6）：`dayNight.ts` 的 `applyHour` 属并行 change `rework-home-scene-cinematic-lighting` 的地盘（它会把自发光改走 `emissive`、加 `LIGHTS` 关键帧表）。本 change 语义色角色只落 `{ c, kind: 'flow' }`（夜里向原色靠拢 0.4、**无亮度上限**），**MUST NOT 改 `dayNight.ts`**；`semanticNightKeep = 0.35` / `semanticNightLumaCap = 0.55` 与「夜间层级 窗灯 / 路灯 > 语义色 > 纸模建筑」的验收**移交光影 change**（已在其 `tasks.md` §3.4 立项）。本 change 夜间只做主观判读：不刺眼、远景色相仍两两可分。
- **§0.10 载体与路面语言四项**（2026-12-08 用户现场观察后拍板 P7）：① 回流道补**敞篷小车**，候选源坐车里（不新增第 9 类实体）；② V1 纵街端头从 `z=11.4` 收到 R1 港前路南缘 `z=9.4`，形成干净接驳（MUST NOT 伸进 R1 路面内部）；③ 步道（⑤→⑥ 支线、读者小径）用**独立路面语言**（专属色板角色 + 边线），不再借路肩色；④ 管道改**单根哑光半透明主管**，实体在**管腔内**输送，取消并排细管与不透明法兰环，④ 自环同步改。**MUST NOT 新增灯或光晕**（P5）、**MUST NOT 改 `dayNight.ts`**（P6）。
- **§0.11 远景可分**：`r > 200` 时流动体按屏幕空间最小可见尺寸放大（远景不小于约 6 px——**按像素上的可见色块量**，面积 ≥ 30 px² 且短边 ≥ 4 px）；**管内货物受管径与净空约束**，以可见色块 ≥ 2×3 px 为准，只允许远景时转向相机、不放大不改管径（2026-12-08 用户拍板；旧「约 4.2 px」为包围盒口径，作废）；近景造型可辨性（`clue` 三层卡片、`report` 卷筒）靠放大实体与加大吊厢窗洞保证；步道共用投影 MUST 真看得见（加深 + 抬离路面顶面）。
- **§0.12 远景逐相位在途（2026-12-08 实测后补，R-17 / R-18 / R-19）**：每条索道两节吊厢**半周期互补**（共用往返时钟、始终相反行程，任一时刻恰有一厢载货在途；回程空厢语义不变）；⑤→⑥ 支线两件接入同一套远景倍率（近景恒 1）；读者两人沿小径前后错开 MUST NOT 重合；货船源牌按远景像素目标定大小。MUST NOT 放大管内载体、MUST NOT 改吊厢造型。
- **§0.13 低积压保持两辆货车（2026-12-09 用户拍板，R-20）**：②→③ 货车数量下限为 2，一去一回、相位互补，任何时刻恰有一辆载货车在途；密度映射口径不变。曾试过「单车不画空返」（半个周期没有文章）与「单车到站即刻再出发」（开阔路面上的瞬移），均被用户否掉。文章纸页背光面 MUST NOT 偏色（正午偏黄绿曾让远景颜色项差一点）。
- **§0.14 徽章遮挡为已知限制（2026-12-08 / 12-09 用户拍板）**：默认远景机位下 ④ 徽章盖住读者、⑤ 徽章盖住支线刚出发的两件；徽章层（`homeStationPlacement.ts`）不在本 change 范围，远景验收以隐藏徽章层的截图为证并在报告注明。
- **§0.15 量法与截图时序**：以 `ui-design.md` Delivery Contract 表后「量法」段为准（按实例隐藏对照、核心色色相族、按载体分别套线、两帧全等即重拍）；判分脚本 `ui-verification/measure-score.py`，原始数据与逐相位记录见 `ui-verification/Q-far-measure.md`。

## 1. 路段语义表（单一真源） → G1

- [x] 1.1 新建 `front/app/features/home/scene/flowSemantics.ts`：导出 `FlowSegment` 类型与 `FLOWS` 表（11 行：`harbor` / `port-road` / `trunk-tag` / `furnace-feed` / `trunk-embedding` / `board-cable` / `report-cable` / `paper` / `reflux` / `reader-path` / `search-branch`），每行含 `from` / `to` / `carrier` / `entity` / `driver` / `loadFrom`，起止站、载体与实体以 spec delta「十站城市地图与拓扑」路段表为唯一真源，图 2 只作示意；驱动与密度来源按本表 §0.5 —— 验证：新增 `flowSemantics.test.ts`，断言实体集合恰好 8 类、11 行起止站与 `stations.ts` 坐标表一致、`furnace-feed` 与 `trunk-tag` 同 driver、`search-branch` 的 entity 是 `['tag','embedding']`。
- [x] 1.2 让 `movers.ts` 的 `ROUTE_TARGET`（`:61-72`）与 `city.ts` 的 `FLOWS`（`:24-30`）改为引用 / 对齐 `flowSemantics.ts`，删除重复硬编码；几何坐标仍留在 `city.ts` —— 验证：`rg -n "ROUTE_TARGET|FLOWS" front/app/features/home/scene` 只剩引用处，无第二份起止站表；`pnpm exec nuxi typecheck` 通过。

## 2. 几何真 bug（独立、可先做） → G3

- [x] 2.5 **V1 纵街不再压 R1 港前路**（P7 ②）：`city.ts` 的 V1 纵街 `road(k, 'road', -18, -14, -32, 11.4, 1)` 的 z 上端从 `11.4` 收到 R1 港前路南缘 `z=9.4`，形成干净 T 形接驳；MUST NOT 伸进 R1 路面内部、MUST NOT 改其它道路 —— 验证：近景截 ② 抓取码头西侧路口，无覆盖、无共面闪烁、路缘连续。

- [x] 2.1 修坡带插值端点写反：`terrain.ts:21` 的 `smooth((-26 - z) / 6)` 端点对调，使 z=-32 接 `TOWN_Y=6.0`、z=-26 接 `DECK_Y=4.0` —— 验证：`terrain.test.ts` 新增断言 `height(x,-32)≈6.0`、`height(x,-26)≈4.0`、区间内单调；既有 terrain 测试全绿。
- [x] 2.2 修回流道转角：`city.ts:207-210` 四段对齐（`road(-64,-60,-55,6,2)` 的 z1 从 6 改 6.4 对上第四段）、统一宽度、`road()` 的 `grow()` 不再对端头外扩（`terrain.ts:378-391`）；同层相交按 `stripIndex` 递推避免共面闪烁 —— 验证：`r=44` 聚焦西侧回流道转角截图，无缺口、无宽度突变、无错台、路肩不插进对向车道；`terrain.test.ts` 全绿。
- [x] 2.3 索道补中段支撑 + 吊厢贴索：`ropeway()`（`city.ts:122-135`）中段补 1–2 个格构塔（复用 `:126-131` 塔腿），`animate.ts:52` 吊厢下垂 `0.9` 收进索道几何（索跟着垂或吊厢不再单独下垂），两端吊杆顶贴索 —— 验证：`r=44` 聚焦两条索道截图，中段有塔、吊厢吊杆顶贴索不悬空。
- [x] 2.4 索道站房挪出车行道 + ⑤ 端补栈桥：`city.ts:28` 的 `a=[70,-10.8]` 挪出版块街（`road(14,108,-14,-10)`），`b=[84.9,-14.6]` 挪离路缘；⑤ 端补 `dock` + `gangway`（范本 `city.ts:296-308`）—— 验证：`r=44` 聚焦 ⑤ 端截图，站房底座不在沥青上、路缘线不从脚下穿过、栈桥接进 ⑤ 站体。

## 3. 八类实体造型与语义色 → G1

- [x] 3.1 `palette.ts` 新增 8 个语义色角色（青 / 米白 / 琥珀 / 紫 / 青绿 / 玫红 / 深暖褐 / 候选源色（D2））+ 唯一的过期标记色（冷灰蓝 `#6f86ad`）；**只新增不改既有色值** （实现已落为 `{ c, kind: 'flow' }`，色值未改，见 §0.9）—— 验证：`rg -n "semantic|feed|article|embedding" front/app/features/home/scene/palette.ts` 命中新角色；`pnpm exec nuxi typecheck` 通过。
- [x] 3.2 `movers.ts` 新增造型工厂，按 `flowSemantics.ts` 的 `entity` 产出原型定稿的低模造型（feed 八角牌+两道弧+一点 / article 折角纸页 / tag 带孔小牌 / embedding 四节点晶格 / clue 三层错位卡片 / report 卷筒+报面 / reader 小人 / candidate-feed 见 D2）；替换 `:269` / `:280` / `:319` 的索引轮转颜色 —— 验证：`movers.test.ts` 断言同一路段所有 mover 的语义色相同且等于该段 entity 的色；全仓 `rg -n "\(fi \+ i\) % 3|i % 3\]" front/app/features/home/scene/movers.ts` 零命中。
- [x] 3.3 管道实体改「嵌在管外侧滑行」：鞍环半径 0.56 贴管径 0.5（替换现状 0.68 松箍），实体坐在环上；索道吊厢改四面开窗露出实体 —— 验证：`r=44` 聚焦 ③→④ 管道与 ⑤→⑦ 索道截图，实体贴管、吊厢内实体可见。（**落地说明**：鞍环滑行一段已由 §3.8 P7 ④ 取代——实体改在管腔内沿轴线输送；本条有效部分为「索道吊厢四面开窗露出实体」。）
- [x] 3.4 ⑤→⑥ 只读支线新增「标签 + 向量一组」mover（复用两种已有造型，成组表现按 D2，不造第九类）；取 `city.ts:311-316` 支线路径；真机是窄路——实体间距按路面实测定，必要时略拓宽 —— 验证：`r=44` 聚焦 ⑤→⑥ 截图，一个 tag 与一个 embedding 并排同行、不越出路肩；`movers.test.ts` 断言该段 entity 为 `['tag','embedding']`、速率恒 1.0。
- [x] 3.5 造型走现有合批路径（`k.dyn*` / `instanceBatches.ts`），feed 造型弧细分降到三角形 ≤ 150 —— 验证：`renderer.info` 读数记入 `review.md`，draw call ≤ 600、三角形 ≤ 120k。

### 3bis. 载体与路面语言（P7，2026-12-08 用户拍板） → G1 G3

- [x] 3.7 **回流道配敞篷小车**（P7 ①）：`movers.ts` 给 ⑨→① 回流道造一辆敞篷小车（复用 `makeTruck` 车体做敞篷变体，不新增第 9 类实体——车是载体），候选源坐在车里、沿既有回流道轨迹行进；启动点仍是 ⑩ ⑨路口 —— 验证：`movers.test.ts` 断言该段有车且实体是车斗里的子物体；近景截图看得到「车 + 车斗里的候选源」，MUST NOT 裸实体在路面上跑。
- [x] 3.8 **管道改单根哑光半透明主管**（P7 ④）：`city.ts` 的 `pipe()` 主管改用新的透明 role（`palette.ts` 新增 `pipeGlass`），**取消并排两根细管与不透明法兰环**，④ 顶置投料自环同步改；`geometry.ts` 的 `matOf` 对该 role 设 `transparent` / `depthWrite=false` / opacity ≈ 0.26（描图纸质感、无高光、无自发光）；实体从「管外侧 0.56 滑行」改为**管腔内沿轴线输送**，鞍环取消 —— 验证：近景截 ③→④ / ④→⑤ 与 ④ 自环，实体透过管壁可辨、管内视线不被法兰切割；draw call 增量与三角形增量记入 `review.md`（守红线 14）；**MUST NOT 新增灯或光晕**（P5）。
- [x] 3.9 **步道独立路面语言**（P7 ③）：`palette.ts` 新增步道专属色角色（不再借 `shoulder` 色），`terrain.ts` 的 `path()` 用它；⑤→⑥ 支线与读者小径统一 —— 验证：近景截 ⑤→⑥ 与 ⑩→⑨，路面读作「有意的步行支线」而不是图层错配；场景色只在 `palette.ts`，不登记 `theming.md`。
- [x] 3.10 **远景最小可见尺寸**（§0.11）：`r > 200` 时流动体按屏幕空间放大，保证远景不小于约 6 px（否则 2–4 px 色点无法两两可分）；`movers.ts` 实现，近景行为 MUST NOT 变 —— 验证：远景 `r=330` 截图八类语义色两两可分；单测断言近景缩放系数为 1。
- [x] 3.11 **近景造型可辨 + 步道投影可见**：① `clue`（三层错位卡片）与 `report`（横卧卷筒 + 束带）在近景 `r ≤ 50` 能读出造型（必要时放大实体、加大索道吊厢窗洞）；② ⑤→⑥ 共用浅色投影 MUST 真看得见（不透明度加深、加宽、抬离路面顶面，MUST NOT 被小径顶面吃掉）—— 验证：`movers.test.ts` 断言投影不透明度与抬升量；近景截图能分辨投影椭圆。
- [x] 3.12 **`hazard` 端盘不撞语义色**：④→⑤ 按语义表只运向量，但管廊端头的 `hazard` 圆盘（`#d8a43c`）与 `semanticTag`（`#f2b34a`）撞色，画面上会被读成「标签 + 向量」—— 改形或改色，使该段只读得出向量 —— 验证：近景截 ④→⑤ 端头，无琥珀色块与向量并列。

## 4. 路段三态门控 → G2

- [x] 4.1 `movers.ts` 使用 `setDensity` / `setSpeed` / `setSegmentTone(segment, 'normal' | 'desaturated')` / `setSegmentMark(segment, 'stale' | null)`；只有 `halted` 段级去饱和，只有 `stale` 显示静态色带；**MUST NOT 新增灯通道**（P5）；材质与顶点色只在**状态翻转**时写 —— 验证：`movers.test.ts` 断言同一状态重复应用时材质写计数为 0。
- [x] 4.2 按 `design.md` 伪代码 §1 实现 `flowStateOf(snapshot + halted 表 + stageCut)` 的三态优先级（站点停机 → 确认阶段卡住 → 驱动过期 → 在流）。验证（`movers.test.ts` / `useHomeScene.test.ts`）：① 不叠加站点停机，按 D3 清单逐一断言 cut=1 / 2 / 3 / 4 的全部 11 段；每档均保留 ⑨→①、⑩→⑨、⑤→⑥，cut=2 保留 ②→③，清 ③→④、④ 自环、④→⑤、⑤→⑦、⑦→⑧、⑧→⑩；② 不叠加 `stageCut`，`analysisPaused=true` 只清含 ③④ 的 ②→③、③→④、④ 自环、④→⑤（①→②、⑤→⑦、⑧→⑩、⑨→① 等不受影响）；③ 仅 ⑨ 不可达时 ⑨→① 与 ⑩→⑨ 归零；④ `pending=0` 且未命中确认态仍保留 ≥1 个 mover。
- [x] 4.3 回归：用带 `hasSchedulers` 和 `hasHealthRoutes` 的有效轮询，经 `HomeMap.vue` 的既有确认链路生成 `stageCut=2`，不手工注入 cut —— 验证（`HomeMap.test.ts` 经场景入口核对）：打标引擎不可达（`capabilityState(..., 'topic_tagging') === 'unreachable'`）、`analysisPaused=false`、`aiHealthy=true`，且无更早阶段卡住时，`trunk-tag`、④ 自环及下游 mover 均 `visible=false`，②→③ 进料保留；`halted[3] === false`，③ 机构不冻、窗灯不灭。
- [x] 4.4 读取失败按 D5 保持密度与速度，只显示静态过期色带 —— 验证：`useHomeScene.test.ts` 断言失败前后的 mover 数与 `cyclesPerSecond` 一致、`segmentMark='stale'` 且标记不流动；无 driver 的段不进过期态，两条确认门控均优先于过期。

## 5. 速率绑定（pulse 扩展） → G2

- [x] 5.1 `movers.ts` 的 `setSpeed` 从「只覆盖三条管道」（`:410-415`）扩为按 `cyclesPerSecond` 调速任意路段；货车、船新增 `cyclesPerSecond` 字段与调速通道 —— 验证：`movers.test.ts` 断言切档瞬间相位跳变 = 0.0000（只改周期不跳相位）。
- [x] 5.2 `useHomeScene.ts` 按 `flowSemantics.ts` 的 `driver` 接 pulse（全量映射见 §0.5）—— 验证：`useHomeScene.test.ts` 分别断言入库、打标、向量倍率只落到各自路段，三路互不影响；pulse 为 `null` 时保留上次倍率。
- [x] 5.3 `applyThroughput` 的密度改为按 `loadFrom` 取（货车密度沿打标排队量级），与速率解耦 —— 验证：`movers.test.ts` 断言 `tagQueue.pending` 从 0→300 时 `port-road` 密度上升而 `trunk-embedding` 密度不变。

## 6. Review → G1 G2 G3

- [x] 6.1 派 `code-review` 子线程聚焦 review（审 delta spec 兑现 + diff，重点：停机判据有没有被偷偷改、`stageCut` 是否保留进料并清下游与阶段内部段、站点停机是否只清相关段、索引轮转颜色有没有残留、几何改动有没有牵动 `terrain.test.ts` 以外的快照），意见按 High / Medium / Low 处置后 `review.md` 建账 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/rework-home-scene-flow-semantics` 退出码 0；High 全部为已修复 / 已采纳 / 已驳回。

## 7. 测试 → G1 G2 G3

- [x] 7.1 白盒用例用完即弃，永久业务测试只留 API 主线与真实 bug 回归（守 `standard/shared/test-design.md`）：保留 1.1 语义表契约、2.1 坡带回归、4.2 的 ③→④ 漏剪与 4.3 的阶段门控回归、5.1 相位不跳 —— 验证：`cd front && pnpm test:unit flowSemantics terrain movers useHomeScene HomeMap --maxWorkers=2` 全绿；测试文件清单与保留理由记入 `review.md`。
- [x] 7.2 `pnpm exec nuxi typecheck`、`pnpm lint` 全绿；新增测试文件命名与位置符合 `standard/frontend/testing.md` —— 验证：命令与结果入 `review.md`。

## 8. UI 验收 → G1 G2 G3

<!-- ui-verification: required -->

- [x] 8.1 派 `impl-light` 截图取证（`r=44` 近景 × `r=165` 中景 × `r=330` 远景）：八类实体近景可辨（同款源与候选源靠色相区分）、远景语义色两两可分；③→④ / ④→⑤ 管道与 ⑤→⑦ 索道实体呈现；⑤→⑥ 成组实体；坡带无 Z 折、回流道转角连续、索道有塔吊厢贴索、⑤ 端站房不压路 —— 验证：截图入 `ui-verification/evidence.md`，逐条对照 `ui-design.md` Acceptance 清单打勾。速率只做 §4–5 单测；原型叠影不进产品。
- [x] 8.2 派 `ui-review` 子线程审三态：在流作对照；确认停机或确认阶段卡住时，受影响路段停料 + 段级去饱和（无灯灭），只有实际停机的站体变灰并熄窗灯，单走阶段门控时站体照转；断网时保留流动体并显示冷灰蓝静态贴地色带 —— 验证：`ui-verification/report.md` 记录三态截图与判读，停料同时覆盖站点停机与阶段卡住两个分支；断网前后节奏不变及其他速率断言只做 §4–5 单测。
- [x] 8.3 全站 grep 无「实时」「当前有 N 辆」类文案 —— 验证：`rg -n "实时|当前有.*辆" front/app/features/home` 零命中（既有文案除外，逐条确认）。

## 9. 文档 → G3

<!-- doc-impact: flow, standard -->

- [x] 9.1 更新 `docs/reference/flow/home-pipeline.md`：需求说明补「路段承载实体」；链路设计补路段语义表指针；不变量 10 / 11 / 12 的措辞补充（「确认阶段卡住不改变站体停机状态」「读取失败保留节奏」「站点停机按两端判；阶段裁剪清下游与阶段内部段」——**红线口径不变，只补措辞**）；代码入口补 `scene/flowSemantics.ts` —— 验证：对照 diff 逐条核对，不重复定义业务判据，不在 `theming.md` 登记场景色。
- [x] 9.2 归档时在 `docs/reference/flow/home-pipeline.md`「变更溯源」补本 change 一行 —— 验证：链接指向实际 `openspec/changes/archive/<日期>-rework-home-scene-flow-semantics/`；归档前不填虚构路径。

## 10. 验证 → G1 G2 G3

- [x] 10.1 根目录运行 `bash scripts/harness/change-scope.sh --base HEAD` 确定影响包；在 `front/` 串行跑 `cd front && pnpm lint && pnpm exec nuxi typecheck`、7.1 的受影响文件单测（不加 `--`），最后单独 `cd front && pnpm build` —— 验证：命令与结果入 `review.md`；不跑全量单测，不把构建和浏览器并行。
- [x] 10.2 逐项跑 `bash scripts/harness/check-tasks-tail.sh openspec/changes/rework-home-scene-flow-semantics`、`review-trace.sh`、`ui-verification-trace.sh`、`doc-impact.sh verify openspec/changes/rework-home-scene-flow-semantics`、`check-standards.sh --change rework-home-scene-flow-semantics` —— 验证：全部退出码 0（`doc-impact.sh verify` 接位置参数，不是 `--change`）。
- [x] 10.3 `renderer.info` 读数：draw call ≤ 600、三角形 ≤ 120k、**段级通道**（`setSegmentTone` / `setSegmentMark` / 顶点色缓冲）每帧材质 / 顶点色写 0（状态未翻转时）；昼夜 `applyHour` 在**时刻不变**时写 0（接入侧守卫），时刻变化时的写入不计、归光影 change —— 验证：数值与测量条件（机位 / 时刻 / 时钟是否暂停）入 `review.md`。
- [x] 10.4 完工汇报单列「部署后影响 + 需要的操作」：用户能看见流动体变成八类实体、停机时路段真的停料、打标引擎不可达且阶段确认后受影响路段停料、站体不因阶段裁剪而停机、道路与索道不再穿帮；无迁移、无配置、无手动操作 —— 验证：回报附实际命令与证据路径，未测或未达指标不得写「到了」。

### 目标对账

> 归档时逐条将「待判」改为「到了」或「没到」；「没到」注明原因与缺失证据。

- **G1**：到了（2026-12-09 终版 ui-review 复验 A-1/A-2/A-3/A-4/A-12 全 pass）—— 八类实体近景轮廓可辨（C1/C2/C6/C7/C8/C9/C15 截图）、远景按可见色块昼夜可分（隐藏徽章口径非停靠相位全达标，Q-far 拼图 + `measure-score.py` 复跑与测量表逐行一致）；11 段路段语义单一真源（`flowSemantics.ts`），⑤→⑥ 标签+向量成组、④ 自环沿用 tag。已知限制（用户拍板接受）：④/⑤ 徽章遮挡读者与支线出发位，以隐藏徽章层截图为证；低积压白天 p1/p5 为草地抗锯齿的量法边界（R-20）。
- **G2**：到了（终版复验 A-5/A-6 pass，D1–D4 同机位四态 + M1–M4 动效联系表 + 门控 / 速率单测）—— 在流 / 停料 / 过期三态符合 delta；站点级停机（冻站灭灯、②→③ 也停）与仅阶段卡住（站体照转、保留进料段 ②→③）走独立通道；读取失败保留上次节奏、只加静态 `#6f86ad` 色带（守红线 11）；货车速率跟打标 pulse、只改周期不跳相位。已知限制：段级去饱和在近白半透明玻璃管上几乎不可见，管廊主要读出「空」（R-21，待用户拍板）。
- **G3**：到了（终版复验 A-8/A-10/A-11 pass + terrain 等回归 + `renderer.info` 实测）—— 坡带端点修复无 Z 折土堤、回流道转角连续且墨线不伸进邻路（C11 十倍放大）、两条索道补中塔且吊厢贴索、⑤ 端站房移出车道并补栈桥、管道改单根哑光半透明主管且实体在管腔内输送；预算终版实测远景 451 calls / 64,550 tris、逐相位峰值 466 / 65,462（≤ 600 / 120k），段级通道状态未翻转时零材质 / 顶点色写有单测。

| 目标 | 覆盖任务 | 复核方式 |
| --- | --- | --- |
| G1 | 1.1–1.2、3.1–3.5、6.1、7.1–7.2、8.1、8.3、10.1–10.4 | 近景 / 远景截图；语义表契约测试 |
| G2 | 4.1–4.4、5.1–5.3、6.1、7.1、8.2、10.1–10.4 | 三态截图；门控与速率单测 |
| G3 | 2.1–2.4、3.5、6.1、7.2、8.1、9.1–9.2、10.1–10.4 | 几何近景截图；terrain 回归；renderer.info |
