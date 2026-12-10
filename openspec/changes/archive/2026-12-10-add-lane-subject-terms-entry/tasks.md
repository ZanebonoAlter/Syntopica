## 1. 后端：单条可比约束改字面命中（design D9–D14）→ G3

- [x] 1.1 在 `repository/daily_report_subject_evidence.go` 的 `laneSubjectPatterns` / `matchesLaneSubject` 旁新增两个导出函数：`LaneTermLiteralPatterns(topic, term) []string`（约束词 lower+trim；话题 `SubjectTerms` 非空且约束词忽略大小写在其中时追加 `SubjectAliases`，同样 lower+trim；否则只有约束词）与 `MatchesLaneTermLiteral(text string, patterns []string) bool`（lower 后 `strings.Contains`）；两者复用现有未导出实现的规则，不复制逻辑——单测覆盖：大小写与首尾空白、未配主体词时别名不生效、约束词不是主体词时别名不生效、约束词是主体词时别名生效。
- [x] 1.2 `service/daily_report_constraint.go`：`laneConstraintAnchor` 增加 `literal []string`，锚归一函数增加话题参数并用 `repository.LaneTermLiteralPatterns` 填充；`EvaluateLaneConstraintCoverage` / `LanePreferredHit` 的输入改为「话题 + 向量轨 + 文本轨」（向量轨 = 现状 `[]LaneLabelVector`，取数与过滤不动；文本轨 = 本组全部有效标签文本）；`judgeLaneConstraintAnchor` 的无 peers 分支改为遍历文本轨做字面命中，不再读 `maxDistance`，也不要求标签有向量——单测：距离 0.30 但不含词 → 违反；含词 → 满足；别名 `DSH` / `dsh-market-pro` → 满足；别名只跟随同名约束词；没有向量的含词标签 → 满足；行内 `max_distance` 对单约束不参与。
- [x] 1.3 多约束路径回归锁定：有 peers 的用例（相对偏好、margin 边界、绝对上限、跨空间跳过、混合空间不可判）一条不改断言全部保持通过；新增一条「文本轨里多出一个不在向量轨的标签」的用例，断言多约束结论与没有该标签时一致（文本轨不影响向量轨、`skippedCrossSpace` 不被文本轨翻转）。
- [x] 1.4 `service/daily_report_lane.go`：`laneGroupConstraintCoverage` 接本组标签文本（由 `tagByID` 按 group tagIDs 取 label，不按有无向量过滤），`ApplyLaneConstraintGate` 的违例扫描与 L2 复裁复检两处调用同步；`buildLaneConstraintStatusBlock` 增加参数拿到本组全部标签文本（现状只有组内首个标签的 label）——单测：闸门入口对「标签含约束词但无向量」的小节判满足，对「标签不含约束词」的小节判违反。
- [x] 1.5 `service/daily_report_lane_fallback.go`：`lanePreferredHitTopics` 同样接文本轨，早退条件由「没有向量」改为「向量轨与文本轨都为空」；`TestPrepareLaneFallbacks_CarriesPreferredHits` 按字面重写——单条 preferred 只在标签文字含约束词时写入 `section.LanePreferredHits`，无向量但含词的标签也能命中，不含词的不写。
- [x] 1.6 边界与可观测（design D13）：本组有 tagID 但一个标签文本都取不到时记一条 Warn `daily_report_lane_constraint_labels_missing` 并按不可判放行；单条 required 字面未命中时记一条 Info `daily_report_lane_constraint_literal_miss`（含 board / report / topic_id / 约束词 / 组内标签数 / 标签文本截断），preferred 不记——单测断言两条日志的触发与不触发。
- [x] 1.7 改写作废用例：`TestConstraint_RelativePreference` 前三个单锤子测、`TestConstraint_SingleConstraintDegradesToAbsoluteCeiling`、`TestConstraint_SingleConstraintWithoutCeilingIsUndecidable`（后两者合并为字面命中用例）、`TestLanePreferredHit_LoneAnchorUsesAbsoluteCeiling`；`labelFixture` 等夹具补标签文本，两个测试文件的调用点同步。

## 2. 后端：建泳道接口收主体词（design D4）→ G1

