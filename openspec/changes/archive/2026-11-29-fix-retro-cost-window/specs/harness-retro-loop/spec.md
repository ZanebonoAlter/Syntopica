# harness-retro-loop

<!-- domain: harness -->

## ADDED Requirements

### Requirement: 成本按窗口内干净增量聚合

⑦ 段与 `--lifecycle` 成本卡中一切以 `session.rollup` 为源的 turns / tokens / cost / durationSec 聚合，SHALL 以**相邻两条快照之间的干净增量**为基本单位，MUST NOT 直接使用任何单条快照的累计值。

相邻两条快照（同 `session_id`，按 `id` 升序）的增量 SHALL 判定为**干净**当且仅当 `0 ≤ Δturns ≤ 20` 且 `Δcost ≥ 0` 且 `Δsteps ≥ 0`。上界 20 与 `harness-telemetry` 的节流常量（每 20 回合必写一条快照）互指：同一进程内相邻快照的回合差不可能超过 20，超过即跨进程重读，累计值不可比。

#### Scenario: 干净增量按闭合快照归因

- **WHEN** session S 的快照序列为 (cost=1.0, change=A) → (cost=1.5, change=B) → (cost=2.0, change=A)，Δturns 均 ≤ 20 且单调
- **THEN** A 的成本为 0.5 + 0.5 = 1.0，B 的成本为 0.5
- **AND** 不得把 S 的终值 2.0 整个记到 A

#### Scenario: 回合差超界判为重读

- **WHEN** 相邻快照 Δturns = 21
- **THEN** 该增量不干净，不归因，计入「快照重置」次数与跳变金额

#### Scenario: 累计回落判为重置

- **WHEN** 后一条快照的 cost 或 steps 小于前一条
- **THEN** 该增量不干净，不归因，计入「快照重置」

### Requirement: 增量归因与重置披露

增量序列 SHALL 含一条**窗口前基线**（同 session 在 `ts < since` 的最后一条快照）。序列本身 SHALL 取自该 session 的**全部**快照（不受 `--change` 过滤影响），只有闭合增量落在窗口内的行才产出增量——否则切换到别的 change 的快照被过滤掉后，前后两条目标 change 快照的差值会把中间花销错记到目标 change 名下。

无基线且**首条 `turns ≤ 20`** 的 session 视作窗口内诞生，其第一条快照整个算作一条干净增量。无基线但首条 `turns > 20` SHALL 判为重读（pi-web 重启会给会话换新 session_id 并从 jsonl 头重读，首条就带全部历史；telemetry 首写必在 turn 1，同进程首条不可能超过 20 回合）。

干净增量 SHALL 归到**闭合该增量的快照**（后一条）的 `change` 列；子会话 change 为空时沿用归父规则。不干净的增量 SHALL NOT 归因、SHALL NOT 进入任何分布，其次数与跳变金额 SHALL 单列披露。

#### Scenario: 窗口前基线

- **WHEN** session S 在窗口前有一条快照 cost=10.0，窗口内第一条快照 cost=10.3（Δturns=3）
- **THEN** S 的窗口内成本计入 0.3，MUST NOT 计入 10.3

#### Scenario: 窗口内诞生的会话首条整个算入

- **WHEN** session S 在窗口内首次出现，第一条快照 cost=0.2
- **THEN** S 的窗口内成本计入 0.2

#### Scenario: 首条 turns 超界判重读

- **WHEN** 某 session 在窗口内首次出现且首条快照 `turns=64`、`cost=44`
- **THEN** 该条不归因、计入「快照重置」，任何 change 的成本中不出现这 ¥44

#### Scenario: 过滤模式下交织会话不串账

- **WHEN** session S 的快照为 A(0.5) → B(1.5) → A(1.7)，以 `--change A` 运行
- **THEN** A 的成本为 0.5 + 0.2 = 0.7，B 的 1.0 不记到 A

#### Scenario: 快照重置披露

- **WHEN** 窗口内存在不干净增量
- **THEN** ⑦ 段输出「快照重置 N 次，跳变 ¥X 未归因」，JSON 含 `rebase.n` 与 `rebase.cost`

### Requirement: tokens 三分呈现

tokens SHALL 以真输入（`tokens.input`）/ 输出（`tokens.output`）/ 缓存读（`tokens.cacheRead`）三列分别聚合，`total` 保留但 MUST NOT 作为唯一口径呈现。

