# add-desktop-sidecar-bootstrap 代码实现审查

审查日期 2026-11-28（第一轮）· 2026-11-28（第二轮复核）· 审查范围：`git status` / `git diff` 中属于本 change 的 Go 服务端 + Rust 桌面壳代码（见下）；对照 `specs/sidecar-process-contract/spec.md`（7 条 Requirement）、`specs/desktop-shell/spec.md`（delta ADDED 2 + MODIFIED 2）与主 spec `openspec/specs/desktop-shell/spec.md`、`design.md` D1–D11 / 伪代码 / 失败分支表、`tasks.md` 点名测试、`standard/backend/{code-style,lint,package-layout,testing}.md`。
第一轮：High 零条；Medium 2 条、Low 9 条。第二轮复核：R-1～R-11 全部修到位（其中 R-1 / R-9 待实机关闭），新发现 Low 2 条（R-12 / R-13）。两轮均只读审查：未改任何代码、design / specs / tasks。

## 1. 审查范围与基线

### 1.1 审了什么

**Go**（`backend-go/`）：`cmd/server/main.go`、`cmd/server/main_test.go`（新）；`internal/app/{router.go, runtime.go, lifecycle.go(新), readiness.go(新), shutdown_endpoint.go(新), bootstrap_test.go(新), runtime_shutdown_test.go}`；`internal/platform/config/{config.go, config_test.go}`；`internal/platform/database/db.go`；`internal/platform/testutil/testutil.go`。为核对 nil 安全与服务器装法零回归，顺带读了 `internal/tagmanagement/wire.go:StopDescriptionRepairExecutor`、`service/core/tag_queue.go:GetTagQueue/Stop`、`internal/reader/service/ai_detection_worker.go:Stop`、`internal/platform/middleware/cors.go`、`configs/config.yaml`、`scripts/dev/start-dev.sh`、`cmd/{admin,rebuild-topics,verify-*}/main.go` 的 `InitDB` 调用点，以及 `git show HEAD:` 下的旧 `main.go` / `router.go` / `runtime.go` 关停段。第二轮补读 `docs/reference/deployment.md`「优雅停机与启动期健康检查」（R-10）。

**Rust**（`desktop/shell/`）：`Cargo.toml`、`Cargo.lock`（仅 `+libc`）、`src/{config.rs, main.rs, sidecar.rs(新)}`；为核对远程模式零回归与失败页交互读了未改动的 `src/nav.rs`、`ui/error.html`、`ui/error.js`。

**跳过**：`.pi/`、`openspec/changes/add-server-capability-negotiation/proposal.md`（非本 change）；`docs/reference/*`、`desktop/README.md`、`desktop/lab/shell_sim.py` 的文档改动（tasks 5 / 3.2，不在代码审查范围；第二轮只核对了 R-10 对应的一节）。

### 1.2 跑了什么（树莓派，单包串行，按 brief 约束）

**第一轮**

| 命令 | 结果 |
| --- | --- |
| `gofmt -l` 本 change 14 个 Go 文件 | 无输出 |
| `go vet ./cmd/server ./internal/app ./internal/platform/config ./internal/platform/database` | 0 报错 |
| `golangci-lint run --timeout 9m ./internal/app/... ./internal/platform/config/... ./cmd/server/...`（tasks §7 第 1 条） | `0 issues.` |
| `go test -p 2 -short -count=1 ./internal/app -run '<点名 8 用例>' -v` | 8 个顶层用例全 PASS，0.12s |
| `go test -p 2 -short -count=1 ./internal/app -run 'TestShutdown\|TestRunServer\|TestSetupGracefulShutdown'` | ok，0.86s |
| `go test -p 2 -short -count=1 ./internal/platform/config -run 'TestServerListenAddr\|TestServerPortDefaults'` | 3 PASS |
| `go test -p 2 -short -count=1 ./cmd/server -v` | 3 SKIP，`-short` 跳过干净 |
| `cargo test -j 2` / `cargo check -j 2` | 49 passed；无 warning |

**第二轮复核**

| 命令 | 结果 |
| --- | --- |
| `gofmt -l cmd/server/main_test.go internal/app/runtime.go internal/app/bootstrap_test.go` | 无输出 |
| `go vet ./cmd/server ./internal/app` | 0 报错 |
| `golangci-lint run --timeout 9m ./internal/app/... ./cmd/server/...` | `0 issues.` |
| `go test -p 2 -short -count=1 ./internal/app -run 'TestLifecycleEmit\|TestReadinessGate\|TestAdminShutdownGuard\|TestIsLoopbackAddr\|TestRequestShutdownOnce\|TestRequestShutdownDuringDegraded\|TestWatchParent\|TestListenAddrRandomPort\|TestShutdown\|TestRunServer\|TestSetupGracefulShutdown' -v` | 35 个顶层 / 子用例全 PASS（含新增 `TestRequestShutdownDuringDegraded` 0.05s），0.99s |
| `go test -p 2 -short -count=1 ./cmd/server -v` | 4 SKIP（新增 `TestProcessShutdownWhileDegraded` 也在 `requireServerBin` 处干净跳过，`//go:build !windows` 在 Linux 下编译通过） |
| `cargo test -j 2` | 63 passed（第一轮 49 + `main.rs` 新增 14），0.35s |
| `cargo check -j 2` | Finished，无 warning |

**两轮均未跑**（brief 禁止）：`./cmd/server` 不带 `-short`（Docker 进程级）、`go test ./...` / `go build ./...` 全量、`cargo run`、实机 GUI 验收、`desktop/lab/shell_sim.py`。
**未能验证**：Windows 可编译性（本机无 `rustup target`，仅静态读 `cfg`）；`-race`（arm64 ThreadSanitizer 不可用，靠读代码判竞争）。

### 1.3 对照的 spec / design

- `sidecar-process-contract`：先监听后初始化 + 两态 `/health`；未就绪拒绝业务请求；stdout 生命周期事件；`SERVER_LISTEN_ADDR` / 随机端口；环回关停端点（403 / 415 / 幂等 / degraded 可用）；`SYNTOPICA_PARENT_PID` 父监视；服务器装法兼容。
- `desktop-shell` delta：本地模式拉起 sidecar；启动失败 / 退出失败页与重试；远程失败页 Requirement（MODIFIED 范围说明）；关闭即退出不留残留（HTTP 关停 → 20s → 强杀进程组）。
- `design.md` D1（bootstrap 路由 + SwapHandler）、D4（`RequestShutdown` 等 `initDone`）、D7 补充（重试保持窗口可见 / 本地拒绝修改地址；第二轮实现期补了「导航 → 等页面 `Finished` → 才显示，10s 兜底揭窗」）、D8（TcpStream + libc）、「失败与边界分支汇总」表。
- `tasks.md` §1–§3 点名的 10 个测试名全部存在且 PASS（见 §4）。

## 2. 结论（第二轮复核后）

