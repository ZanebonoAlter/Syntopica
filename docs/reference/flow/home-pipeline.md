# 首页脉络地图（Home Pipeline）

<!-- doc-impact-applies: front/app/features/home/, backend-go/internal/reader/handler/ | section=业务约束与不变量 -->
> 打开首页先看采集、分析到成稿的十个站；需要读文章或日报时，从地图进阅读层，不换首页地址。
> 原始文章的栏目、列表与正文见 [reading.md](reading.md)；日报内容与生成规则见 [daily-report.md](daily-report.md)。

## 需求说明

桌面 `/` 默认显示临海管线城，画面上同时常驻四件：顶栏**身份**、顶栏**今日态势**（三态常驻）、底部**前景坞**、十个**站名徽章**。数字只允许出现在三处——顶栏时钟、顶栏「N 站需要关注」的 N、前景坞各阶段的主数字；徽章不挂业务数字，通知角标是纯红点。新手指引要手动点开，共 14 步，不用 `driver.js`；Esc、跳过或结束后回到指引按钮。

**顶栏三态**互斥只显示一个：全局问题（首个命中 + 一个动作）＞「N 站需要关注」＞ 全线正常。点「N 站需要关注」= 相机聚焦下一个告警站并打开它的完整卡，再点循环下一个；⑨ 没有完整卡（点站体开功能弹窗，而弹窗挂载即拉待定推荐），聚焦到 ⑨ 只做相机定位、不自动开弹窗。接口失败显示「读取失败」+「重试」，不显示「全线正常」。控制条是 980px 悬浮胶囊、单行、圆角 16px、`--shadow-strong`、`--color-bg-elevated`，不放主题切换；新增「叙事工坊」图标入口跳 `/tags`。

**前景坞** = 四阶段串行条（① 文章 → ② 打标 → ③ 版块 → ④ 日报，段间细线 + 箭头）+ 一个「下一步」区；今日雷达并进 ③ 版块阶段当主数字。四阶段等宽 grid（每段 min 240px），「下一步」区固定 280px；默认展开 208px、可折叠成 52px 串行摘要条，折叠偏好存 `localStorage` 键 `syntopica-home-dock`；视口 <1240px 时坞内单行横向滚动（不挤窄阶段、不撑宽页面）。**阶段告警级 = 该阶段所属站的最严重级**（停摆 ＞ 关注 ＞ 正常）；**第一个异常阶段**高亮（浅告警底 + 左侧 2px 竖线 + 阶段名用告警色）并拿整条坞**唯一**的主动作，其它异常阶段只有轻量标记（竖线 + 告警色阶段名，不铺底、不拿主动作）。主动作分两类：**就地型**——相机近景到阶段首站并打开该站完整卡（① 文章 → ① 订阅源、② 打标 → ③ 打标车间）；**跳转型**——直接走、不动相机（③ 版块 → `/tags`、④ 日报 → 首页内日报阅读层）。空库时高亮 ① 文章、主动作「去添加订阅源」；四阶段都正常时主动作「读日报」；读取失败时「下一步」区显示「读取失败」+「重试」，不显示「全线就绪」。顶栏的 N 与坞里高亮的异常阶段同源（都来自 `stationAlerts()`），数字必须对得上。阶段归属：① 文章 = ① 订阅源 · ② 抓取码头，② 打标 = ③ 打标车间 · ④ 向量炉，③ 版块 = ⑤ 标签库 · ⑦ 叙事工坊，④ 日报 = ⑧ 日报 · ⑩ 读日报。

**站名徽章**内容 = 编号 + **主名（页面名）**；原站名降为**副标**，只在站点卡 / 弹窗标题里出现。主名 / 副标对照：① 订阅源 · 信源港、② 抓取码头 · 抓取码头、③ 打标车间 · 打标车间、④ 向量炉 · 向量炉、⑤ 标签库 · 标签库、⑥ 文章搜索 · 站内搜索、⑦ 叙事工坊 · 版块区、⑧ 日报 · 日报社、⑨ 发现订阅源 · 订阅咨询处、⑩ 读日报 · 读者阅览室。告警**两级**——关注（琥珀）／停摆（错误红），样式为浅底 + 左侧 2px 竖线 + 告警色文字，**不加任何符号**。徽章到建筑有**引线**（指向真实锚点）；远景缩为编号点（LOD）；非默认机位不钉画面边缘、不飘天；屋顶锚点不可用（出视锥或落进顶栏 / 前景坞禁区）时改用**站体备用锚点**，两者都不可用才隐藏。顶栏胶囊与前景坞是徽章本体禁区，引线仍可指向禁区里的锚点。

