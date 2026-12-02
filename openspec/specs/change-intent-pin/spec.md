# change-intent-pin Specification

## Purpose

把用户开工时说的话和本次要达到的结果留在 change 目录。换会话后仍能找回原意，开始实现和归档前都能对照目标发现缺口，不增加让用户逐项确认的环节。

## Requirements

### Requirement: 用户意图制品

`openspec/changes/<name>/intent.md` SHALL 是非 schema 制品，包含以下四段：

- `## 原话`：以 `- U<n> 「…」（时间）` 保存逐字摘抄；agent MUST NOT 改写已有原话。
- `## 目标`：表格列为「编号 / 目标 / 你怎么复核 / 原话」，目标编号唯一、为 `G1` 至 `G9`，最多三条；每条引用至少一个已存在的 `U<n>`。复核字段写用户能亲自做的动作。
- `## 不做`：以 `- N<n> …（原话编号）` 记录明确排除的事项，引用已存在的 `U<n>`。
- `## 来源`：根因调查写「无」（可跟说明）；接续别的 change 时写「来自 `<change>` 的 `G<n>`」。

`<!-- intent: pinned -->` SHALL 写在 `proposal.md` 头部机器可读注释区，与 `ui-impact` 同层；写在正文或只写在 `intent.md` 不算。

#### Scenario: 目标和不做可追到原话

- **WHEN** agent 整理一个根因调查 change 的意图
- **THEN** 意图文件有编号的原句、逐条引用原话的目标与不做，来源写「无」，proposal 头部有意图标记

### Requirement: 建档成功后摘抄原话

系统 SHALL 只在配对到 `openspec new change <name>` 的成功工具结果后，为该 change 建立意图模板，不覆盖已存在的 `intent.md`。摘抄当前会话 jsonl 中（会话头带 `parentSessionId` 时改读同目录自扫定位到的父会话文件），上次成功 `change.archive` 之后且属于最近 20 条的用户文本消息；没有上次成功归档时取最近 20 条。原顺序编号，带时间，每条保留前 300 字，不改写原句；其他三段留空待填。父子会话都无可读记录或窗口内无用户文本时 SHALL 留空原话区并注明原因。没有会话记录时允许手工摘抄，作为引导期例外；MUST NOT 把推测或概括当作引语。

#### Scenario: 新建成功后只摘当前窗口的用户原句

- **WHEN** 配对到建档成功回执，上一次成功归档后有 23 条用户文本消息，期间还夹有助手、工具、压缩记录和一次失败归档
- **THEN** 新制品按顺序收录最近 20 条用户文本，长消息截到 300 字，不受那次失败归档影响；目标、不做、来源只有模板

#### Scenario: 成功归档比二十条窗口更近

- **WHEN** 本会话最近有 20 条用户文本，但上次成功归档之后仅有三条
- **THEN** 只摘这三条，不把上个 change 的原话带进来

#### Scenario: 无可用原话留下可补的空模板

- **WHEN** 建档成功，但父子会话记录都不可读，或可读但窗口内没有用户文本
- **THEN** 创建带原因的空原话区，不猜测、不概括；未手贴原句前，建档检查报告 `intent-quote-missing` 并提示补法

#### Scenario: 子线程建档读父会话的原话

- **WHEN** 带 `parentSessionId` 的子线程会话建档成功，同目录能定位到父会话文件，父会话在上次成功归档后有四条用户文本
- **THEN** 收录这四条并标注来自父会话；定位不到父会话文件时才落空并注明原因

#### Scenario: 失败或重放不改动手工原话

- **WHEN** 建档没有配对到成功结果，或成功结果重放时目标目录已存在 `intent.md`
- **THEN** 不创建或覆盖意图制品

### Requirement: 开工前检查原话和目标

apply 入口与归档 SHALL 跑 `propose`。缺意图文件报 `intent-missing`，缺合法 proposal 头部标记报 `intent-marker-missing`，无原话报 `intent-quote-missing`。目标区为空或目标编号、条数不合制品契约报 `intent-goal-missing`；任何目标未引用原话或引用不存在的编号报 `intent-goal-unanchored`。复核字段为空或含反引号、`/`、`pnpm`、`go `、`bash`、`node`、`curl` 报 `intent-verify-not-user-side`。

#### Scenario: 新 change 不能用漏标记逃过建档检查

- **WHEN** `created` 晚于切换日，意图文件已有原话和目标，但 proposal 头没有标记
- **THEN** `propose` 返回 1 和 `intent-marker-missing`；归档复跑不会跳过

#### Scenario: 对照原话和用户侧动作

- **WHEN** 目标引用不存在的 `U7`，另一个目标把 shell 命令或文件路径当成复核动作
- **THEN** `propose` 返回 1，报告 `intent-goal-unanchored` 和 `intent-verify-not-user-side`，分别指出需修正的目标