**可归档**。R-1～R-11 全部修到位：两条 Medium（R-1 壳在 listening 后 / ready 前不发关停请求、R-2 `initDone` 等待路径零测试）已有代码修复 + 单测 / 进程级覆盖；Low 九条按建议落地（R-10 落在 `deployment.md:138-158`，表述与代码一致）。复核新发现两条 Low（R-12 `run_shutdown` 未撤销揭窗等待、R-13 degraded 进程级用例在快机器上会抖），都不阻塞归档，可随手修或记入 follow-up。

**部署回归补记（2026-11-28 23:00）**：按 tasks §7 把新后端部署到 5100 后的 curl 检查抓到 **R-14（High）**——SPA 兜底中间件吞掉 `POST /admin/shutdown`。这是两轮审查与全部自动化测试的盲区（进程级测试的运行目录没有 `frontend/`）。已当日修复（白名单 + 结构性放行）并补回归测试，5100 复验 415 / 403 通过；结论仍为可归档，前置条件不变（2.3–2.5 实机窗口验收）。

**仍需实机验证**（树莓派 labwc 会话，人在屏幕前；命令同 tasks §7「实机验收-壳」）：

1. **R-1 ready 前关窗走优雅退出**：`SYNTOPICA_SIDECAR_BIN=<新 server 二进制> cargo run -j 2 -- --local`，在 `listening` 事件后、窗口出现前（树莓派约 10s）触发会话注销 / `ExitRequested`；验 sidecar 以退出码 0 先于壳退出、壳不挂满 20s（看壳 stderr 无「强杀进程组」行、`pgrep -f syntopica-server` 无输出）。
2. **R-9 就绪后不闪占位失败页**：同一启动流程肉眼观察窗口出现时已是 SPA 首帧（非「无法连接服务端」页）；再验加载失败分支——用 `SYNTOPICA_SIDECAR_CWD` 指向缺 `frontend/` 的目录起 sidecar，窗口须在 10s 内兜底出现且 stderr 有「兜底揭窗」行。
3. **R-9 / R-11 失败页重试重拉**：就绪后 `pkill -f syntopica-server` → 窗口转「本地服务已退出」→ 点「重试」→ 新随机端口进入应用；连点「重试」只拉起一个 sidecar（`pgrep -c` 为 1）。
4. **R-12（若不修）关窗竞态**：就绪瞬间（窗口刚出现前后）注销会话，观察窗口是否在壳退出前重新弹出——出现即复现；修后应不出现。
5. **R-5 / 父监视真杀**：`python3 desktop/lab/shell_sim.py orphan`（父进程 SIGKILL）→ sidecar 3s 内退出、无残留；进程级 `TestProcessParentWatch` 的实测毫秒在 Docker 下 ≥3 次不落入「WARNING」档。

另：R-2 的进程级用例 `TestProcessShutdownWhileDegraded` 需 Docker（本次 `-short` 跳过未实跑），以主线程 `go test ./cmd/server -run TestProcess -v` 跑绿为准；R-13 是它在那次实跑之后的加固建议。

### 审毕无发现的重点项（第一轮 brief 点名、逐项核过；第二轮未变）

