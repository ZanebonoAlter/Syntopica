# review · fix-constraint-read-gate-deadlock

> 审查档：`change-review`（session `01a23edc-fdb9-710b-97ac-9c073cd0bfee`，2026-12-04）。
> 审查范围：change 制品（proposal / intent / design / design-diagram / ui-design / 两份 delta spec / tasks / stage）+ 实现（`harness-log.ts` / `constraint-injection.ts` / `constraint-read-trace.sh` + 两个烟测）。
> 对照 spec：`constraint-injection`「约束文档读取记账与归档对账」+ `harness-fact-log`（既有事件不可改红线）+ 本 change 两份 delta。

## 处置总览

| 编号 | 级别 | 结论 | 状态 |
| --- | --- | --- | --- |
| R-1 | High | 写侧与读侧窗口起点不一致 → 同名 change 复用仍死锁 | 已采纳（契约重写，实现轮 6.1~6.3） |
| R-2 | Medium | 诊断把所有窗外行都说成「重读会补记」 | 已采纳（契约重写，实现轮 6.4） |
| R-3a | High | delta 的「规划期读取不算证据」场景未要求先存在 `implement` **档** | 已采纳（delta 场景已改写） |
| R-3b | Medium | `openspec validate --strict` 退出码 1 | 已驳回（见下） |
| R-4 | Medium | 终点进位 1 秒未进契约 | 已采纳（改秒粒度比较，写进契约 D10） |
| R-5 | Low | 流程图连线、术语、落点引用错误 | 已修复（图/落点/阶段表已改） |

### R-1 2026-12-04【High】写侧与对账起点不一致，同名复用仍会卡死

- **状态**：已采纳（契约按「实例边界 + 精确阶段枚举 + implement 档收窄」重写；实现见 tasks 6.1~6.3）
- **位置**：`.pi/extensions/lib/harness-log.ts`（`queryImplWindowStart` / `logConstraintRead`）；`scripts/harness/constraint-read-trace.sh` ⑤a
- **问题**：写侧比较阶段记录最小 ts；脚本比较 `max(生命周期起点, 阶段记录最小 ts)`。两侧都按 change 名查历史行，不区分同名 change 的不同实例。隔离库实测：上一实例 implement=12-02、旧读账=12-03、当前实例生命周期起于 12-04 → 写侧据 12-02 去重（行数 1→1），脚本据 12-04 判未读（exit 1→1）→ **二次死锁**；反向还实测到旧实例的唯一读账让当前实例 exit 0（假绿）。
- **核实**：属实。本仓有 5 个 change 名被复用（`add-ui-contract-ladder` 归档 3 次），不是假想场景。
- **处置**：契约新增「实现期窗起点的回退规则」Requirement——实例边界 = 该 change 名最近一次 `change.archive` 的 ts；阶段值精确匹配；两侧同口径。写侧保持 DB-only（不读文件系统），只在存在 `implement` 档时补记。

### R-2 2026-12-04【Medium】诊断把所有窗外行都说成「重读会补记」

- **状态**：已采纳（契约新增「未读诊断输出」Requirement；实现见 tasks 6.4）
- **位置**：`scripts/harness/constraint-read-trace.sh` ⑤c 与未读输出
- **问题**：脚本把「早于起点」与「晚于终点」的旧行合并诊断，统一承诺「同会话重读会补记」；实测这两种情形都是 1→1 行、exit 1→1。
- **处置**：诊断按时间方向分流：早于起点（且该 change 有 `implement` 档）→ 承诺补记；晚于终点 → 明示不补记并提示检查系统时间；无旧行 → 常规取数指引。契约写进 delta 的 ADDED Requirement「未读诊断输出」。

### R-3a 2026-12-04【High】delta 未要求先存在精确 `implement` 档记录

- **状态**：已采纳（delta 的「规划期的读取不算证据」场景已加前提并改写；主 spec 的同名场景随 MODIFIED 一并更新）
- **处置**：窗口收窄的前提在契约里统一写成「stage 值**精确等于** `implement` 的 `stage.set` 记录」；「规划期读取不算证据」场景补上该前提，否则与 D3 回退自相矛盾。

### R-3b 2026-12-04【Medium】`openspec validate --strict` 退出码 1

