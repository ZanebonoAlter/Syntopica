## Context

首页十站脉络地图（归档 `2026-12-05-add-home-pipeline-status-page`）已上线，前置 change `fix-home-scene-render-clock-theme`（2026-12-06 归档）已落地渲染循环生命周期、时钟三模式、相机 near 与 `polygonOffset`、箭头与车流同源（`scene/routes.ts`）、首页 DOM 层主题 token 化。动机见 `proposal.md` 的 Why；界面契约见已批准的 `ui-design.md`；行为要求见 `specs/`。

现状约束（实现必须遵守）：

- 每帧开销已满：`sceneRuntime.ts` 每帧全量 `applyHour`（约 68 个材质 + 22 张落地影 + 46 张光晕 opacity）、`buildCity.ts` 站点投影（最坏 630 次射线）、`HomeBadgesLayer.vue` 每帧碰撞 + 10 次 style 写。三角形 ≈5.5–6 万、draw call ≈390–420。
- 场景几何全部程序化生成、按材质角色合批（`flush.ts`），无外部模型与贴图。
- 首页数据除 `/api/poll` 外为一次性拉取（`useHomeMapData.ts` 只在挂载时 `load()` 一次）。
- 3D 场景配色只跟场景时刻，不跟产品主题。

## Goals / Non-Goals

**Goals:**

- 把「今天该看什么 / 卡在哪一步 / 下一步做什么」变成首页默认画面的一部分（四阶段串行坞 + 「下一步」），且与顶栏三态、站点徽章同源。
- 让态势数据不再整场冻结（复用既有 poll 节拍），让每个站都点开有动作。
- 让场景美术在近 / 中 / 远三尺度与多机位成立，且**不增加每帧开销**。

**Non-Goals:**

- 不重做地形生成、不引入光照 / 贴图 / 外部模型、不改 3D 主题归属。
- 不做手机端地图、不做首访自动引导、不重画 `brand-mark.png`。
- 不新增后端端点、不新增轮询源、不改任何统计口径。

## Decisions

### D1. 阶段聚合与「下一步」在 `deriveHomeMap` 里纯函数派生

- **结论**：新增 `stageAlerts(snapshot)` 与 `nextStep(snapshot)`，与既有 `globalStatus()` / `stationAlerts()` 同源；阶段告警级 = 该阶段所属站的最严重级；「下一步」= 从左到右第一个异常阶段，全正常时给 ④ 日报。顶栏「N 站需要关注」的 N 直接取 `stationAlerts().length`，保证与坞同源。
- **落点**：`front/app/features/home/composables/deriveHomeMap.ts`
- **取舍**：不在组件里各算各的（徽章 / 顶栏 / 坞各写一份逻辑必然对不上）；不在后端算（首页只复用既有 poll，红线 8）。

### D2. 快照刷新复用既有 poll 节拍 + 同周期节流

- **结论**：`useHomeMapData` 增加「poll 到达 → 重拉轻量快照」通道：仅覆盖轻量端点（overview / boards / today / articles stats / ingest-stats / board-hit-stats / content-completion / catalog status / annotations 计数），同一次 poll 周期内每端点至多一次；失败保留上一份快照并更新「数据截至」；贵端点仍懒加载。新增 `poll.server_time` 作为卡底「数据截至」。
- **落点**：`front/app/features/home/composables/useHomeMapData.ts`
- **取舍**：不新开 `setInterval`（违反红线 8 且与 poll 竞争）；不在 focus / visibility 时重拉（会绕过 poll 预算）；不把贵端点拉进轮询（成本 170KB–1.3MB）。

### D3. 相机聚焦走「聚焦到站 + 遮挡处理」，不动自由相机

- **结论**：新增 `focusStation(id)`：目标 = 该站锚点、`r≈44`、保留当前 yaw / phi；聚焦前做遮挡检测（相机位置与目标之间不得有其他站体 / 烟囱的包围盒），命中则退让半径或抬仰角直到无遮挡；`prefers-reduced-motion` 下瞬时切换。用户手动拖拽 / 缩放路径不受影响。
- **落点**：`front/app/features/home/scene/cameraRig.ts`
- **取舍**：不新建固定变焦档 / 面包屑（现有 spec 明确禁止）；不在聚焦时改 yaw（会打断用户的方向感）；不做相机碰撞系统（只服务聚焦这一条路径，成本可控）。

### D4. 「回全景」是画布上的轻量控件

