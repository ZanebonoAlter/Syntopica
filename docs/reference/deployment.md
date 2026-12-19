# 部署指南

Syntopica 为单用户自托管部署设计。主要部署方式是 Docker Compose，在独立容器中运行 Go 后端和 Nuxt 前端，配合持久化存储。

## 部署方式

| 目标 | 配置文件 | 说明 |
|--------|-------------|-------|
| 远程推送部署（免密一键） | `scripts/deploy/deploy-remote.sh` | **既有远程服务器日常更新**。本机 rsync 推送 → 远程 compose 构建 → 健康检查，免密零交互。见下文「远程推送部署」。 |
| Docker Compose（基础服务） | `deploy/compose/docker-compose.yml` | **默认/推荐方式**。PostgreSQL + pgvector + 应用（Go 后端，内含同源托管的前端静态产物）两容器。 |
| Docker Compose（Firecrawl） | `deploy/compose/docker-compose.firecrawl.yml` | **可选**。Firecrawl 全文抓取服务，需配合基础服务使用。 |

没有 PaaS 专用配置（Vercel、Netlify、Fly.io 等）。应用程序设计为通过 Docker Compose 在单机上运行。

> **命令约定**：`deploy/compose/` 下的 compose 文件必须搭配 `--project-directory .` 在仓库根执行（项目目录被钉回仓库根，`.env`/`./data`/`docker/postgres` 才能按根解析）。根目录的 `docker-compose.pg.yml`（日常开发 PG）无需该参数。`docker-compose.pg.yml` 留在根目录是刻意的：它是日常最高频命令。

> **注意：SQLite 版本已归档到独立的 `sqlite` 分支，主分支仅支持 PostgreSQL 数据库。**

### 远程推送部署（免密一键）

对既有远程服务器（如树莓派 4 `10.11.12.59`）的日常全量更新，一条命令完成，全程不手动 SSH：

```bash
# 0. 一次性：装公钥（输一次目标密码，之后永久免密）
ssh-copy-id -i ~/.ssh/id_ed25519.pub <user>@<host>

# 1. 干跑：只打印将执行的 rsync/ssh 命令，不落地
bash scripts/deploy/deploy-remote.sh --dry-run

# 2. 全量部署（默认 zanebono@10.11.12.59 → ~/software/Syntopica）
bash scripts/deploy/deploy-remote.sh            # 可选参数 user@host，或 DEPLOY_TARGET 环境变量

# 3. demo 镜像部署（对外展示形态：只读 + 脱敏 seed；本机构建镜像 save/load 推过去，
#    远端零构建，用 demo/docker-compose.run.yml 的 Pi 内存限额档拉起 → :5080）
bash scripts/deploy/deploy-remote.sh --demo
```

demo 模式前置：`demo/seed/seed.sql` 必须存在（gitignore 不入库），缺失时脚本会提示先跑：

```bash
cd backend-go && go run ./cmd/dump-sanitizer   # 从本地库导出脱敏 seed（默认 30 天窗口）
```

demo 镜像 tag 默认 `latest`；**远端旧 tag 镜像不删**，回滚用 `DEMO_TAG=<旧tag>` 重跑 run.yml（或 `DEMO_IMAGE_TAG=<tag>` 指定构建 tag）。

执行流：SSH 免密/远端 Docker 自检 → `rsync -a --delete` 推送（排除清单镜像 `.gitignore`：**目标端 `.env`、`data/`、`backups/`、`logs/`、`*.tar` 不推不删**）→ 远程 `docker compose --project-directory . -f deploy/compose/docker-compose.yml up --build -d` → 轮询 `/health` 到 200（默认 300s，`HEALTH_TIMEOUT` 可调）。任一自检失败非零退出并给出修复动作（如 `ssh-copy-id` 指引），不做半程推送。

> ⚠ **必须在仓库根目录调用**：脚本内 rsync 源是相对路径 `./`，从别的目录调会把那个目录镜像推到远端并 `--delete` 删掉远端仓库文件（2026-09-24 事故：经 systemd 从 `$HOME` 调用，演示机仓库树被灌穿，靠重跑正确镜像恢复）。定时同步 wrapper 内已显式 `cd $REPO_ROOT`，unit 里有 `WorkingDirectory` 双保险；手动调用时自己在仓库根跑。

**部署形态选型**：

| 场景 | 用什么 |
|---|---|
| 本机树莓派日常改前端 | `bash scripts/dev/deploy-frontend.sh`（本机构建铺盘，见「本地裸跑静态托管」） |
| 新机器从零起栈 | `bash deploy/init.sh`（交互引导，三阶段） |
| 既有远程服务器全量更新 | `bash scripts/deploy/deploy-remote.sh`（本节，免密一键） |
| 远程服务器对外展示（demo） | `bash scripts/deploy/deploy-remote.sh --demo`（本节，本机构建镜像推过去） |
| 浏览器与后端不同机 | Go 单进程同域（`backend-go/frontend/` 托管静态产物，见「本地裸跑静态托管」；反代形态已**弃用**） |
| 公开只读演示 | demo compose（见「公开只读 Demo」） |
| demo seed 每周自动刷新 | `scripts/deploy/sync-demo-weekly.sh` + 用户级 timer（见「定时同步」） |

**新旧命令对照（2026-09-22 部署制品收口，BREAKING）**：

| 旧（根目录平铺） | 新 |
|---|---|
| `bash init.sh` / `.\init.ps1` | `bash deploy/init.sh` / `.\deploy\init.ps1` |
| `docker compose up -d` | `docker compose --project-directory . -f deploy/compose/docker-compose.yml up -d` |
| `docker compose -f docker-compose.firecrawl.yml up -d` | `docker compose --project-directory . -f deploy/compose/docker-compose.firecrawl.yml up -d` |
| `docker compose -f docker-compose.rsshub.yml up -d` | `docker compose --project-directory . -f deploy/compose/docker-compose.rsshub.yml up -d` |
| `Dockerfile`（仓库根） | `deploy/docker/Dockerfile` |
| `docker compose -f docker-compose.pg.yml up -d` | **不变**（留在根目录） |

### 定时同步（demo seed 每周自动刷新，sync-demo-seed）

`scripts/deploy/sync-demo-weekly.sh` 把「导出 → 断言 → 部署」串成无人值守链路，由用户级 systemd timer 每周日 05:00（+15 分钟内随机延迟）触发，`Persistent=true` 错过窗口（关机/重启）恢复后自动补跑：

```
防呆（load>4 或磁盘余量<5GB → SKIP 退出 0，下周期自愈）
→ dump-sanitizer 脱敏导出（真库只读，30 天窗口）
→ 安全断言（无 ai_call_logs / 无 schema_migrations / ai_providers.api_key 全空；
   任一命中即中止，不归档不推送——宁可演示数据旧一周）
→ seed 归档轮换（demo/seed/seed-YYYYMMDD-HHMM.sql，只留最近 2 份，gitignore 不入库）
→ deploy-remote.sh --demo（构建镜像→推送→拉起）→ /health 复检 → 等容器日志出现 `[demo] seed import complete`
   （`/health` 在灌 seed 前就 200，不代表可用——2026-12-13 清场名单漏表致导入主键冲突、
   容器重启循环 2073 次而 health 阶段报成功；`IMPORT_TIMEOUT` 默认 600s，超时即失败）
```

**清场名单与导出白名单必须一致**：`demo/entrypoint.sh` 导入前清空的表 = `backend-go/cmd/dump-sanitizer/tables.go`
导出的表。给导出加表时必须同步改 entrypoint，改完跑 `bash scripts/deploy/demo-entrypoint.smoke.sh`
（纯文本比对，点名差异表；漏表 = demo postgres 不重启时残留旧行 → 主键冲突 → 重启循环）。

**安装**（一次性，本机是开发树莓派；演示机零改动）：

```bash
cp scripts/deploy/systemd/sync-demo-seed.{service,timer} ~/.config/systemd/user/
loginctl enable-linger $USER
systemctl --user daemon-reload && systemctl --user enable --now sync-demo-seed.timer
```

**卸载**：`systemctl --user disable --now sync-demo-seed.timer` + 删除 `~/.config/systemd/user/sync-demo-seed.{service,timer}`（链路无状态，卸载即完全恢复原状）。

