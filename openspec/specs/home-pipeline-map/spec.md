# home-pipeline-map Specification

## Purpose

TBD - created by archiving change add-home-pipeline-status-page. Update Purpose after archive.

## Requirements

### Requirement: 十站城市地图与拓扑

首页 `/` SHALL 以「临海管线城」呈现产品管线：站名集合 SHALL 恰好 10 个——① 信源港 / ② 抓取码头 / ③ 打标车间 / ④ 向量炉 / ⑤ 标签库 / ⑥ 站内搜索 / ⑦ 版块区 / ⑧ 日报社 / ⑨ 订阅咨询处 / ⑩ 读者阅览室。各站坐标、建筑语汇、连接端「中继 → 过渡 → 建筑上的口」三段语汇与对应的真实环节，以 `ui-prototype/coastal-daynight/HANDOFF.md` §1 为唯一真源；实现 MUST NOT 另造一套坐标或站名。

数据流拓扑 SHALL 为：主环 ① → ② → ③ → ④ → ⑤ → ⑦ → ⑧ → ⑩ → ⑨ → ①（闭环）；支线 ⑤ → ⑥。⑥ 是只读检索支线，SHALL NOT 表达为「把物料搬回主环」；⑩ 是消费端。分工不重复：⑦ 管版块结构，⑧ 管日报产出与头条，⑩ 管读日报。

#### Scenario: 站名集合与拓扑恰好十站
- **WHEN** 首页渲染完成
- **THEN** 站名集合恰好为上述 10 个，主环与支线与 HANDOFF §1 一致，页面上不存在第 11 个站或少一个站

### Requirement: 渲染栈：three.js 动态加载、昼夜循环、自由相机

渲染 SHALL 用 three.js 透视相机（`PerspectiveCamera`，视角随宽高比自适应）；产品端 MUST 动态 import three，且只在地图模式加载；首屏 SHALL 先渲染 DOM 层（顶栏控制条与站名徽章），画布后到。地图 SHALL 以昼夜循环表达时间（`DAY = 96s`，初始 `hour = 16.8`），MUST NOT 实现为「浅 / 暗双主题」；相机 SHALL 支持拖拽旋转、滚轮 / 双指缩放（半径限定 26–330）与右键 / Shift 平移，MUST NOT 实现固定变焦档与面包屑。

#### Scenario: three 只在地图模式加载
- **WHEN** 用户打开 `/`
- **THEN** 顶栏控制条与 10 个站名徽章先出现，three.js 通过动态 import 加载
- **AND** 非地图模式的页面 SHALL NOT 静态引入 three

#### Scenario: 切换产品主题地图不变
- **WHEN** 用户在 editorial / dark 之间切换产品主题
- **THEN** 地图、徽章与顶栏控制条的昼夜配色 SHALL 不变

### Requirement: 画布不承载文字与命中区

画布 MUST `aria-hidden="true"`，SHALL NOT 承载文字与命中区；读屏只读 DOM 层（徽章 / 面板 / 弹窗 / 今日态势 / 可聚焦站入口）。画布拾取只是鼠标 / 触摸增强，MUST NOT 是打开站点的唯一入口；键盘可达的 DOM 站入口与画布拾取 SHALL 享有同一套打开规则。

#### Scenario: 键盘可达的站入口
- **GIVEN** 用户不用鼠标、只用 Tab 与回车
- **WHEN** 焦点落到某站的可聚焦 DOM 入口并按回车
- **THEN** 打开该站的完整卡或功能弹窗，与画布拾取打开的一致
- **AND** 画布本身对读屏不可见

### Requirement: 默认画面常驻三件套，除时钟外无数字

首页默认画面（未 hover、未点站、未打开弹窗或阅读层）SHALL 常驻且只常驻三件文字：顶栏**身份**（产品名 · 脉络地图）、顶栏**今日态势**（仅全局问题才出现，见「顶栏控制条与今日态势段」）、每站**站名徽章**（编号 + 站名）。

默认画面 SHALL 只有一个数字：顶栏时钟。徽章、顶栏、地图上 MUST NOT 出现主数字、副行、明细、未读数；通知角标 MUST 是**纯红点**，不带数字，未读数只在点开通知面板后可见。图例、面包屑、说明文案、压图大标题、图钉、九站索引、罗盘、比例尺、插图小地图、档案框 MUST NOT 出现。默认画面 MUST NOT 显示业务面板、弹窗或阅读层。

#### Scenario: 默认画面无业务数字
- **WHEN** 用户打开 `/` 且未做任何 hover / 点击
- **THEN** 画面上的数字只有顶栏时钟；通知角标为纯红点；徽章文本只有编号 + 站名

