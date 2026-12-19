# 首页脉络地图（Home Pipeline）

<!-- doc-impact-applies: front/app/features/home/, backend-go/internal/reader/handler/ | section=业务约束与不变量 -->
> 打开首页先看采集、分析到成稿的十个站；需要读文章或日报时，从地图进阅读层，不换首页地址。
> 原始文章的栏目、列表与正文见 [reading.md](reading.md)；日报内容与生成规则见 [daily-report.md](daily-report.md)。

## 需求说明

桌面 `/` 默认显示临海管线城，画面上同时常驻四件：顶栏**身份**、顶栏**今日态势**（四态常驻）、底部**前景坞**、十个**站名徽章**。数字只允许出现在三处——顶栏时钟、顶栏「N 处卡住」/「M 处留意」的 N 与 M、前景坞**长在图上的数字**（图形容器内的标注：引擎卡进度条两端的「今日 N ｜ 排队 N」、横带段内的关注度值、轨道的时刻与锚点事实，≤12px 次级墨）；不另起说明行、不出大字数字，其余明细进 hover 浮层；徽章不挂业务数字，通知角标是纯红点。新手指引要手动点开，共 14 步，不用 `driver.js`；Esc、跳过或结束后回到指引按钮。

**顶栏五态**互斥只显示一个：全局问题（首个命中 + 一个动作）＞「N 处卡住」＞「读取失败」＞「M 处留意」＞ 全线正常。**N 只数卡住**——卡住的阶段数加链外停摆的 ⑥ 文章搜索、⑨ 发现订阅源两站；点它 = 相机聚焦下一个卡住站并打开它的完整卡，再点循环下一个。**M 只数关注**，没有卡住、只有关注时才出现，琥珀色、没有动作；两者都为 0 才写「全线正常」。⑨ 没有完整卡（点站体开功能弹窗，而弹窗挂载即拉待定推荐），聚焦到 ⑨ 只做相机定位、不自动开弹窗。接口失败显示「读取失败」+「重试」，不显示「全线正常」。控制条是 980px 悬浮胶囊、单行、圆角 16px、`--shadow-strong`、`--color-bg-elevated`，不放主题切换；新增「叙事工坊」图标入口跳 `/tags`。

**前景坞**（2026-12-09 `rework-home-dock-visual-first`：图形为主，晚间按用户反馈落成「现代杂志 + 活的仪表」；2026-12-17 `rework-home-dock-handle-and-source-jump` 删左端控制列、折叠按钮改为骑在坞上沿正中的把手）= 四阶段串行条铺满整条坞 + 坞上沿正中的把手（折叠按钮；读取失败时旁边多一枚重试，仍是全坞唯一全局重试）（① 文章 → ② 打标 → ③ 版块 → ④ 日报，段间细线）；「下一步」区已删，今日雷达并进 ③ 版块阶段当主视觉。轨道 `4 × minmax(0,1fr)`（每格 min 240px，坞最小宽 960px；把手 `position:absolute` 不占栅格）；默认展开 200px、可折叠成 52px 摘要条（四阶段名按态着色 + 唯一主动作，零数字），折叠偏好存 `localStorage` 键 `syntopica-home-dock`；视口 <1240px 时坞内单行横向滚动（不挤窄阶段、不撑宽页面）。**视觉语言**：无衬线为主、数字一律等宽、最小 12px、衬线只在 ④ 日期邮戳；状态用点不用圈（在跑呼吸墨点 / 空闲静止 / 暂停琥珀 / 卡住红）、报错源用红点角标不用细环；颜色 / 阴影 / 圆角 / 时长只用主题 token 或基于 token 的 `color-mix`；动效只动 transform / opacity / box-shadow（允许 keyframes，入场用 `backwards` 填充且基态可见），`prefers-reduced-motion` 下停在终态。每格两件：**格头**（等宽序号 01–04 + 阶段名 16px / 650 + 向右淡出的细线牵到右端的刊头槽，槽内每格一枚动作 = `mdi:arrow-right` 图标 + 文字：正常态只写动作，不写「在流」之类状态词；关注 / 卡住 / 日程态写「状态词 · 动作」，状态词用告警色；主动作是整条坞唯一的墨色实底小片骑在线端；窄格细线收成短箭头、状态词让位，动作不丢）+ **一个主视觉**（横贯格宽、数字长在图上：① **图标筏 + 待修托盘**——favicon 28px 坐 32px 托盘两行（无报错源时三行；**正常源瓦片可点**：`AppButton`、进 tab 序列、可访问名 = 源名，点开三栏阅读层并按 `feedId` 过滤——与 ① 站体 / ① 卡「阅读全部文章」/ 顶栏「文章」打开同一层；容器 `role="group"` 给汇总 `aria-label`），`refreshStatus = error` 的源从筏里抽出来收进格尾「待修」托盘（降饱和 + 红点角标 + 「待修 N」），刷新中托盘扫光，放不下并「+N」，**悬停单个报错图标只弹该源一条明细**（源名 / 状态 / 最近一跑 / 报错 / 近 24h 入库），汇总「N 个源待修 · 悬停图标看单个报错」挂在右端「待修 N」标签上（不把全部报错铺进一只浮层，托盘容器也不做浮层宿主以免嵌套双弹）；② **两张 hero 引擎卡**——40px 头像 + 状态点、卡名、等宽模型短名、**加工线**（打标引擎流标签片、向量引擎流点簇，只在在跑时流动；排队 0 = 空槽静止「空闲」；暂停冻住；连不上停 + 料降透明——只停真正不可达的那台）、「排队 N / 今日 N」两端标数、3px 进度线；失败重试片「失败 N ⟳」在格头右端（卡片右上角，与头像、身份块同一行中线；渲染了药丸的 <173px 窄卡隐藏装饰性头像、药丸只留「N ⟳」，卡名始终完整），打标队列点 `POST /api/tag-queue/retry`、向量队列点 `POST /api/embedding/queue/retry`，再对账重读、成功后按接口响应顶层 `message` 提示「已重试 N 个失败任务」（失败数不变时也能确认动作执行过），没配就整卡换成虚线空槽；加工线、流料片、状态词与两端标数等装饰层一律 `pointer-events: none`（装饰不吃指针，hover 浮层由引擎体自身承接）；③ **紧凑排行条**——关注度已知的活跃版块按关注度降序前 5 行 + 「其他 N 板」+ 有未知时「N 个版块热度未知」，每行 = 名字固定列 / 条长 ∝ 关注度 ÷ 最高值 / 等宽值 / 环比箭头，墨色三档（常温 / 关注 / 热点），关注度为 null 不排名不填 0；行整行可点进版块（`/tags/{boardId}`），hover 出**版块卡**（档位徽章 + 关注度 + 环比 + 挂 N 个标签 + 近 14 日线索矩阵 + 热度最高泳道 top3 + 最新日报标题，全部取既有 `GET /semantic-boards/overview` 的字段，拿不到显示「— / 热度未知 / 暂无泳道数据」）；④ **寄信轨道**——**实墨段从轨道最左端起步（不再内缩 8%）、右端止于信件 / 投递口**，信停在当前时刻的真实位置（`8 + 44 × now ÷ due`，不越过当前节点）+ 轻心跳，投递口 / 末班两节点只标时刻，右端邮筒，起点「上期 日期 · N 板」叠纸，信下「今天 状态 · 还剩 N 篇 等」，日期邮戳；跑失败 / 该出没出时信盖「退回」戳；AI 未配整条 40% 不透明）。静息态零说明句、零大字数字（数字只在图形容器 `role="img"` 内的等宽标注里：排队 / 今日 / 待修 N / 关注度值与环比 / 上期 N 板）；hover 瓦片 / 待修托盘内的单个报错图标 / 排行条行 / 节点 / 卡体 / 动作出只读浮层看完整明细（源名、未读、排队数、失败数、版块卡、N / M 板有报……），浮层里没有按钮；异常态主视觉下方至多一行状态结论（「N 个源报错 →」「还剩 N 篇」）。**阶段告警级 = 该阶段所属站告警的最严重级**（卡住 ＞ 关注 ＞ 无告警；只有通断与快慢进告警，瑕疵与日程不进）：**第一个卡住阶段**高亮（浅告警底 + 左侧 2px 竖线 + 阶段名用告警色）并拿整条坞**唯一**的主动作；关注阶段只有轻量标记（琥珀浅底 + 竖线 + 琥珀色阶段名，不拿主动作）；判据缺失（poll 未对账、端点失败且无旧值）时该格格头写「读取失败」、动作禁用、重试在把手上，不铺底、不计数。动作按阶段态与原因选（四枚常态都在，是引导不是纠错定位）：① 自动刷新没在跑 →「看调度器」、全部源报错 →「看订阅源」、其余「读文章」；② 引擎没配 →「去配 AI」、其余「看队列」（首页内 420px 抽屉，哪台引擎出事开哪个）；③「进叙事工坊」；④ 日报定时被关 →「看调度器」、卡住 →「处理日报」、其余「读日报」。**主动作归属**：空库（已对账且源总数为 0）固定 ①「去添加订阅源」；否则第一个卡住阶段的动作；没有卡住时给 ④「读日报」，④ 自己在关注态（日报 AI 未配：`data_enrichment_analysis` / `data_enrichment_news` 都没有可达路由且已对账——这是关注态，不进顶栏 N）则没有任何实底动作，关注不拿主动作；③ 版块没有卡住条件，不存在「卡在版块」。折叠 / 展开是透明度 + 位移的交叉淡入，**坞高与地图画布高同步 `height` 过渡（200ms 弹簧曲线，两边声明一致），画布绘图缓冲在尺寸稳定后只重分配一次**（拖拽窗口逐帧跟、过渡结束一次；原「高度瞬切」已按用户实机反馈改道，见 §变更溯源）。顶栏的 N 与坞里高亮的卡住阶段同源（都来自 `stationAlerts()` 的停摆级行），数字必须对得上（例：③④ 都卡住 → N = 1、坞里亮 ② 打标；再加 ⑨ 卡住 → N = 2、阶段不变）。阶段归属：① 文章 = ① 订阅源 · ② 抓取码头，② 打标 = ③ 打标车间 · ④ 向量炉，③ 版块 = ⑤ 标签库 · ⑦ 叙事工坊，④ 日报 = ⑧ 日报 · ⑩ 读日报。