**查日志**（每阶段一行 `阶段[x]` 前缀，journal 友好）：`journalctl -t sync-demo-weekly.sh` 或 `journalctl USER_UNIT=sync-demo-seed.service`。手动触发一次全链路：`systemctl --user start sync-demo-seed.service`。

**调触发时刻**：改 `~/.config/systemd/user/sync-demo-seed.timer` 的 `OnCalendar=`（默认 `Sun *-*-* 05:00:00`，避开每日 04:00 备份窗口）后 `systemctl --user daemon-reload`。

**RSSHub 改写规则（必配）**：环境变量 `RSSHUB_REWRITE` 或 `demo/seed/.rsshub-rewrite`（gitignore，内容一行：`源host=目标host`）。两者皆缺时导出前置检查 fail-closed 中止——本机真库有自托管订阅源时裸导会把私有地址推上公开 demo（2026-09-24 泄露事故）。安全断言为四条：无 `ai_call_logs`、无 `schema_migrations`、`api_key` 全空、改写源 host 无残留。

**防呆跳过语义**：触发时 load average > `LOAD_THRESHOLD`（默认 4，Pi 4 核满载线）或 `demo/seed` 所在盘余量 < `DISK_MIN_GB`（默认 5GB）→ 记原因、退出码 0、演示环境保持现版本继续服务，下周期自愈，不算失败。链路任一环节非零退出即停，不向演示机推半程文件；失败详情躺 journal，无外部通知（个人维护环境）。

### init.sh 一键部署

项目提供 `deploy/init.sh` 脚本（Windows 为 `deploy/init.ps1`），自动完成从环境检查到服务启动的全流程：

```
init.sh 部署流程
├── Phase 1: 基础服务
│   ├── 检查 Docker / Docker Compose 可用性
│   ├── 交互收集端口、密码（全默认值）
│   ├── 从 .env.example 生成 .env（不覆盖已有值）
│   ├── docker compose --project-directory . -f deploy/compose/docker-compose.yml up -d
│   └── 轮询等待 postgres healthy + backend /health 200
├── Phase 2: AI 服务（可选）
│   ├── llama.cpp — 自动下载预编译二进制
│   ├── Ollama — 检测已有安装
│   ├── 远程 API — OpenAI 兼容云端服务
│   └── GPU 检测 + VRAM 推荐模型
├── Phase 2: Firecrawl（可选）
│   ├── 自部署 — deploy/compose/docker-compose.firecrawl.yml
│   ├── 云 API — Firecrawl 云服务
│   └── 跳过
└── Phase 3: 确认与种子数据
    ├── 打印部署摘要
    ├── 下载模型文件（如选择了本地 AI）
    ├── 检测 AI 服务可达性
    └── 写入 Provider / 路由 / Firecrawl 配置
```

使用方式：

```bash
bash deploy/init.sh
```

### 优雅停机与启动期健康检查

**停机入口**：`POST /admin/shutdown`。只接受**本机直连** + `Content-Type: application/json`，通过后立即回 `200 {"accepted":true}`，再走与 `SIGTERM` 相同的优雅关停序列；包内库模式最后关连接池并停库。非环回 403、非 JSON 415、体非法 400。

```bash
# 裸跑（非 Docker）实例的标准停法；Windows 没有 SIGTERM 语义，只能用这条
curl -s -X POST http://127.0.0.1:5100/admin/shutdown \
  -H 'Content-Type: application/json' -d '{"reason":"deploy"}'
```

- 判定按**连接对端地址**（不看 `X-Forwarded-For`），所以得在机器本机执行（或 `ssh <host> 'curl ...'`）。**两个部署前提要知道**：① 同机反向代理（nginx / Caddy → `127.0.0.1:5100`）或本机隧道会把外部请求伪装成环回，环回闸失效、只剩 JSON 闸——此时别把后端暴露给反代，或在反代层屏蔽 `/admin/shutdown`；② 别把 `CORS_ORIGINS` 设成 `*`——那会让本机浏览器里任意网页的跨源 JSON 预检放行，等于把停机入口开放给浏览器（默认白名单下预检不过，安全）。
- 幂等：重复发、期间再送 SIGTERM，序列都只跑一次，进程仍退出码 0。
- Docker 装法不用管它：`docker compose stop/down` 发 SIGTERM，走同一条序列。端口映射进容器后，连接对端是 Docker 网关地址而不是环回，在宿主 `curl` 这个端点会拿到 403（闸门就是这么设计的）；它的用户是桌面壳和裸跑进程（`scripts/dev/start-dev.sh` 拉起的那个）。

**启动期 `/health` 是 503**：服务先监听、后跑迁移与初始化；`/health` 返回 503，带 `state=degraded` 和当前 `stage`。这时可打开页面和静态资源（GET/HEAD 且不在 `/api` 下），也可请求 `POST /admin/shutdown`；`/api` 和其他写请求返回 503 + `Retry-After: 1`。503 在这里表示还在启动，不是进程故障。

- 既有脚本（`scripts/dev/start-dev.sh`、`scripts/dev/deploy-frontend.sh`、`deploy/init.sh`、`scripts/deploy/deploy-remote.sh`）都按状态码轮询到 200：重启窗口内以前拿到的是「连接被拒」，现在会先拿到一串 503，到 200 为止——语义等价，无需改脚本。
- 自己写检查脚本时：**看到 503 不要判死**，看 `state` 字段；`degraded` + `stage` 就是还在启动。
- 需要「端口已就绪」而不是「能服务」时，看 stdout：监听成功一行 `{"event":"listening","port":N}`，初始化完成一行 `{"event":"ready","port":N,"stages":{...}}`。`stages` 是各阶段毫秒数，排查启动慢先看它（树莓派实测 `automigrate` 是大头）。

### Docker Compose 拓扑

```
deploy/compose/docker-compose.yml            deploy/compose/docker-compose.firecrawl.yml（可选）
┌─────────────────────────────┐      ┌──────────────────────────────────┐
│  postgres (:5432)           │      │  firecrawl (:3002)               │
│  ├─ pgvector 扩展           │      │  ├─ API + Worker                 │
│  └─ data/ 持久化            │      │  ├─ firecrawl-redis              │
│                             │      │  └─ firecrawl-playwright         │
│  syntopica (:5000 容器内)   │      └──────────────────────────────────┘
│  ├─ Go API 服务器           │
│  ├─ 前端静态产物（同源页面）│           │
│  └─ 依赖 postgres healthy   │           │ syntopica-net（外部网络）
└─────────────────────────────┘◄──────────┘
  宿主 ${PORT:-5100} → 浏览器访问 http://<host>:5100/
```

两个 Compose 文件通过 `syntopica-net` 外部网络互联。Firecrawl 容器启动后，后端通过 `http://firecrawl:3002` 访问全文抓取服务。

### 可选组件

| 组件 | 说明 | 何时需要 |
|------|------|---------|
| Firecrawl（自部署） | 全文抓取服务，将 RSS 摘要补全为完整正文 | 需要 Firecrawl 全文抓取且不想使用云服务时 |
| Firecrawl（云 API） | 使用 Firecrawl 官方云服务 | 需要全文抓取但不想自部署时 |
| llama.cpp | 本地 LLM 推理，运行 GGUF 模型 | 无远程 AI API、需要完全本地化部署时 |
| Ollama | 本地 LLM 推理，已有模型管理 | 已安装 Ollama 或偏好其模型管理时 |
| Redis | 持久化任务队列后端 | Topic 分析任务需要持久化队列时 |

## 桌面壳（远程模式 / 本地模式）

桌面壳是 Tauri 2 应用（`desktop/shell/`），支持**远程模式**和**本地模式**。远程模式加载服务端托管的页面，请求走同源 `/api`，不启动本地后端或数据库。Windows 发布包解压后双击顶层 `Syntopica.exe`，自动进本地模式，不需要启动脚本或安装器。壳拉起 Go 边车，首启 initdb、建库、建 `vector` 扩展和迁移都由边车完成，不需要配置 `DATABASE_DSN`。

下表是**远程模式**的配置，本地模式见下方「本地模式」。

