<!-- domain: harness -->

# harness-retro-loop Specification

## Purpose
从 harness 事实账本（`.pi/harness/events.db`）生成**失败聚类报告**的能力契约：报告以何种口径统计（采样加权还原的分母）、如何把「harness 自身故障」与「agent 犯错」分开、如何用基线快照把一条 harness 规则上线前后的同类事件计数变化变成可回检的准 A/B 指标，以及窗口/空库/缺库等降级语义。目标是让「改 harness 规则」从只有加、没有回检，变成有数据、有基线、可复盘的闭环。

## Requirements

### Requirement: 只读消费事实账本

报告脚本 MUST 以只读方式打开 `.pi/harness/events.db`，MUST NOT 对该库发起任何写操作（不建表、不改 PRAGMA、不写入事件、不改既有行），也 MUST NOT 依赖任何新表或物化列。开库前 MUST 校验库身份（`application_id` 为本应用魔数 `0x53594E54`）：校验不通过或库不存在、库文件损坏时 MUST fail-loud（中文原因 + 非 0 退出码），MUST NOT 静默输出空报告或重建库。

#### Scenario: 只读打开不产生任何写入

- **WHEN** 对一份 fixture 库运行报告脚本
- **THEN** 库文件与同目录 sidecar 文件的字节内容不变，且库内事件行数不变

#### Scenario: 库不存在时 fail-loud

- **WHEN** 目标路径不存在 events.db
- **THEN** 输出中文原因（含目标路径）并以非 0 退出码结束，不输出看似正常的报告

#### Scenario: 拒绝非本应用的库

- **WHEN** 目标路径指向一个 `application_id` 非 `0x53594E54` 的 SQLite 文件
- **THEN** 拒绝读取并以非 0 退出码结束，不执行任何写操作

### Requirement: 采样加权还原的分母口径

统计门禁失败率时 MUST 按 `gate.check` 的采样记账协议还原「实际执行次数」作为分母：`ok=false` 条计 1；`ok=true` 且无采样标记（会话内首成功 / 失败转绿锚点）计 1；`ok=true` 且带采样标记的条按 payload 的 `n` 加权计数（`n` 缺失时回退该命令记录的缺省 N）。报告 MUST 展示还原后的分母与失败率，且 MUST 在报告中标注该口径来源，使读者不会把「落库条数」误当分母。

`n` 存在但取值非法（非数字或 ≤ 0）时 MUST 保守按 1 计并输出降级警告（MUST NOT 放大分母从而掩盖失败）；单行 payload 不可解析或缺少判定所需字段时 MUST 跳过该行并输出一次性降级警告，MUST NOT 计入任何分段。

#### Scenario: 按锚点与采样权重还原分母

- **WHEN** 某 `(session, cmd)` 在窗口内有 6 条 `ok=false`、1 条翻转锚点 `ok=true`、2 条采样 `ok=true`（`n=5`）
- **THEN** 报告还原总执行次数为 17、失败数为 6，并给出失败率 6/17（而非按 9 条落库记录计的 6/9）

#### Scenario: 采样条缺 n 时回退缺省权重

- **WHEN** 一条 `ok=true` 采样事件缺少 `n` 字段
- **THEN** 该条按缺省权重 N 参与还原，报告不因缺字段而崩溃或丢弃该条

#### Scenario: 非法采样权重保守计 1

- **WHEN** 一条 `ok=true` 采样事件的 `n` 为 0 / 负数 / 非数字
- **THEN** 该条按 1 计入执行次数（而非按缺省 N 放大分母），并输出降级警告

#### Scenario: 不可解析行跳过且告警

- **WHEN** 窗口内存在 payload 非法 JSON 或缺少判定字段的事件行
- **THEN** 该行不计入任何分段，报告输出一次性降级警告，其余指标照常计算

#### Scenario: 报告显式标注口径

- **WHEN** 报告输出门禁失败段
- **THEN** 该段同时输出还原后的分母说明（成功侧采样权重已还原），使失败率可被独立复算

### Requirement: 报告分段与可回检指标

