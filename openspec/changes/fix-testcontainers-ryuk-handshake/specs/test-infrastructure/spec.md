## ADDED Requirements

### Requirement: testcontainers 容器回收必须生效

`testutil` MUST 保证 testcontainers 的 Ryuk 回收器完成握手并登记过滤器：测试进程退出后，带 `org.testcontainers=true` 标签的容器 MUST 在 60 s 内被回收；进程异常终止（如 SIGKILL）后同样 MUST 回收。回收 MUST NOT 触及不带该标签的容器（含日常 `syntopica-postgres`）。用户显设置的环境变量 MUST 优先于 `testutil` 的缺省值。`-short` 模式 MUST NOT 启动任何容器。

#### Scenario: 正常退出后回收

- **WHEN** 运行一个需要数据库的集成测试并正常退出
- **THEN** 60 s 内 `docker ps -aq --filter label=org.testcontainers=true` 为空，Ryuk 日志含 `adding filter`

#### Scenario: 异常终止后回收

- **WHEN** 测试运行中对测试进程执行 `kill -9`
- **THEN** 60 s 内带该标签的容器为空，日常 `syntopica-postgres` 仍在运行

#### Scenario: 用户环境变量优先

- **WHEN** 运行前已显式设置 `TESTCONTAINERS_HOST_OVERRIDE`
- **THEN** `testutil` 不覆盖该值
