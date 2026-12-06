## Context

动机见 `proposal.md`「Why」，行为契约见 `specs/home-pipeline-map/spec.md` 与 `specs/theme-system/spec.md`。本设计只解释怎么改。

现状要点（根因定位全部记在 `docs/research/explore-findings.md`）：

- 渲染循环：`sceneRuntime.ts` 唯一一处 rAF，`start()` 设 `wantRun=true`，`stop()` 清成 false；`onVisibility` 回前台时判断 `wantRun`，永远不成立。无 `webglcontextlost/restored` 监听。
- 地面：`terrain.ts:ground()` 按角色把三角形推进合批桶，每角色一个 `Mesh`、一个 `MeshBasicMaterial({ vertexColors: true })`；层间靠 1～6cm 的固定 y 抬升区分，采样 step 由调用方给（草地 2、路面 1），相机 near=1 / far=2600。
- 箭头：`terrain.ts:chevrons()` 手写顶点，尖点落在 `-dir`；回流道折线在 `city.ts` 与 `movers.ts` 各写一份。
- 时钟：`clock.ts` 固定 `INITIAL_HOUR = 16.8`、`DAY_SECONDS = 96`，每帧按 dt 积分；`buildCity.ts` 首帧前也硬编码 `applyHour(INITIAL_HOUR)`。
- 主题：`html[data-theme]` 为载体；首页徽章 / 卡片 / 控制条 / 指引 / 舞台底色写死浅色值；`index.vue` 在未开阅读层时把控制条钉成 `map` 浅色分支；`scene/` 目录不读主题。
- 环境：树莓派 4 核，画布每帧已全量 `applyHour` + 10×9 射线投影，本 change 不新增每帧重计算。

## Goals / Non-Goals

**Goals:**

- 四个根因各自用最小的结构性改动修掉，不推翻地形系统、渲染栈或主题体系。
- 渲染循环的「主动停」与「被动停」语义分离，后续再加任何暂停入口都不会复现同一形状的 bug。
- 时钟以真实时间为基线，演示加速是显式、可关的例外；时间源可注入便于测试。
- 首页 DOM 层全部走主题 token，不再有任何写死色值；场景配色与主题解耦。

**Non-Goals:**

- 不重做地形、不修 z=-26 土岗与港前路悬空（原型遗留，另议）。
- 不解决每帧 `applyHour` 的性能热点（记入二期）。
- 不碰 14 步指引的触发与步骤、不碰节点 / 边状态、不做车流吞吐（二期 `add-home-map-flow-status`）。
- 不给 3D 场景做主题配色。

## Decisions

### D1. 渲染循环：主动停与被动停分成两个状态

- **结论**：`sceneRuntime` 用 `userPaused`（用户主动暂停，含 dispose 后的终态）与 `running`（此刻是否在跑）两个量替代单个 `wantRun`。页面不可见、上下文丢失只调 `suspend()`（置 `running=false`，不动 `userPaused`）；页面重新可见或上下文恢复时调 `resume()`，其前提是 `!userPaused && !disposed && !contextLost`。新增 `webglcontextlost`（`preventDefault` 后 suspend）与 `webglcontextrestored`（重设渲染器尺寸与后期合成器、重放一次 `applyHour`，再 resume）监听。
- **落点**：`front/app/features/home/scene/sceneRuntime.ts:onVisibility`
- **取舍**：否「回前台时无条件 `start()`」——会把用户主动暂停也一并恢复，违反 spec「用户暂停后不自行恢复」；否「干脆不监听 visibilitychange，让浏览器自己节流 rAF」——后台仍占 CPU，且长时间后台后上下文常被回收，没有 contextlost 兜底回前台仍是空白。

### D2. 时钟：三模式，实时模式每帧读真实时刻

- **结论**：`clock.ts` 引入 `ClockMode = live | demo | frozen`。`live`（默认）：每帧 `hour = 本机当前时刻`，不经 dt 积分，暂停即停止取值；`demo`：沿用 96 秒一昼夜的 dt 积分，dt 夹上限 0.5s（后台回来不会跳变）；`frozen`：用户拖动值。时间源以 `now: () => number` 注入 `createClock`，测试可固定。`setHour()` 进 frozen；新增 `goNow()` 回 live；新增 `toggleDemo()` 切 demo / live。`buildCity.ts` 首帧初值改取 `clock.hour` 而非常量。`prefers-reduced-motion` 下 live 仍取真实时刻但不逐帧推进（打开时的时刻），demo 为用户手动开启故允许。
- **落点**：`front/app/features/home/scene/clock.ts:createClock`
- **取舍**：否「只把 `INITIAL_HOUR` 改成当前小时、仍按 96 秒积分」——现实 1 秒偏 15 分钟，不满足「保持一致」；否「用真实日长 86400 秒做 dt 积分」——与直接读时刻等价却多一层累积误差，且后台回来要处理 dt 跳变，不如每帧读一次真实时刻。

