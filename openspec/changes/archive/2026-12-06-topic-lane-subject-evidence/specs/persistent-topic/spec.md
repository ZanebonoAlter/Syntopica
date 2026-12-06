## MODIFIED Requirements

### Requirement: PersistentTopic 质心表示

PersistentTopic 的 embedding 匹配锚点 SHALL 为「首义向量与滚动质心的加权混合」：`centroid = α·首义 embedding + (1-α)·最近 centroid_window 条命中 section embedding 等权均值`。α = `persistent_topic_centroid_anchor_weight`（默认 0.5，ai_settings 可配，见配置项）。manual 话题的首义为创建时所选 section 的均值向量；**auto 话题的首义 SHALL 与 manual 同口径（创建/转正时选定 section 集的均值向量），SHALL NOT 直接沿用「生成该候选的那一条 section 原向量」**——后者与滚动均值天然分歧，使同一个 α 在两类话题上含义完全不同。首义均持久化于 `board_persistent_topics.embedding`。

**首义 SHALL NOT 被算法改写**（算法只写 `centroid` 列）；首义 SHALL 允许**人工显式改写并留痕**（见「PersistentTopic 持久化数据模型」）。质心 SHALL 物化存储于 `board_persistent_topics.centroid` 列（与 embedding 同维度），section 新增或归属变更时增量更新。漂移 SHALL 有界：质心随话题下 section 的实际内容自适应移动（保留内容漂移打破标题回声闭环的能力），但首义以 α 权重持续锚定，滑出窗口的历史 section 不再使锚点脱离话题创建定义——防止宽口径话题质心漂移为「泛新闻磁铁」。

**α SHALL NOT 被用作收紧或放宽归属范围的调节旋钮**：α 只决定「定义面」与「近期内容面」的混合比例。当首义与滚动均值同源（人工话题的常规情形）时，混合结果趋同于二者，调 α 不改变准入结论；当首义为单条样本时，提高 α 会使大批历史内容立即越界。边界收紧 SHALL 通过归属证据分层实现，SHALL NOT 依赖 α 取值。

**质心学习 SHALL NOT 扩张话题的身份边界**：质心只用于匹配与诊断，自动归属累积不得改变话题的主体定义；边界变更 SHALL 只能由用户显式操作（重设首义、增删约束、调整主体词）触发。

质心刷新范围 SHALL 为「当日 touched 话题」∪「`centroid_pending_recompute=true` 的话题」。后者保证人工修正（重设首义、移除节点、加回节点）在该话题**当日无新内容命中**时同样生效。

首义 embedding 与滚动均值维度不一致、或首义为空/不可解析时，质心 SHALL 回退为纯滚动均值（记警告日志，不阻塞刷新）。历史 section 数 <2 的 topic，质心退化为首义向量（等价于现有 embedding 列语义）。

系统 SHALL 提供存量质心重算入口（`POST /api/daily-reports/recompute-topic-centroids`，可选 board_id 过滤，异步执行、幂等可重跑），按当前公式与配置重算既有话题质心；用于公式升级后的一次性存量纠正。该入口 SHALL 是唯一的质心重算触发方式——系统 SHALL NOT 提供「立即重算某话题质心」的人工触发端点。

section embedding SHALL 基于 section 实际聚合内容生成（见 section-content-embedding 能力）。

#### Scenario: 质心按近期 section 计算

- **GIVEN** topic「Claude Code 工具链崛起」有历史 section 40 条，首义 embedding 为 E0，最近 30 条 section 均值为 M，α=0.5
- **WHEN** 系统计算其质心
- **THEN** centroid SHALL = 0.5·E0 + 0.5·M（按元素加权），centroid_window 之外的 section 不参与 M

#### Scenario: 质心随内容漂移

- **GIVEN** topic「美军机从以色列境内基地起飞对伊朗实施打击」质心原锚定首义方向，连续两日被归因了「阿联酋与伊朗贸易」相关 section（内容 embedding 与首义语义距离约 0.24），α=0.5
- **WHEN** 质心重算
- **THEN** 新质心 SHALL 向阿联酋贸易内容方向移动（内容漂移仍生效、标题回声闭环仍被打破），但移动幅度 SHALL 不超过纯滚动均值位移的 (1-α)，质心到首义的距离 SHALL 保持有界

#### Scenario: section 不足退化首义向量

