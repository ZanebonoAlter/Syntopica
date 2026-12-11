<!-- 业务结构见 `design-diagram.md`；动机见 `proposal.md`；视觉与交互契约见 `ui-design.md`。 -->

## Context

首页 3D 场景的流动体是纯装饰：形状统一、颜色按索引轮转、无语义；`movers.ts` 文件头自述「数量只是风格化示意，不按真实队列换算」。同时存在三处真 bug（坡带端点写反、回流道硬拼、确认停机 / 确认阶段卡住时 ③→④ 仍送料）与两处设计缺口（无实体语义、索道悬空）。

本 change 只动**流动体的语义与门控**和**道路 / 索道几何**，不动全场光照与材质体系（归 `rework-home-scene-cinematic-lighting`），不动任何业务判据（`isPipelineHalted()` / 阶段状态 / 日报日程）。

## Goals / Non-Goals

**Goals**

- G1 八类实体各有对应造型与语义色，按路段绑定。
- G2 画面如实反映链的状态：确认停机或确认阶段卡住 → 相关路段停料；站体是否停机独立表达；读取失败 → 保留节奏 + 标过期。
- G3 近看不再穿帮：道路不折叠不硬拼、索道有支撑、物件贴住载体、站房不压车行道。

**Non-Goals**

- N1 不引入 `throughput_per_min`（红线 11）。
- N2 不改停机判定（红线 3 / 10）。
- N3 读取失败不清路段、不补 0（红线 11）。
- N4 不新开后端端点 / 定时拉取（红线 8）。
- N5 不做「到站被消费」的入站反馈。
- N6 不改场景配色归属。

## Decisions

### D1. 路段语义表成为单一真源

- **结论**：新增一张显式的路段表，每行 = `{ segment, from, to, carrier, entity, driver }`（起站 / 终站 / 载体 / 承载实体 / 驱动数据），替代散落在 `movers.ts`（`ROUTE_TARGET`）与 `city.ts`（`FLOWS`）的硬编码；造型工厂与门控都读这张表。
- **落点**：新增 `front/app/features/home/scene/flowSemantics.ts`；`movers.ts:61`（`ROUTE_TARGET`）、`city.ts:24`（`FLOWS`）改为引用或对齐它。
- **取舍**：不把道路几何也搬进这张表——几何仍归 `city.ts`，表只管「这段运什么、谁驱动」。11 段的起止站、载体与承载实体以 spec delta「十站城市地图与拓扑」的路段表为唯一真源，驱动绑定见 D6；图 2 只作示意。

### D2. 八类实体：低模造型 + 语义色，零贴图

- **结论**：八类实体按类型取色，不按数组下标轮转。白天语义色平涂、无自发光；夜间才允许有限自发光，且设总量上限，具体强度与上限由原型实测后写入 `ui-design.md`。远景靠色相分大类，近景靠轮廓认个体；`candidate-feed` 沿用 `feed` 同款造型，用冷灰蓝色相区分「待定」，半透明与虚线墨线只作近景辅助。其余造型与色值以原型定稿为准（`ui-design.md` Prototype 节）：`report` 用玫红 `#ee6f9c`，`embedding` 连杆与底座同语义色。
- **载体呈现（2026-12-08 用户拍板 P7 修订）**：管道改**单根哑光半透明主管**（描图纸质感：半透明平涂、无高光、无自发光），实体在**管腔内**透过管壁可辨，不再贴在管外侧滑行；并排细管与不透明法兰环取消（它们切割管内视线）。⑨→① 回流道补**敞篷小车**，候选源坐在车里（复用货车车体的敞篷变体，不新增第 9 类实体——车是载体不是实体）。⑤→⑥ 支线与读者小径用**独立路面语言**（专属色板角色 + 边线），不再借路肩色。
- **远景可分（2026-12-08 追加，12-09 定稿）**：`r > 200` 时流动体按屏幕空间**最小可见尺寸**放大，否则 2–4 px 的色点无法两两可分；达标口径按**像素上的可见色块**——非管内载体面积 ≥ 30 px² 且短边 ≥ 4，管内载体 ≥ 2×3（只转向相机、不放大不改管径）；一个运送周期取 8 个相位，除载体停靠在站内的相位外，每相位至少一个载体达标（量法见 `ui-design.md`）。实现要点：每条索道两节吊厢**半周期互补**（任一时刻恰有一厢载货在途，回程空厢不变）；⑤→⑥ 支线两件同样接入远景倍率；读者两人前后错开不重合；货船源牌按远景像素目标定大小。色相相撞时先靠放大解决，仍分不开再调色。
- **低积压保持两辆货车（2026-12-09 用户拍板）**：②→③ 货车数量下限为 2，一去一回、相位互补，任何时刻恰有一辆载货车在途；密度映射口径不变（不引入新业务信号），多辆时照旧去程载货、回程空车。曾试过「单车不画空返」与「单车到站即刻再出发」，后者实测折返是开阔路面上肉眼可见的瞬移，被用户否掉。
- **徽章遮挡为已知限制（2026-12-08 / 12-09 用户拍板）**：默认远景机位下 ④ 站徽章盖住 ⑩→⑨ 读者、⑤ 站徽章盖住支线刚出发的标签 / 向量；徽章层（`homeStationPlacement.ts`）不在本 change 范围，远景验收以隐藏徽章层的截图为证并在报告注明。
- **⑤→⑥ 成组线索**：一个标签与一个向量并排同行、同相位同步起伏，共用一小片浅色投影；MUST NOT 加底板、绑带或连接件，不另造第九类。
- **落点**：`front/app/features/home/scene/palette.ts`（新增语义色角色）、`front/app/features/home/scene/movers.ts`（造型工厂，替换 `:269` / `:280` / `:319` 的索引轮转）。
- **取舍**：不加贴图、图标牌或悬浮 HTML 标签。

