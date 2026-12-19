<!-- quant-claims: none -->

# rework-home-dock-handle-and-source-jump · 设计

## Context

动机见 `proposal.md`「Why」；行为契约见 `specs/home-pipeline-map/spec.md` 的五条 MODIFIED requirement 与 `ui-design.md`（含 D7 丝滑度口径）。

现状代码事实（实现前必读）：

- **坞栅格**：`HomeForegroundDock.vue` 的 `.dock-track` 是 `grid-template-columns: 56px repeat(4, minmax(0, 1fr))`，`.dock-controls` 占第一列（折叠按钮 + 失败态重试按钮），`.dock-content` 用 `grid-column: 2 / -1`。
- **坞高怎么流到地图**：`HomeMap.vue` 在根元素写 `--home-dock-height: 52px | 200px`（**一步跳变，无过渡**）；坞 `height: var(--home-dock-height)`；地图 `.home-map { height: calc(100% - var(--home-dock-height)) }`。
- **画布 resize 路径（卡顿根因）**：`sceneRuntime.ts` 的 `ResizeObserver(resize)` → `resize()` 每次都 `renderer.setDrawingBufferSize(w, h, dpr)`——这是重分配 WebGL 绘图缓冲；高度跳变一次就触发一次，如果高度改成过渡，回调会每帧触发，变成每帧重分配。
- **内容切换闪烁根因**：`HomeForegroundDock.vue` 用 `<Transition name="dock-view" mode="out-in">` 在摘要条与四格之间切，四格内每格又有 `<Transition name="glass-state">`（`AppGlassSurface.vue` 全局，leave 时 `position:absolute` 叠放）。高度跳变与两层 Transition 同时发生。
- **瓦片不可点**：`HomeDockArticles.vue` 的瓦片是 `<span class="dock-source-tile">`，无 click / tabindex / role；外层 `dock-source-visual` 是 `role="img"`（`role=img` 的子树在可访问树里会被压平——这是改可点时**必须一起处理**的坑）。
- **`open-reading` payload**：`HomeForegroundDock.vue` 的 emit 定义是 `'open-reading': []`（无 payload），`HomeMap.vue` 硬编码 `emit('open-reading', {})`；下游 `pages/index.vue` 的 `ReadingTarget = { feedId?, articleId? }` 与 `FeedLayoutShell.openReading({ feedId })` **已支持** `feedId`——① 站完整卡的「最近文章」行就在用。
- **测试断言**：`HomeForegroundDock.test.ts:319` 断言图标墙零可聚焦控件（改可点后必红）；`:408` 附近有栅格 `grid-template-columns` 的精确断言；`:615` 起有失败态重试在 `dock-controls` 内的用例。

## Goals / Non-Goals

**Goals**
- 把手脱离栅格、四格铺满，坞最小宽度随之下调；坞高数值与折叠偏好存储不变。
- 折叠 / 展开丝滑：高度同步过渡、画布缓冲一次折叠只重分配一次、内容切换不闪。
- 正常源瓦片可点 → 三栏阅读层按源过滤；报错源仍走设置页。
- 全局重试入口仍是全坞唯一，搬到把手旁。

**Non-Goals**
- 不改 ②③④ 格内内容、不改阅读层内部、不动三维场景（见 proposal「明确不做」）。
- 不动 `AppGlassSurface.vue` 的全局 `.glass-state` 过渡（那是站卡在用的，改了会牵连 `HomeStationPanel`）。

## Decisions

