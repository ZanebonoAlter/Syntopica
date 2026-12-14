## Context

2026-12-10 00:12–00:34 树莓派整机僵死。本 change 的每条决策都由取证数据决定，故先固定事实（完整取证见 `explore-findings.md`，proposal「Why」是给人读的版本）：

| 事实 | 数值 | 来源 |
| --- | --- | --- |
| **每次 IO 服务时间**（事故窗中位 / 峰值） | 36.2ms / **143.2ms** | netdata `disk_svctm` mmcblk0 |
| 同上（对照窗 23:00 / 22:00 中位；现测） | 7.1ms / 4.4ms / **~12ms** | 同上 + `/proc/diskstats` 20s 自测 |
| 事故窗 IOPS | **6~8**（util 91% ÷ svctm 143ms） | 同上 |
| 磁盘繁忙度（事故中位 / 峰值；对照窗中位） | 28.9% / 97.9% / 25.4% | netdata `disk_util` |
| iowait 峰值 / D 状态进程峰值 | 85.3% / **9.8** | netdata `system.cpu.iowait` / `system.processes_state` |
| 可用内存（事故全程） | **3645→4804 MB（富余）** | netdata `mem.available` |
| swap 用量（事故窗） | 928→**707 MB（在降）**，且是 zram | netdata `mem.swap` + `swapon --show` |
| checkpoint `write=` p50 / p90 / 事故值 | 11.6s / **269.6s** / 308.98s、311.85s | 3737 次 checkpoint 全量日志 |
| checkpoint `sync=` p99 / 事故值 / 极端例 | 11.26s / **9.46s** / 712KB 写却 sync 10.66s | 同上（每次 fsync ≈970ms） |
| **WAL 洪峰** | **1.80GB / 16 分钟**（1.46→2.72 MB/s） | WAL LSN 差值 |
| **卡的退化早于洪峰** | 00:02:59 仅写 141 buffers（1.1MB）却 `write=14.4s`（78KB/s）；00:08:27 写 428 buffers 用了 43.1s（80KB/s） | `docker logs` checkpoint 行 |
| **空载时卡可达 5.2MB/s** | 重启后 end-of-recovery checkpoint：607MB / 115.8s | 同上 |
| autovacuum 是否参与洪峰 | **否**（事故窗 0 条记录；当前阈值 10 分钟，超时必留痕） | `docker logs syntopica-postgres` |
| WAL 常态速率 / 洪峰倍数 | 8.8 KB/s / **218 倍** | `pg_stat_wal`（reset 后 28,632s） |
| 16 天内纯 `wal` 触发 checkpoint 次数 | **1（就是那晚）** | 触发分布 time 3711 / end-of-recovery 20 / wal time 5 / **wal 1** |
| 两次 checkpoint 写脏量 | 551MB + 550MB（≈138k 页） | 同上 |
| `otel_spans` | heap **647MB** / 667,945 行 / ~970B/行 | `pg_total_relation_size` + `pg_stat_user_tables` |
| `topic_tag_embeddings` 膨胀 | TOAST **686MB** / 活数据 **373MB** = 1.8x，`autovacuum_count=0` | 同上 |
| `semantic_labels` TOAST | **1.03GB** | 同上 |
| 那条 484s 查询的真实体量 | 487 行 × 10,244B = **5.0MB**，有效 10KB/s ≈ 3000 次随机 TOAST 读 × 160ms | app.log + 列宽实测 |
| 游离 testcontainers 容器 | 8 个 **running**（创建于崩溃后 01:12–02:05）+ 4 个 created | `docker ps -a` |

**代码侧现状**（子线程 explore 定位，`file:symbol` 精确到行，已在 `explore-findings.md` 落盘）：