#### Scenario: hover / 点站前不出现数字与状态标
- **WHEN** 默认画面刚渲染
- **THEN** 不出现任何主数字、副行或状态标；这些只在 hover 小卡与点开的完整卡里出现

### Requirement: 顶栏控制条与今日态势段

顶栏控制条 SHALL 包含：身份（产品名 · 脉络地图）+ 今日态势段 + 时间轴（播放 + 24h 滑杆 + 时钟）+ 入口图标（新手指引 / 设置 / 通知〔纯红点〕/ 暂停·恢复分析 / 文章直达三栏阅读）。控制条 MUST NOT 放主题切换；底部 MUST NOT 再有时间轴胶囊。控制条固定在地图顶部安全区内、不占文档流高度，平时随地图昼夜变色；阅读层打开时的同色规则见「双主题与控制条同色」。

今日态势段 SHALL **条件渲染**：只有存在全局问题（「诊断两层归属：顶栏层」首个命中）时才出现，为一句话 + 一个动作，异常态变色 / 加标；没有全局问题时 SHALL 不出现、不占位，也 MUST NOT 显示「全线正常」之类的占位句。态势写进控制条，MUST NOT 另开浮层。

时间轴：拖动即暂停，空格切换播放，`DAY = 96s` 自动循环。暂停·恢复分析图标 SHALL 走现有 `analysis-pause-control` 契约（二态开关 + 全局通知），属用户主动动作。

#### Scenario: 实测夹具下态势段不出现
- **GIVEN** `analysis_paused=false`，三个 capability 路由不可达，有源报错，库非空、有版块、出过报且今天已出
- **WHEN** 首页渲染
- **THEN** 顶栏控制条只有身份与时间轴，身份与时间轴之间不留空档

#### Scenario: 顶栏不放主题切换
- **WHEN** 用户查看顶栏控制条
- **THEN** 不存在主题切换入口；主题切换只随阅读层

### Requirement: 站名徽章

10 站 SHALL 各有一个常驻小徽章，内容只有**编号 + 站名**，MUST NOT 放任何业务数字。徽章跟随镜头：锚点取对应建筑上方，每帧由 `camera.project()` 投影，拖拽 / 缩放 / 昼夜切换后仍指向同一建筑。

出问题的站（「诊断两层归属：站点层」任一命中）徽章 SHALL 换成**琥珀底 + 左侧 2px 深琥珀竖线**；MUST NOT 加任何符号（含「!」），MUST NOT 引入红色——地图唯一彩色仍是选中红（通知红点除外）。不出问题的站为浅底。

徽章避让优先级高于卡片：徽章互不压字、不压顶栏控制条、不被任何卡片压住。被其他建筑遮挡的站，只要能识别其站体，仍 SHALL 出徽章，MUST NOT 因遮挡永久失去入口。

#### Scenario: 出问题的站琥珀底无符号
- **GIVEN** 站点层对 ③④⑨① 四站命中
- **WHEN** 首页渲染
- **THEN** ③④⑨① 四个徽章为琥珀底 + 左侧竖线，文本仍只有编号 + 站名；其余 6 个浅底
- **AND** 徽章内 grep 不到「!」等任何提醒符号，地图上不出现红色

#### Scenario: 徽章跟随镜头且不互压
- **WHEN** 用户拖拽旋转、缩放地图
- **THEN** 10 个徽章仍各自指向原建筑，互不压字，不压顶栏控制条

### Requirement: 诊断两层归属：顶栏层只管全局问题、首个命中

诊断 SHALL 由纯函数 `deriveHomeMap(snapshot)` 产出（顶栏层 `globalStatus()`、站点层 `stationAlerts()`），MUST NOT 读 localStorage、落库或存 flag。原则：**同一件事不在两处说**——通知栏已报的「AI 未就绪」与站点层已挂的问题 MUST NOT 进顶栏。

顶栏层只承载**没有具体站可挂**的全局问题，按「顶栏层条件表与动作去向」的顺序取**首个命中**显示（一句话 + 一个动作）；文案只陈述事实，不编数字，拿不到的判据不列、不填 0。

#### Scenario: 只显示首个命中
- **GIVEN** 同时满足多行条件
- **WHEN** 首页渲染
- **THEN** 顶栏只显示顺序最靠前的那一条

#### Scenario: 站点层问题不进顶栏
- **GIVEN** 只有 AI 不可达 / 队列积压 / 源报错 / 补全失败
- **WHEN** 首页渲染
- **THEN** 顶栏态势段不出现，这些问题只挂在对应站徽章

### Requirement: 顶栏层条件表与动作去向

顶栏层条件、文案骨架与动作 SHALL 照下表，MUST NOT 自行增删：

