## MODIFIED Requirements

### Requirement: native 工具链探测与门禁短路

quality-gate 在 turn_end 以 native 模式执行某侧门禁之前，MUST 先探测该侧所需工具链可执行文件在进程 PATH 上可达。「所需工具链」SHALL 定义为：`.pi/project.json` 未声明 `qualityGate`（legacy 命令集）时后端为 go 与 golangci-lint、前端为 pnpm；声明了 `qualityGate` 时为该侧的 `requires`（为空或省略则该侧不探测、不短路）。探测 MUST 为文件可达性检查，MUST NOT 依赖执行探测命令的返回码（可执行文件缺失导致的失败与命令真实失败在执行结果上不可区分）。探测结果 MUST 在会话内缓存稳定，MUST NOT 逐回合重判。

工具链不可达时，该侧门禁 MUST 整体跳过（fail-open），不得逐条执行后逐条失败；另一侧（工具链可达侧）的门禁行为 MUST 不受影响。windows 模式（cmd.exe interop 链路）的既有探测与执行行为 MUST 保持不变；配置化路径（声明了 `qualityGate`）MUST NOT 进入 windows 模式。

#### Scenario: PATH 缺 go 时后端门禁整体短路
- **WHEN** native 模式下 turn_end 触发后端门禁，且探测发现 go 或 golangci-lint 不在 PATH 上
- **THEN** 本轮后端门禁命令均不执行，回合正常结束，steer 提示工具链缺失为环境问题及恢复方向；前端门禁（若触发且 pnpm 可达）照常执行

#### Scenario: 工具链齐全时门禁行为不变
- **WHEN** native 模式下探测发现全部所需工具链可达
- **THEN** 触发集命中、粘性重跑、采样记账、lint 同根因短路、域测试预算等既有门禁行为与本防护引入前完全一致

#### Scenario: 探测结果会话内稳定
- **WHEN** 同一会话内多个回合触发门禁探测
- **THEN** 工具链可达性判定结果保持稳定，不逐回合重判、不因单回合抖动在短路/执行间反复切换

#### Scenario: windows 模式不受影响
- **WHEN** cmd.exe interop 链路下的门禁回合
- **THEN** 沿用既有 interop 健康探测语义，不引入本需求的工具链探测与环境归因

#### Scenario: 配置化路径按 requires 探测
- **WHEN** `qualityGate.sides.backend.requires` 为 `["mvn","java"]` 且 mvn 不可达，`sides.frontend.requires` 为 `["pnpm"]` 且可达
- **THEN** 后端整体短路并记 `toolchain-down`（`target: "backend"`），前端门禁照常执行；`requires` 为空的一侧不做探测
