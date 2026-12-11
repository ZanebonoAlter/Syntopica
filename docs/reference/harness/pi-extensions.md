# pi harness 扩展机制（全景 + 注入 + 门禁）

<!--
doc-impact-applies: .pi/extensions, .pi/workflows, .pi/constraint-injection.json, .pi/project.json, .pi/harness.json, scripts/harness/harness-retro, scripts/harness/domain-history.sh, scripts/harness/constraint-digest.sh, scripts/harness/change-scope.sh, scripts/harness/change-abandon.sh
-->

> **权威源**：本文件是 pi harness 扩展**机制参考**的唯一权威——扩展全景表、约束注入/质量门禁的工作原理、事件账本入口。改 harness 相关代码或排查「为什么注入了/为什么被拦」先读这里。agent 日常行为红线（[回归]必修、测试范围、平台分流）在 AGENTS.md，流程编排在《开发执行规范》§0.6，两文互引不重复。事件考古查 skill `harness-facts`，改进复盘查 skill `harness-retro`。

## 扩展与脚本的位置（本仓）

- `.pi/extensions/`：14 个 pi 扩展，另有 `lib/` 下的 19 个共享模块。
- `scripts/harness/`：44 个 shell 脚本，含各自的 `*.smoke.sh`。
- `.pi/extensions/tests/`：回归测试，不由 pi 加载；总入口 `run-smoke.sh` 委托 `run-harness-smoke.sh`。

改动直接在本仓做。先跑 `bash .pi/extensions/tests/run-smoke.sh` 和对应的 `*.smoke.sh`，再在 pi 中执行 `/reload` 让扩展改动生效。

曾由独立 `pi-harness` 包承载，2026-12 回迁本仓（change `bring-harness-back-in-repo`）。`~/software/pi-harness` 仅封存作历史来源，不再是运行依赖；全局 `~/.pi/agent/settings.json` 已移除该包条目。

**项目事实由 `.pi/project.json` 声明**；通用脚本不猜项目目录：

| 声明 | 作用 | 不写时 |
| --- | --- | --- |
| `stack` | 后端、前端根目录 | 两侧都不启用，相关门禁与布局判定跳过 |
| `harness.scripts` | 脚本根目录和单脚本覆盖 | `root: scripts/harness`、`from: repo` |
| `harness.docs` | 标准文档、研究文档、宪法文件的位置 | 不扫文档 |
| `devProcess` | 认领哪些 dev 进程、pidfile 在哪、怎么启动 | 不认领 dev 进程 |
| `qualityGate` | 两侧门禁命令、触发条件、工具链与解析器 | 无自动门禁 |

**代码都在本仓，通用机制和项目内容仍分开。**

- 一次性脚本和品牌资产是项目内容，不纳入跨项目复用。`merge-spec-family.sh` 内置 Syntopica 的业务族 Purpose；`browser-leak-guard` 的回收机制可以复用，但 Syntopica 专属的 systemd 单元名和单元文件不能当通用值。
- 通用实现的缺省值保持中性。项目布局、脚本来源由 `.pi/project.json` 声明，工作流 schema 由 `openspec/config.yaml` 声明；未声明就不套用 Syntopica 的值。
- 两类回归测试验证跨项目复用：解析空配置时，项目专属字段为空，新增字段未登记则失败；`.pi/extensions/tests/canary-consumer.smoke.cjs` 用本仓夹具验证陌生目录和陌生 schema 名也能跑，脚本按夹具配置执行，输出不带 Syntopica 缺省值。`syntopica` 仅作额外绊线：只枚举已知的项目专名，发现不了陌生项目里的同类问题。

**Syntopica 的脚本与命令模板配置（节选）**：

```json
{
  "harness": {
    "scripts": {
      "root": "scripts/harness",
      "from": "repo"
    },
    "commands": {
      "test-patrol-register": "bash scripts/harness/test-patrol.sh --register {test_id} --context {change}",
      "test-patrol-report": "bash scripts/harness/test-patrol.sh --report"
    }
  }
}
```

`test-patrol.sh` 在本仓的 `scripts/harness/`。命令模板可以沿用上面的字面路径；用 `{scripts}/test-patrol.sh` 也能正确解析到本仓。

`cfg_value`、`cfg_flow_packages` 等 shell 配置函数都实现在本仓的 `scripts/harness/lib/config.sh`，脚本直接加载这一份。

**终端入口**：`bash scripts/harness/…` 直接运行本仓实现，不再经过转发桩。`scripts/harness/lib/pkg.sh` 和 `stub.smoke.sh` 已退役。

### 回迁现状与回滚

回迁已完成：`harness.scripts.from` 为 `repo`，`domain-test` 的 selector 不再声明 `from: "package"`，`harness.checks` 仍保留。解析器仍兼容 `from: "package"`，本仓配置不再用它。

确需回滚到包形态时，**包扩展与本仓扩展同时启用会重复加载，必须二选一**：

1. 停用本仓的 `.pi/extensions/`，并把脚本与配置恢复到匹配旧包版本的状态。
2. 重新安装对应版本的扩展包（`pi install <包目录>` 或 `pi install git:<repo>@<tag>`）。
3. 执行 `/reload`，确认只加载包扩展，且门禁能找到对应脚本。

## pi 扩展全景（.pi/extensions/）

扩展源码和共享模块都在本仓的 `.pi/extensions/`，改动和验证都在本仓完成。

| 扩展 | 挂点 | 触发 | 软硬 | fail 策略 | 事件库记账 |
| --- | --- | --- | --- | --- | --- |
| constraint-injection | `before_agent_start`（稳定层）+ `input`/`tool_execution_start`/`session_compact`（动态层） | 混合通道注入：稳定层 system prompt（**索引 + 阶段路由清单**，阶段族生命周期内字节恒定）/ 动态层 steer 消息（**阶段首推红线层** + change 级文件；指纹 diff，稳态零投递） | 软（不干预工具） | fail-open（注入失败不阻断） | constraint.inject / pin.* / stage.set（含 source；读方双读 legacy mode.set）/ constraint.read |；**意图块**（add-intent-pin-checkpoints，move-intent-block-to-dynamic-layer 后）：**动态层**「🎯 用户意图（intent.md）」≤6 行、全阶段可见，system prompt 零新增字节，`intent.read` 按会话+路径去重（只记实际送达）
| quality-gate | `turn_end` | 执行链路平台判定（`process.platform` = win32 → 原生；非 win32 且 `cmd.exe` 可达 → WSL interop；否则 native；不做预探）→ 按 `.pi/project.json` 的 `qualityGate` 配置逐条执行（节缺失 / 整节非法 = 本仓无自动门禁：零命令零探测零记账 + 提示一次）；工具链可达性探测，缺失侧短路（harden-gate-native-toolchain）；interop 故障由执行输出的环境特征识别（记 `gate.check` 不计粘性，harden-gate-interop-health）；另落 `edit.map` 归属地图（增量路径 × boundChange 聚合，coordinate-concurrent-changes）；失败报告边沿触发注入（首现/指纹变化全块、同指纹持续零注入、转绿收尾，aggregate-concurrent-gate-warns；指纹=归一化失败特征行（剥时间戳/端口/耗时/数字序列/仓库根前缀，add-foreign-gate-steer-attribution），展示与记账 diag 保留原文；包锚点目录∩已知归属展开 + 绝对路径剥根）+ 并发外部归因三态（[外部]/[并发]/本会话，attribute-concurrent-gate-noise + tune-quality-gate-concurrency；其他 change 的 edit.map 归属不依赖本会话绑定，add-foreign-gate-steer-attribution Fix C）；门禁互斥锁 + 限核（gate.lock 抢不到整轮跳过；GOMAXPROCS=2 / lint --concurrency=2 / vet-build 串行，tune-quality-gate-concurrency） | 软 steer 催修（interop 模式失败标（wsl环境），native 模式标本机；环境故障不计粘性；[外部] 失败不催修不进粘性；[并发] 混合归属进粘性不催修分级；同指纹持续零注入，红态可查 `scripts/harness/gate-status.sh`） | fail-open（门禁故障/锁被持放行） | gate.check（ok=false 附 ownership 四态）/ edit.map / policy.decision(toolchain-down / foreign-breakage / gate-lock-held / concurrent-mixed / attribution-degraded) |
| quota-gate | Agent 派发前 | 子线程派发前查额度 | 硬 block（低额度阻断派发） | fail-open（查询失败放行） | policy.decision（quota-low/exhausted=block、quota-query-failed=fail-open、fuzzy-model-resolve=warn） |
| spec-gate | `tool_call` | bash 命中 `openspec archive` | 硬 block（归档门禁：doc-impact/standards/尾三节 + complex 档 review 任务行 + major 档 UI 验收任务行（`check-tasks-tail.sh`，harden-archive-readiness 抽出为独立脚本，review-task-frontload 扩展 review 任务行判定：proposal 头部 complex 且未 waived 时 tasks 须含 review 任务行；add-ui-verification-trace-gate 扩展第三道防线：proposal 头部 major 且新 schema 时 tasks 须含指向 `ui-verification/report.md` 的任务行）/review-trace 痕迹对账（add-review-trace-gate：review.md 建账或 proposal 头部 `<!-- review: waived -->` 豁免，皆无则 block）/UI 验收痕迹对账（add-ui-verification-trace-gate：spawn `scripts/harness/ui-verification-trace.sh` 取退出码，判定单一事实源在脚本——major report.md 建账+点名截图实物/minor 指名道姓映射/none N/A 一致/旧 schema fail-open；规划制品 approval+原型存在仍由 lib 校验；spawn 失败 warn 不阻断）；另检查⑤'归档并发 warn 不 block：树上存在归属其他 active change 的未 commit 文件 → steer 提醒 + concurrent-dirty-tree 记账，冷启动零输出；⑤/⑤' warn 边沿触发：同指纹会话内至多一条、转绿一行收尾、compact 重发，edge-trigger-archive-gate-warns） | `--force` / `SPEC_GATE_BYPASS=1` 逃生口留痕 | policy.decision（archive-check-failed=block、explicit-bypass=bypass、acceptance-wording=warn、concurrent-dirty-tree=warn；UI 缺证据另记 ui-design-gate block ui-verification-missing，此前有未解除同码 block 而本次证据齐备 → 归档放行时刻记 pass ui-design-satisfied，add-change-lifecycle-retro） |；**intent-gate**（add-intent-pin-checkpoints）：接续/apply 跑 `propose→chain→apply`，归档跑 `propose+archive`，`policy=intent-gate`、按 `(change, reasonCode)` 每会话去重、脚本缺失 fail-closed
| （非门禁）archive-readiness | 手动（归档前） | `bash scripts/harness/archive-readiness.sh <change>` | 聚合现有文档、任务结构、review、UI 和约束读取检查；不查逐 Scenario 映射，也不执行测试。 | 无 | 无 |；**目标对账**（add-intent-pin-checkpoints）：复用 `intent-check.sh` 的同一份①④，与其他红项同时列出，legacy 只提醒
| ui-design-gate | `tool_call` | implementation 族阶段（stageFamily==implementation）绑定 syntopica-ui schema change：**具备写能力的** Agent 派发与 edit/write 项目代码，major 原型未批准（合同 block）时拦截；只读档（explore/plan/code-review/ui-review）与原型编辑档（ui-design）派发放行并留痕（写侧边界不放宽——子线程经 `edit`/`write` 工具的每次写入仍逐个过门禁，shell 类通道不在本门禁覆盖范围——既有边界）；当前 change 的 ui-design.md/ui-prototype/** 修复不受限 | 硬 block（legacy schema 仅 front mutation 每会话/change warn 一次） | fail-open（检查异常放行+告警+记账）；`UI_DESIGN_GATE_BYPASS=1` 显式旁路留痕 | policy.decision（ui-impact-missing/ui-impact-mismatch/ui-design-missing/ui-prototype-missing/ui-approval-pending=block、explicit-bypass=bypass、ui-gate-check-failed=fail-open、**ui-dispatch-allowed=warn**（合同未就绪时放行只读档/原型编辑档派发，add-ui-prototype-editor-agent）；放行侧 pass 两码：ui-approval-approved（审批通过时刻）/ ui-design-satisfied（block 后补齐放行）——账本上有未解除 block 才记，健康放行仍零记录，add-change-lifecycle-retro；归档侧 ui-verification-missing 的解除由 spec-gate 记）；**按路径触发的 stage 记账通道**（add-ui-stage-accounting）：写入目标落在 `openspec/changes/<name>/` 下即触发，change 名由路径解析、**不依赖 mode 与 boundChange**，因此能看见 planning 族/未绑定阶段发生的原型生产（ui-approval 只在 implementation 族生效，实测看不见 34/34 次 ui-design 派发）；读 `ui-design.md` 的 `<!-- ui-stage: l0\|skeleton\|interaction\|data\|approved -->`，`l0` 禁写 `ui-prototype/`、`skeleton` 只许 `ui-prototype/skeleton/`，越域/缺失/非法各记一条 warn，**只记账、不改任何 block/pass 裁决**（去重键 session×change×码） |
| test-scope-guard | `tool_call` | bash + `ctx_execute`(仅 shell) + `ctx_batch_execute` 命中真·全量 `go test`（判定纯函数：裸 `./...` + 生效 cwd = 仓库根/backend-go；掩蔽引号/#注释/heredoc/`cat` 目标；影响包/子树/单包/写文档放行） | 软提醒（日常只跑影响包；文案列归档与依赖变更两条合法路径） | fail-open | policy.decision（full-go-test：soft=warn / hard=block；归档/依赖变更语境与 `# archive-gate`/`# allow-full-test` 逃生注释放行零记账） |
| sql-safety-guard | `tool_call` | bash + `ctx_execute`(仅 shell) + `ctx_batch_execute` 命中 psql 入口 ∧ TRUNCATE/DROP（判定基于命令原文、不掩蔽引号，`-f`/`--file` 形态读文件扫两词、不可读保守拦） | 硬 block（`SQL_SAFETY_GUARD` hard 默认 / soft 提醒 / off 关；逃生口：`# allow-truncate-drop` 注释、BEGIN+ROLLBACK 事务包裹、一次性容器放行；仅拦 TRUNCATE/DROP，DELETE/UPDATE/ALTER/INSERT 不拦） | fail-open（判定异常放行） | policy.decision（sql-safety：block/warn、逃生=bypass；off/未命中、事务与容器放行零记录） |
| subagent-question-guard | `before_agent_start` + `tool_call` | 子线程（`lib/child-session` 判定：session header 带 `parentSession`）调用 `ask_user_question` | 硬 block（子线程问人会把任务挂住：问卷只在子会话里渲染，主会话看不见——2026-12-02 实测卡 7h26m；`before_agent_start` 另做 best-effort 摘工具，ask-user 插件的 reconcile 可能加回来，所以硬保证在 `tool_call` 这一道） | fail-open（判定/记账异常按非子线程放行）；`SUBAGENT_QUESTION_GUARD=off` 关闭 | policy.decision（block `subagent-ask-user-blocked`）；`subagent_question_guard.strip` 只在真摘到工具时记一行（区分「守卫没加载」与「加载了被反注册」） |
| subagent-context-guard | `turn_end` + `session_shutdown`（释放进程内标记） | 子线程本轮有工具结果，且上下文超过配置值与模型窗口一半中的较小值 | 软 steer，整条会话只提醒一次：倒序查全量历史、进程内按会话 id 先标记再发、三条未确认落盘即熔断（见到落盘归零） | fail-open（异常只告警）；`SUBAGENT_CONTEXT_GUARD=off` 关闭 | 真投递才记一条 `policy.decision`（`warn` / `context-high`，`target=当前 token 数/模型窗口`，复盘按情报型统计） |
| quant-claim-gate | `session_start` + `tool_call` | design.md 头部 `<!-- quant-claims: … -->` 与 `## 可量化断言` 表合规性（**只校验声明格式，不判断断言真假**） | **软 warn（观察期）** | fail-open（扩展异常放行 + steer） | policy.decision warn（`quant-*` reasonCode） |
| router-discipline | `tool_call` | 主线程单次 `read` >200 行、同一**源码**文件连续 `edit` ≥3 次（制品路径不计：openspec 制品 md 但 `ui-prototype/` 下除外、docs md、根 AGENTS.md、两个 pi json；路径先归一化——绝对路径剥 cwd、`./`/`..` 回退） | 软 steer（每会话每类信号各一次；`scripts/harness/router-discipline.sh --excuse "<理由>"` 豁免，理由进事实库） | fail-open | policy.decision（`router-edit-streak` warn **只在真正 steer 时记一条**；`router-excused` bypass 每会话一次）；read 提醒不记账（2026-11-29 fix-router-discipline-noise） |
| tool-output-spill | `tool_result` | 工具输出 >32KB（`.pi/harness.json`） | 落盘替换+有界预览 | fail-open（spill 失败原样通过） | spill.write |
| dev-process-guard | `session_start`/`turn_end`/`session_shutdown` | 会话结束扫描仓库内泄漏类 dev 进程（go run/pnpm dev/nuxt dev 等且无终端、非 pidfile 白名单）：窗口内自动清；turn_end 只提醒**本会话制造**的泄漏（`kills>0`），纯历史残留静默（slim-harness-ledger D5） | 自动清（仅 session_shutdown，组杀 TERM→2s→KILL）+ 软 steer 提醒（每会话至多一次 + 同 pgid 跨会话至多一次，只覆盖本会话制造） | fail-open（扫描/杀/记账异常逐目标跳过）；非 Linux no-op | policy.decision（orphan-killed / orphan-warn；orphan-warn payload 含 `inWindow` 与 `historicalOnly`（本轮静默的历史残留条数）；健康路径零记录） |
| （非门禁）browser-leak-guard | 用户级 systemd timer（10 分钟） | `bash scripts/harness/browser-leak-guard.sh --apply --quiet`：回收窗口外无主 agent-browser 栈（跨轮次冻结 × 无客户端 × 年龄 ≥1800s × 组首自证） | 自动回收（优雅 close 优先，失败降级组杀）；手动跑默认 dry-run | fail-open（状态目录不可写/单目标异常 → 只跳过不回收） | journal（不写 events.db，D7） |
| harness-telemetry | `session_start`/`turn_end`/`tool_call`/`tool_result` | 通用事实采集（不干预）；turn_end 节流写 session.rollup 效能快照（轮次/token/成本/时长/**逐模型 models map**/**子会话 parentSessionId**，每 20 turn 或 token 增量>50%，slim-harness-ledger D3；同 session 取最新一条即终值）；session_start 回填 prev 终值（**自扫 sessions 目录**定位 prev——pi 事件从不携带 previousSessionFile，task-cost-metrics）；tool_result 配对 bash 归档命令成功 → `change.archive`（归档成功锚点，成功侧记账例外之一）；tool_result(Agent) → `subagent.dispatch` **携带 change 归属**（与 session.rollup 快照同源 detectActiveChange 判定，add-review-trace-gate；历史无归属行不回填——事件追加不可变约束）；`status` 为**派发时刻快照**（后台派发恒 `running`，不承诺终态），子线程终态与成本以子会话 `session.rollup` 终值经 `parentSessionId` 归父为准——`subagent.complete` 已于 slim-harness-ledger D4 退役（全库 0 条，锚点从未命中） | — | fail-safe（断链不伪造，jsonl 缺失/坏行零写入；归档提取不到名零记录；change 解析不到记 null 不阻断派发） | session.start / session.rollup / subagent.dispatch / change.archive |；`openspec new change` 成功回执 → 摘当前会话最近 20 条用户原话写 `intent.md` 模板（子线程回读父会话、已存在不覆盖）

