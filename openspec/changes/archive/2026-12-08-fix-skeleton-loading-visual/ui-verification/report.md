# UI 验收报告 — fix-skeleton-loading-visual

> 档位：minor（ui-impact: minor）。验收方式：agent-browser 驱动真实浏览器打开首页，用 init-script 改写 `fetch` 制造三种窗口——把 `poll` / `feeds/ingest-stats` / `semantic-boards/overview` / `daily-reports/today` 延迟 60 秒（四格同时加载）、同四个接口 3 秒后失败（读取失败）、不改（完成态）；配合 DOM 实测与越界探针。
> 环境：静态托管产物（`bash scripts/dev/deploy-frontend.sh` 铺到 `backend-go/frontend/`），`http://127.0.0.1:5100/`，主题经 `localStorage.syntopica-theme` 预置。截图裁自视口底部 330px（前景坞所在）。第一轮（2026-12-08 00:30）审出 R-1 / R-2 等同形缺口，修正后于 01:10 重新铺盘重拍；复验又审出 ④ 主区顶对齐（R-9）与占位点形状（R-10），再修；终验后把占位点圆角收到 2px，于 01:48 重新铺盘全部重拍，以下为最终结果。

### A-1 深色主题四格同形加载态【pass】
- 依据：`A1-dark-loading.png`，对照 `A3-dark-loaded.png`（完成态）。四格 `.dock-visual` 均为 305×96，`rect` 满高骨架 0 处，不再有整块黑矩形。
  - ① 文章：左列 72×28 数字条 + 96×12 说明条；右列 11×3 个 7px 方点（2px 圆角） + 56×8 说明条（对上完成态「568 / 篇·近 24 小时入库 / 订阅源点阵 + 20/31 源正常」），两列互相居中（与完成态 `.dock-visual-split` 同一套对齐），骨架根高 44px ≤ 内容。共 36 件。
  - ② 打标：两张卡各「标题条 + 右侧 30×11 徽标 / 75%×14 状态条 / 40%×30 数值块 + 58×10 副行」，卡框两态像素级一致。共 10 件。
  - ③ 版块：四行各 19px，`22px | 名称条 | 28×14 数值条`（数值紧跟名称、行右留空，名称条四行长短不一），底部 12px 说明行 + 8px 通宽色带，合计 96px——对上完成态「名次 + 名称 + 分数」「关注 6 · 常温 4」与归板率色带。共 14 件。
  - ④ 日报：左列同①；右列 6×2 个 8px 方点（2px 圆角） + 64×7 说明条；下方 70% 宽 8px 轨道 + 84% 宽 10px 标签条；主区在轨高内垂直居中，数据到达时主区不下移——对上完成态「21:00 / 出报说明 / 9/12 板有报点阵 / 时间轴 + 三个时间标签」。共 17 件。

### A-2 明暗两套主题下都可辨【pass】
- 依据：DOM 实测骨架底色——深色 `rgb(34, 48, 61)`（`--color-skeleton-base: #22303d`）落在坞底 `rgb(8, 12, 18)` 上；浅色 `rgb(232, 223, 209)` 落在 `rgb(250, 247, 242)` 上。两套都是比所在表面亮 / 深一档的柔和色块，点阵与细条轮廓清楚。见 `A1-dark-loading.png`、`A2-light-loading.png`。

### A-3 扫光只在占位内部走【pass】
- 依据：`.app-skeleton__sheen` 计算样式 `skeleton 1.4s ease-in-out infinite`，渐变 `linear-gradient(90deg, transparent, rgba(255,255,255,.12), transparent)`（浅色高光 .65）；行 `overflow: hidden`、圆角 `4px`、底色行不带动画。越界探针（复验）：把 ③ 首行名次条（宽 10px）的高光暂停在 1250ms，高光已整体移出行右缘（left = right = 686），在行右缘外 10px 处 `elementFromPoint` 命中 `div.dock-ranking-row`，不是高光层——高光被行裁剪，没有压到隔壁。

### A-4 减动下高光静止、底色仍在【pass】
- 依据：`set media dark reduced-motion` 后重载，四格仍齐全；`.app-skeleton__sheen` `animation: none`、运行中动画 0 个，底色 `rgb(34, 48, 61)` 仍在。见 `A4-reduced-motion-dark.png`（纯底色，无高光、无空白）。浅色减动首轮亦实测（`animation: none`，底色 `rgb(232, 223, 209)`）。

### A-5 双视口：1280 加载态与完成态轮廓一致、不溢出【pass】
- 依据：`A5-dark-loading-1280.png` 对照 `A6-dark-loaded-1280.png`。格宽 225px，点阵网格与固定 px 占位尺寸与 1600 档完全一致，②③ 的百分比条随格宽等比缩放；逐条 `.app-skeleton__line` 边界均在各自 `.dock-visual` 内（脚本检测无 OVERFLOW）。

### A-6 双视口：1024 加载态与完成态轮廓一致、不溢出【pass】
- 依据：`A7-dark-loading-1024.png` 对照 `A8-dark-loaded-1024.png`。格宽 215px，结论同 A-5。1024 下「下一步」面板被视口裁掉是既有布局，不在本 change 范围。

### A-7 读取失败态不留骨架残影【pass】
- 依据：`A9-dark-error.png`——四个接口失败后四格显示「读取失败」，视觉区清空（① 保留已到的订阅源点阵、③ 保留已到的活跃 / 归板率文字），② 显示「没拿到 / 重试」，「下一步」为「读取失败 / 重试」；加载骨架全部退场，没有半截占位。空态（无订阅源 / 无版块）需要空库数据，未截图，由 `HomeForegroundDock.test.ts` 的空态断言覆盖。

- 组件测试映射：`front/app/components/ui/AppSkeleton.test.ts`（底色行不带动画、每行恰一个高光层、rect / circle 不传 height 时行填满容器）、`front/app/features/home/components/HomeForegroundDock.test.ts`（四格各出同形骨架、无 `rect` 满高块、点阵件数 33 / 12、每卡 ≥ 5）、`front/app/components/ui/primitives-contract.test.ts`（「满高实心骨架」基线 0 + 正则自测、token 守卫含 `--duration-skeleton`、样式层回归断言）。
- 标准控件基线：`front/app/components/ui/primitives-contract.test.ts`。
