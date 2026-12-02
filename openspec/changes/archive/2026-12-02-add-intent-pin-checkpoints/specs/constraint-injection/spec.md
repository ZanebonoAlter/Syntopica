## MODIFIED Requirements

### Requirement: 混合注入通道（稳定层 system prompt + 动态层 steer 消息）

约束注入 SHALL 按内容变化频率分两层通道送达（替代原「每 turn 全量重建 system prompt 注入块」——实测 system prompt 任何字节变化（含尾部追加）均使其后全部对话历史的前缀缓存失效）：

**稳定层（system prompt，`before_agent_start` 追加）**：仅含变化频率与阶段生命周期对齐的内容——索引文档（constraints-index）+ 阶段路由清单（文档路径与节名，不含正文）+ 当前绑定 change 的「🎯 用户意图（intent.md）」块。稳定层在阶段生命周期内（同一阶段族且绑定 change 不变）SHALL 字节恒定：内容不随对话输入、编辑路径、findings 文件更新而变化；仅在阶段切换/绑定修正时整体变化一次（一次性缓存成本）。**稳定层 SHALL NOT 内联任何业务域约束正文**——正文一律由模型按需自主 read（见 Requirement「阶段驱动的约束路由与自主导入」）。

**动态层（steer 消息，`pi.sendMessage` + `deliverAs:"steer"`）**：阶段首推的红线层、change 级文件（explore-findings / 词汇表）、稳定层差异通知。**动态层 SHALL NOT 注入业务域约束的整节正文**——原关键词命中全节与 JIT 路径命中全节两条通道 SHALL 退役（见 Requirement「阶段驱动的约束路由与自主导入」）。动态层 SHALL 事件驱动发送：维护已发送内容指纹，仅当指纹变化（阶段切换、新命中、文件更新导致内容变化）时发送增量消息，相同指纹零发送（MUST NOT 每 turn 重发）。消息 SHALL 标注类型与来源（customType），display 渲染 SHALL 受控（默认折叠/精简展示，不整块刷屏）。steer 消息参与 LLM 上下文；阶段切换时动态层全量集合重置（新 change 的命中文档与旧 change 无关）。

**指纹重置按 regime 判定**：已发送指纹 SHALL 随投递记录其 regime——投递时 `stableSnapshotKey(stageFamily, boundChange)` 快照键。快照键 SHALL 使用**阶段族**（`planning` / `implementation`）而非完整 stage 值：6 档阶梯若直接入键会导致稳定层在同族内频繁重建（快照重建频率与前缀缓存命中率直接相关）。阶段/绑定可在 turn 中途切换（阶段 marker 变更、change 目录编辑兜底绑定），快照重建则延迟到下一 turn 的 `before_agent_start`；延迟重建时的指纹清空 SHALL 仅在「指纹 regime ≠ 新快照 key」时发生——同 turn 内已在新 regime 下送达的条目 MUST NOT 被延迟重建当作旧 regime 残留清空而原样重投（相同内容 + 相同 regime = 零重发，无论快照是否重建）。fork / 子线程继承时指纹及其 regime SHALL 随 channel 一并拷贝，继承方的快照重建同样按 regime 判定清空（父会话已投递且 regime 一致的条目不重发）。

**compaction 补偿**：`session_compact` 事件后，extension SHALL 重发一次**动态层当前有效集合**（一条消息；稳定层常驻 system prompt、不受 compaction 影响，无需重发——其「摘要」职责由注入块头部行承担），指纹不因重发而跳过。快照重发 SHALL 在 compact 完成后的下一次注入时机合并执行，不额外打断 turn。**例外**：无 `before_agent_start` 事件的子线程（pi-web 托管子会话）MUST NOT 因 compact 重发——该通道不存在，不伪造。

**关键词命中通道退役**：关键词命中源（最近用户输入滚动窗）SHALL NOT 再触发任何约束正文注入。改造前的实测证据：聊 harness 机制含 "discovery" 词即误拉 ~8KB discovery.md 全节；关键词本质重叠，隐式推断必致误注入。

