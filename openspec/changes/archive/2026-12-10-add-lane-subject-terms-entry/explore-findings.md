
## 约束/主体词接口契约（GET/PUT + 反馈）
<!-- goal: G1 -->

后端接口（只读事实，本期不改后端）：

**GET `/api/daily-reports/topics/:id/constraints`**（`backend-go/internal/topicgraph/handler/daily_report_constraint_handler.go:69-91`）返回 `data = { constraints: [...], subject_terms: [], subject_aliases: [] }`。`stringListOrEmpty`（:94-101）保证 nil 序列化为 `[]` 而非 null。**没有 `term_feedback`**（反馈只在写路径）。

**PUT 同一路由**（`daily_report_constraint_handler.go:129-191`）：请求体 `{constraints: [{term,mode,margin,max_distance}], subject_terms?: string[], subject_aliases?: string[]}`；`SubjectTerms/SubjectAliases` 是 `*[]string`（:144-145）——**字段缺省 = 不动该列，出现 = 全量覆盖（`[]` 即清空）**，每个列表独立判断（:163-176，缺一个就回填 current）。响应 `data = {constraints, subject_terms, subject_aliases, term_feedback}`（:184-190）。

校验（`backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:169-215`）：`LaneSubjectTermMaxLen = LaneConstraintTermMaxLen = 100`（`daily_report_models.go:765`），`LaneSubjectTermMaxCount = 30`；trim→丢空→大小写不敏感去重（原样保留输入大小写）→超长/超数 `400`。写入与约束同一事务（:220-250 `ReplaceTopicLaneConfiguration`），校验失败不落库。

`term_feedback` 形状（`backend-go/internal/topicgraph/repository/daily_report_subject_terms_feedback.go:30-79`）：顶层 `hit_sections / decidable_sections / hit_rate(null 或数字) / state(ok|low|undecidable) / hint? / window / terms[]`；`terms[]` 每条 `{term, source(subject|alias|constraint), hit_sections, decidable_sections, hit_rate, state, hint?}`。`hint` 文案后端已给中文原文（:26-29），前端**原样展示**。可判定段落 = 0 → 全 `undecidable` + `hit_rate=null`，界面不得显示 0%。文档全文口径：`docs/reference/api/daily-reports.md:739-838`。

**引用**：backend-go/internal/topicgraph/handler/daily_report_constraint_handler.go:69-191、backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:169-250、backend-go/internal/topicgraph/repository/daily_report_subject_terms_feedback.go:30-79、docs/reference/api/daily-reports.md:739

<!-- pinned 2026-12-09T15:59:29Z -->

## 手动建泳道接口不接受主体词（新建面板只能两步走）
<!-- goal: G1 -->

`POST /api/semantic-boards/:id/persistent-topics/manual` 的 handler `createManualTopic`（`backend-go/internal/topicgraph/handler/daily_report_handler.go:1599-1651`）请求体只有 `{label, section_ids, constraints}`（:1606-1610），**没有 `subject_terms` / `subject_aliases`**；服务端 `PrepareManualLaneConstraints` → `CreateManualTopicWithConstraints`（:1622-1630）也不写主体词列。

权威口径写在 `docs/reference/api/daily-reports.md:839`：「**主体词暂不随建泳道写入**……目前**不接受** `subject_terms` / `subject_aliases`（传了也忽略）；主体词只能经 `PUT /daily-reports/topics/:id/constraints` 写入——建完泳道后再配一次。这是本期限制」。

另：`BoardPersistentTopic` 的 `SubjectTerms/SubjectAliases` 是 `json:"-"`（`backend-go/internal/topicgraph/repository/daily_report_models.go:100-101`），所以 `GET /semantic-boards/:id/topics`、`PATCH topics/:id`、建话题响应**都不透出**这两个字段——主体词只能从 `GET /topics/:id/constraints` 读。

→ 前端「新建泳道」面板若要让主体词随建泳道一起配，只能**建完后再发一次 PUT**（`createManualLane` 返回 `topic.id`：`front/app/api/persistentTopics.ts:171-174, 342-352`；response 经 `camelizeKeys`，是 camelCase）。该 PUT 失败会留下「有泳道无主体词」的结果，且命中率反馈只有这一次 PUT 才有。这是 propose 阶段必须显式决策的点（N1 说不改后端 → 不能靠扩请求体解决）。

**引用**：backend-go/internal/topicgraph/handler/daily_report_handler.go:1599-1651、backend-go/internal/topicgraph/repository/daily_report_models.go:100、docs/reference/api/daily-reports.md:839、front/app/api/persistentTopics.ts:410-430

<!-- pinned 2026-12-09T15:59:29Z -->

## 前端 API 层：主体词被丢弃 + 无 camel 归一
<!-- goal: G1 -->

前端 API 层（`front/app/api/dailyReports.ts`）现状：

- `getTopicLaneConstraints(topicId)`（:739-745）返回类型 `ApiResponse<{ constraints: TopicLaneConstraint[] }>`，**把 `subject_terms` / `subject_aliases` 丢了**（只取 `res.data?.constraints`）；`putTopicLaneConstraints(topicId, constraints)`（:753-770）请求体只发 `{constraints:[{term,mode,margin,max_distance}]}`，**不发 subject_terms**，响应同样只取 constraints，`term_feedback` 被丢弃。两个函数都要改签名（加主体词入参 / 回出参）。
- `TopicLaneConstraint` 类型在 :520-533，`TopicLaneConstraintInput` :535-540；**没有任何 subject_terms / term_feedback 的 TS 类型**，需要新增（建议放同文件 :520 附近，命名 `LaneSubjectTerms` / `LaneTermFeedback`）。
- **无自动 snake→camel 转换**：`front/app/api/client.ts:47-77` 原样返回 `data.data`（全仓也没有 camel 中间件）。所以响应字段必须按 snake_case 读（`subject_terms` / `href...`）。反例警示：`normalizeLaneConstraint`（dailyReports.ts:542-556）读的是 `payload.topicId` / `payload.maxDistance` / `payload.embeddingModel`，而 `laneConstraintResponse`（handler :31-46）发的是 `topic_id` / `max_distance` / `embedding_model` → **这三项运行时恒为 undefined/'' / null（="$>现状既存 bug），不要照这个模式给主体词写 normalizer**。`front/app/api/persistentTopics.ts` 的做法才是对的（显式 `camelizeKeys`）。
- 测试基线：`front/app/api/dailyReports.test.ts:23-39` 用的就是 snake（`anchor_source`），会锁住响应形状；加字段后需同步该用例（可断言 `subject_terms` 透出）。

**引用**：front/app/api/dailyReports.ts:520-556、front/app/api/dailyReports.ts:735-772、front/app/api/client.ts:47-77、front/app/api/dailyReports.test.ts:23