- **`SwapHandler` 数据竞争（brief 2）**：无竞争。`ServeHTTP` 读 `s.h` 走 `mu.RLock()`、`Swap` 写走 `mu.Lock()`（`runtime.go:675-695`），`http.Server.Handler` 本身从不被改写；`Swap` 在 `gate.SetReady()` 之前完成，放行前完整路由已就位。RWMutex 读锁在每个请求上有一次开销，Go 1.25 下可换 `atomic.Pointer[http.Handler]` 省掉读锁，属微优化、非必要。
- **关停只跑一次 / 无死锁（brief 1）**：三条触发路径都经 `shutdown.once`；`started.Store(true)` 在 `<-initDone` 之前，所以 main 在阶段之间一定能看到；`initDone` 由 `SetupGracefulShutdown` 在 `setTargets` 之后关闭，序列醒来时 `rt`/`srv` 已是终值；`main` 只有「到达 `SetupGracefulShutdown`」或 `Fatalf`/panic 退出两种结局，不存在「`RequestShutdown` 永久等 `initDone`」的组合（`StartRuntime` 卡死时由壳的 20s + SIGKILL 兜底；服务器装法下 SIGTERM 在 init 期仍是默认硬杀，与变更前一致——旧代码 `signal.Notify` 同样在 `StartRuntime` 之后）。序列每步对 `rt == nil` 安全：`srv != nil` 守卫 HTTP 步、`rt != nil && rt.appCancel != nil` 守卫 repair、`rt != nil && rt.Registry != nil` 守卫 registry、workers 步靠 `GetTagQueue()`/`GetAIDetectionWorker()` 单例 + goroutine 内 `recover`（degraded 期 `repository.Repo == nil` 时 `GetTagQueue` 的 panic 被 workers 步的 recover 吞掉，进程随即退出）。`resetShutdownForTest` 只在 `_test.go` 内、生产路径不触达，不掩盖生产问题；它要求相关用例不 `t.Parallel()`，当前都满足。
- **就绪门与 bootstrap 路由（brief 3）**：`stage` 闭包每阶段先 `gate.SetStage(name)` 再 `timer.Run`（`main.go:76-79`），`/health` 的 `stage` 与 `ready` 的 `stages` 同名；bootstrap 路由对未匹配路径走 gin `allNoRoute`（含全局中间件）→ 503 而非 404（`TestReadinessGate` 对 `/` 与 `/api/tasks/status` 实测）；`/admin/shutdown` 放行后 GET 得 404、POST 得 415（非 JSON），门没拦；完整路由里 `/health`、`/admin/shutdown` 再次注册（`router.go:48-49`），Swap 后门仍在。
- **两道闸（brief 4）**：`net.SplitHostPort` + `net.ParseIP(...).IsLoopback()` 覆盖 `127.0.0.0/8`、`[::1]`、`::ffff:127.0.0.1`（`IP.IsLoopback` 对 4-in-6 走 `To4()`，第二轮起有单测），不读 `X-Forwarded-For`；`mime.ParseMediaType` 容忍 `; charset=utf-8` 并小写化；空体 `io.EOF` → 200，非法 JSON → 400，无 Content-Type / `text/plain` → 415；`c.JSON(200)` 在 `go request(...)` 之前，顺序正确。
- **服务器装法零回归（brief 5）**：`ResolveListenAddr` 未设 `SERVER_LISTEN_ADDR` 时仍 `:5100`（全接口）；`signal.Notify(SIGINT, SIGTERM)` 与 `RequestShutdown` → 四步 → 退出 0 不变；AutoMigrate → RunMigrations 次序与旧 `InitDB` 一致（`main.go:112-124`）；`InitDB` 对其它 `cmd/*` 仍是 Connect + AutoMigrate + 版本迁移（`db.go:41-60`），`cmd/admin`、`rebuild-topics`、`verify-*` 调用不变；`DEMO_READ_ONLY=1` → `runtime = nil` → `SetupGracefulShutdown(nil, srv)` 仍摘端口、跳 registry；`Serve` 非 `ErrServerClosed` 错误仍 `Fatalf`（退出码 1）。
- **红线 8（brief 6）**：`/api/tasks/status` handler 未改，就绪门在 ready 后整体放行，`TestProcessReadOnly` 进程级断言 200 + 零计数对象（主线程已跑绿，本次 `-short` 下跳过）。
- **Rust 壳（brief 7）**：事件循环四条边（ready 前退出 / 60s 超时 / ready 后退出 / 重试重拉）与 design 图 2 对得上（`transition` / `exit_reason` 单测齐）；退出码竞态修法成立——`watch_exit` 与关停序列共用 `Mutex<Child>`，std 的 `try_wait` 缓存退出状态，先收尸的一方能被另一方看到同一状态；看门狗不会误杀重试后的新 sidecar——60s 截止时间是 `monitor` 局部变量，重拉走新线程、新 `LoopState`，`Decision::Kill` 只对 `launched.child` 动手；`CloseRequested` / `ExitRequested` 防重入靠 `SHUTTING_DOWN.swap`，`app.exit(0)` 再触发的 `ExitRequested` 不再 `prevent_exit`，`RunEvent::Exit` 时句柄已被摘，`kill_process_group` 对已退出进程是 no-op；`process_group(0)` + `kill(-pgid, SIGKILL)` 前先 `try_wait` 判已退出，避免 pid 回收后误杀；僵尸回收：`watch_exit` 轮询 `try_wait`、`wait_timeout` 内也是 `try_wait`，三条收尾路径都会收尸；stdout 读线程在 `tx.send` 失败时 `break`、EOF 自然退出，`mpsc::channel` 无界故 `send` 永不阻塞，不会永久卡；`TcpStream` 手写 POST 字节正确（`POST path HTTP/1.1` / `Host` / `Content-Type: application/json` / `Content-Length` / `Connection: close` / 空行 / 体），状态行走既有 `nav::parse_status_line`；`set_server_url` 本地模式拒绝且不写 `shell.json`；Windows `cfg`：`libc` 只在 `[target.'cfg(unix)'.dependencies]`，`libc::kill` 与 `CommandExt::process_group` 都在 `#[cfg(unix)]` 内，`kill_process_group` 有 `#[cfg(windows)]` 版本，真进程单测全部 `#[cfg(unix)]`——静态读判断可编译。
- **远程模式零回归（brief 8）**：config.rs 既有 7 个远程解析用例未改语义、仍 PASS；`ui/error.html`、`nav.rs` 未改；单实例门闩在远程模式下 `setup` 里 `show()` 后立即 `shown=true`，二次启动仍 `unminimize/show/focus`，与变更前一致；第二轮 `on_page_load` 揭窗门只在 Local 分支注册，远程建窗路径不经过 `ShowGate`。
- **测试质量（brief 9）**：`TestMain` 的 `go build` 失败输出带 `CombinedOutput`，可读；临时目录 `t.TempDir()` + `os.RemoveAll(dir)`；`childEnv` 剔除 `SERVER_PORT` / `SERVER_LISTEN_ADDR` / `DATABASE_DSN` / `DEMO_READ_ONLY` / `SYNTOPICA_PARENT_PID`，永不触 5100 与开发库；`requireServerBin` 在 `testutil` 之前调用，`-short` 不起 Docker。阈值见 R-5。
- **制品一致性（brief 10）**：D1 / D4 / D7 补充 / D8 与代码一致；`db-connect` 阶段实际计时了真实 `Connect`（design 伪代码写「已完成，仅记时」），比设计更准；代码多出 design 未写的三处（都有益）：`Decision::Kill` 后 `KILL_GRACE=5s` 等 `Exited` 再报「启动超时」、`RunEvent::Exit` 兜底强杀、spawn 后未 listening 关窗的「短等 2s 端口 → 等不到只等 5s 再强杀」（与 D8「未起则跳过 HTTP 直接收尾」不冲突，design 未写细节）。第一轮唯一不一致（「ready 前关窗 → 照常优雅退出」在壳侧不成立）已由 R-1 修复消解。

## 3. 发现表

### R-1 2026-11-28【Medium】本地模式「listening 后、ready 前」关窗 / 退出请求不发关停请求，空等 20s 后 SIGKILL
- **状态**：已修复（待实机验证：listening 后 ready 前触发退出，sidecar 须以退出码 0 先于壳退出且壳不挂满 20s）
- **位置**：`desktop/shell/src/main.rs:178`（`Decision::None => {}` 不调 `sync_handle`）、`:237-241`（`sync_handle` 只在 Navigate / Kill / Fail 分支被调）、`:266-269`（`run_shutdown` 以 `handle.port` 决定是否 `post_shutdown`）；`desktop/shell/src/sidecar.rs:327-333`（`shutdown_plan(true, None)` 单测注释把「还没 listening」与「listening 后 ready 前」混为一类）
- **问题**：`Listening` 事件只更新 `monitor` 局部的 `LoopState.port`，`SidecarHandle.port` 直到 `ready` 才同步。用户在这段窗口（树莓派上约 10s）关窗 / 收到 `ExitRequested`（会话注销）时，`run_shutdown` 拿到的 `port` 是 `None` → 不发 `POST /admin/shutdown` → `wait_timeout(20s)` 等一个没人叫停、马上就会 ready 并一直跑的进程 → 20s 后 `kill(-pgid, SIGKILL)`。结果：壳挂 20s、sidecar 被硬杀（可能已跑起调度器，下次启动靠 `resetStaleStates` 收敛）。design「失败与边界分支汇总」明写「ready 前关窗 → `/admin/shutdown` 不被就绪门拦，照常优雅退出」，服务端一侧也专门为此把端点挂在 bootstrap 路由上，壳却不用。触发条件是隐藏窗口的 `CloseRequested`（UI 上点不到）或 `ExitRequested`，所以不评 High。
- **证据**：读码；第一轮 `cargo test` 49 PASS 但无覆盖此路径的用例。未实机复现。
- **建议**：`Decision::None` 分支也调 `sync_handle(&sidecar, &state)`（或 `Listening` 时单独同步 `port`）。另：`post_to == None` 分支（spawn 后 ~1s 内、尚未 listening）同样是空等 20s——此时无在途作业，可短等（如 ≤5s）`listening` 再 post，等不到就直接强杀，不必等满 20s；`shutdown_plan` 单测注释同步改。实机验收补一条：`listening` 后 `ready` 前关窗 → sidecar 退出码 0。
- **复核**：修到位。`main.rs:235-240` 新增 `advance()`，`monitor` 每步 transition 后都 `sync_handle`（`listening` 即同步端口，单测 `listening_syncs_port_into_handle_before_ready`）；`run_shutdown`（`:386-413`）对 `ShutdownPlan::AwaitPort` 先 `await_port(≤2s, 50ms 轮询句柄)`，等到端口就 POST + 等满 20s，等不到 `exit_wait_timeout(None)` 只等 5s 再强杀（`sidecar.rs:321-349`，单测 `shutdown_plan_awaits_port_before_listening` / `await_port_*` 三条）；`await_port` 只在持锁瞬间读句柄、sleep 前释放，与 `monitor` 的 `sync_handle` 无死锁；`Decision::Kill` 与 `run_shutdown` 争 `Child` 锁只会让 monitor 线程晚退，不死锁。design 未写「短等」细节，与 D8 不冲突。未实机。

