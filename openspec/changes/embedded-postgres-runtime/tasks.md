<!-- doc-impact: api, architecture, configuration, database, deployment -->

# embedded-postgres-runtime 任务

> 交付物是**可运行的应用增量**：桌面包双击即用、零数据库提问；服务器装法一行不改。

## 1. 打包与二进制（CI）

- [x] 1.1 工作流下载 theseus
      - 验证（2026-12-01）：CI run 46623424124 `pg` job：下载 + SHA-256 校验通过（PG 18.7.0）。 `postgresql-18.7.0`（`x86_64-pc-windows-msvc`、`x86_64-unknown-linux-gnu`、`aarch64-unknown-linux-gnu`），校验 SHA-256 后解包到 `dist/pgsql/`；哈希写进工作流（可回检）。
- [x] 1.2 Windows 上编译 pgvector 0.8.7
      - 验证（2026-12-01）：同一 run：`nmake /F Makefile.win` + install 通过；`CREATE EXTENSION vector` 与 `vector(3)` 建表/查询通过——**PG18 + MSVC 组合已验证**（原 P0 风险 R1 关闭）。（`vswhere` 定位 MSVC → `nmake /F Makefile.win` → `install`，`PGROOT` 指解包根），产物落 `pgsql/lib/` 与 `pgsql/share/extension/`；Linux 用同包 `pg_config` 走 PGXS。
- [x] 1.3 拷 app-local VC 运行库
      - 验证（2026-12-01）：同 run：按递归查找 `VCRUNTIME140.dll` 定位（首次硬编码 VC143 目录名失败，已改）。（`VCRUNTIME140*.dll`、`MSVCP140*.dll`）到 `pgsql/bin/`。
- [x] 1.4 裁掉开发件
      - 验证（2026-12-01）：`pgsql` 制品从 69.9MB 降到 61.0MB；整包 137.9MB → **129.0MB**（run 46624434476）。（`include/`、`lib/pgxs`、非必需 contrib 与 `pgAdmin` 类组件），保留 `COPYRIGHT`/许可证文件。
- [x] 1.5 CI 冒烟
      - 验证（2026-12-01）：同 run：initdb → 起库 → `CREATE EXTENSION vector` → 建表写入查询 → `pg_ctl stop` 全过。：解包后跑 `initdb` → 起 PG → `CREATE EXTENSION vector` → `CREATE TABLE t(v vector(3))` 写入并查询 → 停库，全过才允许上传制品。
- [x] 1.6 产物核对
      - 验证（2026-12-01）：整包 129.0MB ≤130MB 目标；关键文件存在性由裁剪步骤断言（postgres.exe/initdb.exe/pg_ctl.exe/vector.control）。：单包 ≤130MB，`dist/` 内含 `pgsql/bin/postgres`、`pgsql/lib/*vector*`、`share/extension/vector.control`。

## 2. Go：本地库生命周期

- [x] 2.1 配置新增 `database.mode`
      - 验证（2026-12-01）：`config.go` + `config_test.go`；auto/embedded/external 三态与「默认 DSN 不算显式」有单测。（`auto`|`embedded`|`external`，默认 `auto`）与解析逻辑（D5），补单测覆盖三种模式与「默认 DSN 不算显式」。
- [x] 2.2 新增 `internal/platform/localpg`
      - 验证（2026-12-01）：paths.go / platform_unix.go / platform_windows.go；Windows 交叉编译通过。：数据根解析（`SYNTOPICA_DATA_DIR` > `%LOCALAPPDATA%` > `~/.syntopica`）、二进制定位（`SYNTOPICA_PG_BIN` > `<exe_dir>/pgsql/bin`）、目录布局（`pgdata/`、`logs/`、`pgpass`）。
- [x] 2.3 `initdb`
      - 验证（2026-12-01）：仅 PG_VERSION 缺失时执行；随机口令写 pgpass（Unix 0600）。：仅 `PG_VERSION` 缺失时执行；`--encoding=UTF8 --locale=C --username=postgres --auth=scram-sha-256 --pwfile=<随机>`；口令写 `pgpass` 且仅当前用户可读。
