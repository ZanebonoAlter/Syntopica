<!-- quant-claims: declared -->

## Context

动机见 `proposal.md`「Why」，行为契约见两份 delta spec（`sidecar-process-contract`、`desktop-shell`）。这里只列约束设计的事实（file:line 为建档时现状，细节见 `explore-findings.md`）：

- **现有启动顺序**（`backend-go/cmd/server/main.go:31-166`）：config → logging → `database.InitDB`（内含 `RunAutoMigrate`，非致命，`db.go:36`；版本化迁移 `RunMigrations` 致命，`db.go:42`，有 `schema_migrations` 台账，全已应用时只 1 次查询）→ repos / 域初始化 → gin + CORS + Compress → 静态 → 路由 → `StartRuntime`（`runtime.go:109`，先 `resetStaleStates` 等写操作再 `registry.Register` 约 17 个，最后 `registry.StartAll` `:368`）→ `addr = ":" + Port`（`:159`，全接口）→ `SetupGracefulShutdown`（`runtime.go:578`）→ `ListenAndServe`。
- **监听实现**：`listenAndServeFn = srv.ListenAndServe()`（`runtime.go:480`，测试注入缝）——拿不到实际端口，`PORT=0` 不可用。
- **关停序列**（`runtime.go:444-568`）：`srv.Shutdown` 5s → repair 取消并 join 10s → `Registry.StopAll` 30s → `stopWorkers` 10s，各步独立 `recover`，结束 `close(done)` 让 main 正常 return（退出码 0）。**无 once**，重复调用会双跑；`srv.Shutdown` 会等待在途请求，handler 里同步调用会卡到 5s。
- **`/health`**（`router.go:34-39`）硬编码 200，所有消费方（`scripts/dev/start-dev.sh:112-119`、`deploy-frontend.sh:67`、`deploy/init.sh:186-220`、`deploy-remote.sh`、`desktop/lab/shell_sim.py`）**只看状态码**；`front/app` 不直接调 `/health`。
- **stdout 污染**：`config.go:206` / `:257` 的 `fmt.Print*` 永远走 stdout，文件日志默认开而 console handler 默认不挂。
- **`/api/tasks/status`** 在 registry 未启动甚至为 nil 时已返回 200 + 空集合（`scheduler_handler.go:29-45`，红线 8 测试在 `scheduler_handler_test.go:53-58`）；handler 懒查 registry，不捕获半成品。
- **桌面壳**：`desktop/shell/src/main.rs` 远程模式——`initial_url` 探测成功导航远端，失败导航本地 `ui/error.html?target=&reason=&source=`；`probe_server` / `set_server_url` 两个命令（`:25-40`）；single-instance 已在用；Cargo 无 shell/process 插件，`reqwest`、`serde_json`、`libc` 已在 `Cargo.lock` 作传递依赖。
- **iter0 实测**（RPi5）：spawn→/health 200 = 10.9s（前 7.7s 静默 = 进程 + DB init/AutoMigrate 67 表）；SIGTERM→退出 32ms；壳被 SIGKILL 后 sidecar 残留。

## Goals / Non-Goals

**Goals:**

- 壳能 spawn 现有 Go 二进制、经 stdout 事件发现端口、就绪后进入应用；关窗、崩溃、壳死三条路都不留孤儿。
- 服务端启动过程可观测：先监听、`/health` 两态、阶段耗时进 `ready` 事件。
- 服务器装法零配置变更、零行为回归（脚本按状态码轮询照旧）。

**Non-Goals:**

- ready ≤3s 的提速本身（AutoMigrate 快路径另开 change，见 D9）；embedded PG；`window.__SYNTOPICA_API__` 注入与 SPA 打包；Windows 下壳被杀的残留处理（D10）；首启进度页（S1）。

## Decisions

### D1. 启动重排为「连接 → 监听 → 初始化 → 置 ready」，就绪门只放行两条路径