### R-2 2026-11-28【Medium】`RequestShutdown` 的「degraded 期等 `initDone`、拿到完整 runtime 再跑序列」路径零自动化覆盖
- **状态**：已修复
- **位置**：`backend-go/internal/app/runtime.go:538-549`（`<shutdown.initDone` 在 `once.Do` 内）；`backend-go/internal/app/bootstrap_test.go:208`（`TestRequestShutdownOnce` 在 `SetupGracefulShutdown` 之后才触发）；`backend-go/cmd/server/main_test.go:74-120`（`TestProcessLifecycle` 在 `ready` 之后才发关停）
- **问题**：这是本 change 最棘手的并发路径——请求先到、`started` 置位、main 据此跳过后续阶段、`SetupGracefulShutdown` 关 `initDone`、序列醒来时 `rt` 必须是终值且只跑一次、main 不 `SetReady` 不发 `ready` 事件。第一轮没有任何测试在 `SetupGracefulShutdown` 之前调用 `RequestShutdown`，进程级测试也没有在 degraded 期打 `/health` / `/api` / `/` 或发关停。spec Scenario「未就绪期间也可关停」只有「就绪门放行该路径」的间接证据，端到端未验证。
- **证据**：读码 + 第一轮 `go test -run` 实跑上述用例，断言内容如位置所述。
- **建议**：(a) 单测：先 `RequestShutdown("x")` 于独立 goroutine，断言 `<-done` 在 `SetupGracefulShutdown` 前不关闭、`ShutdownRequested()` 为真；再 `SetupGracefulShutdown(rt, srv)`，断言 `done` 有界关闭、`stopRegistryFn` 恰一次且收到的是传入的 `rt`。(b) 进程级（`main_test.go`）：`listening` 后立刻 `GET /health`（503 + `state=degraded` + 非空 `stage`）、`GET /api/tasks/status` 与 `GET /`（503 + `Retry-After: 1`），随即 `POST /admin/shutdown` → 200，`waitExit` 退出码 0，`shutdownSteps()` 为 `[start, done]`，`eventsOf("ready")` 为空。
- **复核**：两条都按建议落地。`bootstrap_test.go:297` `TestRequestShutdownDuringDegraded`：started 即置位、`done` 在 `SetupGracefulShutdown` 前 50ms 不关、`RequestShutdown` 不返回、registry / workers 零次 → 登记后 `done` 有界关闭、`stopRegistryFn` 恰一次且 `require.Same` 登记的 rt、shutdown 事件 start/done 各一行、重复调用不再跑（第二轮实跑 PASS 0.05s）。`main_test.go:134` `TestProcessShutdownWhileDegraded`：listening 后立刻三连 503（`/health` 带 `state=degraded` + 非空 `stage`；`/api/tasks/status`、`/` 带 `Retry-After: 1`）→ POST 200 → `waitExit(30s)` 退出码 0 → `shutdownSteps=[start,done]` → `eventsOf("ready")` 为空（`:175`）→ 端口已释放；本次 `-short` 跳过未实跑，以主线程 Docker 跑绿为准。该用例的快机器抖动风险另记 R-13。

### R-3 2026-11-28【Low】`RequestShutdown` 丢了旧 `SetupGracefulShutdown` 的 `defer close(done)` 兜底
- **状态**：已修复
- **位置**：`backend-go/internal/app/runtime.go:538-549`
- **问题**：旧实现 `go func() { defer close(done); ... runShutdownSequence() }()`，序列外层 panic 也会关 `done`。第一轮的实现在 `once.Do` 内 `close(shutdown.done)` 是最后一句；若 `EmitLifecycle` / `targets()` 等序列之外的语句 panic，`done` 永不关闭、main 在 `RunServer` 永久阻塞，且 `sync.Once` 把 panic 视为已完成，后续 `RequestShutdown` 直接返回这个永不关闭的 `done`。当前这些语句实际不会 panic，所以是 Low。
- **证据**：读码；对照 `git show HEAD:backend-go/internal/app/runtime.go:578-597`。
- **建议**：`once.Do` 内改为 `defer close(shutdown.done)`（放在 `EmitLifecycle("shutdown","start")` 之前），保持旧兜底语义。
- **复核**：`runtime.go:543` `once.Do` 第一句后即 `defer close(shutdown.done)`，注释写明理由；既有关停用例与 `TestRequestShutdownDuringDegraded` 第二轮全 PASS。

### R-4 2026-11-28【Low】`RunServer` 的 `serveErr` 转发 goroutine 永不退出
- **状态**：已修复
- **位置**：`backend-go/internal/app/runtime.go:729-733`
- **问题**：`serveErrCh` 由 `ListenAndServe` 的 `Serve` goroutine 写入、从不关闭；正常关停路径它不写值，转发 goroutine `if err, ok := <-serveErr` 永久阻塞。生产进程随即退出无感；测试里每次 `ListenAndServe` + `RunServer` 多泄漏一个 goroutine。
- **证据**：读码。
- **建议**：转发 goroutine 改 `select { case err, ok := <-serveErr: if ok { errCh <- err }; case <-done: }`。
- **复核**：`runtime.go:731-741` 已是 `select` 同时等 `serveErr` 与 `done`，注释写明 `serveErrCh` 从不关闭；`TestRunServer_*` 三条与 `TestListenAddrRandomPort` 第二轮 PASS。

### R-5 2026-11-28【Low】`TestProcessParentWatch` 的 3s 硬上界含进程退出探测延迟，树莓派多会话下有抖动风险
- **状态**：已修复
- **位置**：`backend-go/cmd/server/main_test.go:180`
- **问题**：`took` 从测试进程读到 `ready` 行起算，到 `cmd.Wait()` 返回为止，中间是「1 个 tick（1s）+ 四步序列（DEMO_READ_ONLY 下毫秒级）+ `cmd.Wait` 等管道 EOF + 调度延迟」。spec 写的是「3 秒内」，测试忠实于 spec，但本机负载也算进了 3s。
- **证据**：读码；第一轮 `-short` 跳过未实跑。
- **建议**：保留 spec 口径的断言，断言 `took <= 3s + 进程退出探测余量（如 1s）` 并在失败信息里打印实测值。
- **复核**：`main_test.go:238-247`：主体仍 3s，`exitProbeSlack = 1s`，>3s 只 `t.Logf("WARNING…")`、>4s 才 `require.LessOrEqual` 失败，实测毫秒始终打印；未实跑。

