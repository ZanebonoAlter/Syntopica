## ADDED Requirements

### Requirement: 单条可比约束按字面命中判定

某条约束在自身向量空间内没有其它约束锚可比时，相对偏好无参照，系统 SHALL 改用字面命中判定：本组有效标签中**存在至少一个**标签文字（大小写不敏感的子串包含）含该约束词的字面写法即为被覆盖，一个都不含即为未被覆盖。该路径 SHALL NOT 使用距离、`margin` 或 `max_distance`，结论 SHALL NOT 因无参照锚而放行。`required` 与 `preferred` SHALL 共用这一判定。

- **字面写法**：约束词本身；约束词同时是话题的主体词时，话题的主体词别名也是该约束的字面写法。话题未配主体词、或约束词不是主体词时，只认约束词本身。
- **标签范围**：本组全部有效标签，SHALL NOT 因标签没有向量或向量跨空间而把该标签排除在字面判定之外。
- **本组有效标签**：与该 section 同一 lane group、参与本次归属的标签（闸门落在 lane group 级，见 daily-report 红线 74）。

#### Scenario: 单条 required 靠字面命中被覆盖

- **GIVEN** 话题 #2888 只有一条 required 约束「DeepSeek」（话题主体词含 `DeepSeek`，别名 `深度求索`、`dsh`），本组有效标签含「DeepSeek Flash 性能下降」
- **WHEN** 系统判定该 section 对话题 #2888 的约束覆盖
- **THEN** 该约束 SHALL 判定为被覆盖，整体判定 SHALL 为「满足」
- **AND** 判定 SHALL NOT 读取任何标签到约束锚的距离

#### Scenario: 单条 required 字面未命中判违反

- **GIVEN** 同上话题，本组有效标签只有「AI 图标设计」「SVG 图标」等文字不含 `DeepSeek` 及其别名的标签，其中「AI 图标设计」到「DeepSeek」锚的余弦距离为 0.30
- **WHEN** 系统判定该 section 对话题 #2888 的约束覆盖
- **THEN** 该约束 SHALL 判定为未被覆盖，整体判定 SHALL 为「违反」，该 section SHALL NOT 锚定到该话题
- **AND** 距离 0.30 小于全局上限 0.55 这一事实 SHALL NOT 使其被覆盖

#### Scenario: 主体词别名算作约束的字面写法

- **GIVEN** 同上话题，本组有效标签为「DSH 插件市场上线」「dsh-market-pro 插件市场上线」，均不含 `DeepSeek` 字样
- **WHEN** 系统判定该 section 对话题 #2888 的约束覆盖
- **THEN** 该约束 SHALL 判定为被覆盖（约束词是主体词，别名 `dsh` 生效，匹配大小写不敏感）

#### Scenario: 别名只跟随同名的约束词

- **GIVEN** 话题主体词为「以色列」、别名「内塔尼亚胡」，另有一条 required 约束「黎巴嫩」，本组有效标签为「内塔尼亚胡发表讲话」
- **WHEN** 系统判定「黎巴嫩」约束的覆盖
- **THEN** 该约束 SHALL 判定为未被覆盖（别名只扩展主体词「以色列」，不扩展「黎巴嫩」）

#### Scenario: 没有向量的标签仍参与字面判定

- **GIVEN** 话题只有一条 required 约束「DeepSeek」，本组有效标签中「深度求索发布新模型」没有 semantic 向量（或向量模型与约束锚不同）
- **WHEN** 系统判定该 section 的约束覆盖
- **THEN** 该标签的文字 SHALL 参与字面判定，该约束 SHALL 判定为被覆盖

#### Scenario: 单条 preferred 字面未命中不点亮仲裁

- **GIVEN** 话题 #9 只有一条 preferred 约束「模型发布」（无其它约束），某 section 到主泳道 A 与泳道 #9 的范围证据差距小于 `preferred_tiebreak_margin`，#9 配置了主体词且主体证据成立，但本组有效标签文字均不含「模型发布」
- **WHEN** 系统评估泳道 #9 作为仲裁挑战者
- **THEN** 泳道 #9 SHALL 视为未命中 preferred，该 section SHALL 保留在主泳道 A
- **AND** 话题 #9 的约束判定 SHALL 仍为「满足」（preferred 不拦截）

