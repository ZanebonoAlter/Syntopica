<!-- domain: home-pipeline -->
# home-pipeline-data Specification

## Purpose

首页脉络地图的取数与降级口径：各阶段数字、两条队列、引擎可达性、日报日程与接口失败分别从哪里取、缺失时怎么降级，保证首页只在既有 `/api/poll` 节拍内拿数，拿不到的不猜、不填 0。行为契约见 `home-pipeline-map`。

## Requirements

### Requirement: 轮询复用 usePollBundle，不新开端点

首页地图的常驻状态数据（调度器状态、标签 / 向量队列计数、`analysis_paused`、`ai_healthy`、`ai_health_routes[]`、通知未读）SHALL 复用现有 `usePollBundle`（只拉 `GET /api/poll`，无缓存，实测 7ms / 9.5KB）：节奏 idle 30s / recent 15s / hot 5s，**60s 内 ≤4 次**硬预算；页面隐藏时停、恢复即对账；失败指数退避并**保留旧值不清零**。首页 MUST NOT 为任何数据新开周期性请求，MUST NOT 新开 5s 轮询，MUST NOT 改动现有节奏。复用 MUST 调 `ensureStarted()`，从既有 `useState` 键读值（`ai_health_routes` 已解析进 `scheduler:ai-health-routes`，此前无人消费，地图直接接，零新请求）。

地图的连续运动由前端按时间插值；数据更新是跳变的，MUST NOT 用轮询去模拟连续变化。

#### Scenario: 首页只打一个轮询端点
- **WHEN** 用户停在 `/` 超过 1 分钟
- **THEN** 周期性请求只有 `GET /api/poll`，60s 内不超过 4 次；`board-hit-stats` / `content-completion/overview` / `daily-reports/gaps` 等贵端点不在周期请求里

#### Scenario: 轮询失败不清零
- **WHEN** 一次 `GET /api/poll` 失败
- **THEN** 队列计数、引擎可达性等保留上一次已知值，按退避间隔重试

### Requirement: 首屏不重拉 feeds / categories

首屏 SHALL NOT 重拉 feeds / categories——`app.vue` 启动闸 `apiStore.initialize()` 已拉（feeds `per_page=10000` + categories），地图直接读 store。

#### Scenario: 首屏不重拉 feeds
- **WHEN** 用户打开 `/`
- **THEN** 不发出第二份 `/feeds` 请求；feeds / categories 来自 `apiStore.initialize()` 已有数据

### Requirement: 一次性只读拉取与贵端点预算

除 poll 与首屏已有的 feeds / categories 外，首页数据为**一次性只读拉取**，贵端点首屏各拉一次或懒加载（打开对应弹窗 / 完整卡时）。已知成本：`/semantic-boards/overview` 60–100ms / 10KB（⑦⑧⑩ 共用）；`/semantic-boards` 67ms（⑦ `enrichment_enabled` 唯一来源）；`/daily-reports/today` 1.5ms / 1.6KB；`/daily-reports/gaps` 0.32–0.36s（⑧ 完整卡懒加载）；`/content-completion/overview` 0.43–0.45s（②，前端目前零封装，需新增 API 封装）；`/discovery/catalog/status` 5ms；`/annotations?page_size=1` 13ms（⑩ 页边注计数）；`/discovery/recommendations?status=pending` 114KB（⑨ 弹窗打开时才拉）。

贵端点 MUST NOT 进轮询、MUST NOT 在首屏并发齐拉：`thread-relations`（170KB / 6.4s）、`section-timeline`（345KB）、`sections/:id/lifecycle`（1.3MB）、`semantic-boards/:id/lane-dynamics`（10 板 ≈500KB）、`/auxiliary-labels/clusters`（实测 120s 超时，**绝对不碰**）。

**首屏快照不得整场冻结**：轻量快照（`/semantic-boards/overview`、`/semantic-boards`、`/daily-reports/today`、`/articles/stats`、`/feeds/ingest-stats`、`/feeds/board-hit-stats`、`/content-completion/overview`、`/discovery/catalog/status`、`/annotations?page_size=1`）SHALL 随**既有 `/api/poll` 节拍**重拉，MUST NOT 新开定时器、MUST NOT 引入第二个轮询源。重拉 MUST 带节流（同一 poll 周期内每端点至多一次）与失败降级（失败保留上一份快照并在卡底标「数据截至」）。**贵端点清单与懒加载规则不变**：上列贵端点仍只在打开对应弹窗 / 完整卡 / drawer 时拉，MUST NOT 因 poll 节拍而进轮询。