### R-6 2026-11-28【Low】`main_test.go` 用 `syscall.Kill`，Windows 下测试包不可编译
- **状态**：已修复
- **位置**：`backend-go/cmd/server/main_test.go:405`
- **问题**：`syscall.Kill` 在 Go 的 windows 构建里不存在，`go vet` / `go test ./cmd/server` 在 Windows 下编译失败。D10「Go 代码在 Windows 上可编译」若包含测试则不成立；`runtime_shutdown_test.go` 用的 `syscall.SIGTERM` 在 Windows 有定义，无碍。
- **证据**：读码 + Go 标准库 `syscall` 包 windows 构建的导出表（`Kill` 不在其中）。
- **建议**：最省事是文件头加 `//go:build !windows`（进程级测试只面向 Linux/macOS 开发机，Windows 不跑 testcontainers），或把 `unusedPID` 挪进带 `//go:build unix` 的独立文件。
- **复核**：`main_test.go:1` `//go:build !windows`，Linux 下 `go vet` / `go test -short` 编译通过。

### R-7 2026-11-28【Low】两处白盒测试的口径：`TestStageTimer` 可并入点名用例，`TestIsLoopbackAddr` 建议补 4-in-6 用例
- **状态**：已修复
- **位置**：`backend-go/internal/app/bootstrap_test.go:71`（`TestStageTimer`）、`:196`（`TestIsLoopbackAddr`）
- **问题**：`test-design.md`「白盒是临时验证」+ tasks 未点名 → `TestStageTimer` 是纯函数探针，`TestLifecycleEmit` 已断言 `stages` 内容，可并入（`Stages()` 返回副本这条断言挪过去即可）。`TestIsLoopbackAddr` 守的是安全边界，建议保留，但第一轮只覆盖 `127.0.0.1`、`127.5.6.7`、`[::1]`，没有 `::ffff:127.0.0.1`（双栈监听 `:5100` 下 IPv4 环回客户端的真实形态之一）。**tasks 点名的 10 个测试全部保留，不建议删。**
- **证据**：读码 + 第一轮 `go test -run` PASS。
- **建议**：`TestStageTimer` 并入 `TestLifecycleEmit`；`TestIsLoopbackAddr` 加 `require.True(t, isLoopbackAddr("[::ffff:127.0.0.1]:5000"))`。
- **复核**：`TestStageTimer` 已删、计时与副本断言并入 `TestLifecycleEmit`（`bootstrap_test.go:39-45`）；`TestIsLoopbackAddr`（`:198`）`:202` 新增 `::ffff:127.0.0.1`；第二轮两者 PASS。

### R-8 2026-11-28【Low】Rust 三处死代码 / 过期文案
- **状态**：已修复
- **位置**：`desktop/shell/src/main.rs:42-47`（`SidecarHandle.ready`）、`:221-222`（`next_signal` 的 `state.timed_out` 分支）、`desktop/shell/Cargo.toml:5`
- **问题**：`SidecarHandle.ready` 只在 `sync_handle` 被写、无处被读（`run_shutdown` 只用 `port`）；`next_signal` 的 `timed_out` 分支不可达（`Decision::Kill` 后 `monitor` 直接 `return`）；`Cargo.toml` description 仍写 `(remote mode)`。`cargo check` 未报 unused 是因为字段有写入。
- **证据**：读码 + 第一轮 `cargo check` 无 warning。
- **建议**：删 `ready` 字段（或让 `run_shutdown` 用它区分文案）；删 `timed_out` 分支；改 description。
- **复核**：`SidecarHandle` 只剩 `port` + `child`（`main.rs:48-51`）；`next_signal`（`:304-313`）只剩 `ready` 分支；`Cargo.toml:5` 改为 `(remote + local sidecar mode)`；`cargo check` 无 warning。

### R-9 2026-11-28【Low】本地模式隐藏占位页是 `error.html`，`navigate` 后立即 `show()` 可能先闪「无法连接服务端」
- **状态**：已修复（待实机验证：窗口出现时须已是 SPA 首帧而不闪占位失败页；加载不发 Finished 时须 10s 内兜底揭窗）
- **位置**：`desktop/shell/src/main.rs:333`（占位 `WebviewUrl::App("error.html")`）、`:186-187`（`navigate` 后紧接 `show()`）
- **问题**：WebView 导航是异步的，`show()` 在 `navigate()` 返回后立即执行，新页面首帧前显示的是旧页面——即带「无法连接服务端 / 重试 / 修改地址」按钮的 `error.html`（无 query，reason 显示「未知错误」）。树莓派上 SPA 首帧可能要几百毫秒到秒级，用户会看到一闪而过的失败页。spec 字面（「收到 ready 后导航并显示」）是满足的，所以不评 Medium。
- **证据**：读码推断；无 GUI 实机，未验证闪烁时长。
- **建议**：占位改为空白文档（`about:blank` 或一个最小 HTML），或用 tauri 的页面加载事件（`on_page_load`）在 SPA 首次加载完成后再 `show()`——后者与 D7「不新增进度页」不冲突。
- **复核**：按 Alternative 落地。`ShowGate`（`main.rs:56-101`）+ `reveal_when_loaded`（`:328-341`，在 `navigate` 之前挂等待，窗口已可见则不挂）+ `on_page_load` 只在 Local 分支注册（`:500-509`，`PageLoadEvent::Finished` 且 `same_origin` 才揭窗）；10s `REVEAL_FALLBACK` 以 `generation` 令牌 `claim_fallback` 防重复，`shown.swap` 二次兜底；`fail()` 先 `cancel()` 再直接 `show()`（`:365-380`）；`monitor` 的 `Navigate` 分支 navigate 失败走 `fail()` 撤销等待（`:274-278`）。读码核过：占位 `error.html` 自身的 `Finished` 与失败页的 `Finished` 都因 origin 不同不匹配；`Finished` / `cancel` / 新一次等待都会让旧兜底作废；无双重 show。14 条单测（`show_gate_*` 3、`reveal_when_loaded_arms_only_while_hidden`、`show_gate_fallback_claims_*`、`reveal_fallback_*` 4）第二轮全 PASS。design D7 已补「review 后定」一段。唯一残余见 R-12。未实机。

