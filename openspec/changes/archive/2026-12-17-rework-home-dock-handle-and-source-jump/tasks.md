## 1. 把手与栅格 → G1

- [x] 1.1 `HomeForegroundDock.vue`：`.dock-track` 改为 `repeat(4, minmax(0, 1fr))`、`min-width: 960px`；删除 `.dock-controls` 列；`.dock-content` 是 `.dock-track` 唯一子元素，保留 `grid-column: 1 / -1` 跨满 4 列（真正的四等分在 `.dock-stages`）；验证：组件内 `grep -c "56px"` 为 0，新增栅格结构守卫断言通过
- [x] 1.2 `HomeForegroundDock.vue`：新增 `.dock-handle`（`position:absolute; top:-10px; left:50%; transform:translateX(-50%)`，玻璃底 `var(--glass-bg)` + `var(--glass-edge)` 上边框、`border-radius: 8px 8px 0 0`，把手条 32×20），把折叠按钮（`AppButton ghost icon-only` 24×16——不用 `size-8`：32px 按钮会压进格头 22px，超过格头 padding 16px；`aria-expanded` / `aria-label` / `aria-controls` 不变）与 `AppTooltip`（delay 400、展开态 `top` / 折叠态 `right`）搬进去；验证：断言把手居中声明 + 「不遮挡任一格头」（把手坞内重叠 10px ≤ 格头 padding-top 16px 算术守卫）
- [x] 1.3 折叠态下把手位置跟随坞顶、图标翻成 `chevron-up`，`AppTooltip` 方向切 `right`；验证：折叠后断言 `.is-collapsed` 不覆盖把手 `top:-10px`、tooltip `placement` 为 `right`（happy-dom 无布局引擎，几何靠 CSS 结构守卫钉住，真机几何归 8.4 / 8.6）

## 2. 折叠丝滑度（D2–D4，spec「折叠有过渡且不动画高度」标题沿用） → G1

- [x] 2.1 坞与地图高度同步过渡：`HomeForegroundDock.vue` 的 `.foreground-dock` 与 `HomeMap.vue` 的 `.home-map` 各加 `transition: height var(--duration-base) var(--ease-spring)`；`prefers-reduced-motion` 下 `transition: none`；验证：两处声明一致（坞侧用双类权重，避免被 `AppGlassSurface` 的 box-shadow 过渡按源码顺序盖掉）
- [x] 2.2 `sceneRuntime.ts:resize` 拆两步：回调同步更新 cssW/cssH / `city.setAspect` / `updateFocusLens`（既有 `cameraRig.test.ts` 要求同步）；`setDrawingBufferSize` 走 rAF 稳定判据——连续两次 rAF 读到相同尺寸 + dpr 相同才 commit，首次分配与 context restore 同步一次；拖拽窗口逐帧跟、过渡时结束后一次；验证：新建 `sceneRuntime.test.ts` 5 例——连续 10 帧变化只分配 1 次、一次性跳变稳定后 1 次、resize 同步 aspect/投影、context restored 同步补 1 次、dispose 取消排队
- [x] 2.3 内容切换时序：**高度与内容并行起步**——`watch(requestedCollapsed)` 同步翻转 `collapsed`（高度），不等 `@after-leave`；内容层 `mode="out-in"` 保留，旧内容离场完才挂新内容（无骨架叠放）；减少动效由 CSS `transition: none` 处理；验证：`HomeForegroundDock.test.ts`「折叠高度与内容并行；out-in 不叠骨架」用 fake timers + `stubs.transition=false` 断言「同帧 is-collapsed 已翻、四格仍在离场、摘要条未挂；离场完摘要条才挂」。（首版串行方案实机 trace 失败，见 `ui-verification/report.md` A-3）
- [x] 2.4 实机丝滑度验收（agent-browser，1440×900 默认机位）：逻辑项全 pass——一次折叠 `setDrawingBufferSize` 只调 1 次（MutationObserver 监听 canvas 缓冲属性）、坞与地图高度过渡同帧起同帧落（200ms）、高度与内容并行起步且不叠内容；**肉眼项在本机不可判**（headless SwiftShader 不产生过渡中间帧，对照实验证实），复核方法与修正记录见 `ui-verification/report.md` A-3