- **结论**：main.go 重排为 config → logging → DB 连接（失败非零退出，在监听前）→ `net.Listen` + `Serve` → 迁移 → 域初始化 → `StartRuntime` → 置 ready。监听后先挂 **bootstrap 路由**（`/health`、`/admin/shutdown` + 就绪门）应答，域初始化完成后再构建完整路由并原子切换 handler（`SwapHandler`）——完整路由的 handler 注册会解引用域单例，domain 初始化前建不起来。就绪门中间件挂在 Compress / CORS / Recovery 之内、紧贴路由：未就绪时 `/health` 返回 503 + `{"state":"degraded","stage":...}`，`/admin/shutdown` 放行，其余路径（含静态页与 `/api`）503 + `Retry-After: 1`；置 ready 后 `/health` 200 + `{"state":"ready"}` 并保留 `status` / `database`。`StartRuntime` 完成后才置 ready，保证放行时没有半初始化的单例。
- **落点**：`backend-go/cmd/server/main.go`；`backend-go/internal/app/router.go`；`backend-go/internal/app/runtime.go:listenAndServeFn`；任务 1.3
- **取舍**：保持 listen 在最后——壳在 degraded 期调不到 `/admin/shutdown`（用户在迁移中关窗就只能强杀），也看不到阶段进度，否；degraded 返回 200 + 字段——现有脚本只看状态码，会在迁移没跑完时放行，否；degraded 期放行静态页只拦 `/api`——服务器装法重启窗口内浏览器会看到「页面能开、接口全 503」的半可用态，是今天没有的新行为，收益归 S1 的进度页，本 change 不做。

### D2. 生命周期事件走 stdout 单行 JSON，始终输出

- **结论**：`listening`（监听成功，带实际端口）、`ready`（带端口与各阶段毫秒）、`shutdown`（start/done，带原因）三类事件，每个独占一行、始终输出（不按模式开关）。壳逐行解析，只认能解析为 JSON 且带 `event` 的行，其余转发壳 stderr。
- **落点**：任务 1.2（`backend-go/internal/app/lifecycle.go`，包 `appbootstrap`）；Scenario「事件行与其他输出混排」
- **取舍**：仅 sidecar 模式输出——同一个二进制两种行为，手动 `go run` 调试时反而看不到，否；另开端口文件 / pid 文件——多一处状态与清理，iter0 已定为 stdout 协议。

### D3. `SERVER_LISTEN_ADDR` 指定监听地址，端口 0 由系统分配

- **结论**：`ServerConfig` 增 `ListenAddr`（env `SERVER_LISTEN_ADDR`，host:port），设置时优先于 `:SERVER_PORT`；server 用 `net.Listen` 再 `srv.Serve`，实际端口经 `listening` 事件报告。壳传 `127.0.0.1:0`。未设置时行为不变。
- **落点**：`backend-go/internal/platform/config/config.go:ServerConfig`；`backend-go/internal/app/runtime.go:listenAndServeFn`；任务 1.1
- **取舍**：壳先探测空闲端口再注入 `SERVER_PORT`（`shell_sim.py` 现做法）——存在「探到到用」之间被抢占的竞态，且多一轮探测，否。

### D4. `POST /admin/shutdown`：环回 + JSON 两道闸，先应答再关停，序列只跑一次