#### Scenario: tokens 三分

- **WHEN** 渲染 per-session 与 per-change 行
- **THEN** tokens 中位旁标注真输入 / 输出 / 缓存读三项中位，JSON 含 `sess_dist.tok_in_p50` 与 `sess_dist.tok_cache_p50`

#### Scenario: 逐模型分桶与任务成本同口径

- **WHEN** 渲染 B' 的按模型分桶
- **THEN** 各模型成本为归因干净增量的逐模型增量之和，与任务成本合计一致；`models` 缺失或逐模型凑不齐的残差进「未分模型」桶，MUST NOT 再用任何快照的累计 `models`


## MODIFIED Requirements

### Requirement: 效能看板指标

⑦ 效能看板段 SHALL 输出四组指标，MUST 以中位数与 P75 表达分布、MUST NOT 输出加权合成的单一总分；参与效率分布的 session MUST 仅限有 `session.rollup` 干净增量者，且报告 MUST 显式标注窗口内 rollup 覆盖率（有 rollup 的 session 占比），覆盖率不足时对分布指标输出降级标注而非静默使用小样本。

- **A 插件 ROI**：注入负载（每 session 注入字节中位数/P75，源 `constraint.inject`）；注入命中率（被注入域与该 change `edit.map` 实际编辑路径映射域的重合比例）；pin 复用率（`pin.write` 落盘数与后续 `pin.read` 引用数之比）；门禁催修效率（`policy.decision` block/warn 到解除信号的时距中位数；同 reasonCode 在同 change 的复发次数）。**解除信号 MUST 按 policy 语义分派**：quality-gate 的裁决以同 `(session, cmd)` 的 `gate.check` ok=true 为解除；非 gate 类裁决（如 ui-design-gate 依赖补文档/审批解除、quota-gate 依赖换 provider）MUST NOT 用 gate.check 转绿判定，SHALL 以对应的放行/后续非阻断裁决事件为解除信号，信号缺席的样本 MUST 从时距统计中剔除并披露剔除数。
- **B 效率基线**：每 change 与每 session 的 turns、tokens（真输入 / 输出 / 缓存读分列，`total` 保留）、cost、durationSec 的中位数/P75，**全部按「成本按窗口内干净增量聚合」口径**；子线程 token 占比 SHALL 由子会话的干净增量提供——分子 = `payload.parentSessionId` 非空的增量 `tokens.total` 合计，分母 = 全部增量合计；MUST 标注参与的样本数，MUST NOT 把缺失 rollup 的会话当零累计。MUST 输出「快照重置 N 次，跳变 ¥X 未归因」披露行。
- **B' 每任务成本**：窗口内**已归档 change** 的每任务成本分布（P50/P75/均值）。任务成本 = 该 change 归因的干净增量 `Δcost` 合计——按闭合快照的 change 列直归，子会话经 payload `parentSessionId` 归父后随父会话归因（不递归孙会话）。归档判定用**双锚点**：`change.archive` 事件为主，`openspec/changes/archive/` 目录名日期前缀（`YYYY-MM-DD-<name>`，剥前缀得 change 名）对账兜底；两锚点单侧缺失时以另一侧补齐并输出提示。MUST 按模型分桶（归因干净增量的逐模型增量之和，与任务成本同口径；`models` 缺失或逐模型凑不齐 Δcost 的残差计入「未分模型」桶）与按 complexity 分桶（源归档 change proposal 头 `<!-- complexity: ... -->`，无声明计「未声明」桶）。MUST 披露：不可归因成本占比（干净增量中 change 列为空且无归父路径的部分）、活跃未归档 change 数（对照幸存者偏差）。指标键 `m7.task_cost_*`。rollup 覆盖不足时沿用降级标注，不得以小样本冒充全量。
- **C 返工信号**：同文件跨 session 编辑波次（`edit.map` 快照序列按 session 去重后的文件出现次数，Top 清单）；波次口径 = **为该文件所属归属集合贡献过新增路径的 session 数**——`edit.map` 在集合未变化时不落库（见 `concurrent-change-coordination`），仅重编已有文件的 session MUST NOT 被计入；报告 MUST 按此口径措辞，MUST NOT 标注「含被动携带」。归档重试次数（spec-gate `archive-check-failed` block 到成功归档间的重复 block 次数）。
- **D 健康度**：沿用③⑤⑥段既有指标，不在本段重复计算。

