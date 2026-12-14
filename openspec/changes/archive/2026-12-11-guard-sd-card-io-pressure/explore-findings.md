
## 偏好画像取数链路：484s 查询是受害者不是元凶，PG 侧加权质心不可行
<!-- goal: G1 -->

调用链：job 入口 backend-go/internal/admin/scheduler/job_preference_profile_update.go:14-16 → 注册 internal/app/runtime.go:232-239（Interval 3600s，每小时全量重算）→ RecomputeAll internal/discovery/service/preference_profile_service.go:56 → computeArticleWeights :118（reading_behaviors 30 天窗，档位 favorite=1.0/深读=0.6/open=0.3 见 discovery_helpers.go:17-23，衰减 exp(-days/30) :80-82）→ distributeTagWeights :155（:170-175 标签权重累加；:187-192 按 topic_tag_board_labels 分桶，一个标签挂 N 版块则 N 桶各计全额；无版块进全局桶）→ collectTagIDs :396 → loadTagEmbeddings :235 → computeCentroids :275 → weightedCentroid :312 → normalizeVector discovery_helpers.go:85 → 事务内删 source=behavior 行 + 批量 INSERT :95-106。
取数 SQL（:249-253）全函数只执行 1 次：`SELECT topic_tag_id, embedding, dimension, model FROM topic_tag_embeddings WHERE embedding_type='semantic' AND topic_tag_id IN ?`，IN 规模 = 近 30 天行为文章挂到的不同 active 标签数（事故时 487）。embedding 列是文本形态 vector（tag_models.go:24），单行约 20–35KB 文本，487 行 ≈ 十几 MB 一次性进 Go 再 parsePgVector（:260）。**数据量级结论：不是全表扫描，单次约十几 MB；事故时 484s 是整机 IO 饱和下的受害者，不构成元凶**——把它当主因优化对防僵死无实质收益。
PG 侧加权聚合可行性：镜像 pgvector 版本 0.8.3，运算符只有 vector*(vector)（内积）、+、-、||，**无 向量×标量**（实测 `'[1,2,3]'::vector * 2.0` 报 operator does not exist），所以 `sum(w * embedding)` 写不出来；可行候选只剩 B 流式 Rows() 逐行 parse（严格等价，只降 Go 峰值内存，不减 IO）与 C 半精度 cast（非严格等价）。
红线对照：discovery #1（按版块分桶、行为加权、只动 source=behavior）现满足（:68-71、:95-99）；discovery #3（同配置同维同模型校验）**现状不满足**——桶内维度不一致时 weightedCentroid 返回 nil 静默并入全局（:317-322），无报错。属已知缺口，非本 change 范围，实现时不要顺手补。

**引用**：backend-go/internal/discovery/service/preference_profile_service.go:RecomputeAll、backend-go/internal/discovery/service/preference_profile_service.go:loadTagEmbeddings、backend-go/internal/discovery/service/preference_profile_service.go:computeCentroids、backend-go/internal/discovery/service/discovery_helpers.go:normalizeVector、backend-go/internal/app/runtime.go:232

<!-- pinned 2026-12-10T00:35:41Z -->

## log_cleanup 作业结构与保留期硬编码位置
<!-- goal: G1 -->

