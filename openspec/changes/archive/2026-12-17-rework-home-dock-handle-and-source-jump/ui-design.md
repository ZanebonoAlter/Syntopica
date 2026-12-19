<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-prototype: ui-prototype/index.html -->

# rework-home-dock-handle-and-source-jump · UI 设计契约

> 原型分两步走（§3.1.1 四层阶梯）：先看 L1 骨架 `ui-prototype/skeleton/dock.html`——只裁「把手长在哪、四格怎么分、瓦片是不是能点」；点头后再出 L2 可点原型 `ui-prototype/index.html`（含折叠态、读取失败态、瓦片点击开阅读层）。

## User Journey

**入口**：首页 `/` 脉络地图，底部常驻前景坞（展开 200px / 折叠 52px）。

**主任务**
1. 读某一篇文章：瞄到底栏 ① 文章格的订阅源图标墙 → 点一个源 → 三栏阅读层打开、列表只有这个源的文章 → 直接开读。
2. 想看更多地图：点坞上沿正中的把手 → 坞折叠成 52px 摘要条 → 地图变高。

**次任务**
- 折叠后想看四阶段概况：扫摘要条上四个阶段名（状态着色不变），或点「读日报」类主动作。
- 读取失败：点把手旁的错误色重试图标 → 全坞重拉。

## Information Architecture

```
.foreground-dock（宽 = 视口宽，展开 200 / 折叠 52）
├─ .dock-handle            ← 新：骑在坞上沿正中的把手（absolute，不占栅格）
│   ├─ 折叠/展开按钮（aria-expanded / aria-label 不变）
│   └─ 读取失败时：重试图标按钮（错误色，aria「读取失败，重试」）
├─ .dock-content[展开态]  ← 删掉左端 56px 控制列，四格铺满整条坞
│   ├─ 01 文章   （格头：序号 + 名 + 连线 + 动作「读文章」）
│   │   └─ 图标墙：正常源瓦片【可点】+ 待修托盘【只 hover】+「N 个源报错 →」
│   ├─ 02 打标   （引擎卡 ×2）
│   ├─ 03 版块   （排行条，整行可点进版块页——不变）
│   └─ 04 日报   （寄信轨道）
└─ .dock-content[折叠态] ← 摘要条：四阶段名 + 主动作（不变）
```

层级不变：**格头（序号 + 名 + 动作）→ 主视觉（128px）** 两层；折叠按钮从「栅格第一列」降为「浮在壳上的控件」，不再参与信息层级。

## Interaction Contract

**主操作**
| 操作 | 触发 | 结果 | 反馈 |
| --- | --- | --- | --- |
| 折叠 / 展开坞 | 点把手 | 坞高 200 ↔ 52，偏好写 `localStorage['syntopica-home-dock']`（不变） | `aria-expanded` 翻转；把手图标 `chevron-down` ↔ `chevron-up`；气泡（展开态向上 / 折叠态向右）不变 |
| 读某源文章 | 点 ① 格**正常源**瓦片 | 打开三栏阅读层，列表按该源过滤（`feedId`） | 既有阅读层入场；坞保留在底部可继续操作 |
| 读报 / 进叙事工坊 / 看队列 | 格头动作 | 不变 | 不变 |

**次操作**
| 操作 | 触发 | 结果 |
| --- | --- | --- |
| 看源明细 | hover 任一瓦片（含待修托盘） | 只读浮层：源名 / 状态 / 最近刷新 / 最近一跑报错 / 近 24h 入库 N 篇（不变） |
| 修报错源 | 点「N 个源报错 →」或待修托盘图标 | 整页跳设置页订阅源区（不变）——**不开**阅读层 |

**危险操作**：无。