### D1. 把手用 `position:absolute` 骑在坞上沿正中，删除 `.dock-controls` 列
- **结论**：`.dock-track` 改为 `repeat(4, minmax(0, 1fr))`；新增 `.dock-handle`（absolute，`top: -10px; left: 50%; transform: translateX(-50%)`，玻璃底、上圆下方），内含折叠按钮 + 失败态重试按钮；`.dock-content` 不再需要 `grid-column`。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`
- **取舍**：否决「把手留在栅格里但居中」——四格是 `1fr` 无缝铺满，中间放按钮要么压内容要么吃一条横带；用户已拍板删列（intent G1）。否决「放 02/03 之间的竖分隔」——会挤压 ② 引擎卡或 ③ 首行。

### D2. 坞高与地图高各自 CSS `height` 过渡，同一条曲线同步
- **结论**：坞 `.foreground-dock { transition: height var(--duration-base) var(--ease-spring) }`；地图 `.home-map` 同样过渡。两边声明完全相同，浏览器同一帧起同一条曲线，200ms 内同步走完。`--home-dock-height` 变量本身仍只取 52 / 200 两值（偏好存储与 spec 数值不变）。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`、`front/app/features/home/components/HomeMap.vue`
- **取舍**：否决「保持瞬切」——用户实机明确反馈卡顿与闪烁，且 spec 已按此改道（MODIFIED「前景坞：四阶段串行条」）。否决「用 `transform: scaleY` 或 `max-height` 过渡」——`scaleY` 会把四格内容拉伸变形；`max-height` 过渡曲线不线性、且 `calc(100% - var(...))` 的地图高没法用 `max-height` 同步。

### D3. 画布缓冲重分配节流：过渡期间只改 CSS 尺寸，稳定后重分配一次
- **结论**：`sceneRuntime.ts` 的 `resize()` 拆两步——① 每次回调**同步**更新 cssW/cssH、`city.setAspect(w/h)`、`updateFocusLens()`（既有 `cameraRig.test.ts` 要求 resize 后立刻能读 aspect / 投影）；② **只有 `renderer.setDrawingBufferSize` 走节流**：连续两次 rAF 读到相同尺寸且 dpr 相同才调一次；首次分配与 context restore 同步一次（`useHomeScene.test.ts` 要求）。`transitionend` 未采用——rAF 稳定判据已覆盖过渡结束与减动效瞬切，少一个需清理的全局监听。
- **落点**：`front/app/features/home/scene/sceneRuntime.ts:resize`
- **取舍**：否决「过渡期间每帧 `setDrawingBufferSize`」——这正是卡顿根因（GPU 侧重分配）。否决「`ResizeObserver` 外层加固定 debounce（如 100ms）」——窗口拖拽缩放时会让画布尺寸落后用户动作 100ms，手感变差；rAF 稳定判据对拖拽是逐帧跟、对过渡是结束后一次。过渡中间画布 CSS 高度连续变而缓冲不变，画面在 200ms 内被轻微拉伸——可接受（见 Risks）。

