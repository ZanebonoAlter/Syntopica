# review · rework-home-dock-handle-and-source-jump

## 范围

审了 `rework-home-dock-handle-and-source-jump` 的代码实现（8 个文件：`HomeForegroundDock.vue` / `HomeDockArticles.vue` / `HomeMap.vue` / `scene/sceneRuntime.ts` 及四个测试文件），对照 `specs/home-pipeline-map/spec.md` 五条 MODIFIED requirement、`design.md` D1–D8 + 伪代码节、`tasks.md` §1–§5、`ui-design.md` Layout Contract 与 D7 丝滑度口径。D2（坞与地图 `height` 过渡声明一字不差、同一 timing）、D3（所有 `resize()` 调用方都走节流；首次分配与 context restore 同步一次；`dispose()` / context lost 取消 rAF；无「尺寸变 dpr 没变 → 不 commit」漏判）、D4（`watch` 同步翻转 `collapsed`，out-in 挡叠放）、D5（`role="group"` + `aria-label` 原文保留；全仓无按 `role="img"` 查 `dock-source-visual` 的残留）、D6（`{ feedId }` 四跳透传不丢，「读文章」补的 `{}` 与改前 `HomeMap` 硬编码 `{}` 等价，`FeedLayoutShell.openReading` 解构 `feedId ?? null`）、D8（`960px`、`repeat(4, minmax(0, 1fr))`、`56px` / `dock-controls` 零残留）逐条核过，均兑现。受影响测试实跑 9 文件 220 例全绿（`HomeForegroundDock` / `HomeDockArticles` / `HomeMap` / `sceneRuntime` / `cameraRig` / `useHomeScene` / `primitives-contract` 等，`--maxWorkers=2`）。两处「写了但没生效」是实测抓到的（R-1 画布盖住把手、R-2 box-shadow 过渡被简写覆盖），不是读代码猜的。

> 格式说明：brief 模板写 `状态：open`，但 `scripts/harness/review-trace.sh:48` 的 `STATUS_RE` 只认五值封闭词（待处理 / 已修复 / 已采纳 / 已驳回 / 误报丢弃），故状态行统一写 `- **状态**：待处理`。

