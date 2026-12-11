## Purpose

在既有「文章级确认状态派生」上补回 **event 标签辅助词命中 ≥2** 这一条独立证据：单 event 标签以 `max_sim` / `weighted` 挂载、且 `aux_hits ≥ 2` 时判 confirmed，不再折进待确认、不再被日报排除；同时修正两条与实现矛盾的旧场景。

## MODIFIED Requirements

### Requirement: 文章级确认状态派生

系统 SHALL 为每个 (article, board) 可见对派生确认状态 `confirmed | tentative`，判据**只**依赖 `topic_tag_board_labels` 已有字段与 `aux_hits`，MUST NOT 调用模型、MUST NOT 维护人工词表、MUST NOT 新增阈值。满足任一条件即 confirmed：

1. 该文章同时有 ≥1 个 event 类标签与 ≥1 个 keyword 类标签挂载到该版块
2. 该文章任一标签以**多锚点规则**挂载到该版块：`match_reason ∈ {composite_hit, direct_hit, hit_rate}`——这三个规则的触发条件本身就要求 ≥2 个辅助词在版块内（组合交集 / 与 composition 同记录 ≥2 且占比 ≥0.5 / 调整命中率 >0.5），不限标签类别
3. 该文章挂载到该版块的独立标签数 ≥ 2
4. 该文章在本版块有 **event** 类标签以单点规则挂载（`match_reason ∈ {max_sim, weighted}`）且该挂载的 `aux_hits ≥ 2`——即该 event 标签的辅助词中有 ≥2 个不同词各自与版块辅助词余弦达到阈值，构成两份独立证据

`direct_hit` / `composite_hit` 作为**多锚点规则**参与条件 2；它们 SHALL NOT 作为独立于条件 1–4 之外的豁免通道（即「单标签 direct_hit 且不满足任一条件」不存在——direct_hit 本身就满足条件 2；但 `direction_mismatch=true` 的挂载仍按既有口径不计可见对）。

条件 4 只适用于 event 类标签：单 keyword 标签无论 `match_reason` 是 `max_sim` 还是 `weighted`，其 `aux_hits ≥ 2` 都 SHALL NOT 单独确认——keyword 标签可能只挂 2 个同义辅助词，`aux_hits=2` 只是 `max_sim` 的挂载前提、不是互证；`weighted` 是加权拼分，`aux_hits` 数值同样不单独确认 keyword 对。event 标签与 keyword 标签的 `aux_hits` 数值不得互相替代：条件 4 只认 event 行。

条件 2 与条件 4 互相独立，判定顺序不影响结果。`person` 类标签只计入条件 3，不参与条件 1 与条件 4。

#### Scenario: 单 keyword 标签进 tentative

- **WHEN** 文章只有一个 keyword 标签以 `match_reason ∈ {max_sim, weighted}` 挂载到某版块（无论 `aux_hits` 是 1 还是 2）
- **THEN** 该对的确认状态 SHALL 为 tentative

#### Scenario: 单 event 标签辅助词只命中 1 个

- **WHEN** 文章只有一个 event 标签挂载到某版块，且该挂载的 `aux_hits = 1`
- **THEN** 该对的确认状态 SHALL 为 tentative

#### Scenario: 单 event 标签辅助词命中 2 个

- **WHEN** 文章只有一个 event 标签以 `match_reason=max_sim` 挂载到某版块，且该挂载的 `aux_hits ≥ 2`
- **THEN** 该对的确认状态 SHALL 为 confirmed（条件 4）

#### Scenario: 单 event 标签以 weighted 挂载且 aux_hits≥2

- **WHEN** 文章只有一个 event 标签以 `match_reason=weighted` 挂载到某版块，且该挂载的 `aux_hits = 2`
- **THEN** 该对的确认状态 SHALL 为 confirmed（weighted 与 max_sim 同属单点规则，event 辅助词命中 2 个同样算两份证据）

#### Scenario: 单标签以多锚点规则挂载

- **WHEN** 文章只有一个标签（event 或 keyword）以 `match_reason ∈ {composite_hit, direct_hit, hit_rate}` 挂载到某版块
- **THEN** 该对的确认状态 SHALL 为 confirmed（条件 2 不限标签类别）

#### Scenario: 单标签以 max_sim 挂载且 aux_hits=2

- **WHEN** 文章只有一个 keyword 标签以 `match_reason=max_sim` 挂载到某版块，且该挂载的 `aux_hits = 2`（标签总共只有 2 个辅助词）
- **THEN** 该对的确认状态 SHALL 为 tentative（keyword 的 2 不是多锚点互证，条件 4 只认 event）

#### Scenario: 单标签以 weighted 挂载

- **WHEN** 文章只有一个 event 标签以 `match_reason=weighted` 挂载到某版块，且该挂载的 `aux_hits = 1`
- **THEN** 该对的确认状态 SHALL 为 tentative

#### Scenario: event 与 keyword 同指

- **WHEN** 文章有一个 event 标签和一个 keyword 标签都挂载到同一版块
- **THEN** 该对的确认状态 SHALL 为 confirmed，无论两者各自 `aux_hits`

#### Scenario: 多 keyword 标签互证

- **WHEN** 文章有 ≥2 个 keyword 标签挂载到同一版块
- **THEN** 该对的确认状态 SHALL 为 confirmed

#### Scenario: 重打标后自然转正

- **WHEN** tentative 对的文章被重新打标，新增第二个标签挂载到同一版块，或该 event 挂载的 `aux_hits` 随重跑匹配升到 ≥2
- **THEN** 重跑匹配后该对确认状态 SHALL 变为 confirmed，无需显式状态迁移
