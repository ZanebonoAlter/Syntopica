
## sceneRuntime resize 节流与既有相机测试约束（impl 前必读）
<!-- goal: G1 -->

1) `front/app/features/home/scene/sceneRuntime.ts:resize()` 目前同步 `renderer.setDrawingBufferSize(w,h,dpr)` + `city.setAspect(w/h)` + `if(sizeChanged) updateFocusLens()`，ResizeObserver 直接绑它（`const ro = new ResizeObserver(resize)`），`watchDpr()` 和 `onContextRestored()` 也调 `resize()`。
2) 关键约束（保持既有测试绿，别改这两个文件）：
   - `front/app/features/home/scene/cameraRig.test.ts:214-300` 同步调用 `runtime.resize()` 后立刻断言 `camera.aspect/zoom` 与投影（`expectFits()`）。→ `resize()` 必须**同步**更新 cssW/cssH、`city.setAspect(w/h)`、`updateFocusLens()`；只有 `setDrawingBufferSize` 可以延后。
   - `front/app/features/home/scene/useHomeScene.test.ts:400-404` 派发 `webglcontextrestored` 后**同步**断言 `setDrawingBufferSize` 调用数 = 之前 +1。→ `onContextRestored` 路径要立即 `applyDrawingBuffer()`（同步），不能只排 rAF。
   - 该文件用 `vi.useFakeTimers({ toFake: ['requestAnimationFrame','cancelAnimationFrame','performance'] })` + `vi.advanceTimersToNextFrame()`。
   - `cameraRig.test.ts` 里 `setDrawingBufferSize(){}` 是空实现；`useHomeScene.test.ts` 用 `mocks.setDrawingBufferSize = vi.fn()`，mock `WebGLRenderer` 类；两者都靠 `vi.spyOn(HTMLCanvasElement.prototype,'getContext')` 返回 `{}` 当 webgl2。
3) 建议实现：`resize()` 读尺寸→同步 setAspect/updateFocusLens；`appliedW/H/Dpr` 未分配时立即 `applyDrawingBuffer`（首帧 + context restore）；否则 `scheduleBufferCheck()`（rAF 循环：连续两次 rAF 读到相同尺寸且 dpr 相同才 `applyDrawingBuffer`，否则继续下一帧）；`document` 上监听 `transitionend`（`propertyName === 'height'` 且 `target.contains(container)`）→ 下一帧直接 apply 并取消等待循环；`dispose()` 清 rAF 与监听。
4) 测试环境是 happy-dom（vitest.config.ts environment:'happy-dom'），rAF 需 fake timers；新 `sceneRuntime.test.ts` 可 mock `./buildCity` 返回假 city（setAspect/projectStations/updateCamera/applyHour/animate/dispose ∅）省时间。

**引用**：front/app/features/home/scene/sceneRuntime.ts:resize、front/app/features/home/scene/cameraRig.test.ts:214、front/app/features/home/scene/useHomeScene.test.ts:400

<!-- pinned 2026-12-17T04:05:07Z -->

## 坞把手/瓦片实现约束：primitives-contract 计数与既有测试落点
<!-- goal: G1 -->

1) `front/app/components/ui/primitives-contract.test.ts` 硬约束（我改这些文件时必须不破）：
   - `HOME_DOCK_FILES`（含 HomeForegroundDock.vue / HomeDockArticles.vue）断言 **零裸 `<button`、零 `transition-all`** → 任务 3.1 说的「瓦片改 `<button type="button">`」不能写字面 `<button>`，要改用 `AppButton`（`size="sm" variant="ghost" icon-only`，根元素 UButton 渲染 `<button type="button">`，`class="dock-source-tile"` 可透传；ui-design.md「Component Reuse」表也是写 AppButton）。
   - `PILOT_FILES_WITH_NO_LITERAL_Z` 含 HomeForegroundDock.vue / HomeMap.vue：**禁止字面量 `z-index: <数字>`**（正则 `/z-index\s*:\s*-?\d+/`）→ `.dock-handle` 不能写 `z-index: 2`；可行做法：把 `.dock-handle` 放在 `.dock-scroll` **之后**（同为定位元素按树序压在内容之上；`.dock-stage` 因 `container-type:inline-size` 建 stacking context）。或绑 `:style="{ zIndex: Z_INDEX.* }"`（内联绑定放行）。
   - 试点文件禁止字面量时长（`transition: height var(--duration-base) var(--ease-spring)` 用 token 没问题）。
