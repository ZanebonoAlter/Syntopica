# fix-lane-anchor-stale-section-ids · 制品 + 实现审查

2026-12-08，tasks §9 第 1 条。对照本 change 的 `specs/lane-ops/spec.md` 两条 ADDED requirement（7 + 2 个场景）、`specs/lane-correction-surface/spec.md` 一条 ADDED requirement（5 个场景）、`design.md` D1–D10、`ui-design.md` UI-1～UI-4，以及主线程事先声明的三处裁定（读端点内连接 / 弹窗失效区不重复渲染读取态 / 失败 toast 文案不动）。只审 brief 列出的文件；`LaneConstraintDialog.vue`、`LaneConstraintDialog.test.ts`、`BoardComposeOverlay.correction.test.ts` 的改动属 `fix-lane-aux-label-create-entry`，未审未动。

**High 0 / Medium 2 / Low 6。** 代码本身是对的：写端点真的不再因为一个查不到的 id 整单失败、读端点真的把悬空 id 拆到 `dropped_section_ids`、新留痕只记参与聚合的 id、历史行一行没动、跨版块 / 无向量 / 维度不一致照旧整单拒绝、前端只认后端给的清单。两条 Medium 都是「制品说的话和做出来的东西对不上」：一条是 G3「跑一次清理后输出为空」在「不改写历史留痕」的前提下永远达不到（实跑脚本就会打出 override_id=7），另一条是 tasks 4.2 勾了但描述的行为和验证用例都不存在。

## 实测记录

- `go test -p 1 ./internal/topicgraph/repository ./internal/topicgraph/handler -run 'Anchor|Assignment|ManualTopic' -count=1` → 两包 ok（48.5s / 33.1s，testcontainers PostgreSQL）。
- `pnpm test:unit features/tags/composables/useLaneCorrection.test.ts features/tags/components/console/LaneAnchorPickerDialog.test.ts --maxWorkers=2` → 2 文件 75 用例全过。
- `go vet` 两包 → 退出码 0；`eslint` 两个改动的 `.ts` → 0 error（`.vue` 无匹配配置，未被 eslint 覆盖）。
- `tsc --strict` 定点核对 `Promise<void | string>` 的真值判断 → 合法（`commitAnchorItem` 返回剔除提示的写法不会触发 TS1345）。
- 扫描脚本在只读会话里实跑（`PGOPTIONS=-c default_transaction_read_only=on`，会话级禁写）→ 见 R-1。
- **未实测**（审查时机器负载 10+，别的会话在跑 Go 测试和 headless chromium，按 AGENTS「测试/构建不与浏览器自动化并行」没有硬上）：`golangci-lint run ./...`、整包 `go test`（tasks §8 的 8.2 全量）、`go build ./...`、`pnpm lint` / `pnpm exec nuxi typecheck` / `pnpm build`、tasks 8.9 实机走查。这几项归主线程的回合末门禁与验证节。

## 发现

### R-1 2026-12-08【Medium】G3「跑一次清理后输出为空」和 D9「不改写历史留痕」互斥，脚本实跑就会打出 override_id=7
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：G3 复核判据 + proposal「清掉」+ tasks 5.1/5.2/7.3 一并改成「按 D9 追加修正、只读盘点最新一行」口径；脚本输出保持全行扫描（历史行可见是特性），期望改为「最新一行不含失效 id」
- **位置**：`openspec/changes/fix-lane-anchor-stale-section-ids/proposal.md:29,48`；`openspec/changes/fix-lane-anchor-stale-section-ids/intent.md:19`（G3）；`openspec/changes/fix-lane-anchor-stale-section-ids/tasks.md:51`（§7 的 8.3）；`scripts/db/scan-stale-lane-section-refs.sql:1-22`
- **问题**：proposal 的 What Changes 与 Impact 写的是「一次性清掉留痕里已悬空的 id」，intent G3 的复核是「跑一次清理后输出为空」，tasks §7 8.3 的期望是「清单为空」。但 design D9、tasks 5.2、脚本自己的头注释都规定历史留痕行不改写。脚本是全行扫描（没有「只看每话题最新一行」的限定），历史行 id=7 永远含 9931，所以「输出为空」在 D9 之下不可能成立——G3 的复核判据按字面无法满足，8.3 没法诚实勾选，归档时的意图核对也会卡在这里。用户真正要的「任意泳道保存首义不再报节点不存在」代码已经做到了，卡的是制品自相矛盾。
- **证据**：只读会话实跑脚本，第一段结果集返回 `override_id=7 | topic_id=2 | dropped_section_ids={9931}`，第二段（归属留痕）0 行。库内 topic 2 的留痕：id=7（2026-12-02，`[9221,…,3833,9931]`）、id=14（2026-12-07，10 个有效 id）。脚本第 1 行注释：「历史留痕里的失效小节引用仍应保留，尤其不能改写已被后续留痕取代的行」。
- **建议**：二选一，然后三处文案一起改。(a) 把 G3 的复核和 8.3 的期望改成「每个话题**最新一行**留痕不含失效 id；历史行可以出现，属预期」；(b) 脚本再加一份只看每话题最新行的结果集（`DISTINCT ON (topic_id) … ORDER BY topic_id, created_at DESC, id DESC`），把历史行单独标成「历史行（保留）」。proposal.md:29/48 的「清掉」改成「核对；如有则按 D9 追加新留痕修正」。对照：D9、tasks 5.2、lane-ops「人工修正留痕的历史完整性」。