**升级 pi 后的复核办法**：临时把 `.pi/harness.json` 的 `subagentContextGuardThresholdTokens` 调低（例如 `20000`），派一个真实子线程跑几轮工具，让它超过阈值后继续工作。检查子线程转录（会话 JSONL），应恰好有一条 `type=custom_message`、`customType=subagent-context-guard` 的条目，且在下一次模型调用前送达；核完恢复原阈值。配置每轮重读，不用重启。

## 项目布局配置（project-profile，自动，管"项目长什么样"）

`.pi/project.json` + `.pi/constraint-injection.json` 两个键，把「这个项目长什么样」从引擎代码里挪出来（externalize-project-profile；让通用机制可跨项目复用）。loader 在 `.pi/extensions/lib/project-profile.ts`，各门禁经 `getProjectProfile(repoRoot)` 读取，按文件 mtime 缓存。

| 事实 | 放哪 | 消费者 | 缺省 |
| --- | --- | --- | --- |
| 后端根目录 | `.pi/project.json` → `stack.backend.root` | quality-gate（路径归一 / 后端 cwd / 触发判定）、test-scope-guard（全量判定）、failure-classify（go.mod 定位） | `null` = 无后端侧，相关判定跳过 |
| 前端根目录 | `stack.frontend.root` | quality-gate（前端触发）、ui-design-gate（前端路径前缀）、constraint-injection（判栈路径信号） | `null` = 无前端侧，相关判定跳过 |
| 额外忽略前缀 | `ignorePaths` | edit-map（git 忽略语义之外的补充） | `[]`（Syntopica 实配两条：`backend-go/.frontend-before-`、`front/dist`——后者是符号链接，git 无法评估） |
| 约束域文档目录 | `constraint-injection.json` → `domainDir` | constraint-injection（合法域 = 该目录下 `*.md` basename）；`constraint-digest.sh` 等脚本仍写死缺省 | `docs/reference/flow` |
| 红线节名 | `redlineSection` | constraint-injection（声明域红线层提取） | `业务约束与不变量` |

**能推导的不声明**：Go module 名读 `<backend.root>/go.mod`；仓库根前缀用运行时 repoRoot；openspec schema 名读 `openspec/config.yaml`。写进配置会被忽略并提示一次。

**缺省与回落**：未声明 `stack` 时，`backendRoot` 与 `frontendRoot` 均为 `null`，会话内提示一次 `missing-stack`（「本仓未配置项目布局，自动门禁与布局相关能力不启用」）；只声明一侧时，另一侧保持 `null`，不补目录、不额外提示。任一侧没有有效根时，该侧路径匹配、栈信号、工具链探测、selector、门禁锁与 `gate.check` 全部跳过；后端根缺失时，全量测试守卫不会把 `go test ./...` 误判为后端全量测试。文件缺失仍提示 `missing-file`（门禁节缺失另提示 `missing-quality-gate`）；JSON 非法提示 `invalid-json`；字段类型不符 / 绝对路径 / 含 `..` 按无该侧处理并提示对应 `invalid-*`。每会话每类原因只提示一次（`policy=project-profile` 记账，不 steer 不 block；仓库连 `.pi` 目录都没有时没有落账位，按契约例外不落账，也不占去重位）。删掉 `.pi/project.json` 引擎照常运行：**两侧都无布局、门禁进空命令集（无自动门禁）**，不再等同于外置前的命令集。

**忽略路径以 git 忽略语义为主**：edit-map 每次调用用一次 `git check-ignore --stdin -z` 批量判定（index-aware：已跟踪文件不受忽略规则影响，仅未跟踪路径按 .gitignore 模式判定），`ignorePaths` 只是补充；个别路径无法评估（如符号链接之下）导致整批 fatal 时逐条重试；git 不可用退化为仅按 `ignorePaths` 并提示一次。

**不在范围**：`scripts/harness/` 项目专属脚本仍写死路径（模板化留待 init 脚手架）；门禁命令集本身见下一节「工具链命令集配置」——Syntopica 已迁到 `qualityGate`，引擎里不再有 Go + pnpm 的缺省命令。

## 钩子脚本解析（`harness.scripts`，externalize-harness-hooks）

**是什么**：扩展调用 `scripts/harness/*.sh` 时不再拼字面路径，统一走解析协议（`.pi/extensions/lib/hook-scripts.ts`）。配置在 `.pi/project.json` 的 `harness.scripts`：

| 字段 | 含义 | 缺省（= 外置前硬编码值） |
| --- | --- | --- |
| `root` | 脚本目录（相对所选基准根） | `scripts/harness` |
| `from` | 基准根：`repo` = 仓库根（`git rev-parse --show-toplevel`，失败回退 cwd），`package` = 兼容保留值，回迁后与本仓等同 | `repo` |
| `overrides.<name>` | 单脚本覆盖 `{script, from?}`，可为项目专有脚本单独指定路径 | 无 |

**解析顺序固定**：`from` 定基准根 → 取 `overrides`（缺省 `{script: name, from: cfg.from}`）→ 拼合并按 `normalizeGateDir` 校验（非绝对、无 `..`、无空白与 shell 元字符）→ `from==="package"` 时结果必须在包根内（校验**真实路径**，防符号链接逃逸）→ **存在性预检** → 返回 `{path, cwd}`，执行时**显式传 `cwd` = 仓库根**（不再依赖 process cwd）。

**两条失败语义相反，别混用**：

- **归档门禁（spec-gate）fail-CLOSED**：路径解析不到 / 脚本缺失 → 告警明说「检查 `harness.scripts` 配置或脚本缺失」+ 该检查判失败。写错一个字段的后果是「整仓归档不了」，而不是「hook 静默不跑」。
- **selector（门禁命令）fail-OPEN**：`selector-failed` → 跳过该命令、不落 `gate.check`、一次性提示，**不硬阻断 agent**。

**命令模板（`harness.commands`）**：运行期文案里那条可复制执行的命令由模板提供，`{scripts}` 占位替换为解析后的脚本根（另有 `{change}` / `{domains}` 等占位）。引擎做占位符替换，**不做字符串拼路径**——否则会出现 `<root>/<root>/` 那种双拼。

**脚本三分类**：通用或已配置化的脚本可跨项目复用；本仓专有的钩子脚本（如 `merge-spec-family.sh`）和项目部署资产（如 `scripts/dev/start-dev.sh`、`scripts/harness/systemd/*`）不作为其他项目的默认实现。

**`pi.exec` 没有 `env`**：给脚本传配置只能走 argv 或让脚本自己读配置（`with 已有的 env 接缝`优先，别发明新协议）。`scripts/harness/lib/config.sh` 的 `cfg_value <file> <jsonpath> <default>` 是脚本侧读配置的共用实现（`node -p`，不依赖 jq）。

## 文档布局（`harness.docs` + `constraint-injection.json` 的 `sections`）

`harness.docs` 提供三个根：`standardDir`（`docs/reference/standard`）、`researchDir`（`docs/research`）、`constitutionFile`（`AGENTS.md`，注入块顶部那句「与…冲突时以宪法为准」引用它）。`harness-telemetry` 的域路径正则与 `constraint-injection.json` 的 `domainDir` **同源**——域目录改名后遥测仍能解析出域，不会漏记。

「路径 → 节名」表（14 条）在 `.pi/constraint-injection.json` 的 `sections`，供路由清单里的 `read ... 「节名」` 使用；缺失时退化为「整篇」，**不报错**（这是有意的宽松：读整篇比读不到好）。注意 `buildStageRouting` 在有配置时直接返回，那张表**只当节名查表**用，不是「文档清单」——按文档清单去搬会复制出十几条重复路径。

## dev 进程配置（`devProcess`）

| 字段 | 含义 | 缺省 |
| --- | --- | --- |
| `patterns` | 认领 dev 进程的 cmdline 正则（字符串数组，顺序与锚定敏感） | 8 条（go run / go-build 产物 / nuxt ×3 / pnpm dev / agent-browser ×2） |
| `pidfiles` | `{dir, names}`，与 `scripts/dev/start-dev.sh` **同源** | `.pi/run` + `backend.pgid` / `front.pgid` |
| `startCommand` | 恢复建议文案里的启停命令 | `bash scripts/dev/start-dev.sh` |

单条正则写坏 → 跳过该条 + 一次性提示，不让整节失效。**改 `pidfiles` 时两边一起变**：脚本用 `node -p` 读同一份配置（扩展与脚本各写一份路径是历史漂移，已在本 change 收口）。

## 工具链命令集配置（qualityGate）

**这是什么**：门禁跑哪几条命令、用什么工具、改什么文件才触发，过去全写死在 `.pi/extensions/quality-gate.ts` 里，现在只写在 `.pi/project.json` 的 `qualityGate` 节——引擎里没有第二份缺省命令集。**Syntopica 自己已经迁过来**（配置见 `.pi/project.json`；静态命令的 `label` 沿用旧名 `golangci-lint` / `go vet` / `go build` / `pnpm lint`，selector 打出来的 target 仍以脚本文本作账本键）。**没有这一节 = 这个仓没有自动门禁**：不跑命令、不探测工具链、不记账、不抢锁，会话内提示一次（`missing-quality-gate`）；整节写坏了同样按「无自动门禁」处理并提示（`invalid-quality-gate`）。

