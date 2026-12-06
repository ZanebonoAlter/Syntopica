## MODIFIED Requirements

### Requirement: 约束覆盖判定语义

对某个待归属 section 与其候选话题，系统 SHALL 按 section 的标签集合逐条判定约束覆盖。判定 SHALL 基于「相对偏好」而非单一绝对距离阈值（理由见 `design.md` D2）。

- **相对偏好**：对每条约束 `i` 与其余约束 `j`，tag `t` 满足约束 `i` 的条件为 `d(t, A_i) + margin_i < d(t, A_j)`，其中 `d` 为余弦距离、`A_i` 为该约束的锚向量。约束 `i` 被覆盖 SHALL 意为 section 的标签集合中**存在至少一个** tag 满足该条件。
- **多条 required 约束**：SHALL **全部**被覆盖时判定为「满足」；任一未被覆盖时判定为「违反」。不同约束 SHALL 可由标签集合中的**不同标签**分别满足（分腿覆盖）。
- **`preferred` 约束**：SHALL NOT 参与拦截判定，SHALL NOT 计入 required 条数，也 SHALL NOT 成为 `required` 相对偏好的参照锚（防止偏好项反向抬高 required 的门槛）。它 SHALL 在两处生效：① L2 裁决提示词中的偏好提示；② **同距仲裁**——当同一 section 对两条候选话题的范围证据差距小于 `preferred_tiebreak_margin`（默认 0.01）时，其标签命中 `preferred` 约束的一方优先。
- **`preferred` 不构成软加权**：系统 SHALL NOT 因 `preferred` 改写入库距离、SHALL NOT 新增打分排序层、SHALL NOT 在差距大于仲裁窗口时改动归属结论。

未覆盖 required 约束时，section SHALL NOT 锚定到该话题。

#### Scenario: 双侧 required 被不同标签分腿覆盖

- **GIVEN** 话题 #2 有 required 约束「以色列」与「黎巴嫩」（均未覆写 margin/max_distance，取全局默认 margin=0.05、max_distance=0.55），其 section 的标签集合含 tag「以色列空袭加沙」——该 tag 到「以色列」锚距离 0.31、到「黎巴嫩」锚距离 0.52（相对偏好 0.21 > margin），以及 tag「真主党与以军交火」——该 tag 到「黎巴嫩」锚距离 0.38、到「以色列」锚距离 0.60
- **WHEN** 系统判定该 section 对话题 #2 的约束覆盖
- **THEN** 两条 required 约束 SHALL 均被覆盖，判定结果 SHALL 为「满足」

#### Scenario: preferred 命中在同距仲裁中生效

- **GIVEN** 某 section 到泳道 A 与泳道 B 的范围证据分别为 0.140 与 0.145（差距 0.005 < `preferred_tiebreak_margin`），泳道 B 的 `preferred` 约束被该 section 的标签命中，泳道 A 无约束，且泳道 B 配置了主体词并在该 section 的标签中命中
- **WHEN** 系统选择归属话题
- **THEN** 该 section SHALL 归属泳道 B
- **AND** 判定记录 SHALL 注明「同距仲裁命中 preferred」

#### Scenario: 主体不可判定的泳道不得靠 preferred 仲裁接管段落

- **GIVEN** 某 section 的主泳道 A 未配置主体词，到泳道 A 与泳道 B 的范围证据差距小于 `preferred_tiebreak_margin`，泳道 B 配置了主体词且其 `preferred` 约束被命中
- **WHEN** 系统评估泳道 B 作为仲裁挑战者
- **THEN** 系统 SHALL 先为该 section 解析泳道 B 所需的标签证据（SHALL NOT 因为主泳道未配主体词而跳过解析）
- **AND** 仅当泳道 B 的范围证据通过**且**主体证据为「主体成立」时，泳道 B 才能赢得仲裁
- **AND** 主体证据为「不可判定」（`no_valid_tags` / `subject_not_configured` / `cross_vector_space`）或「主体不成立」时，该 section SHALL 保留在主泳道 A，SHALL NOT 被推进泳道 B

#### Scenario: 主泳道自身命中 preferred 时保留内容

- **GIVEN** 某 section 的主泳道 B 未配置主体词，但命中自身的 `preferred` 约束
- **WHEN** 系统选择归属话题
- **THEN** 该 section SHALL 保留在主泳道 B（SHALL NOT 因「主体不可判定」被夺走自己的内容）
- **AND** 判定记录可含仲裁留痕，但 SHALL NOT 把该 section 推进任何其他泳道

#### Scenario: 仲裁改变归属时必须留日志

- **WHEN** 同距仲裁实际改变了某 section 的归属（赢家 ≠ 主泳道）
- **THEN** 系统 SHALL 记录一条 `daily_report_lane_preferred_tiebreak` 日志，含 board_id / report_date / section_id / winner_topic_id / loser_topic_id / 双方距离与命中的 preferred 术语
- **AND** 仲裁未发生时 SHALL NOT 记录该日志

#### Scenario: preferred 不改变明显差距的归属

- **GIVEN** 某 section 到泳道 A 与泳道 B 的范围证据分别为 0.080 与 0.200，泳道 B 的 `preferred` 约束被命中
- **WHEN** 系统选择归属话题
- **THEN** 该 section SHALL 归属泳道 A
- **AND** 系统 SHALL NOT 因 `preferred` 改写入库距离或引入打分

#### Scenario: preferred 仍不拦截

- **GIVEN** 话题 #2 只有 preferred 约束「真主党」，section 标签集合无标签满足其覆盖条件
- **WHEN** 系统判定该 section 对话题 #2 的约束覆盖
- **THEN** 判定结果 SHALL 为「满足」

## ADDED Requirements

### Requirement: 主体术语配置的命中率反馈

泳道主体词（含约束短词）写入时，系统 SHALL 基于当前候选窗口计算并返回「命中段落数 / 可判定段落数」，使用户能判断术语是否与标签体系的实际用词一致。命中率低于阈值时，系统 SHALL 给出「术语可能与标签用词不一致」的提示，SHALL NOT 静默接受。

术语 SHALL 支持别名；系统 SHALL NOT 用「到术语向量的距离阈值」替代字面匹配来补命中。可判定段落数为 0 时，系统 SHALL 返回「无法评估」而不是 0% 命中率。

#### Scenario: 术语命中率过低时提示换词

- **GIVEN** 用户为某泳道配置主体词「模型发布」，当前窗口 30 条段落中只有 3 条有标签命中该词
- **WHEN** 用户提交该术语
- **THEN** 响应 SHALL 包含命中段落数与可判定段落数
- **AND** 响应 SHALL 包含「术语可能与标签用词不一致」的提示

#### Scenario: 无可判定段落时返回无法评估

- **GIVEN** 当前窗口内全部段落的有效标签集为空
- **WHEN** 用户提交主体词
- **THEN** 命中率反馈 SHALL 为「无法评估」
- **AND** SHALL NOT 返回 0% 并据此提示术语无效
