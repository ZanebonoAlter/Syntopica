# design.md — fix-sqlite-test-violations

## 原则

- `*/repository/` 的 DB 测试一律走 `testutil.SetupTestDB(t)`（PG golden schema = 生产 `RunAutoMigrate + RunMigrations`，自带部分唯一索引/外键/seed）；删除局部 `AutoMigrate`、手建唯一索引和 SQLite 单连接。
- `*_unit_test.go` 保持无 DB、`go test -short` 可跑；需要错误路径用 fake dialector 或把依赖 PG 的错误分支移到 `*_pg_test.go` / `*_test.go` 集成测试。
- 不删有效覆盖；SQLite-only 分支测试改测 PG 路径，或把方言守卫移到无 DB 单测。
- 不动生产代码；特殊破坏性 DDL 用事务回滚或独立 handle 保护 golden schema。

## 逐文件改法

### repository（9 文件 / 10 处）

| 文件 | 改法 |
|---|---|
| `dataenrichment/repository/repository_test.go` | `setupRepoTestDB` 改成 `testutil.SetupTestDB(t)` + `repository.SetRepo(repository.NewRepository(db))`；删 sqlite/gorm/database/fmt 无用 import 与 `RunAutoMigrate`；保留 `TableName` 纯逻辑测试；如 PG 严格类型拒绝空 `AsOfDate` 则夹具补 `time.Now()` |
| `reader/repository/firecrawl_job_queue_test.go` | `setupFirecrawlJobQueueTestDB` 改 `testutil.SetupTestDB(t)` + `database.DB = db`（SetupTestDB 已设，可留显式）+ `InitRepository(db)`；删 sqlite/gorm/AutoMigrate |
| `reader/repository/translation_job_claim_test.go` | 删 `openTranslationClaimDB`（单连接）与手建唯一索引（golden 已由生产迁移建）；`setupTranslationClaimTestDB` 返回 `testutil.SetupTestDB(t)`；并发子测试复用同一 PG 池（各自事务拿独立连接） |
| `reader/repository/detection_job_queue_test.go` | `setupDetectionJobQueueTestDB` 改 `testutil.SetupTestDB(t)` + `InitRepository(db)`；删 `SetMaxOpenConns(1)`、AutoMigrate、手建 `uq_detection_jobs_article_active`（golden 迁移已有）；并发测试在真 PG 并发下验证，不退回单连接 |
| `tagmanagement/repository/tag_job_queue_test.go` | 删 `setupTagJobQueueSQLite` 与手建索引；6 个仍走 SQLite 的测试改 `testutil.SetupTestDB(t)` + `InitRepository(db)`，与前 6 个测试统一；`seedTagJobSQLiteRow` 内部改用 PG 写法并更名 `seedTagJobRow`（保留显式 created_at） |
| `topicgraph/repository/daily_report_ai_detection_projection_test.go` | `setupThreadProjectionTestDB` 返回 `testutil.SetupTestDB(t)`；删 sqlite/fmt/AutoMigrate；必要时显式 `AIDetectionStatus` 按实际断言调整 |
| `topicgraph/repository/daily_report_centroid_test.go` | `TestLoadPersistentTopicConfig_CentroidAnchorWeight` 改 `testutil.SetupTestDB(t)`；删 sqlite/AutoMigrate 与无用 strings；保持表驱动 Delete/Create |
| `topicgraph/repository/daily_report_lane_recall_test.go` | `TestLaneRecallConfigLoadFromSettings` 改 `testutil.SetupTestDB(t)`；**先删 golden seed 的 `lane_recall_top_k`/`lane_recall_max_distance` 两行**再跑空表→默认/建值→生效/非法→回退；删 sqlite/AutoMigrate |
| `topicgraph/repository/story_repository_test.go` | `setupStoryTestDB` 返回 `testutil.SetupTestDB(t)`；连带的 `story_heat*`/`story_signals*` 共享夹具自动走 PG，去掉 `setupCoverageTestDB` 的局部 `AutoMigrate(&Feed{})`；`DropTable` 两测试改事务内 DDL + sentinel 回滚；`TestRecallStoryCandidatesSQLiteReturnsNil...` 迁到无 DB 单测（fake 非 PG dialector）或删；`TestGetStoryArticleIDsPortablePath` 改 PG 路径并更名 `...PostgresPath`；核对 FK/唯一索引/JSONB 夹具 |

### unit_test（2 文件 / 2 处）

| 文件 | 改法 |
|---|---|
| `platform/database/job_queue_unique_migration_unit_test.go` | 删除 sqlite/AutoMigrate/sqlite_master；用嵌入 `gorm.Dialector` 的 fake dialector（`Name()` 返回 `sqlite`）构造无连接 `&gorm.DB{Config:&gorm.Config{Dialector: fake{}}}`，断言两个迁移 `Up` 返回 nil（另可测 nil Dialector）；保留注册表测试；`-short` 可跑 |
| `platform/database/sequence_heal_unit_test.go` | 删除 SQLite 版目录失败测试；把该用例迁到 `sequence_heal_pg_test.go`：`SetupTestDB(t)` 初始化容器/schema 后 `iso := testutil.NewIsolatedDB(t)`，`sqlDB.Close()` 关闭独立连接池，再调 `HealSequenceDrift(iso)`，断言返回 0 且日志含 `Sequence drift self-check skipped`；保留纯函数边界矩阵在 `_unit_test.go`；**不改生产代码** |

## 验证与风险

- 负载闸门：每包 `go test` 前检查 `load1 < 2.5`、无 D 状态 postgres、无 go test/compile/vitest/nuxi；命令 `GOMAXPROCS=2 go test -count=1 -p 2 ./internal/<pkg>`，逐包串行（需 Docker testcontainer）；测试前 `docker ps -aq | wc -l` 基线 1，跑完核对容器已清理（Ryuk）。禁止 `go test ./...`。
- 先跑无 Docker 单测：`go test -short -count=1 ./internal/platform/database`。
- repository 包按影响范围跑：`dataenrichment/repository`、`reader/repository`、`tagmanagement/repository`、`topicgraph/repository`（`topicgraph` 的 story 测试波及同包多个文件；`setupStoryTestDB` 改动也影响 `story_heat*`/`story_signals*`）。
- 守卫：`grep -rnE 'glebarez/sqlite|sqlite\.Open' backend-go/internal --include='*_test.go' | grep -E '(/repository/|_unit_test\.go):'` 必须零命中（grep 输出了 `:行号:`，旧写法 `_unit_test\.go$` 永远匹配不上，已修正）。
- 失败风险：PG 严格类型/FK/seed 冲突（`AsOfDate`、AI settings seed）；事务内 DDL 若遗忘回滚会污染 golden schema；并发测试从真 PG 暴露真实竞态时不得改回单连接；`-short` 下迁移的 DB 测试跳过属预期，纯逻辑单测仍可跑。