**侧级字段**（`qualityGate.sides.backend` / `.frontend`；这张表回答「这一侧怎么触发、要什么工具、失败输出怎么读」）：

| 字段 | 缺省 | 规则 |
| --- | --- | --- |
| `commands[]` | `[]`（该侧不跑自动门禁） | 数组顺序即执行顺序；空的一侧不执行命令、不探测工具链、不抢锁 |
| `trigger` | 不声明 = 侧根下全部路径 | `includeSuffixes` / `includeNames` 取并集，再减 `excludeSuffixes`；`includeNames` 只匹配侧根**直属**文件名；写错视同未声明（全纳：多跑不少跑） |
| `requires` | `[]` = 不探测 | 可执行文件名数组（不含路径分隔符与空白）；任一不可达 → 整侧跳过（fail-open + 记 `toolchain-down`），另一侧照跑 |
| `env` | `{}` | 叠加在进程环境之上（怎么施加见下方执行矩阵） |
| `parser` | `go-toolchain` | 失败输出解析规则，见「解析器与守卫开关」 |

**命令级字段**（`commands[]` 的元素；这张表回答「一条命令要写哪些键、哪些写法会让它被丢弃」）：

| 字段 | 必填 | 规则 |
| --- | --- | --- |
| `id` | 是 | 侧内唯一，`[a-z0-9-]+` |
| `kind` | 是 | `lint` / `vet` / `build` / `test` / `typecheck`，只作分类，不改变行为 |
| `argv` / `selector` | 二选一 | `argv` 是「可执行文件 + 各参数」的非空字符串数组；`selector` 见下文「选择器 JSON 协议」。两者都给、或都不给 → 丢弃该命令 |
| `label` | 否 | 账本 `$.cmd` 与所有提示里的名字，缺省 `<side>.<id>`；两侧全部命令中必须唯一（重名时后声明的丢弃） |
| `cwd` | 否 | 缺省该侧根；必须仓库内相对路径（绝对路径 / 含 `..` → 丢弃） |
| `timeoutMs` | 否 | 缺省 120000，上限 180000（= 门禁锁 TTL） |
| `shortCircuit` | 否 | `{onOutputIncludes: string[], scope: "rest-of-side"}`：`onOutputIncludes` 非空字符串数组、`scope` 只能写 `rest-of-side`。该命令非零退出且输出含任一子串 → **同侧其后命令与 selector 后续 target 本回合全部跳过**（不执行、不落 `gate.check`、不提示）；只在本回合生效，下回合照常从第一条开始；只对 `argv` 命令生效，selector 的 target 不继承它（它属于声明它的那条命令） |

**写错了会怎样**：整节缺失或非法（不是对象 / `sides` 不是对象）→ 本仓无自动门禁（零命令零探测零记账）+ 提示一次；单条命令非法（缺 `id` / `id` 重复 / `argv` 与 `selector` 冲突 / `cwd` 越界 / `label` 跨侧重名 / `timeoutMs` 越界 / `shortCircuit` 字段非法）→ 只丢那一条，同侧其余命令照跑。所有配置告警都会话内每键提示一次并落账本：配置本身的校验问题（整节 / 单条非法）记在 `policy=project-profile`；执行期的拒绝（参数含元字符、可执行文件解析失败、未知 label、selector target 撞名）记在 `policy=gate-command-config`，事后用 harness-facts 按 policy 查得到。

**`shortCircuit` 只配给「它挂了后面必然全红」的那条命令**：Go 后端 lint 写 `{onOutputIncludes:["typechecking error","[build failed]"],scope:"rest-of-side"}`（编译都过不了，vet / build / 影响包测试同因必红，跳过省 5~15s 与几条假失败）；Maven 后端 compile 写 `{onOutputIncludes:["COMPILATION ERROR"],scope:"rest-of-side"}`（`mvn compile` 挂了就别再跑 spotless）。普通 lint 不对下游负责时别加——加了之后同侧后置命令会白少跑一轮。

**一个完整可抄的例子**（Maven 后端 + Vue 3 前端）：

```json
{
  "stack": { "backend": { "root": "backend" }, "frontend": { "root": "front" } },
  "qualityGate": { "sides": {
    "backend": {
      "requires": ["mvn", "java"],
      "trigger": { "includeSuffixes": [".java"], "includeNames": ["pom.xml"] },
      "env": { "JAVA_TOOL_OPTIONS": "-Dfile.encoding=UTF-8" },
      "parser": "generic-path",
      "commands": [
        { "id": "compile", "kind": "build", "label": "mvn compile", "argv": ["mvn", "-B", "-DskipTests", "compile"] },
        { "id": "spotless", "kind": "lint", "argv": ["mvn", "-B", "spotless:check"], "timeoutMs": 180000 }
      ]
    },
    "frontend": {
      "requires": ["pnpm"],
      "trigger": { "includeSuffixes": [".ts", ".vue"] },
      "commands": [
        { "id": "lint", "kind": "lint", "argv": ["pnpm", "exec", "eslint", "."] },
        { "id": "typecheck", "kind": "typecheck", "argv": ["pnpm", "exec", "vue-tsc", "--noEmit"] }
      ]
    }
  } },
  "testScopeGuard": { "adapter": "off" }
}
```

Syntopica 自己迁过来后就是这么写的（`.pi/project.json`）——`label` **原样沿用**旧命令名，因为它是账本历史的分组键；`trigger` / `requires` / `env` / `parser` 全部显式写，不靠缺省：

```json
"backend": {
  "requires": ["go", "golangci-lint"],
  "trigger": { "includeSuffixes": [".go"] },
  "env": { "GOMAXPROCS": "2" },
  "parser": "go-toolchain",
  "commands": [
    { "id": "lint", "kind": "lint", "label": "golangci-lint", "argv": ["golangci-lint", "run", "--allow-parallel-runners", "--concurrency=2", "./..."], "shortCircuit": { "onOutputIncludes": ["typechecking error", "[build failed]"], "scope": "rest-of-side" } },
    { "id": "vet", "kind": "vet", "label": "go vet", "argv": ["go", "vet", "./..."] },
    { "id": "build", "kind": "build", "label": "go build", "argv": ["go", "build", "./..."] },
    { "id": "domain-test", "kind": "test", "selector": { "adapter": "json-script", "script": "scripts/harness/change-scope.sh", "args": ["--json"], "tier": "domain" } }
  ]
}
```

前端一侧同理：`requires:["pnpm"]`、`trigger:{excludeSuffixes:[".md"]}`（后端只 `.go` 触发、前端只排 `.md`，都是显式写的）、`parser:"go-toolchain"`，命令是 `{id:"lint", label:"pnpm lint", argv:["pnpm","exec","eslint",".","--cache","--cache-location","<缓存路径>"]}`——eslint 10 按配置 hash 自失效，引擎不再做「改了 eslint 配置就整会话去缓存」。

（`--concurrency=2` 与 `GOMAXPROCS=2` 是树莓派 4 核的限制，照旧保留。）
**执行方式没有模式开关**：按「`argv[0]` 在 PATH 上解析到的文件类型 × 运行平台」决定（这张表回答「同一条 `mvn -B compile` 在三个平台上被怎么执行」）。WSL 列就是配置化路径的 **interop 模式**（非 win32 但 `cmd.exe` 可达）；引擎不预探它健不健康，真断了看执行输出的环境特征。

| `argv[0]` 解析成 | Linux / macOS | win32 原生 | WSL（非 win32 但 `cmd.exe` 可达） |
| --- | --- | --- | --- |
| 普通可执行文件（`/usr/bin/go` 这类） | 直接参数 | — | 直接参数 |
| `.exe` / `.com` | — | 直接参数（绝对路径；该侧 `env` 非空时改走 cmd.exe 行） | `cmd.exe /d /c` + `cd /d <Windows 路径>` |
| `.cmd` / `.bat` | 不可达（没有 interop） | `cmd.exe /d /c` + `cd /d <cwd>` | 同上 |

**三条为什么**：Windows 上 `mvn` / `pnpm` 必须经 `cmd.exe`，因为它们是 `.cmd` 垫片——文本批处理文件而非可执行体，直接 spawn 会被系统拒绝，`.cmd` 只有 `cmd.exe` 认识。参数要逐个独立传，因为 pi 的执行通道只有 `{cwd, shell:false}`，既没有 `env` 选项也没有「原样传参」开关；拼成一整个带内层引号的串，node 会再把 `"` 转义一层，cmd 收到的就不是原来那条命令——独立参数由执行通道自己补引号，恰好是 cmd 认的形态（`set "K=V"` 也是这么来的），环境变量因此绕开通道：直接参数用 `env K=V …` 前缀、cmd 形态用 `set K=V &&`。含 `&` `"` `%` 这类字符的参数会被拒绝，是因为走 `cmd.exe` 的命令里任何一项（cwd / `K=V` / 可执行文件 / 参数）含 `"` `^` `&` `|` `<` `>` `%` `!` `(` `)` 或换行，就等于让配置内容改写命令行结构（`&` 分句、`%` 展开变量、`"` 切引号、括号分组），引擎不猜——该命令不执行、不落 `gate.check`、不计粘性，只提示一次，同侧其余命令照跑；WSL 下仓库不在 `/mnt/<盘符>/` 里也同样拒绝。

**命令身份四分离**（这张表回答「想改一条命令的某样东西，会动到账本哪部分」）。粘性失败：上一回合没转绿的命令，下一回合接着跑：

| 身份 | 写在哪 | 干什么 | 改了会怎样 |
| --- | --- | --- | --- |
| `id` | 命令字段 | 侧内稳定标识，只在配置内部用 | 只影响配置自身唯一性 |
| 所属侧 | 命令所在的容器（`sides.backend` / `.frontend`） | 决定 `cwd` 缺省、锁名、触发口径 | — |
| `label` | 命令字段，缺省 `<side>.<id>` | 账本 `gate.check.payload.cmd`、所有提示里的名字；粘性失败 / 失败报告 / 采样状态三个内存表的键；侧路由查「label → 侧」登记表 | **改 label = 断历史**：`harness-retro` 与 `gate-status.sh` 都按 `$.cmd` 分组，改名等于把同一条命令算成新命令，红绿态与「红→绿耗时」会断成两段 |
| `argv` | 命令字段 | 真正执行什么 | 只影响执行，不动账本历史 |

**选择器 JSON 协议**（命令不写 `argv`、写 `selector` 时）：`{adapter:"json-script", script:"scripts/harness/change-scope.sh", args:["--json"], tier:"domain", timeoutMs, budgetMs}`。引擎跑 `bash <仓库根>/<script> <args…>`（15s，上限 30s），读 stdout 的 JSON：`{"targets":[{"cmd":"go test -short ./internal/a/...","tier":"domain","cwd":"backend-go"}]}`；按 `tier` 过滤（不写 `tier` = 不过滤，全跑）后按序串行，每个 target 以 `bash -c <cmd>` 执行，`label` = `cmd` 原文，所属侧 = 声明它的那条命令的侧，并继承该侧 `env`。每条开始前比一次预算 `budgetMs`（缺省 5 分钟），超了跳过 + 提示、不落账；脚本非零退出 / JSON 非法 / 被超时中止 → 跳过这条命令，**不回落任何静态命令**（不猜也不补）。`cwd` 在**通用协议里可选**（缺省 = 声明这条 selector 的命令所在侧根；仓库相对路径，绝对路径 / 含 `..` 拒绝），target 在 `cwd ?? 侧根` 下执行；`scripts/harness/change-scope.sh` 的输出**必带** `cwd`，那是项目脚本自己的输出纪律，不是引擎硬要求；`notices[]` 引擎不读（只给人类模式看）。Syntopica 的 `scripts/harness/change-scope.sh --json` 就按这个协议输出 `{"base","paths":[…],"targets":[{cmd,tier,cwd}],"notices":[…]}`。

**解析器与守卫开关**：`parser` 管「失败输出怎么抽文件路径」（抽出来的路径用于判定失败归本会话、外部还是并发）。两个值：`go-toolchain`（缺省，Go 包锚点 + golangci / vet 文件定位 + eslint stylish + 通用路径；原来叫 `legacy-gate`，legacy 门禁删除后改名，规则逐字节不变）/ `generic-path`（通用 `file.ext:行[:列]`、整行裸路径、`file:[行]` / `file:[行,列]` 方括号形式；不走 Go 包锚点、不读 go.mod、不发 `go-mod-missing` 提示）。另有一节 `testScopeGuard.adapter` 管「全量 `go test` 软提醒」这个扩展：`go-test`（缺省 = 现有分类器）/ `off`（入口直接放行、不记账、不提示）；写别的值视同 `go-test` + 提示一次。

**已知边界**：

- Windows 两种执行方式（win32 原生 `.cmd` 包装、WSL 的 `cmd.exe` + `cd /d`）在开发机上只断言了拼出来的**形状**，真实执行要用户在 Windows 上各跑一遍验收。
- Maven 冷启动可能撞 180s 上限：首次编译要下依赖，超时记一次失败并在下回合粘性重跑（那时依赖已缓存），预热一次即可；上限不能放宽——它等于门禁锁的存活期。
- `generic-path` 只保证「给出路径」，不做失败原因分类：Maven surefire 的报错不会进 diag 分类，`harness-retro` 里那些 Go 特征匹配对新栈不起作用（不报错，只是不归类）。
- `scripts/harness/test-patrol.sh` / `check-standards.sh` / `dev-process-scan.ts` 仍是 Go + pnpm 假设，配了 `qualityGate` 也改不了它们。
- 会话中途改配置会作废该侧粘性：生效配置（label 集 / `requires` / `env` / `parser` / 命令内容）任一变化 → 该侧粘性、报告、采样、工具链探测缓存全清 + 提示 `quality-gate-reloaded`；最坏代价是少跑一轮粘性复检。

**不在范围**：Maven / Gradle / pytest / vitest 专用失败解析器与守卫适配器（`parser` 只两种、守卫只 `go-test` / `off`）；`change-scope.sh` 模板化（连项目命令清单也搬进配置）；清掉 `test-patrol.sh` / `check-standards.sh` / `dev-process-scan.ts` 里的栈耦合；把 harness 搬成 pi package。

