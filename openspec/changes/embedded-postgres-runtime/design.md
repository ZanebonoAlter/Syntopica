# embedded-postgres-runtime 设计

> 规模 L（对齐 `PLAN.md` S1）。**核心目标**：桌面端不再问「数据库在哪」，包自带库、自己初始化、自己关。
> 量化声明见 §5，全部标「待实测」，实现后回填。

## 1. 决策

### D1 二进制来源与版本：theseus-rs/postgresql-binaries 18.7.0

- 选它：同一套构建同时覆盖 `x86_64-pc-windows-msvc`、`x86_64-unknown-linux-gnu`、`aarch64-unknown-linux-gnu`（树莓派开发机），且**带扩展开发件**——`include/server/postgres.h`、`lib/pgxs/`、Windows 的 `lib/postgres.lib` 与 MSVC 头文件。已实测两包 SHA-256 与发布记录一致。
- 版本锁 **18.7.0**，与生产容器 `pgvector/pgvector:pg18-trixie` 同大版本（迁移行为、计划器差异不跨版本）。
- CI 下载 → 验 SHA-256 → 解包；**不把二进制进 git**（包体与许可证原因）。

### D2 pgvector：CI 编译，不找第三方预编译

- 官方 `pgvector/pgvector` **没有任何 release 资产**（已确认），README 的 Windows 方式就是 MSVC + `nmake /F Makefile.win`（`PGROOT` 指向 PG 根）。
- 锁 **pgvector 0.8.7**（0.8.1 起支持 PG18；上游 Windows CI 只覆盖 PG14/17，**PG18 + MSVC 组合未验证** → 发布门槛 P0）。
- 产物落点：Windows `lib\vector.dll` + `share\extension\vector.control` + `vector--*.sql`；Linux `lib/vector.so` + 同两样。
- 备选（按序）：① 社区预编译 `andreiramani/pgvector_pgsql_windows`（有 PG18 x64，须审计来源 + 固定哈希 + 实测加载）；② 降 PG 到 17。conda-forge 的 Win 包是 PG16 构建、依赖整套匹配，不选。

### D3 Windows 要补 VC 运行库（P0）

- theseus 的 Windows 包 PE 导入表里引用了 `VCRUNTIME140*.dll`、`MSVCP140.dll`，**包里没有**。用户机器没装 VC++ 可再发行组件时 `initdb.exe`/`postgres.exe` 直接起不来。
- 做法：CI 从 VS 安装目录拷可再分发的 app-local CRT 到 `pgsql/bin/`，并在无 VS 的干净 Windows 上验证。

### D4 托管方：Go sidecar，不交给 Rust 壳

- 壳保持薄（只管窗口与进程）；数据库是业务侧资源，和迁移、连接池、关停序列在一起才不会两头对不上。
- 服务器装法、CI、测试都跑同一个 Go 二进制，逻辑只有一份。
- 壳对本地模式的新增知识：不再注入 DB 环境变量；等待超时按阶段续期（D12）；发布包缺文件时在 spawn 前报失败页；握住边车 stdin 写端，壳退出时以 EOF 触发优雅关停。

### D5 何时用包内库：显式 `database.mode`，不靠「DSN 是否为空」猜

- **坑**：`configs/config.yaml:9` 与 viper 默认值里都有一串默认 DSN（`host=127.0.0.1 … dbname=syntopica`）。若按「DSN 非空就用外部」判定，包内库**永远不会启用**；若按「等于默认串就忽略」，用户改了默认串就翻脸。
- 方案：配置新增 `database.mode` ∈ `auto`（默认）| `embedded` | `external`。
  - `external`：用 DSN（env > config.yaml > 默认），行为与今天完全一致。
  - `embedded`：必须用包内库；二进制缺失即启动失败并说清缺什么。
  - `auto`：`DATABASE_DSN` 环境变量非空 → `external`；否则二进制可定位 → `embedded`；否则**回落 `external`（用默认 DSN）并打一条 Warn**——这样现有开发机（树莓派上没打包内二进制）照旧能跑。
- 兼容底线：服务器装法只要有环境变量或配置，行为零变化。

### D6 数据目录与日志

- 根目录：`SYNTOPICA_DATA_DIR` > Windows `%LOCALAPPDATA%\Syntopica` > Unix `~/.syntopica`。
- 布局：`pgdata/`（PG 数据目录）、`logs/sidecar-YYYYMMDD.log`、`pgpass`（600/ACL 私有，initdb 用的随机口令）。
- 不用包目录：解压/覆盖升级会连数据一起丢；Program Files 还不可写。

### D7 端口：让 PG 自己 bind，失败就换

