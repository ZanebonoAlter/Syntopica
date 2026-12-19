# Tasks · guard-sd-card-io-pressure

> **顺序有约束**：先补归因能力（1 组），再瘦身与巡检（2~5 组）。理由见 design D3——数据否决了「调 checkpoint 参数」，本 change 不靠调参防僵死，靠「查得清 + 扛得住 + 早预警」。
> **并发提示**：`job_log_cleanup.go` 与 `job_log_cleanup_test.go` 在工作树里已有 `add-feed-auto-translate` 的未提交改动（`translation_jobs` 段）。本 change 只改 `otel_spans` / `ai_call_logs` 删除相关行与保留期取值，**不碰 `translation_jobs` 相关行、不整文件重排**。

## 1. 归因能力：让下次洪峰查得清 → G1

- [x] 1.1 `docker-compose.pg.yml` 的 postgres `command:` 段（22–52 行）新增三项：`track_io_timing=on`、`log_autovacuum_min_duration=10s`，并把 `pg_stat_statements` 加进现有 `shared_preload_libraries`（**保留 `pg_prewarm`，不要覆盖**）。
- [x] 1.2 recreate postgres 容器使 preload 生效（选低峰，约 10s 连接抖动），然后 `CREATE EXTENSION IF NOT EXISTS pg_stat_statements`。**已执行**（`docker compose -f docker-compose.pg.yml up -d postgres`，10s 内就绪，数据完好）。
- [x] 1.3 验证三项均已生效并记录证据：`track_io_timing=on`、`log_autovacuum_min_duration=10000`、`shared_preload_libraries=pg_prewarm,pg_stat_statements`、`pg_stat_statements` extversion 1.12 且已在采集（13 条语句）。
- [x] 1.4 autovacuum 留痕路径已验证可用：全量日志有 169 条 `automatic vacuum of table` 记录（多数是 `topic_tag_embeddings`），说明日志路径在工作；阈值现已从 10 分钟收紧到 10 秒。**附注（经 review 修正）**：不能说「autovacuum 作为本次洪峰候选已被日志否定」——旧阈值 10 分钟，短于 10 分钟的轮次同样不留日志，一次 16 分钟的事件可由两轮 8 分钟拼成。准确表述是「未见达到旧阈值的记录」，autovacuum 仍在候选名单上。

## 2. `otel_spans` 瘦身：截断 + 保留期可配 + 分批删除 → G1

- [x] 2.1 `backend-go/internal/platform/tracing/gorm_plugin.go:116-118`：`db.statement` 写入前截断到 512 字符（按 rune，超长以 `…` 结尾），截断后仍能看出操作类型与被操作的表。**已实现**（`truncateSQL`）。
- [x] 2.2 `backend-go/internal/platform/tracing/gorm_plugin.go:85-88` 与 `:101-103`：补 `otel_spans` 自身操作的跳过判定，覆盖 `Exec`/`Raw` 形态（该形态下 `Statement.Table` 为空，现有判据失效）。**已实现**（`shouldSkip` 抽成单函数供两处共用，raw 路径用锚定语句开头的写语句正则识别直接目标表，不在注释/字面量/子查询里找表名，宁可漏跳不误跳）。
- [x] 2.3 `backend-go/internal/admin/scheduler/job_log_cleanup.go:20-35`：`ai_call_logs` 与 `otel_spans` 的删除改为分批（单批 5000 行、每批独立提交、批间 2s、单次总时长上限 10 分钟），超时的剩余量写进 `JobResult.Data`。**只改这两张表的删除路径**，队列表的既有保留窗口（completed 24h / failed 30d）保持不变。**已实现**（`batchedDeleteExpired`：多取一行做「还有下一批」探测，单批完成不白等 2s；每批 `SET LOCAL statement_timeout` 由 PG 执行总时长上限，超时按 SQLSTATE 57014 优雅停止；超时后回剩余行数，写进 `JobResult.Data` 的 `last_otel_spans_remaining`/`_timed_out`/`_batches`）。
- [x] 2.4 保留期接线（四处，缺一处就等于没实现）：`tracing/config.go` 默认值 3 → `internal/platform/config/config.go` 的 `TracingConfig` 加字段 + viper `SetDefault("tracing.retention_days", 3)` + env `TRACE_RETENTION_DAYS` 解析（≤0 或 >30 收敛并 warn）→ `cmd/server/main.go:237-243` 拷入 `traceCfg.RetentionDays` → `job_log_cleanup.go` 读取并用于 cutoff。若作业无法直接拿到 `tracing.Config`，按最小侵入选择注入方式并在代码注释里写明。**已实现**（`tracing.DefaultRetentionDays=3` / `MaxRetentionDays=30` / `NormalizeRetentionDays` 收敛 → `config.TracingConfig.RetentionDays` + viper default + `TRACE_RETENTION_DAYS` 越界告警收敛 → `main.go` 拷进 `traceCfg.RetentionDays` → 作业经 `traceRetentionDays()` 读取并落到 `JobResult.Data.last_otel_spans_retention_days`）。
- [x] 2.5 受控清理 `otel_spans` 存量（heap 647MB / 667,945 行）：用新分批路径清一次，记录清理前后**过期行数、总行数、磁盘余量**。**判据不是文件变小**（普通 `DELETE` 不缩文件，物理大小可能反而先增后减）——成功判据是「过期行已不存」，见 9.3。**执行前确认删除语句带时间阈值、只命中 `otel_spans`**，不得触碰其它表。
  **实测（2026-12-11 17:00，走新分批路径触发）**：过期行 436,793 → 55（清理期间新写入），总行数 816,753 → 380,027，表 695MB → 643MB；`last_otel_spans_batches=88`、`deleted=436,795`、`remaining=0`、`timed_out=false`、`retention_days=3`，耗时 4m15s（88×2s 让行 ≈176s）。**同批还清了 ai_call_logs 7,603 行（2 批）**。