**交互流程**
1. 点瓦片 → 发 `open-reading`（payload `{ feedId }`）→ `HomeMap` 透传 → `pages/index.vue` 打开 `HomeReadingLayer`（`FeedLayoutShell.openReading({ feedId })`，既有能力）。
2. 点把手 → `toggle` → `requestedCollapsed` 翻转 → 坞高走 `--home-dock-height` 变量（既有），地图 `calc(100% - var(--home-dock-height))` 跟着变（既有）。
3. 读取失败 → 把手旁出现重试按钮 → `emit('retry')` → `reconcileNow()` + `load()`（既有）。

**反馈方式**：瓦片 hover 底色 + 1px 边框（token 化）；焦点环用 `AppButton` 默认焦点样式；折叠态图标方向表达状态，不加文字。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 折叠按钮改为骑在坞上沿正中的把手（`position:absolute`，不占栅格），左端 56px 控制列删除，四格铺满整条坞 | canvas | 不得把把手放回栅格第一列；不得做成坞内横向横带；不得改变坞高 200 / 52 与折叠偏好存储；不得让把手压住任一格头文字或动作按钮 | pinned |
| D2 | 读取失败的重试入口搬到把手旁，仍是全坞唯一全局重试入口 | canvas | 四格内不得各自出现「重试」（引擎卡「没拿到」重读、队列段缺失重试这两处既有例外保留）；不得在坞内另设第二处全局重试 | pinned |
| D3 | ① 格正常源瓦片可点：点击打开三栏阅读层并按该源过滤 | page | 不得让瓦片点开弹窗 / 抽屉；不得改阅读层结构与尺寸；不得为瓦片新增第二动作（如右键菜单） | pinned |
| D4 | 报错源与「N 个源报错 →」仍整页跳设置页修源，不开阅读层 | page | 不得把报错源瓦片做成开阅读层；不得合并「修源」与「读文章」为同一个点击 | pinned |
| D5 | 瓦片悬停仍是只读浮层（源名 / 状态 / 最近刷新 / 最近一跑 / 近 24h 入库），浮层内零按钮零可聚焦控件 | popover | 不得在浮层里加「读这个源」按钮；不得改变浮层字段 | pinned |
| D6 | 把手用 `AppButton` ghost + 32px，气泡用 `AppTooltip`（延迟 400ms），沿用坞内既有两处用法 | popover | 不得自造把手样式/气泡组件；不得自造第二套玻璃 CSS | pinned |
| D7 | **折叠/展开的丝滑度是验收项，不是锦上添花**（用户 2026-12-17 实机指出：现状点下去 three.js 卡一下、卡片闪一下）。实现 MUST 做到：① 坞高变化 MUST 用 `height` 过渡（`--duration-base` + `--ease-spring`），地图画布高度跟着**连续变**，MUST NOT 200↔52 一步跳变；② 画布 resize 期间 MUST NOT 反复重分配绘图缓冲——`ResizeObserver` 回调 MUST 节流到「尺寸稳定后再 setDrawingBufferSize」（过渡期间用 rAF 对齐、或过渡结束再重分配，过渡中间只改 CSS 高度）；③ 格内容切换 MUST NOT 闪：折叠时先结束 `glass-state` 再收高，展开时先放高再进内容，骨架层 leave 不得叠在新内容上 | canvas | 不得用 `transition: all`；不得动画布局属性以外的 width/padding；不得为了丝滑引入动画库；不得动 `AppGlassSurface` 的 `.glass-state` 全局过渡（那是站卡的） | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 瓦片图标 / 源名 / 状态 | api `/api/feeds`（`apiStore` 启动闸已拉，首页不重拉）→ `snapshot.feeds.items[]` | 既有 |
| 近 24h 入库篇数（hover 浮层） | api `/api/feeds/ingest-stats?hours=24` → `snapshot.ingestStats.feeds[]` | 既有，首屏轻量快照 |
| 「N 个源报错」 | 派生 `snapshot.feeds.errors` | 既有 |
| 点击瓦片后阅读层列表 | api `/api/articles?feed_id=` | 既有端点，`openReading({feedId})` 已支持 |
| 折叠偏好 | none（`localStorage['syntopica-home-dock']`） | 既有 |
| 读取失败态 | 派生 `HomeMap` 的 `failed` | 既有 |