| 序 | 条件 | 文案骨架 | 动作 |
|---|---|---|---|
| 1 | `feeds.total === 0` | 空库：整条线在等第一个订阅源 | 添加订阅源 |
| 2 | `analysis_paused === true`（仅用户手动暂停意图） | 分析已暂停：③④ 不接活，② 抓取仍在跑 | 恢复分析 |
| 3 | `boards.length === 0 && tag.completed > 0` | 标签打出来 N 篇，还没有版块接住 | 去建版块 |
| 4 | `boards.length > 0 && !report.latest` | 版块有了，还没成过一次稿 | 生成日报 |
| 5 | `report.latest && !report.today`（出过报、但今天还没出） | 今天还没日报；最近一期 X | 看日报 |
| — | 其它 | 顶栏态势段不出现 | — |

动作去向：「添加订阅源」→ 现有添加订阅源入口（与 `FeedEmptyGuide` 同一对话框，实现时核）；「恢复分析」→ 现有恢复分析动作（`analysis-pause-control`）；「去建版块」→ 叙事工坊 `/tags` 的添加版块入口（实现时核）；「生成日报」/「补填」→ 现有手动生成 / 补填入口（`daily-report-interface`，含双队列门槛与二次确认），首页 MUST NOT 另造绕过门槛的写路径，是跳转还是就地复用实现时核；「看日报」→ 打开日报阅读层并定位到最近一期。以上全是用户主动动作。

#### Scenario: 空库
- **GIVEN** `feeds.total === 0`
- **WHEN** 首页渲染
- **THEN** 顶栏出现「空库：整条线在等第一个订阅源」+「添加订阅源」，为异常态

#### Scenario: 手动暂停
- **GIVEN** `analysis_paused === true`
- **WHEN** 首页渲染
- **THEN** 顶栏出现「分析已暂停：③④ 不接活，② 抓取仍在跑」+「恢复分析」

#### Scenario: 没版块 / 没成过稿 / 今天还没日报
- **GIVEN** 分别满足表中第 3 / 4 / 5 行条件
- **WHEN** 首页渲染
- **THEN** 顶栏分别出现「标签打出来 N 篇，还没有版块接住」+「去建版块」、「版块有了，还没成过一次稿」+「生成日报」、「今天还没日报；最近一期 X」+「看日报」

### Requirement: 诊断两层归属：站点层只挂徽章

站点层承载**能挂到具体站**的问题，结果是「哪站打标 + 小卡因果句 + 完整卡动作」，可多站同时命中；条件与文案骨架照 `panel-data-binding.md`，MUST NOT 自行增删。

#### Scenario: 多站同时命中
- **GIVEN** ③ 引擎不可达、① 有源报错、② 正文补全失败同时成立
- **WHEN** 首页渲染
- **THEN** ③①② 三个徽章同时琥珀底，各自的小卡因果句与完整卡动作独立给出

### Requirement: 站点层条件表与动作去向

站点层条件、因果句与动作 SHALL 照下表，MUST NOT 自行增删：

| 站 | 条件 | 小卡因果句 | 完整卡动作 |
|---|---|---|---|
| ③ 打标车间 | `topic_tagging` 不可达 | 引擎不可达 · 打标停摆，N 篇只增不减（N 单位 = 文章） | 去配 AI |
| ④ 向量炉 | `embedding` 不可达 | 引擎不可达 · 停摆，N 标签只增不减（N 单位 = 标签） | 去配 AI |
| ③ 打标车间 | `tag.failed > 0` | N 篇打标失败，等重试 | 看队列 |
| ③ 打标车间 | `tag.pending > 200` | 卡在 ③：N 篇排队、M 在岗 | 看队列 |
| ① 信源港 | `feeds.errors > 0` | N 个源抓取报错 | 看信源 |
| ② 抓取码头 | `content.failed > 0` | 正文补全 N 篇失败，维护任务会自动重试 | 看队列 |
| ② 抓取码头 | `articles.unarchived === 0 && feeds.total > 0` | 等首批 / N 个源报错，② 空转中 | 看信源 |
| ⑨ 订阅咨询处 | `feed_discovery` 不可达 | 发现引擎不可达，刷新 / 问答会失败 | 去配 AI |

引擎可达性按 `poll.ai_health_routes[]` 的 capability 判（③ `topic_tagging`、④ `embedding`、⑨ `feed_discovery`）；不可达时该站 SHALL 打「引擎不可达」标，MUST NOT 显示成空闲。动作去向：「看队列」③ → `/settings?section=runtime-status&tab=queues&queue=tag`，④ → 同页 `queue=embedding`，② → `/settings?section=runtime-status&tab=schedulers`（正文补全面板内嵌处）；「看信源」→ 订阅源设置（`/settings?section=feeds`，实现时核）；「去配 AI」见「『去配 AI』去向带降级」。