## 3. 巡检脚本与定时器 → G2

- [x] 3.1 新增 `scripts/harness/sd-card-io-guard.sh`：采 `/proc/diskstats` 算**每次 IO 服务时间**与 IOPS（3 秒窗口），阈值 告警 40ms / 阻断 100ms（design D1/D2）；参数与日志写法照 `scripts/harness/browser-leak-guard.sh`（`--apply`/`--dry-run` 语义、`--quiet`、退出码约定）。
- [x] 3.2 容器泄漏段按 design D8 实现：候选 = 带 `org.testcontainers` 标签 ∧（`exited` ∨ `created` ∨（`running` ∧ 运行时长 > 2h））；**硬编码排除 `syntopica-postgres` 与所有非 testcontainers 容器**；默认 dry-run，仅 `--apply` 时 `docker rm -v`。
- [x] 3.3 磁盘与膨胀段：根分区剩余空间、WAL 目录体积（先确认数据目录布局：`data/` 是 bind mount 到容器的 `/var/lib/postgresql`）、大表膨胀率（heap 与 TOAST 相对活数据），越线输出表名与具体数值。
- [x] 3.4 journald 段：断言 `systemd-analyze cat-config systemd/journald.conf | grep -E '^\s*Storage=' | tail -1` 末值为 `persistent`，否则报告「被覆盖」并指出覆盖来源；断言 `journalctl --list-boots` 行数 ≥2，否则报告「持久化未生效」。`systemd-analyze` 不可用时标 skipped（fail-open）。
- [x] 3.5 `--snapshot` 模式（design D9）：越线或显式调用时写现场快照到 `~/.syntopica/logs/`，含 load/运行队列、内存与 swap、diskstats 增量、D 状态进程清单、`pg_stat_wal` 增量、`pg_stat_activity` 摘要（含 wait_event）、checkpoint 进度、autovacuum 进度；**不得含连接串/密码/token**。
- [x] 3.6 `scripts/harness/systemd/` 新增 `syntopica-sd-card-io-guard.service` + `.timer`（每日一次，unit 里带 `--apply`），写法照现有 `syntopica-browser-leak-guard.*`；脚本提供 `--install` / `--uninstall`。
- [x] 3.7 新增 `scripts/harness/sd-card-io-guard.smoke.sh`：覆盖 ① 生产容器永不入候选清单 ② `running` 且超龄的 testcontainers 入候选、`running` 且年轻的留 ③ 磁盘水位越线输出告警 ④ journald 末值为 volatile 时报告失效（用 fixture 模拟 `cat-config` 输出）。
- [x] 3.8 **日志耐久性**（实现期新发现）：每轮把 `docker logs syntopica-postgres` 里匹配 `checkpoint (starting|complete)` 与 `automatic vacuum` 的行**追加**到 `~/.syntopica/logs/pg-forensics.log`（按行去重，按月份文件轮转）。理由：recreate 容器会销毁 json-file 日志（实测 recreate 后 3,737 条 checkpoint 与 169 条 autovacuum 记录全部消失），而这两类日志正是归因的唯一证据。smoke 补一条用例：喂两批输入、第二批含与第一批重复的行，断言只追加新行。**已实现**（`~/.syntopica/logs/pg-forensics-YYYYMM.log` 按月轮转、不删旧月；状态文件存最近 200 行 SHA-256 指纹做增量判定，不拿时间戳当游标；单轮最多读最近 24h / 最后 10,000 行，2s 超时 + 1s 强杀；归档失败只 WARN 不改退出码。实测首轮追加 580 行（checkpoint 568 + autovacuum 12），复跑追加 0 行）。