| 位置 | 现状 | 与本 change 的关系 |
| --- | --- | --- |
| `tracing/gorm_plugin.go:116-118` | `db.statement` = 完整 SQL 文本，**无截断** | 647MB 表的主因 |
| `tracing/gorm_plugin.go:85-88`、`:101-103` | 跳过判定只比 `Statement.Table`，`Exec`/`Raw` 不填该字段 | raw DELETE 会被 trace（量级 ~1 行/轮，可忽略，但仍应覆盖） |
| `admin/scheduler/job_log_cleanup.go:20` | `AddDate(0,0,-7)` 硬编码；`tracing.Config.RetentionDays` 全仓零消费 | 保留期可配化落点 |
| `admin/scheduler/job_log_cleanup.go:31` | 单条无分批 DELETE | 分批删除落点 |
| `tracing/config.go:3-21` | 9 个字段，其中 `Enabled`/`TableName`/`RetentionDays`/`FlushInterval` **死字段** | 保留期接线要跨 4 文件 |
| `cmd/server/main.go:237-243` | 只从 `config.AppConfig.Tracing` 拷 3 个字段（`config.go:121-125`） | 同上 |
| `docker-compose.pg.yml:22-52` | 未设 `max_wal_size`/`checkpoint_timeout`/`completion_target`/`track_io_timing` | 归因参数落点 |
| `~/pi-maintenance/02-cleanup-leaked-containers.sh:78` | 只挑 `status=exited --filter label=org.testcontainers=true` | **运行中的泄漏容器永不入选**（现网 8 个正是这类） |
| `/usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf` | `Storage=volatile`（deb 包 `raspberrypi-sys-mods`） | 压过 `/etc/systemd/journald.conf` 的 `persistent` |

## Goals / Non-Goals

**Goals:**

1. **让下一次洪峰查得清**——`track_io_timing` + autovacuum 留痕 + 语句级统计就位，洪峰发生后能答出「谁写的 1.8GB」。
2. **把已知会放大成本的东西压下去**——`otel_spans` 瘦身（截断 + 保留 7→3 天 + 分批删）、三张膨胀表恢复正常体积。
3. **越线时自动留现场**——以「每次 IO 服务时间」为红线的巡检，越线即留快照（不依赖会在僵死时断档的 netdata）。
4. **泄漏容器不漏网**——覆盖「运行中但已无主」这一类（现网 8 个就是这类）。
5. **日志能跨重启查到**——journald 的 `persistent` 真正生效。

**Non-Goals:**

| 不做 | 数据依据 |
| --- | --- |
| 调 `max_wal_size` | 可查窗口内 checkpoint 触发为 **97 次 `time` + 1 次 `requested`**（无 `wal` 触发）、WAL 8.8KB/s（装满 1GB 要 33 小时）→ 常态下基本不起作用；无充分理由此时调小（FPI 反增是风险机制，未复现） |
| `synchronous_commit=off` | 用持久性换延迟；本次是硬重启，关闭后最近事务会丢 |
| 改 `preference_profile_update` 取数 | 5MB / 484s 是受害者；pgvector 0.8.3 **无 `vector * numeric` 运算符**（实测报错），PG 侧加权聚合写不出来；真改需动表结构或引入缓存状态 |
| 动 `shared_buffers` | 1GB 是为 HNSW 索引驻留验收过的值（冷读 278ms → 热读 5~13ms），改要整套重测 |
| 迁库到 NVMe/USB SSD | 硬件采购，非 change |
| 动业务表保留策略 | 业务红线，另案 |
| 自动 `VACUUM FULL` | 会锁表，必须人工挑时间；本 change 只报告膨胀率并做一次受控 `VACUUM (ANALYZE)` |

## Decisions

### D1. IO 红线的量取「每次 IO 服务时间」，双阈值 40ms / 100ms（首版暂定值）

- **结论**：巡检以 `/proc/diskstats` 的 `(读+写服务时间增量) ÷ 完成 IO 次数` 为红线主量；告警档 40ms、阻断档 100ms（**首版暂定，待用脚本自身同窗口样本校准**）；输出必须与 IOPS/完成率/队列深度并列。
- **落点**：`scripts/harness/sd-card-io-guard.sh`（任务 3.1）。
- **取舍**：被否方案 A = 「用写吞吐（MB/s）作红线」——事故时磁盘繁忙度只有 28.9%、总带宽远低于 8MB/s 上限，**用吞吐会判为正常**，与事实相反。被否方案 B = 「用 iowait 作红线」——iowait 是 CPU 视角的合成量，zram 换页也计入 wa 但不落卡。选 per-IO 服务时间是因为它直接回答「每个请求等了多久」。**但要认清它的局限**：历史 `disk_svctm`（netdata）与脚本的 3 秒窗口不是同一量纲，不能直接互证；两个 IO 各 100ms 完全重叠时，繁忙度口径会得出 50ms、累计服务时间口径得出 100ms——所以 40/100 只是**首版阈值**，真正校准要用脚本跑出来的同口径样本，并且**低 IOPS 本身不构成「提交量没增加」的结论**（可能是积压）。

