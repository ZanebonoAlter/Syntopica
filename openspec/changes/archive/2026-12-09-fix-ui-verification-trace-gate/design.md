# Design · fix-ui-verification-trace-gate

## 背景与根因（两层，别混）

1. **现有旧通用对账的结果判定缺口（R-24 真 bug）**：`scan_report` 统计 `N_PASS/N_FAIL/N_UNCOV/N_LEGAL`。major 主流程（`ui-verification-trace.sh:468-492`）只在 `N_LEGAL=0`、`N_MISS>0` 时 `exit 1`，最后打印 `pass/fail/未覆盖` 计数后无条件 `exit 0`；minor 人工验证档（`:449-457`）同样只查 `N_LEGAL=0`，`minor_fail` 仅由组件测试路径缺失设置。后果：证据实物齐全（目录、合法条目、截图、未覆盖原因都在）但结果含 fail 时门禁放行，spec-gate ⑥' 以脚本退出码为准，归档被架空。与 harden proposal Why「53 pass / 1 fail / 2 未覆盖仍通过」是同一个洞。
2. **已放弃 v1 合同的测试尸体（历史，不是实现回滚）**：`d9d44fab`（2026-11-10 `harden-ui-delivery-acceptance`）加了 D01–D24 smoke + 契约注释 + 68 行脚本改动，但用户评审「结果级验收太重」决定不实施、直接归档（tasks 0/25，proposal 头部归档说明）；v1 结果判定（Delivery Contract 表、PNG IHDR、复验状态机、路径安全、老日期降级）从未实现，主 specs 也无 `ui-delivery-acceptance`（放弃未同步）。smoke 85 个 case 中 58–60 红至今。

## 决策（用户 2026-12-09 拍板方案 A：止血并隔离旧测试）

### D1 fail 阻断，但按「每锚最新」而非全局计数

- **不能直接 `N_FAIL>0 → exit 1`**：实战 report 按文件行序保留历史——首轮 `【fail】` 标题不删，终版在同锚追加 `【pass】（终版复验）`（`rework-home-scene-flow-semantics` 的 report.md 就是 4 fail 标题 + 12 pass 终版）。全局 `N_FAIL` 会把已被终版 pass 覆盖的历史 fail 也算红，误杀正常的「fail→修复→复验 pass 追加」流程。
- 修法：解析时用现成的 `canon_anchor` 把标题式（`HEADING_RE`）与表格式（`TR_KEY`）条目的 `anchor → verdict` 记为**按行序最新**；最后统计「最新 verdict 为 fail 的去重锚数」。只有**当前最新状态仍是 fail** 的锚才阻断。历史 fail 后同锚出现 pass 即视为该锚解除。
- 本止血**不**实现 harden v1 的「复验：前缀 + 新截图 + 视口 IHDR」状态机（那是放弃的重规则）；只按判定词时间顺序取最新，简单可靠。
- major 主流程与 minor agent-browser/人工验证档在 `scan_report` + `DROPPED_NOTES` 后：零合法红（已有）→ 截图缺失红（已有）→ **当前 fail 锚 >0 红（新增，中文输出 fail 锚数与修复方向 + `exit 1`）**。
- **未覆盖不扩大**：带原因的 `未覆盖` 合法、不单独阻断（smoke 用例①：pass 1 + 未覆盖 1 期望 exit 0）；只有未覆盖无原因被丢弃致零合法才红。fail-open 例外不动：旧 schema、无合法 ui-impact、none 档、脚本 legacy 缺席 / 异常。

### D2 v1 测试显式隔离，不删不洗

- smoke 311–456（`harden D01–D24`、`v1_reset`/`png_fixture`/`vcheck` 与全部 D 用例）用 `if [ "${RUN_HARDEN_V1:-0}" = "1" ]; then … else 打印 skip 与恢复方法; fi` 包裹。
- 段首注释引用 2026-11-10 `harden-ui-delivery-acceptance`「结果级验收太重、放弃实现直接归档」决策与归档路径；保留用例文本与期望、默认不计 `failn`。
- 默认 smoke 只跑 ①–⑱ / ⑮⑯ / D17 兼容 + 新增 fail 回归，全绿 `exit 0`；`RUN_HARDEN_V1=1` 可进入 v1 段（实现未做，预期仍红，作为未来重启结果级合同的规格存档）。

### D3 shot 平铺是有意设计

- `shot_exists` 根层精确 + 后缀兜底、不递归；截图契约是平铺 `ui-verification/` 根目录（`.gitignore **/ui-verification/**/*.png`、`check_shots` 根层对账一致）。不改成递归（递归纵容子目录、关联已放弃的 D22 v1 子目录 / 路径合同）。脚本头注释补一句平铺契约；模糊后缀匹配与速记兜底用例⑪不动；当前无无扩展名历史误判文件。R-3 / R-24 的「不递归」质疑以「已采纳：平铺有意」关闭。

## exit code 契约（修后）

- **0**：通过（major/minor/none 实物与映射齐、无当前 fail 锚）；fail-open（旧 schema、无 ui-impact、legacy 异常）；带原因未覆盖不单独致 1。
- **1**：当前最新判定含 fail 锚；零合法条目；点名截图缺失；未覆盖无原因致零合法；minor 组件测试路径缺失 / 裸关键词；用法错 / 目录不存在。

## 风险与验证

- 每锚最新映射要同时覆盖标题式与表格式，复用 `scan_report` 既有 pending / `is_table_row` / `count_entry` / `canon_anchor`，别破坏 `DROPPED_NOTES` 丢弃逻辑。
- `if/fi` 包裹 147 行（含 heredoc / for / 函数）后先 `bash -n`，再默认跑一遍确认 skip 与汇总正常；`RUN_HARDEN_V1=1` 不要求绿。
- 不改 `spec-gate.ts`；它只看 exit code，变严后归档门禁自然与「判定逻辑单一事实源」requirement 同源。
- 新增 smoke 必须含「历史 fail + 同锚终版 pass → 0」与「当前 fail → 1」一对，反证无脑全局 `N_FAIL` 会误杀。
