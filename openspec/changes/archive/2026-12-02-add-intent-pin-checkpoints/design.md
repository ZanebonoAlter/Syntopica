# design — add-intent-pin-checkpoints

## Context

今天会随 change 走的是 agent 写的计划，用户开工时的话仍留在聊天里。成因见 `proposal.md` 的 Why、`docs/research/scope-drift/explore-findings.md` 的第四条 pin。现有接法已够用：`harness-telemetry.ts` 能读当前会话 jsonl、配对归档命令及结果；`constraint-injection.ts` 已把稳定内容与差异分开；`spec-gate.ts` 和 `archive-readiness.sh` 已共用归档检查脚本。两张图见 `design-diagram.md`。

## Goals / Non-Goals

- **目标**：原话落盘且不被摘要代替（G1）；沿用现有流程，在原话确有歧义时才问一次（G2）；能从任务追到目标，在完工回报和归档前都看得见哪条没到（G3）。
- **不做**：沿用 `intent.md` 的 N1 边界；不改 OpenSpec schema，不加人工审批、独立存储或新的测试基础设施。

## D1. 原话与目标放在同一份制品，不混在一起

- **结论**：change 根的 `intent.md` 与 `stage.md` 同为非 schema 文件，固定为「原话 / 目标 / 不做 / 来源」四段。原话 `U<n>` 是机器写的逐字记录；目标表（最多三条）和 `N<n>` 用编号指回原话，根因写「无」，接续写「来自 `<change>` 的 `G<n>`」。agent 只整理后三段；无记录时可手工补原句，不能改已有引语。新建 skill 引导在 `proposal.md` 头部与 `ui-impact` 同层写 `<!-- intent: pinned -->`，正文里的同名注释不算。`lib/stage.ts` 只作为非 schema 文件与读盘边界的先例，不把意图变成阶段状态。
- **落点**：Scenario「新 change 不能用漏标记逃过建档检查」。
- **取舍**：不用 proposal 正文代替原话，否则整理方案时容易把原句一起改掉；不加第五个 schema 依赖，保留 OpenSpec 原有制品顺序。

## D2. 新建成功才摘当前会话的原话

- **结论**：`harness-telemetry.ts` 沿用归档的 `toolCallId` 配对手法，匹配 `openspec new change <name>` 的成功结果，再按命令里的 change 名定位已建成的目录，独占创建模板，不覆盖。读 `ctx.sessionManager.getSessionFile()` 指向的当前 jsonl；会话头带 `parentSessionId`（子线程建档）时改读父会话——在同目录按 id 自扫定位父会话文件（与 `session.rollup` 回填 `prev` 同手法），仍找不到才落空。剪裁为「本会话最后一次成功 `change.archive` 之后」且「最近 20 条用户文本消息」；按会话记录先后写出，每条保留前 300 个字符及时间。只拼用户消息的 text 段，不收 assistant、tool、非文本内容或 compaction 摘要。没有可读文本时写空区和原因，检查点①给手贴指引，不现场生成替代原话。
- **落点**：Scenario「新建成功后只摘当前窗口的用户原句」。
- **取舍**：不用 agent 先摘要再抄，也不回扫历次会话；更早的原话可能在窗口外，由 agent 按可核对原句手贴，不把这个边界做成人工确认。归档边界认成功回执，不用消息里的命令字样或目录修改时间猜。

## D3. 只把目标和不做带进每个阶段

- **结论**：`constraint-injection.ts` 给当前绑定的 change 加稳定条目「🎯 用户意图（intent.md）」。正文只渲染目标表和不做，共最多六行：表头和分隔线占两行、每目标一行，不做可并在一行而不丢边界。复用现有稳定快照和指纹；同一快照内的编辑由既有差异消息送达，并以更新内容为准，不额外重建提示词。压缩不重发稳定块；既有动态补偿可带仍有效的差异。沿用已有子会话投递通道，不重复发；`explore-findings` 的门槛不改。首次实际送达时按会话与 change 路径去重记 `intent.read`，只记 `path`、`goalCount`、`nonGoalCount`，不记正文，保留 30 天。
- **落点**：Scenario「规划到归档都看得到用户意图」。
- **取舍**：不把聊天原话整段塞进提示词，也不等到 implement 才补目标；前者放大上下文，后者会让规划继续靠 agent 自己的叙述。