- [x] 2.1 `daily_report_handler.go` 的 `createManualTopic` 请求体新增可选 `subject_terms` / `subject_aliases`（指针切片，缺省不写）；非法时答 400，文案复用 `ValidateLaneSubjectTermsInput`——单测：缺省不写、合法同事务写入并可用 GET 读回、超长 400 且话题不创建。
- [x] 2.2 `CreateManualTopicWithConstraints`（`repository/daily_report_manual_topic.go`）与对应 service 增加主体词入参，在建话题事务内调用 `replaceTopicSubjectTermsTx`；约束或主体词任一失败整体回滚——单测：回滚后话题行、约束行、主体词列都不存在。

## 3. 前端 API 层（design D7）→ G1

- [x] 3.1 `front/app/api/dailyReports.ts`：新增 `LaneSubjectTerms` / `LaneTermFeedback` 类型（按 snake_case 读）；`getTopicLaneConstraints` 透出 `subject_terms` / `subject_aliases`；`putTopicLaneConstraints` 增加可选主体词入参并透出 `term_feedback`——`dailyReports.test.ts` 断言三组字段透出、响应缺字段时回 `[]`。
- [x] 3.2 `front/app/api/persistentTopics.ts`：`createManualLane` 增加主体词与别名入参，非空才带字段——用例断言请求体形状（无主体词时不带这两个字段）。

## 4. 修正工作面：草稿、保存与反馈（design D2 / D3 / D8）→ G1

- [x] 4.1 `useLaneCorrection.ts`：`loadConstraints` 把主体词 / 别名与约束一起入基线与草稿（旧响应缺字段按 `[]`）；新增主体词增删草稿项（标「未保存」、计入「保存 · N」）——`useLaneCorrection.test.ts`：加载即入基线；增删只进草稿、不调接口。
- [x] 4.2 保存：主体词草稿项经既有 `submitChange` 发 PUT，请求体 = **完整约束基线** + `subject_terms` + `subject_aliases`；transport 把 `term_feedback` 带回 composable；成功更新基线与反馈，失败项保留草稿并标错——用例：只改主体词时请求仍带全部约束；保存失败不清空约束；反馈写入状态。
- [x] 4.3 回执与计数：新增 / 移除主体词、别名的逐项回执（如「新增主体词：DeepSeek · 已保存」「移除别名：dsh · 已保存」）；右栏徽标 = 约束 + 主体词 + 别名——`BoardComposeOverlay.correction.test.ts` 同步 mock 形状（含 `subject_terms` / `subject_aliases` / `term_feedback`）与回执、计数断言。

## 5. 弹窗与新建面板（design D1 / D5 / D6）→ G1、G2

- [x] 5.1 `LaneConstraintDialog.vue` 新增「主体词」区：`AppInput`（占位「输入一个词，如：DeepSeek」）+「主体词 / 别名」切换 +「添加」，回车等同添加；合并列表（别名行带小标）、可移除、未保存标记；空态文案改「尚未设置辅助标签与主体词。」——`LaneConstraintDialog.test.ts`：添加 / 别名 / 回车 / 移除 / 空态；原 15 处 `dialog.get('input')` 改为限定 `[data-testid="lane-constraint-term"] input`，常量文案节点计数按新增区头与汇总行调整并在用例里写明理由。
- [x] 5.2 校验与反馈：空词 / 超过 100 字 / 单列超过 30 个 / 忽略大小写重复 → 输入框下内联提示且不发请求；保存成功后区头下一行汇总、逐行徽标（命中 N 段 / 命中率低 + tooltip 放 `hint` / 暂无法评估），`decidable = 0` 显示「暂无法评估」不显示 0%——用例覆盖四类校验与反馈三态。
- [x] 5.3 tooltip 与占位：`LaneConstraintDialog.vue`、`LaneConstraintScope.vue` 的「必须 / 偏好」按钮、主体词区头、别名用 `AppTooltip` 包裹，文案按 `ui-design.md` D2；`LaneConstraintScope.vue` 占位改为「输入辅助标签，如：以色列」——用例断言四条文案、占位不再出现「主体词」；`LaneConstraintScope.test.ts`「界面不出现派生机制解释句」保持通过。
- [x] 5.4 新建面板：`LaneConstraintScope.vue` 新增主体词草稿表单（新 `input-id`，不与 `#lane-constraint-term` 冲突；控件一律 `AppInput` / `AppButton`），经新事件 `update:draftSubjectTerms` 上报；`BoardComposeOverlay.vue` 接住并传给 `useLaneCompose.save()` → `createManualLane`；失败时面板与草稿保留并内联提示——`LaneConstraintScope.test.ts` 草稿事件用例、`useInlineCompose.test.ts` 调用形态用例同步。
- [x] 5.5 `BoardComposeOverlay.vue` 右栏按钮文字改「辅助标签与主体词」，块头同步；correction 测试里 4 处按钮文案断言同步。

