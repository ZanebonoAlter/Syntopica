<!-- quant-claims: declared -->

## Context

首页十站脉络地图已上线（`2026-12-05-add-home-pipeline-status-page` 概念原型 → `2026-12-06-rework-home-map-content-first` 落地 → `2026-12-06-fix-home-scene-render-clock-theme` 修渲染循环 / 时钟 / 主题）。动机见 `proposal.md`；界面契约见 `ui-design.md`；行为要求见 `specs/`（design 阶段产出）。

现状约束（实现必须遵守）：

- **视觉语言真源**：`openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/ui-prototype/coastal-daynight/HANDOFF.md`（2026-12-04 冻结，§3 标明「核心资产，别推翻」）——纸模 = `MeshBasicMaterial` + `vertexColors` + 分面系数六档 + `EdgesGeometry(g, 28)` 墨线，零光照零贴图；落地影是平移拉伸的 `PlaneGeometry` 贴片，不是 shadow map；材质 `kind` switch 决定昼夜行为。
- **站坐标与站名**以 HANDOFF §1 为唯一真源（`home-pipeline-map` spec 明令 MUST NOT 另造）。
- **每帧开销已满**（归档 design.md 记的现状）：`sceneRuntime.ts` 每帧全量 `applyHour`（约 68 材质 + 22 落地影 + 46 光晕 opacity）、`buildCity.ts` 站点投影、`HomeBadgesLayer.vue` 每帧碰撞 + 10 次 style 写；三角形 ≈5.8 万、draw call ≈445。
- 场景几何全部程序化生成、按材质角色合批（`geometry.ts` / `flush.ts`），无外部模型与贴图；`InstancedMesh` 全仓 0 处。
- 场景已能拿到整个首页快照（`HomeMap.vue` 的 `readSnapshot`），**不新开端点**。

## Goals / Non-Goals

Goals：

1. 让「停」在画面上成立：③④ 停机与 ⑨ 订阅发现停摆时机构冻住、窗灯灭、光晕关、去饱和。
2. 让「动」跟真实节奏：② 门机 / ③ 压头 / ④ 烟的周期跟着两次采样之间的速率走。
3. 美术做厚：道路有路基与路缘、树不再是双方块、窗有进深、檐口与屋脊有窄条、岸线无硬接缝。
4. 预算从树莓派口径换成 Windows 4K 口径，并给出可量测的上限。

Non-Goals：

- 不动前景坞、顶栏与页面信息架构（归 `rework-home-flow-status`）。
- 不改 `isPipelineHalted()` 与 `deriveHomeMap.ts` 的判定逻辑（只读输出）。
- 不新开端点、不新开轮询；归一只加字段。
- 不承诺排队系统（「堵」是 design 备选，不进本伪代码）。
- 不给无业务信号的站（⑤⑥⑦）新增动件。
- 不定风格方向（纸模加强 vs 半光照由 R0 裁；**本文件的伪代码与风格无关**）。

## Decisions

### D1. 停机通道落在材质 `kind` 的站级系数，不加灯

HANDOFF §3 的 `kind` switch 已经在按材质角色决定昼夜行为（`base / win / winLit / screen / lamp / ember / neon / flow / lane / ink / cloud`）。停机变暗复用同一机制：给每个 `kind` 加一维**站级系数**（色：去饱和系数；灯：开关位），**只在状态翻转时写一次**。纸模（A）下这是唯一不加灯的落点；B 半光照下同样适用（只改材质系数与灯位，**不新增站级信号灯**——全局方向光 / 环境光属风格层，不参与停机表达）。`applyHour` 每帧仍只做 tint 乘法，不重写几何。

**B 下主信号是「窗灯全灭 + 机构冻住」，去饱和降为辅**（第一轮原型实测：B 夜间全场压暗、亮度 215 → 67，只靠褪色时差值 >30 的像素仅 0.8%）。所以 `lamps` 位是停机通道里最关键的一位，MUST NOT 省。

