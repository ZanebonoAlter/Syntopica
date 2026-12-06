# lane-first-recall Specification

## Purpose

日报候选收集在「版块挂载通道」之外增加一条**泳道召回通道**：以每条 active 泳道的 centroid 为锚，取当日 event 标签中距离最近且落在阈值内的一小簇（默认每泳道 8 条、余弦距离 < 0.16），与版块通道取并集。
解决的问题是「新闻确实存在、但既没挂到版块、又在质量分区里被整批丢弃」——泳道侧只问「像不像这条线」（窄），版块侧问「属不属于科技」（宽），两者互补。
边界：召回是**单日行为**，不写挂载表（挂载是永久事实）；被本板 `direction_mismatch` 或跨版块排他排除的标签不进；L2 判 `new` 的召回标签直接丢弃、不据此新建持久话题；当天没有专属新闻的泳道保持空白，不放宽距离硬拉邻座内容。

## Requirements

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

### Requirement: 泳道证据替代版块统计证据通过质量分级

经泳道通道召回的标签 SHALL 视为已具备准入证据，SHALL NOT 参与 `filterTagsByQuality` 的「`kept >= 10` 则整批丢弃 `weighted`」判定。

理由：该二元开关回答的是「该标签能否证明自己属于这个版块」，用的是统计证据（命中篇数 / 命中率 / 重叠占比），单篇文章产出的新事件在结构上永远无法满足；而泳道通道回答的是更强的问题——「该标签离某条已成立泳道足够近」，用的是语义证据。

泳道通道召回的标签如果同时属于 `weighted`，SHALL 原样进入后续去重与 L1/L2/L3 聚类，SHALL NOT 因其 `weighted` 身份被丢弃。

#### Scenario: 高质量标签充足时新事件仍能入场

- **GIVEN** 当日已挂载质量标签（`composite_hit` / `direct_hit` / `hit_rate` / `max_sim`）数量 `>= 10`
- **AND** 有若干 `weighted` 新事件标签经泳道通道被召回
- **WHEN** 执行质量分级
- **THEN** 这些经泳道召回的 `weighted` 标签 SHALL 保留；未经泳道召回的其他 `weighted` 标签 SHALL 按既有规则丢弃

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
