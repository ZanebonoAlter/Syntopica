## 1. 后端 · 读端点剔除悬空 id → G2

- [x] 1.1 `backend-go/internal/topicgraph/repository/daily_report_anchor_read.go` 的 `GetTopicAnchorState`：把最新留痕 `input_summary` 解析出的 id 与现存小节求交集，`section_ids` 只回仍存在的节点，新增 `DroppedSectionIDs []uint`（json `dropped_section_ids`，无则空数组）回报被剔除的 id —— 验证：新增后端用例断言「留痕含 1 个已删除 id → `section_ids` 长度减 1、`dropped_section_ids` 等于该 id」，且读端点仍零写副作用（`go test ./internal/topicgraph/repository -run Anchor`）
- [x] 1.2 同文件 `parseAnchorInputSummary` 的调用点补一句注释说明「留痕 id 可能已随日报重跑失效，读端点 SHALL 剔除」—— 验证：`grep -n "失效" backend-go/internal/topicgraph/repository/daily_report_anchor_read.go` 命中
- [x] 1.3 `backend-go/internal/topicgraph/handler/daily_report_anchor_handler.go` 的读响应带上新增字段（只增不改，既有字段不动）—— 验证：`go test ./internal/topicgraph/handler -run Anchor` 通过；响应体 JSON 含 `dropped_section_ids`

## 2. 后端 · 写端点把「不存在」降为剔除 → G2

- [x] 2.1 `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go` 的 `validateAnchorSectionVectors`：把「id 查不到」从致命错误改为计入 `dropped` 列表并继续；跨版块 / 无可用向量 / 维度不一致维持致命 —— 验证：新增后端用例断言「`section_ids` 含 1 个已删除 id → 不报错、首义按其余节点写成、`dropped_section_ids` 含该 id」，并保留既有的跨版块拒绝用例仍为红转绿
- [x] 2.2 同文件 `SetTopicAnchorFromSections`：剔除后若无可用样本则返回可读 4xx（文案点明「所选节点已随日报重跑失效，请重新挑选」），SHALL NOT 写空首义、SHALL NOT 落 5xx —— 验证：新增后端用例断言「全部 id 失效 → 4xx 且 `topic_anchor_overrides` 未新增行、`embedding` 未变」
- [x] 2.3 同文件：写库时留痕的 `input_summary` 只记**实际参与聚合**的 id（剔除后的集合）—— 验证：新增后端用例断言「新留痕 `input_summary` 不含被剔除的 id，且只追加不覆盖历史行」
- [x] 2.4 `AnchorFromSectionsResult` 增加 `DroppedSectionIDs` 并在 handler 响应里透出 —— 验证：`go test ./internal/topicgraph/repository ./internal/topicgraph/handler` 全绿
- [x] 2.5 `backend-go/internal/topicgraph/repository/daily_report_manual_topic.go` 的 `CreateManualTopicWithConstraints` 复用同一校验（自动受益），确认「全部失效」时同样返回可读拒绝 —— 验证：`go test ./internal/topicgraph/repository -run ManualTopic` 通过

## 3. 后端 · 归属路径的可区分错误 → G1

- [x] 3.1 `backend-go/internal/topicgraph/handler/daily_report_assignment_handler.go`：命中已删除小节时返回 4xx，文案点明「该节点已被日报重生成替换」，与「节点不属于本版块」的文案区分开 —— 验证：新增 handler 用例断言「对已删除 section id 发 assignment → 4xx 且响应文案含「日报重生成」；对跨版块 id → 4xx 且文案含「不属于」」
- [x] 3.2 确认错误不落任何归属变更与留痕 —— 验证：同用例断言 `section_assignment_overrides` 行数不变、`daily_report_sections.persistent_topic_id` 未变

## 4. 前端 · 失效节点可见与可剔 → G1

