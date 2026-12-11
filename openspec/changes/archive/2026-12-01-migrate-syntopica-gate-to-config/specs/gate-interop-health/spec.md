## MODIFIED Requirements

### Requirement: 环境故障识别与失败粘性豁免

在 WSL interop 模式（非 win32 宿主上 `cmd.exe` 可达）下执行门禁时，门禁命令执行失败 MUST 识别输出中的 interop 故障特征（UtilAcceptVsock / WSL ERROR 类 stderr 噪声）。命中环境故障特征的失败 MUST NOT 计入失败粘性集合（即下回合不得因此重跑该命令），且 steer 消息 MUST 归因为环境问题而非代码回归；未命中特征的失败维持既有粘性与 [回归]/[中间态] 分级语义不变。native 模式下不存在跨系统链路，MUST NOT 将命令输出误判为 interop 环境故障；仅命中这些 interop 特征的失败仍按真实代码失败处理。

#### Scenario: 环境故障失败不触发粘性重跑

- **WHEN** WSL interop 模式下某门禁命令执行中途发生 interop 故障，diag 含 UtilAcceptVsock 特征
- **THEN** 该命令失败记 `gate.check` 但不进入粘性集合，下回合纯对话时不重跑该命令，steer 归因为 interop 环境故障

#### Scenario: 真实代码失败保持既有语义

- **WHEN** 门禁命令失败且 diag 不含环境故障特征（如编译错误、lint 发现、测试失败）
- **THEN** 维持既有行为：计入粘性集合、下回合重跑催修、按 [回归]/[中间态] 分级 steer

#### Scenario: native 模式失败一律按代码问题归因

- **WHEN** native 模式下门禁命令失败且输出恰含与 interop 故障特征相同的字符串
- **THEN** 该失败仍按真实代码失败处理（进粘性集合、分级 steer），不标注为环境故障、不建议重启任何跨系统运行时

### Requirement: cmd 链路失败提示显式标注执行链路

门禁命令失败时，其 steer 提示 MUST 显式标注执行链路，标注 MUST 与实际执行方式一致：在 WSL interop 模式（非 win32 宿主上 `cmd.exe` 可达）下经 `cmd.exe` 执行的标注为跨系统链路 `(wsl环境)`，native 模式执行的标注为本机原生链路 `(本机)`。标注不得弱化或掩盖真实代码失败的修复义务；native 模式的环境故障文案 MUST NOT 出现「重启 WSL」之类的跨系统恢复建议。

#### Scenario: 后端门禁失败提示含链路标注

- **WHEN** WSL interop 模式下任一经 `cmd.exe` 执行的门禁命令失败并产生 steer 提示
- **THEN** 提示中含 `(wsl环境)` 链路标注，表明该检查经跨系统 interop 执行，存在环境故障可能

#### Scenario: native 模式失败提示标注本机链路

- **WHEN** native 模式下某门禁命令失败并产生 steer 提示
- **THEN** 提示标注为本机原生执行 `(本机)`，不出现 `wsl环境` 字样与跨系统恢复建议

#### Scenario: 环境故障归因与链路标注同时呈现

- **WHEN** WSL interop 模式下门禁命令失败，且执行输出命中 interop 环境故障特征
- **THEN** steer 明确提示为 interop 环境故障、非代码问题、含恢复建议，并保留 `(wsl环境)` 链路标注

## REMOVED Requirements

### Requirement: interop 探测与门禁短路

**Reason**: 每回合 `cmd.exe /C echo ok` 预探是 legacy 命令集的产物，配置化门禁不做预探；interop 故障由执行输出的环境特征识别，见「环境故障识别与失败粘性豁免」。

**Migration**: 无替代预探或整轮短路行为；停止记 `interop-down`，复盘口径不再包含该 reasonCode。
