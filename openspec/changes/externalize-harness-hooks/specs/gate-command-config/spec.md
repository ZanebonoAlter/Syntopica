## MODIFIED Requirements

### Requirement: 选择器 JSON 协议

命令可声明 `selector` 代替 `argv`：`{adapter:"json-script", script, from?, args?, tier?, timeoutMs?, budgetMs?}`。`script` 为 `from` 指定基准根内的相对路径，`from` 仅取 `repo` 或 `package`，缺省 `repo`，不继承 `harness.scripts.from`。`script` 已带从其基准根起的相对路径，不再拼接 `harness.scripts.root`。引擎 SHALL 复用 `harness-hook-resolution` 的基准根、路径校验与存在性预检协议，以 `bash <解析出的脚本路径> <args...>` 执行，显式传仓库根 cwd（15 秒超时，上限 30000）。`args` 缺省空数组，`tier` 缺省不筛选。

引擎 SHALL 解析标准输出的 JSON `{targets:[{cmd, tier, cwd?}]}`，取 `tier` 匹配项按顺序串行执行；每条 target 以 `bash -c <cmd>` 在 `<repoRoot>/<cwd ?? 侧根>` 执行，其 `label` 为 `cmd` 原文，所属侧为声明它的命令的侧；每条开始前 SHALL 比较 `budgetMs`（缺省 300000）预算，超预算的 target 跳过并提示、不落账。target SHALL 继承所属侧的 `env`；target 的 `cmd` 与任一侧静态 `label` 相同时 MUST 拒绝执行该 target 并提示一次。

选择器路径解析或存在性预检失败、脚本非零退出或 JSON 非法时，SHALL 按 `selector-failed` 提示一次、跳过该命令且不写该命令的 `gate.check`，MUST NOT 回落为任何静态命令或硬阻断 agent。选择器被超时或中止（如 abort）时 SHALL 静默跳过，不记为选择器失败。

#### Scenario: 按 tier 过滤执行
- **WHEN** selector 脚本输出 `{"targets":[{"cmd":"go test -short ./internal/a/...","tier":"domain"},{"cmd":"pnpm lint","tier":"frontend"}]}` 且 `tier` 为 `domain`
- **THEN** 只执行第一条，账本 `$.cmd` 为该 `cmd` 原文，所属侧为后端

#### Scenario: target 撞名被拒绝
- **WHEN** selector 输出的某 target `cmd` 与同侧某静态命令的 `label` 相同
- **THEN** 该 target 不执行、不落 `gate.check`、提示一次；其余 target 照常

#### Scenario: 选择器被中止不记失败
- **WHEN** selector 脚本因 abort 以 143 退出
- **THEN** 跳过该命令，不记 `selector-failed`、不提示

#### Scenario: 选择器失败不猜
- **WHEN** selector 脚本退出码非零或输出不是合法 JSON
- **THEN** 该命令本轮跳过并提示一次，不执行任何替代命令

#### Scenario: 未声明来源仍为仓库相对
- **WHEN** selector 的 `script` 为 `scripts/harness/change-scope.sh`、省略 `from`，即使 `harness.scripts.from` 为 `package`
- **THEN** 仍从仓库根解析该相对路径并预检，显式以仓库根为 cwd 执行，不追加通用钩子的脚本目录前缀

#### Scenario: 包来源脚本在仓库根执行
- **WHEN** selector 声明 `{script:"hooks/change-scope.sh", from:"package"}` 且脚本存在于包内
- **THEN** 执行包根下的脚本，selector cwd 仍为仓库根；它产出的 target cwd 仍按 JSON 协议解释

#### Scenario: 预检失败不阻断选择器所在侧
- **WHEN** selector 声明的脚本在所选基准根下不存在
- **THEN** 不启动脚本，本轮按 `selector-failed` 跳过该命令、提示一次、不写该命令的 `gate.check`，同侧其他命令不受影响
