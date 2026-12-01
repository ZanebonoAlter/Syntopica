# harness-hook-resolution Specification

## Purpose

定义 pi harness 在消费方仓库与扩展包之间解析钩子脚本的契约，使调用方可以共享路径校验和预检，同时保持归档门禁与命令选择器各自的失败语义及一致的运行指引。

## Requirements

### Requirement: 脚本基准根与解析顺序

`.pi/project.json` 的 `harness.scripts` SHALL 接受 `{root, from: "repo" | "package", overrides?}`，缺省为 `{root: "scripts/harness", from: "repo"}`，无覆盖项。引擎 SHALL 按以下顺序解析名为 `name` 的钩子：

1. 基准根 SHALL 为调用所在仓库的根：先取 `git rev-parse --show-toplevel`，取不到时回落到调用 cwd。本项目 MUST NOT 从扩展位置另行推导包根。通用解析器 SHALL 保留 `from: "package"` 兼容分支，使用调用方传入的兼容基准根；本项目传入同一仓库根，不依赖独立包。
2. 查找 `overrides[name]`。无覆盖时使用 `{script: name, from: cfg.from}`，相对路径为 `root/name`；有覆盖时使用其 `{script, from}`，`from` 选择解析分支，`script` 是相对于其基准根的完整路径，不再追加默认 `root`。
3. 拼合并规范化路径。用于拼合的相对路径 MUST NOT 是绝对路径，也不得含 `..` 路径段、空白或 shell 元字符；MUST NOT 通过规范化把非法输入变成合法输入。
4. 实际来源为 `package` 时，解析出的脚本路径 MUST 位于该分支的兼容基准根目录内。同名前缀的相邻目录不算基准根内。
5. 预检脚本是否存在。路径非法、逃出兼容基准根、脚本缺失时 SHALL 分别返回 `invalid-script`、`escapes-package`、`missing-script`，MUST NOT 启动脚本或猜测另一处路径。
6. 成功时 SHALL 返回脚本 `path` 与仓库根 `cwd`。调用方执行时 MUST 显式传入该 `cwd`，包括通用兼容分支；需要传给脚本的项目配置 SHALL 通过 argv 传入。

#### Scenario: 缺省解析

- **WHEN** 未配置 `harness.scripts`，从仓库子目录调用存在的钩子 `x.sh`
- **THEN** 路径解析为 `<repoRoot>/scripts/harness/x.sh`，执行显式使用 `cwd = <repoRoot>`

#### Scenario: 取不到 Git 仓库根时使用调用 cwd

- **WHEN** `git rev-parse --show-toplevel` 未取得仓库根，且调用 cwd 下存在缺省布局的钩子 `scripts/harness/x.sh`
- **THEN** 从调用 cwd 解析该钩子，并显式使用同一个 cwd 执行

#### Scenario: 包来源解析到包根

- **WHEN** 通用兼容调用方显式提供 `<compatRoot>`，`harness.scripts` 为 `{root: "scripts/harness", from: "package"}`，且该根下存在 `scripts/harness/x.sh`
- **THEN** 兼容分支解析为 `<compatRoot>/scripts/harness/x.sh`，执行 cwd 仍为仓库根，不推导独立包布局

#### Scenario: 兼容来源使用本仓基准根

- **WHEN** 本项目仍有 `{root: "scripts/harness", from: "package"}` 的旧配置，且仓库中存在 `scripts/harness/x.sh`
- **THEN** 兼容分支将路径解析为 `<repoRoot>/scripts/harness/x.sh`，执行 cwd 仍为仓库根，不读取独立包目录

#### Scenario: 单脚本覆盖改用消费方根

- **WHEN** 通用兼容调用方设置默认来源 `package`，且 `overrides["doc-impact.sh"]` 为 `{script: "scripts/harness/doc-impact.sh", from: "repo"}`
- **THEN** 该脚本从调用所在仓库根下的 `scripts/harness/doc-impact.sh` 取用，不追加默认 `root`；未覆盖的脚本仍用默认来源和 `root`

#### Scenario: 非法相对路径被拒

- **WHEN** 待拼合的 `root` 或 `script` 是绝对路径，或包含 `..` 路径段、空白或 shell 元字符
- **THEN** 解析返回错误，不预检或执行该路径，不把非法输入清理成可执行路径

#### Scenario: 逃逸包根被拒

- **WHEN** `package` 兼容分支的脚本解析结果不在该分支的基准根目录内
- **THEN** 在存在性预检前拒绝该路径，不执行脚本

#### Scenario: 脚本缺失在执行前被拦下

- **WHEN** 路径校验通过，但解析出的脚本不存在
- **THEN** 存在性预检返回缺失错误，脚本未被调用，不产生 `exit 127`

### Requirement: 两条失败语义相反

归档门禁类调用 SHALL **fail-CLOSED**：脚本解析失败或预检缺失时，MUST 显式告警并指出出错脚本以及「检查 `harness.scripts` 配置或脚本是否缺失」；同一问题只提示一次，但该检查 SHALL 判失败，MUST NOT 因提示已发而静默放行。选择器类调用 SHALL **fail-OPEN**：相同类型的失败 SHALL 按 `selector-failed` 处理，本轮跳过该命令、不落 `gate.check`、提示一次，MUST NOT 硬阻断 agent。两条语义 MUST NOT 混用。

#### Scenario: 脚本根配置错误拦截归档

- **WHEN** `harness.scripts.root` 指向错误目录，导致适用归档检查的脚本找不到
- **THEN** 该检查判失败，归档被拦，告警点明出错脚本并指向 `harness.scripts` 配置或脚本缺失，不以 `exit 127` 代替修复指引

#### Scenario: 选择器脚本缺失只跳过该命令

- **WHEN** 选择器脚本在预检中发现缺失
- **THEN** 本轮只跳过该命令，给出一次 `selector-failed` 提示，不写该命令的 `gate.check`，不阻断 agent

### Requirement: 命令模板

注入块、运行提醒和门禁指引中的 harness 命令 SHALL 由 `harness.commands` 的对应模板提供；模板中的 `{scripts}` SHALL 以解析得到的脚本目录替换。未声明对应模板时 SHALL 使用内置模板，在缺省脚本布局下保持原有命令形式。引擎 MUST NOT 先生成含写死路径的文案，再对文案做字符串替换式拼路径。

#### Scenario: 模板缺失使用内置缺省

- **WHEN** 未配置红线取数命令模板，脚本也使用缺省布局
- **THEN** 红线取数指引仍使用内置命令形式 `bash scripts/harness/constraint-digest.sh --brief --domains <域>`

#### Scenario: 注入块与提醒使用同一命令模板

- **WHEN** `harness.scripts` 解析出脚本目录 `tools/hooks`，红线取数模板为 `bash {scripts}/constraint-digest.sh --brief --domains <域>`，注入块和归档提醒均指向 `reading`
- **THEN** 两处均按模板展示 `bash tools/hooks/constraint-digest.sh --brief --domains reading`，不保留写死的 `scripts/harness` 前缀
