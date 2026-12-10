<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: full(这个 change 有必须遵守的排查顺序和触发条件——压力多大才留快照、巡检发现哪种容器才清理、清理为什么必须分批；还有一条「先补归因、别急着调参数」的顺序约束，光看文字容易漏) -->
<!-- constraint-domains: scheduler, ai-summary -->

## Why

2026-12-10 00:12–00:34，树莓派整机僵死 8 分钟，随后硬重启（journald 没持久化，机器自己活不过来，最后是人工断电）。

**先说结论，因为它和我们最初的猜测不一样**：

> **卡住的不是「写吞吐打满」，是这张 SD 卡每次 IO 的延迟整体坏了 10 倍**——同样的请求量，每次 IO 从 12ms 变成 130~143ms，全机 8~10 个进程堵在 D 状态。而把它推过临界点的，是**崩溃前 16 分钟里灌进去的 1.8GB WAL**（正常速率的 218 倍）。**这 1.8GB 是谁写的，现在查不到**——这正是本 change 要补的第一个能力。

### 证据一：内存能排除，坏的是「每次 IO 有多慢」

| 时刻 | 每次 IO 耗时 | 磁盘繁忙度 | iowait | D 状态进程 | 可用内存 |
| --- | --- | --- | --- | --- | --- |
| 22:00–22:35（平静） | 4.4 ms | 12.0% | — | 0.2 | — |
| 23:00–23:35（没出事） | 7.1 ms | 25.4% | 1.4% | 0.9 | — |
| **00:00–00:25（事故）** | **36.2 ms（峰值 143.2）** | **28.9%（峰值 97.9%）** | **12.9%（峰值 85.3%）** | **1.5（峰值 9.8）** | **4804 MB** |

关键读法：事故窗的 IOPS 只有 **6~8**（util 91% ÷ 每次 143ms）。**请求量根本没变多，是每个请求都变慢了**。而可用内存在事故全程 3.6~4.9GB，swap 用量从 928MB **降到** 707MB——不是内存不够，不是 swap 抖动（swap 还在 zram 里，压根不落 SD 卡）。

### 证据二：`write=309s` 是 PostgreSQL 的匀速节流，不是卡顿证据

原记录里那两条「checkpoint 写盘 309s / 312s」被当成了主证据，**这是误读**。把 11-25 以来全部 3737 次 checkpoint 拉出来看：

| 字段 | p50 | p90 | p99 | 说明 |
| --- | --- | --- | --- | --- |
| `write=` | **11.6 s** | **269.6 s** | 283.7 s | 270s ≈ `checkpoint_timeout(5min) × completion_target(0.9)`，是**摊平窗口**，历史上出现过上千次 |
| `sync=` | 0.010 s | 0.17 s | 11.26 s | 事故那条 `sync=9.46s` 落在 98.6 分位 |

`write=270s` 且 `sync=0.01s` 的历史例子一大把（如 12-04 09:22 `write=270.0 sync=0.060`）——那说明**写得很好**，只是按设计慢慢写。反过来，真正的坏证据是这些：**49 次 checkpoint 明明只写了不到 30 秒，fsync 却花了 2 秒以上**，最极端的 12-01 21:48 只写了 **89 个缓冲区（712KB）、11 个文件**，`sync` 花了 **10.66 秒**——折算**每次 fsync 约 970ms**。

这条结论很重要，它直接决定了不该做什么：**缩小 checkpoint 体积换不来等比例收益**，因为慢在 fsync 次数上，不在数据量上。

### 证据三：那晚唯一异常的是 16 分钟 1.8GB 的 WAL 洪峰

用 WAL 的 LSN 差值实测（不受日志解析影响）：

| 区间 | WAL 增量 | 速率 |
| --- | --- | --- |
| 00:12:52 → 00:22:46 | 868.9 MB / 594s | **1.46 MB/s** |
| 00:22:46 → 00:28:30 | 933.3 MB / 343s | **2.72 MB/s** |
| 崩溃重启后到现在（28,632s） | 253.1 MB | **8.8 KB/s** |