<!-- pinned 2026-12-09T15:59:55Z -->

## 修正工作面约束数据流（useLaneCorrection 基线/草稿/逐项 PUT）
<!-- goal: G1 -->

修正工作面（`mode="correction"`）的辅助标签数据流全在 `front/app/features/tags/composables/useLaneCorrection.ts`，不是 `useLaneConstraint`：

- 取数：`loadConstraints()`（:1283-1310）调 `getTopicLaneConstraints(topicId)`，把 `res.data.constraints` 同时写入 `constraintBaseline`（:1021，null=未就绪→禁止写，因 PUT 是全量覆盖）与 `constraintDraft`（:1023）。**主体词需要在这里与约束一起入基线/草稿**，否则保存时会被 PUT 全量覆盖掉（后端 subject 字段缺省=不动，所以只要不打包就不会误清，但也读不到/改不了）。
- 草稿项派生：`constraintItems`（:1053-1076）按 term diff 出 add/mode/delete；`applyConstraintItem`（:1071-1077）把单条叠到基线。
- 落库：`commitConstraintItem(item)`（:1161-1172）→ `submitChange({kind:'constraint', topicId, constraints: target.map(toConstraintInput)})`；transport 在 :247-249 调 `putTopicLaneConstraints`，**只回 `{success,error,constraints}`，`term_feedback` 在 `res.data` 里被丢掉** → 要展示命中率必须在这条链上补字段（`submitChange` 的返回类型见 :113-117）。
- 保存节奏：每项变更 = 一次 PUT（整集覆盖），一次「保存」= N 次 PUT；因此命中率反馈是**逐项、逐次返回**的，最后一次才代表全部词。逐项回执在 `draftReceipts`（:1031 附近）。
- 「辅助标签 M」徽标 `constraintCount`（:1033）= 草稿约束条数；入口按钮在 `BoardComposeOverlay.vue:643-650`（`data-testid="lane-correction-open-constraints"`，文本「辅助标签 N」）。

**引用**：front/app/features/tags/composables/useLaneCorrection.ts:1021-1077、front/app/features/tags/composables/useLaneCorrection.ts:113-117、front/app/features/tags/composables/useLaneCorrection.ts:236-250、front/app/features/tags/composables/useLaneCorrection.ts:1161-1172、front/app/features/tags/composables/useLaneCorrection.ts:1283-1310、front/app/features/tags/components/console/BoardComposeOverlay.vue:643

<!-- pinned 2026-12-09T15:59:55Z -->

## LaneConstraintDialog 结构与受控契约
<!-- goal: G1 -->

`front/app/features/tags/components/console/LaneConstraintDialog.vue`（修正工作面的「辅助标签」弹窗，`AppDialog size="md"`）：

- props（:12-21）：`modelValue / rows / deleted / dirtyTerms / loading / error / disabled`；emit（:23-30）：`update:modelValue / add(term, mode, selection) / remove(term) / restore(term) / mode(term,mode) / retry`。**组件本身不调 API**——纯受控视图，状态全在 `useLaneCorrection`。
- 结构：`<p class="lcd-note">保存后生效</p>`（:176）→ loading/error 二态 → 空态（:185）/ 行列表 `<ul aria-label="辅助标签约束">`（:186-213，每行 `term + 裸词近似(title) + 未保存 + 必须/偏好切换 + 移除`，已删行 `data-testid="lane-constraint-deleted"`）→ 添加表单 `<form class="lcd-form">`（:215-291，`AppInput` 是 combobox 搜索 + 模式切换 + 添加 + 下拉 listbox）。
- 现有测试钩子（改布局时必须保留）：`lane-constraint-dialog / -loading / -error / -retry / -empty / -row / -deleted / -term / -draft-mode / -submit / -mode / -remove`。
- 行内已经用原生 `:title="row.anchorHint"`（:191、:203）——按规范这是违规写法（见 tooltip 那条 pin），本 change 顺带可换成 `AppTooltip`。
- 组件内**没有分区标题**；加「主体词 / 别名」区就得引入新的可见文案节点（直接撞见下方测试约束 pin「常量文案节点 8」）。

**引用**：front/app/features/tags/components/console/LaneConstraintDialog.vue:12-30、front/app/features/tags/components/console/LaneConstraintDialog.vue:176-291

<!-- pinned 2026-12-09T16:00:18Z -->

## LaneConstraintScope（新建泳道草稿面板）结构与上游提交链
<!-- goal: G1 -->

`front/app/features/tags/components/console/LaneConstraintScope.vue`（新建泳道左栏面板，块头可折叠）：

- 全仓唯一调用点：`BoardComposeOverlay.vue:714-718`，**恒传 `draft`，`:topic-id="null"`**（非 draft 分支只被测试覆盖，实际不再走）。所以「新建泳道面板」= 纯草稿：不 GET、不 PUT、没有 topic id ⇒ **拿不到命中率反馈**（反馈只能对已存在话题算）。
- props/emit（:26-35）：`topicId / draft`；`emit('update:draftConstraints', rows: Array<{term, mode}>)`。草稿行集变化即上报（:80-88，deep watch）。
- 上游：`BoardComposeOverlay.vue:145` `draftConstraints` ref → 传给 `useLaneCompose` 的 `draftConstraints` 选项（`BoardComposeOverlay.vue:137`）→ `useLaneCompose.save()`（`front/app/features/tags/composables/useLaneCompose.ts:820-825`）在**有约束时**才带第 4 参调 `createManualLane(boardId, label, ids, constraints)`；`front/app/api/persistentTopics.ts:413-430` 组 `{label, section_ids, constraints:[{term,mode}]}`。**主体词要随保存提交，必须在这里扩参并面对「create 接口不收」的限制**（见另一条 pin）。
- 文案现状：占位 `placeholder="输入主体词，如：以色列"`（:166，**本 change 要改的唯一前端「主体词」误称**）、块头标题「辅助标签」（:127）、徽标「立即生效」/草稿「保存后生效」（:129）、空态「未绑定辅助标签」（:141）、行内「必须 / 偏好」（:158）。
- 组件里有 4 处裸 `<button>`（:114 toggle、:130 retry、:151 mode、:167 draft-mode、:174 remove）——**新增控件必须用 `AppButton`/`AppInput`，否则撞 `primitives-contract.test.ts` 的 rawButton 基线（429，只降不升）**。

**引用**：front/app/features/tags/components/console/LaneConstraintScope.vue:26-90、front/app/features/tags/components/console/LaneConstraintScope.vue:160-180、front/app/features/tags/components/console/BoardComposeOverlay.vue:137-145、front/app/features/tags/components/console/BoardComposeOverlay.vue:714、front/app/features/tags/composables/useLaneCompose.ts:805-832、front/app/api/persistentTopics.ts:413-430