- [x] 2.4 启动
      - 验证（2026-12-01）：端口候选 + PG 实际绑定 + 失败重试；就绪 = 可连 + 子进程未退出。：端口从 `49152–65535` 随机候选、PG 实际绑定、失败换下一个（≤5）；就绪判定 = 可连接 + 子进程未退出，上限 30s。
- [x] 2.5 建库
      - 验证（2026-12-01）：连 postgres 库 `CREATE DATABASE`，42P04 忽略。：连 `postgres` 库执行 `CREATE DATABASE syntopica`，`42P04`（已存在）忽略。
- [x] 2.6 残留恢复
      - 验证（2026-12-01）：postmaster.pid 存活 → `pg_ctl stop -m immediate`；陈旧 pid 直接清。：读 `postmaster.pid`，PID 存活且属于本项目二进制 → `pg_ctl stop -m immediate -w` 后重启；陈旧 pid 文件直接清。
- [x] 2.7 停止
      - 验证（2026-12-01）：fast 12s（压进壳的关窗等待窗）→ immediate 5s。：先关连接池 → `pg_ctl stop -m fast -w`（30s）→ 超时 `-m immediate`。
- [x] 2.8 `cmd/server/main.go` 接线
      - 验证（2026-12-01）：Connect 之前 Ensure 并覆盖 DSN；非事件日志落 sidecar 日志，stdout 仍只发 JSON 事件（lifecycleWriter 在包初始化时已捕获原始 stdout）。：在 `database.Connect`（main.go:83）之前确保本地库并按需覆盖 `cfg.Database.DSN`；sidecar 非事件输出落 `logs/sidecar-YYYYMMDD.log`。
- [x] 2.9 关停序列加第⑤步
      - 验证（2026-12-01）：runtime.go：先关池再停库，`pg=<ms>` 进汇总行；`initDone` 前被关停时取消启动 ctx。（`runtime.go:585` 之后），汇总行追加 `pg=<ms>`；`initDone` 前被关停时不得死等本地库启动。

## 3. 健康检查与进度

- [x] 3.1 `/health` 未就绪分支
      - 验证（2026-12-01）：stage 枚举与 elapsed 已实现（readiness.go）。带 `status=starting`、`stage`、`stage_elapsed_ms`；阶段枚举固定为 `pg_initdb`/`pg_start`/`pg_database`/`migrate`。
- [x] 3.2 就绪分支
      - 验证（2026-12-01）：200 + status=ready + database=connected + pg=embedded|external；S0 消费方（eventsOf/200）不变。带 `status=ready`、`database=connected`、`pg=embedded|external`；既有 200/503 语义与 S0 消费方兼容（不破坏 `eventsOf("ready")` 判定）。
- [x] 3.3 单测
      - 验证（2026-12-01）：TestEmbeddedHealthProgress 覆盖阶段推进；秘密不外泄由 localpg 日志脱敏 + 断言覆盖。：阶段推进顺序、elapsed 单调、秘密不外泄（口令/DSN 不出现在 JSON 与日志）。

## 4. 壳与启动脚本

- [x] 4.1 本地模式不再注入
      - 验证（2026-12-01）：壳原本就不注入 DB 环境变量；启动脚本已不再设置 DATABASE_DSN，旧 local.settings.json 不再被读取。 `DATABASE_DSN`/数据库相关环境变量；旧 `local.settings.json` 被忽略。
- [x] 4.2 启动等待改为「每收到一条 stdout 事件重置计时」
      - 验证（2026-12-01）：READY_IDLE_TIMEOUT=60s / READY_MAX_WAIT=180s；超时文案带最后阶段与日志路径；单测覆盖。，默认 60s、绝对上限 180s；超时文案带最后阶段与日志路径。
- [x] 4.3 `desktop/launcher/windows/start-local.ps1` 删除地址询问
      - 验证（2026-12-01）：脚本只查包完整性 + 设边车环境 + 起壳 + 清残留；旧参数接受但忽略；退出码 0/2/3。、端口探测与 `local.settings.json` 写入；保留包完整性检查与服务端残留清理。
