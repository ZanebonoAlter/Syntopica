## 1. Go 服务端：进程契约

- [x] 1.1 监听地址与随机端口：`ServerConfig` 增 `ListenAddr`（env `SERVER_LISTEN_ADDR`，host:port），设置时优先于 `:SERVER_PORT`；`runtime.go:listenAndServeFn` 改为 `net.Listen` + `srv.Serve`，实际端口可取。验证：`internal/platform/config` 单测覆盖 env 解析与优先级，`internal/app` 单测 `TestListenAddrRandomPort`（`127.0.0.1:0` → 实际端口非 0；未配置时仍 `:5100`）通过
- [x] 1.2 生命周期事件：新增 `backend-go/internal/app/lifecycle.go`（包 `appbootstrap`）输出 `listening` / `ready` / `shutdown` 单行 JSON，每个事件独占一行。验证：单测 `TestLifecycleEmit` 断言每个事件一行、可被 `encoding/json` 解析、`ready` 含 `port` 与 `stages`
- [x] 1.3 启动重排 + 就绪门：`main.go` 改为「DB 连接 → 监听 → 迁移 → 域初始化 → StartRuntime → 置 ready」；`router.go` 增就绪门中间件（未就绪仅放行 `/health` 与 `/admin/shutdown`，其余 503 + `Retry-After: 1`）与 `/health` 两态响应。验证：`internal/app` 单测 `TestReadinessGate`（degraded：`/health` 503 且含 `state`/`stage`、`/api/tasks/status` 503 带 `Retry-After`、`/admin/shutdown` 放行；ready：`/health` 200 且 `state=ready`）通过
- [x] 1.4 环回关停端点：`runtime.go:SetupGracefulShutdown` 抽出 `RequestShutdown`（`sync.Once`，信号路径共用）；`router.go` 挂 `POST /admin/shutdown`（按 `RemoteAddr` 判环回、仅 `application/json`；先回 `200 {"accepted":true}` 再 `go RequestShutdown`）。验证：`internal/app` 单测 `TestAdminShutdownGuard`（非环回 403 / 非 JSON 415 / 环回 JSON 200）与 `TestRequestShutdownOnce`（端点与信号各触发，关停序列只跑一次）通过，`runtime_shutdown_test.go` 既有用例不回归
- [x] 1.5 父进程监视：env `SYNTOPICA_PARENT_PID` 为正整数时每秒比较 `os.Getppid()`，不一致即 `RequestShutdown("parent-exited")`；非整数或 ≤0 记 Warn 不监视。验证：单测 `TestWatchParent`（注入 `getppid`：返回值变化 → 调用 exit；不变 → 不调用）通过
- [x] 1.6 阶段计时：`main.go` 对 db-connect / migrate / automigrate / domain / runtime 计时，随 `ready` 事件 `stages` 输出。验证：进程级测试（3.1）断言 `ready` 行含非空 `stages`

## 2. 桌面壳（Rust，`desktop/shell`）

- [x] 2.1 模式解析：`config.rs:resolve` 增 `--local` / `SYNTOPICA_LOCAL=1` / `SYNTOPICA_SIDECAR_BIN` / `SYNTOPICA_SIDECAR_CWD`，显式 `--server-url` 优先，缺省二进制 = 壳同目录 `syntopica-server`、cwd = 二进制所在目录；本地模式不写 `shell.json`。验证：`cargo test` config 单测覆盖四条优先级与缺省值
- [x] 2.2 事件解析与 spawn：新增 `desktop/shell/src/sidecar.rs`——spawn（Unix `process_group(0)`，注入 `SERVER_LISTEN_ADDR=127.0.0.1:0` 与 `SYNTOPICA_PARENT_PID`，其余环境继承，stdout 逐行读、stderr 继承）+ `parse_event`（只认带 `event` 的 JSON 行，其余转发 `eprintln!`）+ 退出监听。验证：`cargo test` 单测 `parse_event` 对合法事件、配置打印行、空行、截断 JSON 的分类正确
- [x] 2.3 就绪导航：本地模式 setup 建隐藏窗口，事件循环收到 `ready` → `navigate(http://127.0.0.1:<port>/)` → `show`；60s 超时杀进程组进失败页（启动超时）。验证：单测覆盖事件循环状态迁移（listening → ready → 导航 URL）；RPi5 `cargo run -- --local` 就绪后进入应用
      - 对账（2026-12-03）：状态机单测覆盖 `listening` → `ready` 的迁移与「只导航一次」；实机进入应用由用户两次 Windows 验收确认（run 47076502626 通过 S0、run 47092719068 通过 S1）。**与原描述的偏差**：导航揭窗改在 `listening` 而不是 `ready`（S1 task 5.0 / review R-21，否则首启几十秒窗口空白）；超时改为 60 秒无事件 + 180 秒绝对上限（S1 D12），不是固定 60 秒。