<!-- pinned 2026-12-09T16:00:20Z -->

## 误导文案唯一位置 + 文档口径一致性
<!-- goal: G2 -->

误导文案全量清点（前端 + 文档）：

**前端只有一处**把约束叫「主体词」：`front/app/features/tags/components/console/LaneConstraintScope.vue:166` `placeholder="输入主体词，如：以色列"`。全仓 `grep -rn "主体词\|主体术语" front/app` 只此 1 处（其余命中是「别名」在别处的正常用法）。`LaneConstraintDialog.vue` 的占位是「搜索标签」（:219）——**不含误称，无需改文案，但它是唯一有搜索/标签联想的入口**。

**`docs/reference/` 没有声称界面上有主体词入口的句子**（不存在「文档说界面有、界面却没有」的错配需修）。相关文档现状：
- `docs/reference/api/daily-reports.md:766`「恒为数组……只能经 `PUT` 写入，`GET /semantic-boards/:id/topics` 不透出这两个字段」——准确；
- `docs/reference/api/daily-reports.md:839`「主体词暂不随建泳道写入……建完泳道后再配一次。这是本期限制」——本 change 落地后**这句需要改口径**（前端有了入口，但建泳道仍不带，写法要区分「接口限制」与「界面入口」）；
- `docs/reference/flow/daily-report.md:514/518`（约束 74/77）、`flow/semantic-board.md:636` 只讲判定与展示口径，不涉入口；
- `openspec/specs/topic-lane-constraint/spec.md:315`「主体术语配置的命中率反馈」是后端契约，不是界面契约。

→ 本 change 完成后需补的文档：`api/daily-reports.md:766/839` 口径改述（入口位置）、以及一条 flow/lane-correction 侧的「界面入口」溯源。propose 阶段应把「文档口径与界面一致」写进验收项。

**引用**：front/app/features/tags/components/console/LaneConstraintScope.vue:166、docs/reference/api/daily-reports.md:766、docs/reference/api/daily-reports.md:839、openspec/specs/topic-lane-constraint/spec.md:315

<!-- pinned 2026-12-09T16:00:57Z -->

## tooltip 合规做法与 spec 口径
<!-- goal: G2 -->

tooltip 合规做法（结论：用 `AppTooltip`，别用原生 `title=`，与「不承载解说性长句」不冲突）：

**现成组件**：`front/app/components/common/AppTooltip.vue`（不是 `components/ui/`）——props `content / disabled / placement / delay(400) / multiline / tone('tooltip'|'surface')`，内胆 `UTooltip`，层级 `Z_INDEX.toast`；有 `#content` 插槽可放多行。`front/app/components/ui/` 下**没有** tip/hint 专用外壳。

**规范要求**：`docs/reference/standard/frontend/theming.md:118`（统一组件表：AppTooltip = 悬浮提示，**禁用「原生 `title=` 充当可访问名」**）；`code-style.md:188`（与 :186 同在「## 12. 公用控件与样式红线」，起始 :182）「悬浮提示 MUST 用 `AppTooltip`，MUST NOT 以原生 `title=` 充当可访问名」。→ 本 change 若加 tooltip，**必须** `AppTooltip`；顺手把 `LaneConstraintDialog.vue:191/203`、`LaneConstraintScope.vue:149` 的行内 `:title=` 一起收口更一致（可选择，非强制）。

**spec 给 tooltip 留了口子**：`openspec/specs/lane-correction-surface/spec.md:218`「产品界面不承载解说性长句」，其禁表第 1 行明写「操作口径的并列解释 → 由**交互自身的视觉**（…、**tooltip**）承担」（:222-226 表），且只说「解说性内容 SHALL 只存在于评审外壳」（:230）。同口径在 `docs/reference/standard/frontend/interaction.md:67`（「由什么承担：交互自身的视觉差异 + tooltip」）。→ **tooltip 是被点名的合规承载方式；把「必须=含词才进 / 偏好=打平裁判不拦」放进 tooltip 不违规**，但不要写成常驻长句块。

**守卫不受影响**：`front/app/components/ui/primitives-contract.test.ts` 只数 rawButton(429)/rawSelect(21)/nativeDate(1)/transitionAll(0)/满高骨架(0)（:46-53、:335-339 `toBeLessThanOrEqual`）与试点文件的字面量 z-index（:458，本两组件不在 `PILOT_FILES`）；**`title=`、自定义浮层都不在扫描范围**，基线不需要动。唯一硬约束是「别新增裸 `<button>`」（Scope 里已有 5 处裸 button 会被计入总数）。

真实用例（照抄写法）：`front/app/features/articles/components/ArticleTagList.vue:96-106`、`front/app/features/settings/components/FeedDetailEditor.vue:137-166`、`front/app/features/ai/components/CapabilitySwimlane.vue:146-170`。`features/tags/` 下目前**零 AppTooltip 使用**。

**引用**：front/app/components/common/AppTooltip.vue:1-60、docs/reference/standard/frontend/theming.md:118、docs/reference/standard/frontend/code-style.md:182-188、openspec/specs/lane-correction-surface/spec.md:218-231、docs/reference/standard/frontend/interaction.md:67、front/app/components/ui/primitives-contract.test.ts:46

<!-- pinned 2026-12-09T16:00:57Z -->

## 必须同步的测试与会红的断言
<!-- goal: G1 -->

必须同步的前端测试与「会红的断言」（改这两组件/composable 前先看这张表）：

1. `front/app/features/tags/components/console/LaneConstraintDialog.test.ts`（18 个 it）
   - **`it('常量文案节点不超过 12（排除约束行和结果行）')`**（:267-296）：数 `[role=dialog]` 内非常量文本节点 + `input[placeholder]` 数量，`expect(phraseCount()).toBe(8)`。**新增任何可见区标题 / 说明 / 第二个 placeholder 都会让期望值变化**——要么调数字（并说明理由），要么把「主体词」区的文案塞进 tooltip content（`UTooltip` 关闭时不渲染文本，通常不计数）。
   - **15 处 `dialog.get('input')`**（:63/73/83/97/110/121/132/147/165/174/190/207/226/245/270）与 `dialog.get('input[role="combobox"]')`（:41）：`get()` 要求唯一命中，**弹窗里加第二个 `<input>` 会直接抛错**。改造方向：新输入框必须有独立 `data-testid`，并把老用例改成限定选择器（如 `[data-testid="lane-constraint-term"] input`）。