## 6. Review（review-task-frontload）→ G1、G2、G3

- [x] 6.1 派 code-review 子线程聚焦 review（审查制品 + diff）：后端判定核心与三个入口（对照 spec「单条可比约束按字面命中判定」「约束覆盖判定语义」「约束判定对不可判情况一律放行」）、建泳道事务（对照「手动建泳道可同时创建约束」）、前端草稿与保存（对照「主体词与别名的编辑与命中率反馈」、Scenario「保存主体词时带上完整约束集」）；意见按 High/Medium/Low 处置后 `review.md` 建账。
- [x] 6.2 处置 review 意见（见 `review.md` R-1~R-8）：R-1 前端 `normalizeLaneConstraint` 改按 snake_case 读 + 补请求体回归测试；R-2 同距仲裁的挑战者先过自身 required 判定；R-3 两轨独立降级（缺文字只让字面轨不可判、缺向量只让向量轨不可判）；R-4 字面轨读分桶前的来源组（新增 `DailyReportSection.LaneSourceTagIDs`，同日合并取并集）；R-5 主体词同列先删后加；R-6 压缩两条超长 Requirement 正文并把边界下沉到场景；R-7 空列表时「别名」切换按钮也带 `AppTooltip`；R-8 长度校验改按码点计数（新增 `front/app/utils/laneSubjectTerms.ts`），超限只提示不截断。
- [x] 6.3 口径修正：红线 26 的分腿要求只约束相对偏好路径（字面路径下同一标签 MAY 同时命中多条分属不同向量空间的约束）；「绝对上限」在单条可比约束路径不参与判定；spec 场景「单约束话题按绝对上限判定」保留原名（归档工具按名对账）但正文写明依据是字面命中。

## 7. 测试 → G1、G3

- [x] 7.1 后端：`cd backend-go && golangci-lint run ./internal/topicgraph/... && go vet ./internal/topicgraph/... && go test -count=1 ./internal/topicgraph/...` 全绿（只跑受影响包；动手前后各跑一次 `bash scripts/harness/concurrency-status.sh add-lane-subject-terms-entry` 看有没有别的会话在改同一片）。
  - 2026-12-10 11:36~11:45 实跑：`golangci-lint run ./internal/topicgraph/...` → 0 issues；`go vet ./internal/topicgraph/...` → 0；`go test -count=1 ./internal/topicgraph/...` → handler / repository / service 三个包全 ok。
  - 另核：先前报红的 `internal/reader` 属其它会话在途改动（本 change 未触碰其文件），最终 `go test -short ./internal/reader/...` 与 `go vet ./internal/reader/...` 均已转绿。
- [x] 7.2 前端单测：`cd front && pnpm test:unit app/features/tags/components/console/LaneConstraintDialog.test.ts app/features/tags/components/console/LaneConstraintScope.test.ts app/features/tags/components/console/BoardComposeOverlay.correction.test.ts app/features/tags/composables/useLaneCorrection.test.ts app/features/tags/composables/useInlineCompose.test.ts app/api/dailyReports.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` 全绿（rawButton 基线 429 不升；参数不带 `--`）。
  - 2026-12-10 11:41 实跑（额外带上 `app/utils/laneSubjectTerms.test.ts`）：8 个测试文件、217 个用例全绿。
- [x] 7.3 `cd front && pnpm lint && NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck` —— 0 error。
  - 2026-12-10 11:40 实跑：`pnpm lint` → 0 error / 5 warning（均为既有、其它文件的未使用变量）；`NODE_OPTIONS=--max-old-space-size=3584 pnpm exec nuxi typecheck` → 0 个 `error TS`（3584 是本机 8GB 树莓派上能跑通的上限，见 `standard/frontend/testing.md`）。

## 8. 文档 → G1、G2、G3

<!-- doc-impact: flow, api -->
<!-- doc-impact-excuse: database=本 change 只在 DailyReportSection 上加了 gorm:"-" 的非持久化字段 LaneSourceTagIDs（进程内传递来源组标签，不落库），无表结构/列/迁移变更；启发式命中来自该文件注释里的 "AutoMigrate" 字样，且 edit.map 归属集合另含其它会话在途的 postgres_migrations.go / translation_job_fk_migration.go 迁移文件 -->