### D2. 停机 = 停表保留相位

冻结机构时保留 anim 相位，恢复时从停表处继续，不重置、不跳相位——避免恢复瞬间「跳一下」。现有 `movers` 只有 `setDensity` / `setSpeed`（改周期），冻结需要单独的 `halt` 位，实现时补。

### D3. 脉搏 = 周期倍率 + EMA + 最小可见阈值

速率 → 周期倍率 `clamp(1 + k·rate/基准, 0.4, 2.0)`；EMA(α=0.5) 平滑；`|Δ倍率| < 0.05` 不改（防 5s / 30s 轮询噪声让机构抽搐）。`rate === null` 时**保持上一次倍率**。`k` / 基准 / 上下限在原型里用三档可见速率定。

### D4. 阶段通断只做弱表达

flow-status 的「阶段卡住」是**通断**口径（今天没产出 / 产出已停），比停机宽。场景对它只做一件事：清空该站下游路段的 mover（`setDensity(0)` 现成）。机构不冻、灯不灭、色不动。

### D5. ⑤⑥⑦ 不新增动件

阶段③版块不设卡住、`overview.boards` 是快照不是速率 → ⑤⑥⑦ 无业务信号。维持现状时钟驱动，本 change 不动其逻辑、不加动件（G1 要的是卡住的真的停，不是全城都动）。

### D6. 「堵」不进伪代码

站前排队要新写每帧逻辑，与现 spec「车流吞吐映射 MUST NOT 新增每帧重算」冲突。作为 design 备选：先评估零新逻辑的替代表达（料环在站前堆积不动 / 密度封顶）；若确实要新写，MUST 同时改写该 requirement 并给每帧预算。

### D7. 预算：按站拆桶 + 动态件实例化

静态几何从「每角色 1 Mesh」改为「每站 × 每角色」，draw call 会上升；动态件先实例化（`InstancedMesh` 现状 0 处；⑦ 泳道牌 36 + 带货 24、⑨ 翻牌 20、⑩ 报纸 **11**（实现档 2026-12-06 核实：当前代码实际创建 11 份，原写 10）是首选对象）。实例矩阵写的计数口径见「实现口径裁定」。上限见「可量化断言」。

### D8. 风格分叉不影响信号 → 状态映射

纸模加强（分面系数 + 墨线）与半光照（方向光 + `MeshLambertMaterial`）只影响「立体感怎么来」和色板，**不影响**信号 → 站状态 → 部件的映射。所以 R0 裁风格不会推翻本文件的伪代码，也不会推翻 `ui-design.md` 的契约层。

### D9. 远景雾策略：`r>250` 单独调雾，保住岛陆可辨

第四轮把雾色改成屏幕天空色后，远海正确融进天空（海天硬边从通道差 71 降到 3），代价是远景 `r=330` 岛比海暗 2~8 级、只比天空亮 5~11 级，几乎读不出边界。**用户 2026-12-06 拍板**：契约从「远景海天有分界」改为「**海天可融成雾，但陆 / 海 / 天三者仍可辨，岛陆亮度高出海面 ≥ 8 级**」（`ui-design.md` 三尺度底线已同步）。实现期 MUST 为 `r>250` 单独定雾策略（岛色略提 / 雾密度略降），**中景保持相融不变**。

## 核心逻辑（伪代码）