| 项 | 说明 |
|------|------|
| 适用场景 | 已有可访问的 Syntopica 服务端（本机或局域网），想要一个「双击即用」的窗口而不是浏览器 tab |
| 不适用场景 | 需要多台机器共享同一份数据——远程模式就是「共用同一台服务端」的形态；本地模式的数据在本机 |
| 地址配置 | 启动参数 `--server-url` > 环境变量 `SYNTOPICA_SERVER_URL` > 本地配置 > 默认 `http://127.0.0.1:5100/`；失败页可改地址并持久化。详见[配置指南](configuration.md)「桌面壳」 |
| 服务端要求 | 无额外要求——沿用现有静态托管与 `/api`；同源访问不涉及 CORS 白名单 |
| 安全边界 | 仅支持 `http://` / `https://`；明文 HTTP 只应用在可信网络（本机 / 家庭局域网） |

### 构建与打包

Linux 开发验证用 `cargo run -- --server-url http://127.0.0.1:5100/`，需要 `libwebkit2gtk-4.1-dev` 等开发包。Windows 便携 ZIP 由 GitHub Actions 的 `desktop-shell-windows` 工作流构建。包顶层只有 `Syntopica.exe` 和 `app\`；`app\` 内有 `syntopica-server.exe`、`configs\`、`frontend\` 和 `pgsql\`。

运行 Windows 发布包需要 WebView2 Runtime（Win11 通常自带，缺失时壳会提示安装），不需要 Rust、VS Build Tools 或预装 PostgreSQL。

### 平台差异

- **Linux**：启动时强制 `WEBKIT_DISABLE_DMABUF_RENDERER=1`（壳内置，无需用户设置）——2026-11-02 实测：默认 GL 路径在 Pi/Mesa 上整窗花屏，关闭后阅读页/日报页/矩阵页均正常（62fps、p95 17ms）。
- **Windows**：WebView2（Chromium）默认渲染，无额外开关；关窗走进程退出（无 SIGTERM 语义）。

### 本地模式

壳启动 Go 边车时，注入 `SERVER_LISTEN_ADDR=127.0.0.1:0`、`SYNTOPICA_PARENT_PID=<壳 pid>` 和 `DATABASE_MODE=embedded`，并把边车 stdin 接成管道。壳收到 stdout 的 `listening` 就导航到 `http://127.0.0.1:<port>/`，页面可显示数据库启动屏；`ready` 不重载页面。首启在用户数据目录下初始化 PostgreSQL，随机选环回端口、建库并执行 `CREATE EXTENSION vector`；下次启动复用原数据。

包内库的实测（树莓派 5 / SD 卡 / 2026-12-01）：首启 initdb 28.8s、到 ready 32.1s、日常复启 8.5s、数据目录 48MiB、关停 5.6s 无残留。Windows 包（`syntopica-desktop-s0-windows-x64`）已含 `app\pgsql\`，整包 129.0MB。

1. 开发时可另编一个服务端二进制，不覆盖既有基线：

```bash
cd backend-go && go build -p 2 -o ~/.syntopica/bench/server-bin-s0 ./cmd/server
```

2. 跑壳：

```bash
cd desktop/shell
SYNTOPICA_SIDECAR_BIN=~/.syntopica/bench/server-bin-s0 \
SYNTOPICA_SIDECAR_CWD=~/software/Syntopica/backend-go \
cargo run -j 2 -- --local
```

开发态的 `SYNTOPICA_SIDECAR_CWD` 指向放有 `configs/` 和 `frontend/` 的目录，例如 `backend-go/`。PG 二进制默认从边车同目录的 `pgsql/bin/` 找，也可用 `SYNTOPICA_PG_BIN` 指定。数据与 `logs/sidecar-YYYYMMDD.log` 在 `SYNTOPICA_DATA_DIR` 下；不设置时默认 Windows `%LOCALAPPDATA%\Syntopica`、Unix `~/.syntopica`。参数优先级见[配置指南](configuration.md)「桌面壳」。

**异常与关窗行为**：

| 场景 | 壳的行为 |
| --- | --- |
| 关窗 | 先隐藏窗口，有端口就发 `POST /admin/shutdown`（5s 超时），最多等边车退出 90s，覆盖各关停步骤和停库。超时强制结束边车（Unix 上结束进程组），壳以退出码 0 退出 |
| 边车就绪前退出 | 失败页显示退出码；包文件不全会指出缺项，收到过 `stage` 事件则附上边车日志路径 |
| 启动超时 | 60s 没收到新事件即超时，每收到一条事件就续期，但总等待不超过 180s。超时结束边车并显示失败页 |
| 就绪后边车退出 | 转失败页「本地服务已退出」，点「重试」重新启动（新随机端口） |
| 壳被强杀 | 两条信号取先到：父进程句柄失效（Windows，内核对象，强杀也必然触发）、边车 stdin 管道读到 EOF；Unix 还会检测父进程号变化。触发后边车优雅关停并停库，不留孤儿 PostgreSQL |

**已知限制**：

- 失败页的「修改地址」在本地模式被拒绝（不写 `shell.json`）；模式切换界面属首启页切片。
- 不自动重启边车，只能手动点「重试」。

树莓派上的工具链注意（rustup shim 挂起 / `CARGO_TARGET_DIR` 外置 / `-j 2`）见 [`desktop/README.md`](../../desktop/README.md)「开发」。

### 卸载与回滚

远程模式卸载壳不会改服务器。Windows 便携包退出后可直接删除解压目录；本地模式的数据和日志保留在用户数据目录，不随应用文件删除。升级或回滚前先备份数据目录。

## 构建流水线

Windows 桌面包由 `desktop-shell-windows` 工作流构建；下面是服务器的手动构建与部署步骤。

### 容器构建过程

单一 `Dockerfile`（`deploy/docker/Dockerfile`）多阶段构建出**一个**前后端合一的镜像：

1. `front-build` 阶段（`node:22-alpine`）：corepack 装 pnpm → `pnpm install --frozen-lockfile` → 以 `NUXT_PUBLIC_API_BASE=/api`（可用 `--build-arg` 覆盖）运行 `pnpm generate`，产出静态 SPA 到 `.output/public`。
2. 运行阶段（`alpine:3.22`）：拷入**本地预先编译**的 Go 二进制（`ARG BINARY_PATH`，默认 `./backend-go/syntopica`）、`backend-go/configs/`，以及上阶段的静态产物到 `/app/frontend/`。以非 root 用户 `appuser`（UID 10001）运行，默认 `SERVER_PORT=5000`。

运行时后端通过 `internal/app/static.go` 直接托管 `/app/frontend/`（含 SPA 兜底），因此**浏览器与 API 天然同源**：前端不需要单独容器，也不产生跨域请求。

> 构建前需要先在本地编好二进制（运行阶段是 alpine，必须静态链接）：
> `cd backend-go && CGO_ENABLED=0 go build -o syntopica ./cmd/server`

### Docker Compose 快速部署

```bash
# 启动基础服务（PostgreSQL + 应用；在仓库根执行）
docker compose --project-directory . -f deploy/compose/docker-compose.yml up --build -d

# 可选：启动 Firecrawl 全文抓取服务
docker compose --project-directory . -f deploy/compose/docker-compose.firecrawl.yml up -d
```

启动两个核心服务：

- **postgres**: PostgreSQL（pgvector:pg18-trixie）端口 5432，带健康检查（`pg_isready`）。数据持久化在 `./data/` 目录。初始化脚本 `docker/postgres/init/01-enable-pgvector.sql` 在首次启动时执行 `CREATE EXTENSION IF NOT EXISTS vector`。
- **syntopica**: 应用容器（容器内 5000，宿主映射默认 `${PORT:-5100}`），内部连接 postgres 服务。**同一个端口同时提供 API、WebSocket、feed 图标与前端静态页面** —— 浏览器访问 `http://<host>:5100/` 即可，无需另起前端服务。

可选的 Firecrawl 服务（通过 `deploy/compose/docker-compose.firecrawl.yml`）：

- **firecrawl**: Firecrawl API + Worker，端口 3002，提供全文抓取能力。
- **firecrawl-redis**: Firecrawl 内部 Redis，用于任务队列。
- **firecrawl-playwright**: Playwright 浏览器实例，用于 JavaScript 渲染页面抓取。

两个 Compose 文件共享 `syntopica-net` 外部网络，Firecrawl 容器可通过 `http://firecrawl:3002` 被后端访问。