### D3. 停机按两端站点；阶段卡住清下游与阶段内部段

- **确认停机**：发送站或接收站任一在 `useHomeScene.ts` 既有站点级 `halted` 表里为 true，该段即停料。MUST 复用该表和既有采样门控，MUST NOT 另立判据或把全局分析停机标志直接套给每条段。③④ 仍由 `isPipelineHalted()` 驱动（仅在 `sample.hasAnalysisState` 时更新）；⑨ 仍由 `feedDiscovery` 不可达驱动（仅在 `sample.hasHealthRoutes` 时更新），因此 ⑨→①、⑩→⑨ 同时停料。
- **确认阶段卡住**：仅当 `stageCut !== null` 且「接收站阶段 > cut」或「发送站与接收站同属 cut」时，该段因阶段被清。保留已有下游裁剪，补上阶段内部段；跨阶段进料段不因接收站恰好在 cut 被清，例如 cut=2 保留 ②→③。此处不改 `stageCut` 的确认条件，也不冻结站内机构。
- **结果**：任一门控命中即令该段 mover 归零（`visible=false`）+ 段级去饱和；未命中保留密度下限，不因 `pending=0` 清段。
- **不新增灯、不灭灯**（2026-12-08 拍板 P5）：主 spec 同一条 requirement 明写「MUST NOT 新增灯（零光照设定）、MUST NOT 新增光晕贴片」与「阶段通断 MUST NOT 冻机构、MUST NOT 灭灯」（`openspec/specs/home-pipeline-map/spec.md:957` / `:959`），所以**不引入载体灯**——停料表现就是「mover 归零 + 段级去饱和」。真机管道 `pipe()` / 索道 `ropeway()` 本来无灯，沿街路灯 `terrain.lamp()` 也不参与段级表达。
- **落点**：`HomeMap.vue:77–84`（既有 `stageCut`）、`useHomeScene.ts:109–140`（既有 `halted`）、`movers.ts:337`（现为 `pool.stage > stageCut`，扩为下表判据）。

#### stageCut 逐档清单

阶段按 `STAGE_STATIONS`：1={①②}、2={③④}、3={⑤⑦}、4={⑧⑩}；⑥⑨ 无所属阶段。下表仅计算 `stageCut`，不叠加站点级停机。

