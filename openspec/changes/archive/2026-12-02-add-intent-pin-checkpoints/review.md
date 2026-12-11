# review — add-intent-pin-checkpoints

## 审查范围

- **制品**：`proposal.md` / `intent.md` / `design.md` / `design-diagram.md` / `tasks.md` / `ui-design.md` / `specs/{change-intent-pin,constraint-injection,harness-fact-log,archive-readiness}/spec.md`。
- **实现 diff**（只审 brief 列出的路径）：`.pi/extensions/lib/intent.ts`、`scripts/harness/intent-check.sh`、`harness-telemetry.ts`、`constraint-injection.ts`、`lib/harness-log.ts`、`lib/project-profile.ts`、`spec-gate.ts`、`scripts/harness/archive-readiness.sh`、`tests/intent.smoke.cjs`、`constraint-injection.smoke.cjs`、`spec-gate.smoke.cjs`、`run-harness-smoke.sh`、三份 `docs/reference/` 文档、三份 openspec skill、`.pi/project.json`。
- **对照**：`change-intent-pin/spec.md` 六条 Requirement 与全部 Scenario；`constraint-injection` 稳定层intent块 / pin `goal`；`harness-fact-log` 的 `intent.read` 与 `intent-gate` 记账；`archive-readiness` 的「目标对账」项。
- **方法**：读代码 + 只读实跑（`intent-check.sh` 四相位 × 本 change / `embedded-postgres-runtime` / 临时 fixture；`archive-readiness.sh`；lib 直调 parse / checkIntent 探针）。未跑全量 smoke（主线程已跑 exit 0）。未改任何仓库文件。

## 结论

**可以提交，无必修项。** 九个审查面逐条核过：grammar 唯一（intent-check.sh 零正则，spec-gate / archive-readiness 只消费脚本输出）、四相位语义与 Scenario 对齐、legacy 边界含当天、三层日期回退与退出 2 的 fail-closed 都成立、`intent.read` 只记路径与两个计数且按会话去重、稳定块 ≤6 行且不含原话、pin 兼容与「未标目标 · 不进 tasks」、摘抄只在成功回执后写且不覆盖。High 0 / Medium 2 / Low 7。两条 Medium 都是「写了但没用上 / 文档没跟上」类，不改裁决结果；文档与实现的出入见 R-4 / R-5 / R-6 / R-7，是本次最值得主线程看的一组。

### R-1 2026-12-02【Medium】判档日期三层回退有两套实现，design D5「唯一实现」未守住
- **状态**：已修复（删 `intent.ts` 的 `gitFirstCommitDate`/`earliestFileDate`/`resolveCreatedDate`，`createdDate` 缺失改报 `check-error`/2 并指向 `resolveIntentGateDates`（唯一实现在 project-profile））
- **位置**：`.pi/extensions/lib/intent.ts:676-724`（`gitFirstCommitDate` / `earliestFileDate` / `resolveCreatedDate`）vs `.pi/extensions/lib/project-profile.ts:1192-1220`（`createdDateOf`）
- **现象**：建档日期三层解析（`.openspec.yaml` → git 首提交 → 最早文件 mtime）在两个模块各写了一份，参数不同：intent.ts 用 `git log --reverse --format=%as`、cwd=change 目录、无 `--diff-filter`；project-profile 用 `--diff-filter=A --format=%cs`、cwd=repoRoot。脚本路径下 `intent-check.sh:103` 先取 project-profile 的 `createdDate` 传进 `checkIntent`，所以 intent.ts 那套只在三层都失败时被 `checkIntent:941` 再跑一遍（必然也失败，白跑一次 git）。当前结果一致，但 rebase / 作者日期≠提交日期 / 嵌套仓时两套可能给出不同日期，而且 design D5 与 tasks 3.2 写的是「规则唯一实现在 intent.ts」+「project-profile 负责判档」——两句话本身就打架。
- **依据**：`grep -rn 'checkIntent(\|resolveCreatedDate(' .pi/extensions scripts --include='*.ts' --include='*.sh'` 只命中 `scripts/harness/intent-check.sh:101`，`resolveCreatedDate` 在仓库内零调用方（除 intent.ts 自身）。临时 fixture 实跑：`/tmp/intent-probe2/late`（git 首提交 11-01、文件 12-03）走脚本 → legacy；`/tmp/intent-probe2/openspec/changes/emptydir` 空目录 → 脚本 exit 2，两层解析器各跑一遍。
- **建议**：二选一——(a) 删 intent.ts 的 `gitFirstCommitDate` / `earliestFileDate` / `resolveCreatedDate`，`checkIntent` 的 `createdDate` 改为必填（propose/archive 且配了 cutoverDate 时缺它直接 exit 2）；或 (b) 反过来让 project-profile 的 `createdDateOf` 调用 intent.ts 导出的那一份，git 参数统一（建议 `--diff-filter=A` + `%cs`，与「建档」语义更贴）。改完 design D5 / tasks 3.2 的措辞同步。