## D4. 探索发现可以标目标，但不会自动变成任务

- **结论**：`pin_finding` 的可选 `goal` 只接受 `G1` 至 `G9` 或 `none`，省略按 `none`；标题紧下一行写 `<!-- goal: … -->`。没有标记的旧 pin 与 `none` 一样，在原有全文或 digest 展示中都加「未标目标 · 不进 tasks」，不回写历史文件；研究锚点、落点选择和 `pin.read` 标题去重均保持原状。
- **落点**：Scenario「回头能看出哪条发现服务哪个目标」。
- **取舍**：不强制所有调研都挂目标，避免 agent 为落盘硬凑编号；也不因发现挂了编号就让它自动进入施工清单。

## D5. 四处用同一套检查，只查可核对的形状

- **结论**：pi-harness 新增 `scripts/harness/intent-check.sh`，作为薄入口执行 `extensions/lib/intent.ts` 同一套解析与规则；扩展直接复用此 grammar，不另写一组正则。① `propose` 查头部标记、原话锚点、非空目标与用户侧复核；② `apply` 查所有 `## ` 任务节标题，尾三节也须有 `→ G<n>`；③ `chain` 在填完来源后查上游，apply 入口按 `propose → chain → apply` 复查；④ `archive` 在 `spec-gate.ts` 与 `archive-readiness.sh` 中同跑，归档时另复跑①。归档中按既有脚本解析规则调用，不把包根当消费仓库根。手动自查只读；流程正式调用的结果由扩展记账：归档直接消费脚本结果，建档与 apply 的已配对检查回执用同一份原因码。每会话按 `(change, reasonCode)` 去重 `intent-gate` 的 block/warn；重查仍挡，写账失败不改裁决。退出 2 要报无法判定，不当作空缺、legacy 或通过。
- **落点**：Scenario「一次列完漏编号的任务节」。
- **取舍**：不靠 skill 文案各自判定，也不用语义评分假装知道功能有没有完成。对账只查是否如实写到每条目标；「没到」有理由可以过格式检查，不代表达到目标。暂不为此新增人工确认。

归档对账可用 `review.md` 的 `## 目标对账` 或 tasks「验证」节里的 `### 目标对账`；任一处须自成一份对账，不拼两份凑齐。每条用 `- G1：到了` 或 `- G1：没到`；写没到时紧接一条非空 `  - 理由：…`。任务标题与对账标题只在 Markdown 实际标题上识别，代码示例里的字样不算。接续来源按 change 名在活跃目录或归档目录解析；归档允许现有 `<日期>-<change>` 目录名，无法唯一定位、试图走出目录或确认没有该目标时不给过。

## D6. 只按建档日期划新旧，漏写标记不算旧

- **结论**：Syntopica 在本 change apply 时把自己的 `.openspec.yaml` 的 `created`（`2026-12-01`）写入 `.pi/project.json` 的 `intentGate.cutoverDate`。建档日期**不晚于**该日（含当天）的在①④有缺项时以 `intent-legacy` 提醒通过，②③照旧判；此后按正式规则拦。`created` 缺失时依次回退到 change 目录首个 git 提交日期、目录内最早文件时间，三层都取不到才算无法判定。`intent-check.sh --strict` 忽略 legacy 降级，供本 change 活体验收与想从严的场合使用。其他消费仓库未配置切换日期前不启用归档接线，不隐式填一个日期；启用后日期缺失、无效或脚本不可用不能伪装成 legacy，无法判定需要修复。自查列红并继续汇总，正式流程不以此放行。
- **落点**：Scenario「旧 change 缺项只在两处降级」。
- **取舍**：不以 proposal 有无标记推定 legacy，否则新 change 漏标记恰好会放过；切换日当天也算旧——同日建档的在途 change（如 embedded-postgres-runtime，34/38 任务）不该在归档门口被新规矩卡住补材料，本 change 自己的严格验收改由 `--strict` 保证，不靠日期边界。

## D7. 用户先看到结果，不先看命令

- **结论**：`doc-authoring.md`「汇报叙事」明确第一屏三行：目标、到了／没到、多做了什么；没多做就写「无」，命令、日志和技术细节放后面。目标结果应与实际对账一致，不拿通过项数顶替。
- **落点**：无代码落点：`docs/reference/standard/shared/doc-authoring.md`，因为这是给人读的完工汇报规范，不是归档判定。
- **取舍**：不用机械数三行或判文风，否则易得到字样齐全却说不清结果的报告。