- **结论**：端点总是挂载。闸门：按连接对端地址（`RemoteAddr`）判环回（127.0.0.0/8、::1），`Content-Type` 必须是 `application/json`；通过后立即回 `200 {"accepted":true}`，再 `go RequestShutdown(reason)`。`SetupGracefulShutdown` 抽出 `RequestShutdown`（`sync.Once`），信号路径与端点路径共用，关停序列只跑一次。非环回 403、非 JSON 415。若请求在初始化完成前（degraded 期）到达，`RequestShutdown` 等当前阶段跑完、后续阶段跳过、到 `SetupGracefulShutdown` 注册点才执行序列——保证序列拿到完整 runtime（关窗落在 `StartRuntime` 的窗口里时，立即跑的序列拿到 `rt=nil`，刚起的 registry / workers 不会被停）。
- **落点**：`backend-go/internal/app/runtime.go:SetupGracefulShutdown`；`backend-go/internal/app/router.go`；Scenario「非环回请求被拒绝」「重复关停请求幂等」
- **取舍**：只在 sidecar 模式挂载——服务器装法同样需要一个不靠信号的优雅停机入口（Windows 无 SIGTERM 语义、手动 `curl`），且两道闸已够，否；用 `c.ClientIP()` 判环回——它信任 `X-Forwarded-For`，可被伪造，否；handler 内同步调用关停——`srv.Shutdown` 等待在途请求，会把自己的响应卡到 5s 超时，否。JSON 闸同时挡掉跨源「简单请求」CSRF（跨源 JSON 需预检，CORS 中间件对未授权 Origin 不回 ACAO）。

### D5. 父进程监视按 `SYNTOPICA_PARENT_PID` opt-in，放在 sidecar 内轮询

- **结论**：壳 spawn 时注入 `SYNTOPICA_PARENT_PID=<壳 pid>`；server 启动后每秒比较 `os.Getppid()` 与该值，不一致即 `RequestShutdown("parent-exited")`。未设置时不监视。值非整数时记 Warn 并忽略。
- **落点**：`backend-go/internal/app/runtime.go`（与 D4 共用 `RequestShutdown`）；任务 1.5；Scenario「壳被杀后 sidecar 自行退出」「未设置时不监视」
- **取舍**：默认总开——服务器装法由 `nohup setsid`（`start-dev.sh:127-141`）/ systemd / 容器拉起，父进程先退是常态，会误杀，否；Linux `PR_SET_PDEATHSIG`——仅 Linux、由父进程 pre_exec 设置、到信号即硬杀不走优雅序列，macOS 不可用，否；心跳文件——多一处临时状态与清理，否；壳侧 kill 进程组——壳自己被 SIGKILL 时来不及。

### D6. 壳模式解析：显式地址 > `--local` / `SYNTOPICA_LOCAL` > 既有远程解析

- **结论**：`config.rs:resolve` 增本地模式：`--server-url` 合法时仍远程；否则 `--local` 或 `SYNTOPICA_LOCAL=1` 进本地；否则沿用 env / saved / default。sidecar 二进制取 `SYNTOPICA_SIDECAR_BIN`（缺省壳可执行文件同目录 `syntopica-server`），工作目录取 `SYNTOPICA_SIDECAR_CWD`（缺省二进制所在目录）——server 的 `configs/`、`frontend/`、`logs/` 全是 cwd 相对。本地模式不写 `shell.json`。
- **落点**：`desktop/shell/src/config.rs:resolve`；任务 2.1
- **取舍**：把 `mode` 持久化进 `shell.json` 并做切换界面——属 UI 工作，归首启页切片；复用 `SYNTOPICA_SERVER_URL` 推断本地——语义混淆，否。

### D7. 就绪前隐藏窗口，失败复用既有 `error.html`，「重试」在本地模式 = 重新拉起