### R-10 2026-11-28【Low】环回闸与 JSON 闸的 CSRF 论证有两个部署前提，deployment.md 应写明
- **状态**：已修复
- **位置**：`backend-go/internal/app/shutdown_endpoint.go:53-60`（按 `RemoteAddr` 判定）；`internal/platform/middleware/cors.go:14-24`（`CORS_ORIGINS=*` 时对任意 Origin 回 ACAO）；design「Risks」第 7 行
- **问题**：(a) 若服务端前有同机反向代理（nginx → 127.0.0.1:5100），所有外部请求的 `RemoteAddr` 都是 127.0.0.1，环回闸失效，只剩 JSON 闸——局域网 `curl -H 'Content-Type: application/json'` 经代理即可停机；(b) design「跨源 JSON 需预检，CORS 中间件对未授权 Origin 不回 ACAO」依赖默认 `cors.origins` 白名单（`configs/config.yaml:25-27` 只有 localhost:3000/3001），`CORS_ORIGINS=*` 时预检放行，本机浏览器里的任意网页可对 `127.0.0.1:5100` 发 JSON 停机。两者都是部署选择，默认配置下安全；不是代码缺陷。
- **证据**：读码；`cors.go:16` 的 `allowed == "*" || allowed == origin`。
- **建议**：tasks 5 的 `deployment.md` 条目补两句：不要把 `CORS_ORIGINS` 设成 `*`；有同机反代时 `/admin/shutdown` 对公网可达，需在反代层屏蔽该路径。
- **复核**：`docs/reference/deployment.md:138-158`「优雅停机与启动期健康检查」已写「判定按连接对端地址（不看 `X-Forwarded-For`）」+「两个部署前提」：① 同机反代 / 隧道把外部请求伪装成环回、只剩 JSON 闸（建议反代层屏蔽该路径）② `CORS_ORIGINS=*` 放行跨源 JSON 预检（默认白名单安全）——与 `shutdown_endpoint.go` / `cors.go` 行为一致；同节对 Docker 端口映射（对端为 Docker 网关 → 403）、`/health` 503 两态、stdout 事件的描述也与代码相符。

### R-11 2026-11-28【Low】`probe_server` 本地模式的「在跑则不重拉」检查与句柄写入之间无锁衔接
- **状态**：已修复
- **位置**：`desktop/shell/src/main.rs:66-72`（锁内 `is_some()` 后释放，再 `start_sidecar`）、`:153-157`（后台线程 `spawn_local` 返回后才写句柄）
- **问题**：两次并发 `probe_server` 都看到 `None` 会各 spawn 一个 sidecar。第一轮只有 `error.js` 的 `busy` 门闩在 UI 层挡，Rust 层无保护；`setup` 首次拉起时窗口隐藏、点不到重试，所以实际不可达，Low。
- **证据**：读码；`error.js:15-21` 的 busy 门闩。
- **建议**：`probe_server` 在锁内先置一个 `starting` 占位（或直接在锁内 `spawn_local`——spawn 毫秒级，持锁可接受），失败时清回 `None`。
- **复核**：按 Alternative 落地：`start_sidecar`（`main.rs:201-232`）后台线程内同一把锁完成「`slot.is_some()` 检查 → `spawn_local` → 写句柄」，spawn 失败句柄保持 `None`，锁在块尾释放后 `fail()` 再拿锁摘句柄；`probe_server` 不再自己做检查。并发两次「重试」只有先拿到锁的真正拉起。无死锁（持锁期间只做 spawn）。

### R-12 2026-11-28【Low】`run_shutdown` 不撤销揭窗等待：就绪瞬间收到退出请求时，迟到的 `Finished` 可在壳退出前把窗口重新弹出
- **状态**：已修复
- **位置**：`desktop/shell/src/main.rs:386-413`（`run_shutdown` 只 `window.hide()`，未 `cancel()` 揭窗门）、`:500-509`（`on_page_load` 不看 `SHUTTING_DOWN`）、`:258-278`（`Navigate` 分支：`SHUTTING_DOWN` 检查在 `reveal_when_loaded` / `navigate` 之前，中间无同步）
- **问题**：`ready` 到达 → `monitor` 过了 `SHUTTING_DOWN` 检查 → 挂揭窗等待 + `navigate`；此时（页面加载中的 1～5s）收到 `ExitRequested`（会话注销）→ `run_shutdown` 置 `SHUTTING_DOWN`、`hide()`、POST 关停、等 sidecar 退出。sidecar 的 `srv.Shutdown` 会排空在途请求，SPA 资源可能加载完 → `Finished` → `page_loaded` 匹配 → `shown.swap` → `window.show()`：已隐藏的窗口在壳退出前（最长等到序列结束）重新弹出。`run_shutdown` 在 UI 线程同步阻塞，`Finished` 回调要等它返回、`app.exit(0)` 之后的事件循环才可能跑，所以是窄竞态、且窗口只闪到进程退出为止——Low，未实机复现。`fail()` 路径先 `cancel()` 再看 `SHUTTING_DOWN`，没有此问题。
- **证据**：读码推断；无 GUI 实机。
- **建议**：`run_shutdown` 在 `SHUTTING_DOWN.swap(true)` 成功后加一句 `if let Some(state) = app.try_state::<ManagedState>() { lock(&state.show_gate).cancel(); }`——同时作废兜底定时器（`claim_fallback` 对已撤等待返回 false）。实机按 §2 第 4 条验。
**复核**：2026-11-28 主线程派轻量线程修复——新增 `cancel_reveal(gate)`，`run_shutdown` 在 `SHUTTING_DOWN.swap(true)` 成功并 `hide()` 后立即调用，`fail()` 改用同一函数；新增单测 `shutdown_cancels_pending_reveal_so_finished_and_fallback_stay_silent`（迟到的 `Finished` 与兜底定时器都不再揭窗）。`cargo test` 64 passed、`cargo check` 0 warning。残余：`run_shutdown` 本身依赖 tauri 句柄，「它确实调了 cancel」只有实机能锁住，列入实机清单第 4 条的回归验证。

### R-13 2026-11-28【Low】`TestProcessShutdownWhileDegraded` 的前置条件「degraded 窗口 > 一次 HTTP 往返」在快机器上不成立，会抖
- **状态**：已修复
- **位置**：`backend-go/cmd/server/main_test.go:134-176`（`:141-146` 对 `/health` 硬断言 503）
- **问题**：用例在 `listening` 事件后立刻 `GET /health` 并要求 503。树莓派上 automigrate 要数秒，稳定落在 degraded 期；在快机器（CI / M 系 Mac）上初始化可能抢在一次环回 HTTP 往返之前跑完，`/health` 回 200 → 用例以「200 说明 degraded 窗口太短」失败。注释已意识到这一点但仍是硬失败。
- **证据**：读码；本次 `-short` 跳过未实跑，树莓派上主线程跑绿不构成反证。
- **建议**：拿到 200 时用 `ready` 事件区分两种成因——`p.eventsOf("ready")` 非空说明初始化确实跑完了（环境太快），`t.Skip("degraded window too short on this machine")`；为空说明就绪门没拦住（真回归），保持 `require.Equal` 失败。其余断言不变。
**复核**：2026-11-28 主线程派轻量线程修复——`/health` 拿到 200 时先看 `p.eventsOf("ready")`：非空 → `t.Skip`（机器太快），为空 → 失败并写明「就绪门没拦住」；其余断言未动。实跑 `go test -count=3 -run TestProcessShutdownWhileDegraded ./cmd/server` 三轮全 PASS（degraded 期 13.9~16.9ms 命中、退出 0 用时 3.70~11.76s）；`-short` 4 条 SKIP 干净。