业务域声明 SHALL 解析 proposal.md 头部的 `<!-- constraint-domains: <域>, ... -->` HTML 注释标记（可多行合并），域名合法值 SHALL 为 `domainDir`（`.pi/constraint-injection.json` 键，缺省 `docs/reference/flow`）目录下 `*.md` 的 basename；未知域名 SHALL 宽容忽略并在状态提示；无声明 SHALL 不注入任何 flow 约束节并在状态栏提示（不阻断）。

**声明域注入 SHALL 提取目标域 `redlineSection` 节（`.pi/constraint-injection.json` 键，缺省「业务约束与不变量」）的红线层**：节内每条约束的首行加粗红线句逐行注入，尾部 SHALL 附细节层取回指引（指向该 flow 文档全文路径与 `constraint-digest.sh` 取数命令）。红线层为空（0 条提取）、拼接后低于节级最小字节下限（`minSectionBytes`，缺省 512）或约束节缺失 SHALL 回退为**取数指引行**（零正文；review R-3：不再回退整节正文，注入体量断言（声明域/路由条目 ≤4000B）对全部域恒成立）。声明域 `constraint.inject` 记账 payload SHALL 附层级标记（`redline` / `pointer`）。红线层 SHALL 仅在**阶段首推**时注入；同阶段内后续回合 MUST NOT 重复注入相同红线层内容（零冗余）。

JIT pathSignals SHALL 复用文档既有 `doc-impact-applies` frontmatter 标签生成，`.pi/constraint-injection.json` MUST NOT 手写 pathSignals。标准文档扫描根 SHALL 使用 `.pi/project.json` 的 `harness.docs.standardDir`（缺省 `docs/reference/standard`），域文档仍按 `.pi/constraint-injection.json` 的 `domainDir` 扫描。**编辑路径命中 SHALL NOT 触发正文注入**——命中的文档 SHALL 出现在本阶段路由清单中（引导模型自行 read）。

节级注入 SHALL 设最小字节下限：提取的节内容低于下限时 SHALL 回退为取数指引行（零正文，不注入残缺内容）。注入内容（稳定层 + 动态层单条消息）总量 SHALL 受 `budgetBytes` 预算限制（配置缺省 32768 字节），超预算时 SHALL 按命中信号强度分层降级（关键词命中节 → JIT 命中节 → change 级文件 digest 收紧 → 域声明节 → change 级文件降占位；baseDocs 与 header SHALL NOT 降级），降级 MUST NOT 真丢文档（至少保留标题 + read 路径占位），降级决策 SHALL 确定性（相同命中集合 + 相同文档内容 + 相同预算 → 相同结果）。超预算时 SHALL 在注入块头部或消息头部列出已降级路径。

注入块（含 steer 消息正文）SHALL 在优先级说明中引用 `.pi/project.json` 的 `harness.docs.constitutionFile` 指定的宪法文件。该路径缺省为 `AGENTS.md`，缺省说明保持「与 AGENTS.md 优先级宪法冲突时，以宪法为准。」。

有当前绑定 change 且 `intent.md` 已有可注入内容时，用户意图块 SHALL 在所有阶段加入稳定层；只含目标表和不做，正文合计最多六行，不含原话、来源或其他会话内容。稳定层首次装配及阶段族／绑定切换时读取当前内容；同一快照内如意图变更，SHALL 走既有稳定层差异投递机制，使用同一指纹去重，不因原话或来源变动而重投。内容未变时不额外投递；压缩不另重发稳定层。缺文件或暂无目标和不做时不凭空拼装意图，也不改变约束路由与探索发现的送达范围。

#### Scenario: 规划到归档都看得到用户意图

- **WHEN** 已绑定的 change 有目标和不做，会话经历规划、实现、验收和归档（包括中途压缩）
- **THEN** 每个阶段都可见稳定层意图，不带原话、不带来源；目标和不做未变时没有额外投递，规划阶段仍不提前投递探索发现

#### Scenario: 同一快照内只送新的目标和不做

- **WHEN** 会话先收到当前 change 的稳定层块，之后只补了一条原话，再修订目标
- **THEN** 只补原话不投递；目标修订按指纹走稳定层差异送达一次，不重写该快照；换绑时按新 change 装配，不沿用旧目标