**站名徽章**内容 = 编号 + **主名（页面名）**；原站名降为**副标**，只在站点卡 / 弹窗标题里出现。主名 / 副标对照：① 订阅源 · 信源港、② 抓取码头 · 抓取码头、③ 打标车间 · 打标车间、④ 向量炉 · 向量炉、⑤ 标签库 · 标签库、⑥ 文章搜索 · 站内搜索、⑦ 叙事工坊 · 版块区、⑧ 日报 · 日报社、⑨ 发现订阅源 · 订阅咨询处、⑩ 读日报 · 读者阅览室。告警**两级**——关注（琥珀）／停摆（错误红），样式为浅底 + 左侧 2px 竖线 + 告警色文字，**不加任何符号**；徽章只跟卡住（停摆）与关注（快慢），瑕疵与日程不打徽章。徽章到建筑有**引线**（指向真实锚点）；远景缩为编号点（LOD）；非默认机位不钉画面边缘、不飘天；屋顶锚点不可用（出视锥或落进顶栏 / 前景坞禁区）时改用**站体备用锚点**，两者都不可用才隐藏。顶栏胶囊与前景坞是徽章本体禁区，引线仍可指向禁区里的锚点。

**站点层**：③④ 停机按 `analysis_paused || !ai_healthy` 判——引擎不可达优先给引擎告警（「没配」与「连不上」分开写、去向也不同：没配去能力路由，连不上去供应商），引擎可达但已暂停给「分析已暂停 · 打标不接活」/「分析已暂停 · 向量不接活」。⑧ 不再把「今天还没出报」当关注：按日程判，只有过了兜底时刻再宽限 15 分钟仍无报、调度器也不在执行才亮卡住，动作「去叙事工坊」。日报定时被关（调度器已关闭或不在清单）而今天还没出报，同样亮卡住：「日报定时没开，今晚不会出报」，动作「看调度器」。③④「看队列」不跳页，开**首页内右侧 drawer（420px）**内嵌既有 `TagQueuePanel` / `EmbeddingQueuePanel`（首页内传 `autoRefresh=false`，只保留打开时首拉、手动刷新与「重试失败任务」），URL 不变、地图仍可见、Esc 关闭后焦点回归；②「看队列」同样开抽屉——打标、向量各开各的队列面板（哪台引擎出事开哪个；只有积压时开积压那一侧，默认打标）。① 空库时主操作「去添加订阅源」。健康态的站也有次操作（②「看订阅源」、⑤「进叙事工坊」），不存在「点开无事可做」的站。⑨ 弹窗的每条待定推荐有「采纳」（立即执行，成功后该行变「已订阅」+「去订阅源管理」，失败保留原行 + 原因 +「重试」）与「忽略」（`AppConfirmDialog` 二次确认，文案写清「忽略后这条推荐不再出现」，确认后移除该行）。

**相机**：`focusStation(id)` 近景聚焦（半径约 44、保留当前 yaw / phi、遮挡时先按半径 ×1.25 退让最多 6 次再抬仰角、减少动态效果下瞬时切换），画布上另有「回全景」控件回默认机位。遮挡检测复用建站时的真实包围盒（含 ④ 烟囱），⑩ 避开 ④ 已回归。

**三维场景**：机器停下时，机构停在原位，窗灯熄灭，站体褪色、墨线转灰；旁边站的暖窗与环境墨线照旧。抓取码头门机、打标压头和向量炉的烟随各自的处理节奏快慢变化。这些动作与车流都是示意，不拿车数换算业务量。

**近看与远看**：道路有三层实体厚度，树冠由两层锥体构成，窗洞有进深。岸壁和地形前缘错开，给沙滩留出开口；拉远时海天可以融成雾，但仍要看得清岛陆边界。

