# ui-review · rework-home-dock-handle-and-source-jump

## 范围与依据

- 证据：`ui-verification/01-open-1440.png`、`02-collapsed-1440.png`、`03-reading-by-feed-1440.png`、`04-open-failed-1440.png`、`05-open-1920.png`（5 张全读）；`ui-verification/report.md` A-1~A-9。未开浏览器、未补拍。
- 契约：`ui-design.md` 八节（Interaction Decisions D1–D7、State Matrix、Layout Contract、Component Reuse、Acceptance）；批准原型 `ui-prototype/index.html`（L2 可点）。
- 对照规范：`standard/frontend/layout.md`（首页坞例外登记、阅读层锚底边、浮层层级、双视口）、`interaction.md`、`prototype-content.md`。
- 组件：`HomeForegroundDock.vue`、`HomeDockArticles.vue`、`HomeMap.vue`、`HomeReadingLayer.vue`（确认阅读层底边随 `--home-dock-height`）。跑了组件测试 `pnpm test:unit app/features/home/components/HomeForegroundDock.test.ts --maxWorkers=2`（23 passed）。

**主链路与原型契约**：无信息架构 / 主流程 / 布局模式差异。把手几何与原型一致（32×20 上圆下方、`top:-10px` 骑上沿正中，截图 01 实测把手底 711 < 格头顶 717，不压格头）；1440 四格各 360px、1920 四格铺满且把手仍居中（截图 01/05）；瓦片点击 → 阅读层左栏高亮该源、中栏仅列该源（`GET /api/articles?feed_id=33`，截图 03）；阅读层底边锚在 `.home-map` 底边（`HomeMap.vue:470,504` + `HomeReadingLayer.vue` `bottom:0`），坞折叠/展开时随 `--home-dock-height` 变高，折叠后可继续点把手；折叠态摘要条与原型一致（截图 02）。A-8 气泡未实机 hover 但由组件测试覆盖（delay 400、展开 `top` / 折叠 `right`），接受。

**设计质量四项**

- 设计质感（pass）：四格等宽铺满、左端控制列删除后版式更整；把手是上沿正中一颗凸耳，与坞的玻璃表面、无衬线 + 等宽数字语言协调（截图 01/02/05）。
- 原创性（pass）：延续「脉络地图 + 前景坞」已有的定制结构，把手骑边是对该界面的针对性决策，不是通用模板/默认组件拼凑（截图 01/04）。
- 工艺细节（pass，一处文案契约偏差见 U-5）：字号层级、间距、分栏线与原型对齐；失败态把手撑宽到 60px 仍是居中的一颗胶囊（截图 04），红色重试图标与箭头图标对比足够；无溢出/重叠。
- 功能可用性（可用但有缺口）：鼠标主链路通（折叠/展开、按源开阅读层、总失败态把手唯一重试）；部分读取失败时唯一重试契约破了（U-1），键盘 Tab 顺序把手排到坞内末尾（U-3）。

### U-1 2026-12-17【High】部分读取失败时重试仍长在各格内、可同时出现多枚，把手旁没有重试
- **状态**：已修复
- 截图：无（部分失败路径本次未取证；证据为代码 + 现有测试缺口）
- 问题：`failed` 只在「整页首屏全挂」或「poll 失败」时为真（`HomeForegroundDock.vue:67`）；单个/部分端点失败时 `errors[key]` 存在 → `stage.problem` 为真而 `failed` 为假，`HomeForegroundDock.vue:192-195` 的 `v-else-if="stage.problem && !failed"` 仍渲染 `.dock-problem` 并带一枚「重试」`AppButton`（`@click="emit('retry')"`，与把手重试同一个全局动作）。此时格头状态词已按 `problem` 显示「读取失败」（`:89`），但把手旁的 `dock-retry` 只在 `v-if="failed"`（`:229`）出现——结果是「读取失败」时把手旁没有重试，重试退回 1~3 个格内，每格一枚。现有测试 `HomeForegroundDock.test.ts:621-649` 只覆盖 `snapshotFailed: true`（总失败）路径，`withErrors` 也带 `snapshotFailed: true`，部分失败无断言。
- 建议：把「任一 stage.problem 存在」也纳入把手重试的显示条件（或统一一个 `readFailed = failed || stages.some(s => s.problem)`），移除 `.dock-problem` 里的全局「重试」按钮（格内只留错误文案），保留引擎卡「没拿到」与队列段缺失两处既有例外；补一条部分端点失败（`snapshotFailed: false` + `errors.overview` 等）的组件断言/实机走查。
- 状态：open

### U-2 2026-12-17【Medium】总失败态四格内容区被清空，偏离批准原型与 State Matrix「旧快照保留、瓦片 disabled」
- **状态**：已修复
- 截图：`ui-verification/04-open-failed-1440.png`
- 问题：截图 04 里四格除格头与「读取失败」胶囊外整块空白，无瓦片墙、引擎卡、版块排行、日报轨；原型失败态保留四格内容。代码根因在 `HomeForegroundDock.vue:196` 的 `v-else-if="!failed && ..."`：`failed` 为真时整个 metric 区不渲染，导致本次新接的 `HomeDockArticles :disabled="failed"`（`HomeDockArticles.vue:61`）与 `.dock-source-tile:disabled` 样式成为不可达死分支。即「旧快照保留」只在内存里，界面上清空了。
- 建议：两侧对齐——要么按契约/原型在 `failed` 时仍渲染已加载快照（去掉 `!failed` 屏蔽，靠 `:disabled="failed"` 冻结瓦片、保留 `.dock-problem && !failed` 只藏旧全局重试），要么明确改成「失败清空」并同步修订 `ui-design.md` State Matrix 与原型（需用户点头，不能契约与实现各写一套）。
- 状态：open