## 3. 瓦片可点 → G2

- [x] 3.1 `HomeDockArticles.vue`：正常源瓦片 `<span class="dock-source-tile">` 改为 `AppButton`（渲染 `<button type="button">`——`HOME_DOCK_FILES` 禁字面 `<button`，与 ui-design Component Reuse 一致；可访问名 = 源名、`data-feed`、`:disabled="failed"`），`@click="emit('open-reading', { feedId: feed.id })"`；新增 `defineEmits<{ 'open-reading': [{ feedId: string }] }>`；hover 浮层 `AppTooltip` 不变；验证：新建 `HomeDockArticles.test.ts` 断言「点正常源瓦片 → emit `open-reading` 带 `{ feedId }`」
- [x] 3.2 `HomeDockArticles.vue`：外层 `dock-source-visual` 的 `role="img"` 改为 `role="group"`，`aria-label` 汇总原文保留；待修托盘里的报错源图标保持 `<span>`（无 tabindex、无 click）；验证：既有 `HomeForegroundDock.test.ts:319`「零可聚焦控件」断言改为「正常源瓦片可聚焦、待修托盘图标与「+N」不可聚焦」并通过
- [x] 3.3 事件透传：`HomeForegroundDock.vue` emit 改 `'open-reading': [{ feedId?: string }]`（「读文章」动作补 `{}`）并在 `<HomeDockArticles @open-reading="emit('open-reading', $event)">` 透传；`HomeMap.vue` 的 `@open-reading="emit('open-reading', $event)"`；验证：`HomeMap.test.ts` 新增「点瓦片 → `open-reading [{ feedId: '7' }]`」
- [x] 3.4 下游零改核实：`pages/index.vue` / `HomeReadingLayer` / `FeedLayoutShell` 未动；验证：`FeedLayoutShell.test.ts` 22/22、`HomeReadingLayer.test.ts` 10/10 绿
- [x] 3.5 实机验收：点「A股资讯 - 金融界」瓦片 → `GET /api/articles?feed_id=33`、阅读层打开、左栏选中该源、中栏只列该源、坞留底部可操作、地址栏 `/`；点待修托盘「36氪」图标 → 不开阅读层（文章请求数不变）。证据 `ui-verification/report.md` A-4 / A-5

## 4. 重试入口 → G3

- [x] 4.1 失败态重试按钮搬进 `.dock-handle`（折叠按钮旁，`AppButton ghost icon-only` 错误色、`aria-label="读取失败，重试"`、`v-if="failed"`、`@click="emit('retry')"`）；四格内不新增重试，且 `failed` 态下逐格 `.dock-problem`（「X 读取失败」+ 文本「重试」）不再渲染（`&& !failed`）——否则首屏全失败时四格各长一枚，违反「全坞唯一全局重试」。**非 `failed` 的逐格 problem（单端点失败 / poll 对账失败，主 spec `:724`「② 打标格『读取失败』+『重试』」）是既有契约，本 change 不动，保留**；验证：`HomeForegroundDock.test.ts:615` 起的失败态用例改为断言重试在 `.dock-handle` 内、`dock-controls` 不存在、全坞 `aria-label="读取失败，重试"` 恰好 1 个、`failed` 态零 `.dock-problem`

## 5. 实现收尾 → G1

- [x] 5.1 把手底板只用 `--glass-bg` / `--glass-edge` / `--shadow-subtle`，不新造玻璃 CSS；`.dock-handle` 放在 `.dock-scroll` 之后按树序压在内容之上（`PILOT_FILES_WITH_NO_LITERAL_Z` 禁字面量 z-index）；验证：`primitives-contract.test.ts` 27/27 绿、基线未升

## 6. 测试 → G1