- **结论**：本地模式 setup 时先建隐藏窗口（沿用隐窗→定底色→show 的既有顺序，但 ready 前不 show）；后台任务 spawn sidecar 并消费事件流：`listening` 记端口；`ready` → `navigate(http://127.0.0.1:<port>/)` → `show`。ready 前进程退出或 60s 超时 → 失败页（reason = 启动失败/退出码 或 启动超时）；ready 后退出 → 导航失败页（reason = 本地服务已退出）。失败页「重试」调用既有 `probe_server` 命令，本地模式下该命令忽略传入地址、重新 spawn。
- **落点**：`desktop/shell/src/main.rs:initial_url`；`desktop/shell/src/main.rs:probe_server`；任务 2.3、2.4；Scenario「sidecar 就绪后窗口进入应用」「失败页重试重新拉起 sidecar」
- **补充（实现期定）**：隐藏只管首次启动；失败页点「重试」后窗口保持失败页可见直到就绪（否则用户要对着最多 60s 的无反馈）。「修改地址」在本地模式拒绝并提示（不写 `shell.json`、不切模式），模式切换界面归首启页切片。失败页 reason 除「启动失败（退出码 N）」外还区分「被信号终止」「未找到 sidecar 二进制」「无法启动」；60s 超时的收尾是先杀进程组、等进程退出（最多 5s）再报「启动超时」。
- **补充（review 后定）**：就绪后「导航 → 等页面加载完成（`PageLoadEvent::Finished`，同 origin）→ 才显示窗口」，避免 SPA 首帧前闪一下占位的失败页；导航后 10s 仍无加载完成事件则兜底揭窗并记日志（否则页面加载失败时窗口会永远隐着）。失败页路径仍直接显示。
- **取舍**：ready 前显示本地进度页——新增页面属 UI 工作，归 S1「首启进度骨架屏」；窗口留到 ready 才创建——建窗本身要先探测主题再定底色，先建隐藏窗口更贴近既有首帧逻辑，否。

### D8. 关窗序列：隐藏 → HTTP 关停 → 等 20s → 强杀进程组

- **结论**：主窗口 `CloseRequested` 与应用 `ExitRequested` 走同一序列：`prevent_close` → 隐藏窗口 → 若 sidecar 在跑，`POST http://127.0.0.1:<port>/admin/shutdown`（JSON，超时 5s，失败只记日志）→ 等子进程退出最多 20s → 超时 `kill(-pgid, SIGKILL)`（Unix，spawn 时 `process_group(0)`）/ `child.kill()`（Windows）→ `app.exit(0)`。sidecar 未起或已退出则跳过 HTTP 直接收尾。
- **补充（review 后定）**：收到 `listening` 即把端口同步进句柄，所以「监听后、就绪前」关窗也能走 HTTP 优雅关停；端口确实未知时（spawn 后尚未 listening）最多等 2s 让端口补上，等不到就只等进程自然退出 5s 再强杀，不空等 20s。HTTP 请求用 `std::net::TcpStream` 手写一行 HTTP/1.1 POST（环回一次性请求，只读状态行），不引入 HTTP 客户端依赖；进程组强杀用 `libc::kill`（`libc` 已在 `Cargo.lock` 作传递依赖，同版本零下载）。
- **落点**：任务 2.5；Scenario「关窗时 sidecar 先优雅退出」「sidecar 无响应时超时强杀」
- **取舍**：直接杀进程组——优雅关停实测 32ms，没理由丢在途请求与作业状态，否；依赖 SIGTERM——Windows 无此语义，iter0 已否；`reqwest` / `tauri-plugin-http`——要 tokio 运行时与新 feature 图，树莓派上冷编译数分钟、体积增大，为一次环回 POST 不值，否。

### D9. 本 change 只量不提速：阶段计时进 `ready` 事件，AutoMigrate 快路径另开 change

- **结论**：main.go 对 db-connect / listen / migrate / automigrate / domain / runtime 各阶段计时，随 `ready` 事件输出；S0 的量化声明只有「`listening` ≤1s」与「`ready` 不劣于基线 10.9s」。7.7s 的主体是否为 AutoMigrate 逐表 introspection、能否用模型指纹跳过，由后续 change 带着这份数据决定。
- **落点**：`backend-go/cmd/server/main.go`；任务 1.6
- **取舍**：在本 change 顺手做 AutoMigrate 指纹快路径——与进程契约正交，改的是服务器装法每次启动的迁移行为、风险面不同，且没有阶段耗时数据就不知道该快在哪，否；并行化各阶段——GORM 单连接 + DDL 锁，不可行，否。