- **结论**：聚焦后画布左上角出「回全景」小按钮，点击回 `DEFAULT_ORBIT`；不占顶栏、不进前景坞。
- **落点**：`front/app/features/home/components/HomeMap.vue`
- **取舍**：不用 Esc 回全景（Esc 已被浮层关闭链占用）；不常驻显示（默认机位下无意义）。

### D5. 前景坞拆成「四阶段 + 下一步」五个业务组件

- **结论**：新增 `HomeForegroundDock.vue`（容器 + 折叠 + 相机补偿）+ `HomeDockArticles.vue` / `HomeDockTagging.vue` / `HomeDockBoards.vue` / `HomeDockReport.vue` + `HomeDockNextStep.vue`；每阶段只吃 `deriveHomeMap` 的阶段数据与既有快照，不自己取数。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`
- **取舍**：不做一个大组件塞四段（阶段各自四态，拆开才测得动）；不在坞里直接调 API（数据来源必须与站点卡同源）。

### D6. ③④「看队列」在首页内 drawer 内嵌既有队列面板

- **结论**：`AppDrawer`（sm=420）内嵌既有 `TagQueuePanel` / `EmbeddingQueuePanel`（含「重试失败任务」），首页不再跳 `/settings` 队列页。
- **落点**：`front/app/features/settings/components/TagQueuePanel.vue`
- **取舍**：不重写队列列表（既有面板已含分页 / 重试 / 错误态）；不把 drawer 做成全屏（要保留地图上下文）。

### D7. ⑨ 采纳 / 忽略走既有 discovery 端点

- **结论**：⑨ 弹窗每条推荐加「采纳」（`POST /discovery/recommendations/{id}/accept`）与「忽略」（`POST /discovery/recommendations/{id}/dismiss`，先二次确认）；成功 / 失败都给一句话反馈，失败保留原行 + 「重试」。
- **落点**：`front/app/features/home/components/HomeFunctionDialog.vue`
- **取舍**：不在首页做候选目录浏览 / 问答（那是 `/discovery` 的事）；不在弹窗里改订阅源配置（首页只读边界：只跳）。

### D8. 徽章两级告警 + 建筑归属引线 + 远景 LOD

- **结论**：徽章内容改为「编号 + 页面名」，副标（原站名）只在站点卡 / 弹窗标题出现；告警两级（关注 = 琥珀、停摆 = 错误红），样式与前景坞高亮一致（浅底 + 左侧 2px 竖线 + 告警色文字）；徽章到建筑加引线或落点；半径超阈值时缩为编号点（LOD）；非默认机位不钉边、不飘天（沿用现有避让算法 + 边缘钳制调整）。
- **落点**：`front/app/features/home/components/HomeBadgesLayer.vue`
- **取舍**：不加图标 / 符号（现有契约明确禁止）；不在徽章里放数字（默认画面数字边界）；不做多级 LOD 动画（每帧已有 10 次 style 写）。

### D9. 场景美术只走「静态几何并桶 + shader 内分层」

- **结论**：外围第三站景深、海面静态点缀、远山明暗与山脊接缝、沙滩越界修正、灯塔灯室、窗框与溢光、码头桩落地、⑦ 去同构、立柱加粗，全部作为静态几何并进既有材质角色桶；云从 9 个 Mesh 合批为 1 个几何的扁片；天空加地平线辉光带在 `sky.ts` 的 shader 里做（不加几何、不加 draw call）。落地影可读靠现有 footprint 贴片的尺寸 / 透明度调整，不新增阴影系统。
- **落点**：`front/app/features/home/scene/city.ts`
- **取舍**：不加全屏半透明层 / bloom / 雾片（树莓派填充率直接崩）；不加新增加法混合光晕（已 46 盏，每盏一 draw call）；不做每帧变材质 / 顶点（水面细分、云影投地）；不统一加密 `ground()`（会 +13 万三角形）。

### D10. 车流吞吐只改 token 数与速度参数

- **结论**：`movers` 暴露「密度 / 速度」参数，由 poll 快照按 ③ 打标队列量、④ 向量队列量、② 近 24h 入库量映射；映射只在下一次 poll 到达时更新参数，不新增每帧重算；文案仍不得宣称实时。
- **落点**：`front/app/features/home/scene/movers.ts`
- **取舍**：不按真实队列换算 token 数（红线：风格化示意，MUST NOT 宣称实时）；不在每帧里读快照重算。

### D11. 顶栏三态与优先级在控制条里实现

- **结论**：`HomeControlBar` 态势段改为三态互斥（全局问题 ＞ N 站需要关注 ＞ 全线正常），点击「N 站需要关注」调 `focusStation(下一个告警站)` 并打开该站完整卡；新增「叙事工坊」图标入口。
- **落点**：`front/app/features/home/components/HomeControlBar.vue`
- **取舍**：不把站点告警的因果句搬进顶栏（红线 2 改写后仍禁止点名与重复）；不在顶栏做主题切换（沿用现有契约）。

### D12. 词汇统一到页面名，站名降副标

- **结论**：`stations.ts` 的站名拆成「主名（页面名）+ 副标（原站名）」；徽章用主名，站点卡 / 弹窗标题用「主名 · 副标」；页面标题与文档不再出现第三套叫法。
- **落点**：`front/app/features/home/scene/stations.ts`
- **取舍**：不两套并列显示（会回到「三个名字」的认知负担）；不改页面路由名（只改显示名）。

### D13. 返回导航不再固定回地图

- **结论**：`/tags`、`/tags/:boardId/:date`、`/discovery`、`/search` 的返回键改为「有来源回上一处，无来源回各自默认家」。
- **落点**：`front/app/components/BoardRadarMasthead.vue`
- **取舍**：不删返回键（用户仍需要回退）；不统一改成「回首页」（双首页绕路正是要解决的问题）。

### D14. 先补主题 token 再做前景坞高亮

- **结论**：`main.css` 补 `--color-error-subtle` 与「深色 warning 文本」token（前景坞高亮与徽章两级告警都要用），业务组件 MUST NOT 私调色。
- **落点**：`front/app/assets/css/main.css`
- **取舍**：不靠「19px 粗体按大字标准过 4.30:1」这种巧合（原型里是这么过的，实现不得依赖）；不在组件里写死派生色。

### D15. 美术与交互验收按机位矩阵建账

- **结论**：UI 验收 MUST 覆盖近 `r=26/44`、中 `r=165`、远 `r=330` × yaw {默认, ±90°} × phi {0.14, 0.32, 1.42} × 时刻 {6, 12, 18, 23} × 视口 {1440×900, 1920×1080} × 主题 {editorial, dark}，每格至少一张；阻断项 = 方块云 / 地形硬边 / 悬空物件 / ⑩ 被遮挡 / 徽章脱离。
- **落点**：无代码落点：`ui-verification/report.md`，因为这是验收证据口径而非代码结构决策。
- **取舍**：不只验默认机位（本次探索已证明默认机位看不出方块云、地形平板、⑩ 被遮挡）。

## 核心逻辑（伪代码）

```ts
// 1) 阶段聚合与「下一步」（deriveHomeMap.ts，纯函数）
const STAGE_STATIONS = { 1: [1, 2], 2: [3, 4], 3: [5, 7], 4: [8, 10] } as const
const LEVEL_RANK = { normal: 0, attention: 1, halted: 2 } as const