### R-14 2026-11-28【High】SPA 兜底中间件吞掉 `POST /admin/shutdown`：`frontend/` 存在时回 200 + index.html，关停从不触发
- **状态**：已修复（部署实测抓到，当日修复并复验）
- **位置**：`backend-go/internal/app/static.go:spaFallback`（`SetupStaticFiles` 挂的全局中间件，按路径白名单放行）；回归测试 `backend-go/internal/app/static_test.go:TestSPAFallbackLetsSystemRoutesThrough`
- **问题**：`spaFallback` 只放行 `/api/`、`/icons`、`/ws`、`/health`、`/_nuxt/`、`/assets/`，其余路径一律回 `200 + index.html` 并 `Abort`。新加的 `POST /admin/shutdown` 没进白名单——**只要运行目录有 `frontend/`（服务器装法、以及桌面壳从 `backend-go/` 起 sidecar 的真实布局）**，关停端点就被兜底吞掉：壳只读状态行，看到 200 以为被接受，干等 20s 再 SIGKILL。用户主故事「关窗优雅退出」在真实布局下断链；Scenario「环回 JSON 请求触发优雅关停」在真实布局下不成立。
- **证据**：部署到 5100 后按 tasks §7 跑 curl：本机 `text/plain` POST 得 200（期望 415），局域网 JSON POST 得 200（期望 403），服务均未停；响应头 `Content-Type: text/html`、`Content-Length: 7457`、`Last-Modified` 是 `index.html` 的。两轮审查与进程级测试都没发现——进程级测试的 cwd 是临时目录、没有 `frontend/`，`SetupStaticFiles` 直接 `return`，中间件根本没挂上。
- **修复**：两层。① 白名单补 `/admin/shutdown`（立即生效的那一行）；② 结构性防线：`c.FullPath() != ""`（请求命中了已注册路由）一律放行，兜底只服务「没有任何路由接」的路径——以后再加非静态路由不靠人记白名单。回归测试在带 `frontend/index.html` 的引擎上断言：深路由仍回 SPA、`/health` 与白名单外的随手一条新路由 `/admin/ping` 都直达 handler、`/admin/shutdown` 的 415 / 403 / 200 JSON 三态正确且异步触发一次。
- **复核**：主线程 2026-11-28 23:05 完成——去掉修复①测试红（`非 JSON 应 415: status=200 body="<!doctype html>…"`），去掉②测试红（`/admin/ping` 被劫持），全部恢复后 `go test ./internal/app` 全过、lint 0 issues；5100 已重启到含①的构建并复验（415 / 403、服务存活、`/health` 200 ready），②随下次常规部署生效（无用户可见行为差异）。壳侧另加一道防线：关停响应必须校验 `accepted:true`，否则打日志并仍按 20s 超时兜底（见 fixup 提交）。教训入 design「Risks」。


