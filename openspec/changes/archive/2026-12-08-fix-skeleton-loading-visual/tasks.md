## 1. 共享骨架屏 → G2

- [x] 1.1 `front/app/components/ui/AppSkeleton.vue`：底色行去掉位移与 `animate-skeleton`，改为 `position: relative; overflow: hidden; border-radius: var(--radius-sm)`（circle 变体 50%）；每行新增恰一个高光子元素 `.app-skeleton__sheen.animate-skeleton`（渐变、只动 `transform`）；props 与可访问属性不变。
- [x] 1.2 `front/app/assets/css/main.css`：`@theme static` 新增 `--duration-skeleton: 1400ms`，`--animate-skeleton` 改引用它；editorial 加 `--color-skeleton-base: var(--raw-stone-200)` / `--color-skeleton-highlight: rgba(255,255,255,.65)`，dark 加 `#22303d` / `rgba(255,255,255,.12)`。`skeleton` keyframes 未动，`@keyframes` 计数仍为基线 54，`--color-bg-sunken` 未动。

## 2. 首页前景坞同形骨架 → G1

- [x] 2.1 新增 `HomeDockMetricSkeleton.vue`（只拼 `AppSkeleton`）：左列 72×28 数字条 + 96×12 说明条，右列按 `HomeDotMatrix` 几何摆点（网格内圆角 2px，sources 11 列×7px 取 3 行 + 56×8 说明条；coverage 6 列×8px 取 2 行 + 64×7 说明条），两列互相居中、④ 主区在轨高内居中（与完成态同一套对齐，ui-review R-9）；`stepBar` 时下方 70% 宽 8px 轨道 + 84% 宽 10px 标签条。`HomeDockArticles.vue`（`dock-skeleton-articles`）与 `HomeDockReport.vue`（`dock-skeleton-report` + `step-bar` + 6×8×2 点阵）加载态换用它。
- [x] 2.2 `HomeDockBoards.vue`：`dock-skeleton-boards`，四行各 19px、`22px | 名称条 | 28×14 数值条`（数值紧跟名称、行右留空、名称条长短不一），底部 12px 说明行 + 8px 通宽色带，合计 96px（ui-review R-1/R-2/R-3 修正后）。
- [x] 2.3 `HomeDockTagging.vue`：`dock-skeleton-tagging`，沿用 `.engine-cards` 两列网格，每张卡骨架「标题条 + 右侧 30×11 徽标 / 75%×14 状态条 / 40%×30 数值块 + 58×10 副行」，内边距与圆角对齐 `HomeEngineCard`（ui-review R-4 修正后）。
- [x] 2.4 四格 `.dock-visual` 加载态均为 305×96（实测，见 `ui-verification/report.md` A-1）；全仓 `variant="rect"` + `height="100%"` 为 0。

## 3. 测试 → G3

- [x] 3.1 `AppSkeleton.test.ts`：新增结构回归——text / rect / circle 下每个 `.app-skeleton__line` 不带 `animate-skeleton`、恰有一个 `.app-skeleton__sheen.animate-skeleton`，高光数 == 行数；rect / circle 不传 `height` 时行填满根容器、text 每行仍 14px（code-review R-6 既有缺陷顺手修）。修复前 2 条失败、修复后通过。
- [x] 3.2 `primitives-contract.test.ts`：新增基线项「满高实心骨架」（同一 `<AppSkeleton` 标签内 `variant` 为 rect 且 `height` 为 100% 或 `style` 内联 `height: 100%`；认单双引号、绑定字面量、`v-bind`、kebab-case），基线 0；正则自带 10 例自测（code-review R-4）。另补：token 守卫含 `--duration-skeleton`（R-2）、样式层回归断言——`skeleton` keyframes 只动 `transform`、`.app-skeleton__line` 无动画且 `overflow: hidden`（R-5）。
- [x] 3.3 `HomeForegroundDock.test.ts`：加载态由「5 个 `.dock-visual .app-skeleton`」改为四个 `data-testid` 各恰好 1 次且落在对应格的 `.dock-visual` 内、无 `style` 含 `height: 100%` 的 `.app-skeleton--rect`、点阵件数（文章 33 / 日报 12）与每卡 ≥ 5 件；其余断言未动。
- [x] 3.4 `cd front && pnpm test:unit app/components/ui/AppSkeleton.test.ts app/components/ui/primitives-contract.test.ts app/features/home/components/HomeForegroundDock.test.ts --maxWorkers=2` —— 3 + 23 + 14 = 40 项全绿。

## 4. 文档 → G3

<!-- doc-impact: standard, flow -->
<!-- doc-impact-excuse: api=归属集合里的 backend-go/.../daily_report_assignment_handler*.go 与 fix-lane-aux-label-create-entry/review.md 是其它 change 的脏改动（edit.map 误归属，见事实库），本 change 未触及任何后端或接口代码 -->
<!-- 说明：同步前端规范（theming.md / prototype-content.md / code-style.md）与首页 flow 的变更溯源一行；无接口、数据或部署变更 -->

- [x] 4.1 `docs/reference/standard/frontend/theming.md`：`AppSkeleton` 行改为「静止底色 + 独立高光层」并追加替代项；动效 token 表新增 `--duration-skeleton`、更正 `--duration-slow` 与 `--animate-skeleton`；新增小节「骨架屏（同形占位）」写清四条规则与两套色 token。
- [x] 4.2 `docs/reference/standard/frontend/prototype-content.md`：四态表「加载」行禁项追加「整块实心矩形顶替整块内容、与最终内容不同形的占位」。
- [x] 4.3 `docs/reference/standard/frontend/code-style.md` §控件红线补「骨架屏与内容同形」口径（拼装规则、禁单块 `rect` 满高、调用点不得自带骨架色或动画）。
- [x] 4.4 `docs/reference/flow/home-pipeline.md`「变更溯源」补一行（链路与加载判定不变，只记加载态外观与共享骨架屏的结构变化）。

## 5. 验证 → G1

- [x] 5.1 `cd front && pnpm lint` —— 0 error（5 个 warning 均为既有文件、不在本 change 范围；`eslint.config.js` 未配 Vue 插件，`.vue` 靠 typecheck 与实机把关）；`NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck` —— exit 0。
- [x] 5.2 `bash scripts/dev/deploy-frontend.sh` 重新铺盘后，agent-browser 延迟 `poll` / `ingest-stats` / `overview` / `today` 四个接口复现「四格同时加载」：深色、浅色各截图，DOM 实测底色色值、圆角、`overflow`、高光越界探针，全部写入 `ui-verification/report.md`（A-1～A-3）。ui-review 首轮审出同形缺口（R-1 点阵实心块、R-2 榜单行列错位等）后修正并全部重拍。
- [x] 5.3 减动复核：`set media dark reduced-motion` 后重载，高光 `animation: none`、运行中动画 0 个，底色仍在（`report.md` A-4、`A4-reduced-motion-dark.png`）。另补 1280 / 1024 加载 + 完成态对照（A-5 / A-6）与读取失败态（A-7）。
- [x] 5.4 `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-skeleton-loading-visual` —— 通过（声明 standard、文件 3 个；归属集合里混入的 2 个后端 Go 文件与 1 个他人 review.md 属其它 change，已用 `doc-impact-excuse` 留痕）；`bash scripts/harness/check-standards.sh` —— 通过 398 / 失败 0 / 警告 1（警告为既有 7 个 main spec 缺 domain marker，非本 change）。
- [x] 5.5 域外红测试（非本 change 引起）登记台账：无（本 change 触及的三个测试文件全绿）。

### 目标对账

- G1：到了
- G2：到了
- G3：到了