**站点层**：③④ 停机按 `analysis_paused || !ai_healthy` 判——引擎不可达优先给引擎告警，引擎可达但已暂停给「分析已暂停 · 打标不接活」/「分析已暂停 · 向量不接活」。⑧ 新增条件「今天未出报（21:00 生成）」→ 关注级，动作「读最近一期」。③④「看队列」不跳页，开**首页内右侧 drawer（420px）**内嵌既有 `TagQueuePanel` / `EmbeddingQueuePanel`（首页内传 `autoRefresh=false`，只保留打开时首拉、手动刷新与「重试失败任务」），URL 不变、地图仍可见、Esc 关闭后焦点回归；②「看队列」仍去 `/settings?section=runtime-status&tab=schedulers`。① 空库时主操作「去添加订阅源」。健康态的站也有次操作（②「看订阅源」、⑤「进叙事工坊」），不存在「点开无事可做」的站。⑨ 弹窗的每条待定推荐有「采纳」（立即执行，成功后该行变「已订阅」+「去订阅源管理」，失败保留原行 + 原因 +「重试」）与「忽略」（`AppConfirmDialog` 二次确认，文案写清「忽略后这条推荐不再出现」，确认后移除该行）。

**相机**：`focusStation(id)` 近景聚焦（半径约 44、保留当前 yaw / phi、遮挡时先按半径 ×1.25 退让最多 6 次再抬仰角、减少动态效果下瞬时切换），画布上另有「回全景」控件回默认机位。遮挡检测复用建站时的真实包围盒（含 ④ 烟囱），⑩ 避开 ④ 已回归。

**车流吞吐映射**：`movers` 暴露 `setDensity(segment, v)` / `setSpeed(segment, v)`；打标 / 向量两段按队列 `pending / 300` 映射（密度 0.4→1、速度 1→0.5），港侧按近 24h 入库量 `0–500` 映射（密度 0.5→1）；只在 poll 对账戳变化时更新一次，不新增每帧重算；缺失段保留上一份参数（不归零）。车船数量仍是**风格化示意**，不得宣称实时。

画布只画场景，文字、徽章与可操作入口都在 DOM。相机可以自由旋转、缩放和平移；场景时刻默认跟本机真实时间走，顶栏可手动开「演示加速」（96 秒一昼夜），拖时间轴即定格、点「现在」回实时。减少动态效果的设置只影响动画，不影响状态和按钮。WebGL 或场景加载失败时，徽章及其入口仍可用；切走浏览器标签页再切回会继续渲染，用户主动暂停的除外。3D 场景随昼夜变色、不跟产品主题；徽章、卡片、顶栏与指引用产品主题；打开阅读层后，阅读层和顶栏跟产品主题。窄于 768px 不加载地图，直接进入单栏阅读，文件夹从抽屉打开。

**返回导航**：`/tags`、`/tags/:boardId/:date`、`/discovery`、`/search` 的返回键不再固定回 `/`——有来源回上一处，无来源回各自默认家（`/tags` → `/tags`、日报 → `/tags/:boardId`、发现 → `/discovery`、搜索 → `/search`），判据用 `router.options.history.state.back`。三栏阅读层左栏**保留**叙事工坊 / 发现订阅源 / 文章搜索三项跳转，不因阅读层内嵌在首页而隐藏。

## 链路设计

```mermaid
flowchart LR
  Init[启动闸已有订阅源与分类] --> Snapshot[首页数据快照]
  Poll[既有轮询：队列、调度、AI 健康、通知] --> Snapshot
  Reads[首屏只读接口与按需读取] --> Snapshot
  Snapshot --> Rules[派生站点诊断、全局态势、头条]
  Rules --> Map[地图 DOM：徽章、顶栏、卡片]
  Map --> Actions[用户点入口：阅读层、功能弹窗或跳转]
```

快照不随页面加载冻结：九个轻量端点（`/semantic-boards/overview`、`/semantic-boards`、`/daily-reports/today`、`/articles/stats`、`/feeds/ingest-stats`、`/feeds/board-hit-stats`、`/content-completion/overview`、`/discovery/catalog/status`、`/annotations?page_size=1`）随**既有 `/api/poll` 节拍**重拉——同周期每端点至多一次、同端点不并发、失败保留上一份并标过期；`dataAsOf` 取 `poll.server_time`。贵端点（日报缺口、待定推荐、`thread-relations`、`section-timeline`、`sections/:id/lifecycle`、`lane-dynamics`、`auxiliary-labels/clusters`）仍只在开对应卡片 / 弹窗 / drawer 时懒加载，不进轮询。所以 21:00 出报后停留的首页会自己跟上「今天已出报」。