- **GIVEN** topic 只有 1 条历史 section
- **WHEN** 系统计算其质心
- **THEN** centroid SHALL 等于该 section 的内容 embedding（首义向量语义）

#### Scenario: 质心增量更新

- **GIVEN** 新 section 归属 topic「X」
- **WHEN** section 持久化
- **THEN** topic X 的 centroid SHALL 增量重算（新公式混合，纳入新 section，窗口溢出的旧 section 淘汰）

#### Scenario: 首义不可用时回退纯滚动

- **GIVEN** topic 的 embedding 列为 NULL 或与滚动均值维度不一致，有 5 条可解析历史 section
- **WHEN** 系统计算其质心
- **THEN** centroid SHALL 等于滚动窗口均值（无首义混合），并 SHALL 记录警告日志

#### Scenario: 锚定权重配置边界

- **WHEN** ai_settings 设置 persistent_topic_centroid_anchor_weight=0（或 1）
- **THEN** 质心 SHALL 分别退化为纯滚动均值（旧行为）/ 纯首义（话题冻结）

#### Scenario: 存量质心重算

- **GIVEN** 部署混合公式后，存量话题质心仍为旧公式（纯滚动）产物
- **WHEN** 调用 POST /api/daily-reports/recompute-topic-centroids
- **THEN** 全部（或指定 board）话题质心 SHALL 按新公式与当前配置重算；重复调用 SHALL 幂等（同输入同输出）；单个话题重算失败 SHALL 不中断其余话题

#### Scenario: 待重算标记强制纳入刷新范围

- **GIVEN** topic #7 的 `centroid_pending_recompute=true`，但当日无任何 section 命中 #7
- **WHEN** 当日日报生成后的质心刷新轮执行
- **THEN** #7 SHALL 被纳入刷新范围并按当前首义与滚动窗口重算，SHALL NOT 因不在 touched 集合而漏算

#### Scenario: 重算成功后清标记

- **GIVEN** topic #7 的 `centroid_pending_recompute=true`
- **WHEN** #7 质心重算成功
- **THEN** `centroid_pending_recompute` SHALL 被置为 false

#### Scenario: 重算失败保留标记

- **GIVEN** topic #7 的 `centroid_pending_recompute=true`
- **WHEN** #7 质心重算失败
- **THEN** `centroid_pending_recompute` SHALL 保持 true，SHALL NOT 静默清除，SHALL NOT 中断其余话题的刷新

#### Scenario: 首义不被算法改写

- **GIVEN** topic #7 的 `embedding` 列为 E
- **WHEN** 质心刷新轮执行
- **THEN** 系统 SHALL 只更新 `centroid` 列，SHALL NOT 修改 `embedding` 列

#### Scenario: 自动候选话题转正时首义口径统一

- **GIVEN** 某候选话题由 auto 流程创建，其首义当前等于「生成该候选的那一条 section 原向量」
- **WHEN** 该话题被用户显式转为 active
- **THEN** 其首义 SHALL 按「转正时归属本话题、向量可用的全部 section 均值」重新确定并留痕（`source=promotion_members`）
- **AND** SHALL NOT 继续以单条 section 原向量作为首义参与 α 混合
- **AND** 该重定 SHALL NOT 在质心刷新轮中发生（刷新轮只写 `centroid` 列）

#### Scenario: 无法确定选中集时保留原首义

- **GIVEN** 某 auto 候选话题转正时没有任何可用的成员向量
- **WHEN** 系统执行首义重定
- **THEN** 原首义向量 SHALL 保持不变
- **AND** 系统 SHALL 追加一条 `source=promotion_untraceable` 的留痕标记「不可考」
- **AND** SHALL NOT 用滚动窗口均值或其他推测值填补

#### Scenario: 调整 α 不改变归属准入

- **GIVEN** 某人工话题的首义与最近窗口均值语义距离 < 0.03
- **WHEN** α 在 0 与 1 之间取值
- **THEN** 该话题的质心位置差异 SHALL 小于 0.03，归属准入结论 SHALL 不因此改变
- **AND** 系统 SHALL NOT 把 α 当作边界收紧手段对外承诺

#### Scenario: 质心学习不扩张身份边界

- **GIVEN** 话题 L 连续多日吸收了语义偏离其首义的内容
- **WHEN** 质心刷新轮执行
- **THEN** 首义向量 SHALL 保持不变
- **AND** 话题的主体词、约束等身份配置 SHALL 不被自动修改
