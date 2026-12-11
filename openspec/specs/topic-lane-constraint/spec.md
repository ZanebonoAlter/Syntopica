<!-- domain: topic-graph, daily-report -->

# topic-lane-constraint Specification

## Purpose

话题泳道的辅助标签约束：为话题绑定主体短词（如「以色列」「黎巴嫩」）作为 section 锚定到该话题的准入条件，解决「宽口径话题被单边内容殖民」——被吸进的内容成为质心滚动窗口的一员、质心随之偏移、下一批同类内容吸附更容易，形成自我强化的闭环。约束以**向量**为载体（而非 tag id 集合），因标签边按 `tag_edge_retention_days`（默认 7 天）回收、孤立标签随之清理，基于标签 id 的约束会自行失效。

## Requirements

### Requirement: 话题辅助标签约束数据模型

系统 SHALL 维护 `board_persistent_topic_constraints` 表，持久化每个话题的辅助标签约束。每行 SHALL 包含：`topic_id`（外键到 `board_persistent_topics`，ON DELETE CASCADE）、`term`（用户输入的主体短词，VARCHAR(100)，SHALL NOT 为空）、`term_embedding`（约束锚向量，**无维度限定 `vector`**）、`embedding_model`（锚向量的向量空间标识）、`mode`（`required`｜`preferred`）、`margin`（相对偏好严格度，可空）、`max_distance`（绝对距离上限，可空）、`created_at`、`updated_at`。

约束 SHALL NOT 通过新增列的方式挂在 `board_persistent_topics` 上——既有表结构 SHALL 保持不变，存量话题在无约束行时行为与现状逐字一致。

#### Scenario: 添加约束写入完整行

- **WHEN** 用户为话题 #2 添加辅助标签「以色列」，mode=required，不指定 margin 与 max_distance，锚向量由模型 `qwen3-embedding` 计算得到
- **THEN** 系统 SHALL 写入一行，`topic_id`=2、`term`="以色列"、`embedding_model`="qwen3-embedding"、`mode`=required、`margin` 为空、`max_distance` 为空

### Requirement: 约束表的列约束与索引

`mode` SHALL 受 CHECK 约束为 required/preferred 二态，默认 required。`margin` 与 `max_distance` 为非空时 SHALL 受 CHECK 约束限定在 [0, 1]。同一话题内同一 `term` SHALL 唯一。表 SHALL 在 `topic_id` 上建 BTree 索引。建表 SHALL 通过显式数据库迁移完成，不依赖 gorm AutoMigrate。

#### Scenario: 模式取值受约束

- **WHEN** 尝试写入 `mode`='optional'
- **THEN** 系统 SHALL 因 CHECK 约束拒绝

#### Scenario: margin 与 max_distance 越界受约束

- **WHEN** 尝试写入 `margin`=1.5 或 `max_distance`=2.0
- **THEN** 系统 SHALL 因 CHECK 约束拒绝

#### Scenario: 同一话题内短词重复被拒

- **GIVEN** 话题 #2 已有约束 `term`="以色列"
- **WHEN** 用户再次为话题 #2 添加 `term`="以色列"
- **THEN** 系统 SHALL 因唯一约束拒绝，且 SHALL NOT 产生第二条约束行

#### Scenario: 话题删除级联清理约束

- **WHEN** 话题 #2 被删除
- **THEN** 其全部约束行 SHALL 随外键级联删除

### Requirement: 约束锚向量计算与向量空间标识

用户提交辅助标签时，系统 SHALL 用**当前 embedding 顺位**（`ai_routes` 中 capability=embedding 的 ordered_failover 路由）计算该短词的向量，落库并同时记录 `embedding_model`。

用户 SHALL NOT 被要求输入 description 或任何补充说明——约束锚的语义由短词本身承载，补充描述带来的心智负担过高。短词 SHALL 受长度上限约束（100 字符）。

锚向量计算失败时（embedding 服务不可用、返回不可解析、维度与既有向量不一致），系统 SHALL 返回错误并 SHALL NOT 落库，SHALL NOT 写入空向量或零向量。