### D10. Windows 只保证可编译与 HTTP 关停可用，Job Object 随打包片

- **结论**：S0 交付的 Rust/Go 代码在 Windows 上可编译，正常关窗走 HTTP 关停可用；「壳被杀后 sidecar 自尽」在 Windows 需 Job Object（KILL_ON_JOB_CLOSE），本 change 不写未经验证的 `cfg(windows)` FFI，登记到 `PLAN.md` 的打包片。
- **落点**：无代码落点：`docs/srs/syntopica-client/PLAN.md` 重排表登记为打包片待办，因为本机无 Windows 构建环境（D16：Linux 验证、Windows 出包），盲写不安全代码只影响异常路径，风险大于收益。
- **验证手段（2026-11-29 补）**：「可编译」原本没有任何检查手段，现由 `.github/workflows/desktop-shell-windows.yml` 兜住——GitHub 的 Windows 机器上 `cargo build --locked`（壳）、`go build`（服务端，`CGO_ENABLED=0`）、`pnpm generate`（前端静态产物）；改到壳 / 服务端 Go 代码 / 配置或手动触发时运行，产物供 Windows 本地模式冒烟（`desktop/README.md`）。工作流只用已跟踪源码、不引用密钥；Job Object 待办不变。
- **取舍**：现在就写 Job Object 代码——无法编译验证，否。

### D11. 测试分三层：Go 单测、Go 进程级测试、lab 实机脚本

- **结论**：Go 单测覆盖就绪门、关停端点闸门、事件编码、`RequestShutdown` 幂等、父进程监视（注入 `getppid`）、监听地址解析；`cmd/server` 新增进程级测试（`TestMain` 构建二进制，DB 用 testcontainers，`-short` 跳过）验证「listening→ready→`/health` 200→`/api/tasks/status` 空集合→shutdown→退出码 0」与「假父 pid → 自行退出」；Rust 单测覆盖事件行解析与模式解析；`desktop/lab/shell_sim.py` 扩展为 RPi5 实机验收（含真 SIGKILL 的孤儿场景）。
- **落点**：`backend-go/internal/app/runtime_shutdown_test.go`；任务 3.1、3.2、3.3
- **取舍**：只靠 lab 脚本手工验收——不可回归；只靠单测——端口 0、stdout、退出码这类跨进程时序必须真进程才测得出。

## 可量化断言

| 类别 | 断言 | 观测值 | 复算方式 | 观测日期 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 性能 | 本地模式 spawn → `listening` 事件 ≤ 1000ms（RPi5 温启动，本地 Docker PG） | 20ms（15 / 15 / 20；负载下 365ms；新二进制 `go build` 后首次执行因 SD 卡冷读盘实测 2091ms，不属温启动口径，不计） | `SHELL_SIM_BIN=~/.syntopica/bench/server-bin-s0 python3 desktop/lab/shell_sim.py ready` 打印的 listening 毫秒数 | 2026-11-28 | measured |
| 性能 | spawn → `ready` 事件不劣于基线 10900ms（RPi5 真库） | 4316ms（5344 / 4295 / 4316；与其它会话并发时 4884~8634ms；只读模式量得，正常模式需再加 StartRuntime ≈1s） | 同上打印的 ready 毫秒数，及 `ready` 事件 `stages`（automigrate 4023~6312ms 为大头） | 2026-11-28 | measured |

## 核心逻辑（伪代码）

### Go：启动顺序（`cmd/server/main.go`）

