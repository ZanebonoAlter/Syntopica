<!-- complexity: medium -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: none(纯 harness shell 脚本判定逻辑与自测改动，无架构/数据流/状态机图变化) -->

## Why

`scripts/harness/ui-verification-trace.sh` 是 UI 验收归档门禁（spec-gate 检查⑥'）与 archive-readiness 的单一判定源，退出码 0/1 决定 major/minor UI change 能否归档。2026-12-08 `rework-home-scene-flow-semantics` 终版取证时实测：report.md 已含 4 条 `fail`（更早工坊复盘是 53 pass / 1 fail / 2 未覆盖），脚本仍打印计数后 `exit 0`——它只对账「证据齐不齐」（目录、合法条目、截图在不在、未覆盖有没有写原因），不看「结果过没过」（有没有 fail）。门禁牙齿缺失，R-24 记账，用户 2026-12-09 拍板归档后另开 change 修。

考古同时查清 smoke 长期 58–60 红的来源：`ui-verification-trace.smoke.sh` 尾部 D01–D24（`harden-ui-delivery-acceptance`，提交 `d9d44fab`）是一套结果级交付合同测试（Delivery Contract 表、PNG IHDR 真实视口、每锚最新状态与复验解除、截图路径安全、老 schema 日期降级）。该 change 2026-11-10 经用户评审「结果级验收流程太重，验收重点保持在制品齐全检查」后**放弃实现、直接归档**（tasks 0/25），但测试与契约注释随提交入库，v1 判定始终未实现，留下红 smoke。这不是实现被回滚，是已决策不做的未来规格的测试尸体。

## What Changes

- **fail 阻断（真牙齿）**：major 实物对账档与 minor agent-browser/人工验证档，`scan_report` 后按 A-ID 归组取每锚**最新**合法判定，若存在最新仍为 `fail` 的锚 → 中文输出未通过（当前 fail 锚数 + 修复方向：修问题重拍，或在同锚追加终版 pass 复验记录）并 `exit 1`。**不**用全局 `N_FAIL` 直接判：历史 fail 标题后已追加同锚终版 pass 的 report（实战保留历史 + 复验追加形态）必须仍能通过，只阻断「当前最新状态是 fail」的锚（详见 design D1）。零合法条目、点名截图缺失、未覆盖无原因致零合法、minor 组件测试路径缺失等既有红保持；带原因的 `未覆盖` 条目仍合法、不单独阻断（既有契约，smoke 用例①：pass 1 + 未覆盖 1 期望 exit 0）；旧 schema / 无合法 ui-impact 声明 / 脚本缺席等 fail-open 兼容不变。
- **隔离已放弃的 v1 测试（不删、不洗绿）**：smoke 中 harden D01–D24 段（`v1_reset` / `png_fixture` / `vcheck` 与全部 D 用例，约 311–456 行）默认 skip，段首注释引用 2026-11-10 放弃决策与归档 change；保留用例文本与期望，`RUN_HARDEN_V1=1 bash scripts/harness/ui-verification-trace.smoke.sh` 可恢复运行（实现未做，恢复后仍红，作为重启该合同时的规格存档）。默认 smoke 回到全绿，并新增 fail 阻断回归用例。
- **shot 口径结论**：确认截图平铺 `ui-verification/` 根目录、`shot_exists` 不递归子目录是有意设计（与 `.gitignore **/ui-verification/**/*.png`、根层实物对账、D22 已放弃的 v1 子目录 / 路径合同一致）；R-24「不递归」质疑以脚本头注释写明平铺契约关闭，不改成递归、不纵容子目录。当前无无扩展名历史误判文件，模糊后缀匹配逻辑不动，避免破坏速记兜底用例⑪。
- 新增 smoke：major 与 minor 人工档「截图在盘、条目合法但含 fail」→ exit 1；全 pass、pass + 带原因未覆盖 → exit 0 不回归；fail-open 旧 change 不回归。

## Out of Scope

- **不复活 harden v1 结果级合同**：Delivery Contract 表解析、PNG IHDR 视口校验、复验状态机（旧 fail 后追加「复验：」+ 新截图才解除）、Markdown / 角括号 / 裸路径与子目录空格、`../` / 绝对路径 / symlink 穿越防护、老 major 日期降级等 D01–D24 全套，2026-11-10 用户已明确「太重」放弃；本 change 只把其测试诚实隔离，不实现。未来若重启结果级验收，另开 change 并以 `RUN_HARDEN_V1=1` 的 D01–D24 为现成规格。
- 不改 `spec-gate.ts` / `ui-design-gate.ts` 的 spawn 调用与 exit 0/1 契约；不改产品代码、后端、前端；无数据迁移、无配置、无部署（纯 harness 开发工具与自测）。
