# UI 验收记录：rework-glass-panel-visual

> 门禁契约（`scripts/harness/ui-verification-trace.sh`）：条目标题 `### A-<N> <场景标题>【pass|fail|未覆盖】`，下一行为依据行；截图**平铺在 `ui-verification/` 根目录**（不递归子目录）；截图以文件名出现在条目里即入实物对账。
> 判定词表封闭三值：pass / fail / 未覆盖。

## 对比度判定（V1 / V2）

数值来自原型各轮实测（`ui-design.md` 的 `## Prototype` 节逐轮记录），汇总与判定如下。
口径：1440×900 与 1920×1080 双视口；editorial 与 dark 双主题；玻璃面板压暗色地图时取**最坏像素**；模糊按 `blur(24px)` 的高斯近似。

| 表面 | 主题 | 主文字 | 次级 | 弱化（≥3:1 且不承载唯一信息） | 判定 |
| --- | --- | --- | --- | --- | --- |
| 玻璃面板（`--glass-bg` `.78` / dark `.80`） | editorial | 11.03–15.22 | 5.52–6.58 | 3.18–3.48 | pass |
| 玻璃面板 | dark | 10.16–14.96 | 6.93–9.51 | 4.44–5.53 | pass |
| 面板内卡片（`--glass-card`） | editorial | 17.85 | 7.13 | 3.64 | pass |
| 面板内卡片 | dark | 13.90 | 8.99 | 5.33 | pass |
| 阅读区纸面（`--panel-paper`） | editorial | 16.52 | 6.55 | 3.28 | pass |
| 阅读区纸面 | dark | 14.86 | 7.11 | 3.23 | pass |
| 状态徽章 / pill（`-text` 系 token，底 = tint 叠不透明卡底） | editorial | — | — | success 5.66 / warning 5.96 / error 6.20 | pass |
| 状态徽章 / pill | dark | — | — | success 7.53 / warning 6.93 / error 7.18 | pass |

最紧一格：editorial 弱化文字 3.18（弱化档按契约不承载唯一信息，≥3:1 即可）。

| 项 | 实测 | 判定 |
| --- | --- | --- |
| 焦点环 | 3.73 | pass |
| 版块 loading 占位 vs 轨道 | editorial 1.21 / dark 1.40 | pass（同类表面分层，按修订后的 V2 不按 3:1 判） |
| 阅读纸面骨架 vs 纸面 | editorial 1.16 / dark 1.35 | pass（同上） |
| 卡片 vs 玻璃面板 | 约 1.12–1.7 | pass（同上，靠单层软阴影 + 双线描边区分） |
| 玻璃勾边 / 卡片 1px 边 | 约 1.17 | pass（同上） |

## 实现期截图验收

（截图由实现期 agent-browser 实机抓取，平铺在本目录；判定见下。）

### A-1 首页玻璃坞与地图（双视口 × 双主题）【pass】
依据：坞为压在地图上的冷白玻璃面板（不是米黄），内部卡片不透明冷白；1440 与 1920 两视口、editorial 与 dark 两主题均无米黄残留、无宋体回落。截图：impl-home-1440-editorial.png、impl-home-1440-dark.png、impl-home-1920-editorial.png、impl-home-1920-dark.png

### A-2 建筑 HUD 分组面板【pass】
依据：点开站体是「一句结论 + 主视觉 + ≤3 组 × ≤3 行」的面板，不是十几行键值堆；脚注级动作全部上卡不丢。截图：impl-hud-1440-editorial.png、impl-hud-1440-dark.png

### A-3 队列抽屉卡片行【pass】
依据：抽屉内任务为三段卡片行（标题 ≤2 行 / 来源·时间 / 状态徽章 + 重试 + 错误摘要截断），不是 7 列表格；行高稳定、底部有渐隐遮罩。截图：impl-queue-1440-editorial.png、impl-queue-1440-dark.png

### A-4 阅读层三栏玻璃 + 冷白纸面 + 坞不被压住【pass】
依据：左栏与文章列表是玻璃面板（实测 `rgba(255,255,255,0.78)` + `blur(24px)`），栏间 12px 缝隙与左右外边距透出地图夜景（editorial `#1c354f` / dark `#15293c`），**地图透出来了**；正文区仍是不透明冷白纸面（实测 `#f8f9fb` / dark `rgb(14,22,29)`）；标题与导语无衬线、正文衬线；正文列宽 840px 居中。**坞不被压住**：实测 1440 画布底 700 / 阅读层底 700 / 坞顶 700（间隙 12px 地图）、1920 画布底 880 / 坞顶 880（间隙 12px），`elementFromPoint(1000,694)` 命中地图；**顶部无米色条**：y∈[0,60] 区域扫描 0 个 `#faf7f2` 漏画像素，`elementFromPoint(1000,5)` 命中 `canvas`。截图：impl-reading-1440-editorial.png、impl-reading-1440-dark.png、impl-reading-1920-editorial.png、impl-reading-1920-dark.png