```go
cfg := config.LoadConfig("./configs")            // 失败 → 非零退出
logging.Init(); db := database.InitDB()          // DB 连不上 → 非零退出（仍在监听前，快速失败）

ln, err := net.Listen("tcp", cfg.ListenAddr())   // "127.0.0.1:0" | ":<SERVER_PORT>"；失败 → 非零退出
port := ln.Addr().(*net.TCPAddr).Port
gate := NewReadinessGate()                       // ready=false, stage=""
srv := &http.Server{Handler: BootstrapRouter(gate)}  // /health、/admin/shutdown + 就绪门；完整路由待域初始化后 Swap
EmitLifecycle("listening", port)
go func() {
    if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
        Fatal(err)                               // 非 ErrServerClosed 的 Serve 错误 = 致命
    }
}()

t := NewStageTimer()
t.Run("db-connect", func() {})                   // 已完成，仅记时
t.Run("automigrate", func() { RunAutoMigrate() })           // 非致命，Warn（既有语义；次序沿用原 InitDB：AutoMigrate 在前）
t.Run("migrate", func() { runDatabaseMigrations() })     // 版本化失败 → 致命
t.Run("domain", func() { repos(); dataenrichment.Init(); datasources.Init(); tracing() })
t.Run("runtime", func() { runtime = StartRuntime() })   // DEMO_READ_ONLY → nil
srv.SwapHandler(BuildRouter(gate))              // 域初始化后：完整路由 + 就绪门，原子切换
gate.SetReady()                                  // 此后 /health 200、业务路径放行
EmitLifecycle("ready", port, t.Stages())

done := SetupGracefulShutdown(srv)               // SIGINT/SIGTERM → RequestShutdown("signal")
if pid := cfg.ParentPID(); pid > 0 { go watchParent(pid, os.Getppid, time.Second, RequestShutdown) }
<-done                                           // main 正常 return，退出码 0
```

### Go：就绪门与 `/health`（`router.go`）

```go
func ReadinessGate(next gin.HandlerFunc) gin.HandlerFunc {
    return func(c *gin.Context) {
        p := c.Request.URL.Path
        if gate.Ready() || p == "/health" || p == "/admin/shutdown" { next(c); return }
        c.Header("Retry-After", "1")
        c.AbortWithStatusJSON(503, gin.H{"error": "starting", "stage": gate.Stage()})
    }
}
// GET /health
if !gate.Ready() → 503 {"status":"starting","database":"connected","state":"degraded","stage":gate.Stage()}
else             → 200 {"status":"healthy","database":"connected","state":"ready"}
```

### Go：`/admin/shutdown` 与关停幂等（`router.go` / `runtime.go`）

```go
var shutdownOnce sync.Once
func RequestShutdown(reason string) {
    shutdownOnce.Do(func() {                    // 信号 + 端点 + 父监视：只跑一次
        EmitLifecycle("shutdown", "start", reason)
        runShutdownSequence()                   // 既有四步：srv.Shutdown 5s → repair join 10s → StopAll 30s → stopWorkers 10s
        EmitLifecycle("shutdown", "done", reason)
        close(done)
    })
}
r.POST("/admin/shutdown", func(c *gin.Context) {
    if !isLoopback(c.Request.RemoteAddr) { c.AbortWithStatus(403); return }   // 只看对端地址，不看 X-Forwarded-For
    if mediaType(c.GetHeader("Content-Type")) != "application/json" { c.AbortWithStatus(415); return }
    var body struct{ Reason string `json:"reason"` }
    if err := c.ShouldBindJSON(&body); err != nil && !errors.Is(err, io.EOF) { c.AbortWithStatus(400); return }
    c.JSON(200, gin.H{"accepted": true})        // 先应答：srv.Shutdown 会等在途请求
    go RequestShutdown("http:" + firstNonEmpty(body.Reason, "unspecified"))
})
```

### Go：父进程监视

```go
func watchParent(expected int, getppid func() int, tick time.Duration, exit func(string)) {
    for range time.Tick(tick) {                 // 1s
        if getppid() != expected { exit("parent-exited"); return }   // 父死 → 重挂 init/subreaper → ppid 必变
    }
}
// SYNTOPICA_PARENT_PID 非整数或 ≤0 → 不监视，记一条 Warn
```

### Rust：模式解析与本地模式主流程（`config.rs` / `sidecar.rs` / `main.rs`）