- [ ] 2.4 失败分支与重试：ready 前退出 → 失败页（启动失败 + 退出码）；ready 后退出 → 导航失败页（本地服务已退出）；`probe_server` 本地模式忽略传入地址、重新 spawn。验证：单测覆盖三种 reason 文案与 `error.html` URL 构造；实机 `kill <sidecar>` 后窗口转失败页，点「重试」重新进入应用
      - 对账（2026-12-03）：**自动化部分已覆盖**——三种 reason 文案与 `error.html` URL 构造有单测（`tests::error_url_encodes_reason_and_target` 等），失败页文案自 S1 R-32 起另带最后阶段与日志路径。**实机部分仍未做**：没有记录表明有人在真窗口里 kill 过 sidecar 再点「重试」。待用户按 `desktop/README.md` 人工步骤 2、3、5 用新包走一遍后再勾。
- [x] 2.5 关窗序列：`CloseRequested` / `ExitRequested` → `prevent_close` → 隐藏 → `POST /admin/shutdown`（JSON，5s 超时）→ 等子进程 ≤20s → 超时强杀进程组 → `app.exit(0)`；HTTP 用 `std::net::TcpStream` 手写 HTTP/1.1 POST，`Cargo.toml` 仅新增 `libc`（进程组强杀）。验证：单测覆盖「sidecar 在跑 / 不在跑」两分支的超时计算；实机关窗后 `pgrep -f syntopica-server` 无输出
      - 对账（2026-12-03）：超时计算单测通过；「关窗后无残留」由 Windows CI 冒烟断言（run 46638131852、47076502626、47092719068：服务端与 postmaster 退出、端口释放）与用户实机关窗确认（2026-12-03）。**与原描述的偏差**：等待上限 20s → 90s（S1 review R-27：要盖住边车各关停步骤的有界超时再加停库）；HTTP 超时 5s 不变。

## 3. 测试与验收

- [x] 3.1 Go 进程级测试：新增 `backend-go/cmd/server/main_test.go`——`TestMain` 执行 `go build ./cmd/server` 到临时目录（`-short` 跳过整包），DB 用 `internal/platform/testutil`；`TestProcessLifecycle` 断言 `listening` → `ready`（含 `stages`）→ `/health` 200 → `POST /admin/shutdown` 200 → 退出码 0 且 ≤10s。验证：`cd backend-go && go test ./cmd/server -run TestProcess -v` PASS
- [x] 3.2 lab 脚本扩展：`desktop/lab/shell_sim.py` 的 `ready` 场景改为读 `listening`/`ready` 行并打印两者毫秒数（以 `DEMO_READ_ONLY=1` 运行，避免与线上后端双调度器）；新增 `stop_http`（`/admin/shutdown` → 退出码 0，≤20s）；`orphan` 场景改用 `SYNTOPICA_PARENT_PID`（经中间进程拉起 sidecar，父进程 SIGKILL）并由脚本自身断言 3s 内无残留。验证：RPi5 实跑三场景输出符合 design「可量化断言」表的复算方式
- [x] 3.3 红线 8 回归：进程级测试在 ready 后、`DEMO_READ_ONLY=1` 下断言 `/api/tasks/status` 200 + 空集合。验证：`cd backend-go && go test ./cmd/server -run TestProcessReadOnly -v` PASS

## 4. Review

- [x] 4.1 派子线程聚焦 review（审查制品 + diff：就绪门 / 关停端点 / 父监视的并发与幂等、Rust 事件循环的失败分支），意见按 High/Medium/Low 处置后 `review.md` 建账

## 5. 文档

<!-- doc-impact: api, architecture, configuration, deployment -->
<!-- doc-impact-excuse: database=本 change 只把 database.InitDB 拆成 Connect + 迁移两步（为「先监听后初始化」服务），无 schema 变更，database 参考文档无待改内容 -->