#### Scenario: 稳定层档位生命周期内恒定

- **WHEN** implementation 族阶段绑定 change X 激活后，会话继续 20 个 turn（findings 被 pin 更新、路由清单不变）
- **THEN** system prompt 注入块字节完全不变（新内容全部经 steer 消息送达），历史前缀缓存零失效

#### Scenario: 档位切换一次性变化

- **WHEN** 会话从 planning 族阶段切换为 implementation 族阶段并绑定 change X
- **THEN** 稳定层整体变化一次（索引 → 索引 + 新阶段路由清单），此后 X 生命周期内恒定

#### Scenario: 动态层事件驱动增量发送

- **WHEN** 阶段首推后第 3 个 turn 无关键词命中，第 4~10 个 turn 无阶段变化且已发送内容无变化
- **THEN** 第 3~10 个 turn 零发送（阶段首推已发生一次，此后同阶段零冗余）

#### Scenario: turn 中途切档后同 turn 已投递内容不被延迟重建重投

- **WHEN** 会话在某 turn 内切换到新阶段（`stage.md` marker 变更），同 turn 随后触发该阶段首推（红线层经 steer 消息送达，指纹以新阶段 regime 记录）；下一 turn `before_agent_start` 延迟重建稳定层快照（快照 key 从旧阶段族变化为新阶段族）
- **THEN** 稳定层按新阶段重建（路由清单一次性变化），但动态层对该已投递内容零重发（指纹 regime 与新快照 key 一致，不清空不重投）；`constraint.inject` 记账中该内容在同会话代内不出现第二条同字节记录

#### Scenario: 绑定切换后首轮仍全量重投

- **WHEN** 阶段激活且已投递若干动态条目（指纹 regime 为 `<stageFamily>|<changeX>`），turn 中途 agent 写 change Y 目录触发兜底绑定（edit-dir），下一 turn `before_agent_start` 快照 key 变为 `<stageFamily>|<changeY>`
- **THEN** 指纹 regime 与新快照 key 不一致 → 指纹清空、动态层全量集合按新 change 语境重投（既有设计行为保持：新 change 的命中文档与旧 change 无关）

#### Scenario: fork 继承的指纹不被陈旧快照 key 重投

- **WHEN** 父会话在 turn 中途切换阶段后已投递若干条目（指纹 regime 为新阶段族 key，但快照 key 尚为切换前的旧值），子会话 fork 继承父会话状态（含 channel 与指纹 regime），子会话首个 turn 快照重建（快照 key 与继承的旧快照 key 不致）
- **THEN** 指纹 regime 与新快照 key 一致 → 不清空、父会话已投递条目不重发（fork 语义：父会话已送达的动态层条目不重复）

#### Scenario: findings 更新触发重发

- **WHEN** implementation 族阶段激活且 explore-findings.md 已发送，agent 调 pin_finding 追加新条目
- **THEN** 下一注入时机发送一条包含更新后 findings 的 steer 消息（指纹变化），而非每 turn 重发

#### Scenario: compact 后快照重发

- **WHEN** 会话发生 compaction（steer 消息被摘要移除），档位仍激活
- **THEN** compact 后下一次注入时机合并重发一条约束快照（动态层当前有效集合；稳定层常驻 system prompt 不受影响），红线约束不因压缩丢失

#### Scenario: 关键词域限定

- **WHEN** implementation 档绑定 change X（声明域：scheduler, ai-summary），用户输入含 "discovery"（X 的声明域之外的域关键词）
- **THEN** discovery.md MUST NOT 被注入（关键词命中仅限声明域 ∪ 栈相关 ∪ 索引文档）

#### Scenario: 声明域内关键词正常命中

- **WHEN** implementation 档绑定 change X（声明域含 ai-summary），用户输入含 "airouter"
- **THEN** ai-summary.md 进入本阶段路由清单并标注「本次会话提及」（域限定仍生效），零正文注入（关键词通道已退役，只标注不送正文）

#### Scenario: 稳定层差异走 steer 通知

- **WHEN** implementation 档激活后 proposal.md 的 constraint-domains 声明被编辑（新增一域）
- **THEN** 稳定层保持激活时刻快照不变，新增域的红线层经 steer 消息通知（含取回指引）

