<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-approved-at: 2026-12-10 用户对话「可以，就这样」+ 两条追加要求（现代化动效 / 阅读层保留版块） -->
<!-- ui-stage: data -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- constraint-domains: home-pipeline, reading, content-enrichment -->

> L0 契约。改在哪、为什么见 `design.md`（D1–D8）；根因与范围见 `proposal.md`。本文件只定「长什么样、怎么走」。

## User Journey

**入口**：桌面 `/` 首页脉络地图（底部前景坞 + 建筑 HUD + 坞内队列抽屉），以及首页阅读层的三栏阅读页。

| 任务 | 角色 | 走法 |
| --- | --- | --- |
| 主：一眼看清四个阶段今天怎么样 | 单用户 | 扫一眼四格主视觉与阶段态着色（与旧合同一致），面板本身不再是一层黄纸 |
| 主：出事了去处理 | 单用户 | 找第一个卡住阶段的实底动作 / 坞内队列抽屉 / HUD 里的动作 |
| 主：读文章 | 单用户 | 进阅读层三栏：左栏选源、列表选文、右栏阅读 |
| 次：想看具体数字与原因 | 单用户 | hover 浮层给明细（沿用旧合同的零按钮浮层）；队列卡片行 hover 给完整错误 |

不新增任何写路径、交互路径或路由。

## Information Architecture

```
/ 首页地图
├─ 顶部控制条（沿用，不改）
├─ 建筑 HUD（点站打开）           360px（full）/ 252px（preview）
│   ├─ 站名 + 站标
│   ├─ 结论行（一句话状态 / 告警原因）
│   ├─ 主视觉（该站一个主图形或主数字）
│   └─ ≤3 个分组，每组 ≤3 行；细节进 hover
├─ 底部前景坞（200px 展开 / 52px 折叠，沿用旧合同 IA）
│   └─ 控制列 + 四格（文章 / 打标 / 版块 / 日报），格头 + 主视觉
└─ 坞内队列抽屉（480px）
    ├─ 三数卡（活跃任务 / 今日完成 / 失败）
    ├─ 筛选 chip（全部 / 待处理 / 打标中 / 已完成 / 失败）+ 重试失败
    └─ 卡片行列表：标题（≤2 行）/ 来源 · 时间 / 状态徽章 + 重试次数 + 错误摘要

阅读层三栏
├─ 左栏（文件夹 / **版块** / 分类，玻璃）—— 版块为本次新增分区，用户 2026-12-10 拍板保留
├─ 中栏文章列表（玻璃，行式 + 留白）
└─ 右栏阅读区（不透明纸面，880px 纸面 / 760px 阅读列）
```

## 美术指导（Art Direction）

> 沿革：2026-12-10 用户在对话里定方向——「淡黄 + 黑宋体居多，太丑了」，选 **C 玻璃 HUD**、衬线只留文章正文、范围首页 + 阅读页、覆盖旧坞合同。同日追加三条用户拍板：**V6 的剂量上限（glass ≤2 处等）改为用途判据**（`prototype-content.md` 已同步修订，玻璃不再按数量卡），**阅读层背景透出地图**（否则两栏玻璃无底可模糊），**玻璃统一一档 `.78`**（`.62` 档实测次级与弱化文字不达对比度下限）。
**2026-12-10 用户批准原型**（对话原话「可以，就这样」），并追加两条要求：① **注意现代化的动画应用**；② 阅读层左栏引入的**版块**概念「原本没有，不过我觉得更好」→ **保留为正式信息架构**（不是原型临时元素）。旧合同 `archive/2026-12-10-rework-home-dock-visual-first` 的**表面**（纸与墨、暖米黄底、其「明确不做」里的「不出现玻璃拟态」）作废；其**信息架构、字号阶梯、四格主视觉形态、状态四态、动效纪律**继续有效。`archive/2026-09-17-redesign-reading-pane` 的「标题 / 导语衬线」作废，阅读列版式与工具栏语言继续有效。

**玻璃表面（Layer 2 新增 token 族，两套主题各一套）**

| token | editorial（浅） | dark |
| --- | --- | --- |
| `--glass-bg`（**统一一档**，不分档） | `rgba(255,255,255,.78)` | `rgba(17,27,38,.80)` |
| `--glass-blur` | `24px` | 同 |
| `--glass-saturate` | `1.4` | `1.2` |
| `--glass-highlight`（内侧 1px 高光） | `rgba(255,255,255,.70)` | `rgba(255,255,255,.10)` |
| `--glass-edge`（外侧 1px 勾边） | `rgba(16,24,40,.08)` | `rgba(255,255,255,.08)` |
| `--glass-shadow`（**只有一层**） | `0 12px 32px rgba(16,24,40,.16)` | `0 12px 32px rgba(0,0,0,.45)` |
| `--glass-text` / `-secondary` / `-muted` | `#0f172a` / `rgba(15,23,42,.72)` / `rgba(15,23,42,.52)` | `rgba(255,255,255,.92)` / `.72` / `.52` |
| `--glass-card`（玻璃面板内的卡片底，冷白） | `#ffffff` | `#18212b` |
| `--panel-paper`（阅读区不透明纸面，冷白） | `#f8f9fb` | `#0e161d` |
| 圆角 | 面板 16 / 卡 12 / 条 6 | 同 |

- 面板 = `--glass-bg` + `backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate))` + **双线描边**（内侧高光走伪元素、外侧勾边走 `border`）+ `--glass-shadow`（**只一层**）。单线描边 MUST NOT（玻璃没有厚度感）；描边 MUST NOT 写进 `box-shadow`（V6：阴影只允许一层）。
- 面板**内部**的卡片（引擎卡、队列卡片行、列表行）用不透明 `--glass-card`（冷白），MUST NOT 双层玻璃叠加（成本翻倍且文字对比度不可控），也 MUST NOT 用 editorial 的 `--color-bg-elevated`（米黄 #f5f0e6 —— 淡黄正是本次要去的）。
- 阅读区纸面用 `--panel-paper`（冷白）；**全局 `--color-bg-*` 一律不动**（tags 控制台不在本次范围）。
- 纸感由衬线正文 + 行距 + 列宽承担，不靠暖黄底色。
- **状态徽章 / pill 的文字色 MUST 用 `-text` 系 token**（`--color-error-text` / `--color-warning-text` / 实现期新增的 `--color-success-text`），MUST NOT 直接用 `--color-error` / `--color-success`——12px 文字在深底上不达 4.5:1（实测 dark 失败 2.63:1）。
- **面板内的冷灰 MUST 走 Layer 2 token**（实现期新增 `--color-panel-sunken` / `--color-panel-skeleton`），MUST NOT 在面板作用域内私自重绑全局 token 或写颜色字面量；原型可先声明同名 token 占位。
- **阅读区纸面的骨架色**单独一档 `--color-pane-skeleton`（editorial `#e6e9ee` / dark `#22303d`）——纸面不在玻璃作用域内，不能套玻璃内的 `--color-panel-sunken`（dark `#0d1218` 与 `--panel-paper` `#0e161d` 对比只有 1.03，看不见）。
- **玻璃面板内的底轨与骨架**：`--color-panel-sunken`（editorial `#eceff3` / dark `#0d1218`）与 `--color-panel-skeleton`（editorial `#d5dbe3` / dark `#22303d`）——占位 MUST 比轨道显眼（原型实测色差 editorial 1.21 / dark 1.40）。
- `backdrop-filter` MUST NOT 做动画（过渡只允许 transform / opacity / box-shadow，沿用旧纪律）。
- 强调色只给「此刻该看这儿的那个」；告警色只在有告警时出现；不用红绿语义色表达涨跌。

