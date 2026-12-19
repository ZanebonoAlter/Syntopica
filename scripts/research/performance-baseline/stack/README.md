# I0 网页阅读性能基线 · 隔离测量栈

本目录交付 `establish-performance-baseline` 的独立测量栈（tasks 1.1、1.2），用于在**完全不触碰日常实例**的前提下，对树莓派 5 上的 Syntopica 网页阅读与后台刷新负载做可复现的 A（空闲）/ B（固定负载）测量。

## 1. 端口、容器与路径隔离表

| 项 | 日常实例（严禁触碰） | I0 测量栈（本目录） | 说明 |
| --- | --- | --- | --- |
| 应用 HTTP / 静态页 | `:5100`（及 nginx `:80`、dev `:3000`） | `0.0.0.0:5180` | 仅把应用端口开放到受控局域网，供 Windows 浏览器直连 |
| PostgreSQL 端口 | `0.0.0.0:5432` | `127.0.0.1:5433` | 只绑回环，容器内仍为 `5432`，不暴露到局域网 |
| PG 端口转发 | 无 | 宿主进程 `syntopica-i0-pgproxy`：`127.0.0.1:5433` → 容器 IP:5432 | Docker 不为 `internal: true` 网络的容器发布端口（`NetworkSettings.Ports=null`，2026-12-14 实测），故保持 internal 隔离不变、用宿主回环转发 |
| 本地 RSS Fixture | 无 | `127.0.0.1:5181` | 零外部镜像，Node 内置 `node:http`，只绑回环 |
| Compose 项目名 | 默认 / `syntopica` | `syntopica-i0` | 一律传 `-p syntopica-i0` |
| PG 容器名 / 镜像 | `syntopica-postgres` | 不设 `container_name`（自动 `syntopica-i0-postgres-1`），镜像 `pgvector/pgvector:pg18-trixie` | 复用本机已有镜像，零拉取 |
| PG 数据存储 | `./data`（宿主绑定目录） | 命名卷 `syntopica-i0-pgdata` | 绝不绑定 `./data` |
| PG 库名 / 用户 | `syntopica` / `postgres` | `syntopica_i0` / `syntopica_i0` | 防止误连日常库 |
| Docker 网络 | `syntopica_default` / `syntopica-net` | `syntopica-i0`（`internal: true`） | 容器层硬断公网 |
| 应用进程管理 | `scripts/dev/start-dev.sh`（写死 5100） | `systemd-run --user --unit syntopica-i0-app` / `syntopica-i0-fixture` / `syntopica-i0-pgproxy` | 跨 pi 会话存活，不触发 `dev-process-guard` |
| 应用运行目录 / 日志 / 图标 | `backend-go/logs/`、`backend-go/data/icons/` | `${XDG_DATA_HOME:-$HOME/.local/share}/syntopica-i0/` | 仓库外目录，不写仓库任何路径 |
| 静态前端产物 | `backend-go/frontend/` | 运行目录内只读符号链接 `frontend -> <repo>/backend-go/frontend` | 只读使用，不改一字节 |

> 宿主机日常实例容器 `syntopica-postgres` 不归本栈，本栈不以通配符或 `prune` 操作 Docker，绝不触碰它。

## 2. 应用运行方式决策：选方案 A（工作树编译二进制 + 只读静态产物）

**决策**：采用 **方案 A**（在工作树 `backend-go/` 执行 `go build -o $I0_DATA_DIR/syntopica-i0-app ./cmd/server/main.go`，由 `systemd-run --user --unit syntopica-i0-app` 启动，进程工作目录为仓库外 `$I0_DATA_DIR`，其中 `frontend` 符号链接只读指向 `backend-go/frontend/`）。

**不选方案 B（`zanebonoalter/syntopica-demo:latest`）的理由**：
1. `docker image inspect zanebonoalter/syntopica-demo:latest` 显示该镜像默认带 `DEMO_READ_ONLY=1` 且暴露端口 `5000`；在 `DEMO_READ_ONLY=1` 下 `cmd/server/main.go` 会跳过 `StartRuntime()`，完全不注册调度器、无法做 B 组刷新，也无法在页面上真实标记已读。
2. 镜像构建于工作树之前，前后端代码与当前 `HEAD` 存在未知漂移，**构建标识不同、不可与当前工作树日常静态托管直接对比**。