| cut | ①→② | ②→③ | ③→④ | ④ 自环 | ④→⑤ | ⑤→⑥ | ⑤→⑦ | ⑦→⑧ | ⑧→⑩ | ⑩→⑨ | ⑨→① |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 清 | 清 | 清 | 清 | 清 | 保留 | 清 | 清 | 清 | 保留 | 保留 |
| 2 | 保留 | 保留 | 清 | 清 | 清 | 保留 | 清 | 清 | 清 | 保留 | 保留 |
| 3 | 保留 | 保留 | 保留 | 保留 | 保留 | 保留 | 清 | 清 | 清 | 保留 | 保留 |
| 4 | 保留 | 保留 | 保留 | 保留 | 保留 | 保留 | 保留 | 保留 | 清 | 保留 | 保留 |

### D4. 诊断级卡住不另立路段态

- **依据**：`front/app/features/home/composables/deriveHomeMap.ts:446–451` 的 `stageAlerts` 用 `stationAlerts` 聚合阶段级别。该文件 `:213–223` 的 `engineAlert` 将打标、向量、发现引擎未配置或不可达记为站点 `level: 'halted'`，与主 spec `openspec/specs/home-pipeline-map/spec.md:159–169` 的「卡住」口径一致。⑨ 是链外站，不进入阶段聚合。
- **现有确认路径**：`front/app/features/home/components/HomeMap.vue:77–84` 要求轮询样本带调度器段；对 stage2 再验 `sample.hasHealthRoutes || (sample.hasAnalysisState && analysisPaused)`。正常轮询中打标或向量引擎不可达时路由表存在，若无更早确认卡住的阶段，就会得到 `stageCut=2`。因此 ③→④、④ 自环以及下游按 D3 停料，②→③ 进料保留。场景路段不直接读取 `stationAlerts`，只消费既有站点级停机表与 `stageCut`。
- **画面**：阶段裁剪是「路段空 + 段级去饱和」；没有独立站体停机信号时，机构照转、窗灯照常，不加新几何、不新增灯、不灭灯。站体停机通道仍只吃 ③④ 的 `isPipelineHalted()` 与 ⑨ 的 `feed_discovery` 不可达（红线 3 / 10），阶段裁剪不会写入站点停机表。
- **段级通道**：`setDensity`、`setSpeed`、`setSegmentTone(segment, 'normal' | 'desaturated')`（仅 `halted` 去饱和）、`setSegmentMark(segment, 'stale' | null)`。**没有灯通道**（P5）；唯一段级标记见 D5。

### D5. 读取失败 = 保留节奏 + 标过期

- **结论**：该段驱动读数失败时，路段密度与速度**保持上一次**（不归零、不补 0）。唯一段级标记是静态贴地色带，冷灰蓝 `#6f86ad`，不流动。键与队列轮询失败的映射见下方伪代码；无 driver 的段不判过期。
- **落点**：`front/app/features/home/composables/useHomeMapData.ts:186`（`stale`，只读）、`front/app/features/home/scene/movers.ts:97`（`applyThroughput` 现有 early-return 行为保留）。
- **取舍**：守红线 11；场景内的「过期」表现 MUST NOT 出现字段名 / 接口名（红线 4）。

### D6. pulse 扩展到路段速率，路面车辆也接速率

- **结论**：现有 `createPulse()`（两次有效样本算增量、0.4–2 倍、EMA α=0.5、|Δ|<0.05 不改、首次单样本不猜速度）从「只驱动站内机构」扩展到路段。**密度与速率分开绑**：密度沿既有口径（队列量级归一），速率吃 pulse 增量率。映射：`harbor` ← 入库 pulse；`port-road`（货车）密度沿打标排队量级（用户 2026-12-08 确认）、速率吃**打标 pulse**（用户 2026-12-08 要求「像这种动画可以考虑加个速率表达」）；`trunk-tag` ← 打标 pulse；`trunk-embedding` ← 向量 pulse；`board-cable` / `report-cable` / `paper` / 回流 / 读者小径 / ⑤→⑥ 支线 ← 无业务信号，基础速率保持 1.0。
- **落点**：`front/app/features/home/scene/pulse.ts:25`、`front/app/features/home/scene/useHomeScene.ts:151`、`movers.ts:101`（`setSpeed`）——货车需新增按 `cyclesPerSecond` 调速的通道（现状 `setSpeed` 只覆盖三条管道，见 `movers.ts:410-415`）。
- **取舍**：守红线 11（调速只改周期、不跳相位）；**不引入 `throughput_per_min`**；无业务信号的路段不硬编一个假速率。

### D7. 几何修复只修错位与缺口，不改道路范式