卡底「数据截至」SHALL 取 `poll.server_time`（poll 未对账时取最近一次成功快照时刻），MUST NOT 固定写页面加载时刻。

#### Scenario: 快照随 poll 节拍刷新

- **GIVEN** 用户打开首页后停留 30 分钟，其间 `/api/poll` 到达多次
- **WHEN** 用户点开 ⑧ 完整卡
- **THEN** 卡上的最近一期 / 今天出报状态来自最近一次 poll 节拍重拉的快照，不是页面加载时的快照；卡底「数据截至」等于 `poll.server_time`

#### Scenario: 不新开轮询

- **WHEN** 首页运行
- **THEN** 除既有 `/api/poll` 外不出现第二个定时拉取源；重拉只在 poll 到达时触发，且同一周期内每端点至多一次

#### Scenario: 重拉失败保留上一份

- **GIVEN** 某次重拉 `/semantic-boards/overview` 失败
- **WHEN** 用户查看前景坞 ③ 版块阶段
- **THEN** 显示上一份快照的数据并标「数据截至 …」；不填 0、不写占位横线、不显示「读取失败」覆盖旧数据（除非从未成功过）

#### Scenario: 推荐列表懒加载

- **WHEN** 用户打开 ⑨ 弹窗
- **THEN** 此时才请求 `/discovery/recommendations?status=pending`，并按接口返回顺序（`created_at DESC`，即入选时间）取前 3 条、MUST NOT 按分数二次排序，卡片上标「按入选时间排序，非最相关」（与已批原型一致）

#### Scenario: 贵端点不碰

- **WHEN** 用户在首页停留并打开所有站的面板与弹窗
- **THEN** 不发出对 `thread-relations` / `section-timeline` / `sections/:id/lifecycle` / `lane-dynamics` / `auxiliary-labels/clusters` 的请求

### Requirement: GET /api/feeds/ingest-stats 端点契约

后端 SHALL 新增 `GET /api/feeds/ingest-stats?hours=24`：按 feed 聚合**时间窗内入库篇数**，供 ② 抓取码头完整卡「每个源近 24h 入库」与小卡「近 24h 入库 N 篇 · 来自 M 个源」使用。`hours` 缺省 24；取值范围与非法值处理实现时核（建议白名单，避免被当成任意时间窗扫描器）。返回 SHALL 按 feed 给出计数与窗口小时数，具体字段名实现时核；前端转换 MUST 只在 API 模块 / `useApiStore` 完成（id 字符串化、字段 camelCase），组件层不得散落映射。只读聚合，MUST NOT 写任何表。

端点未接线前，② 的「近 24h 入库」行 SHALL 不列，MUST NOT 用 `pub_date` 口径或全历史 `article_count` 冒充。

#### Scenario: 端点未接时该行不列
- **WHEN** 首页尚未接 `ingest-stats`
- **THEN** ② 完整卡不出现「近 24h 入库」行，也不出现用其它口径顶替的数字

### Requirement: ingest-stats 口径：created_at、Go 侧时间窗、不过滤 archived

- 时间列 SHALL 是 `articles.created_at`（入库时刻），MUST NOT 用 `pub_date`——`/articles?start_date=` 是 `pub_date` 口径且凌晨归零，当「今日入库」语义不成立。
- 时间窗下界 SHALL 在 **Go 侧**计算（`now − hours`），MUST NOT 依赖 DB 隐式时区的 `DATE()`（DSN 未显式带 TimeZone）。
- SHALL **不过滤 `archived`**：`CleanupOldArticles` 会把「pub_date 老但今天才入库」的文章立刻归档，一过滤就漏算（`article-retention` 已登记该例外）。

#### Scenario: 立即归档的文章仍计入
- **GIVEN** 某文章 `pub_date` 是 30 天前、`created_at` 是 10 分钟前，且已被清理任务归档
- **WHEN** 请求 `GET /api/feeds/ingest-stats?hours=24`
- **THEN** 该文章计入其 feed 的近 24h 入库数

#### Scenario: 不用 pub_date
- **GIVEN** 某文章 `pub_date` 是今天、`created_at` 是 3 天前
- **WHEN** 请求 `GET /api/feeds/ingest-stats?hours=24`
- **THEN** 该文章不计入

### Requirement: articles.created_at 索引用事务外迁移

`articles.created_at` 当前无索引。本 change SHALL 新增索引 `idx_articles_created_at`（`articles(created_at)`），DDL MUST 用 `CREATE INDEX CONCURRENTLY IF NOT EXISTS`，迁移 MUST 声明 `RunOutsideTx: true`（`db-migration-execution` 契约），MUST NOT 包在事务里执行，部署不锁表、无需人工操作。