- 不做「先 bind 试探再释放」（那是竞态）。从 `49152–65535` 随机取候选，直接以该端口启动 PG；子进程退出或日志出现绑定失败 → 换下一个，最多 5 次。
- 刻意避开 5432：不与开发机的 Docker PG 混淆，端口冲突一眼可辨。
- 只监听 `127.0.0.1`（`listen_addresses`）；Unix 上 socket 放 `pgdata/../run`。

### D8 首启初始化

- 判定「已初始化」只看 `pgdata/PG_VERSION` 是否存在（半初始化目录不会被误当可用）。
- `initdb --encoding=UTF8 --locale=C --username=postgres --auth=scram-sha-256 --pwfile=<随机口令文件>`。`--locale=C` 不是必需，但固定它可避免不同机器排序规则差异影响唯一索引行为。
- 之后启动 PG → 连 `postgres` 库确认 → `CREATE DATABASE syntopica`（已存在则跳过）→ 主流程 `Connect(dbname=syntopica)` → 迁移。`CREATE EXTENSION vector` 已由版本化迁移 `20260403_0001` 负责，S1 不新增建扩展逻辑。
- 失败时**不自动删目录**（那是用户数据）：保留现场 + 日志路径，报错文案指路。

### D9 残留恢复（强杀兜底，P1）

- 启动前读 `pgdata/postmaster.pid`：PID 存活且进程属于我们的 `postgres` 二进制 → `pg_ctl stop -m immediate -w` 清场；PID 不存在 → 删陈旧 pid 文件后正常启动。
- 不做 Windows Job Object（打包片），但这条兜底保证「上次被任务管理器强杀」之后仍能启动。

### D10 关停顺序

- 既有四步（`srv.Shutdown` → repair → `Registry.StopAll` → workers）**之后**加第⑤步：`db.Close()` → `pg_ctl stop -m fast -w`（12s）→ 超时再 `-m immediate`（5s）。原设计 fast 给 30s，实现压到 12s 是为了挤进壳当时的 30s 关窗等待（2026-12-01）；review R-27 后壳等 90s，边车各步最坏 5 + 10 + 30 + 10 + 12 + 5 = 72s，仍在窗内，12s 保留（实测 fast 停库不到 1s，单用户本地库用不满）。
- 先关连接池再停 PG，否则 PG 要等连接超时。关停事件行追加 `pg=<ms>`，纳入既有 `shutdown steps:` 汇总。

### D11 进度：走 `/health` + 前端启动屏，不新增壳侧 splash

- 壳侧揭窗门（R-9）已稳定，不去动它。首启的等待画面由**前端**负责：SPA 一加载就轮询 `/health`，503 且带 `stage` 时显示「正在准备本地数据库（首次约 10–30 秒）」，200 后自动进入。
- `/health` 在 degraded 期多带 `stage`/`stage_elapsed_ms`，取值：`pg_initdb` / `pg_start` / `pg_database` / `migrate`；就绪后 `status=ready`、不再带 `stage`。
- 好处：Windows/macOS/Linux 同一套；壳被强杀重启后前端也能显示真实阶段。
- 对 S0 进程协议的改动只在包内库模式：先监听再起库、未就绪期放行页面与静态资源（`/api` 与写请求仍 503）、`listening` 与 `ready` 之间多一类 `stage` 事件（同一阶段每 15 秒重复一次供壳续期）。逐条见 `specs/sidecar-process-contract/spec.md`；该 delta 是 MODIFIED，归档必须排在 S0 之后（主规格得先由 S0 建立，否则 archive 拒收）。

### D12 启动超时按阶段续期

- 现状：壳等 `ready` 用固定 60s。initdb 在慢盘上可能更久。
- 改为：**每收到一条 stdout 事件就重置计时**（默认 60s 无事件），绝对上限 180s；超时文案带上「最后收到的阶段」与日志路径。

### D13 壳与启动入口