2. `front/app/features/tags/components/console/LaneConstraintScope.test.ts`（13 个 it）
   - 用 `wrapper.find('#lane-constraint-term')`（:87/141/149/184/187/232/270/291/294）——**新输入框的 `input-id` 必须换名**（如 `lane-subject-term`），否则 id 冲突。
   - `it('块头常驻且默认折叠…')`（:59）断言 `wrapper.text()` 含「辅助标签」；`it('展开后加载并渲染空态')`（:72）断言空态文案「未绑定辅助标签」→ **改标题或空态会红**。
   - `it('界面不出现派生机制解释句')`（:240-253）禁词 `不影响生命周期 / 只影响吸附 / 重心`——tooltip 文案别踩这三个词。
   - 草稿模式两例（:256-305）断言 `update:draftConstraints` 的 payload **精确等于 `[{term, mode}]`**——主体词若也走这个事件，payload 形状变化会让 `toEqual` 红，需要同步或用新事件。
3. `front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts`（32 个 it）
   - `beforeEach` mock（:133-134）：`getTopicLaneConstraints` 返回 `{constraints: []}`、`putTopicLaneConstraints` 原样回 `{constraints}`（**无 subject_terms / term_feedback**）→ 新代码若读 `data.subject_terms` 必须容忍缺省（`?? []`），否则全部 32 例崩。
   - 辅助标签相关：`it('搜索中的 Esc 不关闭辅助标签弹窗或工作面')`（:463）、`it('新增、移除、切换模式不写接口，关窗后徽标同步')`（:478，断言 `lane-constraint-row` 长度 3、`辅助标签 N` 文本、`保存 · N`）；`:230` 断言右栏动作区按钮文本数组 `['保存 · 0','挑选首义','辅助标签 0']`；`:525` 断言逐项回执文案 `'新增辅助标签：模型发布 · 已保存'`。→ **标签改名（如「辅助标签」→「辅助标签与主体词」）会连带改这 4 处**。
   - helper `addConstraint`（:88-100）依赖 `[data-testid="lane-constraint-term"] input` 唯一。
4. `front/app/features/tags/composables/useLaneCorrection.test.ts`（53 个 it）：`it('写入口单一：改名 / 归属 / 首义 / 标签都只在保存时调用 submitChange')`（:506）与 transport 断言会锁约束 PUT 的调用形状；主体词若新增独立写入口（如「保存时才写主体词」）会撞这条。
5. 其它：`front/app/api/dailyReports.test.ts:23`（响应形状）、`front/app/components/ui/primitives-contract.test.ts`（rawButton 基线，别加裸 button）。`useLaneConstraint` 目前**没有**独立测试文件（非 draft 分支只被 Scope 用例间接覆盖）。

**引用**：front/app/features/tags/components/console/LaneConstraintDialog.test.ts:267-296、front/app/features/tags/components/console/LaneConstraintScope.test.ts:59-90、front/app/features/tags/components/console/LaneConstraintScope.test.ts:240-305、front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts:120-135、front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts:224-235、front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts:462-530、front/app/features/tags/composables/useLaneCorrection.test.ts:506、front/app/api/dailyReports.test.ts:23

<!-- pinned 2026-12-09T16:01:31Z -->

## 相关 spec 原文定位与能力归属判断
<!-- goal: G2 -->

spec 原文定位与判断（propose 阶段会用到）：

`openspec/specs/lane-correction-surface/spec.md`
- **:196「轻量弹窗只承载单字段操作」**——管的是归档/编辑版块等**单字段操作**弹窗的尺寸档（`sm`/`md`/`lg` 的 `AppDialog size`，禁自由宽度）。辅助标签弹窗是 `md`（`LaneConstraintDialog.vue:170-172`）。→ 在弹窗里加「主体词 / 别名」两组列表**不违反**该条（该条约束的是尺寸档与「不得承载多步流程」，不是「只能有一个字段」字样）；但若把主体词做成多步向导就会撞。
- **:218「产品界面不承载解说性长句」**——禁的是常驻长句（并列解释 / 派生机制科普 / 长图例 / 教学语）；**注释表明确把 tooltip 列为这类说明的承载方式**（:222 表第 1 行「由…交互自身的视觉（…、tooltip）承担」）。→ tooltip 不冲突，常驻说明块才冲突。
- **:877「辅助标签约束弹窗的入口与草稿保存」**——现状已由该条覆盖：入口在右栏动作区按钮、弹窗承载增删与「必须/偏好」切换、变更进草稿由顶部「保存」统一落库（与 :741「草稿与显式保存」同一契约，:745 明写覆盖「逐条即时落库」类旧表述）。**得注意与代码的偏差**：`useLaneConstraint.commit()` 非 draft 分支是**即时 PUT**（`useLaneConstraint.ts:133-176`），只是该分支现已无生产调用点（Scope 恒 draft）；`useLaneCorrection` 才是草稿。propose 写 delta 时应把「主体词也进同一草稿 / 同一保存」写清，避免两个写模型并存。
- **:894「辅助标签弹窗优先现有标签并常驻直接创建」**——只管「新增约束项」的搜索/直接创建交互（含同名判定、回车、方向键、失焦）。主体词/别名输入是否复用标签搜索是**新决策**（若复用则必须复用这套同名/直接创建语义，否则两套交互并存会被审查挑）。

`openspec/specs/topic-lane-constraint/spec.md:315「主体术语配置的命中率反馈」`——原文要求：写入时基于当前候选窗口返回「命中段落数 / 可判定段落数」；低于阈值给「术语可能与标签用词不一致」提示、「SHALL NOT 静默接受」；支持别名；可判定为 0 时返回「无法评估」而非 0%。**注意主语是「写入时」**→ 反馈天然挂在 PUT；只读场景（打开弹窗时）没有现成接口，若要「打开即看当前命中率」，只能靠自己发一次等价 PUT（有副作用风险）或后端新端点（本期 N1 禁改后端）→ propose 必须裁决：反馈只在新保存/每次保存后展示（零后端改动）。

`openspec/specs/auxiliary-label/spec.md` 的 Purpose 是「tag 的语义锚点（LLM 生成的 3-5 个辅助标签）」——**与泳道辅助标签约束无关**，Requirement 清单（:13 起）全在讲 tag 级 aux（提取/入库/GC/合并），**「主体词入口」不该落这个能力**；应落 `lane-correction-surface`（界面入口与交互）+ 引用 `topic-lane-constraint`（数据与反馈契约）+ `lane-membership-evidence`（判定口径）。

**引用**：openspec/specs/lane-correction-surface/spec.md:196、openspec/specs/lane-correction-surface/spec.md:218-231、openspec/specs/lane-correction-surface/spec.md:741-752、openspec/specs/lane-correction-surface/spec.md:877-893、openspec/specs/lane-correction-surface/spec.md:894、openspec/specs/topic-lane-constraint/spec.md:315、openspec/specs/auxiliary-label/spec.md:1-13