阶段聚合 → 下一步：

```mermaid
flowchart LR
  Tick[既有 /api/poll 节拍] --> Refresh[轻量快照重拉]
  Refresh --> StageAgg[stageAlerts：阶段级 = 所属站最严重级]
  StageAgg --> First[第一个异常阶段高亮 + 唯一主动作]
  First --> InPlace[就地型：相机聚焦阶段首站 + 开站卡]
  First --> Jump[跳转型：/tags 或日报阅读层]
```

主环为 ① → ② → ③ → ④ → ⑤ → ⑦ → ⑧ → ⑩ → ⑨ → ①；⑤ → ⑥ 是检索支线。地图不参与真实处理链调度。下表按**主名（页面名）**索引，原站名作副标、只在站点卡 / 弹窗标题出现（两者对照见「需求说明」）：

| 站 | 看什么、能去哪 |
| --- | --- |
| ① 信源港 | 信源健康、报错原因、入板块率低的源与最近文章。点站先开卡，「阅读全部文章」和「最近文章」进原始文章阅读层；也能从顶栏「文章」直达。 |
| ② 抓取码头 | 近 24 小时各源入库篇数、正文补全状态；待补全数只针对开启自动总结的源。 |
| ③ 打标车间 | 引擎状态、打标队列和完成或失败数，单位是篇。问题从「看队列」（首页内 drawer，不跳页）或「去配 AI」处理。 |
| ④ 向量炉 | 向量队列、最老待处理任务等，单位是标签。问题从「看队列」（首页内 drawer，不跳页）或「去配 AI」处理。 |
| ⑤ 标签库 | 近 7 天入板块率、各源分布、辅助标签与复合标签数量、版块挂载分布；挂载数按关系计，可重复。 |
| ⑥ 文章搜索 | 直接开居中弹窗；语义检索不可用时，横幅提示还能搜关键词，并提供「去配 AI」。 |
| ⑦ 叙事工坊 | 只列活跃版块，展示挂载数、关注档位、日报日期与滞后标记，不展示头条。每行可进叙事工坊。 |
| ⑧ 日报社 | 小卡看最近一期覆盖与今日是否出报；完整卡看最多三条头条和近七天缺口。每条头条打开对应版块、对应日期的日报；补填沿用叙事工坊入口。 |
| ⑨ 发现订阅源 | 直接开居中弹窗，展示待定推荐前 3 条与候选目录规模。每条推荐可「采纳」或「忽略」（后者需二次确认）；目录总数不代表探活结果；发现引擎不可用时给出原因和配置入口。 |
| ⑩ 读者阅览室 | 看最近一期覆盖和页边注；点击直接打开最近一期日报。沿用现有日报阅读界面，不是原始文章流，也不另做简版阅读台。 |

两种桌面阅读层都留在 `/`，保留地图顶栏，各栏独立滚动。原始文章层复用阅读壳的内嵌模式：全部／收藏可与文件夹或订阅源叠加；进文件夹只看它的源，能退回上一级。文章行菜单与正文状态菜单的「重新打标」都由用户主动发起。`/?article=<id>` 仍可打开指定文章；没有 `/articles` 页面。

## 业务约束与不变量