#### Scenario: 迁移在事务外执行
- **WHEN** 部署时跑迁移
- **THEN** `CREATE INDEX CONCURRENTLY` 成功执行（不报 SQLSTATE 25001），重复执行幂等

### Requirement: /feeds/board-hit-stats 加内存缓存

`GET /api/feeds/board-hit-stats` 实测 1.17s（7 天窗）/ 2.3s（90 天窗），口径唯一实现在 `sourcestats`（默认窗 7 天、白名单 {7,30,90}、含 archived、按文章去重）。后端 SHALL 为该端点加**进程内内存缓存，TTL 约 10 分钟**（按 window 分别缓存）；① 信源港与 ⑤ 标签库 SHALL 共用同一份数据（`window=7`）。缓存未命中时首次请求仍慢一次，属已知成本。

#### Scenario: ①⑤ 共用一次请求
- **WHEN** 用户先后打开 ① 完整卡与 hover ⑤
- **THEN** 首页只对 `/feeds/board-hit-stats?window=7` 发一次请求（10 分钟内）

### Requirement: 源列表 per_page 必须 ≥ 100

首页读取源列表（① 信源港：源总数 / 报错源 / 入板块率最低的源）SHALL 用 `apiStore` 已有的 feeds（`initialize()` 以 `per_page=10000` 拉全）；若任何路径重拉 `/feeds`，`per_page` MUST ≥ 100——后端 `Find` 不带 limit、靠切片截断，默认 `per_page=20` 会漏源（实测 31 源漏 11 个）。`feeds.article_count` 是全历史含归档（31 源之和 ≈ 全表 84.5k），MUST NOT 当首页指标。

#### Scenario: 不漏源
- **GIVEN** 库里有 31 个源
- **WHEN** 首页渲染 ① 完整卡
- **THEN** 源总数为 31，报错源逐条齐全，不出现只列 20 个的情况

### Requirement: 队列量纲与 embedding 段缺失

`tag_queue` 单位 = **文章**，`embedding_queue` 单位 = **标签**；面板 MUST 分别标注量纲（「单位 = 文章」「单位 = 标签」），MUST NOT 把两个 pending 相加或混用。`completed_today` 按 `created_at` 与服务器本地日界计算（不是 `completed_at`）。

`embedding_queue` 段可能缺失（前端 `ready=false`）：缺失时该行 SHALL 不列，MUST NOT 断言「已清空」，MUST NOT 显示 0。③④ worker 并发 10 / 4 是硬编码设计值、拿不到实测，MUST NOT 列在卡上。

#### Scenario: embedding 未知不当零
- **GIVEN** poll 响应缺 `embedding_queue`
- **WHEN** hover ④
- **THEN** 小卡不出现「向量排队」行；不出现 0 或「已清空」

### Requirement: 引擎可达性判据数据源

站点层「引擎没配 / 连不上」与「去配 AI」去向 SHALL 只看 `poll.ai_health_routes[]`（字段 `route_name / capability / primary_model / vendor / reachable`），按 capability 挂站：③ `topic_tagging`、④ `embedding`、⑨ `feed_discovery`。**该 capability 没有任何 route = 没配**（文案「…引擎没配」，去向能力路由）；**有 route 但全部 `reachable=false` = 连不上**（文案「…引擎连不上」，去向 AI 供应商）；poll 未对账 = 未知，MUST NOT 打不可达标。两种状态 MUST NOT 都写成「引擎不可达」。`primary_model` / `vendor` 是配置上的主模型（只探活首位模型的 vendor），可用于阶段面板的引擎卡显示，MUST NOT 宣称为「刚才那次调用是谁跑的」。该数组缺 `error / model_kind / checked_at`，更全信息需 `GET /ai/health`——首页 MUST NOT 为此额外轮询。

`analysis_paused` 只是用户意图（`UserPaused()`）；真正拦活的是 `UserPaused || !aihealth.Healthy()`。节点停机判定 SHALL 用 `analysis_paused || !ai_healthy`，诊断归属按两层表（见 `home-pipeline-map`）。

#### Scenario: 不可达不显示成空闲
- **GIVEN** `feed_discovery` 的 route `reachable=false`
- **WHEN** 首页渲染 ⑨
- **THEN** ⑨ 徽章停摆级、弹窗顶部有横幅，文案「发现引擎连不上」；不显示成「空闲」或「无任务」