<!-- pinned 2026-12-09T16:01:31Z -->

## 新建泳道保存即关窗，主体词二段写入的时序约束
<!-- goal: G1 -->

新建泳道「保存」后的流程对主体词方案的硬约束：

`useLaneCompose.save()`（`front/app/features/tags/composables/useLaneCompose.ts:805-832`）成功 → `opts.onSaved(res.data?.topic)` → `BoardComposeOverlay.handleSaved()`（`BoardComposeOverlay.vue:127-131`）立刻 `emit('saved')` + `emit('close')`，**工作面直接关闭**。

因此「建完泳道再发一次 PUT 补主体词」这条路：
- 只能插在 `onSaved` 之前（即 `useLaneCompose.save()` 里成功建话题后追加一次 `putTopicLaneConstraints(topicId, [], {subject_terms, subject_aliases})`）；
- 若该 PUT 失败（含 503），要么拦住建话题并报错——但话题已经建好，等于半成品（回滚不了）；要么静默放过——违背「不留半成品」的一贯口径、且用户看不到命中率反馈；
- 弹窗已关，**命中率反馈即便拿到也没地方显示**（`taken` 的反馈文本后端已给，前端只能 toast 一句 hint）。

→ propose 必须在这三条里选：(a) 新建面板只收主体词但**不承诺反馈**（建完直接跳，反馈只在下次修正面保存时给）；(b) 新建成功后不立即关窗，展示一次反馈再关（改 `handleSaved` 时序，动 `BoardComposeOverlay`）；(c) 新建面板不提供主体词入口（只做修正面弹窗，与 N1「不改后端」兼容度最高）。选 (b) 要连带改 `BoardComposeOverlay.correction.test.ts` 之外的新建保存流程用例（`useInlineCompose.test.ts:600/627` 断言 `createManualLane` 的 4 参调用形态）。

**引用**：front/app/features/tags/composables/useLaneCompose.ts:805-832、front/app/features/tags/components/console/BoardComposeOverlay.vue:127-150、front/app/features/tags/composables/useInlineCompose.test.ts:600

<!-- pinned 2026-12-09T16:01:58Z -->

---

## 并入：单条可比约束按字面命中（原 `fix-single-constraint-literal-coverage` 的探索发现，2026-12-10 并入本 change）

## 约束判定全部调用点与 labels 来源
<!-- goal: none -->

判定函数（纯逻辑，service 包）：
- `EvaluateLaneConstraintCoverage` service/daily_report_constraint.go:308；`judgeLaneConstraintAnchor` :386（单约束退化分支在 :423-435：`len(peers)==0` → 只看 `hasMaxDistance`，有上限则任一 label `d < maxDistance` 即 covered，无上限 → undecided）；`LanePreferredHit` :459；锚归一 `laneConstraintAnchorsWhere` :250（`parsePgVector` 失败即丢行）；上限解析 `laneConstraintEffectiveMaxDistance` :226（行内 ≤0 或全局默认缺失 = 无上限）。
调用点（只有 4 个生产入口，全部在 service，labels 一律是 `laneGroupLabelVectors(tagIDs, opt.LabelVectors)` 的产物 = **只有向量，没有 label 文本**）：
1. `laneGroupConstraintCoverage` service/daily_report_lane.go:671（唯一包装点）→ 三个使用者：`ApplyLaneConstraintGate` :691 的违例扫描 :701、L2 复裁结果复检 :754、`prepareLaneFallbacks` service/daily_report_lane_fallback.go:58（ConstraintPassedIDs）。
2. `buildLaneConstraintStatusBlock` service/daily_report_lane.go:869 内部 :878（L2 提示词渲染，每个候选话题一次 Evaluate）。
3. `lanePreferredHitTopics` service/daily_report_lane_fallback.go:72 → :76 `laneGroupLabelVectors`，:86 `LanePreferredHit`；被 `prepareLaneFallbacks` :37 逐段调用写 `section.LanePreferredHits`。
4. `LoadLaneConstraintOption` service/daily_report_constraint.go:790（唯一加载点，orchestrator :112 调用）→ `ListLaneConstraintLabelVectors(tagIDs)` :806，tagIDs 是当天全量 tag 池。
标签文本可得性（改字面命中的关键）：
- `ApplyLaneConstraintGate` 有 `tags []repository.TagInput` 并已建 `tagByID map[uint]repository.TagInput`（:712），`TagInput.Label`（repository/daily_report_models.go:430-432）就在手边，但 `laneGroupConstraintCoverage` 只接 tagIDs，**没有传 label 文本**。
- `prepareLaneFallbacks` 同样有 `tags`+`tagByID`（:22），却只把 tagIDs 传给 :58 / :37。
- `buildLaneConstraintStatusBlock` 手上只有 `assigns`（每个 assign 的 `a.Tag.Label` 只是组内首个 tag）与 `groupTagIDs`，**组内全部标签文本不可得**，要新加参数（tagByID 或 labels）。
- `lanePreferredHitTopics` 只接 tagIDs。
结论：字面命中需要「tagID → label 文本」的通道；最小改法是把 `map[uint]string`（或扩 LaneLabelVector 加 Label）沿 `laneGroupConstraintCoverage` / `lanePreferredHitTopics` / `buildLaneConstraintStatusBlock` 三个入口传下去。

**引用**：backend-go/internal/topicgraph/service/daily_report_constraint.go:308 EvaluateLaneConstraintCoverage、backend-go/internal/topicgraph/service/daily_report_constraint.go:386 judgeLaneConstraintAnchor、backend-go/internal/topicgraph/service/daily_report_lane.go:671 laneGroupConstraintCoverage、backend-go/internal/topicgraph/service/daily_report_lane.go:691 ApplyLaneConstraintGate、backend-go/internal/topicgraph/service/daily_report_lane_fallback.go:72 lanePreferredHitTopics、backend-go/internal/topicgraph/service/daily_report_constraint.go:790 LoadLaneConstraintOption

<!-- pinned 2026-12-09T14:49:20Z -->

## LaneLabelVector 无 Label 字段 + live 过滤边界
<!-- goal: none -->

