<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- 2026-12-09 第二次批准：用户在对话里批准「零说明句、数字长在图上」三格方案（② 卡两端标数 / ③ 段内名+值 / ④ 锚点事实），要求直接改实机 + 截图复核，跳过原型轮（FB-6） -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-stage: approved -->

> L0 契约。业务结构见 `design-diagram.md`（日报轨道状态图 / 主动作归属图 / 重试顺序图）；核心逻辑见 `design.md`「核心逻辑（伪代码）」与 Decisions D1–D9。本文件只定「长什么样、怎么走」，业务口径改动回 design.md。

## User Journey

**入口**：桌面 `/` 首页脉络地图，底部常驻前景坞（展开态）；折叠偏好持久化。

| 任务 | 角色 | 走法 |
| --- | --- | --- |
| 主：一眼知道四个阶段今天怎么样 | 单用户 | 扫一眼四格的阶段态着色与主视觉形态（待修托盘有无 / 引擎头像状态点与加工线是否在流 / 排行条首行与环比箭头 / 信在轨道哪儿、有无退回戳），不读字 |
| 主：出事了去处理 | 单用户 | 找墨色实底小片点它（第一个卡住阶段）；或点任意格格头右端的动作 |
| 次：想看具体数字 | 单用户 | 静息就能读出图上标注（排队 / 今日 / 待修 N / 关注度值 / 上期 N 板）；hover 瓦片 / 待修托盘 / 排行条行 / 节点 / 卡体 / 按钮 → 浮层给明细与版块卡 |
| 次：想省出地图面积 | 单用户 | 点左端控制列折叠；摘要条看四阶段名着色 |

不新增任何写路径（重试徽章调的是既有 `POST /{endpoint}/retry`）。

## Information Architecture

```
+--+------------------+------------------+------------------+------------------+
|⚙ | 01 文章 ────读文章 »| 02 打标 ─────看队列 »| 03 版块 ─进叙事工坊 »| 04 日报 ──────[读日报 »]|
|  | [▣][▣][▣][▣][▣][▣][▣] | (打标引擎 hero 卡) | 生成式 AI 与大… ▔▔▔▔▔ 15.5 ↑ |  ✉────────○─────────  ▭ |
|  | [▣][▣][▣][▣][▣][▣][▣] | 头像·卡名·模型     | 开发者工具与… ▔▔▔ 11.5 ↑ | 今天 未到点  21:00   23:30 |
|  | [▣][▣]… +15           | [▪▪▪▪▪ 加工线 ▪▪]  | 游戏版块     ▔▔ 10.5 →  | ▤ 上期 · 12 板      邮筒 |
|  | 待修 ▣▣▣▣ 待修 5       | 排队 176    今日 29 | … 其他 3 板  ▔ 4.0      | 邮戳 2026-12-08         |
+--+------------------+------------------+------------------+------------------+
 ^ 56px 控制列：折叠按钮；（读取失败时）重试图标按钮
```

- 坞 = 左端控制列 + 四个等宽阶段格，格间 hairline；**格头** = 等宽序号「01」+ 无衬线格名 16px / 650 + 向右淡出的细线 + 右端**刊头槽**（动作 = `mdi:arrow-right` 图标 + 13px 文字；异常态「状态词 · 动作」；主动作墨色实底小片）。
- 每格两个区：格头 + **主视觉**（图形为主、**数字长在图上**：等宽数字 12–14px / 600 写在图形容器 `role="img"` 内，不另起说明行、不出大字数字；横贯格宽）。
- 四格主视觉：① **图标筏 + 待修托盘**（favicon 托盘两行；报错源集中到格尾托盘、红点角标）；② **双 hero 引擎卡**（头像 + 加工线 + 两端标数）；③ **紧凑排行条**（top5 + 其他；名字固定列 / 条长 / 值 / 环比）；④ **寄信轨道**（信在当前时刻、投递口 / 末班、邮筒、叠纸、邮戳）。
- hover 是**探究区**（不属于静息内容，零按钮）：瓦片明细、待修列表、引擎明细、**版块卡**（档位 + 环比 + 14 日矩阵 + top3 泳道 + 日报标题）、节点状态。排行条行**整行可点进版块**。
- 状态结论行（「N 个源报错 →」「还剩 N 篇」）只在异常时出现。

## 美术指导（Art Direction）

> 沿革：2026-12-08 FB-1 定「纸与墨」；12-09 FB-4 定「原型只是结构 / 交互契约，实现要现代化」；FB-6「克制过头没信息不可接受」→ 数字长在图上；FB-7「没质感」→ 质感层；**FB-8「还是 20 年前的设计感」→ 现代化（字体 / 大小 / 图标 / 动画四杠杆）**；FB-9（信心跳、加工线四态、横带可见）；FB-10（加工线宽屏无缝、版块卡真字段 + 三档、静息改排行条）。**用户批准 `ui-prototype/modern.html` 第五轮（2026-12-09「这版通过了」）**。方向：**现代杂志 + 活的仪表**——纸墨底子不变，语法全部换现代；液态玻璃 pass。

**字体与尺度**
- 无衬线为主（主题 body 字体栈）；**数字一律等宽**（`font-variant-numeric: tabular-nums` + 600，或 ui-monospace 栈）；**衬线只留一处**：④ 日期邮戳（`--font-serif` 斜体 12px）。
- 阶梯：格名 16px / 650（字距 -0.01em）、卡名 15px / 650、标签 / 动作 13px / 500、注释 12px / 400、数值 12–14px / 600 等宽、序号「01–04」等宽 12px 次级墨。**最小 12px**。
- 坞高 200（展开）/ 52（折叠）；格内边距 12–16px；8px 栅格；卡圆角 12px、托盘 8px、条 4px、加工线 999px。

**图标**
- 线性 1.5–1.75 描边 mdi 细线款：`mdi:arrow-right`（动作）、`mdi:tag-outline`（打标头像）、`mdi:vector-square`（向量头像）、`mdi:refresh`（失败重试，重试中旋转）、`mdi:mailbox`（邮筒）、`mdi:email-outline`（信）、`mdi:arrow-up` / `mdi:arrow-down` / `mdi:minus`（环比）。新增图标先进 `iconify-subset.json`（`cd front && pnpm generate:icons`）。
- 状态用**点**不用圈：在跑 = 呼吸墨点、空闲 = 静止墨点、等待 / 暂停 = 琥珀点、卡住 = 红点（8px，坐头像 / 托盘角）；报错源 = 右上红点角标，MUST NOT 画细环；刷新中 = 托盘扫光，MUST NOT 转圈。

**颜色（全部 Layer 2 token 或基于 token 的 color-mix，两主题成立）**
- 纸与墨：坞 = `--color-bg-base` 贴边纸带 + 顶边 1px `--color-border-strong`；填充只用墨色淡染（托盘 4%、排行条 常温 12% / 关注 20% / 热点 30%、hover 托盘 6–8%）。
- 层次：引擎卡 `--color-bg-elevated` + `--shadow-subtle`；轨道 / 加工线凹槽 / 待修托盘 `--color-bg-sunken`；瓦片 hover `--shadow-subtle`。
- accent 只给「此刻该看这儿的那个」：主动作实底（坞作用域 `--ui-primary` 重绑为墨色）、热点卡 / 热点行 accent 顶线、游标；告警色只在有告警时出现（失败徽章 / 红点 / 退回戳 = `--color-error*`，关注 / 暂停 = `--color-warning*`）；**热点不用错误红**；环比升 = accent、平 / 降 = `--color-text-muted`，不用红绿语义色。
- 阶段态铺底：关注 / 卡住格底 = 从 2px 竖线向右的侧光渐变（`--color-warning-subtle` / `--color-error-subtle` → transparent 70%），不整块平铺。