backend-go/internal/admin/scheduler/job_log_cleanup.go（111 行）：无类型，包级函数 LogCleanupJob(ctx) (*scheduler.JobResult, error) :19；保留期 cutoff := time.Now().AddDate(0,0,-7) 在 :20 硬编码（tracing.Config.RetentionDays 全仓零消费方）。DELETE 语句：ai_call_logs :23（created_at < cutoff）、otel_spans :31（start_time_unix_nano < ?，cutoff.UnixNano() 在 :30）、ai_embedding_cache :43（-14 天 :42）、队列表 :57-69（completed 24h :54 / failed 30d :55，helper cleanQueueJobsStatus :96/:99/:106）。全部单条无分批 DELETE。RowsAffected 在 :27/:35/:47/:103 汇入 JobResult.Data（:75-85）与 Summary（:86-89）。错误处理 fail-fast：任一 DELETE 失败立即 return nil, fmt.Errorf(...)（:25/:33/:45/:101/:108），无整体事务，已执行的删除不回滚。otel_spans 的删除走 repository.Repo.DB().Exec（raw 路径）。
注册：backend-go/internal/app/runtime.go:200-208（名 log_cleanup，Interval 86400s，StartupDelay 5min，带 TaskPersistence）。测试：backend-go/internal/admin/scheduler/job_log_cleanup_test.go（TestLogCleanupJobRetention :22，两次运行断言幂等 :106/:144，otel_spans 表由 tracing.EnsureTracingTable 补建 :27）。
**并发冲突提示**：工作树里该文件与测试文件已有 add-feed-auto-translate 的未提交改动（:62-90 的 translation_jobs 队列清理段与 Data map 对齐），本 change 只改 otel_spans / ai_call_logs 删除相关行与保留期取值，不要触碰 translation_jobs 相关行、不要整文件重排。

<!-- pinned 2026-12-10T00:35:41Z -->

## tracing 插件行号、配置死字段与 otel_spans 写入路径
<!-- goal: G1 -->

gorm 插件 backend-go/internal/platform/tracing/gorm_plugin.go（127 行）：span 属性 :108-111 构造 db.system/db.operation，:113-115 条件加 db.sql.table，**db.statement 在 :116-118 = attribute.String("db.statement", db.Statement.SQL.String()) 无截断**，:120 SetAttributes，:121-124 错误，:125 End。跳过判定 before :85-88 / after :101-103：`if db.Statement != nil && db.Statement.Table == (OtelSpan{}).TableName() { return }`——只比 Statement.Table，Exec/Raw 不填 Table 所以 raw DELETE 不被跳过。callback 注册：create :38/:41、query :45/:48、update :52/:55、delete :59/:62、row :66/:69、raw :73/:76。挂载点 backend-go/internal/platform/database/connect_postgres.go:24-28（读 config.Config.Tracing.InstrumentGORM）。
tracing.Config（config.go:3-21）字段：Enabled/TableName/RetentionDays/BufferSize/FlushInterval/Debug/SampleRatio/InstrumentGORM/InstrumentHTTP，默认值 :23-35。**死字段**（全 backend-go 非测试代码零消费）：Enabled、TableName、RetentionDays、FlushInterval；InstrumentGORM 只在 main.go:240 被写无人读；InstrumentHTTP 只被 main.go:243 读。有消费方：BufferSize（provider.go:38）、Debug（provider.go:41）、SampleRatio（provider.go:52）。flush 间隔 provider.go:37 `sdktrace.WithBatchTimeout(5*time.Second)` 硬编码。
配置装配链：backend-go/cmd/server/main.go:237-243 `traceCfg := tracing.DefaultConfig(); if config.AppConfig != nil { SampleRatio / InstrumentGORM / InstrumentHTTP = config.AppConfig.Tracing.* }`，:254 InitTracerProvider(database.DB, traceCfg)。config.Config.Tracing 在 backend-go/internal/platform/config/config.go:121-125，只有 sample_ratio/instrument_gorm/instrument_http 三字段。TRACE_SAMPLE_RATIO：viper SetDefault 0.05 在 config.go:191，env 读取+范围校验 config.go:289-295（越界只打印警告保留默认），同类 TRACE_INSTRUMENT_GORM :296-298、TRACE_INSTRUMENT_HTTP :299-301（值 "0" 关）。**新增可配保留期需要四处联动**：tracing/config.go 默认值 → config.go TracingConfig 结构 + SetDefault + env 解析 → main.go:237-243 拷入 traceCfg → job_log_cleanup.go:20 读取。
otel_spans 写入路径：exporter.go:36 ExportSpans → :47 batchInsert → :104-116 一个 db.Transaction 内逐条 tx.Create(&record)（经 GORM create callback，递归由 Statement.Table == "otel_spans" 跳过），插入失败只 logging.Infof :111。model 在 tracing/model.go:13-35（OtelSpan），TableName :37-39，建表 EnsureTracingTable :41-59（AutoMigrate + idx_otel_spans_start_time）。「清理 otel_spans 的 DELETE 会被 trace」成立，但量级约每轮 1 行，不是写放大来源。

