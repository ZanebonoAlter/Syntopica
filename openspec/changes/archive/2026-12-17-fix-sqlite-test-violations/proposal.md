<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯测试合规清理，无运行时架构变化) -->
<!-- doc-impact: standard -->

# fix-sqlite-test-violations · proposal

## Why

后端测试红线规定 `*/repository/` 包测试禁用内存 SQLite（必须用 `testutil.SetupTestDB` 的 PG testcontainer），纯逻辑单测不得依赖 DB（`docs/reference/standard/backend/testing.md` §测试分层、§repository 禁 SQLite；`openspec/specs/test-infrastructure/spec.md`）。2026-12-17 实查仍有 **9 个 repository 测试文件 / 10 处 `sqlite.Open`** 与 **2 个 `*_unit_test.go` / 2 处 `sqlite.Open`** 违规，其中 repo 层假绿风险最高。先做这批合规清理，不做 B6 全量 SQLite 快速档收敛。

## What Changes

- 9 个 `*/repository/` 测试文件迁到 `testutil.SetupTestDB(t)`（PG golden schema + 生产迁移建的部分唯一索引/外键）；删除 `glebarez/sqlite` 引用、局部 `AutoMigrate`、手建索引与 SQLite 单连接设置（并发测试改为真 PG 并发）。
- `topicgraph/repository/story_repository_test.go` 特殊处理：共享 `setupStoryTestDB` 换 PG；`DropTable` 类测试用事务内 DDL + 哨兵回滚保护 golden schema；SQLite 方言降级断言移到无 DB 单测或改测 PG 路径。
- 2 个 `*_unit_test.go` 去 SQLite：`job_queue_unique_migration_unit_test.go` 用 fake `gorm.Dialector` 验证非 PG 方言守卫；`sequence_heal_unit_test.go` 的目录枚举失败分支迁到 `sequence_heal_pg_test.go`，用 `testutil.NewIsolatedDB` 关闭独立连接池制造查询失败（不改生产代码）。
- 文档：`docs/reference/standard/backend/testing.md` 已含规则，无需行为语义改动；`verify.md`/`review.md` 记录逐文件改法与验收。

## 不做

- 不新增 `testutil` SQLite 快速档，不迁其余 90+ 处合规/service/handler SQLite 测试（B6 原计划不做）。
- 不改生产业务代码、数据库结构或运行时配置。
- 不删除仍有效的测试覆盖；不为省事保留 `:memory:` 变通。
- 不动范围外仍用 SQLite 的非 `_unit_test.go`/非 repository 平台测试（如 `tag_job_unique_migration_registration_test.go`）。

## Capability

`test-infrastructure`（修订）：repository 测试禁 SQLite 的存量违规清零，unit 测试无 DB 化。

## Impact

仅测试代码与本文档：零生产行为/API/DB/前端变化；不部署。验证需运行受影响包（含 Docker PG testcontainer），树莓派上按负载闸门逐包跑；用户无需手动操作。