### D2. 归因三件套：`track_io_timing` + `log_autovacuum_min_duration=10s` + `pg_stat_statements`

- **结论**：`docker-compose.pg.yml` 的 postgres `command:` 段新增 `track_io_timing=on`、`log_autovacuum_min_duration=10s`（**当前值是 10 分钟，收紧到 10 秒**），并把 `pg_stat_statements` 加进 `shared_preload_libraries`（保留现有 `pg_prewarm`）；再 `CREATE EXTENSION IF NOT EXISTS pg_stat_statements`。
- **落点**：`docker-compose.pg.yml` 的 `command:` 段（任务 1.1）；扩展创建（任务 1.2）。
- **取舍**：阈值取 10s 而非 0——`0` 会记录**每一次** autovacuum（包括几十毫秒的小表），在树莓派上是可观的日志噪音；10s 足以覆盖大表扫（历史 169 条记录都是 `topic_tag_embeddings` 这类大表）。**注意：autovacuum 作为本次洪峰的候选并未被排除**——旧阈值 10 分钟下，短于 10 分钟的轮次同样不留日志，一次 16 分钟的事件可能由多轮短 vacuum 拼成，所以「事故窗 0 条记录」不能当排除证据；本项的价值正是把这个盲区堵上。被否方案 = 「只开 `track_io_timing` 不开 autovacuum 日志」——阈值不收紧就无法锁定/排除短轮次 autovacuum。`pg_stat_statements` 的代价是一点共享内存（默认 5000 条），相对收益可忽略。

### D3. **明确不调** checkpoint 与 WAL 体积参数

- **结论**：`max_wal_size`、`checkpoint_timeout`、`checkpoint_completion_target`、`synchronous_commit` 全部保持现状值，不做变更；把这条写成决策，阻止下次再「顺手调一下」。
- **落点**：无代码落点：由本 design 的 Non-Goals 表与任务 8.1 的文档小节承接，因为「不改」本身没有代码可改。
- **取舍**：数据支撑三条——① 可查窗口内 **97 次 `time` + 1 次 `requested`** 触发，WAL 8.8KB/s，装满 1GB 需 33 小时，缩到 256MB 在常态下作用有限；② 历史上有「712KB / 11 个文件却 `sync=10.66s`」的样本，说明**文件少也能很慢**，所以「缩小体积→按比例变快」不成立（这证的是延迟高，不是「慢一定在次数」）；③ 洪峰期热点页（`topic_tags.quality_score`、`scheduler_tasks` 每条 job 都刷）在更短间隔下会被反复整页写，`full_page_writes=on` 使 WAL 总量**可能上升**——这是机制上的风险，不是已复现的结论。**结论：无充分理由现在就改；真正的第一步是补归因、把写者查出来。**

### D4. `db.statement` 截断到 512 字符

- **结论**：在 `after` 回调写入前按 rune 截断到 512（先折叠连续空白），超长以 `…` 结尾。
- **落点**：`backend-go/internal/platform/tracing/gorm_plugin.go` 的 `truncateSQL` 与 `after` 中的 `db.statement` 属性设置（任务 2.1）。
- **取舍**：被否方案 A = 「降采样」——已 0.05，且父采样语义下已命中的 root 会带上全部子 span，整点批量作业仍成片落库，压不住突发。被否方案 B = 「只存语句指纹」——无法人工定位，且与既有 「`db.statement`（参数占位符化）」要求相悖。512 的依据：正常单表查询语句多在 100~300 字符内（截断后仍可定位操作与表），而异常膨胀源（几百 id 的 `IN`、批量 SET）动辄数千字符。

### D5. 保留期可配：默认 3 天、上限 30 天