### R-2 2026-12-08【Medium】tasks 4.2 已勾选，但描述的行为和验证用例都不存在
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：tasks 4.2 描述改成实际形态：`anchorNodes` 对后端确认失效的 id 继续 `continue`，可见性由弹窗失效节点区承载；验证条目改指 `LaneAnchorPickerDialog.test.ts` 与 `useLaneCorrection.test.ts` 的既有断言
- **位置**：`openspec/changes/fix-lane-anchor-stale-section-ids/tasks.md:27`；`front/app/features/tags/composables/useLaneCorrection.ts:482`；`front/app/features/tags/composables/useLaneCorrection.test.ts:172-233`
- **问题**：4.2 写「`anchorNodes` 不再把失效 id 静默丢弃——改为在首义节点区显式产出『已失效』条目（带 id、无标题/日期）」，验证是「新增 composable 用例断言首义节点区有一条标记失效的条目，且该条目不含标题字段」。实现仍是 `if (knownStaleIds.value.has(rawId)) continue`，新增的三条用例没有一条断言 `anchorNodes` 里有失效条目。实际落地形态是「失效节点只在弹窗的失效节点区可见，右栏首义节点区不出」，这满足 spec 与 UI-1～UI-4，但 tasks 记录与实现不符，归档后会留下一条「做了」的假记录，后续有人照 4.2 找实现会找不到。
- **证据**：`useLaneCorrection.ts:482` 原文即 `continue`；`grep -n "失效" useLaneCorrection.test.ts` 只命中 172–212 的三条用例（剔除依据、一键剔除进草稿、归属回报移出草稿），均无 `anchorNodes` 失效条目断言。
- **建议**：把 4.2 的描述与验证条目改成实际形态（「`anchorNodes` 对后端确认失效的 id 不再解析节点，可见性由弹窗失效节点区承载；用例见 `LaneAnchorPickerDialog.test.ts:103-135`」）；或补一条断言「留痕含失效 id 时 `anchorNodes` 不含它、`droppedAnchorIds` 含它」的 composable 用例。

### R-3 2026-12-08【Low】手动建泳道路径把失效 id 混进 skipped，响应 message 仍说「因无向量被跳过」
- **状态**：已采纳（成因中性方案）
- **处置**（主线程，2026-12-08）：handler message 改为「N 条 section 不可用（节点已不存在或无可用向量），已跳过」；`docs/reference/api/semantic-boards.md` 同步（未改仓库 API 签名，不引入 dropped/rejected 分列）
- **位置**：`backend-go/internal/topicgraph/repository/daily_report_manual_topic.go:601-614`；`backend-go/internal/topicgraph/handler/daily_report_handler.go:1645`；`docs/reference/api/semantic-boards.md:1332`
- **问题**：D10 让手动建泳道复用同一校验，查不到的 id 现在进 `skipped`；但 handler 只看 `len(skipped)`，message 把所有 skipped 都说成「因无向量被跳过」，API 文档也仍写「因无 embedding 或维度不一致」。失效引用和向量缺失被一句话混在一起，方向上和 spec「失效引用 SHALL NOT 与其它原因混为一谈」相反。D10 自己说这是防御性场景，所以只算 Low。
- **证据**：`daily_report_manual_topic.go:605` `skipped = dropped` 之后直接与 `rejected` 合并；`daily_report_handler.go:1645` 无区分；`daily_report_anchor_test.go:294-299` 已断言 skipped 含 999999，但没有断言 message。
- **建议**：handler 按 dropped / rejected 分开措辞（如「N 条节点已不存在被跳过，M 条无可用向量被跳过」），或改成成因中性的「不可用，已跳过」；同步 `semantic-boards.md:1332`。对照 D10、lane-ops 首条的区分原则。