## 4. journald 真修 → G2

- [x] 4.1 新增 `/etc/systemd/journald.conf.d/99-persistent-storage.conf`（`[Journal]` + `Storage=persistent`），`systemctl restart systemd-journald` + `journalctl --flush`。**此步需 sudo，人工执行**；仓库内只留文档与巡检断言，不自动改系统配置。
- [x] 4.2 验证：`systemd-analyze cat-config systemd/journald.conf | grep -E '^\s*Storage=' | tail -1` 末值为 `persistent`；**实测通过**：合并末值 `Storage=persistent`（来源链 /etc 主配置 → /usr/lib 40- → /etc 99-），`/var/log/journal/b6bbb1ac.../` 已落盘（4 个 .journal，283MB，受主配置 `SystemMaxUse=1G` 约束）；巡检项变为 `[skipped] Storage=persistent；boot 未变化，待下次重启验证`，service 退出码 0。`journalctl --flush` 后 `/var/log/journal/<machine-id>/system.journal` 存在。
- [ ] 4.3 验证跨重启（需一次重启，建议与其它重启凑一起）：重启后 `journalctl --list-boots` 行数 ≥2，且能查到重启前那一轮。**待一次真实重启**（巡检已存 boot ID 基线，重启后下一轮会自动判定上一轮是否还在——只靠「有 2 行」不算通过，见 R-10）。

## 5. 表卫生 → G1

- [x] 5.1 测真实膨胀（不要只看 `pg_total_relation_size`）：用 `pgstattuple` 或 `pgstattuple_approx` 查 `topic_tag_embeddings` 的 heap 与 TOAST 活/死元组比例，确认 1.8x 是否真由死元组构成。**已纠正一个前提**：`autovacuum_count=0` 是 `pg_stat_*` 在 00:35:04 重启清零所致，日志证明 autovacuum 平时就在扫这张表——不要再花时间找「autovacuum 为什么不跑」。结论写进 `explore-findings.md`。
  **实测结论（2026-12-11，`pgstattuple`）**：heap 死元组 **0.32%**、TOAST 死元组 **0.62%**——膨胀**不是死元组**，而是页内空闲空间（heap 34.2%、TOAST 41.1%，TOAST 661MB 里活数据 382MB）。autovacuum 确实一直在工作；空间已可复用，文件大小要降只能 `VACUUM FULL`/`pg_repack`（独占锁，另开窗口，不在本 change）。
- [x] 5.2 若 5.1 确认存在真实膨胀：先做常规 `VACUUM (ANALYZE)`（不锁表，可在线跑），记录前后 `pg_total_relation_size` 与 `n_dead_tup`。**已执行**：`VACUUM (ANALYZE) topic_tag_embeddings, semantic_labels, ai_embedding_cache, otel_spans` 耗时 4m14s；统计从「未就绪」恢复（`n_live_tup` 38298 / 278923 / 67483 / 382695），死元组占比 0.01~0.03%，**巡检三张表检查从 `skipped` 转为真实判定**。文件大小按预期未缩（普通 VACUUM 不缩文件）。**若要真正缩文件（`VACUUM FULL` / `pg_repack`）必须另开维护窗口并告知用户站点会不可用**，不进本 change 自动流程。
- [x] 5.3 记录三表膨胀率的复测值，作为巡检阈值的基线（design D1 的阈值来自本次取证的正常态/事故态分离度，膨胀率阈值同理需要一次基线）。**基线（VACUUM 后）**：otel_spans 643MB、semantic_labels 1.17GB、topic_tag_embeddings 1.16GB、ai_embedding_cache 901MB；根分区 39G 可用。**注意：巡检阈值不能按「总大小」定**——TOAST 占比高的表总大小天然大，判据用死元组占比 + 分项体积趋势（R-8/R-17）。

