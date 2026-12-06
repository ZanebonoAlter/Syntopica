## MODIFIED Requirements

### Requirement: 日报候选收集包含泳道召回通道

日报生成的候选标签收集 SHALL 包含两条召回通道，取并集：

- **版块通道**（既有）：已挂载到本版块、`direction_mismatch=false`、`status=active`、`category=event`、当日有文章的标签。
- **泳道通道**：对每条 `status=active` 且 `embedding IS NOT NULL` 的泳道，在**当日全量 event 标签池**（不限是否已挂载到本版块）中按语义向量召回距离最近的至多 `lane_recall_top_k` 个标签，且距离 SHALL 小于 `lane_recall_max_distance`。

泳道通道 SHALL NOT 写入 `topic_tag_board_labels`（挂载记录是永久事实，召回是单日行为，两者不得混同）。

**未挂载标签的准入 SHALL NOT 默认放行**：对既未挂载到本版块、也未挂载到任何别版块的标签，跨版块排他判定 SHALL 视为「无对立证据」而不是「通过排他」；此类标签 SHALL 额外满足泳道的主体证据要求（见 `lane-membership-evidence`）才可进入候选集。对已挂载到别版块且本版块无任何挂载证据的标签，SHALL 按「其他版块证据明显更强则排除」的既有口径判定，且同样 SHALL 满足主体证据要求。

#### Scenario: 新事件标签经泳道通道进入候选集

- **GIVEN** 某版块存在 active 泳道 L，某个 `weighted`（仅 1 篇文章支撑）的新事件标签 T 未挂载到该版块
- **AND** T 到 L 质心的余弦距离小于 `lane_recall_max_distance`，且 T 在 L 的 Top-`lane_recall_top_k` 之内
- **AND** T 满足 L 的主体证据要求（或 L 未配置主体词）
- **WHEN** 生成该版块当日日报
- **THEN** T SHALL 出现在候选集中，且 SHALL NOT 新增 `topic_tag_board_labels` 行

#### Scenario: 无任何挂载的标签不因排他判定为空而放行

- **GIVEN** 标签 T 未挂载到本版块，也未挂载到任何其他版块，且泳道 L 配置了主体词
- **WHEN** 系统判定 T 是否可经泳道通道进入 L
- **THEN** 系统 SHALL NOT 因「别版块分数为 0、本版块分数为 0」而直接放行
- **AND** T SHALL 先满足 L 的主体证据要求

#### Scenario: 当天没有专属新闻的泳道保持空白

- **GIVEN** 某 active 泳道 L 在当日全量 event 标签池中最近的标签距离 `>= lane_recall_max_distance`
- **WHEN** 生成当日日报
- **THEN** 泳道通道 SHALL NOT 为该泳道召回任何标签（SHALL NOT 硬拉邻座内容凑数）
- **AND** 该泳道当日 SHALL 保持无 section

#### Scenario: 召回参数可在线覆盖

- **WHEN** `ai_settings` 中 `lane_recall_top_k` 或 `lane_recall_max_distance` 存在合法值
- **THEN** 泳道通道 SHALL 使用该值；缺失或非法时 SHALL 回退默认值（`8` / `0.16`），且 SHALL NOT 中断日报生成

#### Scenario: 泳道向量缺失时跳过该泳道

- **GIVEN** 某 active 泳道的 `embedding IS NULL` 或其向量维度与标签向量空间不符
- **WHEN** 执行泳道通道召回
- **THEN** 系统 SHALL 跳过该泳道并记录日志，SHALL NOT 中断日报生成

## REMOVED Requirements

### Requirement: 泳道召回的标签 L2 判 new 时不得进入 L3

**Reason**: 该要求把「L2 判 new」与「丢弃」绑定，导致经泳道召回进入、但因约束未覆盖或主体证据不成立而未被锚定的合法内容整段消失，且用户侧无任何可观测信号（详见本 change `design.md` D6，用户已于 2026-12-04 认可修改此口径）。它本意是阻断垃圾内容自建新泳道，实际效果是把「误判的合法内容」与「垃圾」一并丢弃。

**Migration**: 改为「未锚定内容必须有落点」口径——经泳道召回、L2 判 `new` 的标签 SHALL 按落点优先级落到版块通道归属、其他泳道或新建 candidate 泳道，不得直接丢弃；同时保留原要求真正要防的风险：泳道召回标签单独自建新泳道时，仍需满足 candidate 阶段的累积命中门禁，不得凭单次弱证据直接落 active 泳道。承接要求见本文件「未锚定内容的落点与禁止重复落点」。

## ADDED Requirements

### Requirement: 未锚定内容的落点与禁止重复落点

经泳道通道召回、但未被任何泳道锚定的标签或段落，系统 SHALL 为其指定且仅指定一个落点，优先级为：

1. 若该标签在本版块存在版块通道归属，回落该版块通道产出的分组；
2. 否则若存在满足其约束与主体证据的其他泳道，落到该泳道；
3. 否则进入新建 candidate 泳道流程，且 SHALL 受既有的 candidate 累积命中门禁约束。

系统 SHALL NOT 直接丢弃此类内容，SHALL NOT 让同一内容同时落到多个落点。确实无任何落点而丢弃时，系统 SHALL 记录可观测记录（含丢弃原因与主体证据占比）。

#### Scenario: L2 判 new 但存在版块通道归属时回落

- **GIVEN** 标签 T 仅经泳道通道进入候选集，L2 裁决为 `new`（不归属任何既有话题），且 T 在本版块存在版块通道挂载
- **WHEN** 系统处理 L2 结果
- **THEN** T SHALL 回落到版块通道产出的分组
- **AND** SHALL NOT 出现在任何泳道的锚定结果中，SHALL NOT 消失

#### Scenario: 无版块归属时进入 candidate 而不直接建 active 泳道

- **GIVEN** 标签 T 仅经泳道通道进入候选集，L2 判 `new`，且本版块无该标签的版块通道归属
- **WHEN** 系统处理 L2 结果
- **THEN** T SHALL 进入新建 candidate 泳道流程
- **AND** 该 candidate SHALL 受累积命中门禁约束，SHALL NOT 因单次命中直接落 active

#### Scenario: 同一段落只落一处

- **GIVEN** 某段落同时满足版块通道归属与某泳道的主体证据
- **WHEN** 系统完成当日归属
- **THEN** 该段落 SHALL 只出现在一个落点
- **AND** 系统 SHALL 记录本次落点选择所依据的判定顺序