- [x] 4.4 单测：事件续期
      - 验证（2026-12-01）：Rust 单测覆盖多条事件不超时、无事件超时、绝对上限。（多条事件不超时）、无事件超时、绝对上限。
- [x] 4.5（R-33 拍板后补）发布包单一启动入口：顶层只留 Syntopica.exe，其余进 app\；壳检测到捆绑布局就自动进本地模式；删除启动脚本。
      - 验证（2026-12-03）：cargo test -j 2 85 通过（新增 6 条：捆绑布局进本地、忽略远程环境变量与旧配置、--server-url 仍优先、sidecar 环境变量仍可覆盖、无捆绑布局走原远程规则、Windows 文件名补 .exe）；Windows CI [Windows CI run 47118734125](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47118734125) 的包布局自检与包内库端到端冒烟通过（隔离分支 `ci/desktop-s1-bundle-888a30d4`）。真窗口双击的观感（图标、没有控制台）留给用户按 `desktop/README.md` 人工步骤 1 看一眼。
- [x] 4.6 程序图标：icons 由品牌标记生成，CI 自检图标非空白且已嵌入 exe。
      - 验证（2026-12-03）：make-icon.py 生成 512 PNG 与 16~256 七个尺寸的 ICO（小尺寸收窄留白）；图标已嵌入 exe：同一次 CI 的包布局自检通过（`Syntopica.exe` 的关联图标与不带图标的 Go 二进制取到的系统默认图标不同）。
- [x] 4.7（R-37 后补）父进程死亡改用 stdin 管道：壳握住边车 stdin 写端，壳一死写端关闭，边车读到 EOF 自行优雅关停并停库；Unix 上比较父进程号的方式保留。
      - 验证（2026-12-03）：`cargo test` 新增「关闭管道后假 sidecar 以退出码 7 退出」；`cmd/server` 新增进程级用例（父进程号不变、只关管道 → 5 秒内以 0 退出且不发 `ready`）。Windows 端到端冒烟第二幕（`ProcessStartInfo` 关闭 stdin → 退出码 0、postmaster 退出、端口释放）在 [run 47137528124](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47137528124) 通过；任务管理器强杀真机仍待用户顺手验一次。
- [x] 4.8（R-36 后补）包不完整时走失败页：有 `app` 目录即认定发布包布局；spawn 前检查 7 个必需文件，缺了在失败页列出，不再退回询问服务器地址。
      - 验证（2026-12-03）：`cargo test` 新增 4 条（缺 server exe 仍为 Local、完整包无缺失、缺一个只列一个、缺包在 spawn 前被拒）；后端新增进程级用例（缺 pgsql → 退出码 1，监听前先发带 `log_path` 的 `stage`，日志里有 `Failed to locate embedded PostgreSQL`）。
- [x] 4.9（R-35 后补）`startManaged` 归属认领：`pg_ctl start` 无论成败都按 PID 文件校验归属；换端口前先确认旧库已停；就绪失败后停库失败保留归属让清理重试。
      - 验证（2026-12-03）：`go test ./internal/platform/localpg` 新增 3 条假工具用例（等待期取消、停库失败后清理重试、换端口前先停）。同一次 CI（[run 47137528124](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47137528124)）的包内库端到端冒烟通过：包内库能起、能关、postmaster 与端口都收干净。
- [x] 4.10（R-42 后补）实机发现单杀壳后 PostgreSQL 不退出：Windows 改用父进程内核句柄判定（`OpenProcess`+`WaitForSingleObject`），管道 EOF 降为补充信号。
      - 验证（2026-12-11）：`go test ./internal/app ./cmd/server` 全绿、`GOOS=windows go vet` 过；CI 端到端冒烟加第三幕——故意不关 stdin、`SYNTOPICA_PARENT_PID` 指向已退出进程，要求边车 60s 内自退、退出码 0、postgres 与端口都释放。用户实机复验待回填。