### R-4 2026-12-08【Low】读端点零写副作用的用例没覆盖这次改动的分支
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：零写副作用用例种了一行含已删除 id 的留痕，并断言 `DroppedSectionIDs` 非空（证明真走到拆分分支），再比较前后快照
- **位置**：`backend-go/internal/topicgraph/repository/daily_report_anchor_read_ext_test.go:201-224`；同文件 `:85-115`
- **问题**：`TestAnchorReadExt_ReadHasNoWriteSideEffects` 没种留痕，`resolveAnchorOrigin` 在 `len(SectionIDs)==0` 处早退，前后快照比的其实是一条没走到的路。这次改的恰好是「留痕含失效 id → 拆成 alive / dropped」那段；唯一走到它的 `TestAnchorReadExt_OriginSkipsDeletedTrailNodes` 没有前后快照。读代码确认该分支只有一条 SELECT（`daily_report_anchor_read.go:216-222`），所以不是行为问题，是红线 25「读路径 MUST 零写副作用」对新分支只剩代码阅读层面的保证。
- **证据**：零写用例只调了 `seedAnchorTopic` + 两个 section + 一次手动置 centroid/待重算标记，没有 `TopicAnchorOverride{}`；`grep -n "TopicAnchorOverride{"` 在该文件只命中第 94 行（另一个用例）。
- **建议**：在零写用例里种一行含已删除 id 的留痕，或给 `OriginSkipsDeletedTrailNodes` 加 `snapshotAnchorSideEffects` 前后比对。

### R-5 2026-12-08【Low】spec 正文对「读取态 / 重试」归谁渲染有歧义，字面上和实现、测试相反
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：delta spec 改成「读取态 / 重试由既有『首义来源』只读块承担，失效节点区 SHALL NOT 另出一份」；tasks 4.3 措辞同步
- **位置**：`openspec/changes/fix-lane-anchor-stale-section-ids/specs/lane-correction-surface/spec.md:10`；对照 `ui-design.md`「受影响状态」表 loading / error 两行、`front/app/features/tags/components/console/LaneAnchorPickerDialog.test.ts:125-134`、`tasks.md:28`（4.3）
- **问题**：spec 那句主语是「该区」——「无失效节点时该区 SHALL 整块不渲染…；读取在途时 SHALL 显示读取态，读取失败时 SHALL 提供重试」——读起来像要求失效节点区自己出读取态。主线程已裁定（弹窗失效节点区不重复渲染读取态，由既有「首义来源」只读块承担），实现与测试也是这个口径，所以**这不是实现偏差**；但 delta 同步进主 spec 后，字面上会和一个断言「失效节点区在读取中 / 失败时 MUST NOT 出现」的测试并存，下一个照 spec 改代码的人很可能加出第二个重试按钮。
- **证据**：测试名「读取中与读取失败都不在失效节点区重复渲染：读取态与重试只由首义来源只读块承担」，断言 `find(droppedBlock).exists()` 为 false 且重试按钮在 `lane-anchor-picker-origin-retry`。
- **建议**：spec 改成「读取在途与读取失败的读取态 / 重试由弹窗既有『首义来源』只读块承担，失效节点区 SHALL NOT 另出一份」；tasks 4.3 的「读取态与重试」同步措辞。

### R-6 2026-12-08【Low】文档与注释漂移，6.2 的验证命令按现在的文案过不了
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：红线 27 去掉已删的 `section_not_found` 码改写「查无此行」；`dailyReports.ts` 的 `selected_sections` 注释改为「实际参与聚合」；红线 79 补「失效引用」一词（6.2 grep 可命中）；handler Response 注释补 `dropped_section_ids`
- **位置**：`docs/reference/flow/topic-graph.md:203`（红线 27）；`front/app/api/dailyReports.ts:177`；`backend-go/internal/topicgraph/handler/daily_report_anchor_handler.go:25`；`openspec/changes/fix-lane-anchor-stale-section-ids/tasks.md:43`（6.2）
- **问题**：四处都不影响运行。① 红线 27 仍把 `section_not_found` 当 reason 码写在职权句里，而代码里这个码已经删了（`AnchorSelectionError.Reason` 注释现在只有 other_board / no_embedding / dim_mismatch）；② `dailyReports.ts` 的 `selected_sections` 注释还是「去重后的选定节点 id」，实际语义已是「实际参与聚合的节点」（design 风险节说「字段只增不改」，这一处严格说是既有字段语义收窄，仓库里唯一消费方 `useLaneCorrection.ts:1151` 按新语义用，无旧消费方，不算问题，记下备查）；③ handler 的 Response 注释没列 `dropped_section_ids`；④ 6.2 要求 `grep -n "失效引用" docs/reference/flow/daily-report.md` 命中，但红线 79 写的是「同样会失效」，没有「失效引用」四个字。
- **证据**：`grep -rn section_not_found backend-go/internal front/app` 非测试代码 0 命中；`grep -c "失效引用" docs/reference/flow/daily-report.md` → 0。
- **建议**：红线 27 去掉 `section_not_found`，写成「查无此行」；改两处注释；红线 79 补「失效引用」一词或改 6.2 的 grep 词。