<!-- pinned 2026-12-10T00:35:41Z -->

## 测试现状、testcontainer helper 与 compose 参数/文档漂移
<!-- goal: none -->

测试现状：偏好画像 backend-go/internal/discovery/service/preference_profile_service_test.go（fixture :24-64，:68 用 testutil.SetupTestDB(t)）；日志清理 backend-go/internal/admin/scheduler/job_log_cleanup_test.go；gorm 插件无测试（tracing 包测试只有 config_test.go:12、query_test.go:13-57）。
testcontainer PostgreSQL helper：backend-go/internal/platform/testutil/testutil.go —— OpenTestDB :95（sync.Once + startContainerAndConnect :122-132，镜像 pgvector/pgvector:pg18-trixie :46），SetupTestDB :189；gating = `if testing.Short() { t.Skip("requires Postgres (testcontainers)") }` :192-193（无 build tag、无环境变量，启动失败即 t.Fatalf :103-104）。最小用法：preference_profile_service_test.go:68 `db := testutil.SetupTestDB(t)`。注意树莓派上跑非 -short 测试会起 testcontainers PG（initdb 写盘），重命令要串行。
docker-compose.pg.yml 的 postgres command 段在 22-52 行：autovacuum_vacuum_scale_factor=0.05(:25)、autovacuum_vacuum_insert_scale_factor=0.05(:27)、autovacuum_vacuum_insert_threshold=500(:29)、autovacuum_vacuum_cost_limit=2000(:31)、wal_compression=on(:33)、idle_in_transaction_session_timeout=60s(:35)、shared_buffers=1GB(:42)、shared_preload_libraries=pg_prewarm(:48)、pg_prewarm.autoprewarm=on(:50)、autoprewarm_interval=300s(:52)；另 shm_size: 1g(:8)、镜像 pgvector/pgvector:pg18-trixie(:3)。**未显式设置** max_wal_size（默认 1GB）、checkpoint_timeout（300s）、checkpoint_completion_target（0.9）、track_io_timing。
文档漂移（本 change 触碰 deployment.md 时顺手对齐）：docs/reference/deployment.md:433-447 仍写 shared_buffers=512MB，实际已是 1GB（compose :42）；configuration.md:196 与 deployment.md:704 写「tracing retention 7 天（tracing.DefaultConfig()）」，实际保留期硬编码在 job_log_cleanup.go:20、RetentionDays 是死字段。

<!-- pinned 2026-12-10T00:35:41Z -->

## journald 持久化不生效的根因：树莓派系统包的 drop-in 盖掉了 Storage=persistent
<!-- goal: G2 -->

现象：`journalctl --list-boots` 只有当前 boot；本次启动 journald 日志只有「Runtime Journal (/run/log/journal/b6bbb1ac1b7f414e925d6473238e02cb)」，没有 System Journal 行；`/var/log/journal/b6bbb1ac1b7f414e925d6473238e02cb/` 自 2026-12-05 17:07 建目录起一直是空的（mtime 停在建目录那一刻）。12-05 的加固脚本 `~/pi-maintenance/01-harden-kernel-and-journal.sh` 步骤 A 写的是 `/etc/systemd/journald.conf`（Storage=persistent + SystemMaxUse=1G + SystemKeepFree=2G + MaxRetentionSec=1month + Compress=yes），其验证只看 system.journal 文件在不在，失败也只 warn。
根因（systemd 257.13-1~deb13u1，`systemd-analyze cat-config systemd/journald.conf` 实证）：解析顺序为 ① `/etc/systemd/journald.conf` → ② `/usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf` → ③ `/usr/lib/systemd/journald.conf.d/syslog.conf`，后者覆盖前者；②的内容是 `[Journal] Storage=volatile`（27 字节，属 deb 包 raspberrypi-sys-mods，2025-10-14）。即树莓派系统自带 drop-in 把 /etc 主文件里的 persistent 盖掉了。
修法（需 sudo）：在 `/etc/systemd/journald.conf.d/` 下放一个文件名排序靠后的 drop-in（如 `99-persistent-storage.conf`，内容 `[Journal]` + `Storage=persistent`），然后 `sudo systemctl restart systemd-journald` + `journalctl --flush`（/run/log/journal 的当前 boot 日志不会因 journald 重启丢失，flush 会并入持久卷）。
巡检断言（仓库内脚本可做、不需 sudo）：`systemd-analyze cat-config systemd/journald.conf | grep -E '^\s*Storage=' | tail -1` 的末值必须是 persistent——这条能直接抓住「配置写了 persistent 却被 drop-in 盖掉」这类失效；再加 `journalctl --list-boots | wc -l` ≥ 2 作为重启后的实证判据。
旁证：`/var/log/journal/b6bbb1ac1b7f414e925d6473238e02cb.netdata/` 是 netdata 的 journald 命名空间（systemd-journald@netdata.service，LogNamespace=netdata）的独立日志目录，与系统日志无关，不要误当成系统日志留存。

