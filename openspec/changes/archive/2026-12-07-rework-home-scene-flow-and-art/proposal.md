<!-- complexity: complex -->
<!-- intent: pinned -->
<!-- ui-impact: major -->
<!-- ui-prototype-kind: exploratory(要拍板的是三维画面本身——哪个站的哪个部件会停、按什么节奏动、做厚后的静帧站不站得住，这些得看多机位截图和动效，不是能数短语的 DOM 卡片；本 change 新增的 DOM 文字仍按每卡 ≤5 短语自查) -->
<!-- diagrams: full(停 / 脉搏 / 日程三种效果各由哪个信号触发、落到哪个站的哪个部件，加上美术做厚与预算改写的先后，画出来才看得清对应关系；「堵」是备选，若 design 采纳要补一张排队状态图) -->
<!-- constraint-domains: home-pipeline -->

## Why

首页地图现在是一台「永动机」：十个站所有会动的部件（码头吊车、打标压头、向量炉烟囱、工坊传送带、阅览室翻报……）只受时钟控制，绑了业务数据的只有两条产线管道的料环（0 / 1 / 2 档）和港里 2 / 3 条船。打标停摆时打标车间照常压卡片，用户看不出业务在不在转，更看不出哪儿卡住。三维里也**没有**「让某一站停下来 / 暗下来」的**画面**通道（数据侧的停机判据 `isPipelineHalted()` 早已存在，缺的是把它画出来）：静态几何为了省 draw call 按材质并成全城色桶，颜色全由昼夜 tint 决定；告警只到 DOM 徽章。

周边建模也越来越粗糙：一次建城 923 个 box、零倒角，163 棵树里 79 棵是两个方块叠罗汉，农舍 8 座零变体，道路是抬高 0.06 的零厚度贴地面，没有路基和路肩——「方块」和「纸路」的观感都来自这里。归档 change 里「新美术必须并进全城色桶、不许按站拆 mesh、不许新增加法光晕、不每帧变材质、dpr 上限 2」这几条硬约束全部出自树莓派预算（445 draw call、「每帧开销已满」），而实际观看端是 Windows 4K。

探路事实已 pin 在 `docs/research/home-pipeline-flow-status/explore-findings.md`（场景绑定现状 / 美术现状两节）；本 change 补充的两条代码事实（信号可用性、预算与合批现状）已 pin 进本 change 的 `explore-findings.md`。

## What Changes

### A. 目标设备与预算改写：从「删禁令」改成「给新数字」

主目标定为 **Windows 桌面浏览器 · 4K · 默认机位流畅**；树莓派降为「能加载完成并可交互（点站 / 拖拽相机有响应），不承诺帧率」。是否保留一个「精简」开关给树莓派，design 阶段定。

树莓派时代的四条硬约束不再约束本 change，但**换成可量测的新预算**（初值，design 阶段确认）——只删禁令不给数字，review 与验收都没有判据：

| 预算项 | 新上限 | 现状 |
| --- | --- | --- |
| draw call / 帧 | ≤ 600 | 445（374 Mesh + 70 LineSegments） |
| 三角形 | ≤ 120k | 57.8k（静态 66 桶扛 92%，动态 235 个独立 mesh 只 4.6k） |
| 每帧材质 / 顶点写 | **0 次** | 停机通道只在**状态翻转**时写；脉搏只改周期参数 |
| 渲染像素 | ≤ 3840×2160 物理像素 | — |
| dpr 上限 | **保留 2**（`sceneRuntime.ts:139` 不改） | 4K 屏 100% / 150% 缩放下 dpr 是 1 / 1.5，上限 2 根本不是 4K 的卡点；删掉只会让 4K@200% 变成 7680×4320 渲染 |
| 4K 流畅判据 | 默认机位帧时间中位数 ≤ 16.7ms，且无持续 > 50ms 掉帧 | 实测方式（采样口径 / 工具）design 定 |