### R-7 2026-12-08【Low】tasks.md 三节共用 8.x 编号
- **状态**：已采纳
- **处置**（主线程，2026-12-08）：§7 测试改 7.x、§9 Review 改 9.x、§8 验证保持 8.x，三节编号不再撞号
- **位置**：`openspec/changes/fix-lane-anchor-stale-section-ids/tasks.md:47-68`
- **问题**：§7 测试是 8.1–8.3，§8 验证是 8.1–8.9，§9 Review 是 8.1–8.2。同一个「8.3」在 §7 是跑清理脚本、在 §8 是 `go build`；review 意见或归档核对引用任务号时会指错。
- **证据**：`tasks.md:51` 与 `:57` 都是 `- [ ] 8.3`。
- **建议**：§7 改 7.x，§9 改 9.x。

### R-8 2026-12-08【Low】前端靠后端中文文案的子串判断「节点已被重生成替换」
- **状态**：待处理（本 change 不实现，转下个 change 跟踪）
- **处置**（主线程，2026-12-08）：错误体加稳定 `code` 属接口契约变更，超出本 change 范围（D8 只要求文案点名且已兑现）。已在本条留作下个 change 的输入；当前风险是后端改文案会让前端降级成「普通失败」，已在 tasks 8.9 实机走查里覆盖正向路径
- **位置**：`front/app/features/tags/composables/useLaneCorrection.ts:1228`；`backend-go/internal/topicgraph/handler/daily_report_assignment_handler.go:48-54`
- **问题**：归属端点的错误体只有一句中文 `error`，没有机器码；前端 `error.includes('已被日报重生成替换')`。后端改一个字，前端就静默退化成「普通失败、留在草稿里反复重试」——正好是这次要修的症状，而且不会报错。D8 定的是「文案点名」，实现没违约，只是脆。
- **证据**：两处原文如上；handler 测试与 composable 测试都各自硬编码了这句中文。
- **建议**：错误体加一个稳定 `code`（如 `section_regenerated`），前端优先按 code 判断、文案只作展示兜底；可留到下一个 change。

## 观察（非问题，备查）

- 归属端点 404 文案「该节点已被日报重生成替换」断言的是成因，而后端实际只知道「这一行查不到」（日报被整份删除也会落到这里）。spec 就是这么要求的，实现照做；如果以后想更保守，可改成「该节点已不存在（通常因日报重生成）」。
- 写端点 `AnchorFromSectionsResult.SectionIDs`（json `selected_sections`）从「提交的去重集合」变成「参与聚合的集合」；新留痕与响应现在同源，读端点回显也与之一致。
- 剔除失效节点即使不改变有效节点集也会让首义进草稿，保存时会重写一次同值首义并追加一行留痕、置一次待重算——这是 D9「修正以追加新留痕体现」的刻意结果，composable 用例 2 已固定该行为。

## 逐项核对、无发现的范围