<!-- pinned 2026-12-10T00:41:08Z -->

## 事故真因：IO 延迟退化为 10 倍 + 16 分钟 1.8GB WAL 洪峰（写者未知）
<!-- goal: G1 -->

**瓶颈是 IO 延迟，不是写吞吐。** mmcblk0 每次 IO 的服务时间（disk_svctm）事故窗中位 36.2ms、00:20 峰值 143.2ms，对照窗 23:00 中位 7.1ms、22:00 中位 4.4ms；同卡现测每次写 IO ~12ms。事故窗 IOPS 只有 ~6–8（util 91% ÷ svctm 143ms），**同样的请求量、每次 IO 慢 10 倍**。util 峰值 97.9%、iowait 峰值 85.3%、D 态进程峰值 9.8；对照窗 iowait 中位 1.4%、D 态 0.9。
**内存被排除**：00:02–00:26 可用内存 3645→4804MB，swap 用量 928→707MB（在降），冻结期 si 仅 17–44 页/s 且是 zram（内存内，不落卡）。原记录里的「si 448 页/秒」不在 00:16–00:28 区间。
**`write=309s` 是 checkpoint 匀速节流，不是卡顿证据**：全量 3737 次 checkpoint，write= 的 p50 是 11.6s、p90 是 269.6s——270s 正是 checkpoint_timeout(5min)×completion_target(0.9) 的摊平窗口，历史出现上千次且同时 sync=0.01s。真异常是 wall 超窗（00:16:27[wal]→00:22:46 wall=379.5s；00:22:46[wal time]→00:28:30 wall=343.5s，均 >300s）与 **sync=9.46s（98.6 分位）**。
**fsync 慢与 checkpoint 体积无关**：历史 49 次 write<30s 却 sync>2s，极端例 12-01 21:48 write=10.3s / sync=10.66s / 仅 89 buffers(712KB) / 11 文件 → 每次 fsync ≈970ms。所以缩小 checkpoint 换不来等比例收益。
**唯一的分水岭是 WAL 洪峰**：LSN 差值实测 00:12:52→00:22:46 = 868.9MB/594s = 1.46MB/s，00:22:46→00:28:30 = 933.3MB/343s = 2.72MB/s，合计 1.80GB/16 分钟 = 崩溃后均值(8.8KB/s)的 218 倍。两次 checkpoint 合计写脏 1.1GB ≈ 138k 页（2 次各 ~70k buffers 是 16 天内第 2、第 3 大）。16 天日志里纯 `wal` 触发的 checkpoint 只有 1 次，就在那晚（触发分布：time 3711 / end-of-recovery 20 / wal time 5 / wal 1）。
**写者是谜**：排除项有据——事故窗 0 次 embedding 写入、非 SLOW 日志仅 93 行、build/pnpm/ryuk IO 全 0、无额外容器（8 个游离 pgvector 容器创建于崩溃后 01:12–02:05）。最强候选是 autovacuum 扫大表（otel_spans heap 647MB + semantic_labels TOAST 1.03GB + topic_tag_embeddings TOAST 686MB ≈ 1.1GB 级），但默认 `log_autovacuum_min_duration=-1` **完全不留日志**，且 pg_stat_* 在 00:35:04 清零。⇒ 本 change 必须补归因能力，否则下次仍然查不到。

