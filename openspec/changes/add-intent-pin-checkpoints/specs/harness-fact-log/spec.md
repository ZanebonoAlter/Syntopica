## MODIFIED Requirements

### Requirement: 事件类型词汇与保留期

事实库 SHALL 支持十七类事件：`session.start`（90 天）、`session.rollup`（90 天）、`constraint.inject`（30 天）、`constraint.read`（30 天）、`pin.write`（永久）、`pin.read`（30 天）、`intent.read`（30 天）、`gate.check`（30 天）、`subagent.dispatch`（30 天）、`stage.set`（30 天）、`spill.write`（30 天）、`policy.decision`（30 天）、`edit.map`（30 天）、`change.archive`（30 天）、`change.abandon`（30 天）、`mode.set`（legacy 已停写，30 天保留期自然消退）、`patrol.check`（30 天，测试欠账巡检）。每条事件 MUST 携带单调递增 id、ISO 8601 UTC 时间戳、session_id、kind，change 列可空。开库时 MUST 按 kind 分保留期清扫过期行；库文件超过 100MB 时 MUST 触发删最老一半的保险丝。除 TTL 清扫与保险丝外 MUST NOT 修改或删除既有事件。

`stage.set` 事件取代原 `mode.set` 事件（档位机制退役，见 `constraint-injection` capability 的 REMOVED Requirements）。payload 含 `stage`（`explore` / `propose` / `design` / `implement` / `verify` / `archive`）、`stageFamily`（`planning` / `implementation`，派生值）、`boundChange`（可空）与 `source`（归因来源，与原 `mode.set` 同枚举：`command` / `skill` / `edit-dir` / `recover` / `inherit` / `fallback`）。既有 `mode.set` 行 MUST NOT 改写或删除——读方 SHALL 在过渡期双读（先查 `stage.set`，无结果时查 `mode.set` 并按 `requirements`→`planning`、`implementation`→`implementation` 映射回族），30 天保留期自然消退后双读可移除。

`constraint.read` 事件由 constraint-injection 在 agent `read` 工具**成功完成**（tool_execution_end 且非 error）且命中约束文档路径时追加：change 列为读取时刻会话绑定的 change（可空），payload 含被读文档的仓库根相对路径与 boundChange；失败/未回执的读取不记。该事件是归档对账（`constraint-read-trace.sh`）的单一事实源——对账 MUST NOT 依赖其他信号推断「读过没读过」。

`edit.map` 事件由 quality-gate 在 turn_end 聚合追加：change 列为会话绑定的 change，payload 含该 change 累计编辑路径集合；合并后集合与该 change 已有快照逐项全等时 MUST NOT 追加新快照（未变化不落库）。聚合语义（冲突标记、无绑定会话不计入）见 `concurrent-change-coordination` capability。

`session.rollup` 事件由 harness-telemetry 追加快照：change 列为快照写入时刻会话绑定的 change（可空）；查询侧对同一 session_id MUST 取最新一条作为终值（中间快照不参与聚合），语义对齐 `edit.map` 的快照覆盖取终值约定。

`subagent.dispatch` 事件由 harness-telemetry 追加：change 列为派发落账时刻的活跃 change（与 session.rollup 快照同源的 detectActiveChange 判定；解析不到为 null）。`status` 字段 SHALL 表示**派发时刻**的快照（前台派发多为终态、后台派发恒为 `running`），MUST NOT 被读方当作终态；子线程终态与成本以该子会话自身的 `session.rollup` 终值为准（经 `parentSessionId` 归父）。既有无 change 归属的历史 dispatch 行不改写，归属统计自改造落地后有效。

#### Scenario: TTL 分级清扫

- **WHEN** 开库时存在 31 天前的 constraint.inject、policy.decision、edit.map、change.archive 行与 91 天前的 session.start 行
- **THEN** 过期的 constraint.inject、policy.decision、edit.map、change.archive 被删除，91 天前的 session.start 被删除，pin.write 永久保留

#### Scenario: 事件追加不可变

- **WHEN** 事件已写入后再次开库
- **THEN** 除 TTL/保险丝外既有行的 ts、session_id、kind、change、payload 不被任何 API 改写

#### Scenario: spill.write 事件随词汇扩展落库

- **WHEN** spill 扩展成功 spill 一次工具结果
- **THEN** events.db 新增一条 kind 为 `spill.write` 的事件行，payload 含工具名与字节数；31 天后被 TTL 清扫（无 DB schema 迁移，kind 为 TEXT 列）

#### Scenario: policy.decision 随词汇扩展落库

- **WHEN** 任一纳管策略扩展产生显著裁决
- **THEN** events.db 新增一条 kind 为 `policy.decision` 的事件行；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: edit.map 随词汇扩展落库

- **WHEN** 绑定 change 的会话在 turn_end 检出**新的**编辑路径（合并后集合相对已有快照发生变化）
- **THEN** events.db 新增一条 kind 为 `edit.map` 的事件行（change 列为绑定 change，payload 含累计路径集合）；路径集合未变化时零写入；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: session.rollup 随词汇扩展落库