- **结论**：① 坡带插值端点对调（`terrain.ts:21`）；② 回流道转角对齐 + 统一宽度 + 端头不再外扩插进邻路（`city.ts:207-210` + `terrain.ts:378` 的 `grow`）；③ 索道中段补格构塔、吊厢下垂收进索道几何（索跟着垂，或吊厢不再单独下垂）（`city.ts:122` / `animate.ts:52`）；④ 索道站房挪出车行道、⑤ 端补栈桥（`city.ts:28` / `city.ts:296`）；⑤ 料环半径贴合管径（`movers.ts:269`，管 0.5 / 环 0.68）。
- **落点**：见上各 file:line。
- **取舍**：**不重写道路生成范式**（仍是「矩形 × 三层 slab」），只修错位、缺口、共面；避免范围膨胀成道路系统重写。

### D8. 生命周期不动

- **结论**：movers 仍是一次性建好、只改 `position` / `visible` / `scale`；到达仍是参数回绕。不引入 spawn / destroy / 对象池收缩。
- **落点**：`front/app/features/home/scene/movers.ts:250`（`createDynamics`）。
- **取舍**：守 intent N5；代价是「到站被消费」仍无反馈——留给后续 change。

#### D8 补充：⑤→⑥ 只读支线与 ④ 自环

- **结论**：⑤ 标签库 → ⑥ 文章搜索的只读步行支线（`city.ts:311-316`，窄路 + 斑马线，现状无 mover）新增一种**成组**实体：一个 `tag` 与一个 `embedding` 并排同行（原型定稿的两种造型直接组合，不另造第九类），速率保持 1.0（无业务信号）。`④` 顶置投料自环（`furnace-feed`，`city.ts:27`）**不另定实体**——它是 ④ 内部的投料动作，沿用进入 ④ 的 `tag` 造型（投进去的正是待向量化的标签）；**速率与密度跟随 `trunk-tag`**（同一条打标链，不另立信号）。
- **落点**：`front/app/features/home/scene/movers.ts:250`（`createDynamics`，新增支线 mover 组）、`front/app/features/home/scene/city.ts:311`（支线几何，取路径用）。
- **取舍**：用户 2026-12-08 拍板「⑤→⑥ 传输标签和 embedding 一组的对象」；不做新造型（零额外语义负担），自环不新增第九类实体。
- **与上一轮 change 的 D5「不给无业务信号的站新增动件」的关系**：那是 2026-12-07 `rework-home-scene-flow-and-art` 的约束（当时 ⑤⑥⑦ 无业务信号）；本轮用户明确要求 ⑤→⑥ 有可见实体，属**用户新指令**，以用户指令为准，在此留痕。

### D9. 预算护栏

- **结论**：新造型 MUST 走现有合批路径（`instanceBatches.ts` / `k.dyn*`），每帧只改实例矩阵 / `position` / `visible` / `scale`；材质与顶点色**只在状态翻转时写**。
- **落点**：`front/app/features/home/scene/instanceBatches.ts:70`、`movers.ts:372`。
- **取舍**：守红线 14（draw call ≤ 600、三角形 ≤ 120k、每帧材质 / 顶点色写 0）；新造型的三角形与 draw call 增量记入 review。

### D10. 不宣称实时

- **结论**：沿用 spec「车流吞吐映射」的纪律——MUST NOT 宣称流动体是实时业务数据、MUST NOT 按真实队列换算数量、界面文案 MUST NOT 出现「实时」「当前有 N 辆」。语义化只解决「运的是什么」，不改变「数量是风格化示意」。
- **落点**：`openspec/specs/home-pipeline-map/spec.md`（delta）、`ui-design.md` 文案纪律。
- **取舍**：守既有 requirement，避免语义化被读成「实时数据」。

## 核心逻辑（伪代码）

