# Review — fix-lane-aux-label-create-entry

审查快照：2026-12-07 23:49:36 CST（子线程 code-review，只读审代码 diff + 全部制品）。
范围：`LaneConstraintDialog.vue` / `LaneConstraintDialog.test.ts` 的限定 diff，对照 change 制品、主 spec 与 topic-graph flow，只读追踪工作面绑定和草稿回归测试。

### R-1 2026-12-07【High】直接点「添加」时，已搜到的同名标签会被错标为「新建词」
- **状态**：已修复
- **位置**：`front/app/features/tags/components/console/LaneConstraintDialog.vue:158-165`、`:241-254`
- **问题**：输入框已搜到同名标签，用户不点候选、直接点「添加」，正是 G2 验收路径，却可能绕过同名判定。
- **证据**：输入框焦点移到「添加」等控件时，`:241` 的 `focusout` 先执行 `dismissSearch()`，同步清空 `results`（`:57-63`）；之后表单提交时 `selection` 仍为空，`:163` 只能判为 `'new'`。`front/app/features/tags/components/console/BoardComposeOverlay.vue:801-808` 把三参接进草稿，`front/app/features/tags/composables/useLaneCorrection.ts:1267-1273` 写入 `row.selection`，弹窗 `:190` 因此显示「新建词」。`front/app/features/tags/components/console/LaneConstraintDialog.test.ts:81-87` 直接触发 `submit`，没有让输入框先失焦，因而仍绿。真实浏览器未实测；结论来自事件顺序与代码。
- **建议**：将当前输入对应的同名命中与下拉是否展开分开保存；失焦仍可关下拉并撤销在途请求，但不要抹掉已完成搜索的同名证据。换词、新一轮搜索或清表单时作废，显式点选仍优先。把同名用例改为先从输入框移焦、再点实际提交按钮，并用大小写或首尾空白不同的标签确认归一化仍生效。
- **处置**：采纳。`dismissSearch()` 不再清 `results`（只关下拉、清高亮、`generation++`）；`results` 改在 `queueSearch()` 置 loading 前与 `clearForm()` 里清空；`submit()` 仍用 `results` 判同名。用例改成真实事件顺序（输入 → 等搜索完成 → `focusout` → 点真正的提交按钮 → 第三参 `'tag'`），另补大小写/首尾空白不同的同名用例与「失焦后无同名按新建」用例。

### R-2 2026-12-07【High】搜索返回会把键盘高亮从「直接创建」换成首条标签
- **状态**：已修复
- **位置**：`front/app/features/tags/components/console/LaneConstraintDialog.vue:42-48`、`:67-79`、`:117-132`
- **问题**：用户在搜索中用方向键高亮「直接创建」，若结果恰在回车前返回，回车可能选中没用方向键选过的标签。此时只是选中并改写输入词，不会立即入草稿，但接下来「添加」会提交替换后的词。
- **证据**：loading 时只有创建项，方向键将 `activeIndex` 设为 `0`（`:117-127`）。沾边结果返回后，`options` 将结果插到创建项之前（`:42-48`、`:76-77`），高亮索引不变；回车按新列表的 `0` 调 `choose()`（`:96-102`、`:128-132`）。`front/app/features/tags/components/console/LaneConstraintDialog.test.ts:144-158` 在搜索结束后才按方向键，不覆盖该时序。该异步时序为代码核对，未单独实测。
- **建议**：按选项身份记录或重定位高亮（标签 ID 或创建项），不是沿用旧下标；原高亮项消失则清空高亮。复用延迟响应 mock 加一个先高亮创建项、再让沾边结果返回、最后回车的场景，断言选中的仍是输入词。
- **处置**：采纳（取更简单的一种堵法）。方向键只在 `searchState === 'ready'` 时移动高亮，搜索中 / 失败不产生高亮；高亮只可能存在于 ready 态，离开 ready 的路径都经 `dismissSearch()` 归 -1，结果返回不会再换位。补用例「搜索中按方向键无高亮，结果返回后回车仍提交输入的词」（延迟响应 mock）。

### R-3 2026-12-07【Medium】工作面测试把搜索中的创建项当成已返回的标签
- **状态**：已修复
- **位置**：`front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts:88-94`
- **问题**：辅助函数配置了同名标签 fixture，却实际跑了 `'new'` 分支。既有草稿计数/保存验证仍有价值，但全绿不能证明「选现有标签」连到了工作面草稿。
- **证据**：`:90-93` 只等任意 `[role="option"]` 出现，loading 时已满足；点中的是创建项，且 `choose()` 会取消尚未发出的防抖搜索（`front/app/features/tags/components/console/LaneConstraintDialog.vue:57-73`、`:96-102`）。调用方在 `BoardComposeOverlay.correction.test.ts:483-496` 只检查词、条数和草稿动作，不检查「新建词」。该分支由测试与组件时序推导，定向复跑未插桩。
- **建议**：让 `vi.waitFor` 等 `[role="listbox"][aria-busy="false"] [role="option"]` 出现且包含 fixture 的 `技术 · 1 条`，再点击该项；在一处联动用例里断言这条草稿没有「新建词」。不加固定延时，不改产品代码来迁就测试。
- **处置**：采纳。`BoardComposeOverlay.correction.test.ts` 的 `addConstraint` 改为 `vi.waitFor` 等 `[role="listbox"][aria-busy="false"] [role="option"]` 里出现 fixture 的「技术 · 1 条」再点它（无固定 sleep，未动产品代码）；联动用例补断言该草稿行不含「新建词」。

