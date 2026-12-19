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

### R-22 2026-12-02【High】启动脚本仍把桌面版设成只读 demo（S0 遗留）

- **状态**：已修复
- **位置**：`desktop/launcher/windows/start-local.ps1`
- **复核（2026-12-03）**：run 47076502626（S0）与 run 47092719068（S1）的包里 `start-local.ps1` 已不设 `DEMO_READ_ONLY`；用户用后者新建测试分类并持久化成功，说明写请求、调度器、`/ws` 都在。
- **问题**：`$env:DEMO_READ_ONLY = '1'` 是 S0 对着线上库快照演示时的设置。它的实际效果（`middleware/readonly.go` / `router.go:59` / `main.go:292`）：不挂 `/ws`、所有非 GET 返回 405、**不起调度器**。S1 的库是全新本地的，桌面包必须是完整客户端，129MB 的包首跑却是个只读 demo。
- **修复**：启动脚本清掉继承来的 `DEMO_READ_ONLY`，用户没显式指定时钉 `DATABASE_MODE=embedded`（开发机环境里的 `DATABASE_DSN` 不会把桌面版悄悄带到外部库）；`desktop/README.md` 手动启动示例同步。lab 脚本（`shell_sim.py`）对着开发库跑，保留只读。
- **复核**：等含此修复的新包在用户机器上跑一遍（写订阅、看调度器状态页有 job）。

### R-23 2026-12-02【Medium】真窗口（WebView2）这条路径零自动化覆盖，且托管 runner 跑不了

- **状态**：已记录（环境限制，非代码缺陷）
- **问题**：CI 的服务端冒烟用 `Invoke-WebRequest` 打后端，绕过了 WebView2。用户真机出现「页面能出、碰后端全 Failed to fetch」而 CI 全绿。尝试补 GUI 冒烟（`desktop/lab/gui-smoke.ps1` + `cdp-smoke.mjs`，走 WebView2 远程调试口读 `net::ERR_*`）：GitHub 托管 Windows 机上 WebView2 浏览器进程能起（6 个 `msedgewebview2`），但壳卡在建控制器 60s 不返回，调试口从不开——无显示/GPU 的典型症状。
- **处置**：`desktop-shell-gui.yml` 改成只手动触发；主 workflow 不挂 GUI job。换自托管 Windows runner 时直接接回。真窗口只能靠人工：debug 包 devtools 默认开着，F12 看 Console/Network。
- **对照实验**：树莓派 Chromium 中，`/health` 503→200，同源 `fetch('/api/feeds')` 返回 200。这个实验没有用 Windows 打包的前端，不能据此认定是 WebView2 自身故障；用户真机报错最终定位到打包环节，见 R-25。

### R-24 2026-12-02【Medium】外部库模式在全新空库上同样撞 `vector does not exist`（既有缺陷，开发容器 init 脚本一直在遮掩）

- **状态**：待开独立 change
- **问题**：R-17 只修了包内库（`localpg.Options.Extensions`）。对照实验用一次性 `pgvector/pgvector:pg18` 容器（不跑仓库的 init 脚本）当外部库，`AutoMigrate` 先于建扩展的版本化迁移执行，同样 `type "vector" does not exist` → 迁移失败退出。开发容器的 `docker/postgres/init/01-enable-pgvector.sql` 一直在遮掩它。
- **建议**：把 `CREATE EXTENSION IF NOT EXISTS vector` 挪进迁移器（`RunAutoMigrate` 之前，有权限就做），包内库与外部库共用一条路；`localpg.Options.Extensions` 可随后退役。

### R-25 2026-12-03【High】Windows 打包把 API 地址写成了本地文件路径

- **状态**：已修复（用户验收通过）
- **位置**：`.github/workflows/desktop-shell-windows.yml` 的前端构建步骤
- **复核（2026-12-03）**：用户用 run 47076502626 的包确认业务请求恢复，明确「S0通过」。
- **证据**：Windows 真机的业务请求指向 `file:///C:/Program%20Files/Git/api/…`，而 `/health` 走应用端口。Git Bash 把传给 Windows Node 的 `/api` 当作磁盘路径，Nuxt 再把转换后的值写进静态页面。前几次 `/health` 返回 503 是包内库启动期的正常响应。
- **修复**：用 PowerShell 构建，给步骤注入 `NUXT_PUBLIC_API_BASE=/api`；上传前检查打包后的入口页运行时配置必须是 `/api`。端到端冒烟在 ready 后检查 `/api/feeds` 返回 HTTP 200 JSON。
- **复核**：[Windows CI run 47076502626](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47076502626) 通过并上传桌面包（129 MB）。用户双击验收仍记在 6.4。