**路段承载实体**：场景里跑的是八类东西——源、文章、标签、向量、版块线索、日报、读者、候选源；每条路段只运它真实环节对应的那一类，例如 ③ → ④ 管道上是标签、④ → ⑤ 管道上是向量、⑦ → ⑧ 与 ⑧ → ⑩ 都是日报、⑩ → ⑨ 小径走读者、⑨ → ① 回流道是候选源（与 ① 发船的源同款，冷灰蓝表示待定），⑤ → ⑥ 支线是一个标签与一个向量并排同行（**2026-12-19 起空中运输**：折纸滑翔机沿 `AIR_ROUTE` 在 ⑤ 屋顶与 ⑥ 塔身之间的高空单向循环，翼下挂这一对实体，不再有地面小径与贴地影子；只读支线无 driver，不随阶段裁剪 / 密度清掉，点它冒一条只读说明泡）。八类各有低模造型与语义色，颜色按实体取、不按数组下标轮转，全天零贴图；语义色只活在场景色板（`palette.ts`）里，不进产品主题。11 段各运哪一类、谁驱动，只在 `scene/flowSemantics.ts` 的路段语义表里写一份（规格真源是 spec `home-pipeline-map`「十站城市地图与拓扑」的路段承载实体表），这里不重抄。路段只有三种状态：在流 / 停料 / 过期——确认停机或确认阶段卡住只让流动体归零、该段去饱和（不新增灯、不灭灯）；读取失败保持原节奏，另加一条静态冷灰蓝贴地色带。**远景与在途保证**：拉远（`r > 200`）时流动体按屏幕空间放大到看得清的色点（管内货物不放大、只转向相机）；每条索道两节吊厢一去一回互补，② → ③ 货车最少两辆、同样一去一回，所以除停靠在站内的瞬间，任一时刻每一类都有载体在途。默认远景机位下 ④ 站徽章会盖住小径上的读者、⑤ 站徽章会盖住刚出发的支线两件，这是已知限制（徽章层另有归属，不在路段语义里修）。

**车流吞吐映射**：`movers` 暴露 `setDensity(segment, v)` / `setSpeed(segment, v)`；打标 / 向量两段按队列 `pending / 300` 映射密度（0.4→1），港侧按近 24h 入库量 `0–500` 映射密度（0.5→1）；速度另按机构脉搏的倍率给，密度和速度分开绑（见不变量 11）；只在 poll 对账戳变化时更新一次，不新增每帧重算；缺失段保留上一份参数（不归零）。车船数量仍是**风格化示意**，不得宣称实时；其中 ② → ③ 货车数量下限为 2（低积压也保持一去一回，不拿它推断排队量）。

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

快照不随页面加载冻结：九个轻量端点（`/semantic-boards/overview`、`/semantic-boards`、`/daily-reports/today`、`/articles/stats`、`/feeds/ingest-stats`、`/feeds/board-hit-stats`、`/content-completion/overview`、`/discovery/catalog/status`、`/annotations?page_size=1`）随**既有 `/api/poll` 节拍**重拉——同周期每端点至多一次、同端点不并发、失败保留上一份并标过期；`dataAsOf` 取 `poll.server_time`。贵端点（日报缺口、待定推荐、`thread-relations`、`section-timeline`、`sections/:id/lifecycle`、`lane-dynamics`）仍只在开对应卡片 / 弹窗 / drawer 时懒加载，不进轮询（`GET /api/auxiliary-labels/clusters` 已随 retire-aux-label-clusters 下线，不再存在）。所以 21:00 出报后停留的首页会自己跟上「今天已出报」。

阶段聚合 → 主动作（三条管线各管一摊，与 change `rework-home-flow-status` 的 `design-diagram.md` 一致）：

```mermaid
flowchart LR
  Tick[既有 /api/poll 节拍] --> Refresh[轻量快照重拉]
  Refresh --> Alerts[stationAlerts：只出卡住 / 关注]
  Refresh --> Notes[stageNotes：脚注与日程句，不计数]
  Refresh --> Sched[dailyReportTodayState：已出 / 等队列 / 生成中 / 未到点 / 0 板 / 跑失败 / 该出没出]
  Sched -->|只有跑失败、该出没出| Alerts
  Alerts --> StageAgg[stageAlerts：阶段级 = 所属站告警的最严重级]
  StageAgg --> Top[顶栏：N 处卡住 / M 处留意]
  StageAgg --> First[第一个卡住阶段高亮 + 唯一主动作：格头刊头槽墨色实底]
  StageAgg --> Badge[徽章两级，样式不变]
  Notes --> Panel[四格状态结论行 / hover 浮层明细]
  Sched --> Panel
  Top -.同源.- First
```

三条管线的分工：**告警**只留通断（卡住，拿主动作）与快慢（关注，只铺底），顶栏计数、坞高亮、主动作、徽章都从这一份取；**脚注**（几个源报错、终态失败、等首批）不亮灯、不计数；**日报日程**（未到点 / 等队列清空 / 正在成稿 / 0 板成稿）是日程句与事实句，只有「跑失败」和「该出没出」两条回灌到告警。判据缺失（poll 未对账、端点失败且无旧值）时该阶段是未知，显示「读取失败」+「重试」，不判正常也不判卡住。

### 既有轮询怎么驱动三维场景

`/api/poll` → `usePollBundle` → `useHomeMapData` → `HomeMap` / `useHomeScene`。轮询答复在分发前按请求发出顺序筛选，被较新快照取代的答复直接丢弃；旧失败不清新样本，也不触发退避。没有增加请求。