`LaneLabelVector`（repository/daily_report_constraint_repository.go:55）只有 `TagID uint` / `Model string` / `Vector []float64`（`Vector` 解析失败为 nil）——**没有 Label 文本**。
`ListLaneConstraintLabelVectors` :398 的取数与过滤（`liveTagVectorsJoin` :388-392）：
```
FROM topic_tag_embeddings e JOIN topic_tags tt ON tt.id = e.topic_tag_id
WHERE e.embedding_type = 'semantic'
  AND EXISTS (SELECT 1 FROM article_topic_tags att WHERE att.topic_tag_id = e.topic_tag_id)
  AND e.topic_tag_id IN ?
```
即三重要求：有 semantic 向量 + 标签仍存在 + **仍有 article_topic_tags 文章边**。注释（:383-397）明确说这是刻意口径：`cluster_tag_ids` 92.8% 悬空，不能当判定集。
对本 change 的边界含义（必须在 design 里处理）：
- 改成「标签文本字面命中」后，若判定输入仍只来自这个 map，则**没有 semantic 向量、或边被 EdgeGC 回收、或新建标签尚未打文章边**的标签即使文字含约束词也**看不见** → 会被判「未覆盖」而误拦（比现状更严）。这是从「距离判定」换成「字面判定」后新出现的假阴性来源，与现状不同（现状这些标签也只是看不见，但现状几乎全部判 covered，所以不表现为误拦）。
- 若改为直接查 `topic_tags.label`（只按 tag id + 存活过滤），则字面判定不再依赖向量空间，跨向量空间的「跳过」语义只剩多约束相对偏好路径需要。
`ResolveSectionValidTagIDs` :478 是另一条口径（section → threads.related_article_ids → article_topic_tags → topic_tags，无解时回退 `cluster_tag_ids ∩ 存活标签`），返回 `map[sectionID][]tagID`，**不含 label 文本**；`loadLaneSubjectTags`（repository/daily_report_subject_evidence.go:281）在它之上再 JOIN `topic_tags` 取 `label` + `model` + `dimension`，返回 `map[sectionID][]laneSubjectTag{ID,Label,Model,Dimension}` —— 这是现成的「有效标签 + 文本」通道，但只按 sectionID 取，且是 repository 内部类型 `laneSubjectTag`（未导出）。

**引用**：backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:55 LaneLabelVector、backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:398 ListLaneConstraintLabelVectors、backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:388 liveTagVectorsJoin、backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:478 ResolveSectionValidTagIDs、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:281 loadLaneSubjectTags

<!-- pinned 2026-12-09T14:49:20Z -->

## 字面匹配器 laneSubjectPatterns / matchesLaneSubject 规则与可复用性
<!-- goal: none -->

现成字面匹配器（**都在 repository 包，均未导出**）：
- `laneSubjectPatterns(topic BoardPersistentTopic) []string` repository/daily_report_subject_evidence.go:80：把 `topic.SubjectTerms` 全部 lower+trim 后作为 patterns；**只有 SubjectTerms 非空时才追加 `topic.SubjectAliases`**（Terms 为空 → 直接返回 nil，别名被忽略）。语义：主体词是主，别名只在配了主体词时生效。
- `matchesLaneSubject(text string, patterns []string) bool` :98：`strings.ToLower(text)` 后逐个 `strings.Contains(text, pattern)` —— **大小写不敏感的子串包含**，不是分词/边界匹配（"AI" 会命中 "SAID"）；pattern 侧已 lower+trim，text 侧只 lower 不 trim（trim 由调用方负责，见 :120 传 title、:132 传 tag.Label）。
- `TitleHit`：`evaluateLaneSubject` :115 用 `matchesLaneSubject(title, patterns)` 单独记 `TitleHit`，只是诊断信号，不决定 State；State 只看「命中标签数 ≥1」（:130-140，2026-12-05 口径，比例只作 Diluted 诊断）。
- 同一规则的第二处复用：`matchesAnyPattern(labels, patterns)` repository/daily_report_subject_terms_feedback.go:138（注释明说「Same rule as matchesLaneSubject, applied per label」），用于 `ComputeLaneTermHitFeedback` :153 的命中率反馈——**约束短词本身已经在这条字面口径下算命中率**（`LaneTermProbe` 同时装 subject terms/aliases 与 constraint terms），所以「约束词按字面判」在本仓已有先例，不引入新口径。
service 层可复用性：**不能直接调用**。导入方向是 service → repository（service/daily_report_constraint.go:9 import repository），repository 不 import service，因此 repository 未导出函数在 service 不可见；反向让 repository 调 service 会成环。可选路径：(a) 在 repository 新增导出函数（如 `MatchesLaneSubjectTerm(label, term string) bool` / `LaneTermPatterns`）供 service 调用；(b) 在 service 内实现等价的小函数（与 repository 侧重复 5 行）。另注意 `laneSubjectPatterns` 吃 `BoardPersistentTopic`（`SubjectTerms`/`SubjectAliases` 字段），两个约束判定入口（`ApplyLaneConstraintGate`、`prepareLaneFallbacks`）都持有 `topics []repository.BoardPersistentTopic`，所以「约束词 + 泳道 subject_aliases」的合并模式在调用点拿得到数据；约束行 `repository.TopicLaneConstraint`（daily_report_models.go:783）只有 `Term`，没有自己的别名列。

**引用**：backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:80 laneSubjectPatterns、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:98 matchesLaneSubject、backend-go/internal/topicgraph/repository/daily_report_subject_terms_feedback.go:138 matchesAnyPattern

<!-- pinned 2026-12-09T14:49:45Z -->

## LanePreferredHit 的三个消费点与 L2 提示词不读 hit
<!-- goal: none -->

`LanePreferredHit` 结果（`section.LanePreferredHits []LanePreferredHit{TopicID, Terms}`，字段定义 repository/daily_report_models.go:484；section 字段 :237 `gorm:"-" json:"-"`）的消费点只有三处，全在 repository：
1. `preferredHitFor(hits, topicID)` repository/daily_report_lane_fallback.go:60 —— 线性查找返回该话题命中的 terms，nil = 未命中。
2. `pickLaneCandidate` :76 与 `arbitratePrimaryWithPreferred` :136（:137 早退、:143 挑战者候选、:161/:168 选优与留痕）—— 同距仲裁：最近泳道未命中自己 preferred、且窗口（`PreferredTiebreakMargin` 默认 0.01）内有另一条命中 preferred 的候选时改判；挑战者还必须 `RangePassed` 且主体 `established`（:150-157）。改成字面命中后：命中集变小（不再每个段落都命中），**仲裁触发面收窄**——这正是 G2 想要的；`Terms` 文本仍来自 `p.Term`，留痕字段 `PreferredTerms` 不变。
3. `sectionsWithLaneSubject` repository/daily_report_subject_evidence.go:250（:265-272 注释说明）：命中 preferred 且该话题配了主体词的 section 才需要解析标签证据（否则挑战者会用 nil 标签算出 `no_valid_tags`）。字面命中后这里选段变少 → `loadLaneSubjectTags` 少查一批 section，行为仍自洽（不再命中就不再需要标签）。
**L2 提示词不消费 hit 结果**：`buildLaneConstraintStatusBlock`（service/daily_report_lane.go:869，:878-893）里 preferred 一栏由 `laneConstraintPreferredTerms`（:906）**无条件列出全部 preferred 词**，与实际命中无关；所以 G2 的「偏好提示只在字面命中时点亮」如果要覆盖提示词，需要额外改这一段（现状是「仅提示不拦截」的静态标签，不是命中态）。
另一个隐性影响：`prepareLaneFallbacks` 里 `lanePreferredHitTopics` 早退条件是 `len(labels)==0`（service/daily_report_lane_fallback.go:77-79）——纯字面判定不再需要向量，若沿用这个早退，则「有 label 文本但无向量」的 section 依然判不出命中，字面命中的覆盖面会被向量可用性绑架。

