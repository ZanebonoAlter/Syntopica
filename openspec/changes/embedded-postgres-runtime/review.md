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