- **停机看开关，不看告警归谁**。③ 打标车间、④ 向量炉只读 `isPipelineHalted()`（见不变量 3）；⑨ 订阅咨询处只在 `capabilityState('feed_discovery') === 'unreachable'` 时停机。用本轮实际收到的停机信号，即使没有队列段也照常更新。停机时机构停表、窗灯全灭、站体去饱和、墨线转灰；恢复从原相位立即接着走。源报错、失败篇数、终态失败都不触发这套画面。
- **三个机构各算各的节奏**。② 门机取相邻两拍的 `ingestStats.total` 增量；入库响应异步返回，用两份样本自己的时间戳算间隔，不借轮询到达时刻。③ 压头取 `tagQueue.completedToday`，④ 烟取 `embeddingQueue.completedToday`，两路分别采样，不相加。`rate` 是速度倍率，周期 = 基准周期 ÷ `rate`，调速不跳相位；炉火不新增动画类型。六类情况不更新倍率：① 段缺失或 `ready=false`；② 旧样本已标过期（`stale`）；③ 本轮未对账；④ 采样间隔过短；⑤ 增量为负或队列样本跨零点；⑥ 入库响应虽成功但没给有效的 `total`。这些情况都返回 `rate=null`，沿用上次节奏，不按 0 或「已清空」处理。
- **阶段卡住只减少路段上的移动物**。阶段成员复用 `STAGE_STATIONS = { 1: [1, 2], 2: [3, 4], 3: [5, 7], 4: [8, 10] }`。取首个确认卡住（`halted`）的阶段 `s`，清 `stage > s` 路段上的车船等移动物（mover），两端都落在 `s` 的段也一并清；跨阶段进料段（cut=2 的 ② → ③）保留。只清流动体并给该段去饱和，不冻机构、不熄灯。关注（`attention`）或未知（`unknown`）不触发清空；恢复用当时的基础密度。
- **⑧ 日报社跟既有日程派生走**。当天接口有新鲜结果、派生确认「正在成稿」才开印；不能只看 `isExecuting`，`nextRun` 只用于判断「未到点」。兜底生成时两个队列都非空仍是「等待」，不画异常。同一天首次从未出到已出才发一趟送报车；打开首页时当天已经出报，不补发。
- **每段运什么看语义表**。11 段的起止站、载体、承载实体与驱动数据只在 `front/app/features/home/scene/flowSemantics.ts` 里写一份；规格真源是 spec `home-pipeline-map`「十站城市地图与拓扑」的路段承载实体表。`movers.ts` 的 `ROUTE_TARGET` 与 `city.ts` 的 `FLOWS` 引用它，不另存起止站；造型、语义色与路段三态都从这张表取。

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
2. **站点问题的因果句与明细只标在对应站点；顶栏只显示首个命中的全局问题，MAY 显示聚合数量「N 处卡住」（N 只数卡住阶段与链外停摆的 ⑥⑨ 站）与聚焦入口，只在有关注、无卡住时 MAY 另显「M 处留意」（关注阶段数、无动作），瑕疵只做脚注不计数，MUST NOT 点名具体站、MUST NOT 重复站点卡上的因果句**：站点可同时告警，AI 不可达不进顶栏；顶栏依次看空库、手动暂停、还没版块、还没成过稿，都没命中才轮到「N 处卡住」＞「读取失败」（任一阶段判据缺失，或 poll 对账失败而首屏已加载完；首屏仍在加载时显示骨架）＞「M 处留意」＞「全线正常」。N 与坞同源——卡住的阶段数（所属站卡住的阶段去重）加 ⑥ 文章搜索、⑨ 发现订阅源这两站；它们不在四阶段链上，只进 N，不点亮任何阶段。M 只数关注级阶段，不拿主动作。瑕疵（几个源报错、打标 / 向量 / 正文补全的终态失败）不亮灯、不进任何数字，只在对应阶段格做脚注。日报今天有没有出报由 ④ 日报阶段按日程判（见不变量 9）：未到点、到点等队列、兜底强制生成都不算异常，只有日报定时被关而今天没报、那次跑完记了错误、或过了兜底再宽限 15 分钟仍无报且调度器不在执行才算卡住，才进 ⑧ 的停摆计数。日报两个判据任一读取失败且没有旧值时，顶栏不报正常，重试统一放在前景坞「下一步」。手动暂停同时是顶栏层全局问题，顶栏只显示全局句、不点名；站点只标停摆徽章——两层分别是「全局事实」与「哪几站受影响」，不是同一句因果说两遍。
3. **打标与向量节点停机按 `analysis_paused || !ai_healthy` 判，不能拿诊断归属代替停机判定**：没有手动暂停，不等于引擎能接活。「去配 AI」按能力查路由：没有路由去能力路由；已有路由但不可达去 AI 供应商。首页不改配置。
4. **卡片拿不到的数不列、不填 0、不写占位横线，卡面不得展示字段名、接口名或判据公式**：接口失败时旧值可保留并标过期，没有旧值则省略。首屏 11 个端点全部成功才显示本轮「数据截至」。悬停卡只预览，没有按钮；动作放在完整卡或功能弹窗。
5. **向量队列段缺失不得解释为队列已清空，打标篇数与向量标签数不得相加**：不补 Firecrawl 四态、标签总数、待定推荐总数、探活聚合、上次目录同步时间、worker 池、日报进度或阅读行为时间窗。
6. **入库流量端点用 `articles.created_at`，由 Go 算时间窗且不过滤归档；该例外不能套到存量统计**：旧文刚入库便归档也算进流量；文章总数、未读数与订阅源存量沿用原有过滤。
7. **源归板率缓存不能改变按文章去重、含归档、只允许 7／30／90 天窗口三条口径**：查询仍由 `sourcestats` 唯一实现。按窗口缓存 10 分钟，并发未命中合并，失败不缓存。信源港和标签库共用同一份首页数据。
8. **首页只复用既有 `/api/poll` 轮询，不得新开定时拉取或在首屏拉昂贵详情**：沿用 60 秒最多 4 次的轮询预算；日报缺口、最近文章、待定推荐等到相应卡片或弹窗打开再拉。首页复用启动闸获取的源数据，不用阅读层按分类筛出来的源列表算全站规模。前端 ID 和字段命名只在 API 层或 `useApiStore` 归一。首页内嵌的队列面板 MUST 传 `autoRefresh=false`，关掉面板自带的 30s / 5s 定时器与 WS 触发刷新，只保留打开时首拉、手动刷新和「重试失败任务」（设置页内的默认行为不变）。轻量快照只随既有 poll 节拍重拉（同周期每端点至多一次、同端点不并发、失败保留上一份并标过期），卡底「数据截至」取 `poll.server_time`；贵端点仍按需懒加载。
9. **日报卡的最近一期与今天有无出报要分别判断，不得把出报失败或当日无料猜成具体状态；今天的出报态按后端真实日程判——未到点、到点等两个队列清空、兜底时刻强制生成都不算异常，只有那次跑完记了错误、过了兜底时刻再宽限 15 分钟仍无日报且调度器不在执行、或日报定时被关（已关闭 / 不在清单）而今天还没出报，才算卡住**：最近一期取各版块日报日期最大值；今天有无用当天日报接口。今日态依次取首个命中：今天已有日报 →「已出」；调度器没开（已关闭或不在清单）→ 卡住「定时没开」；调度器在执行、两个队列没清 →「等打标清空再出报（还剩 N 篇）· 最晚 HH:MM」；执行中队列已清 →「正在成稿」；现在早于出报时刻 →「今晚 HH:MM 出报 · 还有 N 分」；今天那次跑完、0 板成稿 →「今天跑了 · 0 板成稿」（事实句）；跑完且记了错误 → 卡住「跑失败」；过了兜底时刻再宽限 15 分钟仍无日报且调度器不在执行 → 卡住「该出没出」。出报时刻与兜底时刻读调度器字段，MUST NOT 写死 21:00；「还有 N 分」= `next_run − poll.server_time`，随每拍 poll 重算，不另起定时器。队列段缺失时不写「还剩 N 篇」，也不把「等队列」当成队列已清空。头条取概览现有顺序的前三行，跳过无可用关注度或标题的行；每条保存自己的版块和日报日期。