## MODIFIED Requirements

### Requirement: 约束覆盖判定语义

对某个待归属 section 与其候选话题，系统 SHALL 按其标签集合逐条判定约束覆盖（闸门落在 lane group 级，标签集合取该 section 所在 lane group 的有效标签，见 daily-report 红线 74）。有可比约束锚时按「相对偏好」判定（理由见 `design.md` D2）；只有一条可比约束时按字面命中判定（见「单条可比约束按字面命中判定」）。

- **相对偏好**：约束 `i` 被覆盖 SHALL 意为标签集合中**存在至少一个** tag 满足 `d(t, A_i) + margin_i < d(t, A_j)`（`d` 为余弦距离、`A_i` 为该约束的锚向量）。
- **多条 required 约束**：SHALL **全部**被覆盖时判定为「满足」，任一未被覆盖即判定为「违反」。相对偏好路径下不同约束 SHALL 可由**不同标签**分别满足（分腿覆盖）；字面命中路径下各条约束独立判定，同一标签 MAY 同时命中多条分属不同向量空间的约束。
- **`preferred` 约束**：SHALL NOT 参与拦截判定、SHALL NOT 计入 required 条数、SHALL NOT 成为 `required` 相对偏好的参照锚；SHALL 只在 L2 裁决提示词与同距仲裁两处生效，且 SHALL NOT 构成软加权（不改写入库距离、不新增打分排序层）。
- **同距仲裁的挑战者**：SHALL 先通过自身 required 约束判定；明确违反 SHALL NOT 接管该段落，不可判 SHALL 放行。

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

#### Scenario: 违反 required 的泳道不得靠 preferred 仲裁接管段落

- **GIVEN** 某 section 到泳道 A 与泳道 B 的范围证据差距小于 `preferred_tiebreak_margin`，泳道 B 的 `preferred` 约束被该 section 的标签命中，但泳道 B 自己的 `required` 约束字面未命中
- **WHEN** 系统评估泳道 B 作为仲裁挑战者
- **THEN** 泳道 B SHALL NOT 进入仲裁候选，该 section SHALL 保留在泳道 A
- **AND** 泳道 B 的 required 约束不可判时，SHALL 放行并照旧参与仲裁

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

### Requirement: 约束判定对不可判情况一律放行

绝对上限、跨向量空间与无标签三种不可判情况 SHALL 一律放行（不拦截）。单条可比约束不属于不可判情况，SHALL 按字面命中给出明确结论（见「单条可比约束按字面命中判定」）。两条判定轨 SHALL 互不拖累：向量不可读只让相对偏好轨不可判，文字取不到只让字面轨不可判。

- **绝对上限**：仅在约束有可比的其它约束锚时生效；`max_distance` 非空则命中 tag 还须满足 `d(t, A_i) < max_distance_i`，为空则不参与。无可比约束锚时 `margin` 与 `max_distance` SHALL NOT 参与判定。
- **跨向量空间**：`embedding_model` 与约束锚不一致的 tag 在相对偏好判定中 SHALL 被跳过，不计数也不判违反；其文字仍 SHALL 参与字面判定。
- **无标签的 section**：本组既无可比向量也无任何有效标签文字时，SHALL 跳过约束检查，SHALL NOT 判为违反。

其它 required 约束均已覆盖时，约束判定 SHALL NOT 被这些不可判项阻断而使正样本被拒。

#### Scenario: 标签文字取不到只让字面轨不可判

- **GIVEN** 话题有两条同空间的 required 约束，其 section 的标签有可用向量，但一个标签文字都取不到
- **WHEN** 系统判定约束覆盖
- **THEN** 相对偏好轨 SHALL 照常判定：向量证据齐全时未覆盖的腿 SHALL 判「违反」，SHALL NOT 因缺文字而一律放行
- **AND** 无参照锚的字面轨 SHALL 判「不可判」，SHALL NOT 判「违反」

#### Scenario: 标签向量不可读只让相对偏好轨不可判

- **GIVEN** 话题有一条 required 约束「DeepSeek」（无其它约束锚可比），本次运行读不到标签向量，但标签文字可读
- **WHEN** 系统判定约束覆盖
- **THEN** 约束 SHALL 按字面命中给出明确结论：文字含「DeepSeek」 SHALL 判「满足」，不含 SHALL 判「违反」
- **AND** 系统 SHALL NOT 因向量不可读而关闭整条约束