### R-26 2026-12-03【High】Windows 启动失败可能误停未归属的数据库

- **状态**：已修复
- **证据**：`localpg.ensure` 在拿锁、认证残留 PID 之前注册 `abort`。Windows 的 `stopManaged` 只看 `pg_ctl status -D`；锁冲突或拒绝陌生 PID 后，也可能对原来的库发 `immediate`。
- **验收**：锁冲突和陌生 PID 两条路均不发停库命令；已起的本实例仍能在后续失败时被清理。
- **修复**：`Runtime.owned` 只在 `pg_ctl start` 成功或 `recoverPostmaster` 校验过归属时置位；`stopManaged` 对未归属的库直接返回。
- **复核**：`TestAbortOnlyStopsOwnedPostmaster` 三条子用例（未归属不停 / 归属后停 / 拒绝陌生 PID 不取得归属）通过；`go test ./internal/platform/localpg` 绿、`GOOS=windows` vet 通过。

### R-27 2026-12-03【High】关窗的外层等待没有给停库留足时间

- **状态**：已修复（壳侧预算）；Windows 进程完全不响应时的兜底仍留后续 Job Object 切片
- **证据**：壳只等 30 秒，Go 先等 HTTP、repair、调度器、workers，停库排最后。单个调度步骤即可用完 30 秒；Windows 强杀 Go 不会停掉 PostgreSQL。
- **验收**：关窗总预算覆盖启动取消、前置退出和停库，Go 卡住时 Windows 只能清理本实例拥有的进程。用阻塞的前置步骤覆盖失败路径。
- **修复**：壳 `SHUTDOWN_WAIT_TIMEOUT` 30s → 90s（Go 侧 5+10+30+10 = 55s 有界步骤 + 停库 17s + 余量），Go 关停顺序不动（服务器装法共用）；spec 补「调度器卡满 30 秒」场景。
- **复核**：`cargo test -j 2` 78 通过。Go 各步卡满的真机回归留 Windows 人工验收（6.4）。
- **口径修正**：design D10 / task 2.7 的 `fast` 以实现为准为 12s，spec 场景改为「优雅停库 12 秒内没完成」。

### R-28 2026-12-03【High】桌面启动可能继承服务器数据库配置

- **状态**：已修复
- **证据**：Rust 本地模式只钉监听地址和父 PID；脚本仅在 `DATABASE_MODE` 空时钉 `embedded`。继承 `DATABASE_DSN` 且模式是 `auto` 时会连接外部库，照常迁移。
- **验收**：桌面本地入口只启内置库，不改独立服务端 `auto/external` 的语义。
- **修复**：Rust `spawn_local` 钉 `DATABASE_MODE=embedded` 并移除继承的 `DATABASE_DSN`；启动脚本不再按「空才钉」；README 同步。
- **复核**：`local_sidecar_overrides_inherited_database_settings` 单测通过；Windows CI run 47092719068 的壳单测与启动脚本自检通过。

### R-29 2026-12-03【Medium】Windows CI 的残留检查比较了错误的路径

- **状态**：已修复（待下次 Windows CI 运行复核）
- **证据**：`Get-Process.Path` 是 exe 路径，`s1-embedded` 是数据根，不会命中正常打包的 `postgres.exe`。未检查停机响应 `accepted`、退出码和端口释放；旧 CI 绿不能作为无残留的证据。
- **验收**：记录 `postmaster.pid` 中的 PID 和端口，校验停机回执、退出码、本次进程和端口；匹配包内 exe，不杀其他实例。
- **修复**：e2e 读 `postmaster.pid` 取 PID/端口，断言该 PID 是包内 `postgres.exe`、关停回执 `accepted`、服务端退出码 0、postmaster 与同 exe 进程均退出、两个端口均释放。
- **复核**：[Windows CI run 47092719068](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47092719068) 在隔离分支 `ci/desktop-s1-hardening-263f7401` 全绿，桌面包已上传；该运行同时覆盖 R-26/R-27/R-28 的代码（Go 交叉编译、壳单测、启动脚本自检）。

### R-30 2026-12-03【Medium】只改前端不会触发 Windows 打包回归

- **状态**：已修复
- **证据**：workflow 的 `push.paths` 不含 `front/**`，实际产物检查虽在，但前端单独更新不运行。
- **修复**：`push.paths` 加 `front/**`。

### R-31 2026-12-03【Medium】S1 缺少边车进程协议的增量规格