```ts
// ── 输入：既有 HomeMapSnapshot（场景不新开端点、不新开轮询）──
// 停机判据只读 deriveHomeMap 的既有纯函数，场景 MUST NOT 另立判据。

type Motion = 'running' | 'halted'
type Tone = 'normal' | 'desaturated'
type Lamps = 'on' | 'off'
type Downstream = 'normal' | 'cleared'

interface StationSceneState {
  station: HomeStationId
  motion: Motion        // 机构：按速率动 / 冻住
  rate: number | null   // 周期倍率；null = 保持上一次（不是 0）
  lamps: Lamps          // 窗灯 + 该站光晕
  tone: Tone            // 站级色系数
  downstream: Downstream
}

// ── 1. 停机（红线 3 的唯一判据）──
function halted(s: HomeMapSnapshot): boolean {
  return isPipelineHalted(s)                       // analysisPaused || !aiHealthy；pollReconciled=false 时恒 false
}
function discoveryDown(s: HomeMapSnapshot): boolean {
  return capabilityState(s, 'feed_discovery') === 'unreachable'
}

// ── 2. 速率：两次采样之间的增量；四类降级一律返回 null ──
function deltaOf(now: number | null, prev: number | null, stale: boolean, dtSec: number): number | null {
  if (now === null || prev === null) return null    // 段缺失（embeddingQueue null / ready=false）
  if (stale) return null                            // 端点段沿用旧值
  if (now < prev) return null                       // completedToday 跨日清零
  if (dtSec < MIN_SAMPLE_SEC) return null           // 采样间隔太短，噪声主导
  return (now - prev) / dtSec
}

const rateIngest = deltaOf(s.ingestStats?.total ?? null, prev.ingestTotal, s.stale.ingestStats === true, dt)
const rateTag    = deltaOf(s.tagQueue?.completedToday ?? null, prev.tagCompletedToday, false, dt)
const rateEmbed  = deltaOf(s.embeddingQueue?.completedToday ?? null, prev.embedCompletedToday, false, dt)
// ④ 与 ③ 一样用 completedToday 增量；不引入 throughput_per_min（守 intent N3，2026-12-06 裁定）

// ── 3. 逐站装配（十站矩阵；无信号的站显式不动）──
function sceneStationStates(s: HomeMapSnapshot, prev: PrevSample): Map<HomeStationId, StationSceneState> {
  const h = halted(s)
  const stopped = (rate: number | null): StationSceneState => ({
    motion: h ? 'halted' : 'running',
    rate: h ? null : rate,
    lamps: h ? 'off' : 'on',
    tone: h ? 'desaturated' : 'normal',
    downstream: 'normal',
  })
  return new Map([
    [3, stopped(rateTag)],                 // 打标车间：停机 + 压头脉搏
    [4, stopped(rateEmbed)],               // 向量炉：停机 + 烟 / 炉火脉搏
    [9, {                                 // 订阅咨询处：只有停机信号
      motion: discoveryDown(s) ? 'halted' : 'running', rate: null,
      lamps: discoveryDown(s) ? 'off' : 'on', tone: discoveryDown(s) ? 'desaturated' : 'normal',
      downstream: 'normal',
    }],
    [2, { motion: 'running', rate: rateIngest, lamps: 'on', tone: 'normal', downstream: 'normal' }],  // 门机脉搏
    // ①⑧⑩（段二）：阶段通断 → 只清空下游，机构 / 灯 / 色一律不动
    [1, weak(s, 1)], [8, weak(s, 8)], [10, weak(s, 10)],
    // ⑤⑥⑦：无业务信号 → 不出现在这张表里，场景不动它们
  ])
}

// ── 4. 部件应用：只在状态翻转时写，每帧零写 ──
function applyStation(st: StationSceneState, prevSt: StationSceneState | undefined, rt: SceneRuntime): void {
  if (prevSt && sameState(st, prevSt)) return            // 幂等：状态没变 → 什么都不写
  if (st.tone !== prevSt?.tone)             rt.setStationTone(st.station, st.tone)   // 顶点色 / 材质系数，一次
  if (st.lamps !== prevSt?.lamps)           rt.setStationLamps(st.station, st.lamps) // 窗灯 + 光晕开关位，一次
  if (st.motion !== prevSt?.motion)         rt.setStationHalt(st.station, st.motion === 'halted') // 停表保留相位
  if (st.rate !== prevSt?.rate && st.rate !== null) rt.setStationRate(st.station, st.rate)       // 只改周期参数
  if (st.downstream !== prevSt?.downstream) rt.movers.setDensity(downstreamOf(st.station), st.downstream === 'cleared' ? 0 : prevDensity)
}

// ── 5. 脉搏映射 ──
function rateToCycle(ratePerMin: number): number {
  const raw = clamp(1 + K * ratePerMin / BASE, 0.4, 2.0)
  const next = EMA(prevCycle, raw, 0.5)
  return Math.abs(next - prevCycle) < 0.05 ? prevCycle : next   // 最小可见变化阈值
}
```