**引用**：docker-compose.pg.yml:22、backend-go/logs/app.log

<!-- pinned 2026-12-10T00:58:12Z -->

## 表卫生、容器泄漏类别与取证通道坏点
<!-- goal: G1 -->

**表卫生现状**：`otel_spans` heap 647MB / 667,945 行 / 单行约 970B（全量 SQL 文本入库）。`topic_tag_embeddings` TOAST 686MB 而活数据仅 373MB（**1.8 倍膨胀**，`autovacuum_count=0`——autovacuum 从未处理过它）。`semantic_labels` TOAST 1.03GB。背景扫描每碰一遍就是 1GB 级随机读，这些页也是 WAL FPI 的候选源。
**当前速率（self-reset 00:35:04，窗口 28,632s）**：WAL 253.1MB = 8.8KB/s；checkpointer 97 timed + 1 requested，buffers_written 148,396 = 1.16GB = 40.6KB/s；`pg_stat_bgwriter.buffers_clean = 0`（bgwriter 一次都没清过脏页，脏页全靠 checkpointer 与 backend 自己写）。
**容器泄漏现状**：8 个游离 `pgvector/pgvector:pg18-trixie` 容器 Up 7–8h（创建于 01:12–02:05，**崩溃之后**，各含一份 postgres，内存 25–62MB/个，IO 为 0）+ 4 个 Created 状态（heuristic_ptolemy 12-05、lucid_wilson 12-06、boring_ganguly 12-07、strange_meitner 12-10 02:05）。⇒ **「运行中但无主」的 testcontainers 是现有清理脚本与现有 spec 都没覆盖的类别**：用户脚本 `~/pi-maintenance/02-cleanup-leaked-containers.sh:78` 只挑 `status=exited --filter label=org.testcontainers=true`，运行中的泄漏容器永远不在候选里。
**取证通道有两处坏掉，不要依赖**：① netdata 的 mmcblk0/apps 写维度整列为负值（`disk.mmcblk0.writes = -497KB/s`、`system.pgpgio.out`、`app.postgres_disk_physical_io.writes` 同样为负），写吞吐在 netdata 侧不可用；② cgroup v2 对 docker 容器的写计数不可用（`system.slice/docker-<pg>.scope/io.stat` 是 `wbytes=0 wios=0`，读正常），`docker stats` 的 BlockIO 与 io.stat 互相矛盾 ⇒ **本机无法回答「哪个容器写了多少」**，写量必须走 PG 日志/LSN 与 `/proc/diskstats`。
**netdata 自身在僵死时断档**：最后样本 00:25:00，断到 00:36:00——最需要它的 11 分钟没有数据，所以现场快照必须是外部按需/定时触发，不能只依赖 netdata。

<!-- pinned 2026-12-10T00:58:12Z -->

## autovacuum 候选被排除；卡在洪峰前 14 分钟就已龟速；空载可达 5.2MB/s
<!-- goal: G1 -->

