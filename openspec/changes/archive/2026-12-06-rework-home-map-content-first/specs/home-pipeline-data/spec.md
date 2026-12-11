## MODIFIED Requirements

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

### Requirement: ⑧ 最近一期、今天未出与缺口取数

- **最近一期** = overview 各板 `report_date` 取最大；**今天是否已出** = `/daily-reports/today`（1.5ms）有无行。`/daily-reports/today` 空数组无法区分「没生成 / 无内容 / 失败」，上午必然为 0（21:00 生成、23:30 兜底）→ 卡上 MUST NOT 写「今日 N/12」，分不清时写「今天未出报（21:00 生成）」。
- **缺口** = `GET /api/daily-reports/gaps`（窗口 `[today-N, today-1]`，**不含今天**；`retention_days` 为窗口天数）。
- `schedulers[daily_report].database_state.total_executions` 实测 0、`last_execution_time` 为空，MUST NOT 当「上次运行」事实源；生成进度只有 WS 与 POST 409，首页不轮询。
- **更新时机**：`/daily-reports/today` 与 overview 的最近一期 SHALL 随既有 `/api/poll` 节拍重拉（见「一次性只读拉取与贵端点预算」），因此 21:00 之后打开或停留的首页 MUST NOT 继续显示「今天未出报」。缺口仍为懒加载（⑧ 完整卡 / ④ 日报阶段需要时才拉）。

#### Scenario: 上午不写今日

- **GIVEN** 当前 10:00，`/daily-reports/today` 为空，最近一期为昨天
- **WHEN** hover ⑧
- **THEN** 小卡写「最近一期 昨天 · 今天未出报（21:00 生成）」，不出现「今日 0/12」

#### Scenario: 出报后首页自动跟上

- **GIVEN** 用户 20:50 打开首页并停留到 21:10
- **WHEN** 下一次 `/api/poll` 到达并触发重拉
- **THEN** ⑧ 徽章的「今天未出报」告警消失，④ 日报阶段显示今天已出报；用户无需刷新页面

#### Scenario: 缺口不含今天

- **GIVEN** 今天尚无日报、昨天缺 1 份
- **WHEN** ⑧ 完整卡渲染末行
- **THEN** 写「近 7 天缺口 1 份」，今天不计入缺口