**逐格**
- **① 文章 = 图标筏 + 待修托盘**：favicon 28px 坐 32px / 8px 圆角极淡托盘（墨色 4%，无描边），静止饱和度 0.85，hover 满色 + `translateY(-1px)` + `--shadow-subtle`；两行（1440 ≥14 枚、1920 ≥22 枚），无报错源时三行；**报错源抽离筏、集中到格尾「待修」托盘**（32px、`--color-bg-sunken` 凹槽、图标饱和度 0.4 + 右上红点角标、右端「待修 N」12px 等宽；hover 整托盘列报错源）；刷新中 = 托盘一道左→右扫光；溢出「+N」；状态行「N 个源报错 →」按阶段态着色（不足半数次级墨 / 过半琥珀 / 全错墨红）；兜底 RSS 图标靠后 40%。
- **② 打标 = 双 hero 引擎卡**：两卡各占一半、满高，`--color-bg-elevated` + `--shadow-subtle` + 12px 圆角 + 16px 内距；**头像** 40px 圆（`--color-bg-sunken` 底 + 22px 引擎线性图标 + 右下 8px 状态点）；卡名 15px / 650、模型短名等宽 12px 次级墨；**加工线** 22–26px 凹槽（`--color-bg-sunken`、999px 圆角）——打标流标签片（12×8 圆角小矩形）、向量流点簇（4–6px 点），料最多 8 个、按排队量比例，左→右流动并在右端淡出（**无缝跑马灯**：两份相同料片组 + 整轨 `translateX(0 → -50%)` 线性 1.4–1.8s，`-50%` = 一组宽，与卡宽无关）；两端标数「排队 N」（等宽 14px / 600）「今日 N」（12px 次级墨）；下方 3px 进度线 = 今日完成 ÷（今日完成 + 排队），有真实数字才填；**空闲（排队 0）不出进度线**（否则恒为满条、成为卡里最亮的元素，ui-review L-1）。**四态**：在跑（可达、未暂停、排队 > 0）= 料流动 + 状态点呼吸；**空闲（排队 0）= 空槽 + 静止点 + 「空闲」，无任何动画**；暂停 = 琥珀点、料冻住、「已暂停」药丸；连不上 = 红点、整线停、料 35% 透明、「连不上」药丸 + **失败重试片**「失败 N ⟳」（红字 + `mdi:refresh`；骑在加工线右端的 28px 药丸，不在表头流里；内容宽 <150px 的窄卡（1440 两卡）只留「N ⟳」，`aria-label` 仍全称；有片时状态词靠左不重叠——第十轮 R-30）。**只停真正不可达的那台**。没配 = 虚线空槽「去配 AI」；段缺失 = 「没拿到」+「重试」。**不放 24px 大数字**（用户拍板）。
- **③ 版块 = 紧凑排行条**（FB-10）：按关注度降序 top5 + 「其他 N 板」（格内展开滚动，不撑高坞）+ 有未知版块时「N 个版块热度未知」中性行；每行 = 名字固定列（104px / 宽格 128px，横排省略号，MUST NOT 竖排折行）+ 弹性条（填充 = 关注度 ÷ 最高值，4px 圆角，墨色 常温 12% / 关注 20% / 热点 30%，空轨 `--color-bg-sunken`）+ 右端等宽值（13px / 600）+ 环比箭头；行高 20px，六行在 128px 视觉区内 `space-between` 均分（行间约 2px；展开「其他」后 gap 6px）；`attention = null` 不排名、值「—」、不画填充。hover 行：行底墨色 6% 托盘 + **版块卡**（280–300px，elevated + `--shadow-medium` + 12px 圆角）：档位徽章 + 关注度 + 环比（`trendOf`）+「挂 N 个标签」+ 近 14 日线索 14 格 mini 矩阵（`clueDays`）+ 热度最高的 3 条泳道（`lanes` 按 `threadCount14d` 降序，各带热度条与等宽值、01–03 等宽序号）+ 最新日报标题 + 「点击进版块 →」文字提示，零按钮；整行可点 → `/tags/{boardId}`。**三档卡样式**：热点 = accent 顶线 + 淡徽章、关注 = 琥珀标记、常温 = 安静中性。字段 null → 「— / 热度未知 / 暂无泳道数据」，不画零。
- **④ 日报 = 寄信轨道**：一条轨道横贯（走过段 3px 实墨圆头、未走 2px 淡墨）；**信**（`mdi:email-outline` 20px + 尾迹）停在当前时刻的真实位置（`8 + 44 × now ÷ due`，上限 = 当前时刻节点，MUST NOT 越过），信自身轻心跳（`scale` 1 → 1.07 → 1，1.8s，幅度小、无位移、**无发光 / 渐变背景**）；投递口 21:00 / 末班 23:30 两节点（10px、3px 纸色描边 + `--shadow-subtle`）只标时刻，标签在节点下方；**邮筒**（36px 线性 `mdi:mailbox`）在轨道右端外侧，已出报时信落筒——信件不再当「现在」游标，邮筒换 `mdi:mailbox-up` 小旗竖起；起点「上期 日期 · N 板」画成 3 张叠纸 + 等宽计数；信下「今天 状态 · …」；日期邮戳 = 衬线斜体 12px（全坞唯一衬线）；卡住（跑失败 / 该出没出）= 信上盖红色「退回」戳（旋转 -8°）+「该出没出 · 信已退回」；AI 未配 = 整条 40% 不透明。

**动效（活的仪表）**
- 允许 `@keyframes`，**只动 transform / opacity / box-shadow**；允许无限循环的只有「在跑」的加工线流动、呼吸点、信心跳；`transition-all` / 高度 / 布局属性过渡仍禁止。
- 入场：瓦片 4px 上浮 + 淡入 40ms 错落、排行条 `scaleX` 错落 ≤540ms；**基态必须可见**（`opacity: 1`、`transform: none`），入场用 `backwards` 填充在延迟期藏住起始态——MUST NOT 把基态写成 `opacity: 0` 再靠只动 transform 的关键帧 `forwards` 撑（2026-12-09 原型因此静息全透明）。
- 数字变化 520ms 轻闪（opacity）；折叠交叉淡入（design D8）；`prefers-reduced-motion` 与任何「暂停」下动画 `none` 且停在终态可见。
- hover 120–160ms；浮层 200ms 透明度 + 6px 位移；告警两级仍用 `--color-warning-*` / `--color-error-*` 浅底 + 2px 竖线 + 告警色文字。

## Interaction Contract

- **主操作**：格头右端刊头槽，每格一枚动作。第一个卡住阶段的动作为墨色实底小片，其余为图标 + 文字的文字链（`mdi:arrow-right`）；无卡住且 ④ 不在关注态时 ④「读日报」实底；关注不拿实底；空库（已对账且源总数为 0）时主动作固定为 ①「去添加订阅源」，优先于其它卡住阶段。动作表：

