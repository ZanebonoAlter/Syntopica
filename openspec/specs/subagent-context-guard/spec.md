# subagent-context-guard Specification

<!-- domain: harness -->

## Purpose

让派出去的子线程在上下文涨到阈值时收到一次提醒，自己判断是继续做完还是按交接摘要收尾交回主线程，避免长上下文拖垮质量或被有损压缩糊掉前情。

## Requirements

### Requirement: 子线程上下文超过阈值时提醒一次

系统 SHALL 只在子线程会话里（父子关系可证的会话）监测上下文用量：每轮结束后读取当前上下文 token 数，超过有效阈值且本轮仍有工具结果时，向该子线程投递一条提醒。

有效阈值 SHALL 为配置值与「当前模型上下文窗口 ÷ 2 取整」两者的较小值。

提醒 SHALL 说明当前 token 数与阈值，并给出两条路：剩余工作不多就继续做完；剩余工作还多就按交接摘要模板结束本轮并交回主线程。

提醒 MUST NOT 阻断或中断子线程，MUST NOT 改变任何门禁裁决。

#### Scenario: 子线程超过阈值且还要继续干活

- **WHEN** 子线程某一轮结束时上下文 token 数超过有效阈值，且本轮有工具结果
- **THEN** 系统 SHALL 在下一次模型调用前投递一条提醒，内容含当前 token 数、阈值与「继续做完 / 交接收尾」两条路

#### Scenario: 未超过阈值不提醒

- **WHEN** 子线程某一轮结束时上下文 token 数不超过有效阈值
- **THEN** 系统 MUST NOT 投递提醒

#### Scenario: 主线程不受影响

- **WHEN** 会话不是子线程（无父子关系凭证）
- **THEN** 系统 MUST NOT 投递提醒，也 MUST NOT 记账

#### Scenario: 子线程正在收工时不打扰

- **WHEN** 子线程某一轮结束时上下文超过阈值，但本轮没有工具结果（本轮已是最终回答）
- **THEN** 系统 MUST NOT 投递提醒，MUST NOT 为提醒额外触发一轮模型调用
#### Scenario: token 数暂不可得不误报

- **WHEN** 某轮结束时上下文 token 数暂不可得（如 compaction 之后、下一次模型响应之前）
- **THEN** 系统 MUST NOT 投递提醒

### Requirement: 一个子线程会话至多提醒一次

同一个子线程会话 SHALL 至多收到一次提醒，其整个生命周期内（含压缩之后、扩展重新加载之后、会话被恢复到新进程之后）MUST NOT 再次收到。扩展 SHALL 以会话历史中是否已存在本提醒的条目作为「已提醒」的判据。

扩展拿不到当前会话身份时 MUST NOT 投递提醒。扩展 SHALL 设熔断：同一进程内已投递多条却始终无法在会话历史中确认其落盘时，投递总次数 SHALL 不超过实现给定的上限（缺省 3），之后 MUST NOT 再投递。

#### Scenario: 持续超阈值不重复提醒

- **WHEN** 子线程已被提醒，之后若干轮上下文仍超过阈值且本轮有工具结果
- **THEN** 系统 MUST NOT 再投递提醒，也 MUST NOT 再记账

#### Scenario: 压缩之后不重发

- **WHEN** 子线程被提醒后发生 compaction，随后上下文再次涨过有效阈值且本轮有工具结果
- **THEN** 系统 MUST NOT 再投递提醒

#### Scenario: 重新加载或恢复会话后不重发

- **WHEN** 子线程会话的历史里已有本提醒（如扩展重新加载、或会话被恢复到新进程后继续运行），之后上下文超过有效阈值且本轮有工具结果
- **THEN** 系统 MUST NOT 再投递提醒

#### Scenario: 拿不到会话身份时不发

- **WHEN** 扩展拿不到当前会话的 id
- **THEN** 系统 MUST NOT 投递提醒

#### Scenario: 防风暴熔断

- **WHEN** 同一进程内扩展已投递的提醒条数达到熔断上限，且始终无法在会话历史里确认它们落盘
- **THEN** 之后的轮次 MUST NOT 再投递，总投递次数不超过该上限

### Requirement: 阈值可配置且可关闭

系统 SHALL 从项目 harness 配置读取阈值，缺省为 300000 token。配置值小于或等于 0 时 SHALL 视为关闭（不提醒、不记账）。配置缺失或无法解析时 SHALL 回退缺省值且不影响扩展加载。

#### Scenario: 缺省阈值

- **WHEN** 配置里没有该键
- **THEN** 有效阈值 SHALL 以 300000 参与计算

#### Scenario: 配置为 0 或负数即关闭

- **WHEN** 配置值为 0 或负数
- **THEN** 即使子线程上下文超过阈值且仍有工具结果，系统也 MUST NOT 投递提醒

#### Scenario: 小窗口模型提前触发

- **WHEN** 当前模型上下文窗口为 400000，配置值为 300000
- **THEN** 有效阈值 SHALL 为 200000

#### Scenario: 环境开关整体关闭

- **WHEN** 启动扩展时环境变量 `SUBAGENT_CONTEXT_GUARD` 的值为 `off`
- **THEN** 扩展 SHALL 不注册任何监听

### Requirement: 提醒与记账同步

每次**实际投递**的提醒 SHALL 追加一条 `policy.decision` 事件：`policy` 为 `subagent-context-guard`，`action` 为 `warn`，`reasonCode` 为 `context-high`，`target` 为「当前 token 数/模型窗口」的有界摘要。未投递提醒时 MUST NOT 记账。记账失败 MUST NOT 影响提醒的投递。

复盘报表 SHALL 把 `context-high` 归为情报型：在软提醒段内单列计数，不进入「软提醒失效」判定名单。

#### Scenario: 投递一次记一条

- **WHEN** 系统向某子线程投递提醒
- **THEN** 事件账本 SHALL 新增一条上述形状的 `policy.decision`，事件行的会话列为该子线程会话 id

#### Scenario: 未投递零记录

- **WHEN** 子线程未超过阈值、已提醒过、正在收工或扩展已关闭
- **THEN** 事件账本 MUST NOT 新增 `policy` 为 `subagent-context-guard` 的事件

#### Scenario: 复盘报表按情报型单列

- **WHEN** 复盘窗口内存在 `context-high` 的 warn 事件
- **THEN** 报表软提醒段 SHALL 单列其计数，失效判定名单 MUST NOT 包含它

### Requirement: 扩展故障不影响子线程

扩展内部异常（配置读取、用量查询、投递、记账任一环节）MUST NOT 改变子线程的模型调用与工具执行结果。

#### Scenario: 用量查询抛异常

- **WHEN** 某轮结束时上下文用量查询抛出异常
- **THEN** 该轮 SHALL 正常进入下一次模型调用，仅留下一条警告日志
