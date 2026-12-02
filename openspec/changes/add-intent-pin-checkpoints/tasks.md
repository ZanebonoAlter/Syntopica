## 1. 本仓 .pi/extensions：意图文件和建档摘抄 → G1

- [x] 1.1 在 `extensions/lib/intent.ts` 集中定义四段解析、原话模板、proposal 头部标记及对账 grammar；给扩展和脚本共用。用单个 intent smoke 验证模板、空区、编号锚点、多行原话与代码示例不会被误解析。
- [x] 1.2 在 `extensions/harness-telemetry.ts` 复用 `toolCallId` 配对与当前会话 jsonl 读取：只有建档成功才为命令指名的 change 写模板，已有文件不覆盖。用同一 smoke 验证两层窗口、300 字截断、原始时间、失败或未配对结果不写盘，子会话改读同目录自扫定位的父会话，父子都缺记录才写空区及原因。

## 2. 本仓 .pi/extensions：各阶段看见目标，探索发现不自动变成任务 → G1

- [x] 2.1 在 `extensions/constraint-injection.ts` 装配不超过六行的稳定层意图块；复用快照、指纹、压缩补偿与既有送达通道。用既有 constraint-injection smoke 验证规划也可见、原话与来源不入块、无变化不另发、编辑目标只送差异。
- [x] 2.2 给 `pin_finding` 加 `goal` 参数和落盘标记；保留研究锚点和原落点，全文和摘要对未标目标（含旧 pin）展示「未标目标 · 不进 tasks」。在新增 intent smoke 验证合法标记及历史兼容，在既有注入 smoke 验证标签实际送达。
- [x] 2.3 在 `extensions/lib/harness-log.ts` 注册 `intent.read` 及 30 天保留期；在注入扩展的实际送达分支按会话和 change 路径去重。用既有注入 smoke 验证读盘不记账、首次送达只记路径和两类条数、重复送达不重记。

## 3. 本仓 scripts/harness：同一脚本判断四道检查 → G3

- [x] 3.1 新增 `scripts/harness/intent-check.sh <changeDir> --phase propose|apply|chain|archive`，只调用 1.1 的规则。用 intent smoke 验证 `0/1/2`、每个原因码、①归档可复跑、②列全漏标任务节、③可追回归档目标、④如实说明没到不阻断；脚本只读。
- [x] 3.2 在 `.pi/extensions/lib/project-profile.ts` 配置加载层识别 `intentGate.cutoverDate`；按消费仓的 `.openspec.yaml` `created` 判定而不是看标记，缺失时依次回退首个 git 提交日期、目录内最早文件时间；提供 `--strict` 忽略 legacy 降级。用 intent smoke 验证不晚于切换日只降级①④、晚于切换日全拦、`--strict` 下同日从严、三层日期都取不到才算无法判定。

## 4. 本仓扩展与脚本：接上流程入口和归档清单，不让用户逐项确认 → G2

- [x] 4.1 在 `extensions/spec-gate.ts` 接①④，使用既有 hook 路径解析；正式接续和 apply 的检查回执复用原因码，归档直接消费脚本结果。用 intent smoke 验证 `intent-gate` block/warn、同会话 `(change, reasonCode)` 去重、记账失败不改裁决，正常通过不写账。
- [x] 4.2 在 `scripts/harness/archive-readiness.sh` 新增「目标对账」，用与门禁相同的①④，把已解析脚本路径传给聚合。用 intent smoke 验证红项和其他红项能同时看到、legacy 是提醒、退出 2 或脚本缺失显式列红，自查不写账。

## 5. Review → G3

- [x] 5.1 派子线程聚焦 review（审查制品 + diff），意见按 High/Medium/Low 处置后 review.md 建账。两仓改动齐后做，核对四道检查、两仓边界与目标状态；零发现也记录审查范围。

## 6. 测试 → G1

- [x] 6.1 `cd /home/zanebono/software/Syntopica && node .pi/extensions/tests/intent.smoke.cjs`：只加这一个可独立运行的 smoke，复用现有测试手法和临时 fixture，覆盖意图解析、四个 phase、摘抄及相关接线，不增加测试基础设施、不碰真库；预期退出 0。
- [x] 6.2 `bash .pi/extensions/tests/constraint-injection.smoke.cjs`（复用现有 smoke 的 esbuild+typebox 桩手法）：只运行既有注入 smoke，断言稳定块、目标标签和送达记账，预期退出 0，不跑全量。