- [x] 6.1 `cd front && pnpm test:unit HomeForegroundDock HomeDockArticles HomeMap sceneRuntime --maxWorkers=2` → 受影响测试全绿（新增断言见 1.2 / 2.2 / 2.3 / 3.1 / 3.2 / 3.3 / 4.1）
- [x] 6.2 `cd front && pnpm test:unit primitives-contract --maxWorkers=2` → 基线不升
- [x] 6.3 `cd front && pnpm lint && pnpm exec nuxi typecheck` → 无 error
- [x] 6.4 `cd front && pnpm build` → 构建成功

## 7. 文档

<!-- doc-impact: standard, flow -->
<!-- constraint-domains 见 stage.md：home-pipeline -->

- [x] 7.1 更新 `docs/reference/standard/frontend/layout.md`：`add-home-pipeline-status-page` / `rework-home-dock-visual-first` 行的坞解剖由 `56px | 4 × minmax(0,1fr)` 改为 `4 × minmax(0,1fr)` + 把手骑上沿正中、坞最小宽 1016 → 960、坞高改为同步 `height` 过渡
- [x] 7.2 更新 `docs/reference/flow/home-pipeline.md`：「代码入口」节标注 `HomeDockArticles.vue` 瓦片可点 → `open-reading`；「业务约束与不变量」节若有「坞高度瞬切」口径则同步（实现时核）；§12.2 补「变更溯源」链接（archive 后补）

## 8. 验证 → G1

- [x] 8.1 `openspec validate rework-home-dock-handle-and-source-jump` → valid
- [x] 8.2 `bash scripts/harness/doc-impact.sh verify` → 文档节声明的域全部对账通过
- [x] 8.3 `bash scripts/harness/review-trace.sh openspec/changes/rework-home-dock-handle-and-source-jump` → 退出码 0（`code-review` 意见在 `review.md` 建账）
- [x] 8.4 `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-dock-handle-and-source-jump` → 通过（major：`ui-verification/report.md` 建账，含 2.4 丝滑度 trace 与 3.5 瓦片点击链路、1440×900 / 1920×1080 双视口截图在 `ui-verification/` 本地留存）
- [x] 8.5 `bash scripts/dev/deploy-frontend.sh` → 静态产物部署成功、后端健康检查通过
- [x] 8.6 派 `ui-review` 子线程对照 `ui-design.md` 八节与批准原型验收（四态 / 交互 / 双视口 / D7 丝滑度），意见处置后在 `ui-verification/ui-review.md` 建账

### 目标对账

- G1：到了——左端控制列已删、四格铺满（`repeat(4, minmax(0,1fr))` / `min-width 960`），折叠按钮改为骑在坞上沿正中的把手（32×20，中心 x = 坞宽中点，不压格头）；折叠 / 展开坞高与地图画布高同步 `height` 过渡、画布缓冲一次折叠只重分配 1 次（logic pass）。report A-1 / A-2 / A-3 / A-10 / A-11
- G2：到了——① 格 16 枚正常源瓦片为 `AppButton`（可访问名 = 源名、进 tab 序列），点「A股资讯 - 金融界」→ `GET /api/articles?feed_id=33`、三栏阅读层按源过滤、坞留底部；待修托盘图标不可点。report A-4 / A-5
- G3：到了——重试全坞唯一且位于把手内（展开 / 折叠 / 失败态均验），四格内零重试（单端点失败只留状态文案，`.dock-problem` 无按钮）。report A-6 / A-13 / A-15
- 多做了：review 抓到的两条「写了没生效」一并修（把手被画布盖住 → `Z_INDEX.homeDock` 挂坞根；`transition` 简写覆盖 box-shadow → 逗号并列）；`failed` 态四格保留旧快照（瓦片 disabled，原 D7 死代码）；折叠偏好 setup 同步读（首帧即偏好高度）；theming.md 登记 `height` 过渡例外二。
- 未到：无（A-3 肉眼丝滑项标「未覆盖」，属红线 15 同类的环境限制，复核方法已写 report）。