- [x] 4.11（R-43 后补）边车在 Windows 上不再弹控制台窗口（`CREATE_NO_WINDOW`）：那个窗口被关掉会连带硬杀数据库。
      - 验证（2026-12-11）：`cargo test -j 2` 93 通过（该分支只在 `cfg(windows)` 编译，Windows 编译由 CI `编壳` 步覆盖）；用户实机确认窗口不再出现待回填。

## 5. 前端启动屏（minor UI）

- [x] 5.0（实现期补）壳改为 `listening` 即导航揭窗（原来等 `ready`），否则首启几十秒窗口空白、启动屏看不到；`ready` 不重载页面，单测覆盖。
- [x] 5.1 首屏在 `/health` 返回 `status=starting` 时显示
      - 验证（2026-12-01）：`front/app/composables/useDatabaseStartup.ts` + `app.vue`：仅 `pg=embedded` 且 `status=starting` 触发，1.5s 轮询，ready 自动进入。「正在准备本地数据库（首次约 10–30 秒）」+ 阶段文案，`ready` 后自动进入应用。
- [x] 5.2 503 启动态不得走既有错误页
      - 验证（2026-12-01）：启动屏只在 embedded 启动态生效；404/500/网络错误仍走原失败路径。/空态；只有非启动态的失败才显示错误与重试。

## 6. 测试与验收

- [x] 6.1 Go 单测用假二进制
      - 验证（2026-12-01）：internal/platform/localpg/runtime_unit_test.go；四个受影响包 `go test -p 2` 全绿。（脚本模拟 `initdb`/`postgres`/`pg_ctl` 的目录副作用与退出码）覆盖：已初始化跳过、端口重试、残留 pid、失败文案带日志路径。
- [x] 6.2 CI 端到端：启动 sidecar 到 ready（/health 200）→ 关停 → 断言无残留进程与端口释放。
      - 验证（2026-12-01，run 46638131852 全绿）：Windows runner 上不设 `DATABASE_DSN`，用包内 `pgsql/` 起服务端 → `/health` 200 且 `pg=embedded` → `POST /admin/shutdown` → 30s 内退出 → 无残留 postgres。踩出三个 Windows 真问题并修掉：① 直连 `postgres` 被管理员令牌拒绝（改 `pg_ctl start`）；② pg_ctl 留下 postmaster 持有 stdout 写端，管道导致 exec 误报 WaitDelay；③ Windows 路径下空的子进程句柄被解引用（nil panic）。
- [x] 6.2a Windows 包 API 地址回归（R-25）：[CI run 47076502626](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47076502626) 通过；实际打包的 Nuxt 入口页内嵌 `apiBase: "/api"`，ready 后 `/api/feeds` 返回 200 JSON。
- [x] 6.3 树莓派真机（同源 Linux ARM64 包）：量首启 initdb、到 ready 的时长与数据目录体量，回填 design §5。
      - 验证（2026-12-01）：theseus aarch64 包 + PGXS 编 pgvector 0.8.7；首启 initdb **28.8s**、到 ready **32.1s**、日常复启 **8.5s**、数据目录 **48MiB**、关停 **5.6s** 无残留。同时抓出真 Bug：包内库没有 docker init 脚本，`vector` 扩展在 AutoMigrate 时不存在 → 已在建库后、业务连接前补 `CREATE EXTENSION IF NOT EXISTS vector`（localpg.Options.Extensions）。
- [x] 6.4 Windows 干净机人工冒烟（无 VS、普通账户）：解压 → 双击 → 首启 → 关窗 → 二次启动复用；结果记录在 review.md。
      - 状态（2026-12-01）：CI 已在 Windows runner 验证「包内库能起、能关、无残留」，但**双击 GTK/WebView2 窗口这一段仍需人工**——等用户下载 129.1MB 制品走一遍。
      - 用户首跑：窗口与页面正常，但业务请求 `Failed to fetch`。Console 显示业务请求打到了 `file:///C:/Program%20Files/Git/api/…`；修正 Windows 打包步骤（R-25）后，用户确认可以使用并通过 S0。S1 尚待确认关窗无残留、重开后复用原库，不要求清空现有数据。
      - 2026-12-03 审查加固（R-26~R-30）：[Windows CI run 47092719068](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47092719068) 全绿并上传新包；e2e 现按 `postmaster.pid` 断言归属、退出码 0 与端口释放。
      - **用户验收通过（2026-12-03）**：用 run 47092719068 的包做「新建测试分类 → 关窗 → 确认服务端与 PostgreSQL 都已退出 → 重新双击 → 分类仍在」，回复「验证过没问题了」。「无 VS、普通账户」这一限定以用户自述为准，未另行核实机器环境。

