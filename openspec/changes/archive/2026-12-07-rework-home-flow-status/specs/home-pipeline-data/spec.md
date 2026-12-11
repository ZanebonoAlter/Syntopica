## MODIFIED Requirements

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

### Requirement: 接口失败与缺数据的降级

接口失败时 SHALL 保留旧值并标「过期」；无旧值时该项不列，MUST NOT 显示假数字。单项缺失时只缺该项，其余照常。`data_unavailable=true` 的行计数为 null，MUST NOT 渲染 0。**阶段判定的输入缺失**（poll 未对账、队列段缺失、端点失败且无旧值）时，对应阶段状态为未知：显示「读取失败」+「重试」，MUST NOT 判在流、MUST NOT 判卡住、MUST NOT 画占位进度条或把它画成满条。`getBoards`（`/semantic-boards`）返回 raw snake_case + number id，归一化 MUST 在 API 模块完成（前端 `id` 一律字符串化、字段一律 camelCase），组件层不得散落映射。

#### Scenario: 贵端点失败不影响其余
- **WHEN** `/daily-reports/gaps` 失败而其余数据正常
- **THEN** ⑧ 头条与「最近一期」照常，缺口行不列或标过期，不出现 0

#### Scenario: 向量段缺失不当成清空
- **GIVEN** `poll.data.embedding_queue` 段缺失且无旧值
- **WHEN** 首页渲染 ② 打标阶段
- **THEN** 向量引擎卡显示「没拿到」+「重试」；不显示排队 0、不画满条、④ 向量炉不判在流也不判卡住