## 派发期红线取数（constraint-digest.sh）

`scripts/harness/constraint-digest.sh` 是**派发期**取数入口——**它不是扩展**（不在上方扩展全景表内，是主线程派发前手工跑的脚本）：扩展管会话内注入，脚本管派发前取数。

- `--paths <路径>[,<路径>...]`：按文档头部 `doc-impact-applies` 标签反查受影响文档 → 导出域清单；反查语义与 constraint-injection 的 `scanAppliesTags` 一致（只扫文档头部 15 行、同一正则、纯子串匹配、单文档首个匹配行即止）。
- `--domains <域>[,<域>...]`：直接指定业务域（域名 MUST 取域唯一真相源里的名字，未知域名非零退出并列出可用域名）。
- 输出形态：「域标题 + 源文档相对路径 + 逐行红线句 + 细节层 read 指引」，单域红线正文 ≤8 行——供主线程**原样**粘进派发任务文本的 `## 约束（红线，源 docs/reference/flow/<域>.md）` 段（该段落格式是 telemetry 解析契约，取数三步与模板见《开发执行规范》§0.6 步骤 3）。
- **红线提取复用 constraint-injection 的同一实现**（`.pi/extensions/lib/constraint-redlines.ts` 的 `extractRedlines()`），MUST NOT 在脚本内重写第二份正则；**域清单唯一真相源 = `docs/reference/flow/*.md` basename**——`.pi/constraint-injection.json` 的 `keywordDocs` 是别名/子集（改造后仅用于路由清单的「本次会话提及」标注与域限定，**不再用作注入正文的入口**）、`docs/reference/constraints-index.md` 域表是面向模型的人读索引、`scripts/harness/doc-impact.sh menu` 的 8 项是**文档目录轴**（flow/api/database/…）不是业务域轴，三处禁止混用。

**可观测（append-only）**：`subagent.dispatch` 事件追加两个字段——`constraintDigest`（`present`/`absent`：任务文本有无 `## 约束` 段）与 `constraintDomains`（`string[]`，从该段 `源 docs/reference/flow/<域>.md` 收域；段存在但收不到域名记 `present` + `[]`，不猜域、不阻断派发）。改造前的历史记录无这两个字段 → `harness-retro` 计「未知」并从带域比例分母剔除（**不回溯**记 `absent`，否则把历史数据算成遗漏），报告显式标注未知条数。

## 按域反查历史契约（domain-history.sh，add-spec-domain-index）

`scripts/harness/domain-history.sh <域>` 是**开工前**查历史契约的入口（与 constraint-digest 一样是脚本不是扩展）：

- **数据来源**：`openspec/specs/*/spec.md` 头部 `<!-- domain: ... -->` → capability 的域归属；`changes/archive/*/specs/<cap>/spec.md` → 历史 change 碰过哪些 capability。**两跳推导，不回填历史 change**（实测 526 个历史 delta 中 488 个＝93% 可推导）。
- **输出五段**：本域 main spec（行数 + 最近变更日期）／ 历史 change 时间线（带「含孤儿 delta」标记）／ flow 红线（直接复用 `constraint-digest.sh --brief --domains`）／ 历史 REMOVED（可能冲突）／ 历史 MODIFIED（可能必须沿用）。**后两段只罗列不断言**——冲突判定仍由人 / review 完成。
- **退出码恒 0**：无命中、未知域都不打断自动化链路（未知域打印 15 词表）。
- **自测**：`bash scripts/harness/domain-history.smoke.sh`（fixture 10 组 case，`DOMAIN_HISTORY_ROOT` 可覆盖仓库根）。
- **用途**：改一个功能前回答「这个域以前定过什么、有没有设计冲突、哪些能力必须沿用」，是 §0.6 review 要点 1.5「旧能力去向表」的机械初稿来源。域 marker 的语法与词表见 [`standard/shared/doc-authoring.md`](../standard/shared/doc-authoring.md)「注册点速查」。

## 约束注入（constraint-injection，自动，管"知道"）

`.pi/extensions/constraint-injection.ts` 按**混合通道**注入约束上下文（harden-constraint-injection-channel 定通道，stage-driven-constraint-injection 定内容形态）。

**注入形态 = 红线层 + 路由清单 + 模型自主 read**（stage-driven-constraint-injection D4）——扩展**不再主动推送约束文档正文**，只给红线句和「去哪读」：

- **稳定层**（system prompt）：**约束索引**（`constraints-index.md` **全篇**注入，不是节选）+ **本阶段路由清单**（相关文档的「路径 + 节名 + 取数方式」，零正文）。快照 key = `阶段族|绑定 change`，同族内换阶段不重建 → 字节恒定 → system prompt 不变则其后 history 前缀缓存不失效（2026-09-17 fix-injection-transition-fingerprint-wipe：指纹 regime ≠ 新快照键才清空，mid-turn 切阶段后同 turn 已投递内容不重投）。
- **动态层**（追加消息 / turn 中途 steer）：**声明域红线层**（阶段首推送达；正文见「注入源」）+ change 级文件（explore-findings / 词汇表，仅 implementation 族）+ 稳定层差异；指纹 diff 驱动，稳态零投递；`session_compact` 后重发一次快照补偿压缩。配置 `channel:"legacy"` 可回退旧的每 turn 全量进 system prompt。

**阶段标识（stage，替代档位 mode，D1/D2）**：

- **载体** = `openspec/changes/<name>/stage.md`（**非 schema 制品**，与 `explore-findings.md` / `human-feedback.md` 同性质；openspec 制品 DAG 不因之改变）头部一条 `<!-- stage: <值> -->` marker。样例见 `openspec/changes/archive/2026-11-19-stage-driven-constraint-injection/stage.md`。
- **取值 6 档单调阶梯**：`explore` → `propose` → `design` → `implement` → `verify` → `archive`。
- **阶段族为派生值**（`explore`/`propose`/`design` → planning，其余 → implementation），MUST NOT 作为独立可写状态；族只服务三处纯布尔判定（快照键、change 级文件注入、mtime 兜底绑定）。
- **三态解析**（`lib/stage.ts` 的 `parseStageMarker` / `readStageFile`，语义对齐 `ui-design-gate.ts` 的 `parseUiStage`）：**missing**（无文件/无 marker）= legacy，不绑定阶段、不阻断任何流程（含归档）；**invalid**（marker 重复或值越界）= 降级不阻断，只记 warn；**ok** = stage 生效。
- **命令与 skill 不决定阶段**：`input` 命令 / `openspec-*` skill 路径只回答「是否允许 mtime 兜底绑定」（implementation 意图才兜底；planning 是新想法语境），阶段恒由绑定 change 的 `stage.md` 派生。
- **绑定修正条件化**且**同 turn 锁定**：read 永不抢绑、当前绑定健康时不抢绑、仅未绑定/绑定 change 消失时兜底；写 `stage.md` 立即刷新阶段（每回合重读，无需重启会话）。

**业务域声明（两处并集，D1 协作契约）**：`proposal.md` 头部 `<!-- constraint-domains: 域, ... -->`（存量位置，保持不变）∪ `stage.md` 头部同名 marker（实现期活口径，补实施过程中新发现的域；**只增不减**——多声明只是多推几行红线，不会漏推）。域名 = `docs/reference/flow/*.md` basename；纯工具链 change 可不写，widget 提示「无域声明」属预期。

**注入源（声明域红线层）**：域文档 `redlineSection` 节（缺省「业务约束与不变量」；域文档目录缺省 `docs/reference/flow`——两者均可由 `.pi/constraint-injection.json` 的 `redlineSection` / `domainDir` 改，见「项目布局配置」节）内**顶层列表项首个加粗红线句逐行** + 细节层 read 指引；提取复用 `lib/constraint-redlines.ts` 的 `extractRedlines`（与 `constraint-digest.sh` 双引同一实现，**禁止第二份正则**）；红线层提取 0 条、低于 `minSectionBytes`（缺省 512B）或约束节缺失 → 回退为**取数指引行**（路径 + 节名 + `constraint-digest.sh` 命令，零正文——整节回退已退役，「正文永不主动推」恒成立）。格式规范见 `standard/shared/doc-authoring.md`「约束节红线句格式」。另有 `pin_finding` 工具持久化探索发现（有活跃 change 落其 `explore-findings.md`，无 change 落 `docs/research/`）。

**退役通道（全局生效，与 stage 是否存在无关，D4 末段）**：

- **关键词通道**：对话关键词命中**不再注入任何正文**，只在路由清单里给基础清单内的条目加「本次会话提及，优先」标注，且仍受**域限定**（仅声明域 ∪ 栈相关文档 ∪ 索引内的命中生效，跨域词不再误拉无关域）——「提到什么词」与「这个 change 需要什么约束」本就是两回事（2026-09-16 已因同类原因关闭 change 文本关键词通道）。
- **JIT 路径通道**：编辑命中 `doc-impact-applies` 标签路径时**不再注入该文档正文**，命中文档（路径 + `section=` 节名）**进本阶段路由清单**引导模型自行 read。路径标签仍是**文件系统事实**（零歧义），只是送达形态从「推正文」改成「给路径」。

**路由清单的数据源（单一职责：配置管选哪些、代码管叫什么）**：

| 层 | 落点 | 内容 |
| --- | --- | --- |
| 选哪些文档 | `.pi/constraint-injection.json` 的 `stages.<stage>.docs`（6 档各一份：`required` 无条件进清单 / `conditional.backend` `conditional.frontend` 按栈命中） | **只写路径**，不写节名 |
| 节名 | `.pi/extensions/lib/stage.ts` 的 `ROUTING_DOC_CATALOG`（path → 节名，含 `ROUTING_UI_CONTRACT_DOCS` / `ROUTING_CODE_DOCS_BY_STACK` / `ROUTING_ACCEPTANCE_DOCS`） | 唯一维护点，未知路径 → 整篇读（fail-open 不丢文档） |
| 无配置兜底 | 同文件 `STAGE_ROUTING_PLAN` + 上述常量 | 临时目录 / 烟测 / 配置未升级时等价装配 |

清单构成（累加式，对齐 spec 表格）：`explore`/`propose` = 索引 + 声明域文档；`design` + UI 契约（`standard/frontend/layout.md`、`interaction.md`）；`implement` + 按栈代码与测试规范（`standard/backend/` 的 code-style/lint/package-layout/testing 或 `standard/frontend/` 的 code-style/lint/testing）；`verify`/`archive` + 验收与归档规范（`standard/shared/` 的 test-design/commit-pr/doc-authoring）。声明域文档的清单行给 `bash scripts/harness/constraint-digest.sh --brief --domains <域>`（红线摘要）+ 细节层 read 指引。

**注入体量对比（改造前实测 vs 改造后量取）**：

| 通道 | 改造前 | 改造后 |
| --- | --- | --- |
| 稳定层 · 索引 | 3.9–4.3K（443 次，max 4 551B） | 5.8KB（`constraints-index.md` 全篇；本次补阶段载体 + 路由清单口径，4552B → 5955B） |
| 稳定层 · 路由清单 | —（无此形态） | **0.7–2.1KB**（实测 2 声明域 + backend 栈：explore 669B / design 953B / implement 1 599B / verify 2 142B） |
| 动态层 · 声明域 | 红线层 3.6–5.1K（878 次，max 9 040B） | 同形态（红线层仍是红线层，未变） |
| 动态层 · 关键词命中整节 | 2.0–4.2K 平均、**max 23 103B**（136 次） | **0**（降级为清单行后缀标注） |
| 动态层 · 编辑路径 JIT 整节 | 2.0–4.2K 平均、**max 27 831B**（918 次） | **0**（降级为清单行路径 + 节名） |
| 稳定层 · mode-base | 3.4–4.3K（348 次，两档同值） | **0**（死配置，与索引重复） |

等价说法的红线层瘦身幅度（同实现量取）：`daily-report` 红线层 8.9KB vs 其约束节全节 55.4KB；`scheduler` 0.9KB vs 7.7KB；`discovery` 3.3KB vs 15.1KB。

