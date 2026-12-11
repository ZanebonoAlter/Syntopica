<!-- domain: harness -->

# harness-project-profile Specification

## Purpose

定义 pi harness 引擎读取「项目布局」配置的契约：哪些事实由项目声明、缺省如何回落、前端侧为空意味着什么、哪些事实必须从仓库推导而不得声明——供引擎各门禁与后续 init 脚手架共同遵守。

## Requirements

### Requirement: 项目布局配置的读取与回落

引擎 SHALL 从仓库根 `.pi/project.json` 读取项目布局配置。顶层键限定为 `stack`（侧根为 `stack.backend.root`、`stack.frontend.root`）、`ignorePaths`、`qualityGate`（门禁命令集，见 `gate-command-config`）、`testScopeGuard`（全量测试守卫适配器，见 `gate-command-config`）、`harness` 与 `devProcess`。文件缺失、JSON 非法、字段类型不符或路径取值为绝对路径 / 含 `..` 时，相关字段 SHALL 视同缺失。路径 MUST 先校验再规范化斜杠，不得把非法绝对路径剥成合法相对路径。各类提示 SHALL 保持一次性去重（范围限同一扩展模块实例），MUST NOT 阻断任何工具调用或先占去重位再放弃落账。

- `stack` 缺省见「缺省侧根」，不猜测项目布局。`ignorePaths` 缺省为空数组；非字符串、绝对路径、含 `..` 的元素 SHALL 逐项丢弃并提示，其余合法元素保留。
- `qualityGate` 不内置命令；文件缺失、JSON 非法、该节缺失或整节非法时 SHALL 进入空命令集（见 `gate-command-config`）。`testScopeGuard` 缺省保持既有 `go-test` 适配器。
- `harness` 可选。缺省 `scripts` 为 `{root: "scripts/harness", from: "repo"}`、无覆盖项；缺省 `docs` 为 `{standardDir: "docs/reference/standard", researchDir: "docs/research", constitutionFile: "AGENTS.md"}`。缺省 `commands` 用内置模板并保留既有命令及参数：`bash scripts/harness/archive-readiness.sh <change>`、`bash scripts/harness/concurrency-status.sh <change>`、`bash scripts/harness/constraint-digest.sh --brief --domains <域>`、`bash scripts/harness/test-patrol.sh --register <test_id> --context <change>`、`bash scripts/harness/test-patrol.sh --report`、`bash scripts/harness/router-discipline.sh --excuse "<理由>"`。解析及模板语义见 `harness-hook-resolution`。
- `harness.scripts` 以本仓根为基准。`overrides[name]` SHALL 只覆盖同名脚本，并按其 `{script, from}` 解析。例如 `overrides["doc-impact.sh"] = {script: "tools/hooks/doc-impact.sh", from: "repo"}` 时，仅该脚本改用本仓的 `tools/hooks/doc-impact.sh`，其余脚本仍用配置的默认目录；`from: "package"` 仍按 `harness-hook-resolution` 的通用兼容分支处理。
- `harness.checks` SHALL 为不透明对象，缺省为 `{}`。引擎 SHALL 只校验其为对象（不接受 `null`、数组或标量），对合法对象做深拷贝；不得解释子键、为子键制定 schema 或发出 `unknown-key`，子键由使用它们的脚本解释。
- `devProcess` 可选。缺省 `patterns` 为 `dev-process-guard` 定义的原有八条正则源字符串，顺序和锚定不变；缺省 `pidfiles` 为 `{dir: ".pi/run", names: ["backend.pgid", "front.pgid"]}`；缺省 `startCommand` 为 `bash scripts/dev/start-dev.sh`，清理指引保留其 `stop` 用法。

`harness` SHALL 分别校验脚本根和来源、单脚本覆盖、命令字符串模板、三个文档路径及 `checks` 的对象类型；`devProcess` SHALL 分别校验非空正则字符串数组、pidfile 目录和名称、启动命令字符串。两节中的非法配置 SHALL 逐项丢弃、保留合法项，缺失或不能形成有效值的字段回落到各自缺省。非法项 SHALL 分别触发一次 `invalid-harness` 或 `invalid-dev-process` 提示，MUST NOT 把未声明的可选节当成非法项或把这两个已知键当成未知键。

#### Scenario: 配置文件缺失时的回落

- **WHEN** 仓库中不存在 `.pi/project.json`
- **THEN** 布局侧按「缺省侧根」处理，`ignorePaths` 为空，edit-map 仍按 git 忽略语义判定；依赖有效侧根的路径匹配、归一与判定跳过，其余规则照常；`harness` 与 `devProcess` 应用各自兼容缺省，包括 `harness.checks = {}`
- **AND** 门禁侧进入空命令集（零命令、零探测、零 `gate.check`、零锁）；保留一次 `missing-file` 提示及按 `gate-command-config` 处理的 `missing-quality-gate`，无 `.pi` 时按既有例外不落账

#### Scenario: 非法取值视同缺失

