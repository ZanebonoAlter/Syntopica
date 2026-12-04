<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(归档门禁「窗口起点怎么算」与「重读为什么不算数」是两条绕着的因果链，画成时序图才看得出死锁在哪一环) -->
<!-- intent: pinned -->

## Why

归档门禁第七项（约束读取对账）会判「文档没读过」，并提示「读对应 flow 文档后重跑本脚本」——但**按提示重读不产生任何效果**：约束文档的记账是会话级幂等的（同一会话 + 同一文档 + 同一 change 只记一条，命中就 `return true`，既不新增也不刷新时间戳）。结果是这个 change 在本会话内怎么重试归档都红，只有换会话、手工删事实库行、或 `--force` 三条出路。

上一会话归档 `unify-outbound-egress-policy` 就撞上了：agent 在 16:33Z 读过三份 flow 文档，归档前 40 秒才把 `stage.md` 翻成 `verify`，于是「实现期窗」只剩 21 秒，三份文档全在窗外；重读被幂等吞掉，最后靠手工删掉事实库那三行才绕过（已留痕 `/tmp/events.db.bak.1796347598`）。

顺带纠正一个流传开的误判：那次**不是系统时钟跳变**——journal 连续、uptime 连续、NTP 已同步、事实库 ts 无逆序，那 8 小时 48 分是真实空闲时间。真正的原因是「实现期窗起点锚在阶段标记上」+「记账幂等不刷新」。

## What Changes

- **A 记账补记**：`logConstraintRead` 命中已有（会话, change, 文档）行时，若该行时间戳早于该 change 的实现期窗起点，则**追加一条新行**（不修改既有行）；否则维持原幂等行为。效果：门禁提示的「再读一遍」变成真能生效的动作。
- **B 窗口起点回退**：该 change 只有 verify/archive 族阶段标记、没有 implement 标记时，实现期窗起点回退到生命周期起点（change 创建时刻），不再把窗口收窄到归档前几十秒。implement 标记齐全的 change 口径不变。
- **D 未读诊断**：未读域的输出补上「该文档已有记账行但落在窗外」的事实（既有行 ts）与明确补救动作；同时把误导性的「读对应 flow 文档后重跑本脚本」改成可执行的说法。

## Capabilities

### Modified Capabilities

- `constraint-injection`：归档对账的实现期窗口径（起点回退）、未读诊断输出、补救动作可执行性。
- `harness-fact-log`：`constraint.read` 记账的幂等口径（窗外补记，既有事件不可改）。

## Impact

- 脚本：`scripts/harness/constraint-read-trace.sh`（窗口起点 + 输出文案）。
- 扩展：`.pi/extensions/lib/harness-log.ts`（`logConstraintRead` 补记）、`.pi/extensions/constraint-injection.ts`（写失败可见化）。
- 事实库：补记场景下同一（会话, change, 文档）会多 1 行 `constraint.read`（30 天 TTL 自然清理）；既有事件一行不动、不改不删。
- 文档：`docs/reference/harness/pi-extensions.md` 补记账口径一节。
- 另有一处存量动作：给活跃 change `embedded-postgres-runtime` 补读声明域文档并把「实现期读 scheduler.md」写进它的待办。
- 无 UI、无 API、无数据库 schema 变化。