#### Scenario: 单侧 required 未覆盖判违反

- **GIVEN** 同上话题，但该 section 的标签集合仅含上述「以色列空袭加沙」一条 tag
- **WHEN** 系统判定约束覆盖
- **THEN** 「黎巴嫩」约束 SHALL 判定为未被覆盖，整体判定结果 SHALL 为「违反」

#### Scenario: 纯单侧内容不因相对偏好误判为双侧

- **GIVEN** 话题 #2 有 required 约束「以色列」与「黎巴嫩」，某 section 的标签集合全部是纯以色列内政 tag（每个 tag 到「以色列」锚更近，到「黎巴嫩」锚更远）
- **WHEN** 系统判定约束覆盖
- **THEN** 「黎巴嫩」约束 SHALL 判定为未被覆盖，判定结果 SHALL 为「违反」

#### Scenario: preferred 未覆盖不拦截

- **GIVEN** 话题 #2 只有 preferred 约束「真主党」，section 标签集合无标签满足其覆盖条件
- **WHEN** 系统判定约束覆盖
- **THEN** 判定结果 SHALL 为「满足」（preferred 不参与拦截）

#### Scenario: preferred 作为偏好提示进入 L2 提示词

- **GIVEN** 话题 #2 有 required 约束「以色列」「黎巴嫩」与 preferred 约束「真主党」，其 lane group 违例触发 L2 复裁
- **WHEN** 系统构造约束状态块
- **THEN** 该话题行 SHALL 同时列出 required 术语与偏好术语，并明确标注偏好不参与拦截；无 preferred 约束的话题 SHALL NOT 出现偏好标签

#### Scenario: 跨向量空间的标签被跳过

- **GIVEN** 话题 #2 有 required 约束「以色列」与「黎巴嫩」，某约束锚的 `embedding_model` 为 `qwen3-embedding`，section 的某个标签向量的模型标识为本地 gguf 模型
- **WHEN** 系统判定约束覆盖
- **THEN** 该标签 SHALL 在相对偏好判定中被跳过，既不计入覆盖也不判违反

#### Scenario: 混合向量空间时未覆盖的腿判不可判

- **GIVEN** 话题 #2 有 required 约束「以色列」「黎巴嫩」，section 的标签里有同空间标签覆盖了「以色列」腿，而「黎巴嫩」腿的可比标签**全部**因 `embedding_model` 不同被跳过
- **WHEN** 系统判定约束覆盖
- **THEN** 「黎巴嫩」约束 SHALL 记入「不可判定」而 **SHALL NOT** 记入「未覆盖」，整体判定 SHALL 为「不可判定」并放行；只有当该腿没有任何被跳过的标签时，未覆盖才判「违反」

#### Scenario: 无标签 section 跳过约束检查

- **WHEN** section 所在的 lane group 既没有可比向量、也没有任何有效标签文字
- **THEN** 系统 SHALL 跳过约束检查，SHALL NOT 判为违反

#### Scenario: 单个标签不得独自满足多条 required 约束

- **GIVEN** 话题 #2 有 required 约束「以色列」与「黎巴嫩」（同空间，相对偏好路径），section 的标签集合只有「以色列空袭加沙」一个标签，该标签到「以色列」锚距离 0.20、到「黎巴嫩」锚距离 0.51
- **WHEN** 系统判定约束覆盖
- **THEN** 「黎巴嫩」约束 SHALL 判定为未被覆盖，整体判定结果 SHALL 为「违反」

#### Scenario: 字面路径下同一标签可命中多条不同空间的约束

- **GIVEN** 话题有两条 required 约束分属不同向量空间（各自无参照锚），本组有效标签含一个同时含两个约束词的标签
- **WHEN** 系统判定约束覆盖
- **THEN** 两条约束 SHALL 均被该标签的字面命中覆盖，整体判定 SHALL 为「满足」
- **AND** 分腿要求 SHALL 只约束相对偏好路径，SHALL NOT 适用于字面命中路径

#### Scenario: 单约束话题按绝对上限判定