**字体与尺度**

- `--font-sans`: `"Noto Sans SC", ui-sans-serif, system-ui, sans-serif`（自托管 `@fontsource/noto-sans-sc` 400/500/600/700，unicode-range 分片，与现有 serif 同机制）。面板 / 坞 / HUD / 抽屉 / 列表 / 阅读区标题与导语一律 `var(--font-sans)`，MUST NOT 靠继承。
- **衬线只留文章正文**（`ArticleContent` 正文段落）；标题（`.article-title-full`）与导语（`.lede`）改无衬线。
- 数字一律等宽（`tabular-nums` + 600，沿用旧合同）。阶梯沿用旧合同：格名 16/650、卡名 15/650、标签动作 13/500、注释 12/400、数值 12–14/600 等宽。**最小 12px**。
- 面板内节奏：HUD 行高 28–32px、组距 16px；队列卡片行高 72–76px（**行高稳定优先**：标题块预留两行高，meta 行恒在卡内）、组间 12px；列表行留白 8px。

**图标**：沿用旧合同的 mdi 线性 1.5–1.75 描边款，新增项先进 `iconify-subset.json`（`pnpm generate:icons`）。

## 动效（现代化）

> 用户 2026-12-10 批准时追加：「注意现代化的动画应用」。原则：**现代但不吵**——动效只用来表达「东西从哪来、现在在看哪、状态变了」，不用来装饰。

**缓动与时长（实现期进 `main.css` 的 `@theme static`）**

| token | 值 | 用途 |
| --- | --- | --- |
| `--ease-spring` | `cubic-bezier(0.16, 1, 0.3, 1)` | 面板 / 抽屉 / 浮层的**出现**（进场要「到位感」，尾巴长是优点） |
| `--ease-standard` | `cubic-bezier(0.4, 0, 0.2, 1)` | 面板 / 抽屉 / 浮层的**消失**（退场要干脆，不回弹）+ hover、状态切换、数字变化 |
| `--duration-fast` / `-base` / `-slow` | `120ms` / `200ms` / `320ms`（沿用现有） | 快 / 常规 / 面板级 |

**允许的动效清单**

1. **面板出现 / 消失**（HUD、队列抽屉、hover 浮层、阅读层两栏）：`opacity 0→1` + `translateY(6px) → 0`（抽屉用 `translateX`）。**出现**用 `--duration-base` + `--ease-spring`；**消失**用 `--duration-base` + `--ease-standard`（退场不弹回）。
2. **hover**：卡片 `translateY(-1px)` + 单层阴影加深，120–160ms；玻璃面板 hover 只允许动 `box-shadow` 与描边高光的 `opacity`。
3. **状态切换**（normal ↔ loading / empty / error）：内容交叉淡入 160ms，**不动布局属性**（高度瞬切）。
4. **数字变化**：520ms 轻闪（`opacity`），沿用旧坞合同。
5. **列表行入场**：8px 上浮 + 淡入，40ms 错落，≤540ms。
6. **「在跑」的循环动效**（沿用旧合同）：加工线流动、状态点呼吸、信心跳——只有这三类允许无限循环。

**硬约束**

- 只允许动 `transform` / `opacity` / `box-shadow`；**`backdrop-filter` MUST NOT 做动画**（模糊半径与饱和度不插值）；MUST NOT 动 `height` / `width` / `top` / `left`；MUST NOT 用 `transition-all`。
- **「动」指会触发布局重排、合成层重建或模糊插值的属性**。悬停 / 焦点态的 `background-color` / `color` / `border-color` 过渡**允许**（无布局代价，且属既有交互反馈），但 MUST NOT 改回 `transition-all`，MUST NOT 把 `width` / `height` / `top` / `left` / `backdrop-filter` 列进过渡属性。
- **基态必须可见**（`opacity: 1`、`transform: none`）；入场用 `backdrop`/`backwards` 填充在延迟期藏住起始态，MUST NOT 把基态写成 `opacity: 0` 再靠关键帧 `forwards` 撑。
- `prefers-reduced-motion: reduce` 下所有动效 `none` 且停在终态可见；循环动效全停。
- >5s 的动效 MUST 提供暂停控制（V5）；除上面第 6 条三类外 MUST NOT 无限循环脉冲。
- 骨架用静止底色 + 扫光（沿用 `main.css` 现有 `skeleton`），MUST NOT 无限脉冲。

## Interaction Contract

- **不新增交互路径**。hover 明细浮层、坞折叠、格头动作、队列筛选与重试、阅读层三栏切换全部沿用既有实现与口径。
- **建筑 HUD**：点站打开完整卡（沿用），内容重排为「结论 + 主视觉 + ≤3 组」；分组超过 3 组时，其余进 hover 明细或「看队列 / 看调度器」动作，MUST NOT 靠滚动堆叠。
- **队列抽屉**：卡片行**整行不可点**（无详情页）；错误摘要截断，hover 出完整错误（沿用原 `title` 语义）；筛选 chip 与「重试失败」沿用；空态只写原因，MUST NOT 编造不存在的动作（筛选后为空才给「看全部」）。
- **阅读层**：左栏 / 列表 / 阅读区的选中态与工具栏沿用既有实现，只换表面与留白。
- **阅读层左栏「版块」分区**（本次新增，用户拍板保留）：列出活跃版块，右侧数字是该版块的**标签数**（侧栏既有语言：分类区=源数、版块区=标签数；**不是文章数**）；点击某个版块 = **在阅读层内过滤文章列表**（复用「文件夹」的过滤机制，走既有 `concept_id` 过滤，不跳转、不新增写路径）；再点一次或点「全部」复位。MUST NOT 因为版块分区新开轮询或拉昂贵详情（复用既有 `/api/semantic-boards?status=active`）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 面板表面 = 玻璃（半透明 + 模糊 + 双线描边 + 软阴影），面板内卡片不透明 | `panel` | 双层玻璃、霓虹、大面积渐变、第二强调色 | pinned（用户 2026-12-10） |
| D2 | 四个界面玻璃**统一一档**（`--glass-bg` `.78` + 24px 模糊），不分档 | `panel` | 两档不透明度、为通透牺牲对比度 | pinned（用户 2026-12-10 拍板：`.62` 档实测次级与弱化文字不达对比度下限） |
| D3 | 阅读层背景**透出地图**，左右两栏玻璃才有底可模糊；阅读区仍是不透明纸面 | `panel` | 阅读区玻璃 / 阅读层不透明底 | pinned（用户 2026-12-10 拍板） |
| D4 | 衬线只留文章正文；标题 / 导语 / 所有面板文字无衬线 | `page` | 面板内衬线、靠继承取字体 | pinned（用户 2026-12-10） |
| D5 | HUD 重排为「结论 + 主视觉 + ≤3 组」，细节进 hover | `panel` | 十几组键值行连排、靠滚动堆叠 | pinned |
| D6 | 队列抽屉 7 列表格 → 3 段卡片行，宽度 420 → 480px | `drawer` | 表格、缩字号、<12px 文字 | pinned |
| D7 | `backdrop-filter` 不做动画；玻璃不可用时回退不透明 `--glass-card`（冷白，MUST NOT 回退米黄 elevated） | `panel` | 模糊半径过渡、`transition-all` | pinned |