报告 SHALL 至少包含以下分段，且每段 MUST 输出该段的指标名与数值（供基线比对复用）：① 门禁失败聚类（按命令、按 domain 包、按失败特征归并的 diag 族）；② 回归翻转（同一 `(session, cmd)` 由绿转红）；③ harness 自身故障（单列，见下条）；④ 软提醒失效（**纠正型**，见下条；情报型 warn 在同段单列计数汇总，不进失效判定）；⑤ 重复失败热点（同一会话内同命令同 diag 的连续重复，作为死循环信号）；⑥ 注入面健康（`constraint.inject` 的文档命中次数与字节分布，暴露零命中死约束与注入膨胀）；⑦ 效能看板（插件 ROI、效率基线与返工信号，指标契约见「效能看板指标」Requirement）。聚类结果 MUST 可限定到单个 change（`change` 列归属）或全局。

失败特征归并 SHALL 将命令/解释器缺失类失败（diag 含 `command not found`）优先归入环境冲突族，该规则 MUST 先于任何按命令名关键词（如 `%lint%`、`%go%`）的族判断执行，使环境噪声不被误计为代码问题族。指标匹配口径（如注入通道 `reason` 枚举、注入域与编辑路径的域名映射）MUST 与账本实际词汇对齐：指标口径子集内（如 flow 文档注入）匹配集合覆盖不到的词汇 SHALL 被显式计数并在报告中呈现（或随词汇演进同步匹配集合），MUST NOT 静默归零——防止口径漂移把真实命中呈现为完全失效；口径子集外的合法词汇 MUST NOT 被误标为未识别。

#### Scenario: 六段齐备且各带指标

- **WHEN** 对含各类事件的 fixture 库运行报告
- **THEN** 输出包含①至⑥故障视角六段，每段至少一个「指标名 + 数值」对，且数值可由 fixture 输入独立复算

#### Scenario: 七段齐备且各带指标

- **WHEN** 对含各类事件（含 session.rollup 与 edit.map）的 fixture 库运行报告
- **THEN** 输出包含上述七段，每段至少一个「指标名 + 数值」对，且数值可由 fixture 输入独立复算

#### Scenario: 失败特征归并

- **WHEN** fixture 内含多个包的失败 diag（编译失败族与测试失败族）
- **THEN** 聚类按簇归并展示，且不把全部失败平铺成无分组清单

#### Scenario: 命令缺失类失败归入环境族

- **WHEN** fixture 内含 diag 为 `command not found` 的失败与按命令名关键词应归其它族的失败
- **THEN** 前者归入环境冲突族，且该归并先于命令名关键词判断执行

#### Scenario: block 与 bypass 不计入故障段

- **WHEN** 窗口内存在 `action=block` 与 `action=bypass` 的 policy.decision
- **THEN** 它们不出现在「harness 自身故障」段（该段只收 fail-open 语义的事件）

#### Scenario: 按 change 归属限定

- **WHEN** 指定只统计某个 change
- **THEN** 各段数值仅由 `change` 列归属该 change 的事件参与计算

#### Scenario: 注入通道词汇漂移不产生假零

- **WHEN** 账本内 flow 文档注入（`constraint.inject` 中 path 命中 flow 文档的子集）的 `reason` 含匹配集合未登记的新通道名
- **THEN** 报告对该部分事件显式计数呈现（如「未识别通道 N 条」），注入命中率分母/分子处理可由 fixture 独立复算，MUST NOT 将其静默排除后输出 0 命中；不注入 flow 文档的合法通道（如 `mode-base`/`change-file`/`index`）MUST NOT 被计入未识别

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

### Requirement: harness 自身故障与 agent 失败分离

`policy.decision` 中 `action=fail-open` 的裁决（如 interop 链路故障、额度查询失败、门禁自身检查异常）MUST 归入「harness 自身故障」段单列，MUST NOT 计入 agent 失败数的分母；报告 MUST 明确标注该排除项，使读者不会把门禁自身不可用读成代码质量下降。

#### Scenario: fail-open 不计入 agent 失败

- **WHEN** 窗口内只有 3 条 `action=fail-open` 的 policy.decision、没有任何门禁失败
- **THEN** 「harness 自身故障」段为 3，门禁失败段为 0，且报告标注 fail-open 已被排除

