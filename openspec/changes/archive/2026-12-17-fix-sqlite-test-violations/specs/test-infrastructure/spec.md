## ADDED Requirements

### Requirement: SQLite 违规存量清零

仓库 SHALL 清零 2026-12-17 盘点出的 `*/repository/` 测试与 `*_unit_test.go` 中现存的内存 SQLite 使用；不得通过删除有效数据访问覆盖或引入新的 SQLite 依赖来规避。

#### Scenario: repository 测试不再含 SQLite 依赖

- **WHEN** 扫描 `backend-go/internal/**/repository/*_test.go`
- **THEN** 无 `github.com/glebarez/sqlite` import，无 `sqlite.Open` 调用
- **AND** 需要数据库的 repository 测试均通过 `testutil.SetupTestDB(t)` 使用隔离 pgvector testcontainer

#### Scenario: 单元测试无 DB 依赖

- **WHEN** 扫描 `backend-go/internal/**/*_unit_test.go`
- **THEN** 无 `sqlite.Open` 调用，不启动数据库或 testcontainer
- **AND** 方言守卫/错误分支用 fake dialector、纯函数或迁到真实 PG 集成测试覆盖

#### Scenario: 特殊测试保护共享 golden schema

- **WHEN** repository 测试需要模拟缺表等破坏性 DDL
- **THEN** 在事务内执行并回滚，或使用独立连接/隔离夹具，不破坏进程级 golden schema 供后续测试使用
