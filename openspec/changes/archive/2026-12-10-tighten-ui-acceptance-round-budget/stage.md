<!-- stage: verify -->

# Stage · tighten-ui-acceptance-round-budget

- 当前阶段：**verify 完成（待用户确认归档）** —— 脚本轮次账 + 规范 + 模板已落地，code-review 10 条意见（High 1 / Medium 7 / Low 2）全部修复并回写 `review.md`；smoke 51 case 全绿，`doc-impact verify` / `check-standards`（398/0/1 警告）/ `review-trace` / `intent apply` 全过。
- 约束域：harness / 前端验收流程（不涉及业务域，不注入业务红线）；依据是 `events.db` 的派发与子会话耗时统计，与具体业务无关。
- 下一步：apply 时先跑 `bash scripts/harness/doc-impact.sh suggest --change tighten-ui-acceptance-round-budget`，再按 tasks.md 第 1→2→4→6 组顺序落地。

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-12-09 | explore | 查 `.pi/harness/events.db`：验收类子会话中位 184 步 / 41 分钟（≥120 步档中位 36 分钟，p90 约 1 小时）；样本 12-09 12:33 一轮 54 分钟 = 160 步 + 76.8k 输出 token（生成约占 28 分钟）。排除门禁（lint 中位 3.4s、子会话零 gate.check）与上下文膨胀（吞吐与 input 规模非单调）。 |
| 2026-12-09 | propose | 开 change：单轮批次预算（每批 ≤4 项 + 60 步 / 25 分钟停手）、证据一次调用批量采集 + 读图收敛、增量复验最小集 + 终版收敛依据；轮次账落 `ui-verification/report.md` 的 `### R-<N>`，由 `ui-verification-trace.sh` 对账格式，存量零 R 块 fail-open。 |
| 2026-12-09 | 补档 | 用户指出漏了非 schema 制品：补 `intent.md`（G1–G3 + N1–N3 + U4）、proposal 头部 `intent`/`diagrams` marker、`stage.md`、tasks 六节 `→ G<n>`、三条 pin_finding；`intent-check` propose/chain/apply 全绿。 |
| 2026-12-09 | implement | 派 `impl-medium` 落地：脚本轮次账对账 + smoke 用例、§5.3 / testing.md / layout.md 规范、`impl-light` / `ui-review` 模板；不动产品代码与 `.pi/extensions/`。 |
| 2026-12-09 | review | `code-review`（链头 429，降级 `openai-codex/gpt-6.2-sol`）出 1 High / 7 Medium / 2 Low（`shots` 空清单与子目录绕过、围栏/子标题借字段、编号算术归一化、`derived-from` 图片误判、minor 通道漏检、配方命名、一轮/一批二义、示例口径、审查档双视口语义、doc-impact 声明）；10 条全部修复并回写状态。 |
| 2026-12-09 | verify | smoke 51 case 全绿（新增 ㉞–㊿ 共 13 个边界用例）；5 个边界 14 个正反向探针符合预期；`doc-impact verify` 通过（声明 standard）、`check-standards` 398 通过 / 0 失败 / 1 警告（新能力待归档补 main spec）。遗留：目标对账（任务 6.6）待归档前写。 |