## Data Provenance

零新接口。原型 fixture 字段全部来自既有端点，字段名与口径不变：

| 数据项 | source | 说明 |
| --- | --- | --- |
| 坞四格全部读数 | `api /poll` + `GET /semantic-boards/overview` + `api /feeds` + `api /articles/stats` | 沿用旧合同 provenance 表，口径不动 |
| 建筑 HUD 结论 / 分组 / 动作 | `api /home/map` 快照 + 既有 `deriveHomeMap` 派生 | 只重排，不改判据 |
| 队列三数卡 / 卡片行 | 既有队列状态与任务列表端点（`TagQueuePanel` / `EmbeddingQueuePanel` 现用） | 字段名与筛选口径不变，只改呈现 |
| 阅读层左栏 / 列表 / 正文 | 既有分类 / feed / 文章列表 / 文章详情端点 | 只换表面与字族 |
| 阅读层左栏**版块**列表 + 各自标签数 | `GET /semantic-boards?status=active`（既有端点，已返 `tag_count`） | 本次新增分区；读既有端点，MUST NOT 新开定时拉取 |
| 阅读层按版块过滤文章列表 | `GET /articles?concept_id=<boardId>`（既有端点，前端 `ArticleFilters.concept_id` 已有） | 复用「文件夹」过滤链路，不新增端点 |
| 原型 fixture 的具体取值 | none | needs-approval：原型不连 API，值为示例占位；实现期由真实端点替代，批准原型即批准本行 |

## 明确不做

- 不做第二套表面（除玻璃与阅读区纸面外不引入第三种质感）；不做霓虹、大面积渐变、第二强调色
- 不做 `backdrop-filter` 动画、不做 `transition-all`、不做布局属性过渡
- 不出现 <12px 文字、不出现新颜色字面量（只用 Layer 2 token 或基于 token 的 `color-mix`）
- 不动数据口径、接口、坞高（200 / 52）与折叠行为、四格主视觉形态与信息架构、地图 3D 场景
- 不动 tags 控制台（雷达 / 叙事工坊 / 日报台）的任何面板
- 不新增写操作、路由或交互路径

## State Matrix

四界面（坞 / HUD / 队列抽屉 / 阅读层）× 四态：

| 态 | 触发 | 画面 | 恢复 |
| --- | --- | --- | --- |
| loading | 首屏未对账 / 列表在取 | 与内容同形的骨架（沿用既有骨架组件）；玻璃面板内骨架用 `--color-panel-skeleton`，阅读区纸面用 `--color-pane-skeleton`（MUST NOT 落回全局 `--color-skeleton-base` 暖黄） | 对账完成自动 |
| empty | 无数据（无源 / 无任务 / 无文章 / 未选文） | 按格 / 按区给**各自的空因**（MUST NOT 四格共用一句）；一句空态短语 + 一个去向动作（沿用既有文案与动作）；**确实没有可承接动作时只写原因，并写清为什么没有动作**（MUST NOT 编造动作），此时格头动作按钮一并收起。空态下格头徽章、三数卡、筛选 chip MUST 随态降级：**不显示具体读数，也不填 0**。**筛选 chip 的例外**：**筛选后为空**（有任务但当前筛选下没有）时 chip 行**保留作导航**（不带任何计数，可切回「全部」）；**真空库**（一个任务都没有）时 chip 行整块隐藏 | 有数据自动 |
| error | 端点失败 / 任务失败 | 告警两级语言（`--color-warning-*` / `--color-error-*` 浅底 + 2px 竖线 + 告警色文字，沿用）；队列卡片行错误摘要截断 + hover 全文 | 重试动作 / 重读 |
| normal | 成功对账 | 主视觉 + 读数；强调色只给「此刻该看的那一个」 | — |

玻璃特有态：

| 态 | 触发 | 画面 |
| --- | --- | --- |
| 玻璃回退 | `backdrop-filter` 不可用，或用户偏好减少透明 | 面板回退到不透明 `--glass-card`（冷白，dark `#18212b`）+ 保留双线描边与阴影；内容与排版不变。**MUST NOT 回退到 `--color-bg-elevated`（米黄）**——减少透明的用户不该拿到淡黄面板 |
| 可读性下限 | 面板压在亮/暗地图内容上 | 面板底不透明度 ≥ `.78`（统一档）；主文字与次级文字对面板底 ≥ 4.5:1，弱化文字 ≥ 3:1 且 MUST NOT 承载唯一信息；仍不达标时 MUST 报契约修订，SHALL NOT 私自调色或降标准 |
| 合成异常 | Chromium 把半透明条重绘到 WebGL 画布（既有坑） | 原型阶段 MUST 实测；出现则该面板改用不透明 `--glass-card` + 保留描边阴影（回退态） |

## Layout Contract

- **页面**：`/` = `workspace` + 固定视口栅格（沿用 `layout.md` 例外登记的首页条目，坞仍是舞台内绝对定位 DOM 层 `inset: auto 0 0`）；阅读层沿用既有三栏壳。**不新增页面级纵向分区、不改四模式枚举**。
- **目标视口**：1440×900、1920×1080（双视口验收）。
- **HUD**：360px（full）/ 252px（preview）不变；`panel` 模式，面板放置与避让沿用既有 `homeStationPlacement`。
- **drawer**：队列抽屉 480px（`AppDrawer`，从 420px 加宽以容纳卡片行）；其余弹窗档位不变。
- **dialog**：无新增。

## Component Reuse

| 用途 | 组件 | 说明 |
| --- | --- | --- |
| 玻璃面板容器 | `AppGlassSurface.vue`（**新增**） | 唯一玻璃实现：底 / 模糊 / 双线描边 / 阴影 / 圆角 / 回退；四界面复用，MUST NOT 各写一套 |
| 抽屉 / 按钮 / 浮层 / 骨架 / 进度 | `AppDrawer` / `AppButton` / `AppTooltip` / `AppSkeleton` / `AppProgress` | 沿用；控件只用 `App*` 外壳（`primitives-contract.test.ts` 基线） |
| 源图标 | `components/feed/FeedIcon.vue` | 沿用 |
| 图标 | 沿用旧合同 mdi 子集 | 新增项 `pnpm generate:icons` |

## Prototype

