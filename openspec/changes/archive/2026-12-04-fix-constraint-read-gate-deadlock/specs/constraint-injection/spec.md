## MODIFIED Requirements

### Requirement: 约束文档读取记账与归档对账

extension SHALL 在 agent `read` 工具调用**成功完成**时（tool_execution_end 且非 error）记录 `constraint.read` 事实库事件，payload 含被读文档的仓库根相对路径与读取时刻所属的 boundChange（可空）；发起即失败（路径拼错/文件不存在）或未回执的读取 MUST NOT 记账。带 offset/limit 的局部读取成功送达内容时同样算读（宽松方向）。

归档对账 SHALL 由独立脚本 `constraint-read-trace.sh <change-dir>` 执行（缺省路径 `scripts/harness/constraint-read-trace.sh`）。归档门禁（`spec-gate`）与归档就绪自查（`archive-readiness.sh`）SHALL 按 `harness-hook-resolution` 调用同一脚本。被认作证据的域文档路径 SHALL 与约束注入共用有效 `domainDir`，由调用方通过参数传入。

对账口径：对该 change 声明的**每一个**业务域，其 flow 文档 SHALL 在该 change 的实现期内被 `read` 过。证据 SHALL 同时满足：① 归属该 change（事件 change 列 = 该 change 名——他会话/未绑定会话的读取不算证据）；② 落在实现期窗内（窗的起点与终点 SHALL 按「实现期窗起点的回退规则」Requirement 计算，终点 = 当前时刻，按秒比较——同一秒内记的读账算窗内，晚于当前秒的行不算证据）。

未读 SHALL 为红项，输出 SHALL 按「未读诊断输出」Requirement 含未读域清单、窗外既有记账行事实与可执行的补救指引；取数指引缺省命令形式为 `bash scripts/harness/constraint-digest.sh --brief --domains <域>`。

legacy change（无 `stage.md`）SHALL 豁免本对账，MUST NOT 因此阻断归档。

#### Scenario: 读过则对账通过

- **WHEN** 某 change 声明域 `daily-report`，事实库存在归属该 change 且落在其实现期窗内的 `constraint.read` 事件（`docs/reference/flow/daily-report.md`）
- **THEN** `constraint-read-trace.sh <change-dir>` 退出码 0

#### Scenario: 未读过则红并给取数指引

- **WHEN** 某 change 声明域 `scheduler`，但事实库无归属该 change 的 `docs/reference/flow/scheduler.md` 成功读取记录
- **THEN** `constraint-read-trace.sh <change-dir>` 退出码 1
- **AND** 输出含域名 `scheduler`、文档路径、以及 `constraint-digest.sh --brief --domains scheduler` 取数指引

#### Scenario: 他会话的读取不算证据

- **WHEN** 某 change 声明域 `daily-report`，而 `daily-report.md` 的 `constraint.read` 事件归属其他 change（change 列不同）
- **THEN** 对该 change 对账仍为红（未读）

#### Scenario: 规划期的读取不算证据

- **WHEN** 某 change 声明域 `daily-report`，该 change 存在 stage 值为 `implement` 的 `stage.set` 记录（窗已收窄），且其 `constraint.read` 事件归属该 change 但 ts 早于该收窄起点
- **THEN** 对该 change 对账仍为红（未读）

#### Scenario: 失败读取不记账

- **WHEN** agent 发起某 flow 文档的 `read` 但执行失败（tool_execution_end 为 error）
- **THEN** 事实库不新增该文档的 `constraint.read` 事件

#### Scenario: legacy change 豁免对账

- **WHEN** 某 change 目录无 `stage.md`（legacy）
- **THEN** `constraint-read-trace.sh <change-dir>` 退出码 0 且输出明示豁免

#### Scenario: 归档门禁接入对账

- **WHEN** agent 执行 `openspec archive <name>` 且对账脚本报红
- **THEN** 归档被阻断，reason 含未读域清单

#### Scenario: 对账按配置后的域路径匹配读取证据