- `--local` 不再需要/不再注入 `DATABASE_DSN`。启动脚本已删除，职责归位：壳旁边只要有 `app\` 目录就按发布包本地模式处理，spawn 前检查 7 个必需文件，缺文件就在失败页列出，绝不退回远程地址询问。命令行只要出现 `--server-url`（合法或非法）就不参与自动本地判定；显式 `--local` / `SYNTOPICA_LOCAL=1` 仍可强制本地。
- 壳被结束时的清理靠两条信号：stdin 管道 EOF（写端随壳关闭）+ 父进程句柄失效（Windows，内核对象）。强杀时写端可能没关干净，所以句柄是主力，管道是补充（D16、R-42）。
- **揭窗时机前移**：S0 是「收到 `ready` 才导航并揭窗」，首启 initdb 要几十秒，窗口会一直隐着——前端启动屏根本没机会显示。改为 `listening` 就导航（未就绪期页面与静态资源已放行），`ready` 只收敛状态、不重载页面。`LoopState` 加 `navigated` 保证只导航一次。

### D14 测试与验收

- **不动 `testutil`**（182 个测试文件依赖；其容器路径正是「测试用外部库」的既有契约）。
- Go 单测用**假二进制**（脚本模拟 `initdb`/`postgres`/`pg_ctl` 的目录副作用与退出码）覆盖：已初始化判定、端口重试、残留 pid 处理、失败文案。
- 真机验证放 CI（Windows：下载包 + 编 pgvector + `initdb` + 起 sidecar 到 ready + `/health` 200 + 关停）与树莓派手工（同源 Linux ARM64 包，量首启时长）。

### D15 交付形态：便携包、单一启动入口、图标（R-33，用户 2026-12-03 拍板）

- **不做安装器，就发便携包。** 规格（desktop-shell「Windows 分发约束」）原写的是 per-user 安装器 + 开始菜单，但 CI 实际产出一直是 ZIP，R-33 指出了这个口子。用户 2026-12-03 拍板：就用解压包，安装器以后另行排期。规格已按便携包改写；「不要求管理员权限」这条保留——解压到任意可写目录就能用。
- **包布局：顶层只留一个启动入口。** 解压后顶层只有 `Syntopica.exe`（Tauri 壳——用系统 WebView2 显示前端页面的桌面外壳程序），其余全在 `app\` 下：`app\syntopica-server.exe`（Go 服务端）、`app\configs\`、`app\frontend\`、`app\pgsql\`。启动脚本 `desktop/launcher/windows/start.cmd` 与 `start-local.ps1` 已删除——用户要的是「一个 exe，双击就开」，顶层多一个脚本就多一个误会。壳改 `cargo build --locked --release`：`main.rs` 的 `windows_subsystem = "windows"` 只在非 debug 构建生效，debug 版双击会多带一个黑色控制台窗口，release 版只有应用窗口。
- **自动进本地模式的优先级。** `config.rs::resolve_in(args, env, saved, base)`：合法 `--server-url` 最优先；否则显式 `--local` / `SYNTOPICA_LOCAL=1`，或命令行没出现 `--server-url` 且检测到 `<壳所在目录>\app\` 是目录，就进本地模式——sidecar（随壳启动的 Go 服务端进程）默认取 `<壳所在目录>\app\syntopica-server[.exe]`，工作目录取它所在目录，`SYNTOPICA_SIDECAR_BIN` / `SYNTOPICA_SIDECAR_CWD` 环境变量仍可覆盖。`app\` 在但 server exe 缺失时仍是本地模式，由包完整性检查报缺失文件。命令行只要出现 `--server-url`（哪怕值非法）就不触发自动本地，落回远程链路的失败页；显式本地开关仍优先。发布包布局下，`SYNTOPICA_SERVER_URL` 环境变量与 `shell.json` 旧配置里的远程地址**不生效**——否则用户机器上残留的旧地址会把双击带偏；要连远程必须显式传 `--server-url`。非发布包布局（开发自己编的壳，旁边没有 `app\`）行为不变，仍走原远程规则。Windows 下 sidecar 默认文件名补上 `.exe`（`sidecar_file_name()`）。
- **图标。** 原来的 `desktop/shell/icons/` 是一张纯白空白图。现在 `icon.png`（512×512）与 `icon.ico`（16/24/32/48/64/128/256 七个尺寸）由 `desktop/shell/icons/make-icon.py` 从 `front/public/brand-mark.png`（文章空态里那个「S 形波纹长成知识图谱」的品牌标记）生成：底色是应用页面的纸白圆角方块，小尺寸收窄留白。再生成跑 `python3 desktop/shell/icons/make-icon.py`。`desktop/shell/build.rs` 里的 `tauri_build::build()` 负责把 ico 嵌进 exe，所以文件图标和窗口图标是同一张。
- **CI 自检落在哪一步。** `.github/workflows/desktop-shell-windows.yml`：壳改 release 构建；原「启动脚本自检」换成「包布局自检」——顶层只能有一个 `Syntopica.exe`、`app\` 必需文件齐全、`icon.png` 与 `icon.ico` 采样颜色各不少于 8 种、`Syntopica.exe` 关联图标解码后采样不少于 16 色且不得与不带图标的 Go 二进制取到同一张系统默认图标（防空白图或 ico 没嵌进去）；端到端冒烟从 `dist\app\` 起服务端，正常 `/admin/shutdown` 之后再起一幕，关闭 stdin 写端验证边车自行退出、postmaster 退出与端口释放。

**Windows CI 已回填（2026-12-03）。** [Windows CI run 47118734125](https://github.com/ZanebonoAlter/Syntopica/actions/runs/47118734125) 全绿：release 版壳 261 秒编完，包布局自检通过（顶层只有 `Syntopica.exe`、`app\` 齐全、图标非空白且已嵌入 exe），包内库端到端冒烟通过。

### D16 父进程死亡：Windows 用内核句柄 + stdin 管道两条信号（R-37，R-42 修正）

- **为什么 `os.Getppid()` 不够**：Windows 上父进程结束后，子进程记录的父进程号不会变成 0 或失效值；边车继续运行时那个比较永远成立。任务管理器结束壳之后，sidecar 与 PostgreSQL 会留在后台，sidecar 还握着数据目录锁，下次双击会撞「数据目录被占用」。
- **协议**：壳用 `Stdio::piped()` 起边车，并把 `ChildStdin` 写端存进 `SidecarHandle`，随句柄存活；边车 stdin 是管道，读到 EOF 就走既有优雅关停序列（含停 PG）并以 0 退出。壳正常关窗仍先发 `/admin/shutdown`，管道只是任何退出方式下的兜底。
- **生命周期**：spawn 成功即把写端移入句柄；失败页摘句柄、重试重拉、关窗收尾与 `RunEvent::Exit` 都随句柄释放写端。重试只在新边车 spawn 成功后才替换/登记，旧管道不会交接到新进程。
- **R-42 修正（2026-12-11 实机）**：只靠管道不够——壳被任务管理器结束/崩溃时写端可能没关干净，边车永远读不到 EOF（用户实测单杀 `Syntopica.exe` 后 PostgreSQL 仍在，关掉边车那个控制台窗口才一起停）。因此 Windows 上另外用 `OpenProcess(SYNCHRONIZE)` + `WaitForSingleObject` 监视父进程句柄：内核对象在父进程终止时必定 signaled，不依赖对方配合。两条信号任一到达即 `RequestShutdown("parent-exited")`。
- **控制台窗口**：边车是控制台子系统程序，壳拉起时必须 `CREATE_NO_WINDOW`，否则系统给它分配一个黑窗口；用户关掉那个窗口等于给控制台进程组发 `CTRL_CLOSE_EVENT`，数据库被硬杀（R-43）。
- **CI 验证**：第二幕用 `ProcessStartInfo` 重定向 stdin，正常读到 EOF 后自退（理想路径）；第三幕故意不关 stdin、把 `SYNTOPICA_PARENT_PID` 指向一个已经退出的进程，边车必须在 60 秒内自退、退出码 0、postgres 与端口都释放（强杀路径）。

## 2. 核心逻辑（伪代码）

```
// main：在任何 Connect 之前
cfg := config.Load()
if cfg.Database.Mode != external && pgBinariesLocatable() {
    localPG = pg.Ensure(pg.Options{ BinDir, DataDir, DbName: "syntopica",
                                    Ports: 49152..65535, LogPath })
    defer localPG.Stop()           // 正常路径由关停序列调用；defer 只兜 panic
    cfg.Database.DSN = localPG.DSN()
}
db.Connect(cfg)                    // 既有逻辑，一行不改