### R-2 2026-12-02【Medium】`pi-extensions.md` 全景表与变更记录未跟上本 change
- **状态**：已修复（计数改 19/44，全景表 constraint-injection / spec-gate / archive-readiness / harness-telemetry 四行补 intent 内容，变更记录加一行）
- **位置**：`docs/reference/harness/pi-extensions.md:11-12`（模块 / 脚本计数）、`:84`（constraint-injection 行）、`:86`（spec-gate 行）、`:87`（harness-telemetry 行）、`:92`（archive-readiness 行）、`:530+`（变更记录表）
- **现象**：新增「用户意图锚定」节（:336）写得对，但同一文档其余登记点没动：① 计数仍写「18 个共享模块 / 43 个 shell 脚本」，实际 19 / 44（`lib/intent.ts`、`intent-check.sh`）；② 全景表 constraint-injection 行的触发列未提稳定层 intent 块、事件库记账列未列 `intent.read`；③ spec-gate 行未提 `tool_call` 现在还拦 `openspec instructions apply`（①②③入口）与归档时的 `intent-gate` block/warn；④ harness-telemetry 行未提 `openspec new change` 配对写模板；⑤ archive-readiness 行未提 ⑩ 目标对账；⑥ 变更记录表没有本 change 的行。文档头部自述「改 harness 相关代码或排查为什么注入了/为什么被拦先读这里」——这些列正是排查入口。
- **依据**：`grep -n '^| constraint-injection |' docs/reference/harness/pi-extensions.md | grep -o 'intent'` 为空；`ls .pi/extensions/lib/*.ts | wc -l` = 19，`ls scripts/harness/*.sh | wc -l` = 44。
- **建议**：补齐上述六处（变更记录行可按文档既有格式写「2026-12-0x | add-intent-pin-checkpoints | … | 待归档」）。

### R-3 2026-12-02【Low】「propose 谁调用：建档」与实现不符——建档时机检为零
- **状态**：已修复（`propose` 调用方改为「apply 入口、归档」，注明建档由摘抄模板生成、无机检）
- **位置**：`docs/reference/harness/pi-extensions.md:352`；`specs/change-intent-pin/spec.md` Requirement「开工前检查原话和目标」首句「apply 入口与归档 SHALL 跑 propose」
- **现象**：表格写 propose 的调用方是「建档、apply 入口、归档」，但 `harness-telemetry` 在 `openspec new change` 成功后只写模板（`harness-telemetry.ts:233-262`），不跑任何检查；propose 实际只在 `spec-gate.ts:189`（apply 入口）、`:468`（归档）、`:199`（skill 手跑 chain 时顺带）执行。spec 原文只承诺 apply 入口与归档，文档多写了「建档」。
- **依据**：`grep -n 'runIntentChecks' .pi/extensions/spec-gate.ts` → 189 / 199 / 468 三处，无建档钩子。
- **建议**：表格改为「apply 入口、归档（建档时只写模板不检查，缺项在 apply 入口暴露）」。

