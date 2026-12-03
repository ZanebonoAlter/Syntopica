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

- [ ] 8.1 派 `change-review` 全量审查（制品 + 代码 + 打包 + 失败路径），findings 进 `review.md` 并修复。
- [ ] 8.2 门禁：`openspec validate --strict`、`review-trace.sh`、`doc-impact.sh verify`、`check-standards.sh`、影响包 `go test`、`pnpm lint`/`typecheck`/`build`。
- [ ] 8.3 量化声明回填 design §5（实测值 + 日期）。

## 9. 验收记录

> 每条验证后在此登记命令、结果与时间，避免「说过但没跑过」。