10. **首页场景的停机通道不等队列，也不把站点诊断当停机信号**：按站隔离机构、窗灯、颜色与墨线，状态翻转才切换停机效果；邻站和环境保持原样，机构恢复时从原相位继续。站点停机按两端判：发送站或接收站任一在停机表里，该段就停料。确认阶段卡住不改变站体停机状态——机构照转、窗灯不灭。
11. **首页场景的机构采样不可信时必须保留上次节奏，不补 0、不猜队列已清空，也不引入 `throughput_per_min`**：用既有计数的两次有效样本算增量。调速只改周期，不跳相位；首次只有一份样本时也不猜速度。读取失败同样保留上一次的流动体数与节奏，只加一条静态冷灰蓝贴地标（不流动、不归零、不补 0）；队列为 0 但没命中确认停机或确认阶段卡住时，该段仍留至少一个流动体。
12. **首页场景只有确认阶段卡住才能清下游路段；日报社不得单凭调度器执行位开印**：阶段通断与站体停机是两条线；送报车以当天已出为凭据，同日最多发一趟。阶段裁剪按接收站和发送站判：接收站阶段大于裁剪档、或两端同属该档，该段才停料；只清流动体并给该段去饱和，不冻机构、不灭灯。⑨ → ①、⑩ → ⑨、⑤ → ⑥ 三段永不因阶段裁剪被清。
13. **首页海面渐变必须走 shader uniform，不得重写顶点色；场景色留在场景内，不登记到 `theming.md`**：水面与天空共用 `SKY_COLOR`。远景 `r > 250` 用单独的雾策略，240–260 窄带内连续插值量化为 32 档，档位不变就不写；远山山脊单独缩放 `fogFactor`，不把中景的雾一起改掉。
14. **首页三维场景的预算上限是 600 次 draw call、12 万三角形、DPR 2，绘图缓冲不超过 3840×2160**：本轮场景实测 458 次 draw call、约 6.1 万三角形。每帧新增材质写、顶点色写均为 0；唯一例外是 `applyHour` 的材质写入次数由 74 增至 75（`hill +1`）。实例矩阵写单列，不拿它冲抵材质或顶点色写。
15. **首页场景的 4K 帧时间只在 Windows 实机验收；树莓派只验加载完成且可交互，不记帧率**：Windows 默认机位帧时间中位数 ≤16.7 ms，且无持续 >50 ms；树莓派的结果不能代替 Windows 验收。
16. **首页轮询在分发前必须按请求发出顺序淘汰被较新答复取代的结果**：迟到的失败不能清掉新样本，也不能触发退避；沿用原有请求数。

17. **首页顶栏控制条的表面 MUST 复用统一玻璃外壳，不得自带另一套玻璃 CSS；文字 MUST 显式用 `--font-sans`**（rework-reading-ia-and-home-chrome）：控制条是地图上的 DOM 层，与前景坞 / 站点卡 / 队列抽屉 / 阅读层两栏同源（editorial 冷白 `.78` 档、dark 深玻璃、`blur(24px)`、双线描边、单层软阴影）；本地 `background` / `border` / `box-shadow` 与 `.app-glass-surface` 同特异性，靠产物顺序决胜是红线，MUST NOT 留本地背景样式；MUST NOT 回到米黄 `--color-bg-elevated`；字体 MUST 是自托管 Noto Sans SC，MUST NOT 继承系统栈落到宋体。
18. **首页「读日报」MUST 跳既有独立日报页并复用既有端点，不得新开路由或端点**（rework-reading-ia-and-home-chrome）：目标页是既有 `/tags/<boardId>/<date>`（全屏独立、无首页导航栏与三栏）；版块 id 与日期取自首屏快照（`overview.boards` 按 `reportDate` 与最近一期配对），**零额外请求**；配对不到才回落既有的「按日期查今日日报」端点；仍解析不出 MUST 留在首页并提示，MUST NOT 跳空白页；MUST NOT 带 `?lane=`（desk 页不消费它）；首页内日报浮层与 ⑧ 站调用方 MUST 保留；独立日报页保持现状（暖纸底 + 衬线 masthead），tags 控制台界面不在本轮范围。
## 代码入口