### R-4 2026-12-02【Low】legacy 边界：`apply` 在旧 change 上的修法文案指向不存在的 `intent.md`
- **状态**：已修复（无 `intent.md` 的 apply 修法改为「先补 intent.md，再挂 → G<n>」+ legacy 提示，原因码不变）
- **位置**：`.pi/extensions/lib/intent.ts:839-855`（`checkApply` 的 fix 文案）
- **现象**：按 spec「apply、chain 不受影响」是对的；实测 `embedded-postgres-runtime`（建档 2026-12-01 = 切换日，无 intent.md）：propose / archive 都降为 `intent-legacy` exit 0 ✓，但 apply exit 1 列出 9 个任务节，修法写「n 取 intent.md 目标编号」——该 change 根本没有 intent.md，agent 照着修法无从下手。D6 取舍里明确「同日建档的在途 change 不该在归档门口被新规矩卡住」，但 apply 入口会卡。
- **依据**：`bash scripts/harness/intent-check.sh openspec/changes/embedded-postgres-runtime --phase apply` → exit 1，修法行含「n 取 intent.md 目标编号」。
- **建议**：`checkApply` 的 fix 加一句分支：change 目录无 intent.md 时改为「先按 propose 的手贴指引补 intent.md 与目标，再给任务节挂编号；legacy change 如不打算补，用 `--strict` 之外的口径由主线程决定」——或者至少把「n 取 intent.md 目标编号」改成「（无 intent.md 时先补它）」。

### R-5 2026-12-02【Low】目标表单元格内未转义的 `|` 会静默错列
- **状态**：已修复（目标行列数不符报 `intent-goal-missing` 并提示 `\|`，不自动修复）
- **位置**：`.pi/extensions/lib/intent.ts:243-283`（`splitTableRow` / `parseGoals`）
- **现象**：`| G1 | 原话 a | b 两个口径 | 打开看 | U1 |` 被切成 5 列，goal=`原话 a`、verify=`b 两个口径`、原话列=`打开看`、`U1` 丢弃 → 后续报 `intent-goal-unanchored`（能拦住，但提示说的是「没引用 U」而不是「你的表格多了一列」）；若 `|` 出现在最后一列（`| U1 | U2 |`），则原话引用被截成 `U1`、复核列变成 `U2`——复核列会被 `intent-verify-not-user-side` 以「含路径分隔符」之类的理由误报。spec 只说「表格列为…」没约定转义。
- **依据**：lib 直调 `parseIntent` 探针（见审查过程）。
- **建议**：`parseGoals` 在 `rows.slice(2)` 里对列数 ≠ 表头列数的行单独报 `intent-goal-missing`（detail 写「G1 这一行有 N 列，表头是 4 列；单元格里的 `|` 要写成 `\|`」），别让它掉到下游原因码。

### R-6 2026-12-02【Low】对账块识别比 spec 宽、对加粗写法比预期严
- **状态**：已修复（收紧为 review 二级 / tasks 验证节三级，同时接受 `**G1**` 加粗写法）
- **位置**：`.pi/extensions/lib/intent.ts:417-451`（`parseReconciliation`）
- **现象**：宽：spec 说 review.md 用 `## 目标对账`、tasks.md 用验证节里的 `### 目标对账`；实现是任意文件的任意 `##`/`###`「目标对账」都收（tasks.md 的 `## 2. 实现` 节下写 `### 目标对账` 也过，review.md 写 `###` 也过）。严：`- **G1**：到了`（加粗编号）解析为空 → `intent-unmet`，但这是人很自然的写法。
- **依据**：lib 直调探针：`"## 2. 实现 → G1\n\n### 目标对账\n\n- G1：到了\n"` → met；`"## 目标对账\n- **G1**：到了\n"` → `[]`。
- **建议**：宽的那面可以不动（不误拦即可，但文档 R-2 补全时注明「tasks.md 任意三级标题下都认」）；严的那面把行正则放宽到 `^-\s+\*{0,2}(G\d+)\*{0,2}\s*[：:]\s*(到了|没到)`。

