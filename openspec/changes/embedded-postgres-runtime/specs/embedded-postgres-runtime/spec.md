# embedded-postgres-runtime 规格增量

## ADDED Requirements

### Requirement: 包内自带数据库运行时

桌面分发包 SHALL 在 `pgsql/` 下携带 PostgreSQL 18.7 与 pgvector 0.8.7 的运行时文件（`bin/`、`lib/`、`share/`），Windows 包 SHALL 额外携带 app-local VC 运行库。用户 MUST NOT 需要预装 PostgreSQL、pgvector 或 Visual C++ 可再发行组件。

#### Scenario: 干净机器首次启动

- **WHEN** 用户在一台没有 PostgreSQL、没有 VC++ 运行库的 Windows 上解压并双击启动
- **THEN** 后端完成初始化、建库与迁移并进入 ready，界面正常打开

#### Scenario: 扩展可用

- **WHEN** 迁移执行 `CREATE EXTENSION IF NOT EXISTS vector`
- **THEN** 成功，且带 `vector` 列的模型（如实体向量）可正常建表与读写

### Requirement: 库来源按显式模式决定

侧车 SHALL 按 `database.mode`（`auto` 默认 / `embedded` / `external`）决定库来源：`external` 只用 DSN；`embedded` 必须用包内库，二进制缺失时启动失败并在错误中给出期望路径；`auto` 在 `DATABASE_DSN` 环境变量非空时用外部库，否则二进制可定位时用包内库，两者都不成立时回落 DSN 默认值并记 Warn。SHALL NOT 以「DSN 是否等于默认串」推断来源。

#### Scenario: 服务器装法不受影响

- **WHEN** 启动环境带 `DATABASE_DSN`（或配置显式 `mode: external`）
- **THEN** 完全不触碰本地数据目录，行为与既有装法一致

#### Scenario: 桌面端无 DSN

- **WHEN** 桌面端启动且没有 `DATABASE_DSN`
- **THEN** 使用包内库，不要求任何数据库参数

#### Scenario: 声称 embedded 却没有二进制

- **WHEN** `mode: embedded` 而 `pgsql/bin/postgres` 不存在
- **THEN** 进程以退出码 1 退出，不静默连本机 5432；退出前发出带 `log_path` 的 `stage` 事件，所指日志记下缺失的二进制路径

### Requirement: 首启初始化幂等

侧车 SHALL 仅以 `pgdata/PG_VERSION` 判定是否已初始化：缺失时执行一次 `initdb`，存在时直接复用。已存在的数据目录 MUST NOT 被自动删除或重建。

#### Scenario: 第二次启动

- **WHEN** 数据目录完整存在
- **THEN** 跳过 initdb，只做启动、建库与迁移

#### Scenario: 上次初始化被中断

- **WHEN** 数据目录存在但没有 `PG_VERSION`
- **THEN** 视为未初始化并重新初始化；若再次失败，保留目录并报出日志路径

### Requirement: 数据与日志落在用户目录

本地库数据 SHALL 落在用户可写目录，优先级 `SYNTOPICA_DATA_DIR` > Windows `%LOCALAPPDATA%\Syntopica` > Unix `~/.syntopica`；布局为 `pgdata/`、`logs/sidecar-YYYYMMDD.log`、`pgpass`（仅当前用户可读）。MUST NOT 使用程序安装目录存放数据。

#### Scenario: 程序目录被覆盖升级

- **WHEN** 用户删除并重新解压程序目录
- **THEN** 既有数据仍在，启动后直接复用

### Requirement: 环回监听与端口重试

PostgreSQL SHALL 只监听 `127.0.0.1`；端口 SHALL 从 `49152–65535` 随机候选并交由 PG 实际绑定，绑定失败时换下一个候选（最多 5 个）。就绪判定 SHALL 同时满足「可建立连接」与「子进程未退出」，等待上限 30 秒。

#### Scenario: 首个候选端口被占用

- **WHEN** 随机选中的端口已被其他进程监听
- **THEN** 自动换端口并最终就绪，日志记录实际端口

### Requirement: 优雅停止与残留恢复

正常关停 SHALL 在既有四步关停序列之后执行：关闭连接池 → `pg_ctl stop -m fast -w`（上限 12s）→ 超时降级 `-m immediate`（上限 5s）。启动前 SHALL 检查 `pgdata/postmaster.pid`：PID 存活且指向本项目二进制时先 `immediate` 清场再启动；PID 存活但不属于本项目二进制时 SHALL 拒绝处理并报错退出，MUST NOT 停止或删除它。启动中途失败时的清理 SHALL 只停止本次启动亲自拉起、或经 PID 校验确认归属的数据库。`pg_ctl start` 等待被取消或超时、未报成功但 postmaster 已经起来时，边车 SHALL 按 `postmaster.pid` 校验归属、认领进程，并在失败清理时停掉它。

#### Scenario: 上次被强制结束

- **WHEN** 上次运行被任务管理器/`kill -9` 强杀，数据目录留有存活的 `postmaster.pid`
- **THEN** 本次启动自动清场并恢复，不要求用户手工删文件

#### Scenario: pid 文件指向别的进程

- **WHEN** `postmaster.pid` 里记的 PID 还活着，但不是本项目二进制的 postgres
- **THEN** 启动报错退出并指出该 PID，既不停它也不删 pid 文件

#### Scenario: 启动中途失败不留也不误停

- **WHEN** 本次拉起的数据库在就绪前失败（如端口冲突重试用尽）
- **THEN** 只停止本次拉起的那一份；拿不到数据目录锁或拒绝陌生 PID 的场合不发出任何停库命令

#### Scenario: pg_ctl 等待未成功但 postmaster 已起

- **WHEN** `pg_ctl start -w` 等待中被取消或超时，`postmaster.pid` 指向本包仍在运行的 postmaster
- **THEN** 边车认领该进程并在退出前停库，不留下本次拉起的 postgres 进程

#### Scenario: 正常关窗

- **WHEN** 用户关闭最后一个窗口
- **THEN** 连接池先关、PG 随后停止，系统中不残留 postgres 进程

### Requirement: 初始化进度可观测

`/health` SHALL 在未就绪期返回 503 且带 `status=starting`、`stage`（`pg_initdb` / `pg_start` / `pg_database` / `migrate`）与 `stage_elapsed_ms`；就绪后返回 200 且带 `status=ready`、`database=connected`、`pg=embedded|external`。阶段取值 MUST 稳定可枚举，前端可按值展示文案。

#### Scenario: 首启期间轮询健康

- **WHEN** 前端在后端 initdb 期间轮询 `/health`
- **THEN** 收到 503 + `status=starting` + 当前阶段，并据此显示进度而不是错误页

### Requirement: 秘密不外泄

数据库口令与完整 DSN MUST NOT 出现在日志、stdout 生命周期事件或错误信息中；日志只允许出现端口、库名与数据目录路径。

#### Scenario: 启动失败打印诊断

- **WHEN** PG 启动失败并输出错误
- **THEN** 错误与日志中不包含口令或完整 DSN