- **WHEN** `.pi/project.json` 中 `stack.backend.root` 为 `../elsewhere` 或 `/abs/path`
- **THEN** 后端根按缺省解析为 `null` 并提示一次，引擎不崩溃、不阻断任何工具调用

#### Scenario: 忽略路径逐元素校验

- **WHEN** `ignorePaths` 为 `["/cache", "../outside", 17, "ok/"]`
- **THEN** 结果为 `["ok"]`，`/cache` 不被剥成 `cache` 后启用，非法元素触发一次提示

#### Scenario: 相对目录写法被规范化

- **WHEN** `stack.backend.root` 为 `./server`
- **THEN** 所有使用项目布局的模块（路径归一、触发判定、Git 路径、约束记账）都使用同一的规范化形式 `server`，不出现「读盘成功但前缀匹配失败」

#### Scenario: 命令集节缺失时只有布局生效

- **WHEN** `.pi/project.json` 只含 `stack` 与 `ignorePaths`
- **THEN** 引擎按声明的布局运行，自动门禁为空（零命令、零探测、零记账、零锁），会话内收到一次「未配置自动门禁」提示；缺少的可选节不触发未知键提示

#### Scenario: 未声明新节时使用兼容缺省

- **WHEN** 配置保留已有布局，但省略 `harness` 与 `devProcess`
- **THEN** 脚本来源、提示命令、文档路径、八条 dev 命令行正则、pidfile 路径和启停指引均与外置前缺省一致，不发 `invalid-harness` 或 `invalid-dev-process`

#### Scenario: 非法 harness 项不影响合法项

- **WHEN** `harness.scripts.from` 不在允许的枚举中，`harness.docs.researchDir` 合法
- **THEN** 仅非法值被丢弃，脚本来源回落到 `repo`，合法的 research 根仍然生效；提示一次 `invalid-harness`

#### Scenario: 检查配置保留不透明子键

- **WHEN** `harness.checks` 是对象，包含嵌套配置及引擎不认识的子键
- **THEN** 保留整个对象的深拷贝，不为 `harness.checks` 或其子键发出 `unknown-key`，脚本仍可按原样解释这些值

#### Scenario: 非对象检查配置回落

- **WHEN** `harness.checks` 为 `null`、数组或标量，且其他 harness 配置合法
- **THEN** 仅 `checks` 回落为 `{}`，其他合法配置保留；提示一次 `invalid-harness`，不将 `checks` 判为未知键

#### Scenario: 非法 devProcess 项不影响合法项

- **WHEN** `devProcess.patterns` 中同时有有效模式和非法项，`devProcess.startCommand` 合法
- **THEN** 非法模式被逐项丢弃，有效模式仍按原顺序使用，启动命令保留；提示一次 `invalid-dev-process`

### Requirement: 前端侧为空的语义

`stack.frontend.root` 为 `null` 或空串 SHALL 表示项目无前端侧：前端路径归一、前端触发判定、前端路径前缀匹配 SHALL 直接跳过（不提示、不阻断）。`stack.backend.root` 不提供空值语义，为空按缺省处理。

#### Scenario: 无前端项目不触发前端门禁
- **WHEN** `stack.frontend.root` 为 `null` 且编辑了任意文件
- **THEN** quality-gate 的前端触发判定为 false，不派发任何前端命令；ui-design-gate 的前端路径前缀匹配不命中

### Requirement: 可推导事实不得声明

以下事实 SHALL 由引擎自行推导，MUST NOT 作为 `.pi/project.json` 字段：Go module 名（读 `<stack.backend.root>/go.mod` 首个 `module` 指令行，按行解析、不跨行读取）、仓库根路径前缀（运行时仓库根）、openspec schema 名（读 `openspec/config.yaml` 顶层 `schema:` 标量，去引号并忽略引号外的行尾注释）。module 名可含多个 `/` 段，路径匹配 MUST 按 `<module>/` 的完整字面边界截尾。配置中出现这些键 SHALL 被忽略并提示一次。推导源读取失败（无 go.mod / 无 config.yaml）时 SHALL 跳过对应的归一或判定并提示一次，MUST NOT 猜测。

工作流 schema 名的唯一仓库级来源 SHALL 为 `openspec/config.yaml` 顶层 `schema:`，MUST NOT 新增任何 schema 声明字段，包括在 `harness` 内重声明。扩展 SHALL 用同一推导值判定 UI 工作流，并以 `--schema` 传给 `check-tasks-tail.sh`、`ui-prototype-check.sh`、`ui-verification-trace.sh`。扩展未推导到 schema 时 SHALL 跳过 UI 工作流判定；三个脚本直接运行且未传 `--schema` 时 SHALL 保留原有 `syntopica-ui` 缺省供兼容调用，扩展 MUST NOT 使用该缺省猜测工作流。

#### Scenario: module 名来自 go.mod

- **WHEN** `<stack.backend.root>/go.mod` 声明 `module example-api`
- **THEN** failure-classify 把 `example-api/internal/foo` 归一为 `<stack.backend.root>/internal/foo`，无需任何配置声明