- **GIVEN** （场景名沿用，绝对上限已不参与单约束判定）话题 #2 只有一条 required 约束「以色列」（行内 max_distance=0.45，话题未配主体词），section 的标签集合含一个到「以色列」锚距离 0.30 的 tag「以色列空袭加沙」
- **WHEN** 系统判定约束覆盖
- **THEN** 该约束 SHALL 判定为被覆盖，依据 SHALL 是标签文字含约束词，SHALL NOT 是「距离 0.30 < max_distance=0.45」
- **AND** 把行内 max_distance 收紧到 0.20（距离越界）或清空（无上限）后，结论 SHALL 不变
- **AND** 换成文字不含约束词、距离同为 0.30 的 tag 时，该约束 SHALL 判定为未被覆盖，整体判定 SHALL 为「违反」

#### Scenario: 字面判定读整组标签而非分桶子集

- **GIVEN** 某 lane group 的有效标签为「Harness 插件」与「DeepSeek Flash」，某条 preferred 约束为「DeepSeek」；小节只分到「Harness 插件」这一个桶
- **WHEN** 系统评估该 preferred 是否命中
- **THEN** 判定 SHALL 依据整组标签文字，SHALL 判定为命中
- **AND** 同日合并发生时，合并段的判定依据 SHALL 为各来源组标签的并集

### Requirement: 手动建泳道可同时创建约束

手动建泳道接口 SHALL 接受可选的 `constraints` 字段，并在**创建话题的同一个事务**内写入约束行。

- 锚向量 SHALL 在开启事务**之前**计算完成（embedding 是网络调用，SHALL NOT 在数据库事务内发起）。
- 任一约束非法（重复 `term`、非法 `mode`、越界 `margin` / `max_distance`）或锚向量计算失败时，系统 SHALL 拒绝整个建话题请求，SHALL NOT 留下「有话题、无约束」的半成品。前者答 400，后者答 503 并带可操作原因（与「约束锚向量计算与向量空间标识」同一文案口径）。
- 请求未携带 `constraints` 或其为空数组时，行为 SHALL 与引入本机制前逐字一致。
- **主体词 / 别名**：接口 SHALL 另接受可选的 `subject_terms` / `subject_aliases`，校验规则 SHALL 与 `PUT /daily-reports/topics/:id/constraints` 相同，并在**同一事务**内写入新话题的主体词列。

#### Scenario: 新建泳道时同事务写入约束

- **GIVEN** 用户新建泳道「以黎冲突升级」，提交 `constraints=[{term:"以色列",mode:"required"},{term:"黎巴嫩",mode:"required"}]`
- **WHEN** 系统创建该话题
- **THEN** 话题行与两条约束行 SHALL 在同一个事务内提交，约束行的 `topic_id` 指向新话题

#### Scenario: 约束写入失败则话题不创建

- **GIVEN** 新建泳道请求携带的约束中有一条非法 `mode`
- **WHEN** 系统处理该请求
- **THEN** 系统 SHALL 拒绝整个请求，话题 SHALL NOT 被创建，SHALL NOT 留下「有话题、无约束」的半成品

#### Scenario: 不传约束时行为不变

- **WHEN** 建话题请求未携带 `constraints` 字段
- **THEN** 系统 SHALL 只创建话题与首义留痕，SHALL NOT 写入任何约束行，且行为与引入本机制前逐字一致

#### Scenario: 新建泳道时同事务写入主体词与别名

- **GIVEN** 新建泳道请求携带 `subject_terms=["DeepSeek"]`、`subject_aliases=["深度求索","dsh"]` 与 1 条约束
- **WHEN** 系统创建该话题
- **THEN** 话题行、约束行与两个主体词列 SHALL 在同一个事务内提交
- **AND** 之后 `GET /daily-reports/topics/:id/constraints` SHALL 读到相同的主体词与别名

#### Scenario: 主体词非法则话题不创建

- **GIVEN** 新建泳道请求携带的 `subject_terms` 里有超过 100 字的词
- **WHEN** 系统处理该请求
- **THEN** 系统 SHALL 答 400 并拒绝整个请求，话题与约束 SHALL NOT 被创建

#### Scenario: 不传主体词时保持未配置

- **WHEN** 建话题请求未携带 `subject_terms` / `subject_aliases`
- **THEN** 新话题的两个主体词列 SHALL 为空数组，SHALL NOT 报错