### R-1 2026-12-17【High】把手伸进画布的 10px 被 `.home-canvas-host`（z-index 1）盖住：上半截不可见、点不到

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.vue:144-162`（`.dock-handle` 模板）、`:271-273`（`position:absolute; top:-10px`）；`front/app/features/home/components/HomeMap.vue:412-413`（`.home-canvas-host` 内联 `zIndex: Z_INDEX.homeCanvas` = 1）、`:502-507`（`.home-map` 无 stacking context）；`front/app/components/ui/AppGlassSurface.vue:20,28`（`backdrop-filter` 把坞根建成 z-index auto 的 stacking context）；`front/app/components/ui/layout-contract.ts:20`
- **问题**：契约（spec「前景坞：折叠竖条补动态说明」/ D1 / ui-design Layout Contract「把手条 32×20 上圆下方、`top:-10px` 骑上沿」）只兑现了一半。绘制顺序：坞根因 `backdrop-filter` 成为 z-index auto 的 stacking context，整体排在 root 层级 0；画布宿主 `position:absolute; z-index:1` 排在它之上。把手向下 10px 在坞内、向上 10px 伸进 `.home-map` 区域——伸进去的那 10px（含 `border-radius: 8px 8px 0 0` 的上圆角、上边框、chevron 与重试图标的上半）全部被画布盖住，命中测试也落到画布。失败态的「读取失败，重试」按钮同样上半点不到。`ui-verification/report.md` A-1 判 pass 只量了 `getBoundingClientRect`（把手顶 691 = 坞顶 700 − 10），没查绘制顺序与 `elementFromPoint`；它自己的截图其实已经拍出裁切。
- **证据**：agent-browser 实测部署版（`http://localhost:5100/`，1440×900，已确认 `backend-go/frontend/_nuxt/*.css` 含 `.foreground-dock.foreground-dock`）：`handle [691,711]`、按钮 `[693.5,709.5]`、坞顶 700、画布宿主底 700；`getComputedStyle`: host `zIndex 1 / absolute`，dock `zIndex auto / absolute / backdrop-filter blur(24px) saturate(1.4) / overflow visible`（不是 overflow 裁切，是层级）；`document.elementFromPoint(720, 693)` = `CANVAS`，`(720, 695.5)`（按钮上半）= `CANVAS`，`(720, 707.5)`（按钮下半）= 按钮 svg。把 `ui-verification/01-open-1440.png` 裁 (620,670)-(820,730) 放大 5 倍：把手只剩坞顶线以下的 11px，chevron 上缘被坞顶线切平。
- **建议**：z-index 必须挂在 stacking context 根 `.foreground-dock`（`AppGlassSurface` 根）上——内联 `:style="{ zIndex: Z_INDEX.<档> }"`（`PILOT_FILES_WITH_NO_LITERAL_Z` 放行内联绑定，`HomeMap.vue:413` 是先例），档位须 > `homeCanvas(1)`；是否要连带高于 `homeBadges(2)` / `homeStationPanel(3)`（挂 `header 900` 会让坞体也压过伸到坞区的站卡）由主线程定，建议在 `layout-contract.ts` 加一档 `homeDock` 留痕。**只给 `.dock-handle` 加 z-index 无效**（它在坞的 stacking context 里，出不去）——ui-review U-3 建议的「把手节点前移 + `.dock-handle` 挂 `zIndex`」只解决 tab 序，解决不了本条，两条要合并处置。补证：A-1 加 `elementFromPoint(坞顶 − 5px)` 必须落在把手/按钮；`HomeForegroundDock.test.ts` 或 `HomeMap.test.ts` 加一条结构守卫（坞根内联 zIndex 数值 > `Z_INDEX.homeCanvas`）。

