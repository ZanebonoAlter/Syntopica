# embedded-postgres-runtime 设计图

> 回答的问题：包里的数据库从哪来、怎么起、起了以后谁来关、关不掉或被强杀之后下一次怎么办；以及这条链上壳、边车、前端各自在哪一步出手。决策正文见 `design.md`，图不替代 Decision 三行。

## 图 1：本地库的生命周期（含失败分支）

这张图回答什么问题：第一次启动和以后每次启动走的是不是同一条路；残留的 postmaster 什么时候接管、什么时候拒绝；失败以后数据目录还在不在。

```mermaid
stateDiagram-v2
    state "无数据目录" as fresh
    state "初始化中（initdb）" as initdb
    state "启动中" as starting
    state "残留检查（postmaster.pid）" as recover
    state "端口绑定与就绪" as binding
    state "建库 / 建扩展 / 迁移" as migrating
    state "运行中" as running
    state "已停止" as stopped
    state "失败（保留现场）" as failed

    [*] --> fresh
    fresh --> initdb: 首启：写 pgpass，跑 initdb
    initdb --> starting: PG_VERSION 落盘
    fresh --> starting: 复启：数据目录已在，不再初始化
    starting --> recover
    recover --> binding: 没有 pid 文件
    recover --> binding: PID 已经死了，删掉 pid 文件
    recover --> binding: 是本包的残留 postmaster，接管并 immediate 停掉
    recover --> failed: PID 活着但不是本包的 postgres，拒绝处理
    binding --> binding: 端口被占，换一个候选（最多 5 个）
    binding --> migrating: 连接轮询通过
    binding --> failed: 起不来或就绪超时，只停自己拉起的那一份
    migrating --> running
    running --> stopped: 关窗：fast 12s，没停住再 immediate 5s
    running --> recover: 壳或边车被强杀后重开
    stopped --> starting: 下次启动
    failed --> [*]: 报错并给出日志路径，数据目录原样保留
```

看图要点：

- 「拿数据根锁」在 `启动中` 的最前面，第二个边车到这里就失败，不会把别人正在用的库当成残留。
- 只有「本包残留 postmaster」这一条分支会主动停库；其余分支要么删一个过期文件，要么直接失败退出（R-26）。

## 图 2：首启时序（壳、边车、前端、PostgreSQL）

这张图回答什么问题：窗口什么时候出来、启动屏靠什么显示进度、`listening` 到 `ready` 之间边车在做什么。

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant S as 壳（Tauri）
    participant B as sidecar（Go server）
    participant W as 前端页面
    participant PG as PostgreSQL（包内）
    U->>S: 双击启动（--local）
    S->>S: 建隐藏窗口
    S->>B: spawn（127.0.0.1:0，DATABASE_MODE=embedded，父进程号）
    B->>B: 定位 pgsql 与数据目录，打开边车日志，建就绪门路由
    B-->>S: stage 事件（带 log_path，先让壳知道日志在哪）
    B->>B: net.Listen + Serve
    B-->>S: listening 事件
    S->>W: navigate(127.0.0.1:N)，页面加载完揭窗
    W->>B: GET /health（轮询）
    B-->>W: 503，status=starting，stage=pg_initdb
    W->>W: 启动屏「正在准备本地数据库」
    B->>B: 拿数据根锁（第二个实例到这里失败）
    B->>PG: 首启 initdb（口令走 pwfile）/ 复启则做残留检查
    B-->>S: stage=pg_start
    B->>PG: 起库（随机端口候选；Windows 经 pg_ctl）
    B-->>S: stage=pg_database
    B->>PG: CREATE DATABASE，CREATE EXTENSION vector
    B->>B: 连业务库，迁移（版本化迁移 + AutoMigrate）
    B-->>S: stage=migrate
    B->>B: 域初始化，运行时启动，置 ready
    B-->>S: ready 事件
    B-->>W: 200，status=ready（下一轮轮询）
    W->>W: 从启动屏进入应用，不重新加载页面
```

看图要点：

- 壳在 `listening` 就导航，不等 `ready`；进度全靠前端轮询 `/health`，所以未就绪期页面和静态资源要放行（`/api` 与写请求仍是 503）。
- 每条 `stage` 事件都会重置壳的 60 秒空闲计时；同一阶段超过 15 秒会重复发一次，initdb 慢也不会被误判卡死。

## 图 3：关窗时序与时间预算

这张图回答什么问题：关窗以后谁先退、每一步最多等多久、壳什么时候才会强杀。

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant S as 壳
    participant B as sidecar（Go server）
    participant PG as PostgreSQL
    U->>S: 关窗
    S->>S: prevent_close，隐藏窗口
    S->>B: POST /admin/shutdown（5 秒超时）
    B-->>S: 200 {"accepted":true}
    B->>B: shutdown start
    B->>B: HTTP 排空 ≤5s，修复任务 ≤10s，调度器 StopAll ≤30s，workers ≤10s
    B->>B: 关连接池
    B->>PG: pg_ctl stop -m fast（≤12s）
    alt fast 没停住
        B->>PG: pg_ctl stop -m immediate（≤5s）
    end
    B->>B: shutdown done，退出码 0
    S->>S: 等进程退出（≤90s，超时才强杀进程组），app.exit
```

看图要点：

- 边车各步都有上限，最坏 5 + 10 + 30 + 10 + 12 + 5 = 72 秒；壳等 90 秒，保证边车走到「停库」之前不会被壳杀掉（R-27）。
- 先关连接池再停库，避免有连接挂着让 fast 停不下来。