- [x] 8.1 `docs/reference/api/daily-reports.md`：建泳道接口补 `subject_terms` / `subject_aliases`（可选、同事务、同校验、缺省不写），删掉「主体词暂不随建泳道写入」的限制表述；主体词一节补「界面入口：修正工作面右栏『辅助标签与主体词』与新建泳道面板；保存主体词时请求必须整集带约束」；约束一节补一句「单条可比约束按字面命中，`margin` / `max_distance` 默认值不参与」——`bash scripts/harness/doc-impact.sh verify openspec/changes/add-lane-subject-terms-entry` 通过。
- [x] 8.2 `docs/reference/flow/topic-graph.md` 红线 26：把「MUST NOT 退化为单一绝对距离」改写为「有可比约束锚时用相对偏好；单条可比约束时按标签文字字面命中（约束词 + 同名主体词的别名），不读距离 / margin / max_distance，不依赖向量」。
- [x] 8.3 归档后在 `docs/reference/flow/topic-graph.md` 与 `docs/reference/flow/daily-report.md` 的「变更溯源」表各补本 change 一行（§12）。

## 9. 验证 → G1、G2、G3

- [x] 9.1 真实页面（`http://localhost:5100`）：打开 #2888 的「辅助标签与主体词」弹窗，看到既有主体词 DeepSeek 与别名 深度求索 / dsh；悬停「必须 / 偏好」出口径；新增一个主体词保存后出现汇总行与逐行徽标——证据留 `ui-verification/report.md`，`bash scripts/harness/ui-verification-trace.sh` 通过。（实测记录见 `ui-verification/report.md` A-1~A-4）
- [x] 9.2 真实页面：新建一条泳道时填主体词与别名并保存，打开其弹窗能读到；确认后端先生效再铺前端（`bash scripts/dev/deploy-frontend.sh` 会重启后端）——同上建账。（实测记录见 `ui-verification/report.md` A-5；验收产生的临时泳道 #3005 已归档、临时主体词已移除，见 A-6）
- [x] 9.3 `bash scripts/dev/start-dev.sh --restart` 之后，**经用户确认**重生成 board 3030 当日日报：泳道 #2888「DeepSeek及其harness生态新闻」的小节全部带 `DeepSeek` / `深度求索` / `dsh` 字面标签；后端日志里能看到被拦小节的 `daily_report_lane_constraint_literal_miss`；当天若没有「带字面标签但无向量」的新标签样本，以 1.4 / 1.5 的单测为准并在完工汇报里写明。
  - **2026-12-10 10:29 实跑记录（环境降级，不作数）**：用户确认后触发 `POST /api/daily-reports/generate {date:2026-12-09, board_id:3030}`，生成完成但产出的是**降级日报**：远端 embedding 服务（`10.11.12.111:8081`，主力机 llama-server）连接被拒 → section embedding 全失败 → 7 个 planner 小节全落 unmatched（`anchor_hit=0, unmatched=7`），#2888 无小节，且无任何 `daily_report_lane_constraint_literal_miss`（闸门未进入「违例→拦截」分支，故本次实跑**不构成**字面拦截的证据）。约束闸门本身未被证伪：本次「同一标签不得独自满足多条 required」「缺文本只让字面轨不可判」等口径仍由 1.2 / 1.4 / 1.5 与 `daily_report_lane_constraint_unit_test.go` 覆盖。
  - **受影响范围**：仅 board 3030 的 12-09 日报（report_id=1781，7 节 → 8 节、7 个 planner 小节全部 unmatched）；其余 8 个版块的 12-09 日报未被触碰。
  - **恢复条件**：等 `10.11.12.111:8081`（embedding）与 `:8080`（chat）恢复后，重跑同一命令即可还原（生成是幂等覆盖）。本机 `syntopica-embedding.service`（`127.0.0.1:8808`）虽已拉起，但**不可替代**：它与远端不是同一向量空间（实测同文本 cos 仅 0.57–0.76，见 `docs/research/subject-entity-resolution/explore-findings.md` §1），混用会静默污染向量比较，故未接入 embedding 路由。
  - **本次实跑的正面证据**：section 10630 的 `lane_membership_evidence` 显示 `subject.state=established`、`matched_tags` 含 `DeepSeek` / `DeepSeek Flash` / `DeepSeek 修复硬盘` / `DeepSeek Flash 性能下降` —— 主体词闸门按字面命中放行了该小节；未命中字面的小节未进入 #2888（该小节因 embedding 缺失落到 `board_channel`，与约束判定无关）。