```ts
// ── 关键数据结构：路段语义表（单一真源）──
type Entity = 'feed' | 'article' | 'tag' | 'embedding' | 'clue' | 'report' | 'reader' | 'candidate-feed'
type Carrier = 'sea' | 'road' | 'pipe' | 'rope' | 'path'

interface FlowSegment {
  id: 'harbor' | 'port-road' | 'trunk-tag' | 'furnace-feed' | 'trunk-embedding'
   | 'board-cable' | 'report-cable' | 'paper' | 'reflux' | 'reader-path' | 'search-branch'
  from: StationId; to: StationId
  carrier: Carrier
  entity: Entity | readonly ['tag', 'embedding'] // 运的是什么（造型 + 语义色由它决定）
  driver: 'ingest' | 'tag' | 'embedding' | null   // 哪份 pulse 驱动速率；null = 无业务信号
  loadFrom?: 'tag' | 'embedding' | 'ingest'        // 密度来源（可与 driver 不同：货车密度沿打标排队、速率吃打标 pulse）
}

const FLOWS: FlowSegment[] = [ /* 起止站、载体、实体见 spec delta 路段表；driver 和 loadFrom 见 D6、D8 */ ]

// ── 1. 路段态：三态，首个命中即返回 ──
type FlowState =
  | 'normal'      // 在流：按驱动数据给密度与速度
  | 'halted'      // 确认停机 / 确认阶段卡住：归零 + 段级去饱和
  | 'stale'       // 读取失败：保持上次密度与速度 + 标过期

// HomeMapDataKey 中入库键是 ingestStats；没有 tagQueue / embeddingQueue 键。
// 两条队列直接来自既有 poll，读取失败走快照的 pollFailed，不编造 stale 键。
const driverStale = (driver: FlowSegment['driver'], s: HomeMapSnapshot): boolean =>
  driver === 'ingest' ? s.stale['ingestStats'] === true
: driver === 'tag' || driver === 'embedding' ? s.pollFailed === true
: false

function flowStateOf(
  seg: FlowSegment, s: HomeMapSnapshot,
  halted: Readonly<Partial<Record<StationId, boolean>>>, stageCut: number | null,
): FlowState {
  if (halted[seg.from] || halted[seg.to]) return 'halted'

  const fromStage = stageOf(seg.from), toStage = stageOf(seg.to)
  // stageOf 反查 STAGE_STATIONS 的站点列表，⑥⑨ 返回 undefined。
  if (stageCut !== null && (
    (toStage !== undefined && toStage > stageCut) ||
    (fromStage === stageCut && toStage === stageCut)
  )) return 'halted'

  if (driverStale(seg.driver, s)) return 'stale'
  return 'normal'
}

// ── 2. 密度与速率（分开绑：密度 = 队列量级，速率 = pulse 增量率）──
function applyFlow(seg: FlowSegment, state: FlowState, load: number | null, pulseRate: number | null): void {
  // 色调与标记只在状态翻转时写；不逐帧写材质或顶点色；没有灯通道（P5）。
  if (movers.flowStateChanged(seg.id, state)) {
    movers.setSegmentTone(seg.id, state === 'halted' ? 'desaturated' : 'normal')
    movers.setSegmentMark(seg.id, state === 'stale' ? 'stale' : null)
  }
  if (state === 'halted') { movers.setDensity(seg.id, 0); return }
  if (state === 'stale') return  // 不改已有密度、周期

  // 有效读数为 0 才走 0.4；缺采样保留上次，不把缺失当 0。
  if (load !== null) movers.rememberDensity(seg.id, 0.4 + 0.6 * clamp01(load))
  movers.setDensity(seg.id, movers.lastDensity(seg.id))  // 初始按风格化密度；只翻 visible，不删对象
  if (pulseRate !== null) movers.rememberBaseSpeed(seg.id, pulseRate)
  movers.setSpeed(seg.id, movers.lastBaseSpeed(seg.id))  // 初始 1.0；只改周期，不跳相位
}

// ── 3. 驱动数据（复用既有读取，不新开端点）──
// loadOf 仅使用可信采样：tagQueue.pending / 300、embeddingQueue.pending / 300、
// ingestStats.total / 500。缺失、不可信或无 loadFrom 时返回 null。

const pulseOf = (seg: FlowSegment): number | null =>
  seg.driver === 'tag' ? pulseTag.rate : seg.driver === 'embedding' ? pulseEmbed.rate
: seg.driver === 'ingest' ? pulseIngest.rate : null   // null = 保持上一次，不猜速度

// ── 失败与边界分支 ──
// - poll 未对账不生成新停机判定；失败保留已有站点停机表与阶段确认，不从失败快照推导新确认态。
// - 队列段缺失（embedding 段 null / ready=false）：保留已有密度与速率；不得解释成队列已清空（红线 5）。
// - completedToday 跨日清零 / 采样间隔过短 / 端点失败：pulse 返回 null → 保持上次速率（红线 11）
// - stale：保留上次密度与速度，只标过期；MUST NOT 归零
// - 状态翻转才写材质 / 顶点色（红线 14）；同一拍内多次 poll 不重复写
// - ⑤→⑥、⑩→⑨、⑨→① 永不因 stageCut 被清；站点停机门控仍独立生效。
```

