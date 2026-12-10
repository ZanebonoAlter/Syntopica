# 代码审查 — fix-skeleton-loading-visual（code-review，2026-12-08）

审查范围：`AppSkeleton.vue` / `AppSkeleton.test.ts` / `main.css` / `primitives-contract.test.ts` / `features/home/components/HomeDock*.vue` / `HomeDockMetricSkeleton.vue`（新增）/ 前端三份规范；对照 delta `ui-primitives`、`frontend-motion-contract` 与 proposal / ui-design / design / tasks / ui-verification 报告。
方法：读 diff + 读交叉文件；实跑三份测试（36 项全绿）；node 实跑守卫正则 16 种写法；happy-dom 实测 `[style*="height: 100%"]`；核对已铺盘产物 `backend-go/frontend/_nuxt/*.css`；实跑 `doc-impact.sh verify` 与 `check-standards.sh`（均通过）。未跑 `nuxi typecheck` / `pnpm lint`（树莓派负载，tasks 5.1 的结论**未实测**）。

## 阻断

无。

## 应修

### R-1 2026-12-08【Low】③版块骨架的分栏比例与榜单行不一致，spec「分栏比例对齐内容」这一句没兑现
- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeDockBoards.vue:77`（`minmax(0, 5fr) minmax(0, 3fr) minmax(0, 1fr)`）对照 `front/app/features/home/components/HomeBoardRanking.vue:81`（`22px fit-content(100%) auto`）
- **问题**：真实榜单行是「22px 序号列 + 贴左的名称 + 分数」，右侧留空；骨架第一条约 165px 宽，正压在序号 + 名称的位置上，三段还铺满整行。行数、行高（19px）、行距（0）、`gap: 4px`、`padding-inline: 4px` 都对上了，唯独分栏比例这条对不上。proposal / tasks 2.2 写的就是 5:3:1，所以这是**设计与 spec 口径打架**，不是实现跑偏。
- **证据**：两处 `grid-template-columns` 取值；`ui-verification/A1-dark-loading.png` 与 `A3-dark-loaded.png` 对照可见第一段宽条换成「1 生成式 AI 与大模型厂商 28.0」。
- **建议**：二选一——(a) 骨架行改成 `22px auto auto`（序号位放 14×14 小块，名称条定宽约 96px，分数条约 34px），与 `HomeBoardRanking.vue:81` 同口径；(b) 主线程认定 5:3:1 够用，则把 delta spec「分栏比例对齐内容」与 proposal/tasks 2.2 的说法改成「行数 / 行高对齐，分栏为近似比例」，别留一句实现兑现不了的硬指标。

### R-2 2026-12-08【Low】`--duration-skeleton` 没进「token 存在性」守卫，theming.md 却说测试守着
- **状态**：已修复
- **位置**：`front/app/components/ui/primitives-contract.test.ts:351-353`（只查 fast / base / slow 三个）；`docs/reference/standard/frontend/theming.md:134`（「`primitives-contract.test.ts` 守 token 与减动兜底块存在」）
- **问题**：delta `frontend-motion-contract` 已把 `--duration-skeleton` 写进「单一来源」条款，G3 要求「有守卫测试兜底」。现在谁把 `--duration-skeleton` 从 `main.css` 删了，`--animate-skeleton` 就引用空值、动画静默消失，没有任何测试会红。
- **证据**：`primitives-contract.test.ts` 里 `--duration-` 只命中 `:353` 的三个旧 token；测试名「三个动效时长 token」也已过期。
- **建议**：`:353` 的数组加 `'--duration-skeleton:'`，测试名改「四个」；一行改动。

## 可选

### R-3 2026-12-08【Low】主规范「守卫基线只减不增」的枚举清单漏了「满高实心骨架」
- **状态**：已修复
- **位置**：`openspec/specs/ui-primitives/spec.md:104-106` 对照 delta `specs/ui-primitives/spec.md` 的 Scenario「新增满高实心骨架被守卫拦下」
- **问题**：同一套基线机制（`BASELINE` 表 + 只降不升）现在多守一项，但旧 Requirement 的枚举（裸 button / select / 日期 / keyframes / transition-all）没同步，归档后两处说法不齐。
- **证据**：主规范 `:106` 原文枚举五项；`primitives-contract.test.ts:39` 已有第六项 `fullHeightSkeleton`。
- **建议**：delta 里给「守卫基线只减不增」加一段 MODIFIED，枚举补「满高实心骨架」。

### R-4 2026-12-08【Low】满高骨架守卫正则有静态盲区（绑定字面量 / `v-bind:` / kebab-case / `style=`）
- **状态**：已修复
- **位置**：`front/app/components/ui/primitives-contract.test.ts:54`
- **问题**：brief 点名的四种写法（属性换序、`height='100%'`、多行标签、`variant='rect'` 单引号）全部命中，另有 `=` 两侧空格、CRLF、前序属性含 `>` 或撇号也都命中。漏的是：`:height="'100%'"`、`:variant="'rect'"`、`v-bind:height="'100%'"`、`<app-skeleton …>`、`style="height: 100%"`。全仓目前没有这些写法（`<app-skeleton` grep 为 0）。
- **证据**：node 实跑 16 例：10 例应命中全命中，3 例真阴性不误报，6 例绕过。
- **建议**：属性名前放行 `(?::|v-bind:)?`，值多认一层 `"'100%'"` / `'"100%"'`；标签名改 `[Aa]pp-?[Ss]keleton`。不做也行，但 theming.md / code-style.md 里「由守卫守住」的说法要注明只管静态写法。

### R-5 2026-12-08【Low】`AppSkeleton.test.ts` 守不住「样式层回退」
- **状态**：已修复
- **位置**：`front/app/components/ui/AppSkeleton.test.ts:5-15`；design.md 已承认（`:24`）
- **问题**：把 `animation` 写回 `.app-skeleton__line` 的 CSS、或删掉 `overflow: hidden`，结构断言照样绿。`primitives-contract.test.ts` 里现成有 `cssBlock()`，补一条源码级断言成本很低。
- **证据**：测试只查 class；`:scope > .app-skeleton__sheen` 在 happy-dom 下可用（实跑通过）。
- **建议**：在「基建断言」里加一条：`cssBlock(AppSkeleton.vue 源码, /\.app-skeleton__line\s*\{/)` 取到的块不含 `animation`、含 `overflow: hidden`。

### R-6 2026-12-08【Low】`rect` / `circle` 不传 `height` 时可见行只有 14px（既有缺陷，本次「圆角落在可见行」口径下更该补）
- **状态**：已修复
- **位置**：`front/app/components/ui/AppSkeleton.vue:20`（`lineHeight = props.height ?? 14`）、`:43`（内联 `height` 盖掉 `:62` 的 `height: 100%`）
- **问题**：`rect` 根 56px / `circle` 根 40px，行却固定 14px——circle 实际是 40×14 的椭圆，spec「circle 变体 50%」只在名义上成立。不是本次引入：现有 rect 调用点全都显式传了 `height`，circle 全仓零调用。**未实测，代码推断**。
- **建议**：`props.height ?? (props.variant === 'text' ? 14 : '100%')`；或另开 change。

### R-7 2026-12-08【Low】浅色 `--color-skeleton-base` 与 `--color-bg-elevated-strong` 同值
- **状态**：已修复
- **位置**：`front/app/assets/css/main.css:175`（`var(--raw-stone-200)`）对照 `main.css` editorial 段 `--color-bg-elevated-strong: #e8dfd1`
- **问题**：骨架一旦落在 elevated-strong 表面上就隐形。该 token 全仓零调用（grep 为 0），浅色值也与改前一致，属提示性记录。
- **建议**：theming.md「骨架屏（同形占位）」表下加一句「不要放在 `--color-bg-elevated-strong` 表面上」。

### R-8 2026-12-08【Low】制品小瑕疵
- **状态**：已修复
- **位置**：`design.md:24`；`ui-verification/report.md`；`theming.md:164`
- **问题**：① design 写「jsdom 不加载 SFC 样式」，`vitest.config` 实为 `happy-dom`（结论不变，环境名错）；② `ui-verification/` 里有 `A5-dark-loading-1280.png`、`A6-dark-loading-1024.png` 两张截图，report.md 没有对应条目；③ theming.md 两个链接指向主规范里尚不存在的节（归档同步 delta 后才生效）。
- **建议**：① 改词；② report 补 A-5 / A-6 双视口一条或删图；③ 归档后点一下链接。

## 移交（ui-review 判定，这里只记位置与现象）

- ② 打标占位卡只有边框没有底色（`HomeDockTagging.vue:125-133` 对照 `HomeEngineCard.vue:95` 的 `--color-bg-elevated`），暗色下卡内就是坞底色；A1 截图看着尚可。
- ①④ 点阵占位 107×57 / 63×63 只盖点阵网格，不含 caption（11px + 5px / 10px + 4px），居中后约 8px 偏移；真实行数随数据变，做不到完全同形。
- ③ 占位不含 legend + band（约 20px 留空），四行与真实四行顶部对齐。

## 已核对无问题

- **写了但没生效（AppSkeleton 本体）**：已铺盘产物 `_nuxt/AppSkeleton.YGj59pQy.css` 里 `.app-skeleton__line` 带 `background: var(--color-skeleton-base); border-radius: var(--radius-sm); overflow: hidden; position: relative`，`.app-skeleton__sheen` 渐变 + `translate(-100%)`，`@media(prefers-reduced-motion:reduce){.app-skeleton__sheen{animation:none}}`；scoped 规则未分层，压得过 `@layer utilities` 的 `.animate-skeleton`，另有 `main.css:376` 的 `!important` 全局兜底。`entry.*.css` 有 `--radius-sm:.25rem`、`--duration-skeleton:1.4s`、两套 `--color-skeleton-*`、`@keyframes skeleton` 只动 transform。产物时间（00:25）晚于源码（00:17）。
- **跨组件样式边界**：`.dock-visual-split` 在 `HomeForegroundDock.vue:294` 是 `.dock-track :deep(...)`，能落到 `HomeDockMetricSkeleton.vue` 内部；`.report-main` 在骨架里自带一份是必要的（`HomeDockReport.vue:109` 的 scoped 够不着子组件）。`.engine-cards` 内外两层都在 `HomeDockTagging.vue` 同一 scoped 作用域（`:115-123`），内层 `grid-column: 1 / -1` 跨两列、自身再分两列，与真实 `HomeEngineCard` 直接落在外层网格同位。
- **尺寸对齐**：`.dock-metric-track` 28px + 2px = `HomeStepBar.vue` 的 `block-size: 28px; margin-block-start: 2px`；点阵 107×57（11×7 + 10×3，6 行）/ 63×63（6×8 + 5×3）与 `HomeDotMatrix.vue` 一致；占位卡 `padding: 7px 7px 9px` / `border` / `radius 8px` 与 `HomeEngineCard.vue:85-97` 一致；数字条 32 + 说明条 14 = `.dock-big-number` 32px 行高 + `.dock-visual-label` 14px 行高。
- **其它调用点无旧行为依赖**：全仓 `.app-skeleton` / `.animate-skeleton` 的引用只在组件自身与 `main.css:23`；`.notif-skeleton` 只写 margin，`.home-status` 只写布局。全部 `rect` 调用点都显式传 `height`。
- **守卫「删掉修复就会红」**：把 `animate-skeleton` 挪回行上或删掉 sheen，`AppSkeleton.test.ts:9-13` 两条断言任一即红；把 `HomeDockArticles` 改回 `variant="rect" height="100%"`，testid 计数为 0 即红，且 happy-dom 实测 `[style*="height: 100%"]` 命中旧写法、不误伤 `height: 100px` / `14px`；同一条写法进任何 `.vue` 都被 `primitives-contract.test.ts:54` 数到（node 实跑）。
- **测试实跑**：`pnpm test:unit app/components/ui/AppSkeleton.test.ts app/components/ui/primitives-contract.test.ts app/features/home/components/HomeForegroundDock.test.ts --maxWorkers=2` → 3 文件 36 项全绿。
- **前端红线**：无新增 `@keyframes`（基线 54 测试绿）；外壳样式无字面量时长（测试绿）；新样式只用 `--color-*` 语义 token 与布局属性；骨架只经 `AppSkeleton`；三份测试分别是真实 Bug 回归、主线、基线守卫。
- **业务红线（home-pipeline）**：`git diff -- front/app/features/home` 只动加载态模板分支与 scoped 样式，脚本段仅换 import；无数据流、加载判定、`/api/poll` 轮询、文案与按钮改动。
- **文档与实现一致**：`theming.md:140-143` 的 1400ms / `--animate-skeleton` 组成与 `main.css:20-23` 一致；`:140` 对 `--duration-slow` 的新描述「打标队列进度条宽度过渡、设置页边注脉冲」核实为 `TagQueueProgressChip.vue:132` 与 `SettingsSectionMarginNotes.vue:236` 两处；色值表与 `main.css:175-176 / 295-296` 一致；`code-style.md:186-189`、`prototype-content.md:57` 已补。
- **制品**：proposal 五个 marker 齐全合法；ui-design `minor` 带 `not-required`；两条 delta 每条 Requirement 都有 WHEN/THEN 且可验证；tasks 尾三节齐、验证节是「命令 + 期望」；5.4 两条命令本次实跑均通过。
- **验证报告数值**：A-2 的 `rgb(34, 48, 61)` = `#22303d`、`rgb(232, 223, 209)` = `--raw-stone-200`，A-3 的 `1.4s` / 4px 圆角与 CSS 对得上。

## 结论（2026-12-08 复核）

**可归档。** R-1～R-8 逐条复核属实；三份测试 3 + 23 + 14 = 40 项全绿（本次实跑）；`openspec validate fix-skeleton-loading-visual` 通过；满高骨架全仓计数仍为 0。

遗留观察（不阻断，归档前顺手看一眼）：
- R-4 正则还有一层很窄的误报面（`min-height` / `max-height` / `line-height: 100%`）和三种冷门静态绕过（无引号属性、`:style` 对象写法、`class="!h-full"`），theming.md:164 已声明「只管静态写法」，不改也成立。
- `docs/reference/flow/home-pipeline.md:136` 的变更溯源行预先写了 `archive/2026-12-08-fix-skeleton-loading-visual/`——归档后核对实际路径与日期一致；说明里「引擎卡三行」比现占位（标题 + 徽标 / 状态 / 数值 / 副行）少一行，措辞可顺手改。
- 移交 ui-review 的两处纯观感（不涉契约）：③ 色带条占位是 4px 圆角，真实色带是 999px 胶囊；①④ 点阵占位 7px / 8px 方块套 `--radius-sm`（4px）后接近圆形，真实点是 2px 圆角。
- `nuxi typecheck` / `pnpm lint` 本次仍未实测，采信主线程「lint 0 error、typecheck exit 0」。
## UI 验收审查（ui-review，2026-12-08 首轮 → 修正 → 复验）

首轮结论「修完再验」：黑块没了、扫光被裁、三档视口不溢出、加载态不可点不抢读屏、契约（G3）补齐；但「同形」只做到一半。

| 编号 | 级别 | 发现 | 处理 |
| --- | --- | --- | --- |
| U-R1 | 应修 | ①④ 点阵占位是单块实心 rect 且按点数上限取高（57 / 63），比内容高 16 / 27px，加载态左右顶边错位 | 已处理：改成按 `HomeDotMatrix` 几何摆的点阵网格（11×3 / 6×2）+ 说明条，左右顶边对齐（tasks 2.1） |
| U-R2 | 应修 | ③ 每行右半两段占位在完成态是空的，数值条位置与真实数值不符 | 已处理：改为 `22px 名次 / 名称 / 数值紧跟`，行右留空（tasks 2.2） |
| U-R3 | 可选 | ③ 底部说明 + 色带无占位 | 已处理：补 12px 说明行 + 8px 色带条，合计 96px |
| U-R4 | 可选 | ② 徽标与副行无占位 | 已处理：补 30×11 徽标 + 58×10 副行 |
| U-R5 | 可选 | ④ 轨道满宽、下方标签行无占位 | 已处理：轨道内缩到 70% + 60% 标签条 |
| U-R6 | 可选 | ① 左列 84px 小于完成态 96px | 已处理：左列 96px |
| U-R7 | 可选 | 浅色骨架对比 1.24:1，余量偏小 | 不改：满足契约；已在 theming.md 注明与 `--color-bg-elevated-strong` 同值、勿放该表面 |
| U-R9 | 应修（复验新发现） | ④ 加载态主区顶对齐、完成态垂直居中，数据到达时主区整体下移 11–17px | 已处理：两列改互相居中、主区在轨高内居中，与完成态同一套对齐（tasks 2.1） |
| U-R10 | 可选（复验新发现） | 占位点 4px 圆角近似圆、真实点 2px；④ 说明条 / 标签条偏窄 | 已处理：点保持 `rect` 并在网格内把圆角收成 2px（终验确认整圆与 4px 等价，改回 2px 方点）、说明条 64px、标签条 84%；② 副行 4px 与 ③ 行宽差异属数据相关，不改 |
| U-R8 | 可选 | 证据缺口：窄视口无完成态、空 / 错误态无截图、深色减动无截图 | 已补：A-5 / A-6 窄视口加载 + 完成态、A-7 读取失败态、A-4 改深色四格；空态需空库数据，由测试断言覆盖 |

复验见 `ui-verification/report.md`（全部重拍）。