**四类降级**（全部落到「保持上一次」，MUST NOT 判成 0 速率 / 停机 / 已清空）：

| 情况 | 判据 | 行为 |
| --- | --- | --- |
| 段缺失 | `embeddingQueue === null` / `ready=false` | `rate = null`，保持上一次倍率；MUST NOT 当 0 或「已清空」（红线 5） |
| 端点 stale | `stale.ingestStats === true` 等 | 同上 |
| 跨日清零 | `completedToday` 新值 < 旧值 | 同上（视为跨日重置，不判停机） |
| poll 未对账 | `pollReconciled === false` | `isPipelineHalted()` 已恒 false；`rate = null` |

**单位**：打标 = 文章、向量 = 标签，MUST NOT 相加（红线 5）；两条产线管道的速率与料环各自独立。

## 可量化断言

| 类别 | 断言 | 观测值 | 复算方式 | 观测日期 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 性能 | 默认机位 draw call ≤ 600 / 帧 | — | `renderer.info.render.calls`（原型与实现各量一次） | — | unmeasured |
| 性能 | 三角形 ≤ 120k | — | `renderer.info.render.triangles` | — | unmeasured |
| 性能 | 3840×2160 视口默认机位帧时间中位数 ≤ 16.7ms，且无持续 > 50ms 掉帧 | — | `requestAnimationFrame` 连续采样 60 帧取中位数与最大值。**树莓派 headless chromium 走 SwiftShader 软件渲染，帧时间无参考价值，只作「不阻塞」粗检；该断言以 Windows 实机实测为准** | — | unmeasured |
| 性能 | 状态未翻转时每帧材质 / 顶点写次数 = 0 | — | 计数器：`applyStation` 在 `sameState` 命中时早返回 | — | unmeasured |
| 性能 | 树莓派（arm64）可加载完成并可交互（点站 / 拖拽相机有响应） | — | 加载完成 + 一次点站 + 一次相机拖拽 | — | unmeasured |
| 数据 | 速率 = 两次采样增量 / 采样间隔；四类降级一律为 null | — | 纯函数探针（用完即弃，不留永久白盒测试） | — | unmeasured |
| 构图 | 中景（`r=165`）默认机位**水面色域**占画面 ≤ 1/2（远海有意融进天空底色，故按色域判、不按几何判） | — | 截图像素统计，**同时报「海面几何占比」与「水面色域占比」两个数**（第一轮视感 2/3；第二轮几何 18% / 地平线以下蓝 66%；第三轮几何 71.1% / 色域 37.2%；**第四轮真机色域 30.7% / 几何 42.5%**） | — | unmeasured |

> 上表只记实测与复算方式；口径定义在 `ui-design.md` `## Data Provenance` 的 `派生` 行。断言不写 Scenario 名、不写门禁命令。
>
> 原型取样场景（`ui-prototype/`，3840×2160 真实浏览器）实测：第二轮 58 draw call / 8345 三角形、第三轮 57 / 9265、**第四轮 57 / 9105**——仅作量级参考，**不等于全城实现值**；帧时间在树莓派 headless（SwiftShader 软件渲染）下无参考价值。水面占比第四轮真机：色域 **30.7%**（判据口径，≤ 1/2 成立）/ 几何 42.5%（仅参考）。

## Risks / Trade-offs