- **状态**：已修复
- **证据**：S0 规定连库后监听、静态页未就绪返回 503、ready 的 `status=healthy`；S1 包内库先监听、提前放行静态页、增加 `stage` 事件并返回 `status=ready`。需补 delta，按 S0 后 S1 的顺序同步。
- **修复**：新增 `specs/sidecar-process-contract/spec.md`（4 条 MODIFIED：先监听后初始化 / 未就绪期间拒绝业务请求 / stdout 生命周期事件 / 环回优雅关停端点），design D11 记录改动范围与归档顺序。`status=ready` 自 S0 起实现即如此（S0 的 `bootstrap_test.go` 断言 `ready`），S0 规格里的 `healthy` 是文字错误，由本 delta 在同步时一并纠正。
- **复核**：`openspec validate --strict` 通过；validate 提示该 delta 依赖主规格先由 S0 建立——归档顺序必须 S0 → S1。新增场景均有既有测试对应：`TestProcessEmbeddedShutdownDuringInitDB`（初始化期间关停、`stage` 事件、`log_path`、口令不外泄）、`bootstrap_test.go`（`/health` 两态）。

### R-32 2026-12-03【Medium】普通启动失败页不显示日志路径，Windows 日志脱敏覆盖不足

- **状态**：已修复
- **证据**：`StartupWait` 里的日志路径只用于超时；`pg_ctl -l` 写独立文件，不经过 `commandLog`，驱动错误也需核对。未观察到实际口令或 DSN 泄露。
- **验收**：提前退出时展示已知阶段和日志路径；公开诊断只允许脱敏摘要，补失败路径证据。
- **修复**：
  - 失败页：Go 在开始监听之前先发一条带 `log_path` 的 `stage` 事件（`main.go` 把 `reportStartup` 提到 `startHTTP` 之前），此后任何一步失败壳都知道日志在哪；壳在就绪前退出的失败页文案改为「启动失败（退出码 N）；最后阶段或事件：…；sidecar 日志：…」，就绪后退出只补日志路径。单测 `early_exit_reports_last_stage_and_event_log_path`。
  - 错误脱敏：`localpg.ensure` 对外返回的错误统一过 `redactSecrets`（口令 + `postgres://` URL），`errors.Is/As` 仍可拆到原错误；单测 `TestEnsureRedactsSecretsInReturnedError` 用「话痨驱动」覆盖（原来只有 `CREATE DATABASE` 一条路径有保护）。
- **日志脱敏核对（证据）**：
  - 口令只存在于 `pgpass`（0600）与进程内 DSN，不出现在任何子进程命令行：`initdb --pwfile=<路径>`，`postgres` / `pg_ctl` 的参数只有数据目录、端口与 `listen_addresses`（`runtime.go` `start` / `startManaged`）。
  - 经 Go 转发的工具输出（`initdb`、`pg_ctl stop/status`）走 `commandLog` 逐行打码，`TestEnsureReportsLogAndRedactsSecrets` 与进程级 `TestProcessEmbeddedShutdownDuringInitDB` 覆盖。
  - `pg_ctl -l` 直写的 `postgres.log` 是 PostgreSQL 自己的服务端日志，不经过 Go；它只可能记录执行失败的语句（`log_min_error_statement=error`），本流程只有 `CREATE DATABASE` / `CREATE EXTENSION`，不含秘密；认证失败只记「password authentication failed for user」，不记口令。PG 自身不会把口令写进日志，故不在 Go 侧二次处理。
- **复核**：`go test ./internal/platform/localpg`（新增 1 条）与 `./cmd/server -run TestProcessEmbeddedShutdownDuringInitDB`（监听前的 `stage` 事件后仍通过）绿；`cargo test -j 2` 79 通过；golangci-lint 0 issues，`GOOS=windows` vet 通过。
- **已知限制**：「包不完整（`pgsql` 缺失）」「数据目录或日志建不出来」这两种失败发生在日志打开之前，失败页只有退出码，原因只在继承的 stderr（`start.cmd` 的控制台）。壳不转述原始 stderr（无法保证脱敏）；留给打包完整性检查处理。

### R-33 2026-12-03【Medium】便携包不等于规格中的按用户安装器