失败响应 SHALL 是 503 且 `error` 文案 SHALL 同时给出**失败的短词**与**可操作的中文原因**（如“embedding 服务不可用或调用失败，请确认 embedding 服务已启动后重试”）。SHALL NOT 只回内部哨兵英文串（如 `failed to compute constraint anchors`），SHALL NOT 在客户端文案里暴露内部主机名 / URL（原始错误只进日志）。理由：这条链路的失败源几乎总在 embedding 侧，而用户唯一能看到的就是这句话，不报原因就只能猜是短词填错还是服务挂了。

`embedding_model` SHALL 随约束行一同持久化，使判定方能够识别该约束锚所属的向量空间。

#### Scenario: 短词计算锚向量并记录模型标识

- **WHEN** 用户提交短词「黎巴嫩」
- **THEN** 系统 SHALL 用当前顺位模型计算其向量、写入 `term_embedding`，并将所用模型名写入 `embedding_model`

#### Scenario: 不要求用户补充描述

- **WHEN** 用户提交辅助标签请求，载荷仅含短词
- **THEN** 系统 SHALL 接受并完成锚向量计算，SHALL NOT 要求 description 或其它补充字段

#### Scenario: 计算失败不落库

- **WHEN** 锚向量计算失败
- **THEN** 系统 SHALL 返回错误，SHALL NOT 写入约束行

#### Scenario: 计算失败返回可操作原因

- **GIVEN** embedding 服务不可达，话题用锚点+约束建泳道请求中约束短词为「英伟达」
- **WHEN** 系统处理该请求
- **THEN** 响应 SHALL 为 503，`error` SHALL 包含「英伟达」与“embedding 服务不可用”这类可操作原因，SHALL NOT 只返回 `failed to compute constraint anchors` 之类无信息的英文串，也 SHALL NOT 含内部 URL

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

### Requirement: 约束对归属判定的影响

话题存在 required 约束时，系统 SHALL 在将该 section 锚定到该话题**之前**完成约束覆盖判定：

- 判定为「满足」时，SHALL 按既有三层分桶行为归属（`l1_direct` 直挂仍不调用 LLM）。
- 判定为「违反」时，该 section **SHALL NOT** 锚定到该话题；原属 L1 直挂路径的 SHALL 降级进入 L2 band 交 LLM 重新裁决；L2 裁决中 LLM 选定的话题若其 required 约束同样未被覆盖，系统 SHALL 沿用既有「switch 到候选集外 → 降级为 new」的范式处理，SHALL NOT 锚定到约束不满足的话题。

话题无任何约束行时，约束判定 SHALL 为「满足」，既有归属行为 SHALL 逐字不变，SHALL NOT 产生额外 LLM 调用。

#### Scenario: 满足约束保持 L1 直挂

- **GIVEN** 话题 #2 的 required 约束被该 section 的标签集合全部覆盖，且某 tag 到该话题质心距离 0.10（< L1 阈值 0.18）、话题为 active 且非 vacuum
- **WHEN** 系统执行三层分桶
- **THEN** 该 tag 所属 section SHALL 仍以 `lane_tier`=l1_direct 归属该话题，SHALL NOT 额外调用 LLM

#### Scenario: 违反约束的 L1 直挂降级 L2

- **GIVEN** 同上话题与距离，但该 section 的标签集合未覆盖其 required 约束
- **WHEN** 系统执行三层分桶
- **THEN** 该 tag SHALL 进入 L2 band 交 LLM 裁决，SHALL NOT 直挂到该话题

#### Scenario: L2 裁决选中约束不满足的话题时降级

- **GIVEN** L2 裁决中 LLM 输出「留」指向话题 #2，而 #2 的 required 约束未被该 section 的标签集合覆盖
- **WHEN** 系统处理裁决结果
- **THEN** 系统 SHALL 沿用「switch 到候选集外 → 降级为 new」的既有范式处理，SHALL NOT 锚定到话题 #2