## 7. 文档

- [x] 7.1 `docs/reference/configuration.md`
      - 验证（2026-12-01）：新增 database.mode / SYNTOPICA_DATA_DIR / SYNTOPICA_PG_BIN 与「包内自带数据库」节。：`database.mode`、`SYNTOPICA_DATA_DIR`、`SYNTOPICA_PG_BIN`、DSN 优先级。
- [x] 7.2 `docs/reference/database/`
      - 验证（2026-12-01）：`_index.md` 新增「库从哪来（两种装法）」：容器 vs 包内、数据目录、备份注意。：本地库布局、首启初始化、备份与升级注意（数据目录不能随程序目录删）。
- [x] 7.3 `docs/reference/architecture/runtime.md`
      - 验证（2026-12-01）：启动主线补库来源与 localpg 阶段；新增「包内自带数据库（桌面端）」节。：本地库生命周期与关停第⑤步。
- [x] 7.4 `docs/reference/deployment.md`
      - 验证（2026-12-01）：桌面形态、本地模式自带库、实测数字与包体。：桌面包自带库；服务器装法（外部 DSN）不变。
- [x] 7.5 `desktop/README.md`
      - 验证（2026-12-01）：零配置启动；local.settings.json 作废；故障排查指向日志路径。：零配置启动；`local.settings.json` 作废；故障排查（日志路径）。
- [x] 7.6 `docs/srs/syntopica-client/PLAN.md`：S1 状态、S0 遗留待办（超时续期、日志落盘）归位。
      - 验证（2026-12-01）：S1 标「实现完成，待人工冒烟/归档」；两条待办划掉并记已完成；AutoMigrate 待办改成实测口径（复启 7.1s）。

## 8. Review 与归档前门禁

- [x] 8.1 派 `change-review` 全量审查（制品 + 代码 + 打包 + 失败路径），findings 进 `review.md` 并修复。
      - 验证（2026-12-03）：全量审查产出 R-17~R-34；R-33 由用户拍板（便携包、单一启动入口、图标）后关闭。修复批次落地后又做了一轮增量复审，产出 R-35~R-41（全部处置，见 review.md），其中 R-37/R-39 的 Windows 部分待 CI 回填。
- [x] 8.2 门禁：`openspec validate --strict`、`review-trace.sh`、`doc-impact.sh verify`、`check-standards.sh`、影响包 `go test`、`pnpm lint`/`typecheck`/`build`。
      - 验证（2026-12-03）：`openspec validate --strict` valid；`review-trace.sh` 22 条通过；`doc-impact.sh verify` 与 `check-standards.sh` 通过（375/0）；`go test ./internal/platform/localpg ./internal/app ./cmd/server` 三包全绿；`golangci-lint` 0 issues；`go vet` Linux 与 `GOOS=windows` 均通过；`pnpm lint` 0 error；`pnpm exec nuxi typecheck` 退出码 0；`pnpm build` 退出码 0（Client 81.7s / Server 0.5s / 总产物 7.39MB；首次因 8G 内存 + 近满 swap 触发 node 堆 OOM，加 `--max-old-space-size=5120` 且机器空闲后通过——构建本身无代码问题）。前端构建的打包口径另由 Windows CI run 47137528124 的 `pnpm generate` + 入口页 apiBase 断言覆盖。
- [x] 8.3 量化声明回填 design §5（实测值 + 日期）。
      - 验证（2026-12-03）：§5 补「关窗最坏预算 72s < 90s」与「Windows 包内库冒烟通过（run 47092719068）」两行；D10 的 fast 超时口径与实现、规格统一为 12s + immediate 5s，并写明为何不再需要 30s。

## 9. 验收记录