**推翻了「autovacuum 是 1.8GB WAL 写者」这个最强候选。** 事故窗 00:00–00:40 的 postgres 日志里**没有任何 autovacuum 记录**（全量日志 169 条 `automatic vacuum of table`，全部在其它时段；近 8 条都是 `topic_tag_embeddings`）。当前 `log_autovacuum_min_duration=600000`（10 分钟，不是默认 -1），所以「跑超 10 分钟必留痕」——窗口内没有记录，说明 autovacuum 与那次洪峰无关（或都是短于 10 分钟的多轮，但既然一轮都没记，可能性很低）。
**由此纠正一条误读**：`topic_tag_embeddings` 的 `autovacuum_count=0` 不是「autovacuum 从来不处理它」，而是 **pg_stat_* 在 00:35:04 重启清零**后的自然结果——日志证明 autovacuum 平时就在扫这张表。所以 1.8x TOAST 膨胀是**历史存量**（常规 VACUUM 只把空间标为可复用、不缩文件），要缩只能 `VACUUM FULL` 或 pg_repack，必须挑维护窗口。
**更重要：卡的退化早于 WAL 洪峰。** checkpoint 时间线（`docker logs`）：00:02:59 `time` 触发、只写 141 buffers（1.1MB）却 `write=14.385s`（≈78KB/s）；00:08:27 `time`、428 buffers（3.4MB）、`write=43.148s`（≈80KB/s）；00:12:52 80 buffers / 8.04s；**00:16:27 起才是 `wal` 触发的 70,534 buffers / 309s**。⇒ 00:02 时卡已经在以 80KB/s 龟速写盘（同期 iowait 已 >60%），比洪峰早 14 分钟，**「洪峰导致变慢」的因果不成立**，两者更像同一原因的两个表现。
**卡本身没坏**：重启后 `end-of-recovery` checkpoint 写 77,759 buffers（607MB）、`write=115.844s` = **5.2MB/s**、`sync=0.546s`——空载时这张卡能到 5.2MB/s（约标称 8MB/s 的 2/3）。说明退化来自**并发压力下的队列深度**，不是介质损坏。这也解释了为什么 `sync=` 有时很慢（9.46s）有时很快（0.546s）。
⇒ 归因能力（track_io_timing + pg_stat_statements + 快照）比原先更重要：现在既排除了 autovacuum，也不支持「洪峰致慢」，写者与初始诱因**双双未定案**，下次必须靠现场快照 + 语句级统计定案。

<!-- pinned 2026-12-10T01:29:25Z -->

## PG 日志不耐久：recreate 容器即销毁 checkpoint/autovacuum 历史
<!-- goal: G2 -->

证据链的最后一环也断了：`docker compose -f docker-compose.pg.yml up -d postgres` **recreate 容器后，原容器的 json-file 日志随之销毁**。实测 recreate 后 `docker logs syntopica-postgres` 只剩 28 行，历史里 3,737 条 checkpoint 与 169 条 `automatic vacuum of table` 记录全部不可再查（`/etc/docker/daemon.json` 未配置 `log-opts`，默认 json-file 无大小上限，但日志文件属于容器生命周期）。
影响：本 change 依赖「checkpoint 的 write=/sync=」与「autovacuum 是否留痕」作为归因证据，而这两类证据只活在容器日志里——任何一次 recreate（改参数、改镜像、升级）都会让它们归零。2026-12-10 已经吃过一次：靠事故前的日志得出「autovacuum 与洪峰无关」，但那批日志现在已不存在，无法二次复核。
修法（低成本、直接服务 G2）：巡检脚本每轮把 `docker logs` 里匹配 `checkpoint (starting|complete)` 与 `automatic vacuum` 的行**追加**到 `~/.syntopica/logs/pg-forensics.log`（按行去重，带月轮转），使重建容器前至少有一份独立副本。注意：巡检每日一次，所以只保「日粒度」——真要细粒度需提高频率或改用 docker 日志驱动落盘（`max-size` + `max-file`），后者需改 daemon.json 并重启 dockerd，代价更高。
顺带一条运维提醒：**改完 `command:` 参数不要只看新容器起来了**，要先确认历史日志是否需要留存（本次因为先取证、后 recreate，结论没丢；顺序反了就会丢）。

<!-- pinned 2026-12-10T01:53:03Z -->

## Table bloat: page-internal free space, not dead tuples (measured)
<!-- goal: G1 -->

**5.1 实测结论：膨胀不是死元组，是页内空闲空间。**

`topic_tag_embeddings`（pgstattuple 实测，2026-12-11）：
- heap：11.2MB 总 / 7.05MB 活（62.9%）/ 死元组 195 个 = 35KB（**0.32%**）/ 空闲 3.83MB（34.2%）
- TOAST（`pg_toast.pg_toast_17341`，661MB）：活 229,866 行 = 382MB（57.8%）/ 死元组 2,457 = **4.18MB（0.62%）**/ 空闲 **271MB（41.1%）**
- 扫描耗时 30s（661MB，约 22MB/s 顺序读）