合计 **1.80GB / 16 分钟，是常态的 218 倍**。两次 checkpoint 合计写脏 1.1GB（≈138k 页），在 16 天日志里排第 2、第 3 大。而且 **16 天里纯 `wal` 触发的 checkpoint 只出现过 1 次，就是那晚**（触发原因分布：`time` 3711 次 / `end-of-recovery` 20 / `wal time` 5 / **`wal` 1**）。

**这 1.1GB 是实打实被改过的页，不是日志噪音。** 但有据可查的排除项已经把应用侧排空了：事故窗 **0 次** embedding 写入、非慢查询日志只有 **93 行**、`build`/`pnpm`/`ryuk` 的 IO 全是 **0**、没有任何额外容器。

**autovacuum 不能算排除**（这里是本 change 一度写错的地方，已被 review 抓出）：当时 `log_autovacuum_min_duration` 是 **10 分钟**，所以**短于 10 分钟的轮次不会留痕迹**——一次 16 分钟的事件完全可以由两轮 8 分钟的 vacuum 拼成，日志里同样是 0 条。准确的说法是：**未见达到旧阈值的记录，但 autovacuum 仍在候选名单上**。这也是本 change 把阈值收到 10 秒的理由。

### 证据四：三张表已经在「越用越贵」的路上

| 表 | 现状 | 问题 |
| --- | --- | --- |
| `otel_spans` | heap **647MB** / 667,945 行 / 单行约 **970B** | 每条 SQL 都把**完整语句文本**写进 span，`db.statement` 无截断；慢查询里那种几百个 id 的 `IN (...)` 一条就是几 KB |
| `topic_tag_embeddings` | TOAST **686MB**，活数据只有 **373MB** | **1.8 倍膨胀**，而且 `autovacuum_count=0`——autovacuum 从来没用在这张表上 |
| `semantic_labels` | TOAST **1.03GB** | 同上量级 |

背景扫描每碰一遍就是 1GB 级随机读；页越脏越散，checkpoint 的 fsync 次数和 WAL 全页镜像就越多。**这是一条正反馈：越膨胀 → 越贵 → 越容易在洪峰时崩。**

### 证据五：卡的退化早于洪峰（方向存疑，不能当因果结论）

checkpoint 时间线把因果又扭了一次：

| 时刻 | 触发 | 写了多少 | `write=` | 折算速率 |
| --- | --- | --- | --- | --- |
| 00:02:59 | time | **141 buffers（1.1MB）** | **14.4s** | 78 KB/s |
| 00:08:27 | time | **428 buffers（3.4MB）** | **43.1s** | 80 KB/s |
| 00:12:52 | time | 80 buffers | 8.0s | — |
| 00:16:27 | **wal** | 70,534 buffers | 309s | 1.78 MB/s |
| 00:36:53（重启后） | recovery | 77,759 buffers（607MB） | 115.8s | **5.2 MB/s** |

**00:02 时卡已经在以 80KB/s 龟速写盘**（同期 iowait 已超 60%），比洪峰早 14 分钟——所以「洪峰导致变慢」**缺少证据支持**（但反过来「变慢导致洪峰」也没证据，两者更可能是同一原因的两个表现）。重启后空载时同一张卡写 607MB 只要 116 秒（**5.2MB/s**，约标称 8MB/s 的 2/3），这说明重启后那一刻顺序写能力正常，**但不能据此断言「卡没坏」**——它只证明那个时点、那种负载下没问题。

注：00:02 的 80KB/s 是用 `write=` 与写入字节量折算的，而 `write=` 本身含节流成分（见证据二），所以这个数值只能当**量级参考**，不能当精确的设备服务速率。

这就把局面说清楚了：**写者未知、初始诱因也未知**。不是分析不够，是数据没被记下来——所以本 change 的第一优先级是让大家下次查得清。

### 证据六：顺手定死两个误判

