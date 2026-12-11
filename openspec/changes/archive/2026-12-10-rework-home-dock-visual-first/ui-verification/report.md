# 前景坞实机 UI 验收（tasks 7.3）

- 验收对象：已部署静态产物同源入口 `http://localhost:5100/`（`bash scripts/dev/deploy-frontend.sh` 产物），只读遍历，不改代码 / 不改数据
- 工具：agent-browser 0.45.0，会话 `dock-verify`，Chromium headless，viewport 1440×900 与 1920×1080、dpr 1
- 实机数据快照（2026-12-09 08:25–08:45 验收窗口）：② 打标 halted（`ai_detection` 有路由但 `reachable:false`）、打标队列 failed=13 / pending=61；① 10 个源报错、31 源；③ 7 段横带；④ 今日未到点（未出报）
- 只读约束执行情况：**未点击失败徽章**、未触发任何抓取 / 成稿 / 写接口；主题与折叠偏好测前读原值、测后还原
- 环境限制（影响量测一类的判读）：4 核 arm64，验收期间 load average ≈ 13（机器上另有 agent-browser 3D 场景栈在跑），首帧类数字见「量测 · 首帧耗时」的说明

### A-1 静息态四格零数字【pass】

- 依据：对 `.dock-stage` 四格做 `TreeWalker(SHOW_TEXT)` + `/\d/` 全量扫描（1440×900 editorial 展开态），数字文本节点共 8 个，逐条归类：`+5`（溢出块，spec 豁免）、`10 个源报错`（状态结论行，仅在异常态出现，spec 豁免）、`13`（失败徽章，A4 要求件，spec 计为计数）、`08:45` / `21:00` / `23:30`（轨道时刻标签，spec 豁免）、`Qwen3.5-4B-UD-Q8_K_XL` / `qwen3-embedding`（模型短名标识符，非统计量，见 F-2）。**统计类数字 0 个**；胶囊 / 动作 / 状态结论行内均无数字。截图：dock-1440x900-editorial.png、dock-1440x900-dark.png、dock-1920x1080-editorial.png、dock-1920x1080-dark.png
- 补充：折叠摘要条数字节点扫描 = `[]`（见 A-5）

### A-2 主动作与格头排布（墨色实底小片 / 文字链 / 右端 / 无状态词）【pass】

- 依据（`getComputedStyle` + `getBoundingClientRect`，1440×900 editorial）：

  | 格 | 状态词 | 动作 | 类型 | background-color | color | 右端间距 |
  | --- | --- | --- | --- | --- | --- | --- |
  | ① 文章 | —（无） | 读文章 | ghost 文字链 + svg 箭头 | `rgba(0,0,0,0)` | `rgb(90,90,90)` | 0.0px |
  | ② 打标 | 卡住 · | 看队列 | **primary 墨色实底** | `rgb(26,26,26)` = `--color-text-primary` `#1a1a1a` | `rgb(250,247,242)` = `--color-text-inverted` | 0.0px |
  | ③ 版块 | —（无） | 进叙事工坊 | ghost 文字链 + svg 箭头 | `rgba(0,0,0,0)` | `rgb(90,90,90)` | 0.0px |
  | ④ 日报 | —（无） | 读日报 | ghost 文字链 + svg 箭头 | `rgba(0,0,0,0)` | `rgb(90,90,90)` | 0.0px |

  实底片 8px 圆角 / 28px 高 / 13px 字；三枚文字链 span 的 `text-decoration-line: underline`、`text-underline-offset: 3px`；四枚动作 `head.right - button.right = 0.0px`（全部贴格头右缘）。dark 下同一枚实底为 `rgba(255,255,255,0.9)`（= dark 的 `--color-text-primary` `#ffffffe6`）、文字 `rgb(26,26,26)`，两主题都成立（不是 accent 红）。正常态格头无「在流 / 已出报」字样（页级 `innerText` 检索见 A-7）。
- 与 brief 预期的差异（非缺陷，记录口径）：现网 ② 的动作是「看队列」而非「去配 AI」——`ai_detection` 有路由但 `reachable:false`，派生为 `*_unreachable`，按 `stageAction()` 只有 `*_unconfigured` 才给「去配 AI」，其余走「看队列」；与 spec「② 卡住时引擎没配 → 去配 AI；其余 → 看队列」与场景「④ 向量引擎连不上 → ② 看队列 为墨色实底」一致。

### A-3 hover 浮层（瓦片 / 段 / 节点 / 卡体）【pass】

- 依据：逐一 hover 四类元素（`.dock-source-tile` / `.board-segment` / `.track-node` / `.home-engine-card .engine-body`），每类均出现 `[role="tooltip"]`，浮层内容容器内 `button, [role="button"], a, [tabindex]` 计数 **= 0**（四次均为 0）。内容样例：瓦片「10天推荐排行 - 博客园 / 已刷新 / 最近刷新 12/09 08:18 / 近 24 小时入库 1 篇」；横带段「生成式 AI 与大模型厂商 / 关注度 15.5 · 热点」；轨道节点「现在 · 08:28」；引擎卡「打标引擎 / 连不上 / model\Qwen3.5-4B-UD-Q8_K_XL.gguf / default / 排队 61 篇 / 今日完成 29 篇 / 失败 13 篇」。静息态 `[role="tooltip"]` 实例 0（未 hover 不渲染）。截图：dock-hover-tile-editorial.png（瓦片，editorial）、dock-hover-tile-dark.png（瓦片，dark）
- **附缺陷 F-1（见「偏差与发现」）**：浮层文字被单行截断（`ellipsis`），多行明细不成立

### A-4 失败徽章（存在；未点击）【pass】

- 依据：② 打标引擎卡右上存在 `.engine-retry`：文本 `13`（紧跟 `mdi:refresh` svg），`aria-label="重试打标引擎的 13 个失败任务"`，ghost 变体（背景透明、13px），与 spec「N + 刷新图标 ghost 按钮」同形；`13` 直接来自队列段 `failed` 字段。**浏览器未点击（避免真队列副作用）**：接线由 `HomeMap.test.ts` 证明（`retryFailed(endpoint)` 被调用且只调一次，L308–314），组件侧由 `HomeForegroundDock.test.ts` L375–380 断言点击 emit `retry-queue('tag')`。

### A-5 折叠 ↔ 展开（52px 摘要条、零数字、墨色实底、无高度过渡）【pass】

- 依据：`.foreground-dock` 高度 184 → **52** → 184（1440×900，两主题一致）；摘要条文案 `① 文章 | ② 打标 | ③ 版块 | ④ 日报 | 看队列`，文本数字节点扫描 = `[]`；主动作 1 枚且为墨色实底（editorial `rgb(26,26,26)` / dark `rgba(255,255,255,0.9)`），其余无按钮。切换期间 `document.getAnimations()` 采样：展开 = `CSSTransition opacity 200ms` + `CSSTransition transform 200ms`；折叠 = `opacity` / `transform`（另有一次 `background-color`，来自按钮 hover/active 态）。坞容器自身 `transition-property: all` 但 `transition-duration: 0s`，**无 height 过渡**（坞高瞬切，与 design D8 一致）。折叠偏好键 `syntopica-home-dock` 写入 `collapsed` → 展开写回 `expanded`，测后已删除回到原始「无键」状态。截图：dock-collapsed-1440x900-editorial.png、dock-collapsed-1440x900-dark.png

### A-6 读取失败 → 左端控制列重试【未覆盖】

- 依据：需要首屏轻量端点全失败且无旧值才触发该分支，本会话是只读验收、不允许停后端或篡改网络/数据，**在不搞挂后端的前提下无法在浏览器复现**。组件测试已覆盖该契约：`HomeForegroundDock.test.ts`「读取中显示四格骨架，读取失败只在控制列提供全局重试」（L352–368）断言四格「读取失败 ·」，控制列出现 `aria-label="读取失败，重试"` 并 emit `retry`，且格内不放第二枚重试。

### A-7 「下一步」区 / 推手行 / 脚注 / 覆盖点阵 / 归板率不存在【pass】

- 依据：`document.body.innerText` 全文检索 `下一步`、`自动刷新器`、`日报调度`、`正文补全失败`、`归板率`、`覆盖点阵`、`推手`、`在流`、`已出报`，**全部 false**；坞内同样零命中；坞内 `role="img"` 容器只有 3 个（源图标阵 / 横带 / 轨道），无覆盖点阵结构。

## 量测

- **坞高**：展开 **184px**（1440×900 与 1920×1080 一致）、折叠 **52px**；坞顶边 `1px rgba(26,26,26,0.25)`（`--color-border-strong`），底为 `--color-bg-base`
- **① 瓦片数 / 溢出**：1440×900 → 26 枚 + `+5`（31 源全数在容量内：`capacity=27`，溢出一枚占位）；1920×1080 → 31 枚、无溢出块
- **AppTooltip 实例**：活锚点 **42** 个 = 26 瓦片 + 7 横带段 + 3 轨道节点 + 2 引擎卡 + 4 动作（≤ 52 预算；满额理论值 31+12+3+2+4=52）
- **首帧耗时（tasks 2.6 的 32ms 门槛）**：**未能取得可判定数值**，方法与观测如下（可复现）：
  - 方法：`--init-script` 注入页面级打点（`PerformanceObserver` 抓 `paint`/`longtask` + 轮询 + `MutationObserver` 找 `.foreground-dock` / `.dock-action`，再双 `rAF` 取首帧）；折叠/展开另用「点击前注册早 `rAF`、点击后注册晚 `rAF`」的帧内插桩，并按 `document.getAnimations()` 记录过渡属性
  - 观测（单次干净 reload）：nav→坞 DOM 出现 **2773ms**、`first-contentful-paint` 1076ms、坞提交后首个动画帧 **4200ms** —— 两者之间是一段 **2230ms 的场景长任务**（3D 场景初始化），坞的提交被它挡在同一个任务窗口里
  - 观测（折叠/展开 4 次）：`click → 新子树提交` = 5.4 / 7.7 / 26.6 / 44.7ms（中位 26.6ms，展开态子树 124 个元素）；同一时刻帧间隔 400–550ms，期间长任务连续 400–650ms/次
  - 结论：**坞自身的提交工作在数十 ms 量级，但在 load ≈ 13 的受载机上无法把它与场景长任务分开**，据此既不能判定「> 32ms」也不能判定「≤ 32ms」；不触发「改单浮层」退路，建议在空载机复测（脚本条件已写在本节）。误差来源：帧调度被抢占（数百 ms 级）、过渡 `out-in` 的 200ms leave 窗口不可细粒度切分
- **工艺检查（FB-4）**：DOM 内文字箭头「→」**0 处**（含 `→` 的叶子文本节点数 0；4 枚动作箭头均为 `mdi:arrow-right` svg）；坞相关 CSS 规则内**手写色值 0 处**（遍历 12 个同源样式表，匹配 `dock` 选择器的规则中无 `#hex` / `rgb()` / `hsl()` 字面量）；无内联 color style；坞作用域样式内 `@keyframes` 0 个（页面命中的 10 个 keyframes 全部来自共享 UI 库 accordion/collapsible/toast/fade）；瓦片 28×28 / 间距 8px、横带段 71×36、轨道线 2px + 8px 空心节点 + 12px 次级墨色时刻，均为主题 token
- **几何细节（与「美术指导」的偏差，非阻断）**：格内 padding 实机 `10px 12px 4px`（指导书写 24px）；格头高 32px（指导书写 28px）；坞高仍严格 184px——留白更紧凑换三行瓦片，视觉未见拥挤

## 偏差与发现

- **F-1【Medium，建议 ui-review 记档】hover 浮层单行截断，多行明细不成立**：`AppTooltip` 的 `multiline` 未生效。根因在 Nuxt UI：`UTooltip` 默认渲染 `<span data-slot="text" class="truncate">`，本组件把 `whitespace-pre-line break-words` 加在外层 `ui.content` 上，覆盖不到内层 `truncate`，于是 `\n` 全被压成一行并省略号截断（实测浮层 `280×24`，内容 5 段只剩首行）。影响：瓦片 / 段 / 节点 / 卡体的「多行探究区」在 Data Provenance 里承诺的字段（状态、最近一跑、报错、近 24h 入库、排队/失败）**多数看不到**；原型 `ui-prototype/screens/all_green-hover-tile.png` 是 4 行卡。修复方向：`ui` 里补 `text: 'whitespace-pre-line break-words'`（不改本 change 的调用点）。截图证据：dock-hover-tile-editorial.png、dock-hover-tile-dark.png。→ 09:23 构建复验：省略号截断已消失，但面板高度仍被 `h-6` 钉在 24px、文字溢出面框与视口，**仍未通过**（见「补丁复验」）→ 三修后见第三轮复验
- **F-2【Low】模型短名含数字且不在 `role="img"` 容器内**：spec 的「零数字」豁免说明把「② 卡名与模型短名」归入 `role="img"` 容器，实机 `HomeEngineCard` 的卡体没有 `role="img"`（页内 3 个 `role="img"` 只有源图标阵 / 横带 / 轨道），真实模型名 `Qwen3.5-4B-UD-Q8_K_XL`、`qwen3-embedding` 因此以普通文本出现。组件测试用 `Qwen.gguf` / `qwen-embedding`（无数字）所以断言仍绿——**数据依赖的盲区**，不是统计数字违规。建议 `/task` 侧判断：把卡体包进 `role="img"`，或把这条豁免写进测试的 numericText 白名单。→ 已修复，见补丁复验
- **F-3【Info】首帧门槛无法在受载机判定**：见「量测 · 首帧耗时」
- **F-4【Info】折叠瞬间偶发画布空白帧**：折叠后约 1s 拍的截图出现整块 canvas 空白（第二次拍同一状态正常），疑似坞高变化触发相机可视区补偿重建；建议 ui-review 观察是否复现，非本 change 结构问题