无新增数据、无新增端点、无轮询改动。

## 明确不做

- 不做运输线路 / 物件气泡 / 板块工位 / 建模穿模 / 中景密度（归另两个 change）
- 不改坞高（展开 200px / 折叠 52px）、不改折叠偏好存储键
- 不改三栏阅读层结构、尺寸、左栏信息架构；不新建 `/articles` 路由
- 不改 ②③④ 格内任何内容；③ 排行条整行可点进版块页的行为不变
- 不把待修托盘里的报错源做成可点开阅读层
- 把手上不出现数字 / 文字标签（折叠态不写「展开」二字）

## State Matrix

| 区域 | loading | empty | error | success |
| --- | --- | --- | --- | --- |
| 把手（折叠/展开） | — | — | — | 始终可见；图标随折叠态翻转 |
| 把手旁重试 | — | — | **读取失败**：出现错误色重试图标（aria「读取失败，重试」）；点后 `reconcileNow()` + `load()` | 读取成功：按钮消失 |
| ① 图标墙瓦片 | 首屏未对账：同形骨架（既有） | 无订阅源：整格写「还没有订阅源，添加后才能收文章。」+ 格头动作「去添加订阅源」（既有空库文案，本 change 不改；「等首批」是主 spec 里 `feeds.total > 0 && articles == 0` 的日程句，不属空库态），不画图标墙 | 正常源瓦片可点；失败期间（`failed`）瓦片 disabled，点击无效 | 正常源瓦片可点 → 阅读层按源过滤 |
| 待修托盘 | 同上 | 无报错源：不渲染托盘 | 只 hover 出明细；点击仍走「N 个源报错 →」 | 同左 |
| 阅读层（瓦片点开） | 既有 | 既有（该源无文章） | 既有 | 既有 |
| 折叠态摘要条 | 同既有 | 同既有 | 四阶段名灰显 + 重试在把手上 | 同既有 |

**错误恢复路径**：读取失败 → 把手旁重试 → 成功后瓦片恢复可点、重试按钮消失；失败期间旧快照保留（不清空），瓦片 disabled。

## Layout Contract

**布局模式**：`workspace`（固定视口栅格 + 舞台内绝对定位 DOM 层）——与现坞同模式，不新增分区、不改模式枚举。

**坞解剖（变更后）**
| 项 | 现在 | 变更后 |
| --- | --- | --- |
| 栅格 | `56px \| 4 × minmax(0,1fr)` | `repeat(4, minmax(0,1fr))`（控制列删除） |
| 把手 | 栅格第一列，32px 按钮贴顶居中 | `position:absolute; top:-10px; left:50%; transform:translateX(-50%)`（骑在坞上沿，10px 在坞外 10px 在坞内），把手条 32×20（上圆下方）、按钮 24×16，玻璃底；把手在坞内的 10px 落在格头 `padding-top` 16px 内，不压任何格头文字 / 状态词 / 动作（失败态两按钮并排也按此算） |
| 坞最小宽度 | 1016px（每格 240） | **960px**（每格仍 ≥240） |
| 坞高 | 200 / 52 | 不变 |
| 四格每格宽度（1440） | 346px | **360px** |
| 四格每格宽度（1016） | 240px | 254px（新最小 960 下为 240） |

**目标视口**：桌面 1440×900、1920×1080；视口 <960px 坞内单行横向滚动（`overflow-x:auto`，既有策略，阈值随最小宽度下调）。

**把手几何**：32×20px 圆角条（上圆下方），中心对齐坞上沿；折叠态把手位置不变（坞变矮，把手随坞顶上移 148px）。把手与坞顶边的重叠 16px 属于坞的 padding 区域，MUST NOT 压住任一格头文字 / 状态词 / 动作按钮——格头 `padding-top` 按需补 4px。