- **拆桶抬 draw call 破预算** → 先实例化动态件（D7），再拆静态桶；原型阶段先量一次。
- **半光照版顶点色 × 光照双重变暗** → B 沿用独立亮色板 `PAL_B`（第一轮已实现）。
- **B 的三个缺陷**（第一轮实测：山锥背面纯黑、地面过曝发白、夜里整片压死黑）—— 第三轮已修：远山改独立 `kind:'hill'` 参与夜间调色（夜里压到比天空更暗）、光比按 r183 的 `1/π` 归一。**光比口径见「实现口径裁定」**（契约以已批准原型的观感为准，§10 像素对照）。
- **停机站与夜间站都变暗、分不清** → 主辅分明：停机靠「窗灯全灭 + 机构冻住」（主）+ 去饱和 / 墨线转灰（辅）；夜间靠全场压暗 + 窗灯亮。四态在 `ui-design.md` `## State Matrix` 验收，B 下「停机 · 夜间」第一轮不可读、第二轮 MUST 修好。
- **地形厚度与水陆过渡是本轮新增范围** → 地形不再是零厚度薄板、岸壁不再是 1px 杂线、中景水面占比 ≤ 1/2；会抬三角形量，与 D7 预算一起复核。
- **海面渐变 MUST 走 shader uniform** → 原型里海面顶点色在时刻 / 风格变化时重写一次；产品里时钟连续走，若走顶点写就等于每帧写，违反「每帧材质 / 顶点写 0 次」预算。
- **雾色改天空底色有远景代价** → 第三轮为让远海融进天空把雾色改成天空底色，代价是 `r=330` 下岛与海明度更接近（陆地 (179,199,205) vs 海面 (163,194,208)），「地形边不露 / 海天有分界」MUST 在远景复核。
- **海面在 A / B 两风格下都不受光、颜色相同**（有意为之：水面是平面，光照给不了信息，统一颜色让 A/B 对照更公平）—— 若日后要让 B 的海面带光感，另开决策。
- **海天硬跃变（第三轮缺陷，第四轮已修）** —— 雾色改屏幕值 `scene.fog.color.copy(scene.background)`（**three r149 的雾在 encodings 之后混合，雾色 MUST 给屏幕值；而海面渐变终点 MUST 保持线性值**，因为顶点色走编码路径）。第四轮真机：地平线以下首行 vs 天空通道差 **3**（第三轮 71），夜间远海不再比远山暗。
- **黄昏撞色窗口无法消除、只能选位置** —— 山必须从亮于天空过渡到暗于天空。第四轮把窗口从 18:08（约 4 分钟）前移到 **17:09–17:15（约 5 分钟，17:12 实测 ΔL=+5.1）**，黎明 07:25–07:33（约 5.5 分钟）；17:30–18:30 全程最小 |ΔL| = 79.1。实现期若更在意「每天那几分钟」可把窗口压窄（代价是山更早变黑）。
- **既有弱项（第四轮未修，非退化）**：岸壁脚下浪线仍是 15 段虚线（与沙滩那道连续浪线不一致）；`r4-15` 屋顶后一处细线三角；岸壁陆侧近景在原型里无法取证（探针 `lookAt` 固定 ③，岸壁在目标点背后 48 单位）—— **实现期 MUST 给岸壁陆侧一个可近看的验证机位**。
- **30s 轮询下速率噪声** → EMA + 最小可见阈值（D3）；仍抖动则在原型里调 `K` / `BASE`。
- **两个 change 同改 `home-pipeline-map` / `home-pipeline-data`** → 段二放在 `rework-home-flow-status` 归档之后，且归一只加字段。

## 实现口径裁定（2026-12-06 主线程）

> `tasks.md` §0 是本节的操作复述；两者冲突以本节为准。实现中若发现本节与 delta / `ui-design.md` 冲突，停下报主线程，MUST NOT 自行改契约。