- [x] 4.1 `front/app/api/dailyReports.ts`：`TopicAnchorState` 与 `TopicAnchorWriteResult` 增加可选字段 `dropped_section_ids?: number[]`（只增不改）—— 验证：`pnpm exec nuxi typecheck` 无错
- [x] 4.2 `front/app/features/tags/composables/useLaneCorrection.ts`：读回基线时保存 `dropped_section_ids` 到 `reportedAnchorDrops` / `knownStaleIds`；`anchorNodes` 对**后端确认失效**的 id 不再解析节点（`continue`），失效节点的可见性由弹窗「失效节点」区承载，**不在右栏首义节点区另出条目**（避免同一事实两处出现，且该区没有「剔除」动作可给）—— 验证：`LaneAnchorPickerDialog.test.ts` 的空态不渲染 / 只列 id 与失效原因两条断言；`useLaneCorrection.test.ts` 断言 `droppedAnchorIds` 含失效 id、首义基线不再含它
- [x] 4.3 `front/app/features/tags/components/console/LaneAnchorPickerDialog.vue`：新增失效节点提示区（列出 id + 「已随日报重生成失效」）、一键剔除动作（从预勾选集合移除、不发写请求）、空态不渲染（读取态与重试由既有「首义来源」只读块承担，此处不重复渲染） —— 验证：新增/扩展组件测试（`LaneAnchorPickerDialog.test.ts`）覆盖「空态不渲染」「列出 id」「剔除后确定不含该 id」
- [x] 4.4 同 composable：`saveDraft` 在提交前用**后端权威清单**（`dropped_section_ids`）剔除草稿里的失效 id 并提示，SHALL NOT 用「本地没见过就算没了」的启发式 —— 验证：新增 composable 用例断言「草稿含失效 id → 提交前被剔除、请求体不含该 id、发出剔除提示」
- [x] 4.5 归属项失败时，若错误文案命中「日报重生成」，把该节点移出草稿并告知，SHALL NOT 在下次保存继续提交 —— 验证：新增 composable 用例断言「某项归属失败后草稿不再含该节点、二次保存不再带它」
- [x] 4.6 回执区文案：首义项成功时追加「已剔除 N 个失效节点」—— 验证：新增 composable 用例断言回执文案含剔除数量

## 5. 存量清理 → G3

- [x] 5.1 一次性**只读**脚本 `scripts/db/scan-stale-lane-section-refs.sql` 扫 `topic_anchor_overrides.input_summary` 与 `section_assignment_overrides.section_id`，列出仍引用已删除小节的**行** —— 验证：已在本地库以 `BEGIN; … ROLLBACK;` 包裹跑通（零副作用）；当前基线：首义历史行 id=7 含已删除的 9931（**属预期，按 D9 不被改写**；话题 2 的最新行 id=14 已不含）、归属留痕 0 条
- [x] 5.2 脚本 SHALL NOT 原地改写历史留痕行（按 design.md 的 D9：修正以追加新留痕体现）—— 验证：脚本源码只有 SELECT；跑前跑后 `topic_anchor_overrides` = 12 行、`section_assignment_overrides` = 26 行，未变

## 6. 文档 → G1 G2 G3

<!-- doc-impact: flow, api -->

- [x] 6.1 `docs/reference/flow/topic-graph.md`「业务约束与不变量」补一条红线：日报重跑整份覆盖会换掉小节 id，人工修正留痕引用的节点因此可能失效；系统 SHALL 在读端点剔除并在写端点剔除回报，SHALL NOT 把「引用老化」与「用户选错」混为一谈 —— 验证：`grep -n "失效引用" docs/reference/flow/topic-graph.md` 命中
- [x] 6.2 `docs/reference/flow/daily-report.md` 补一句：重跑除批注锚点外，同样会让**人工修正留痕**引用的节点失效，处理口径见 topic-graph 的失效引用红线 —— 验证：`grep -n "失效引用" docs/reference/flow/daily-report.md` 命中
- [x] 6.3 `docs/reference/api/daily-reports.md`：anchor 读/写端点补 `dropped_section_ids` 字段与错误口径（不存在 → 剔除回报；跨版块 / 无向量 → 4xx；全部失效 → 4xx 可读拒绝）—— 验证：`grep -n "dropped_section_ids" docs/reference/api/daily-reports.md` 命中
- [x] 6.4 顺带修正同文件一处旧句：`docs/reference/flow/topic-graph.md` 红线 23 末尾仍写「人工修正 SHALL NOT 立即重算质心——质心只由下一次日报生成刷新」，与同文件「话题质心」节的现行语义（提交后立即重算，`add-daily-report-regenerate-entry` 起）、主 spec 的 `effective_from=immediate` 与代码实现均矛盾 —— 该句为那次归档的遗留，本 change 一并改成本现行口径 —— 验证：`grep -n "SHALL NOT 立即重算质心" docs/reference/flow/topic-graph.md` 输出 0 行

## 7. 测试 → G1 G2 G3