- **记账（三本账）**：`constraint.inject`（送达时记，payload 含 `reason`：`index` / `routing` / `declaration` / `change-file` 与 `mode`（**文档形态** `section`/`digest`/`full`，MUST NOT 当档位用））；**`stage.set`**（payload `stage` / `stageFamily` / `boundChange` / `source`：`command`/`skill`/`edit-dir`/`recover`/`inherit`/`fallback`，隐性绑定不存在）；**`constraint.read`**（`read` 工具**成功完成**（tool_execution_end 且非 error）且命中约束文档白名单——flow 顶层 `.md` 与 `standard/**/*.md`——时记，payload 仓库根相对路径 + 当时 `boundChange`；失败/未回执的读取不记；写入失败 MUST NOT 阻断 agent 动作，但 MUST 有告警（否则门禁永远红且无迹可查））。**幂等与补记**：同会话同文档同 change **只记一条**；当既有行 ts 落在该 change 实现期窗外时，再读一次**追加一条新行**（既有行不改不删——事实库除 TTL 清扫与保险丝外不改既有事件），使「按门禁提示重读」成为真能生效的补救动作；无 `implement` 档标记或未绑定 change 时维持纯幂等（无窗口概念）。**窗口起点口径（写侧与读侧逐字等价，两边 MUST 同改）**：① **实例边界** = 该 change 名最近一次 `change.archive` 事件的 ts（同名 change 复用隔离；边界前的阶段行与读账属旧实例，不参与本实例判定）；② **阶段值精确匹配** `implement`/`verify`/`archive`（带空白或非法值不计入）；③ 本实例内存在精确 `implement` 档记录时收窄（起点 = 本实例内 implementation 族最早一条的 ts），否则回退到生命周期起点（`created:` 零点与目录 mtime 取更早者）。写侧 DB-only（`.pi/extensions/lib/harness-log.ts:queryImplWindowStart`），读侧同规则（`scripts/harness/constraint-read-trace.sh` ⑤a）——否则会出现「补记了但脚本仍判窗外」的二次死锁（fix-constraint-read-gate-deadlock）。`mode.set` **已停写**，读方过渡期**双读**（先查 `stage.set`，无则查 `mode.set` 并按 `requirements`→planning、`implementation`→implementation 映射回族；既有行不改写，30 天保留期自然消退，D7）。观测入口 `bash scripts/harness/harness-retro.sh`；事件考古 skill `harness-facts`。
- **读取对账（归档兜底，D6）**：`bash scripts/harness/constraint-read-trace.sh <change-dir>` 逐声明域检查 flow 文档是否被**归属本 change 的成功 read**读过（证据双条件：change 列 = 本 change + 落在实现期窗内；他会话的读取不算证据）——未读 → 退出码 1 并给 `constraint-digest.sh --brief --domains <域>` 取数指引；legacy change（无 `stage.md`）豁免。已接入归档门禁 `spec-gate` 与 `archive-readiness.sh`。**实现期窗起点**：本实例内存在 stage 值精确等于 `implement` 的 `stage.set` 时，收窄到本实例内 implementation 族最早一条的 ts（规划期的读取不算证据）；**没有 `implement` 档标记**（只有 verify/archive，或没有 implementation 族记录）时**不收窄**，起点 = 生命周期起点（`created:` 零点与目录 mtime 取更早者）——否则「归档前才翻 verify」的 change 窗口会缩成几十秒，之前真读过的文档全被判窗外。**同名 change 复用**按实例边界（最近一次 `change.archive` 的 ts）隔离，旧实例的阶段行与读账不参与本实例判定。**终点**按秒比较（同一秒内记的行算窗内，晚于当前秒的行不算证据）。**未读诊断**：输出带本次实现期窗（起点 ~ 终点 + 起点来源）、实例边界、以及每个未读域**不作证据**的既有记账行——按方向分流：早于起点（已收窄时）→「同会话重读会补记新行、旧行不作数」；晚于终点 →「不作数也不补记，请检查系统时间」；属旧实例 →「开新会话重读」。已知边界：只认 `read` 工具事件，用 bash `cat` 读不计（无法可靠归因路径），误报成本 = 补一次 read。
- **生命周期边界**：主会话 `session_compact` → 下一注入时机重发索引 + 路由清单（`pendingSnapshot` 机制）；**无 `before_agent_start` 的子线程 compact 不重发**（该事件在子线程 SDK 不存在，不伪造通道），同文档重复编辑也不重投（去重语义）；同进程 fork / 子线程继承时 `jitDocHits`/`keywordDocHits` 与指纹随 channel 拷贝（用于清单标注，不再携带正文）；reload / resume 会话状态重建 → 阶段从事实库 `stage.set` 恢复（双读 `mode.set`），命中集清零。跨进程子线程靠 `boundChange`+stage 通道继承（D8）。
- **回滚**：本改造无环境变量开关；要回到「推正文」形态需回退 `.pi/extensions/constraint-injection.ts` 与 `.pi/extensions/lib/stage.ts` 的对应版本（历史注入消息不受影响，重载会话后按旧行为走）。`channel:"legacy"` 仍只切通道形态（每 tur

## 用户意图锚定（intent.md + 四道检查，add-intent-pin-checkpoints）

**问题**：计划由 agent 写，用户开工时那句话只留在聊天里；跨会话/压缩后，agent 容易把「探索到的相关面」当成「用户要的范围」。本机制把原话钉进 change 目录，全程可见、可对账。

**制品**：`openspec/changes/<name>/intent.md`（**非 schema 制品**，与 `stage.md` 同性质）四段——`## 原话`（`U<n>` 逐字，机器写）/ `## 目标`（≤3 条 `G<n>`，含「用户复核」列，不放命令与路径）/ `## 不做`（`N<n>`）/ `## 来源`（根因写「无」，接续写「来自 `<change>` 的 `G<n>`」）。`proposal.md` **头部注释区**（与 `ui-impact` 同层）写 `<!-- intent: pinned -->`；正文里的同名注释不算。

**建档摘抄**（`harness-telemetry.ts`）：`openspec new change <name>` **成功回执**配对后，读当前会话 jsonl，取「最后一次成功 `change.archive` 之后」的最近 20 条用户文本（每条前 300 字 + 时间）写模板；会话头有 `parentSessionId`（子线程建档）时回读父会话；`intent.md` 已存在不覆盖，无可读文本写空区 + 原因（给手贴指引，不生成替代原话）。

**全阶段注入（动态层，不是 system prompt）**：意图块是**动态层**条目「🎯 用户意图（intent.md）」，正文只含目标与不做（**≤6 行，不含原话正文**）。**不进稳定层**——system prompt 任何新增字节都进前缀缓存的每次重建基数，意图块信息密度不够付这个价（move-intent-block-to-dynamic-layer）。送达靠既有两条路径：会话内首投一次（按指纹去重，目标与不做未变不重投）+ 阶段切换时动态层全量重置 + `session_compact` 后重发当前有效集合。

**`pin_finding` 的 `goal`**：可选 `G1`–`G9` / `none`（省略=`none`），落盘为标题下一行 `<!-- goal: G1 -->`；全文与 digest 展示里，`none` 与**无标记旧 pin** 都标「未标目标 · 不进 tasks」，不回写历史文件。

**四道检查**（唯一实现 `.pi/extensions/lib/intent.ts`，薄入口 `scripts/harness/intent-check.sh <changeDir> --phase propose|apply|chain|archive [--strict]`，脚本内不写第二套正则）：

| phase | 查什么 | 谁调用 |
| --- | --- | --- |
| `propose` | 文件 / 头部标记 / 至少一条真实 `U<n>` / 1–3 个目标 / 每目标引 U 且复核列是用户能做的动作 | apply 入口、归档（建档时无机检：模板由摘抄生成，整理后由 apply 入口兜底） |
| `apply` | 所有 `## <n>.` 任务节标题带 `→ G<n>`（尾三节也要），一次列全漏标节 | apply 入口 |
| `chain` | 「来源」指向上游 change 时，按名在活跃/归档目录解析并查该 `G<n>` 存在 | 接续入口、apply 入口 |
| `archive` | 一份完整目标对账（`review.md` 的 `## 目标对账` 或 tasks 的 `### 目标对账`，任一份自成完整、不拼两份），逐 G 查「到了/没到」与紧随理由行 | 归档门禁、`archive-readiness.sh` |

**裁决与记账**：`policy.decision`，`policy = "intent-gate"`；原因码 `intent-missing` / `intent-marker-missing` / `intent-quote-missing` / `intent-goal-missing` / `intent-goal-unanchored` / `intent-verify-not-user-side` / `intent-orphan-task` / `intent-chain-unlinked` / `intent-unmet` / `intent-legacy`；检查故障单列 `check-error`（**不伪装成 intent 原因码**）。同会话按 `(change, reasonCode)` 去重提示。退出码：`0` 通过 / `1` 违规 / `2` 无法判定（后者不得当通过或 legacy）。

**legacy 边界**：建档日期**不晚于** `.pi/project.json` 的 `intentGate.cutoverDate`（含当天）时，`propose` / `archive` 的缺项降级为 `intent-legacy` 提醒（退出 0）；`apply` / `chain` 照常判；`--strict` 忽略降级。建档日期三层回退：`.openspec.yaml` 的 `created` → change 目录首个 git 提交日期 → 目录内最早文件 mtime。

**`intent.read`**：意图块**实际送达**某会话时按 `(会话, change 路径)` 去重记一次，payload 只 `path` / `goalCount` / `nonGoalCount`（**不记正文**），保留 30 天。n 全量进 system prompt），不改内容来源。

## 增量质量门禁（quality-gate，自动，管"做到"）

`.pi/extensions/quality-gate.ts` 已挂 `turn_end`，按**会话内增量路由**触发——会话开始时的 git 脏文件进基线不触发，仅本回合新增/变化路径命中后端（`<backend.root>/**.go`，根目录缺省 `backend-go`、读自 `.pi/project.json`，见「项目布局配置」节）才跑该侧配置的命令（Syntopica 是 `golangci-lint`+`go vet`+`go build`+影响包 `go test -short`，经 `scripts/harness/change-scope.sh` 判定，DB 集成测试 -short 下自动 skip），命中前端（`front/` 非 .md）才跑 eslint（带 `--cache --cache-location`；`front/package.json` 的 `pnpm lint` 仍全量供人工/归档用）；命令按配置数组顺序串行。**编译失败短路来自配置、不是引擎**：Syntopica 在后端 lint 上写了 `shortCircuit`——lint 报 `typechecking error` / `[build failed]` 时 vet / build / 影响包测试本回合跳过（不执行、不记账、不提示），下回合照常从第一条开始。

**命令来自哪**：只有 `.pi/project.json` 的 `qualityGate` 一个来源，引擎内没有缺省命令集。这一节缺失或整节非法 → **本仓没有自动门禁**：零命令、零工具链探测、零记账、零锁，会话内提示一次（缺失 `missing-quality-gate` / 非法 `invalid-quality-gate`），没有第二条路径可回。字段与执行方式见「工具链命令集配置」节。

**执行链路按宿主平台分流**（linux-native-dev-environment）：平台三态——`process.platform` 是 win32 走 Windows 原生；非 win32 但 `cmd.exe` 可达走 WSL interop；否则 native（本机 PATH 上的工具，工作目录经 `ExecOptions.cwd` 传入）。判定只做一次、会话内稳定，**不做预探**：interop 模式每回合照常执行，哪条命令真的因 interop 断了，由输出的环境特征（`isInteropFailure`）识别——记 `gate.check` 但不计粘性、不影响分级，链路标注 `（wsl环境）` / `（本机）`。上回合失败未转绿的命令粘性重跑（催修，防"口头修复"漂移）。

**工具链探测短路**（`requires`，harden-gate-native-toolchain 起）：跑某侧门禁前探测该侧 `requires` 在 PATH 可达（Syntopica 是后端 go + golangci-lint 双检、前端 pnpm；`accessSync` 文件扫描非 exec，探测结果会话内缓存；win32 / WSL interop 同样探测——命令来自配置，没有机器专属绝对路径可依赖）；不可达即**整侧跳过**（fail-open，另一侧照常），零 gate.check 假失败。进入短路态首个回合记一条 `policy.decision(fail-open, toolchain-down, target=backend|frontend)` + 一条 steer（非代码问题，恢复方向指向 pi 启动环境 PATH，禁「重启 WSL」类跨系统建议），后续回合边沿触发不重复。兑底：命令输出含 `command not found` 特征的失败（探测后 PATH 内文件被删的窗口期）不进粘性、不按 [回归]/[中间态] 分级，归因环境。背景：2026-09-17 环境迁移当晨 pi 启动环境缺 go，两会话 945 条假失败（占 7 天窗口失败 56%）经粘性放大。

**steer 分级**：失败以 `steer` 消息分级喂回——**[回归]**（上回合尚绿，agent 必须修，不得忽略）与**[中间态]**（从未绿的新代码中间态，agent 若正在推进可继续、回合末复检）；归档前全绿硬要求不变（开发执行规范 §11）。

**记账口径**：成功事件采样记账（会话首条与转绿锚点必记，其后每 5 连续成功记 1 条），失败全量记账。**不跑**前端 typecheck/build 与完整集成测试（不带 -short 的 go test）——这是门禁分层设计（与平台无关），这些仍由 agent 手动跑 + §11 归档门禁兜底（分层全貌见开发执行规范 §4.1）。

**失败报告收敛与并发归因**（attribute-concurrent-gate-noise，spec `gate-failure-reporting`）：