- **可以按站拆 mesh、可以在状态翻转时改材质 / 顶点色**，但拆桶必须先给动态件减肥：`InstancedMesh` 现状全仓 0 处，⑦ 泳道牌 36 + 带货 24、⑨ 翻牌 20、⑩ 报纸 10 是首选对象；draw call MUST NOT 因拆桶突破上限。
- **保留不动**的两条：暂停即全静帧（新增美术 MUST 经得起当作静图看）、3D 场景配色 MUST NOT 跟随产品主题（只跟场景时刻）。
- **光晕只减不增**：停机站关掉既有光晕（已 46 盏），MUST NOT 新增光晕贴片 / 全屏半透明层 / bloom。
- design MUST 回答两个合批问题：
  1. 全城 1 条墨线 `LineSegments` 在单站变暗时跟不跟着变、拆桶后怎么合；
  2. 单站变暗与昼夜 tint 的合成顺序（建议 `最终色 = 昼夜 tint × 站级系数`，站级系数只在状态翻转时写，`applyHour` 每帧只做乘法、不重写几何）——否则夜间停机站可能比白天在流站还亮。

### B. 流转词表：停 / 脉搏 / 日程（「堵」降级为 design 备选）

三种效果，按信息量排序——**停比动响**。编号约定：**阶段**写「阶段①文章 / ②打标 / ③版块 / ④日报」，**站**写「站①…⑩」，两者不再混用。

#### B.1 「停」只吃停机判据，不吃「阶段卡住」

- **停机**（机构冻住 + 窗灯灭 / 变暗 + 关光晕）：只吃**节点停机判据**——③④ 用 `isPipelineHalted()`（`analysis_paused || !ai_healthy`，poll 未对账时不断言停机）；⑨ 订阅咨询处用 `capabilityState(snapshot, 'feed_discovery') === 'unreachable'`（「没配路由」与「配了连不上」是否都算停机，design 阶段与 `rework-home-flow-status` 的口径对齐）。
- **MUST NOT** 用诊断归属驱动停机：源报错数、失败篇数、待重试数、归板率一律不冻机构、不灭灯（红线 3）。flow-status 的「卡住」是**通断**口径（今天没产出 / 产出已停），比停机宽得多——照它冻站等于把 flow-status 正在修的「把瑕疵当异常」搬进三维。
- **阶段通断只做弱表达**（段二，接 flow-status）：清空该站下游路段的 mover（`setDensity(0)` 现成），机构**不冻**、灯**不灭**。
- 场景**只消费**判据，不另立：MUST NOT 改 `isPipelineHalted()`、MUST NOT 改 `deriveHomeMap.ts` 的判定逻辑。

#### B.2 信号分层：现成 / 需放开归一 / 依赖 flow-status

| 效果 | 信号 | 现状 | 段 |
| --- | --- | --- | --- |
| 停机（站③④） | `isPipelineHalted()` | **现成**（`deriveHomeMap.ts:95`）；场景经 `HomeMap.vue` 的 `readSnapshot` 已能拿到整个快照 | 段一 |
| 停机（站⑨） | `capabilityState(snapshot,'feed_discovery')` | 现成（`deriveHomeMap.ts:74`） | 段一 |
| 脉搏（站② 门机） | `ingestStats.total` 两次采样增量 | 字段现成，但它是**独立端点** `/feeds/ingest-stats?hours=24`（不在 poll bundle 里）、是**近 24 小时滚动总数不是「今日」** | 段一 |
| 脉搏（站③ 压头） | `tagQueue.completedToday` 增量 | 现成；**服务器本地日界、每日清零** → 跨零点增量为负 | 段一 |
| 脉搏（站④ 烟 / 炉火） | 段一 `embeddingQueue.completedToday` 增量 → 段二换 `throughput_per_min` | 增量现成；`throughput_per_min` 后端已有（`embedding_queue_status.go:48`，60s 窗口已完成标签数）但 `usePollBundle.ts:180-186` **直接丢弃** → 放开归一即可，**不新开端点**；稳态优先用它（不受 5s / 30s 轮询节奏影响） | 段一 → 段二 |
| 日程（站⑧ 日报社） | `next_run` / `isExecuting` | `next_run` 在 poll 线里有但被 `DailyReportSchedulerRaw` 裁掉 → **依赖 flow-status 放开归一** | 段二 |
| 阶段通断（站①②⑧⑩ 弱表达） | flow-status 的阶段状态 | 依赖 flow-status 归档 | 段二 |
| 堵 | 队列 pending 增量 + 引擎停 | **降级为 design 备选**，见 B.5 | 备选 |

#### B.3 十站 × 效果矩阵（无信号的站显式写「只做美术」）