## 与批准原型的对照（结构与交互逐格；视觉以实机主题为尺）

命令 / 信息架构 / 交互模式与 `ui-design.md` 一致，视觉工艺按 FB-4 以实机主题为准（原型是下限）。逐格：

| 区域 | 原型（`ui-prototype/screens/`） | 实机 | 判定 |
| --- | --- | --- | --- |
| 整体 | 左控制列 + 四等宽格，格间 1px 线，格头=阶段名+细线+右端刊头槽，坞贴底纸带 | 同结构；56px 控制列 + `repeat(4,1fr)`，`1px --color-border-strong` 顶边 | 一致 |
| ① 文章 | 3 行带框占位瓦片 + `+8` | 3 行真实 favicon（28×28、间距 8px、无框）+ `+5` + 「10 个源报错 →」琥珀文字链 | 结构一致；瓦片去框与状态结论行为 FB-4 / 数据驱动差异（更精致） |
| ② 打标 | 两卡（其一虚线空槽「连不上」）+ `13 ⟳` + 灰进度条 | 两卡均为实卡（本机两引擎都有路由，`ai_detection` 只是 `reachable:false`）+ `13 ⟳` + 墨色/告警色进度条 + 模型短名 | 结构一致；卡态由数据决定 |
| ③ 版块 | 两行段 + 段名「示例 A / B / C / 其他」 | 单行 7 段，`hot` 段顶 accent 线在位；段名多数留空（对比度不足即不写，仅「其他」渲染） | 结构一致；段名可读性策略使实机更空，符合「放得下才写 / ≥4.5:1」 |
| ④ 日报 | 已出报（`✓` 节点）+ 21:00 / 23:30 | 未到点：`08:45` 游标 + 21:00 / 23:30 空心节点，2px 墨线、8px 圆点、12px 时刻 | 结构一致；形态由日程态决定（原型未覆盖「未到点」场景） |
| 格头动作 | 文字箭头「→」+ 下划线文字链，主动作实底 | `mdi:arrow-right` svg + 下划线文字链（offset 3px），主动作墨色实底小片 8px 圆角 | 一致（箭头换 svg 是 FB-4 明文要求） |
| 折叠 | 52px 摘要条：四阶段名着色 + 右端实底按钮，高度瞬切 | 52px；`① 文章 / ② 打标（告警红）/ ③ 版块 / ④ 日报` + 墨色实底「看队列」；仅 opacity/transform 过渡 | 一致 |
| hover | 深色浮层 4 行明细、零按钮 | 浮层出现、零按钮，但**被截断为 1 行** | 交互一致，内容呈现见 F-1 |
| 视觉工艺 | 示例占位字、手写衬线、硬编码色值 | 真 favicon、主题 token、衬线阶段名（Noto Serif SC 14px）、1px hairline | 实机更精致（符合 FB-4「不照抄原型」） |

- 结论：**信息架构 / 主流程 / 布局模式 / 四态 / 交互均未偏离批准原型**，无需重置 `ui-approval`；唯一需要在归档前处理的是 F-1（hover 明细可用性），F-2 建议交 ui-review 判档。

## 补丁复验（2026-12-09 09:23 构建）

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09 09:23:41，产物已含 `whitespace-pre-line break-words` 插槽与 `.engine-body[role="img"]`）；agent-browser 会话 `dock-verify2`，Chromium headless，viewport 1440×900 dpr 1；只读，实机数据窗口 09:28–09:35（② 打标 排队 81 / 今日完成 29 / 失败 13；① 31 源 / 12 报错；③ 活跃版块 11）
- 只读约束执行：未点击失败徽章（仅 `focus()` 验证可聚焦）、未改设置 / 数据；`syntopica-theme` 与 `syntopica-home-dock` 测前均为**无键**（默认 editorial / 展开），测后 `removeItem` 还原为无键（HTML `data-theme=editorial`、坞高 184px）
- 说明：可见浮层在 DOM 里是 `[data-reka-popper-content-wrapper] > [data-slot="content"]`；`[role="tooltip"]` 只有 1×1 的 aria 隐藏副本，故量测取可见 content 与其内文本 span

### F-1 多行浮层【fail】

- **处置**：已修复并在后续轮次复验 pass（见本文件「F-1 多行浮层【pass】」：`AppTooltip` 多行走 `#content` 插槽 + `h-auto`；第九轮 A3 版块卡 / 待修托盘浮层零按钮多行显示正常）。保留原始 fail 记录不改写。

量测（hover 后取 `data-state="delayed-open"` 稳定态；`[role=tooltip]` 的 aria 副本除外）：

| hover 目标 | 逻辑行 / 视觉行 | span scrollH / clientH | content scrollH / clientH | `.truncate` 数 / line-clamp |
| --- | --- | --- | --- | --- |
| 源瓦片（36氪，error） | 4 / 5（错误句折行） | 98 / 98 | **61 / 24** | 0 / none |
| 打标引擎卡 | 7 / 7 | 137 / 137 | **80 / 24** | 0 / none |
| 轨道节点（出报 · 21:00） | 3 / 3 | 59 / 59 | **41 / 24** | 0 / none |

- 已修好的部分：内层 `truncate` 不再命中（`truncateClassInside = 0`）、`-webkit-line-clamp: none`、`text-overflow: clip`，每个逻辑换行都各自成行（`getClientRects()` 行数 = 上表视觉行），**省略号截断确已消失**。
- 未修好的部分：可见面板 `[data-slot="content"]` 仍吃 Nuxt UI 默认的 `h-6`（24px），`scrollHeight (41–80) > clientHeight (24) + 1` → 文字跑出面框：瓦片明细文字实测纵跨 y 770–867 而面板只有 y 805–829；引擎卡明细 y 798–934，末两行（今日完成 / 失败）落到 900px 视口以下不可见。
- 结论：**F-1 判 fail**——问题从「省略号压成一行」变成「多行文字溢出面板 / 出视口」，多行明细仍不可读。修复方向：`ui.content` 补 `h-auto`（tailwind-merge 会顶掉默认 `h-6`；必要时配 `items-start`），`multiline` 分支其余保持。
- 截图：dock-hover-tile-editorial.png、dock-hover-tile-dark.png（瓦片四行明细跑出面框）、dock-hover-engine-dark.png（引擎明细末两行出视口）

### F-2 卡体归图形内标注【pass】

- `.engine-body[role="img"]` 计数 **2**，`aria-label` 各 7 行：
  - 打标：`打标引擎 / 连不上 / model\Qwen3.5-4B-UD-Q8_K_XL.gguf / default / 排队 81 篇 / 今日完成 29 篇 / 失败 13 篇`
  - 向量：`向量引擎 / 连不上 / qwen3-embedding / default / 排队 0 个标签 / 今日完成 34 个标签 / 失败 0 个标签`
- 模型短名与排队 / 失败数均在 `aria-label` 内（正则 `Qwen3.5-4B-UD-Q8_K_XL|qwen3-embedding`、`排队 \d+ (篇|个标签)`、`失败 \d+ (篇|个标签)` 三查全中）；每枚 `role="img"` 内可聚焦元素 **0**。
- 失败徽章 `.engine-retry`：`<button>`、`tabindex=0`、`aria-label="重试打标引擎的 13 个失败任务"`、`disabled=false`、`closest('[role="img"]') === null`（在 `.engine-head` 内），`focus()` 后 `document.activeElement` 命中该按钮（仅聚焦，未点击）。截图：dock-hover-engine-dark.png

## 第三轮复验（2026-12-09 09:48 构建）

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09 09:48），agent-browser 会话 `dock-verify3`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 09:51–10:04（② 打标 排队 82 / 今日完成 29 / 失败 13；① 31 源 / 12 报错；③ 1440 下 7 段、1920 下 8 段）
- 只读约束执行：未点失败徽章、未改设置 / 数据、未跑 build / dev server；`syntopica-theme` 与 `syntopica-home-dock` 测前均为**无键**，测后 `removeItem` 还原（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞 183 client / 184 border、展开态）

### F-1 多行浮层【pass】

量测取可见 `[data-reka-popper-content-wrapper] > [data-slot="content"]`（`data-state=delayed-open`，hover 后轮询至出现）：

| hover 目标 | 面板 w×h | 面板 scrollH / clientH | 文本 span scrollH / clientH | 视觉行 | 文字在面框内 | 面板在视口内 | 层内可聚焦元素 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 源瓦片（36氪，error，editorial 与 dark 各一次） | 280×109.5 | 110 / 110 | 98 / 98 | 5（4 逻辑行，错误句折 1 行） | 是（上下留白各 6px） | 是（y 651–760.5） | 0 |
| 打标引擎卡（editorial 与 dark 各一次） | 263.5×148.5 | 149 / 149 | 137 / 137 | 7（7 逻辑行，无折行） | 是（留白 6px） | 是（y 646–794.5） | 0 |
| 轨道节点（出报 · 21:00） | 202.2×70.5 | 71 / 71 | 59 / 59 | 3 | 是（留白 6px） | 是（y 818–888.5，未越 900 底边） | 0 |

- 面板高度随内容（70.5 / 109.5 / 148.5 三档），`h-6` 钉死已消失（`height: 148.5px`、`overflow-y: visible`）；内层 `truncate` 命中 0、`white-space: pre-line`，明细按 `\n` 逐行成立。三处 `scrollHeight ≤ clientHeight + 1` 全成立。→ **F-1 判 pass**
- 截图：dock-hover-tile-editorial.png、dock-hover-tile-dark.png、dock-hover-engine-dark.png

### ③ marimekko 横带【pass】

| 项 | 量测 |
| --- | --- |
| 带高 | `.board-strip` 72px（1440 / 1920 一致），段 `.board-segment-ink` 高 72px |
| 圆角 | 段 4px；首段 `4px 0 0 4px`、末段 `0 4px 4px 0`，中间段四角 4px |
| 三档底色（editorial，`color-mix` 计算值） | hot `color(srgb .752 .743 .729)` ≈ rgb(192,190,186) + 顶部 2px inset 强调线 `rgb(217,74,74)`；attention `color(srgb .857 .847 .830)` ≈ rgb(219,216,212)；normal `color(srgb .928 .917 .898)` ≈ rgb(237,234,229)——相邻档差 18–27 级，肉眼可辨 |
| 三档底色（dark） | hot `color(srgb .264 .276 .294 / .975)`；attention `color(srgb .155 .169 .190)`；normal `color(srgb .084 .099 .121)`；hot 强调线 `rgba(240,138,75,.85)` |
| 段名 | 名在 `.board-segment-ink` 内；有字段的 `scrollWidth ≤ clientWidth`（7 段全 false 溢出）。1440 仅「其他」有字（宽 50.1px），1920 有「游戏版块」「其他」两段；放不下的段 ink 文本为空串 |
| 下方 hairline | 无：`.board-strip` / `.dock-stage` `border-bottom-width` 均 0px、`box-shadow: none`；段间只有 2px `--color-bg-base` 缝隙 |

- 截图：dock-band-1920-editorial.png（③ 格特写，2× 放大）；dock-1440x900-editorial.png、dock-1920x1080-dark.png

### ② 引擎不可达时的进度条【pass】

| 引擎 | state / tone | 卡边框 | 轨道 | 填充 | 徽章 |
| --- | --- | --- | --- | --- | --- |
| 打标引擎 | unreachable / error | 1px `rgb(196,47,60)` = `--color-error` | 138.5×3px，底色 `rgb(138,138,138)`（editorial）/ `rgba(255,255,255,.35)`（dark），淡墨可见 | 宽 0px = **0.00%**（`value=0`、`max=1`，未把 0÷0 画成满条） | 「13 ⟳」ghost 按钮在位（`aria-label="重试打标引擎的 13 个失败任务"`，未点击） |
| 向量引擎 | unreachable / error | 1px `rgb(196,47,60)` | 138.5×3px 同上 | 0.00% | 无（失败 0，按规则不显示） |