```rust
resolve(args, env, saved) -> Mode:
    if let Some(url) = args.server_url.and_then(normalize) { return Remote(url) }          // 显式地址最高优先
    if args.local || env("SYNTOPICA_LOCAL") == "1" {
        let bin = env("SYNTOPICA_SIDECAR_BIN").unwrap_or(exe_dir().join("syntopica-server"));
        return Local { bin, cwd: env("SYNTOPICA_SIDECAR_CWD").unwrap_or(bin.parent()) }
    }
    Remote(env("SYNTOPICA_SERVER_URL") || saved.url || DEFAULT_URL)                         // 既有逻辑

spawn_local(mode) -> Result<Sidecar, LaunchError>:
    if !mode.bin.is_file() { return Err(NotFound) }                                         // 直接进失败页
    child = Command::new(&mode.bin).current_dir(&mode.cwd)
        .env("SERVER_LISTEN_ADDR", "127.0.0.1:0").env("SYNTOPICA_PARENT_PID", process::id())
        .envs(inherit)                                   // DATABASE_DSN 等原样继承
        .stdout(piped()).stderr(inherit()).process_group(0)   // Unix 独立进程组
        .spawn()?
    线程 A：for line in child.stdout { match parse_event(line) { Some(ev) => tx.send(ev), None => eprintln!(line) } }
    线程 B：child.wait() → tx.send(Exited(code))
    Ok(Sidecar { child, events })

parse_event(line) -> Option<Event>:
    serde_json::from_str(line).ok().filter(|v| v.has("event"))      // 配置打印等非 JSON 行 → None

事件循环（持有 AppState）:
    Listening{port} => state.port = Some(port)
    Ready{port}    => { state.ready = true; window.navigate(format!("http://127.0.0.1:{port}/")); window.show() }
    Exited(code)   => { let reason = if state.ready { "本地服务已退出" } else { "启动失败（退出码 code）" };
                        window.navigate(error_page(state.port, reason, "local")); state.sidecar = None }
    60s 未 Ready 且进程仍在 => kill 进程组；失败页(reason = 启动超时)

probe_server(url)（失败页「重试」）:
    if mode is Local {
        if state.sidecar 仍在且未 ready { return Ok(()) }          // 继续等既有事件流
        state.sidecar = Some(spawn_local(mode)?)                     // 否则重拉，端口会变
        return Ok(())
    }
    既有远程探测逻辑                                                 // 忽略传入 url

关窗（CloseRequested / ExitRequested）:
    api.prevent_close(); window.hide()
    if let Some(child) = state.sidecar {
        http_post_json(format!("http://127.0.0.1:{port}/admin/shutdown"), r#"{"reason":"window-close"}"#, timeout 5s)  // 失败只记日志
        if !child.wait_timeout(20s) { kill_process_group(child) }     // Unix: kill(-pgid, SIGKILL)；Windows: child.kill()
    }
    app.exit(0)
```

### 失败与边界分支汇总

| 分支 | 处理 |
| --- | --- |
| DB 连不上（监听前） | 非零退出，无 `listening` 事件；壳按「ready 前退出」进失败页 |
| 监听失败（端口被占 / 权限） | 非零退出；同上 |
| `Serve` 返回非 `ErrServerClosed` | 致命退出 |
| 版本化迁移失败（监听后） | 非零退出；期间 `/health` 503，关停端点可用 |
| AutoMigrate 失败 | 既有语义：Warn 不致命，照常 ready |
| 关停重复触发（端点 × N、信号、父监视） | `sync.Once`，序列只跑一次 |
| `SYNTOPICA_PARENT_PID` 非整数 / ≤0 | 不监视，Warn |
| sidecar 二进制缺失 / 不可执行 | 不 spawn，直接失败页 |
| ready 前关窗 | `/admin/shutdown` 不被就绪门拦，照常优雅退出 |
| 初始化进行中收到关停（degraded 期） | 当前阶段跑完后跳过后续阶段，到 `SetupGracefulShutdown` 注册点才执行四步序列（序列拿到完整 runtime；domain 期关停时 runtime 仍可能为 nil，四步对其 nil 安全）；main 等序列结束后退出 0 |
| ready 后 sidecar 退出 | 导航失败页，「重试」重拉 |
| 启动超时 60s | 杀进程组，失败页（启动超时） |