| 格 | 条件 | 按钮 | 类型 | 去向 |
| --- | --- | --- | --- | --- |
| ① | 空库 | 去添加订阅源 | 就地 | 相机近景 ① 订阅源 + 开完整卡 |
| ① | 自动刷新没在跑（卡住） | 看调度器 | 跳转 | 设置 · 调度器页 |
| ① | 全部源报错（卡住） | 看订阅源 | 跳转 | 设置 · 订阅源页（告警自带 `view_feeds`） |
| ① | 其余 | 读文章 | 跳转 | 首页阅读层 |
| ② | 引擎没配（卡住） | 去配 AI | 跳转 | `aiConfigDestination()`（0 路由 → capability-routes；有路由不可达 → ai-providers） |
| ② | 其余 | 看队列 | 跳转 | 坞内队列抽屉（卡住引擎优先，默认打标） |
| ③ | 无活跃版块 | 进叙事工坊 | 跳转 | `/tags` |
| ③ | 其余 | 进叙事工坊 | 跳转 | `/tags` |
| ④ | 跑失败 / 该出没出（卡住） | 处理日报 | 跳转 | `/tags` |
| ④ | 调度器没开（卡住） | 看调度器 | 跳转 | 设置 · 调度器页 |
| ④ | 日报 AI 未配（关注） | 去配 AI | 跳转 | `aiConfigDestination()` |
| ④ | 其余 | 读日报 | 跳转 | 首页阅读层 · 日报 |

- **次操作**：③ 排行条行整行可点 → `/tags/{boardId}`（坞内主视觉唯一的可点项）；② 卡右上失败徽章「失败 N ⟳」（终态失败 > 0 才有）→ 真重试，在途 `loading` + `disabled`，失败 `useNotify().error(后端文案)`；① 状态结论「N 个源报错 →」是 ghost 链接 → 订阅源页；左端控制列折叠按钮；读取失败时控制列的重试图标按钮 → `reconcileNow() + load()`。
- **hover（探究区）**：瓦片 → 源名 / 状态词 / 最近一跑 / 报错摘要 / 近 24h 入库 N 篇；排行条行 → 版块卡（档位徽章 / 关注度 / 环比 / 挂 N 个标签 / 近 14 日线索 mini 矩阵 / 热度最高泳道 top3 / 最新日报标题 / 「点击进版块」提示，字段全取 `overview.boards[]`，null → 「— / 热度未知 / 暂无泳道数据」）；待修托盘 → 报错源列表；轨道节点 → 时刻 + 该节点状态（出报节点另带「今日 N / M 板有报」）；卡体 → 完整模型名 / 路由名 / 排队数 / 今日完成 / 失败数；按钮 → 对应数字（读文章：未读 N；看队列：两队列排队数；读日报：今日 N / M 板有报；进叙事工坊：活跃版块 N）。全部 `AppTooltip`，零按钮，`delay` 400。
- **危险操作**：无（重试非破坏性，不二次确认）。
- **反馈**：按钮 loading / `useNotify`；hover 120ms；折叠交叉淡入；`prefers-reduced-motion` 全局兜底。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 格头右端刊头槽（细线线端），每格一枚动作：正常态只写动作（图标 + 文字的文字链），异常态「状态词 · 动作 →」；第一个卡住阶段的动作为墨色实底小片，无卡住时 ④「读日报」实底；动作文案不带数字。**变更来源：用户 2026-12-08 / 12-09**（右下固定按钮 → 页脚动作线 → 格头右端；动作是引导不是纠错定位，FB-2 / FB-3） | `page` | `dialog`, `drawer` | pinned |
| D2 | 就地型主动作：相机近景到出问题的站并打开完整卡（沿用既有站点卡） | `panel` | `dialog` | pinned |
| D3 | ②「看队列」打开坞内队列抽屉（沿用既有 `AppDrawer`） | `drawer` | `dialog` | pinned |
| D4 | hover 瓦片 / 待修托盘 / 排行条行 / 轨道节点 / 卡体 / 按钮 → 只读明细浮层，零按钮，`AppTooltip`（排行条行出「版块卡」） | `popover` | `dialog`, `drawer`, `panel` | pinned |
| D8 | 排行条行整行可点进版块（`/tags/{boardId}`），浮层零按钮、只给「点击进版块」提示——用户 2026-12-09 拍板 | `page` | `dialog`, `drawer`, 浮层内按钮 | pinned |
| D9 | ④ 信件只停在当前时刻的真实位置、不越过当前节点，自身轻心跳、无发光；卡住 = 退回戳——用户 2026-12-09 拍板 | `panel` | 假循环赶路 | pinned |
| D5 | ② 失败徽章「失败 N ⟳」在卡内就地重试，反馈 loading + notify，不开额外面板 | `panel` | `dialog`, `drawer` | pinned |
| D6 | 折叠 / 展开是坞自身状态切换（左端控制列按钮），摘要条 = 四阶段名着色 + 主动作按钮 | `panel` | `drawer`, `dialog` | pinned |
| D7 | 「下一步」区删除；主动作逻辑由 D1 的实底小片 / 文字链强调规则承接（沿用实机顶栏「状态 + 动作」同槽的词汇） | `page` | `panel`（独立「下一步」面板） | pinned |

> D1 / D4 / D6 / D7 为用户 2026-12-08 对话中确认（intent U1 / U2）；D2 / D3 / D5 沿用既有模式。

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 源图标瓦片 | `api /icons/feeds/{id}.{ext}`（后端 icons 路由；快照字段来自 `api /feeds` → `RssFeed.icon` / `icon_source`） | 本地路径直连 API origin，外链走 image-proxy（`FeedIcon.vue` 既有）；本次只补 `useHomeMapData.ts` 映射 |
| 瓦片状态（托盘 / 待修托盘 / 扫光） | `api /feeds` → `refreshStatus` | idle / refreshing / success / error；error → 待修托盘 + 红点角标 |
| hover：源名 / 最近一跑 / 报错 | `api /feeds` → `title` / `lastRefreshAt` / `refreshError` | 缺则不列 |
| hover：近 24h 入库篇数 | `api /poll` 段 `ingestStats.feeds[].count` | 0 篇被后端省略 → 不列 |
| 「N 个源报错」 | 派生 `count(refreshStatus === 'error')` | 复算：抽 N 源与 `feeds.errors` 比对 |
| ① 卡住判据（自动刷新没在跑） | `api /poll`（既有 `stationAlerts()` 停摆级） | 口径不改 |
| 引擎卡：模型短名 | `api /poll` 段 `ai_health_routes[].primaryModel` | 取末段、去 `.gguf`（既有） |
| 引擎卡：排队数 | `api /poll` 段 `tagging_queue.pending` / `embedding_queue.pending` | 段缺失不画条、不写 0 |
| 引擎卡：失败徽章 N | `api /poll` 段 `*.failed` | > 0 才出现 |
| 引擎卡：进度条 | 派生 `completed / (completed + pending)`（既有 `HomeEngineCard.progress`） | 沿用现口径 |
| 排行条：排序 / 条长 / 值 | 既有 `GET /semantic-boards/overview` → `snapshot.overview.boards[].attention`（首页已并行拉取，`useHomeMapData.ts:254`）∩ active 版块 | 加权线索数，非篇数；null = 未知不排名不画 0 |
| 排行条：墨色档位 / 版块卡档位徽章 | 派生 `tierLabel(attention)`（`boardRadarHelpers`，≥14.5 热点 / ≥2.3 关注 / 常温） | 与 `/tags` 雷达同口径 |
| 版块卡：环比 | `overview.boards[].last3Clues` / `prev3Clues` → `trendOf()` | 任一 null → 「—」 |
| 版块卡：挂 N 个标签 / 14 日矩阵 / top3 泳道 / 日报标题 | `overview.boards[].tagCount` / `clueDays` / `lanes[].threadCount14d`（降序取 3）/ `reportTitle` | 全部既有字段，零新接口；null → 「— / 热度未知 / 暂无泳道数据」 |
| 加工线：四态与排队量 | `api /poll` 段 `tagging_queue` / `embedding_queue` 的 `pending` + 引擎可达 / 暂停（既有判据） | 排队 0 = 空闲空槽，不流动 |
| 轨道：出报 / 兜底时刻 | `api /poll` 段 `dailyReportScheduler.scheduleTime` / `scheduleDeadline` | `HH:MM` |
| 轨道：日程态 | 派生 `stepState(todayReports.state)`（既有） | 六态，见 design-diagram 图 1 |
| 「还剩 N 篇」 | `api /poll` 段 `todayReports`（等队列剩余篇数） | 仅等队列态 |
| hover：今日 N / M 板有报 | `api /poll` 段 `todayReports.covered`（boards / withReport） | 挂在出报节点与「读日报」按钮 |
| 日报 AI 配置位 | `api /poll` 段 `ai_health_routes[]`，capability ∈ {`data_enrichment_analysis`, `data_enrichment_news`} | 无路由 / 不可达 = 未配；poll 未对账 = 未知不判 |
| 调度器开 / 关 | `api /poll` 段 `dailyReportScheduler.enabled` | 既有 |
| 按钮 hover：未读数 | `api /articles/stats` → `unread` | 已存在端点 |
| 原型 fixture 的具体取值（源名「示例源 NN」/ 版块名「示例 A」/ 模型「示例模型 A」/ 各计数） | none | needs-approval：原型不连 API，值为示例占位，字段来源见上各行；实现期由真实端点替代，批准原型即批准本行 |