### R-2 2026-12-17【Medium】坞的 `transition` 简写把 `AppGlassSurface` 的 box-shadow 过渡整个覆盖掉

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.vue:253-255`（`.foreground-dock.foreground-dock { transition: height … }`，注释「提高权重，不被 AppGlassSurface 的 box-shadow 过渡覆掉」）；`front/app/components/ui/AppGlassSurface.vue:28`（`transition: box-shadow var(--duration-fast) var(--ease-standard)`）、`:46`（`@media (hover:hover) .app-glass-surface:hover { box-shadow: var(--shadow-strong) }`）；`tasks.md:9`（2.1「坞侧用双类权重，避免被 box-shadow 过渡按源码顺序盖掉」）
- **问题**：`transition` 是简写属性，`.foreground-dock.foreground-dock`（特异度 0,3,0）压过 `.app-glass-surface[data-v]`（0,2,0）后，`transition-property` 只剩 `height`——玻璃外壳自己的 hover 阴影动效在坞上丢了：鼠标进出坞时 `box-shadow` 从 `--glass-shadow` 到 `--shadow-strong` 由 120ms ease 变成瞬跳。brief 第 6 点担心的正是这个；tasks 2.1 与代码注释都以为只压了高度，实际把 box-shadow 一起清掉了。`.home-map` 不是玻璃外壳，无此问题；`::before` 的 opacity 过渡在伪元素上，未受影响。
- **证据**：agent-browser 实测 `getComputedStyle(.foreground-dock).transitionProperty = "height"`（0.2s）；同页 `.app-glass-surface.home-control-bar` 为 `"box-shadow"`（0.12s）。
- **建议**：改成 `transition: height var(--duration-base) var(--ease-spring), box-shadow var(--duration-fast) var(--ease-standard);`（减动效块保持 `transition: none`），`HomeMap.test.ts:471-477` 的「一字不差」断言相应改成比对 height 那一段；注释与 tasks 2.1 改成「合并而不是覆盖」。

### R-3 2026-12-17【Medium】D7「失败期间瓦片 disabled」是死代码：`failed` 为真时 `HomeDockArticles` 根本不挂载

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.vue:214`（`v-else-if="!failed && (…)"` 包住整个 `.dock-stage-metric`）→ `:215-216`（`<HomeDockArticles :failed="failed">`）；`front/app/features/home/components/HomeDockArticles.vue:12`（`failed?` prop）、`:61`（`:disabled="failed"`）、`:156-163`（`.dock-source-tile:disabled` 整块 + 注释「读取失败期间旧快照保留但不可点」）；`front/app/features/home/components/HomeDockArticles.test.ts:102-109`（孤立挂载传 `failed: true`）；`design.md:63-67`（D7「失败期间旧快照保留、瓦片变灰不可点」）；`tasks.md:16`（3.1 把 `:disabled="failed"` 列为交付物）；`ui-design.md:108`（「失败期间旧快照保留（不清空），瓦片 disabled」）
- **问题**：父模板在 `failed` 时走 `v-if="stage.loading"` → 骨架 / `v-else-if="stage.problem && !failed"` → 跳过 / `v-else-if="!failed && …"` → 跳过，链尾没有 `v-else`，`.dock-stage-metric` 整个为空——`HomeDockArticles` 只在 `!failed` 时存在，`:disabled="failed"` 恒为 false，prop、`disabled` 样式、单测三者都在测一条集成里不可达的分支。真实行为是「失败态不画主视觉」（符合 delta spec「读取失败…不画主视觉、格按钮 disabled」），与 D7 / tasks 3.1 / ui-design 108 的「旧快照保留 + 瓦片变灰」相反。ui-review 已从原型契约侧立 U-2【Medium】，本条是同一分歧的代码侧：四份制品与代码五者说法不一，实现者按 delta spec 做了，但 design/tasks/ui-design 没同步。
- **证据**：读代码（模板链 `HomeForegroundDock.vue:209-216`）；既有用例 `HomeForegroundDock.test.ts:636` 在 failed 态断言零 `[role="img"]`，若 `HomeDockArticles` 仍挂着，其 `role="group"` 容器不会被该断言抓到，所以没有测试能证明「failed 时瓦片还在且 disabled」——因为它不在。
- **建议**：主线程二选一并五处对齐——(a) 按 delta spec「不画主视觉」：删 `failed` prop / `:disabled` / `:disabled` CSS / `HomeDockArticles.test.ts:102-109`，D7 改写为「失败期间父级不渲染瓦片，无需 disabled」，处置 U-2 为按 spec 驳回；(b) 按 ui-design 108「旧快照保留 + 瓦片 disabled」：改 `HomeForegroundDock.vue:214` 让 `failed` 时 ① 格仍挂 `HomeDockArticles`，D7 才真正生效，并补一条 failed 态的集成用例（瓦片在、`disabled`、点击不发 `open-reading`）。不建议维持现状：死绑定 + 绿测试会给后来人「D7 已接线」的假象。

### R-4 2026-12-17【Low】design.md D3 伪代码与实现相反（`setAspect` 时机），照伪代码回改会打红 `cameraRig.test.ts`