## Risks / Trade-offs

- [就绪门放行瞬间仍有半初始化单例] → ready 在 `StartRuntime` 返回之后才置位；放行前一切业务路径都是 503。
- [新加的非静态路由被 SPA 兕底吞掉] → 部署回归实测踩中（review R-14）：`frontend/` 存在时 `spaFallback` 对未放行路径回 200 + index.html，`/admin/shutdown` 曾因此拿到假 200。现改为「命中已注册路由（`c.FullPath() != ""`）一律放行」+ 白名单，回归测试 `TestSPAFallbackLetsSystemRoutesThrough` 在带 `frontend/` 的引擎上锁住；壳侧关停响应必须校验 `accepted:true`，不再只看状态行。进程级测试的运行目录没有 `frontend/`，这类「真实布局才暴露」的问题只能靠部署后的 curl 回归。
- [listener 前移后 `Serve` 的错误被当成正常关停] → 只把 `ErrServerClosed` 当正常，其余致命。
- [Gin `srv.Shutdown` 等待在途请求，handler 内同步关停卡 5s] → 先应答再 `go`，`sync.Once` 防双跑。
- [stdout 被配置打印污染，壳误读] → 逐行解析，只认带 `event` 的 JSON 行；Rust 单测覆盖混排行。
- [壳死后 pid 复用导致误判存活] → `getppid` 返回真实父进程，重挂到 init / subreaper 后必变，与 pid 复用无关。
- [RPi5 ready 仍约 11s，窗口隐藏时间长] → S0 接受（开发骨架）；D9 另开提速，S1 补进度页。
- [服务器装法重启窗口内 `/health` 由「连接被拒」变「503」] → 所有消费方按状态码轮询到 200 为止，语义等价；deployment.md 注明。
- [新端点被本机恶意网页 CSRF] → 环回 + JSON 两道闸；跨源 JSON 需预检，CORS 中间件对未授权 Origin 不回 ACAO。
- [新增依赖拖慢树莓派编译] → HTTP 用标准库 `TcpStream`，仅新增 `libc`（已在 `Cargo.lock`，同版本零下载）。
- [树莓派上 cargo target 2~3GB 撑爆 tmpfs] → 任务写明 `CARGO_TARGET_DIR` 外置（`desktop/README.md:31-32` 既有提醒）。
- [进程级测试要在树莓派上编译二进制 + testcontainers] → 单包、串行、`-short` 跳过；不与 build / 浏览器自动化并行。

## Migration Plan

- **部署**：常规发版。无 schema 变更、无必改配置；服务器装法不设新 env 即行为不变，只多一个环回关停端点与启动期的 503 窗口。
- **桌面本地模式**：仅开发机使用——`go build -o <dir>/syntopica-server ./cmd/server`，`cd desktop/shell && cargo run -- --local`（或 `SYNTOPICA_SIDECAR_BIN` / `SYNTOPICA_SIDECAR_CWD` 指定）。
- **回滚**：回退提交即可，无数据影响；服务器装法恢复「listen 最后」。
- **顺带**：`add-server-capability-negotiation` 头部失效标注已随建档完成。

## Open Questions

- 启动超时 60s 在 S1（embedded PG 首启 initdb 可能更久）下是否改为按阶段进度续期——由 S1 定，不影响本 change 的规格与任务。
- sidecar 的非事件输出是否落 `~/.syntopica/logs/`——归 S1 数据目录布局；S0 只转发到壳 stderr。