- [x] 9.3 `bash scripts/dev/start-dev.sh --restart` 之后，**经用户确认**重生成 board 3030 当日日报：泳道 #2888「DeepSeek及其harness生态新闻」的小节全部带 `DeepSeek` / `深度求索` / `dsh` 字面标签；后端日志里能看到被拦小节的 `daily_report_lane_constraint_literal_miss`；当天若没有「带字面标签但无向量」的新标签样本，以 1.4 / 1.5 的单测为准并在完工汇报里写明。
  - **2026-12-10 11:19 复跑（环境恢复后，作数）**：用户拉起主力机服务后重跑 `POST /api/daily-reports/generate {date:2026-12-09, board_id:3030}`，日志无 `section embedding failed`（embedding 与 chat 均通），产出 **10 个小节**（report_id=1781 整份覆盖，section id 10636–10645）。
  - **命中计数恢复**：#2888 `hit_count` 23 → 24、`consecutive_hits` 0 → 1；#502 150 → 151、#1804 47 → 48（降级跑丢掉的计数已由本次跑补回）。
  - **G3 反向口径取证（关键）**：当天 10 个小节按「线索文章的有效标签是否含 DeepSeek / 深度求索 / dsh 字样」逐段核对——**只有归入 #2888 的 3 个小节（10638 / 10639 / 10640）字面命中，其余 7 个小节全部不含**，且**没有任何一个不带字面标签的小节进入 #2888**（10636→#502、10637→#1804、10641→#2938、10642→#2998、10643→#2999、10644→#3006、10645→watch_keyword）。这正是「单条必须约束按字面命中」的实跑证据：字面带 → 进泳道；字面不带 → 进不来。
  - **闸门未被触发拦截（不构成反证）**：本次日志无 `daily_report_lane_constraint_literal_miss`、无 `violates topic`——因为 #2888 匹配到的 lane group 本身就含 DeepSeek 字面标签，约束被满足、不需拦截。当天不存在「同一 group 想进 #2888 却无字面标签」的样本，故「拦截分支」的实跑证据仍以 1.4 / 1.5 / 1.6 的单测为准（`daily_report_lane_constraint_unit_test.go` 覆盖违反→拦截、缺文字→不可判放行、向量读取失败→字面轨继续判定三种情形）。
  - **口径备注**：`lane_membership_evidence.subject` 走的是**主体词占比轨**（红线 77，按小节线索文章的有效标签算占比，`matched_tags` 可含未进小节标签集的标签），与本次改的**约束闸门轨**（lane group 级、required 覆盖）互不替代；G3 的验收口径以后者为准。

### Scenario → 测试文件映射