## 6. 审查 → G1 G2

- [x] 6.1 派 `code-review` 审本 change：重点对账 (a) 保留期四处接线是否真的**都被消费**（历史上已有 4 个死字段的前车之鉴）、(b) 分批删除的事务语义与「不碰队列表窗口」约束、(c) 巡检脚本的「生产容器/数据目录绝不触碰」硬保证与 dry-run 默认值、(d) 各 spec Scenario 是否被 tasks 逐条覆盖、(e) design 中「明确不做」的每条是否有数据依据。产出 `review.md` 并按 High/Medium/Low 处置。

## 7. 测试 → G1 G2

- [x] 7.1 `cd backend-go && golangci-lint run ./...` 通过。
- [x] 7.2 `cd backend-go && go vet ./...` 通过；`go build ./...` 通过。
- [x] 7.3 影响包定向测试（不跑全量）：`go test -short ./internal/platform/tracing/... ./internal/admin/scheduler/...` 全绿。
- [x] 7.4 `backend-go/internal/admin/scheduler/job_log_cleanup_test.go` 需覆盖分批语义：单批完成、多批完成、总时长超限提前退出；用 testcontainer PG（`testutil.SetupTestDB`，`-short` 会 skip）。
- [x] 7.5 `bash scripts/harness/sd-card-io-guard.sh` 实跑成功退出（无 `--apply`）；`bash scripts/harness/sd-card-io-guard.smoke.sh` 全绿。
- [x] 7.6 `bash .pi/extensions/tests/run-smoke.sh` 全绿（新增脚本不影响既有扩展）。

## 8. 文档 → G1 G2

<!-- doc-impact: standard, deployment, configuration, database, flow, architecture -->

- [x] 8.1 `docs/reference/standard/backend/` 新增「SD 卡 IO 红线」小节：红线量是**每次 IO 服务时间**（含实测正常态 4.4~12ms、事故态 36~143ms、阈值 40/100ms 的来源）；`write=` 是节流节奏不是卡顿证据、`sync=` 才是；WAL 洪峰的排查顺序（先看 `pg_stat_wal` 增量 → 再看 autovacuum 日志 → 再看 `pg_stat_statements`）；**明确记录「不调 `max_wal_size`」及其数据依据**，防止下次又「顺手调一下」；记录 preference_profile 慢查询属受害者的结论。
- [x] 8.2 `docs/reference/deployment.md`：新增树莓派存储约束节（SD 卡为唯一持久盘、per-IO 延迟退化的事实、参数改动必须 recreate）；补齐 `command:` 参数表里的新增三项；**顺手修正陈旧值**——`:433-447` 仍写 `shared_buffers=512MB`（实际已是 1GB）、`:704` 写「保留期 7 天（tracing.DefaultConfig()）」（实际是硬编码且现为可配默认 3 天）。
- [x] 8.3 `docs/reference/configuration.md`：新增 `TRACE_RETENTION_DAYS` 一行（默认 3、上限 30、越界收敛）；修正 `:196` 的「Tracing retention 7 days」描述与实际不符。
- [x] 8.4 `docs/reference/database/DATA_LIFECYCLE.md`：`log_cleanup` 行的保留期与分批语义更新（保留期改为可配默认 3 天、分批 5000/2s/10min）。**注意该文件工作树里已有 `add-feed-auto-translate` 的未提交改动**，只改 `log_cleanup` 行，不动 translation 段。
- [x] 8.4b `docs/reference/flow/scheduler.md:23`（`log_cleanup` 行：清理行为描述）与 `docs/reference/flow/ai-summary.md:80`（红线 10「`ai_call_logs` 默认 7 天周期清理」）：把保留期与分批语义同步为新行为（默认 3 天可配、分批删除）。归档后按 §12.2 在受影响 flow 的「变更溯源」表补链接回 archive。
- [x] 8.5 `docs/reference/standard/backend/testing.md` 的「Ryuk 镜像缺失会泄露容器」小节补一句指向巡检脚本，并明确**运行中的无主容器**也是泄漏类（不只 exited）。
- [x] 8.6 `docs/experience/` 新增本次复盘：时间线、五条证据、「不是 testcontainers」「不是内存」「不是 checkpoint 参数」三个纠正、WAL 写者未定案的说明与下次取证清单、与 12-05 的异同。
- [x] 8.7 归档前 `bash scripts/harness/doc-impact.sh verify openspec/changes/guard-sd-card-io-pressure` 与 `bash scripts/harness/check-standards.sh --change guard-sd-card-io-pressure` 对账通过。