### U-3 2026-12-17【Medium】键盘 Tab 顺序把把手指到坞内全部控件之后（与视觉层级和原型 DOM 相反）
- **状态**：已修复
- 截图：无（交互顺序项，组件源码与原型 DOM 对照）
- 问题：本次为了不写硬编码 `z-index`，把手节点移到 `.dock-scroll` 之后（`HomeForegroundDock.vue:142` vs `:219`），靠树序盖在内容上。副作用是坞内 focus 顺序反转：Tab 依次经过四格格头动作、16 枚源瓦片、错误链接、队列重试等之后才到折叠把手；视觉上把手位于坞顶正中，键盘用户想收坞要穿过二十多个 focus stop。旧版折叠按钮是坞内第一个 focusable。
- 建议：把 `.dock-handle` 节点移到 `.dock-scroll` 之前，层级用内联绑定 `:style="{ zIndex: Z_INDEX.header }"`（`primitives-contract` 允许内联绑定，同 `HomeMap.vue` 既有做法）保持盖在内容之上；组件测试补一条 focus 顺序断言（把手按钮先于 ① 格动作与瓦片）。
- 状态：open

### U-4 2026-12-17【Low】四态验收缺加载态 / 空库态实机证据，暗色主题亦无截图
- **状态**：已修复（补 06 展开修复态 / 07 深色 / 08 折叠+失败截图；加载态 DOM 实测见 report A-10…A-15）
- 截图：缺实机证据（需要：1440×900 加载态、1440×900 空库态；可选 1440×900 折叠+失败态、1440×900 暗色）
- 问题：`report.md` A-1~A-9 覆盖正常/折叠/阅读/总失败/1920，但加载态（骨架）与空库态没有条目与截图，折叠+失败态、暗色主题也标未覆盖（A-9）。加载态「把手不压骨架」与空库态「把手仍居中不压」只能从几何推算（把手底 710 < 格头/骨架起点），无实机画面佐证。`HomeForegroundDock.test.ts` 覆盖了加载骨架与空库分支与否亦未单列（无空库断言）。
- 建议：delta 轮补两张 1440×900（加载、空库）截图并入 `report.md`；暗色至少补一张确认新把手底板 `--glass-bg`/`--glass-edge` 在深色下边界可见；若主线程判定这些不在本次范围，在 report 显式写明理由与承担人。
- 状态：open

### U-5 2026-12-17【Low】空库态文案与 State Matrix 不一致
- **状态**：已修复
- 截图：无（空库态无截图，见 U-4）
- 问题：实现 `HomeForegroundDock.vue:82` 写的是「还没有订阅源，添加后才能收文章。」，动作按钮是「去添加订阅源」（`:98`）；坞内没有任何地方渲染「等首批」（那词只在 `deriveHomeMap.ts:390` 的脚注里）。实现文案其实更清楚，但制品/实现两套口径，且该分支无组件测试。
- 建议：以实现文案回写 `ui-design.md` State Matrix（推荐，满足「空态说清为什么空」），或按契约改实现；顺手在 `HomeForegroundDock.test.ts` 加一条空库用例（① 格文案 + 动作 + 不渲染图标墙）。
- 状态：open

### U-6 2026-12-17【Low】D7 肉眼丝滑项的「未覆盖」处置诚实成立，但归档前仍是待复核项
- **状态**：已采纳（归档前真机复核项，report A-3 已写复核方法）
- 截图：无（本机 headless SwiftShader 不产过渡中间帧，见 report 顶部环境限制）
- 问题：report A-3 把「过渡连续/无闪烁/无 >50ms 长帧」标未覆盖并给了复核方法，逻辑项（一次折叠 `setDrawingBufferSize` 1 次、坞/地图过渡同步 200ms、内容与高度并行且 `out-in` 不叠放）已机检/done。处置**成立**（诚实标未覆盖，没有冒充 pass，与红线 15 的分工同理），但 pinned 验收项的肉眼部分到目前仍没有实机结论。
- 建议：归档前在 Windows/桌面 Chromium 实机按 report A-3 的复核方法跑一遍并回填 A-3；若用户明确接受残留风险，把结论写进 report 再归档。
- 状态：open

**移交 code-review**：`HomeDockArticles.vue:61` 的 `:disabled="failed"` 分支因 `HomeForegroundDock.vue:196` 的 `!failed` 守卫永不渲染（死代码，与 U-2 同源，不重复计）；`HomeForegroundDock.test.ts:664` 用例名「只在内容离场后收高」与现「高度与内容并行」语义过期（仅命名噪音）。

**汇总**：High 1（U-1）/ Medium 2（U-2、U-3）/ Low 3（U-4、U-5、U-6）。
