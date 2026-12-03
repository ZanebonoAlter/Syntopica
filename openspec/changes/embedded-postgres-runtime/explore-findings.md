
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

## DEMO_READ_ONLY=1 的真实语义（桌面启动脚本已不再设）
<!-- goal: none -->

`backend-go/internal/platform/middleware/readonly.go`：`IsDemoReadOnly()` = env `DEMO_READ_ONLY=="1"`。开启时三件事：① `router.go:59` 不注册 `/ws`；② `api.Use(ReadOnly())`——OPTIONS 放行、GET 放行、其余方法 405 `{"error":"read-only demo"}`，另拦两个 GET SSE（`/merge-preview/scan/stream`、`/merge-preview/evaluate/stream`）；③ `main.go:292` `DEMO_READ_ONLY!="1"` 才 `StartRuntime()`，即不起调度器。
`desktop/launcher/windows/start-local.ps1`（commit 6a74db1c）已改为 `Remove-Item Env:DEMO_READ_ONLY` + 用户未显式指定时 `DATABASE_MODE=embedded`；`desktop/lab/shell_sim.py` 与 README lab 节对着开发库跑，保留只读。CI「包内库端到端冒烟」步骤仍设 `DEMO_READ_ONLY=1`（CI 确定性选择，不代表产品）。

**引用**：backend-go/internal/platform/middleware/readonly.go:ReadOnly、backend-go/internal/app/router.go、backend-go/cmd/server/main.go、desktop/launcher/windows/start-local.ps1

<!-- pinned 2026-12-02T15:06:58Z -->

## vector 扩展缺口在外部库同样存在 + 外部库启动顺序 + Chromium 对照实验方法 + 托管 runner 跑不了 WebView2
<!-- goal: none -->

① **建扩展的顺序缺口在外部库模式同样存在**：`RunAutoMigrate`（migrator.go:63）先于版本化迁移 `20260403_0001`（`CREATE EXTENSION vector`）执行；对任何**没有预建 vector 扩展**的空库（包内库 R-17、或不跑仓库 init 脚本的一次性 `pgvector/pgvector:pg18` 容器）都会 `type "vector" does not exist` → AutoMigrate 建表失败 → 迁移 `20260403_0003` 报 `relation "topic_tag_embeddings" does not exist` 退出。开发容器的 `docker/postgres/init/01-enable-pgvector.sql` 一直在遮掩。建议把 `CREATE EXTENSION IF NOT EXISTS vector` 挪进迁移器（AutoMigrate 之前），`localpg.Options.Extensions` 随后退役。
② **外部库模式走老启动顺序**：`main.go` 只在 embedded 分支 `startHTTP()` 先监听再起库（`listening` 事件、bootstrap 路由、503 窗口）；external 模式先连库迁移、最后经 `RunServer` 回退 `listenAndServeFn` 监听，**不发 `listening` 事件**。直接跑服务端时 slog 落 `logs/app.log`（相对 cwd！从仓库根跑会在仓库根生成 `logs/`），stdout 只有 `EmitLifecycle` 的 JSON 事件。
③ **树莓派 Chromium 对照实验方法**（定位 WebView2 层问题的标准手段）：一次性容器 `docker run -d --rm -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=syntopica pgvector/pgvector:pg18-trixie`，`pg_isready` 会早于真正就绪（初始化临时实例），要再用 `psql -c 'select 1'` 两次确认并 `CREATE EXTENSION vector`；服务端 `DATABASE_MODE=external DATABASE_DSN=... DEMO_READ_ONLY=1 SERVER_LISTEN_ADDR=127.0.0.1:55901 SYNTOPICA_DATA_DIR=/tmp/x /tmp/server-s1`；`front/node_modules/@playwright/test` 1.58 + 系统 `/usr/bin/chromium`（`executablePath`，`--no-sandbox --no-proxy-server`），`page.on('requestfailed')` 的 `failure().errorText` 即 `net::ERR_*`。2026-12-02 结果：全链路通、零网络层失败。
④ **GitHub 托管 Windows runner 跑不了 WebView2 真窗口**：WebView2 Runtime 157 在、会话交互式，`msedgewebview2.exe` 起 6 个，但壳卡在建控制器 60s 不返回、`--remote-debugging-port` 不开。`desktop-shell-gui.yml` 已改只手动触发；注意 PowerShell `Stop-Process -Force` 的退出码是 -1，别误判成壳自己崩了。

**引用**：backend-go/internal/platform/database/migrator.go:RunAutoMigrate、backend-go/internal/platform/database/postgres_migrations.go、backend-go/internal/platform/localpg/runtime.go:ensureExtensions、desktop/lab/gui-smoke.ps1、desktop/lab/cdp-smoke.mjs

<!-- pinned 2026-12-02T15:07:07Z -->