### R-7 2026-12-02【Low】`archive-readiness.sh` 头注释退出码说明与实现有出入
- **状态**：已修复（按实现订正 `archive-readiness.sh` 头注释退出码口径）
- **位置**：`scripts/harness/archive-readiness.sh:19`
- **现象**：头注释写「退出码：0 无红项；1 存在红项；2 用法错误或 change 目录/schema 不可用」。实测 schema 读不到时 exit 2 ✓、无 intentGate 节时 ⑩ 打「— 未启用」不红 ✓，这些都对；但注释里「⑦ 恒不影响」放在 2 的后面容易被读成「⑦ 不影响 2」。属措辞，行为正确。
- **依据**：`/tmp/intent-probe` 无 schema → exit 2；补 `--schema spec-driven` 后 → ⑩「— 未启用」。
- **建议**：把「（⑦ 恒不影响）」挪到「1 存在红项」后面，或改成独立一句「⑦ 与 ⑩ 的 legacy 提醒都不计入红项」。

### R-8 2026-12-02【Low】`apply-change` skill 第 1 步引用了第 2 步才拿到的 `changeRoot`
- **状态**：已修复（skill 第 1 步改为先跑 `openspec status --json` 取 `changeRoot`）
- **位置**：`.agents/skills/openspec-apply-change/SKILL.md:44-53`
- **现象**：「Read `changeRoot` from the status command below」——status 在第 2 步；第 1 步就要用 changeDir 跑三条 intent-check。agent 能自己调换顺序，但按字面第一次执行会卡。三份 skill 其余文案与脚本行为逐条核对一致（退出码、legacy、`--phase chain` 在 proposal 之后、二选一问一次）。
- **依据**：读 `SKILL.md:44-60`。
- **建议**：把第 2 步的 `openspec status --change <name> --json` 提到第 1 步之前，或第 1 步写「`<changeDir>` 取 `openspec/changes/<name>`（仓库根相对）」。

### R-9 2026-12-02【Low】`tasks.md` 5.1 / 6.1 / 6.2 / 8.x 仍为未勾选，与「实现已全部落地」不符
- **状态**：已修复（tasks 5.1/6.1/6.2/8.x 按实际完成情况勾选）
- **位置**：`openspec/changes/add-intent-pin-checkpoints/tasks.md:22,26,28,38-46`
- **现象**：brief 说全量 smoke 绿（1755 项），但 tasks 里 Review / 测试 / 验证节全部 `[ ]`；`--phase apply` 不查勾选状态所以不拦，归档时主线程需自己勾。另外 `intent-check.sh --phase archive --strict` 当前 exit 1（review.md 还没有 `## 目标对账`），符合 tasks 8.7「按实际结果写、不预填」的约定，这里只是提醒归档前补。
- **依据**：`bash scripts/harness/intent-check.sh openspec/changes/add-intent-pin-checkpoints --phase archive --strict` → `[archive] intent-unmet：review.md 与 tasks.md 都没有「目标对账」块`。
- **建议**：主线程在验证节实跑后勾选；对账块由主线程按实际结果写（本 review 刻意不写 `## 目标对账`）。

## 逐面核过的点（无发现）

