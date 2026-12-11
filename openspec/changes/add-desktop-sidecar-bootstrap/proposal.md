<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(壳拉起后端是一条有先后顺序和失败分支的链：spawn、等 ready 行、超时、关窗时先藏窗再发关停、20 秒强杀、壳被杀后端要自尽——光看文字容易漏掉谁先谁后、哪一步失败走哪条路) -->
<!-- constraint-domains: scheduler -->

## Why

一体化本地客户端（`docs/srs/syntopica-client/SRS.md`）的愿景是「下载一个桌面应用，装上就能用」，但今天的桌面壳只会远程模式：窗口直接导航到服务器地址，不起任何本地进程（`desktop/shell/src/main.rs:36-51`）。用户拍板的「一键启动」三件事——起全套、内置 OPML 首启勾选导入、应用内下载推理包——全部以「壳能把后端拉起来并管住它的生死」为前提。协议在迭代 0 已定稿并实测（`docs/srs/syntopica-client/iter0-findings.md:137-158`），只是 0 行产品代码。

本 change 是这条路线的第一片（walking skeleton）：壳真正 spawn 现有 Go 二进制、从 stdout 发现就绪端口、关窗时优雅关停、壳死则后端自尽，并把启动过程变成可观测的两态（先监听、后初始化，`/health` 在就绪前明确报 degraded）。监听在 spawn 后 1 秒内可见；「ready ≤3s」取决于 AutoMigrate 提速（另开 change），本 change 只负责把各阶段耗时量出来。先连外部 DSN，不碰 embedded PG / AI / OPML / 首启页。

## What Changes

- **壳新增本地模式**（`desktop/shell`）：没有远程地址或显式选本地模式时，spawn sidecar 二进制，解析 stdout 单行 JSON `{"event":"ready","port":N}`，窗口导航到 `http://127.0.0.1:<port>/`。前端仍由边车同源托管，和远程模式走同一条装载路径，**前端零改动**。
- **关停序列**：关窗 → 先隐藏窗口 → `POST /admin/shutdown` → 等退出 → 超时 20s 强杀整树。
- **崩溃矩阵**：sidecar 崩 = 本地错误页 + 手动重启按钮（不自动重启，防崩循环）；壳被杀 = sidecar 的 ppid watch 自杀（Unix 用父进程变化检测；Windows 实现期定 Job Object 或心跳文件）；双开沿用已有 single-instance。
- **Go 服务端进程契约**：新增 `POST /admin/shutdown`（仅 127.0.0.1 可达且只收 JSON，触发现有四步优雅关停）；启动时向 stdout 打 `listening` / `ready` 单行 JSON 事件（`ready` 附各阶段耗时）；`/health` 两态（先监听报 degraded，慢启动项跑完转 ready），未就绪期间除 `/health` 与 `/admin/shutdown` 外一律 503 可重试；AutoMigrate / 索引检查等慢项挪到监听之后；`SERVER_LISTEN_ADDR=127.0.0.1:0` 随机端口；`SYNTOPICA_PARENT_PID` 指定父进程时父死自退（不指定则不监视，服务器装法不受影响）。
- **服务器装法行为不变**：`scripts/dev/start-dev.sh` / `deploy-frontend.sh` 的 `/health` 轮询仍拿到 200；新端点仅环回可达；stdout 多一行 JSON 不影响现有脚本。
- **文档**：`docs/srs/syntopica-client/PLAN.md` 迭代表按单形态重排（S0~S6 切片、已退役议题标注）；`desktop/README.md` 补本地模式用法。

**不含**（各自另开 change）：embedded PG 接入与首启 initdb、`window.__SYNTOPICA_API__` 注入链与 SPA 打包进壳、内置 OPML、`GET /api/capabilities`、推理包下载、首启初始化页、备份衔接（FR-G4）、postmaster.pid 残留恢复。

**顺带处置**（纯文档，已随本 change 建档执行）：在途 change `add-server-capability-negotiation` 的制品被 SRS R-14 判定失效（tier 三态旧语义），在其 proposal 头部标注「由能力自述切片重写接管」，目录保留。

## Capabilities

### New Capabilities

- `sidecar-process-contract`: Go 服务端作为「被壳托管的进程」的可观察契约——stdout ready 行、环回 `/admin/shutdown`、`/health` 两态与启动顺序、随机端口注入、父进程死亡自退出。

### Modified Capabilities

- `desktop-shell`: 新增本地模式的要求（spawn sidecar、ready 发现与导航、关停序列、崩溃矩阵）；远程装载的既有要求不动。

## Impact

- 代码：`desktop/shell/src/{main.rs,config.rs,nav.rs}`、`desktop/shell/Cargo.toml`（如需子进程 / Job Object 依赖）、`desktop/shell/ui/`（本地错误页）；`backend-go/cmd/server/main.go`（listen 前移、ready 行、ppid watch、shutdown 端点挂载）、`backend-go/internal/app/runtime.go`（慢启动项后置）、`backend-go/internal/app/router.go`（`/health` 两态、`/admin/shutdown`）；`desktop/lab/shell_sim.py`（协议验证脚本平移为可重复测试）。
- 规格：`desktop-shell`（delta）、`sidecar-process-contract`（新）。
- 测试：Go 进程级测试（spawn 二进制 → 读 ready 行 → shutdown → 退出码与超时）；Rust 侧协议解析单元测试；RPi5 实机验收沿用 lab 脚本。
- 文档：`docs/srs/syntopica-client/PLAN.md`、`desktop/README.md`；`docs/reference/deployment.md` 若涉及 `/admin/shutdown` 的 systemd 兜底说明则同步。

## 已知取舍（部署后影响，先写清楚）

- **用户可见变化**：服务器装法无变化——`/health` 仍 200（启动早期多一个 degraded 状态字段，现有脚本只看 200 不受影响）。桌面壳多一种本地模式，目前只面向开发机验证，不出安装包。
- **需要手动操作**：无迁移、无配置变更。开发机跑本地模式需显式给 sidecar 路径与 DSN。
- **旧数据**：不涉及。
- **取舍**：`/health` degraded 期间调度类 API 可能尚未就绪——健康检查刚过就打 `/api/tasks/status` 的调用方要容忍空集合（scheduler 域既有语义：无调度器返回 200 + 空集合，不 5xx）。
