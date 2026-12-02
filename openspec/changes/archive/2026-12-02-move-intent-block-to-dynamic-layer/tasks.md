## 1. 把意图块从稳定集挪到动态集 → G1

- [x] 1.1 在 `.pi/extensions/constraint-injection.ts` 的 `planInjection` 里，把 `intent` 段从稳定 `PlanItem` 改为 `DynamicItem`（`key = openspec/changes/<c>/intent.md`、`body = renderIntentBlock`、标明来源）；同步移除 `splitPlanItems` 稳定集与 `InjectedDocEntry.reason` 里的 intent 分支。用既有 `constraint-injection.smoke.cjs` 断言稳定块字节不含 `🎯 用户意图` 与任何目标文字。
- [x] 1.2 核对动态层的两条既有补偿路径确实覆盖意图块：阶段切换时全量集合重置会补投、`session_compact` 后重发当前有效集合会带上；不新增重发逻辑。用 smoke 断言「阶段切换后意图块重新出现在动态消息里」与「compact 后动态消息含意图块」。

## 2. 记账与去重跟着送达走 → G1

- [x] 2.1 删掉稳定层的两处 `logIntentReadOnce` 调用（快照新建、子会话首投），只保留动态层实际送达那一处；payload 与 30 天保留期不变，写账失败仍旁路。用 smoke 断言「稳定层装配不记 intent.read」「动态首投记一次」「同会话重复投递不重复记」。

## 3. 验证 system prompt 真的零新增 → G1

- [x] 3.1 用 smoke 做字节级证明：绑定有意图的 change 时稳定块字节与「该 change 只有 intent.md、目标为空」时**完全相等**；改目标前后稳定块字节**完全相等**。
- [x] 3.2 用真实 change 跑一次注入路径，确认动态消息里能看到目标与不做、且不含原话正文。

## 4. 压缩后能补回 → G2

- [x] 4.1 用 smoke 模拟 `session_compact`：压缩前收到过意图块 → 压缩后重发一次且内容为当前有效目标；目标已变时发的是新内容。
- [x] 4.2 用 smoke 断言子会话（无 `before_agent_start`）首投仍在，且不因压缩而伪造重发。

## 5. 测试 → G1

- [x] 5.1 `bash .pi/extensions/tests/run-smoke.sh` 退出 0；`constraint-injection.smoke.cjs` 新增断言全绿，既有断言不回归。
- [x] 5.2 `bash .pi/extensions/tests/run-smoke.sh` 之外不新增测试文件与测试基础设施（沿用既有 smoke 手法）。

## 6. 文档 → G2
<!-- doc-impact: standard -->

- [x] 6.1 `docs/reference/harness/pi-extensions.md`「用户意图锚定」节与全景表 constraint-injection 行：把「稳定层」改为「动态层首投 + 阶段切换/压缩补偿」，写明 system prompt 零新增字节与 `intent.read` 只记实际送达。
- [x] 6.2 `docs/reference/开发执行规范.md` 若提到「意图进稳定层」的措辞，同步改为动态层（只改送达描述，不动流程步骤）。

## 7. 验证 → G3

- [x] 7.1 `bash scripts/harness/intent-check.sh openspec/changes/move-intent-block-to-dynamic-layer --phase propose --strict`、`--phase apply --strict`、`--phase chain --strict` 均退出 0。
- [x] 7.2 `bash scripts/harness/doc-impact.sh verify openspec/changes/move-intent-block-to-dynamic-layer` 与 `bash scripts/harness/check-standards.sh --change move-intent-block-to-dynamic-layer` 退出 0。
- [x] 7.3 归档前 `bash scripts/harness/archive-readiness.sh move-intent-block-to-dynamic-layer` 无红项；归档后本 change 的 `--phase archive --strict` 退出 0（对账在 `review.md` 的「目标对账」里按实际结果写）。