- 产物链：`ui-prototype/skeleton/glass-skeleton.html`（区域骨架：只有四界面区块与标题，无业务文案 / 数字 / 图标）→ `ui-prototype/index.html`（可点原型）→ `ui-prototype/fixture.json`（唯一数据真源，字段 ⊆ 上表 provenance）→ `ui-prototype/fixture.js`（`file://` 下 `fetch` 受限时的退路，勿手改）。
- 打开方式：浏览器直接打开 `ui-prototype/index.html`（静态、不连 API、主题 editorial / dark 可切、视口 1440×900 / 1920×1080 可切）。截图在 `ui-prototype/screens/`。
- 原型控件（**不进产品**，放原型顶栏并标注「原型控件 · 示例数据」）：界面切换（地图 + 坞 + HUD / 队列抽屉 / 阅读层）、主题、视口、状态（normal / loading / empty / error）、玻璃回退（开 / 回退）。**O1 / O2 两个对照项已删除**（D2 坞整条 strong、D3 阅读层透出地图都已拍板，对照无意义）。
- 必须能演示：玻璃面板在地图底图上的层次与可读性；HUD「结论 + 主视觉 + ≤3 组」；队列卡片行与 hover 错误；阅读层两级底色（两栏玻璃 + 阅读区纸面）；四态（loading / empty / error / normal）；玻璃回退态。
- 预算：R0–R2 阶段原型内**不写业务文案**（用结构与占位说话）；`fixture.json` 摘要 ≤1 屏。
- 可读性下限：面板底不透明度 ≥ `.62`；文字对比度 ≥ 4.5:1；地图底图用实机截图或等价占位，MUST NOT 用纯白 / 纯灰底（否则验不出玻璃）。

### 本轮记录（2026-12-10，原型制作轮）

- 产物：`ui-prototype/skeleton/glass-skeleton.html`（区域骨架）→ `ui-prototype/index.html`（可点原型）→ `ui-prototype/fixture.json`（唯一数据真源）→ `ui-prototype/fixture.js`（由 json 生成，勿手改）；`ui-prototype/refs/map-band.png` = 归档实机截图 `home-editorial.png` 裁出的纯地图带（y 72–690，去掉旧坞与顶栏），仅作玻璃底图，不改归档原件。
- 顶栏原型控件：界面（地图 + 坞 + HUD / 队列抽屉 / 阅读层）、主题、视口、**状态（normal / loading / empty / error）**、O1、O2、**玻璃回退**。后两项（状态、回退）不在「原型控件」清单里，是为兑现「必须能演示四态 / 玻璃回退态」补的最小控件。
- 原型不实现：点站切换 HUD（固定 ③ 打标车间）、坞四格 hover 明细浮层、图标（mdi 子集，无网络无子集文件，用虚线占位块）。
- 实测对比度（1440×900，底图先做 8px 高斯近似 `blur(16px)`，取最坏像素）：主文字 `--glass-text` 5.20–13.39:1 全部达标；**次级 `--glass-text-secondary` 3.33–4.21:1、弱化 `--glass-text-muted` 2.05–3.47:1 未达 4.5:1**（editorial 主题压在暗色地图上最严重）。按 prototype-content「token 本身不达标则报修订」，原型未私自调色，待裁决。
- 未验：玻璃叠在真实 WebGL 画布上的合成异常与帧率（原型底图是静态截图，验不了）。

### 本轮记录（2026-12-10，验收修复轮）

按主线程视觉验收的 7 条问题修；L0 已同步修订（V6 改用途判据、占位白名单、D2/D3 拍板、文字 token 提 alpha、队列空态只写原因）。

| # | 问题 | 修法 |
| --- | --- | --- |
| 1 | 阅读层玻璃无底可模糊 | `.reading` 去掉不透明底、`.backdrop` 不再在阅读视图隐藏 → 地图从左右两栏玻璃后透出；`.pane` 仍是不透明纸面 |
| 2 | HUD 三列被挤爆（列宽 101px，标签值各占两行、三列基线错开） | 列间距 12 → 8px（列宽 104px）、标签 13 → 12px、标签值同行 + 标签 `nowrap`、值 `nowrap` + 省略号、行高锁 28px → 三列基线对齐且标签不拆字 |
| 3 | 队列抽屉卡片行内容溢出卡面 11px | `.row` 补 `flex: 0 0 auto`（原先被 flex 列压缩）；标题块固定留两行高（39px）→ 所有卡片行等高 75px，meta 行恒在卡内；错误摘要省略号截断 |
| 4 | 坞 02「打标引擎」标题换行、与「向量引擎」不对齐 | 失败片改紧凑型（窄卡只留「N + 重试图标占位」，与 `HomeEngineCard.vue` 的窄卡规则同源），卡名 `nowrap`；头像两卡都保留 → 两卡标题行同基线 |
| 5 | 源瓦片 14 个全是「示」 | 改成虚线占位块 + 两位序号（序号 = 该源在列表中的位次，报错瓦片 03 / 08 / 14 与标题一致），不再取标题首字 |
| 6 | 底图左缘半张站点卡 | 根因是 `cover` 横向裁切（1440 视口可见窗口左缘落在「① 订阅源」卡片中间），改 `background-position: right center` → 两个视口的可见窗口左缘分别落在 band x≈451 / 341，都卡在站点卡之间的空档 |
| 7 | 对比度复测 | 见下 |

- **对比度复测（新 alpha：次级 `.72`、弱化 `.52`；压暗色地图取最坏像素；`backdrop-filter` 的 `blur(N)` 按规范取 σ=N）**：
  - `--glass-bg`（HUD / 抽屉 / 阅读两栏，`.62` + 16px）：主文字 editorial 7.30 / dark 5.64–6.25 ✓；**次级 editorial 4.29–4.31、dark 3.76–4.57 ✗（< 4.5）**；**弱化 editorial 2.75–2.76、dark 2.75–3.21 ✗（< 3）**。
  - `--glass-bg-strong`（坞，`.78` / `.80` + 24px）：主 11.0–13.7 ✓、次级 5.53–8.88 ✓、弱化 3.18–5.31 ✓。
  - 卡片内部（不透明 `--color-bg-elevated`）：主 14.8–15.7、次级 6.70–9.43、弱化 3.52–5.51 全达标。
  - 结论：token 本身未改（按规范「不达标则报修订」）。合同自带的补救「不达标时升到 `--glass-bg-strong`」在数值上成立（次级 ≥ 5.53、弱化 ≥ 3.18），但那会让 HUD / 抽屉 / 阅读两栏与坞同档，D2 的分档就失效了 → **待主线程裁决**。
- **与 L0 的偏差（待主线程确认）**：队列卡片行高实测 75px（标题留两行 + meta），高于 L0「约 56px」；不预留两行则行长标题行会顶破卡面，故按「行高稳定」优先。
- 未验：真实浏览器下的容器查询（happy-dom 不解析 `container`）、玻璃叠真实 WebGL 画布的合成异常；截图由主线程另派 `impl-light`。

### 本轮记录（2026-12-10，统一档轮）

用户拍板「玻璃统一一档」，本轮把原型落到一档；上一轮记录里「两档 + 待主线程裁决」的结论**已被本轮取代**（历史记录保留不改写）。

