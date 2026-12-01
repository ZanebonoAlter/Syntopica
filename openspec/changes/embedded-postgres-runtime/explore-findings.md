
## 数据库接缝全清单（配置/连接/迁移/启停/测试/脚本/壳）

## 配置与 DSN
- `DatabaseConfig{Driver, DSN, Postgres, AllowDestructiveMigrations}` config.go:89-100；连接池 `PostgresConfig` :102-105（max_idle/max_open/conn_max_lifetime_minutes/conn_max_idle_time_minutes，默认 25/40/60/10）。
- 解析顺序：viper SetDefault(:153起) → ReadInConfig（缺文件只打印不报错）→ Unmarshal → applyEnvOverrides(:232)；`DATABASE_DSN` 覆盖在 **:255-257**（空串视作未设置）。
- DSN 默认值原文 :164：`host=127.0.0.1 user=postgres password=postgres dbname=syntopica port=5432 sslmode=disable TimeZone=Asia/Shanghai`；`database.driver` 默认 postgres(:163)；`configs/config.yaml:9` 同串。
- **没有任何 DSN 必填校验**：DSN 恒有默认值，连不上才在 main.go:84 报 `failed to connect postgres database` 并非零退出。文档 configuration.md:17 标「可选」。

## 连接与迁移
- `Connect(cfg *config.Config) error` db.go:31；`openPostgres = connectPostgres`(db.go:14) 是测试注入缝。唯一 server 调用点 main.go:83。`InitDB`(db.go:40) 只给 CLI 用（cmd/admin、rebuild-topics、verify-*）。
- `RunAutoMigrate` migrator.go:63：preMigrateEmbeddingCacheBytea(:66) → AutoMigrate(20 模型 + extraModels) → ensureAuxiliaryDescriptionRepairMutexIndex → runDiscoveryV2Backfill；main.go:113 失败只 Warn。

## 启动/关停
- 启动：main.go 读配置 → Connect(:83) → S0 bootstrap 监听 → automigrate → migrate → domain SwapHandler → runtime → ready。
- 关停入口共用 `shutdown.once`：`RequestShutdown` runtime.go:530；信号 `signal.Notify(SIGINT, SIGTERM)` :481，注册 `SetupGracefulShutdown` :649；`initDone` 关闭后才跑序列。
- 四步 `runShutdownSequence` runtime.go:585：① srv.Shutdown(5s) → ② repair worker(10s) → ③ Registry.StopAll(30s) → ④ stopWorkers(tagging/AIDetection, 10s)，每步独立 recover，汇总 `shutdown steps: http/repair/registry/workers/total`。

## 测试
- testutil.go:95 OpenTestDB → :126 startContainerAndConnect，testcontainers 起 `pgvector/pgvector:pg18-trixie`(:47)，库/用户/口令 syntopica/postgres/postgres，无默认 DSN、不读环境变量(:30-34 安全契约)。
- `TestDBDSN`:114 唯一消费方 cmd/server/main_test.go:291-296（childEnv:344 剔除 DATABASE_DSN/SERVER_PORT/SERVER_LISTEN_ADDR/DEMO_READ_ONLY/SYNTOPICA_PARENT_PID）。
- **182 个 _test.go 用 OpenTestDB/SetupTestDB，196 文件引用 testutil** → 换 testutil 容器来源是高危面，S1 不该动它。

## 脚本与壳
- `scripts/dev/start-dev.sh` 里没有任何 DSN/端口/数据库行（BACK_PORT=5100:35、FRONT_PORT=3000:36），隐含依赖外部 PG 在 127.0.0.1:5432 → 一体化启动要新增「起 PG」步骤（或让 sidecar 自己起）。
- `docker-compose.pg.yml` + `docker/postgres/init` 是唯一建库/装 vector 的地方（挂载初始化）。
- 壳侧 `config.rs:61-70`：`--local` 或 SYNTOPICA_LOCAL=1 且无合法 --server-url → Mode::Local(SidecarSpec{bin,cwd})，**不产出任何 DB 参数**；S1 在这里新增 PG 二进制/pgdata 路径并注入 DATABASE_DSN，或在 Go 侧覆写 config.Database.DSN（后者不动壳）。

**引用**：backend-go/internal/platform/config/config.go:255、backend-go/internal/platform/database/db.go:31、backend-go/internal/platform/database/migrator.go:63、backend-go/cmd/server/main.go:83、backend-go/internal/app/runtime.go:530、backend-go/internal/platform/testutil/testutil.go:95、desktop/shell/src/config.rs:61

<!-- pinned 2026-12-01T09:31:34Z -->
