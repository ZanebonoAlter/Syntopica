## MODIFIED Requirements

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