**折叠/展开的动效几何（D7 的数字口径）**
| 项 | 现在 | 变更后 |
| --- | --- | --- |
| `--home-dock-height` | 200px / 52px 跳变 | 值不变，但坞 `height` 与地图 `height` 各自用 CSS transition 过渡（同一条 `--duration-base` + `--ease-spring`，两边同步走完） |
| 画布重分配 | resize 回调里直接 `setDrawingBufferSize`，一次跳变一次重分配 | 过渡期间不重分配；过渡结束后（`transitionend` 或 rAF 对齐到终态）重分配一次。过渡中间画布 CSS 高度连续变，WebGL 缓冲仍是旧尺寸拉伸（200ms 内肉眼不可辨，比卡顿好） |
| 内容切换 | 高度与内容同时变，骨架 leave 叠在新内容上 | 先走完内容过渡（160ms）再收高；展开反之 |

## Component Reuse

| 需求 | 复用 | 说明 |
| --- | --- | --- |
| 把手按钮 | `AppButton`（ghost, sm, `size-8`） | 坞内既有折叠按钮，只改容器与定位 |
| 把手气泡 | `AppTooltip`（delay 400, multiline） | 坞内既有用法；方向：展开态向上 / 折叠态向右 |
| 重试按钮 | `AppButton`（ghost, sm, `size-8`，错误色） | 既有 `dock-retry` |
| 把手底板 | `AppGlassSurface` 或坞自身的玻璃变量 | 不新造玻璃 CSS |
| 瓦片 | `FeedIcon` + `AppButton`（ghost, 无 padding） | 瓦片外壳从 `<span>` 改为按钮；图标尺寸 28 不变 |
| 阅读层 | `HomeReadingLayer` / `FeedLayoutShell.openReading({feedId})` | 零改动 |

新组件：无。

## Prototype

**L1 骨架**：`ui-prototype/skeleton/dock.html` —— 静态、零依赖。只画壳：坞轮廓（展开 / 折叠两态）、把手位置、四格分割线与格头占位、① 格瓦片网格占位（正常瓦片 vs 待修托盘用灰度区分，无业务文案）。双击打开，看 1440 与 960 两个宽度。

**L2 可点原型**：`ui-prototype/index.html`（L1 点头后产出）。含：把手点击折叠 / 展开、读取失败态切换（工具条）、瓦片 hover 浮层、瓦片点击 → 右侧滑出阅读层示意（静态假列表）。顶部「原型工具条」是评审辅助，不属于产品界面。

**打开方式**：直接双击（`file://`，无需服务）。

## Acceptance

（实现后补）agent-browser 主交互链路断言 + 1440×900 / 1920×1080 双视口视觉检查 + 与批准原型的差异说明，落 `ui-verification/report.md`。验收映射：
- 折叠 / 展开：`HomeForegroundDock.test.ts`（既有折叠测试改断言把手位置）
- **折叠丝滑度（D7，agent-browser 实机验收必做）**：1440×900 默认机位，点把手折叠 → 再展开，录 performance trace；判据：① 画布 `setDrawingBufferSize` 在一次折叠中**只发生 1 次**（不是每帧）；② 折叠期间无 >50ms 长帧；③ 格内容切换无闪烁（录屏逐帧看，不留骨架叠新内容的帧）。证据落 `ui-verification/report.md`
- 瓦片可点：`HomeForegroundDock.test.ts:319` 的「图标墙零可聚焦控件」断言改为「正常源瓦片可聚焦、待修托盘与溢出块不可聚焦」
- 点击瓦片 → `open-reading` 带 `feedId`：新增断言
- 读取失败重试唯一：既有 `HomeForegroundDock.test.ts:615` 用例改断言重试在把手上