## 9. 验证 → G1 G2

- [x] 9.1 `openspec validate guard-sd-card-io-pressure --strict` 通过（允许既有 spec 的「文本过长」warning）；`bash scripts/harness/check-tasks-tail.sh openspec/changes/guard-sd-card-io-pressure` 通过。
- [x] 9.2 归因能力三项实测（先取基线，再判断）：
  ```bash
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select name||'='||setting from pg_settings where name in ('track_io_timing','log_autovacuum_min_duration') order by name"
  # 期望：log_autovacuum_min_duration=10000 且 track_io_timing=on
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select extversion from pg_extension where extname='pg_stat_statements'"
  # 期望：非空（如 1.12）；空 = 扩展未建
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select count(*) from pg_stat_statements"
  # 期望：>0（返回 0 视为未采集，不通过）
  ```
- [x] 9.3 `otel_spans` 瘦身实测（**逻辑判据，不用文件大小**）：
  ```bash
  # 清理前记基线
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select 'expired='||count(*) from otel_spans where start_time_unix_nano < (extract(epoch from now())-3*86400)*1e9"
  # 跑一次清理作业后重查：期望过期行数 = 0
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select 'rows='||count(*) from otel_spans"
  # 物理大小只做「同口径前后记录」，不作通过条件：
  docker exec syntopica-postgres psql -U postgres -d syntopica -tAc "select pg_size_pretty(pg_total_relation_size('otel_spans'))"
  ```
  判据：过期行数为 0 + 作业日志/`JobResult` 能看出多批（批数 >1 时说明分批生效）；物理大小可能不变或变小，**不参与判定**。
  **实测（2026-12-11）**：首轮 88 批 / 436,795 行 / 4m15s；复跑 1 批 / 425 行 / **0.275s**（单批不等待，反证 2s 让行只在多批时发生）；`expired=0`、`retention_days=3`、`remaining=0`、`timed_out=false`。表 695MB → 643MB（不缩是预期，空间转为可复用）。
- [x] 9.4 巡检脚本实跑（逐项对期望值）：
  ```bash
  bash scripts/harness/sd-card-io-guard.sh            # 期望：io/disk/wal/tables/containers/journald 五段均有输出
  bash scripts/harness/sd-card-io-guard.sh --json     # 期望：JSON 可被 jq 解析
  bash scripts/harness/sd-card-io-guard.sh --snapshot # 期望：~/.syntopica/logs/ 下新增快照文件
  grep -c 'PASSWORD\|DSN\|token' ~/.syntopica/logs/io-snapshot-*.txt 2>/dev/null   # 期望：0
  ```
  判据：生产容器 `syntopica-postgres` 不出现在待清理清单；`--dry-run` 下不删任何容器（前后 `docker ps -aq | wc -l` 相等）。
- [ ] 9.5 journald 生效实测（两条都要）：
  ```bash
  systemd-analyze cat-config systemd/journald.conf | awk '/^\[Journal\]/{f=1;next} /^\[/{f=0} f&&/^Storage=/{v=$0} END{print v}'
  # 期望：Storage=persistent（只认 [Journal] 段内的末值）
  journalctl --list-boots --no-pager
  # 重启一次后：期望能列出重启前那一轮，且其 boot ID 与当前不同（仅「有 2 行」不算通过）
  ```
- [x] 9.6 站点健康复核：`bash scripts/dev/start-dev.sh status` 显示后端（:5100）与前端（:3000）就绪；`curl --noproxy '*' -s -o /dev/null -w '%{http_code}' http://localhost:5100/health` 返回 200。
- [x] 9.7 归档前在 `review.md` 写 `## 目标对账`：逐条 `- G1：到了|没到` / `- G2：到了|没到`，「没到」紧随一行 `  - 理由：…`；`bash scripts/harness/intent-check.sh openspec/changes/guard-sd-card-io-pressure --phase archive` 通过。
