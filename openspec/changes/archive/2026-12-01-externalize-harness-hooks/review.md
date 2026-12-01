# externalize-harness-hooks（3b）审查报告

- 审查对象：`511c20a1..e809965f` 的 3b 变更（design D1–D10、7 份 delta spec、实现与脚本）
- 审查方式：只读代码/制品审查 + 在 `/tmp` 的干净 worktree 实测；未修改代码、配置或制品，未写真实账本
- 注意：主工作树存在多项与本 change 无关的未提交/未跟踪改动，本报告以干净 worktree `e809965f` 为判断基准

## Findings 表

| 编号 | 严重度 | file:line | 问题 | 建议修法 |
|---|---|---|---|---|
| R-1 | High | `.pi/project.json:1`；`.pi/extensions/lib/project-profile.ts:244-281` | Syntopica 的项目事实没有真正写进配置：`.pi/project.json` 与 3b 前完全一致，`harness` / `devProcess` 均缺省，实际仍从包内默认值消费 Go/Nuxt 正则、pidfile、文档根和命令模板。与 D1「加两节」及 3c「包不能带消费方事实」目标不符。 | 在 `.pi/project.json` 显式声明 `harness.docs`、`devProcess`（以及需要覆盖的命令模板）；`harness.scripts` 可继续省略以保持 repo 来源。3c 再把包内默认值换成中性缺省。 |
| R-2 | High | `openspec/changes/externalize-harness-hooks/design.md:15-18`；`scripts/harness/lib/config.sh:4-17`；`.pi/extensions/spec-gate.ts:297` | D2 明确否决 shell 脚本自己读 `project.json`，要求有效配置经 argv 传入；实现却新增 `cfg_value` 让脚本直接读原始 JSON，且 `spec-gate` 调 `constraint-read-trace.sh` 时不传 `--flow-dir`。形成「扩展已验证配置」与「脚本原始配置」两条管线。 | 由扩展把有效 `domainDir` / `standardDir` / stack / ignorePaths 经 argv 下发；若保留脚本直调兼容，必须明确标注为兼容层，并与扩展共用同一校验/回落实现。 |
| R-3 | Medium | `scripts/harness/archive-readiness.sh:94-128` | `archive-readiness.sh` 复制了一份脚本路径解析、校验和包根逃逸逻辑，没有复用 `normalizeGateDir`/`hook-scripts` 的有效配置语义。实测非法 `harness.scripts.from:"bogus"` 时扩展回落到 `repo`，但聚合脚本把 8 个硬检查全判「脚本路径非法」。 | 让聚合脚本消费共享解析器或由调用方传 `--script` 已解析路径；直接运行时至少复用同一套校验与逐项回落，并补非法配置回归。 |
| R-4 | Medium | `scripts/harness/archive-readiness.sh:181,187,225`；`.pi/extensions/spec-gate.ts:258-261` | `archive-readiness.sh` 未把 `openspec/config.yaml` 推导出的 schema 传给三个 UI 脚本；自定义 schema 下它会使用脚本直调缺省 `syntopica-ui`，与 `spec-gate` 不同口径。实测 `schema: custom-ui` 时捕获到 `check-tasks-tail.sh` 只收到 change 路径，没有 `--schema custom-ui`。 | 用与 `resolveWorkflowSchema` 相同的解析规则推导 schema，并给 `check-tasks-tail.sh` / `ui-verification-trace.sh` / `ui-prototype-check.sh` 传 `--schema`；补 custom-schema 聚合 smoke。 |
| R-5 | Medium | `AGENTS.md:132`；`docs/reference/开发执行规范.md:242,246` | `511c20a1..HEAD` 实际有 9 个提交，brief 列的 8 个之间夹着无关提交 `fb73aad0`（跨 provider 思考档派发纪律），修改两份流程文档。它不是 3b 的八波之一。 | 将 `fb73aad0` 从 3b 序列中拆出/rebase，或明确把 3b 审查基线改为 `fb73aad0`；归档前不要把它算进 3b。 |
| R-6 | Medium | `.pi/extensions/dev-process-guard.ts:302` | 缺省 dev-process 提醒正文不是逐字节等价：旧版前缀为「cmdline 命中 dev/agent-browser 特征 … 非 start-dev.sh pidfile 接管」，新版改为「cmdline 命中项目 dev 进程规则 … PGID 不在 pidfile 白名单」。命令模板本身等价，但用户可见正文变了。 | 恢复旧缺省正文，或把整段提醒模板化并让缺省模板逐字节复刻旧文案；补正文字节断言。 |
| R-7 | Low | `.pi/extensions/spec-gate.ts:95,557-559`；`.pi/extensions/lib/project-profile.ts:332,356` | 「同一问题只提示一次」只靠进程内 Set/Map；`/reload` 或扩展重启后清空，会再次提示。selector 的去重键还是 `sessionId:reasonCode`，target 不参与，同会话多个 selector 失败只会提示一个。 | 用账本做跨 reload 去重，或把 spec 明确限定为「同一扩展模块实例内」；若要求每命令一次，去重键应加入 target/label。 |
| R-8 | Low | `openspec/changes/externalize-harness-hooks/specs/constraint-injection/spec.md:95` | delta spec 自身矛盾：Requirement 规定稳定层不得内联业务正文，但「实现档注入生效」场景又写「稳定层含 … 红线层」；实现实际走动态层。 | 把该场景改为「动态层含红线层」，避免验收方按错误层验收。 |