- **状态**：已驳回（理由：strict 不是本仓门槛）
- **核实**：属实——`openspec validate --specs --strict` 在**全仓基线**就红（69 passed / 95 failed，164 项），失败原因与本 change 同因（Requirement 正文超 500 字符）；仓库的门槛与历史惯例是非 strict 的 `openspec validate --specs`（基线 164 passed / 0 failed，本 change 同样 164/0）。归档流程与 openspec skill 亦只用非 strict。
- **部分采纳**：仍按审查建议把**新增**规则拆成独立短 Requirement（「实现期窗起点的回退规则」「未读诊断输出」各 ≤ 500 字符），主 spec 的 MODIFIED Requirement 因必须整体复述原文而仍超长——这与全仓 95 项同形态，属既有风格。

### R-4 2026-12-04【Medium】终点进位纳入了未来读账，未写进设计契约

- **状态**：已采纳（改秒粒度比较，见 tasks 6.5）
- **位置**：`scripts/harness/constraint-read-trace.sh` 终点计算
- **问题**：实现把终点进位到下一秒，`ts <= END` 实际最多接受近一秒的未来读账，且只有 tasks 1.1 登记过。
- **处置**：改按**秒**粒度比较（`substr(ts,1,19) <= 当前秒`）：同一秒内记的行算窗内（消掉毫秒截断假红），晚于当前秒的行不算证据。取舍写进 design D10 与 delta（「终点 = 当前时刻，按秒比较」），不再进位。

### R-5 2026-12-04【Low】流程图与落点指向错误

- **状态**：已修复
- **处置**：`design-diagram.md` 的「已有窗内证据」分支改接「门禁重跑 → 放行」；窗口图区分 `implement` **档**与 implementation **族**并补实例边界节点；`design.md` 的 D2 落点改指 delta 的 Scenario、D7 落点由「6.1」改回「5.1」；`stage.md` 的阶段表引用改为不指向不存在的节号。

## 目标对账

- G1：到了
  - 证据（真机复现，临时 change `tmp-deadlock-repro`，已清理）：先在 stage=propose 时读 `docs/reference/flow/scheduler.md`（记账 ts=03:33:40.877Z）→ 切 stage=implement（收窄起点 03:34:52.054Z）→ 跑 `constraint-read-trace.sh` → **rc=1（红）**，输出含「窗外既有记账行 ts=… —— 早于实现期窗起点」+「补救：同一会话重新 read 该文档会补记一条新行」；**同会话再读一次** → 事实库变成两行（旧行 ts 03:33:40.877Z 未变，新行 03:35:12.917Z 落在窗内）→ 再跑 **rc=0（绿）**。未开新会话、未删事实库、未用 `--force`。
  - 机制：`.pi/extensions/lib/harness-log.ts:logConstraintRead` 命中同键旧行且旧行早于实现期窗起点时**追加**新行（不 UPDATE/DELETE 既有行）。
- G2：到了
  - 证据：真机复现的 rc=1 输出同时给出四要素——未读域 `scheduler`、窗外既有记账行的文档路径与 ts、实现期窗（起点 ~ 终点 + 起点来源「存在精确 implement 档标记，已收窄」）、与记账语义一致的补救动作（不再出现「重读无效」类矛盾文案）。
  - 旁证：脚本烟测 21 例（新增 11 例）覆盖「早于起点 → 承诺补记」「晚于终点 → 不承诺补记、提示查时钟」「属旧实例 → 开新会话」三向分流。
- G3：到了
  - 证据：`openspec/changes/embedded-postgres-runtime/tasks.md` 的「9. 验收记录」节已加待办「实现期读 `docs/reference/flow/scheduler.md`（约束读取对账证据…）」；独立会话补读已落账（`constraint.read` id=184883，ts=2026-12-04T01:52:40.560Z，change=embedded-postgres-runtime，path=docs/reference/flow/scheduler.md）。
  - 遗留提示（非本 change 职责）：该 change 的 `stage.md` 头部 marker 仍写 `propose`，而正文时间线已到 verify——机器可读真相滞后；将来它收窄实现期窗时需再读一次（待办已写明）。

## 审毕无发现（审查范围：实现改动与两份 delta 的其余部分）

- 补记路径未新增任何 UPDATE/DELETE 既有事件的语句（`git diff` 逐行核过，只多一次 INSERT）。
- 事实库 `id`/`ts` 单调性未被破坏（补记走既有 `logEvent`，自增 id + `toISOString()`）。
- 未触碰其它门禁脚本与 `spec-gate.ts`；脚本解析与调用约定（`harness-hook-resolution`）未变。
- `ui-impact: none` + `ui-approval: not-required` 与「不产生用户可见界面」的事实相符。
