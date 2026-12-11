## MODIFIED Requirements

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