## 九项重点结论

### 1. 缺省逐字节等价

- `harness.scripts`、`harness.docs`、7 个命令模板、`devProcess.patterns` 8 条正则源字符串、pidfile 和 startCommand：**逐字段等价**。实测 `DEFAULT_FIELDS_EXACT=yes`、`DEFAULT_COMMAND_RENDER_EXACT=yes`。
- 证据：`.pi/extensions/lib/project-profile.ts:244-281`；旧值来自 `511c20a1:.pi/extensions/lib/dev-process-scan.ts:79-87` 与旧文案调用点。
- 但用户可见的 dev-process 提醒前缀不等价，见 R-6。
- 且这些项目事实没有落进 `.pi/project.json`，见 R-1。

### 2. 两条失败语义

- `spec-gate`：解析/预检失败返回 `CODE_UNRESOLVED=-2`，硬检查走 `!ok` 阻断；⑦'⑧⑨ 的 `-1/126/127` 才 fail-open，没有把 `-2` 吞掉。证据：`.pi/extensions/spec-gate.ts:494-539`、`:247-350`。
- selector：`buildSelectorSpawn` 抛错后被捕获为 `targets=null`，走 `selector-failed`、不执行 target、不写 selector 的 `gate.check`。证据：`.pi/extensions/lib/gate-commands.ts:377-390`、`.pi/extensions/quality-gate.ts:401-421`。
- 同进程内去重有效；跨 reload 会重复，见 R-7。

### 3. 包根逃逸与路径校验

- TS 解析器复用了 `normalizeGateDir`，override 的 `script` 以 `rootDir:null` 解析，不会双拼 `root`；package 来源同时校验 lexical path 与 `realpath`，symlink 逃逸有测试。证据：`.pi/extensions/lib/hook-scripts.ts:130-208`、`.pi/extensions/tests/hook-scripts.smoke.ts:104-121`。
- 但 shell 聚合脚本复制了另一套解析器，见 R-3。

### 4. `stack` nullable 跨模块后果

- 已检查 `grep -rn "backendRoot" .pi/extensions` 的全部非测试消费点；未发现遗漏或新增非空断言。
- `test-scope-guard` 无后端根时保持 `scoped`，不判 full：`.pi/extensions/test-scope-guard.ts:341-365`。
- `constraint-injection` 不派生伪 `/`：`.pi/extensions/constraint-injection.ts:515-531`。
- `gate-commands` / `quality-gate` 在 `root===null` 时跳过 trigger、命令、探测和锁：`.pi/extensions/quality-gate.ts:296-300,391`。
- `failure-classify` 在 backend 为 null 时直接返回，不报 `go-mod-missing`：`.pi/extensions/lib/failure-classify.ts:317-321`。
- `expandSideForms` 两侧 null 分支跳过：`.pi/extensions/quality-gate.ts:652-666`。
- `edit-map` 只依赖 gitignore + ignorePaths，不依赖侧根：`.pi/extensions/lib/edit-map.ts:155-160`。