2) 既有 `HomeForegroundDock.test.ts` 要改的断言：`:233/:246` 与 `:615` 用的 `[data-testid="dock-controls"]` → 改 `[data-testid="dock-handle"]`；`:319` `expect(visual.findAll('button, a, [tabindex="0"]')).toHaveLength(0)` → 改「正常瓦片可聚焦、待修托盘图标与 +N 不可聚焦」；`stage(1).get('[role="img"]')` 两处（`报错源抽离到待修托盘`、`有 favicon 的源先展示`）→ 改 `[role="group"]`，而 `静息态四格只有格头动作...` 里 `expect(stage(id).findAll('[role="img"]').length).toBeGreaterThan(0)` 对 stage 1（3 个正常源、无报错）会失去 role="img"（要改成 stage 1 断 group）；`折叠只过渡透明度与位移，不动画高度...` 里 `expect(css).not.toMatch(/transition(?:-property)?\s*:[^;{}]*\b(?:height|all)\b|transition-all/)` 与新的 height 过渡冲突，必须改。
   - `:408` 附近是 `columns(selector)` helper（在「引擎卡结构守卫」it 内部定义），并没有 `.dock-track` 的既有断言；任务 1.1 说的「栅格断言改」要新增。
3) **VTU 默认把 `<Transition>` stub 成 `transition-stub`（不触发 @after-leave/@before-enter）**：所以 `collapsed` 若只在 `@after-leave` 里翻转，默认 mount 的测试里点折叠不会让 `is-collapsed`/tooltip placement 变；要测真时序/折叠后状态得 `global: { stubs: { transition: false } }`（HomeMap.test.ts:310 有先例），并配 `vi.useFakeTimers({ toFake: ['requestAnimationFrame','cancelAnimationFrame'] })`：Vue onLeave 走 `nextFrame`（2 次 rAF），happy-dom 计算 transition 时长为 0 → `whenTransitionEnds` type=null → 第 2 个 rAF 内 resolve → after-leave 触发。减少动效用 `usePreferredReducedMotion()`（happy-dom 下返回 no-preference）。
4) `HomeMap.test.ts` 把 `sceneRuntime` 整体 mock（`getSceneCameraControls/createSceneRuntime`），且 `AppTooltip` stub 成 `<span><slot/></span>`；`HomeMap.vue` 里 `@open-reading="emit('open-reading', {})"` 要改透传 `$event`；`HomeForegroundDock.vue` 的 `stageAction` 里 `emit('open-reading')` 要补 `{}`（新 emit 签名 `[{ feedId?: string }]`）。
5) 下游已支持 feedId（无需改）：`front/app/pages/index.vue:11,48` ReadingTarget → `HomeReadingLayer` → `FeedLayoutShell.vue:330 openReading({feedId,articleId})`。

**引用**：front/app/components/ui/primitives-contract.test.ts、front/app/features/home/components/HomeForegroundDock.test.ts、front/app/features/home/components/HomeMap.test.ts

<!-- pinned 2026-12-17T04:05:07Z -->

## ui-design-gate 阻断：design.md 缺「核心逻辑（伪代码）」节
<!-- goal: G1 -->

本 change（ui-impact: major / ui-approval: approved）在 implementation 阶段被 `ui-design-gate` 硬阻断：`reasonCode: ui-pseudocode-missing`（events.db id 205879）。判据在 `.pi/extensions/lib/ui-design-gate.ts:readPseudocodeSection()`：`design.md` 必须有 `## 核心逻辑（伪代码）` 二级标题，节内 ≥3 行实质内容，或 `N/A：<非空理由>`。当前 `openspec/changes/rework-home-dock-handle-and-source-jump/design.md` 没有这一节 → 实现子线程对 `front/**` 的任何 edit/write 都会被阻断（change 目录内的写入放行，shell 通道不在门禁覆盖范围，属既有边界，不许用来规避）。修复：主线程在 design.md 追加该节（把 D1–D8 落成伪代码即可）；之后实现才能继续。

**引用**：openspec/changes/rework-home-dock-handle-and-source-jump/design.md、.pi/extensions/lib/ui-design-gate.ts:readPseudocodeSection

<!-- pinned 2026-12-17T04:05:07Z -->