## 明确不做

- 不出现「正文补全 N 篇失败」脚注（N1）
- 不出现推手说明行：「自动刷新器 · 21:47」「日报调度 · 21:00 / 兜底 23:30」「活跃版块 12 · 归板率 50%」
- 不出现孤立大数字：①「775」、④ 大字时刻 / 「已出报」；② 引擎卡不放 24px 大数字（用户拍板：用加工线）
- 不出现「第 N 名」文字名次、档位分布带、覆盖点阵（排行条以顺序 + 条长表达，泳道用 01–03 等宽序号）
- 不出现「下一步」区及其 reason 文案（「全线就绪」「没有卡住」「四阶段都通，边上有站卡着」）
- 不出现按钮里的次要数字（「读文章 · 未读 1,864」）
- 不出现页脚动作线、格底按钮、常态「在流 / 已出报」状态词
- 不出现可点 / 可聚焦的瓦片（排行条行是唯一可点主视觉）；不出现文字箭头「→」、红圈细环、转圈刷新
- 不出现第二个全局「重试」（引擎卡「没拿到」的重读除外）
- 不出现动布局属性的动画、`transition-all`、高度过渡、新颜色字面量、玻璃拟态、大面积渐变、霓虹、第二强调色、<12px 文字、基态 `opacity: 0` 的入场写法

## State Matrix

坞级：

| 态 | 触发 | 画面 | 恢复 |
| --- | --- | --- | --- |
| loading | 首屏未对账 | 四格同形骨架（托盘筏 / 两张 hero 卡 / 排行条 / 轨道），「读取中」 | 对账完成自动 |
| 读取失败 | 首屏端点全失败且无旧值 | 四格「读取失败」、不画主视觉、按钮 disabled；左端控制列多一枚 `--color-error` 重试图标按钮（aria「读取失败，重试」） | 点重试 → `reconcileNow() + load()` |
| 折叠 | 用户折叠（偏好持久化） | 52px：四阶段名按态着色 + 右端主动作按钮，零数字 | 再点展开 |

格级（成功对账后）：

| 格 | success | attention（琥珀） | stuck（红） | empty | schedule |
| --- | --- | --- | --- | --- | --- |
| ① | 两行托盘筏（无报错源时三行）；不足半数报错时状态行为次级墨 | 「N 个源报错 →」琥珀（≥ 半数）；报错源进待修托盘 | 自动刷新没在跑 / 全部源报错：侧光红底 + 竖线，动作「看调度器」/「看订阅源」 | 「等首批」+「去添加订阅源」，不画筏 | — |
| ② | 两张 hero 卡：头像 + 状态点 + 卡名 + 模型 + 加工线 + 两端标数 + 进度线；在跑 = 流动，空闲 = 空槽静止 | 引擎已暂停：琥珀点、料冻住、「已暂停」 | 引擎连不上（只停那台）：红点、料停 35%、「连不上」+ 失败徽章 | 「等文章进来」 | — |
| ② 卡级 | running（排队 > 0）/ idle（排队 0） | paused | `unreachable`（tone error） | `unconfigured` 虚线空槽 / `missing`「没拿到」+「重试」 | — |
| ③ | 排行条 top5 + 「其他 N 板」；每行名 / 条 / 值 / 环比；未知版块并入「N 个版块热度未知」 | — | （无卡住条件） | 「还没有版块」+「进叙事工坊」 | — |
| ④ | 寄信轨道：信在当前时刻 + 投递口 / 末班 + 邮筒 + 叠纸「上期 日期 · N 板」+「今天 状态」+ 邮戳 | 日报 AI 未配：琥珀侧光底、「未配 AI」、整条 40%、按钮「去配 AI」 | 跑失败 / 该出没出：信盖「退回」戳、末班红，按钮「处理日报」/「看调度器」 | 「还没出过报」 | 未到点 / 等队列（「还剩 N 篇」）/ 成稿中 / 已出报（信落筒、旗起）/ 0 板成稿：轨道形态表达 |

hover 态：瓦片 / 待修托盘 / 排行条行 / 节点 / 卡体 / 动作 → 120–160ms 托盘加深 + 400ms 后浮层；键盘焦点只在动作、控制列与排行条行；`prefers-reduced-motion` 下动画 `none` 且终态可见。

## Layout Contract

- **页面**：`/` = `workspace` + 固定视口栅格（`layout.md` 例外登记表 `add-home-pipeline-status-page` 行，`rework-home-map-content-first` 增补「前景坞 = 自由宽度例外」）。坞仍是舞台内绝对定位 DOM 层（`inset: auto 0 0`），不新增页面级纵向分区、不改四模式枚举。**本次增补**（归档时写入该表下方增补说明）：坞内轨道 `56px repeat(4, minmax(0,1fr))`，格 ≥240px；视口 <1240px 坞内单行横向滚动（`.scroll-thin`）；<768px 不渲染地图（既有）。
- **目标视口**：1440×900、1920×1080（加工线另验 2560 无缝）。展开 200px（格头 28px + 主视觉 128px + 内边距 16px×2 + 骨架同形），折叠 52px；坞高变化相机可视区同步补偿。
- **dialog**：无。**drawer**：队列抽屉沿用既有 `AppDrawer`（`32rem`）。
- **自由宽度理由**：坞横跨视口底、四格随视口均分，固定宽度会让 1920 下留白或 1240 下挤窄；与登记例外一致。