- **状态**：已修复
- **证据**：CI 只上传 ZIP；未构建或验证 NSIS 安装、开始菜单入口。用户通过的双击验收不能代替安装器验收。
- **拍板（2026-12-03）**：就用解压包，不做安装器（另排期）；一级目录只能有一个 exe 启动入口避免误会；补上图标。
- **落地**：提交 888a30d4——发布包顶层只留 Syntopica.exe、其余进 app\；壳检测到 app\syntopica-server.exe 自动进本地模式（远程环境变量与旧配置不认，--server-url 仍优先）；图标由品牌标记生成并嵌进 exe；CI 改发 release 版并加包布局自检。
- **复核**：[Windows CI run 47118734125](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47118734125)（隔离分支 `ci/desktop-s1-bundle-888a30d4`）全绿：包布局自检确认顶层只有 `Syntopica.exe`、`app\` 齐全、图标非空白且已嵌入 exe；包内库端到端冒烟从 `dist\app\` 起库通过。真窗口双击的观感（图标、没有控制台）留给用户按 `desktop/README.md` 人工步骤 1 看一眼。

### R-34 2026-12-03【Low】生命周期图声明未闭合且没有图制品

- **状态**：已修复
- **修复**：`proposal.md` 的 `diagrams: full(...)` marker 补上闭合；新增 `design-diagram.md`（3 张 mermaid：本地库生命周期状态图 / 首启时序 / 关窗时序与时间预算）。
- **顺带发现并修正**：change 目录缺 `.openspec.yaml`，项目门禁一直把它当 legacy 跳过（`diagrams-trace.sh` 输出「legacy，跳过」）。补上 `schema: syntopica-ui`（建档 2026-11-30）后 `archive-readiness.sh` 才真正逐项检查，随即暴露 tasks.md 缺「验证」节、UI 验收映射没有指名道姓两项红——这印证了本条的判断：`openspec validate --strict` 绿不等于项目门禁已满足。
- **复核**：`diagrams-trace.sh` → `diagrams: full（3 张图）`；archive-readiness ⑧ 绿。
- **证据**：proposal 的 `diagrams: full` marker 缺闭合，S1 目录没有 `design-diagram.md`；OpenSpec strict 绿不代表项目门禁已满足。


### R-35 2026-12-03【Medium】Windows 下 `startManaged` 的归属标记盖不住「pg_ctl 没报成功但 postmaster 已起」与「immediate 停库失败」，关窗/取消会留下孤儿 postgres.exe

- **状态**：已修复
- **修复（2026-12-03）**：`startManaged` 里 `pg_ctl start` 无论成败都调 `adoptPostmaster()`——用独立 2 秒超时按 `postmaster.pid` 轮询，PID 活着且 `identifiesPostgres` 认定是本包二进制才置 `owned`（此时数据根锁在手、启动前已清场，它只能是本次拉起的）。换端口重试前先 `stopManagedAttempt()` 确认旧库已停；就绪失败后停库失败保留 `owned` 并把错误 `Join` 进返回值，让 `ensure` 的 `abort()` 再试一次。新增 `Options.managed` 让 POSIX 单测也能走 `startManaged`；3 条假工具单测覆盖等待期取消、停库失败后清理重试、换端口前先停。
- **复核**：`go test ./internal/platform/localpg` 绿（新增 3 条）；Windows 上「`pg_ctl start` 期间关窗 → postmaster 退出」仍待 CI 与实机，见 tasks 4.7。
- **位置**：`backend-go/internal/platform/localpg/runtime.go:196-217`（`startManaged` 循环）、`process.go:137-139`（`stopManaged` 对未归属直接返回）
- **证据**：
  1. **关窗落在 `pg_ctl start -w` 等待期**：`start()`（runtime.go:471）把 `StartupContext()` 派生的 ctx 传给 `startManaged` → `runDetached(ctx, "pg_ctl", "start", …)`（:196）用的是 `exec.CommandContext`。`RequestShutdown` 会先 `cancelStartup()`（internal/app/runtime.go:555），于是 Go 只杀掉 **pg_ctl**，postgres 已被 pg_ctl 拉起、继续跑。回到循环 `err != nil` → `portConflict` 为假 → `break` → `r.owned` 从未置位 → `ensure` 的 defer `abort()` → `stopChild`（`r.proc == nil`）→ `stopManaged` 首行 `if !r.owned { return nil }`。sidecar 以 0 退出，postgres.exe 留在后台直到下次启动被 `recoverPostmaster` 收掉。窗口是每次启动 `listening` 之后、`pg_ctl -w` 返回之前的 1~3 秒——正是窗口刚出现、用户「点错了关掉」的时刻。POSIX 不受影响（`launch` 用 `exec.Command`，子进程句柄在，`stopChild` 直接收自己的子进程）。
  2. **`pg_ctl start -w -t 30` 超时/失败但 postmaster 仍在起**（慢盘、杀软首扫）：同样 `owned=false` 后 `break`，报「PostgreSQL failed to start」，库却留在后台。
  3. **`pg_ctl start` 成功、`waitReadyManaged` 失败**：`_ = r.pgctl(context.Background(), "immediate", …); r.owned = false`（:215-216）——停库失败被丢弃、归属无条件清零，之后 `abort()` 不再重试。
  规格 sidecar-process-contract「本地数据库初始化期间关停」、embedded-postgres-runtime「启动中途失败不留也不误停」、desktop-shell「关闭窗口后无残留」三条场景在上述路径不成立；R-26 复核里「已起的本实例仍能在后续失败时被清理」只在 `pg_ctl start` 返回 0 时为真。
  测试现状：`startManaged` 是 Windows 专用分支，`runtime_unit_test.go` 的假二进制是 POSIX 脚本、`fakeOptions` 在 Windows 上 `t.Skip`，该函数零单测；Windows CI e2e 只走成功路径。**未实测**（本机无 Windows；按代码路径与 `pg_ctl` 语义推断：被杀的 pg_ctl 不会连带停掉它已拉起的 postmaster）。
- **建议**：`pg_ctl start` 返回错误后，用独立的 `context.Background()`（带超时）跑一次 `pg_ctl status`，若在跑且 `identifiesPostgres` 指向本包二进制（与 `recoverPostmaster` 同一校验；此时 `pg.lock` 在手、启动前已确认无存活 postmaster，它只能是本次拉起的），置 `owned = true` 再退出循环；`pgctl immediate` 失败时不清 `owned`、把错误 `errors.Join` 进 `lastErr`，让 `abort()` 里的 `stopManaged` 再试一次（它有 `running()` 前置检查，重复无害）。把归属迁移抽成可被假 `pg_ctl` 驱动的 helper（或给 `start` 加开关让 POSIX 单测也走 `startManaged`），补「start 被取消 / 超时后 postmaster 仍存活 → abort 后 status 为未运行」用例；Windows 上补「`pg_ctl start` 期间关窗 → `postmaster.pid` 的 PID 已退出」的 e2e。

### R-36 2026-12-03【Medium】「包不完整由壳的失败页说明缺什么」没有落地：缺 `app\syntopica-server.exe` 时静默走远程并询问地址，缺 `pgsql` 时只有退出码

- **状态**：已修复
- **修复（2026-12-03）**：壳侧布局判定改为「壳目录下 `app` 是目录」即进本地模式；`missing_bundle_files()` 在 spawn 前检查 7 个必需文件，缺了走失败页「包不完整，缺少：…。请完整解压后再试。」（`LaunchError::IncompleteBundle`）。后端侧把「解析数据目录 → 打开边车日志 → 重定向 → 发一条带 `log_path` 的 `stage` 事件」提到定位 pgsql 之前，缺 pgsql 时错误落进边车日志，失败页能指到日志。
- **复核**：`cargo test` 新增 4 条（缺 server exe 仍为 Local、完整包无缺失、缺一个只列一个、缺包在 spawn 前被拒）；`cmd/server` 新增进程级用例（缺 pgsql → 退出码 1，stdout 有带 `log_path` 的 `stage`，日志里有 `Failed to locate embedded PostgreSQL`）。
- **位置**：`desktop/shell/src/config.rs:186-187`（`resolve_in` 只凭 `app\syntopica-server.exe` 是否为文件判定布局）；`backend-go/cmd/server/main.go:49-51`（`locateErr` 写 stderr 后 `return 1`，在监听、日志与 `reportStartup` 之前）
- **证据**：`resolve_in` 的 `bundled_here = bundled.is_file()`（权限不足也返回 false）；为假就落到远程链 `SYNTOPICA_SERVER_URL` / `shell.json` / 默认 `http://127.0.0.1:5100/`。解压不完整或杀软隔离了 `syntopica-server.exe` 时，用户看到的是「无法连接服务端 http://127.0.0.1:5100/」+「修改地址」——正是 desktop-shell 规格「双击 MUST 直接进入本地模式，MUST NOT 询问服务器地址或数据库」禁止的表现。`app\pgsql\bin\postgres.exe` 缺失时 Go 在监听前就退出，错误里虽有期望路径但只到 stderr（release 壳无控制台），失败页只能是「启动失败（退出码 1）；最后阶段或事件：无（尚未收到事件）」。文档写过头：`design.md:84`「包不完整由壳的失败页说明缺什么」、`desktop/README.md:132`「包不完整时窗口显示失败页，并写明缺哪个文件」、人工验收第 5 条——都只在显式设置 `SYNTOPICA_SIDECAR_BIN` 时成立（`LaunchError::NotFound` 才报文件名）。被删的 `start.cmd` 原来承担包完整性检查，现在只剩 CI 对 ZIP 的检查，用户侧的解压结果没人查。
- **建议**：布局判定放宽为「存在 `app\` 目录」（或 `app\configs`、`app\pgsql` 任一）即进本地模式，让 `spawn_local` 的 `LaunchError::NotFound(app\syntopica-server.exe)` 把缺的文件名报到失败页；壳侧（或 Go 在 `return 1` 前）对 `app\syntopica-server.exe`、`app\configs\config.yaml`、`app\frontend\index.html`、`app\pgsql\bin\{postgres,initdb,pg_ctl}.exe` 做存在性检查并在失败页列出缺失项；Go 侧把 `OpenLog` 提到 `ResolveBinDir` 之前、把定位错误写进 sidecar 日志，让这类失败也有日志路径。补单测「`app\` 在、server exe 缺 → 仍为 `Mode::Local`」。

### R-37 2026-12-03【Medium】README 的 Windows 人工验收第 6 条写的是 Windows 上没有实现的行为

- **状态**：已修复
- **修复（2026-12-03）**：改用 stdin 管道判存活——壳 spawn 边车时 `.stdin(Stdio::piped())` 并把写端存在 `SidecarHandle._parent_pipe` 里跨整个生命周期；边车 `WatchParentPipe()` 只在「设了 `SYNTOPICA_PARENT_PID` 且 stdin 是命名管道」时读 stdin，读到 EOF 即 `RequestShutdown("parent-exited")`（TTY 与 `/dev/null` 不监视，服务器装法不受影响）。Unix 上比较父进程号的方式保留。README 的人工验收第 6 条与行为表改成目标行为；CI 端到端冒烟加第二幕专验这条。
- **复核**：`cargo test` 新增 1 条（关闭管道后假 sidecar 以退出码 7 退出）；`cmd/server` 新增进程级用例（父进程号不变、只关管道 → 5 秒内以 0 退出且不发 `ready`）。[Windows CI run 47137528124](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47137528124)（隔离分支 `ci/desktop-s1-pipe-7e88d016`）的端到端冒烟第二幕通过：重定向 stdin 起边车 → `/health` 200 且 `pg=embedded` → 关闭 stdin → 30 秒内退出码 0、postmaster 退出、本包 postgres 无残留、端口释放。任务管理器强杀真机仍待用户顺手验一次（见 tasks 4.7）。
- **位置**：`desktop/README.md:159`
- **证据**：第 6 条：「在任务管理器结束 `Syntopica.exe` → 3 秒内 `syntopica-server.exe` 自行退出；再次双击能正常启动（上次强杀留下的 PostgreSQL 由启动前的残留检查收掉）」。同一 README 的行为表（:113）与已知限制（:120）、`docs/reference/deployment.md:248` 都写明 Windows 没有父进程监视（`watchParent` 靠 `os.Getppid()` 变化判定，Windows 的父进程号不随父进程死亡而改变），也没有 Job Object。实际：sidecar 与 postgres 都留在后台，且 sidecar 仍持有 `pg.lock`；再次双击的新 sidecar 在 `ensure` 的 `lockFile` 就失败（「another sidecar may be using it」），根本走不到 `recoverPostmaster`。按表验收必然「不符合」。
- **建议**：第 6 条改成 Windows 实际行为——强杀壳后 sidecar/PG 残留，需 `taskkill /F /IM syntopica-server.exe` 后再双击（此时 PostgreSQL 由残留检查收掉），或标「待 Job Object 切片」，与 :113/:120 对齐；tasks 6.4 的用户验收记录不要把第 6 条算作已覆盖。

### R-38 2026-12-03【Low】监听前的 `stage` 事件没有测试钉住「在 `listening` 之前」

- **状态**：已修复
- **修复（2026-12-03）**：`TestProcessEmbeddedShutdownDuringInitDB` 改为在按序事件上断言前两条依次是 `stage`、`listening`，且第一条的 `log_path` 非空。
- **复核**：该用例通过；把监听前的 `progress("")` 挪回 `startHTTP` 之后会让它变红。
- **位置**：`backend-go/cmd/server/main_test.go:142-143`；`cmd/server/main.go:118`
- **证据**：`TestProcessEmbeddedShutdownDuringInitDB` 先 `waitFor("listening")`（把之前的 `stage` 事件消费掉），再 `waitFor("stage")` 拿到的是 `listening` 之后 `initialize()` 发出的那条；两条的 `stage` / `log_path` 完全相同。把 `progress("")` 挪回 `startHTTP()` 之后，该测试照样通过。规格 sidecar-process-contract「包内库首启的阶段事件」里「`listening` 之前」这一句只靠 R-32 复核的「仍通过」背书。
- **建议**：在 `p.seen` 上断言前两条事件依次为 `stage`、`listening`，且 `seen[0]["log_path"]` 非空。

### R-39 2026-12-03【Low】CI「图标非空白」只采样源 PNG，没检查真正嵌进 exe 的那张

- **状态**：已修复
- **修复（2026-12-03）**：包布局自检补两道——`icons/icon.ico` 转成 256px 位图后采样（颜色数 ≥8），`Syntopica.exe` 的关联图标解码成位图后逐像素采样（≥16），并保留「不等于无图标二进制的系统默认图标」的比较。
- **复核**：[Windows CI run 47137528124](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47137528124) 的「包布局自检」通过：`icon.ico` 与 `Syntopica.exe` 关联图标的颜色采样都在阈值之上，且与无图标二进制的系统默认图标不同。
- **位置**：`.github/workflows/desktop-shell-windows.yml:258-277`
- **证据**：颜色采样读的是 `desktop/shell/icons/icon.png`（:258-264）；嵌入检查只比较 `Syntopica.exe` 与无图标 Go 二进制的 `ExtractAssociatedIcon` PNG 是否相同（:277）。若 `icon.ico` 被生成为空白而 `icon.png` 正常，两关都过——空白 ico 仍是一张与系统默认不同的图标。D15 :99 / tasks 4.6 / `10 写的「图标非空白且已嵌入 exe」实际是两个独立检查，没覆盖「嵌入的是空白图」。另：阈值 8 对当前图标（本机按 16px 网格采样 140 色）很宽。
- **建议**：对 `$shellIcon` 解码后做同样的采样（`ExtractAssociatedIcon` 取 32px 帧，空白帧只有 1 色）；阈值可提到 32。