**引用**：backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:60 preferredHitFor、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:76 pickLaneCandidate、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:136 arbitratePrimaryWithPreferred、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:250 sectionsWithLaneSubject、backend-go/internal/topicgraph/service/daily_report_lane.go:869 buildLaneConstraintStatusBlock

<!-- pinned 2026-12-09T14:49:45Z -->

## 单约束退化相关测试清单
<!-- goal: none -->

必须改写的测试（断言直接钉住「单约束退化 = 绝对上限」）：
- service/daily_report_constraint_test.go:80 `TestConstraint_RelativePreference` —— 表驱动前 3 个子测试用 `onlyIsrael`（单条 required「以色列」，无 margin/max_distance 行内覆写）配 `unitVec(18)/(45)/(0.001)` 期望全 `Satisfied`（:91-97 注释「单锤退化 → 只看 max_distance（默认 0.55）」）；改字面命中后这三个标签文本（`labelFixture` 只有 id/model/vec，无 label）都不含「以色列」→ 应变 Violated 或需要给 fixture 加 Label 后重写。同函数后半段 :110-129 的双锤 margin 边界不受影响（有 peers）。
- :234 `TestConstraint_SingleConstraintDegradesToAbsoluteCeiling`（行内 max_distance=0.45，距离 0.30 → Satisfied / 0.60 → Violated）：整块语义作废。
- :255 `TestConstraint_SingleConstraintWithoutCeilingIsUndecidable`（`cfg.ConstraintMaxDistanceDefault=0` → Undecided）：整块语义作废（字面命中与上限无关）。
- 受牵连但可能只需换 fixture：:271 `TestConstraint_PreferredNeverBlocks`（单条 preferred，标签很远，期望 Satisfied——preferred 不拦截，仍成立）；:285 `TestConstraint_PreferredDoesNotJoinTheReferenceSet`（required 单条 vs required+preferred：现状两条都走单锤退化，加 preferred 不改结论；改字面后 required 单条走字面、仍与 preferred 无关，断言 `a.Verdict == b.Verdict` 可保留，但 a 的绝对值会变）；:301 `TestConstraint_NoLabelsSkipsCheck`（无标签 → 跳过，不变）。
- service/daily_report_constraint_preferred_hit_test.go:19 `TestLanePreferredHit_LoneAnchorUsesAbsoluteCeiling`（`unitVec(80)` 距 90° 锚约 0.015 < 0.55 → 命中；`[1,0]` d=1 → 不命中）：整块语义作废。:56 `TestLanePreferredHit_SkipsCrossSpaceAndRequiredOnly` 的第一段（孤立 preferred + `other-model` 标签 → 不命中，理由从「跨空间不可比」变成「字面不含」）；:96 `TestPrepareLaneFallbacks_CarriesPreferredHits`（topic 2 单条 preferred「真主党」，tag 12 `unitVec(80)` 命中、tag 11/13 不命中）需按字面重写 fixture。
- fixture 位置：`labelFixture(tagID, model, vec)` :55、`laneConstraintFixture` :42、`constraintCfg()` :61、`unitVec` :37、`bilateralConstraints` :68 —— 加 Label 字段后 `labelFixture` 签名大概率要扩参（调用点遍布两个 test 文件）。
repository 侧 `daily_report_preferred_subject_test.go`（:37 / :64 / :123 / :165 / :212）**不调用 `LanePreferredHit`**，全部手工构造 `section.LanePreferredHits`，因此不受判定口径改动影响（只测仲裁与选段逻辑）。

**引用**：backend-go/internal/topicgraph/service/daily_report_constraint_test.go:80、backend-go/internal/topicgraph/service/daily_report_constraint_test.go:234、backend-go/internal/topicgraph/service/daily_report_constraint_test.go:255、backend-go/internal/topicgraph/service/daily_report_constraint_preferred_hit_test.go:19、backend-go/internal/topicgraph/service/daily_report_constraint_preferred_hit_test.go:96

<!-- pinned 2026-12-09T14:50:08Z -->

## 前端无判定口径文案（只有 必须/偏好 标签）
<!-- goal: none -->

前端**没有**任何解释 required 判定口径的用户文案：全仓 `front/app/features/tags/components/console/LaneConstraint{Scope,Dialog}.vue` 里与约束有关的文字只有模式标签「必须 / 偏好」（LaneConstraintScope.vue:144 aria-label、:148 按钮文字、:179 草稿按钮；LaneConstraintDialog.vue:156 `value === 'required' ? '必须' : '偏好'`）。无「距离 / 余弦 / max_distance / 0.55 / 覆盖」字样。
唯一提到 max_distance 的是**代码注释** LaneConstraintScope.vue:14：`* - \`margin\` / \`max_distance\` 不在界面暴露：走 \`ai_settings\` 全局默认。`（不是渲染文案；该注释的「走全局默认」在字面命中生效后对单约束不再成立，但它是内部注释、不影响用户，仅需在实现时顺带校正以免误导）。
结论：本 change 只改后端口径，前端不需要改文案；也没有「文案变不准确」的风险（界面上不承诺判定方式）。

**引用**：front/app/features/tags/components/console/LaneConstraintScope.vue:14、front/app/features/tags/components/console/LaneConstraintScope.vue:144、front/app/features/tags/components/console/LaneConstraintScope.vue:148、front/app/features/tags/components/console/LaneConstraintDialog.vue:156

<!-- pinned 2026-12-09T14:50:09Z -->

## flow/api 文档落点与红线原句
<!-- goal: none -->

