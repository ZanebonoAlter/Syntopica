## 1. 删扩展本体

- [x] 1.1 删除 `.pi/extensions/quota-gate.ts`（509 行）；验证：`ls .pi/extensions/quota-gate.ts` 返回 No such file
- [x] 1.2 `git status --porcelain .pi/extensions/` 确认只有删除、无残留 `.qgate.cjs` 之类 bundle 产物

## 2. 清 smoke 载体

- [x] 2.1 `.pi/extensions/tests/run-harness-smoke.sh`：删掉 quota-gate 的 esbuild bundle 步骤与顶部注释里的「quota-gate 行为」；验证：`grep -n quota .pi/extensions/tests/run-harness-smoke.sh` 零命中
- [x] 2.2 `.pi/extensions/tests/policy-decision.smoke.cjs`：删掉第「3. quota-gate 行为：block / fail-open / fuzzy-warn / 健康放行零记录」整节及其专用 helper（`quotaScenario` / `glmResp` / `.qgate.cjs` 重载逻辑），保留 helper 自身（`logPolicyDecision` / `normalizeDecision` / change 归属）用例不删；验证：`node --check` 通过且 `grep -c quota` 零命中
- [x] 2.3 `.pi/extensions/tests/harness-log.smoke.cjs`：两处样例 payload 的 `policy: 'quota-gate'` 换成 `spec-gate`，保留「同 payload 去重」断言意图；验证：`grep -n quota` 零命中
- [x] 2.4 `.pi/extensions/tests/failure-classify.smoke.cjs`：注释改为「额度类错误文本形态」「派发前失败：tool_call 未发生」；`quota-block` 分类与 `stage=dispatch` 断言**保持原样**（provider 429 仍会命中）；验证：`grep -n 'quota-gate'` 零命中且该 smoke 跑绿

## 3. 清代码注释里的 quota-gate 指代

- [x] 3.1 `.pi/extensions/spec-gate.ts`、`ui-design-gate.ts`、`test-scope-guard.ts` 里「见 quota-gate GateCtx」「风格对齐 quota-gate」「同 quota-gate」三处注释改为不依赖已删文件的表述；验证：`grep -n quota-gate .pi/extensions/*.ts .pi/extensions/lib/*.ts` 零命中
- [x] 3.2 `.pi/extensions/lib/policy-decision.ts`、`lib/harness-log.ts` 注释里的 policy 枚举同步去 quota-gate；验证同上零命中

## 4. 清文档与规则

- [x] 4.1 `AGENTS.md`：扩展清单去掉「quota-gate 派发前查额度」；「日常需配合四点」的 ② 改为「额度耗尽（provider 返回 429）按降级链换 provider，用模型全称重试」；验证：`grep -n quota AGENTS.md` 零命中
- [x] 4.2 `docs/reference/harness/pi-extensions.md`：删扩展表 quota-gate 行；原「派发额度门禁」节改写为「派发额度预检（已退役）」注记（误拦根因 + 429 兜底 + 历史记录/retro 分支保留 + 指向本 change）；两条「已知缺口」里的 quota-gate 交叉引用改写；验证：该文件 `grep -n quota` 只剩退役注记（L492）与变更溯源表历史行（L558）
- [x] 4.3 `docs/reference/开发执行规范.md`：删「🚦 额度门禁操作纪律」段与「派发额度门禁」机制段，`policy.decision` 记账枚举去 quota-gate；验证：`grep -n quota` 零命中
- [x] 4.4 `.agents/skills/harness-facts/SKILL.md` policy 文件清单去 `quota-gate.ts`、reasonCode 表**保留** quota-gate 行并标「已退役」（考古要能映射历史记录的 reasonCode）；`.agents/skills/harness-retro/SKILL.md` 分派口径**保留** quota-gate 分支并标「已退役 + 账本仍有保留期内历史记录」（design D3）；验证：两文件 `grep -n quota` 各命中 1 处且都带「已退役」
- [x] 4.5 `.pi/workflows/harness-lifecycle-doc.js` 的扩展清单去掉 `quota-gate.ts`；验证：`grep -n quota` 零命中

## 5. 测试

- [x] 5.1 `bash .pi/extensions/tests/run-harness-smoke.sh` → exit 0，全部 smoke 通过
- [x] 5.2 `bash scripts/harness/harness-retro.smoke.sh` → 通过 134 / 失败 0（历史 `policy=quota-gate` 的催修时距分派分支未被误删）
- [x] 5.3 `bash scripts/harness/check-standards.sh` → 4 项失败，均为树上其他未归档 change 的 flow 溯源缺失，与本 change 无关（改动前既有）

## 6. 文档

<!-- doc-impact: 无（纯工具链） -->

- [x] 6.1 `docs/research/quota-gate-provider-misresolution/explore-findings.md` 末尾补「## 落地溯源」指向 `openspec/changes/remove-quota-gate/`
- [x] 6.2 events.db 历史记录不动；§4.2 的退役注记已写清「历史 24 条 `policy=quota-gate` 记录按原保留期保存，retro 仍按后续成功派发算解除时间」

## 7. 验证

- [x] 7.1 `grep -rn "quota-gate" --include='*.ts' --include='*.cjs' --include='*.js' .pi/extensions | grep -v '/baselines/'` → 零命中（仅剩 `quota-block` 分类名，属 design D2 保留项，不是 `quota-gate`）
- [x] 7.2 `grep -rn "quota" AGENTS.md docs/reference .agents/skills` → 命中 4 处且全部合法：`pi-extensions.md` 退役注记 + 变更溯源历史行、`api/discovery.md` 的探测 `error_kind=quota`（业务枚举，与门禁无关）、两个 skill 的「已退役」注记
- [x] 7.3 `openspec validate remove-quota-gate` → `Change 'remove-quota-gate' is valid`
- [x] 7.4 `bash scripts/harness/check-tasks-tail.sh openspec/changes/remove-quota-gate` → exit 0
- [x] 7.5 `bash .pi/extensions/tests/run-harness-smoke.sh` → exit 0（删除扩展后无其它扩展依赖它）