### Requirement: 任务标目标、接续可追溯、归档有对账

apply 入口 SHALL 跑 `apply`，缺 `tasks.md` 或任何 `## ` 任务节缺 `→ G<n>` 报 `intent-orphan-task`，一次列齐缺编号的节（含尾节）。接续开工前与 apply 入口 SHALL 跑 `chain`：声明了接续，但上游不在 `openspec/changes/` 或其 `archive/` 下，或其 `intent.md` 没有所指目标，报 `intent-chain-unlinked`；来源为「无」不要求上游。归档 SHALL 跑 `archive`：`review.md` 或 tasks 验证节须有一份完整「目标对账」，每条 G 一行「到了」或「没到」；「没到」紧随非空理由行。缺结果或理由报 `intent-unmet`；有理由的「没到」不冒充达成，也不因格式检查而阻断。

#### Scenario: 一次列完漏编号的任务节

- **WHEN** 一个实现节和「验证」尾节未写 `→ G<n>`，其他节都写了
- **THEN** `apply` 返回 1，`intent-orphan-task` 同时列出两个标题

#### Scenario: 接续来源指向已归档目标

- **WHEN** 来源 change 已归档且其意图包含所写的 `G2`，随后将引用改成实际不存在的 `G9`
- **THEN** 前者 `chain` 返回 0；后者返回 1 和 `intent-chain-unlinked`

#### Scenario: 没到要写清原因

- **WHEN** 对账块中一个目标记为「没到」但没有理由行
- **THEN** `archive` 返回 1 和 `intent-unmet`；在该目标后补上非空理由且其余目标均已对账后，返回 0

### Requirement: 共用检查入口与切换日期

`scripts/harness/intent-check.sh <changeDir> --phase propose|apply|chain|archive [--strict]` SHALL 是四道检查的只读判定源：`0` 通过（含注明的 legacy 提醒），`1` 拦截，`2` 无法判定、不得当作通过。违规诊断 SHALL 给出原因码、缺项和补法，不要求用户确认。

启用意图门禁的仓库 SHALL 按 change 建档日期与 `.pi/project.json` 的 `intentGate.cutoverDate` 比较：建档日期**不晚于**切换日的视为 legacy，不以标记有无区分。建档日期取 `.openspec.yaml` 的 `created`，缺失时依次回退首个 git 提交日期、目录内最早文件时间，三层都取不到才算无法判定。legacy 的 `propose` 和 `archive` 有缺项时降为 `intent-legacy` 提醒，不因这两项阻断；`apply`、`chain` 不受影响。`--strict` SHALL 忽略 legacy 降级，供启用本门禁的 change 自身验收使用。

#### Scenario: 旧 change 缺项只在两处降级

- **WHEN** `created` 等于切换日（未加 `--strict`），建档和归档对账均有缺项，且某任务节仍未挂目标编号
- **THEN** `propose`、`archive` 带 `intent-legacy` 提醒返回 0，`apply` 仍返回 1

#### Scenario: 同日建档加 --strict 从严

- **WHEN** `created` 等于切换日，带 `--strict` 跑 `propose`，某目标未引用原话
- **THEN** 返回 1 和 `intent-goal-unanchored`，不输出 `intent-legacy`

#### Scenario: 缺 created 时逐层回退判档

- **WHEN** `.openspec.yaml` 没有 `created`，change 目录有 git 提交记录且首个提交早于切换日
- **THEN** 按 legacy 处理；没有 git 记录时取目录内最早文件时间，仍晚于切换日则按新规则拦

#### Scenario: 无法取得判档日期不是旧 change

- **WHEN** 已启用意图门禁但检查点①或④取不到 `created`、git 首个提交日期和文件时间三层日期
- **THEN** 返回 2 并指出三层都读不到，不输出 `intent-legacy` 或通过

### Requirement: 歧义只问一次，完工先说目标结果

原话足以写明目标时，建档、实施和归档 SHALL 不新增人工确认。仅当原话有歧义、agent 写不出目标时，SHALL 用 `ask_user_question` 给两个选择、只问一次。完工回报第一屏 SHALL 先用大白话写三行：目标、到了或没到、多做了什么（没有则写无），命令与技术细节放后面。提问次数和回报文风均为文档规范，不进入四道机检。

#### Scenario: 明确诉求与歧义诉求

- **WHEN** 用户原话已经能落目标，或原话在两个互斥目标之间有歧义
- **THEN** 前者不问；后者只给一次二选一，不逐目标请用户审核

#### Scenario: 完工回报先答用户关心的事

- **WHEN** agent 汇报完工，有未达项或有额外改动
- **THEN** 第一屏三行先说目标、结果、额外改动，不用测试通过数代替目标结果，也不为这三行新增门禁
