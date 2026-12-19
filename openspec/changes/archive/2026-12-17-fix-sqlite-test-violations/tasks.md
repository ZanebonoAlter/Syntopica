<!-- doc-impact: standard -->

# tasks.md — fix-sqlite-test-violations

## 1. repository 测试迁 PG → G1 G2

- [x] 1.1 机械替换类 5 文件：`dataenrichment/repository/repository_test.go`、`reader/repository/firecrawl_job_queue_test.go`、`topicgraph/repository/daily_report_ai_detection_projection_test.go`、`topicgraph/repository/daily_report_centroid_test.go`、`topicgraph/repository/daily_report_lane_recall_test.go`（含 lane_recall golden seed 行清理）。
- [x] 1.2 队列并发类 3 文件：`reader/repository/translation_job_claim_test.go`、`reader/repository/detection_job_queue_test.go`、`tagmanagement/repository/tag_job_queue_test.go`；删手建唯一索引与单连接设置，保留真并发语义并统一 `setupTagJobQueueSQLite` 调用点为 `testutil.SetupTestDB(t)`。
- [x] 1.3 `topicgraph/repository/story_repository_test.go`：`setupStoryTestDB` 换 `SetupTestDB`；DropTable/sentinel 事务回滚；SQLite 方言断言迁无 DB 单测或改 PG 路径；同步清理 `story_heat_coverage_test.go` 的局部 AutoMigrate 与 SQLite 注释。

## 2. unit_test 去 SQLite → G1 G2

- [x] 2.1 `platform/database/job_queue_unique_migration_unit_test.go`：删 sqlite/AutoMigrate/sqlite_master，改 fake 非 PG dialector 验证迁移 Up 无操作（含 nil Dialector 守卫）。
- [x] 2.2 `platform/database/sequence_heal_unit_test.go` + `sequence_heal_pg_test.go`：删除 SQLite 错误分支用例，改在 PG 集成测试用 `testutil.NewIsolatedDB` 关闭独立连接池制造目录查询失败；不修改生产代码。

## 3. 测试 → G1 G2

- [x] 3.1 无 Docker：`cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/database` 全绿。（另跑了一次非 short 带 Docker 全包验证 `sequence_heal_pg_test.go` 新用例：ok 62.725s）
- [x] 3.2 受影响 repository 包逐包真 PG 验证（按负载闸门）：`dataenrichment/repository`（24.601s）、`reader/repository`（14.306s）、`tagmanagement/repository`（15.624s）、`topicgraph/repository`（123.310s）均 ok；每包跑完核对容器数回到基线 1（三次残留的本次 testcontainer/reaper 已手动删除，未碰 `syntopica-postgres`）。
- [x] 3.3 守卫零命中：`grep -rnE 'glebarez/sqlite|sqlite\.Open' backend-go/internal --include='*_test.go' | grep -E '(/repository/|_unit_test\.go):'` 零命中（同文件另修正式正则 `(/repository/|_unit_test\.go):` 也零命中——原文正则的 `_unit_test\.go$` 因 grep 输出行带 `:行号:` 后缀永远匹配不上）；`git diff` 确认未动生产代码/范围外测试。

## 4. 文档 → G1 G2

- [x] 4.1 更新 `docs/reference/standard/backend/testing.md` 仅当实查发现规则表述需同步（预期无需改语义）；`review.md`、`verify.md` 记录逐文件改法、失败发现与验收证据；`openspec/specs/test-infrastructure/spec.md` 随归档合并新 requirement；无 flow 影响。

## 5. 验证 → G1 G2

- [x] 5.1 review + 目标对账完成；`bash scripts/harness/check-standards.sh --change fix-sqlite-test-violations`、`bash scripts/harness/doc-impact.sh verify openspec/changes/fix-sqlite-test-violations`、`archive-readiness.sh` 全绿后归档；docs/tests-only 无需部署、无需手动操作。