#### Scenario: 未激活档仅索引

- **WHEN** 会话未识别任何档位（普通问答/research 语境）且未发生编辑路径命中
- **THEN** 仅稳定层注入索引文档，零动态层发送

#### Scenario: 未激活档关键词通道保持关闭

- **WHEN** 未激活档会话的用户输入含「日报」「定时任务」等域关键词（未发生编辑路径命中）
- **THEN** 不注入任何 flow 域约束节（关键词匹配仍以档位为开关）

#### Scenario: 实现档注入生效

- **WHEN** implementation 档激活且 proposal.md 声明 `constraint-domains: daily-report`
- **THEN** 稳定层仅含索引与阶段路由清单；daily-report.md「业务约束与不变量」节红线层进入动态层（首行红线句逐行 + 细节层取回指引），模型无法绕过

#### Scenario: JIT 路径细化

- **WHEN** implementation 档激活且 agent edit `backend-go/internal/topicgraph/service/daily_report_orchestrator.go`
- **THEN** 命中 daily-report.md 头部 `doc-impact-applies` 标签路径前缀，该域的路径与节名列进本阶段路由清单（零正文，引导自主 read）

#### Scenario: 节残缺时回退全文

- **WHEN** 某 flow 文档「业务约束与不变量」节处于编辑中间态仅 133B（低于 minSectionBytes），全文完整
- **THEN** 注入回退为取数指引行（零正文，含 read 路径与 digest 命令），记账 bytes 为指引行字节数（残缺节不注入、全文也不自动注入）

#### Scenario: 红线层为空回退全节

- **WHEN** 某声明域约束节尚无规整列表项加粗红线句（红线层提取 0 条），全文完整
- **THEN** 该域声明注入回退为取数指引行（零正文），constraint.inject 记账 payload 层级标记为 `pointer`、bytes 为指引行字节数

#### Scenario: 红线层低于最小字节回退全节

- **WHEN** 某声明域红线层拼接后 380B（低于 minSectionBytes 缺省 512）
- **THEN** 该域声明注入回退为取数指引行（残缺红线层不注入、正文零推送），记账 bytes 如实为指引行字节数

#### Scenario: flow 文档节级注入

- **WHEN** 阶段激活且声明域命中某 flow 域（红线层首推），或最近输入 / 编辑路径命中某 flow 域
- **THEN** 声明域注入为该域红线层（逐行 + 指引尾行），关键词 / 编辑路径命中只把该域列进路由清单（零正文），两种形态均附全文路径指引

#### Scenario: 声明注入层级记账

- **WHEN** 某 change 声明两域，一域红线层 1.8K、另一域红线层回退取数指引（约 0.2K）
- **THEN** 产生两条 reason=declaration 的 constraint.inject，payload 分别附 `layer:redline`（bytes≈1843）与 `layer:pointer`（bytes≤4000）

#### Scenario: 命中只增不减（缓存稳定）

- **WHEN** 档位激活且用户输入「日报」命中 daily-report 域（动态层送达），后续输入使该词滚出最近输入窗
- **THEN** 该文档仍在动态层有效集合中（集合只增不减，不因词滚出而移除），且因指纹未变而不重发（稳态零消息）

#### Scenario: change 文本不触发关键词命中

- **WHEN** implementation 档激活且 change 的 proposal/design/tasks 全文含 `stage`、`topic`、`digest` 等域关键词，但 proposal 未声明对应域、最近输入亦未提及
- **THEN** 不注入 semantic-board / topic-graph / daily-report 任一域约束节

#### Scenario: ASCII 关键词词边界整词匹配

- **WHEN** 最近输入含英文单词 "stage"（不含独立词 "tag"）
- **THEN** 不命中 semantic-board 域关键词

#### Scenario: 无声明不注入并提示

- **WHEN** implementation 档激活且绑定 change 的 proposal.md 无 `constraint-domains` 标记
- **THEN** 不注入任何 flow 约束节，状态栏 widget 提示「无域声明」，不阻断会话

#### Scenario: 未知域名宽容忽略