- **指纹递变（边沿触发注入）**：失败以 `(cmd, 归一化失败特征行)` 为指纹去重——**状态没变就闭嘴，状态一变就说话**：首现/指纹变化输出完整块（分级前缀 + tail 30），同指纹持续**零注入**（原单行 `⟳` 摘要与「≥3 回合未修」标记已退役——harness-retro ④段把逐回合提醒判为软提醒失效，41 次/7天并发 warn 重复触发），转绿输出一行 `✓` 收尾并清条目（每失败段至多一次）；状态会话内内存维护（边界清零不跨会话），**粘性重跑语义不变**（门禁不沉默、重跑次数不减，只是不重复注入同样的字节）。红态知情三路兑底（aggregate-concurrent-gate-warns D5）：会话内首次全文 → `bash scripts/harness/gate-status.sh` 随时主动查（只读，见下）→ spec-gate 归档前全绿硬门禁。背景：实测 91% 的失败行是同指纹重复注入，单事故 223 连击。**指纹归一化**（add-foreign-gate-steer-attribution，2026-09-28 实测 23 轮逐字重复轰炸的击穿点修复）：同指纹比较用 `normalizeDiagFingerprint`（剥日志时间戳/IP:port/耗时毫秒/裸耗时/独立数字序列/仓库根前缀；标识符邻接数字如 `e1`/`models2`/`go1.27` 保留——错误文本主体不折叠，宁可多报）；完整块展示与 `gate.check` 记账 diag 保留原文，仅比较路径归一化；归一化确定性（相同输出字节 → 相同指纹）。
- **状态查询入口（spec `gate-status-query`）**：`bash scripts/harness/gate-status.sh` 只读打开 facts 库（`file:…?mode=ro`），窗口函数取每 cmd 最新 `gate.check`，展示红/绿态 + 失败特征摘要（diag 首行截断）+ 时间 + 会话；退出码 0=查询成功（红态也算）、1=库缺失/损坏（stderr 说明）。「最新条目=当前态」的正确性依据是门禁记账协议（转红全量、转绿必记翻转锚点，skill harness-facts）。配套 smoke：`bash scripts/harness/gate-status.smoke.sh`。
- **并发外部归因（三态）**：门禁命令全仓执行，并发共享工作树上别人的半成品会被算到本会话头上（实测 67% 的失败行在 ±30min 内另一 session 报同指纹）。判定只用可机证信号：`mine = 本会话累计触发集 ∪ 绑定 change 归属`，`foreign = 会话启动基线 ∪ 其他 change 归属`（**不依赖本会话是否绑定**——无绑定探索会话同样吸入其他 change 归属，Fix C；累计触发集排除已归属其他 change 的路径——跨会话 diff 噪声不误进 mine，Fix A），失败输出提取路径/包锚点（`lib/failure-classify.ts` 双锚点白名单正则，`syntopica-backend` module 映射 `backend-go/`；**仓库根绝对路径前缀先剥除**——测试日志行的绝对路径与 repo 相对判定集永不命中，Fix B；包锚点 `# <go-package>` / `FAIL <go-package> [` / `vet: file:line` 三形态先映射 `backend-go/<go-package>/` 目录前缀，再与已知归属集（各回合 git 脏文件并集 ∪ 双侧 edit.map 归属）求交展开为**实际文件路径**并入 P——目录前缀精确匹配不上溯、空交不虚构路径保守回退，aggregate-concurrent-gate-warns D3），三态分流（`classifyFailureOwnership`）：`P≠∅ ∧ P∩mine=∅ ∧ P⊆foreign` 降级 `[外部]`——不进粘性、不打 [回归]/[中间态]、一行提示（同指纹会话内至多一行，指纹变化重发），每命中回合记 `policy.decision(warn, foreign-breakage, target=<cmd>)`，gate.check 失败事实照记；`P∩mine≠∅ ∧ P∩foreign≠∅` 降级 `[并发]`（见「混合归属降级」节）；其余（含解析不出/信号缺失）一律回现状按本会话失败（宁可多报不误判外部）。bash 编辑（`sed -i`/`gofmt -w`）不进 edit.map，mine 侧靠累计触发集兜底（非当回合 trigger）。（Fix A/B/C 均为 add-foreign-gate-steer-attribution 2026-09-28 复盘落地，断点定位与实账证据见 `docs/research/harness-gate-steer-attribution/explore-findings.md`）
- **归属可观测与归因降级记账**（add-foreign-gate-steer-attribution）：`gate.check` ok=false 附 `ownership` 四态（`mine`/`foreign`/`mixed` 透传判定结果，`attribution-degraded` = 归因信号缺席/判定异常的保守回退标记；ok=true 与环境故障失败无该键，存量无键事件消费侧判空回退）。归因保守回退**不静默**：判定过程异常 / 失败输出解析不出路径（P=∅）→ 记 `policy.decision(warn, attribution-degraded, target=cmd)`（同 (cmd, 归一化指纹) 会话内至多一条）；基线信号缺席（session_start git 快照失败）且失败无 mine 命中（本可判外部）→ 会话级单发一条；与 gate.check 失败事实不双写（gate.check 记失败本身与 ownership，policy.decision 只记降级原因）。已知残余（research 留痕）：他会话 bash 编辑（不进 edit.map）仍会污染 mine；错误浮出面失败（如 DB migration 破表后测试在无人编辑过的调用点报错——2026-09-28 实账 store_vendor.go 形态）路径归属模型无信号，保守 mine，伤害由指纹归一化抑制兜底（同指纹仅首现一次完整块）。
- **混合归属记账边沿化**：`policy.decision(warn, concurrent-mixed, target=<cmd>)` 与 [并发] 完整块**同一边沿**触发——新指纹（首现/指纹变化/失败段重建）各记一条，同指纹持续回合零注入零记账（每指纹会话内至多一条；指纹变化或转绿后再现作为新失败段可再记，aggregate-concurrent-gate-warns D2；回检指标：7 天计数 41 → ≤10）。`foreign-breakage` 维持每命中回合一条不变。
- **与归档门禁的分工**：本机制在 `turn_end` 实时降嗓；spec-gate 检查⑤'（`concurrent-dirty-tree` warn）在归档时点检查树上归属其他 active change 的未 commit 文件——一个管会话内报告噪声，一个管归档拆 commit 收口，互补不替代。
- suggest 侧配套（spec `doc-impact-gate`「suggest 预勾选输入口径」）：`doc-impact.sh suggest` 预勾选改归属优先（change 名三源解析：`--change` → `PI_SESSION_ID` 查最新 `stage.set.boundChange`（**双读**：无 `stage.set` 行时回退 legacy `mode.set`，stage-driven-constraint-injection D7）→ 空），脏文件三桶分列（本 change/其他 active change/无归属，各桶上限 20 行）不静默过滤，解析不到回退全树 diff 并显式标注，退出码恒 0。

白盒用例缺件提醒和逐 Scenario 对账已退出工作流。旧映射可用于历史检索；新 change 在 verify 阶段记录主路径与已知回归的实际结果。

## 可量化断言声明（quant-claim-gate，自动，warn 观察期）

**动机**：2026-11-27 change `lane-first-recall` 审查 R-11——design.md 声称「查询 MUST 用该表达式才能命中索引」，审查员跑三份 EXPLAIN 全部走 Sort、索引零出现。问题不是判断错，而是**声称了量化结果却没有证据**；同类还有数据口径断言（「矩阵日格 = 该日各桶线索数之和」）从未在生产数据上复算过。

**为什么不做关键词扫描**：关键词靠措辞运气——写「不会拖慢日报」就漏；写成「索引」也会误报。判据必须落在**结构化单元格**上。

**载体**（`design.md`，与 `complexity` / `ui-impact` 同级）：

```markdown
<!-- quant-claims: none -->      ← 本 change 无可量化断言
<!-- quant-claims: declared -->  ← 有，且正文必须有下表
```

```markdown
## 可量化断言

| 类别 | 断言 | 观测值 | 复算方式 | 观测日期 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 性能 | 召回查询命中 halfvec HNSW | 未命中，三份 EXPLAIN 均走 Sort | `EXPLAIN (COSTS) …` | 2026-11-27 | measured |
| 数据 | 矩阵日格 = 该日各桶线索数之和 | 372 = 372（9 条泳道全等） | `scripts/audit/matrix_cell.sql` | 2026-11-26 | measured |
| 性能 | 单次 ANN < 50ms | — | — | — | unmeasured |
```

`状态 ∈ measured / unmeasured / n/a`；`measured` 行**后三列必填**（观测值 / 复算方式 / 观测日期）。

**与既有验证载体的分工**（不得重叠）：

| 载体 | 位置 | 判据性质 |
| --- | --- | --- |
| ① spec Scenario | `specs/**/spec.md` | 行为契约：对所有输入成立 |
| ② Scenario → 测试映射 | `tasks.md` 验证节 | 契约被测试覆盖（`scenario-trace.sh`） |
| ③ 验证命令 | `tasks.md` 验证节 | 跑完即知 PASS/FAIL |
| **④ 可量化断言** | **`design.md`** | **对某一时刻真实数据/真实查询计划的观测（会漂移）** |

判据一句话：**能被一次 `go test` 完整判定的写测试（①②）；不能的（依赖真实数据集 / 真实查询计划 / 采样分布）才进 ④。**

三条反混淆规则（写表时不得违反）：

1. 表内 **SHALL NOT 出现 Scenario 名**——Scenario 只在 `tasks.md` 映射表，避免第二本账。
2. 表内 **SHALL NOT 写门禁命令**（`go build` / `lint` / `go test`）——那是 ③ 的辖区。
3. 断言 **MUST 可比较**（数值 / 计划特征 / 结构判据）；「更快」「无明显开销」这类纯形容词单独出现即视为未声明。

**观察期策略**：当前**只 warn、不 block**；存量活跃 change 不 retrofit，每 `(session, change)` 只提醒一次。累计一个迭代后按 `.pi/harness/events.db` 里 `quant-*` 命中率决定是否转硬 block（同 `check-standards` J 段节奏）。逃生口：`QUANT_CLAIM_GATE=0` 关闭本门禁。

**明示不做**：不扫代码注释 / flow 文档 / proposal（只认 `design.md`）；不判断断言真假（交给 review 复核）；不存数据快照（只存 SQL/命令 + 观测日期）。

## 归档门禁 warn 边沿触发（spec-gate 检查⑤/⑤'，edge-trigger-archive-gate-warns）

归档是「block → 修一项 → 重试」循环，warn 内容在循环内通常不变；spec-gate 检查⑤（验收措辞）与⑤'（并发脏树）的 warn 投递改 per-sessionId 指纹态驱动（与 quality-gate 失败指纹状态机、constraint-injection 指纹 diff 同家族语义）：

- **状态模型**：`warnStates: Map<sessionId, Map<"<change>:<kind>", fp>>`（kind ∈ wording/concurrent），会话内存态、LRU 有界（上限 32，超限淘汰最久未写会话）、无 sessionId 落 `__no-session__` 兜底槽；不跨会话复用、不落盘（新会话首见警告必要）。
- **投递边沿**：首见/指纹变化 → 全量 warn + 记账（同边沿，同指纹会话内至多一条）；同指纹重试 → 零 sendMessage 零记账（console 一行留痕）；上次 warn 过本次转净（⑤零违例 / ⑤' exit 0）→ 一行「已转净/已清零」收尾并删条目；⑤' exit 3 冷启动维持零输出不触碰状态。指纹：⑤' 清单行排序去重后 sha256 前 16 字节（消顺序抖动假 diff）；⑤ 违例文案 join（保留新增关键词排前语义）。
- **重发通道**：`session_compact` 清该会话条目（早先 warning 被摘要掉，重发是正确性要求）；会话边界由键隔离天然清零。内容丢失兜底：`concurrency-status.sh <change>` / `gate-status.sh` 拉模式查询。
- **审计边界（D5）**：`--force` / `SPEC_GATE_BYPASS=1` 豁免、门禁自身异常 fail-open、提取不到 change 名的 warning 不进指纹表，保持每尝试一条（独立动作留痕）；检查①-⑥' block 判定与 `policy.decision(action=block)` 记账零改动。指纹态异常 fail-open：按无状态全量投递 + console.warn，绝不阻断归档。
- **回检指标（归档后 7 天窗口，harness-retro）**：同 `session_id+change` 的 `concurrent-dirty-tree` warn 多条对数 5 → 0；spec-gate warn 计数/7 天 31 → ≤15。

## 子线程通道矩阵

**角色档（2026-11-27 rework-subagent-roles；2026-12-01 add-impl-medium-tier 加中等实现档；2026-12-07 split-review-tiers 拆审查档）**：四角色七档——`explore` / `ui-design`（原型制作与修改）/ `impl-heavy`·`impl-medium`·`impl-light`（实现按**错误的可发现性**分三档：静默错数据 / lint 测试立刻红 / 一眼看出）/ `code-review`·`ui-review`（审查按**判据**分两档：制品+代码+跨模块 / UI 四态+交互+双视口+设计质量+原型契约，允许一次审多个同类模块）。上一轮按开发阶段的六档 `stage-*` 已删除（真实流程是 datamap↔原型、implement↔review 两个循环，阶段不是顺序流水线）。模型降级链在 `.pi/model-chains.json`，429/401/403 `real_name_required` 时主线程按链换派（框架不自动换）。`impl-medium` 钉死在 `.pi/agents/impl-medium.md` 的 frontmatter（`step-5/step-5` + thinking `high`）——frontmatter 是当期运行时**唯一生效层**（`settings.json` 的 `agentOverrides`/`agentOverridesByProvider` 在 pi-web 0.20.0 整包未被引用，属死配置，待另起 change 收拾）；`impl-heavy` 链也耗尽 429 时改派 `impl-medium` 接棒并显式传 `model: step-5/step-5:max`。子线程不注入 AGENTS.md 全文，按角色给最小集。`ui-design-gate` 的白名单为 `explore` / `plan` / `code-review` / `ui-review` / `ui-design`（原型许可期只放行只读档与原型档；impl 三档不在名单内，越界写入照旧被拦）。
（harden-subagent-constraint-channel）

子线程（子代理）能否收到 harness 约束取决于派发通道与模式，实测矩阵（2026-09-18，根因证据链见 `docs/research/subagent-constraint-gap/explore-findings.md`）：

| 通道 × 模式 | 扩展加载 | 约束可达 | 门禁行为 |
| --- | --- | --- | --- |
| pi-web Agent × 项目覆盖三档（`.pi/agents/{general-purpose,explore,plan}.md` 同名覆盖内置档，2026-10-13 上线；general-purpose 已兼实现档职能——implementer 档 2026-11-03 并入退役，见下） | 是（`load_extensions: true`；general-purpose 另开 `codemode: on`） | **是**（constraint-injection 注入 + 阶段/绑定继承 + 事实库记账，探针实测 2026-10-13：codemode/ctx 工具/`<skills>` 节/约束注入块全在；阶段继承 `stage.set source=inherit`） | turn_end 降载：零重命令放行 + `policy.decision(bypass, child-session)` 记账（每会话至多一条，判重以事实库既有记录为准，跨 `/reload` 有效——slim-harness-ledger D1） |
| pi-web Agent × 原型编辑档（`.pi/agents/ui-design.md`，项目自定义档，2026-11-03 新增；只改当前 change 的 `ui-prototype/**` 与 `ui-design.md` 的 Prototype 节） | 是（`load_extensions: true`；codemode + mcp 开） | **是**（constraint-injection 注入 + 阶段/绑定继承 + 事实库记账） | 写侧逐个过 ui-design-gate（经 `edit`/`write` 工具）：当前 change 目录内放行、越界（`front/` 等）block（shell 类通道不在本门禁覆盖范围——既有边界）；合同未就绪时的派发放行并留痕 `ui-dispatch-allowed`（只读档 + 原型档白名单，`lib/ui-design-gate.ts` 的 `UI_DISPATCH_ALLOWED_AGENTS`）；turn_end 降载：同项目覆盖档（child-session bypass） |
| pi-web Agent × 内置档默认值（无项目覆盖时的 pi-web 内置 general-purpose/explore/plan，留作漂移诊断基准） | 否（profile 写死 `codemode:"off"` / `loadSkills:false` / `loadExtensions:false`） | 否（盲区） | 无（扩展不在） |
| pi-subagents × 前台 | 默认否（agent 定义 frontmatter `extensions:` 可显式挂载） | 挂载后可达 | 挂载后同降载语义 |
| pi-subagents × 后台（独立 runner） | 是（ambient 默认加载，`extensions: []` 可覆盖关） | 是 | 同降载语义 |

已知限制（设计裁决见 change design.md D6）：

> **原型编辑档的模型选择**：`ui-design` 档钉死 `zai-coding-cn/glm-5.4`（2026-11-27 起）。要换模型改其 frontmatter 或 `.pi/settings.json` 的 `agentOverrides` 一行——不再靠每次派发手写。