#### Scenario: 引擎不可达打在三站
- **GIVEN** `topic_tagging` / `embedding` / `feed_discovery` 三条 capability 均不可达
- **WHEN** 首页渲染
- **THEN** ③④⑨ 徽章琥珀底；hover 各站小卡顶部出现对应因果句；点开的完整卡有「去配 AI」

#### Scenario: 源报错与补全失败
- **GIVEN** `feeds.errors > 0` 且 `content.failed > 0`
- **WHEN** hover ① 与 ②
- **THEN** ① 小卡顶部「N 个源抓取报错」、完整卡有「看信源」；② 小卡顶部「正文补全 N 篇失败，维护任务会自动重试」、完整卡有「看队列」

#### Scenario: 空转
- **GIVEN** `articles.unarchived === 0 && feeds.total > 0`
- **WHEN** hover ②
- **THEN** 小卡顶部「等首批 / N 个源报错，② 空转中」，完整卡有「看信源」

### Requirement: 节点停机判定独立于诊断归属

③④ 节点画成 `off` / `degraded` 的判据 SHALL 是 `analysis_paused || !ai_healthy`，MUST NOT 只看 `analysis_paused`（实测 `analysis_paused=false` 但 AI 健康维度确实拦住任务、活已停）。该判据只回答「活有没有停」，只用于 ③④ 的节点停机态；诊断归属回答「这件事该挂在哪」（AI 不可达挂 ③④⑨ 徽章、手动暂停挂顶栏），两者 MUST NOT 混用。

节点 8/9 态视觉、工人 / 货箱换算、边状态在一版为**设计保留、零实现**：原型里的工人 / 货箱 / 读者 / 泳道牌数量是风格化示意，MUST NOT 当成或宣称为实时业务数据，MUST NOT 按真实队列换算。

#### Scenario: 只看暂停会误判
- **GIVEN** `analysis_paused=false` 且 `ai_healthy=false`
- **WHEN** 计算 ③④ 节点停机态
- **THEN** 判定为停机；同时站点层按 capability 给 ③④⑨ 打「引擎不可达」标，顶栏态势段不出现（无全局问题）

### Requirement: hover 小卡是纯预览

仅 ①②③④⑤⑦⑧⑩ 有 hover 小卡（⑥⑨ 无面板）。悬停站体 → 贴着该站徽章出现小卡，内容 = 状态标 + 主数字 + ≤3 项副行，MUST NOT 重复编号与站名；出问题的站顶部另有一句因果（站点层文案）。小卡 MUST NOT 带任何按钮或可点击动作（**0 按钮**），鼠标离开即收。主数字回答「现在要不要我管」，不是「有多少」；能读的话优先于数字。

#### Scenario: 小卡按钮数为零
- **WHEN** 对小卡模板执行 `grep -c -E '<button|role="button"'`
- **THEN** 结果为 0

#### Scenario: 不出问题的站无因果句
- **GIVEN** 站点层对该站无命中
- **WHEN** hover 该站
- **THEN** 小卡只有状态标 + 主数字 + 副行，顶部没有因果句

### Requirement: 点站完整卡 = 数字 + 一句话状态 + 动作

单击 ①②③④⑤⑦⑧⑩ 站体 → 展开完整卡。完整卡不是模态、MUST NOT 加全屏遮罩；内容 = 拿得到的数字 + 一句话状态 + 动作；**每个出问题的站都有对应动作**（去配 AI / 看队列 / 看信源），无问题的站按 v3 逐站字段展示。指定动作：① 「阅读全部文章」→ 三栏阅读层；⑧ 头条「进详情」→ 日报阅读层定位、「补填入口」；⑦ 每行进叙事工坊 + 底部「进叙事工坊」；⑩ 站体直接打开日报阅读层（无完整卡）。高卡在 1440×900 下内部滚动（用户接受），MUST NOT 压徽章与顶栏控制条。逐站字段以 `panel-data-binding.md` v3 为唯一需求源。

所有动作 MUST 只在完整卡与 ⑥⑨ 弹窗里；站体 / 卡片交互 MUST NOT **自动**触发抓取 / 打标 / 成稿或其它写操作。

#### Scenario: 每个出问题的站都有动作
- **GIVEN** 站点层命中任一站
- **WHEN** 点开该站完整卡
- **THEN** 完整卡里出现该站对应的动作按钮（去配 AI / 看队列 / 看信源）

#### Scenario: 完整卡不是模态
- **WHEN** 用户点开任一站完整卡
- **THEN** 地图不出现全屏遮罩，用户仍可拖拽镜头；拖拽 / 缩放后卡片仍锚定原建筑

### Requirement: 「去配 AI」去向带降级

