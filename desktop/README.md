# desktop/

Syntopica 桌面装法（Tauri 壳）的工程家。

- **一份代码两种装法**：产品代码共享 `backend-go/` 与 `front/`，本目录只放桌面壳特有的东西。
- **两种运行模式**：**远程模式**（change `add-desktop-shell-remote`）窗口装载服务端已托管的 SPA、同源 `/api`，不起本地进程；**本地模式**（`--local`，change `add-desktop-sidecar-bootstrap`）壳自己 spawn Go 服务端（sidecar），等它就绪再导航到本机随机端口。本地模式目前只用于开发验证，不出安装包。
- `shell/`：Tauri 2 应用（Rust）。
- `launcher/`：Windows 冒烟包的一键启动脚本（`start.cmd` + `start-local.ps1`），由 CI 打进包里。
- `lab/`：迭代 0 的验证区——sidecar 进程协议（0-3）的模拟壳与时序实测脚本、embedded PG 真实负载验证实验台（0-7，结论见 `docs/srs/syntopica-client/iter0-findings.md`），均可复跑。
- 运行时数据目录不在仓库：Linux/macOS `~/.syntopica/`、Windows `%LOCALAPPDATA%\Syntopica\`（见 `docs/srs/syntopica-client/iter0-findings.md`）。

## 远程壳（remote mode）

窗口导航到服务端地址，页面由后端同源托管，**前端零改动**（`NUXT_PUBLIC_API_BASE=/api` 已是同源相对）。

地址优先级（`src/config.rs`）：

```
--server-url <url>  >  SYNTOPICA_SERVER_URL  >  本地 shell.json  >  http://127.0.0.1:5100/
```

本地配置路径：Windows `%LOCALAPPDATA%\Syntopica\shell.json`；Linux/macOS `~/.syntopica/shell.json`（由失败页「修改地址」写入，原子写）。

### 开发

```bash
cd desktop/shell
cargo run -- --server-url http://127.0.0.1:5100/     # 需要服务端在跑
cargo test                                            # 地址解析 / 探测分类 / 编码
```

Linux 上编译注意：编译产物别放 `/tmp`（这台机器 `/tmp` 是 tmpfs，2~3GB 的 target 会把它撑爆）——用
`CARGO_TARGET_DIR=$HOME/.cache/syntopica/cargo-target` 或默认的 `desktop/shell/target/`（已 gitignore）。

树莓派上还得注意两点（2026-11-28 实测）：`rustup` 的 shim 在本机会挂起，直接用工具链目录里的 cargo/rustc；内存小，`-j 2` 跑就行。

```bash
export PATH="$HOME/.rustup/toolchains/stable-aarch64-unknown-linux-gnu/bin:$PATH"
export CARGO_TARGET_DIR="$HOME/.cache/syntopica/cargo-target"
cargo test -j 2        # 或 cargo run -j 2 -- --local
```

### 打包（Windows）

```powershell
cd desktop\shell
cargo tauri build      # 或 pnpm tauri build
# 产物：target\release\bundle\nsis\Syntopica_<version>_x64-setup.exe（per-user，免管理员）
```

前置：Rust（默认 MSVC 目标）+ VS Build Tools「使用 C++ 的桌面开发」+ WebView2 Runtime（Win11 自带；缺失时走 Evergreen 引导）。

> 官方口径（Tauri 2 文档）：`.msi` 只能在 Windows 生成；NSIS 可在 Linux/macOS 交叉编译但「不被充分测试、只应作为最后手段」。本仓库约定：**开发与渲染验证在 Linux，出包在 Windows**。

### 平台差异

| 平台 | 渲染 | 备注 |
| --- | --- | --- |
| Windows | WebView2（Chromium） | 无额外开关 |
| Linux | WebKitGTK 4.1 | 启动时强制 `WEBKIT_DISABLE_DMABUF_RENDERER=1`（壳内置） |
| macOS | WKWebView | 未验证 |

**为什么 Linux 要关 DMABUF**：2026-11-02 在 Pi 5（Debian 13 / Mesa / WebKitGTK 2.54）实测，默认 GL 路径整窗花条纹；关闭后阅读页 / 日报页 / 叙事工坊矩阵页均正常，62fps、p95 17ms（对照 `LIBGL_ALWAYS_SOFTWARE=1` 也能正常但更慢，60.2fps / p95 21ms）。内存基线：壳 157MB + WebKitWebProcess 204~218MB + NetworkProcess 75~86MB。

### 已知限制

- **断网不可用**：远程模式没有本地库，服务端不可达时只能显示失败页（重试 / 改地址）。
- **会话内服务端失效无壳内兑底**：启动探测通过后、会话期间服务端挂掉（加载中断、TLS 损坏）时显示 WebView 原生错误页，无重试入口——重开应用即回失败页流程；会话内导航失败监听留给后续 change。
- **启动探测同步阻塞至多 5 秒**：目标地址网络黑洞（不拒连只丢包）时窗口最多 5 秒后才出现；这 5 秒内二次启动不会聚焦已有窗口（窗口尚未创建），第二进程静默退出。
- **明文 HTTP 仅限可信网络**：`http://` 地址适合本机/家庭局域网；公网需前置 TLS 反代。
- **`https://` 只做 TCP 可达性检查**：启动探测不会做 TLS 握手（壳不需要，明文 HTTP 才是文档化用法），所以 https 下看不到 4xx/5xx 的分类，只区分「端口可达 / 不可达」；也探测不出「端口可达但 TLS 损坏」的场景（导航后由 WebView 原生错误页呈现）。
- **非安全上下文的 Web API**：在 `http://<局域网IP>` 下 `navigator.clipboard`、`crypto.subtle` 等不可用（`http://localhost` 例外）；当前前端只用 `crypto.getRandomValues`（不受限），新增受限 API 前需评估。
- 未实现：embedded PG、素材包同步、自动更新、托盘常驻、代码签名（sidecar 本地后端已由 `add-desktop-sidecar-bootstrap` 补上，见下节）。