- **结论**：`job_log_cleanup.go:20` 改为读 `tracing.Config.RetentionDays`；`tracing/config.go` 默认 3；`config.go` 加 `TracingConfig.RetentionDays` + viper 默认 + env 解析（`TRACE_RETENTION_DAYS`）；`main.go:237-243` 拷入；越界（≤0 或 >30）收敛到边界并 warn。
- **落点**：任务 2.4 列出四处文件。
- **取舍**：默认从 7 天降到 3 天——现网 647MB / 668k 行已经是「8 天没清干净」的状态（每日清理单条无分批，可能长期未成功）。被否方案 = 「保留期可配但默认仍 7 天」——7 天在 8.9KB/s 的 WAL 常态下不算贵，但清理一旦失败就会像现在这样堆到 647MB，3 天给了更短的失控窗口。上限 30 天防止把配置写成「永不清理」。

### D6. 清理分批：5000 行/批、批间 2s、总时长上限 10 分钟

- **结论**：`ai_call_logs` 与 `otel_spans` 的删除改为循环批删，每批 `LIMIT 5000`（用子查询选主键再删，避免 `DELETE ... LIMIT` 的方言与并发问题），每批独立提交，批间 `time.Sleep(2s)`，作业总耗时超过 10 分钟则停止并把剩余量写进结果。
- **落点**：`backend-go/internal/admin/scheduler/job_log_cleanup.go:20-35`（任务 2.3）。
- **取舍**：被否方案 A = 「`DELETE ... LIMIT n` 单语句循环」——**PostgreSQL 不支持 `DELETE ... LIMIT`**（限定行数只能用子查询选主键）；且批间让行仍要自己写。被否方案 B = 「`TRUNCATE`」——语义上是清全表，与「按时间过期」不符；虽在事务内可回滚，但拿表级锁、不可按行限定。被否方案 C = 「保持单条大 DELETE」——正是本次要消除的巨型写事务形态。总时长 10 分钟的取法：`log_cleanup` 间隔 24h、占位在其后的 job 不多，10 分钟足够清 300 万行（5000 行/批 × 120 批），同时给「树莓派上别让一个 job 长跑」留边界。

### D7. 巡检脚本放仓库内，接 systemd user timer，默认 dry-run 且定时器需人工启用

- **结论**：新增 `scripts/harness/sd-card-io-guard.sh`（+ `.smoke.sh`），参数与日志写法照 `scripts/harness/browser-leak-guard.sh`；user service + timer 放 `scripts/harness/systemd/`，每日一次；**默认 dry-run**，清理只在 `--apply` 时发生。**timer 不在安装即启用**：先 dry-run 验过、再 `enable --now`。
- **落点**：任务 3.1、3.6、3.7。
- **取舍**：被否方案 A = 「复用 `~/pi-maintenance/02-cleanup-leaked-containers.sh`」——它在仓库外，CI/门禁/归档流程看不见，也不随仓库分发；而且它只处理 `exited`，本次真问题是 8 个 `running` 的。被否方案 B = 「塞进 quality-gate 扩展」——门禁在每次会话结束都跑，删容器的动作放进去代价与风险都不匹配；每日 timer 才是对的节奏。默认 dry-run 是因为**误删容器的代价远高于一次巡检漏报**。

### D8. 容器泄漏判据：Compose 管理的不动、有 bind mount 的不动、running 只报不删

- **结论**（**含审查后的加强**）：候选 = 带 `org.testcontainers` 标签 ∧（`exited` ∨ `created` ∨（`running` ∧ 运行超龄）），**并同时满足**：不是 Compose 管理的容器（无 `com.docker.compose.*` 标签）、没有 bind mount、不是 reaper（`org.testcontainers.reaper=true` 或镜像含 `ryuk`）、名称不是 `syntopica-postgres`。`running` 的容器**默认只报告不删**，需 `--force-running` 显式开启；超龄用 `State.StartedAt` 而非 `Created`。
- **落点**：任务 3.2。
- **取舍**：被否方案 A = 「只清 exited（沿用现有脚本）」——现网 8 个 `running` 的永远不会被清，长期累积就是 12-05 那次的同款隐患。被否方案 B = 「清所有非生产容器」——会误伤。被否方案 C = 「只看标签就删」——**标签不是所有权证明**：一个挂着 testcontainers 标签、实际挂着生产 bind mount 的容器会被误杀，而 `docker rm -f -v` 会真的把它停掉。所以加三道身份校验（Compose 标签 / bind mount / reaper 标签），并且**身份不明时只报不删**。