- **每帧零写的计数边界（2026-12-06 细化，实例矩阵单列）**：
  - **材质 uniform 与顶点色 / 位置缓冲写**：状态未翻转时，本 change **新增**的写 MUST 为 **0 次**。停机通道只在状态翻转时写；脉搏只改周期参数；海面渐变 MUST 走 shader uniform（首页时钟连续走，走顶点写等于每帧写）。
  - **实例矩阵缓冲写（`instanceMatrix`）**：**单列记账，不要求零**。把既有独立 Mesh 动件迁移到 `InstancedMesh` 是「用一次缓冲上传换掉 N 个 draw call」的**结构性重组**、不是新增美术，因此允许实例矩阵写；判据是 ① 每帧更新的实例数 **MUST NOT 超过**原独立 mesh 的更新数（变换次数不增长）；② 上传次数与字节数 **MUST 记入 review**；③ draw call MUST 净下降。
  - **停机与脉搏 MUST NOT 新增实例矩阵写**：停机只改站级开关与周期参数（停表保留相位），脉搏只改周期倍率。
  - 既有 `applyHour` 每帧 tint 写属既有开销，本 change MUST NOT 使其增加。
- **脉搏口径（D3 细化）**：`rate` = **速度倍率**（1 = 基准周期，越大越快），机构周期 = 基准周期 ÷ `rate`。**delta 一律用两次 `/api/poll` 之间的增量**：② `ingestStats.total`（近 24h 滚动总数；采样间隔用**样本自身时间戳**，MUST NOT 用 poll 到达时刻）、③ `tagQueue.completedToday`、④ `embeddingQueue.completedToday`。**不引入 `throughput_per_min`**（守 intent N3「速率用两次轮询之间的增量算」，尽管它现成且更稳）。`completedToday` 是服务器本地日界、每日清零 → 跨零点增量变负时 `rate=null` 并保持上一次节奏。炉火（`ember`）只有昼夜 tint、无独立周期 → ④ 脉搏只改**烟**的周期，炉火 MUST NOT 新增动画类型。
- **阶段通断映射（D4 细化）**：用既有 `STAGE_STATIONS = {1:[1,2], 2:[3,4], 3:[5,7], 4:[8,10]}`（`deriveHomeMap.ts`）。阶段 s 为 `halted` → **只清空 stage > s 的站间路段 mover**；**该阶段自身成员站的 mover 不清空**（② 是阶段①的成员、不是①的下游）；MUST NOT 冻机构、MUST NOT 灭灯；`attention` / `unknown` MUST NOT 解释为清空。⑤⑥⑦⑩ 无告警信号 → 不新增动件。
- **⑧ 开印与送报车的驱动口径**：MUST 由**既有日报派生**驱动（红线 9：最近一期与今天有无出报**分别**判断）。`isExecuting` 只说明调度器在执行，**不能证明正在成稿或已出报**，MUST NOT 单独用它驱动；`nextRun` 只用于「未到点」判断。未到点 / 到点等两个队列清空 / 兜底时刻强制生成 **MUST NOT 画成异常**；MUST NOT 把出报失败或当日无料猜成具体状态。
- **three 版本与色彩空间**：产品是 **three r183**（原型是 r149）。原型结论「雾色给屏幕值、海面渐变终点给线性值」是 r149 下的；r183 的 `ColorManagement` 默认开启（颜色按 sRGB 输入转线性工作空间）、`Color.set()` 签名与 fog / colorspace chunk 顺序都 MUST **按 r183 实证复核**，MUST NOT 照抄原型常量或 API。验收以**真实浏览器像素**为准：远海像素 MUST 等于屏幕上的天空底色、夜间远海 MUST NOT 比远山暗。
  - **第三波实证（r183）**：`fog_fragment` 仍在 `colorspace_fragment` **之后**，且 `refreshFogUniforms` 用 `getUnlitUniformColorSpace(renderer)` 把 `fog.color` 转成输出空间 → 「雾色给屏幕值（sRGB 分量）」在 r183 **自动成立**，不需要手工转换；海面 `uFog` 走线性工作空间、在 `colorspace_fragment` **之前**混合 → 给线性值正确。两条与 r149 结论方向一致但**理由不同**，已按 r183 chunk 顺序核过。**仍待 §10 真实像素复核**（远海 = 屏幕天空底色、夜间远海不比远山暗、岛陆亮差）。
  - **B 光比按 π 归一（第三波改动，主线程 2026-12-06 批准）**：r183 的 Lambert BRDF 带 `1/π`，r149 原型没有；产品 B 沿用原型的 `0.72 / 0.38` 会让陆地比原型暗约 3 倍。已按 7.1「调 B 光比与环境光下限」的授权改成 `KEY 0.72π / AMBIENT 0.38π`，以对齐**已批准原型**的曝光（原型 B 的「地面不过曝 / 夜不死黑 / 山背面不纯黑」是在 r149 无 `1/π` 下验收的）。§10 MUST 复核 B 的实际曝光与原型一致。
  - **`applyHour` 写 +1（已记录为例外）**：第三波给远山加独立 `kind:'hill'`（产品此前看得见的山走 `grass1`，受光、夜里会比天空亮，直接违反夜景分层），新增一个材质 kind 必然多一次 tint 写，总写计数 136 → 137（+0.7%）。这与「既有 `applyHour` 写 MUST NOT 变多」字面冲突，**主线程裁定接受为有据例外**，记入 review；其余每帧写（落地影 / 烟 / 透明度）未变多。**记账方式**：预算表的「每帧材质 / 顶点色写 0 次」指**本 change 新增的写**；`hill +1` 作为**唯一已批准例外**单独记在 review 账里，不设补偿要求，但**其余每帧写 MUST NOT 再增加**。