## D8. 只有原话确有歧义才问一次

- **结论**：建档有明确原话就直接整理；确实写不出目标时，用 `ask_user_question` 给两个互斥的选择问一次。正常填写、复核、链路和对账都不逐项请用户批准；没有可抄原话则按检查点提示补录真实来源，不用二选一编造原句。
- **落点**：无代码落点：`docs/reference/开发执行规范.md` §0.6 与建档 skill，因为是否存在歧义要靠上下文判断。
- **取舍**：不把目标表变成审批单，也不让机器按关键词决定什么时候追问。

## 核心逻辑（伪代码）

```text
状态：待配对命令[toolCallId]；当前会话 jsonl；会话内已记 (change, reasonCode)
制品：Intent { quotes[U], goals[G -> 目标, 复核, U 列表], nonGoals[N], source }
诊断：{ phase, change, code, 简短缺项与修法 }，不带用户原话

on 成功配对 openspec new change <name>：
    若该 change 目录未建成或 intent.md 已存在：不写
    若当前会话不可读或有 parentSessionId：创建空原话模板，注明原因
    否则：在当前会话最近一次成功归档回执之后选用户非空 text，取最后 20 条
          逐条按时间与顺序编号，截前 300 字；无可用文本则注明原因
          独占创建模板，目标／不做／来源留空
    多行和 Markdown 标记须可还原原句，不让引语行被解析成制品标题或新条目

on 当前 change 的稳定层装配：
    解析有效目标与不做 → 渲染至多六行 → 走现有快照／差异指纹
    首次实际送达该会话的 change 路径 → intent.read（路径、两类条数）
    pin 没有合法目标编号 → 注入时标「未标目标 · 不进 tasks」

intent-check(changeDir, phase)：
    参数错误、目录不可用或判档需要的日期不可解析 → 2，报可修复原因
    propose：查 intent.md、proposal 头部标记、至少一个真实 U、1–3 个目标
             对每个目标查 U 引用和用户复核黑名单（反引号、/、指定命令词）
    apply：一次列全没有 → G<n> 的任务节
    chain：来源写「来自」时解析上游 change；读其 intent.md 并查 G<n>
    archive：任选一份完整对账；逐 G 查状态和紧随的理由行
    无违规 → 0；有违规且建档日期不晚于切换日、phase 是 propose 或 archive、未加 --strict
         → 0 + intent-legacy 提醒；其他违规 → 1 + 原因码和修法

正式调用：
    填好接续来源后跑 chain；apply 入口依次跑 propose、chain、apply
    归档门禁与只读自查跑 propose、archive；自查汇总完所有检查
    仅正式调用消费真实 block/warn；按会话去重后记 policy.decision
    账本写入失败只旁路记账；退出 2 单列检查故障，不伪造 intent 原因码
```

## Migration Plan

先在 pi-harness 完成并验证单个新增 smoke 和既有注入 smoke，再同步 Syntopica 的切换日期、三份规范和三份 skill。启用后用本 change 跑四个 phase，归档对账到 verify 时按实际结果写，不预填「到了」。若发布需回退，先恢复消费者的切换配置和 skill，再回退包接线；已落盘的用户原话不删，不重写既有事实记录。

## Risks / Trade-offs

- **窗口会漏掉很早的要求** → 给出手贴可核对原句的补法；不回扫父会话，不把助手总结当原话。
- **原话可能包含不宜入库的信息** → 限定当前会话、条数和长度；原话不进提示词、诊断或事实库。`intent.md` 是会归档的文件，发布前按现有仓库文档审查口径检查，不增加人工确认点。
- **引导样板与严格规则有一处冲突** → 本 change 的 G1「你怎么复核」含反引号，按已定规则会报 `intent-verify-not-user-side`；同日归入严格档，不能绕过去。制品阶段不改样板，后续活体验收前须由主线程把该格改成用户侧动作（如「打开一份新建的变更，看看原话区是不是你的原句」），不改原话区或目标含义。手工样板个别引语省略时间；机检按原话编号与引文判，不把时间旁注当引用前提，机器摘抄仍带时间。
- **通过检查不说明方向一定对** → review 与用户靠原话和可复核动作辨别；回报明确说没到和多做的事，不把测试全绿当目标全到。