### A-5 阅读层左栏「版块」分区【pass】
依据：左栏「文件夹」与「分类」之间有「版块」分区，列活跃版块、右侧数字是标签数（无障碍名形如「中东地缘政治与美伊关系 139 个标签」，不是文章数）；点版块在阅读层内按既有 `concept_id` 过滤列表，不跳转、不新增写路径。截图：impl-reading-boards-1440-editorial.png

### A-6 标题 breakout 按容器宽度收敛【pass】
依据：1440 下标题盒 645–1395（750px，与正文列同宽），`scrollWidth == clientWidth`、首字完整不被裁；1920 下标题盒 740–1780（1040px），正文列 840–1680（840px），两侧各 breakout 100px —— **没被一刀切归零**。正文列宽 840px 未动。截图：impl-reading-1440-editorial.png、impl-reading-1920-editorial.png

### A-7 减少透明（`prefers-reduced-transparency: reduce`）【pass】
依据：模拟方式为浏览器级 `Emulation.setEmulatedMedia`（页面自证 `matchMedia('(prefers-reduced-transparency: reduce)').matches === true`）。坞 / 建筑 HUD / 抽屉玻璃面 / 阅读层左栏 / 文章列表五个面的 computed `backgroundColor` 全为 `rgb(255, 255, 255)`、`backdropFilter` 全为 `none` —— **冷白不透明回退，无米黄**。回退后可读性：主文字 15.3–17.9:1、次级 ≥5.2:1、弱化 3.45:1（过 3:1 弱化线）、HUD 最低 5.96:1。**回退态下 HUD 内的主视觉卡与明细卡有 1px 描边**（`--glass-edge`），白上白能看出边界——该描边只写在两个回退分支内，基态无描边。截图自证三项：`matchMedia('(prefers-reduced-transparency: reduce)').matches = true`、玻璃面 `backdropFilter = none`、`backgroundColor = rgb(255, 255, 255)`。截图：impl-home-1440-reduced-transparency.png

### A-8 减少动效（`prefers-reduced-motion: reduce`）【pass】
依据：agent-browser 原生 `set media light reduced-motion` 真模拟。首屏：坞 / HUD 预览卡与完整卡 / 抽屉玻璃面 / 阅读层两栏 / hover 明细卡全部 `opacity: 1` + `animation: none`；遮罩、标题、关闭钮、队列 20 行卡、文章 13 行全不透明；全页 0 个无限循环 CSS 动画。抽屉开→关：同一次点击事件内 `.ad` 与 `.ad-scrim` 已移除、`inert` 0、滚动锁已释放、焦点回到 HUD「看队列」按钮，600ms 后仍干净。HUD 开→关（Esc）：同一次按键事件内 `.station-panel` 已不在 DOM、`inert` 0、无 leave 类残留、焦点回到 ③ 徽标。截图：impl-home-1440-reduced-motion.png

### A-9 队列筛选后为空不显示读数【未覆盖】
依据：本机队列无失败任务、也不易构造「有失败但筛选后为空」的组合，无法稳定造出该状态；该行为已由 `TagQueuePanel.test.ts` / `EmbeddingQueuePanel.test.ts` 的定向用例覆盖（`filterEmpty` → `readingsHidden` 收起三数卡与「重试失败 (N)」）。

### A-10 真实 WebGL 画布上的玻璃合成与持续动画帧率【未覆盖】
依据：截图机器是树莓派 Linux 本机，4K 帧时间按红线只应在 Windows 实机验收；本机只验「加载完成且可交互」，玻璃叠 WebGL 画布的观感已由实机截图确认无重绘异常，但帧率未记（红线要求树莓派不记帧率）。

## 未验项（原型阶段验不了，实现期在 Windows 实机收）

- 玻璃叠**真实 WebGL 画布**的持续动画帧率（见 A-10）。
- `backdrop-filter` / `mask-image` / container query 在 Windows Chromium 的观感。
- 截图机器未装 CJK 衬线字体，原型正文中文实际回退成无衬线；`index.html` 的 `font-family` 衬线栈本身正确。