「去配 AI」SHALL 按降级顺序决定去向：优先去 **AI 供应商**（`/settings?section=ai-providers`）；若供应商都配好、问题出在没有可用路由，再去 **能力路由**（`/settings?section=capability-routes`）。判据：`poll.ai_health_routes[]` 里对应 capability **没有任何 route** → 能力路由；**有 route 但模型不可达** → AI 供应商。首页只负责跳转，MUST NOT 在首页改配置。两条 settings 路由实现时核。

#### Scenario: 无 route 去能力路由
- **GIVEN** `ai_health_routes[]` 里 `topic_tagging` 没有任何 route
- **WHEN** 用户在 ③ 完整卡点「去配 AI」
- **THEN** 跳到 `/settings?section=capability-routes`

#### Scenario: 有 route 不可达去 AI 供应商
- **GIVEN** `ai_health_routes[]` 里 `embedding` 有 route 但 `reachable=false`
- **WHEN** 用户在 ④ 完整卡点「去配 AI」
- **THEN** 跳到 `/settings?section=ai-providers`

### Requirement: 卡面文案纪律

- **拿不到的项不列**：卡上 MUST NOT 出现「—」占位或「未知」行，MUST NOT 填 0 或估算；缺口只在 `home-pipeline-data` 登记，不占 UI 行。
- **卡上不出现技术字**：字段名（如 `attempt_count`、`cluster_label`）、判据公式（如 `analysis_paused || !ai_healthy`）、端点名、字段路径、「夹具 / 实测 / 未接接口」注释 MUST NOT 出现在卡、弹窗与阅读层的用户可见文案里——这些是写给实现者的。
- 口径标注每条 **≤10 字**、用人话（「单位 = 文章」「近 7 天」「全部未探活」）；覆盖率 ≠ 健康率，拿得到的覆盖率 MUST 带事实标注（「全部未探活」），MUST NOT 写成「100% 健康」。
- 卡底只留一行「数据截至 …」（接线后取 `poll.server_time`）。

#### Scenario: 卡面无技术字
- **WHEN** 对卡 / 弹窗 / 阅读层的模板与文案文件执行 `grep -c -E 'attempt_count|cluster_label|analysis_paused|ai_healthy|/api/|board-hit-stats|ai_health_routes'`
- **THEN** 结果为 0

#### Scenario: 卡面无「—」与夹具字样
- **WHEN** 对小卡 / 完整卡模板执行 `grep -c '—'` 与 `grep -c -E '夹具|实测|未接接口|fixture'`
- **THEN** 均为 0

### Requirement: 面板放置与避让

DOM 面板与徽章坐标 SHALL 每帧由该站建筑锚点的 `camera.project()` 计算；相机拖动、缩放、昼夜切换 MUST NOT 改变归属。避让优先级：**站名徽章 > 卡片**。徽章互不压字、不压顶栏控制条；hover 小卡贴着徽章出；完整卡优先贴近对应站体，**允许压住部分站体**，但 MUST NOT 压住任何徽章、其他卡片、顶栏控制条、时钟或可操作控件；不要求换到空地，不使用长引线。空间不足时在安全区内换边 / 错层，仍放不下则收成小卡或跳过副行；MUST NOT 压字或压顶栏。多卡 MUST NOT 互相覆盖，同一时刻只允许一个小卡或一个完整卡，切换站时先关旧卡再定位新卡。

#### Scenario: 完整卡可压站体不压徽章
- **WHEN** 用户点开一站完整卡且站位靠近其他站
- **THEN** 卡片可盖住部分建筑，但不盖住任何徽章、其他卡片与顶栏控制条

#### Scenario: 同一时刻只有一张卡
- **WHEN** 用户从 A 站完整卡切到 B 站
- **THEN** A 卡先关闭，再出现 B 卡

### Requirement: ⑥⑨ 功能弹窗与引擎未配置横幅

⑥ 站内搜索、⑨ 探索订阅源 SHALL **不做面板**（无 hover 小卡、无完整卡）；点站体打开**居中功能弹窗**（⑥ 搜索弹窗 / ⑨ 发现弹窗），允许地图压暗但保持可见，MUST NOT 变成整页跳转或全屏遮罩。Esc 关闭，关闭后焦点回归触发站体；键盘可完成打开 / 关闭。这是「站体面板不弹模态」的明确例外。

引擎未配置时弹窗**顶部 SHALL 有一条状态横幅 + 「去配 AI」**，MUST NOT 只置灰按钮：⑨「发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览」；⑥「语义搜索未配置，仅关键词可用」。引擎可达时横幅隐藏。⑨ 弹窗内容：待定推荐前 3 条（源标识 `namespace/path` 或 `feed_url` · 一句理由 · 归属版块 · 分数，标「按入选时间排序，非最相关」）· 候选目录数（标「全部未探活」）；MUST NOT 把未探活显示成健康。