- **状态**：已修复
- **位置**：`openspec/changes/rework-home-dock-handle-and-source-jump/design.md:44`（D3 结论「`city.setAspect` 同步跟缓冲走…可在稳定后再更新一次」）、`:93-118`（伪代码把 `city.setAspect(w / h)` 放在 `commitIfStable` 里）、`:143`（Risks「`transitionend`…时序钩子里要监听」）、`:146`（「`resize()` 里 `setAspect` 与 `setDrawingBufferSize` 同在『稳定后』那一组调用」）；实现 `front/app/features/home/scene/sceneRuntime.ts:198-222`（`resize()` 每次回调同步 `city.setAspect` + `updateFocusLens`，只有 `setDrawingBufferSize` 延后）；`tasks.md:10`（2.2 已写明「既有 cameraRig.test.ts 要求同步」）
- **问题**：实现走的是 explore-findings 的方案（aspect / 透镜每帧跟 CSS 尺寸，缓冲稳定后再分配），这是对的——`cameraRig.test.ts:214-300` 同步调 `runtime.resize()` 后立刻断言 `camera.aspect`，按 design 伪代码把 `setAspect` 挪到 rAF 之后会红。但 design 的 D3 结论、伪代码、Risks 三处仍是被否决的版本，`transitionend` 判据也写了却没采用（rAF 稳定判据已足够）。三件套对照时 design ↔ diff 这一对对不上。另 `applyDrawingBuffer`（`:149-164`）末尾再调一次 `city.setAspect` / `updateFocusLens` 与 `resize()` 同尺寸重复，幂等无害但容易让人误以为 aspect 跟缓冲走。
- **证据**：`sceneRuntime.test.ts`「resize 同步更新宽高比与投影尺寸，不等缓冲重分配」用例与 design 伪代码互斥；实跑 5/5 绿。
- **建议**：design D3 结论 / 伪代码 / Risks 改成「`resize()` 同步更新 cssW/H + `setAspect` + `updateFocusLens`；仅 `setDrawingBufferSize` 走连续两帧稳定判据；首分配与 context restore 同步」，删 `transitionend` 字样或注明「未采用，rAF 判据已覆盖」；可选删 `applyDrawingBuffer:161-162` 两行冗余。

### R-5 2026-12-17【Low】测试标题写的是被 D4 否决的串行方案

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.test.ts:696`（`it('折叠有高度过渡但只在内容离场后收高；…')`）vs `:775`（`it('折叠高度与内容并行；out-in 不叠骨架…')`）
- **问题**：「只在内容离场后收高」正是 D4 取舍段否决的首版串行方案（`ui-verification/report.md` A-3 trace 失败）；该用例体本身只断言 CSS 声明与持久化，与标题无关。标题会误导后来人以为高度仍等 `@after-leave`。
- **建议**：改为「折叠有高度过渡且与内容并行起步；摘要条零数字并持久化」。

### R-6 2026-12-17【Low】`theming.md:149`「登记在册的唯一例外」已不成立：坞 / 地图的 `height` 过渡没在规则处登记

- **状态**：已修复
- **位置**：`docs/reference/standard/frontend/theming.md:149`（「动画只用 transform / opacity，MUST NOT 动画布局属性…登记在册的唯一例外：日报 Peel 翻页」）、`:148`（「MUST NOT 逐组件写 `motion-reduce:` 分支」，全局 0.01ms 兜底）；实现 `HomeForegroundDock.vue:254-255,481-482`、`HomeMap.vue:505-506,553-555`；登记现状 `docs/reference/standard/frontend/layout.md:287`（change 行里提到「坞高改为同步 height 过渡」）
- **问题**：brief 称 `height` 是「经 spec 改道的登记例外」，但登记只落在 layout.md 的 change 行，规则所在处仍写「唯一例外」——标准文档自相矛盾，后来人按 theming.md 读会判坞 / 地图违规。另：本次为 `height` 过渡新增 / 扩展了两处 `@media (prefers-reduced-motion: reduce) { transition: none }`（坞文件原有一块、HomeMap 新增一块），与 `main.css` 的全局 0.01ms 兜底重复；tasks 2.1 明写要加，属设计选择，但与 :148 的口径没对齐。
- **建议**：theming.md:149 补「例外二：首页前景坞与地图的同步 `height` 过渡（仅 `.foreground-dock` / `.home-map` 两处，见 layout.md 坞解剖）」；:148 补一句「需要把全局兜底没压到的属性显式 `transition: none` 时允许」，或删掉两处冗余块（主线程定，二选一）。

### R-7 2026-12-17【Low】折叠偏好在首帧后才生效：带 collapsed 偏好进页面会播一段 200→52 的高度过渡，并多分配一次绘图缓冲

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.vue:39`（`requestedCollapsed = ref(collapsed.value)` 初值恒为 false）、`:43-47`（`onMounted` 才读 `localStorage`）；`front/app/features/home/components/HomeMap.vue:70`（`dockCollapsed = ref(false)`）；`HomeForegroundDock.vue:254-255`（新增 `transition: height` 让原本的瞬切变成动画）
- **问题**：改前同一时序也存在（首帧 200px、挂载后瞬切到 52px），但 D2 加了过渡后，每次带偏好加载都会播 200ms 折叠动画；画布缓冲先按 200 坞高同步首分配，过渡稳定后再分配一次——不是用户触发的「一次折叠」，却多一次 GPU 重分配。spec「折叠偏好持久化」终态满足，ui-verification 2.4 只测了点击折叠，所以没抓到。
- **证据**：agent-browser：`localStorage.syntopica-home-dock = collapsed` 后重载，坞首次出现时 class 已含 `is-collapsed`、shell `--home-dock-height = 52px`，但 `getBoundingClientRect` 高 200 / 地图 700；约 1s 后才 52 / 848（headless 不出中间帧，非 headless 用户会看到动画）。
- **建议**：client 端在 setup 同步读偏好（`import.meta.client` 守卫避免 SSR 水合不一致；键与值不变，不碰 N2），让首帧就是 52px；或首帧不挂 height 过渡、挂载后再启用。