### R-40 2026-12-03【Low】发布包布局下非法 `--server-url` 静默落到本地模式并初始化一个新库

- **状态**：已修复
- **修复（2026-12-03）**：`resolve_in` 先记「命令行是否出现过 `--server-url`（含 `=` 形式）」，出现过就不参与发布包自动本地模式，落回远程链让用户在远程失败页改地址；显式 `--local` 与 `SYNTOPICA_LOCAL=1` 仍强制本地。
- **复核**：新增 2 条单测（发布包 + 非法 `--server-url` → Remote；显式 `--local` 仍压过它）。
- **位置**：`desktop/shell/src/config.rs:180-187`
- **证据**：`arg_value` 给了但 `normalize` 失败时不报错，继续往下判；R-33 之后下一级在发布包里就是本地模式。用户在快捷方式里把远程地址写错（漏 scheme、多空格）时，双击直接起包内库、在 `%LOCALAPPDATA%\Syntopica` 建一个空库，而不是看到地址错误——「我的数据没了」的误导。既有单测 `invalid_arg_falls_through_to_next_level` 只覆盖非发布包布局。
- **建议**：`--server-url` 显式给出且非法时把 `normalize` 的错误文案送到失败页（不落到下一级）；至少加一条「发布包 + 非法 --server-url」的单测钉住选定的行为。