#### Scenario: 没配与连不上是两种状态
- **GIVEN** `topic_tagging` 没有任何 route、`embedding` 有 route 但 `reachable=false`
- **WHEN** 首页渲染
- **THEN** ③ 写「打标引擎没配」且「去配 AI」去能力路由；④ 写「向量引擎连不上」且「去配 AI」去供应商；两者都不写「引擎不可达」

#### Scenario: 引擎卡显示配置上的主模型
- **GIVEN** `embedding` 路由 `primary_model="qwen3-embedding"`、`vendor="qwen3-embedding"`、`reachable=true`
- **WHEN** 首页渲染 ② 打标阶段
- **THEN** 向量引擎卡显示模型短名「qwen3-embedding」与「0 排队」，不标连不上

### Requirement: ⑧ top3 头条取 overview 前 3 行

- **热度 top3 头条** SHALL 取 `GET /api/semantic-boards/overview` 返回的 `boards[]` 前 3 行——服务端已按 `attention` 降序（`finalizeRadar`，null 沉底），前端 MUST NOT 二次排序；MUST 过滤 `attention === null`（`data_unavailable`，不得当 0）且要求 `report_title` 非空（`attention=0` 的板仍可能有报告）。`report_title` = `highlights[0].title`（≤30 字，服务端已按贴题档重排），就是「该板当天头条一句话」；各板 `report_date` 可能滞后，头条 MUST 带自己的日期。`attention` 是加权线索数不是篇数，档位阈值复用 `boardRadarHelpers.ts:23-43`（≥14.5 热点 / ≥2.3 关注 / 常温 / null 不显示）。

#### Scenario: top3 不二次排序
- **WHEN** ⑧ 完整卡渲染头条
- **THEN** 取 overview 前 3 行（过滤 `attention === null` 与无 `report_title` 的行），顺序与服务端一致，每条带自己的日期

### Requirement: ⑧ 最近一期、今天未出与缺口取数

- **最近一期** = overview 各板 `report_date` 取最大；**今天是否已出** = `/daily-reports/today` 有无行。**今日态按日程判定**：前端归一 SHALL 放开 `schedulers[daily_report]` 的 `schedule_time` / `schedule_deadline` / `next_run` / `is_executing` / `last_run_summary`（`report_count` / `finished_at` / `trigger_source`）/ `database_state.last_error`，MUST NOT 再裁掉；出报时刻与兜底时刻 MUST 读 `schedule_time` / `schedule_deadline`，MUST NOT 硬编码 21:00。`/daily-reports/today` 为空时 MUST 结合时刻、`is_executing` 与两个队列的长度判成「未到点 / 等队列 / 正在成稿 / 0 板成稿 / 跑失败 / 该出没出」之一（规则见 `home-pipeline-map`「④ 日报阶段按日程判定」）；调度信息缺失且无旧值时写「读取失败」，MUST NOT 写「今日 N/12」，也 MUST NOT 把未到点写成告警。今天那次执行的事实源 = `last_run_summary` 与 `database_state.last_error`（只读；生成进度只有 WS 与 POST 409，首页不轮询）。「还有 N 分」= `next_run − poll.server_time`，随每拍 poll 重算，MUST NOT 另起定时器。
- **缺口** = `GET /api/daily-reports/gaps`（窗口 `[today-N, today-1]`，**不含今天**；`retention_days` 为窗口天数）。
- **更新时机**：`/daily-reports/today` 与 overview 的最近一期 SHALL 随既有 `/api/poll` 节拍重拉（见「一次性只读拉取与贵端点预算」），因此 21:00 之后打开或停留的首页 MUST NOT 继续显示「今天未出报」。缺口仍为懒加载（⑧ 完整卡 / ④ 日报阶段需要时才拉）。

#### Scenario: 上午不写今日

- **GIVEN** 当前 10:00、出报 21:00、兜底 23:30、`/daily-reports/today` 为空、最近一期为昨天、调度器不在执行
- **WHEN** 首页渲染
- **THEN** ④ 日报阶段写「今晚 21:00 出报」，⑧ 徽章无告警底；不出现「今日 0/12」，也不出现「今天未出报」

#### Scenario: 到点等队列不是异常

- **GIVEN** 当前 21:06、调度器 `is_executing=true`、打标排队 40、向量排队 0、今天无日报
- **WHEN** 首页渲染
- **THEN** ④ 写「等打标清空再出报（还剩 40 篇）· 最晚 23:30」；⑧ 徽章无告警底

#### Scenario: 出报后首页自动跟上

- **GIVEN** 用户 20:50 打开首页并停留到 21:10
- **WHEN** 下一次 `/api/poll` 到达并触发重拉
- **THEN** ④ 日报阶段显示今天已出报；用户无需刷新页面

