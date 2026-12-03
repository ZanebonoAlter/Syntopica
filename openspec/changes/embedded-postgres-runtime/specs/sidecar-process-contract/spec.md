# sidecar-process-contract 规格增量

## MODIFIED Requirements

### Requirement: 先监听后初始化，健康检查两态

服务端 SHALL 在执行迁移、域初始化与运行时启动之前开始监听。外部库模式下 SHALL 先建立数据库连接再监听（连库失败则不监听、非零退出）；包内库模式下数据库此时还不存在，SHALL 先监听，再初始化并启动本地数据库，连上之后走同一套迁移与启动流程。

未就绪期间 `GET /health` SHALL 返回 503，响应体含 `status: "starting"`、`state: "degraded"`、当前阶段名 `stage` 与该阶段已持续的毫秒数 `stage_elapsed_ms`；数据库连上之前 MUST NOT 带 `database` 字段。就绪后 SHALL 返回 200，响应体含 `status: "ready"`、`state: "ready"`、`database: "connected"`，以及 `pg: "embedded"|"external"` 标明库的来源。

#### Scenario: 未就绪时健康检查报 degraded

- **WHEN** 外部库模式下服务端已开始监听但迁移尚未完成
- **THEN** `GET /health` 返回 503，响应体 `status` 为 `starting`、`state` 为 `degraded`、`pg` 为 `external` 且 `stage` 标明所处阶段

#### Scenario: 包内库首启期间健康检查报初始化阶段

- **WHEN** 首次启动，本地数据库还在初始化
- **THEN** `GET /health` 返回 503，响应体 `status` 为 `starting`、`stage` 为 `pg_initdb`、`pg` 为 `embedded`，且没有 `database` 字段

#### Scenario: 就绪后健康检查通过

- **WHEN** 迁移与运行时启动全部完成
- **THEN** `GET /health` 返回 200，响应体 `status` 与 `state` 均为 `ready`、`database` 为 `connected`

### Requirement: 未就绪期间拒绝业务请求

未就绪期间，`/health` 与 `/admin/shutdown` 始终可用；页面与静态资源的只读请求（GET / HEAD 且路径不在 `/api` 下）SHALL 正常响应，让前端能在初始化期间显示启动屏；其余请求（`/api` 下任意方法，以及任何写请求）SHALL 返回 503 并带 `Retry-After: 1` 与 JSON 体 `error: "starting"`、`stage`，不执行任何业务逻辑。就绪后恢复正常路由。就绪后若调度器未运行或处于只读模式，状态端点仍按既有约定返回 200 + 空集合，不得以 5xx 表达「无调度器」。

#### Scenario: 未就绪期间 API 返回 503 而页面可打开

- **WHEN** 服务处于 degraded 且请求 `GET /api/tasks/status` 与 `GET /`
- **THEN** 前者返回 503 并带 `Retry-After: 1`，后者返回页面

#### Scenario: 未就绪期间写请求被拒绝

- **WHEN** 服务处于 degraded 且以 POST 请求任意路径
- **THEN** 返回 503 并带 `Retry-After: 1`，不执行任何业务逻辑

#### Scenario: 就绪后无调度器的状态端点仍返回空集合

- **WHEN** 服务已就绪且以不启动调度器的模式运行
- **THEN** `GET /api/tasks/status` 返回 200 与空集合

### Requirement: stdout 生命周期事件

服务端 SHALL 向 stdout 输出单行 JSON 事件：监听成功后输出 `{"event":"listening","port":<实际端口>}`；运行时启动完成后输出 `{"event":"ready","port":<端口>,"stages":{<阶段名>:<毫秒>}}`；关停序列开始与结束时各输出一行 `{"event":"shutdown","step":"start"|"done","reason":"<原因>"}`。尝试使用包内库时，打开边车日志后、查找 pgsql 和开始监听之前 SHALL 先输出一行 `{"event":"stage","stage":"pg_initdb","log_path":"<边车日志路径>"}`，即使 pgsql 缺失，壳也能指到日志；`listening` 与 `ready` 之间每进入一个新阶段 SHALL 再输出一行同样的 `stage` 事件，阶段依次为 `pg_initdb`、`pg_start`、`pg_database`、`migrate`；同一阶段持续期间每 15 秒 SHALL 重复输出一次当前阶段，供壳续期等待；`ready` 之后 MUST NOT 再输出 `stage` 事件。每个事件 MUST 独占一行且为合法 JSON；事件行之间允许夹杂其他普通输出，消费方按行解析、忽略非事件行。事件中 MUST NOT 出现数据库口令或完整 DSN。