**方案 A 核实到的源码配置事实**（2026-12-14 核对）：
- 配置文件定位：`backend-go/cmd/server/main.go` 调用 `config.LoadConfig("./configs")`（`viper` 查找相对 cwd 的 `./configs/config.yaml`）。因此把进程 `WorkingDirectory` 设为 `$I0_DATA_DIR` 并写入 `$I0_DATA_DIR/configs/config.yaml`，彻底脱离仓库内 `backend-go/configs/config.yaml`。
- 环境变量优先级（`internal/platform/config/config.go`）：`SERVER_LISTEN_ADDR`（完整 `host:port`，`0.0.0.0:5180`）优先于 `SERVER_PORT`；`DATABASE_MODE=external` 且显式设置 `DATABASE_DSN` 时 `wantsBundledPostgres` 为 `false`，不会触发 `localpg` 内嵌 PostgreSQL（`SYNTOPICA_DATA_DIR` 仅在内嵌模式下被 `localpg.ResolveDataDir()` 读取）。
- 静态前端定位：`internal/app/static.go` 的 `SetupStaticFiles` 硬编码相对 cwd 的 `"frontend"` 目录；当前 `backend-go/frontend/index.html` 内联 `apiBase:"/api"`（同源相对路径），因此由 `:5180` 直接托管时所有 API 与 WebSocket 自动同源落在 `:5180`，零 `:5100` 引用。
- 日志与图标落点：`log.file.path` 写 `$I0_DATA_DIR/logs/app.log`（lumberjack 轮转），`STORAGE_ICON_DIR`（及 `storage.icon_dir`）写 `$I0_DATA_DIR/data/icons`，均在仓库外。
- 本地 RSS Fixture 零镜像方案：本机仅有 `pgvector/pgvector:pg18-trixie`、`zanebonoalter/syntopica-demo:latest`、`testcontainers/ryuk:0.13.0` 三个镜像；为免拉取外部镜像（如 nginx/caddy），改用 `seed/fixture-server.mjs`（纯 Node `node:http` 跑在 `127.0.0.1:5181`）。若后续改用独立容器镜像提供 fixture，须先标注「需拉取」并保持仅绑 `127.0.0.1:5181`。

## 3. 脱敏、无外网与有意排除的竞争

- `app/config.yaml` 不含任何 AI provider key、无 `sk-`/token/secret、无 firecrawl、无内联 DSN（DSN 只由 `start.sh` 经进程环境变量传入）。
- 起栈后立即通过 API 锁定：`POST /api/analysis/pause {"paused":true}`、`POST /api/settings/rsshub {"rsshub_base_url":"http://127.0.0.1:5181/disabled-rsshub"}`、`POST /api/settings/proxy {"http_proxy_url":""}`；并通过 `env -u HTTP_PROXY ...` 清空宿主代理环境变量。
- **B-03 显式排除项（未测竞争，报告单列、绝不填零）**：`llm_inference`（无 AI vendor）、`daily_report`（`analysis_paused=true` 跳过）、`remote_firecrawl`（开关关闭）、`embedding_backfill`（`analysis_paused=true` 跳过）。
- **本机内核限制**：树莓派当前内核 `/sys/kernel/security/lsm` 仅含 `capability`（未启用 Landlock），普通用户 `systemd --user` 无 `CAP_BPF`，因此应用进程侧无法无特权下发内核出站防火墙；出站隔离靠「PG 容器 `internal: true` 网络硬断外网 + 应用清代理 + 全库零外网 URL + `rsshub_base_url` 指本地 + `preflight.sh --live` 核对进程零外网活跃 TCP 连接」组合保障。

## 4. 构造样本与 B 组固定负载

- **构造样本（`seed/generate.mjs`）**：固定种子（默认 `20261214`），生成 6 个计时源 `I0-SRC-1..6`（分类 `I0-BENCH`）与 4 个负载源 `I0-LOAD-1..4`（分类 `I0-LOAD`），每源 30 篇，正文长度两档（`short` ~800 字 / `long` ~3600 字，50/50 分布）。
  - 计时源正文首段锚点：`I0-ART-<n>-<k>`，生成器内置断言保证它**绝不**出现在标题或导语中。
  - **为什么建源走 `POST /api/import-opml` 再 `PUT /api/feeds/:id`**：`POST /api/feeds` 走 `safefetch` 且 `AllowedIPs` 为空，固定拒绝 `127.0.0.1`（返回 400 `internal_forbidden`），且建源时 `refresh_interval=0` 会被 `buildFeedFromOptions` 改写为默认 `60`。`POST /api/import-opml` 是官方支持内网/自建源的 API（底层走同一 `CreateOrReuseFeed` 服务，刻意豁免外网验证），随后 `PUT /api/feeds/:id` 通过字段存在性检查将 `refresh_interval` 显式写回 `0` 并关闭 `firecrawl_enabled`/`tagging_enabled` 等开关。