- **⑧ 兜底生成无法区分时的降级（Review 触发，2026-12-07 裁定）**：`dailyReportTodayState()` 把 `isExecuting + 双队列非空` 归为「等待」，此时**没有可区分的成稿信号**——这是**正常未知，不是异常**：MUST 按「等待」处理（不画异常、不开印、不发车），MUST NOT 凭时刻或 `isExecuting` 猜成稿 / 已出报 / 失败。`nextRun` **只用于「未到点」倒计时**，MUST NOT 作为「该出报了」的判据。
- **draw call「净下降」的口径（Review 触发）**：「净下降」= **§1.1 实例化那一步的同口径比较**（实测 412–416 → 334–339，净降 77–78）；拆桶带来的上升是 D7 预见的代价、**单独记账**；**总账只看绝对上限 ≤ 600**（当前 458）。两套数字都留档。
- **B 光比口径（Review 触发）**：契约以**已批准原型的观感**为准（原型 B：方向光白天 0.72 / 夜间 0.18、环境光白天 0.38 / 夜间 0.34）。当前实现用**固定光比 × 昼夜色**（`KEY 0.72π / AMBIENT 0.38π`）。**§10 MUST 用真实像素对照原型四态截图**；夜间若与原型观感不符（过亮 / 死黑），实现 MUST 改为按昼夜分档。
- **远景岛陆亮差的采样定义（Review 触发；2026-12-07 用户拍板改按岛缘判）**：`r=330`、**正午 15:00**、默认 yaw 与 **yaw+60°** 两个机位；**主判据 = 岛缘 1px 边对**（每列最后一个陆地像素 vs 紧邻海面，**含竖直岸壁**），中位 ≥ +8 且 ≥ 半数列 ≥ 8；**内点四方向**（城心 / 东 / 北 / 西 vs 同相机距离 ±10% 海面）只作参考、**不卡过**（岛内背光块允许略暗，见 `ui-design.md` 已知偏差 6）。不含对岸远山 `hill` / `hillFar`、不含夜间；雾混合 > 50% 的最外缘不计入。
- **§10 量法补充（独立复核触发，2026-12-07）**——CPU 光栅化预测按上面原文在默认机位**不过**，根因是口径而非实现 bug；**焦点轮真实像素已确认**（`ui-verification/report.md` A-1～A-5）：A-1 岛陆亮差 **fail**（岛缘中位 −2.3、浅水带 187 ＞ 陆地 157、北侧内点 −25.8）、A-2 黄昏 **fail**（`hill` 最小 21–25、`hillFar` 最小 1–2）、A-3 夜景四元序 **pass**、A-4 海天接缝 **pass**（ΔL ≤ 3.0）、A-5 B 曝光 **partial**（草 −23.0）。CPU「默认机位无天空」**不成立**（顶部有天空窄条）。§10 量法按下面执行，两组都报：
  1. **机位**：产品默认 `phi=0.47`（`cameraRig.ts:37`）俯角大，顶部只有一条天空窄条（y ≤ 23–118）。凡涉「天空」的判据（山/天 |ΔL|、夜景四元序、远海 = 天空底色）MUST 在 **`phi=0.14`** 与**默认仰角**各量一组；默认仰角那组注明天空条位置。
  2. **岛陆亮差两组都报**：(a) **岛缘 1px 边对**——每列最后一个陆地像素 vs 紧邻海面；(b) **内点同距离**——城心 / 东 / 北 / 西 四个地表点 vs 同相机距离（±10%）海面中位。「海面」MUST 注明是深水还是岛周浅水带（产品海面三档：深水 ≈147 / 浅水带 ≈183 / 远雾 ≈212–225，同距离就差 36 级）。「陆地」含竖直 `quayWall` 与不含各报一次。
  3. **黄昏远山含 `hillFar`**：`hillFar` 雾 =1 时 ≡ 雾色 ≡ 地平线天色，|ΔL| 结构性 ≈0；按角色分别报 `hill` / `hillFar`，不以 `hill` 单角色代签。**门槛（2026-12-07 用户拍板）**：`hill` ≥ 40、`hillFar` ≥ 30（实现已给远山山脊单独缩放 `fogFactor`，真实像素 `hill` 42–50 / `hillFar` 33–38）。
  4. **「正午 15:00」** 沿用不改（与原型同口径），但注明 12:00 与 15:00 的 tint 差几级。