#### Scenario: 多段 module 名

- **WHEN** `go.mod` 声明 `module example.com/team/api`
- **THEN** `example.com/team/api/internal/foo` 归一为 `<stack.backend.root>/internal/foo`；同前缀但不是 module 边界的路径（如 `example.com/team/apix/...`）不被归一

#### Scenario: schema 名来自 openspec 配置

- **WHEN** `openspec/config.yaml` 的 `schema:` 为 `example-ui`
- **THEN** ui-design-gate 按 `example-ui` 判定新 UI 工作流（非 legacy），无需任何配置声明；门禁调用三个 UI 相关脚本时均传 `--schema example-ui`

#### Scenario: schema 行带行尾注释

- **WHEN** `openspec/config.yaml` 写 `schema: "example-ui" # New UI workflow`
- **THEN** 推导结果为 `example-ui`（去引号、去注释），不把注释当成 schema 值的一部分

#### Scenario: 推导源缺失时不猜

- **WHEN** `<stack.backend.root>/go.mod` 不存在
- **THEN** failure-classify 跳过 module 名归一规则并提示一次，其余归一规则照常生效

#### Scenario: 未推导到 schema 时不判 UI

- **WHEN** `openspec/config.yaml` 无顶层 `schema:`，即使 `.pi/project.json` 另写了 `schema`
- **THEN** 声明字段被忽略，扩展不判定该 change 的 UI 工作流，不拿 `syntopica-ui` 补值，也不借脚本的独立调用缺省触发 UI 检查

### Requirement: 忽略路径以 git 忽略语义为主、声明为辅

edit-map 判定编辑归属时的构建产物忽略 SHALL 采用 git 的忽略语义（`git check-ignore`）：**已被跟踪的文件不受忽略规则影响**，仅未跟踪路径按仓库 .gitignore 模式判定；`.pi/project.json` 的 `ignorePaths` 作为补充，对已跟踪与未跟踪路径一视同仁。批量判定因个别路径无法评估（如越过符号链接）而被 git 中断时 SHALL 退化为逐条判定，无法评估的路径按未忽略处理。git 二进制整体不可用或调用失败时，当前批与后续批 SHALL 一律退化为仅按 `ignorePaths` 忽略（不得沿用失败前的缓存判定）并提示一次。判定缓存 SHALL 在仓库 `.gitignore` 变化时失效。

#### Scenario: 未跟踪的构建产物不计入归属
- **WHEN** 某未跟踪路径命中 .gitignore 规则且不在 `ignorePaths` 中
- **THEN** edit-map 将其判为忽略，与外置前对构建产物目录的处理一致

#### Scenario: 已跟踪文件不因 ignore 规则被排除
- **WHEN** 某已跟踪文件的路径命中 .gitignore 规则（如被宽规则覆盖但已入库的技能、测试、研究目录）
- **THEN** edit-map 不将其判为忽略，仍计入编辑归属——与外置前一致

#### Scenario: 批量判定被个别路径中断
- **WHEN** 一批待判定路径中含 git 无法评估的路径（如位于符号链接之下）导致批量调用以致命错误退出
- **THEN** 该批退化为逐条判定，无法评估的路径按未忽略处理，其余路径的判定结果不受影响；该路径若命中 `ignorePaths` 仍被判为忽略

#### Scenario: git 不可用时的退化
- **WHEN** git 禁止忽略判定调用失败（包括批量整体致命错误与二进制缺失）
- **THEN** 当前批与后续批一律只按 `ignorePaths` 判定（不沿用先前缓存的忽略结果），提示一次，不阻断工具调用

#### Scenario: 判定缓存随规则变化失效
- **WHEN** 同一会话内仓库根的 .gitignore 被修改
- **THEN** 之后的判定重新调用 git，不沿用修改前的缓存结果

### Requirement: 缺省侧根

未声明 `stack` 时，引擎的有效布局 SHALL 为 `backendRoot = null` 且 `frontendRoot = null`，并按既有配置提示规则提示一次 `missing-stack`。任何一侧没有有效根时，消费方 SHALL 跳过该侧的路径匹配、栈信号与侧门禁；MUST NOT 派发该侧命令、探测工具链、写入该侧 `gate.check` 或获取该侧的门禁锁。引擎 MUST NOT 用 `backend-go` 或 `front` 补齐未配置的根。后端根缺失时，全量测试守卫 MUST NOT 因缺失侧根把工具调用误判为后端全量测试。

#### Scenario: stack 缺失时两侧不运行

- **WHEN** 合法的 `.pi/project.json` 声明了 `qualityGate`，但没有 `stack`
- **THEN** 两侧根均为 `null`，不派发侧命令、不探测、不写 `gate.check`、不加门禁锁；按既有去重规则提示一次 `missing-stack`，不猜测原来两个项目目录

#### Scenario: 只声明一侧时不补另一侧

- **WHEN** `stack` 只给出有效的前端根 `web`
- **THEN** 后端根为 `null`，不参加归一或门禁判定；已配置的前端侧继续按 `web` 判定