function stageAlerts(s: Snapshot) {
  return [1, 2, 3, 4].map(stage => {
    const ids = STAGE_STATIONS[stage]
    const level = ids
      .map(id => stationAlerts(s).find(a => a.station === id)?.level ?? 'normal')
      .reduce((a, b) => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a), 'normal')
    return { stage, level }
  })
}

function nextStep(s: Snapshot): NextStep {
  const stages = stageAlerts(s)
  const first = stages.find(x => x.level !== 'normal')
  if (s.feeds?.total === 0) return { stage: 1, kind: 'in-place', station: 1, label: '去添加订阅源' }
  if (!first) return { stage: 4, kind: 'jump', label: '读日报' }
  return { stage: first.stage, kind: 'in-place' /* 或 'jump'，见下 */, station: STAGE_FIRST_STATION[first.stage], label: LABEL[first.stage] }
}
// 就地型 vs 跳转型：阶段 1/2 就地型（聚焦首站 + 开卡）；阶段 3「进叙事工坊」、阶段 4「读日报」为跳转型
```

```ts
// 2) 快照随 poll 节拍刷新（useHomeMapData.ts）
const LIGHT_ENDPOINTS = ['overview', 'boards', 'today', 'articleStats', 'ingestStats', 'boardHitStats', 'contentCompletion', 'catalogStatus', 'annotations'] as const
let lastRefreshPollSeq = -1