| 站 | 停 | 脉搏 | 日程 | 本 change 动作 |
| --- | --- | --- | --- | --- |
| ① 信源港 | 阶段①通断 → 弱表达（段二） | — | — | 美术 |
| ② 抓取码头 | 阶段①通断 → 弱表达（段二） | 入库速率 → 门机节奏 | — | 脉搏 + 美术 |
| ③ 打标车间 | **停机**（`isPipelineHalted()`） | 打标完成速率 → 压头节奏 | — | 停 + 脉搏 + 美术 |
| ④ 向量炉 | **停机**（同上） | 向量完成速率 → 烟 / 炉火 | — | 停 + 脉搏 + 美术 |
| ⑤ 标签库 | **无信号**（阶段③版块不设卡住） | **无速率字段** | — | **只做美术，MUST NOT 新增动件** |
| ⑥ 站内搜索 | **无信号**（只读支线） | — | — | 只做美术 |
| ⑦ 版块区 | **无判据**（阶段③不设卡住） | 无速率字段（`overview.boards` 是快照不是速率） | — | 只做美术；泳道牌 / 带货维持现状时钟驱动，逻辑不动 |
| ⑧ 日报社 | 阶段④通断 → 弱表达（段二） | — | `next_run` / `isExecuting` → 到点开印、送报车出发 | 日程 + 美术（补可动部件） |
| ⑨ 订阅咨询处 | **停机**（订阅发现不可达） | — | — | 停 + 美术 |
| ⑩ 读者阅览室 | 阶段④通断 → 弱表达（段二） | — | 随 ⑧ 送报车 | 美术 |

**MUST NOT 给没有业务信号的站造「假动件」**——G1 要的是「该动的按真实节奏动、卡住的真的停」，不是让全城都动起来。⑤⑥⑦ 的动件留待有信号时再补。

#### B.4 数据缺失、跨日与降级（红线 4 / 5 / 8）

- 向量队列段缺失（`embeddingQueue === null` / `ready=false`）→ 脉搏与堵 **MUST 保持上一次节奏**，MUST NOT 当 0 速率、MUST NOT 断言「已清空」。
- 端点段 stale（沿用旧值，如 `stale.ingestStats`）→ 同上：不算速率、不判停机。
- `completedToday` 跨零点变负 → 视为「跨日重置」，保持上一次节奏，不判停机。
- poll 未对账 → `isPipelineHalted()` 已返回 false，场景 MUST NOT 主动冻站。
- **单位 MUST NOT 相加**：打标 = 文章、向量 = 标签（红线 5），两条产线管道的料环 / 速率各自独立。
- **速率抖动**：idle 30s / 热 5s / 反馈 15s 三档节奏下 delta 噪声大，design MUST 定「最小可见变化阈值 + 平滑」，避免门机 / 压头抽搐。

#### B.5 「堵」降级为 design 备选

- 现状 mover 位置是 anim 的纯函数、固定周期循环，`setDensity` 只切 visible、`setSpeed` 只改周期 → **站前排队需要新写每帧逻辑**，与现 spec「车流吞吐映射 MUST NOT 新增每帧重算」正面冲突。
- 本 proposal **不承诺**排队系统。design 阶段先评估「零新逻辑」的替代表达（料环在站前堆积不动 / 密度封顶）；若确实要新写排队，MUST 同时改写「不新增每帧重算」并给出每帧预算。
- 无论采纳哪种，宣称口径三件套（改写现 spec 的「不得宣称实时」）：车 / 船数是**风格化映射**（封顶 N 辆）、**单位不换算**（1 车 ≠ 1 篇 ≠ 1 标签）、文案 MUST NOT 出现「实时」「当前有 N 辆」。数据驱动的宣称口径统一为「最近一轮轮询的速率」。

### C. 美术做厚：纸模的手艺层

风格本身（纯色 + 墨线 + 分面明暗）是上一版有意为之的「一套隐喻两套纸」，本 change 默认沿用它，补的是让它站得住的手艺：