#### Scenario: 阻断类裁决不混入故障段

- **WHEN** 窗口内存在 `action=block` 与 `action=bypass` 的 policy.decision
- **THEN** 它们不出现在「harness 自身故障」段（该段只收 fail-open 语义的事件）

### Requirement: 软提醒失效判定

报告 SHALL 按 `policy + reasonCode` 统计 `action=warn` 的重复次数并做**语义分类**：

- **纠正型**（期待 agent 行为改变的提醒）：达到或超过可配置阈值时 MUST 列入「软提醒失效」段并给出重复次数；低于阈值 MUST NOT 进入该段。
- **情报型**（归属/状态告知，不期待服从动作；维护一份 reasonCode 白名单，至少含 `concurrent-mixed` / `concurrent-dirty-tree` / `foreign-breakage`，白名单与账本 reasonCode 词汇表同步演进）：SHALL 在 ④ 段内单列分组计数汇总（可作并发频率/成本趋势观察），MUST NOT 进入失效判定名单，MUST NOT 受 `--warn-threshold` 影响。

白名单之外的 reasonCode 默认归纠正型（未知词汇按最强监督口径处理，防新情报型词汇静默漏进失效名单——发现误归类时修白名单而非放宽缺省）。阈值 MUST 可通过参数（或等价配置）调整，缺省值在实现中给定。阈值参数非法（0 或非数字）时 MUST 拒绝执行并非 0 退出，MUST NOT 退化为「全部命中」的静默语义。

#### Scenario: 超阈值提醒纳入

- **WHEN** 某 `policy + reasonCode` 的 warn 计数达到阈值且不在情报型白名单（纠正型）
- **THEN** 该项出现在「软提醒失效」段，并显示重复次数

#### Scenario: 情报型 warn 不进失效名单

- **WHEN** 白名单内 reasonCode（如 `concurrent-mixed`）的 warn 计数达到或超过阈值
- **THEN** 该项不出现在失效判定名单，而在 ④ 段情报型汇总行中按分组计数呈现（不受阈值过滤）

#### Scenario: 混合两类时分开统计

- **WHEN** 同一窗口内同时存在超阈值的情报型与超阈值的纠正型 warn
- **THEN** 失效名单仅含纠正型组；情报型计数与纠正型计数分别可由 fixture 输入独立复算，`soft.warn_total` 等于两类之和

#### Scenario: 阈值边界按「等于即命中」

- **WHEN** 某纠正型组 warn 计数恰好等于阈值
- **THEN** 该项被列入「软提醒失效」段

#### Scenario: 低于阈值不产生噪声

- **WHEN** 另一纠正型 `policy + reasonCode` 的 warn 计数低于阈值
- **THEN** 该项不出现在报告的任何分段中

### Requirement: 基线快照与回检比对

脚本 SHALL 支持落盘基线快照（含窗口参数、生成时间与各段指标键值——含效能看板段指标键），并在后续运行检测到基线时输出「较基线的变化量」。基线文件缺失或不可解析 MUST 降级为纯报告并给出提示（不失败、不静默丢弃），且 MUST NOT 因基线读写而写 events.db。

#### Scenario: 生成基线与差值

- **WHEN** 先保存基线，随后 fixture 中新增若干同类失败事件并再次运行
- **THEN** 报告对相应指标输出相对基线的正向变化量，且新增事件本身不改变基线文件

#### Scenario: 基线损坏时降级

- **WHEN** 基线路径存在但内容不可解析
- **THEN** 报告照常生成（退出码为 0），并输出「基线不可用、已跳过比对」的中文提示

### Requirement: 窗口与 TTL 安全提示

报告窗口 MUST 受参数控制，且 MUST 按 UTC 计算窗口边界（左闭）。当请求窗口长度**严格大于**任一被消费事件类型的保留期（`gate.check` / `policy.decision` / `edit.map` / `constraint.inject` / `pin.read` 等为 30 天，`session.start` 为 90 天）时，报告 MUST 输出「该窗口可能已被 TTL 清扫，差值可能失真」的显式提示，MUST NOT 静默截断窗口或把「数据被清扫」呈现为「指标已改善」。窗口长度等于保留期时 MUST NOT 提示。