### R-8 2026-12-17【Low】被保留的「非 failed 逐格 problem + 重试」路径没有回归测试锁住；tasks 4.1 的保留理由只对 ② 成立

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.vue:210`（`stage.problem && !failed`）；`front/app/features/home/components/HomeForegroundDock.test.ts:643-648`（只有 failed 态零 `.dock-problem` 的反向断言，没有 `snapshotFailed:false + errors.articles` 的正向用例）；`tasks.md:24`（4.1 以主 spec `:724` 为「既有契约」）
- **问题**：`&& !failed` 改动了一条既有路径（①③④ 单端点失败、poll 已对账 → `.dock-problem`「X 读取失败」+ 文本「重试」），读代码确认未被误伤（`failed` 为假时条件退化为原 `stage.problem`），但没有任何测试锁它。且 `:724` 是「顶栏控制条」requirement 下的 scenario（`openspec/specs/home-pipeline-map/spec.md:720-724`），只要求「② 打标格『读取失败』+『重试』」——实现里 ② 走的是 `HomeDockTagging` 引擎卡「没拿到 + 重试」（在 `v-else-if="!failed && (… || stage.stage === 2 …)"` 内，未受本次影响），①③④ 的 `.dock-problem` 重试并不由 `:724` 背书，反而与 ui-design D2「四格内不得各自出现重试」冲突。ui-review 已立 U-1【High】，本条不重复展开，只指出 tasks 4.1 的依据不准确、留给主线程裁定。
- **建议**：主线程裁定去留；无论去留补一条 `errors: { articles: '加载失败' }, snapshotFailed: false` 的用例——保留则断言 ① 格出 `.dock-problem` 且含「重试」、把手无重试；删除则断言零 `.dock-problem`。tasks 4.1 的理由改成「①③④ 逐格重试为既有行为、`:724` 只约束 ②」。

## 移交（ui-review）

- U-3（把手 tab 序）建议的「`.dock-handle` 挂 `zIndex`」解决不了 R-1 的遮挡（把手出不了坞的 stacking context），两条需合并处置：z-index 挂坞根 + 把手节点前移。
- 坞顶 10px 的把手底板只有 `--glass-bg` + 边框、没有 `backdrop-filter`，在画布上沿的视觉一致性（透出水还是糊）归 ui-review 判，本条未展开。