#### Scenario: 随机端口经 listening 事件报告

- **WHEN** 以监听地址端口为 0 的方式启动
- **THEN** stdout 出现 `listening` 事件且 `port` 为系统分配的实际端口，随后的 `ready` 事件端口一致

#### Scenario: 包内库首启的阶段事件

- **WHEN** 以 `database.mode=embedded` 首次启动
- **THEN** `listening` 之前先出现一条带 `log_path` 的 `stage` 事件；`listening` 之后依次出现 `stage` 为 `pg_initdb`、`pg_start`、`pg_database`、`migrate` 的事件，最后是 `ready`；每条 `stage` 事件都带 `log_path`，指向数据目录下的边车日志

#### Scenario: 事件行与其他输出混排

- **WHEN** 启动过程中 stdout 还打印了配置信息等普通文本
- **THEN** 每个事件仍是独立的一行合法 JSON，按行解析的消费方能正确取到 `listening` 与 `ready`

### Requirement: 环回优雅关停端点

服务端 SHALL 提供 `POST /admin/shutdown`：仅接受来自环回地址（按连接对端地址判定）且 `Content-Type: application/json` 的请求，校验通过后立即返回 `200 {"accepted":true}`，再触发与 SIGTERM 相同的优雅关停序列；该序列 MUST 在同一进程内只执行一次（信号与端点重复触发不双跑）。非环回请求返回 403，非 JSON 请求返回 415，JSON 体非法返回 400。该端点在未就绪期间同样可用，包括本地数据库还在初始化的时候。

#### Scenario: 环回 JSON 请求触发优雅关停

- **WHEN** 本机发送 `POST /admin/shutdown`（JSON 体）
- **THEN** 立即收到 `200 {"accepted":true}`，随后进程以退出码 0 结束且关停各步执行一次

#### Scenario: 非环回请求被拒绝

- **WHEN** 从局域网另一台机器发送 `POST /admin/shutdown`
- **THEN** 返回 403，服务继续运行

#### Scenario: 非 JSON 请求被拒绝

- **WHEN** 本机以 `text/plain` 发送 `POST /admin/shutdown`
- **THEN** 返回 415，服务继续运行

#### Scenario: 重复关停请求幂等

- **WHEN** 连续两次发送关停请求，且期间再收到 SIGTERM
- **THEN** 关停序列只执行一次，进程正常退出

#### Scenario: 未就绪期间也可关停

- **WHEN** 服务处于 degraded（迁移尚未完成）时发送环回 JSON 关停请求
- **THEN** 请求不被就绪门拦截，返回 200 且进程退出

#### Scenario: 本地数据库初始化期间关停

- **WHEN** 首次启动、本地数据库还在初始化时发送环回 JSON 关停请求
- **THEN** 返回 200，进程以退出码 0 退出且不输出 `ready`；清理只针对本次启动亲自拉起或校验过归属的数据库，不会停掉别的实例的库

### Requirement: 父进程死亡自退出

桌面壳拉起边车时 SHALL 把边车的 stdin 接成管道，并将自己的进程号写入 `SYNTOPICA_PARENT_PID` 环境变量。边车的 stdin 是命名管道、且该变量为正整数时，读到 EOF SHALL 触发优雅关停（`reason=parent-exited`）。Unix 上 SHALL 保留父进程号比较：发现与 `SYNTOPICA_PARENT_PID` 不一致时也触发优雅关停；Windows 上父进程号不随父进程死亡而改变，只能靠管道。未设置该变量时 MUST NOT 监视；stdin 不是管道时 MUST NOT 监视 stdin。

#### Scenario: 壳被杀后 sidecar 自行退出

- **WHEN** Unix 上壳设好 `SYNTOPICA_PARENT_PID` 并拉起边车后被 SIGKILL
- **THEN** 边车在 3 秒内走优雅关停并退出，系统无残留进程

#### Scenario: Windows 上壳被结束

- **WHEN** 用户在任务管理器结束 Windows 桌面壳，边车 stdin 管道的写端关闭
- **THEN** 边车数秒内触发优雅关停并停掉本次的包内库，系统不残留 postgres 进程

#### Scenario: 未设置时不监视

- **WHEN** 服务器装法未设置 `SYNTOPICA_PARENT_PID` 且父 shell 已退出
- **THEN** 服务端继续运行