## Component Reuse

| 用途 | 组件 | 说明 |
| --- | --- | --- |
| 格头动作 / 失败徽章 / 控制列按钮 | `AppButton`（主动作 `primary sm` + 坞作用域重绑 `--ui-primary` 为墨色 + `--shadow-subtle`；文字链 `ghost` + `mdi:arrow-right` 图标 + 13px 无衬线；徽章 ghost sm「失败 N」+ `mdi:refresh`） | 描边 `secondary` 盒子 MUST NOT 当常态动作；文字「→」MUST NOT |
| hover 明细 / 版块卡 | `AppTooltip`（多行 `content`；版块卡内容用 `#content` 插槽自绘：徽章 / 矩阵 / 泳道行） | 零按钮；≤52 实例（design D6） |
| 引擎卡进度 | `AppProgress` | 沿用 |
| 加载骨架 | `AppSkeleton` + `HomeDockMetricSkeleton.vue` | 与内容同形（托盘筏 / hero 卡 / 排行条 / 轨道） |
| favicon 瓦片 | `components/feed/FeedIcon.vue`（`icon` / `size` / `feedId`） | 既有 |
| 队列抽屉 | `AppDrawer` | 既有不改 |
| 图标 | `mdi:arrow-right` / `mdi:refresh` / `mdi:chevron-down` / `mdi:chevron-up` / `mdi:check` / `mdi:tag-outline` / `mdi:vector-square` / `mdi:mailbox` / `mdi:email-outline` / `mdi:arrow-up` / `mdi:arrow-down` / `mdi:minus` | 新增项 `pnpm generate:icons` 后进 `iconify-subset.json`（`iconSubset` 测试守卫） |
| 横向滚动条 | `.scroll-thin` | 既有 |

需要新组件：**无强制**；版块卡 / 加工线 / 邮筒可作坞组件内部模板，行数过大时允许拆 `HomeBoardHoverCard.vue`（纯展示、坞内、零按钮）。

## Prototype

- 产物链：`ui-prototype/skeleton/dock-skeleton.html`（区域骨架，只有区块与四个阶段名 + 控制列，无业务文案 / 数字 / 图标）→ `ui-prototype/index.html`（可点原型）→ `ui-prototype/fixture.json`（唯一数据真源，字段 ⊆ 上表 provenance）→ `ui-prototype/fixture.js`（**由 `fixture.json` 生成的退路**，`file://` 下 `fetch` 受限时挂 `window.__FIXTURE__`；勿手改）。
- 打开方式：浏览器直接打开 `ui-prototype/index.html`（静态、不连 API、主题 editorial / dark 可切、视口 1440×900 / 1920×1080 可切）。截图在 `ui-prototype/screens/`，实机对照图在 `ui-prototype/refs/`（`home-editorial.png` / `home-dark.png`，蒙皮基准，不进产品）。
- 原型控件（**不进产品**，只放原型顶栏，标注「原型控件 · 示例数据」）：场景切换、折叠 / 展开、主题、视口。
- 场景清单（fixture 各一条）：`all_green` / `articles_attention` / `tagging_stuck` / `report_waiting` / `report_ai_missing` / `report_overdue` / `empty` / `read_failed`，另加两条用于演示 L0 里已声明但上述八条覆盖不到的形态：`engine_unconfigured`（② 引擎卡虚线空槽）、`loading`（四格同形骨架 + 胶囊「读取中」）。
- 必须能演示：四格三件解剖；瓦片边框色四态 + 降饱和；横带按关注度分宽与三档色深 + 放不下不写名；轨道六态形态；格头右端刊头槽（正常态三枚文字链 + 一枚墨色实底小片；异常态「状态词 · 动作」）；hover 浮层（瓦片 / 段 / 节点 / 卡体 / 动作，零按钮、`delay` 400、Esc 可关、指针可移入）；折叠交叉淡入（高度瞬切）；读取失败时左端控制列重试。
- 预算：静息态界面文字 = 12 短语（4 阶段名 + 4 胶囊 + 4 按钮）；状态结论行只在异常态出现，hover 浮层文字只在 hover 出现。主视觉图形内部另有标注（② 卡名与模型短名、横带段名、轨道时刻、溢出块「+N」、无 icon 源的 RSS 兜底），它们在 `role="img"` 容器内，不计入界面文字预算；其中**不出现排队数**（进 hover）。
- 可读性下限：横带段名只在能与段底色达到 ≥4.5:1 时渲染，否则留空（hover 与 `aria-label` 承担）；轨道线与空心节点取 `--color-text-muted`，不用 border 系 token。
- 与真实接口解耦：数据全部来自 `fixture.json`，`index.html` 内联业务数据 = 0；样式只引用 Layer 2 `--color-*`（两个主题块内联 `main.css` 实值），无 `@keyframes`、无 `transition-all`、无高度过渡。
- **占位数据声明（needs-approval）**：fixture 里所有值都是**示例占位**（源名「示例源 01」/ 版块名「示例 A」/ 模型「示例模型 A」等，以「示例」前缀标识为字段说明而非真实实体），不是真实业务数据；`## Data Provenance` 末行已登记 `source: none` + `needs-approval`，批准原型即批准该行。
- 截图清单（`ui-prototype/screens/`）：`<scene>-1440x900-editorial.png` × 10 场景、`all_green-hover-tile.png`、`collapsed-1440x900-editorial.png`、`{all_green,tagging_stuck,report_ai_missing}-1440x900-dark.png`、`{all_green,tagging_stuck,report_ai_missing}-1920x1080-editorial.png`。

### 现代化原型（2026-12-09）

> 类型：`exploratory`（视觉与动效探索，不替代 `index.html` 的功能契约）。用户方向已拍板为「现代杂志 + 活的仪表」：无衬线为主、数字等宽、圆角托盘与实体卡片替代细线小字，液态玻璃 / 霓虹 / 紫色 AI 味均不使用。

- 文件：`ui-prototype/modern.html`。内联 CSS / JS，直接 `file://` 打开；源列表与场景复用 `fixture.js`，版块名称 / 数值、引擎模型名 / 计数在原型内覆盖为本轮给定示例，均为占位数据，不连 API。顶部可切场景（全线正常 / 等待投递 / 局部卡住）、主题、暂停动效、模拟刷新；左端可折叠。
- 主题：`data-theme="editorial"` / `data-theme="dark"` 两套变量，实值逐项取自 `front/app/assets/css/main.css`；其余墨色层次全部由 `color-mix` 从 Layer 2 token 派生，无新增 hex。
- 尺寸：展开 200px / 折叠 52px；控制列 56px + 四等分格；1440 与 1920 均验收，375px 改为坞内横向滚动、页面不横向溢出。
- 截图（`ui-prototype/screens/`）：`modern-1440-editorial.png`、`modern-1920-editorial.png`、`modern-1440-dark.png`、`modern-1920-dark.png`（全线正常）；`modern-stuck-editorial.png`（待修托盘 + 传送带停 + 日报退回）；`modern-hover-band-1440.png`、`modern-hover-engine-1440.png`；`modern-collapsed-1440-editorial.png`。

**四格新解剖**