#### Scenario: rollup 覆盖率显式标注

- **WHEN** 窗口内多数 session 无 rollup（数据积累初期）
- **THEN** 效率分布指标旁输出覆盖率数值与「数据积累中」降级标注，分布仍仅由有 rollup 的 session 计算

#### Scenario: 注入命中率可复算

- **WHEN** fixture 内某 change 声明域注入了 domain-A 约束，其 edit.map 实际编辑路径全部落在 domain-B
- **THEN** 命中率指标反映 0 命中，且域映射规则（路径→域）在报告口径说明中可查

#### Scenario: 门禁催修时距可复算

- **WHEN** fixture 内某 `(session, cmd)` 先 block 后在 40 分钟后同键转绿
- **THEN** 催修时距中位数计入 40 分钟量级的样本（具体边界由实现定义，报告口径说明可查）

#### Scenario: 非 gate 裁决解除信号按语义分派

- **WHEN** fixture 内某 change 被 ui-design-gate block（ui-prototype-missing），2 分钟后补齐原型文档放行（无任何 gate.check 变化），另有某 quality-gate block 40 分钟后同 (session, cmd) gate.check 转绿
- **THEN** ui-design-gate 样本以放行事件计时距（约 2 分钟），不得按 gate.check 口径计为假慢；quality-gate 样本计入 40 分钟；无解除信号的样本被剔除并披露剔除数

#### Scenario: 返工波次清单

- **WHEN** fixture 内同一文件在 ≥3 个 session 的 edit.map 快照中出现
- **THEN** 返工信号组输出该文件及其跨 session 波次计数

#### Scenario: 被动携带不计波次

- **WHEN** 某 session 的 edit.map 快照包含文件 F，但该快照相对前一快照的新增路径只有 G（F 是集合里早就有的）
- **THEN** 生产采集在该回合 MUST NOT 产出新快照；若历史数据中存在这种被动携带行，报告口径说明 MUST 注明「波次 = 贡献过新增路径的 session 数」，不得标「含被动携带」

#### Scenario: 禁止综合总分

- **WHEN** 报告渲染效能看板段
- **THEN** 不存在任何把多组指标合成为单一分数的输出行；基线差值也按各指标分别表达

#### Scenario: 子线程 token 占比可复算

- **WHEN** fixture 内存在带 `parentSessionId` 的子会话干净增量（tokens.total=1000）与主会话干净增量（tokens.total=4000），另有后台 dispatch 行但无任何 complete 事件
- **THEN** 子线程 token 占比 = 1000 / (1000+4000) = 20%，并标注参与样本数；MUST NOT 因 `subagent.dispatch` 行缺 tokens 而把该会话计为零

#### Scenario: 每任务成本含子会话且可复算

- **WHEN** fixture 内 change X 已归档（archive 目录存在 `YYYY-MM-DD-X`），其主会话归因到 X 的干净增量 cost=1.2，另有带 parentSessionId 指向该主会话的子会话干净增量 cost=0.3
- **THEN** 每任务成本子组中 X 的成本为 1.5，P50/P75/均值由全部归档 change 的成本独立复算

#### Scenario: 模型分桶缺失降级

- **WHEN** fixture 内部分归档 change 的闭合快照无 `models` 字段
- **THEN** 该部分成本计入「未分模型」桶并在分桶输出中单列，不并入任何具体模型桶

#### Scenario: 双锚点单侧缺失对账

- **WHEN** fixture 内某 change 存在 archive 目录但无 change.archive 事件（事件被 TTL 清扫或手工移动目录）
- **THEN** 该 change 仍进入每任务成本统计（目录锚点兜底），报告输出锚点不对称提示

#### Scenario: 不可归因成本披露

- **WHEN** fixture 内窗口存在 change 列为空且无 parentSessionId 归属路径的干净增量（如纯问答会话）
- **THEN** 其 Δcost 汇总为「不可归因成本」单独披露，不计入任何任务成本均值，活跃未归档 change 数单独输出

### Requirement: 单 change 生命周期体检卡

harness-retro SHALL 提供 `--lifecycle <change>` 模式：以单个 change 为生命周期单位，只读消费事实账本与 openspec change 目录，输出该 change 的流程执行体检卡。体检卡 SHALL 含五段，各段数据缺席时输出降级标注而非静默省略：