watch(pollSeq, async (seq) => {
  if (seq === lastRefreshPollSeq) return          // 同周期只跑一次
  lastRefreshPollSeq = seq
  for (const key of LIGHT_ENDPOINTS) {
    if (inflight.has(key)) continue              // 节流：同端点不并发
    inflight.add(key)
    try { state[key] = await api[key]() }        // 成功才覆盖
    catch { keepPrevious(key); markStale(key) }  // 失败保留上一份 + 标「数据截至」
    finally { inflight.delete(key) }
  }
  dataAsOf.value = poll.serverTime ?? lastSuccessAt.value
})
// 贵端点（gaps / recommendations / thread-relations 等）仍只在打开对应面板时拉，不进这个循环
```

```ts
// 3) 相机聚焦 + 遮挡处理（cameraRig.ts / sceneRuntime.ts）
function focusStation(id: StationId) {
  const anchor = stationAnchor(id)
  let r = 44
  let phi = state.phi
  for (let i = 0; i < 6; i++) {
    const cam = orbitPosition({ ...state, target: anchor, r, phi })
    if (!occluded(cam, anchor, /* 排除自身站体 */ id)) break
    r = Math.min(RADIUS_MAX, r * 1.25)           // 先退半径
    if (i >= 3) phi = clampPhi(phi + 0.12)       // 再抬仰角
  }
  state.tTarget = anchor; state.tR = r; state.tPhi = phi
  // prefers-reduced-motion → 直接 stepOrbit 到目标（瞬时），否则走既有阻尼
}
```

```ts
// 4) 车流吞吐映射（movers.ts，只改参数）
function applyThroughput(s: Snapshot) {
  const tagLoad = clamp01(s.tagQueue?.pending / 300)
  const embLoad = clamp01(s.embeddingQueue?.pending / 300)
  const ingest = clamp01((s.ingestStats?.total ?? 0) / 500)
  movers.setDensity('trunk-tag', 0.4 + 0.6 * tagLoad)      // 只改 token 数
  movers.setSpeed('trunk-tag', 1.0 - 0.5 * tagLoad)        // 积压时变慢
  movers.setDensity('trunk-embedding', 0.4 + 0.6 * embLoad)
  movers.setDensity('harbor', 0.5 + 0.5 * ingest)
}
// 在 poll 到达时调用一次；不在每帧调用；token 数仍是风格化示意
```

```ts
// 5) 徽章 LOD 与归属（HomeBadgesLayer.vue）
function badgeMode(r: number) { return r >= 260 ? 'dot' : 'full' }   // 远景只出编号点
// 引线：徽章底边 → 建筑锚点投影点；锚点被遮挡时引线缩短但不消失
// 边缘钳制：非默认机位下允许徽章贴建筑而不是贴画面边（现有 48px 安全边 + ±96px 避让保留）
```

## Risks / Trade-offs

- **每帧开销已满，新增美术可能拖垮树莓派** → 只加静态几何并桶 / shader 内分层；三角形与 draw call 增量记入 review；不加全屏半透明层与新增加法混合光晕。
- **相机遮挡处理可能与自由相机打架** → 遮挡退让只在 `focusStation` 路径生效，用户手动拖拽 / 缩放不经过它。
- **快照重拉增加请求量** → 只覆盖轻量端点、同周期至多一次、失败保留旧值；贵端点不进循环。
- **徽章引线在旋转 / 远景下可能更乱** → 远景 LOD 收成编号点，引线在遮挡时缩短；非默认机位不钉边。
- **⑨ 采纳是写操作** → 仅显式点击触发，打开弹窗不触发；忽略走二次确认。
- **主题 token 缺口导致高亮对比度不达标** → 先补 token 再实现（D14），不靠字号巧合。
- **顶栏 N 与坞异常阶段可能对不上** → 两者同源 `stationAlerts()`（D1），验收断言显式核对。

## Migration Plan

无数据迁移、无后端变更、无接口变更；纯前端。`localStorage` 新增 `syntopica-home-dock`（折叠偏好），旧键不变。回滚 = 前端回退到上一版本；折叠偏好键残留无副作用。

## Open Questions

- 「回全景」控件的最终位置与形态（原型画在画布左上角，`ui-design.md` D15 仍为 `open`）。
- 阶段主数字在「拿不到」时是否统一写「拿不到」+「重试」（当前按红线 4 不列、不填 0，状态矩阵已给「读取失败」+「重试」）。