- **① 文章 → 筏 + 待修托盘**：真实 favicon 走 `http://localhost:5100/icons/feeds/{id}.ico`，20px 图片坐在 32px / 8px 圆角托盘里；加载失败时回退彩色字母方块，不再用一堆灰色线框。筏固定两行：1440 显示 16 枚、1920 显示 22 枚，其余进 `+N`；报错源抽到同高 32px 的第三行待修托盘，5 枚降饱和图标各带 8px 红点，右端写「待修 5」。hover 单枚出源名 / 上次抓取 / 错误摘要，hover 托盘出报错列表。
- **② 打标 → 双 hero**：两张等宽满高卡，`--color-bg-elevated` + `--shadow-subtle` + 12px 圆角 + 16px 内距；40px 圆形引擎头像内嵌 22px / 1.75 描边线性图标，右下 8px 状态点。卡名 15px / 650，模型名 12px 等宽（`Qwen3.5-4B-UD-Q8_K_XL` / `qwen3-embedding`）；凹槽传送带块为 10×10、圆角 3px、墨色 22%、间隔 4px，在跑时 1.6s 线性循环左移，卡住时停。计数器贴轨道两端「排队 176 / 0」「今日 29 / 34」；失败数「失败 13 ⟳」固定卡右上角，名字行预留顶部空间，不叠字。
- **③ 版块 → 静态留名，hover 给增量**：6px 圆角横带按真实长度中文名与给定关注度分宽（生成式 AI 与大模型厂商 15.5、开发者工具与开源生态 11.5、游戏板块 10.5、中东地缘政治与美伊关系 8、美国新闻 7、全球科技巨头动态 6、中国国内新闻 5、其他 4），极淡墨色分层 + 顶部高光；静态只留段名，最热段额外带等宽值。hover 该段上浮 1px、其它段降到 0.7；浮层为 264px 纸色卡（`--color-bg-elevated` + `--shadow-medium` + 12px 圆角），三行分别给名次 / 倍数或低于最高百分比、标签数与 7 天趋势、两句内描述，底部「进版块 →」；截图悬停第 2 段，显示「第 2 名 · 低于最高 26%」。
- **④ 日报 → 投递**：轨道喻为寄信路线，走过的路 3px 实墨圆头、未走 2px 淡墨；21:00 投递口与 23:30 末班是两个节点，时刻与「投递口 / 末班」标签放在节点下方。轨道右端预留 76px，36px 圆角线性邮筒放在右端外侧上方，不再压字；22px 信封带尾迹。未到点时信在路上、邮筒关闭，信下写「今天 未到点 · 剩 7 小时」，左下角 3 张叠角纸 +「上期 · 12 板」；卡住态信退回、盖 −8° 红色「退回」戳。日期邮戳「2026-12-08」是全坞唯一斜体衬线。成稿落筒与小旗弹起的关键帧保留为后续状态，当前三场景默认展示未到点 / 卡住。
- **格头**：等宽序号「01」+ 16px / 650 无衬线格名，细线向右淡出；动作 = 线性箭头 SVG + 13px 文字，正常态次墨、hover 墨色 7% 浅托盘，主动作墨色实底小片。异常态只写「状态词 · 动作」，状态词换色不加下划线。

**动画清单**

| 元素 | 触发 | 时长 | 属性 |
| --- | --- | --- | --- |
| 源瓦片入场 | 渲染 | 240ms；按列错峰 40ms，总时长 ≤600ms | `transform: translateY(4px→0)` + `opacity` |
| 待修托盘扫光 | 模拟刷新 / 托盘刷新态 | 1100ms | `transform: translateX` + `opacity` |
| 引擎状态点 | 在跑 | 2400ms 呼吸 | `transform: scale` + `opacity` |
| 传送带块 | 引擎在跑 | 1600ms 线性无限循环 | `transform: translateX(-50%)` |
| 进度条 | 渲染 | 480ms；延迟 120ms | `transform: scaleX(0→1)` |
| 排队 / 今日数字 | 渲染 / 模拟刷新 | 520ms | `opacity` + `transform: translateY` |
| 横带段入场 | 渲染 | 320ms；20ms 错峰 + 80ms 起始延迟，总时长 ≤540ms | `transform: scaleX(0→1)` |
| 横带段 hover | 指针 / 焦点 | 120ms | `transform: translateY(-1px)` + `opacity` + `box-shadow` |
| 日报路线生长 | 渲染 | 440ms；延迟 120ms | `transform: scaleX(0→1)` |
| 日报信 | 等待投递 | 6800ms 往返 | `transform: translateX(var(--route-distance))` |
| 邮筒小旗 | 成稿落筒预留状态 | 620ms；延迟 420ms | `transform: rotate / scaleY` |
| hover 浮层 | hover / 焦点 | 200ms | `opacity` + `transform: translateY(6px→0)` |
| 折叠交叉淡入 | 折叠 / 展开 | 200ms | 旧内容 `opacity + translateY`，新内容反向；容器高度瞬切 |

所有持续动效在顶部提供「暂停动效」；暂停后循环停止，入场元素直接落在终态（`opacity:1`、`transform:none`），不会停在 0% 空帧。`prefers-reduced-motion: reduce` 下取消循环、位移与缩放，只保留瞬时状态切换。

**字体与尺寸阶梯**

| 用途 | 字体 | 字号 / 字重 |
| --- | --- | --- |
| 格名 | `Inter / Noto Sans SC / PingFang SC / system-ui` | 16px / 650，字距 −0.01em |
| 引擎名 | 同上 | 15px / 650 |
| 标签 / 动作 | 同上 | 13px / 500 |
| 注释 / 模型 / 时刻 | 同上 | 12px / 400–500 |
| 格序号 | `JetBrains Mono / ui-monospace` | 12px / 600 |
| 排队 / 今日 / 横带值 | 同上 + `tabular-nums` | 14px / 600 |
| 日期邮戳 | `Iowan Old Style / Palatino / Noto Serif SC / Georgia` | 12px / 斜体 |

最小字号 12px；卡圆角 12px、托盘 8px、横带段 6px；细线只保留格间分隔与格头一条。

**图标清单（原型内联 SVG，实现按同名 MDI 映射）**

`mdi:tag-outline`、`mdi:vector-bezier`、`mdi:email-outline`、`mdi:mailbox-outline`、`mdi:flag-outline`、`mdi:refresh`、`mdi:arrow-right`、`mdi:chevron-down`、`mdi:chevron-up`、`mdi:rss`、`mdi:newspaper`、`mdi:earth`、`mdi:code-braces`、`mdi:video-outline`、`mdi:message-text-outline`、`mdi:book-open-outline`、`mdi:forum-outline`、`mdi:source-branch`、`mdi:file-document-outline`。统一圆角线性描边；引擎头像与邮筒图标用 1.75 描边，其余 1.5；状态用 8px 点，不用圈或 emoji。

**与旧原型的差异**

- 184px / 24px 内边距 / 衬线小字 → 200px / 16px 内边距 / 无衬线大字重与等宽数字。
- 1px 细线密布 → 仅格间与格头保留细线，卡 / 托盘 / 凹槽用底色、圆角与轻阴影分层。
- 文字箭头与静止进度条 → SVG 箭头、传送带、扫光、呼吸点、信件与旗子动效。
- 报错源混在瓦片阵 → 抽到格尾「待修」托盘；引擎卡从细条进度改为双 hero 传送带。
- 横带 hover 重复名与数值 → 只给名次 / 中位数倍数 / 低于最高百分比等增量。
- 日报时刻表 → 寄信路线、邮筒、叠纸与退回戳；正常态取消状态胶囊，只保留格头动作与图形自身的事实。