启动后：
- 应用（前端页面 + API + WebSocket + feed 图标）：`http://localhost:5100`（宿主映射默认 5100；`.env` 显式设置过 `PORT` 的用户不受影响）
- API 基址：`http://localhost:5100/api`

> 前端不需要单独起服务：同一个端口就是页面入口。浏览器与后端不同机时的两种做法见「前端服务的三种形态」。

## 环境设置

完整环境变量列表见 [配置指南](configuration.md)。

### Docker 部署最小配置

`.env.example` 文件包含基础变量：

```bash
PORT=5100              # 宿主映射的应用端口（容器内固定 5000）
POSTGRES_DB=syntopica
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_PORT=5432
```

所有值都有默认值 — 应用程序可以零配置启动。唯一会导致启动失败的场景是数据库 DSN 无效或不可达。

> 旧版 `.env` 里的 `FRONT_PORT` / `BACKEND_PORT` 已不再被任何 compose 文件读取（前端不再有独立容器、后端端口改用 `PORT`），留着无害但会误导。

### 生产环境注意事项

生产部署时需要检查以下设置：

| 变量 | 重要原因 |
|---|---|
| `SERVER_MODE` | Docker Compose 中设置为 `"release"` 以抑制 Gin 调试输出。Docker 外默认为 `"debug"`。 |
| `POSTGRES_PASSWORD` | 使用 PostgreSQL compose 时，应从默认的 `"postgres"` 修改。 |
| `CORS_ORIGINS` | 仅「浏览器与后端**不同 origin**」时需要（见「多机 / 远程访问」）；同源部署下不参与。 |
| `NUXT_PUBLIC_API_BASE` | 同上 —— 静态产物在**构建期**内联该值，跨 origin 部署时必须是浏览器可达的地址。 |