- **B 组负载回放（`load-driver.mjs`）**：
  - 只刷新 `I0-LOAD-*`，绝不触碰计时源 `I0-SRC-*`。
  - 每拍先调 `POST http://127.0.0.1:5181/_control/advance` 推进确定性修订号，使每源固定 1/3 条目正文变化，**真实触发 `refreshExistingArticle` 的解析与数据库写盘**（避免命中 `dedupe-rss-articles` 的未变更 no-op 导致假负载）。
  - 调度器触发（`POST /api/schedulers/auto_refresh/trigger`）严格按响应 `data.accepted` 判定成败；遇到 `HTTP 409 + data.accepted=false` 归类为 `already_running` 记录而不报错重试。

## 5. 窗口证据落点与字段

`load-driver.mjs`（支持 `--mode idle` 与 `--mode load`）将每批窗口记录追加到：
- `docs/srs/architecture-evolution/i0-evidence/<runId>/window/<batch>.jsonl`（已通过 `../lib/records.mjs` 的 `validate('window', record)` 校验）
- `docs/srs/architecture-evolution/i0-evidence/<runId>/raw/window-<batch>.detail.json`（500 ms 采样序列与每拍投递日志）

每条 JSONL 记录固定包含：
- **批次**：`batch`、`mode`（`idle`/`load`）、`environment`
- **时段**：`clock`（`pi:<boot_id>`）、`start`、`end`、`wallStartIso`、`wallEndIso`、`covered`
- **空闲依据**：`idleBasis`（`analysisPausedBefore/After`、`aiHealthyBefore`、`timingFeedsAutoRefreshCount`、`initialTagQueue`/`finalTagQueue`、`initialRefreshingIds`/`finalRefreshingIds`）
- **干扰观测**：`interference`（`dailyHealthBefore/After`、`dailySchedulersActive`、`dailyTagQueuePendingBefore/After`、`contaminated`、`hostNoise`、`noiseLimits`、`noiseLimitsSource`）
- **负载证据**：`loadEvidence`（`loadSources`、`timingSourcesUntouched`、`intervalMs`、`ticks`、`feedRefreshesSent`、`feedRefreshesSkippedBusy`、`schedulerTriggers` 含每次 `accepted`/`status`/`reason`、`fixtureRevisionRange`、`fixtureRequestsDelta`、`excludedCompetition`）
- **进度**：`progress`（`completed`、`failed`、`inFlightAtEnd`、`oldestMs`）与顶层 `completed`、`oldestMs`、`clean`
- **资源**：`host`（`busyPct`、`iowaitPct`、`readSectors`、`writeSectors`、`ioTicksMs`、`minAvailableBytes`）与 `appProcess`（`unit`、`pid`、`tree`）
- **计量范围**：`measurementScope`（`hostSource`、`sampleIntervalMs: 500`、`sampleCount`、`cgroupMemoryAvailable: false`、`psiAvailable: false`、`reasons`）

### 5.1 宿主噪声判定（`lib/noise.mjs`）

- **上限从 `plan.json` 读**：`<runId>/plan.json` 的 `noise.hostBusyPctMax` / `noise.hostIowaitPctMax`（百分比），缺席时用缺省 `15` / `10`——这是**预演后冻结前的临时缺省，Windows 预演时复核**。启动日志会打一行 `噪声上限：…（来源 plan.json / 缺省值）`。
- **判的是「任一采样点」**：`host-sample.mjs` 每个 500 ms 采样点自带区间差 `busyPct` / `iowaitPct`（间隔 <100 ms 的点记 `null`，受 10 ms tick 粒度干扰，不拿来判）。任一点超限，或整窗区间差超限，就记 `interference.hostNoise = { sampleTs, busyPct, iowaitPct, limits }`；整窗判定时 `sampleTs` 记 `null`。
- **空闲窗口（A 组）**：命中噪声就把 `clean` 置 `false`（记录仍然过 `validate('window')`），stdout 打 `⚠ 该批不可签收：…`，按 B-02 保留记录、整批补测。`clean=true` 却带 `hostNoise` 的记录会被 `records.validate` 判无效。
- **负载窗口（B 组）**：只记录 `hostNoise`，**不改** `clean` 的负载推进判定——负载本身就会抬高 busy / iowait，拿同一上限卡会把真实负载当噪声。stdout 只打一行 `注意：…`。
- **离线报告同口径**：`report.mjs` 对每个 window 批次重算/复用该判定，`interference.noiseLimits` 优先于 plan（记的是当场生效的上限）；老记录只有整窗 `host` 时按整窗区间差重算。

## 6. 启动验收步骤（下一轮派发直接执行，对应 task 3.2）

> 说明：以下每步均不触碰日常实例（5100/5432/`syntopica-postgres`/`./data`）。任意 `preflight.sh` 退出非 0 即停止，禁止回放。

1. **静态预检**
   ```bash
   bash scripts/research/performance-baseline/stack/preflight.sh --static
   ```
   期望：全部 `[ok]`，最后输出 `== --static 全部通过 ==`，退出码 `0`。