- [x] 7.1 `cd backend-go && go test ./internal/topicgraph/repository ./internal/topicgraph/handler ./internal/topicgraph/service` —— 期望：全部通过（含本次新增的失效引用用例：写端点剔除、读端点剔除、全部失效可读拒绝、跨版块仍致命、归属路径可区分错误）
- [x] 7.2 `cd front && pnpm test:unit features/tags/composables/useLaneCorrection.test.ts features/tags/components/console/LaneAnchorPickerDialog.test.ts --maxWorkers=2` —— 期望：全部通过（参数不带 `--`；含失效节点可见、一键剔除、草稿剔除、回执文案四个新增用例）
- [x] 7.3 存量只读盘点跑一次并核对结果 —— 期望（按 D9 修正后的口径）：**每个话题的最新一行留痕不含失效 id**（话题 2 最新行 id=14 ✅）；历史行仍含旧 id 属预期，SHALL NOT 被改写；归属留痕清单为空

## 8. 验证 → G1 G2 G3

- [x] 8.1 `cd backend-go && golangci-lint run ./... && go vet ./...` —— 期望：0 error
- [x] 8.2 `cd backend-go && go test ./internal/topicgraph/repository ./internal/topicgraph/handler ./internal/topicgraph/service` —— 期望：全部通过
- [x] 8.3 `cd backend-go && go build ./...` —— 期望：构建成功
- [x] 8.4 `cd front && pnpm lint && pnpm exec nuxi typecheck` —— 期望：0 error / 无类型错误
- [x] 8.5 `cd front && pnpm test:unit features/tags/composables/useLaneCorrection.test.ts features/tags/components/console/LaneAnchorPickerDialog.test.ts --maxWorkers=2` —— 期望：全部通过（参数不带 `--`）
- [x] 8.6 `cd front && pnpm build` —— 期望：构建成功
- [x] 8.7 `bash scripts/harness/check-standards.sh` —— 期望：无新增失败段
- [x] 8.8 `bash scripts/harness/doc-impact.sh verify --change fix-lane-anchor-stale-section-ids` —— 期望：无缺失域
- [x] 8.9 实机验证：把**用户原始报错的那个请求体**（10 个有效节点 + 已删除的 9931）打到真实接口 → 200、`dropped_section_ids:[9931]`、embedding 指纹不变、留痕只追加一行且不含 9931；归属端点两条文案分别命中（404「已被日报重生成替换」/ 400「不属于当前版块」）且未落库 —— 证据全部记在 `ui-verification/report.md` 的 B-1～B-4；弹窗视觉未做浏览器点击走查（原因与替代证据见该文档 D-1）

## 9. Review → G1 G2 G3

- [x] 9.1 派 `code-review` 子线程对照 `specs/lane-ops/spec.md` 与 `specs/lane-correction-surface/spec.md` 的 delta 与 `design.md` 的 Decisions 审「制品 + 实现 diff」，重点抓「写了但没生效」（写端点是否真的不再因失效 id 整单失败、读端点是否真的剔除了悬空 id、前端是否只按后端权威清单剔除、新留痕是否不再写入失效 id）—— 验证：意见按 High/Medium/Low 落 `review.md` 建账（零发现写显式「审毕无发现」声明行）
- [x] 9.2 review 意见逐条处置：High/Medium 必须修复或写明「已采纳/误报丢弃」理由 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/fix-lane-anchor-stale-section-ids` 退出码 0

## 10. 归档 → G1 G2 G3

- [ ] 10.1 归档前跑 `bash scripts/harness/intent-check.sh openspec/changes/fix-lane-anchor-stale-section-ids --phase archive` —— 期望：退出码 0
- [ ] 10.2 按 §12 补 flow 变更溯源：`docs/reference/flow/topic-graph.md` 与 `docs/reference/flow/daily-report.md` 的「变更溯源」表各补一行指向本 change 归档目录 —— 验证：`grep -n "fix-lane-anchor-stale-section-ids" docs/reference/flow/topic-graph.md docs/reference/flow/daily-report.md` 各命中一行
- [ ] 10.3 归档后核对主 spec：`openspec/specs/lane-ops/spec.md` 含「失效引用在人工修正中的可区分处理」与「人工修正留痕的历史完整性」两条 Requirement，`openspec/specs/lane-correction-surface/spec.md` 含「失效节点在工作面的可见与剔除」—— 验证：`grep -n "失效引用在人工修正中的可区分处理" openspec/specs/lane-ops/spec.md` 命中
