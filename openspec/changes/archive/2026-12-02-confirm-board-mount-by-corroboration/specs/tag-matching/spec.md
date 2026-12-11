## Purpose

在既有 tag→board 匹配结果之上，定义文章级确认状态（confirmed / tentative）的派生口径、持久化字段、默认视图与日报排除规则，使单点巧合（单 keyword 标签 / 单 event 标签仅 1 个辅助词命中）不再直接决定文章进版块。

## ADDED Requirements

### Requirement: 文章级确认状态派生

系统 SHALL 为每个 (article, board) 可见对派生确认状态 `confirmed | tentative`，判据**只**依赖 `topic_tag_board_labels` 已有字段与新增的 `aux_hits`，MUST NOT 调用模型、MUST NOT 维护人工词表、MUST NOT 新增阈值。满足任一条件即 confirmed：

1. 该文章同时有 ≥1 个 event 类标签与 ≥1 个 keyword 类标签挂载到该版块
2. 该文章任一标签以**多锚点规则**挂载到该版块：`match_reason ∈ {composite_hit, direct_hit, hit_rate}`——这三个规则的触发条件本身就要求 ≥2 个辅助词在版块内（组合交集 / 与 composition 同记录 ≥2 且占比 ≥0.5 / 调整命中率 >0.5），不限标签类别；`max_sim` / `weighted` 是单点规则，其 `aux_hits` 数值**不**单独作为确认依据（`max_sim` 在 N=2 时两个全中即挂，「2」不是互证）
3. 该文章挂载到该版块的独立标签数 ≥ 2

`direct_hit` / `composite_hit` 作为**多锚点规则**参与条件 2；它们 SHALL NOT 作为独立于条件 1–3 之外的豁免通道（即「单标签 direct_hit 且不满足任一条件」不存在——direct_hit 本身就满足条件 2；但 `direction_mismatch=true` 的挂载仍按既有口径不计可见对）。`match_reason` 与 `aux_hits` 之间以 `match_reason` 为准：一个 `max_sim` 挂载即使 `aux_hits=2` 也 SHALL NOT 单独确认。

#### Scenario: 单 keyword 标签进 tentative

- **WHEN** 文章只有一个 keyword 标签挂载到某版块（无论 match_reason 是 max_sim 还是 direct_hit）
- **THEN** 该对的确认状态 SHALL 为 tentative

#### Scenario: 单 event 标签辅助词只命中 1 个

- **WHEN** 文章只有一个 event 标签挂载到某版块，且该挂载的 aux_hits = 1
- **THEN** 该对的确认状态 SHALL 为 tentative

#### Scenario: 单 event 标签辅助词命中 2 个

- **WHEN** 文章只有一个 event 标签挂载到某版块，且该挂载的 aux_hits ≥ 2
- **THEN** 该对的确认状态 SHALL 为 confirmed

#### Scenario: 单标签以多锚点规则挂载

- **WHEN** 文章只有一个标签（event 或 keyword）以 match_reason ∈ {composite_hit, direct_hit, hit_rate} 挂载到某版块
- **THEN** 该对的确认状态 SHALL 为 confirmed（条件 2 不限标签类别）

#### Scenario: 单标签以 max_sim 挂载且 aux_hits=2

- **WHEN** 文章只有一个 keyword 标签以 match_reason=max_sim 挂载到某版块，且该挂载的 aux_hits = 2（标签总共只有 2 个辅助词）
- **THEN** 该对的确认状态 SHALL 为 tentative（max_sim 的 2 不是多锚点互证）

#### Scenario: 单标签以 weighted 挂载

- **WHEN** 文章只有一个 event 标签以 match_reason=weighted 挂载到某版块
- **THEN** 该对的确认状态 SHALL 为 tentative，无论 aux_hits

#### Scenario: event 与 keyword 同指

- **WHEN** 文章有一个 event 标签和一个 keyword 标签都挂载到同一版块
- **THEN** 该对的确认状态 SHALL 为 confirmed，无论两者各自 aux_hits

#### Scenario: 多 keyword 标签互证

- **WHEN** 文章有 ≥2 个 keyword 标签挂载到同一版块
- **THEN** 该对的确认状态 SHALL 为 confirmed

#### Scenario: 重打标后自然转正

- **WHEN** tentative 对的文章被重新打标，新增第二个标签挂载到同一版块
- **THEN** 重跑匹配后该对确认状态 SHALL 变为 confirmed，无需显式状态迁移

### Requirement: aux_hits 持久化

`topic_tag_board_labels` SHALL 新增 `aux_hits INTEGER NOT NULL DEFAULT 0` 列，记录该 tag 在该版块下辅助词余弦 ≥ `semantic_board_match_sim_threshold` 的个数（与 `scoreSemanticBoardSimilarity` 的 hits 同源）。写入时机与 score / match_reason 一致（`replaceTopicTagBoardLabels`）。存量行 SHALL 由一次性迁移回填（纯向量计算，不调模型）。

#### Scenario: 匹配写入 aux_hits

- **WHEN** tag X 的 3 个辅助词中 2 个与版块 B 的构成标签余弦 ≥ 0.8，匹配结果写入 X→B
- **THEN** 该行 `aux_hits` SHALL 为 2

#### Scenario: 存量回填

- **WHEN** 迁移脚本对已有 `topic_tag_board_labels` 行执行回填
- **THEN** 每行 `aux_hits` SHALL 等于按当前向量重算的 hits，score / match_reason / direction_mismatch SHALL 保持不变

### Requirement: 版块文章列表默认折叠 tentative

`GET /api/semantic-boards/:id/articles` SHALL 默认只返回 confirmed 对的文章；请求带 `tentative=include` 时 SHALL 同时返回 tentative 对。响应 SHALL 新增 `tentative_count`（默认过滤时为被折叠的条数，include 时为 0）。`filtered_tags` 每项 SHALL 新增 `aux_hits` 与 `tentative`（布尔）字段。`report_status=weak` 的口径 SHALL 扩展为「无匹配标签 ∪ match_reason=max_sim ∪ tentative」。

#### Scenario: 默认视图

- **WHEN** 请求未带 `tentative` 参数
- **THEN** 响应只含 confirmed 文章，`tentative_count` = 被折叠条数

#### Scenario: 展开待确认

- **WHEN** 请求带 `tentative=include`
- **THEN** 响应含全部可见对文章，tentative 行的 `filtered_tags[].tentative` 为 true

#### Scenario: weak 过滤口径扩展
- **WHEN** 请求带 `report_status=weak`
- **THEN** 返回文章 SHALL 包含 tentative 对，无论 match_reason（完整契约见 board-api「归档口径的入日报标记与匹配证据」）