### R-4 2026-12-07【Medium】制品未明确回车分支，候选断言写在提交之后
- **状态**：已修复
- **位置**：`docs/reference/flow/topic-graph.md:217`、`openspec/changes/fix-lane-aux-label-create-entry/ui-design.md:10,32`、`openspec/changes/fix-lane-aux-label-create-entry/specs/lane-correction-surface/spec.md:34-46`
- **问题**：flow 和 UI 决策的「不点选直接……回车即新建」漏了「无高亮」前提；delta spec 的沾边场景要求点击添加以后检查下拉末项，届时下拉已清掉，同名场景的「不重复」也应在提交前有效断言。
- **证据**：同一 delta spec `:54-59` 明确规定回车选中高亮项；`front/app/features/tags/components/console/LaneConstraintDialog.vue:135-141`、`:164-165` 在成功提交后清表单并关下拉。flow `:217` 末句写「搜索结果只决定提交的标签名」，但前文和提交链路都说明它也影响草稿来源标记。
- **建议**：flow 和 UI D1 补「回车有高亮选该项；无高亮才按未点选提交」，保留同名忽略首尾空白、大小写的例外；把两个场景的候选列表检查放到点击前，点击后只验草稿和徽标。flow 末句明确搜索结果影响候选和草稿标记，但不决定后端锚来源。
- **处置**：采纳。flow `topic-graph.md` 该段与 ui-design D1 / 状态表补「回车有高亮选该项、无高亮才按未点选提交」「方向键只在搜索完成后移动高亮」「失焦只收下拉不丢已完成结果」；delta spec 把候选列表的断言挪到点击之前（点击后只验草稿与徽标），新增两个 Scenario「失焦后提交仍按已完成的同名证据判定」「搜索完成不会让高亮换位」；design 补 D1b / D3b 与伪代码、风险；flow 末句改为「搜索结果决定候选与草稿里的『新建词』标记，不决定后端锚来源」。

### R-5 2026-12-08【High】下拉展开时鼠标单击「添加」丢一击（浏览器实跑 A-1 发现）
- **状态**：已修复
- **位置**：`front/app/features/tags/components/console/LaneConstraintDialog.vue`（「添加」与草稿模式切换按钮）
- **问题**：下拉展开时按下「添加」，输入框先失焦 → `dismissSearch()` 收起下拉 → 垂直居中的弹窗因内容变矮整体下移约 97px，mouseup 已不在按钮上，click 落到上层容器，第一次点击无效（事件序列 `mousedown:lane-constraint-submit → focusout:INPUT → mouseup:P → click:lane-constraint-dialog`）。放开「不点选即可添加」后这成了主路径上的必经一击。
- **证据**：`ui-verification/report.md` A-1 首轮记录（面板 `top=189/height=317` → `top=286/height=123`，按钮 `y=278..306` → `y=375`）。
- **建议**：表单内两个按钮加 `@mousedown.prevent`（按下不抢输入框焦点，下拉保持到提交完成），行内按钮不在本次范围。

- **处置**：采纳。「添加」（`lane-constraint-submit`）与草稿模式切换按钮（`lane-constraint-draft-mode`）加 `@mousedown.prevent`；补用例「表单按钮按下不抢焦点：mousedown 被取消，下拉保持展开」（两个按钮的 `defaultPrevented === true`、按下后 `aria-expanded` 仍为 `true`）。行内「移除 / 模式 / 撤销移除」按钮在下拉展开时同样会丢一击，属 2026-12-05 起的既有问题、不在本次范围，已在完工汇报里向用户点明。

## 核对结果

- 下拉的稳定状态与 D1/状态表一致：新查询先清结果和高亮，loading 不会残留上一轮同名项；当前搜索接口的失败响应无候选数据，失败提示与 UI 制品一致。非空、纯空格、显式点选、重复词和 `canSearch` 门禁按实现核对；空白禁用、稳定态键盘走到末项及首次 Esc 只收下拉均有通过的用例。既有测试中的强断言足以拦住整段退回旧实现，但没有覆盖 R-1/R-2 的事件顺序。下拉关闭的回车仍交给原生表单，拼字时不排搜索且 `keydown` 不主动提交；原生隐式提交和 IME 未实测。
- 退役理由成立：主 spec `openspec/specs/lane-correction-surface/spec.md:833-848` 明写逐条即时落库，和同页 `:741-749`「草稿与显式保存」冲突。工作面测试实测增删/切模式零写、关闭后计数同步、显式保存才写；本次所审 diff 没有扩大到 `LaneConstraintScope.vue`、锚向量或保存流程。「直接创建」仍是新建约束草稿，不是另建标签库记录。
- 定向复跑（开始前 `uptime` load1 = 3.43）：`cd front && pnpm test:unit app/features/tags/components/console/LaneConstraintDialog.test.ts app/features/tags/components/console/BoardComposeOverlay.correction.test.ts --maxWorkers=2` → 2 个文件、46 条全过（12 + 34）。未启动 dev server / 浏览器，未跑全量。
- 归档建议：R-1、R-2 是契约反例，处置前不归档；R-3、R-4 不要求卡住归档修代码，但未修需记处置理由。
