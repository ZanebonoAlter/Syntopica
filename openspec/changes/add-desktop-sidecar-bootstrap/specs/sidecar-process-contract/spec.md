## Purpose

定义 Go 服务端作为「被桌面壳托管的进程」的可观察契约：先监听后初始化的两态健康检查、stdout 生命周期事件、随机端口、环回优雅关停端点与父进程死亡自退出。它是壳（desktop-shell）与服务端之间唯一的进程级协议；服务器装法在未启用相关开关时行为不变。

## ADDED Requirements

### Requirement: 先监听后初始化，健康检查两态

服务端 SHALL 在数据库连接建立后立即开始监听，再执行迁移、域初始化与运行时启动。未就绪期间 `GET /health` SHALL 返回 503，响应体含 `state: "degraded"` 与当前阶段名 `stage`；就绪后 SHALL 返回 200，响应体含 `state: "ready"` 并保留既有 `status` / `database` 字段。

#### Scenario: 未就绪时健康检查报 degraded
- **WHEN** 服务端已开始监听但迁移尚未完成
- **THEN** `GET /health` 返回 503，响应体 `state` 为 `degraded` 且 `stage` 标明所处阶段

#### Scenario: 就绪后健康检查通过
- **WHEN** 迁移与运行时启动全部完成
- **THEN** `GET /health` 返回 200，响应体 `state` 为 `ready` 且 `status` 为 `healthy`

### Requirement: 未就绪期间拒绝业务请求

未就绪期间，除 `/health` 与 `/admin/shutdown` 外的任何请求（含静态页面与 `/api`）SHALL 返回 503 并带 `Retry-After: 1`，不执行任何业务逻辑；就绪后恢复正常路由。就绪后若调度器未运行或处于只读模式，状态端点仍按既有约定返回 200 + 空集合，不得以 5xx 表达「无调度器」。

#### Scenario: 未就绪期间 API 与静态页均返回 503
- **WHEN** 服务处于 degraded 且请求 `GET /api/tasks/status` 或 `GET /`
- **THEN** 两者均返回 503 并带 `Retry-After: 1`

#### Scenario: 就绪后无调度器的状态端点仍返回空集合
- **WHEN** 服务已就绪且以不启动调度器的模式运行
- **THEN** `GET /api/tasks/status` 返回 200 与空集合

### Requirement: stdout 生命周期事件

服务端 SHALL 向 stdout 输出单行 JSON 事件：监听成功后输出 `{"event":"listening","port":<实际端口>}`；运行时启动完成后输出 `{"event":"ready","port":<端口>,"stages":{<阶段名>:<毫秒>}}`；关停序列开始与结束时各输出一行 `{"event":"shutdown","step":"start"|"done","reason":"<原因>"}`。每个事件 MUST 独占一行且为合法 JSON；事件行之间允许夹杂其他普通输出，消费方按行解析、忽略非事件行。

#### Scenario: 随机端口经 listening 事件报告
- **WHEN** 以监听地址端口为 0 的方式启动
- **THEN** stdout 出现 `listening` 事件且 `port` 为系统分配的实际端口，随后的 `ready` 事件端口一致

#### Scenario: 事件行与其他输出混排
- **WHEN** 启动过程中 stdout 还打印了配置信息等普通文本
- **THEN** 每个事件仍是独立的一行合法 JSON，按行解析的消费方能正确取到 `listening` 与 `ready`

### Requirement: 监听地址可指定且支持随机端口

服务端 SHALL 支持通过 `SERVER_LISTEN_ADDR`（host:port）指定监听地址，优先于 `SERVER_PORT`；端口为 0 时由系统分配，实际端口经 stdout 事件报告。未设置时 SHALL 保持既有行为（监听 `:<SERVER_PORT>` 全接口）。

#### Scenario: 未配置时行为不变
- **WHEN** 未设置 `SERVER_LISTEN_ADDR` 且 `SERVER_PORT=5100`
- **THEN** 服务端监听 `:5100`，与变更前一致

### Requirement: 环回优雅关停端点

服务端 SHALL 提供 `POST /admin/shutdown`：仅接受来自环回地址（按连接对端地址判定）且 `Content-Type: application/json` 的请求，校验通过后立即返回 `200 {"accepted":true}`，再触发与 SIGTERM 相同的优雅关停序列；该序列 MUST 在同一进程内只执行一次（信号与端点重复触发不双跑）。非环回请求返回 403，非 JSON 请求返回 415，JSON 体非法返回 400。该端点在未就绪期间同样可用。

#### Scenario: 环回 JSON 请求触发优雅关停
- **WHEN** 本机发送 `POST /admin/shutdown`（JSON 体）
- **THEN** 立即收到 `200 {"accepted":true}`，随后进程以退出码 0 结束且关停四步各执行一次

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

### Requirement: 父进程死亡自退出

启动时若设置了 `SYNTOPICA_PARENT_PID`，服务端 SHALL 持续监视自身父进程号，一旦与该值不一致即在数秒内触发优雅关停；未设置时 MUST NOT 监视父进程（服务器装法由 nohup / systemd / 容器拉起，父进程先退属正常）。

#### Scenario: 壳被杀后 sidecar 自行退出
- **WHEN** 以 `SYNTOPICA_PARENT_PID=<壳pid>` 启动后壳被 SIGKILL
- **THEN** 服务端在 3 秒内走优雅关停并退出，系统无残留进程

#### Scenario: 未设置时不监视
- **WHEN** 未设置 `SYNTOPICA_PARENT_PID` 且父 shell 已退出
- **THEN** 服务端继续运行

### Requirement: 服务器装法兼容

未启用上述开关时，服务端对外行为 SHALL 与变更前一致：默认监听地址不变，SIGTERM / SIGINT 关停不变，既有按状态码轮询 `/health` 的脚本在就绪后仍得到 200。

#### Scenario: 既有启动脚本按状态码轮询仍能工作
- **WHEN** 用 `scripts/dev/start-dev.sh` 启动后端
- **THEN** 健康轮询在就绪后拿到 200 并继续后续步骤

#### Scenario: SIGTERM 关停行为不变
- **WHEN** 向服务端发送 SIGTERM
- **THEN** 四步关停序列执行一次并以退出码 0 结束