## 本地壳（local mode）

壳 spawn 一个 Go 服务端二进制（sidecar），从它 stdout 的生命周期事件里发现端口，**就绪后才显示窗口**。前端仍由 sidecar 同源托管（`NUXT_PUBLIC_API_BASE=/api`），前端零改动。

```bash
# 1. 现编服务端（别覆盖既有基线，另存名字）
cd backend-go && go build -p 2 -o ~/.syntopica/bench/server-bin-s0 ./cmd/server && cd ..

# 2. 跑壳（本地模式）
cd desktop/shell
SYNTOPICA_SIDECAR_BIN=~/.syntopica/bench/server-bin-s0 \
SYNTOPICA_SIDECAR_CWD=~/software/Syntopica/backend-go \
cargo run -j 2 -- --local
```

参数与环境变量：

| 项 | 说明 |
| --- | --- |
| `--local` / `SYNTOPICA_LOCAL=1` | 进本地模式（`SYNTOPICA_LOCAL` 只认裸 `1`）；显式 `--server-url` 优先，两者同时给也走远程 |
| `SYNTOPICA_SIDECAR_BIN` | sidecar 二进制路径，缺省 = 壳可执行文件同目录的 `syntopica-server`（开发态那个目录是 `target/debug/`，实际用都得显式给） |
| `SYNTOPICA_SIDECAR_CWD` | sidecar 工作目录，缺省 = 二进制所在目录 |

**cwd 是最容易踩的坑**：服务端的 `configs/`、`frontend/`、`logs/` 全是 cwd 相对路径，所以 `SYNTOPICA_SIDECAR_CWD` 要指到 `backend-go/`（那里同时有 `configs/` 和 `scripts/dev/deploy-frontend.sh` 铺好的 `frontend/`）。指错了不一定会「启动失败」：服务端对缺失的 `configs/`（回落代码默认值）与 `frontend/`（不注册静态路由）都是容错启动，表现是就绪后窗口一片空白 / 404，或连到了意外的库。排查一律先看壳的 stderr——sidecar 的非事件输出都转发在那儿。

壳固定注入 `SERVER_LISTEN_ADDR=127.0.0.1:0` 与 `SYNTOPICA_PARENT_PID=<壳 pid>`，其余环境原样继承（`DATABASE_DSN` 等照旧生效）；sidecar 跑在独立进程组里。

关窗与失败行为：

| 场景 | 行为 |
| --- | --- |
| 关窗 | 隐藏窗口 → `POST /admin/shutdown`（5s 超时）→ 等 sidecar 退出（≤20s）→ 超时强杀进程组 → 壳退出 |
| 就绪前退出 | 失败页「启动失败（退出码 N）」；二进制找不到 / 起不来时提示具体原因 |
| 60s 未就绪 | 强杀进程组，失败页「启动超时」 |
| 就绪后退出 | 失败页「本地服务已退出」，点「重试」重新拉起（新随机端口） |
| 壳被强杀 | sidecar 靠 `SYNTOPICA_PARENT_PID` 自行退出（Unix）；Windows 这条未做 |