- **道路**：零厚度贴地面 → 带浅截面的路基（路面 / 路缘 / 路肩有高度差），车道线与箭头随之落位。
- **周边**：79 棵双方块树换锥顶或低多边形冠；农舍加屋顶角度 / 开间 / 烟囱三档变体。
- **建筑细部**：窗加内凹面、屋脊与檐口加窄条、门有厚度、细杆截面 6 → 8 边；落地影加接触阴影。
- **岸线**：补沙滩带、修山脊硬接缝（上一版三尺度底线的欠账）。
- **地形与水陆过渡**（2026-12-06 看图后补入范围）：地形从零厚度薄板改为**有厚度**（前缘 / 侧缘可见立面）；岸壁从 1px 杂线改为**真岸壁**（有顶面与立面）；沙滩带做出水陆过渡；**中景水面占比下调**（现状 2/3 画面是水、站点偏上偏小）。
- **不动**：倒角体系（墨线 16k 顶点会爆）、贴图、真实光照 / shadow map、挤出轮廓建筑。
- **风格方向待定**（用户：后续定）。若改走带光照的材质，昼夜配色与单站变暗的方案在 design 阶段重定；本 proposal 不预设结论。
- 场景色登记在 `scene/palette.ts`，**不进 `standard/frontend/theming.md`**（3D 配色 MUST NOT 跟产品主题，登记到主题表会误导后来人）。

### D. 明确不做

- 不动前景坞、顶栏与页面信息架构（归 `rework-home-flow-status`）；不做手机端地图；不改 14 步指引。
- 不新开端点、不新开轮询；归一只**加字段**（`throughput_per_min`、`auto_refresh` 调度器行），不改 flow-status 放开的日报字段。
- 不改 `isPipelineHalted()` 判据、不改 `deriveHomeMap.ts` 的判定逻辑（只读输出）。
- 不承诺排队系统（「堵」是 design 备选）。
- 不新增光晕贴片 / 全屏半透明层 / bloom / 贴图 / 外部模型资产（除非风格方向定为贴图，届时在 design 记录）。
- 不给无业务信号的站（⑤⑥⑦）新增动件。

## 已拍板（2026-12-06，用户在探索阶段确认）

1. 地图要绑业务数据运转，一眼看出哪儿卡住。
2. 美术优化单列为任务，与流转绑定合成一个 change（同一批文件，避免返工）。
3. 预算按 Windows 4K 看，树莓派限制不再卡人。
4. 风格方向后续再定。
5. 词表草案「停 > 脉搏 > 堵」，逐站对应关系在 design 阶段确认。

## 本次修订（2026-12-06，用户同意「按 review 推荐修一版」）

1. 「停」的判据收窄为**节点停机判据**（红线 3），flow-status 的「阶段卡住」降为弱表达（只清空下游路段，不冻机构不灭灯）。
2. 信号表按「快照现成 / 需放开归一 / 依赖 flow-status」分层，修正两处口径错误：`ingestStats` 是近 24 小时滚动总数且不在 poll bundle 里；`completedToday` 每日清零、跨零点增量为负。
3. 补十站 × 效果矩阵，⑤⑥⑦ 显式写「无信号、只做美术、不造假动件」；站号与阶段号不再混用。
4. 预算从「删禁令」改为「新预算数字」，dpr 上限保留 2，光晕改为「只减不增」。
5. 「堵」降级为 design 备选，不承诺新写排队系统。
6. 与 `rework-home-flow-status` 划清边界（requirement 归属 / 文件归属 / 两段实施）。
7. **风格方向定为 B 半光照**（R0 看图后用户拍板）：第一轮对照证明 A 纸模加强达不到 G2 的「厚」（道路厚度与窗进深在无光照下读不出来），B 方向对但当前不可用（山背面纯黑、地面过曝、夜间死黑）→ 修 B 后拍第二轮对照确认。
8. **范围补入「地形厚度与水陆过渡」**（R0 看图后用户拍板）：中景暴露整块地形是零厚度薄板浮在水面、岸壁只剩 1px 杂线、水面占 2/3 画面——比单体细节更影响观感。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `home-pipeline-map`
  - 「场景美术性能约束」：目标设备改为 Windows 4K；树莓派四条硬约束改写为新预算（draw call ≤ 600、三角形 ≤ 120k、每帧材质 / 顶点写 0 次、渲染像素 ≤ 3840×2160、dpr 上限仍 2）；保留「暂停即静帧」与「3D 配色不跟产品主题」；光晕改为只减不增；新增「停机通道只在状态翻转时写」。
  - 「车流吞吐映射」：从「队列长度映射密度」改为 停 / 脉搏 / 日程 三种效果（「堵」为备选）；数据驱动宣称口径改写为三件套（风格化映射 / 单位不换算 / 禁「实时」文案）。
  - 「场景美术三尺度底线」：补道路截面、树、窗、檐口、岸线等可量测底线。
  - ADDED「单站停机通道」：判据只吃 `isPipelineHalted()`（③④）与 ⑨ 订阅发现不可达；MUST NOT 用诊断归属驱动停机；只在状态翻转时写材质 / 顶点色；段缺失或 stale 时保持上一次状态。
  - ADDED「阶段状态驱动场景」：场景消费 `rework-home-flow-status` 的阶段状态，不另立判据；阶段①④通断只做弱表达（清空下游路段），MUST NOT 冻机构 / 灭灯。
  - 「节点停机判定独立于诊断归属」：**本 change 不改、只消费**；`rework-home-flow-status` 若触及该 requirement，MUST 保持 `analysis_paused || !ai_healthy` 判据不变。