- **WHEN** 会话 turn_end 满足 rollup 节流条件
- **THEN** events.db 新增一条 kind 为 `session.rollup` 的事件行（payload 契约见「session 效能汇总记账」）；91 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: change.archive 随词汇扩展落库

- **WHEN** `openspec archive <change>` 命令成功执行（未被 spec-gate 阻断且工具结果非错误）
- **THEN** events.db 新增一条 kind 为 `change.archive` 的事件行（payload 契约见「归档成功记账」）；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: dispatch 携带 change 归属

- **WHEN** detectActiveChange 解析出活跃 change（openspec/changes/ 下存在非 archive change 目录）时派发 Agent 子线程
- **THEN** events.db 新增一条 kind 为 `subagent.dispatch` 的事件行，change 列为该 change 名，payload 契约不变（仅新增归属列值）

#### Scenario: subagent.complete 随词汇扩展落库

- **WHEN** 旧版本曾写入 `subagent.complete` 行（历史账本），或读方在账本中查到该 kind
- **THEN** 该 kind 保持**只读可解析**（新版本 MUST NOT 再写入该事件），历史行 31 天后被 TTL 清扫

#### Scenario: 后台派发的 status 不承诺终态

- **WHEN** 后台派发一个子线程后该子线程完成
- **THEN** 既有 `subagent.dispatch` 行 MUST NOT 被改写（status 仍为 `running`）；子线程的终态与成本由该子会话的 `session.rollup` 终值提供

#### Scenario: 无活跃 change 时 dispatch 归属可空

- **WHEN** openspec/changes/ 无非 archive change 目录（或目录检测失败）时派发 Agent 子线程
- **THEN** 新增 dispatch 行 change 列为 null，事件照常落库，不阻断派发

#### Scenario: stage.set 事件入库

- **WHEN** 会话阶段从 `propose` 切换为 `implement` 并绑定 change X
- **THEN** 事实库追加一条 `stage.set`，payload 含 stage=implement、stageFamily=implementation、boundChange=X

#### Scenario: 旧 mode.set 行仍可读

- **WHEN** 某 session_id 只有改造前的 `mode.set`（payload mode=requirements）而无 `stage.set`
- **THEN** 按该 session 查阶段族的读方返回 `planning`，MUST NOT 报错

#### Scenario: constraint.read 事件入库

- **WHEN** agent 成功读取 `docs/reference/flow/daily-report.md`（read 成功回执）
- **THEN** 事实库追加一条 `constraint.read`，payload 含该路径，change 列为会话绑定的 change（可空）；发起但失败的读取不追加

#### Scenario: intent.read 随词汇扩展落库

- **WHEN** 当前绑定 change 的用户意图块实际送达，事实库已有旧事件
- **THEN** 可追加并查询 `intent.read`；31 天后该行按保留期清扫，既有数据库无需 schema 迁移

## ADDED Requirements

### Requirement: 用户意图送达记账

constraint-injection SHALL 在用户意图块实际送达模型后追加 `intent.read`。change 列 SHALL 为被送达意图所属的绑定 change；payload SHALL 含该 change 的 `intent.md` 仓库根相对路径 `path`、实际送达的目标条数 `goalCount` 和不做条数 `nonGoalCount`。原话、摘要正文和来源 MUST NOT 入账。与 `pin.read` 同口径，同一会话的同一 change 路径只记首次送达，不为读盘、仅产出计划、指引占位或同会话重送记账。

#### Scenario: 只记看到的内容和条数

- **WHEN** 文件被读入但尚未投递，随后两条目标与一条不做实际送达，下一回合块仍常驻
- **THEN** 只追加一条 `intent.read`，含路径和 `goalCount=2`、`nonGoalCount=1`，不含原话或目标内容

### Requirement: 意图检查裁决记账

四道检查的正式调用方 SHALL 用 `policy.decision` 记录显著裁决，`policy=intent-gate`；拦截用 `action=block`，legacy 提醒用 `action=warn`。`reasonCode` SHALL 取 `intent-missing`、`intent-marker-missing`、`intent-quote-missing`、`intent-goal-unanchored`、`intent-verify-not-user-side`、`intent-goal-missing`、`intent-orphan-task`、`intent-chain-unlinked`、`intent-unmet` 或 `intent-legacy`。正常通过不记，脚本无法判定不伪装成意图违规；手动自查仅输出判定，不写账。事件 SHALL 归受检 change，同会话同 `(change, reasonCode)` 至多一条；`target` 仅放短摘要，不含原话、命令或密钥。记账失败不改变裁决；不再为同一裁决重复写通用归档失败事件。

#### Scenario: 重查同一个缺项不重复记账

- **WHEN** 某新 change 在 apply 与归档复查均因同一原因被拦，另一个 change 后来也有相同缺项
- **THEN** 各对应一条 `intent-gate` block 记录；重复检查仍报告缺项，不因记账去重而变成通过

#### Scenario: legacy 提醒及账本故障不影响检查

- **WHEN** 同一旧 change 在①④均需降级，或账本不可写
- **THEN** 可写时至多一条 `intent-legacy` warn；不能写时仍按原判定提醒或拦截