- [x] `docs/reference/api/system.md`：`GET /health` 两态响应（degraded 503 / ready 200）与 `POST /admin/shutdown`（环回 + JSON 闸、`accepted` 语义、幂等）
- [x] `docs/reference/configuration.md`：`SERVER_LISTEN_ADDR`（优先级、端口 0）与 `SYNTOPICA_PARENT_PID`（opt-in 父进程监视）
- [x] `docs/reference/architecture/runtime.md`：启动顺序改为「连接 → 监听 → 初始化 → ready」与就绪门；`docs/reference/architecture/map.md`：桌面壳本地模式入口（`desktop/shell` → sidecar → stdout 事件）
- [x] `docs/reference/deployment.md`：优雅停机入口 `/admin/shutdown`；启动期 `/health` 503 的含义与脚本兼容说明
- [x] `docs/srs/syntopica-client/PLAN.md`：迭代路线按单形态重排（S0~S6，已退役议题标注），登记 AutoMigrate 快路径与 Windows Job Object 为后续切片待办
- [x] `desktop/README.md`：本地模式用法（`--local` / env、sidecar 构建命令 `go build -o syntopica-server ./cmd/server`、cwd 约定、`CARGO_TARGET_DIR` 提醒）、已知限制（ready 前窗口隐藏、Windows 残留未处理）
- [ ] `openspec/specs/desktop-shell/spec.md` 的 Purpose 去掉「只覆盖远程装载这一层」（archive 同步后手工改）。验证：`grep -n '只覆盖远程装载' openspec/specs/desktop-shell/spec.md` 无命中

## 6. 测试

- `cd backend-go && go test ./internal/app ./internal/platform/config ./internal/platform/scheduler`（就绪门、关停端点、事件、父监视、监听地址；红线 8 既有用例）
- `cd backend-go && go test ./cmd/server -run TestProcess -v`（进程级；需 Docker 跑 testcontainers；`-short` 跳过）
- `cd desktop/shell && CARGO_TARGET_DIR="$HOME/.cache/syntopica/cargo-target" cargo test -j 2`
- `SHELL_SIM_BIN=~/.syntopica/bench/server-bin-s0 python3 desktop/lab/shell_sim.py <ready|stop_http|stop|orphan>`（RPi5 实机，需本地 PG 与现编的 server 二进制：`cd backend-go && go build -p 2 -o ~/.syntopica/bench/server-bin-s0 ./cmd/server`；各场景自带 `DEMO_READ_ONLY=1`）

## 7. 验证