### 5. 文档布局等价

- `constraint-digest.sh --brief --domains reading` 在 `511c20a1` 与 `e809965f` 干净 worktree 输出**逐字节相同**：均 1496 bytes，SHA-256 `112eab7f…0fe0a9`。
- `sections` 与旧 `ROUTING_DOC_CATALOG` 14 条路径→节名**精确一致**，无漏项/多项。证据：旧 `.pi/extensions/lib/stage.ts:197-300`；新 `.pi/constraint-injection.json:155-170`。

### 6. 脚本侧等价

- 同一临时仓、同一改动集下，新旧 `change-scope.sh --json` 逐字节相同：均 891 bytes，SHA-256 `86016e55…fa33`。
- `cfg_value` 缺文件、坏 JSON、缺字段、null 字段均回退第三参数；合法字段正常取值。证据：`scripts/harness/lib/config.sh:4-17`。
- 相关 smoke：`change-scope.smoke.sh` 7/7，含旧布局 JSON/人读字节等价。

### 7. 漂移收口同源

- `check-standards.sh:128` 与 `doc-impact.sh:33` 都调用 `cfg_flow_packages "$DOMAIN_DIR" backend-go`；同仓实测域集合为 `admin dataenrichment discovery reader tagmanagement topicgraph`，`check-standards.smoke.sh` 也有「同仓同域集合」断言（22/22）。
- `doc-impact.sh` 黑名单确实读取 `ignorePaths`，并叠加 gitignore；`doc-impact.smoke.sh` 25/25，覆盖「配置前缀 + gitignore」与 argv 覆盖。
- pidfile 的真实来源已是 `devProcess.pidfiles`；`start-dev.sh` 保留独立运行时的缺省兜底，但配置路径与守卫同源，`start-dev.smoke.sh` 全部通过。

### 8. spec 与实现一致性

- `openspec validate externalize-harness-hooks`：**valid**；7 份 delta、20 个 Requirement、135 个 Scenario；仅 13 条「Requirement 文本过长」warning。
- 无 REMOVED Requirement；proposal 明确 Removed Capabilities 为无。`stack` 缺省变化已在 D7 写明，当前仓也显式配置 stack，无需额外 Migration。
- 不一致点：D2 argv 协议（R-2）、聚合脚本有效配置/schema 同源（R-3/R-4）、稳定层场景矛盾（R-8）。

### 9. 提交边界

- `git diff --name-only 511c20a1..HEAD -- .pi/settings.json .pi/agents .pi/model-chains.json front`：**空**，这些路径没有进入提交范围。
- `openspec/changes` 范围内提交只新增/修改 `externalize-harness-hooks`。
- 但范围里夹了无关提交 `fb73aad0`，见 R-5。
- 主工作树当前 dirty 的 `.pi/agents/*`、`.pi/settings.json`、`.pi/model-chains.json`、`front/**` 等均未纳入本报告判断。

## 附加实测

- `bash .pi/extensions/tests/run-smoke.sh`（干净 `e809965f`）：exit 0，**1571 个 ✅ / 14 个 SMOKE OK**。
- `ui-verification-trace.smoke.sh`：基线与新版均 **58/85**；归一化临时目录后失败行完全一致。
- `test-patrol.smoke.sh`：基线与新版均 **250 通过 / 2 失败**；失败行完全一致：
  - `TC-B12 前端 6 片覆盖全部测试文件（281/285）`
  - `TC-B12 cmd/ 子目录非空（期望 5，实际 15）`
- 因此这两组红项与 3b 无关。
- 3c 前置：当前 `.pi/project.json` 未写 `harness`，唯一 selector 也未写 `from`；协议不会误走 package，全部保持 repo 来源。

## 结论

**需修后归档。**

主要阻断是 R-1（项目事实仍未真正外置）与 R-2（核心 argv 协议被绕过）；R-3/R-4 会让归档自查与真实门禁在不同配置下给出不同结论。

**只修三条的话：R-1、R-2、R-3。** R-4 应在修 R-3 的 `archive-readiness` 同源化时一并处理；R-5 必须在归档前整理提交边界，R-6 按最高优先的字节等价要求恢复。

