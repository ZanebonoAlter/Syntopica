# Review · fix-ui-verification-trace-gate

> 来源：`rework-home-scene-flow-semantics` 归档 change 的 R-24、ui-review 终版复验移交 ⑥/⑨，以及 2026-12-09 归档后考古。状态词封闭五值：待处理 / 已修复 / 已采纳 / 已驳回 / 误报丢弃。

### R-1 2026-12-09【High】验收对账有 fail 仍 exit 0（门禁无牙齿）

- **状态**：已修复（每锚最新 fail 阻断 + 回归用例；tasks §1）
- **验证**：`bash scripts/harness/ui-verification-trace.sh` 对 4 fail + 截图齐全的临时 change → `exit 1`（输出「当前判定为 fail」+ 锚列表）；历史 fail + 同锚终版 pass → `exit 0`；`bash scripts/harness/ui-verification-trace.smoke.sh` 全过 29 case（㉑–㉔ 覆盖 major/minor/复验/再 fail）。
- **来源**：R-24 延续；`rework-home-scene-flow-semantics` 终版取证 4 fail 照过；`harden-ui-delivery-acceptance` Why「53 pass / 1 fail / 2 未覆盖仍返回通过，因为只负责留痕齐备，却被当作交付合格」。
- **事实**：`scan_report` 统计 `N_FAIL`，但 major 主流程（`scripts/harness/ui-verification-trace.sh:475-492`）与 minor 人工档（`:449-457`）只在零合法条目 / 截图缺失 / 测试路径缺失时 `exit 1`，最后无条件 `exit 0`。修法按 A-ID 每锚取最新判定、阻断「当前最新为 fail」的锚，避免无脑全局计数误杀历史 fail + 同锚终版 pass 的复验追加形态。

### R-2 2026-12-09【Medium】已放弃 v1 合同的 D01–D24 测试留红（smoke 58–60 红）

- **状态**：已修复（默认 skip + `RUN_HARDEN_V1=1` 恢复；tasks §2）
- **验证**：默认 smoke `✓ 全过（29 case）` rc=0 且打印 v1 skip；`RUN_HARDEN_V1=1` 进入 D01–D24 段（55/89 失败，符合「实现未做、预期仍红」的规格存档预期）；D17 兼容循环已移到活跃区继续覆盖 ⑥⑧⑨⑩。
- **来源**：`ui-verification-trace.smoke.sh` 85 case 中 58–60 红；`2026-11-10-harden-ui-delivery-acceptance` proposal 归档说明「结果级验收流程太重——验收重点应保持在制品齐全检查」，用户评审放弃实现、tasks 0/25，D01–D24 测试与契约注释随 `d9d44fab` 入库。
- **处置**：不复活 v1、不删测试；默认 skip + `RUN_HARDEN_V1=1` 可恢复 + 段首注明 2026-11-10 放弃决策与归档路径，让 smoke 回绿且不掩盖历史。

### R-3 2026-12-09【Low】shot_exists 只查根层、不递归子目录

- **状态**：已采纳（平铺是有意设计，文档化关闭；tasks §3）
- **来源**：R-24；第三轮取证曾误建 `shots/` 子目录（已删，28 张平铺回 `ui-verification/` 根层）。
- **结论**：截图契约是平铺 `ui-verification/` 根目录，`.gitignore **/ui-verification/**/*.png` 与 `check_shots` 根层对账一致；不改成递归（递归纵容子目录、关联已放弃的 D22 v1 子目录 / 路径合同）；模糊后缀兜底匹配与速记用例⑪保留；当前无无扩展名历史误判文件。

## 目标对账

- G1：到了
- G2：到了