## 可量化断言

| 断言 | 判据 |
| --- | --- |
| 确认停机只清相关路段 | 单测隔离 stageCut：暂停分析只清含 ③④ 的段；⑨ 不可达只清 ⑨→① 与 ⑩→⑨ |
| 阶段裁剪与清单一致 | 单测逐档断言 cut=1/2/3/4 × 11 段，包括 cut=2 的 ③→④、④ 自环归零与 ②→③ 保留 |
| 非确认态密度下限保留 | `pending=0` 且未停机 → 该段仍有 ≥1 个 mover（不猜队列已清空） |
| 读取失败时密度与速度不变 | 单测：断网前后 mover 数与周期一致；截图只验冷灰蓝带，静态属性用单测验证 |
| 打标引擎不可达只经阶段门控停料 | 单测：有效轮询产出 cut=2，`trunk-tag`、④ 自环及下游 `visible=false`；③ `halted=false`，机构不冻、窗灯不灭 |
| pulse 路段速率映射 | 仅单测：切档瞬间相位跳变 = 0.0000；倍率按 D6 映射；pulse 为 `null` 保持原速；入库、打标、向量各自独立 |
| 八类实体近景可辨 | `r ≤ 50` 下造型轮廓可辨；同款源与候选源靠色相区分（原型截图） |
| 八类实体远景可分 | `r = 330` 下八类语义色两两可分（原型截图） |
| 道路无 Z 折 / 无缺口 / 无错台 | ① 附近与西侧回流道近景截图 |
| 索道有中塔、吊厢贴索、站房不压路 | 两条索道近景截图 |
| draw call ≤ 600 / 三角形 ≤ 120k / 每帧材质写 0 | renderer.info 读数 + 写计数（红线 14） |
| 文案不宣称实时 | 全站 grep 无「实时」「当前有 N 辆」类声明 |

## Risks / Trade-offs

- **远景仍认不出造型**：低模轮廓在 `r=330` 会退化成色块——靠语义色兜底；原型必须同时验近景与远景。
- **语义色与既有 palette 冲突**：夜间可读性与「场景色留在场景内」的约定要一起守；新色角色只进 `scene/palette.ts`。
- **门控改动碰到既有「阶段通断只做弱表达」**：阶段裁剪保留下游并补齐阶段内部段，站点停机另按两端判；用 D3 的逐档清单防止误清进料或链外路段。
- **几何修复牵动地形测试**：坡带端点对调会改 `height()` 采样，`terrain.test.ts` 可能红；回流道宽度统一会改 `routes.ts` 折线经过的路面。
- **标记成本**：唯一的静态过期色带计入场景预算；若超预算先优化合批，不省掉过期信号。

## Migration Plan

- 无数据迁移、无后端改动、无配置变更。
- 规格：`openspec/specs/home-pipeline-map/spec.md` delta（车流吞吐映射 + 地面道具渲染 + 十站拓扑 + 停机画面通道）。
- 文档：`docs/reference/flow/home-pipeline.md` 不变量 10 / 11 / 12 措辞补充（红线口径不变）。
- 测试：`movers.test.ts` / `terrain.test.ts` / `useHomeScene.test.ts` / `deriveHomeMap.test.ts` 按影响包跑。

## Open Questions

过期标记的形态与色值已在 D5 定案，不属于待决项。

- 八类造型的具体形状与语义色取值（原型定）。
- 夜间自发光的具体强度与总量上限由原型实测后写入 `ui-design.md`。
- 回流段承载实体定为 `candidate-feed`（与 ① 出发时的 feed 同款形成闭环）；⑤→⑥ 支线承载「标签 + 向量一组」；④ 自环沿用 `tag` 造型（用户 2026-12-08 已拍板）。