- 页面与舞台：`front/app/pages/index.vue`、`front/app/features/home/components/HomeMap.vue`、`front/app/features/home/scene/`（仅地图模式动态加载 three.js；`scene/routes.ts` 是车流折线、路面虚线标线（回流道）与 ⑤→⑥ 空中航线 `AIR_ROUTE` 共用定义的唯一真源（2026-12-18 回流道改走 R5 主干道、箭头改虚线；2026-12-19 `rework-home-transport-and-board-bays` 加空中航线）；`scene/clock.ts` 的 live / demo / frozen 三模式决定场景时刻）。
- 数据归一和诊断：`front/app/api/homeMap.ts`（取数）、`front/app/api/normalizers/homeMap.ts`（归一，调度器字段 `nextRun` / `lastRun` / `lastError` 在这放开）、`front/app/features/home/composables/useHomeMapData.ts`、`front/app/features/home/composables/deriveHomeMap.ts`（纯函数：`stationAlerts()` 只出卡住 / 关注两级，`stageNotes()` 出脚注与日程句，`stageAlerts()` / `deriveDock()` 阶段级与坞格头（状态词只在异常态出现、`primaryStage` 主动作归属、④ 日报 AI 未配判定不进顶栏 N），`dailyReportTodayState()` / `dailyReportTodayLabel()` 日报日程态与文案，`stuckCount()` / `attentionStageCount()` 顶栏「N 处卡住」「M 处留意」，三个阈值常量同住此文件）。
- 前景坞：`front/app/features/home/components/HomeForegroundDock.vue`（坞上沿正中把手（折叠 + 失败态重试，`position:absolute` 不占栅格）+ 四格格头刊头槽 + 折叠交叉淡入与持久化 + 坞高 `height` 过渡；坞作用域内把 `--ui-primary` 重绑为墨色；把 `snapshot.overview.boards` 传给 ③）、同目录 `HomeDockArticles.vue`（图标筏 + 待修托盘；正常源瓦片 `AppButton` → `open-reading { feedId }` 经 dock / `HomeMap.vue` 透传到 `FeedLayoutShell.openReading`）/ `HomeDockTagging.vue`（两张 hero 引擎卡编排，失败数走队列 `failed`）/ `HomeDockBoards.vue`（接 `overviewBoards`）/ `HomeDockReport.vue`（只做编排：拿派生结果、挂 hover 浮层、放动作）、`HomeDockMetricSkeleton.vue`（随形骨架）；展示小组件同目录 `HomeEngineCard.vue`（hero 卡 + 加工线四态 + 失败重试片「失败 N ⟳」→ `retryFailed()`）/ `HomeBoardRanking.vue`（紧凑排行条，行可点进版块）/ `HomeBoardHoverCard.vue`（版块卡，只读 `overview.boards[]` 字段）/ `HomeStepBar.vue`（寄信轨道）；重试经 `HomeMap.vue` 的 `retryQueue()` → `front/app/api/createQueueApi.ts`，再 `reconcileNow()` + `load()`；已退役：`HomeDockNextStep.vue` / `HomeDotMatrix.vue` / `HomeStagePill.vue`。进度条只经公用外壳 `front/app/components/ui/AppProgress.vue`（不手写 `role="progressbar"`）；浮层只经 `AppTooltip`（多行 / 自绘卡片走 `#content` 插槽，纸色卡片加 `tone="surface"`）。
- 卡片、弹窗、指引和原始文章阅读：`front/app/features/home/components/` 中的 `HomeStationPanel.vue`、`HomeFunctionDialog.vue`、`HomeTour.vue`、`HomeReadingLayer.vue`（target `{ feedId?, articleId?, boardId? }`，带 `boardId` 时 `FeedLayoutShell.openReading` 走 `applyBoardFilter` 选中该板、不带才清空）；底层阅读壳为 `front/app/features/shell/components/FeedLayoutShell.vue`。
- 场景浮层（2026-12-19）：`HomeBoardBaysLayer.vue`（⑦ 工位透明热区 `[data-home-bay]` + 悬停 `HomeBoardHoverCard`（零新请求，只 clamp 不进徽章网格）+ 点击 `open-reading { boardId }`）、`HomeMoverBubbles.vue`（只读气泡层：②→③ 卡车气泡 `<源名> · <文章标题>` 长标题换行不截断、约 7s 一条同时 1 条 3.2s 生命周期、`pointer-events:none`；点滑翔机出的说明泡 3.5s 自动消、Esc 关，滑翔机有 24px DOM 热区 `[data-home-glider]` 键盘可达（Enter / Space），泡旁侧 16px / 260px / 三角引线；节拍用 `performance.now()` 不新开轮询；工位卡用独立层级 `homeBayCard` 在站徽章之上；画布点跨链 `pickGlider → pickBay → pickStationAt`）。
- 日报阅读层：`front/app/features/home/components/HomeDailyReportLayer.vue`，复用 `front/app/features/tags/components/daily-report/DailyReportDeskShell.vue` 与 `front/app/features/tags/components/DailyReportReader.vue`。
- 路段语义：`front/app/features/home/scene/flowSemantics.ts`（11 段的路段语义表：起止站 / 载体 / 承载实体 / 驱动数据与密度来源；载体六类 `sea | road | pipe | rope | path | air`，造型、语义色和路段三态都从这张表取，`movers.ts` 的 `ROUTE_TARGET` 与 `city.ts` 的 `FLOWS` 引用它，几何坐标仍留 `city.ts`）。
- ⑤→⑥ 只读支线（空中）：`scene/movers.ts` 的 `makeGlider()`（折纸滑翔机：`sign` 三角翼 + `iron` 中脊，翼下挂标签 + 向量一组）+ `applyFlow` 对 `search-branch` 的短路（无 driver，阶段 / 密度都清不掉，恒 1 架——红线 12 落点）；`scene/animate.ts` 的 `animateSearchBranch`（28s 单向循环，首尾 4% 缩放淡入淡出，机头沿切线俯仰 + 转弯压坡，无贴地影子）；点击说明泡与卡车气泡在 `components/HomeMoverBubbles.vue`（见下）。
- 场景锚点与拾取：`scene/buildCity.ts` 的 `projectStations()` 同时把 10 站 + 可见工位 `bays` + 卡车 `trucks` + 滑翔机 `glider` 投成 CSS 像素进 `FrameView.anchors`（`sceneRuntime.ts:20`，每帧一次），`pickBay()` / `pickGlider()` 走包围盒射线；工位悬停卡 / 气泡直接吃 `anchors`，MUST NOT 复用徽章的 46px 偏移 + 24px 网格。
- ⑦ 板块工位（数据驱动）：`scene/stationHall.ts` 每跨一个 `Group`（墙 / 屋顶 / 流水线 / 货架 / 三块单牌全 `k.dyn`，可单独显隐），`buildCity.ts` 的 `setBoardBays(boards)` 按 `snapshot.boards` 数切可见跨（封顶 12；从未拿到板块数据 → 0 跨不画空厂房，拿到后从西到东逐跨「立起」+ ⑦ 上方放一团烟（复用 ④ 烟囱 puff，仅首次 0→N 触发），`[]` 全隐，失败保上次——用户 2026-12-19 拍板「建造中 → 烟散露出真实跨数」），基座 / 阴影随跨数缩放；泳道牌数 = 该板 `lanes.length`（0–3，第 j 热落第 j 档）；`useHomeScene.ts` 的 `flow.boards` watcher 触发。
- 车流吞吐与相机：`front/app/features/home/scene/movers.ts`（`setDensity()` / `setSpeed()` 管密度与速率，只在 poll 对账戳变化时调用；段级视觉走 `setSegmentTone()` / `setSegmentMark()`，只在状态翻转时写）、`front/app/features/home/scene/cameraRig.ts` 的 `focusStation()`（近景聚焦 + 遮挡退让）。
- 场景信号：`front/app/features/home/components/HomeMap.vue:77` / `:85`（`stageCut` / `sceneReport`）、`front/app/features/home/composables/deriveHomeMap.ts:413`（`STAGE_STATIONS`）、`front/app/features/home/scene/useHomeScene.ts:66`（接收轮询、入库样本、阶段和日报信号）、`front/app/features/home/scene/pulse.ts:25`（`createPulse`）、`front/app/features/home/scene/stations.ts:13`（`HALT_STATIONS`）。
- 场景建模与渲染（均在 `front/app/features/home/scene/`）：`instanceBatches.ts:70`（`batchStationMovers`，动件实例合批）、`geometry.ts:347`（`stationMat`）、`geometry.ts:577`（`boxOpenings`）、`geometry.ts:673`（`windowOpenings`）、`movers.ts:372`（`matOfStation`）、`terrain.ts:178`（`SurfaceIndex`）、`terrain.ts:200`（`surfaceY`）、`buildCity.ts:202`（`syncFarBand`）、`sky.ts:38`（天空与水面共用的 `SKY_COLOR`）。
- 轮询样本护栏：`front/app/composables/usePollBundle.ts:174`（`reconcile`，分发前淘汰乱序答复）、`front/app/features/home/composables/useHomeMapData.ts:235`（入库采样与时间戳）、`front/app/api/normalizers/homeMap.ts:558`（`normalizeIngestStats` 用 `totalMissing` 标记缺少有效的 `total`）。
- 返回导航：`front/app/composables/useBackNavigation.ts`（有来源回上一处，无来源回各自默认家）。
- 只读端点：`backend-go/internal/reader/routes.go`、`backend-go/internal/reader/handler/feed_ingest_stats_handler.go`（入库计数）、`backend-go/internal/reader/handler/feed_board_stats_handler.go`（归板率缓存）。入库索引迁移见 [内容表](../database/tables/content.md)的 `articles` 一节。