#### Scenario: 缺口不含今天

- **GIVEN** 今天尚无日报、昨天缺 1 份
- **WHEN** ⑧ 完整卡渲染末行
- **THEN** 写「近 7 天缺口 1 份」，今天不计入缺口

### Requirement: ⑨ 发现取数口径

- `/discovery/recommendations?status=pending` 只认 `status` / `scope`，`?limit` / `?page` 被忽略、恒返全量（实测 114KB）：MUST NOT 进首屏与轮询，打开 ⑨ 弹窗时才拉；排序是 `created_at DESC`，前 3 条不是最相关的，卡片 MUST 标「按入选时间排序，非最相关」；卡片**没有候选名称**（`route_name` 单独看无信息量），显示「推荐的源是什么」MUST 给 `namespace/path` 或 `feed_url`。
- `/discovery/catalog/status` 的 `ok / broken` 永远是 0（死字段），真实探活在 `candidate_availability` 且无聚合端点：`total` 只能标「全部未探活」，MUST NOT 写成健康率；「上次同步时刻」拿不到，不列。
- `feed_discovery` 路由当前不可达：⑨ SHALL 打「引擎不可达」标并给弹窗横幅。

#### Scenario: 未探活不显示成健康
- **GIVEN** `catalog/status` 返回 `total=3097, unknown=3097, ok=0, broken=0`
- **WHEN** ⑨ 弹窗渲染
- **THEN** 显示「候选目录 3,097（全部未探活）」，不出现「100% 健康」或「0 失效」

### Requirement: 诚实缺口清单（一版不列）

以下数据一版拿不到，UI 上 SHALL 不列、不占行、不填 0、不估算，只在本条登记：近 24h per-feed 入库（待 `ingest-stats` 端点接线）· firecrawl 队列四态（`/tasks/status` 是死端点，`/firecrawl/status` 只有配置）· 标签总数（无只读端点且无意义）· 待定推荐 count 与 limit · 候选探活聚合 · 日报生成进度（只有 WS 与 POST 409）· 生成失败 vs 当日无料（失败不落库）· worker 池大小（tag 10 / embedding 4 / firecrawl 3 三处硬编码）· 目录上次同步时刻 · 阅读行为时间窗（`/reading-behavior/stats` 全表累计、`avg_scroll_depth` 恒 0，且只作偏好向量行为权重源，不当「最近在读」展示）。

补齐任一缺口属新需求，MUST 另开 change，不在本 change 顺手补端点。

#### Scenario: 缺口不上卡
- **WHEN** 渲染任一站的卡 / 弹窗
- **THEN** 上述十项均不出现，也不出现「—」或「未知」占位行

### Requirement: 接口失败与缺数据的降级

接口失败时 SHALL 保留旧值并标「过期」；无旧值时该项不列，MUST NOT 显示假数字。单项缺失时只缺该项，其余照常。`data_unavailable=true` 的行计数为 null，MUST NOT 渲染 0。**阶段判定的输入缺失**（poll 未对账、队列段缺失、端点失败且无旧值）时，对应阶段状态为未知：显示「读取失败」+「重试」，MUST NOT 判在流、MUST NOT 判卡住、MUST NOT 画占位进度条或把它画成满条。`getBoards`（`/semantic-boards`）返回 raw snake_case + number id，归一化 MUST 在 API 模块完成（前端 `id` 一律字符串化、字段一律 camelCase），组件层不得散落映射。

#### Scenario: 贵端点失败不影响其余
- **WHEN** `/daily-reports/gaps` 失败而其余数据正常
- **THEN** ⑧ 头条与「最近一期」照常，缺口行不列或标过期，不出现 0

#### Scenario: 向量段缺失不当成清空
- **GIVEN** `poll.data.embedding_queue` 段缺失且无旧值
- **WHEN** 首页渲染 ② 打标阶段
- **THEN** 向量引擎卡显示「没拿到」+「重试」；不显示排队 0、不画满条、④ 向量炉不判在流也不判卡住

### Requirement: 可选的 overview report_summary 列（一版不做）

`/semantic-boards/overview` 行加 `report_summary`（= `highlights[0].reason`）属可选项：该行 SQL 已查 `board_daily_reports`，加列零额外查询。**一版不做**；若后续要做，MUST 另补 `workshop-radar` delta，不在本 change 顺手改端点形状。

#### Scenario: 一版不改 overview 形状
- **WHEN** 本 change 归档
- **THEN** `GET /api/semantic-boards/overview` 响应字段与归档前一致