文档落点：
1. `docs/reference/flow/daily-report.md:514` = 红线 **74** 原句（不是行 74，行 74 是 mermaid 图里的一行）：`74. **话题辅助标签约束闸门落在 lane group 级：required 覆盖不满足时 SHALL NOT L1 直挂、SHALL 降级补一次 L2 裁决，LLM 仍选中违例话题则按既有「候选集外降级 new」范式处理后按约束 72 落点、不丢弃；\`preferred\` 不拦截（只作 L2 提示与同距仲裁）**（topic-lane-auxiliary-label-constraint）：…`（细节段讲了 group 级判定、放行口径、同距仲裁窗口 0.01、边界、日志、不参与生命周期、同事务写入）。该行**不含**「相对偏好 / margin / max_distance / 单约束」字样——判定口径本身没写进红线，只写在 topic-graph 红线 26 与 spec 里。本 change 若只改单约束分支，daily-report 红线 74 的句子**可以不改**；若要提字面口径，建议只在该行细节尾部补一句。
2. `docs/reference/flow/topic-graph.md:202` = 红线 **26** 原句，**这是必须改的一条**：`…语义为「section 的标签集合必须**分腿覆盖**全部 required 约束才准锚定到该话题」——覆盖判定 MUST 用**相对偏好**（tag 到本约束锚的距离须比到其它 required 锚近至少 \`margin\`，全局默认 \`persistent_topic_constraint_margin_default\`=0.05、行内可覆写；配 \`max_distance\` 绝对上限），MUST NOT 退化为「单一绝对距离 ≤ 阈值即算含某主体」（向量近 = 语义同类而非语义包含…）；同一 tag MUST NOT 独自满足两条 required…`。现状这句「MUST NOT 退化为单一绝对距离」正是本 change 要推翻的方向（无 peers 时就是要退化成字面命中，而不是距离），措辞必须重写为「有可比 peers 时用相对偏好；单条可比约束时用**标签文字字面命中**」。
3. `topic-graph.md:219` = `## 变更溯源` 节标题；同表 `:226` 已有 2026-12-05 `topic-lane-subject-evidence` 行（锚复用标签向量），`:258` 有 2026-12-02 `topic-lane-auxiliary-label-constraint` 行（"required 需被 section 标签**分腿覆盖**（相对偏好 `margin` + 绝对上限 `max_distance`…"）——新行按表格式追加在 `:219` 表内。`daily-report.md:562` = `## 变更溯源`。
4. API 文档 `docs/reference/api/daily-reports.md:733` 起「话题辅助标签约束」节：`:735` 只写「section 必须先过这道门才允许锚定到该话题（闸门语义见 flow/daily-report.md 约束 74）」，`:737` 讲「约束以向量承载而非 tag id 集合」（tag 边 7 天 GC）——**没有描述判定语义**（没有 margin/max_distance 判定段落，只在 :770 说明两列 null 时取全局默认 0.05 / 0.55）。所以 api 文档不强制改；但 `:737` 的「向量承载」理由在单约束改成字面命中后仍然成立（锚向量只服务多约束路径），不需要动。`database/tables/daily-report-watch.md` §9.16 是表结构说明（brief 未要求，未查证细节）。

**引用**：docs/reference/flow/daily-report.md:514、docs/reference/flow/daily-report.md:562、docs/reference/flow/topic-graph.md:202、docs/reference/flow/topic-graph.md:219、docs/reference/flow/topic-graph.md:226、docs/reference/flow/topic-graph.md:258、docs/reference/api/daily-reports.md:733、docs/reference/api/daily-reports.md:735

<!-- pinned 2026-12-09T14:50:38Z -->

## 主 spec 中需整块替换的 Requirement/Scenario
<!-- goal: none -->

主 spec `openspec/specs/topic-lane-constraint/spec.md` 中涉及「单约束退化 / 绝对上限 / max_distance」的 Requirement 与 Scenario（MODIFIED 整块替换的目标）：
- **`### Requirement: 约束覆盖判定语义`（:80-136）** —— 正文 4 个 bullet：相对偏好 `d(t,A_i)+margin_i < d(t,A_j)`（:84）；多条 required AND / 分腿（:85）；preferred 三不 + 两处生效（:86）；preferred 不构成软加权（:87）；末句「未覆盖 required 约束时，section SHALL NOT 锚定到该话题」（:89）。**Requirement 正文没提单约束退化**，只有 Scenario「双侧 required…取全局默认 margin=0.05、max_distance=0.55」（:93）间接依赖上限默认值。若字面口径要作为「判定语义」的一条，需在此 Requirement 增 bullet（那就要整块替换）。
- Scenario 清单（同 Requirement 下）：:91「双侧 required 被不同标签分腿覆盖」、:97「preferred 命中在同距仲裁中生效」、:104「主体不可判定的泳道不得靠 preferred 仲裁接管段落」、:112「主泳道自身命中 preferred 时保留内容」、:119「仲裁改变归属时必须留日志」、:125「preferred 不改变明显差距的归属」、:132「preferred 仍不拦截」。
- **`### Requirement: 约束判定对不可判情况一律放行`（:138-201）** —— 这是「单约束退化」的唯一权威落点，**必须整块重写**：正文首句 `绝对上限、单约束退化与跨向量空间三种不可判情况 SHALL 一律放行（不拦截）：`（:140）；bullet「**绝对上限**：`max_distance` 非空时，命中 tag SHALL 同时满足 `d(t, A_i) < max_distance_i`；为空时该项不参与判定。」（:142）；bullet「**单约束退化**：话题只有一条约束（无其它约束锚可比）时相对偏好无参照，SHALL 仅以 `max_distance` 判定；`max_distance` 也为空时该约束 SHALL 视为无法判定。」（:143，**本 change 直接推翻**）；bullet 跨向量空间（:144）；bullet 无标签 section（:145）；收尾句（:147）。
  Scenarios：:149「单侧 required 未覆盖判违反」、:155「纯单侧内容不因相对偏好误判为双侧」、:161「preferred 未覆盖不拦截」、:167「preferred 作为偏好提示进入 L2 提示词」、:173「跨向量空间的标签被跳过」、:179「混合向量空间时未覆盖的腿判不可判」、:185「无标签 section 跳过约束检查」、:190「单个标签不得独自满足多条 required 约束」、**:196「单约束话题按绝对上限判定」**（GIVEN 单条 required max_distance=0.45 + 距离 0.30 的 tag；THEN「退化为绝对上限判定」→ **必须替换**为字面命中场景）。
- 相邻但**不要动**的 Requirement：`约束表的列约束与索引`（:22，margin/max_distance 仍在 [0,1] 且多约束路径继续使用）、`约束锚向量计算与向量空间标识`（:47，锚向量仍必需——多约束路径与 preferred 都靠它）、`约束对归属判定的影响`（:202）。
- 注意 spec 里「绝对上限」在 :142 的措辞是「命中 tag SHALL 同时满足 …」——字面命中后，单约束路径不再有「命中 tag」概念，需明确「有 peers 时上限仍生效、无 peers 时上限不参与」。

**引用**：openspec/specs/topic-lane-constraint/spec.md:80、openspec/specs/topic-lane-constraint/spec.md:138、openspec/specs/topic-lane-constraint/spec.md:196、openspec/specs/topic-lane-constraint/spec.md:91

<!-- pinned 2026-12-09T14:50:38Z -->