## 处置（2026-12-01）

| 编号 | 严重度 | 处置 | 落点 / 说明 |
| --- | --- | --- | --- |
| R-1 | High | 已修（design D11） | Syntopica 把 `harness`/`devProcess` **显式写进** `.pi/project.json`（三个文档根、8 条正则、pidfile、startCommand）；包内默认值改中性：`docs.*` → null、`patterns` → `[]`、`pidfiles`/`startCommand` → null（`scripts`/`commands` 保留，属仓库约定）。等价性改由「配置 = 旧字面量」保证 |
| R-2 | High | 已修（design D12） | 统一两条通道：单次参数（schema/tier/change）走 argv；静态项目事实（stack 根/domainDir/ignorePaths/pidfiles）走 `lib/config.sh` 直读（脚本要能人工直跑）。`archive-readiness.sh` 移除重复的 JSON 解析与路径校验 |
| R-3 | Medium | 已修 | `archive-readiness.sh` 只对传入 `--script` 路径做存在/可读检查，不再复制规范化与包根逃逸判断；缺失逐项列红并继续汇总 |
| R-4 | Medium | 已修 | 新增 `--schema`（缺省 `syntopica-ui`），从 `openspec/config.yaml` 推导后透传三个 UI 脚本 |
| R-5 | Medium | 不修（判定：非本 change） | `fb73aad0` 是**另一个 pi 会话并行提交**的「跨 provider 派发钉思考档」文档改动（`AGENTS.md` / `开发执行规范.md`），不属于 3b 的八波；无法也不应移除他人提交。3b 自己的提交是 8 个（`1d939073` / `6c9384d1` / `60fad1e2` / `f6ae1192` / `5408ceb2` / `4a7c89ee` / `e55f1058` / `bb677b57` / `e809965f` 中的 8 个带 change 名者） |
| R-6 | Medium | 已修 | 缺省 dev-process 提醒正文恢复旧措辞并加逐字节断言；`startCommand=null` 时用不含具体命令的通用说明 |
| R-7 | Low | 不修（判定：沿用既有口径） | 「会话内一次」是 3a 已接受的口径（进程内 Set/Map），跨 `/reload` 会重复一次——按同一标准接受；若将来要求跨 reload 去重，需读账本判重，属独立改进项 |
| R-8 | Low | 已修 | delta 场景改为「稳定层仅含索引/路由，红线层进入动态层」，与 Requirement 一致 |

验证：扩展全量 **1579 ✅ / 14 SMOKE OK**（修复前 1571，+8 条）；脚本 smoke 18 ok / 2 既有红（已登记欠账）；`constraint-digest --brief --domains reading` 与 `change-scope.sh --json` 改前改后逐字节相同；`logPolicyDecision(` 仍 8；真实账本 9 / 0 不变；`openspec validate` valid。

## Findings 明细（门禁格式）

### R-1 2026-12-01【High】项目事实没有真正写进配置，仍从包内默认值消费
- **状态**：已修复
- **位置**：`.pi/project.json`、`lib/project-profile.ts:257/:267/:1016/:1033`
- **问题**：`.pi/project.json` 与 3b 前完全一致，`harness` / `devProcess` 均缺省，项目事实（Go/Nuxt 正则、pidfile、三个文档根）仍从包内默认值消费——搬包后非 Syntopica 项目会静默继承。
- **修法（design D11）**：Syntopica 显式写入两节；包内默认值改中性（`docs.*` → null、`patterns` → `[]`、`pidfiles`/`startCommand` → null，`scripts`/`commands` 保留为仓库约定）。等价性改由「配置 = 旧字面量」保证。

### R-2 2026-12-01【High】实现绕开 D2 的 argv 协议，脚本直接读原始配置
- **状态**：已修复
- **位置**：`design.md` D2、`scripts/harness/lib/config.sh:4-17`、`spec-gate.ts:297`
- **问题**：D2 写「配置只能经 argv 传入」，实现却新增 `cfg_value` 让脚本直读 `project.json`，设计与实现分歧。
- **修法（design D12）**：明确两条通道——单次参数（schema/tier/change）走 argv；静态项目事实（stack 根/domainDir/ignorePaths/pidfiles）走 `lib/config.sh` 直读（脚本必须能人工直跑）。同一事实只允许一处读法。