- `home-pipeline-data`（段二，窄范围）
  - 归一**只加字段**：向量 `throughput_per_min`、`auto_refresh` 调度器行；MUST NOT 改 flow-status 放开的日报字段（`next_run` / `last_run_summary` / `database_state.last_error`）。

## Impact

- **前端场景**：`scene/useHomeScene.ts`（`applyThroughput` → 停机 / 速率双入口）、`movers.ts` / `animate.ts`（机构周期跟速率；排队仅在 design 采纳「堵」时才动）、`dayNight.ts`（单站材质通道 + 与 tint 的合成顺序）、`geometry.ts` / `flush.ts`（按站拆桶与合批策略、墨线归属）、`terrain.ts`（道路截面、树、岸线）、`city.ts`、`stationsHarbor|Town|Hall|Tower.ts`（⑧ 可动部件、建筑细部）、`palette.ts`（停机变暗的色）、`sceneRuntime.ts`（**dpr 上限不动**，只加像素封顶）；`components/HomeMap.vue` 把停机态 / 阶段状态传进场景；`HomeBadgesLayer.vue` 复核场景停机后徽章是否重复表达。
- **归一（段二）**：`front/app/composables/usePollBundle.ts`、`front/app/api/normalizers/homeMap.ts`——只加字段。
- **测试**：信号 → 站状态的**纯函数单测**（映射表、段缺失 / stale / 跨日 / 未对账四类降级）+ `movers.test.ts` / `useHomeScene.test.ts` / `dayNight.test.ts` 同步；白盒用例用完即弃（按项目纪律，永久业务测试只留 API 主线与真实 Bug 回归）。
- **文档**：`docs/reference/flow/home-pipeline.md`（车流吞吐映射段、需求说明的「不得宣称实时」句、不变量补「场景停机判据与节点停机判据同源」「场景不另立判据」、变更溯源）；场景色登记 `scene/palette.ts`，**不登记 `standard/frontend/theming.md`**。
- **后端 / 接口 / 数据库**：无变更（`throughput_per_min` 与 `auto_refresh` 调度器行已在 poll 线里）。
- **前置依赖与分段**：
  - **段一（零依赖）**：美术做厚 + 停机通道 + 脉搏机制（吃 `isPipelineHalted()`、`capabilityState('feed_discovery')`、`completedToday` / `ingestStats` 增量）。
  - **段二（依赖 `rework-home-flow-status` 归档后）**：接阶段状态（弱表达）+ 日程效果 + `throughput_per_min` 归一。段二才碰 `usePollBundle.ts` / `normalizers/homeMap.ts`，且只加字段。
- **制品与门禁（design / tasks 阶段必补）**：
  - `diagrams: full` → `design-diagram.md`（信号 → 站 → 部件状态图）。
  - `ui-impact: major` → `ui-design.md` 八节 + `ui-prototype/`（canvas 类：`states/` 三态图 + `interaction-table.md`）+ `<!-- ui-approval: approved -->`（用户对话确认后才可进实现）。
  - 验收：`ui-verification/report.md` 建账 + **1440×900 与 1920×1080 双视口** + 三张状态图逐态对账；另加三尺度 × 多机位 × 时刻 × 双主题截图。
  - `complexity: complex` → `tasks.md` 从建档起 MUST 含 Review 节。
  - 4K 流畅的实测口径（帧时间采样方式 / 工具）在 design 定，验收时按 B 表数字复核。
