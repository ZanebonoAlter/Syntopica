# verify.md — fix-sqlite-test-violations

日期：2026-12-17 · 测试代码 + change 制品，无生产/DB/API/前端改动；不部署、无需手动操作。

## 改法汇总

| 范围 | 文件 | 改法 |
|---|---|---|
| repository 机械 setup | `dataenrichment/repository/repository_test.go`、`reader/repository/firecrawl_job_queue_test.go`、`topicgraph/repository/{daily_report_ai_detection_projection_test.go,daily_report_centroid_test.go,daily_report_lane_recall_test.go}` | `setup*` 改 `testutil.SetupTestDB(t)`；删 sqlite/gorm/AutoMigrate/冗余 import；lane_recall 删除 golden `ai_settings` seed 的两行再测默认/覆盖/回退；projection 夹具补 `Omit("embedding")` |
| repository 队列并发 | `reader/repository/{translation_job_claim_test.go,detection_job_queue_test.go}`、`tagmanagement/repository/tag_job_queue_test.go` | 删 SQLite 单连接/手建唯一索引/局部 AutoMigrate；统一 PG 池与 `InitRepository`；删 `setupTagJobQueueSQLite`；纯并发用例真 PG 并发；`seedTagJobSQLiteRow` 简化并改名 `seedTagJobRow` |
| repository 故事夹具 | `topicgraph/repository/story_repository_test.go`、`story_heat_coverage_test.go`、`story_heat_test.go`、新增 `story_repository_unit_test.go` | `setupStoryTestDB` 换 PG 并 seed board 1/2；FK 假 ID 改真实 topic 行、去 coverage 局部 AutoMigrate；DropTable 两测试改事务内 DROP + 哨兵回滚并验证表恢复；SQLite 方言断言迁 fake dialector 无 DB 单测；PortablePath 改测 PG 路径并更名 `PostgresPath` |
| unit_test 去 DB | `platform/database/{job_queue_unique_migration_unit_test.go,sequence_heal_unit_test.go,sequence_heal_pg_test.go}` | migration 非 PG 守卫用 fake `gorm.Dialector` + nil Dialector 无连接断言；目录查询失败分支迁到 PG 集成测试，`SetupTestDB` + `NewIsolatedDB` + 关闭独立池触发，断言返回 0 与 WARN 日志；纯函数边界矩阵留原 unit 文件 |
| 其它 | `docs/reference/standard/backend/testing.md` | 实查规则表述已准确，无需改语义；change 文档记录改法/守卫/证据 |

## 测试结果（负载闸门后逐包串行，`cd backend-go && GOMAXPROCS=2 go test -count=1 -p 2`）

| 包 | 结果 | 耗时 |
|---|---|---|
| `platform/database`（`-short`） | ok | 0.070s |
| `platform/database`（带 Docker 全包） | ok | 62.725s |
| `dataenrichment/repository` | ok | 24.601s |
| `reader/repository` | ok | 14.306s |
| `tagmanagement/repository` | ok | 15.624s |
| `topicgraph/repository` | ok | 123.310s |

- `-short` 下 DB 集成测试自动跳过、无 Docker 依赖；非 short 全包失败 0。
- 容器基线 `docker ps -aq | wc -l` = 1（`syntopica-postgres`），每包结束已核对回收（testcontainer 残留按创建时间确认后清理，不碰日常库容器）。
- `gofmt -l` 改动文件零输出、`go vet` 5 个受影响包全过；`git diff --check` 通过。

## 守卫与范围

- 修正版守卫：`grep -rnE 'glebarez/sqlite|sqlite\.Open' backend-go/internal --include='*_test.go' | grep -E '(/repository/|_unit_test\.go):'` → **零命中**。
- `git status` 本 change 测试改动 15 个文件（14 改 + 1 新单测），全部测试层；未动生产代码/schema/配置、未触碰其它 active change 脏文件与范围外 SQLite 测试（如 `tag_job_unique_migration_registration_test.go`）。
- PG 严格模式暴露并修的夹具问题：`fk_board_stories_lane` / `fk_board_stories_board` 假 ID、vector 空串（section/thread `Omit("embedding")`）、共享 golden schema 被裸 DropTable 破坏风险；均为测试夹具修正，无生产逻辑改动。