**（1）不是 testcontainers。** 事故窗内没有任何测试容器。现有 8 个游离的 `pgvector` 容器创建时间是 **01:12–02:05（崩溃之后）**，另有 4 个 `Created` 状态的从未启动。但这里暴露了一个**真问题**：这 8 个是**运行中**的，而现有清理脚本只挑 `status=exited` 的 testcontainers——**「跑着但没人管」这一类从来没被覆盖**。

**（2）journald 的持久化一直是假的。** 12-05 那支加固脚本写了 `Storage=persistent`，验证只看「`system.journal` 文件在不在」。实际根因是树莓派系统自带的 deb 包 `raspberrypi-sys-mods` 放了一个 `/usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf`，内容是 **`Storage=volatile`**，解析顺序上压过了 `/etc/systemd/journald.conf`。所以本次崩溃前 16 分钟的内核日志**一个字都没有**，`journalctl --list-boots` 只有当前一轮。

### 证据七：那条 484 秒的查询是受害者，不是元凶

原记录把 `preference_profile_update` 的 484 秒向量查询当成主因之一，**这个判断也撤掉**。实测：它一次只取 **487 行、约 5MB** 数据（平均每行 10,244 字节），484 秒折算下来是 **10KB/s**，对应约 **3000 次随机 TOAST 读 × 160ms**——完全符合「每次 IO 160ms」的宏观画像。同期对照窗里同一查询最慢只有 22.4 秒。

也就是说：**它是被卡的那一方。** 按原计划去改它的取数路径，对防僵死没有实质收益（而且 `pgvector 0.8.3` 连「向量 × 标量」运算符都没有，PG 侧加权聚合根本写不出来）。本 change 因此**不做**这项改造，只在 design 里记为已知限制与后续可选项。

## What Changes

**一句话：先让自己有能力查清「谁写了那 1.8GB」，再把已知会放大它的成本压下去，最后加巡检在下次来临前预警。**

1. **补归因能力（最高优先，因为它是唯一能治本的入口）**
   - PostgreSQL 侧打开 `track_io_timing`、把 `log_autovacuum_min_duration` 从当前的 **10 分钟收紧到 10 秒**、并启用 `pg_stat_statements`——下次洪峰能直接答「谁写的」。
   - 巡检脚本的 `--snapshot` 模式在压力越线时留存现场：`pg_stat_wal` 增量、`pg_stat_activity`（含 wait_event）、checkpoint 进度、D 状态进程清单、`/proc/diskstats` 增量、autovacuum 进度。**快照必须由外部触发**，不能只靠 netdata（它这次在最关键的 11 分钟里断档了）。
2. **`otel_spans` 瘦身**：`db.statement` 截断到 512 字符；保留期从硬编码 7 天改为可配、默认 3 天、上限 30 天；删除改分批（单批 5000 行、批间 2s、总时长有上限）。
3. **表卫生**：对三张膨胀表做一次受控 `VACUUM (ANALYZE)`，并查明 `topic_tag_embeddings` 为什么 `autovacuum_count=0`；把「膨胀率」纳入每日巡检输出。
4. **巡检 + 定时器**：每日检查磁盘水位 / WAL 目录体积 / 表膨胀 / **testcontainers 泄漏（含运行中无主的）** / journald 生效状态；配套 `.smoke.sh`。
5. **journald 真修**：放一个文件名排序靠后的 drop-in（`99-*.conf`）压回 `Storage=persistent`，判据改成「重启后 `journalctl --list-boots` 能看到上一轮」。**需 sudo，一步人工。**
6. **事故档案**：新增本次复盘，写清与 12-05 的异同（同是 IO 僵死，但诱因不同、这次写者是谜）。

**明确不做的（都写了理由，避免下次又绕回来）**：