### R-41 2026-12-03【Low】R-27~R-33 之后的文档、注释与配置残留

- **状态**：已修复
- **修复（2026-12-03）**：`runtime.go` 关窗注释 20s → 90s；`desktop/README.md` 逐条对齐（便携包口径、地址优先级、`listening` 揭窗、stdin 管道、失败页文案、人工验收第 6 条）；design D13/D15 对齐并新增 D16；`proposal.md` 改「删除启动脚本，壳自动进本地模式」；`push.paths` 删掉已不存在的 `desktop/launcher/**`；`make-icon.py` 底色改为 `--raw-stone-50` `#faf7f2`（原来写 stone-50、实际取的是 Tailwind neutral-50）并重新生成图标；`docs/reference` 下 api/system、architecture/runtime、deployment 的 S0 口径（503 全拦、`ready` 才揭窗、20s 关窗、60s 固定超时）按现状改写；S0 `tasks.md` 补注说明启动脚本已被本 change 删除。
- **复核**：`doc-impact verify` 通过；全仓库已跟踪文件里 `start.cmd` / `start-local` 只剩 S0 的历史注记。
- **位置**：见各项
- **证据**：
  - `backend-go/internal/platform/localpg/runtime.go:32` 注释「壳在关窗后最多等 20s 就 SIGKILL 边车」——R-27 后壳等 90s，design D10 已改，注释没改。
  - `desktop/README.md:6`「本地模式目前只用于开发验证，不出安装包」——便携包就是本地模式（D15）；`:17-21` 地址优先级缺「发布包布局下环境变量与 shell.json 不生效」（:146 有写，顶部没有）；`:43-49` 打包节仍写 `cargo tauri build` → NSIS 安装包，与 D15「不做安装器」和 :124「解压即用的便携包」相左；`:77`「就绪后才显示窗口」、`:117`「窗口等 ready 才出现…进度页属 S1」——D13 已改为 `listening` 就导航、S1 启动屏已实现；`:103`「不注入数据库连接配置」——R-28 后 `local_command` 钉 `DATABASE_MODE=embedded` 并移除 `DATABASE_DSN`（:146 写对了）。
  - `openspec/changes/embedded-postgres-runtime/design.md:101` 一句话自相矛盾：先写「Windows CI 已回填…全绿」，句尾又留「包布局自检与端到端冒烟的 Windows CI 结果还没出来，」。`design.md:98` 与 `make-icon.py` 文档串说底色取 `--color-bg-base`（stone-50），实际 `PAPER=(250,250,249)` 是 neutral-50（stone-50 是 `#faf7f2`，`front/app/assets/css/main.css:165`）。`proposal.md:24`「`desktop/launcher` 简化」——实为删除。
  - `.github/workflows/desktop-shell-windows.yml:14` `push.paths` 仍含 `desktop/launcher/**`，目录已删除。
  - `docs/reference/deployment.md:219`「收到 `ready` 才显示窗口」「30s 无事件即强杀」、`:244`「≤20s」、`:246`「60s 未就绪」；`docs/reference/architecture/runtime.md:123`「启动期除本端点与 POST /admin/shutdown 外，所有路径都 503」——与 R-27/D12/D13 和「未就绪期放行页面」不符，而 tasks 7.3/7.4 已勾。
  - `openspec/changes/add-desktop-sidecar-bootstrap/tasks.md:60-61`（S0 仍活跃）仍把 `start.cmd` / `start-local.ps1` 当作产物与验收手段。