- **grammar 唯一性**：`intent-check.sh` 全文零 intent 正则，只做参数校验 + esbuild bundle + 转译 `checkIntent` 输出（`:97-122`）；`spec-gate.ts:277` 的 `/^\[(\w+)\] (intent-[a-z-]+)[:：]/` 只解析脚本输出的原因码行，不解析制品；`archive-readiness.sh:248` 的 grep 同样只匹配脚本输出。OK。
- **四相位**：propose 六码、apply 一次列全（含尾三节、围栏内假节不列）、chain 越界 `../x` 被拒（实测）、多归档目录无法唯一定位报错、archive「不拼两份」与「review 不合格时 tasks 顶上」都与 spec Scenario 一致。
- **legacy**：`created <= cutover` 用字符串比较（`intent.ts:975`），YYYY-MM-DD 字典序 = 日期序，含当天 ✓；`--strict` 忽略降级 ✓；apply / chain 不降级 ✓；`cutoverDate` 非法（`2026-02-30`、数字、`2026-2-01`、非法 JSON）全部 exit 2 不伪装 legacy ✓（smoke 3.2 覆盖 + 本仓实跑）。
- **退出 2**：spec-gate `consumeIntentResult:286-290` 把非 0/1 与 -1/126/127 单列为「检查故障 / 脚本不可用」并记 `check-error` block，不消费 `intent-*` 文本；`runIntentChecks` 遇不可用即 break；`archive-readiness.sh:264-272` 对 126/127 显式「脚本不可用」、其余非 0/1 显式「无法判定」，脚本缺失 fail-closed（`resolve_intent_hook` 失败 → 红）。OK。
- **记账**：`intent.read` payload 恰为 `{path, goalCount, nonGoalCount}`（`constraint-injection.ts:2111-2118`），按 `(sessionId, payload.path)` 去重，写账 try/catch 旁路；`harness-log.ts:162` 登记 30 天；只在 stable 含 intent 的三个实际送达分支调用（快照建立 / 子线程 init / 差异送达），legacy 通道与「读盘未送达」不记。`policy.decision` 的 `intent-gate` 按 `(change, reasonCode)` 会话内去重，`target` 只放 phase，正常通过不记。OK。
- **稳定块**：`renderIntentBlock` 表头 2 + 目标 ≤3（`slice(MAX_GOALS)`）+ 不做 1 = ≤6 行，本 change 实跑 6 行、不含原话与来源；`cellOf` 转义 `|` 并合并换行；无 intent.md 或目标/不做皆空时不 push 条目（`:1399`）。走既有 `stableSnapshotKey` / `diffStableItems` / `computeDynamicDiff`，无新通道。OK。
- **pin**：`PIN_GOALS` 枚举 + typebox `Type.Literal` 联合 → `G10` 在参数校验层被拒（smoke 2.2 覆盖），`execute` 内再兜一次；落盘 `<!-- goal: … -->` 紧跟标题；`decorateFindings` / `digestFindings` 对无标记旧 pin 与 `none` 都标「未标目标 · 不进 tasks」，不回写历史；研究锚点 `<!-- pin:xxxxxxxx -->` 与落点选择未动。OK。
- **摘抄**：只在 `tool_result` 配对且 `isError !== true` 且合法 change 名且目录已建成且 `intent.md` 不存在时 `wx` 独占创建（`harness-telemetry.ts:233-262`）；窗口 = 最后一次**成功**归档（`pendingArchive.delete` 后 `isError !== true` 才设 boundary）之后最近 20 条；300 字截断带原始时间；`parentSession`（路径）/ `parentSessionId`（id）两种形态都回读父会话，定位不到落空不退回摘子会话。OK。
- **文档一致性其余项**：`开发执行规范.md` §0.6 步骤 1/2、§11 对账段、§11.2 任务节要求、§13.1 表格四处处处与脚本一致；`doc-authoring.md:39-40` 登记了 intent 制品与 marker；`new-change` / `propose` skill 的「先写意图 → 填来源 → proposal 头部 marker → 接续跑 chain」顺序与 `checkChain` 不依赖 proposal.md 的事实相容。
- **制品**：proposal 头部四 marker 齐全（complexity / ui-impact / intent / diagrams）；spec 六条 Requirement 每条有 WHEN/THEN；design 伪代码含失败分支（日期解析失败 → 2、独占创建、配对失败不写）；tasks 尾三节齐；`ui-design.md` 与 `ui-impact: none` 一致。

## 目标对账

- G1：到了
- G2：到了
- G3：到了

依据（对账只查如实记录，不评方向）：

- **G1 到了**：`intent.md` 四段制品落地；`harness-telemetry.ts` 在 `openspec new change` 成功回执后摘当前会话最近 20 条用户原话（300 字/条、带时间、子线程回读父会话、已存在不覆盖）；稳定层「🎯 用户意图」块全阶段可见（planning 与 implement 均有 smoke 断言），压缩不重发、同快照编辑走差异消息。跨天真人实测未做，这是本条的边界，不算「没到」。
- **G2 到了**：全流程无新增人工审批点；legacy 与 `--strict` 都由脚本判定，用户不被要求逐项确认；唯一问答入口是「原话确有歧义时二选一问一次」，本次实现未新增任何 `ask_user_question` 调用点。
- **G3 到了**：`intent-check.sh` 四道检查共用单一 grammar；`apply` 一次列全漏标节（含尾三节）；归档在 `spec-gate` 与 `archive-readiness.sh` 同跑；完工三行回报写进 `doc-authoring.md`。本 change 四相位 `--strict` 均 exit 0（archive 靠本节对账）。
