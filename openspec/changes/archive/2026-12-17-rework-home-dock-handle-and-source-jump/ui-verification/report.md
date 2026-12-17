# UI 验收 · rework-home-dock-handle-and-source-jump

> 验收环境：树莓派 arm64 / Debian 13 / agent-browser headless Chromium（SwiftShader 软件 WebGL、`--disable-gpu-compositing`、DPR 1）。
> **环境限制（与红线 15 同理）**：该环境下 CSS transition 不产生中间帧（对照实验：与业务代码无关的红 div 200ms 高度过渡，采样 `[200, 52]`，`transitionrun/start/end` 同一毫秒），因此 **D7 的「肉眼丝滑」项在本机不可判**，只判可机检的逻辑项；肉眼感受须在 Windows 实机或带显示器的桌面环境复核（见 A-3）。截图在 `ui-verification/*.png`（本地留存，不入库）。

## 判定条目

### A-1 默认展开：左列已删、四格铺满、把手骑上沿正中【pass】
- 依据：1440×900，`.dock-track` 计算样式 `grid-template-columns: 359.5px × 4`，`min-width: 960px`，`[data-testid=dock-controls]` 不存在；`.dock-handle` 中心 x = 720 = 坞宽中点，顶 691 = 坞顶 700 − 10px（`top:-10px`）；把手底 711 < 四格头顶 717，零重叠。截图 `01-open-1440.png`。

### A-2 1920×1080 双视口：把手几何与格头零重叠【pass】
- 依据：把手 `{l:943, r:977, w:34, t:871, b:891}`，中心 x = 960 = 坞宽 1920 中点；四格头 `{t:897, b:925}` ×4，`overlapWithHeads: false`。截图 `05-open-1920.png`。

### A-3 折叠 / 展开丝滑度（D7）【未覆盖】（肉眼项；逻辑项 pass）
- 逻辑项（机检 pass）：
  - 绘图缓冲重分配：MutationObserver 监听 canvas `width/height` 属性，一次折叠 = **1 次** `setDrawingBufferSize`（两属性同刻写入），发生在高度过渡结束后；展开同样 1 次。
  - 坞与地图高度过渡**同步起、同步落**：`transitionrun` 同帧 t=216（坞 + 地图），`transitionend` 同帧 t=415，历时 200ms，两处声明一致 `height 0.2s cubic-bezier(0.16,1,0.3,1)`。
  - 高度与内容**并行起步**（不串行等待）：点把手同帧 `is-collapsed` 已翻、四格仍在离场、摘要条未挂；离场结束后摘要条才挂——`out-in` 保证两者不同时在场，无骨架叠新内容。
- 肉眼项（未覆盖）：「过渡中间帧连续 / 无闪烁」在 SwiftShader headless 下物理不可见（见顶部环境限制）。**复核方法**：Windows 实机或桌面 Chromium 打开 `/`，点把手折叠再展开，目视坞高连续变化、四格淡出摘要条淡入、three.js 画布不卡顿；DevTools Performance 录一次折叠，`setDrawingBufferSize` 只出现 1 次、无 >50ms 长帧。
- 实现修正记录：首次实机 trace 发现子线程按 design D4 做的「`@after-leave` 后再翻高度」串行方案，在本机被 Vue 离场超时兜底拖成两次过渡叠加（高度 `start/end` 同毫秒跳变）。已改为高度与内容并行（`watch(requestedCollapsed)` 直接同步 `collapsed`，`out-in` 仍挡内容叠放），测试 `HomeForegroundDock.test.ts`「折叠高度与内容并行；out-in 不叠骨架」守住。design.md D4 已同步。

### A-4 正常源瓦片可点 → 三栏阅读层按源过滤（G2）【pass】
- 依据：① 格 `.dock-source-grid .dock-source-tile` 16 枚全为 `<button>`、`tabIndex ≥ 0`、可访问名为真实源名（`10天推荐排行 - 博客园` / `48小时阅读排行 - 博客园` / `A股资讯 - 金融界`…）；容器 `role="group"` + `aria-label="34 个源，6 个报错"`。点第 3 枚「A股资讯 - 金融界」→ 网络请求 `GET /api/articles?feed_id=33&page=1&per_page=20`，`.home-reading-layer` 打开，左栏该源高亮、中栏只列该源（100 篇）；阅读层底 700 = 坞顶 700（锚在坞顶），坞仍在、地址栏 `/`。截图 `03-reading-by-feed-1440.png`。

### A-5 待修托盘图标不可点、不进 tab 序列【pass】
- 依据：`.dock-pending-tray .dock-source-tile` 6 枚均为 `SPAN`、`tabIndex -1`；点击「36氪」后文章请求数不变（仍为 A-4 那 1 次），阅读层不新开。「6 个源报错 →」状态行照常在 ① 格尾。