#### Scenario: 超期窗口给出提示

- **WHEN** 请求的窗口长度大于被消费事件类型的最短保留期
- **THEN** 输出窗口超期提示，且报告仍按请求窗口计算

#### Scenario: 常规窗口无提示

- **WHEN** 请求的窗口长度在保留期以内
- **THEN** 不出现窗口超期提示

### Requirement: 空库与「无发现」语义

报告成功生成时 MUST 以 0 退出（发现大量失败不构成错误）。当窗口内没有任何被消费事件时，报告 MUST 明确输出「窗口内无数据」提示，MUST NOT 输出伪造的 0% 失败率或空白段落。

#### Scenario: 空库不产出伪指标

- **WHEN** 对窗口内无任何事件的库运行报告
- **THEN** 退出码为 0，输出窗口内无数据的中文提示，且不出现失败率数值

#### Scenario: 有失败但退出码仍为 0

- **WHEN** 窗口内存在大量门禁失败事件
- **THEN** 退出码为 0（报告职责是呈现，不是判定）

### Requirement: 输出形态不进入注入通道

报告 MUST 仅以命令输出形态提供：脚本 MUST NOT 写任何 system prompt、MUST NOT 通过注入通道配置文件或事件写入影响后续会话上下文（避免时变内容破坏 prompt 前缀缓存），且 MUST NOT 新增任何 events.db 事件。

#### Scenario: 运行后账本零新增

- **WHEN** 运行报告脚本（含保存基线）
- **THEN** events.db 事件行数与运行前一致

#### Scenario: 不触碰注入配置

- **WHEN** 运行报告脚本
- **THEN** `.pi/constraint-injection.json` 与 `.pi/extensions/` 下文件均未被修改

### Requirement: 复盘方法论随脚本交付

本能力 SHALL 随附一份 agent 可加载的方法论文档（skill），内容至少覆盖：何时跑（归档后 / 定期 / 怀疑某规则无效时）、命令用法、报告各段的解读方式、**改进项产出判据**（每条改进项 MUST 绑定一个可回检指标与观察窗口；仅出现在单个 session 的偶发事件 MUST NOT 直接升格为规则）、以及与本仓库既有事实库考古能力（`harness-facts`）的分工。文档 MUST 在仓库既有技能注册点被引用，禁止成为孤立文档。

#### Scenario: 方法论文档存在且被注册引用

- **WHEN** 检查 skill 文档存在性与注册引用
- **THEN** 文档存在，且至少一处仓库级注册点（如根 `AGENTS.md`）引用该 skill

#### Scenario: 判据可与报告指标对齐

- **WHEN** 读者按方法论产出一条改进项
- **THEN** 该改进项能落到报告某个分段的指标名上（可回检），而不是无法度量的主观判断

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

### Requirement: human-feedback 反馈建账

change 目录 `human-feedback.md` SHALL 作为人类反馈的一手建账文件（可选制品）：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为修订依据与 harness 计量输入。反馈条目 MUST 采用机器可解析的条目级格式契约：