1. **首页不得自动触发抓取、打标、向量化或成稿，只能通过已有入口承接用户主动动作**：浏览地图、开卡和打开阅读层不会代用户发任务；「重新打标」「暂停／恢复分析」沿用现有动作，「生成日报」「补填」只带用户去叙事工坊。⑨ 弹窗的「采纳」/「忽略」与 ③④ 队列 drawer 的「重试失败任务」也属**用户主动写操作**——打开弹窗 / drawer、hover、聚焦、相机聚焦都 MUST NOT 触发，显式点击后只发这一次请求，不产生自动重试。**前端按源定时刷源（`useGlobalAutoRefresh`）也已退役**（2026-12-05 用户拍板，见 `reading.md`「刷新订阅源」段）——刷源只由后端 `auto_refresh` 调度器承担，内嵌阅读层不启动前端定时器，列表要拿最新文章靠中栏刷新图标；这是有意拆除而非遗漏，不要「修」回去。
2. **站点问题的因果句与明细只标在对应站点；顶栏只显示首个命中的全局问题，MAY 显示聚合数量「N 站需要关注」与聚焦入口，MUST NOT 点名具体站、MUST NOT 重复站点卡上的因果句**：站点可同时告警，AI 不可达不进顶栏；顶栏依次看空库、手动暂停、还没版块、还没成过稿；没有命中时才显示关注站数或全线正常。今天未出报由 ⑧ 日报及前景坞日报阶段承载，顶栏只把 ⑧ 计入关注站数。日报两个判据任一读取失败且没有旧值时，顶栏不报正常，重试统一放在前景坞「下一步」。手动暂停同时是顶栏层全局问题，顶栏只显示全局句、不点名；站点只标停摆徽章——两层分别是「全局事实」与「哪几站受影响」，不是同一句因果说两遍。
3. **打标与向量节点停机按 `analysis_paused || !ai_healthy` 判，不能拿诊断归属代替停机判定**：没有手动暂停，不等于引擎能接活。「去配 AI」按能力查路由：没有路由去能力路由；已有路由但不可达去 AI 供应商。首页不改配置。
4. **卡片拿不到的数不列、不填 0、不写占位横线，卡面不得展示字段名、接口名或判据公式**：接口失败时旧值可保留并标过期，没有旧值则省略。首屏 11 个端点全部成功才显示本轮「数据截至」。悬停卡只预览，没有按钮；动作放在完整卡或功能弹窗。
5. **向量队列段缺失不得解释为队列已清空，打标篇数与向量标签数不得相加**：不补 Firecrawl 四态、标签总数、待定推荐总数、探活聚合、上次目录同步时间、worker 池、日报进度或阅读行为时间窗。
6. **入库流量端点用 `articles.created_at`，由 Go 算时间窗且不过滤归档；该例外不能套到存量统计**：旧文刚入库便归档也算进流量；文章总数、未读数与订阅源存量沿用原有过滤。
7. **源归板率缓存不能改变按文章去重、含归档、只允许 7／30／90 天窗口三条口径**：查询仍由 `sourcestats` 唯一实现。按窗口缓存 10 分钟，并发未命中合并，失败不缓存。信源港和标签库共用同一份首页数据。
8. **首页只复用既有 `/api/poll` 轮询，不得新开定时拉取或在首屏拉昂贵详情**：沿用 60 秒最多 4 次的轮询预算；日报缺口、最近文章、待定推荐等到相应卡片或弹窗打开再拉。首页复用启动闸获取的源数据，不用阅读层按分类筛出来的源列表算全站规模。前端 ID 和字段命名只在 API 层或 `useApiStore` 归一。首页内嵌的队列面板 MUST 传 `autoRefresh=false`，关掉面板自带的 30s / 5s 定时器与 WS 触发刷新，只保留打开时首拉、手动刷新和「重试失败任务」（设置页内的默认行为不变）。轻量快照只随既有 poll 节拍重拉（同周期每端点至多一次、同端点不并发、失败保留上一份并标过期），卡底「数据截至」取 `poll.server_time`；贵端点仍按需懒加载。
9. **日报卡的最近一期与今天有无出报要分别判断，不得把出报失败或当日无料猜成具体状态**：最近一期取各版块日报日期最大值；今天有无用当天日报接口。头条取概览现有顺序的前三行，跳过无可用关注度或标题的行；每条保存自己的版块和日报日期。

## 代码入口

