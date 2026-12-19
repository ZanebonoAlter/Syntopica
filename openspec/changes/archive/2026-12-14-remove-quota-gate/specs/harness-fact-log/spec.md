# harness-fact-log

<!-- domain: harness -->

## REMOVED Requirements

### Requirement: 策略裁决的统一记账

**Reason**: 该条把 quota-gate 写进了 `policy.decision` 的 SHALL 义务清单，并带一条只描述 quota-gate 的场景；quota-gate 能力已整体退役（见本 change proposal），义务对象不存在。场景标题无法原地改名或删除（MODIFIED 整条替换时不允许丢场景），故整条移除后用 `策略裁决的统一记账与三层口径` 重写——名称带上正文本身就在讲的「三层口径」，避免只做减法后的名称悬空。

**Migration**: 无运行时迁移。历史 `policy=quota-gate` 的 `policy.decision` 记录保留在事实库（30 天保留期自然消退），读方无需改动。

## ADDED Requirements

### Requirement: 策略裁决的统一记账与三层口径
spec-gate、test-scope-guard SHALL 将显著裁决追加为 `policy.decision` 事件；quality-gate 的**归因降级** SHALL 作为其 policy.decision 场景追加（action=warn，reasonCode 为表达「归属信号缺席/判定异常而保守回退」语义的稳定 kebab-case 词汇，具体值由设计阶段定义并登记词汇表）；ui-design-gate 的**用户审批通过与放行** SHALL 作为放行侧高价值锚点追加（action=pass，reasonCode 表达放行语义，具体词汇由设计阶段定义；与 change.archive 的「低频高价值成功锚点」同族例外）。payload MUST 含 `policy`、`action`、`reasonCode`：`policy` 限定为稳定扩展标识，`action` 限定为 `block | warn | bypass | fail-open | pass`，`reasonCode` MUST 是稳定、非空、kebab-case 的有界代码；按需附加的 `target` MUST 是不含密钥、完整命令和远端响应正文的有界摘要，`durationMs` 若存在 MUST 为非负数。事件的 change 列 SHALL 优先绑定裁决明确指向的 change，否则使用当前可检测的活跃 change，无法确定时为 null。

dev-process-guard 的孤儿 dev 进程治理事件是上述 payload 形状的**唯一显式豁免**：其 `policy.decision` payload SHALL 为 `decision`（`orphan-killed | orphan-warn`）键 + 进程摘要（`cmd`/`offenders` 等有界字段），MUST NOT 含 `action` 键，且豁免场景**不要求** `policy`/`reasonCode` 键（豁免的是整个键形状而非仅 action→decision 替换；白名单语义为「对用户操作的裁决」，不适用于对进程组的处置；且避免 harness-retro ③段 fail-open 分桶与④段软提醒聚类、催修时距误吸本扩展事件）。该豁免 MUST 登记于事件词汇表文档；除豁免场景外，任何扩展写入 `policy.decision` MUST 遵守 `policy`/`action`/`reasonCode` 形状，词汇表文档与实现 SHALL 保持一致。

普通成功放行 MUST NOT 写 `policy.decision`，**唯一例外**是 ui-design-gate 的用户审批通过（用户在对话中明确批准原型，低频高价值锚点，与 change.archive 同族）。三层口径 SHALL 分开，不得用一条宽表述互相吞掉：

- **执行事实**（一条命令真的跑了、成功还是失败）只走 `gate.check`，不由 `policy.decision` 重发；
- **归属判定**（`ownership`）是 `gate.check` 的字段，不是独立事件；环境故障——WSL interop 输出特征、`spawn … ENOENT`、`command not found`、`requires` 探测不可达——MUST NOT 赋 `ownership`（不进入归因判定），否则消费侧会把环境问题读成代码责任；
- **显著裁决**仍各自记 `policy.decision`：`quality-gate` 的工具链短路（`toolchain-down`，action=fail-open，target=侧名）、抢不到门禁锁（`gate-lock-held`）、子线程降载（`child-session`，action=bypass），以及运行期拒绝类告警（`policy=gate-command-config`）；这些裁决对应的被跳过命令 MUST NOT 记 `gate.check`；

同一裁决 MUST NOT 双写（归因降级记账 MUST NOT 与 gate.check 的失败事实构成双写；环境故障的提示与 `gate.check` 也不是同一事实的两份）。本 change 已删除的 `interop-down` 记账 MUST NOT 恢复：interop 故障只作为环境失败落 `gate.check`（无 `ownership`）并发环境提示。记账失败 MUST NOT 改变原策略的放行、提醒、阻断或 fail-open 结果。

#### Scenario: spec-gate 阻断归档被记录

- **WHEN** spec-gate 因归档前检查失败阻断 `openspec archive <change>`
- **THEN** 追加一条 policy=spec-gate、action=block 的 policy.decision，reasonCode 表示归档检查失败且 change 绑定被归档 change

