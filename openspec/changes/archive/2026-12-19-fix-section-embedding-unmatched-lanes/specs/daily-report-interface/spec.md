## ADDED Requirements

### Requirement: 阅读台未归属分区的报告级提示

阅读台 SHALL 在正文列、分区列表之前，对当前日报中 `topic_match_confidence = unmatched` 的 section（生成时向量缺失、未能归属话题泳道）给出一条报告级提示；没有这类分区时 SHALL NOT 渲染、不占位。提示 SHALL 说明未归属分区数量、原因（生成时向量服务不可用）与后果（暂不能标记关键事件），并提供「重新生成这天」入口——复用阅读台既有的重新生成动作（二次确认、进行中状态、重建窗口守卫下的禁用与原因提示），SHALL NOT 为此新增弹窗或写接口。提示 SHALL 使用关注级告警语义（浅底 + 左侧竖线 + 告警色文字），只用主题 token，MUST NOT 写字面色值或加感叹符号。

#### Scenario: 整份日报向量缺失

- **GIVEN** 某日日报有 3 个 section，`topic_match_confidence` 均为 unmatched
- **WHEN** 用户在阅读台打开这份日报
- **THEN** 正文分区列表之前出现一条提示，写明 3 个分区未能归入话题泳道、暂不能标记关键事件，并带「重新生成这天」

#### Scenario: 无未归属分区不渲染

- **GIVEN** 日报没有任何 unmatched section（包括只有关注物化分区无话题的情况）
- **WHEN** 用户打开阅读台
- **THEN** 不渲染提示

#### Scenario: 重新生成被窗口守卫拦截

- **GIVEN** 该日期超出日报重建窗口
- **WHEN** 提示渲染
- **THEN** 「重新生成这天」禁用，并以 title 给出与工具栏入口一致的拦截原因；提示文字仍说明现状

#### Scenario: 从提示发起重新生成

- **WHEN** 用户点击提示中的「重新生成这天」并在既有确认框中确认
- **THEN** 走与工具栏入口相同的重新生成流程，按钮进入进行中状态；完成后按新日报内容重新判定是否显示提示

#### Scenario: 双主题可读

- **WHEN** 分别以 editorial 与 dark 主题打开含 unmatched 分区的日报
- **THEN** 提示使用对应主题的告警语义 token，文字对比度满足正文级小字要求（≥ 4.5:1），不出现字面色值

### Requirement: 未归属分区线索行不重复说明

`topic_match_confidence = unmatched` 的分区内，线索行的关键事件标记按钮 SHALL 保持禁用并以 title 说明原因，但 SHALL NOT 再渲染行内的无归属说明文字（原因已由报告级提示集中说明）。其他无归属情形（如关注物化分区，`lane_tier` 为 watch 前缀）的线索行呈现 SHALL 维持现状。分区划分规则 SHALL 不变：unmatched section 仍落「其他动态」。

#### Scenario: unmatched 分区线索行去重

- **GIVEN** 日报有一个 unmatched 分区，内有 3 条线索
- **WHEN** 用户展开该分区
- **THEN** 3 条线索行都不渲染无归属说明文字；每条的标记按钮禁用，title 为「该线索无有效话题归属，不能标记」

#### Scenario: 关注物化分区不受影响

- **GIVEN** 日报有一个 `lane_tier = watch_keyword` 的分区（无话题，非 unmatched）
- **WHEN** 用户展开该分区
- **THEN** 其线索行仍按现状渲染无归属说明，不渲染报告级提示（若日报同时没有 unmatched 分区）