#### Scenario: 无约束话题行为不变

- **GIVEN** 话题 #9 无任何约束行
- **WHEN** 系统执行三层分桶
- **THEN** 归属行为 SHALL 与引入约束前逐字一致，SHALL NOT 产生额外 LLM 调用

#### Scenario: 约束复裁的 LLM 调用失败

- **GIVEN** 某 lane group 因 required 约束未被覆盖进入约束复裁，而该次 LLM 调用失败（超时 / provider 报错）
- **WHEN** 系统处理复裁结果
- **THEN** 该 group SHALL NOT 锚定到约束不满足的话题（never-anchor 不因失败而破例），SHALL 降级为 `l3` 走既有新建候选路径（同时剔除泳道召回标签，见 daily-report 红线 72/74），失败 SHALL 记日志且 SHALL NOT 连带整份日报失败

### Requirement: 约束管理接口

系统 SHALL 提供话题约束的读取与写入接口：

- `GET /api/daily-reports/topics/:id/constraints` SHALL 返回该话题的约束列表，每条含 `term`、`mode`、`margin`、`max_distance`、`embedding_model` 与创建/更新时间。**SHALL NOT 返回 `term_embedding` 原始向量**。
- `PUT /api/daily-reports/topics/:id/constraints` SHALL 以**全量覆盖**语义批量替换该话题的约束集合，SHALL 为幂等操作（相同请求重复提交产生相同状态）。请求体 SHALL 支持新增、更新与删除（删除通过在该次提交中省略该条实现）。

话题不存在时，系统 SHALL 返回 404。请求中含重复 `term`、非法 `mode`、越界 `margin` 或越界 `max_distance` 时，系统 SHALL 返回 400 并 SHALL NOT 部分写入。

#### Scenario: 读取约束列表

- **GIVEN** 话题 #2 有两条约束
- **WHEN** 客户端请求该话题的约束列表
- **THEN** 系统 SHALL 返回两条约束的元信息，且 SHALL NOT 返回原始向量

#### Scenario: 批量替换幂等

- **GIVEN** 话题 #2 当前有约束 A、B
- **WHEN** 客户端两次提交相同的「只保留 A」替换请求
- **THEN** 两次提交后的约束集合 SHALL 相同，且第一次提交后约束 B SHALL 已被删除

#### Scenario: 非法载荷不部分写入

- **WHEN** 客户端提交的替换请求中含一条 `mode`='optional' 的约束与一条合法约束
- **THEN** 系统 SHALL 返回 400，且该话题的约束集合 SHALL 保持提交前的状态（SHALL NOT 部分写入）

#### Scenario: 话题不存在返回 404

- **WHEN** 客户端请求话题 #99999 的约束列表
- **THEN** 系统 SHALL 返回 404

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

### Requirement: 约束不参与话题生命周期

话题辅助标签约束 SHALL NOT 影响话题的生命周期状态机：`planLifecycle` SHALL 仍只更新命中计数（`hit_count` / `consecutive_hits` / `last_seen_date`），SHALL NOT 因约束判定结果变更任何 `status`；约束的增删改 SHALL NOT 触发任何状态变更或自动归档。

约束判定为「违反」导致的归属变化 SHALL NOT 减少话题的命中计数——该 section 本就未归属该话题，不构成一次「未命中」。

#### Scenario: 约束违例不减少命中计数

- **GIVEN** 话题 #2 昨日命中计数为 10
- **WHEN** 今日某 section 因约束违反未归属话题 #2
- **THEN** 话题 #2 的 `hit_count` SHALL 保持 10（该 section 未构成一次命中），`consecutive_hits` 按既有未命中规则处理

#### Scenario: 增删约束不改变话题状态

- **GIVEN** 话题 #2 的 status 为 active
- **WHEN** 用户为其增删约束
- **THEN** 话题 #2 的 status SHALL 保持 active，SHALL NOT 触发任何状态变更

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
