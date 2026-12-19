## MODIFIED Requirements

### Requirement: 备份范围（排除法）

备份脚本 SHALL 使用 pg_dump 排除法圈定备份范围：显式排除下列可再生表，其余 public schema 下全部表自动纳入备份——

- 日志/追踪：`ai_call_logs`、`otel_spans`
- 缓存：`ai_embedding_cache`
- 任务队列：`firecrawl_jobs`、`tag_jobs`、`embedding_queues`、`merge_reembedding_queues`
- 通知：`notifications`
- 运行记录：`discovery_runs`、`discovery_run_items`、`cross_board_relation_runs`、`topic_watch_hits`
- 运行时状态：`scheduler_tasks`（调度执行状态，非用户配置）

不可再生行为明细 `reading_behaviors` SHALL 随档备份。

`schema_migrations`（迁移历史）SHALL 纳入备份档，防止重放迁移。

新增业务表 MUST 默认被备份（无需改脚本）；新增日志/缓存类表时由维护者手动补入排除清单。

#### Scenario: 排除清单内的表不进备份档

- **WHEN** 执行备份脚本且数据库可连
- **THEN** 产出的 dump 中不含排除清单内任何表（`pg_restore -l` 列表中无上述表名）
- **AND** 含全部关键业务表（至少：`reading_behaviors`、`articles`、`feeds`、`categories`、`topic_tags`、`semantic_labels`、`topic_tag_embeddings`、`daily_report_threads`、`daily_report_sections`、`ai_providers`、`ai_settings`、`discovery_interest_entries`、`preference_vectors`）

#### Scenario: 迁移历史进入备份档

- **WHEN** 执行备份脚本且数据库可连
- **THEN** 产出的 dump 中**包含** `schema_migrations` 表及其全部已应用版本行
- **AND** 该表体积相对备份档总体积可忽略（不显著影响档大小与保留策略）

#### Scenario: 新建业务表自动被备份

- **WHEN** 数据库中新建一张不在排除清单内的表（如未来新增的业务表）后执行备份
- **THEN** 该表进入备份档，无需修改脚本

### Requirement: 定时执行

宿主机 crontab SHALL 包含一条每日 04:00（Asia/Shanghai）执行备份脚本的条目，stdout/stderr 追加写入 `logs/db-backup.log`；同一时刻至多一个备份进程（重入保护）。

#### Scenario: crontab 条目存在且格式正确

- **WHEN** 执行 `crontab -l`
- **THEN** 存在一行 `0 4 * * *` 通过 `scripts/db/backup-watch.sh run` 先建日志目录再调用备份脚本并追加输出到 `logs/db-backup.log`

### Requirement: 失败可观测

脚本 SHALL 以非零退出码报告失败，并把关键步骤（开始、dump 结果、轮转结果、结束/失败原因）写入 `logs/db-backup.log`，使无人值守失败可从日志与退出码察觉；成功时日志包含本次档名与大小。

#### Scenario: 失败写入日志并可察觉

- **WHEN** 备份过程中任一步骤失败（连接失败/dump 失败/轮转异常）
- **THEN** `logs/db-backup.log` 追加了含时间戳的失败原因行，脚本退出码非零

#### Scenario: 失败或过期告警
- **WHEN** 执行出错或独立每小时检查发现无非空成对档或最新有效档超过 30 小时
- **THEN** 入口 SHALL 非零退出并以 syntopica-backup 标记写系统错误日志，日志目录不存在时仍能告警