## 7. 文档 → G2
<!-- doc-impact: standard -->
<!-- doc-impact-excuse: flow=本 change 未改 flow 相关代码；edit.map 归属集合混入其它会话的 backend-go/internal/topicgraph/*_test.go（归属误判），本次触碰的 harness 扩展与 scripts/harness 不属任何 flow 域 -->

- [x] 7.1 `docs/reference/开发执行规范.md`：更新 §0.6 步骤 1/2、§11 与 §13.1，确认开工、任务标题、归档对账和头部标记与同一脚本口径一致。
- [x] 7.2 `docs/reference/standard/shared/doc-authoring.md`：登记头部标记和非 schema 制品，在「汇报叙事」加入三行回报；浏览规则确认没有新增文风门禁。
- [x] 7.3 `docs/reference/harness/pi-extensions.md`：记录摘抄、全阶段稳定块、`intent.read`、四道检查和 `intent-gate` 裁决；核对事件词汇、保留期与脚本入口。
- [x] 7.4 `.agents/skills/openspec-new-change/SKILL.md`：新建后先整理意图、填来源、写 proposal 头部标记；确认有可读原话不让用户再确认，有歧义只二选一问一次。
- [x] 7.5 `.agents/skills/openspec-propose/SKILL.md`：同样先写意图，接续来源在继续开工前跑 `--phase chain`；核对无来源写「无」、空原话有手贴指引。
- [x] 7.6 `.agents/skills/openspec-apply-change/SKILL.md`：第一步依次跑 `--phase propose`、`--phase chain`、`--phase apply`；确认不通过时先补材料，不继续执行任务，也不引入人工确认。
- [x] 7.7 在 Syntopica `.pi/project.json` 写 `intentGate.cutoverDate`，取本 change `.openspec.yaml` 的 `created`；核对实际值为 `2026-12-01`，不动其他消费项目的设置。

## 8. 验证 → G3

次序：先完成「测试」节两条本仓 smoke，再完成 Syntopica 的配置和文档；两仓改动齐后做 review、记录实际目标结果，最后用本 change 依次跑四个 phase。当前 G1 复核格含反引号，活体验收前由主线程按 design 修正这一格，不动原话；对账据实写入 `review.md` 的「目标对账」，不预填结果。

- [x] 8.1 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-intent-pin-checkpoints && bash scripts/harness/check-standards.sh --change add-intent-pin-checkpoints` → 退出 0；声明的文档改动可对账，规范检查无 FAIL。
- [x] 8.2 `git diff --name-only HEAD -- .agents/skills/openspec-new-change/SKILL.md .agents/skills/openspec-propose/SKILL.md .agents/skills/openspec-apply-change/SKILL.md .pi/project.json` → 列出三份 skill 和项目配置，共四个路径；三份文档用上一条对账。
- [x] 8.3 `bash scripts/harness/check-tasks-tail.sh openspec/changes/add-intent-pin-checkpoints && bash scripts/harness/diagrams-trace.sh openspec/changes/add-intent-pin-checkpoints && bash scripts/harness/review-trace.sh openspec/changes/add-intent-pin-checkpoints` → 退出 0；尾三节、图与 review 记录均齐备。
- [x] 8.4 `bash scripts/harness/intent-check.sh openspec/changes/add-intent-pin-checkpoints --phase propose --strict` → 修正 G1 复核格后退出 0，原话可追、无命令或路径，不输出 `intent-legacy`。
- [x] 8.5 `bash scripts/harness/intent-check.sh openspec/changes/add-intent-pin-checkpoints --phase chain --strict` → 退出 0，「来源：无」没有悬空引用。
- [x] 8.6 `bash scripts/harness/intent-check.sh openspec/changes/add-intent-pin-checkpoints --phase apply --strict` → 退出 0，每个任务节（含 Review 和尾三节）都有目标编号。
- [x] 8.7 `bash scripts/harness/intent-check.sh openspec/changes/add-intent-pin-checkpoints --phase archive --strict` → 退出 0，G1–G3 各有实际结果，若有「没到」则紧随理由，不使用 legacy 提醒代替对账。
