<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- diagrams: full(本地库的生命周期是一条有状态、有失败分支的链：首启 initdb、复用已有数据目录、端口被占换端口、残留 postmaster 恢复、正常停与强杀后恢复；另有一条从 shell 到 ready 的启动时序。) -->
<!-- constraint-domains: scheduler -->

## Why

S0 已经证明「壳能把 Go 后端拉起来、关得干净」，但那个冒烟包借的是外部库：用户得先知道数据库在哪台机器、手输 IP。用户 2026-11-30 明确否决了这个形态——**一键启动不该问这个，设计以体验为主**。

目标形态是「下载、解压、双击，出窗口」：数据库必须随包走，首启自己初始化，之后不再打扰用户。

## What Changes

- **包内自带 PostgreSQL 18.7**（theseus-rs 预编译，与生产容器同大版本）+ **pgvector 0.8.7**（CI 用 PGXS / MSVC 编译），随桌面包发布。
- **Go sidecar 托管本地库**：定位二进制 → 首启 `initdb` → 随机环回端口启动 → 建库 → 走既有迁移（`CREATE EXTENSION vector` 已在 20260403_0001）。关停时在既有四步序列之后优雅停 PG。
- **`DATABASE_DSN` 显式设置时行为不变**（服务器装法、测试、逃生口都用它）；未设置时自动启用包内库，不再需要任何数据库参数。
- **数据与日志落用户目录**：Windows `%LOCALAPPDATA%\Syntopica\`，Unix `~/.syntopica/`，`SYNTOPICA_DATA_DIR` 可覆盖；`pgdata/`、`logs/` 分开放。
- **首启有进度、失败有话说**：壳在 `listening` 后导航揭窗，前端在初始化期间显示「正在准备本地数据库」，就绪后直接进入应用；起不来时给出缺失文件、日志路径与原因。启动超时从固定 60 秒改为**按阶段续期**。
- **删除启动脚本，壳自动进本地模式**：解压后双击即出窗口，不再询问数据库地址。

## Impact

- 能力：新增 `embedded-postgres-runtime`；修改 `desktop-shell`（本地启动零配置 + 首启进度 + 超时续期）；修改 `sidecar-process-contract`（新增 `stage` 事件供进度使用）。
- 代码：新增 Go 包（PG 二进制定位 / 数据目录 / initdb / 起停 / 残留恢复）；`cmd/server/main.go` 启动序列前置「确保本地库」；`desktop/shell` 去掉数据库询问、加进度页与超时续期；`desktop/launcher` 删除。
- 打包：CI 新增「下载 PG + 编译 pgvector + 收集 VC 运行库」步骤；包从 68MB 涨到约 115–120MB。
- 文档：`docs/reference/configuration.md`、`deployment.md`、`architecture/runtime.md`、`desktop/README.md`。

## 明确不做

- **不动 `testutil`**：182 个 `_test.go` 依赖它的 testcontainers 建库路径，换来源收益为零、风险极高。
- **不做 AutoMigrate 快路径**（S0 实测 ready≈4.8s，automigrate≈4.7s）——另开 change，别和「换数据库来源」混在一起。
- **不做 Windows Job Object**——壳被结束时靠 stdin 管道让边车自行优雅关停；若边车自身被强杀，S1 对 PG 用「启动前检测残留 `postmaster.pid` → `immediate` 停 → 重启」兜底。
- **不做数据目录备份/迁移界面**（FR-G4 后续切片）。
- **不改 docker-compose 装法**：服务器上继续用容器 PG。

## 部署后影响

- **桌面用户**：首次双击会多花 5–30 秒（initdb + 迁移），看到「正在准备本地数据库」；之后每次启动只多 1 秒左右。数据从「别处的库」变成「自己机器上的库」，不再依赖局域网里那台机器。
- **服务器装法不受影响**：只要 `DATABASE_DSN` 还在（或 `configs/config.yaml` 里写死），就走外部库，行为和现在完全一致。
- **已有数据不迁移**：本地库是全新的空库，用户需要重新导入订阅（S2 的内置 OPML 正是为此准备的）。桌面端读不到服务器上的旧数据——这是刻意取舍：S1 只解决「库从哪来」，跨机的数据搬迁另开。
- **需要用户操作**：无。老冒烟包的 `local.settings.json` 会被忽略（不再有询问），可直接删。
