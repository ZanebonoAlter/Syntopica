# Tasks · fix-ui-verification-trace-gate

> 实现顺序：先脚本判定（G1），再 smoke 隔离与回归（G1/G2），最后文档与验证。harness 工具 change，无 home-pipeline 业务域。

## 1. fail 结果阻断（G1）

- [x] 1.1 `scripts/harness/ui-verification-trace.sh` 加「每锚最新判定」映射：`scan_report` / `count_entry` 解析时用 `canon_anchor` 把标题式与表格式条目的 `anchor → verdict` 记为按行序最新；新增「当前 fail 锚」去重计数，全局 `N_FAIL` 仅保留作历史计数与输出。
- [x] 1.2 major 实物对账主流程（约 475–492）：零合法红、截图缺失红之后，加「当前 fail 锚 >0 → 打印未通过（fail 锚数 + 修复方向：修问题重拍，或在同锚追加终版 pass 复验记录）+ `exit 1`」；全 pass 或 pass + 带原因未覆盖仍 `exit 0`。
- [x] 1.3 minor agent-browser / 人工验证档（约 449–457）：`scan_report` 后同样按当前 fail 锚阻断；组件测试映射档、`minor_fail` 路径缺失逻辑不变。
- [x] 1.4 不碰 fail-open：旧 schema、无合法 ui-impact、none 档、脚本 legacy 缺席 / 异常语义不变；带原因未覆盖不单独阻断。

## 2. 已放弃 v1 测试隔离 + 回归（G1/G2）

- [x] 2.1 `ui-verification-trace.smoke.sh` 把 harden D01–D24 段（约 311–456，`v1_reset` / `png_fixture` / `vcheck` 与全部 D 用例）用 `if [ "${RUN_HARDEN_V1:-0}" = "1" ]; then … else 打印 skip 与恢复方法; fi` 包裹；段首注释引用 2026-11-10 `harden-ui-delivery-acceptance`「结果级验收太重、放弃实现直接归档」决策与归档路径；不删用例、不改期望、默认不计 `failn`。
- [x] 2.2 在 v1 段之前的活跃区新增 smoke：major 截图在盘 + 合法 fail 条目 → `exit 1`；minor manual 含 fail → `exit 1`；同锚 fail 后追加 pass（保留历史标题）→ `exit 0`；同锚最新仍 fail → `exit 1`；pass + 带原因未覆盖 → `exit 0`；旧 schema fail-open → `exit 0` 不回归。

## 3. shot 平铺契约（G1）

- [x] 3.1 脚本头注释补：截图 MUST 平铺 `ui-verification/` 根目录，`shot_exists` 不递归子目录是有意设计（R-24 / R-3 结论）；不改模糊后缀匹配、不改成递归，避免破坏速记兜底用例⑪与纵容子目录。

## 4. 测试

- [x] 4.1 `bash -n scripts/harness/ui-verification-trace.sh scripts/harness/ui-verification-trace.smoke.sh`；`bash scripts/harness/ui-verification-trace.smoke.sh` 默认全绿 `exit 0`（旧 ①–⑱ / ⑮⑯ / D17 兼容 + 新增回归；v1 skip）；`RUN_HARDEN_V1=1` 仅确认进入 v1 段（预期红，存档不要求绿）。
- [x] 4.2 `bash .pi/extensions/tests/run-smoke.sh` 扩展 smoke 不回归（spec-gate ⑥' / ui-design-gate spawn 本脚本的 exit 0/1 契约不变）。

## 5. 文档

- [x] 5.1 review.md R-1 / R-2 转「已修复」并写验证命令与结果；R-3 已采纳；纯 harness 工具改动，不更新 home-pipeline flow 等业务活文档。
<!-- doc-impact: none(纯 harness 脚本与自测改动，无 flow/standard 活文档行为变化) -->

## 6. 验证

- [x] 6.1 手动复现 R-24：`mktemp -d` 自建临时 change，造 4 fail + 齐全截图 report，修后脚本 `exit 1`；再造「历史 fail + 同锚终版 pass」形态 `exit 0`；临时目录收尾自清，不碰真 change、不在 /tmp 根平铺。
- [x] 6.2 `openspec validate fix-ui-verification-trace-gate`、`bash scripts/harness/check-tasks-tail.sh openspec/changes/fix-ui-verification-trace-gate`、`bash scripts/harness/review-trace.sh openspec/changes/fix-ui-verification-trace-gate`、`doc-impact.sh verify`、`bash scripts/harness/check-standards.sh --change fix-ui-verification-trace-gate` 全过；归档由用户另行确认。
- 域外红巡检：`bash scripts/harness/test-patrol.sh --report` 现有 open 52 条均为既有台账欠账；本 change 影响包只有两个 harness shell 脚本，无失败测试，无需新登记。
