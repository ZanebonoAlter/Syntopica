# Review 记录

本 change 的制品与实现经 `code-review` 子线程审查（2026-12-09，审查范围：两份 delta spec、后端约束判定与建泳道事务、前端草稿与保存路径、相关测试）。结论为「暂不可合并」，共 High×2、Medium×4、Low×2，全部处置完毕。

## High

### R-1 2026-12-09【High】只改主体词会静默清掉约束的距离覆写
- **状态**：已修复（前端按 snake_case 归一化 + 补请求体回归测试）

后端 `TopicLaneConstraint` 的 JSON tag 是 `max_distance` / `topic_id` / `embedding_model`，前端 `normalizeLaneConstraint` 却按 camelCase 读，`max_distance` 恒为 `undefined` → `null`。主体词保存时前端按「完整约束集」回传，把服务端已有的行内距离覆写一并 PUT 成 `null`，等于静默清空。

修复：`front/app/api/dailyReports.ts` 引入 `TopicLaneConstraintPayload`（snake_case 线上形态），`normalizeLaneConstraint` 改按 snake_case 读；GET / PUT 的泛型换成 payload 类型。回归测试：`dailyReports.test.ts` 两条新用例——「约束按 snake_case 归一化」断言 `topicId` / `margin` / `maxDistance` / `embeddingModel` 全部落到正确字段；「只改主体词时整套约束连同距离覆写原样回传」断言 PUT 请求体里的 `max_distance` 与读回一致，不被吞成 `null`。

### R-2 2026-12-09【High】同距仲裁能把段落送进未通过 required 的泳道
- **状态**：已修复（挑战者先过组级 required 判定）

同距仲裁只查挑战者的 preferred 命中、范围证据与主体证据，不查它的 required。违反 required「DeepSeek」的泳道仍可凭 preferred「Harness」接管段落。

修复：`service/daily_report_lane_fallback.go` 的 `lanePreferredHitTopics` 在算 preferred 命中之前先跑一次 `EvaluateLaneConstraintCoverage`：明确违反（`Blocks()`）的挑战者不进仲裁候选；不可判（无标签向量、跨空间）照旧放行。回归测试：`TestPrepareLaneFallbacks_ChallengerMustClearRequired` 三例——违反时不出命中、required 已覆盖时照旧命中、不可判时照旧命中。

## Medium

### R-3 2026-12-09【Medium】两轨加载失败互相拖累
- **状态**：已修复（缺文本只影响字面分支，缺向量只影响向量分支）

- 缺文本：原先只要本组一个标签文字都取不到，就把整条判定改成「不可判」放行——连向量证据齐全的多约束判定也被放过。改为：缺文本时字面锚判「不可判」，向量轨照常判定；向量证据齐全该违反就违反。
- 缺向量：`LoadLaneConstraintOption` 里向量查询失败会整单关闭约束闸门，连已读到的约束行一起丢掉。改为：向量轨不可用时约束照常生效，有可比锚的约束判不可判放行，只有字面轨（无参照锚的单条约束）继续给明确结论。

修复落点：`service/daily_report_constraint.go`（`laneGroupJudgement.LabelsMissing`、`LoadLaneConstraintOption` 拆出可注入的 `laneConstraintSource`）、`service/daily_report_lane.go`（`laneGroupConstraintCoverage` 标缺文本）。回归测试：`TestConstraintGate_MissingTextKeepsVectorVerdict`、`TestLoadLaneConstraintOption_VectorFailureKeepsLiteralTrack`、`TestLoadLaneConstraintOption_ConstraintFailureDisablesGate`。

### R-4 2026-12-09【Medium】字面轨读的是分桶后的子集
- **状态**：已修复（读分桶前的来源组，向量取数不动）

`prepareLaneFallbacks` 用 section 自己的 `ClusterTagIDs` 建文本轨，而闸门判的是整个 lane group。组 `[Harness, DeepSeek]` 里只装 `Harness` 的桶因此拿不到同组的 `DeepSeek` 字面命中；备用泳道的 required 检查也用同一子集。

修复：新增 `DailyReportSection.LaneSourceTagIDs`（分桶前的来源组标签），建 section 时写入 `cluster.TagIDs`，同日合并时取各来源组的并集；`prepareLaneFallbacks` 的文本轨改读来源组，向量轨仍读 section 自己的标签（相对偏好路径的输入保持原样）。回归测试：`TestPrepareLaneFallbacks_LiteralTrackReadsSourceGroup`、`TestMergeSimilarSections_KeepsSourceGroups`。

### R-5 2026-12-09【Medium】满 30 个词时「换一个」变成「少一个」
- **状态**：已修复（同列先删后加）

主体词草稿队列原来先加后删：满额时先提交 31 个被整单拒绝，再提交 29 个成功，净结果只删没换。

修复：`useLaneCorrection.ts` 的 `subjectItems` 改为同列先出删除项、再出新增项。回归测试：`useLaneCorrection.test.ts`「满额替换：同列先删后加，每次 PUT 都不超 30 上限」断言两次 PUT 的列长依次为 29 / 30，回执顺序为「移除别名」在前。

### R-6 2026-12-09【Medium】两条 Requirement 正文超 500 字符
- **状态**：已修复（边界与示例移入场景，正文压缩）

`openspec validate add-lane-subject-terms-entry --strict` 对「约束覆盖判定语义」「手动建泳道可同时创建约束」两条报正文超长。

修复：把边界说明与示例下沉到场景，两条正文压缩到 500 字符以内，重跑 `--strict` 无 error / 无 warning。

## Low

### R-7 2026-12-09【Low】空列表时「别名」切换按钮没有说明
- **状态**：已修复（tooltip 也挂到切换按钮）

原先别名说明只挂在已有别名行上，别名列表为空时用户看不到口径。

修复：`LaneConstraintDialog.vue` 与 `LaneConstraintScope.vue` 的「主体词 / 别名」切换按钮各包一层 `AppTooltip`，文案沿用固定口径「主体词的其它写法，和主体词一样算命中」。回归测试：`LaneConstraintDialog.test.ts`「别名说明不依赖已有别名行」与 `LaneConstraintScope.test.ts`「空列表时切换按钮仍带说明」。

### R-8 2026-12-09【Low】前端按 UTF-16 长度限制，与后端 rune 计数不一致
- **状态**：已修复（共用码点计数，超限只提示不截断）

前端用 `String.length`（UTF-16 码元）判 100 字上限，后端用 `[]rune`（码点）；原生 `maxlength=100` 还可能在粘贴时先截断，绕过约定的内联报错。

修复：新增 `front/app/utils/laneSubjectTerms.ts`（`codePointLength` / `laneSubjectTermError`，与后端 `LaneSubjectTermMaxLen` / `LaneSubjectTermMaxCount` 同口径），弹窗、新建面板与修正状态机三处共用；移除两处原生 `maxlength`，超限时显式提示且不截断输入。回归测试：`laneSubjectTerms.test.ts` 单测 + 弹窗 / 面板 / composable 三处的码点用例。

## 另行核对（非 review 意见，实现期自查发现）

- 红线 26 的「同一 tag 不得独自满足两条 required（分腿覆盖）」在字面路径下不成立：跨向量空间的字面约束各按标签文字独立判定，同一标签可以同时命中两个不同空间的约束。分腿要求只约束相对偏好路径。已在 `docs/reference/flow/topic-graph.md` 与 delta spec 中写明适用范围。
- 「绝对上限」在单条可比约束路径下不再参与判定（该路径改走字面命中），spec 与红线按此改写。