### ① 源图标阵【fail】

- **处置**：已修复并在后续轮次复验 pass（见「① 源图标阵排序与降透明【pass】」：按 `icon` / `iconSource` 排序、兜底 40% 不透明；现代化后又改为托盘筏 + 待修托盘，第九 / 十一轮 A8 / A9 pass）。保留原始 fail 记录不改写。

- DOM 顺序（1440，26 枚 + `+5`），按 `img` 存在性：前 8 = `[有,无,无,有,有,有,有,无]`，后 8 = `[无,有,有,有,有,有,无,有]`——**不单调**，7 枚无 `img` 的瓦片散落在中间（idx 1、2、7、16、17、18、24）。
- 这 7 枚的 `svg`（`mdi:rss`）`opacity` 均为 **1**，`.tile--fallback` 计数 **0**（应为 0.4）。
- 根因（数据口径，不是渲染 bug）：后端「取不到 favicon」写成 `icon: "mdi:rss"` + `icon_source: "fallback"`（HackerNews / 单机电玩 / 博客园-粥里有勺糖 / 即将上映的电影 / 最新资讯-电玩巴士 5 枚），前端 `Boolean(feed.icon)` 因此判为「有图标」，排序与 40% 降透明分支都不触发；另 2 枚（36氪、36氪-最新资讯频道）是 `/icons/feeds/20.ico`、`/16.ico` 实测 **404**，`FeedIcon` 运行时回退到 RSS 字形，同样全不透明。
- 结论：按本轮判据（img 单调 + 0.4 降透明）**判 fail**；要过需要按 `icon_source` 或「icon 是否是可渲染 URL」排序并降透明，属代码改动，本轮只读验不改。

### 截图（覆盖 / 新增）