已知限制：

- **窗口等 ready 才出现**：树莓派上 ready 约 4~5 秒（`automigrate` ≈4s 是大头），这段时间屏幕上什么都没；进度页属 S1。
- 数据库仍是外部 PG（`docker-compose.pg.yml` 或既有 DSN）；embedded PG 属 S1。
- 失败页「修改地址」在本地模式被拒绝——本地模式不写 `shell.json`，模式切换界面属首启页切片。
- 不自动重启 sidecar（防崩循环），只能手动点「重试」。
- Windows 上壳被强杀会留 sidecar 残留（Job Object 归打包片）。
- 启动超时写死 60s，embedded PG 首启可能不够；S1 再改成按阶段续期。

### 在 Windows 上试本地模式（S0 冒烟）

S0 对 Windows 只承诺「Rust / Go 可编译 + 正常关窗走 HTTP 关停」（change `add-desktop-sidecar-bootstrap` design D10）；壳被强杀后的孤儿防护（Job Object）归打包片，本节不是安装包，是第一次 Windows 实测的步骤。

**不用在 Windows 上装编译工具**。仓库的 GitHub Actions 工作流 `desktop-shell-windows` 在 Windows 机器上编好壳、服务端和前端静态产物，打成一个包：打开仓库的 Actions 页面 → 最新一次 `desktop-shell-windows` → 页面底部 Artifacts 下载 `syntopica-desktop-s0-windows-x64`（约 70MB）。公开仓库的产物任何登录 GitHub 的人都能下载，所以包里只有公开源码的构建结果和仓库默认配置。