### R-15 2026-11-29【Low】design D10「Windows 可编译」没有任何验证手段
- **状态**：已修复
- **位置**：`design.md` D10；`.github/workflows/desktop-shell-windows.yml`
- **问题**：D10 把「S0 交付的 Rust/Go 代码在 Windows 上可编译」写成了结论，但本机没有 Windows 环境、仓库也没有 CI——这是一句没人检查过的话。Windows 本地模式冒烟同样门槛过高：得用户自己装 Rust + VS Build Tools 编壳。
- **修复**：加 GitHub Actions 工作流 `desktop-shell-windows`：Windows 机器上 `cargo build --locked`（壳）+ `go build`（服务端，`CGO_ENABLED=0`）+ `pnpm generate`（前端静态产物），改到壳 / 服务端 Go 代码 / 配置或手动触发；产物 `syntopica-desktop-s0-windows-x64`（解压即用的一个包）供冒烟（`desktop/README.md`「在 Windows 上试本地模式」）。工作流只用已跟踪源码、不引用密钥。
- **复核**：首次 run 46438432192 壳、服务端两步编过后在「装 pnpm」失败（`packageManager` 不在仓库根）→ 改 `package_json_file: front/package.json` 后 [run 46439751591](https://github.com/ZanebonoAlter/Syntopica/actions/runs/46439751591) 全绿：壳、服务端、前端三步编译通过——D10 的「Windows 可编译」第一次得到机器验证。Job Object 待办不变（仍归打包片）。

### R-16 2026-11-30【Low】Windows 冒烟包要手敲五行环境变量，做不到「一键」
- **状态**：已修复
- **位置**：`desktop/launcher/windows/start.cmd`、`start-local.ps1`；`.github/workflows/desktop-shell-windows.yml`「启动脚本自检」步
- **问题**：用户反馈「需要一个启动脚本，方便一键启动」。手工方式要设四个环境变量（其中 DSN 一长串），敲错一个就是另一种报错。树莓派上没有 PowerShell，脚本写出来无法本地验证。
- **修复**：`start.cmd`（双击入口，ASCII，绕过执行策略调 `start-local.ps1`）+ `start-local.ps1`（UTF-8 带 BOM，兼容 Windows PowerShell 5.1）：检查包完整 → 数据库地址按「参数 > 环境变量 > `local.settings.json` > 首次询问」解析并记住 → 探测端口 3 秒 → 设环境变量 → `Start-Process -NoNewWindow -Wait` 起壳 → 清理被强杀留下的服务端。退出码：2 缺地址 / 3 包不完整 / 4 数据库连不上。脚本里不含任何本机地址。
- **复核**：CI 在 Windows runner 上实跑三条路径（`start.cmd -Check -SkipDbProbe` 应 0；端口 1 应 4；缺地址应 2），结果见 tasks §7。真正拉起壳的那一段（`Start-Process`）CI 没覆盖，留给实机冒烟。

## 4. Scenario 覆盖矩阵

### 4.1 `sidecar-process-contract`（delta，全 ADDED）

| Requirement / Scenario | 自动化覆盖 | 备注 |
| --- | --- | --- |
| 先监听后初始化 · 未就绪时健康检查报 degraded | `TestReadinessGate`（bootstrap 路由实跑 HTTP）、`TestProcessShutdownWhileDegraded`（进程级，listening 后立刻 `/health` 503 + `state=degraded` + 非空 `stage`；需 Docker） | 进程级用例的快机器抖动见 R-13 |
| 先监听后初始化 · 就绪后健康检查通过 | `TestReadinessGate`、`TestProcessLifecycle` | |
| 未就绪期间拒绝业务请求 · API 与静态页均 503 | `TestReadinessGate`（`/api/tasks/status`、`/` 各 503 + `Retry-After: 1`）、`TestProcessShutdownWhileDegraded`（进程级三连 503，需 Docker） | |
| 未就绪期间拒绝业务请求 · 无调度器状态端点空集合 | `TestProcessReadOnly`（进程级，`DEMO_READ_ONLY=1`）+ 既有 `scheduler_handler_test` 红线 8 | |
| stdout 生命周期事件 · 随机端口经 listening 报告 | `TestProcessLifecycle`（`port != 0` 且与 `ready` 一致）、`TestListenAddrRandomPort` | |
| stdout 生命周期事件 · 事件行与其他输出混排 | `TestLifecycleEmit`（Go 侧混排解析）、Rust `non_event_lines_are_none` / `parse_ready_and_listening`、`TestProcessLifecycle`（真 stdout 含配置打印） | 第二轮 `TestStageTimer` 并入 `TestLifecycleEmit` |
| 监听地址可指定 · 未配置时行为不变 | `TestServerListenAddrMethod`、`TestServerPortDefaultsTo5100`、`TestListenAddrRandomPort` 的 `:5100` 断言 | 进程级 `:5100` 全接口仅实机（与线上 5100 冲突，正确未自动化） |
| 环回关停端点 · 环回 JSON 触发优雅关停 | `TestAdminShutdownGuard`（200 + 异步触发）、`TestProcessLifecycle`（退出码 0、`[start, done]`） | |
| 环回关停端点 · 非环回被拒 | `TestAdminShutdownGuard`（`httptest.NewRequest` 默认 `192.0.2.1` → 403）、`TestIsLoopbackAddr`（含 `::ffff:127.0.0.1`） | 真局域网来源仅实机（tasks §7 的 curl） |
| 环回关停端点 · 非 JSON 被拒 | `TestAdminShutdownGuard`（`text/plain` → 415、无 Content-Type → 415） | |
| 环回关停端点 · 重复关停幂等 | `TestRequestShutdownOnce`（端点 ×2 + 注入 SIGTERM ×2，registry / workers 恰一次，`done` 同一通道）、`TestRequestShutdownDuringDegraded`（degraded 期重复调用不再跑序列） | 进程级「端点 + 真 SIGTERM」未自动化（既有 `TestSetupGracefulShutdown_RealSignalDoubleFire` 覆盖真信号双发） |
| 环回关停端点 · 未就绪期间也可关停 | `TestReadinessGate`（门放行 → 415 而非 503）、**`TestRequestShutdownDuringDegraded`**（单测：请求先到 → 等 `initDone` → 对登记 rt 恰跑一次）、**`TestProcessShutdownWhileDegraded`**（进程级端到端：degraded 三连 503 → POST 200 → 退出 0 → `[start, done]` → 无 `ready` 事件；需 Docker） | 第二轮补齐 |
| 父进程死亡自退出 · 壳被杀后 sidecar 自退 | `TestWatchParent/ppid changes → exit`、`TestProcessParentWatch`（假父 pid，3s + 1s 探测余量内退出 0，`shutdown` 事件 ×2） | 真 SIGKILL 壳 + 孤儿仅实机（tasks 3.2 lab 脚本） |
| 父进程死亡自退出 · 未设置时不监视 | `TestWatchParent/SYNTOPICA_PARENT_PID parsing`（`""` → 0）、`TestProcessLifecycle` 隐含（未设且存活到显式关停） | |
| 服务器装法兼容 · 既有脚本按状态码轮询 | 仅实机（`start-dev.sh:212` 只看 200） | |
| 服务器装法兼容 · SIGTERM 关停不变 | `TestSetupGracefulShutdown_SignalPath`、`TestSetupGracefulShutdown_RealSignalDoubleFire`、`TestRequestShutdownOnce` | 进程级真 SIGTERM 未自动化（旧版也没有） |

### 4.2 `desktop-shell`（delta）

| Requirement / Scenario | 自动化覆盖 | 备注 |
| --- | --- | --- |
| 本地模式拉起 sidecar · 就绪后窗口进入应用 | Rust `listening_then_ready_navigates_to_loopback_url` / `ready_without_prior_listening_still_navigates`（决策层）；**揭窗门**：`show_gate_opens_only_when_awaited_page_finishes`、`show_gate_matches_by_origin`、`show_gate_cancel_drops_pending_reveal`、`reveal_when_loaded_arms_only_while_hidden`、`show_gate_fallback_claims_only_the_wait_it_was_armed_for`、`reveal_fallback_fires_when_finished_never_arrives` / `_stays_silent_when_finished_wins` / `_after_cancel` / `_once_window_is_shown` | 导航 + 揭窗 + 10s 兜底仅实机（R-9） |
| 本地模式拉起 sidecar · 显式地址仍走远程 | `explicit_server_url_beats_local_flag_and_env` | |
| 本地模式拉起 sidecar · 配置打印混入 stdout | `non_event_lines_are_none`、`listening_without_port_is_none` | |
| 启动失败 / 退出失败页 · 启动失败显示失败页 | `exit_before_ready_reports_exit_code`（`Some(3)` / `None` 两种文案）、`error_url_encodes_reason_and_target` | `LaunchError::reason`（NotFound / Spawn 文案）无单测；`/bin/false` 实机 |
| 启动失败 / 退出失败页 · 运行中退出显示失败页 | `exit_after_ready_reports_local_exit` | 实机 `kill <sidecar>` |
| 启动失败 / 退出失败页 · 重试重新拉起 | 无自动化（`probe_server` 依赖 tauri） | 仅实机；R-11 的并发重拉保护靠读码 |
| 远程失败页（MODIFIED）· 停机显示失败页 / 重试恢复 / 修改地址生效 | 既有 `nav::tests::*` 7 条未改、PASS | `error.html` 未改；本地模式「修改地址」拒绝（`set_server_url`）无单测 |
| 关闭即退出 · 关闭窗口后无残留 | 仅实机 | |
| 关闭即退出 · 关窗时 sidecar 先优雅退出 | `shutdown_plan_posts_whenever_port_is_known`（含 `exit_wait_timeout(Some)=20s`）、`listening_syncs_port_into_handle_before_ready`（R-1：listening 即同步端口）、`post_json_reads_status_line_from_fake_server`、`http_post_bytes_are_well_formed` | 端到端仅实机；ready 前关窗的优雅退出待实机（R-1） |
| 关闭即退出 · 无响应时超时强杀 | `wait_timeout_times_out_then_kill_process_group`（真 `sleep 30` 进程组） | |
| （无 Scenario 对应的加固项）spawn 后尚未 listening 就关窗 | `shutdown_plan_awaits_port_before_listening`（`PORT_WAIT_TIMEOUT ≤2s`、`EARLY_EXIT_WAIT_TIMEOUT ≤5s`）、`await_port_returns_as_soon_as_port_is_published` / `await_port_gives_up_when_port_never_arrives` / `await_port_stops_once_handle_is_gone` | design D8「未起则跳过 HTTP 直接收尾」的实现细节 |

## 5. 对已接受决定的异议

无实质异议。两条补充供主线程判断：

- **「degraded 期 `/health` 返回 503」与「`/admin/shutdown` 总是挂载」**：接受。R-10 的两个部署前提已写进 `deployment.md`，不改决定。
- **「关窗 HTTP 用标准库 `TcpStream`」**：接受，字节与状态行解析都对。顺带：`post_json` 只读状态行就丢弃连接，Go 侧 `c.JSON` 的响应体已在内核缓冲、不会触发 broken pipe 噪音。