- **token 改动（`ui-prototype/index.html`）**：`--glass-bg` editorial `rgba(255,255,255,.62)` → `rgba(255,255,255,.78)`、dark `rgba(17,27,38,.62)` → `rgba(17,27,38,.80)`；`--glass-blur` `16px` → `24px`。
- **删除**：`--glass-bg-strong`、`--glass-blur-strong`（两套主题）、`.glass--strong` 规则、`@supports` / `prefers-reduced-transparency` / `.stage[data-glass="off"]` 三处回退选择器里的 `.glass--strong`、坞的 `glass--strong` 类（现为 `class="glass dock"`）。四个界面（坞 / HUD / 队列抽屉 / 阅读两栏）全部走同一档 `--glass-bg` + `--glass-blur`。
- **分档残留扫描**：`glass-bg-strong` / `glass-blur-strong` / `glass--strong` 在 `index.html` 零命中；顶栏无任何分档切换器（O1 / O2 已删）；仅存的 `data-tier` 是 `.band__fill` 的注意力档（`hot` / `watch` / `normal`，决定条形填充用哪级文字色），与玻璃分档无关，保留。
- **对比度复测（统一档 `.78` / `.80` + `blur(24px)`；σ=24；1440×900 与 1920×1080 双视口 × 含/不含 `saturate` 取最坏像素；全窗口取最坏，保守）**：

  | 主题 | 主（≥4.5） | 次级（≥4.5） | 弱化（≥3） |
  | --- | --- | --- | --- |
  | editorial | 11.03–15.22 ✓ | 5.52–6.58 ✓ | 3.18–3.48 ✓ |
  | dark | 10.33–14.96 ✓ | 7.02–9.51 ✓ | 4.49–5.53 ✓ |

  三档全部达标；全表最紧的一格是 editorial 弱化 3.18（弱化文字按合同不承载唯一信息）。
- **自测**：happy-dom 载入 `index.html`（fixture.js 内联注入）无 error / console.error，`window.__FIXTURE__` 载入、三界面均渲染（map：HUD + 坞；drawer：坞 + 抽屉；reading：两栏玻璃 + 1 个不透明 `.pane`）、`.glass--strong` 计数 0；界面 / 主题 / 视口 / 状态 / 玻璃五组切换器逐个触发均生效，editorial 与 dark 下 `--glass-bg` 分别为 `.78` / `.80`。
- **队列卡片行高**：75px 已被 L0「72–76px，行高稳定优先」覆盖，原型未改。
- **未验 / 待主线程处理**：真实浏览器与 WebGL 画布合成（happy-dom 不解析 `backdrop-filter` / `container`）；本轮不出截图，`ui-prototype/screens/` 里 `map-1440-editorial-o1-62.png`、`reading-1440-editorial-o2-*.png` 是已删对照项的旧图，未动；`design.md` D4 与 `explore-findings.md` 仍写 `--glass-bg-strong`（超出本档可写范围，未改）。

### 本轮记录（2026-12-10，实拍修复轮）

按主线程实拍的三条毛病修；玻璃 token（`.78` / `.80` + `24px`）**未动**，无新增元素。

| # | 问题 | 修法 |
| --- | --- | --- |
| 1 | HUD「今日完成 1,120 篇」单位「篇」被省略号吃掉；引擎列的值右缘贴到停机列标签（8px 列缝）读成一串 | 根因是三列按 104px 等分，而「标签 + 值」同行需按内容分配。`.hud__groups` 改 `grid-template-columns: repeat(3, max-content)` + `justify-content: space-between` + `gap: 12px`（列宽 = 该列最宽一行内容宽，列间最小 12px，实测约 28–29px）；`.group__value` 去掉 `overflow: hidden` / `text-overflow: ellipsis`（截断只留给定宽 220px 的 `.hud__hover`）→ 单位不再被吃、相邻列「值 / 标签」间隙 ≥12px；行高仍锁 28px、标签仍 `nowrap` → 三列基线对齐 |
| 2 | 阅读层两栏 `border-radius: 0` 且贴舞台边缘，圆角与 1px 边光被裁掉；1920 下阅读区被拉到 1300px | `.reading` 加 `padding: 12px` + `gap: 12px`，`.side` / `.list` 去掉 `border-radius: 0`（回到 `.glass` 的 16px，与坞 / HUD 同档）→ 两栏与舞台边缘留 12px 外距、双线描边四边可见；`.pane` 加 `justify-self: center; width: 100%; max-width: 880px` → 阅读区在第三栏内居中（1920 下左右留白对称），正文列仍 `max-width: 760px` 居中；纸面不加圆角 / 描边 / 阴影（去卡片化） |
| 3 | 队列抽屉第 5 张卡片被列表底边切掉只露 16px，无头浏览器不画滚动条，静态图像 bug | `.rows[data-fade="true"]` 加 `mask-image: linear-gradient(to bottom, #000 calc(100% - 56px), transparent 100%)`（可见区最后 56px 渐隐）；`render()` 后与 `scroll` 事件跑 `syncRowsFade()`：未滚到底 → `data-fade="true"`，滚到底 / 内容不溢出 → 撤掉遮罩。只加遮罩，未改列表高度与卡片行高 |

- **对比度（仅阅读层两栏位置变了，HUD / 坞 / 抽屉未动）**：用与上一轮同法复算（底图 `cover` + `right center`、σ=24、含/不含 `saturate` 取最坏、面板区域全像素取最坏），新旧位置对照：

  | 主题 | 位置 | 主（≥4.5） | 次级（≥4.5） | 弱化（≥3） |
  | --- | --- | --- | --- | --- |
  | editorial | 旧 → 新 | 11.06 → 11.06 ✓ | 5.53 → 5.53 ✓ | 3.18 → 3.18 ✓ |
  | dark（1440） | 旧 → 新 | 10.65 → 10.74 ✓ | 7.21 → 7.26 ✓ | 4.58 → 4.60 ✓ |
  | dark（1920） | 旧 → 新 | 10.34 → 10.16 ✓ | 7.03 → 6.93 ✓ | 4.49 → 4.44 ✓ |

  三档仍全部达标（最紧一格仍是 editorial 弱化 3.18）；复算的旧值与上一轮截图实测的下界（11.03 / 5.52 / 3.18、10.33 / 7.02 / 4.49）吻合，方法一致。
- **自测**：happy-dom 载入 `index.html` 无 error / console.error；三界面渲染正常；界面 / 主题 / 视口 / 状态 / 玻璃五组切换器逐个触发均生效；`.hud__groups` 计算值 `repeat(3, max-content)` / `space-between` / `12px`；`.side` / `.list` 计算圆角 16px；`.pane` `max-width: 880px` + `justify-self: center`；抽屉 `.rows` 未滚到底 `data-fade="true"`、滚到底与不溢出 `false`；`.glass--strong` 计数 0、玻璃 token 仍 `.78` / `.80` + `24px`。
- **未验 / 待主线程处理**：本轮不出截图（截图由主线程另派 `impl-light`）；HUD 三列总宽按实拍字宽估算约 296px ≤ 面板内容宽 328px（余量约 32px），真实字体下若超宽会溢出面板右缘而非吃掉单位——需截图确认；happy-dom 不解析 `mask-image` / `backdrop-filter` / `container`，渐隐遮罩与玻璃合成的真实观感未验。

### 本轮记录（2026-12-10，去米黄轮）

主线程验收：玻璃面板本身已冷白，但**面板内部的卡片仍是 editorial 米黄**（`--color-bg-elevated` #f5f0e6）。本轮把面板内外残留的米黄换成冷白；玻璃 token（`.78` / `.80` + `24px`）、圆角、间距、HUD 三列、抽屉渐隐遮罩、四格主视觉形态**未动**，无新增元素。

