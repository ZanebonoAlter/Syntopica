<!-- stage: implement -->

# Stage · fix-ui-verification-trace-gate

- 当前阶段：**verify 完成（待用户确认归档）**——fail 阻断与 smoke 隔离已实现，默认 smoke 全绿、扩展 smoke 不回归；R-1/R-2 已销账，§6 门禁全过。
- 约束域：harness 工具链（无 home-pipeline 业务域，不注入业务红线）；机制见 `docs/reference/harness/pi-extensions.md`。
- 下一步：归档由用户确认后执行 `openspec archive fix-ui-verification-trace-gate`，并按 §12 补 flow 变更溯源（如无业务影响可略）。

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-12-09 | explore | R-24 考古：旧对账在、`N_FAIL` 计数但不阻断（major `ui-verification-trace.sh:475-492`、minor 人工档 `:449-457`）；smoke 85 中 58–60 红全为 harden D01–D24；`2026-11-10-harden-ui-delivery-acceptance` proposal 载明用户评审「结果级验收太重」放弃实现、tasks 0/25，测试与契约注释随 `d9d44fab` 入库。 |
| 2026-12-09 | 拍板 | 用户在「止血 + 隔离旧测试（推荐）/ 复活完整 v1 合同 / 只修 fail 红测试挂账」三选中定 **止血并隔离旧测试**。 |
| 2026-12-09 | propose | 开 `fix-ui-verification-trace-gate`：fail 阻断、v1 测试 `RUN_HARDEN_V1` 隔离不删除、shot 平铺文档化、新增回归；不复活 v1。 |
| 2026-12-09 | implement | impl-medium 落地：每锚最新 fail 阻断（major + minor 人工档）；smoke 默认 skip D01–D24、D17 兼容移出 guard、新增 ㉑–㉔；补 ui-design.md（none 档 N/A 记录，修门禁自检）。 |
| 2026-12-09 | verify | 默认 smoke 29 case 全绿；`RUN_HARDEN_V1=1` 进入 v1 段（55/89 预期红）；扩展 smoke rc=0；R-24 手动复现（4 fail → exit 1、历史 fail + 同锚 pass → exit 0）；validate / tasks-tail / review-trace / doc-impact / check-standards 全过。 |