解压后是一个目录：`syntopica-shell.exe`（debug 版，带控制台）、`syntopica-server.exe`、`configs\`（仓库默认配置）、`frontend\`（`NUXT_PUBLIC_API_BASE=/api` 的静态产物，与 `deploy-frontend.sh` 同参数）、`start.cmd` + `start-local.ps1`（一键启动）。

工作流在改到 `desktop/shell/**`、`desktop/launcher/**`、`backend-go/**/*.go`、`backend-go/configs/**` 或手动 Run workflow 时运行；只改了前端想刷新包，手动跑一次。

**一键启动**：把包解压到一个纯英文、无空格的目录（下文以 `C:\syntopica-lab\` 为例）→ 双击 `start.cmd` → 第一次问一次「数据库所在机器的 IP」，输入后记在同目录的 `local.settings.json`，以后双击直接出窗口。脚本先检查包是否完整、数据库端口通不通，不通就直接说原因；启动后这个窗口显示壳和服务端的日志，关掉窗口脚本随之结束（服务端被强杀留下的进程，脚本顺手清掉）。换地址就删掉 `local.settings.json` 重新双击，或 `start.cmd -DbHost <IP>`。

从浏览器下载的压缩包带「来自互联网」标记：**解压前**右键压缩包 → 属性 → 勾「解除锁定」→ 确定，再解压，能免掉后面两个弹窗。没解除的话，首次运行壳会弹 SmartScreen（「更多信息 → 仍要运行」），双击 `start.cmd` 会弹安全警告（点「运行」）。

手动方式（启动脚本出问题时用；和它做的事等价。PowerShell）：

```powershell
cd C:\syntopica-lab
$env:SYNTOPICA_SIDECAR_BIN = "C:\syntopica-lab\syntopica-server.exe"
$env:SYNTOPICA_SIDECAR_CWD = "C:\syntopica-lab"
$env:DEMO_READ_ONLY = "1"      # 不起调度器 + 界面只读：与服务器实例共用同一个库时必须
$env:DATABASE_DSN = "host=<服务器局域网 IP> user=postgres password=postgres dbname=syntopica port=5432 sslmode=disable"
.\syntopica-shell.exe --local
```

没有 GitHub 可用时的本机编法：Rust（rustup 默认 MSVC 目标）+ VS Build Tools「使用 C++ 的桌面开发」→ `cd desktop\shell && cargo build`；服务端可在 Linux 上 `GOOS=windows GOARCH=amd64 go build -o syntopica-server.exe ./cmd/server` 交叉编译。

人工验收（`lab/shell_sim.py` 只支持 Linux/macOS，Windows 上只能人点；壳的日志在双击 `start.cmd` 打开的窗口里）：

| # | 操作 | 应该看到 |
| --- | --- | --- |
| 1 | 启动 | 窗口出现的第一帧就是应用页面，不闪「无法连接服务端」；控制台没有「兜底揭窗」 |
| 2 | 另开窗口 `taskkill /F /IM syntopica-server.exe` | 转失败页「本地服务已退出」；点「重试」回到应用 |
| 3 | 失败页上快速连点两次「重试」 | 进入应用后 `(Get-Process syntopica-server -ErrorAction SilentlyContinue).Count` 为 `1` |
| 4 | 关窗 | 几秒内上一条命令为 `0`；控制台有「sidecar 已接受关停请求」，没有强杀日志 |
| 5 | `$env:SYNTOPICA_SIDECAR_BIN` 改指向一个不存在的路径再启动 | 失败页提示找不到 sidecar 可执行文件 |
| 6 | 任务管理器结束 `syntopica-shell.exe` | **已知缺口**：sidecar 残留，要 `taskkill /F /IM syntopica-server.exe` 手动清 |

Windows 上强杀只结束 sidecar 本身（不杀它的子进程；S0 的 sidecar 没有子进程，暂无影响），壳的进程类单测在 Windows 上全部跳过。

协议层细节（事件字段、两态 `/health`、`/admin/shutdown` 的两道闸）见 [`docs/reference/api/system.md`](../docs/reference/api/system.md) 与 [`docs/reference/architecture/runtime.md`](../docs/reference/architecture/runtime.md)；实测脚本见下一节。

## lab：sidecar 进程协议实测（`lab/shell_sim.py`）

模拟桌面壳拉起 / 关停 sidecar 的行为，验收进程契约（随机端口、stdout 生命周期事件、两态 `/health`、`/admin/shutdown`、父死自退）在真机上的时序。

```bash
# 现编服务端二进制（别覆盖既有基线 server-bin，另存一个名字）
cd backend-go && go build -p 2 -o ~/.syntopica/bench/server-bin-s0 ./cmd/server && cd ..
# 一次只跑一个场景
SHELL_SIM_BIN=~/.syntopica/bench/server-bin-s0 python3 desktop/lab/shell_sim.py ready
```

场景（`python3 desktop/lab/shell_sim.py <场景>`）：

| 场景 | 做什么 | 断言 |
| --- | --- | --- |
| `ready` | spawn → 按行读 `listening` / `ready` 事件并打印两者毫秒与 `stages`；`listening` 后立刻探一次 `/health`（看 503 degraded 窗口）；再 `POST /admin/shutdown` 收尾 | listening ≤ 1000ms、ready ≤ 10900ms、退出码 0 |
| `stop_http` | spawn → 就绪 → `POST /admin/shutdown`，打印「请求→进程退出」毫秒与 `shutdown` start/done 事件 | 退出码 0 且 ≤ 20s |
| `stop` | spawn → 就绪 → `SIGTERM`，打印「信号→进程退出」毫秒、`shutdown` 事件与四步关停汇总行 | 退出码 0 |
| `orphan` | 中间 Python 进程拉起 sidecar（注入 `SYNTOPICA_PARENT_PID=中间进程 pid`）→ SIGKILL 中间进程 → 轮询 sidecar 是否消失 | 杀父后 ≤ 3s 无残留，`shutdown` 事件 reason 为 `parent-exited` |

约定：

- 二进制路径用 `SHELL_SIM_BIN` 覆盖，缺省 `~/.syntopica/bench/server-bin`。缺省值不做切换，基线二进制留作对照。
- 所有场景都以 `SERVER_LISTEN_ADDR=127.0.0.1:0` + `DEMO_READ_ONLY=1` 运行：随机端口（不碰线上 5100），只读模式不启调度器（避免与线上后端双调度器）。`SYNTOPICA_PARENT_PID` 只由 `orphan` 场景显式注入，其余场景会清掉继承来的值。
- cwd 固定 `desktop/lab/run`，配置走缺省值（连本地 Docker 开发库 `syntopica-postgres`）；每次 spawn 的 stdout/stderr 覆盖写 `desktop/lab/run/<场景>.log`，运行日志追加在 `desktop/lab/run/logs/app.log`。
- 退出码 0 = 全部断言通过；失败会标明哪一项超限。清理只针对本次 spawn 的 pid，不按进程名杀（线上后端同样是 go 编译产物）。
