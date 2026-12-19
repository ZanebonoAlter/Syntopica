# backend-architecture-gates Specification

## Purpose

TBD - created by archiving change backend-architecture-gates. Update Purpose after archive.

## Requirements

### Requirement: 跨域深路径 import 全覆盖

业务域之间 SHALL 只 import 对方 root 门面包；对方的 `handler/service/repository/models` 四层子包**和**自定义子包（`datasources/wiring`、`reader/search`、`discovery/models`、`admin/scheduler`）MUST 全部在 depguard deny 列表内。

#### Scenario: 自定义子包被拦
- **WHEN** 在 `internal/reader/service/` 下某文件 import `syntopica-backend/internal/tagmanagement/service/core` 或 `syntopica-backend/internal/reader/search` 之外的任一他域子包
- **THEN** `golangci-lint run` 对该文件报 depguard 错误

#### Scenario: 存量豁免留痕
- **WHEN** 查看 6 处存量漏网 import 的调用方文件
- **THEN** 每处有 `//nolint:depguard` 注释，注释含 `backend-architecture-gates` 与解除条件（对应的 B 档项）

#### Scenario: 测试文件仍豁免
- **WHEN** 测试文件 import 他域深路径
- **THEN** depguard 不报错（`!$test` 维持）

### Requirement: handler 不直接访问数据库

`internal/*/handler/**` 非 `_test` 文件 MUST NOT 出现 `database.DB`、`.Raw(`、`.Exec(`；由架构测试 `internal/archtest/handler_db_test.go` 守。

#### Scenario: 新增 handler 碰 DB 被拦
- **WHEN** 在基线之外的 handler 文件写入 `database.DB.Raw("select 1")`
- **THEN** `go test ./internal/archtest/` 失败，输出含该文件路径

#### Scenario: 基线只降不升
- **WHEN** 基线内某文件已不再碰 DB
- **THEN** 测试通过并打印「可从基线移除」提醒；人工移除后测试仍通过

#### Scenario: 基线内文件不新增报错
- **WHEN** 运行架构测试
- **THEN** 基线内 11 个文件不触发失败

### Requirement: 测试文件参与 lint

`.golangci.yml` `run.tests` MUST 为 `true`；`_test.go` 的 lint 结果 MUST 纳入 quality-gate 与归档门禁。

#### Scenario: 测试文件违规被拦
- **WHEN** 在 `_test.go` 里写出被启用 linter 命中的代码
- **THEN** `golangci-lint run` 报错

#### Scenario: 存量处置留痕
- **WHEN** A3 存量问题数 > 阈值导致对 `_test.go` 加 `exclude-rules`
- **THEN** 每条 exclude 带 `TODO(backend-architecture-gates)` 注释与解除条件

### Requirement: 共享模型白名单与实际一致

`internal/models` 的每个导出 struct MUST 登记在 `whitelist_test.go` 的白名单表（模型名 | 消费域 | 理由）；白名单表每项 MUST 对应一个真实 struct。

#### Scenario: 新增未登记模型被拦
- **WHEN** 在 `internal/models/` 新增导出 struct 且不改白名单表
- **THEN** `go test ./internal/models/` 失败，输出含该名与「未登记」

#### Scenario: 白名单有幽灵条目被拦
- **WHEN** 白名单表登记了不存在的 struct
- **THEN** `go test ./internal/models/` 失败，输出含该名与「不存在」

#### Scenario: 全部登记
- **WHEN** 运行 `go test ./internal/models/`
- **THEN** 24 个导出 struct 与白名单表一一对应，测试通过

### Requirement: 白名单域三层齐全

`check-standards.sh` 对 flow 推导白名单内的每个域 MUST 检查 `handler/`、`service/`、`repository/` 三个子目录；缺失且在 `THREE_TIER_EXEMPT` 列表内打 WARN，不在列表内 fail。

#### Scenario: 存量缺失打 WARN
- **WHEN** 运行 `check-standards.sh`
- **THEN** admin（无 service）、discovery（无 repository）、datasources（三层均无）各输出一条 WARN，退出码 0

#### Scenario: 未登记缺失 fail
- **WHEN** 某白名单域缺 `service/` 且不在 EXEMPT 列表
- **THEN** `check-standards.sh` 退出码非 0，输出含该域名与缺失子目录

#### Scenario: 豁免留痕
- **WHEN** 查看 `THREE_TIER_EXEMPT` 列表
- **THEN** 每项带 change 名与解除条件注释