- **新增 token（`ui-prototype/index.html` 两套主题，与玻璃 token 并列）**：`--glass-card`（editorial `#ffffff` / dark `#18212b`——玻璃面板**内部**卡片底，不透明）、`--panel-paper`（editorial `#f8f9fb` / dark `#0e161d`——阅读区不透明纸面底）。
- **替换（`--color-bg-elevated` → `--glass-card`）**：`.card`（坞引擎卡 / 抽屉三数卡 / 抽屉卡片行）、`.list__row`（阅读层列表行）、`.hud__hover`（HUD hover 浮层）、`.side__item[aria-current="true"]`（阅读左栏选中行）、`.track__node` / `.track__mail` / `.track__stack`（坞 04 寄信轨道的节点 / 信封 / 叠放阴影填充）。**`.pane` 底色 `--color-bg-base` → `--panel-paper`**。全局 `--color-bg-*` 一个未动。
- **仍用 `--color-bg-elevated` 的（有意保留，待主线程裁决）**：① `.glass` 三处回退（`@supports not` / `prefers-reduced-transparency` / `.stage[data-glass="off"]`）——D7 与 State Matrix「玻璃回退 → 不透明 `--color-bg-elevated`」写在 Prototype 节之外，本档改不动合同，故未动；② `.pill` 默认底——fixture 里所有 pill 都带 `data-tone`（四个格头 `success`、队列行 `pending/leased/completed/failed`），默认底不渲染；改成 `--glass-card` 会让无 tone 的 pill 白底压白卡、失去形状。
- **对比度复测（卡片 / 纸面都不透明；文字 alpha 按实际合成到底色后计算）**：

  | 区域 | 主题 | 主（≥4.5） | 次级（≥4.5） | 弱化（≥3） |
  | --- | --- | --- | --- | --- |
  | 面板内卡片 `--glass-card` | editorial | 17.85 ✓ | 7.13 ✓ | 3.64 ✓ |
  | 面板内卡片 `--glass-card` | dark | 13.90 ✓ | 8.99 ✓ | 5.33 ✓ |
  | 阅读区纸面 `--panel-paper` | editorial | 16.52 ✓ | 6.55 ✓ | 3.28 ✓ |
  | 阅读区纸面 `--panel-paper` | dark | 14.86 ✓ | 7.11 ✓ | 3.23 ✓ |

  卡片上一轮（米黄 `--color-bg-elevated`）是 主 14.8–15.7 / 次级 6.70–9.43 / 弱化 3.52–5.51（该行历史记录保留不改写，以本表为准）：editorial 换纯白后三档全升；dark 因 `#18212b` 比原 `rgba(17,27,38,.98)` 略浅，主文字降到 13.90（仍远高于 4.5）。纸面里混入的 `.state__reason`（用 `--glass-text-secondary`）editorial 6.97 / dark 9.79 ✓。
- **自测**：happy-dom 载入 `index.html`（fixture.js 内联注入）无 error / console.error；token 读值 editorial `#ffffff` / `#f8f9fb`、dark `#18212b` / `#0e161d`，`--glass-bg` 仍 `.78` / `.80`、`--glass-blur` 仍 `24px`；三界面渲染（map：HUD + 坞；drawer：坞 + 抽屉 13 张 `.card`；reading：两栏玻璃 + 6 条列表行 + 1 个 `.pane`）；`.card` / `.list__row` / `.side__item[aria-current="true"]` / `.hud__hover` / `.track__mail` 计算底色两套主题分别为 `#ffffff` / `#18212b`，`.pane` 为 `#f8f9fb` / `#0e161d`；界面 / 主题 / 视口 / 状态 / 玻璃五组切换器逐个触发均生效；面板内元素全扫描无 `--color-bg-elevated` 命中（happy-dom 不支持 `backdrop-filter` → `@supports not` 回退生效，故 `.glass` 自身在自测里读成 elevated，真实浏览器走 `--glass-bg`）。
- **未验 / 待主线程处理**：本轮不出截图（截图由主线程另派 `impl-light`）；`ui-prototype/screens/` 里 13 张旧图仍是米黄卡片，需重截才能验收。另有两处**面板内仍偏暖**但属全局 token、本轮按纪律未动：坞 02 / 03 的进度条底轨（`.line__track` / `.band__bar` 用 `--color-bg-sunken` #e8dfd1）与 loading 态骨架条（`.sk` 用 `--color-skeleton-base` #e8dfd1），以及 `.btn--primary` / `.chip[aria-pressed="true"]` 的文字色（`--color-bg-base` #faf7f2）——要不要一并冷白化请裁决。

### 本轮记录（2026-12-10，面板内暖色 token 重绑轮）

主线程裁决：进度条底轨与骨架条一并冷白化，按钮文字色不动。**全局 token 定义一个未改**，只在玻璃面板作用域内重绑；玻璃 token、圆角、间距、HUD 三列、抽屉渐隐遮罩、四格主视觉形态未动，无新增元素。

- **重绑（`ui-prototype/index.html`，紧跟 `.glass` 三处回退之后）**：`.glass { --color-bg-sunken: #eceff3; --color-skeleton-base: #eceff3 }`；`:root[data-theme="dark"] .glass { --color-bg-sunken: #0d1218; --color-skeleton-base: #0d1218 }`。命中面：`.line__track`（坞 02 引擎进度条底轨）、`.band__bar`（坞 03 排行条底轨）、`.sk`（loading 骨架条）。
- **未动**：`.btn--primary` / `.chip[aria-pressed="true"]` 文字色仍 `--color-bg-base`（暖白字压墨色实底，肉眼看不出暖）。
- **面板外不受影响**：`body`（`--color-bg-sunken`）与 `.stage`（`--color-bg-base`）在 `.glass` 之外，读值不变；原型顶栏 `.proto` 用 `--color-tooltip-bg`，无命中。
- **作用域核查（happy-dom 逐视图扫描 `.line__track, .band__bar, .sk` 的 `closest('.glass')`）**：map normal 8/8、loading 16/16；drawer normal 8/8、loading 20/20；reading normal 0、loading 15/21 —— **6 条在 `.pane > .pane__col`（阅读区纸面 loading 骨架）不在 `.glass` 内，仍是暖色**（editorial `#e8dfd1` / dark `#22303d`）。未擅自扩到 `.pane`：dark 下若沿用 `#0d1218`，与 `--panel-paper` `#0e161d` 对比仅 1.03（骨架不可见），现状 `#22303d` vs `#0e161d` 为 1.35。请裁决（给 `.pane` 单独一档骨架色，或维持现状）。
- **对比度复测（fill 相对底轨，非文本 ≥3）**：editorial 主 / 次级 / 弱化 = 15.48 / 6.67 / 3.49（改前 6.19 / 3.38，弱化档略升）；dark = 15.93 / 9.97 / 5.65。底轨自身 vs 卡片 1.15 / 1.16（装饰性容器，改前 1.32 / 1.12，无回归）。文字色未动 → 上一轮卡片 / 纸面四行数值不变，无需复测。
- **自测**：happy-dom 载入 `index.html` 无 error / console.error（v20 `document.write` 不执行内联脚本，改手动 `eval` fixture.js + 主脚本）；界面 / 主题 / 视口 / 状态 / 玻璃五组切换器逐值触发均生效（view 3 / theme 2 / viewport 2 / uiState 4 / glass 2 全 ok）；map 视图 `.glass` 2 个、fatal 块 0。
- **未验 / 待主线程处理**：本轮不出截图；`ui-prototype/screens/` 里 13 张旧图仍是米黄卡片，需重截才能验收。