- 条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`，N 为 change 内自增编号；类型限定 `产品 | 流程`；归因限定封闭词表 `frontend | backend | test-gap | fact-check | process`（frontend=前端设计/交互/视觉；backend=后端业务/参数/数据；test-gap=测试该拦未拦；fact-check=探索或搬运时未核实；process=流程/harness 本身）。
- 条目含状态行，状态限定封闭词表 `待处理 | 处理中 | 已消化 | 已转挂 | 已放弃`。
- 同一问题多因时按根因归因（如既属未核实又属测试盲区时归 fact-check）。

`scripts/harness/feedback.sh` SHALL 提供三个子命令：

- `menu`：打印归因词表与说明（选择题而非自由发挥）。
- `add <change> --layer <归因> --type <产品|流程> "<反馈要点>"`：定位 change 目录（未归档 changes/、已归档拒绝建账提示用归档事实），human-feedback.md 不存在时按模板创建（含头部定位说明）；编号取现有最大 FB-N 自增；套条目模板写入，状态初始化「待处理」；词表外归因/类型非零退出且零写入。
- `verify <change-dir>`：扫描条目状态，存在待处理/处理中条目时输出处置提醒（转新 change 或更新状态）并退出码 1；全部处置或文件缺席时退出码 0。归档对账流程（archive-readiness）SHALL 顺带调用本 verify 并透传其结果语义。

human-feedback.md MUST NOT 写入 events.db（文件随 change 归档永久保存，账本有 TTL；文件为人写给人的修订账本，不要求存储友好格式）。

#### Scenario: add 建账编号自增

- **WHEN** 某 change 的 human-feedback.md 已有 FB-1 至 FB-10，执行 `feedback.sh add <change> --layer frontend --type 产品 "原话"`
- **THEN** 新条目编号 FB-11，标题行含【产品|frontend】，状态行为「待处理」，文件其余内容不变

#### Scenario: 词表外值零写入

- **WHEN** 执行 `feedback.sh add <change> --layer ui --type 产品 "原话"`（ui 不在归因词表）
- **THEN** 非零退出，human-feedback.md 无任何修改

#### Scenario: verify 拦截未处置条目

- **WHEN** 某 change 的 human-feedback.md 存在状态为「待处理」的条目，对其目录执行 `feedback.sh verify`
- **THEN** 输出该条目的处置提醒，退出码 1；全部条目已消化/已转挂/已放弃或文件缺席时退出码 0

#### Scenario: 已归档 change 拒绝建账

- **WHEN** 对归档目录中的 change 执行 `feedback.sh add`
- **THEN** 拒绝写入并提示走归档后修订流程，文件零修改

### Requirement: 生命周期面汇总

全局报告 ⑦ 效能看板 SHALL 输出 E 子组「生命周期面」，把单 change 体检卡第五段（人类反馈）与全局 C 组（返工波次）的数据在全局窗口上乘起来巡视；该子组 MUST 只读消费 change 目录文件与 events.db，MUST NOT 产生任何写入。

change 清单口径：MUST 覆盖全部活跃 change（`openspec/changes/` 非 archive 子项）与窗口内归档 change（`archive/` 目录名日期前缀落在统计窗口内）。反馈文件解析 MUST 复用 lifecycle 模式既有词表与降级语义：归因五类封闭词表（frontend/backend/test-gap/fact-check/process）、文件缺席不算异常、格式异常条目单列披露不炸段。

子组 MUST 输出三项：

- **反馈覆盖**：有反馈账 change 数 / 无账 change 数 / 未处置条目数（待处理+处理中+状态不明）
- **归因分布聚合**：窗口内全部反馈条目按归因五类的跨 change 聚合计数
- **漏采信号**：窗口内编辑波次 ≥3 session（复用 C 组波次口径）且反馈 0 条的 change 名单——多轮返工却零反馈建账即采集纪律信号

#### Scenario: 反馈覆盖计数

- **WHEN** 窗口内 5 个 change 中 2 个目录含 human-feedback.md（共 3 条，其中 1 条待处理）
- **THEN** E 子组输出有账 2 / 无账 3 / 未处置 1

#### Scenario: 归因分布聚合

- **WHEN** 窗口内反馈条目归因为 backend×2、test-gap×1
- **THEN** E 子组输出聚合分布 backend 2 / test-gap 1（其余类 0 或省略，口径可查）

#### Scenario: 漏采信号

- **WHEN** 活跃 change X 在窗口内有 4 个 session 的 edit.map 波次且其目录无 human-feedback.md
- **THEN** E 子组的漏采信号名单包含 X；仅有 ≤2 波次或已有反馈条目的 change 不进名单

#### Scenario: 反馈文件格式异常不炸段

- **WHEN** 某 human-feedback.md 存在词表外归因或缺失状态行的条目
- **THEN** 该条目计入「格式异常」单列披露，子组其余输出不受影响

#### Scenario: 零反馈数据降级

- **WHEN** 窗口内所有 change 均无 human-feedback.md
- **THEN** E 子组输出有账 0 与「无反馈记录」降级标注，不静默省略子组

#### Scenario: 全程只读

- **WHEN** 全局报告执行
- **THEN** events.db 以 readonly 打开，change 目录仅 stat/读取，无任何文件或库写入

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