#### Scenario: spec-gate 显式豁免被记录

- **WHEN** 归档命令通过 `--force` 或 `SPEC_GATE_BYPASS=1` 绕过检查
- **THEN** 追加一条 policy=spec-gate、action=bypass 的 policy.decision；放行行为保持不变

#### Scenario: test-scope 软硬模式被记录

- **WHEN** test-scope-guard 在 soft 模式提醒一次、在 hard 模式阻断一次非归档语境的全量测试
- **THEN** 分别追加 action=warn 与 action=block、reasonCode=full-go-test 的 policy.decision

#### Scenario: dev-process-guard 孤儿治理事件按豁免形状记账

- **WHEN** dev-process-guard 在会话结束清理中杀死或警告孤儿 dev 进程组
- **THEN** 追加 payload 含 `decision`（orphan-killed 或 orphan-warn）与进程摘要的 policy.decision，MUST NOT 含 `action` 键；harness-retro 的③段（fail-open）、④段（warn 聚类）与催修时距计算 MUST NOT 吸入该事件

#### Scenario: 归因降级被记账且不双写失败事实

- **WHEN** 某门禁命令失败，归属判定因基线快照失败或信号缺席保守回退本会话失败
- **THEN** gate.check 记失败事实（diag + ownership=attribution-degraded）一条，policy.decision 记归因降级原因一条，两者各司其职不构成同事实双写

#### Scenario: 环境故障走 gate.check 且不带 ownership

- **WHEN** 配置化命令输出含 WSL interop 故障特征（interop 模式），或 native 下含 `command not found` / `spawn … ENOENT`
- **THEN** 仍记一条 `gate.check`（ok=false、diag 含特征以便考古），但 payload MUST NOT 含 `ownership`；不计粘性、不按 [回归]/[中间态] 分级，只发环境问题提示

#### Scenario: 显著裁决按各自契约记 policy

- **WHEN** 本回合门禁因另一会话持有门禁锁而整体跳过，或本会话是子线程（降载）
- **THEN** 分别记 `policy.decision(action=fail-open, reasonCode=gate-lock-held)` 与 `policy.decision(action=bypass, reasonCode=child-session)`；被跳过的命令零 `gate.check`；同一回合 MUST NOT 另记 `interop-down`

#### Scenario: UI 审批通过与放行被记录

- **WHEN** 某 ui-impact: major 的 change 原型经用户在对话中明确批准，ui-design-gate 将 ui-approval 从 pending 置为 approved 并放行后续制品
- **THEN** 追加一条 policy=ui-design-gate、action=pass 的 policy.decision（change 绑定该 change）；补齐 ui-design 文档后从 block 到放行的路径同理解除并记 pass

#### Scenario: 正常放行零记录

- **WHEN** spec-gate 的归档检查全部通过、命令未命中 test-scope-guard，或 ui-design-gate 对 ui-impact: none/minor 的 change 不要求审批而直接放行
- **THEN** 不产生 policy.decision 事件（非审批性放行不构成高价值锚点）

#### Scenario: 记账故障不改变裁决

- **WHEN** events.db 不可写且策略本应阻断、提醒、豁免或 fail-open
- **THEN** 策略仍执行原裁决，记账仅走既有 fail-loud/fail-safe 错误路径


## MODIFIED Requirements

### Requirement: 子线程失败白名单
harness-telemetry SHALL 在 Agent 工具 tool_result 为失败时，通过纯函数映射器产出有界结构化失败事实附加到 subagent.dispatch payload：`failure = { stage, category, exitLike, diag }`。category MUST 限定白名单枚举 `quota-block | timeout | gate-fail | model-error | tool-error | unknown`，按有序关键词表首中映射，无法映射时 MUST 落 unknown 且不复制原始错误文本。diag MUST 为首个非空错误行的单行截断（≤512 字节，剥控制字符）。stage MUST 按证据判定：未观察到 tool_call 起点（如门禁拦截）→ dispatch；起点存在且执行失败 → run。成功与用户取消 MUST NOT 产出 failure 对象。程序逻辑 MUST NOT 按 category 名称分支（统计与展示除外）。

#### Scenario: 白名单命中

- **WHEN** Agent 派发因额度不足失败（前置门禁阻断或 provider 直接返回额度错误），错误文本含额度/剩余/重置特征
- **THEN** subagent.dispatch 带 failure `{stage:"dispatch", category:"quota-block", ...}`，diag 为截断后的安全摘要

#### Scenario: 无法映射落 unknown

- **WHEN** 失败错误文本不含任何白名单关键词
- **THEN** category 为 unknown，原始错误文本不进入 payload（仅 512B 内 diag）

#### Scenario: 成功不产出失败事实

- **WHEN** Agent 派发成功返回（isError=false）
- **THEN** subagent.dispatch payload 无 failure 对象