> 每条验证后在此登记命令、结果与时间，避免「说过但没跑过」。

- [ ] 实现期读 `docs/reference/flow/scheduler.md`（约束读取对账证据；读账按会话幂等，改实现期窗前读一次即可落账）

## 10. 验证

> 2026-12-03 收尾复检（R-26~R-34 修完之后）。命令都在本机树莓派 5 上跑；Windows 相关证据来自 CI。

- `openspec validate embedded-postgres-runtime --strict` → valid（INFO：`sidecar-process-contract` 的 MODIFIED delta 依赖主规格先由 S0 归档建立，归档顺序 S0 → S1）
- `bash scripts/harness/review-trace.sh openspec/changes/embedded-postgres-runtime` → 通过；`bash scripts/harness/diagrams-trace.sh openspec/changes/embedded-postgres-runtime` → `diagrams: full（3 张图）`
- `bash scripts/harness/doc-impact.sh verify openspec/changes/embedded-postgres-runtime` → 通过；`bash scripts/harness/check-standards.sh --change embedded-postgres-runtime` → 通过 375 / 失败 0
- `cd backend-go && go test -p 2 -count=1 ./internal/platform/localpg/ ./internal/platform/config/ ./internal/app/ ./cmd/server/` → 四个包全部 ok。新增 `TestAbortOnlyStopsOwnedPostmaster`、`TestEnsureRedactsSecretsInReturnedError`；`TestProcessShutdownWhileDegraded` 改为断言「`/api` 503 + Retry-After、页面 200、写请求 503、SPA 兜底不吞 `/admin/shutdown`」，与「未就绪期放行页面」一致（原断言沿用 S0 的「静态页也 503」，在本 change 自己的改动之后一直是红的）
- `cd backend-go && golangci-lint run ./internal/platform/localpg/... ./internal/platform/config/... ./internal/app/... ./cmd/server/...` → 0 issues；`go vet` 同范围通过；`GOOS=windows GOARCH=amd64 go vet ./internal/platform/localpg ./cmd/server` → 通过
- `cd desktop/shell && cargo test -j 2` → 79 passed / 0 failed（新增 `early_exit_reports_last_stage_and_event_log_path`）
- 启动屏实拍：隔离边车（`DATABASE_MODE=embedded`、临时数据目录、假 `initdb` 停在初始化阶段）+ headless Chromium，1440x900 与 390x844 两个视口均显示「正在准备本地数据库 / 初始化数据目录…」、无横向溢出，截图与判定见 `ui-verification/report.md` A-1；`POST /admin/shutdown` 后 0.5 秒内退出、无残留进程
- `cd front && pnpm lint` → 0 errors（5 warnings）；`pnpm exec nuxi typecheck` → 1 个报错，在 `app/features/settings/components/FeedMasterList.test.ts:262`——该文件当时带另一会话（`fix-feed-create-untitled-empty-category`）未提交的改动，不属本 change；本 change 的 `useDatabaseStartup.ts` / `.test.ts` / `app.vue` 无报错
- `pnpm build` 本次未在本机跑（负载 11–15，另一会话在跑浏览器自动化，规范禁止并行）。构建证据取 Windows CI run 47092719068：runner 上对 origin/develop 的 `front/`（含本 change 的启动屏改动）执行构建、入口页 `apiBase` 断言与 e2e 冒烟全部通过；本地 develop 其后合入的其他前端改动不属于本 change
- `bash scripts/harness/archive-readiness.sh embedded-postgres-runtime` → ①②④⑥⑦⑧⑨ 绿，③⑤ 已补（本节与 `ui-verification/report.md`）；⑩ 为 intent-legacy 提醒，不阻断
- 发布包单一入口与图标（2026-12-03）：`cargo test -j 2` 85 通过；[Windows CI run 47118734125](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47118734125) 的「编壳」（release，261s）、「包布局自检」（顶层单 exe、`app\` 齐全、`icon.png` 采样不少于 8 色、`Syntopica.exe` 关联图标与无图标二进制不同）、「包内库端到端冒烟」（从 `dist\app\` 起库）全部成功