| Scenario | 测试文件 |
| --- | --- |
| 添加主体词进草稿并在保存后看到命中率 | front/app/features/tags/composables/useLaneCorrection.test.ts, front/app/features/tags/components/console/LaneConstraintDialog.test.ts |
| 切换为别名后添加 | front/app/features/tags/components/console/LaneConstraintDialog.test.ts |
| 无可判定段落时显示暂无法评估 | front/app/features/tags/components/console/LaneConstraintDialog.test.ts |
| 重复词内联提示不发请求 | front/app/features/tags/components/console/LaneConstraintDialog.test.ts |
| 长度按码点计且超限不截断 | front/app/utils/laneSubjectTerms.test.ts, front/app/features/tags/components/console/LaneConstraintDialog.test.ts |
| 保存主体词时带上完整约束集 | front/app/features/tags/composables/useLaneCorrection.test.ts, front/app/api/dailyReports.test.ts |
| 只改主体词不得清空约束的行内覆写 | front/app/api/dailyReports.test.ts |
| 满额替换时先删后加 | front/app/features/tags/composables/useLaneCorrection.test.ts |
| 悬停「必须」与「偏好」看到口径 | front/app/features/tags/components/console/LaneConstraintDialog.test.ts, front/app/features/tags/components/console/LaneConstraintScope.test.ts |
| 界面不出现常驻解说句 | front/app/features/tags/components/console/LaneConstraintScope.test.ts |
| 新建泳道时填的主体词随泳道一次写入 | front/app/features/tags/composables/useInlineCompose.test.ts, front/app/features/tags/components/console/LaneConstraintScope.test.ts |
| 新建失败时不留下半成品 | front/app/features/tags/composables/useInlineCompose.test.ts |
| 从右栏动作区打开约束弹窗 | front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts |
| 增删进草稿并在保存后回显计数 | front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts |
| 单条 required 靠字面命中被覆盖 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go, backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 单条 required 字面未命中判违反 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go, backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 主体词别名算作约束的字面写法 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go, backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 别名只跟随同名的约束词 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 没有向量的标签仍参与字面判定 | backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 单条 preferred 字面未命中不点亮仲裁 | backend-go/internal/topicgraph/service/daily_report_constraint_preferred_hit_test.go |
| 双侧 required 被不同标签分腿覆盖 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| preferred 命中在同距仲裁中生效 | backend-go/internal/topicgraph/repository/daily_report_preferred_tiebreak_test.go |
| 违反 required 的泳道不得靠 preferred 仲裁接管段落 | backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 主体不可判定的泳道不得靠 preferred 仲裁接管段落 | backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 主泳道自身命中 preferred 时保留内容 | backend-go/internal/topicgraph/repository/daily_report_preferred_tiebreak_test.go |
| 仲裁改变归属时必须留日志 | backend-go/internal/topicgraph/repository/daily_report_preferred_tiebreak_test.go |
| preferred 不改变明显差距的归属 | backend-go/internal/topicgraph/repository/daily_report_preferred_tiebreak_test.go |
| preferred 仍不拦截 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 标签文字取不到只让字面轨不可判 | backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 标签向量不可读只让相对偏好轨不可判 | backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 单侧 required 未覆盖判违反 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 纯单侧内容不因相对偏好误判为双侧 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| preferred 未覆盖不拦截 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| preferred 作为偏好提示进入 L2 提示词 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 跨向量空间的标签被跳过 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 混合向量空间时未覆盖的腿判不可判 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 无标签 section 跳过约束检查 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 单个标签不得独自满足多条 required 约束 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 字面路径下同一标签可命中多条不同空间的约束 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 单约束话题按绝对上限判定 | backend-go/internal/topicgraph/service/daily_report_constraint_test.go |
| 字面判定读整组标签而非分桶子集 | backend-go/internal/topicgraph/service/daily_report_lane_fallback_test.go, backend-go/internal/topicgraph/service/daily_report_lane_constraint_unit_test.go |
| 新建泳道时同事务写入约束 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
| 约束写入失败则话题不创建 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
| 不传约束时行为不变 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
| 新建泳道时同事务写入主体词与别名 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
| 主体词非法则话题不创建 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
| 不传主体词时保持未配置 | backend-go/internal/topicgraph/handler/daily_report_handler_test.go |
- [x] 9.4 `openspec validate add-lane-subject-terms-entry --strict` 无 error；归档前 `bash scripts/harness/check-standards.sh` 通过。
  - 2026-12-10 11:45 实跑：`openspec validate add-lane-subject-terms-entry --strict` → `Change 'add-lane-subject-terms-entry' is valid`；`bash scripts/harness/check-standards.sh --change add-lane-subject-terms-entry` → 通过 402 / 失败 0 / 警告 0；`bash scripts/harness/scenario-trace.sh` → 47 个 Scenario 映射齐全；`review-trace.sh` → 8 条建账合法；`check-tasks-tail.sh` / `diagrams-trace.sh` / `ui-verification-trace.sh` / `doc-impact.sh verify` 均通过。

### 目标对账

| 目标 | 对应任务 | 怎么复核 |
| --- | --- | --- |
| G1 两个入口都配得出主体词与别名，保存后生效并看到命中率 | 2.1、2.2、3.1、3.2、4.1–4.3、5.1、5.2、5.4、5.5、7.1–7.3、8.1、9.1、9.2 | #2888 弹窗里看到并改得了既有主体词；新建泳道时填的主体词建完能读到；保存后主体词区有汇总与徽标 |
| G2 三样东西的口径说得清，占位不再误称 | 5.3、8.1、9.1 | 悬停「必须」「偏好」「主体词」「别名」各有一句口径；两个界面的占位文字里没有「主体词」误称 |
| G3 单条「必须」真拦、「偏好」只认字面命中；多条约束的判定逐字不变 | 1.1–1.7、6.1、7.1、8.2、9.3 | 只配一条「必须 DeepSeek」的泳道，重生成日报后里面的小节都带 DeepSeek 或别名标签，不带的小节进不来；多约束泳道（如 #2687）的用例与行为照旧 |
