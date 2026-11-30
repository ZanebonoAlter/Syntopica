## ADDED Requirements

### Requirement: 工具链探测与门禁短路

quality-gate 在 turn_end 执行某侧门禁之前，MUST 先探测该侧所需工具链可执行文件在进程 PATH 上可达。「所需工具链」SHALL 为该侧的 `requires`（为空或省略则该侧不探测、不短路）；`qualityGate` 缺失时无门禁亦无探测。探测 MUST 为文件可达性检查，MUST NOT 依赖执行探测命令的返回码（可执行文件缺失导致的失败与命令真实失败在执行结果上不可区分）。探测结果 MUST 在会话内缓存稳定，MUST NOT 逐回合重判。

工具链不可达时，该侧门禁 MUST 整体跳过（fail-open），不得逐条执行后逐条失败；另一侧（工具链可达侧）的门禁行为 MUST 不受影响。WSL interop 模式下，探测同样 SHALL 按 `cmd.exe` 可达时的 PATHEXT 规则解析工具链可达性（见 `gate-command-config`）。

#### Scenario: PATH 缺 go 时后端门禁整体短路
- **WHEN** native 模式下 turn_end 触发后端门禁，且该侧 `requires` 声明了 `go` 和 `golangci-lint`，其中至少一项不在 PATH 上
- **THEN** 本轮后端门禁命令均不执行，回合正常结束，steer 提示工具链缺失为环境问题及恢复方向；前端门禁（若触发且其 `requires` 均可达）照常执行

#### Scenario: 工具链齐全时门禁行为不变
- **WHEN** native 模式下探测发现全部所需工具链可达
- **THEN** 触发集命中、粘性重跑、采样记账、同侧命令短路、选择器目标预算等既有门禁行为与本防护引入前完全一致

#### Scenario: 探测结果会话内稳定
- **WHEN** 同一会话内多个回合触发门禁探测
- **THEN** 工具链可达性判定结果保持稳定，不逐回合重判、不因单回合抖动在短路/执行间反复切换

#### Scenario: 按 requires 探测
- **WHEN** `qualityGate.sides.backend.requires` 为 `["mvn","java"]` 且 mvn 不可达，`sides.frontend.requires` 为 `["pnpm"]` 且可达
- **THEN** 后端整体短路并记 `toolchain-down`（`target: "backend"`），前端门禁照常执行；`requires` 为空的一侧不做探测

## MODIFIED Requirements

### Requirement: 短路记账与环境提示

工具链短路 MUST 记一条 policy.decision 事件（action=fail-open，reasonCode 为工具链缺失的有界稳定代码），被跳过的门禁命令 MUST NOT 产生 gate.check 失败记账（防止账本连环假失败）。native 模式的 steer 提示 MUST 标注本机原生链路；恢复方向 MUST 指向修复 pi 启动环境的 PATH（工具链安装位置或启动方式）。

#### Scenario: 短路记账一条且零 gate.check

- **WHEN** 某回合因工具链不可达短路门禁
- **THEN** 账本新增一条 fail-open 的 policy.decision 记账，本轮无任何被跳过命令的 gate.check 事件

#### Scenario: 提示文案标注本机链路与恢复方向

- **WHEN** native 模式下工具链短路或工具缺失归因触发 steer 提示
- **THEN** 提示含本机链路标注与「非代码问题」定性，恢复建议指向 pi 启动环境 PATH

## REMOVED Requirements

### Requirement: native 工具链探测与门禁短路
**Reason**: legacy 工具集（go / golangci-lint / pnpm 写死）与「windows 模式不受影响」豁免随 legacy 删除消失；探测在 native 与 WSL interop 模式下都按 requires 进行。
**Migration**: 见本 delta 的 ADDED「工具链探测与门禁短路」。