- **WHEN** 有效 `domainDir` 为 `docs/rules`，该 change 声明域 `billing`，并在实现期读过 `docs/rules/billing.md` 且事件归属该 change
- **THEN** 对账识别该事件为有效证据；复用旧域目录下的读取记录不能替代对新路径的读取

## ADDED Requirements

### Requirement: 实现期窗起点的回退规则

实现期窗起点 SHALL 按下列规则计算，且写侧（约束读取记账的补记判据）与读侧（归档对账脚本）SHALL 使用**同一套规则**：

- **实例边界**：该 change 名最近一次 `change.archive` 事件的 ts（同名 change 复用时，边界之前的阶段标记与读账属于旧实例，SHALL NOT 参与本实例的窗口计算）；无归档记录时无边界。
- **收窄条件**：本实例内存在 stage 值**精确等于** `implement` 的 `stage.set` 记录时，起点 = 本实例内 implementation 族（`implement`/`verify`/`archive`）`stage.set` 记录中最早一条的 ts。
- **回退**：无 `implement` 档记录时，起点 = change 生命周期起点（`.openspec.yaml` 的 `created:` 日期 UTC 零点与 change 目录 mtime 取更早者）——SHALL NOT 把窗口收窄到归档前的 `verify`/`archive` 标记时刻。
- 阶段值 SHALL 精确匹配（`implement`/`verify`/`archive`），带空白或非法值 SHALL NOT 计入。

#### Scenario: 只有 verify 档时窗口回退到生命周期起点

- **WHEN** 某 change 声明域 `daily-report`，本实例内只有 stage 值为 `verify` 的 `stage.set` 记录、**没有** stage 值为 `implement` 的记录，且存在归属该 change、ts 晚于生命周期起点的 `constraint.read` 事件
- **THEN** 该事件落在实现期窗内，对账退出码 0
- **AND** 输出明示起点为生命周期起点而非 `verify` 标记时刻

#### Scenario: 有 implement 档时窗口收窄

- **WHEN** 某 change 声明域 `daily-report`，本实例内存在 stage 值为 `implement` 的 `stage.set` 记录
- **THEN** 实现期窗起点 = 本实例内 implementation 族记录中最早一条的 ts

#### Scenario: 同名 change 复用时旧实例记录不参与

- **WHEN** 某 change 名有归档记录，归档后同名 change 重新开工（新的阶段标记与读账 ts 均晚于归档 ts）
- **THEN** 旧实例的阶段标记与读账行 SHALL NOT 参与本实例的窗口起点与证据判定

#### Scenario: 非法阶段值不计入

- **WHEN** 某 change 的 `stage.set` payload 里 stage 值为 ` verify `（带空白）等非精确枚举值
- **THEN** 该行 SHALL NOT 计入 implementation 族，SHALL NOT 触发窗口收窄

### Requirement: 未读诊断输出

未读输出 SHALL 含：① 本次实现期窗（起点 ~ 终点）与起点来源；② 对每个未读域，若事实库存在归属该 change 但落在窗外的 `constraint.read` 行，该行的文档路径与 ts，以及**该行属于「早于起点」还是「晚于终点」**；③ 与记账语义一致的补救指引——早于起点的旧行在该 change 存在 `implement` 档记录时，SHALL 明确「同会话重新 read 会补记一条新行、旧行不作数」；晚于终点的行 SHALL 明示不补记并提示检查系统时间。

补救指引 MUST NOT 指示无效动作（如在记账幂等下无效的重读、或与实际判定矛盾的措辞）。

#### Scenario: 未读诊断区分窗外旧行的时间方向

- **WHEN** 某 change 声明域 `daily-report` 未通过对账，且事实库存在归属该 change、ts 早于实现期窗起点的 `constraint.read` 行
- **THEN** 输出含该文档路径与该行 ts，并明示「早于起点」与「同会话重读会补记新行、旧行不作数」

#### Scenario: 未来行不承诺补记

- **WHEN** 某 change 声明域 `daily-report` 未通过对账，且该 change 的窗外旧行 ts 晚于当前时刻
- **THEN** 输出明示该行晚于当前时刻、不作数也不补记，并提示检查系统时间
- **AND** MUST NOT 声称同会话重读会补记