- 页面与舞台：`front/app/pages/index.vue`、`front/app/features/home/components/HomeMap.vue`、`front/app/features/home/scene/`（仅地图模式动态加载 three.js；`scene/routes.ts` 是车流与路面箭头共用折线的唯一真源；`scene/clock.ts` 的 live / demo / frozen 三模式决定场景时刻）。
- 数据归一和诊断：`front/app/api/homeMap.ts`、`front/app/features/home/composables/useHomeMapData.ts`、`front/app/features/home/composables/deriveHomeMap.ts`（阶段与「下一步」的纯函数在 `stageAlerts()` / `nextStep()`，顶栏聚合数量与坞同源靠 `stationAlerts()` / `alertedStationCount()`）。
- 前景坞与「下一步」：`front/app/features/home/components/HomeForegroundDock.vue`（四阶段串行条 + 折叠持久化）、同目录 `HomeDockArticles.vue` / `HomeDockTagging.vue` / `HomeDockBoards.vue` / `HomeDockReport.vue`、`HomeDockNextStep.vue`（整条坞唯一的主动作）。
- 卡片、弹窗、指引和原始文章阅读：`front/app/features/home/components/` 中的 `HomeStationPanel.vue`、`HomeFunctionDialog.vue`、`HomeTour.vue`、`HomeReadingLayer.vue`；底层阅读壳为 `front/app/features/shell/components/FeedLayoutShell.vue`。
- 日报阅读层：`front/app/features/home/components/HomeDailyReportLayer.vue`，复用 `front/app/features/tags/components/daily-report/DailyReportDeskShell.vue` 与 `front/app/features/tags/components/DailyReportReader.vue`。
- 车流吞吐与相机：`front/app/features/home/scene/movers.ts`（`setDensity()` / `setSpeed()`，只在 poll 对账戳变化时调用）、`front/app/features/home/scene/cameraRig.ts` 的 `focusStation()`（近景聚焦 + 遮挡退让）。
- 返回导航：`front/app/composables/useBackNavigation.ts`（有来源回上一处，无来源回各自默认家）。
- 只读端点：`backend-go/internal/reader/routes.go`、`backend-go/internal/reader/handler/feed_ingest_stats_handler.go`（入库计数）、`backend-go/internal/reader/handler/feed_board_stats_handler.go`（归板率缓存）。入库索引迁移见 [内容表](../database/tables/content.md)的 `articles` 一节。

- 轮询口径：首页只复用 `front/app/composables/usePollBundle.ts`，不新开定时器；轻量快照在每次 poll 对账时重拉一轮（`useHomeMapData` 自身做同周期节流），`dataAsOf` 取响应里的 `server_time`（`usePollBundle` 已写入 `poll:server-time`）；其中 embedding 段 `ready` 以**最近一次响应为准**（某次缺该段即回 false，④ 卡队列行如实消失，对齐红线 5「段缺失不得解释为队列已清空」）。

## 变更溯源

| 日期 | 归档位置 | 说明 |
| --- | --- | --- |
| 2026-12-05 | `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/` | 首页 `/` 由三栏文章流改为十站脉络地图（本 flow 首版）：三维海岸城市 + 10 站徽章、hover 预览 / 点位完整卡、⑥⑨ 居中弹窗、① 三栏与 ⑩ 日报两个内嵌阅读层、14 步新手指引；新增 `GET /api/feeds/ingest-stats` 与 `articles.created_at` 索引迁移 `20261205_0001`；前端按源定时刷源退役 |
| 2026-12-06 | `openspec/changes/archive/2026-12-06-fix-home-scene-render-clock-theme/` | 首版遗留四件修正：地面分层改坡带共用采样线 + polygonOffset、道具按面抬升；箭头折线与车流共用 `scene/routes.ts` 并修正朝向；渲染循环拆分主动 / 被动停并补 WebGL 上下文恢复；场景时刻改跟真实时间（live/demo/frozen，演示加速手动开启）；首页 DOM 层接产品主题而 3D 场景仍只随昼夜；相机 near 1→5 |

| 2026-12-06 | `openspec/changes/archive/2026-12-06-rework-home-map-content-first/` | 首页由「管线运维驾驶舱」改为「地图保留、内容前置」：前景坞四阶段串行条（文章→打标→版块→日报，今日雷达并入③）+ 整条坞唯一的「下一步」主动作（就地型 / 跳转型）；顶栏三态互斥（全局问题 ＞ N 站需要关注 ＞ 全线正常），N = 告警站数、与坞内异常阶段同源（⑥ ⑨ 不在四阶段链上，故 N 可大于阶段数）；9 个轻量端点随既有 `/api/poll` 成功节拍重拉（不新开定时器，贵端点仍懒加载）；⑨ 采纳 / 忽略（忽略二次确认）、聚焦到 ⑨ 只移相机不开弹窗；③④ 首页内 420px 队列 drawer（`autoRefresh=false`）；入库 / 打标 / 向量车流吞吐映射；两级告警徽章（关注 / 停摆）与引线归属；近 / 中 / 远三尺度美术与昼夜分层；默认机位 `r=160 / phi=0.47 / yaw=0.35` 使中景主体带由 27% 提到 37%；新增 `localStorage` 键 `syntopica-home-dock`；无后端端点 / 数据迁移 / 配置变更 |