- **WHEN** proposal.md 声明 `constraint-domains: daily-report, not-a-domain`
- **THEN** 注入 daily-report 域红线层，忽略 `not-a-domain` 并在状态提示

#### Scenario: 超预算分层降级

- **WHEN** budgetBytes=16384 且当前命中内容合计 43K（超预算）
- **THEN** 依分层顺序降级（关键词命中节先于 JIT 命中节、change 级文件先 digest 收紧、域声明节后降）直到预算内，baseDocs 与 header 不降级

#### Scenario: 降级永不真丢

- **WHEN** 预算极小（如 budgetBytes=2048）且命中 3 个 flow 节
- **THEN** 每个命中文档至少保留一行「标题 + read 路径」占位，无任何文档从注入内容中完全消失

#### Scenario: 模型可见省略通知

- **WHEN** 本回合发生降级
- **THEN** 注入块头部或消息头部列出全部已降级路径，模型可据此 read 对应文档补取全文

#### Scenario: 降级确定性（缓存友好）

- **WHEN** 命中集合与文档内容、预算均未变，连续两个回合重建注入内容
- **THEN** 两次降级结果与送达字节完全一致

#### Scenario: 降级记账

- **WHEN** daily-report 约束节（红线层）本回合被降级为占位行
- **THEN** 产生一条 constraint.inject，payload 附降级标记与降级后字节数（区别于未降级回合）

#### Scenario: steer 消息 UI 受控

- **WHEN** 动态层发送一条含 8KB 约束节的 steer 消息
- **THEN** TUI 展示为精简/折叠形态（类型 + 标题 + 摘要），不整块刷屏

#### Scenario: 域目录与红线节名由配置决定
- **WHEN** `.pi/constraint-injection.json` 设置 `domainDir` 为 `docs/rules`、`redlineSection` 为 `红线`，且 `docs/rules/` 下存在 `billing.md`（含「红线」节）
- **THEN** `billing` 成为合法业务域（只存在于 `docs/rules/`），而仅存在于 `docs/reference/flow/` 的域名不再合法；声明域注入提取的是 `docs/rules/billing.md`「红线」节；两个键缺省时行为与本 spec 其余场景一致

#### Scenario: 标准文档扫描使用配置的根

- **WHEN** `harness.docs.standardDir` 改为 `handbook/standards`，其下标准文档的 `doc-impact-applies` 匹配当前编辑路径
- **THEN** 该文档进入本阶段路由清单，零正文推送；不把旧标准目录用作该扫描根

#### Scenario: 注入头引用项目声明的宪法文件

- **WHEN** `harness.docs.constitutionFile` 配置为 `handbook/CONSTITUTION.md`
- **THEN** 稳定层和动态层注入块的优先级说明均引用该路径，不显示写死的 `AGENTS.md`

## ADDED Requirements

### Requirement: 探索 pin 标注目标与任务边界

`pin_finding` SHALL 接受可选 `goal`，合法值为 `G1` 至 `G9` 或 `none`；省略按 `none`，其他值不写入。在原有落点不变的前提下，每条新 pin 的标题行下 SHALL 紧跟 `<!-- goal: G1 -->` 等有效注释，或 `<!-- goal: none -->`。既有研究锚点不变。注入探索发现时，`none`（含历史无标记项）SHALL 显示「未标目标 · 不进 tasks」，不能把这类发现本身当作纳入任务的依据；有编号的发现只提供追溯关系，不自动生成任务。研究落点和探索发现的注入阶段保持不变。

#### Scenario: 回头能看出哪条发现服务哪个目标

- **WHEN** agent 调用 `pin_finding` 指定 `goal: G2`，又写一条未提供 `goal` 的探索发现
- **THEN** 原落点的两个标题行下分别写入 `<!-- goal: G2 -->`、`<!-- goal: none -->`；在发现实际注入时后者显示「未标目标 · 不进 tasks」

#### Scenario: 旧 pin 不改盘也不默认进任务

- **WHEN** 某条旧 pin 没有目标标记，当前进入允许注入发现的阶段
- **THEN** 注入展示「未标目标 · 不进 tasks」，不回写旧文件，不影响已存在的研究锚点