### 本轮记录（2026-12-10，H1–H3 + M1–M3 / M5–M8 修复轮）

按 `ui-review` 的 4 条 High + 8 条 Medium 修（H4 补拍由主线程另派）。**未动**：玻璃 token（`.78` / `.80` + 24px）、圆角 16 / 12 / 6、HUD 三列 `max-content`、抽屉渐隐遮罩、四格主视觉形态、阅读区 760px 居中列。产物只改 `ui-prototype/index.html` + `ui-prototype/fixture.json`（`fixture.js` 按 json 重新生成）。

- **H1 空态自相矛盾**：`states.dock.empty` 由单对象拆成按格 `{"1".."4"}`，四格各有自己的空因（01 没有订阅源 / 02 打标队列没有任务 / 03 还没有版块 / 04 没有可出报的版块）；`states.reading.empty` 拆成 `side / list / pane` 三区。空态下**格头徽章**（loading / empty / error 三态都降级，不显示读数也不填 0）、**抽屉三数卡**、**筛选 chip**、**「重试失败 (N)」**、**左栏计数**全部随态降级。
  - **超出 brief 的一处（请裁决）**：empty 态连**格头动作按钮**一并收起——L0 空态只给「一个去向动作」，由空态块自己承担；否则「没有可承接的动作」与格头还挂着的按钮互相打脸。loading / error 态格头动作保留（导航不是读数）。
- **H2 状态徽章对比度**：`.pill[data-tone]` 文字色改用 `--color-error-text` / `--color-warning-text` / 新增 `--color-success-text`（editorial `#1f6b34` / dark `#7fd6a6`，原型 `:root` 与 dark 各声明占位值）。
  - **底改不透明**：pill 底由「半透明 tint」改为「tint 叠在不透明 `--glass-card`」（`background-color` + 同色 `linear-gradient`），不再跟着面板下的地图变。**理由**：实测半透明底压在坞下暗色地图上时，连既有的 `--color-error-text` / `--color-warning-text` 也只有 3.95–4.31:1（不达 4.5:1），而这两个是全局 Layer 1 token，按规范不得在原型里私自调色；换成达标 token 组合（不新增颜色字面量、不改全局 token）后全部达标。同一处理也套到 `.state--error` / `.state--warning`（改前 3.87–5.18）。
  - **pill-on-tint 复测（文字 vs 底，底 = tint 叠 `--glass-card`）**：editorial success **5.66** / warning **5.96** / error **6.20**；dark success **7.53** / warning **6.93** / error **7.18**。`.state--error` / `.state--warning` 同底同色：editorial 6.20 / 5.96，dark 7.18 / 6.93。全部 ≥4.5:1。
- **H3 阴影层数**：双线描边从 `box-shadow` 挪走——外侧勾边走 `border: 1px solid var(--glass-edge)`，内侧高光走 `.glass::before`（`inset: 0` + `border: 1px solid var(--glass-highlight)` + `border-radius: inherit` + `pointer-events: none`）；`--glass-shadow` 去掉 `0 1px 1px` 那层，只剩 `0 12px 32px`。**`.glass` 的 `box-shadow` 层数 = 1**（全文件 3 处 `box-shadow` 声明各 1 层）。`.track__stack`（两层硬偏移阴影）连元素一起删——1440 下读不出「叠放信封」，已出报数由 `.track__stamp` 承担。
  - **副作用（已就地处理）**：`.glass::before` 是 `.glass` 的首个子节点，若 `.glass` 自身是滚动容器会随内容滚走 → `.side` / `.list` 的 `overflow: auto` 移到内层 `.side__scroll` / `.list__scroll`，`.glass` 自身改 `overflow: hidden`。
  - **与 L0 的偏差（待同步）**：L0 token 表里 `--glass-shadow` 仍是两层写法，原型已改单层，请同步该行。
- **M1 骨架同形**：删掉统一横条的 `skeleton(n)`，改成按格 / 按区同形——① 瓦片阵（14 片）② 双引擎卡（头像 + 卡名 + 模型行 + 进度条）③ 排行条（名称 + 条 + 数值 + 趋势 ×5）④ 寄信轨道（轨 + 信封 + 3 节点 + 标签 + 信箱）；HUD = 结论 + 主视觉 + 三组 + 动作；抽屉 = 三数卡 + 卡片行（标题两行 + meta + 徽章）；阅读层 = 左栏条目 / 列表行（标题 + 两行摘录 + meta）/ 正文列（h1 + 导语 + meta + 段落）。
- **M2 radius 档数**：`.track__mail` 的 `3px` 改 `--radius-bar`（`.track__stack` 已删）。**实际档数 = 3**（16 / 12 / 6；`999px` 胶囊与圆点按 V6 不计档，`inherit` 是伪元素继承）。
- **M3 错误态端点级原因**：`states.dock.error` 按格拆开（订阅源列表 / 打标队列状态 / 版块概览 / 日报调度状态读取失败），HUD = 站点摘要读取失败，抽屉 = 任务列表读取失败，阅读层按区拆（分类与版块列表 / 文章列表 / 文章正文读取失败），每处都带「重试」。
- **M5 占位文案**：**49 处** `示例 · X` → `示例数据 · X`（其中 11 处在 `states`，随后被按格 / 按区重写；38 处在 labels / snapshot / derived / queue / reading 数据），**1 处** `示例作者` → `示例数据 · 作者`，**3 处** `示例路由 · X` → `示例数据 · 路由 · X`；合计 **53 处**。全文件已无 `示例 · ` / `示例作者` / `示例路由 · ` 残留。
- **M6 面板内颜色字面量**：删掉 `.glass` 作用域内对 `--color-bg-sunken` / `--color-skeleton-base` 的重绑；改在原型 `:root` 与 dark 声明 `--color-panel-sunken` / `--color-panel-skeleton`（editorial `#eceff3` / dark `#0d1218`），`.line__track` / `.band__bar` 用前者，`.glass .sk` 用后者。**全局 token 定义未动**。`.pane`（阅读区纸面，不在 `.glass` 内）骨架仍是全局 `--color-skeleton-base`——上一轮提的裁决项未决，本轮未擅自扩到 `.pane`。
- **M7 空态动作例外**：6 处 `action: null` 的态补 `noAction` 一句（02 / 04 格、抽屉空态、左栏空态、未选文章、原型只带一篇正文），渲染为 `.state__noaction`。
- **M8 抽屉关闭入口**：`labels.drawer.close = 关闭抽屉`；`.drawer__head` 补 `.drawer__close`（24×24，`aria-label`）；`window` 上加 `keydown` 监听，Esc 在抽屉视图下关闭抽屉回到地图并同步顶栏 radio；地图 / 阅读层无叠加层，Esc 无动作。
- **自测（happy-dom 20.8.4，手动 `eval` fixture.js + 主脚本）**：载入无 error / console.error；五组切换器逐值生效（view 3 / theme 2 / viewport 2 / uiState 4 / glass 2）；empty 态格头 0 徽章 0 动作、抽屉 0 三数卡 0 chip 0「重试失败」、阅读三区各有空因；error 态五处原因互不相同且各带重试；loading 四格 / HUD / 抽屉 / 阅读层骨架均与内容同形；点关闭按钮与 Esc 都能关抽屉且 radio 同步；normal 态 4 徽章 + 4 动作 + 共 5 个 pill 全部回归。
- **未验 / 待主线程处理**：本轮不出截图（brief 明令）；13 张旧图已过期，需重截。真实浏览器下的 `backdrop-filter` 合成、容器查询、玻璃叠 WebGL 画布仍验不了。**L0 待同步两处**：`--glass-shadow` 单层写法、空态下格头动作收起。