- `cd backend-go && golangci-lint run ./internal/app/... ./internal/platform/config/... ./cmd/server/... && go vet ./internal/app/... ./internal/platform/config/... ./cmd/server/...` → 零报错
- `cd backend-go && go test ./internal/app -run 'TestReadinessGate|TestAdminShutdownGuard|TestRequestShutdownOnce|TestWatchParent|TestLifecycleEmit|TestListenAddrRandomPort' -v` → 全部 PASS（degraded 503 / ready 200 / 非环回 403 / 非 JSON 415 / 幂等）
- `cd backend-go && go test ./cmd/server -run TestProcess -v` → PASS：输出含 `listening` → `ready`（含 stages）→ `/health` 200 → 退出码 0；`TestProcessReadOnly` 的 `/api/tasks/status` 为 200 + 空集合；`TestProcessParentWatch` 3s 内自行退出
- `cd desktop/shell && CARGO_TARGET_DIR="$HOME/.cache/syntopica/cargo-target" cargo test -j 2` → 全 PASS
- 实机验收-壳（树莓派 labwc 会话，需人在屏幕前；工具链路径与 `CARGO_TARGET_DIR` 见 `desktop/README.md`）：`SYNTOPICA_SIDECAR_BIN=<含本 change 的新 server 二进制> cargo run -j 2 -- --local` → ready 后窗口才出现并呈现 SPA；就绪后另开终端 `pkill -f syntopica-server` → 窗口转失败页「本地服务已退出」，点「重试」重新进入应用；关窗后 `pgrep -f syntopica-server` 无输出
- 实机验收-失败分支：`SYNTOPICA_SIDECAR_BIN=/bin/false cargo run -j 2 -- --local` → 失败页「启动失败（退出码 1）」；`cargo run -j 2 -- --local --server-url http://127.0.0.1:5100/` → 走远程模式、不 spawn（`pgrep -f syntopica-server` 无输出）
- `SHELL_SIM_BIN=~/.syntopica/bench/server-bin-s0 python3 desktop/lab/shell_sim.py <ready|stop_http|stop|orphan>` → ready：listening ≤1000ms、ready ≤10900ms；stop_http：退出码 0 且 ≤20s；orphan：中间父进程 SIGKILL 后 sidecar 3s 内退出；各场景自带「无残留进程」断言
- Windows 云端构建（GitHub Actions `desktop-shell-windows`，design D10 的验证手段）：改到 `desktop/shell/**` / `backend-go/**/*.go` / 配置或手动触发时，在 Windows 机器上编壳（`cargo build --locked`）、编服务端（`go build`）、出前端静态产物，三步全绿；产物打成解压即用的一个包 `syntopica-desktop-s0-windows-x64`（壳 + 服务端 exe + 默认 configs + `frontend/` + 一键启动脚本 `start.cmd` / `start-local.ps1`；首版曾拆两个包，用户要求合并，又要求一键启动）——2026-11-29 实测：[run 46439751591](https://github.com/ZanebonoAlter/Syntopica/actions/runs/46439751591) 全绿（约 5 分钟），壳 / 服务端 / 前端三步编译通过；启动脚本的三条路径（包完整 / 数据库连不上 / 没给地址）在 runner 上用 Windows PowerShell 5.1 实跑通过（2026-11-30）；首次 run 46438432192 在「装 pnpm」失败（工作流在仓库根找 `package.json`，已改指 `front/package.json`）
- Windows 本地模式冒烟（非归档前置）：用户用 [run 47076502626](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47076502626) 的包双击 `start.cmd`，复测页面与业务请求恢复，明确确认「S0通过」。此处只记录本次用户验收；树莓派窗口的失败重试和关窗证据仍按 2.4、2.5 核对。
  - 2026-12-03 补注：上面两条里的启动脚本 `start.cmd` / `start-local.ps1` 已随后续 change `embedded-postgres-runtime`（R-33，用户拍板「顶层只留一个 exe」）删除；现在的入口是解压后顶层的 `Syntopica.exe`，双击自动进本地模式。本条只是历史记录的口径说明，不改写当时的验证事实。
- lab 四场景 2026-11-28 实测记录（最终二进制）：listening 13~20ms（新二进制首次执行冷读盘 2091ms 不计）、ready 4248~4333ms（并发负载下 4884~8634ms）、`stop_http` 2~35ms 退出码 0、`stop`（SIGTERM）3ms、`orphan` 1005~1007ms 且 `reason=parent-exited`，四场景零残留进程
- 服务器装法回归（2026-11-28 实测记录）：`front/` 零改动，故未重建前端，用 `bash scripts/dev/start-dev.sh back --restart` 重启后端。首轮抓到 SPA 兕底吞掉 `/admin/shutdown`（review R-14，已修）；修复后复验：`/health` → 200 `{"state":"ready"}`、`GET /` → 200、本机 `text/plain` 关停请求 → 415、局域网地址 JSON 关停请求 → 403，两次之后服务均存活；`bash scripts/dev/start-dev.sh status` → 后端 LISTEN、/health 200、feed 图标 200。附注：重启期间若清理类 job 正在跑大 DELETE，10s 强杀会留下孤儿查询把 SD 卡 I/O 打满，下次启动 automigrate 慢到分钟级（本次实测 22:55 → 22:58 才 ready），与变更前「连接被拒等同样久」等价，不是本 change 引入
- `curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:5100/admin/shutdown -H 'Content-Type: text/plain' -d ''` → 415 且服务未停；从局域网地址 `curl -s -o /dev/null -w '%{http_code}\n' -X POST http://<lan-ip>:5100/admin/shutdown -H 'Content-Type: application/json' -d '{}'` → 403 且服务未停
- `bash scripts/harness/doc-impact.sh verify openspec/changes/add-desktop-sidecar-bootstrap` → 零失败；`bash scripts/harness/check-standards.sh --change add-desktop-sidecar-bootstrap` → 零失败；`bash scripts/harness/review-trace.sh openspec/changes/add-desktop-sidecar-bootstrap` → 退出码 0