### D3. 地面：抬近裁面 + 统一采样 + 按层多边形偏移 + 同层递增 + 道具落地

- **结论**：五件小事叠加，不改坐标体系：(1) 相机 near 由 1 提到 5（far 不变），深度精度提升 5 倍，现有 1cm 层差在远处也能分开；(2) 重叠的层共用采样线——`terrain.ts` 的 `SLOPE_ROWS` 把两条坡带切成固定断点，坡带内按断点线性插值并以步长 1 采样（平地保留各层原有步长，远景田块仍为 6，避免无意义加密）；草地与路面在同一曲线上取同一组采样点，坡带弦误差归零；(3) 每个角色的材质加 `polygonOffset`，因子随层序递增（草地 → 地坪 → 路面 → 标线 → 箭头）；(4) 同角色内互相重叠的条带（七处路口、回流道拐角）按条带序号给 +5mm 的 y 递增，由 `ground()` 的 `stripIndex` 参数提供；(5) `lamp / tree / crateStack / plinth` 增加 `lift` 入参，底面取 `height(x,z) + lift`，调用方按所在面传入。实测地面三角形 27,454（HEAD）→ 32,190（坡带加密增量），整城构建 +22ms。
- **落点**：`front/app/features/home/scene/terrain.ts:ground`
- **取舍**：否「只加 polygonOffset 不动采样」——坡带上 ±0.2 的弦误差远大于偏移能补偿的深度差，穿模照旧；否「地面烘焙成单张贴图」——要重做原型 HANDOFF 的整套坐标，面太大；否「`depthWrite:false` + renderOrder 画地面」——会让道具与远处地面的遮挡关系出错。

### D4. 箭头：尖点改到前进方向，路径抽成一份常量

- **结论**：`chevrons()` 的三角形的尖点改到 `+dir`，两翼放到 `-dir`。回流道折线从 `city.ts` 与 `movers.ts` 两处抽成 `scene/routes.ts` 的 `TRUNK_POLYLINE` 常量，箭头折线与车流曲线都从它派生。
- **落点**：`front/app/features/home/scene/terrain.ts:chevrons`
- **取舍**：否「把折线遍历顺序倒过来」——车流也跟着反向；否「给箭头加 `rotation.y = π`」——箭头是合批进地面 Mesh 的三角形，没有独立变换。

### D5. 主题：token 替换写死色值，控制条不再钉 map 分支

- **结论**：`HomeBadgesLayer.vue`、`HomeStationPanel.vue`、`HomeMap.vue`（舞台底色）、`HomeTour.vue`（遮罩描边与底色）的写死色值替换为 `theming.md` 既有 token（`--color-bg-elevated` / `--color-text-primary` / `--color-text-muted` / `--color-border-medium` / `--color-warning` 等），琥珀告警与选中红映射到对应语义 token。`HomeControlBar.vue` 的 `data-control-theme="map"` 分支改为以 token 为底，去掉黄昏混色；`index.vue` 的 `control-theme` 始终传当前产品主题，不再按阅读层开关切换。`scene/` 不读主题。
- **落点**：`front/app/pages/index.vue`（`:control-theme` 绑定改为始终传产品主题）
- **取舍**：否「新增一套 `--home-*` 地图专用 token」——与 `theming.md` 语义 token 重复，双主题要维护两份；否「场景也做暗色配色」——spec 明确 MUST NOT 浅 / 暗双主题，且用户拍板场景跟时间。指引遮罩底色固定 `rgb(0 0 0 / 0.7)`（不跟主题，暗色下不能变亮），只把描边与箭头换成 `--color-warning`——这一点以 `ui-design.md`「只换描边」为准。

### D6. 新控件落位：控制条时间轴区，两个 AppButton