1. **AGENTS.md 不自动进 pi-web 子线程**：`noContextFiles` 恒真（包硬编码）——约束注入补的是 harness 层，项目上下文仍靠派发任务文本（必读文件清单）。
2. **内置档默认是盲区，已由项目覆盖档修复（覆盖可被 pi-web 升级冲掉）**：pi-web 内置三档写死 codemode off / loadSkills false / loadExtensions false；项目以 `.pi/agents/` 同名覆盖档（2026-10-13）开启 codemode/skills/插件，AGENTS.md 仍不注入（限制 1 不可改），覆盖档 addendum 写「开工先自读 AGENTS.md」兑底。pi-web 升级若改 profile 字段名或覆盖机制，子线程会静默退回内置盲区（可观测：事件库三事件消失、探针报告无 codemode/插件）；前台派发须任务文本带红线（编排纪律兑底——取数三步与 brief 模板见《开发执行规范》§0.6 步骤 3；带没带可观测：`subagent.dispatch` 的 `constraintDigest`/`constraintDomains` 字段，见上「派发期红线取数」）。
3. **pi-web 升级漂移依赖点**：profile 字段白名单（snake_case `load_extensions` 等）与扫描目录（`.pi/agents/`）；漂移表现为子线程退化无扩展（事件库三事件消失），可观测。

## 孤儿 dev 进程治理（dev-process-guard）

`.pi/extensions/dev-process-guard.ts` 治理「会话起 dev 服务不杀、进程孤儿化堆积」（2026-09-17 事故取证：`docs/research/orphan-dev-processes/explore-findings.md`）：

- **泄漏类判定（五条件合取）**：cmdline 命中特征（go run 后端 / go-build 编译产物 / pnpm dev / nuxt dev 系 / **agent-browser CLI 及其无头 chromium 的 user-data-dir 窄锚点**）∧ cwd 在仓库内 ∧ 无控制终端（tty_nr=0，豁免用户终端手起的服务）∧ PGID 不在 pidfile 白名单 ∧ 非自身进程组。
- **pidfile 白名单协议**：`scripts/dev/start-dev.sh` 起服务写 `.pi/run/{backend,front}.pgid`（setsid 会话首进程=PGID）；经脚本起的服务是合法长驻，guard 永不杀、stop 端口+pidfile 双路组清（覆盖僵尸栈：端口已释放但进程组存活）。**红线：dev 服务起停必须走 start-dev.sh，手提 nohup setsid 的会在会话结束时被自动清理**。
- **窗口归因**：session_start 记窗口起点（按 sessionId 隔离，子线程只扫自己的窗口）；session_shutdown 只自动清「窗口内」spawn。turn_end 软提醒只覆盖**本会话制造**（`kills>0`，会话结束会被自动清理）——纯窗口外历史残留不 steer、不记 orphan-warn，只在 `historicalOnly` 计数里留痕（slim-harness-ledger D5）；同 pgid 在扩展进程内跨会话只提醒一次（先到者提醒，后来会话静默），升级落地不误杀在用服务。
- **平台与 fail 策略**：仅 Linux /proc 实现，其他平台 no-op；扫描/组杀/记账任一异常逐目标跳过，不阻断会话关闭。

## 无主浏览器栈定时回收（browser-leak-guard.sh，add-browser-leak-guard）

`scripts/harness/browser-leak-guard.sh` + 用户级 `syntopica-browser-leak-guard.timer`（10 分钟周期）补 `dev-process-guard` 的时序缺口：扩展只清「会话窗口内」且只在会话结束，**跨会话累积 / 窗口外无主 / 会话还在但忘了 close** 的 agent-browser 栈没人管——2026-11-13 实测堆了 3 套 39 进程 2.6 GB，压得 swap 满、load 34。

- **只盯浏览器栈，窄锚点**：daemon = cmdline 含 `agent-browser/bin/agent-browser-` 且 environ 带 `AGENT_BROWSER_DAEMON=1`；chromium = daemon 后代里带 `--user-data-dir=/tmp/agent-browser-chrome-` 的那个进程组；session 名从 `/proc/<daemon>/environ` 的 `AGENT_BROWSER_SESSION` 读。用户自起 chromium、后端/前端 dev 服务一律不命中（后者归 dev-process-guard）。
- **安全五条件（合取，缺一即跳过）**：① 年龄 ≥ `--min-age`（默认 1800s = 上游客 daemon 1h idle 自关的一半）；② 本轮两次采样栈内 CPU 时间冻结；③ **跨轮次冻结**（状态文件 `$XDG_RUNTIME_DIR/syntopica-browser-leak-guard/state` 里上轮已见同 `session+starttime+ticks`，首见只记账标 `first-seen`）——纯 1 秒窗分不清「真死」与「LLM 在两次 CLI 调用之间思考」；④ 无活客户端（`AGENT_BROWSER_SESSION` env **或** `--session <名>` argv，且 cmdline 含 `agent-browser`；动手前即时快照重算）；⑤ 进程组非 1/非自身/组首自证（不自证只 kill 单 PID）。
- **回收**：`agent-browser close --session <名>`（15s）→ 复核自退 → TERM 组 → 2s → KILL；进程全退后删 `/tmp/agent-browser-chrome-<uuid>`（前缀/`..`/引用复核）与 `$XDG_RUNTIME_DIR/agent-browser/<session>.*` 残留 socket。默认 dry-run，`--apply` 才动手；`flock` 单实例防定时器与人工并发。
- **账本**：journal（`journalctl --user -u syntopica-browser-leak-guard`）+ 退出码（0 干净/跳过、1 报告模式有可回收或回收失败、2 参数错误）；**不写 events.db**（D7，需要机器可读记账另开 change）。
- **安装/卸载**：`bash scripts/harness/browser-leak-guard.sh --install|--uninstall`（幂等；unit 源文件在 `scripts/harness/systemd/`）。手动排查 **不要**带 `--apply`。

## 派发额度门禁（quota-gate）

`.pi/extensions/quota-gate.ts` 在每次 Agent 派发前自动查目标 provider 剩余额度：GLM/Kimi 查 5h/周窗口（GLM 老套餐仅 5h 窗口，MCP 的 TIME_LIMIT 不参与判定）；DeepSeek 查余额；opencode-go 无 API 直接放行。窗口剩余 <10% 或余额 <¥1 时派发被 **block**。阈值可用环境变量 `QUOTA_GATE_WINDOW_PCT` / `QUOTA_GATE_MIN_BALANCE` 调整；查询失败一律 fail-open 放行。收到 block 后的操作纪律（换 provider 全称重试）见开发执行规范 §0.6「子线程并行派发」。

**已知缺口（2026-12-02 记账，待开 change）**：

1. **派发记账缺降级维度**：`subagent.dispatch` 只记显式传入的 `model`，无 `chainIndex` / 降级触发原因；quota-gate 的 block 只写 `policy.decision{action:block,reasonCode,target}`，**不记窗口重置时间（`resetAt`）**，也不进派发失败视图——结果 retro 算不出「显式指定模型里有多少是真降级」。
2. **降级无 TTL**：一次 block 后主线程会在会话里长期绕开该 provider（实测 2026-12-01 一次 GLM 限额导致连续 13 小时绕开链头，而窗口 222 分钟就重置）。建议拦时落 `provider + resetAt`，重置后在注入/清单里提示「可回链头」，不做自动换回。

根因取证与回检指标见本地研究档 `docs/research/agent-dispatch-model-routing/`（gitignore，仅本机）。

## 测试欠账巡检（test-patrol.sh，脚本 + 事实库记账）

`bash scripts/harness/test-patrol.sh`（change: test-debt-patrol）把全量测试拆成静态分片滚动巡检，堵住「增量门禁只保局部绿、存量红无人记账」的缺口（不跑扩展，按纪律/归档流程调用）：

- **分片枚举**：14 片轮转（后端 8 片：`be-admin`/`be-dataenrichment`/`be-datasources`/`be-discovery`/`be-reader`/`be-tagmanagement`/`be-topicgraph`/`be-skeleton`；前端 6 片：`fe-tags`/`fe-discovery`/`fe-features`（含 feeds）/`fe-core`/`fe-composables`/`fe-components`）+ `be-all`（整片，不入轮转，仅 `--shard` 显式指定）。默认跑「最久未巡优先」一片，`--shards <n>` 连跑 n 片。
- **资源红线**：前端分片固定 `--maxWorkers=2`（且 `pnpm test:unit` 的 filter **不带 `--`**——带 `--` 会吞掉 filter 静默跑全量，见 `standard/frontend/testing.md`）；跑前查 load average >4 或检出并发 build/浏览器自动化 → 只提醒不阻断。
- **`patrol.check` 事件**：每个分片执行完向 `.pi/harness/events.db` 的 `events` 表追加一条，payload 恰为 `{shard, ok, ms, fails[]}`，`change` 列为 NULL（巡检是仓库级活动，不属单个 change），**保留期 30 天**（与 `gate.check` 同级，登记于 `lib/harness-log.ts` 的 `RETENTION_DAYS`）。事件只记流水。
- **`test_debt` 台账（状态数据，不走 TTL）**：同一库内的独立表，登记「非本 change 改坏、不在本次修复范围内」的红测试——`test_id`（后端 `internal/<go-package>::<TestName>` / 前端 `front/<path>::<suite > case>`，整文件级用 `::<file-level>`）、`domain`（= 分片名）、`first_seen`/`last_seen`、`context`（巡检分片名 / 归档 change 名 / 存量摸底）、`status`（`open` → `fixed`｜`waived`，终态保留不物理删除）、`fixed_by`、`waived_reason`/`waived_at`、`note`。`patrol_shard` 表存分片进度（`last_run`/`last_ok`/`last_ms`/`last_fails`/`runs`/`total_fails`）。
- **双账不互写**：事件（TTL 30 天）与台账（持久）各司其职——事件被 TTL 清扫不影响台账记录与状态机。
- **消费**：`--report` 看四类聚合（status 计数 / domain 计数 / open 清单按 `first_seen` 升序 / `last_seen` 超 30 天 stale 提示）+ 分片进度表；`scripts/harness/harness-retro.sh` 报告显示窗口内巡检频次与欠账趋势。纪律（顺手跑一片、归档前看 report、域外红登记后放行）见 `AGENTS.md` 与《开发执行规范》§4.1/§11.4。

## 改进闭环（harness-retro）

`bash scripts/harness/harness-retro.sh`（只读消费事件账本，产出失败聚类六段报告——分母按采样口径还原、`fail-open` 单列为 harness 自身故障；⑦效能看板含 B' 每任务成本子组：窗口内已归档 change × 归因**干净增量** Σcost 的分布与模型/complexity 分桶，双锚点=change.archive 事件 ∪ archive 目录日期前缀，指标键 `m7.task_cost_*`，task-cost-metrics；⑦段另含 E 生命周期面子组（add-retro-lifecycle-rollup）：human-feedback 覆盖（有账/无账/未处置）+ 归因五类跨 change 聚合 + 漏采信号（波次 ≥3 session 且零反馈的 change 名单，清单=活跃+窗口内归档），指标键 `m7.lifecycle_*`——把单 change 体检卡第五段的文件面数据拉进全局定期体检；⑦段 A 组门禁催修时距按 policy 分派解除信号：quality-gate=gate.check 转绿 / ui-design-gate=pass 放行事件 / quota-gate=同 session 后续成功派发 / spec-gate=change.archive，信号缺席样本剔除并披露剔除数——统一用转绿判解除对非 gate 裁决是错配（实测 89 分钟假慢），add-change-lifecycle-retro），配 `--save-baseline`/`--baseline` 把「改一条 harness 规则前后同类事件计数」变成可回检的准 A/B；另提供 `--lifecycle <change>` 单 change 生命周期体检卡（流程规范/UI 工作流/成本卡/健康度四段 + proposal 头注释声明元数据联合，不受 --days 窗口限制；成本卡终值按 (session_id, change) 探索配方归因，与 B' 按会话终归口径并存；UI 工作流放行态双口径：pass 事件直读 / 引入前历史按末 block 推断并标注）；读法与改进项判据（可回检指标 + 观察窗口 + 反 overfit）见 skill `harness-retro`，归档后可选回检流程见开发执行规范 §12.5。

**成本口径（2026-11-29 fix-retro-cost-window）**：一切 `session.rollup` 聚合按相邻快照的**干净增量**（`0≤Δturns≤20 ∧ Δcost≥0 ∧ Δsteps≥0`，无前驱首条需 `turns≤20`），不信单条快照累计值——telemetry 在进程重启时从 jsonl 头重读，pi-web 重启还会换 session_id，终值会带进窗口前历史（实测 3 天报 ¥355、真实 ¥39）。不干净的增量不归因，只在「快照重置」行披露。

## change 终态登记（change-abandon.sh，add-change-lifecycle-retro）

`bash scripts/harness/change-abandon.sh <change-name>` 对「不再推进且不会归档」的 change 直写一条 `change.abandon` 事件（与 `change.archive` 家族对称：payload `{name}`、change 列同名、append-only 不去重、保留期 30 天）：校验 change 存在于 `openspec/changes/` 且未归档（archive 目录存在/误传归档目录名 → 拒绝，终态以归档事实为准），参数非法非零退出零记录（fail-open 不伪造终态）；开库安全对齐 harness-log（application_id 魔数校验，他人库拒绝）。消费侧：`harness-retro --lifecycle` 的终态判定与 ⑦段 B' 幸存者偏差统计把 abandon change 区分为「已放弃」（不占活跃口径，成本单列披露）；同名 archive 与 abandon 并存时以 archive 为准并输出冲突提示。解决「40+ 活跃 change 仅 25 个有下文」的僵尸 change 盲区——放弃也是终态，显式登记后 retro 能算完整分母。

## 定时任务脚本语义（schedule / workflowScript）

`.pi/subagents/schedules/` 的定时任务（`schedule.create`）与 `SubagentWorkflow` 工具**共用「workflow 脚本」这个词，但语义不同**——2026-09-18 凌晨两个 harness 定时任务触发即死（100~240ms 语法错误、零产出）正是踩了这个坑：

| 维度 | `SubagentWorkflow.script` | `subagent.workflowScript`（schedule 用这个） |
| --- | --- | --- |
| 脚本形态 | **模块**：必须 `export const meta = {...}` 开头 | **语句体**：被包进 async 函数执行，`export`/`import` 一律非法，顶层可用 `return` |
| 编排 API | `agent(prompt, opts)` / `phase()` / `parallel()` / `pipeline()` | `runs.run(key, {...})` / `runs.all([...])`；无 `agent()`、无 `phase()` |
| 指定模型 | `model: 'provider/id'` + `effort: 'max'` | `model: 'provider/id:max'`（thinking 走 **model 后缀**；`thinking` 参数仅 `watchdog.configure` 用） |
| 子线程类型 | `agentType: 'delegate'` | `agent: 'delegate'` |