#### Scenario: 引擎未配置横幅
- **GIVEN** `feed_discovery` 不可达、语义搜索未配置
- **WHEN** 用户分别点开 ⑨ 与 ⑥
- **THEN** ⑨ 顶部横幅「发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览」+「去配 AI」；⑥ 顶部横幅「语义搜索未配置，仅关键词可用」+「去配 AI」

#### Scenario: 引擎可达时横幅隐藏
- **GIVEN** 对应 capability 可达
- **WHEN** 用户点开弹窗
- **THEN** 顶部无横幅

#### Scenario: Esc 与焦点回归
- **WHEN** 用户按 Esc 关闭弹窗
- **THEN** 弹窗关闭，焦点回到触发的站体

### Requirement: 三栏阅读层：容器与入口

原始文章三栏阅读的家 SHALL 是 ① 信源港（供给侧）。三栏阅读层是**首页内全视口内嵌页**：地图退到背景；高度 = `100dvh` − 顶栏控制条，顶栏控制条保留；**三栏各自内滚、页面级不滚**。入口三个且打开同一层：① 站体、① 完整卡「阅读全部文章」、顶栏「文章」图标。

阅读层 SHALL 复用 `FeedLayoutShell` 的内部组件（侧栏 / 列表 / 正文视图，名称实现时核），结构与尺寸照现有阅读器（左栏默认 256px 可拖宽 200–500 / 折叠 48px，中栏 320px，阅读列最大 840px，实现时核），**内部不改**；三栏阅读的既有能力零损失。MUST NOT 新建 `/articles` 路由。

#### Scenario: 三个入口同一层
- **WHEN** 用户分别从 ① 站体、① 完整卡「阅读全部文章」、顶栏「文章」图标进入
- **THEN** 打开的是同一个三栏阅读层；地址栏仍是 `/`，不存在 `/articles`

#### Scenario: 页面级不滚
- **WHEN** 三栏阅读层打开
- **THEN** 层高 = `100dvh` − 控制条；各栏内部可滚，页面本身不出现滚动条

### Requirement: 三栏阅读层：左栏信息架构与工具栏

左栏 SHALL 按「全部｜收藏」分段筛选（维度，与文件夹 / 源选中并存）→ 文件夹（含「未分类」）一级菜单 → 点文件夹后**左栏整体换成只有 feed 的二级列表**（‹ 返回文件夹 + 文件夹名 + N 个源）→ 关注标签小节保留。叙事工坊 / 发现 / 搜索三个跳转项在首页阅读层里 SHALL 省略（地图上有对应站 ⑦⑨⑥）。

中栏头部 SHALL 加刷新图标（阅读层里没有全局顶栏）。右栏正文顶部工具栏照现有：源名 + 标题｜上下篇 / 视图切换 / 收藏 / 全屏 / 打开原文 / 处理状态菜单。

#### Scenario: 左栏两级
- **WHEN** 用户点某个文件夹
- **THEN** 左栏整体换成该文件夹的 feed 列表（‹ 返回 + 文件夹名 + N 个源）；点 ‹ 回到文件夹一级

#### Scenario: 三个跳转项不出现
- **WHEN** 三栏阅读层打开
- **THEN** 左栏不出现叙事工坊 / 发现订阅源 / 文章搜索三项

### Requirement: 三栏阅读层：重新打标

三栏阅读层的文章行 ⋯ 菜单与正文工具栏的状态菜单里 SHALL 都有「重新打标」，走现有 `retag` 能力（`useArticlesApi.retag`，实现时核）。在首页阅读层里触发它是**用户主动动作**，不违反首页只读（只读指不自动触发）。

#### Scenario: 两处都有重新打标
- **WHEN** 用户打开文章行 ⋯ 菜单与正文工具栏的状态菜单
- **THEN** 两处都能找到「重新打标」，点击后走现有 retag 链路

### Requirement: 双主题与控制条同色

**地图不跟产品主题，但两个阅读层跟**：三栏阅读层与日报阅读层 SHALL 支持 editorial / dark 双主题（照产品两套 token，`useTheme` / `data-theme`），并自带主题切换；切换时地图配色 MUST NOT 变化。阅读层打开时，顶栏控制条 SHALL 切成与阅读层当前主题同色（editorial 为米色底），时间轴与图标保留；阅读层关闭后控制条恢复随地图昼夜变色。

#### Scenario: 阅读层打开时控制条同色
- **WHEN** 用户在 editorial 主题下打开三栏阅读层
- **THEN** 顶栏控制条变为米色底、与阅读层一致；关闭后恢复随地图昼夜变色

#### Scenario: 阅读层切主题地图不变
- **WHEN** 用户在阅读层里切到 dark
- **THEN** 阅读层换 token；地图场景配色不变

### Requirement: 手机端阅读层

