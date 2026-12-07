## ADDED Requirements

### Requirement: 失效引用在人工修正中的可区分处理

<!-- from: fix-lane-anchor-stale-section-ids（2026-12-07 现场诊断：日报重跑整份覆盖重建会换掉小节 id，人工留痕把 id 快照下来，于是留下悬空 id） -->

日报重跑是**整份覆盖重建**：同一天的那份日报重新生成时，旧小节被整段删除、新小节插成**新的 id**。任何跨时间持久化的人工痕迹（首义留痕的输入摘要、归属留痕的 section id）因此都可能引用到**已不存在的节点**——这类引用 SHALL 被称为**失效引用**。

系统 SHALL 把失效引用与「用户选错」区分开，并按下列口径处理：

- **写端点**（首义重设）SHALL 把失效引用从本次聚合中剔除后继续完成写入，SHALL NOT 因其整单失败；响应 SHALL 在新增字段 `dropped_section_ids` 中回报被剔除的 id。
- **读端点**（首义读取）SHALL 只回显**当前仍然存在**的节点（`section_ids`），SHALL 把失效引用单列到 `dropped_section_ids`（无则为空数组），SHALL NOT 混入有效节点集。
- **归属变更端点**命中已删除的小节时 SHALL 返回 4xx，文案 SHALL 点明该节点已被日报重生成替换，SHALL NOT 与「节点不属于本版块」共用同一句文案。
- **客户端** SHALL 把这类节点移出待保存草稿并 SHALL 如实告知用户，SHALL NOT 在后续保存中反复提交同一个已失效的 id。

本条 SHALL 视为对「人工重设泳道首义」中「任一条不满足 SHALL 拒绝该次写入」的**例外条款**：仅「节点已不存在」这一类按失效引用剔除处理；跨版块、无可用向量、维度不一致 SHALL 仍整单拒绝并给出可读原因。

#### Scenario: 留痕节点已随重跑失效时剔除而非整单拒绝

- **GIVEN** topic #2 的首义留痕记录了 11 个节点，其中 #9931 所属的那份日报已被重新生成、该小节已被删除
- **WHEN** 用户提交重设首义（`section_ids` 含 #9931 与其余 10 个仍存在的节点）
- **THEN** 系统 SHALL 从本次聚合中剔除 #9931，并按其余 10 个节点算出新首义并落库，SHALL NOT 因 #9931 整单拒绝
- **AND** 响应 SHALL 在 `dropped_section_ids` 中回报 #9931

#### Scenario: 读端点把失效节点单列而不混入首义集

- **GIVEN** topic #2 的最新留痕记录了 11 个节点，其中 #9931 已被删除
- **WHEN** 用户读取 `GET /api/daily-reports/topics/2/anchor`
- **THEN** 响应 `section_ids` SHALL 只含仍存在的 10 个节点，SHALL NOT 含 #9931
- **AND** 响应 SHALL 含 `dropped_section_ids` = [#9931]

#### Scenario: 选中的节点全部失效时给出可读拒绝

- **GIVEN** 用户提交的 `section_ids` 全部指向已被删除的小节
- **WHEN** 系统执行重设首义
- **THEN** 系统 SHALL 拒绝并返回 4xx，文案 SHALL 点明所选节点已随日报重跑失效，SHALL NOT 写入空首义、SHALL NOT 返回 5xx

#### Scenario: 跨版块节点仍然整单拒绝

- **GIVEN** 用户提交的 `section_ids` 中有一个仍存在但属于另一个版块的小节
- **WHEN** 系统执行重设首义
- **THEN** 系统 SHALL 拒绝整次写入并给出可读原因，SHALL NOT 因为「不存在」的例外条款而放过跨版块节点

#### Scenario: 归属变更命中已删除节点

- **GIVEN** section #9931 所属的那份日报已被重新生成、该小节已被删除
- **WHEN** 用户在泳道修正工作面把 #9931 移出本泳道
- **THEN** 端点 SHALL 返回 4xx 且文案 SHALL 点明该节点已被日报重生成替换，SHALL NOT 落任何归属变更
- **AND** 客户端 SHALL 把 #9931 移出草稿并告知用户该节点已失效，SHALL NOT 在下次保存时继续提交 #9931

#### Scenario: 失效节点不拖累同批次的其它改动

- **GIVEN** 一次保存里有 4 项改动，其中 1 项涉及已失效的节点
- **WHEN** 用户保存
- **THEN** 其余 3 项 SHALL 照常落库并逐项回执成功，SHALL NOT 因那 1 项失效节点整单回滚

#### Scenario: 失效引用与跨版块错误可区分

- **GIVEN** 某节点仍存在但属于另一个版块，另一节点已被重跑删除
- **WHEN** 系统校验这两类 id
- **THEN** 跨版块 SHALL 报「不属于当前版块」并拒绝整次写入，失效引用 SHALL 被剔除并回报，SHALL NOT 混用同一句文案

### Requirement: 人工修正留痕的历史完整性

<!-- from: fix-lane-anchor-stale-section-ids -->

人工修正留痕 SHALL 保持**只追加**语义：留痕行记录的是「当时实际参与聚合的节点集」这一历史事实。系统 SHALL NOT 追溯改写历史留痕行的输入摘要来「抹掉」失效引用。

新留痕的输入摘要 SHALL 只记录**实际参与聚合**的节点 id，SHALL NOT 把已失效的 id 再次写进新留痕。

失效引用的修正 SHALL 以**追加新留痕行**体现：用户在剔除失效节点后重新提交，系统 SHALL 追加一条输入摘要只含有效节点的新留痕行。

#### Scenario: 修正失效引用不追溯改写历史

- **GIVEN** topic #2 的历史留痕行输入摘要含已失效的 #9931
- **WHEN** 系统把该话题的有效节点集修正为剔除 #9931 后的集合
- **THEN** 历史留痕行 SHALL 保持原样，SHALL NOT 被原地改写
- **AND** 若修正由用户重新提交产生，系统 SHALL 追加一条输入摘要不含 #9931 的新留痕行

#### Scenario: 新留痕不再写入失效 id

- **GIVEN** 用户提交的首义节点里有一个已被重跑删除
- **WHEN** 系统写入新留痕
- **THEN** 新留痕的输入摘要 SHALL 只含实际参与聚合的节点 id，SHALL NOT 含那个已失效的 id