- `dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`（静息四格，同名覆盖）
- `dock-hover-tile-editorial.png`（4 行明细完整在面框内）、`dock-hover-tile-dark.png`、`dock-hover-engine-dark.png`（7 行完整）
- `dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（52px 摘要条）
- `dock-band-1920-editorial.png`（新增：③ 格特写，可见 8 段、hot 顶线、4px 圆角、段名「游戏版块 / 其他」）

## 第四轮复验（2026-12-09 10:14 构建）

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09 10:14）；agent-browser 会话 `dock-verify4`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 10:16–10:24（② 打标 排队 82 / 今日完成 29 / 失败 13；① 31 源 / 12 报错）
- 只读约束执行：未点击失败徽章、未改设置 / 数据；`syntopica-theme` 与 `syntopica-home-dock` 测前均为**无键**（editorial / 展开 184px），测后 `removeItem` 还原为无键（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞 184px 展开）

### ① 源图标阵排序与降透明【pass】

量测（DOM 顺序 + `getComputedStyle(svg).opacity`，`I` = 有 `img`、`F` = `.tile--fallback`、`S` = 无 `img` 且非 fallback）：

| 视口 | 瓦片 | 溢出 | DOM 序列 |
| --- | --- | --- | --- |
| 1440×900 | 26 | `+5` | `I,S,S, I×22, F` |
| 1920×1080 | 31 | 无 | `I,S,S, I×22, F×6` |

- **fallback 全部排在真 favicon 之后**：1920 下 6 枚 `.tile--fallback` 落在 idx 25–30（HackerNews / 单机电玩-游民星空 / 博客园-粥里有勺糖 / 即将上映的电影 / 最新资讯-电玩巴士 / 豆瓣电影-即将上映），其 `svg`（`mdi:rss`）`opacity` **各 0.4**；1440 容量 27（26 枚 + 1 枚溢出占位），只有 HackerNews 一枚进首屏，位于 idx 25（末位）同样 0.4。单调性成立（所有 `F` 在所有 `I` 之后）。
- 预期内的混入（如实记）：2 枚 `/icons/feeds/*.ico` 运行时 404 的瓦片仍在 `I` 段前排——36氪（idx 1，`/icons/feeds/20.ico`）、36氪 - 最新资讯频道（idx 2，`/icons/feeds/16.ico`），`icon_source=auto`、`curl` 实测两文件均 **404**，运行时回退成 `mdi:rss` 且 `opacity` 为 1（前端按 `icon_source` 判 fallback 的口径覆盖不到这类数据，brief 已预告无法预知）。
- 结论：**① 判 pass**——「取不到 favicon」的源按 `icon_source=fallback` 判据全部沉底并降到 0.4；仍有的视觉混排只来自 404 的真实 URL（数据侧问题，非本轮排序逻辑）。

### 截图（终版，覆盖同名文件）

- `dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`（静息四格：格头右侧动作、引擎卡失败徽章、③ 横带、④ 轨道）
- `dock-hover-tile-editorial.png`（36氪 5 行明细 280×109.5，面框内）、`dock-hover-tile-dark.png`、`dock-hover-engine-dark.png`（打标 7 行明细 263.5×148.5，面框内、未越视口）
- `dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（52px 摘要条 + 右端墨色实底「看队列」）
- `dock-band-1920-editorial.png`（③ 格特写，2× 放大：段名「游戏版块 / 其他」、hot 顶线、4px 圆角、2px 段缝）

> 本轮截图为终版，供 ui-review 使用。

## 第五轮复验（2026-12-09 11:08 构建）

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09 11:08），agent-browser 会话 `dock-verify5`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 11:13–11:28（数据是活的：② 打标排队 118 → 173，下文按量测时刻标注）。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build；`syntopica-theme` 与 `syntopica-home-dock` 测前均为**无键**（editorial / 展开 184px），测后 `removeItem` 还原为无键（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞 184px 展开）。

### A-8 信息自足【pass】

> 主线程裁定（2026-12-09，review.md R-22）：① ② ④ 实测 pass；③ 最宽段「生成式… 15.5」有名有值，长名按 ui-design「名字超出用省略号，不整段留空」属契约行为，判 pass-by-contract；下方依据保留复验线程原始记录。

四格静息态原样抄录（1440 / editorial，11:13 数据；未 hover）：

| 格 | 静息态读到的文字（原样） | 量测 | 判定 |
| --- | --- | --- | --- |
| ① 文章 | `26` 枚瓦片 + `+5`（=31）；状态行 `11 个源报错`；grid `aria-label="31 个源，11 个报错"` | 瓦片 28×28、9 列×3 行；`+5` 28×28；状态行 13px、`rgb(90,90,90)`（次级墨，`data-tone=note`）；dark `rgba(255,255,255,.6)` | **pass**：源数由瓦片 + `+N` 读出，报错数由状态行读出；11/31 不足半数，未落琥珀 |
| ② 打标 | 打标引擎：`13`（失败徽章）/ `今日 29 篇` / `排队 118` / `Qwen3.5-4B-UD-Q8_K_XL` / `连不上`；向量引擎：`今日 34 标签` / `排队 0` / `qwen3-embedding` / `连不上` | 两端标数 `font-size: 11px`，均 `closest('[role="img"]')` 命中 `.engine-body[role="img"]`；徽章数字 12px，在 `span[role="img"]` 内；卡边框 `1px solid rgba(26,26,26,.08)`（dark `rgba(255,255,255,.06)`）hairline | **pass**：今日 / 排队 / 模型 / 状态四件都读得出 |
| ③ 版块 | 8 段，段内原样：`生成式 AI 与… 15.5`（横排，69.5px）· `开发者工具与开源生态`（竖排，52.1px）· `游戏版块`（47.7）· `中东地缘政治与美伊关系`（36.8）· `美国新闻`（32.5）· `全球科技巨头动态`（32.5）· `中国国内新闻`（23.8）· `其他 4`（26.1） | 最宽段 69.5px；hot 段名 `scrollWidth 127 / clientWidth 55`（`text-overflow: ellipsis`，实际只读到「生成式 AI 与…」）；`开发者工具与开源生态` 竖排 `scrollHeight 120 / clientHeight 100`、`中东地缘政治与美伊关系` `132/100` 同样被裁；1920 下最宽段 95.9px，名 `127/82` 仍被裁，`开发者…` `120/58` | **fail**：值 `15.5` 读得到，但最宽段名被省略号截断，不满足「写得出版块名」；11 个活跃版块里 3 段名字读不全 |
| ④ 日报 | 轨道下两条锚点事实：`上期 2026-12-08 · 12 板成稿`、`今天 未到点`；时刻 `11:20 / 21:00 / 23:30` | 两条事实 11px、均在 `.report-track[role="img"]` 内；走过段填充 `rgb(26,26,26)`（dark `rgba(255,255,255,.9)`）vs 未走段轨道 `rgb(138,138,138)`（dark `rgba(255,255,255,.35)`）；fill 86.1/322px = 26.7%（1920 下 118.8/442） | **pass**：上期几板与今天状态都读得出，走过 / 未走颜色可辨 |

**A-8 结论：fail**——① ② ④ 三格信息自足，③ 横带最宽段名被裁成「生成式 AI 与…」，按场景「横带至少最宽的段写得出版块名与关注度值」不通过。段宽与裁切在 1440 / 1920 均复现（横向 `nowrap` 省略号、竖排 100px 高度上限），不是单视口问题。

### A-1 静息态改口径（零说明句 / 数字长在图上）【pass】

- 四格内无独立说明句、无大字数字：dock 全量数字文本节点扫描，`closest('[role="img"]')` 之外的只有 **1 条**——① 状态行 `11 个源报错`（13px；spec 明列「状态结论行」不计静息态数字）。其余数字全在图形容器内：② 两端标数 11px、③ 段值 11px / 段名 12px、④ 时刻 12px / 事实 11px、① `+5` 与 grid aria 在 `role="img"` 内。
- 格头动作槽：四格正则 `/\d/` 命中 false（读文章 / 卡住 · 看队列 / 进叙事工坊 / 读日报），摘要条折叠态同样零数字。
- 无「下一步」区（`dockText` 不含「下一步」），禁区文案扫描 `[下一步, 自动刷新器, 日报调度, 兜底, analysis_paused, ai_healthy, throughput_per_min, /api/, 字段]` 命中 **0**。

### A-2 / A-3 / A-5 / A-7 快速复核

- **A-2 pass**：② 主动作「看队列」`background rgb(26,26,26)` + 反白字（墨色实底，radius 8px），其余三格为 `rgba(0,0,0,0)` 下划线文字链；四枚动作都在格头右端（`margin-inline-start: auto`）。
- **A-3 pass**：hover 36氪瓦片 → 浮层 280×109.5、4 逻辑行、`button/role=button = 0`、可聚焦元素 0、`scrollHeight 110 = clientHeight 110`（editorial / dark 各一次）；hover 打标引擎卡体 → 263.5×148.5、7 行、按钮 0、底部 794.5 未越 900 视口。
- **A-5 pass**：折叠后 52px，摘要条 `① 文章 ② 打标 ③ 版块 ④ 日报 看队列` 零数字；过渡类只有 `opacity` + `transform`（`dock-view-enter/leave-active`），坞高 `transition-duration: 0s`（硬切，符合「高度无过渡」）；展开复原 184px。
- **A-7 pass**：坞内无第五格 / 无「下一步」区，四格动作各归各位。

### 工艺复核

- **状态词无下划线 pass**：`.dock-stage-status` 文案 `卡住 ·`，`text-decoration-line: none`，仅 `rgb(163,33,48)` 告警色（dark `rgb(255,154,163)`）。
- **引擎卡边框 hairline pass**：1px `rgba(26,26,26,.08)`（dark `rgba(255,255,255,.06)`），不是红；红只出现在状态词与失败徽章。
- **主视觉底缘同底对齐 fail（1440）**：1440 下 `.dock-source-grid` bottom **869**、`.dock-engine-cards` **878**、`.board-strip` **869**、`.report-track` **869**——② 比其余三格低 9px（卡体 100 → 109px：head 24 + body 67 + padding/border）。1920 下四格全部 **1049** 对齐。 → 已修复，见第六轮
- **附：② 打标卡 1440 内容溢出**（不阻断 A-8 读数，但属版式缺陷）：`.engine-body` clientWidth 139 / scrollWidth 153；`.engine-counts` 与进度条实宽 152.5，右缘 **575.5** 越过卡体右缘 **570.5**（越 5px），`排队 118` 落在卡片右 padding 之外。向量卡内容窄（139/139）不溢出。1440 特写 `dock-engine-1440-editorial.png` 可见（11:28 该值已变 173，溢出随数字位数不变）。 → 已修复，见第六轮

### 截图（终版，覆盖同名文件）

- `dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`（静息四格）
- `dock-hover-tile-editorial.png`、`dock-hover-tile-dark.png`（36氪 4 行明细 280×109.5，面框内）、`dock-hover-engine-dark.png`（打标 7 行明细 263.5×148.5，面框内、未越视口）
- `dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（52px 摘要条 + 墨色实底「看队列」）
- `dock-band-1920-editorial.png`（③ 特写：最宽段「生成式 AI 与…」+ 15.5，可见省略号）、`dock-engine-1920-editorial.png`（② 特写：13 徽章 / 今日 29 篇 / 排队 118 / 模型 + 连不上）、`dock-track-1920-editorial.png`（④ 特写：上期 12 板成稿 / 今天 未到点、墨色走过段 vs 灰轨道）
- 追加证据：`dock-engine-1440-editorial.png`（1440 ② 特写，计数行 / 进度条越出卡体右缘 5px）
## 第六轮复验（2026-12-09 11:36 构建）
- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09T11:36）；agent-browser 会话 `dock-verify6`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 11:42–11:52（数据是活的：② 打标排队 176 → 178，今日完成 29，失败 13；① 31 源 / 9 报错）。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build；`syntopica-theme` 与 `syntopica-home-dock` 测前均为**无键**（editorial / 展开 184px），测后 `removeItem` 还原为无键（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞 184px 展开、4 个 stage）。
- 机器负载：开工 load1 6.74 > 6，`sleep 60` 后 5.44 才开浏览器；全程只开这一个会话，`close` 收尾。
### ② 卡复验（第五轮两条工艺问题）【pass】
| 视口 | ① `.dock-source-grid` 底缘 | ② `.dock-engine-cards` 底缘 | ③ `.board-strip` 底缘 | ④ `.report-track` 底缘 | ② 卡高 / `--dock-visual-height` |
| --- | --- | --- | --- | --- | --- |
| 1440×900 | 869 | **869** | 869 | 869 | 100px / 100px |
| 1920×1080 | 1049 | **1049** | 1049 | 1049 | 100px / 100px |
- **同底对齐已修复**：1440 下四格底缘全部 869（第五轮 ②=878、比其余低 9px）；1920 全 1049。两视口均四格 `height: 100px` = `--dock-visual-height`，卡高 = 视觉区高。
| 视口 | 卡 | 内容右缘 | 计数行右缘 | 计数行溢出 | 进度条右缘 | `.engine-body` scroll/client |
| --- | --- | --- | --- | --- | --- | --- |
| 1440 | 打标 | 561.5 | 561.5 | 0.0 | 561.5 | 139 / 139 |
| 1440 | 向量 | 726.0 | 726.0 | 0.0 | 726.0 | 139 / 139 |
| 1920 | 打标 | 741.5 | 741.5 | 0.0 | 741.5 | 199 / 199 |
| 1920 | 向量 | 966.0 | 966.0 | 0.0 | 966.0 | 199 / 199 |
- **计数行溢出已修复**：1440 打标卡内容右缘 = 计数行 / 进度条右缘 = 561.5（第五轮 575.5，越 5px），`排队 176` 回到卡内；`engine-body` 横向 scrollWidth == clientWidth，两视口四张卡全不溢出。
- **模型名 + 状态词同一行**：`engine-meta` 高 18px = `line-height: 18px`，模型名与状态词 top/bottom 完全一致（1440 833–851；1920 1013–1031），`flex-wrap: nowrap` + 状态词 `white-space: nowrap`，不折行。
- 如实记（不阻断本轮判据）：1440 打标卡模型名可用宽 99px、文本需 153px，视觉上省略为 `Qwen3.5-4B-…`（hover 浮层与 `aria-label` 仍是全名 `Qwen3.5-4B-UD-Q8_K_XL`）；1920 卡宽 216.5、模型名 153px 完整显示。属「不折行」判据下的窄卡取舍。
### 信息自足（A-8 ② ④）复核：文字仍在
| A-8 ② | **pass** | 静息态原样（1440/editorial，11:44）：打标 `打标引擎 / 13 / 今日 29 篇 / 排队 176 / Qwen3.5-4B-UD-Q8_K_XL / 连不上`；向量 `向量引擎 / 今日 34 标签 / 排队 0 / qwen3-embedding / 连不上`——今日 / 排队 / 模型 / 状态四件齐；hover 浮层 250.4×141.1、7 行、未越 900 视口 |
| A-8 ④ | **pass** | `11:44 / 21:00 / 23:30 / 上期 2026-12-08 · 12 板成稿 / 今天 未到点` 全部在 `.report-track[role=img]` 内；走过段墨色 fill、未走段灰轨道仍可辨 |
- 全坞数字文本节点扫描：`closest('[role=img]')` 之外只有 ① 状态行 `9 个源报错`（spec 明列例外）；禁区文案扫描 `[下一步, 自动刷新器, 日报调度, 兜底, analysis_paused, ai_healthy, throughput_per_min, /api/, 字段]` 命中 0；无「下一步」区（`hasNextStepBlock = false`）。
- 备注（不在本轮修复范围、如实记）：③ 横带仍是第五轮 fail 态——1920 首段 `生成式 AI 与…`（`scrollWidth 127 / clientWidth 82`）、`开发者…`（120 / 58），竖排 `中东地缘政治与…`（132 / 100 上限被裁）；本轮未改 ③ 代码。
### 截图（终版，覆盖同名文件）
- `dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`（静息四格：四格同底、② 卡计数行收在卡内）
- `dock-hover-tile-editorial.png`（36氪浮层 280×109.5，面框内）、`dock-hover-tile-dark.png`（266×104，`rgb(15,23,42)` 暗底）、`dock-hover-engine-dark.png`（打标 250.4×141.1，7 行含全名 `.gguf` 与 default）
- `dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（52px 摘要条 + 墨色实底「看队列」；dark 下反白 `.9` 实底）
- `dock-band-1920-editorial.png`（③ 特写：首段仍省略号）、`dock-track-1920-editorial.png`（④ 特写：上期 / 今天 / 三时刻）
- `dock-engine-1440-editorial.png`（② 特写：计数行贴内边距、模型名省略号）、附带刷新 `dock-engine-1920-editorial.png`（不在本轮清单，避免陈旧证据）

## 第七轮复验（2026-12-09 13:30 构建）

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09T13:30，晚于本轮源码 12:26–12:32）；agent-browser 会话 `dock-verify7`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 13:37–13:46。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build；`syntopica-theme` 与 `syntopica-home-dock` 测前均**无键**（editorial / 展开 184px），中途用 `localStorage` 切主题与折叠，测后 `removeItem` 双键还原（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞高 184px、4 个 stage）。
- 机器负载：开工 load1 7.85 > 6，`sleep 60` 后 2.57 才开浏览器；全程只开这一个会话，`close` 收尾。
- 数据是活的：② 打标今日完成 321 → 322 篇、向量 744 → 747 标签，失败 6（不是 brief 里的 13），① 9 个源报错，④ 时刻 13:38 → 13:42。

#### R-23 横带两行折行（最热段两行内写全名 + 值）【部分通过：1920 pass / 1440 fail】

**1440×900（editorial，13:38 与 13:46 两次量测一致；`.board-strip` 宽 321px，8 段）**

| # | `data-layout` | 段宽 | 段内可见文字（原样） | 值 | 截断（label client vs scroll） |
| --- | --- | --- | --- | --- | --- |
| 0 | `wrap` | 69.5 | `生成式 AI 与大模型…`（第 3 行 `厂商` 被 2 行 clamp 吃掉） | 15.5 | **是** 55×30 vs 55×45 |
| 1 | `wrap` | 52.1 | `开发者工具与…` | 11.5 | **是** 38×30 vs 38×60 |
| 2 | `vertical` | 47.7 | `游戏版块` | — | 否 18×48 vs 18×48 |
| 3 | `vertical` | 36.8 | `中东地缘政治与美…` | — | 是 18×100 vs 18×132（竖排 100px 上限，契约允许非最热段省略） |
| 4 | `vertical` | 32.5 | `美国新闻` | — | 否 18×48 |
| 5 | `vertical` | 32.5 | `全球科技巨头动态` | — | 否 18×96 |
| 6 | `vertical` | 23.8 | `中国国内新闻` | — | 否 18×72 |
| 7 | `vertical` | 26.1 | `其他 4` | 4（其他计数） | 否 18×37 |

**1920×1080（editorial，13:42；`.board-strip` 宽 441px，8 段）**

| # | `data-layout` | 段宽 | 段内可见文字（原样） | 值 | 截断（label client vs scroll） |
| --- | --- | --- | --- | --- | --- |
| 0 | `wrap` | 95.9 | `生成式 AI 与` / `大模型厂商`（两行写全） | 15.5 | 否 82×30 vs 82×30 |
| 1 | `wrap` | 71.6 | `开发者工具与开源…` | 11.5 | 是 58×30 vs 58×45（契约允许） |
| 2 | `wrap` | 65.6 | `游戏版块` | 10.5 | 否 48×15 |
| 3 | `wrap` | 50.5 | `中东地缘政治…` | 8 | 是 36×30 vs 36×60（契约允许） |
| 4 | `vertical` | 44.4 | `美国新闻` | — | 否 18×48 |
| 5 | `vertical` | 44.4 | `全球科技巨头动态` | — | 否 18×96 |
| 6 | `vertical` | 32.3 | `中国国内新闻` | — | 否 18×72 |
| 7 | `vertical` | 36.3 | `其他 4` | 4（其他计数） | 否 18×37 |

- **最热段（`生成式 AI 与大模型厂商` 15.5，hot）**：1920 两行写全名 + 值 15.5 可见 → **pass**；1440 段宽 69.5（label 有效宽 55.5、字号 12px、行高 15px）只能排 2 行 × 4 字余，全名要 3 行（scrollHeight 45 > clientHeight 30），第 3 行 `厂商` 被 `-webkit-line-clamp: 2` 截掉 → **fail**。与 R-23 记录的「1920 比 1440 更差」相反：本构建 1920 更好、1440 仍读不全。
- **值颜色**：两视口所有有值段 `.board-segment-value` 均为 `rgb(26, 26, 26)` = `.board-segment-ink` 的 `color`（`--color-text-primary`）；dark 下 ink 为 `rgba(255, 255, 255, 0.9)`，值同源变量。
- **汇总 `aria-label`**：两视口均为 `活跃版块 11，热点 1，关注 8，最热 生成式 AI 与大模型厂商 15.5`，含「最热 …」✓。

### 质感层量测

| 项 | 1440 editorial | 1440 dark | 1920 editorial |
| --- | --- | --- | --- |
| ② `.home-engine-card` 底色 | `rgb(245, 240, 230)` = `--color-bg-elevated` ✓ | `rgba(17, 27, 38, 0.98)` = 同变量 ✓ | `rgb(245, 240, 230)` ✓ |
| ② `box-shadow` / 圆角 / 描边 | `rgba(26,26,26,.06) 0 1px 3px`、`10px`、`1px rgba(26,26,26,.08)` | `rgba(0,0,0,.3) 0 1px 3px`、`10px`、`1px rgba(255,255,255,.06)` | 同 1440 editorial |
| ① `.dock-source-tile` | 32×32、`color(srgb .945 .934 .915)` 不透明、四边 `0px` border、圆角 8px | 32×32、`color(srgb .066 .082 .104 / .996)`、border 0 | 同左 |
| ③ `.board-segment-ink` 底 | `background-image: linear-gradient(...)` ✓（`color-mix` 两段）、圆角 6px | 同结构（暗底渐变） | 同 editorial |
| ③ `box-shadow` inset | hot 段 `rgb(217,74,74) 0 2px inset`（热度条）；非热段 `color(srgb 1 1 1 / .35) 0 1px 0 inset`（纸张高光）✓ | hot `rgba(240,138,75,.85) 0 2px inset`；非热段同 insets | 同 editorial |
| ④ `.track-dot` | 10×10、`1px rgb(138,138,138)`（text-muted）、`outline: 3px rgb(250,247,242)`（纸色）＋ `rgba(26,26,26,.06) 0 1px 3px` | 10×10、`1px rgba(255,255,255,.35)`、`outline 3px rgb(8,12,18)`、阴影同档 | 同 1440 editorial |
| 格头 `.dock-stage-title` | 15px / 600 / Noto Serif SC ✓ | 同 | 同 |
| `.dock-connector` 细线 | 1px、`linear-gradient(to right, rgba(26,26,26,.15), transparent)` ✓ | `rgba(255,255,255,.1)` 渐变 ✓ | 同 editorial |
| ② 卡住格底（`data-alert=halted`） | `linear-gradient(to right, rgba(196,47,60,.12), rgba(0,0,0,0) 70%)`，`background-color: transparent`，`inset 2px 0 rgb(196,47,60)` → 非纯色 ✓（attention 同法 `rgba(196,136,60,.14)`） | — | — |
| 失败徽章 | `.engine-failed` = `失败 6`（红字 + 刷新图标，打标卡右上角；向量卡失败 0 不显示） | 同 | 同 |

- 卡住格说明：13:37–13:46 实机四格 `data-alert` **全空**（① 9 源报错但未卡住、② 未停机、④ 未到点），没有真实卡住态可拍；上表该行用只读 DOM 探针（临时给 `.dock-stage[data-stage=2]` 加属性读计算样式后立刻删除、随后 reload）确认规则生效，未截图、未改数据。

### 快速复核（A-8 / A-5 / A-3 / A-1）

| A-8 ③ 最热段（R-23） | **fail** | 1440 最热段 `生成式 AI 与大模型…` 第 3 行 `厂商` 被 2 行 clamp 截掉（label 55×30 vs scroll 55×45），不满足「两行内写全名」；1920 同一段 82×30 写全 + 15.5 → 仅该视口可读 |
| A-8 ② | **pass** | 静息原样（1440/1920）：`打标引擎 / 失败 6 / 今日 322 篇 / 排队 0 / Qwen3.5-4B-UD-Q8_K_XL`、`向量引擎 / 今日 747 标签 / 排队 0 / qwen3-embedding`，均在 `role="img"` 卡体内 |
| A-8 ④ | **pass** | 静息原样 `13:42 / 21:00 / 23:30 / 上期 2026-12-08 · 12 板成稿 / 今天 未到点` 全在 `.report-track[role=img]` 内，墨色走过段与灰轨道可辨 |
| A-5 | **pass** | 折叠 52px、摘要 `① 文章 ② 打标 ③ 版块 ④ 日报 读日报` 零数字、`aria-expanded=false`；`dock-view` 过渡仅 opacity/transform（摘要条 -4px、四格 +6px），坞高 `transition-duration: 0s`；展开复原 184px |
| A-3 | **pass** | 瓦片浮层 editorial `135.2×78` / dark `128.4×74.1`，各 4 行、按钮 0、面框内；引擎卡浮层 dark `250.4×122.5`、6 行、按钮 0、底部 798 未越 900 视口 |
| A-1 | **pass** | dock 文本扫描：四格动作槽零数字，数字只在图形容器（`role=img` 的 grid / strip / track / 卡体）内，唯一例外 ① 状态行 `9 个源报错` 属 spec 明列；无「下一步」「自动刷新器」「日报调度」「兜底」等说明句 |

- 如实记（不阻断）：1440 打标卡模型名 `Qwen3.5-4B-UD-Q8_K…` 省略（浮层与 `aria-label` 仍是全名）；1440 ③ 竖排 `中东地缘政治与美…` 被 100px 上限裁（契约允许非最热段省略）。

### 截图（终版，覆盖同名文件）

- `dock-1440x900-editorial.png`（13:38）、`dock-1440x900-dark.png`（13:39）、`dock-1920x1080-editorial.png`（13:42）、`dock-1920x1080-dark.png`（13:43）——静息四格；② 卡片质感 + 失败 6 徽章、③ 横带两行折行、④ 轨道节点。
- `dock-hover-tile-editorial.png`（4 行 135.2×78，面框内）、`dock-hover-tile-dark.png`（128.4×74.1 暗底）、`dock-hover-engine-dark.png`（打标 6 行含全名 `.gguf` 与 default，按钮 0）。
- `dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（52px 摘要条 + 墨色实底「读日报」，零数字）。
- `dock-band-1920-editorial.png`（③ 特写：最热段两行写全 `生成式 AI 与` / `大模型厂商` + 15.5）、`dock-track-1920-editorial.png`（④ 特写：13:42 / 21:00 / 23:30 / 上期 / 今天 未到点）、`dock-engine-1440-editorial.png`（② 特写：失败 6、今日 322 篇、排队 0、模型名省略号）。
- 追加证据：`dock-band-1440-editorial.png`（③ 特写，1440 最热段 `生成式 AI 与大模型…` 可见第 3 行被 clamp 截断）。

## 第八轮复验（2026-12-09 13:54 构建）→ 已由第九轮排行条验收取代

- 对象：同源入口 `http://localhost:5100/`（`backend-go/frontend/index.html` mtime 2026-12-09T13:54；本轮是把横带两行折行改成 11px + 最多 3 行的二修构建）。会话 `dock-verify8`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 14:00–14:17。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build；`syntopica-theme` 与 `syntopica-home-dock` 测前均**无键**，中途用 `localStorage` 切主题与折叠，测后 `removeItem` 双键还原（复核 `Object.keys(localStorage) = []`、`data-theme=editorial`、坞高 184px、4 个 stage）。
- 机器负载：开工 load1 6.10 > 6，`sleep 60` 后 2.80 才开浏览器；全程只开这一个会话，`close` 收尾。
- 数据是活的：② 打标今日 322 篇 / 向量 747 标签、失败 6；① 9 个源报错；④ 时刻 14:12 → 14:14 两次量测，`今天 未到点`。

#### R-23 二修（最热段写全名 + 值）【pass：两视口都读得出全名与值】→ 已由第九轮排行条验收取代

**1440×900（editorial，14:12；`.board-strip` 宽 321px，8 段）**

| # | `data-layout` | 段宽 | 段内可见文字（按渲染换行） | 值 | 截断（label client vs scroll） |
| --- | --- | --- | --- | --- | --- |
| 0 hot | `wrap` | 69.5 | `生成式 AI` / `与大模型厂` / `商`（3 行 11px，clamp 3） | 15.5 | 否 55×41 vs 55×41 |
| 1 | `wrap` | 52.1 | `开发者` / `工具与` / `开源…` | 11.5 | 是 38×41 vs 38×55（需 4 行；非最热段，契约允许） |
| 2 | `vertical` | 47.7 | `游戏版块` | — | 否 18×48 |
| 3 | `vertical` | 36.8 | `中东地缘政治与`＋省略号 | — | 是 18×100 vs 18×132（竖排 100px 上限，契约允许） |
| 4 | `vertical` | 32.5 | `美国新闻` | — | 否 18×48 |
| 5 | `vertical` | 32.5 | `全球科技巨头动态` | — | 否 18×96 |
| 6 | `vertical` | 23.8 | `中国国内新闻` | — | 否 18×72 |
| 7 | `vertical` | 26.1 | `其他 4` | 4（其他计数） | 否 18×37 |

**1920×1080（editorial，14:07；`.board-strip` 宽 441px，8 段）**

| # | `data-layout` | 段宽 | 段内可见文字（按渲染换行） | 值 | 截断（label client vs scroll） |
| --- | --- | --- | --- | --- | --- |
| 0 hot | `wrap` | 95.9 | `生成式 AI 与大` / `模型厂商`（2 行 11px） | 15.5 | 否 82×28 vs 82×28 |
| 1 | `wrap` | 71.6 | `开发者工具` / `与开源生态` | 11.5 | 否 58×28 vs 58×28（本轮 1920 也写全了） |
| 2 | `wrap` | 65.6 | `游戏版块` | 10.5 | 否 44×14 |
| 3 | `wrap` | 50.5 | `中东地` / `缘政治` / `与美…` | 8 | 是 36×41 vs 36×55（需 4 行；契约允许） |
| 4 | `vertical` | 44.4 | `美国新闻` | — | 否 18×48 |
| 5 | `vertical` | 44.4 | `全球科技巨头动态` | — | 否 18×96 |
| 6 | `vertical` | 32.3 | `中国国内新闻` | — | 否 18×72 |
| 7 | `vertical` | 36.3 | `其他 4` | 4（其他计数） | 否 18×37 |

- **最热段（`生成式 AI 与大模型厂商` 15.5，hot）**：1440 由第七轮「2 行 clamp 截掉第 3 行」变成 3 行写全（label 55×41 = scroll 55×41）+ 值 15.5 可见 → **pass**；1920 仍是 2 行写全（82×28）+ 值 15.5 → **pass**。两视口都不需要 hover。
- **值颜色**：`.board-segment-value` 两视口均为 `--color-text-primary`（editorial `rgb(26,26,26)`、dark `rgba(255,255,255,.9)`），与第七轮一致。
- **汇总 `aria-label`**：两视口均为 `活跃版块 11，热点 1，关注 8，最热 生成式 AI 与大模型厂商 15.5` ✓。
- 如实记（不阻断）：1440 最热段第 3 行只剩一个「商」（写全但成孤字，属排版观感）；1440 `开发者工具与开源生态` 仍需 4 行、以省略号收尾（非最热段，契约允许）；③ `中东地缘政治与美伊关系` 两视口都截断（1440 竖排 100px 上限、1920 3 行上限，契约允许）。

### 质感层与 A-8 快速复核

| 项 | 1440 editorial | 1440 dark | 1920 editorial |
| --- | --- | --- | --- |
| ② `.home-engine-card` 底色 | `rgb(245, 240, 230)` = `--color-bg-elevated` ✓ | `rgba(17, 27, 38, 0.98)` ✓ | 同 1440 editorial ✓ |
| ② `box-shadow` / 圆角 / 描边 | `rgba(26,26,26,.06) 0 1px 3px`、`10px`、`1px rgba(26,26,26,.08)` | `rgba(0,0,0,.3) 0 1px 3px`、`10px`、`1px rgba(255,255,255,.06)` | 同 1440 editorial |
| ② 卡体尺寸 | 157×100（两卡等宽） | 157×100 | 217×100 |
| ① `.dock-source-tile` | 32×32、`color(srgb .945 .934 .915)`、border 0、圆角 8px | 32×32、`color(srgb .066 .082 .104 / .996)`、border 0 | 同 1440 editorial |
| ③ `.board-segment-ink` 底 | `linear-gradient(...)`（`color-mix` 两段）+ 圆角 6px | 同结构（暗底渐变） | 同 editorial |
| ③ `box-shadow` inset | hot 段 `rgb(217,74,74) 0 2px inset`（热度条） | hot 段 `rgba(240,138,75,.85) 0 2px inset` | 同 editorial |
| ④ `.track-dot` | 10×10、`1px rgb(138,138,138)`、`outline 3px rgb(250,247,242)`＋`rgba(26,26,26,.06) 0 1px 3px` | 10×10、`1px rgba(255,255,255,.35)`、`outline 3px rgb(8,12,18)`、同档阴影 | 同 1440 editorial |
| 格头 `.dock-stage-title` | 15px / 600 / Noto Serif SC ✓ | 同 | 同 |
| `.dock-connector` 细线 | 1px、`rgba(26,26,26,.15)` → transparent 渐变 ✓ | `rgba(255,255,255,.1)` 渐变 ✓ | 同 editorial |
| 失败徽章 | `.engine-failed` = `失败 6`（打标卡右上角，红字 + 刷新图标；向量卡失败 0 不显示） | 同 | 同 |

- 静息态四格 `data-alert` 全空（① 9 源报错但未卡住、② 未停机、④ 未到点），本轮没有真实卡住态可拍，未做 DOM 探针（该规则第七轮已探针确认）。

| A-8 项 | 判定 | 依据（静息原样，不 hover） |
| --- | --- | --- |
| A-8 ③ 最热段全名 + 值 | **pass** | 复验（R-23 二修）：1440 `生成式 AI 与大模型厂商` 3 行 + `15.5`（`dock-band-1440-editorial.png`）；1920 2 行 + `15.5`（`dock-band-1920-editorial.png`）→ 已由第九轮排行条验收取代 |
| ② 两卡三行 | **pass** | `打标引擎 / 失败 6 / 今日 322 篇 / 排队 0 / Qwen3.5-4B-UD-Q8_K_XL`、`向量引擎 / 今日 747 标签 / 排队 0 / qwen3-embedding`，全在 `role=img` 卡体内；1440 模型名仍省略（浮层与 aria-label 全名） |
| ④ 轨道 | **pass** | `14:12 / 21:00 / 23:30 / 上期 2026-12-08 · 12 板成稿 / 今天 未到点` 全在 `.report-track[role=img]` 内（aria `上期 …；今天 未到点`） |
| ① 源阵 | **pass** | 23 瓦片 + `+8`、`9 个源报错`、状态胶囊在右上 |
| A-5 折叠 | **pass**（结构） | 52px 摘要条 `① 文章 / ② 打标 / ③ 版块 / ④ 日报 / 读日报` 零数字、`aria-expanded=false`；坞高 `transition-duration: 0s`，`dock-view` 过渡规则未改（沿用第七轮 opacity+translate 量测） |
| A-3 hover | **pass** | 瓦片浮层 155.2×90（4 行，按钮 0，底部 760 未越 900）；引擎卡浮层 263.5×129（6 行含 `model\Qwen3.5-4B-UD-Q8_K_XL.gguf`、`default`，按钮 0，底部 798 未越 900） |
| A-1 / A-7 | **pass** | dock 文本无「下一步」「自动刷新器」「日报调度」「兜底」说明句；数字只在图形容器与 spec 明列的 ① 状态行内 |

### 截图（终版，覆盖同名文件）

- `dock-1440x900-editorial.png`（14:12）、`dock-1440x900-dark.png`（14:08）、`dock-1920x1080-editorial.png`（14:07）、`dock-1920x1080-dark.png`（14:07）——静息四格（② 卡质感 + 失败 6 徽章、③ 横带、④ 轨道）。
- `dock-band-1440-editorial.png`（14:12，321×100：最热段 3 行写全 + 15.5）、`dock-band-1920-editorial.png`（14:07，441×100：最热段 2 行写全 + 15.5）。→ 已由第九轮排行条验收取代
- `dock-hover-tile-editorial.png`（14:13）、`dock-hover-tile-dark.png`（14:09）——瓦片浮层 4 行、面框内。
- `dock-hover-engine-dark.png`（14:10）——打标卡浮层 6 行含全名与 default，按钮 0。
- `dock-collapsed-1440x900-editorial.png`（14:14）、`dock-collapsed-1440x900-dark.png`（14:11）——52px 摘要条 + 墨色实底「读日报」，零数字。
- `dock-engine-1440-editorial.png`（14:12，156×100）、`dock-engine-1920-editorial.png`（14:17，216×100；原文件是 11:48 的旧产物 441×100，实际是横带截图，本轮重拍为真正的引擎卡特写）、`dock-track-1920-editorial.png`（14:07，442×100）。

### 遗留（供归档前处理，不阻断本轮判定）

- **制品与实现口径差**：`ui-design.md` L75 与 `specs/home-pipeline-map/spec.md` L176 仍写「48–96px 两行折行 / `-webkit-line-clamp: 2` / MUST 两行内写全名与值」，13:54 构建已改成 11px + 3 行（`HomeBoardRanking.vue` 注释标 review R-23 二修）。实现满足用户口径（写全名 + 值），但验收文本需在归档前同步，否则 specs 与代码对不上。
- 1440 最热段第 3 行孤字「商」可读但观感尖，是否再调（10.5px / 断词规则）属设计取舍，留给主线程定。

## 第九轮复验（2026-12-09 20:32 构建 · 现代化落地）

- 对象：同源入口 `http://localhost:5100/`（静态托管，20:32 构建）。会话 `dock-verify9`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 20:34–21:16。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build、未碰其它 chromium；`syntopica-theme` 与 `syntopica-home-dock` 测前**两键皆无**（`Object.keys(localStorage) = []`、`data-theme=editorial`、坞 200px 展开），测后 `removeItem` 双键复原并复核 `[] / editorial / 200px / 4 stage`（用户是 dark 主题 + 展开态，storage 里的原值就是空 → 已还原为空）。
- 机器负载：开工 `load1 4.97`（< 6）直接开测；全程只开这一个会话，`close` 收尾。
- **数据是活的（影响 A11 档位证据）**：① 20:47 快照 `上期 2026-12-08 · 12 板 / 今天 未到点`，③ attention `15.5 / 11.5 / 10.5 / 8.0 / 7.0`（热点 1 板）；② **21:00 日报真的跑了**，21:12 起 `上期 · 9 板 / 今天 已出报 9 板 / 2026-12-09`，同时 `overview` 的 `anchor_date` 从 12-08 换到 12-09、attention 重算为 `14.0 / 13.0 / 9.0 / 6.5 / 6.0` —— **热点档（≥14.5）在新一天暂时为空**，所以 A11 的热点卡证据取自 20:47 那一版数据（当时真在线上），关注 / 常温卡取自 21:05 之后。

### A1 静息文字边界【pass】

- 坞内文本节点全量扫描（1440 editorial / dark）：`role="img"` **之外**带数字的只有 3 类——
  1. `01`–`04` 阶段序号（`.dock-stage-index`，`aria-hidden="true"`，结构编号不是数据）；
  2. 引擎型号 `Qwen3.5-4B-UD-Q8_K_XL` / `qwen3-embedding`（`.engine-model`，标识符）；
  3. `失败 5`（`.engine-failed`，G3 要求的「卡右上角失败数 + 重试」）。
- 数据数字全部落在 `role="img"` 容器内：`.dock-source-visual`（33 源 / 7 报错）、`.engine-body`×2、`.rank-row__graphic`×5、`.rank-row__name`（其他 7 板）、`.report-track`。
- 无说明句：坞文本 `01 文章 | 读文章 | +10 | 待修 7 | 7 个源报错 | 02 打标 | …`，不含「自动刷新器 / 日报调度 / 兜底」；`兜底 · 23:30` 只出现在节点浮层。
- 格头动作槽四枚 `读文章 / 看队列 / 进叙事工坊 / 读日报` 零数字；折叠条 `文章 打标 版块 日报 读日报` `hasDigit=false`。
- 例外白名单命中 1 项：① 状态行 `7 个源报错`（在 `.dock-source-errors` 按钮的 `role=img` 内）。

### A8 信息自足（不 hover、逐格抄录）【pass】

| 格 | 要回答 | 静息原样读出（1440 editorial） |
| --- | --- | --- |
| ① 文章 | 多少源 / 几个报错 | 23 瓦片 + `+10`（共 33）+ `待修 7` 托盘 + `7 个源报错`；1920 为 29 瓦片 + `+4` |
| ② 打标 | 排队 / 今日 / 失败 | 打标：`排队 0` `今日 765` `失败 5` `空闲`；向量：`排队 0` `今日 1658` `空闲`（失败 0 不显示） |
| ③ 版块 | 最热版块名与值 | `生成式 AI 与大模型厂商 … 14.0`（20:47 为 `15.5`），其后 `开发者工具与开源生态 13.0` 等 5 行 + `其他 7 板` |
| ④ 日报 | 上期几板 / 今天状态 | `上期 · 12 板` `今天 未到点`（20:47）/ `上期 · 9 板` `今天 已出报 9 板`（21:15）+ `21:00 投递口` `23:30 末班` |

四格都能不 hover 答出，**pass**。附带缺陷：② 卡名在 1440 被 `失败 5` 徽章挤成 `打…`（见「本轮发现」）。→ 第十轮已修复复验

### A9 静息可见【pass】

- 1440 editorial：瓦片 n=23 `opacity=1` / `transform=none`；排行条 n=6 行 `1` / `none`；条填充 `1` / `matrix(1,0,0,1,0,0)`（scaleX 终态）；信件 `1` / 心跳 scale 中途帧；**坞内 `opacity<1` 的元素 0 个**。
- 1440 dark：同上（透明元素 0）；1920 两主题见 `dock-1920x1080-*.png`，无透明元素。
- 残留 `transform` 只有居中位移（`.engine-hint` `translate(-50%,-50%)`、`.report-node` `-5px`、`__time/__caption` `-18px`）与心跳 scale，无入场动画残留。

### A10 加工线【未覆盖】（实机在跑态未覆盖，附空闲态实测与静态审查）

- **空闲卡（实机）**：两引擎 `data-state=idle`、排队 0 → `hasFlow=false`，`.engine-flow` 根本不渲染，只有 `.engine-hint`「空闲」静止点；坞内 `animation-name != none` 的元素全量只有 `.rank-row__fill`（`rank-grow`，`iteration-count: 1`）与信件心跳，**没有任何引擎类动画** → 空闲卡不流动 ✓。
- **在跑卡（未覆盖）**：21:03–21:13 每 ~2.3s 轮询 250 次，`/api/poll` 的 `tag_queue` 与 `embedding_queue` 的 `pending/processing` 恒为 `0/0`（`completed_today` 765 / 1658），全程没有 `排队 > 0` 的卡 → 抓不到 `animation-name` 与 `iteration-count`。
- **宽屏无缝（未覆盖，附静态审查）**：`@keyframes engine-flow { from translateX(0) → to translateX(-50%) }`；`.engine-flow { width: max-content }`、两组 `.engine-flow__group { flex: none; padding-inline-end: 8px }`（间距与组内 gap 同为 8px）→ 位移恰好等于一组宽，结构上无缝；`.engine-line` 有右端 mask 渐隐。
- **不可达卡（未覆盖）**：现网无该态（`.engine-line[data-state='unreachable'] .engine-flow { opacity: .35 }` 仅静态可见）。

### A11 版块卡真字段【pass】（三档实测）

数据源 `GET /api/semantic-boards/overview`（`data.boards`，12 板，零新接口）。逐项核对：

| 项 | 热点（board 1980，20:47） | 关注（3030，21:05） | 常温（2165，21:07） | 判定 |
| --- | --- | --- | --- | --- |
| 档位徽章 | `热点`（`--color-accent-subtle` 底 / `#c12f2f` 字，12px） | `关注`（`warning-subtle` / `#805013`） | `常温`（中性 `#5a5a5a`） | ✓ |
| 卡顶线 `box-shadow inset` | `#d94a4a 0 2px`（`--color-accent`，**不是** `--color-error #c42f3c`） | `#c4883c 0 2px`（`--color-warning`） | `none` | ✓ |
| 关注度 | `15.5` = API `attention 15.5` | `11.5` | `0.0` | ✓ |
| 环比 | `+19%` = last3 56 / prev3 47 | `+33%` = 20/15 | `-40%` = 6/10 | ✓ |
| 标签 | `挂 1440 个标签` = `tag_count 1440` | 1216 | 70 | ✓ |
| 14 格矩阵 | 14 格 = `clue_days` 长 14 | 14 | 14 | ✓ |
| top3 泳道 | `具身智能与世界模型 53` / `LLM生态相关新闻 45` / `开发者的项目实践 43`，与 `thread_count_14d` 降序一致 | 50/31/15 | 20/18（API 仅 2 条泳道） | ✓ |
| 日报标题 | `开发者用 AI 开发跨端 APP` | `AI 测试 Agent 开源项目上线` | `泽连斯基敦促美国向俄施压` | ✓ |
| 浮层内 `button/a/[tabindex]` | 0 | 0 | 0 | ✓ |
| 卡尺寸 / 未越界 | 280×299，bottom 745 | 280×299，bottom 766 | 280×267，bottom 775 | ✓ |

- **`attention = null` 的版块**：本轮 payload 里没有（12 板全非 null、`data_unavailable/data_delayed` 全 false），「N 个版块热度未知」行**未覆盖**。
- **行点击**：`click .rank-row[data-board='1980']` → URL 变 `/tags/1980` ✓（随后回首页继续）。
- 行内实测：行高 20px、名字列 104px（1440）/128px（1920）、值 13px/600/`tabular-nums`、环比 up 用 `--color-accent #d94a4a`、down 用 `#8a8a8a`；条填充 热点 30% 墨 / 关注 20% 墨（`color(srgb .717 .709 .695)` / `.805 .795 .780`）。
- 观感瑕疵（不阻断）：同一列条轨右端不齐（`track` 宽 134 px vs 139 px，因值列 auto 宽度差 5px）。→ 第十轮已修复复验

### A12 信 / 字号 / 衬线【pass】（box-shadow 一项按语义判）

- **不越过当前时刻**：信件 `insetInlineStart: 132.266px`（占 `.report-route` 258px 的 51.5%）< `投递口 21:00` 节点 `52%`（134.0px），差 1.3px；实机 20:47 拍摄 `dock-track-1920-editorial.png` 与 `dock-hover-node-1440.png` 均可见信件在投递口左侧。`nowPosition` 公式 `8 + 44·now/due` 在 `now < due` 时恒 `< 52`。
- **心跳**：20:47（未到点）`animation-name: letter-heartbeat-3c5ba7d0`、`iteration-count: infinite` ✓；21:15（`state=out`）`animation-name: none`——按组件口径心跳只在 `not-due / waiting-queue / generating` 三段开，出报后停属预期。
- **无发光**：`background-image: none` ✓；`box-shadow` 实测**不是 `none`**，是中性投影（editorial `rgba(26,26,26,.06) 0 1px 3px`、dark `rgba(0,0,0,.3) 0 1px 3px`）——无彩色 `0 0 Npx` 光晕，按「无发光」语义判 pass，按字面「box-shadow: none」判不满足（如实记录）。
- **最小字号**：坞内可见文本节点 `font-size < 12px` 的数量 **0**（实测区间 12–16px）。
- **衬线**：坞内命中 serif 字族的文本节点只有 1 个 —— ④ `.date-stamp`（`"Noto Serif SC", Georgia, serif`，12px）；其余全 `ui-sans-serif`。

**A2–A7 回归（表格式建账）**

| 项 | 判定 | 依据 |
| --- | --- | --- |
| A2 四枚动作在格头右端 | **pass** | `btnRight == headRight`：385 / 731 / 1077 / 1424 |
| A2 其余为文字链 + `mdi:arrow-right` | **pass** | 三个非主动作 `background: rgba(0,0,0,0)`、无文字「→」（DOM 里 `\u2192` 命中 0），箭头是 icon |
| A2 正常态格头无状态词 | **pass** | 四格 `.dock-stage-status` 均不存在 |
| A2 主动作墨色实底 + 可读 | **fail** | 底是实底（editorial `rgb(26,26,26)`、dark `rgba(255,255,255,.9)`），但字色被 `.dock-action { color: var(--color-text-secondary) }` 覆盖成 `rgb(90,90,90)` / `rgba(255,255,255,.6)` → 编辑风约 2.4:1、暗色 **≈1.1:1（白字白底，几乎看不见）**；折叠条 `.dock-summary-action`（不带 `.dock-action`）反而正确（`#1a1a1a` / `#faf7f2`） → 第十轮已修复复验 |
| A3 浮层零按钮 | **pass** | 瓦片 155×90（4 行，0）、待修托盘 280×383（7 源含原因，0）、版块卡 280×299/267（0）、引擎卡 264×149（7 行含 `model\…gguf` + `default`，0）、轨道节点 96×32（0） |
| A4 失败徽章点击 | **未覆盖** | 未点击失败徽章（只读约束，不许触发 retry） |
| A5 折叠 52px 零数字 | **pass** | 1440 两主题 `height=52`、`hasDigit=false`、`aria-expanded=false`；坞 `transition-duration: 0s`（无高度过渡）；`.dock-view-*` 过渡属性 `opacity, transform` |
| A6 读取失败重试 | **未覆盖** | 现网无读取失败态 |
| A7「下一步」区 | **pass** | 全页 `下一步` 命中 0 |

### 与批准原型（`modern-*`）的差异

| 点 | 原型 | 实机 | 判定 |
| --- | --- | --- | --- |
| ③ 解剖 | 排行条 + top3 hover 卡 | 同（5 行 + 其他 N 板 + 三档卡框/14 格矩阵/top3 泳道/日报标题） | 一致 |
| ② 卡名 | `打标引擎` 完整、无失败徽章 | 有 `失败 5` 时卡名挤成 `打…`（`clientWidth 25 / scrollWidth 59`） | **偏差（新）** |
| ② 加工线 | 在跑态 12 个料点 | 空闲态无 flow 元素；在跑态本轮未覆盖 | 结构一致、状态未覆盖 |
| ① 溢出计数 | `+15` 独占一行 | `+10` 接在瓦片矩阵末尾 | 小差异（可接受） |
| ④ 状态句 | `今天 未到点 · 剩 7 小时` | `今天 未到点`（不带剩余时长） | 有意收敛（G1「文字只留判词」） |
| ④ 信件 | 21:00 右侧 | 21:00 左侧 1.3px | 一致（按真实时钟） |

### 本轮发现（只报不改）

1. **[阻断级观感] 主动作字色未反色（A2 fail）**：`.dock-action` 的 `color: var(--color-text-secondary)` 同时作用在 primary 变体上，盖掉 `text-inverted`。暗色主题下「读日报」是白字压白底（≈1.1:1），编辑风是 `#5a5a5a` 压 `#1a1a1a`（≈2.4:1）。修法方向：给 `.dock-action[data-home-dock-primary]` 单独放行 `color: var(--color-bg-base)`（或把变体色写在 :not([data-home-dock-primary]) 上）。折叠条同一按钮表现正常，可对照。 → 第十轮已修复复验
2. **[观感] 1440 ② 卡名被失败徽章挤成 `打…`**：`.engine-head` 里卡名与 `失败 5 ⟳` 同排竞争，153px 卡宽下卡名只剩 25px；1920 正常（85px 够）。建议卡名与徽章分行或给徽章 `flex: none` + 卡名 `min-width: 0` 的换行策略。 → 第十轮已修复复验
3. **[细节] ③ 条轨右端不齐**：值列 auto 宽度导致 `track` 134 / 139 px 两档，5px 错位。 → 第十轮已修复复验
4. **[未覆盖] A10 在跑 / A4 重试 / A6 读取失败 / A11 热度未知行**：本窗口无对应真实状态，本轮无法实机取证；A10 的在跑流动建议在打标队列非空时补一次（或写进 test-patrol 观察项）。
5. **[跨制品] 第八轮遗留的「横带两行/三行」验收文本**已在第八轮条目尾部标注「已由第九轮排行条验收取代」，`ui-design.md` L75 / `specs` L176 的横带口径仍需归档前同步（第九轮未改规划制品）。

### 截图（覆盖同名 / 新增）

- 静息（鼠标移到 (8,8) 等 900ms）：`dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`；另补 `dock-1440x900-editorial-reported.png`（21:15 出报后态：`今天 已出报 9 板` + 新一天 attention）。
- hover：`dock-hover-tile-editorial.png`、`dock-hover-tile-dark.png`、`dock-hover-tray-1440.png`（7 源报错明细）、`dock-hover-board-hot-1440.png`、`dock-hover-board-warm-1440.png`、`dock-hover-board-normal-1440.png`、`dock-hover-engine-dark.png`、`dock-hover-node-1440.png`（轨道节点浮层 `23:30 兜底`）。
- 折叠：`dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`。
- 特写：`dock-rank-1920-editorial.png`（433×140 排行条）、`dock-engine-1440-editorial.png`（328×142 两张引擎卡）、`dock-track-1920-editorial.png`（442×140 轨道）。
- 旧横带文件 `dock-band-1440-editorial.png` / `dock-band-1920-editorial.png` 保留作历史，**已由本轮排行条验收取代**。

## 第十轮复验（2026-12-09 21:46 构建）

- 对象：同源入口 `http://localhost:5100/`（静态托管，**21:46 新构建**）。会话 `dock-verify10`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 21:48–22:16。
- 只读约束执行：未点失败徽章、未改设置 / 数据、未起 dev server / build、未碰其它 chromium；测前 `localStorage` 两键**皆无**（`Object.keys=[]`、`data-theme=editorial`、坞 200px 展开），测后 `removeItem` 双键 + reload 复核 `[] / editorial / 200px / 4 stage`（用户原值就是空 → 已还原为空）。
- 机器负载：开工 `load1 8.53`（> 6）→ `sleep 60` 后降到 `2.16` 开测；全程只开这一个会话，`close` 收尾。
- 数据（21:50 快照，今日日报已出）：① `+8 / 待修 9 / 9 个源报错`；② `排队 0 / 今日 827 / 失败 5`（打标）、`排队 0 / 今日 1783`（向量）；③ attention `14.0 / 13.0 / 9.0 / 6.5 / 6.0` + `其他 7 板`；④ `上期 · 9 板 / 今天 已出报 9 板 / 2026-12-09`。

### ① A2 主动作字色（第九轮 fail）【pass】

| 视口 × 主题 | computed `color` | computed `background-color` | 对比度 |
| --- | --- | --- | --- |
| 1440 × editorial | `rgb(250,247,242)` = `--color-text-inverted` `#faf7f2` | `rgb(26,26,26)` = `--color-text-primary` `#1a1a1a` | **16.29:1** |
| 1920 × editorial | 同上 | 同上 | **16.29:1** |
| 1440 × dark | `rgb(26,26,26)` = `--color-text-inverted` `#1a1a1a` | `rgba(255,255,255,0.9)` = `--color-text-primary` `#ffffffe6` | **17.4:1**（对纯白）；按 0.9 alpha 合成坞底 `#080c12` 的有效底 `rgb(230,231,231)` 算 **14.03:1** |
| 1920 × dark | 同上 | 同上 | 同上 |

- 四档全部 = `--color-text-inverted` 压 `--color-text-primary`，与折叠条 `.dock-summary-action` **逐位一致**（editorial `#faf7f2` / `#1a1a1a` 16.29:1；dark `#1a1a1a` / `rgba(255,255,255,.9)` 14.03:1）。
- 未牵连次级动作：`读文章 / 看队列 / 进叙事工坊` 仍是 `rgb(90,90,90)` 透明底 + icon 箭头（第九轮口径不变）。
- 目视 `dock-primary-action-{1440,1920}-dark.png`：暗底上的浅色药丸 + 深字，清楚可读（第九轮「白字白底」已消失）。

### ② 失败重试片（移到加工线右端）【pass（窄卡）；宽卡变体本布局不可达】

| 量测 | 1440 editorial | 1920 editorial |
| --- | --- | --- |
| 卡宽（border-box） | 152.5px | 212.5px |
| 卡名 `scrollWidth / clientWidth` | 打标 73 / 73、向量 73 / 73 | 打标 133 / 133、向量 108 / 108 |
| 片尺寸 / 圆角 / 定位 | 34.2×28、`999px`、`position:absolute` | 34.2×28、同左 |
| 片 y 区间 / 中心 | 835–863 / cy 849 | 1015–1043 / cy 1029 |
| `.engine-line` 中心 | cy 850（差 **1px**） | cy 1030（差 **1px**） |
| 片右缘 vs 线右缘 | 560.5 vs 554.5 → 骑出 **6px** | 740.5 vs 734.5 → 骑出 **6px** |
| 与卡名 | 不相交（name bottom 795，片 top 835，**gap 40**） | 不相交（name bottom 975，gap 40） |
| 与计数 `.engine-counts` | 不相交（counts bottom 835 = 片 top 835，**0 重叠**） | 不相交（counts bottom 1015 = 片 top 1015） |
| 与进度线 `.app-progress` | 不相交（prog top 865，片 bottom 863，**gap 2**） | 不相交（prog top 1045，片 bottom 1043，gap 2） |
| 与状态词 `.engine-hint` | 不相交（`空闲` 440–485，片 526.3–560.5，**gap 41.3**） | 不相交（`空闲` 560–605，片 706.3–740.5，**gap 101.3**） |
| 状态词位置（有片时靠左） | hint cx 462.5 vs line cx 494.25 | hint cx 582.5 vs line cx 644.25 |
| 无片卡（向量）状态词 | hint cy 850 = line cy 850（居中） | hint cy 1030 = line cy 1030（居中） |
| 文案 | `5` + ⟳（`engine-retry__word` `display:none`） | 同左 |
| `aria-label` | 「重试打标引擎的 5 个失败任务」 | 同左 |

- **卡名不再被挤**：第九轮 1440 为 `clientWidth 25 / scrollWidth 59`（`打…`），本轮两档四卡全部 `scrollWidth == clientWidth`，`打标引擎` / `向量引擎` 完整（截图可见）。
- **片全在卡内**：`insideCard=true`，右缘距卡右边 10px。
- **宽卡变体（「失败 N ⟳」）未出现**：`@container engine (max-width: 219px)` 判的是卡**内容盒**——1440 内容盒 120.5px、1920 内容盒 180.5px，两档都命中窄卡分支；要看到带「失败」二字需要 border-box > 251px，本布局（两卡并排 + 16px 内边距）够不到。属未覆盖分支，非视觉缺陷。
- 目视 `dock-engine-{1440,1920}-editorial.png` + `dock-engine-1920-dark.png`：片骑在浅色加工线右端，红字数字 + 灰 ⟳，与左端「空闲」分离。

### ③ 排行条对齐（第九轮 5px 错位）【pass】

| 视口 | 前 5 行 `.rank-row__track` right | 极差 | 轨道宽 | 值列 left / right / 宽 | `text-align` |
| --- | --- | --- | --- | --- | --- |
| 1440 | `1005 × 6` 行（含「其他 7 板」汇总行） | **0px** | 123px | 1013 / 1055 / 42px | `end` |
| 1920 | `1365 × 6` 行 | **0px** | 219px | 1373 / 1415 / 42px | `end` |

- 第九轮 `track` 134 / 139 两档差 5px → 本轮行内 `left/right/width` **全等**，条轨右端与值列左端各自成一条竖线；值列定宽 42px 且 `text-align:end`，小数位不错位。
- 截图为证：`dock-rank-1920-editorial.png`（433×127）。

### 回归快查

| 项 | 判定 | 量测 |
| --- | --- | --- |
| A9 静息可见（鼠标移开 900ms） | **pass** | 25 枚源瓦片 `opacity=1` / `transform:none`；5 条排行填充 `opacity=1` / `matrix(1,0,0,1,0,0)`（scaleX 终态，`rank-grow` 只 1 次迭代）；非 icon 元素 `opacity<1` 数量 **0**（1920 另有 3 枚 `.dock-source-tile.tile--fallback` 内的 mdi 占位图标按设计 `opacity:.4`，非入场动画残留）；hover 卡已消失 |
| A8 不 hover 四格可读 | **pass** | ① `+8 / 待修 9 / 9 个源报错`；② `排队 0 / 今日 827 / 5 / 空闲` + `排队 0 / 今日 1783 / 空闲`；③ `生成式… 14.0 … 其他 7 板`；④ `上期 · 9 板 / 今天 已出报 9 板` |
| A5 折叠 52 零数字 | **pass** | 1440 两主题均 `height=52`、`aria-expanded=false`、坞内数字节点 **0**、文案 `文章 打标 版块 日报 读日报`；`.dock-summary-action` 与主动作同色同对比度 |
| 坞高 200 | **pass** | 四张静息截图对应视口均 `200.0px` |
| 最小字号 ≥12px | **pass** | 坞内可见文本 `font-size` 最小值 **12px**（区间 12–16px） |
| 衬线只在邮戳 | **pass** | 命中 serif 字族的文本节点仅 1 个：④ `.date-stamp` `2026-12-09`（`"Noto Serif SC", Georgia, serif` 12px） |
| A4 失败徽章点击 / A6 读取失败 / A10 在跑流动 | **未覆盖** | 按第九轮口径：本轮未点失败徽章（只读）、现网无读取失败态、两引擎 `排队 0` 全程 `data-state=idle`，与第九轮同因，不重复跑 |

### 与第九轮的差异（本轮新增发现，只报不改）

1. **[细节] 宽卡文案分支是死代码**：`@container engine (max-width: 219px)` 比较的是**内容盒**（1440:120.5 / 1920:180.5），而设计意图写的是卡宽（152.5 / 212.5）；两种读法都 < 219，所以「失败 N ⟳」在本布局永远不会出现。若确实想看见「失败」二字，门槛得按内容盒写（如 `max-width: 100px`）或改成容器名落到更外层。
2. **[数据] 热点档暂不可达**：21:12 日报出报后 attention 重算为 `14.0 / 13.0 / …`，`tierLabel` 门槛 14.5 → 当前无热点卡。本轮补拍 `dock-hover-board-top-1440.png`（14.0 关注档、零按钮、280×299、top3 泳道 49/46/44、`点击进版块`）。目录里的 `dock-hover-board-hot-1440.png` 仍是第九轮 21:23 拍摄的真实热点证据（15.5，**旧解剖**：卡名截断 + 表头徽章），仅作历史存证，不代表本轮布局。
3. **[观感] 片与计数 0px 相邻**：片顶 1015 = 计数底 1015（两档一致），无重叠但无呼吸；截图看仍清爽，记为可选微调项（+2px 上边距即可），不阻断。

### 截图（本轮覆盖）

- 静息（鼠标 (8,8) 等 900ms）：`dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`。
- 引擎卡特写（含重试片）：`dock-engine-1440-editorial.png`（313×128）、`dock-engine-1920-editorial.png`（433×128）、附 `dock-engine-1920-dark.png`（433×128）。
- ③ 排行条 / ④ 轨道：`dock-rank-1920-editorial.png`（433×127）、`dock-track-1920-editorial.png`（466×199）。
- 主动作特写：`dock-primary-action-1440-dark.png`、`dock-primary-action-1920-dark.png`（均 77×28）。
- 折叠：`dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`。
- 版块 hover：`dock-hover-board-top-1440.png`（关注档，280×299，零按钮）；`dock-hover-board-hot-1440.png` 未覆盖（见上第 2 条）。

## 第十一轮复验（2026-12-09 23:16 构建 · 终审收尾）

- 对象：同源入口 `http://localhost:5100/`（静态托管，**23:16 新构建**）。会话 `dock-verify11`，Chromium headless，1440×900 与 1920×1080、dpr 1；只读，实机窗口 23:17–23:47。
- 只读约束执行：未点失败徽章 / 未点重试片、未改设置 / 数据、未起 dev server / build、未碰其它 chromium。测前 `localStorage` 两键**皆无**（`Object.keys=[]`、`data-theme=editorial`、坞 200px 展开），测后 `removeItem` 双键 + reload 复核 `[] / editorial / 200px / 4 stage / 未折叠`（与原值逐项一致）。会话 `close` 收尾，`pgrep chromium` = 0。
- 机器负载：开工 `load1 6.73` → `sleep 60` 降到 `2.83` 开测；测中另一会话起 `go build`+`vitest`，load 峰值 **19.4**（load 13–19 期间单张视口截图 30–50s，出现过一次 `page_wedged`），回落后 1.5s/张，剩余三档一次性补完。本轮账：**budget: hit**（约 30 分钟 / 40 次调用，超 25 分钟界；未新增采集项，只补完 brief 已列项）。
- 数据（23:40–23:44 四档一致）：① `+9 / 待修 8 / 8 个源报错`；② `排队 0 / 今日 929`（打标）、`排队 0 / 今日 1924`（向量）、失败 `5`；③ attention `14.0 / 13.0 / 9.0 / 6.5 / 6.0` + `其他 7 板`；④ `上期 · 9 板 / 今天 已出报 9 板 / 2026-12-09`、`21:00 投递口`、`23:30 末班`。

### ① R-30 宽卡重试片全称（1920）【pass】

| 量测 | 1440 editorial / dark | 1920 editorial / dark |
| --- | --- | --- |
| 卡 border-box / 内容盒 | 152.5px / 121px | 212.5px / 181px |
| 卡名 `scrollWidth / clientWidth` | 打标 73 / 73、向量 73 / 73 | 打标 **133 / 133**、向量 108 / 108 |
| `.engine-retry` 文案 | `5`（无「失败」） | **`失败 5`** |
| `.engine-retry__word` `display` | `none` | `inline` |
| 片尺寸 / 位置 | 34.2×28；x 526.3–560.5、y 835–863 | 69.4×28；x 671.09–740.5、y 1015–1043 |
| 片右缘距卡右 | 10px | 10px（740.5 vs 750.5） |
| 状态词（空闲）区间 | x 440–485、y 841–859 | x 560–605、y 1021–1039 |
| 片 × 状态词相交 | **false**（gap 41.3px） | **false**（gap 66px） |
| 片顶 vs 卡名底 | gap 40px | gap 40px |
| 片在卡内 | true | true |
| `aria-label` | 重试打标引擎的 5 个失败任务 | 同左（全称，窄卡也不丢） |

- 两档四卡卡名 `scrollWidth == clientWidth`，第九轮 1440 的「打…」未复现；`@container engine (max-width: 149px)` 判内容盒（1440=121、1920=181），宽卡分支**本轮实机出现了**（第九轮记为死代码的分支已由阈值 219→149 修正）。
- 目视 `dock-engine-1920-editorial.png` / `-dark`：左卡「● 空闲」在左、「失败 5 ⟳」红字压在线右端，两者分离；1440 卡「5 ⟳」。

### ② R-33 已出报信落筒【pass】

| 量测 | 1440 editorial / dark | 1920 editorial / dark |
| --- | --- | --- |
| `.report-track` `data-state` | `out` | `out` |
| `.report-letter` 数量 | **0** | **0** |
| `.report-mailbox` `data-delivered` | `true` | `true` |
| 邮筒图标 path 头 | `M5 9h4v2H5V9m17 0v9a`（= `mdi:mailbox-up`） | 同左 |
| `.report-mailbox__check` | **0** | **0** |
| `.report-route__fill` 宽 / 线宽 | 113.52 / 258 = **44%** | 166.31 / 378 = **44%** |
| 实墨段右缘 − 投递口节点中心 | **−0.02px** | **0px** |
| 投递口节点 `data-kind` / 位置 | `done` / 52% | 同左 |

- 图标按 `@iconify-json/mdi` 逐条比对：`mailbox-up` body 为 `M5 9h4v2H5zm17 0v9a2 2 0…`，`mailbox` 是 `M17 4H7a5 5 0…`——DOM 里量到的正是 `mailbox-up`，且 `__check` 勾角标已不存在（`data-delivered` 也在）。
- 目视 `dock-track-{1440,1920}-{editorial,dark}.png`：实墨只走到 21:00 投递口实心点，右侧到 23:30 是浅灰虚线位，约 23:44 的「现在」游标**不在**线上（信已落筒）。

### ③ R-34 空闲无进度线【pass】

| 量测（四档同值） | 打标引擎 | 向量引擎 |
| --- | --- | --- |
| `[role="progressbar"]` 数 | **0** | **0** |
| 卡内最后子元素 | `.engine-body`（53px 高） | `.engine-body`（53px 高） |
| ≥90% 卡宽且高 ≤6px 的元素（=满宽亮线） | **[]** | **[]** |
| 状态 | `idle` + 「空闲」 | `idle` + 「空闲」 |

- 1440 / 1920 两档卡底只剩 `.engine-body`（计数行 + 加工线），第九轮的「恒满条」亮线已消失；`showProgress` 对 `idle` 直接不出（与 spec「空闲不出进度线」一致）。

### 回归快查

| 项 | 判定 | 量测 |
| --- | --- | --- |
| A9 静息可见 | **pass** | 四档 `faded` 均为 **0**（坞内无 `opacity<1`、无 `matrix(0,…)` 残留）；5 条排行填充终态 `matrix(1,0,0,1,0,0)`、无存活动画。**取证口径补充**：brief 的 900ms 有时仍落在入场动画里（首测 1440 曾读到 5 条 `scaleX(0)`），需再等 `getAnimations()` 归零（≤600ms）再量/拍——不是缺陷，是入场时序，写入下一轮口径 |
| A5 折叠 52 零数字 | **pass** | 1440 两主题：`height=52`（summary 51 + 1）、`aria-expanded=false`、toggle `aria-label=展开前景坞`、数字节点 **[]**、文案 `文章 打标 版块 日报 读日报`；`.dock-summary-action` editorial `#faf7f2`/`#1a1a1a`、dark `#1a1a1a`/`rgba(255,255,255,.9)` |
| 坞高 200 | **pass** | 四档 `dockH=200`；折叠态 52（两主题） |
| 最小字号 ≥12px | **pass** | 四档坞内可见文本 12–16px，最小 **12px** |
| A2 主动作字色（dark） | **pass** | `color: rgb(26,26,26)` = `--color-text-inverted` `#1a1a1a`；底 `rgba(255,255,255,0.9)` = `--color-text-primary`；editorial 为 `#faf7f2` 压 `#1a1a1a`（两档均与折叠条同色） |
| 衬线只在邮戳 | **pass** | 四档命中 serif 字族的文本节点仅 `.date-stamp 2026-12-09`（`"Noto Serif SC"` 12px） |
| A4 点击失败片 / A6 读取失败 / A10 在跑 / A11 热度未知 | **未覆盖** | 本轮仍未点失败片（只读）、现网无读取失败、两引擎全程 `排队 0`、attention 最低 6.0（无未知行）；与第九/十轮同因 |

### 本轮旁证（只报不改）

1. **[瞬时态] 23:39 一次「连不上」**：测 1920 时后端 `go build` 重启导致 AI 探活瞬时失败，引擎卡变 `连不上` + 重试片仍显示「失败 5 ⟳」，两者目视不相交（片 x 671、药丸约 560–630）；几十秒后复测回到 `idle/空闲`，终版截图取的是 idle 帧。
2. **[方法] 元素级截图本轮不可用**：`agent-browser screenshot <selector>` 在 `page_wedged` 时段截出空白/错位图（560B 的同色块），改用「视口截图 + 本地按 `getBoundingClientRect` 裁切」产出特写，坐标与量测同源；视口图（`dock-*x*-*theme*.png`）是唯一原始证据，特写均由它派生。
3. **[口径] 1440「连不上」长药丸 × `5 ⟳`** 未实测：本轮 1440 只遇到 idle，按宽度估算（药丸 ≈62px 起 440、片起 526.3）仍有 ~24px 余量，但建议下轮遇到真实 `unreachable` 时补一次量测。
4. **[制制品] 两处历史标题降级**：`report.md` 里第八轮遗留的 `### R-23 横带…` / `### R-23 二修…` 被 `ui-verification-trace.sh` 当成轮次账块（编号非整数）而报红，本轮只把这两行从 `###` 降为 `####`（内容未改）。前九轮均无 `### R-<N>` 轮次账块（零块 fail-open），本轮也未伪造 R-1…R-11，预算账记在本节文字里（`budget: hit`）。

### 截图（本轮覆盖，17 张）

- 静息（鼠标 (8,8) + 900ms + 动画归零）：`dock-1440x900-editorial.png`、`dock-1440x900-dark.png`、`dock-1920x1080-editorial.png`、`dock-1920x1080-dark.png`（1440×900 / 1920×1080 全视口）。
- 引擎特写：`dock-engine-1440-editorial.png`（313×128）、`dock-engine-1440-dark.png`（313×128）、`dock-engine-1920-editorial.png`（433×128）、`dock-engine-1920-dark.png`（433×128）。
- ③ 排行条 / ④ 轨道（已出报落筒）：`dock-rank-1920-editorial.png`（433×127）、`dock-track-1440-editorial.png`（346×199）、`dock-track-1440-dark.png`（346×199）、`dock-track-1920-editorial.png`（466×199）、`dock-track-1920-dark.png`（466×199）。
- 折叠：`dock-collapsed-1440x900-editorial.png`、`dock-collapsed-1440x900-dark.png`（1440×900）。
- 主动作特写：`dock-primary-action-1440-dark.png`、`dock-primary-action-1920-dark.png`（均 77×28）。
- 结论：R-30 / R-33 / R-34 **三项全 pass**，回归六项 pass、四项未覆盖（环境不可达）；无新增 fail 项。`bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-dock-visual-first` → **exit 0**：`report.md 建账 41 条（pass 33 / fail 2 / 未覆盖 6），点名截图 31 张全部在盘`。