### 本轮记录（2026-12-10，回退态冷白 + 骨架色差 + 关闭按钮轮）

按主线程实拍剩的 4 条收尾。**未动**：玻璃 token（`.78` / `.80` + `24px`）、单层阴影、圆角 16 / 12 / 6、HUD 三列 `max-content`、抽屉渐隐遮罩、四格主视觉形态、阅读区 760px 居中列、空态 / 错误态 / pill 的上一轮成果。无新增元素（关闭按钮的「×」是替换原虚线占位块，元素数不变）；数据仍只从 `fixture.json` 来，`fixture.js` 未手改。

| # | 问题 | 修法 |
| --- | --- | --- |
| 1 | 玻璃回退态面板回米黄 | 三处回退选择器（`@supports not` / `prefers-reduced-transparency` / `.stage[data-glass="off"]`）的面板底 `--color-bg-elevated` → `--glass-card`；双线描边（`border` + `::before`）与单层阴影不动 |
| 2 | 阅读纸面骨架仍偏暖黄 | 新增 `--color-pane-skeleton`（editorial `#e6e9ee` / dark `#22303d`），`.pane .sk` 用它。`.pane` 不在 `.glass` 作用域内，原先落回全局 `--color-skeleton-base`（`#e8dfd1` 暖黄），与冷纸面 `#f8f9fb` 撞色 |
| 3 | 版块 loading 轨道与占位同色 | 轨道 `--color-panel-sunken` 不变（editorial `#eceff3` / dark `#0d1218`）；占位 `--color-panel-skeleton` editorial `#eceff3` → `#d5dbe3`、dark `#0d1218` → `#22303d`（`.glass .sk` 命中面：坞四格 / HUD / 抽屉 / 阅读两栏的 loading 骨架） |
| 4 | 抽屉关闭按钮对比太低 | `.drawer__close` 里的虚线占位块换成清楚的「×」（`.drawer__close-glyph`，16px / 500 / `color: var(--glass-text)` / `aria-hidden`）；`aria-label="关闭抽屉"`（`labels.drawer.close`）保持，Esc 关闭不变 |

- **回退态面板底计算值**：editorial `#ffffff`、dark `#18212b`（= `--glass-card`）；`@supports not` 与 `data-glass="off"` 两条路径读值一致，米黄 `#f5f0e6` 零命中。描边仍 `1px`、阴影仍 `0 12px 32px rgba(16,24,40,.16)`。
- **`.pane` 骨架计算值**：editorial `#e6e9ee`（对纸面 `#f8f9fb` 对比 1.155）、dark `#22303d`（对纸面 `#0e161d` 1.354）；改前 editorial 是暖黄 `#e8dfd1`（撞色）。玻璃内骨架仍是面板档 `#d5dbe3` / `#22303d`，未被 `.pane` 规则波及。
- **轨道 vs 占位色差（对比度）**：editorial `#eceff3` vs `#d5dbe3` = **1.21**、dark `#0d1218` vs `#22303d` = **1.40**（改前两档同值 = 1.00，缩略图里读成两列文本行）。方向：editorial 下占位更深、dark 下占位更浅（沿用全局 dark 骨架 `#22303d` 的方向，保住「占位比轨道显眼」）。
- **需主线程同步的一句契约**：L0 里「dark 下玻璃那档 `#0d1218` 与 `--panel-paper` `#0e161d` 对比只有 1.03」——本轮为让 dark 下轨道与占位可分，把 dark `--color-panel-skeleton` 改成 `#22303d`，该句的描述值已过期。`.pane` 仍单独一档（纸面不在 `.glass` 作用域内，规则层面仍需独立）。
- **自测（happy-dom 20.8.4，手动 `eval` fixture.js + 主脚本）**：13 项全 PASS——载入无 error / console.error；五组切换器逐值生效（view 3 / theme 2 / viewport 2 / uiState 4 / glass 2）；回退态两路径 × 两主题读值 `#ffffff` / `#18212b`；描边与阴影未动；轨道 ≠ 占位两主题；`.pane` 骨架两主题；关闭按钮「×」+ `aria-label` + 点击关抽屉 + Esc 关抽屉；玻璃 token 仍 `.78` / `24px`。`bash scripts/harness/ui-prototype-check.sh` 通过（无破坏性操作）。
- **未验 / 待主线程处理**：本轮不出截图（brief 明令）；`ui-prototype/screens/` 的 32 张是上一轮拍的，本轮 4 处改动后需重拍（至少 `map-*-glass-off`、`map-*-loading`、`reading-*-loading`、`drawer-*`）。真实浏览器下的 `backdrop-filter` 合成、容器查询、玻璃叠 WebGL 画布仍验不了；「×」在真实字体下的字形观感未验（happy-dom 只验了字形文本 / 字号 / 颜色 token）。

## Acceptance

- 原型在 1440×900 与 1920×1080 双视口、editorial 与 dark 双主题下截图，四界面层次清楚、无「淡黄一片」、无宋体回落。
- 玻璃面板在地图底图上：主文字与次级文字 ≥ 4.5:1、弱化文字 ≥ 3:1 且不承载唯一信息；玻璃回退态可用且内容不丢。
- 原型阶段实测：玻璃面板叠在 WebGL 画布上无重绘异常（既有坑），地图持续动画时帧率无明显下降；不达标则该面板走回退态。
- 面板内无 <12px 文字、无新颜色字面量、无 `transition-all`、无 `backdrop-filter` 动画。
- **证据矩阵齐全**：四界面（坞 + HUD〔map 一图〕/ 队列抽屉 / 阅读层）× 四态（normal / loading / empty / error）× 双视口 × 双主题。normal 态拍双视口 × 双主题；loading / empty / error 至少拍 1440 editorial + 1440 dark。缺图不得提交审批。
- 状态徽章 / pill 文字对比度 ≥ 4.5:1（用 `-text` 系 token）；`box-shadow` 只有一层软阴影，描边用 `border` / 伪元素。
- HUD 分组 ≤3、每组 ≤3 行；队列抽屉无表格；阅读区不透明且正文保留衬线。
- `ui-review` 通过（四态 / 交互 / 双视口 / 设计质量四项 / 原型契约对照）。
- 用户对话明确批准后，`ui-approval` 才可改 `approved`。