### 现代化原型 · 第三轮（2026-12-09）

> 用户看二修截图后定三处：信件不要呼吸光、位置不越过当前时间；引擎「点点点」改有语义的加工线并区分排队 / 空闲；横带静息对比加深。仅改 `modern.html` 与本节，8 张同名截图覆盖。

- **④ 信件轨道**：删掉信件背后的深色渐变尾迹 / glow，轨道只留干净的淡墨底线与走过的 3px 实墨段。信的水平位置按真实日程比例 `left = 8% + 44 × now/due`（21:00 投递口对应 52%），未到点时信在起点与投递口之间、绝不越过当前时刻节点；14:00 示例落在 37.3%。信件自身加轻心跳 `letter-heartbeat`：1.8s 内 `scale 1 → 1.07 → 1 → 1.04 → 1`（lub-dub 两跳后长静），只动 `transform`，不产生位移；`prefers-reduced-motion` 与顶部「暂停动效」下心跳关闭、信回落 scale 1。
- **② 加工线替代矩形点点点**：计数行（排队 / 今日，等宽 12–14px）下方一条 24px 高、`--color-bg-sunken` 凹槽、999px 圆角，右端 mask 淡出表示出料。料形按引擎区分：打标 = 12×8 圆角标签片（带一个小缺口圆点，墨色 22%）；向量 = 5px 小圆点，每 4 个接一个三点簇。最多 8 个料、双份无缝循环。四态：在跑（可达 + 排队>0）料 `flow-ltr` 1.6s 线性左→右、头像点呼吸；**空闲**（排队 0）槽内无流动料，只一个静止点 +「空闲」，头像点常亮不呼吸；暂停 = 琥珀点、料冻住、「已暂停」；连不上 = 红点、线停、料降到 35% 透明 +「连不上」+ 右上失败徽章。正常态特意做成打标在跑（排队 176 / 今日 29）+ 向量空闲（排队 0 / 今日 34）；卡住态只有打标连不上 + 失败 13，向量保持空闲，不两台一起红。
- **③ 横带加深**：三档改为 `color-mix(in srgb, var(--color-text-primary) X%, var(--color-bg-base))`——normal 12%、attention 20%、hot 30%（原 7/14/22% 静息与纸底太接近），两主题分别取色，保留顶部 1px 高光与 6px 圆角；段名 / 值仍用 primary，最热段 12px、最多三行写全名。hover 卡保持三行（名次 / 倍数或低于最高百分比、标签数与 7 天趋势、描述），底部改为纯文字提示「点击进版块 →」，浮层内零按钮，整段本身是可点 `<button>`。
- 截图：`modern-1440-editorial.png`、`modern-1920-editorial.png`、`modern-1440-dark.png`、`modern-1920-dark.png`、`modern-stuck-editorial.png`、`modern-hover-band-1440.png`、`modern-hover-engine-1440.png`、`modern-collapsed-1440-editorial.png` 全部重截；1440 / 1920 无横向与坞内溢出，agent-browser 无 console error。

### 现代化原型 · 第四轮（2026-12-09）

> 用户看第三轮后定两条：宽屏加工线提前循环 / 跳变；版块 hover 卡的中位数倍数与描述没业务来源，改 top3 泳道 + mini 矩阵真读模型。仅改 `modern.html`、本节与 `screens/`。

- **加工线改无缝跑马灯（与卡宽无关）**：轨道 `.engine__flow` 内放**两份完全相同**的 `.flow__group`，每组固定 16 个料片（打标标签片 / 向量点簇，保证 2560 最宽视口也溢出）；轨道 `display:flex; width:max-content`，组间不留 track gap / padding，只在每组 `padding-inline-end:6px` 让接缝间距等于组内 gap。动画改为整轨 `flow-left: translateX(0) → translateX(-50%)` 1.6s 线性无限、方向向左；`-50%` 恰好等于一份组宽，终点与起点画面一致。DOM 自检：1440 轨宽 120 / 单组 288、1920 轨宽 180 / 单组 288，两组等宽且 `track/2 == group`（seamless），2560 估算轨宽 ~272 仍 < 288。四态不变：在跑才流动 + 头像点呼吸；空闲空槽 + 静止点 +「空闲」不流动；暂停琥珀冻住；连不上红点 + 停 + 料 35% + 失败徽章。向量点簇料形保留（当前示例向量排队 0 = 空闲，不流动）。
- **版块 hover 卡换 RadarBoard 真读模型**：删掉前端造的「中位数 3.2 倍 / 低于最高 26%」与描述句，改消费 `/semantic-boards/overview` 的 `RadarBoard` 字段（原型用同构 fixture，字段名对齐 `front/app/api/normalizers/boardRadar.ts`）：板名 + `tierLabel(attention)` 徽章 + `attention.toFixed(1)`（null → 未知 / 「—」）；副行 `trendOf(last3Clues, prev3Clues)`（`+N%` / `新出现` / `—`，up 用 success、down 用 warning、flat  muted）+ `挂 {tagCount} 个标签`；`clueDays` 14 格 mini 矩阵（按线索数 color-mix 墨色，0 也走最淡档；null 整段改「热度未知」不画零）；`lanes` 按 `threadCount14d` 降序取 top3，每行名次 + 泳道名（省略号）+ 比例条 + 等宽计数，`clueCounts=null` 不画 14 格、比例条只用 `threadCount14d`，`lanes=[]` 显示「暂无泳道数据」；底部 `reportTitle` 两行截断 + 纯文字「点击进版块 →」，**浮层零按钮**，整段横带本身是可点 `<button>`。
- **三档卡样式**（token / color-mix，热点不用错误红，红只留失败与退回戳）：热点 = 卡顶 2px `--color-accent` 线 + `--color-accent-subtle` 徽章；关注 = 卡顶 2px `--color-warning` 线 + `--color-warning-subtle` / `--color-warning-text` 徽章；常温 = 无顶线、`--ink-10` 中性徽章、12% 墨量安静态；attention=null 走「热度未知」中性样式。阈值照 `boardRadarHelpers.ts`：≥14.5 热点、≥2.3 关注、其余常温、null 不进档。为在 fixture 里演示到「常温」档，最低版块示例关注度由占位 4 调为 1.9（标签改「其他版块」），其余 7 个标签与 15.5…5 数值不变；全部仍是示例占位，实机以 overview 真数据为准。
- **不回归**：④ 信位置仍 `8+44×now/due` 且不越投递口、轻心跳、无黑色 glow、邮筒 / 末班不重叠；① 待修托盘 + 红点 + 扫光；② 失败徽章不压标题；横带基态 `opacity:1`、入场 `seg-in backwards`，未改回 opacity:0 静息空帧；最小字 12px；editorial / dark 两主题成立。
- 截图（`ui-prototype/screens/`）：重拍 `modern-1440-editorial.png`、`modern-1920-editorial.png`、`modern-1440-dark.png`、`modern-1920-dark.png`、`modern-stuck-editorial.png`、`modern-hover-engine-1440.png`、`modern-collapsed-1440-editorial.png`；版块三档 `modern-hover-band-1440.png`（热点）、`modern-hover-band-warm-1440.png`（关注）、`modern-hover-band-normal-1440.png`（常温）。非 hover 图均鼠标移到地图空区静息 900ms 后拍摄；agent-browser 会话 `dock-proto-modern4` 已 close，临时目录已清。