- 轮询口径：首页只复用 `front/app/composables/usePollBundle.ts`，不新开定时器；轻量快照在每次 poll 对账时重拉一轮（`useHomeMapData` 自身做同周期节流），`dataAsOf` 取响应里的 `server_time`（`usePollBundle` 已写入 `poll:server-time`）；其中 embedding 段 `ready` 以**最近一次响应为准**（某次缺该段即回 false，④ 卡队列行如实消失，对齐红线 5「段缺失不得解释为队列已清空」）。`data.recent_ingests`（最近入站文章 ≤8 条，卡车气泡用）由 `backend-go/internal/reader/repository/repository.go` 的 `ListRecentlyIngested`（`articles.created_at DESC, id DESC`，INNER JOIN `feeds` 取源名，**不过滤 archived**，窄投影）经 `admin/handler/poll_handler.go` 下发；前端 state 键 `poll:recent-ingests`（`null` = 缺段 / 失败保旧 → 不冒泡，`[]` = 明确无数据），失败沿既有口径整包 500、客户端保旧值。

## 变更溯源

| 日期 | 归档位置 | 说明 |
| --- | --- | --- |
| 2026-12-19 | [`openspec/changes/archive/2026-12-19-rework-home-transport-and-board-bays`](../../../openspec/changes/archive/2026-12-19-rework-home-transport-and-board-bays) | ⑤→⑥ 只读支线改空中航线（折纸滑翔机挂标签 + 向量，28s 单向循环，点击冒只读说明泡，永不因阶段裁剪被清）；②→③ 卡车只读气泡 `<源名> · <文章标题>`（`/api/poll` 新增 `data.recent_ingests` ≤8 条，不过滤归档，缺段 / 失败不冒）；⑦ 板块工位数据驱动（跨数 = 活跃板块数封顶 12、厂房整段缩到 N 跨、泳道牌 = 该板泳道数 0–3、悬停出泳道汇总卡零新请求、点击进三栏阅读层按板筛选，卡上无 `—` 占位）；路网收口（删 V3 纵街 / R8 北后场道 / ⑧ 楼内路灯，R3 东端收 78，北延路南接 R5 成路口、北端收口 + 3 户村落）+ 路口净接（`road(mouths)`：干路在支路口断开路肩 / 路缘让口，9 处路口）；静态预算 432 draw call / 71.7k 三角；板块数据未到时 ⑦ 不画空厂房，拿到后逐跨「立起」+ 烟散露出真实跨数（用户拍板）；工位卡独立层级在站徽章之上、画布点跨 `pickGlider → pickBay → pickStationAt`、滑翔机 DOM 热区键盘可达 |
| 2026-12-18 | [`openspec/changes/archive/2026-12-18-rework-home-scene-modeling-and-midground`](../../../openspec/changes/archive/2026-12-18-rework-home-scene-modeling-and-midground) | ⑥ 文章搜索塔台重做：删地面坡道 / 平台（台地顶面只剩草盘，不再穿模与共面）、圆台 `base` 基座、雷达换抛物面天线、围栏整圈；树 MUST NOT 落硬质面（三张水泥地坪 + 全部道路 / 小径，20 棵重落位、163 棵不减）；中景加密（独立种子：7 组树林簇 / 18 条田埂 / 3 处村落 / 5 段栅栏 / 3 条外延道路，只用既有调色板角色，默认机位视野梯形内）；回流道 ⑨→① 改走 R5 主干道不再切西田块、箭头改虚线全城统一；删 ⑤→⑥ 步行小径并停发其支线实体；静态预算 460 draw call / 77.5k 三角 |
| 2026-12-17 | [`openspec/changes/archive/2026-12-17-rework-home-dock-handle-and-source-jump`](../../../openspec/changes/archive/2026-12-17-rework-home-dock-handle-and-source-jump) | 前景坞去掉左端 56px 控制列，折叠按钮改为骑在坞上沿正中的把手（32×20，坞最小宽 1016→960）；坞高与地图画布高同步 `height` 过渡（登记在册的例外，见 `theming.md`）+ 画布缓冲 rAF 稳定判据只重分配一次；① 格正常源瓦片可点（`AppButton`，`role=group` 容器）→ 三栏阅读层按源过滤；读取失败重试全坞唯一且在把手旁（`failed` 或任一格 problem），`failed` 态四格保留旧快照、瓦片 disabled |
| 2026-12-12 | [`openspec/changes/archive/2026-12-11-rework-reading-ia-and-home-chrome`](../../../openspec/changes/archive/2026-12-11-rework-reading-ia-and-home-chrome) | 首页顶栏控制条改统一玻璃外壳（`AppGlassSurface`，与前景坞 / 站点卡同源）+ 显式 `--font-sans`（不再米黄 `--color-bg-elevated`、不再系统字体栈）；前景坞最左 56px 折叠竖条补「点击收起 / 点击展开」动态气泡（列宽、坞高、折叠偏好均不变）；04 格「读日报」改跳既有独立日报页 `/tags/<boardId>/<date>`（版块 id + 日期取自首屏快照，零额外请求，不带 `?lane=`；解析不出留首页提示）；独立日报页与 tags 控制台保持现状 |
| 2026-12-10 | rework-glass-panel-visual | 首页坞 / 建筑 HUD / 队列抽屉表面改玻璃 HUD（统一一档 `--glass-bg` `.78`/`.80` + `blur(24px)` + 双线描边 + 单层软阴影）；坞的信息架构、四格主视觉形态、字号阶梯、状态四态、坞高 200/52 与折叠偏好**不动**；建筑 HUD 重排为「一句结论 + 一个主视觉 + ≤3 组 × ≤3 行」（行高 28–32px、组距 16px），超出部分进 hover 浮层或既有动作（「看队列」/「看调度器」），脚注级动作 MUST NOT 被截断丢在卡外；队列抽屉 480px，7 列表格改三段卡片行（标题 ≤2 行 / 来源·时间 / 状态徽章 + 重试 + 错误摘要截断），行高 72–76px、底部渐隐遮罩、关闭按钮 + Esc；空态下格头徽章 / 三数卡 / 筛选 chip /「重试失败 (N)」不显示读数也不填 0，错误态给端点级原因 + 重试 | [archive/2026-12-11-rework-glass-panel-visual](../../../openspec/changes/archive/2026-12-11-rework-glass-panel-visual) |
| 2026-12-05 | `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/` | 首页 `/` 由三栏文章流改为十站脉络地图（本 flow 首版）：三维海岸城市 + 10 站徽章、hover 预览 / 点位完整卡、⑥⑨ 居中弹窗、① 三栏与 ⑩ 日报两个内嵌阅读层、14 步新手指引；新增 `GET /api/feeds/ingest-stats` 与 `articles.created_at` 索引迁移 `20261205_0001`；前端按源定时刷源退役 |
| 2026-12-06 | `openspec/changes/archive/2026-12-06-fix-home-scene-render-clock-theme/` | 首版遗留四件修正：地面分层改坡带共用采样线 + polygonOffset、道具按面抬升；箭头折线与车流共用 `scene/routes.ts` 并修正朝向；渲染循环拆分主动 / 被动停并补 WebGL 上下文恢复；场景时刻改跟真实时间（live/demo/frozen，演示加速手动开启）；首页 DOM 层接产品主题而 3D 场景仍只随昼夜；相机 near 1→5 |
| 2026-12-06 | `openspec/changes/archive/2026-12-06-rework-home-map-content-first/` | 首页由「管线运维驾驶舱」改为「地图保留、内容前置」：前景坞四阶段串行条（文章→打标→版块→日报，今日雷达并入③）+ 整条坞唯一的「下一步」主动作（就地型 / 跳转型）；顶栏三态互斥（全局问题 ＞ N 站需要关注 ＞ 全线正常），N = 告警站数、与坞内异常阶段同源（⑥ ⑨ 不在四阶段链上，故 N 可大于阶段数）；9 个轻量端点随既有 `/api/poll` 成功节拍重拉（不新开定时器，贵端点仍懒加载）；⑨ 采纳 / 忽略（忽略二次确认）、聚焦到 ⑨ 只移相机不开弹窗；③④ 首页内 420px 队列 drawer（`autoRefresh=false`）；入库 / 打标 / 向量车流吞吐映射；两级告警徽章（关注 / 停摆）与引线归属；近 / 中 / 远三尺度美术与昼夜分层；默认机位 `r=160 / phi=0.47 / yaw=0.35` 使中景主体带由 27% 提到 37%；新增 `localStorage` 键 `syntopica-home-dock`；无后端端点 / 数据迁移 / 配置变更 |
| 2026-12-07 | `openspec/changes/archive/2026-12-07-rework-home-flow-status/` | 首页态势判定重写：卡住 = 通断、关注 = 快慢、瑕疵 = 脚注、日报走日程态机（未到点 / 等队列 / 兜底强制都不算异常，跑失败、过兜底 + 15 分钟无报、定时被关才卡住）；顶栏五态互斥（全局问题 ＞ N 处卡住 ＞ 读取失败 ＞ M 处留意 ＞ 全线正常）；前景坞四格改「判词 + 一个主视觉 + 推手 + 一个动作」，打标两条队列各一条进度条带模型名、没配换「去配 AI」；只有卡住拿「下一步」唯一主动作；poll 失败时顶栏与「下一步」同写「读取失败」、旧值照用 |
| 2026-12-07 | `openspec/changes/archive/2026-12-07-rework-home-scene-flow-and-art/` | 首页场景「会停、会动、有厚度」：③④ 停机只认 `analysis_paused \|\| !ai_healthy`、⑨ 只认发现引擎不可达（机构冻住保相位 + 窗灯全灭 + 去饱和）；②③④ 机构脉搏按两次 poll 增量各自独立映射、六种降级保上次节奏、不引入 `throughput_per_min`；阶段通断只清下游路段、日报确认成稿才发一趟车；道路三层 / 锥冠树 / 窗洞进深 / 岸壁不共面 / 沙滩开口 / 海面 shader 渐变 / 远景 240–260 窄带雾 / 远山山脊单独缩放雾；预算按 Windows 4K 定 ≤600 draws / ≤120k 三角形 / dpr 2 且缓冲封顶 3840×2160（实测 445 / 61.7k）；Windows 4K 帧时间为人工项待用户实测。 |
| 2026-12-08 | `openspec/changes/archive/2026-12-08-fix-skeleton-loading-visual/` | 前景坞四格加载态由整块实心矩形改为与内容同形的骨架（点阵网格 / 引擎卡三行 / 榜单行 / 时间轨道）；共享 `AppSkeleton` 改为静止底色 + 独立高光层（`--color-skeleton-*`、`--duration-skeleton` 1400ms），高光不再越出占位、暗色下可辨。链路与加载判定不变。 |
| 2026-12-09 | `openspec/changes/archive/2026-12-09-rework-home-scene-flow-semantics/` | 流动体按八类实体与 11 段路段语义重做（`flowSemantics.ts` 单一真源、专属低模造型与语义色，不再按数组下标轮转）；路段状态收敛为在流 / 停料 / 过期三态，站点停机（冻站灭灯、②→③ 也停）与仅阶段卡住（站体照转、保留进料段）走独立通道，读取失败保留节奏只加静态 `#6f86ad` 色带；货车 / 船 / 管 / 索道速率按机构 pulse、只改周期不跳相位。几何：修坡带 Z 折土堤、回流道转角缺口与墨线伸进邻路、两条索道补中塔且吊厢贴索、⑤ 端站房移出车道并补栈桥；管道改单根哑光半透明主管、实体在管腔内输送，回流道加敞篷小车装候选源，步道用独立路面语言；远景按像素可见色块达标（非管内 ≥30 px² 且短边 ≥4、管内 ≥2×3，只转向不放大），吊厢与低积压货车相位互补保证在途，读者两人错开不重合。无后端端点 / 数据迁移 / 配置变更；首页红线 16 条不变。已知限制：④/⑤ 徽章遮挡、玻璃管去饱和偏弱（R-21）、加载 / 空库缺实机截图（R-22）、验收门禁脚本缺陷归档后另开 change（R-24）。 |
| 2026-12-10 | `openspec/changes/archive/2026-12-10-rework-home-dock-visual-first/` | 前景坞重做为「图形为主」并现代化：删「下一步」区、四枚引导动作进格头右端刊头槽；① 图标筏 + 待修托盘，② hero 引擎卡 + 加工线四态 + 失败重试，③ 紧凑排行条（热度未知不排名不填 0）+ 真字段版块卡，④ 寄信轨道 + 已出报落筒；坞高 200 / 折叠 52，零新接口，动效只动 transform / opacity / box-shadow |
| 2026-12-10 | `openspec/changes/archive/2026-12-10-fix-home-dock-pending-and-track/` | 前景坞两处读数修正：① 待修托盘的浮层粒度从「整托盘列全部报错」降到「悬停单个图标只出该源明细」，汇总行改挂「待修 N」标签（消除嵌套双弹）；④ 寄信轨道实墨段从轨道最左端起步（去掉写死的 8% 内缩），右端仍止于信件 / 投递口；后端零改动 |
| 2026-12-10 | `openspec/changes/archive/2026-12-10-fix-home-dock-retry-pill/` | 引擎卡「失败 N ⟳」退回格头右端（卡片右上角）；装饰层不吃指针（修「点了没反应」），窄卡藏头像 / 三位数走紧凑形态保卡名，成功后按后端顶层 `message` 提示「已重试 N 个失败任务」 |
| 2026-12-09 | `openspec/changes/archive/2026-12-09-rework-home-scene-cinematic-lighting/` | 首页场景光照改电影感：主光随日 / 月方向并压低仰角，光比与冷暖分离（新增 `LIGHTS` 表），补轮廓光，动件改受光材质（2026-12-14 补录溯源） |
| 2026-12-09 | `openspec/changes/archive/2026-12-09-rework-home-scene-terrain-and-spacing/` | 首页场景地形与间距：保留三档台地 + 单站垫高，按功能分组疏密修掉贴死，站体允许 ±8° 小角度旋转（2026-12-14 补录溯源） |