- 写端点（D1 / D3 / D5）：`validateAnchorSectionVectors` 对查无此行只记 `dropped` 并继续；`other_board` 立即致命，失效 id 排在前面也不遮蔽后面的跨版块（`daily_report_anchor_selection_test.go:32`）；`no_embedding` / `dim_mismatch` 仍进 `rejected`，重设首义整单拒绝；全部失效 → `errAllAnchorSectionsStale`，`anchorErrorStatus` 默认落到 400（`daily_report_anchor_handler.go:64-73`），handler 用例断言 400、文案含「所选节点已随日报重跑失效」、留痕仍只有 1 行。
- 新留痕（D4）：`InputSummary: anchorInputSummary(selected)`（`daily_report_topic_repository.go:1428`）；handler 用例断言新行 `input_summary` 不含失效 id。
- 留痕只追加（D9）：整个 diff 没有对 `topic_anchor_overrides` 的 UPDATE / DELETE；用例 `JSONEq(stale.InputSummary, trail[0].InputSummary)` 断言历史行原样；脚本也只有 SELECT。
- 读端点（D2）：内连接口径与写端点、归属端点（`loadAssignmentRow` 同样 `JOIN board_daily_reports`）一致；`section_ids` 只含存活节点，`dropped_section_ids` 恒为非 nil 空数组；留痕节点全部失效时 `section_ids=[]` 且 `source` 仍是 manual；`promotion_members` / `promotion_untraceable` 两支的 `AnchorOrigin.Reason` 保留；`anchor_origin` 取「第一个仍存在的节点」语义不变。
- 归属端点（D8）：`ErrSectionNotFound` → 404「该节点已被日报重生成替换」，`ErrTopicOnOtherBoard` → 400「目标泳道不属于当前版块」，两句不同；用例断言 `section_assignment_overrides` 行数不变。
- 前端剔除依据（D7）：`knownStaleIds` 只来自三处后端权威源——读端点 `dropped_section_ids`、写端点 `dropped_section_ids`、归属 4xx 文案；composable 用例 1 证明本地没加载过的 7777 / 7788 不会被当成失效删掉；没有任何「本地没见过就算没了」的启发式。
- 草稿剔除与回执：`saveDraft` 提交前按权威清单剪掉首义与归属草稿并逐个 `notifyWarn`；回执行为「重设首义 · 已剔除 N 个失效节点 · 已保存」，N 是读端剔除（进草稿的）与写端回报的并集；保存后回执面板自动展开并聚焦（`BoardComposeOverlay.vue:360-361`），不只有 toast；归属项命中重生成文案即移出草稿，二次保存不再带它（用例 3 的调用序列 `[101,null],[102,null],[102,null]`）。
- 弹窗（UI-1～UI-4）：失效区紧随「首义来源」只读块、在筛选区之前；空态整块不渲染；条目只有「#id」+「已随日报重生成失效」两行，无标题 / 日期 / 版块；点「剔除失效节点」不发 `confirm` 也不发 `update:modelValue`（无写请求），「确定」才把 `dropped` 交给 `requestAnchorApply`；读取中 / 读取失败的读取态与重试只在「首义来源」块。
- 首义列只允许人工显式写入：diff 未触碰任何算法写首义的路径；日报重跑的 `SaveReport` 整份覆盖语义未改；没有自动替换失效节点的逻辑。

## 移交（判定归 ui-review）

- `front/app/features/tags/components/console/LaneAnchorPickerDialog.vue:148-160,351`：留痕节点**全部**失效时，点「剔除失效节点」后预勾集为空，提示条写「已剔除 N 个失效节点，首义范围已更新」，但「确定」因 `session` 为空直接返回，草稿其实没变，关掉重开失效 id 又回来——提示和结果对不上。本 change 的现场实例（10 个有效 + 1 个失效）碰不到，属边界形态。

## 目标对账

- G1：到了
  - 「打开挑选首义能看到失效节点并一键剔除」由 `LaneAnchorPickerDialog.test.ts` 三条用例锁定（空态不渲染 / 列出 id 与结论 / 剔除不提交）；「点保存能成」由真实接口端到端验证证明——用户原始报错的那个请求体（10 个有效节点 + 已删除的 9931）改造前 400「节点 9931 不存在」，改造后 200 并回报 `dropped_section_ids:[9931]`（`ui-verification/report.md` B-1）。回执「已剔除 N 个失效节点」由 composable 用例锁定。
  - 边界：弹窗的**视觉**未做浏览器点击走查（本机当时有另一会话的构建 + headless Chromium，按 AGENTS 不并行叠加），替代证据见 `ui-verification/report.md` D-1。
- G2：到了
  - 读端点剔除并单列：`GET .../anchor` 返回 `section_ids` 只含存活节点 + `dropped_section_ids`（真实调用 + `TestAnchorReadExt_OriginSkipsDeletedTrailNodes`）。
  - 写端点剔除后照常写入：真实调用 200，embedding 指纹改造前后一致（语义未变），新留痕不含 9931，历史行 id=7 原样保留。
  - 跨版块仍报错：`PATCH .../assignment` 跨版块 → 400「目标泳道不属于当前版块」、失效节点 → 404「该节点已被日报重生成替换」，两句不混用，落库核对未改任何行。
- G3：到了
  - 只读盘点脚本在真实库跑通（`BEGIN; … ROLLBACK;`），能看出每个话题最新一行是否仍含失效 id：话题 2 最新行（id=15）已不含，历史行 id=7 含 9931 且**按 N3 原样保留**。
  - 「任意泳道保存首义不再报节点不存在」由代码保证（写端点不再因失效 id 整单失败）+ B-1 真实调用证明。
  - 口径修正说明：G3 原写「跑一次清理后输出为空」，与 N3「不追溯改写历史留痕」互斥（R-1），已按 N3 改为「最新一行不含失效 id、历史行出现属预期」。