**排错提示会误导**：上述冲突统一回一句 `'import' and 'export' may only appear at the top level`，外加「If task text contains Markdown fences or backticks, use an array joined with "\n"」——后半句是泛化文案，**实测只写 `export const meta` 就能复现同一报错串**。先查 export/import，再怀疑反引号模板字面量。（任务文本仍建议用 `JSON.stringify` 生成的普通字符串而非反引号模板字面量，少一个变量。）

**改脚本 = 删了重建**：schedule 动作只有 `create/list/show/history/pause/resume/run/run-due/delete`，**没有 update**（`pi-subagents/src/shared/types.ts` 的 `SUBAGENT_ACTIONS` 为准）；`show/history/pause/resume/run/delete` 的 `id` 参数要 **8 位 hex id，不是 name**（传 name 报 `Schedule '<name>' not found`）。重建会产生新 id，旧目录连同历史一起消失。

**纪律**：

1. `schedule.create` 前先跑 `{action:"validate", workflowScriptPath}` 过一遍脚本（离线、零成本、不派发）；
2. 定义/历史/事件存 `.pi/subagents/schedules/<id>/`（`schedule.json` / `history.json` / `events.jsonl`）——该目录是**机器本地运行时状态，已 gitignore**，加上 `schedule` 没有 update，脚本本体没有版本控制兜底：正文另存 `.pi/workflows/<name>.js`（命名 workflow 目录，**入库**）作权威副本，`schedule.create` 也可直接用 `workflowScriptPath` 引用它省掉内联。当前两个 harness 定时任务（`harness-retro-analysis` / `harness-lifecycle-doc`）是**内联 + `.pi/workflows/` 副本**形式，两边须同步（仅允许尾换行差异），别养出两份真相；
3. 一次性（`at`）任务跑完后 `nextRunAt` 归零（`manual_satisfied` 对非 interval 触发清空），要再跑得手动 `schedule.run` 或重建；确认已产出后应 `schedule.pause` 掉，防重复触发。

## 变更记录

| 日期 | 变更 | 摘要 | 归档位置 |
| --- | --- | --- | --- |
| 2026-12-04 | fix-constraint-read-gate-deadlock | 归档门禁第七项死锁修复：① 约束读取记账补记——同会话同文档同 change 既有行落在实现期窗外时，再读一次**追加新行**（既有行不改不删，守住「事实库既有事件不可改」红线），让「按提示重读」可生效；② 实现期窗起点回退——没有 `implement` 档标记（只有 verify/archive）时不收窄到归档前的 verify 标记，起点回退生命周期起点；③ **同名 change 复用按实例边界隔离**（最近一次 `change.archive` 的 ts）+ 阶段值精确匹配（写侧与读侧逐字等价）；④ 终点改秒粒度比较；⑤ 未读诊断按「早于起点 / 晚于终点 / 属旧实例」分流，文案与记账语义一致。写侧 `queryImplWindowStart` 与读侧脚本 ⑤a 同口径同改；补记失败有告警 | ../../../openspec/changes/fix-constraint-read-gate-deadlock（待归档） |
| 2026-12-02 | add-intent-pin-checkpoints | 用户意图锚定：`intent.md` 四段制品 + 建档自动摘原话 + 全阶段稳定块 + `pin_finding` 目标标记 + `intent-check.sh` 四道检查（propose/apply/chain/archive）+ `intent-gate` 裁决 + `intent.read` 记账 | `openspec/changes/archive/2026-12-02-add-intent-pin-checkpoints/` |
| 2026-12-01 | migrate-syntopica-gate-to-config | 门禁剩一条路径：删 legacy 命令集、`cmd.exe /C echo ok` 预探与 `interop-down` 记账（interop 故障改由执行输出的环境特征识别，`isInteropFailure` 保留）；`qualityGate` 节缺失 / 整节非法 = 本仓无自动门禁（零命令零探测零记账 + 提示一次 `missing-quality-gate` / `invalid-quality-gate`）；新增命令级 `shortCircuit`（命中后同侧后续命令本回合跳过、不记账不提示）；`parser` 取值 `legacy-gate` → `go-toolchain`（规则不变）；`change-scope.sh --json` 输出键 `testTargets` → `targets` 且每个 target 带显式 `cwd`；Syntopica 自身迁到配置化门禁（`eslint --cache` 替代会话级去缓存）；审查后续（同一 change）：环境故障按**每命令实际路由**判定（`direct`/`cmd` × `native`/`interop`，只有跨 WSL 的 `cmd.exe` 标 `（wsl环境）`）、工具缺失识别补 coreutils `env` 文案、`edit.map` 归属独立于自动门禁、selector target 超时属 warn 不属失败 | ../../../openspec/changes/archive/2026-12-01-migrate-syntopica-gate-to-config/ |
| 2026-11-30 | externalize-toolchain-commands | 门禁命令集外置：`.pi/project.json` 新增可选节 `qualityGate`（两侧 `commands[]` / `trigger` / `requires` / `env` / `parser`）+ `testScopeGuard.adapter`；绞杀者路线——无该节走 legacy 代码路径一行不动，有则按配置执行（命令身份四分离：`id` / 侧 / `label`（账本 `$.cmd`）/ `argv`；执行方式按「文件类型 × 平台」自动选，Windows `.cmd` 垫片经 cmd.exe 独立参数 + 元字符拒绝；选择器 JSON 协议 `{targets:[{cmd,tier,cwd?}]}`；新增 `lib/gate-commands.ts`，`failure-classify` 加 `generic-path` 解析器）。Syntopica 本 change 不迁移。补「工具链命令集配置」节 | ../../../openspec/changes/archive/2026-11-30-externalize-toolchain-commands/ |
| 2026-11-29 | externalize-project-profile | 项目布局配置外置：新增 `.pi/project.json`（stack 根 / ignorePaths）+ `constraint-injection.json` 加 `domainDir` / `redlineSection`；loader `lib/project-profile.ts`；六处门禁改读配置（quality-gate / test-scope-guard / ui-design-gate / failure-classify / edit-map / constraint-injection）；可推导事实（go.mod / repoRoot / openspec schema）不声明；edit-map 忽略判定改 gitignore 为主。行为零变化（现有 smoke 不改断言全绿）。补「项目布局配置」节 | ../../../openspec/changes/externalize-project-profile（待归档） |
| 2026-11-27 | slim-harness-ledger | 事实账簿降噪五件（信噪比/体积，非性能）：① child-session 降载记账降为每会话至多一条（判重以事实库既有记录为准，跨 `/reload` 有效）；② `edit.map` 路径集合未变化时不写（append-only 与「最新一条=完整集合」不变）；③ `session.rollup` 节流抬到每 20 turn 或 token 增量>50%（`final` 终值与 `session_start` 回填不变）；④ 下线 `subagent.complete`（全库 0 条，后台派发锚点从未命中）——子线程成本/终态改由子会话 `session.rollup` 经 `parentSessionId` 归父，dispatch 的 `status` 明确为派发时刻快照；⑤ dev-process-guard 的 turn_end 提醒收窄到本会话制造（pgid 跨会话去重，`orphan-warn` 新增 `historicalOnly`） | ../../../openspec/changes/slim-harness-ledger（待归档） |
| 2026-11-18 | stage-driven-constraint-injection | 约束注入形态换代：**红线层 + 路由清单 + 模型自主 read**（keyword/jit-path 两条整节正文通道退役）;进度真相源从 mode 档位改为 change 目录的 `stage.md`（6 档 stage + 阶段族派生，missing/invalid 降级不阻断）；路由清单数据源 = 配置 `stages.<stage>.docs`（路径）+ `lib/stage.ts` 的 `ROUTING_DOC_CATALOG`（节名）；事实库 `mode.set` → `stage.set`（双读过渡）+ 新增 `constraint.read` 与归档对账 `constraint-read-trace.sh` | ../../../openspec/changes/archive/2026-11-19-stage-driven-constraint-injection |
| 2026-11-15 | add-ui-stage-accounting | ui-design-gate 新增「按路径触发」的 stage 记账通道：`<!-- ui-stage: l0\|skeleton\|interaction\|data\|approved -->` marker + 路径解析 change 身份（绕过只认 implementation 档的盲区）+ l0/skeleton 禁写 `ui-prototype/`（skeleton 另放行 `ui-prototype/skeleton/`）；本阶段只记 `warn`（ui-stage-missing / ui-stage-invalid / ui-stage-scope-out，**不进阻断码九个白名单**），不改任何既有裁决 | ../../../openspec/changes/add-ui-stage-accounting（待归档） |
| 2026-11-13 | add-browser-leak-guard | 新增无主浏览器栈定时回收（脚本 + 用户级 systemd timer，10 分钟）：窄锚点识别 agent-browser daemon/chromium，安全五条件（年龄 1800s / 本轮 CPU 冻结 / 跨轮次冻结 first-seen / 无活客户端含 argv `--session` / 组首自证），优雅 `close --session` 优先，失败降级组杀 + profile/runtime 清理；手动默认 dry-run，`--apply` 仅供定时器 | ../../../openspec/changes/add-browser-leak-guard（待归档） |
| 2026-11-04 | add-dispatch-constraint-digest | 补「派发期红线取数（constraint-digest.sh）」节：派发期红线取数脚本定位（红线提取复用 `.pi/extensions/lib/constraint-redlines.ts` 的 `extractRedlines()`，与 constraint-injection 注入同一实现；`--paths` 反查语义与 `scanAppliesTags` 一致）+ 域清单唯一真相源=flow basename（`keywordDocs`/constraints-index 域表/`doc-impact.sh menu` 是别名或不同轴，禁止混用）+ `subagent.dispatch` 追加 `constraintDigest`/`constraintDomains` 两字段（append-only，历史计「未知」并剔除分母）；配套《开发执行规范》§0.6 步骤 3 三步取数 + brief 模板、AGENTS.md 取数指针 | ../../../openspec/changes/add-dispatch-constraint-digest（待归档） |
| 2026-10-12 | review-task-frontload | review 前移三层：check-tasks-tail.sh 扩展 complex 档 review 任务行判定（proposal 头部 marker 分档 + waived 豁免同检查⑤词表，单一事实源）；openspec-propose/new-change skill 注入 Review 节建档约定；openspec-apply-change skill 入口先跑 check-tasks-tail（缺行实现前暴露）；存量 in-flight complex change 不豁免 | ../../../openspec/changes/review-task-frontload（待归档） |
| 2026-09-28 | add-change-lifecycle-retro | harness-retro 新增 `--lifecycle <change>` 单 change 体检卡（四段 + proposal 声明元数据）；⑦段 A 组催修时距按 policy 分派解除信号（quota 89 分钟假慢修正）；ui-design-gate 放行侧 action=pass 两码（ui-approval-approved / ui-design-satisfied）显式记账；新增 change.abandon 终态事件与 `scripts/harness/change-abandon.sh` 登记脚本（B' 幸存者偏差区分已放弃） | ../../../openspec/changes/add-change-lifecycle-retro（待归档） |
| 2026-09-28 | split-retro-warn-classes | harness-retro ④ 段按情报型白名单（concurrent-mixed / concurrent-dirty-tree / foreign-breakage）拆分纠正型/情报型：失效名单只含纠正型、情报型单列计数不进失效判定；metrics 新增 soft.warn_total_corrective / soft.warn_total_informative / soft.informative_groups（stale_groups 键名不变、语义收窄；本周失效名单 3 组→0 全为口径修正） | ../../../openspec/changes/archive/2026-09-28-split-retro-warn-classes（已归档） |
| 2026-09-19 | tune-quality-gate-concurrency | quality-gate 并发互斥锁（gate.lock O_EXCL+TTL 180s，held 整轮跳过 gate-lock-held 记账）+ 限核（GOMAXPROCS=2 / lint --concurrency=2 / vet-build 串行）+ 失败归属三态化（混合归属 [并发] 降级进粘性不催修，concurrent-mixed 记账） | ../../../openspec/changes/archive/2026-09-19-tune-quality-gate-concurrency |
| 2026-09-19 | harden-archive-readiness | 归档就绪自查聚合入口：check-tasks-tail.sh 从 spec-gate 抽出（尾三节检查单一事实源）+ archive-readiness.sh 四项同口径只读自查 + spec-gate block 文案补自查指引（消除试探式归档重试）；效果回检挂账（7 天后 harness-retro 复测 m7.block_recur_groups ≤2） | ../../../openspec/changes/archive/2026-09-19-harden-archive-readiness |
| 2026-09-18 | attribute-concurrent-gate-noise | quality-gate 失败报告按指纹去重（首现全块/持续单行/未修标记/转绿收尾）+ 并发外部归因（会话启动基线 ∪ 归属集合三向判定，[外部] 不催修不粘性，foreign-breakage 记账）；doc-impact suggest 改归属优先 + 三桶分列（change 名三源解析） | ../../../openspec/changes/archive/2026-09-19-attribute-concurrent-gate-noise |
| 2026-09-18 | harden-subagent-constraint-channel | 补「子线程通道矩阵」节：pi-web/pi-subagents × 前台/后台四象限（扩展加载/约束可达/门禁行为）+ 已知限制三条；implementer 档（load_extensions:true）上线，quality-gate 子线程 turn_end 降载（bypass + child-session 记账） | ../../../openspec/changes/archive/2026-09-18-harden-subagent-constraint-channel |
| 2026-09-18 | —（文档补记） | 补「定时任务脚本语义」节：schedule 的 `workflowScript` 是语句体语义（禁 export/import、用 `runs.run`、thinking 走 model 后缀），两套 script 语义对照 + validate 前置于 create + 改脚本需删重建 + 正文副本归 `.pi/workflows/` | —（纯文档，无 change） |
| 2026-09-17 | dev-process-guard | 新增孤儿 dev 进程治理扩展 dev-process-guard（session_shutdown 自动清窗口内泄漏进程组 / turn_end 软提醒 / agent-browser 残留八模式判定）+ start-dev.sh pidfile 契约（.pi/run/*.pgid 白名单 + 双路 stop + KILL 升级） | ../../../openspec/changes/archive/2026-09-17-dev-process-guard |