### D4. 内容切换：高度与内容**并行**起步，`out-in` 挡内容叠放
- **结论**：`collapsed`（驱动高度）与 `requestedCollapsed`（驱动内容）在同一个 `watch` 里同步翻转，**不等** `@after-leave`。坞高 / 地图高与 `dock-view` 各走同一条 200ms 曲线同时起步。内容层保留 `<Transition mode="out-in">`——旧内容完全离场才挂新内容，天然不会出现骨架叠新内容；这与高度何时变无关。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`、Scenario「折叠有过渡且不动画高度」
- **取舍**：否决「高度与内容同时过渡但不设 out-in」——那才是闪烁根因（骨架 `position:absolute` 叠放）。**否决初版「`@after-leave` 后再翻高度」的串行方案**：首次实机 trace（`ui-verification/report.md` A-3）发现 Vue 的离场超时兑底会把两次过渡排成叠加，高度 `start/end` 同毫秒跳变——串行在慢机器上反而放大不丝滑，故改并行。否决「改全局 `.glass-state` 让它更快」——那是 `AppGlassSurface` 的公共过渡，站卡在用（Non-Goal）。

### D5. 瓦片从 `<span>` 改为 `<button>`，`role="img"` 容器降为 `role="group"`
- **结论**：`HomeDockArticles.vue` 正常源瓦片改为 `<button type="button">`（可访问名 = 源名，带 `data-feed`），`@click` 发 `open-reading` 事件带 `{ feedId }`；待修托盘里的报错源仍是 `<span>`（只 hover，不进 tab 序列）。**同时把外层 `dock-source-visual` 的 `role="img"` 改为 `role="group"` 并保留 `aria-label` 汇总**——`role=img` 会把子树压平成一张图，里面的按钮在可访问树里消失，等于白加。
- **落点**：`front/app/features/home/components/HomeDockArticles.vue`、Scenario「正常源瓦片点开按源过滤的阅读层」
- **取舍**：否决「`<span role="button" tabindex="0">`」——键盘 Enter/Space 要手写，`<button>` 白送。否决「保留 `role=img`、把按钮挪到容器外」——破坏现有布局，且 spec 要求汇总 `aria-label` 在容器上。`role="group"` + `aria-label` 保留汇总语义。

### D6. `open-reading` 事件带 payload，三层透传，下游零改
- **结论**：`HomeForegroundDock.vue` emit 改 `'open-reading': [{ feedId?: string }]`；`HomeDockArticles.vue` 新增 `emit('open-reading', { feedId })` 并由 `HomeForegroundDock` 透传；`HomeMap.vue` 的 `@open-reading="emit('open-reading', $event)"`。`pages/index.vue` → `HomeReadingLayer` → `FeedLayoutShell.openReading({ feedId })` **不动**。
- **落点**：`front/app/features/home/components/HomeMap.vue`、Scenario「从坞瓦片进入时按源过滤」
- **取舍**：无备选：下游 `openReading({ feedId })` 已是既有能力（① 站卡「最近文章」行在用），另造一条路径违反 spec「入口四个且打开同一层」。

### D7. 失败期间瓦片 `disabled`
- **结论**：`HomeDockArticles.vue` 瓦片 `:disabled="failed"`（`failed` 由 `HomeForegroundDock` 传入，既有 prop）。失败期间旧快照保留、瓦片变灰不可点，点不了就不发请求。
- **落点**：`front/app/features/home/components/HomeDockArticles.vue`
- **取舍**：否决「失败期间仍可点」——`openReading` 会发 `GET /api/articles?feed_id=`，首屏端点全失败时再发请求只会再失败一次，且与「读取失败时格按钮 disabled」的既有口径不一致。

### D8. 坞最小宽度 1016 → 960
- **结论**：`.dock-track { min-width: 960px }`（56 + 4×240 → 4×240）。`layout.md` 登记的坞解剖同步改。
- **落点**：`docs/reference/standard/frontend/layout.md`
- **取舍**：无备选：spec 写死每格 ≥240px，四格 ×240 = 960 是下限。

## 核心逻辑（伪代码）

### 折叠 / 展开时序（D2 + D4）

```
状态：requestedCollapsed ← 用户点把手 / localStorage 偏好（驱动内容层 v-if）
      collapsed ← 同一 watch 同步翻转（驱动 --home-dock-height / .is-collapsed）

折叠（false → true，同帧）：
  collapsed ← true            # 坞高 / 地图高 height 过渡起步（200ms）
  requestedCollapsed ← true   # 四格 leave 起步；摘要条等 out-in 离场完才挂

展开（true → false，同帧）：
  collapsed ← false           # 先放高（与内容同时起步）
  requestedCollapsed ← false  # 摘要条 leave → 四格 enter

两者不串行等待：高度不等内容离场。out-in 保证旧内容离场完才挂新内容，无叠放。
减少动效（prefers-reduced-motion: reduce）：CSS transition: none，高度瞬切，逻辑不变。
```

### 画布缓冲重分配节流（D3，`sceneRuntime.resize`）

```
resize():                                 # ResizeObserver 回调，每次都跑（同步部分）
  (w, h) ← (container.clientWidth, container.clientHeight)
  if w < 1 or h < 1: return
  # 同步：aspect / 透镜每帧都跟 CSS 尺寸（cameraRig.test.ts 要求 resize 后立刻可断言）
  cssW, cssH ← w, h; city.setAspect(w / h)
  if 尺寸较上次 commit 变了: updateFocusLens()
  if 尚未分配缓冲（首帧）: applyDrawingBuffer(); return   # 同步，一次
  if (w, h, dpr) == applied 三元组: return
  pendingSize ← (w, h)
  if 没有 rAF 在排队: rAF(commitIfStable)