### A-6 读取失败：重试全坞唯一且在把手旁（G3）【pass】
- 依据：`network route --abort` 拦截 `/api/poll` 与首屏端点后重载：顶栏「读取失败」；四格各一枚「读取失败」胶囊（4）、**格内零重试按钮**；`[aria-label="读取失败，重试"]` 全坞恰好 **1** 个，位于 `.dock-handle` 内折叠按钮右侧（把手撑宽至 60px，中心仍 720 = 坞中点）。截图 `04-open-failed-1440.png`。

### A-7 折叠态摘要条 + 把手跟随【pass】
- 依据：折叠后坞高 52px，`is-collapsed`，把手 `top:-10px` 不被覆盖，图标 `mdi:chevron-up`，`aria-label` 切「展开前景坞」，`AppTooltip placement=right`（组件测试断言）。截图 `02-collapsed-1440.png`。

### A-8 hover 把手说明气泡【未覆盖】（headless 无法真实 hover 400ms，组件测试已覆盖）
- 由组件测试覆盖：`AppTooltip` delay 400，展开态文案「点击收起」placement `top`，折叠态「点击展开」placement `right`。人工复核时顺带看一眼即可。

### A-9 深色主题【pass】
- 依据：点顶栏「切换为深色模式」后 `data-theme=dark`、`colorScheme: dark`，坞切深色，把手在坞上沿正中仍清晰可见（`--glass-bg` / `--glass-edge` / `--shadow-subtle` 随主题自动切）。截图 `07-dark-1440.png`。

## 与批准原型（`ui-prototype/index.html`）的差异

- 无信息架构 / 主流程 / 布局模式差异。
- 把手按钮 24×16（原型 `.handle button` 同尺寸）；task 原文写 `size-8`（32px）会压进格头 22px，已按原型与 ui-design「不压格头」修正，tasks 1.2 已同步。

## review 之后的修复复验（2026-12-17 第二轮）

首轮实机验收漏了两条「写了但没生效」，由 `code-review` R-1 / R-2 实测抓出，已修并复验：

### A-10 把手不被画布盖住（R-1 修复复验）【pass】
- 问题（修前）：坞根因 `backdrop-filter` 自成 stacking context（z auto），`.home-canvas-host`（`z-index: 1`）排在上面，把手上伸进画布的 10px 被盖住——`elementFromPoint(720, 693)` 落 `CANVAS`，chevron 上缘被切平。
- 修法：`layout-contract.ts` 加 `homeDock: 4`；坞根内联 `:style="{ zIndex: Z_INDEX.homeDock }"`（只给 `.dock-handle` 加无效）。
- 复验：`elementFromPoint(720, 692)` → `DIV.dock-handle`、`(720, 696)` → 按钮 svg；`getComputedStyle(.foreground-dock).zIndex = 4`；`06-open-1440.png` 把手（含上圆角）完整可见；折叠+失败态 `08-collapsed-failed-1440.png` 把手顶 3px 处命中 `DIV.dock-handle`。

### A-11 box-shadow 过渡保留（R-2 修复复验）【pass】
- 修法：`.foreground-dock.foreground-dock` 的 `transition` 改逗号并列（`height …, box-shadow …`）。
- 复验：computed `transitionProperty: "height, box-shadow"`、`transitionDuration: "0.2s, 0.12s"`。

### A-12 折叠偏好首帧生效（R-7 修复复验）【pass】
- 修法：setup 阶段同步读 `localStorage['syntopica-home-dock']`（SPA `ssr: false`），首帧即偏好高度。
- 复验：`localStorage.collapsed` + reload，init-script rAF 采样 `distinct: [52]`、`first: 52`（修前首帧 200，约 1s 后跳 52）。

### A-13 折叠 + 失败态【pass】
- 依据：折叠偏好 + 首屏端点 abort → 52px 摘要条（四阶段名着色），把手上 ▴ 与红色 ⟳ 并排；`[aria-label="读取失败，重试"]` 全坞 1 个且在把手内。截图 `08-collapsed-failed-1440.png`。

### A-14 加载态骨架【pass】（DOM 实测 + 部分截图）
- 依据：首屏加载期 DOM 实测 `[data-testid^="dock-skeleton"]` 依次出现 `articles / boards / report`（3→2→1，数据到达后消失）；`06-open-1440.png` 中 ③ 版块「读取中」骨架可见（同形骨架）。整屏加载的启动画面「拼装万物的并置宇宙…」属 app 级启动屏，不在本 change 范围。

### A-15 单端点失败：格内只留状态文案、重试在把手（U-1 修复复验）【pass】（组件测试）
- `HomeForegroundDock.test.ts`「单端点读取失败时该格只留状态文案，重试统一在把手」：`errors: { articles }` → ① 格 `.dock-problem` 内零按钮，把手重试唯一。
- `failed` 态四格保留旧快照（`data-failed`，透明度 55%）、瓦片 `disabled`（U-2 / R-3 修复复验，测试「轮询失败但仍有旧快照」锁住）。