1. **流程规范段**：档位绑定链（`mode.set` 序列与 boundChange）、约束注入概要（`constraint.inject` 通道/字节）、pin 接力（`pin.write`/`pin.read` 计数）、编辑归属（`edit.map` 路径数）、门禁执行概要（`gate.check` 按 cmd 的执行/失败计数）、归档锚点（`change.archive` 或 archive 目录名）。无归档锚点时 MUST 标注「未归档」并输出最后活动时间，MUST NOT 假定终态。
2. **UI 工作流段**：ui-design-gate 的卡点链（policy.decision 按 reasonCode 计数）与放行态——放行判定优先消费放行事件，放行事件缺失时按「末次 block 后无新 block」推断并 MUST 标注推断口径。
3. **成本卡**：该 change 归因的 `session.rollup` **干净增量**聚合（cost / turns / toolCalls / durationSec / 会话数，口径见「成本按窗口内干净增量聚合」；序列取该 change 涉及 session 的全部快照，不设窗口），MUST 按模型分桶披露（归因干净增量的逐模型增量之和，与合计同口径）；无干净增量时标注「数据积累中」。
4. **健康度段**：block 催修时距（按 policy 分派解除信号，口径同「效能看板指标」A 组）、回归翻转计数、返工波次（该 change 名下文件的跨 session 编辑次数）。
5. **人类反馈段**：解析 change 目录 `human-feedback.md`（路径规则同声明元数据：未归档读 `openspec/changes/<name>/`，已归档读 `openspec/changes/archive/` 目录剥日期前缀），输出条目计数（产品/流程二分）、归因分布（词表见「human-feedback 反馈建账」Requirement）、未处置条目数（状态为待处理/处理中）。文件缺席或无条目时输出「无反馈记录（或未启用）」降级标注；单条解析失败 MUST 计入「格式异常」单列披露，MUST NOT 中断整段输出。

体检卡 MUST 联合 openspec 侧声明元数据（proposal 头注释 `ui-impact` / `complexity` / `constraint-domains`；未归档读 `openspec/changes/<name>/proposal.md`，已归档读 `openspec/changes/archive/` 目录对应 proposal），并在头部逐项展示；元数据文件缺失时标注「声明缺席」。

体检卡 MUST 保持只读：不产生任何事件写入、不修改账本与 change 目录。输出不进入注入通道（同既有「输出形态不进入注入通道」约束）。

#### Scenario: 体检卡五段齐备

- **WHEN** 以一个已归档、有完整事件轨迹且含 human-feedback.md 的 change 运行 `--lifecycle`
- **THEN** 输出含流程规范、UI 工作流、成本卡、健康度、人类反馈五段，头部含 proposal 声明元数据

#### Scenario: 成本卡按干净增量归因

- **WHEN** 某 change 的归因会话在快照序列里曾切换到别的 change 又切回
- **THEN** 成本卡只累计闭合快照 change 列为该 change 的干净增量，不把会话终值整个记入

#### Scenario: 人类反馈段缺席降级

- **WHEN** 某 change 目录无 human-feedback.md
- **THEN** 人类反馈段输出「无反馈记录（或未启用）」降级标注，其余四段正常输出，不静默省略该段

#### Scenario: 格式异常条目单列披露

- **WHEN** human-feedback.md 存在词表外归因或缺失状态行的条目
- **THEN** 该条计入「格式异常」单列计数，其余可解析条目照常统计，段输出不中断

#### Scenario: UI 工作流放行口径标注

- **WHEN** 某 major UI change 曾被 ui-prototype-missing block 两次，补原型后放行但无放行事件（本能力引入前）
- **THEN** 体检卡 UI 工作流段列出卡点计数，放行态标注「推断（无放行事件）」；引入后同场景有放行事件时直接呈现事件时间

#### Scenario: 未归档 change 不假定终态

- **WHEN** 以一个仍有事件活动、无 change.archive 锚点的 change 运行 `--lifecycle`
- **THEN** 流程规范段标注「未归档」并显示最后活动时间戳，成本卡正常输出已积累数据

#### Scenario: 只读不变更账本

- **WHEN** 运行 `--lifecycle` 前后各对账本做事件计数
- **THEN** 计数不变（零写入），change 目录文件无修改