`<768px` 下三栏阅读层 SHALL 单栏「列表 ↔ 正文」互斥（按现有 `FeedLayoutShell` 规则，含返回条）；**文件夹入口走汉堡菜单抽屉**（照现有 `AppSidebarDrawer`，`min(80vw,320px)`）。阅读层在 375px 下 SHALL 不破版。原型阶段不画，实现时照现有做法补。

#### Scenario: 文件夹走抽屉
- **GIVEN** 390×844 视口
- **WHEN** 用户打开三栏阅读层并点汉堡
- **THEN** 文件夹 / 源列表以抽屉呈现（宽约 `min(80vw,320px)`），列表与正文单栏互斥

### Requirement: 日报阅读层复用现有日报界面

⑩ 读者阅览室 SHALL 读**日报**，不读原始文章流。点 ⑩ 站体打开**日报阅读层**：首页内全视口内嵌层，**复用现有日报界面**（`/tags/:boardId/:date` 的 `DailyReportDeskShell` / `DailyReportReader` / `SectionDrawer`，名称实现时核），桌面 + 分节抽屉；与三栏阅读层同一容器规则（高度 = `100dvh` − 控制条、各自内滚、控制条同色、双主题）。MUST NOT 新造「精简日报阅读台」或「版块列表｜分节/线索｜叙事+原文」的新结构。⑩ 小卡 / 完整卡不列阅读行为统计（无时间窗）。

#### Scenario: 不出现精简阅读台
- **WHEN** 用户点 ⑩ 站体
- **THEN** 打开的是现有日报界面（桌面 + 分节抽屉），页面上不存在「精简日报阅读台」字样或新造的三栏叙事结构

### Requirement: ⑧ 头条「进详情」定位到该板该期

⑧ 日报社完整卡 SHALL 展示热度 top3 头条（版块 · 头条一句话 · 日期 · 关注档位，取自 `/semantic-boards/overview` 服务端已排序的前 3 行，见 `home-pipeline-data`），每条「进详情」SHALL 打开日报阅读层并定位到**该版块与该期日期**（头条自带日期，各板可能滞后），MUST NOT 跳到原始文章流。末行 SHALL 有「近 7 天缺口 N 份」+「补填入口」（去向见「诊断两层归属：顶栏层」）。小卡报「最近一期 X · N/12 板有报 · 今天 21:00 出报 / 正在生成 / 今天未出」，MUST NOT 写「今日 N/12」；「今天没出 / 今天无料 / 生成失败」分不清时只写「今天未出报（21:00 生成）」。

#### Scenario: 进详情定位
- **GIVEN** top3 某行为版块 B、日期 D
- **WHEN** 用户点该行「进详情」
- **THEN** 日报阅读层打开并定位到版块 B 的 D 期日报

#### Scenario: 小卡不写今日
- **WHEN** hover ⑧
- **THEN** 小卡写「最近一期 X」，不出现「今日 N/12」

### Requirement: ⑦ 版块行进叙事工坊

⑦ 版块区完整卡 SHALL 展示 12 板行（挂载数 · 关注档位 · 日报日期 · 滞后标记），MUST NOT 显示头条（头条归 ⑧）；只取 `status=active`。**每行可点 → 叙事工坊**（`/tags`，现有 `BoardRadarView`；带 `?board=` 定位更好，现有路由是否支持实现时核）；底部再加「进叙事工坊」按钮。原「抽屉 12 版块 → /tags/:boardId」作废。

#### Scenario: 每行可点
- **WHEN** 用户点 ⑦ 完整卡的任一版块行
- **THEN** 跳到 `/tags`（带定位更好），底部另有「进叙事工坊」按钮

### Requirement: 首页只读边界

首页**只读 = 不自动触发**：任何地图 / 卡片 / 弹窗交互 MUST NOT **自动**触发抓取 / 打标 / 向量计算 / 日报生成或其它写操作。用户主动的「暂停 · 恢复分析」「重新打标」与跳转去配置页、跳去现有生成 / 补填入口不在此列。首页 MUST NOT 改配置（只跳）。

#### Scenario: 地图交互不触发任务
- **WHEN** 用户 hover / 点站 / 拖拽 / 开关弹窗 / 打开阅读层
- **THEN** 不发出任何抓取、打标、向量或日报生成请求

#### Scenario: 用户主动动作允许
- **WHEN** 用户点「重新打标」或「暂停 · 恢复分析」
- **THEN** 走现有链路执行，属用户主动动作

### Requirement: 新手指引：14 步与顺序，不自动播放