含义：
1. **「1.8x 膨胀由死元组构成」这个前提是错的**——死元组不到 1%，autovacuum 一直有在回收（此前已由日志证明）。占空间的是 **DELETE/UPDATE 后留在页内的可复用空洞**，普通 VACUUM 只会把它标记为可复用、**不缩文件**。
2. 空间**可复用**意味着后续插入不会等比例继续涨文件（增长风险有界），但文件大小本身要降只能 VACUUM FULL / pg_repack（独占锁 + 重写 661MB，需维护窗口，**不在本 change 自动流程里**）。
3. 每次 DELETE 后 41% 的空闲页意味着**同一逻辑行读放大**（表已经稀），这也是 484s 向量查询的放大器之一。
4. 副产物：`VACUUM (ANALYZE)` 耗时 4m14s，把 `n_live_tup` 从 0（统计未就绪）刷成真值（topic_tag_embeddings 38,298 / semantic_labels 278,923 / ai_embedding_cache 67,483 / otel_spans 382,695），**巡检的三张表检查因此从 `skipped` 恢复为真实判定（死元组 0.01~0.03%）**。

5.3 基线（VACUUM ANALYZE 后）：otel_spans 643MB / semantic_labels 1.17GB / topic_tag_embeddings 1.16GB / ai_embedding_cache 901MB；根分区 39G 可用（66% 已用）。

**引用**：backend-go/internal/admin/scheduler/job_log_cleanup.go:batchedDeleteExpired、scripts/harness/sd-card-io-guard.sh:check_tables

<!-- pinned 2026-12-11T09:08:06Z -->

## Autovacuum read waits 20–63s per run on this SD card
<!-- goal: G1 -->

**新的硬证据（2026-12-11，来自 3.8 归档的 48 小时 PG 日志）：autovacuum 在这张卡上的读等待是 20~63 秒/次。**

按 `I/O timings: read:` 排序（25 条 vacuum 记录）：

| 表 | 读 | 写 |
| --- | --- | --- |
| `topic_tag_embeddings` | **62.6s** | 0.00s |
| `topic_tag_embeddings` | 45.3s | 0.47s |
| `semantic_labels` | 44.1s | 0.00s |
| `pg_toast.pg_toast_17341`（topic_tag_embeddings 的 TOAST） | 39.6s | 15.75s |
| `articles` | 36.8s | 17.76s |
| `ai_call_logs` | 35.7s | 0.56s |
| `otel_spans` | 30.1s | 0.31s |
| `pg_toast_17341` | 25.8s | 16.80s |

含义（三条都要记住）：
1. **这是「卡慢」的独立实测证据**，不依赖 checkpoint 的 `write=`/`sync=` 折算：单条 vacuum 光等读就一分钟，等效读速率 ≈ 表体积/耗时（`topic_tag_embeddings` 661MB TOAST 那轮 39.6s ≈ 17MB/s 顺序读；62.6s 那轮是多表索引扫描，随机读更多）。
2. **autovacuum 确实在这几张表上跑**（合计写入 15~18s 的轮次出现在 `articles` 与 `pg_toast_17341`），所以 2026-12-10 事故里「autovacuum 未定案」的判断必须保留——它是候选而不是已排除项（此前 proposal 里那句过度断言正是被 review 抓出来的）。
3. **这组数据只有归档功能（3.8）上线后才拿得到**：容器一 recreate，`docker logs` 里的续行全没（此前只归档表头，「I/O timings」根本没入库）。这条同时证明了 R-24（续行必须归档）的价值。

**取证方法**（下次复查用）：`grep -A9 'automatic vacuum of table' ~/.syntopica/logs/pg-forensics-*.log`，看每条的 `I/O timings` / `WAL usage` / `system usage` 三行。

**引用**：scripts/harness/sd-card-io-guard.sh:archive_pg_forensics、docs/experience/2026-12-10-pi-io-latency-freeze.md

<!-- pinned 2026-12-11T09:57:08Z -->