- **结论**：「演示加速」（pressed 切换态）与「现在」（仅 frozen 时 enabled）放进 `HomeControlBar` 时间轴区播放按钮右侧，分别调 `scene.toggleDemo()` / `scene.goNow()`；`HomeMap` 把 `clock.mode` 透传给控制条决定可用态与按下态。
- **落点**：`front/app/features/home/components/HomeControlBar.vue`（`playLabel` / `toggle-demo` / `go-now` 与播放键的禁用态）
- **取舍**：否「做成时间轴速度档位（1× / 96×）」——多一个选择控件，超出单步操作，也偏离「默认实时、演示是例外」；否「双击时间轴回实时」——不可发现，且与拖动冲突。

## 核心逻辑（伪代码）

```
// ---- 关键数据结构（签名级） ----
type ClockMode = 'live' | 'demo' | 'frozen'
clock   = { mode, hour, playing, now: () => ms }      // now 注入，测试可固定
runtime = { userPaused, running, disposed, contextLost }
ground(role, poly, step = GROUND_STEP /* 平地按层原值，坡带内 SLOPE_ROWS 强制 1 */, stripIndex = 0)
LIFT     = { grass: .02, plaza: .03, seam: .045, road: .06, curb: .08, mark: .09, chevron: .10 }
LAYER    = { grass: 0, plaza: 1, seam: 2, road: 3, curb: 4, mark: 5, chevron: 6 }   // → polygonOffset 因子

// ---- 每帧 ----
frame():
  if runtime.disposed or not runtime.running: return   // 不自调度
  schedule(frame)
  clock.tick(dt)
  model.applyHour(clock.hour)
  projectStations(); renderer.render(scene, camera)

clock.tick(dt):
  if not clock.playing: return                         // 暂停：三种模式都不动
  match clock.mode:
    live   -> clock.hour = hoursOf(clock.now())        // 不积分；回前台即等于当前时刻
    demo   -> clock.hour = (clock.hour + 24 * clamp(dt, 0, .5) / 96) % 24
    frozen -> pass

// ---- 生命周期 ----
onVisibility():
  if document.hidden: suspend()
  else: resume()
onContextLost(e):  e.preventDefault(); contextLost = true; suspend()
onContextRestored(): contextLost = false; resize(); applyHour(clock.hour); resume()

suspend(): running = false                             // 不动 userPaused
resume():  if running or userPaused or disposed or contextLost: return   // 幂等
           running = true; last = now(); schedule(frame)
dispose(): disposed = true; userPaused = true; removeListeners(); renderer.dispose(); forceContextLoss(); canvas.remove()

// 边界：dispose 后迟到的 visibilitychange / contextrestored 一律因 disposed 返回；
//       容器尺寸为 0 时 resize() 直接返回（现有行为），不做投影。

// ---- 地面 ----
ground(role, poly, step, stripIndex):
  for tri in sample(poly, step):
    y = height(v.x, v.z) + LIFT[role] + stripIndex * .005
    pushTri(v -> (v.x, y, v.z), faceShade = faceting(tri))
  material[role] = MeshBasicMaterial({ vertexColors, polygonOffset: true,
                                       polygonOffsetFactor: -1, polygonOffsetUnits: -LAYER[role] })

prop(role, x, z, lift):  baseY = height(x, z) + lift    // 调用方传所在面的 LIFT
```

## Risks / Trade-offs

- [统一 step 1 让草地三角形数增至约 4 倍，首帧构建时间变长] → 实现时在树莓派上实测首帧与总三角形数；超预算则退为「只在两条坡带加密」，平地维持 step 2。
- [near 提到 5 后最近 zoom（半径 26）可能裁掉贴近相机的建筑面] → 实现时在半径下限截图核对；有裁切则降到 3。
- [同层条带 +5mm 递增在远处仍可能分不开] → 有 near=5 的深度精度兜底；验收以 1440×900 与 1920×1080 两档截图路口为准。
- [上下文恢复后渲染器状态与后期合成器可能失效] → `onContextRestored` 里重做一次尺寸并重放 `applyHour`，验收含一次人为触发上下文丢失的往返。
- [控制条去掉黄昏混色后与原型观感有差异] → 属 minor 的颜色微调，在 `ui-verification/report.md` 登记差异说明，不重审。
- [live 模式每帧取一次系统时间] → 用 `Date.now()` 数值比较，不构造对象；开销远低于现有每帧 `applyHour`。

## Migration Plan

纯前端改动，无接口与数据迁移。部署走 `bash scripts/dev/deploy-frontend.sh`（静态托管 + 重启后端）；回滚即重新部署上一提交的构建产物。

## Open Questions

无。reduced-motion 下是否允许演示加速已定：允许（用户手动开启，与归档 ui-design「reduced-motion 下手动启动」原则一致）。
