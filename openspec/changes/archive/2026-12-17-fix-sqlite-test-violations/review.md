# review.md — fix-sqlite-test-violations

审查范围：15 个测试文件 diff、逐包测试结果、grep 守卫、范围边界与 docs 一致性；对照 `docs/reference/standard/backend/testing.md`（repository 禁 SQLite / 测试分层）与 `openspec/specs/test-infrastructure/spec.md`。生产代码 diff = 0。

### R-1 2026-12-17【Medium】守卫 grep 正则漏判 `*_unit_test.go`

- **状态**：已修复
- **位置**：`design.md` / `tasks.md` §验证守卫命令
- **问题**：`grep -E '(/repository/|_unit_test\.go$)'` 中 `$` 锚定行尾，但 `grep -rn` 输出形如 `file_unit_test.go:49:sqlite...`，永远匹配不上 `_unit_test.go$`；即使单元测试还有违规也会静默通过。
- **证据**：实际 `_unit_test.go$` 对 `sqlite.Open` 命中行零输出，而改用 `_unit_test\.go):` 才能按文件名过滤。
- **修复说明**：design/tasks 的守卫命令改为 `grep -E '(/repository/|_unit_test\.go):'`；修正版复跑 repository 与 `_unit_test.go` 均为零命中（原 2 文件 2 处 unit_test 违规已由 `sequence_heal_unit_test.go` 去 DB + `job_queue_unique_migration_unit_test.go` fake dialector 清除）。

### 审查附注（非缺陷）

- 额外改了 `topicgraph/repository/story_heat_test.go`：因 `setupStoryTestDB` 共享夹具从 SQLite 换 PG 后，原假 `lane_id` 撞生产 FK `fk_board_stories_lane`；改为 seed 真实 topic 行，属 design「story_heat*/story_signals* 共享夹具」连带修复，不是范围漂移。
- 未改生产代码：`HealSequenceDrift` 的错误分支测试通过 `testutil.NewIsolatedDB` + 关闭独立连接池触发目录查询失败，保留原 WARN 文案与返回值契约。
- `story_repository_test.go` 的破坏性 Drop 用例均包事务 + sentinel 回滚并验证表已恢复；迁移后 `-short` 跳过 DB 集成测试属测试分层预期。

## 目标对账

- G1：到了 —— 9 文件 10 处 repository SQLite 违规 + 2 文件 2 处 unit_test SQLite 违规清零；修正版守卫 grep 对 repository 与 `_unit_test.go` 均零命中；5 个受影响包在真 PG testcontainer / `-short` 均通过。
- G2：到了 —— 原覆盖保留（表格查询/并发队列/fencing/Drop 降级/SQLite 方言守卫均有对应单测或 PG 测试），无生产代码/schema/配置改动，无范围外 SQLite 测试被顺手改动。