pg.Ensure(o):
    if !exists(o.DataDir/PG_VERSION):
        announce("pg_initdb", begin)
        run initdb --encoding=UTF8 --locale=C --username=postgres --auth=scram-sha-256 --pwfile
        announce("pg_initdb", done, elapsed)
    recoverStalePostmaster(o)      // postmaster.pid 有活进程 → pg_ctl stop -m immediate
    announce("pg_start", begin)
    for port in pick(o.Ports, 5):
        proc = exec(postgres, -D o.DataDir, -p port, -c listen_addresses=127.0.0.1)
        if waitReady(proc, 30s): break      // 连接轮询 + 子进程退出即失败
    if !ready: fail(withLogPath)
    announce("pg_database")
    ensureDatabase("postgres", "syntopica")   // 已存在(42P04)则忽略
    return DSN(host=127.0.0.1 port=<port> user=postgres password=<random> dbname=syntopica)

pg.Stop():
    pool.Close()
    pg_ctl stop -m fast -w -t 30   // 失败 → -m immediate
```

```
// /health（既有两态，扩展字段）
503 {"status":"starting","stage":"pg_initdb","stage_elapsed_ms":4200}
200 {"status":"ready","database":"connected","pg":"embedded"|"external"}
```

## 3. 边界与不变式

- 包内库**只在 `mode=embedded/auto 且二进制可定位` 时启用**；任何情况下显式 `external` 都不碰本地目录。
- 数据目录一旦存在就**不自动删除、不自动重建**；损坏时报错并保留现场。
- 本地库只监听环回；不注册系统服务、不写注册表、不需要管理员。
- 端口、口令、DSN 都是运行时生成，**不进日志**（口令与 DSN 打码，只留 port 与库名）。
- 迁移与业务代码零改动：`Connect` 的签名、`RunAutoMigrate`、`CREATE EXTENSION vector` 都不动。

## 4. 风险

| # | 风险 | 等级 | 应对 |
| --- | --- | --- | --- |
| R1 | pgvector 0.8.7 在 Windows + PG18 用 MSVC 编译/加载未验证 | **P0** | CI 第一步就做「编译 → `CREATE EXTENSION` → 向量查询」；失败则依次降级（社区预编译 → PG17） |
| R2 | Windows 缺 VC 运行库，用户机起不来 | **P0** | app-local CRT + 干净机器验证（无 VS、普通账户） |
| R3 | 边车自身被强杀留孤儿 PG | P1 | 壳被结束靠 stdin EOF 让边车优雅停库（D16）；边车自身被强杀时由启动前 `postmaster.pid` 检测 + `immediate` 清场兜底（D9） |
| R4 | 首次 initdb 被中断，留下半初始化目录 | P1 | 只认 `PG_VERSION`；失败保留现场 + 日志指路，不自动删 |
| R5 | `config.yaml` 默认 DSN 让 embedded 永不生效 | P1 | 显式 `database.mode`（D5） |
| R6 | 前端启动屏把 503 当错误页，闪失败 | P1 | 启动屏只认 `status=starting`；`ready` 才放行，其余走既有错误态 |
| R7 | 包体翻倍（68→约 120MB） | P2 | 裁开发件（include/lib/pgxs、非必需 contrib）；保留许可证文件 |

## 5. 量化声明（2026-12-01 树莓派 5 实测回填；2026-12-03 补关窗预算与 Windows 冒烟）

实测环境：Raspberry Pi 5 / Debian 13 arm64，系统盘 SD 卡，PG 18.7（theseus aarch64）+ pgvector 0.8.7，其他会话同时在跑（负载非空载）。

| 指标 | 目标 | 实测 |
| --- | --- | --- |
| 首启 initdb | ≤ 45s | **28.8s**（SD 卡；调研估的 5–20s 偏乐观） |
| 首启整条到 ready | ≤ 45s | **32.1s**（initdb 28.8s + 建扩展/建库 + 迁移 2.8s） |
| 日常启动整条到 ready | ≤ 12s | **8.5s**（其中 automigrate 7.1s、migrate 1ms、db-connect 5ms） |
| 数据目录初始体量 | ≤ 100MiB | **48MiB** |
| 关停（HTTP 受理 → 进程退出） | ≤ 20s | **5.6s**（含 HTTP 关停 5s 与 fast 停库） |
| 关窗最坏预算（边车各步上限 + 停库） | < 壳的关窗等待 | **72s < 90s**（2026-12-03 定稿：HTTP 5 + repair 10 + 调度器 30 + workers 10 + fast 12 + immediate 5；壳原等 30s，review R-27 改 90s） |
| Windows 包内库首启 → 关窗（CI 冒烟） | 无残留、退出码 0 | **通过**（2026-12-03，run 47092719068；按 `postmaster.pid` 断言归属与端口释放） |
| Windows 包体积 | ≤ 130MB | **129.0MB**（pgsql 制品裁剪后 61.0MB） |

> 两个待观察点：① `automigrate` 在**空库首启**只要 1.4s，但在**已有 schema 的复启**要 7.1s——它是日常启动的大头，正好对应「AutoMigrate 快路径」待办；② 首启成本几乎全在 initdb，SSD 上会明显更低（未实测）。

## 6. 待验证（实现前/中必须回答）

1. Windows + PG18 + MSVC 编 pgvector：能否一次成功？产物能否 `CREATE EXTENSION` 并被 `vector(1536)` 列使用？
2. theseus 包是否含 `createdb`/`psql`（不重要，缺失则用 SQL 建库——设计已按 SQL 走）。
3. 树莓派 Linux ARM64 真跑：initdb 时长、ready 时长、数据目录体量。
4. `pg_ctl stop -m fast -w` 在 Windows 子进程模型下的行为（是否等待、返回码语义）。
5. 前端启动屏与既有 `api` store 的错误处理如何衔接（读 `front/app` 现状后定）。