顶栏 SHALL 有「新手指引」按钮。点击后按顺序高亮介绍首页组件，**共 14 步**（与原型 `ui-prototype/coastal-daynight-panels/` 的 `TOUR_STEPS` 一致）：① 身份（这是首页脉络地图）→ ② 时间轴（拖动看一天的昼夜变化）→ ③–⑦ 图标组逐个（设置 / 通知 / 暂停·恢复分析 / 文章 / 新手指引）→ ⑧ ① 徽章（每栋楼是一个站）→ ⑨ 数据流连线（文章沿管线变成日报）→ ⑩ hover / 点击区别 → ⑪ ⑥⑨ 弹窗（点击打开弹窗）→ ⑫ 三栏阅读入口（原始文章从这里读）→ ⑬ ⑩ 日报阅读层（日报从这里读）→ ⑭ 结束（随时再看一遍）。指引 MUST NOT 自动播放（首次访问不弹），只能由用户点击按钮开始。

#### Scenario: 不自动播放
- **WHEN** 用户首次打开 `/`
- **THEN** 不弹指引，直接用当前画面

#### Scenario: 14 步按序
- **WHEN** 用户点「新手指引」并连续点「下一步」
- **THEN** 依次出现上述 14 步，计数显示「n / 14」，第 14 步按钮为「完成」

### Requirement: 新手指引：控件、结束与焦点回归

控件为上一步 / 跳过 / 下一步（末步「完成」）+ 说明卡「×」。Esc、跳过、「×」或完成后指引结束、遮罩撤下，焦点回到「新手指引」按钮（或触发前的焦点元素）。遮罩 SHALL NOT 拦截地图交互（原型 `pointer-events: none`）：目标不在画面内时说明卡提示「目标不在当前画面，可拖动地图寻找」，用户可拖动地图；点说明卡外的地图 SHALL NOT 结束指引；有弹窗打开时 Esc 先关弹窗。逐步契约同时落在 `user-onboarding` 的 MODIFIED 条目。

#### Scenario: 不自动播放
- **WHEN** 用户首次打开 `/`
- **THEN** 不弹指引，直接用当前画面

#### Scenario: 焦点回归
- **WHEN** 用户按 Esc、点跳过或完成最后一步
- **THEN** 指引结束，遮罩撤下，焦点回到「新手指引」按钮

#### Scenario: 指引中仍可拖地图
- **GIVEN** 某步目标不在当前画面
- **WHEN** 用户拖动地图寻找目标
- **THEN** 拖动生效、指引不结束；说明卡提示「目标不在当前画面，可拖动地图寻找」

### Requirement: 新手指引不用 driver.js

新手指引 SHALL 以 DOM 挖洞遮罩 + 说明卡实现，MUST NOT 使用 driver.js，MUST NOT 经 `useOnboarding` 启动；首页入口 SHALL NOT 引用二者。

#### Scenario: 不用 driver.js
- **WHEN** 对首页入口执行 `grep -c -E 'driver\.js|useOnboarding'`
- **THEN** 结果为 0

### Requirement: 路由

`/` SHALL 渲染地图页。MUST NOT 新建 `/articles` 路由——原始文章阅读只在首页内三栏阅读层。旧书签 `/` 落到地图页，由 ① 站体 / ① 完整卡 / 顶栏「文章」三个显式入口与新手指引兜底。`useOnboarding` 与 driver.js 在首页的调用点 SHALL 退役（driver.js 依赖是否整体移除留到实现阶段核对；tags / settings 两个 tour 不在本 change 范围）。

#### Scenario: 不存在 /articles
- **WHEN** 用户访问 `/articles`
- **THEN** 不是本 change 新建的页面（沿用 Nuxt 默认 404 行为）

### Requirement: 降级

WebGL 不可用或 three.js 加载失败时，站名徽章、今日态势、面板、⑥⑨ 弹窗与两个阅读层 SHALL 仍可用，只是没有 3D 场景。`<768px` SHALL 不渲染 3D 画布、走单栏阅读壳（真实 `FeedLayoutShell`），MUST NOT 以隐藏站信息冒充完整地图。`prefers-reduced-motion: reduce` 下 SHALL 停止非必要相机与场景动画，时间轴仍可操作，徽章、今日态势、面板数字与状态 MUST 照常显示，新手指引不自动播放。

#### Scenario: 无 WebGL
- **GIVEN** 浏览器不支持 WebGL
- **WHEN** 用户打开 `/`
- **THEN** 顶栏、10 个徽章、面板与阅读层可用；控制台无未捕获错误

#### Scenario: 窄屏无画布
- **GIVEN** 375×667 / 390×844
- **WHEN** 用户打开 `/`
- **THEN** 页面无 canvas，走单栏阅读壳，无破版

#### Scenario: reduced-motion 保留数字与状态
- **GIVEN** `prefers-reduced-motion: reduce`
- **WHEN** 用户打开 `/` 并 hover / 点站
- **THEN** 徽章打标、今日态势、面板数字与状态照常显示