### 现代化原型 · 第五轮（2026-12-09，FB-10 排行条）

> 用户拍板：③ 静息概览从 marimekko 横带改成**紧凑排行条**（横带要宽度编码热度、名字总被截断或竖排）；hover 的 top3 泳道卡与三档样式沿用第四轮，只把触发从横带段换成排行行。仅改 `modern.html`、本节与 `screens/`。

- **排行条结构**：`.rank-list` 高 127px（格内 16px 内边距 + 40px 格头之后剩余），6 行 × 19px + `space-between` 自动均分间距，**1440 / 1920 均无格内滚动**（`scrollHeight === clientHeight`）。每行 `.rank-row` 三列 grid：名字固定列 104px（宽容器 ≥380px 时 128px，13px、`text-overflow:ellipsis` 横排、不折行不竖排）→ 弹性条轨（`--color-bg-sunken` 底、6px 高 999px 圆角、填充 = `attention / maxAttention`，最小 4% 保证可见，墨色按档位 热点 30% / 关注 20% / 常温 12% 用 `color-mix` 进 `--color-bg-base`）→ 右端等宽值 + 环比箭头。
- **top5 + 其他 N 板**：按 `attention` 降序取前 5（fixture：15.5 / 11.5 / 10.5 / 8.0 / 7.0），尾部并入一行「其他 3 板」（可点展开：`aria-expanded` + `rank-list--open`，展开后行在第 6 行以下、列表内部滚动，不撑高坞）。
- **null 口径**：`attention === null` 的版块不进排名、不画填充，汇总成一行中性「N 个版块热度未知 / —」；`clueDays` 为 null → mini 矩阵改「热度未知」，`lanes=[]` → 「暂无泳道数据」。已用临时副本挂一个 `attention:null, clueDays:null, lanes:[]` 的版块验证：不参与排名、行内无 fill、显示「—」，7 行时列表内部滚动（可接受降级），正式 fixture 不加该行以免截图出现滚动条。
- **入场**：`.rank-row__fill` 基态 `transform: scaleX(1)` + `opacity:1`，用 `rank-grow 460ms backwards` + 45ms 错落（总时长 ≤ 690ms 但播完回基态，不存在 opacity:0 空帧）；暂停 / 减动下动画取消、直接停在 `scaleX(1)`。自检静息 6 行 `opacity` 均为 `1`、fill 计算值为 `matrix(1,0,0,1,0,0)`。
- **环比不用红绿**：`trendOf(last3Clues, prev3Clues)` 的 `up` 用 `--color-accent`（箭头旋转 −45°）、`down/flat` 用 `--color-text-muted`；红仍只留给失败 / 退回戳。第四轮 hover 卡里的 `.board-trend` 也同步改成 accent / muted，不再用 success / warning 语义色。
- **hover 行**：整行可点（`<button>`，hover 行底 `--ink-7` 圆角托盘 + `:active scale(.99)`）；悬停 120ms 后弹第四轮那张 top3 泳道卡（仍 296px、`--color-bg-elevated` + `--shadow-medium` + 12px 圆角、档位徽章 + attention + 环比 + `挂 N 个标签` + `clueDays` 14 格 mini 矩阵 + `lanes` 按 `threadCount14d` top3 + `reportTitle` + 「点击进版块 →」，**浮层内 `button` 数 = 0**）。三档卡样式不变：热点 accent 顶线 + 淡徽章 / 关注琥珀 / 常温中性。
- **不回归**：① 待修托盘 + 红点 + 扫光、② 双 hero 加工线无缝跑马灯与四态、④ 寄信轨道（不越当前时刻、轻心跳、无 glow、邮筒与末班不重叠）、格头 01–04 + 动作槽、坞高 200 / 折叠 52、editorial + dark 两主题均重拍验证。
- 截图（`ui-prototype/screens/`）：重拍 `modern-1440-editorial.png`、`modern-1920-editorial.png`、`modern-1440-dark.png`、`modern-stuck-editorial.png`、`modern-hover-engine-1440.png`、`modern-collapsed-1440-editorial.png`；三档排行行 hover `modern-hover-band-1440.png`（热点行）、`modern-hover-band-warm-1440.png`（关注行）、`modern-hover-band-normal-1440.png`（常温行：展开「其他 3 板」后悬停 1.9 的版块）。非 hover 图鼠标移到左侧空白静息 900ms 后拍摄；会话 `dock-proto-modern5` 已 close，临时目录已清。

### 用户批准（2026-12-09）

第五轮（排行条 + 三档版块卡 + 加工线无缝 + 信心跳）在对话内获用户批准「这版通过了」；`ui-approval: approved` 沿用，**实现以 `modern.html` 第五轮为结构与工艺基准，实机主题 token 为尺**（原型只定「什么东西在哪、动了会怎样」，不抄像素）。

## Acceptance

实现后以 `ui-verification/report.md` 建账（`### A-N 场景【pass|fail|未覆盖】+ 依据行`）：

- agent-browser 主链路：A1 静息态四格零说明句、零大字数字，数字只在图形容器内等宽标注（Q1）；**A8 信息自足：不 hover 每格能回答——① 多少源 / 几个报错、② 排队 / 今日 / 失败、③ 最热版块与值、④ 上期几板 / 今天出没出，答不出即 fail**；A2 第一个卡住阶段的动作墨色实底小片、其余为图标 + 文字文字链；四枚动作都在格头右端；正常态格头无状态词；A3 hover 瓦片 / 待修托盘 / 排行条行 / 节点出浮层且浮层内 `button` 数 = 0；A4 失败徽章「失败 N ⟳」点击触发 `POST .../retry` 后快照重读；A5 折叠 → 52px 条零数字，展开复原，高度无过渡；A6 读取失败 → 左端控制列出现重试；A7 「下一步」区不存在；**A9 静息可见：鼠标移到坞外等 900ms，瓦片 / 排行条各行 / 信件计算 `opacity` = 1**；**A10 加工线：在跑卡流动且 1440 / 1920（有条件 2560）无空槽无跳变，空闲卡空槽静止无动画，不可达卡停且另一台不受影响**；**A11 版块卡真字段：hover 行卡内容逐项对 `overview.boards[]`（档位 / 关注度 / 环比 / 标签数 / 14 日矩阵 / top3 泳道 / 日报标题），无前端派生数；行点击跳 `/tags/{boardId}`**；**A12 信不越过当前时刻、无发光、有心跳；最小字号 ≥12px、衬线只在邮戳**。
- 视觉：1440×900 与 1920×1080 两档截图（editorial + dark），与批准原型（`modern.html` 第五轮）**按结构与交互逐格对照**，视觉工艺以实机主题为尺（原型是下限不是上限）；差异逐条写明；信息架构 / 主流程 / 布局模式有变则重置 `ui-approval`。
- 组件测试：`HomeForegroundDock.test.ts` 覆盖 Q1–Q5 + 排行条排序 / null 不排名 / 加工线四态 / 信位置 / 待修托盘抽离 / 徽章「失败 N」；`deriveHomeMap.test.ts` 覆盖 Q6。