### R-3 2026-12-01【Medium】archive-readiness 复制了一份路径解析与包根逃逸逻辑
- **状态**：已修复
- **位置**：`scripts/harness/archive-readiness.sh:88-128`
- **问题**：与 `hook-scripts` 语义不一致；非法 `from` 时扩展回落 `repo` 而脚本判死，八项全红。
- **修法**：移除重复的 JSON 解析、规范化与包根判断，只对传入 `--script` 路径做存在/可读检查；缺失逐项列红并继续汇总。

### R-4 2026-12-01【Medium】archive-readiness 未把推导的 schema 传给三个 UI 脚本
- **状态**：已修复
- **位置**：`scripts/harness/archive-readiness.sh:181/:187/:225`、`spec-gate.ts:258-261`
- **问题**：自定义 schema 下聚合层用脚本直调缺省 `syntopica-ui`，与 `spec-gate` 判定不一致。
- **修法**：新增 `--schema`（缺省 `syntopica-ui`），从 `openspec/config.yaml` 推导后透传。

### R-5 2026-12-01【Medium】提交区间夹了无关提交 fb73aad0
- **状态**：已驳回
- **位置**：`AGENTS.md:132`、`docs/reference/开发执行规范.md:242,246`
- **问题**：`511c20a1..HEAD` 有 9 个提交，其中 `fb73aad0` 不是 3b 的八波之一。
- **驳回理由**：`fb73aad0` 是**另一个 pi 会话并行提交**的「跨 provider 派发钉思考档」文档改动，不属于本 change；无法也不应移除他人提交。本 change 自身的提交为 8 个（带 change 名者）。

### R-6 2026-12-01【Medium】缺省 dev-process 提醒正文非逐字节等价
- **状态**：已修复
- **位置**：`dev-process-guard.ts:302/:313`
- **问题**：旧前缀「cmdline 命中 dev/agent-browser 特征 … 非 start-dev.sh pidfile 接管」被改写。
- **修法**：缺省文案恢复旧措辞并加逐字节断言；`startCommand=null` 时用不含具体命令的通用说明。

### R-7 2026-12-01【Low】「只提示一次」仅靠进程内 Set/Map，跨 reload 会重复
- **状态**：已驳回
- **位置**：`spec-gate.ts:95/:557-559`、`project-profile.ts:332/:356`
- **问题**：`/reload` 或扩展重启后去重集合清空；selector 去重键不含 target。
- **驳回理由**：「会话内一次」是 3a 已接受的口径（进程内集合），同一标准适用于本 change；跨 reload 去重需读账本判重，属独立改进项。

### R-8 2026-12-01【Low】delta spec 自相矛盾（稳定层是否含红线层）
- **状态**：已修复
- **位置**：`specs/constraint-injection/spec.md:95`
- **问题**：Requirement 规定稳定层不得内联业务正文，但「实现档注入生效」场景写稳定层含红线层；实现实际走动态层。
- **修法**：场景改为「稳定层仅含索引/路由，红线层进入动态层」。

### R-9 2026-12-01【High】归档门禁在嵌套 tool_call 上下文里被外层失效 signal 打死
- **状态**：已修复
- **位置**：`.pi/extensions/spec-gate.ts`（`runScript` 与措辞扫描的 `cat`）
- **问题**：`openspec archive` 被阻断，8 项检查统一 `exit 143（无输出）`。根因是 pi-web 父子会话嵌套 `tool_call` 时，**父会话扩展实例的 `ctx.signal` 已失效**；`spec-gate` 把它透传给只读检查脚本，`pi.exec` 立即对子进程 SIGTERM（`128+15`）。
- **修法**：只读检查不再继承外层 signal（保留 `timeout`、显式 `cwd`、解析与 fail-CLOSED 语义不变）；措辞扫描的 `cat` 同口径；新增回归「外层 signal 已 aborted 时九项检查仍全绿」与「所有 exec argv 均为字符串」。
- **为什么 3b 之前没暴露**：此前归档都在普通主会话执行，signal 未失效。
