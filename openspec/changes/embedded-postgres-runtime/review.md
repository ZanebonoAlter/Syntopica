# embedded-postgres-runtime 审查记录

> 每条 finding 记：编号 / 等级 / 位置 / 问题 / 证据 / 修复 / 复核。等级：High（会静默错数据或起不来）/ Medium（功能缺陷或有坑）/ Low（体验或维护性）。

### R-17 2026-12-01【High】包内库没有 `vector` 扩展，AutoMigrate 先于建扩展迁移执行

- **状态**：已修复
- **位置**：`backend-go/internal/platform/localpg`（建库流程）
- **问题**：容器装法靠 `docker/postgres/init/01-enable-pgvector.sql` 在建库时建扩展；包内库没有这道初始化，而 `RunAutoMigrate` 在版本化迁移 `20260403_0001`（`CREATE EXTENSION vector`）**之前**执行，带 `vector` 列的模型建表直接失败（`type "vector" does not exist`），随后迁移 `20260403_0003` 因表不存在报错退出。
- **证据**：树莓派真机首启日志：`ERROR: type "vector" does not exist (SQLSTATE 42704)` + `Failed to initialize database: apply migration 20260403_0003: ... relation "topic_tag_embeddings" does not exist`。
- **修复**：`localpg.Options.Extensions`（main 传 `vector`），建库后、业务连接前执行 `CREATE EXTENSION IF NOT EXISTS`；单测断言 SQL 顺序。
- **复核**：真机重跑通过（首启 32.1s 到 ready，pgdata 48MiB）；CI Windows e2e 同样通过。

### R-18 2026-12-01【High】Windows 直接 exec `postgres` 被管理员令牌拒绝

- **状态**：已修复
- **位置**：`internal/platform/localpg` 启动路径
- **问题**：PostgreSQL 在 Windows 上拒绝以管理员权限运行（`Execution of PostgreSQL by a user with administrative permissions is not permitted`）。GitHub Actions runner 是管理员令牌，包内库五个候选端口全部失败；真实用户「以管理员身份运行」也会踩。
- **修复**：Windows 改走 `pg_ctl start`（它用受限令牌拉起服务端）；端口占用按 `postgres.log` 特征判断后换端口；停库用 `pg_ctl stop`；Linux/macOS 保持直接 exec + 子进程监视。
- **复核**：CI run 46638131852 在 Windows 管理员令牌下 `pg=embedded` 就绪并关停干净。实现中顺带修掉两个 Windows 专属问题：pg_ctl 留下的 postmaster 继承 stdout 管道导致 exec 误报 `WaitDelay expired`（改用不接管道的 runDetached）；空的子进程句柄被解引用导致 nil panic（改用 `pg_ctl status` 判活）。

### R-19 2026-12-01【Medium】未就绪期连页面都 503，启动屏看不到

- **状态**：已修复
- **位置**：`internal/app/readiness.go`、`internal/app/router.go`
- **问题**：S0 的就绪门未就绪时只放行 `/health` 与 `/admin/shutdown`，而 bootstrap 路由也没挂静态中间件——首启期间前端拿不到页面，「正在准备本地数据库」的启动屏没有机会显示，用户看到的是几十秒空白。
- **修复**：未就绪期放行 GET/HEAD 且非 `/api` 的请求；bootstrap 路由也挂 `SetupStaticFiles`；`/api` 与写请求仍 503。补单测（页面放行到 404、写请求仍 503）。
- **复核**：`go test ./internal/app/` 绿；CI Windows e2e 首启期间页面可达（静态产物已打进包）。

### R-20 2026-12-01【Low】外部库模式的 503 也会显示「本地数据库」文案

- **状态**：已修复
- **位置**：`/health` 未就绪响应 + `front/app/composables/useDatabaseStartup.ts`
- **问题**：未就绪响应没有 `pg` 字段，前端无法区分包内库与外部库；外部库（服务器/开发机）迁移期间会显示「正在准备本地数据库（首次约 10–30 秒）」，与事实不符。
- **修复**：503 响应补 `pg`；前端只在 `pg=embedded` 时启用启动屏，其余保持原失败路径。
- **复核**：Go 单测 + 前端主线路单测通过。

### R-21 2026-12-01【Medium】壳等到 `ready` 才揭窗，首启启动屏看不到

- **状态**：已修复
- **位置**：`desktop/shell/src/sidecar.rs:transition`、`desktop/shell/src/main.rs`
- **问题**：S0 的设计是「收到 `ready` 才导航并显示窗口」。S1 首启要 initdb（树莓派实测 28.8s），这几十秒窗口一直隐着——本轮新加的启动屏在前端，但页面根本没被加载，用户实际看到的是「双击后很久没反应」。
- **修复**：`listening` 一到就导航（未就绪期页面与静态资源已由就绪门放行），`ready` 只收敛状态、不重载页面；`LoopState.navigated` 保证只导航一次。补/改 Rust 单测三处。
- **复核**：本机 `cargo test -j 2` 77 通过；CI Windows 也跑同一组单测（run 46640997674 绿）。