### D9. journald 修复用文件名排序靠后的 drop-in，判据取合并后末值 + 上一轮 boot ID

- **结论**：新增 `/etc/systemd/journald.conf.d/99-persistent-storage.conf`（`[Journal]` + `Storage=persistent`），重启系统 journald 并 `journalctl --flush`；巡检**只认 `[Journal]` 段内的有效赋值**并取末值；跨重启判据不能只看「boot 数 ≥2」（那只证明有历史），而要**记住上一轮的 boot ID**（状态文件），下次运行时确认它仍在列表里。
- **落点**：系统配置一步（任务 4.1，**需 sudo，人工**）+ 验证（4.2）；断言在 `scripts/harness/sd-card-io-guard.sh`（任务 3.4）。
- **取舍**：被否方案 A = 「继续改 `/etc/systemd/journald.conf`」——正是它被 `/usr/lib` 下的 `40-rpi-volatile-storage.conf` 覆盖的，改它没用。被否方案 B = 「删掉/改名那个 deb 包文件」——包升级会还原，且脏化系统；用 99- 前缀的 drop-in 是 systemd 的标准覆盖手段。被否方案 C = 「重启 systemd-journald 就算修好」——重启会丢掉当前 boot 的易失日志，且掩盖根因；判据必须是「配置合并后末值 + 重启后能查到上一轮」两条。

### D10. 表卫生：先测量再决定，缩文件必须人工挑窗口

- **结论**：对三张大表测真实膨胀（`pgstattuple` 可用则用，否则 `pg_total_relation_size` 对比活数据），得出结论后**只做常规 `VACUUM (ANALYZE)`**；若要真正缩文件（`VACUUM FULL` / `pg_repack`）必须另开维护窗口、不进本 change 自动流程。
- **落点**：任务 5.1、5.2（运维动作，人工确认时间窗）。
- **取舍**：**先纠正一个误读**——`topic_tag_embeddings` 的 `autovacuum_count=0` 不是「autovacuum 从不碰它」，而是 `pg_stat_*` 在 00:35:04 重启清零后的自然结果；日志显示 autovacuum 平时就在扫这张表（169 条记录里大部分是它）。所以 1.8x TOAST 膨胀是**历史存量**，常规 VACUUM 只把空间标为可复用、**不缩文件**。被否方案 A = 「直接 `VACUUM FULL`」——拿排他锁，686MB TOAST 重建期间站点不可用，必须人工挑时间。被否方案 B = 「什么都不做」——`topic_tag_embeddings` 是业务表（Non-Goals 里不改保留策略），膨胀不处理会让每次随机读继续付 1.8 倍代价，但**是否需要付这个代价要先用 pgstattuple 确认膨胀是真的**（`pg_total_relation_size` 大不等于有活死元组）。

### D11. 明确延后：`preference_profile_update` 取数改造

- **结论**：本 change **不改**该 service。把「boundLRU 缓存已解析向量（key = tag_id + text_hash，容量上限）」与「半精度列」两个候选记入 design，留作后续独立 change。
- **落点**：无代码落点：由本 design 的 Non-Goals 表与任务 8.1 的文档小节承接，因为改动它会引入缓存失效与表结构问题、超出本 change 范围且边际收益接近零。
- **取舍**：它是受害者不是元凶（5MB 数据、484s 由 160ms/次的随机读造成）；PG 侧加权聚合在 pgvector 0.8.3 无运算符支持；缓存方案引入状态与失效逻辑（`text_hash` 变更要失效），在「不改算法口径」的红线下需要独立评审。**改它对本 change 目标的边际收益接近零，却带来真实的状态一致性风险。**

## 核心逻辑（伪代码）

### 分批删除（任务 2.3）