2. **启动测量栈 + 灌入构造样本 + 双次运行态预检**
   ```bash
   bash scripts/research/performance-baseline/stack/start.sh --with-seed
   ```
   期望：
   - 产出 `$HOME/.local/share/syntopica-i0/BUILD_ID`、`logs/app.log`、`seed/manifest.json`、`seed/seed-report.json`；
   - 两次 `preflight.sh --live` 全部 `[ok]`（DB 身份 `syntopica_i0|5432|syntopica_i0`、静态页 `apiBase:"/api"`、无 `:5100`、`analysis_paused=true`、零 AI vendor、PG 容器无法连公网、应用零外网活跃 TCP、构造源 ≥6、正文锚点 ≥180、零标题/导语泄露、计时源 `refresh_interval=0`、日常实例前后均 HTTP `200`），退出码 `0`。
3. **验证两批复位可复原（对应 task 1.2）**
   ```bash
   # 先把第一篇计时文章标已读（模拟一次真实点击），再执行 --reset-state 复原
   FIRST_ID="$(curl --noproxy '*' -s 'http://127.0.0.1:5180/api/articles?page=1&per_page=1' | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); console.log(d.data[0].id)')"
   curl --noproxy '*' -sf -X PUT "http://127.0.0.1:5180/api/articles/$FIRST_ID" -H 'Content-Type: application/json' -d '{"read":true}'
   node scripts/research/performance-baseline/stack/seed/seed.mjs --reset-state
   curl --noproxy '*' -s "http://127.0.0.1:5180/api/articles/$FIRST_ID" | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); if (d.data.read !== false) process.exit(1); console.log("reset-ok read=", d.data.read)'
   ```
   期望：打印 `reset-ok read= false`，`seed-report.json` 中 `reset.fixtureRevision=0` 且 `reset.tagQueue.pending=0`。
4. **验证 A 组空闲窗与 B 组固定负载窗采集（对应 task 3.2）**
   ```bash
   RUN_ID="smoke-stack-$(date +%Y%m%d-%H%M%S)"
   node scripts/research/performance-baseline/stack/load-driver.mjs --mode idle --run "$RUN_ID" --batch A-smoke --duration-sec 15 --interval-ms 5000
   node scripts/research/performance-baseline/stack/load-driver.mjs --mode load --run "$RUN_ID" --batch B-smoke --duration-sec 25 --interval-ms 5000 --sched-every 2
   ```
   期望与证据核对：
   - 产出 `docs/srs/architecture-evolution/i0-evidence/$RUN_ID/window/A-smoke.jsonl` 与 `B-smoke.jsonl`；
   - A 组：`clean=true`（若窗口内日常实例正在跑批则 `interference.contaminated=true` 且 `clean=false`；若宿主无关进程噪声超限则 `interference.hostNoise` 有值、`clean=false`、stdout 打 `⚠ 该批不可签收`——两种情况都按 B-01 拒签补测）、`idleBasis.timingFeedsAutoRefreshCount=0`、`host` 六项与 `measurementScope.cgroupMemoryAvailable=false` 完整；
   - B 组：`loadEvidence.feedRefreshesSent > 0`、`progress.completed > 0`、`loadEvidence.fixtureRevisionRange[1] > 0`、`loadEvidence.schedulerTriggers` 有 `accepted` 记录、`loadEvidence.excludedCompetition` 明列未测竞争、`timingSourcesUntouched` 全部未刷新；若 `interference.hostNoise` 有值，只核对它是负载自身抬高（不改 `clean`），不据此拒签。
5. **停栈与日常实例核对**
   ```bash
   bash scripts/research/performance-baseline/stack/stop.sh
   docker volume ls --format '{{.Name}}' | grep -x syntopica-i0-pgdata
   curl --noproxy '*' -s -w '\ndaily=%{http_code}\n' http://127.0.0.1:5100/health
   ```
   期望：`syntopica-i0-app` 与 `syntopica-i0-fixture` 均停止、`syntopica-i0-pgdata` 卷保留、日常实例 `/health` 仍为 HTTP `200`。
6. **清理预览与显式清理**
   ```bash
   bash scripts/research/performance-baseline/stack/cleanup.sh
   bash scripts/research/performance-baseline/stack/cleanup.sh --yes-i0
   bash scripts/research/performance-baseline/stack/preflight.sh --static
   ```
   期望：不带参数仅打印清单和计数；带 `--yes-i0` 清理所有 `syntopica-i0*` 容器/卷/网络/单元及仓库外数据目录，**保留** `docs/srs/architecture-evolution/i0-evidence/`；清理后复跑 `preflight.sh --static` 再次通过。