| 不做 | 理由（数据） |
| --- | --- |
| 调小 `max_wal_size` 1GB → 256MB | 可查窗口内触发记录为 **97 次 `time` + 1 次 `requested`**（无 `wal` 触发），WAL 8.8KB/s，装满 1GB 要 33 小时——常态下作用有限；历史上有「712KB / 11 个文件却 `sync=10.66s`」的样本，说明文件少也能很慢，所以「体积变小→按比例变快」不成立；洪峰期缩到 256MB 会让热点页在 `full_page_writes=on` 下被反复整页写，**WAL 总量可能反而上升**（机制风险，未复现） |
| `synchronous_commit=off` | 用持久性换延迟。这次是硬重启，关闭后最近若干事务会丢（正文、偏好向量都在其中）。卡慢是硬件问题，不能拿数据安全抵 |
| 改 `preference_profile_update` 取数路径 | 见证据六：5MB 数据 / 484s 是受害者；PG 侧加权聚合无运算符支持；真改要动表结构或引入缓存状态 |
| 动 `shared_buffers` | 1GB 是 2026-11-25 为 HNSW 索引驻留验收过的值（冷读 278ms → 热读 5~13ms），改它要整套重测 |
| 迁库到 NVMe/USB SSD | 本机只有 SD 卡，属硬件采购，不是 change |
| 动业务表（`articles` / `semantic_labels` / `ai_embedding_cache`）保留策略 | 业务红线，另案 |

## Capabilities

### New Capabilities

- `sd-card-io-guard`: 树莓派 SD 卡 IO 红线与取证能力——以「每次 IO 服务时间」为红线量（不是写吞吐）、洪峰归因所需的最小可观测集、压力越线时的现场快照、磁盘/膨胀/容器泄漏的每日巡检、journald 持久化的生效判据。

### Modified Capabilities

- `otel-business-tracing`: `db.statement` 必须截断存储；`otel_spans` 保留期可配且有上限（默认 3 天）。
- `log-cleanup`: 大表删除必须分批，批间让行，单次作业总时长有上限。

## Impact

- **数据库参数**（`docker-compose.pg.yml` 的 `command:` 段，改后需 recreate 容器）：新增 `track_io_timing=on`、`log_autovacuum_min_duration=10s`、`pg_stat_statements` 进 `shared_preload_libraries`。
- **后端 Go**：
  - `backend-go/internal/platform/tracing/gorm_plugin.go`（`:116-118` SQL 截断）
  - `backend-go/internal/platform/tracing/config.go` + `internal/platform/config/config.go` + `cmd/server/main.go:237-243` + `internal/admin/scheduler/job_log_cleanup.go:20`（保留期接线，四处联动）
  - `backend-go/internal/admin/scheduler/job_log_cleanup.go:20-35`（分批删除，**不碰同文件里 `add-feed-auto-translate` 的 `translation_jobs` 段**）
- **脚本 / 运维**：新增 `scripts/harness/sd-card-io-guard.sh`（+ `.smoke.sh`）；`scripts/harness/systemd/` 下新增 user service + timer（照 `syntopica-browser-leak-guard` 的写法）。
- **系统配置（需 sudo，一步人工）**：`/etc/systemd/journald.conf.d/99-persistent-storage.conf` 新增。
- **文档**：`docs/reference/deployment.md`（树莓派存储约束 + 参数表 + 顺手修 `shared_buffers=512MB` 的陈旧值）、`docs/reference/configuration.md`（保留期可配 + 修「retention 7 天」的假描述）、`docs/reference/standard/backend/`（IO 红线小节）、`docs/experience/`（本次复盘）。
- **规格**：新增 `openspec/specs/sd-card-io-guard/`；改 `otel-business-tracing`、`log-cleanup`。
- **不碰**：前端任何文件、数据库 schema（不加列不改表、不新增迁移）、偏好画像算法与取数、业务表保留策略。
- **部署后影响**：用户可见行为**不变**（无 UI 变化）。运维侧：postgres 容器需 recreate 一次（参数变更，约 10 秒连接抖动）；`otel_spans` 会显著变小（保留期 7→3 天 + 截断，历史存量需一次受控清理）；新增每日巡检 timer（只读 + 清理泄漏测试容器，不碰生产库）。
- **回滚**：参数改动回滚 = 改回 `docker-compose.pg.yml` 再 recreate；`otel_spans` 截断与保留期回滚 = 改配置（保留期）或回退插件改动（截断），无数据迁移成本（被裁掉的只是历史 span 的语句文本）。