commitIfStable():
  (w, h) ← (container.clientWidth, container.clientHeight)
  if (w, h) != pendingSize:              # 尺寸还在变（拖拽 / 过渡中）
    pendingSize ← (w, h); rAF(commitIfStable); return
  # 连续两帧读到相同尺寸 = 稳定
  applyDrawingBuffer()                   # 只调一次 renderer.setDrawingBufferSize
onContextRestored(): applyDrawingBuffer()  # 同步补一次（useHomeScene.test.ts 要求）
```

拖拽窗口：每帧尺寸都不同 → 不 commit；手一停下一帧即稳定 → 立即 commit（无固定 debounce 延迟）。
高度过渡（200ms）：每帧尺寸都不同 → 不 commit；过渡结束 → 一次 commit。
一步跳变（减少动效）：回调时尺寸已稳定 → 下一帧 commit 一次。

### 瓦片点击分流（D5 + D6 + D7）

```
HomeDockArticles 模板，对每个 feed in 正常源（refreshStatus != error）：
  <button type="button" :disabled="failed" @click="emit('open-reading', { feedId: feed.id })">

对每个 feed in 报错源（refreshStatus == error，待修托盘内）：
  <span>  # 无 tabindex、无 click；只有 AppTooltip hover 明细

事件链：HomeDockArticles --open-reading({feedId})--> HomeForegroundDock --open-reading($event)--> HomeMap --open-reading($event)--> pages/index.vue → FeedLayoutShell.openReading({ feedId })
  （最后两跳是既有能力，不动）
```

### 失败态重试（D1 的一部分）

```
.dock-handle 内：
  <AppButton v-if="failed" aria-label="读取失败，重试" @click="emit('retry')">   # 全坞唯一
  <AppButton aria-expanded=!collapsed aria-label=折叠/展开 @click=toggle>
四格内：不渲染任何「重试」（既有例外：引擎卡「没拿到」+「重试」不动）
```

## Risks / Trade-offs

- [过渡中间画布被轻微拉伸（缓冲没跟 CSS 高度走）] → 200ms 内、高度只差 148px、画面内容是等距地图，肉眼不可辨；验收用 agent-browser 录 trace 看长帧，不靠肉眼。
- [减少动效下 `transitionend` 不触发] → 已不使用 `transitionend` 作判据：rAF 连续两帧稳定判据在减动效瞬切时下一帧即 commit 一次（`sceneRuntime.test.ts`「一次性跳变稳定后 1 次」锁住）。
- [`role="img"` → `role="group"` 改动影响既有测试的 `aria-label` 断言] → 汇总 `aria-label` 原文保留在容器上，`HomeForegroundDock.test.ts` 里按 `role=img` 查的断言要改成按 `role=group` 查；属预期改动，不是回归。
- [既有测试 `:319`「图标墙零可聚焦控件」必红] → 按 ui-design Acceptance 改断言：正常源瓦片可聚焦、待修托盘与「+N」不可聚焦。
- [`city.setAspect` / `updateFocusLens` 时机] → 与实现一致：`resize()` 同步更新（不节流），只有 `setDrawingBufferSize` 节流；`updateFocusLens` 仍在 `sizeChanged` 判定内，逻辑顺序不变。

## Migration Plan

纯前端，无数据迁移、无后端改动。部署即生效；回滚 = revert 这几个文件。折叠偏好 `localStorage['syntopica-home-dock']` 键与值不变，无需清。

## Open Questions

无。