- **建议**：逐项对齐；`deployment.md` / `runtime.md` 随 tasks 7.3/7.4 一起补；`make-icon.py` 要么把 `PAPER` 改成 stone-50，要么改文档串。

### R-42 2026-12-11【High】实机：单杀壳后 PostgreSQL 不退出（管道 EOF 不是可靠信号）

- **状态**：已修复（待 Windows CI 第三幕 + 用户实机复验）
- **修复（2026-12-11）**：边车新增父进程存活监视 `WatchParentProcess`——Windows 上 `OpenProcess(SYNCHRONIZE)` 拿句柄后 `WaitForSingleObject`，父进程一终止即 `RequestShutdown("parent-exited")`；父进程已不存在时直接请求关停；Unix 仍是比较父进程号。管道 EOF 保留为辅助信号，但不再是唯一依凭。
- **复核**：`cmd/server` 与 `internal/app` 两包测试全绿；`GOOS=windows go vet` 过（新文件按 `//go:build windows` 编译）；CI 端到端冒烟加第三幕「父进程已死 + stdin 故意不关 → 边车 60s 内自退、退出码 0、postgres 与端口都释放」。
- **位置**：`backend-go/internal/app/parentwatch_windows.go`、`parentwatch_other.go`、`cmd/server/main.go:132-135,325-329`
- **证据**：用户用 run 48740315973 的包实测——任务管理器单独结束 `Syntopica.exe`，PostgreSQL 仍在；关掉那个控制台窗口才一起停。说明写端没有随壳关闭（强杀路径不保证），边车读不到 EOF。CI 第二幕是 PowerShell 亲自关闭 stdin，走的正是「写端干净关闭」这条理想路径，所以绿了。
- **建议**：父进程死亡属不可控的强杀路径，判定依据要用内核对象（进程句柄），不要用需要对方配合的管道状态。

### R-43 2026-12-11【Medium】Windows 上边车弹出控制台窗口

- **状态**：已修复（待 Windows CI + 用户实机复验）
- **修复（2026-12-11）**：壳 `local_command` 在 Windows 上加 `CREATE_NO_WINDOW`（0x08000000），边车不再分配控制台。
- **复核**：`cargo test` 93 通过；Windows 编译由 CI `编壳` 步骤覆盖（该分支仅在 `cfg(windows)` 编译）。
- **位置**：`desktop/shell/src/sidecar.rs:201-212`
- **证据**：用户实机描述「得关掉 cmd 才行」——那个窗口就是边车（控制台子系统程序）被壳拉起时系统分配的控制台；关窗口等于给控制台进程组发 `CTRL_CLOSE_EVENT`，数据库被硬杀，所以「关掉就都停了」。
- **建议**：GUI 壳拉起控制台子进程必须显式指定不建窗口；否则既难看，又制造了一条「用户误关窗口就硬杀数据库」的路径。