```
func batchedDelete(db, table, cutoffCol, cutoff, opts) (deleted int64, remaining int64, timedOut bool, err error)
    deadline := now() + opts.MaxDuration            // 10min
    for {
        if now() >= deadline:
            remaining = countExpired(table, cutoffCol, cutoff)   // 超时也给出剩余量
            return deleted, remaining, true, nil

        // 选 BatchSize+1 行：多出来那一行就是「还有下一批」的探测，
        // 避免「恰好一整批」时白等 2 秒（契约：单批完成无需等待）。
        ids := SELECT id FROM <table> WHERE <cutoffCol> < cutoff LIMIT opts.BatchSize+1
        if len(ids) == 0:
            return deleted, 0, false, nil             // 边界：空集合

        last := len(ids) <= opts.BatchSize
        // 单批也受 deadline 约束：剩余时间不足时按剩余预算缩小批，避免一个巨批拖穿总上限
        batch := min(len(ids), opts.BatchSize, budgetRows(opts, now(), deadline))
        if batch <= 0:
            remaining = countExpired(...); return deleted, remaining, true, nil

        n := DELETE FROM <table> WHERE id IN (ids[:batch])   // 单批独立事务
        deleted += n

        if last and n == len(ids):
            return deleted, 0, false, nil             // 掠完最后一批，不再等
        // sleep 也受 deadline 约束，不把总时长拖过上限
        sleep(min(opts.BatchInterval, timeLeft(deadline)))
    }
```

失败边界：任一批 DELETE 返回错误 → 立即返回已删数量与错误（沿用 fail-fast 语义，已提交批次不回滚）；调用方把 `deleted` / `remaining` / `timedOut` 都写进 `JobResult.Data`。

**算术校正**：5000 行/批、批间 2s，10 分钟的理论上限约 **120 批、60 万行**（不是 300 万）；即使 SQL 不耗时，2s/批 的让行本身就把批数压到 ≤300。这个量级对每日清理足够，但不要把它当「能清完任意存量」的承诺。

### 保留期解析（任务 2.4）

```
func resolveRetentionDays(cfg tracing.Config) int
    d := cfg.RetentionDays
    if d <= 0:                                    // 边界：未配置 / 非法
        warn("invalid retention, fallback to 3"); return 3
    if d > 30:                                    // 上限
        warn("retention exceeds cap, clamp to 30"); return 30
    return d
```

装配链：`tracing.DefaultConfig()` 给 3 → `config.go` SetDefault（viper key `tracing.retention_days`）+ env `TRACE_RETENTION_DAYS` 解析（越界 warn 并保留默认）→ `main.go` 拷入 `traceCfg.RetentionDays` → `job_log_cleanup.go` 调 `resolveRetentionDays`。**注意 `job_log_cleanup` 当前没有 tracing.Config 的注入路径**，需在装配处把解析结果存到一个包级可读位置或改为作业接收配置参数——实现时按最小侵入选择（见任务 2.4 备注）。

### 巡检主流程（任务 4.1~4.4）

```
func main(mode):
    io := sampleDiskstats(window=3s)              // {svctm_ms, iops, util}
    pressure := io.svctm_ms >= CRIT(100)

    if pressure or mode == snapshot:
        writeSnapshot(io, loadavg, memInfo,     // 含 swap
                      pg_stat_wal_delta,        // 两次采样差值 → WAL 速率
                      pg_stat_activity(summary),// 含 wait_event
                      checkpointProgress,
                      autovacuumProgress,
                      dstateProcs)              // ps -eo stat==D
    if io.svctm_ms >= WARN(40) and not pressure:
        report("每次 IO 变慢，请求量未增加", io)

    for each of [disk avail, wal dir size, table bloat]:
        if overThreshold: report(item, value, threshold)

    for each container in docker ps -a (label org.testcontainers=true):
        if name == "syntopica-postgres": continue        // 硬保护
        if status in {exited, created}: candidate
        elif status == running and age > 2h: candidate    // 新增类别
        else: keep
    if mode == apply: rm -v candidates                    // 默认 dry-run
    else: print candidates

    storageEff := catConfig(systemd/journald.conf) | grep Storage | tail -1
    if storageEff != "persistent": report("journald 持久化被覆盖", source=whoOverrides())
    if boots < 2: report("持久化未生效（重启后仍只有当前轮）")

    exit nonZero if any CRIT-level finding            // WARN 不影响退出码
```

边界：`pg_stat_wal` 首次采样无基线 → 跳过速率只报绝对值；`docker` 不可达 → 容器段标 `skipped` 不判红；`systemd-analyze` 不可用 → journald 段标 `skipped`（fail-open，不阻断）。