AI 相关设置（LLM 凭证、Firecrawl、Digest 导出）通过 Web UI 配置并存储在数据库中 — 不通过环境变量设置。详见 [配置指南](configuration.md#数据库存储的设置ai-功能)。

### 前端服务的三种形态

前端**不是**独立容器 —— `deploy/compose/docker-compose.yml` 只有 `postgres` 与 `syntopica` 两个服务，前端产物由后端同源托管。按场景三选一：

> 静态产物体积说明：前端含 Noto Serif SC 自托管字体分片（`@fontsource`，约 490 个 woff2 小分片，`_nuxt/` 下按 unicode-range 按需加载，单页实际只拉用到的分片，几 KB～百 KB 级）——首屏零外域请求（弱网/离线友好），代价是镜像/静态目录磁盘占用增加；维护约定见 [loading-experience.md](standard/frontend/loading-experience.md)。

| 形态 | 做法 | 适用 | 跨域配置 |
|---|---|---|---|
| **同源（单镜像，默认）** | `docker compose --project-directory . -f deploy/compose/docker-compose.yml up --build -d` → 访问 `http://<host>:5100/` | 常规自托管 | 不需要 |
| ~~同源（反代）~~ | **弃用（不再维护）**：历史制品见下节，不再是受支持路径 | — | — |
| **dev 直连** | `cd front && pnpm dev` → 访问 `http://<host>:3000` | 本地开发（有 HMR） | 浏览器与后端同机时不需要 |

#### 本地裸跑静态托管（树莓派日常形态，2026-09-17 用户决策）

树莓派上 Nuxt dev 既重又脆弱（客户端连接中断即触发 `ECONNRESET` 整机重启循环，每次重建 nitro 吃满 CPU），redesign-reading-pane 验收期落地了「构建一次 → 后端静态托管」的日常访问形态——上表「同源（单镜像）」的本地裸跑版：

```bash
# 构建静态产物（内含完整 build；apiBase=/api 走同源相对路径）
cd front && NUXT_PUBLIC_API_BASE=/api pnpm generate

# 铺到后端静态目录 + 重启后端（同端口 :5100 出 API + 页面）
rm -rf backend-go/frontend && cp -r front/.output/public backend-go/frontend
bash scripts/dev/start-dev.sh back --restart   # 或手动重启 go run
```

> **一键脚本**：以上三步封装为 `bash scripts/dev/deploy-frontend.sh`（`--no-restart` 只铺盘不重启）；前端改动收尾顺手跑（AGENTS.md §Build & Verify 已固化），勿让用户打开页面还是旧版。
> **构建限载已内置（2026-11-24 事故后固化，用户要求作为标准）**：`pnpm generate` 与本机其它 pi 会话叠加时会持续吃满 4 核并抬高 load，2026-11-24 10:08 实测把整机压到 reboot（构建被杀、产物未上线）。脚本现在把构建包进 `run_guarded`：`nice -n 19`（最低优先级）+ `NODE_OPTIONS=--max-old-space-size=3584` + 看门狗（每 20s 采样，仅 `MemAvailable<350MB` 或 `load1>30` 中止，且只杀构建进程组，不影响后续铺盘/重启）。阈值取宽是因为 load average 滞后：构建结束那一瞬仍会冲高，误杀收尾步骤比放过短时高负载代价更大（首次固化时阈值定在 load1>10，就在构建已完成的收尾阶段误杀了重启步骤）。
>
> **手工构建同样要限载**：不要在其它 pi 会话跑重活时直接 `pnpm generate`；确需手工跑时用 `nice -n 19 env NODE_OPTIONS=--max-old-space-size=3584 pnpm generate`，并用 `uptime` 与 `awk '/MemAvailable/{print $2/1024}' /proc/meminfo` 盯着，`MemAvailable` 跌破 400MB 立即 `Ctrl-C`。

- 访问 `http://<pi-ip>:5100/`（API、WebSocket、feed 图标、静态页面同端口，与 Docker 部署形态一致）；代价是无 HMR，改前端代码须重新 generate + 拷贝。
- `backend-go/frontend/` 是构建产物（不入 git 语义的部署产物），**别手改**；后端启动时该目录不存在则自动纯 API 模式（`internal/app/static.go`）。
- dev server 仅留作需要 HMR 调样式时临时用，用完即停（同源 nginx 入口已弃用，不存在 502 干扰）；直连 :5100 即可。

#### 发现 v2 部署注意（improve-discovery-recommendations，2026-09-19）

- **部署后可见变化**：发现页换 v2 链路（问答/刷新 run 化异步执行，前端轮询产出）；推荐数量可能减少甚至为空（精排真正筛选，零选择合法）；推荐卡片可能自动过期退出默认列表（**≠ 拒绝**）；新增「候选源库」页签（入库 ≠ 订阅）与推荐历史/恢复入口。
- **人工操作**：无需手动数据迁移（迁移自动执行，7 新表 + 旧 seed 转 inactive 历史、旧 pending 转 legacy）；若需停后台噪声（可用性检查/向量回补/run 维护三 job），设 `ai_settings.discovery_v2 = {"enabled": false}`——只停后台任务，推荐主链不受影响。
- **旧数据降级**：旧 `preference_vectors.source=seed` 行仅作迁移历史不参与召回；已发布旧推荐不自动删除；已订阅源与文章不受任何影响；候选向量回补 20 条/批每小时自然补齐（3099 候选首日仅部分有向量，发现召回与推荐质量随回补进度提升，非故障）。
- **回滚**：真回滚到 v1 推荐引擎需另做 candidate_preferences → 旧路由资格投影（design 迁移计划 6），v2 开关不包含该投影；仅迁移回滚时配合 SPEC_GATE_BYPASS 类逃生口走数据库回滚脚本。

### 同源反代部署（Caddy / nginx）—— ⛔ 弃用（不再维护）

> **弃用标注（harden-go-same-origin-serving，2026-09-24 用户决策）**：受支持的同源形态收敛为 **Go 单进程同域**（`:5100` 托管前端静态产物 + API + WS + 图标，前端静态副本唯一来源 `backend-go/frontend/`）。本节 Caddy/nginx 反代制品与 `/srv/www` 静态根**不再维护、不再是受支持路径**，以下内容仅作历史参考保留；新部署一律走「本地裸跑静态托管」或单镜像 compose。

后端已在既有方式下运行（裸二进制 / `go run` / 单独容器）时，用一个反代入口把前端与后端拼成同一个 origin —— 两个环境变量都不用配。制品在 [`deploy/same-origin/`](../../deploy/same-origin/README.md)，两种入口 × 两种模式：

| 入口 | 模式 | 前端跑什么 | 要不要构建 | 起入口的命令 |
|---|---|---|---|---|
| Caddy（Docker） | dev 反代 | Pi 上 `pnpm dev`（`:3000`） | 不用 | `NUXT_PUBLIC_API_BASE=/api pnpm dev` + `CADDYFILE=./Caddyfile.dev docker compose -f deploy/same-origin/docker-compose.yml up -d` |
| Caddy（Docker） | 静态产物 | `pnpm generate` 出的 `.output/public` | 要 | `docker compose -f deploy/same-origin/docker-compose.yml up -d` |
| nginx（系统包） | dev 反代 | 同上 | 不用 | `NUXT_PUBLIC_API_BASE=/api pnpm dev --host` + `sudo bash deploy/same-origin/install-nginx.sh dev` |
| nginx（系统包） | 静态产物 | 同上（铺到 `/srv/www`） | 要 | `sudo bash deploy/same-origin/install-nginx.sh static` |

两种入口都把 `/api`、`/ws`、`/icons`、`/health` 反代到 `127.0.0.1:5100`，其余路径要么由静态产物提供（`index.html` 兜 SPA 路由）、要么反代给 dev server（含 Vite HMR 的 WebSocket）——浏览器始终只面对一个 origin。

> 选哪个入口：宿主能拉 `caddy:2-alpine` 就用 Caddy（一条 compose 命令）；拉不到 Docker Hub（实测树莓派上 `registry-1.docker.io` i/o timeout）就用系统 nginx —— `apt install nginx` 后跑一次 `install-nginx.sh`（幂等，`nginx -t` 失败自动回滚）。

> 静态模式下 `NUXT_PUBLIC_API_BASE=/api` **必须在构建期**给（静态 SPA 的 `runtimeConfig.public` 构建期内联，部署后再设环境变量无效）；dev 模式则是**启动时**读，带变量重启 dev server 即可。

完整步骤与排障表见 [`deploy/same-origin/README.md`](../../deploy/same-origin/README.md)。

> 为何不用 Nitro `devProxy` / Vite `server.proxy` 做同源：两条路径都已实测否决（`proxyRequest` 不处理 WebSocket upgrade；Nuxt middlewareMode 下 Vite 不接 upgrade 事件），见 `openspec/changes/archive/2026-09-16-fix-wsl-dev-networking/design.md` D2 与该 change 的 evidence。

### 多机 / 远程访问（浏览器与后端不同机）

**症状**：页面能打开但列表全空，Console 报 `ERR_CONNECTION_REFUSED`（请求打到 `localhost:5100`）；或把地址改成后端 IP 后变成 CORS 被拦。

**根因**：`localhost` 是**浏览器所在那台机器**的环回地址，不是后端主机。前端 `apiBase` 默认 `http://localhost:5100/api`（`front/nuxt.config.ts`）、后端 CORS 白名单默认只认 `http://localhost:3000`（`backend-go/internal/platform/config/config.go`） —— 两个默认值都只在「浏览器与后端同机」时成立。

**用环境变量补救**（不改代码；两处都要配，少一个就换一种报错）：

| 位置 | 变量 | 值 |
|---|---|---|
| 后端 | `CORS_ORIGINS` | 逐个列出浏览器地址栏里的 origin，如 `http://10.11.12.55:3000,http://localhost:3000` |
| 前端 | `NUXT_PUBLIC_API_BASE` | 浏览器可达的绝对地址，如 `http://10.11.12.55:5100/api` |

- `CORS_ORIGINS` 是**精确匹配**（`middleware/cors.go` 逐条比对，无通配回退），地址栏换个端口或主机名就要跟着加。
- `NUXT_PUBLIC_API_BASE` 在 **dev 模式启动时**读取，改完要重启 dev server；**静态产物则必须在构建期给**（见上节）。
- 一个变量修好三样东西：API、WebSocket（`ws://<host>:5100/ws`）、feed 图标（`http://<host>:5100/icons/...`） —— 它们共用同一个 origin 解析（`front/app/utils/api.ts`）。
- 验算：`curl -D - -o /dev/null -H "Origin: http://<前端地址>" http://<后端地址>:5100/api/categories | grep -i access-control` → 应出现 `Access-Control-Allow-Origin`。

**推荐做法**：把主机地址写死进环境变量很脆（换网段、加设备、手机访问都要重配）。浏览器与后端不同机的常驻部署优先用**同源**（单镜像或反代），两个变量都不用配。

### 树莓派存储约束（SD 卡是唯一持久盘）

本机部署在树莓派 5 上，**唯一持久盘是一张 SD 卡**（`/dev/mmcblk0p2`，ext4，`rw,noatime`）。数据库、日志、前端静态产物全在上面。这带来两个必须知道的约束：

1. **卡的空载能力尚可，并发下每 IO 延迟会失控。** 实测空载时连续写 607MB 用时 116 秒（**5.2MB/s**，约标称 8MB/s 的 2/3）；但 2026-12-10 事故窗口里每次 IO 从 12ms 恶化到 **130~143ms**（退化 10 倍），磁盘繁忙度只有 28.9%、IOPS 只有 6~8。所以**不要用「卡没写满」推断「没事」**。
2. **参数改动必须 recreate 容器。** `docker-compose.pg.yml` 里 `command:` 段的参数是**启动期参数**：`ALTER SYSTEM` + reload 不生效，**普通 `docker restart` 也不生效**（用的仍是创建时那套参数）。改完必须 `docker compose -f docker-compose.pg.yml up -d postgres`（会 recreate，约 10 秒连接抖动）；数据在 `./data` bind mount，recreate 不丢数据，但**旧容器的 json-file 日志会一并消失**——需要保留取证日志就先拷出来。

**红线量、排查顺序、明确不该做的事**（例如为什么不能调小 `max_wal_size`、为什么 `write=` 不是卡顿证据、为什么 `autovacuum_count=0` 不能当证据）→ [standard/backend/storage-io.md](./standard/backend/storage-io.md)。

**日常巡检**：`bash scripts/harness/sd-card-io-guard.sh`（默认 dry-run）检查 IO 延迟、磁盘水位、WAL 体积、表膨胀、testcontainers 泄漏、journald 生效状态；`--snapshot` 写现场快照到 `~/.syntopica/logs/`。

#### journald 必须落到磁盘（否则重启后查不到上一轮）

树莓派官方包 `raspberrypi-sys-mods` 在 `/usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf` 里写了 `Storage=volatile`，它**排在你改的 `/etc/systemd/journald.conf` 之后**，会把它覆盖掉——这就是「明明配了 persistent、重启后日志还是没了」的原因。正确做法是加一个**文件名排序更靠后**的 drop-in（systemd 按文件名合并，后者覆盖前者）：

```bash
sudo mkdir -p /etc/systemd/journald.conf.d        # 本机原本没有这个目录
sudo tee /etc/systemd/journald.conf.d/99-persistent-storage.conf >/dev/null <<'EOF'
[Journal]
Storage=persistent
EOF
sudo systemctl restart systemd-journald && sudo journalctl --flush
```

- **不要改 `/usr/lib/` 里那个文件**：`raspberrypi-sys-mods` 一升级就覆盖回去，而且没人会想到是这个原因。
- 判据取**合并后的末值**且只认 `[Journal]` 段：`systemd-analyze cat-config systemd/journald.conf | awk '/^\[Journal\]/{f=1;next} /^\[/{f=0} f&&/^Storage=/{v=$0} END{print v}'`。
- 落盘后会占 SD 卡空间，上限由主配置 `SystemMaxUse=1G` 控制（实测 283MB）。这是**有意用少量 SD 写入换重启后的证据**。
- 跨重启判据不是「`--list-boots` 有两行」（那只证明有历史），而是**上一轮的 boot ID 仍在列表里**——巡检脚本会保存基线并在下一轮核对。

### PostgreSQL autovacuum 调优（docker-compose.pg.yml）

`docker-compose.pg.yml` 为 postgres 服务追加了 autovacuum 调优参数（optimize-pg-storage，2026-08-28）：

```yaml
command:
  - postgres
  - -c
  - autovacuum_vacuum_scale_factor=0.05        # 默认 0.2，大表触发严重滞后
  - -c
  - autovacuum_vacuum_insert_scale_factor=0.05 # 纯 INSERT 表（otel_spans）的触发器
  - -c
  - autovacuum_vacuum_insert_threshold=500
  - -c
  - autovacuum_vacuum_cost_limit=2000          # 默认 200 追不上写入速度
  - -c
  - wal_compression=on                         # 高写入库 WAL 全页镜像压缩
  - -c
  - idle_in_transaction_session_timeout=60s    # 事务内慢调用硬护栏（fix-aux-label-idle-tx-cache）
  - -c
  - shared_buffers=1GB                         # 容纳 HNSW 索引（2026-11-25，见下）
  - -c
  - track_io_timing=on                         # 读写耗时可见（guard-sd-card-io-pressure）
  - -c
  - log_autovacuum_min_duration=10s            # 跑超 10 秒的 autovacuum 留痕（同上）
  - -c
  - shared_preload_libraries=pg_prewarm,pg_stat_statements
  - -c
  - pg_prewarm.autoprewarm=on
  - -c
  - pg_prewarm.autoprewarm_interval=300s
```

> 上表是**摘录**（展示与 autovacuum/取证相关的项），完整列表以 `docker-compose.pg.yml` 的 `command:` 段为准。

**为什么**：默认参数下高写入量表（otel_spans 日增 ~82 万行、embedding 缓存反复重写）的死元组回收严重滞后，实测 TOAST 膨胀 13 倍、库体积膨胀到 12GB；收紧触发阈值 + 提高 cost limit 后 vacuum 跟得上写入。

后三项是 2026-12-10 事故后的取证能力（guard-sd-card-io-pressure）：那次 1.8GB WAL 洪峰至今无法定案——`pg_stat_*` 在重启时清零，应用侧可查的活动量又与改页量不匹配，autovacuum 在旧阈值（10 分钟）下也可能隐形，所以把「IO 耗时、autovacuum 活动、语句级统计」三处数据源补齐。存储与 IO 的红线量、排查顺序见 [standard/backend/storage-io.md](./standard/backend/storage-io.md)。

#### 启用 `pg_stat_statements` 需要额外两步（新库必做）

`shared_preload_libraries` 只负责**加载**，查询视图还要求扩展已创建；全新数据目录（`./data` 为空）不会自动建它（`docker/postgres/init/` 只初始化了 `vector`）。

```bash
# 1) 让参数生效：必须是 recreate，不是 restart
#    普通 docker restart 用的是「创建时那套参数」，新改的 command 不会生效
docker compose -f docker-compose.pg.yml up -d postgres

# 2) 建扩展（幂等；已有库也应跑一次确认）
docker exec syntopica-postgres psql -U postgres -d syntopica -c 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements'

# 3) 只读复核三项
docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select name||'='||setting from pg_settings where name in ('track_io_timing','log_autovacuum_min_duration','shared_preload_libraries') order by name"
docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select count(*) from pg_stat_statements"
```

> 反馈：`pg_stat_*` 类累计统计**每次重启清零**（`stats_reset`），所以重启前的计数不能事后回看。靠它定案就得在事故当下（或重启前）先取一次。

#### shared_buffers 1GB（fix-aux-label-dedup-ann，2026-11-25 首调 512MB，后据实控升至 1GB）

**默认 128MB 装不下向量索引**：`semantic_labels` 的 `idx_semantic_labels_merge_halfvec_hnsw` 建成后 212MB，`idx_topic_tag_embeddings_identity_halfvec_hnsw` 更大。索引装不进 shared_buffers 时每次 HNSW 图遍历都回落到磁盘——本机数据在 SD 卡（`/dev/mmcblk0p2`），实测 L2 召回冷读 **278ms**，而全命中 shared_buffers 时只有 **5ms**。

512MB 当时可容纳 212MB 索引 + 热页；后续两个 halfvec HNSW 索引合计约 412MB（218MB + 194MB），512MB 装不下（预热完被挤掩、`pg_prewarm` 重跑仍返回全部 27k 页），因此实控已升至 **1GB**（树莓派 8GB 内存，留足余量）。配合 `pg_prewarm` 预热索引，冷读基本消失：

```sql
CREATE EXTENSION IF NOT EXISTS pg_prewarm;
SELECT pg_prewarm('idx_semantic_labels_merge_halfvec_hnsw');      -- 27160 页
SELECT pg_prewarm('idx_topic_tag_embeddings_identity_halfvec_hnsw'); -- 24236 页
```

**实测效果**（同向量重复 → 不同向量冷路径）：L2 召回 278ms → 18–58ms，热态稳定 5–9ms。容器重启后 shared_buffers 为空，`pg_prewarm` 调用需重跑（或启用 `pg_prewarm.autoprewarm=on` 自动恢复）。

**生效方式**：参数变更需 recreate 容器（`docker compose -f docker-compose.pg.yml up -d`，数据在 `./data` bind mount 不丢）。验证：`docker exec syntopica-postgres psql -U postgres -d syntopica -c "SHOW autovacuum_vacuum_scale_factor;"` → `0.05`。

### 破坏性迁移开关

部分历史版本迁移会 `TRUNCATE` 业务表以清理与旧 schema 不兼容的数据（如 `20260706_0001`、`20260712_0001`、`20260718_0001`）。这些迁移由 `MIGRATIONS_ALLOW_DESTRUCTIVE` 环境变量控制：

| 环境 | 是否设置 `MIGRATIONS_ALLOW_DESTRUCTIVE=1` | 行为 |
|---|---|---|
| **生产** | ❌ **绝不设置** | 破坏性迁移自动跳过（仅打 WARN 日志），业务数据保留，迁移版本仍标记为已应用。这是安全默认。 |
| **dev / 本地开发** | ✅ 建议设置 | 历史清理迁移正常执行，dev 库等价于「全量生产迁移 + 历史数据清理」。 |

> **为什么默认拒绝**：破坏性迁移一旦执行不可逆（TRUNCATE 清空全表）。生产环境若误设此变量，启动时即清空 `topic_lifeline_context`/`topic_enrichment_result` 等表数据。dev/测试库常重建，清理历史数据无成本，故建议 dev 设、生产不设。

> **测试环境**：testcontainer 集成测试路径（`testutil.runTestMigrations`）自动 `t.Setenv("MIGRATIONS_ALLOW_DESTRUCTIVE","1")`，无需手动设置，维持「测试库跑全量生产迁移」不变量。

> **副作用：被跳过的 DROP 类迁移不会补跑（`user_preferences` 案例）**。跳过即记 `applied` 的语义是为避免每次启动重复告警（spec `db-migration-safety` 明文要求），代价是**表结构类**破坏性迁移（如 `20260725_0001` DROP `user_preferences`）在从未开启开关的环境里永久不执行——事后即使开启也不会重跑（版本已记）。因此业务代码 MUST NOT 依赖这类废弃表消失：`user_preferences` 已废弃（Go 零引用）但可能残留，其 `NO ACTION` 外键会阻挡删除事务（delete 会报 `fk_user_preferences_feed` / `fk_user_preferences_category`），删除路径已按「表存在则清理、不存在则跳过」容错（见 [database/tables/_conventions.md](database/tables/_conventions.md) 与 [flow/reading.md](flow/reading.md) 约束 6）。若要真正清掉残留表，需在独立 change 里评估，不能只靠打开开关。

完整环境变量说明见 [配置指南](configuration.md#环境变量)。

### 序列漂移与启动自愈（sequence drift）

**症状**：新增订阅源 / 分类 / 文章报 `duplicate key value violates unique constraint "<table>_pkey"`，DETAIL 为 `Key (id)=(N) already exists`。

**成因**：①清库脚本（`demo/entrypoint.sh` 的 `TRUNCATE TABLE ... RESTART IDENTITY CASCADE`）会把 `<table>_id_seq` 重置为 1；②随后用**带表过滤**的方式恢复数据时，序列状态不会被带回来：

```bash
# ⚠️ 这种恢复会漏掉序列状态（-t 只匹配表对象，TOC 里的 SEQUENCE SET 条目被过滤）
docker exec syntopica-postgres pg_restore --data-only --disable-triggers -t articles -t feeds ...
```

数据回来了（`COPY` 携带原 id，不推进序列），序列仍停在重置后的值 → 下一个 `nextval` 分配一个**已被占用**的 id，插入即主键冲突。补充：`setval` **不受事务回滚保护**，所以不能靠 `BEGIN; …; ROLLBACK;` 预演序列修复（序列操作执行即生效，无 dry-run）。

**处理：启动时自动自愈，无需人工干预**。后端 `StartRuntime`（`backend-go/internal/app/runtime.go`）在启动期扫描「同时存在 `id` 列与 `<table>_id_seq` 序列」的表，凡「下一次 `nextval` 分配值 ≤ 表内 `max(id)`」即执行 `setval(seq, max(id)+1, false)`，并对每张被修复的表打 `WARN` 日志（表名 / 序列名 / 漂移前后值 / 根因提示）。无漂移时不产生写入，可重复执行不倒退；单表失败只记日志、不阻塞启动。（自愈接在 `StartRuntime`，而 `DEMO_READ_ONLY=1` 时该函数整体不被调用，故只读演示实例天然不受影响。）

**手工核对（只读）**：

```bash
# seq_last 明显小于 tbl_max 即为漂移；正常状态 seq_last >= tbl_max
psql -h localhost -U postgres -d syntopica -c "
SELECT 'feeds' AS tbl, (SELECT last_value FROM feeds_id_seq) AS seq_last,
       (SELECT COALESCE(MAX(id),0) FROM feeds) AS tbl_max;"
```

**兜底修复（仅动序列、不碰数据；执行即生效）**：

```bash
psql -h localhost -U postgres -d syntopica -c "
SELECT setval(pg_get_serial_sequence('feeds','id'), COALESCE((SELECT MAX(id) FROM feeds),0)+1, false);"
```

**恢复流程建议**：优先**整库恢复**（不带 `-t`），此时归档里的 SEQUENCE SET 条目会一并恢复；若必须按表恢复，恢复后的首次启动会由自愈对齐（也可跑上面的兜底 SQL 提前修）。

> 实证（2026-09-22 → 2026-09-28）：事故后按表恢复导致 5 张表序列落后（`feeds` 1/34、`categories` 1/5、`articles` 4501/133738、`article_topic_tags` 15681/225551、`user_preferences` 1/15920），新增订阅源 100% 失败直到对齐（fix-feed-delete-and-sequence-drift）。

### 代理设置（中国 / 受限网络）

两个 Dockerfile 接受构建参数代理用于依赖下载：

```bash
# 在 .env 或 shell 环境中
GOPROXY=https://goproxy.cn,direct
GOSUMDB=sum.golang.google.cn
NPM_CONFIG_REGISTRY=https://registry.npmmirror.com
HTTP_PROXY=http://proxy:port
HTTPS_PROXY=http://proxy:port
```

这些通过两个 Docker Compose 文件的 `build.args` 部分传递。

## 本地 AI 推理（llama.cpp）

> 本节为 README「AI 模型配置」外链的完整参考（refresh-readme-2026-10 D4：完整命令行与显存表迁到部署指南，README 只留方案对比）。

### 命令行示例

从 [llama.cpp Releases](https://github.com/ggml-org/llama.cpp/releases) 下载对应平台的预编译版本，并准备 GGUF 模型。

文本服务：

```bash
./llama-server \
  -m model/Qwen3.5-9B-UD-Q6_K_XL.gguf \
  -c 49152 -ngl 999 \
  --cache-type-k q8_0 --cache-type-v q8_0 \
  --flash-attn on --port 8080 --host 0.0.0.0 \
  --jinja --reasoning-format deepseek \
  --chat-template-kwargs '{"enable_thinking":false}' \
  -np 2
```

Embedding 服务：

```bash
./llama-server \
  -m model/Qwen3-Embedding-4B-Q6_K.gguf \
  -c 8192 --embeddings --pooling mean \
  --host 0.0.0.0 --port 8081
```

如果 Syntopica 运行在 Docker 内，而模型服务运行在宿主机，请使用 `host.docker.internal`，例如：

```text
http://host.docker.internal:8080/v1
http://host.docker.internal:8081/v1
```

两个服务都在 Syntopica Web UI 中以 OpenAI Compatible API 形式接入（文本/Embedding 分开配置，见配置指南的 AI 能力路由）。

### 显存参考

实际占用还会受到 KV Cache、上下文长度、量化方式和并发数影响。

| GPU 显存 | 文本模型参考 | Embedding 模型参考 |
|---|---|---|
| 无 GPU / 4 GB | Qwen3 4B 量化 | Qwen3 Embedding 0.6B |
| 6-8 GB | Qwen3 8B 量化 | Qwen3 Embedding 0.6B / 4B |
| 12 GB | Qwen3.5 9B 量化 | Qwen3 Embedding 4B |
| 16 GB | Qwen3 14B 量化 | Qwen3 Embedding 4B |
| 24 GB+ | Qwen3 32B 量化 | Qwen3 Embedding 4B |

## 数据持久化

### PostgreSQL

PostgreSQL 数据通过 `./data/` 目录挂载持久化（`deploy/compose/docker-compose.yml` 将 `./data/` 映射到 `/var/lib/postgresql`）。

**定时备份（每日自动，add-pg-key-tables-backup）**：

- 脚本：`scripts/db/backup-key-tables.sh`（也可手动跑）；输出 `backups/pg-key-<timestamp>.dump`（`pg_dump -Fc` 自定义格式，单份约 1GB）+ 同时间戳的行数基线 `backups/pg-key-<timestamp>.dump.counts.tsv`（每行「表名\t行数」，覆盖档内全部表，供恢复侧逐表比对）
- 范围：**排除法**——排除日志/追踪/缓存/队列等可再生表（`ai_call_logs`、`ai_embedding_cache`、`firecrawl_jobs`、`tag_jobs`、`embedding_queues`、`notifications`、`discovery_runs`、`discovery_run_items`、`cross_board_relation_runs`、`topic_watch_hits`、`scheduler_tasks`），其余表全部自动纳入（含不可再生的 `reading_behaviors`，旧档无法恢复这部分）；**新加日志/缓存类表须手动补进脚本内 `EXCLUDED` 清单**。已知边界：排除表的 serial 序列（如 `ai_call_logs_id_seq`）会作为空壳进档（pg_dump 18 无序列级排除），恢复无害——PG 对同名序列直接复用，AutoMigrate 建表不受影响（已实测）
- ⚠️ **`schema_migrations`（迁移历史）必须随档走**（不在排除清单里）：它不是可再生数据，而是**恢复保真的必要输入**——档内缺它，恢复后的库会在**有数据的库上**从零重放整条版本迁移链（DDL 落在存量数据上 ⇒ 维度/约束冲突风险）。历史表述「恢复时 AutoMigrate 自动重跑」不成立：AutoMigrate 只建表/加列，重放版本迁移的是 Phase 2 `runDatabaseMigrations`
- 定时：crontab 每日 04:00（Asia/Shanghai），日志追加 `logs/db-backup.log`；同一时刻至多一个备份进程（flock）。入口先建日志目录；失败或每小时检查无 30 小时内的非空备份与行数文件对时，查 `journalctl -t syntopica-backup`。本机告警不外发，cron 停服或仓库不可达需独立监测。
- 保留：仅成功备份后轮转，按档名时间戳保留最近 7 份（行数基线随对应档一并删除，不留孤儿）；失败不删旧档、不留残档

重装/检查 crontab 条目（幂等）：

```bash
crontab -l | grep backup-key-tables || \
  # crontab -e 替换旧行，路径按实际仓库调整，勿重复追加
  0 4 * * * cd /home/zanebono/software/Syntopica && bash scripts/db/backup-watch.sh run
  15 * * * * cd /home/zanebono/software/Syntopica && bash scripts/db/backup-watch.sh check
```

**手工备份（即时全量 SQL 文本，供快速肉眼检视）**：

```bash
docker exec syntopica-postgres pg_dump -U postgres syntopica > backup.sql
```

**恢复（`-Fc` 定时备份档）**：

⛔ **恢复是灾备通道里最容易造成不可逆后果的操作**——下面这条命令直接把档写回**生产库** `syntopica`，绕过了落库闸门、扩展预装、count 校验与迁移对账。**日常恢复一律用下面的脚本**：

```bash
# ✅ 推荐：恢复到一次性独立库（默认新建），带 count 校验 + 迁移对账 + 人读报告
bash scripts/db/restore-key-tables.sh \
  --dump backups/pg-key-<timestamp>.dump \
  --report /tmp/restore-report.md
```

```bash
# ⚠️ 高危：直接覆盖生产库（无闸门/无校验）——仅在真正的灾难现场、且已确认档可用时使用
docker exec -i syntopica-postgres pg_restore -U postgres -d syntopica --clean --if-exists < backups/pg-key-<timestamp>.dump
```

恢复后 `schema_migrations` **随档恢复**（L1 起 `schema_migrations` 在备份档内），**无需也不应**手工补；档内确有该表时后端启动不会重放已应用的版本迁移。

完整恢复流程（前置条件 → 分步命令 → 每步期望结果 → 验证清单 → 失败时的回滚/换档路径）、已知失败模式与对策、实测耗时量级见 **[`database/RESTORE.md`](database/RESTORE.md)**；演练留痕见 [`database/RESTORE_DRILL.md`](database/RESTORE_DRILL.md)。

### feed 图标目录（运行时资产，`data/icons/`）

`backend-go/data/icons/`（图标文件在 `feeds/` 子目录，`storage.icon_dir` 相对进程 cwd 解析，默认即 `backend-go/data/icons/`）是**运行时资产，两个备份渠道都不携带它**：

- `.gitignore` 的 `data/` 规则把它排除在 git 之外（不会进仓库、不会进镜像）；
- DB dump 只含 `feeds.icon = /icons/feeds/<id>.<ext>` 这个**路径字符串**，不含文件本身。

因此换机、恢复 dump、清理 `data/` 目录之后，会出现「DB 说图标已本地化、磁盘一个文件都没有」→ `/icons/feeds/*` 全线 404（2026-09 生产实测 203 请求全 404）。处置方式（三选一，推荐第 1 或第 2）：

1. **同步文件（立即恢复，无外网抓取）**：`rsync -a <旧机>/backend-go/data/icons/ <新机>/backend-go/data/icons/`
2. **等自愈（无需操作）**：`heal-missing-feed-icons`（2026-09-16）起 auto + `/icons/` 路径会先校验磁盘文件，缺失即重跑抓取管线重新落盘；等 feed 下一次刷新即可（刷新周期即 `refresh_interval`，默认 60 分钟）
3. **手动触发单个 feed 重抓**：

   ```bash
   curl -X POST http://<host>:5100/api/feeds/<id>/refresh
   curl -s -o /dev/null -w '%{http_code}\n' http://<host>:5100/icons/feeds/<id>.<ext>   # 期望 200
   ```

确实抓不到 favicon 的源会收敛为 `mdi:rss` + `icon_source=fallback`（前端显示 RSS 占位图标）；文件缺失且重抓失败时**不会**继续指向悬空路径。迁移检查清单里请把 `data/icons/` 与数据库备份并列——它是「和 DB 有隐式引用关系、但不在 DB 里」的那一类资产（定时备份有意不携带它，缺失时自愈机制重抓）。

## 公开只读 Demo

公开演示环境使用独立的 demo compose 文件和脱敏 seed 数据启动，不复用生产数据卷：

```bash
docker compose -f demo/docker-compose.demo.yml up -d --build
```

该模式会构建前后端自包含镜像，导入 `demo/seed/seed.sql`，并通过 `DEMO_READ_ONLY=1` 禁止写入、后台任务和 WebSocket。详细启动、刷新 seed 与安全注意事项见 [demo/README.md](../../demo/README.md)。

## 升级注意事项（board-level-deep-analysis，2026-08-31）

本批变更（版块简报/问题调查重做）升级后注意：

- **自动迁移，重启后端即生效**：`20260828_0001`（result_kind/parent/question_key + 复合 FK/触发器）、`20260828_0002`（旧参考角色字节复制为 disabled legacy 方法卡）、`20260831_0001`（未编辑过的 seed 画像翻 disabled）均在启动时自动执行，仅向上无 Down；无需手动跑脚本。
- **无需清理/重新生成旧结果**：存量版块分析自动回填 `legacy_board_analysis`，前端只读渲染并标「旧版分析」，QA/详情/列表照常；调查的父约束只在新增行上生效。旧 `topic_analysis` 行不受影响。既有 `board_investigation` 快照同样不回写；若历史调查出现“零证据但 supported/refuted/weakened”，升级后从父简报手动重跑即可生成受新一致性门保护的新快照，旧行继续作为历史记录保留。
- **拒绝即报警**：若存在 scope/owner 混用的脏行或非法调查父行，迁移会拒绝执行（启动报错）——这是防数据损坏被掩盖，修数据后再重启。
- **旧参考角色**：用户编辑过的 `reference_roles` 行不会被强制禁用（原样保留），但**任何行都不再注入 prompt**；写 API 一律 410，改用设置页「分析方法」（旧内容已按原文字节复制为停用的 legacy 方法卡，人工整理后启用）。
- **慢供应商需调 provider 超时**：`data_enrichment_analysis` 若指向慢速模型（实测调查链单次 LLM 可达 6 分半），把对应 `ai_providers.timeout_seconds` 调到 600（默认 120 会拦腰截断）；设置页 AI 供应商面板改，即时生效无需重启。总 job 上限仍 30 分钟。详见 [configuration.md](configuration.md) §数据增强。

## 回滚步骤

没有 CI/CD 流水线，回滚为手动操作。**裸跑装法（`scripts/dev/start-dev.sh`）先优雅停机**，Docker 装法直接跳到第 1 步：

```bash
curl -s -X POST http://127.0.0.1:5100/admin/shutdown \
  -H 'Content-Type: application/json' -d '{"reason":"rollback"}'
```

等价于一次 SIGTERM（详见上文「优雅停机与启动期健康检查」）。别直接 `kill -9`：在途请求与队列收尾会被跳过——租约能靠过期回收续跑，但没必要丢。

1. 停止正在运行的容器：
   ```bash
   docker compose --project-directory . -f deploy/compose/docker-compose.yml down
   ```
2. 检出一个之前已知正常的 commit：
   ```bash
   git checkout <previous-commit-hash>
   ```
3. 重新构建并启动：
   ```bash
   docker compose --project-directory . -f deploy/compose/docker-compose.yml up --build -d
   ```

如果使用 tag，也可以 `git checkout <tag>` 替代 commit hash。

**数据库回滚**：PostgreSQL 使用 GORM AutoMigrate，只支持向上迁移。升级前务必备份数据库。如果新版本包含破坏性的 schema 变更，恢复备份的 SQL 文件。

## 监控

后端内置了 OpenTelemetry 分布式追踪，使用自定义的 GORM Span Exporter。追踪数据写入 PostgreSQL 的 `otel_spans` 表。

> **命名说明**：代码中该导出器名为 `SQLiteSpanExporter`，这是从早期 SQLite 版本遗留下来的历史命名，实际功能是将 span 数据写入 PostgreSQL，与 SQLite 无关。保留此命名仅避免不必要的破坏性重命名。

主要追踪配置：
- **库**：`go.opentelemetry.io/otel`，全局应用 `otelgin` HTTP 中间件到所有路由
- **导出器**：自定义 `SQLiteSpanExporter`，通过 GORM 将 span 写入 `otel_spans` 表
- **HTTP 中间件**：`otelgin.Middleware(tracing.ServiceName)` 为所有 HTTP handler 捕获请求级 span
- **追踪的调度器操作**：auto_refresh、firecrawl、content_completion、auto_summary、preference_update、digest
- **追踪的领域操作**：AI summary 队列批处理、AI router chat
- **数据保留**：7 天（通过 `tracing.DefaultConfig()` 配置）
- **缓冲区**：100 个 span，每 5 秒刷新
- **查询 API**：后端通过 `internal/platform/tracing/handler.go` 暴露追踪查询端点 — 最近追踪、按 trace ID 查询、时间线视图、统计、按操作/状态/时长搜索、OTLP JSON 导出

没有配置外部监控服务（Sentry、Datadog、New Relic）。内置追踪为 feed 刷新周期、AI 操作和 HTTP 请求延迟提供基础可观测性。

可通过应用内置的追踪 UI 或直接查询 `otel_spans` 表查看追踪数据。