## Migration Plan

- **段一（零依赖）**：美术做厚 + 停机通道 + 脉搏机制，吃 `isPipelineHalted()` / `capabilityState('feed_discovery')` / `completedToday` 与 `ingestStats` 增量。
- **段二（依赖 `rework-home-flow-status` 归档）**：接阶段状态（弱表达）+ 日程效果；段二才碰 `usePollBundle.ts` / `normalizers/homeMap.ts`。**不引入 `throughput_per_min`**（守 intent N3，④ 仍用 `completedToday` 增量）。
- 无数据库迁移、无接口形状变更；旧数据无降级问题（场景只读快照）。

## Open Questions

1. 站级系数写**顶点色**（需按站拆桶）还是**材质 uniform**（需按站拆材质）——与 D7 预算一起定。
2. ~~全城 1 条墨线在单站变暗时跟不跟着变~~ —— 第一轮已答：单站墨线转灰变淡、环境墨线不跟随，读作「整站断电褪色」不像 bug（pass）。拆桶后怎么合仍待实现阶段定。
3. ~~半光照版的独立色板~~ —— 第一轮已用 `PAL_B`；第四轮已确认仍需保留（B 的山背面不黑 / 地面不过曝 / 夜不死黑均靠 `PAL_B` + 方向光与环境光按昼夜分档修好）。
4. 4K 帧时间的采样口径（rAF 60 帧 vs DevTools FPS meter）。
5. 「堵」的零新逻辑替代表达是否采纳。
6. ⑨ 的「没配路由」是否算停机——与 `rework-home-flow-status` 的「没配 vs 连不上」口径对齐。
