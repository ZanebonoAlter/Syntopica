# 表结构变更台账（`SCHEMA_CHANGELOG.md`）
<!-- doc-impact-applies: backend-go/internal/platform/database/ | section=表结构变更台账 -->
> 每次表结构变更（增删表 / 列 / 索引）在这里追加一行——离线可读的跨版本升级清单。
> 规则见 [`_conventions.md`](_conventions.md)「表结构变更规范」；迁移代码在 `backend-go/internal/platform/database/`。
> 迁移版本号 = `schema_migrations.version`，日期 = 迁移版本号前缀（`YYYYMMDD`）。
---
## 变更台账（新条目追加在表尾）

| 日期 | change | 迁移版本 | 动作 | 对象 | 可逆性 | 跨版本注意 | 回退 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-18 | `retire-tag-merge` | `20261218_0001` | DROP-TABLE | `tag_merge_suggestions`、`merge_reembedding_queues` | 不可逆（标签合并功能整体下线，表数据随 DROP 消失；旧表均为自动写入的建议/队列数据，用户 2026-12-18 明确授权） | **旧应用连新库**：旧版启动迁移链会跳过已记录的 `20261218_0001`，但旧版 `AutoMigrate` 仍注册这两个模型，可能把空表重新建回（不报错，需部署新后端并确保迁移记录存在）；**新应用连旧库**：升级首启迁移链直接删除两表，无需手工操作；`/api/topic-tags/merge*`、`/api/embedding/merge-reembedding/*` 返回 404。 | revert 提交 + 重启：旧模型 AutoMigrate 会重建两表（空表，历史建议/队列数据不可恢复）。**回退后再前滚**：`schema_migrations` 已记 `20261218_0001`，迁移链会跳过、不会重跑；若回退期间重建了表，前滚后需手工清理两表（`psql -c` 无 dry-run，先 `count(*)` 留底并确认备份）再启动。当前迁移实现是裸 `DROP TABLE IF EXISTS`（无 `tableExists` 分支，表不存在也不报错）。 |
| 2026-12-16 | `retire-otel-tracing` | `20261216_0001` | DROP-TABLE | `otel_spans` | 不可逆（表数据随 DROP 消失；本就 3 天 TTL、无 UI 消费、备份本就排除） | **旧应用连新库**：旧版启动时 `EnsureTracingTable` 自动重建空表并恢复写入（不报错，但表会重新长回磁盘）。**新应用连旧库**：升级首启迁移链直接 DROP，无需手工操作；`config.yaml` 残留 `tracing:` 段与 `TRACE_*` 环境变量被忽略，不影响启动。 | revert 提交 + 重启：`EnsureTracingTable` 自动重建空表（表结构回来、历史 span 不可恢复）。**回退后再前滚**：`schema_migrations` 已记 `20261216_0001`，迁移链会跳过、不会重跑；若回退期间 `EnsureTracingTable` 重建了空表，前滚后这张表会永久留下——须先手工 `DROP TABLE IF EXISTS otel_spans`（`psql -c` 无 dry-run，先 `count(*)` 留底并确认备份）再启动。当前迁移实现是裸 `DROP TABLE IF EXISTS`（无 `tableExists` 分支，表不存在也不报错），不会因重跑而补删。 |
| 2026-12-19 | `async-ai-call-logs-failures-only` | `20261219_0001` | ALTER-TABLE + DROP-INDEX + CREATE-TABLE | `ai_call_logs`、`idx_ai_call_logs_success`、`ai_call_stats_hourly` | SET LOGGED 与重建索引可逆；崩溃清空的日志不可恢复，删计数表会丢历史统计 | 旧应用连新库照常同步写，启动时旧模型 tag 重建死索引无害；新应用连未迁移库计数 UPSERT 仅告警，观测回退按行统计 | 备份后执行 `ALTER TABLE ai_call_logs SET LOGGED; CREATE INDEX IF NOT EXISTS idx_ai_call_logs_success ON ai_call_logs (success); DROP TABLE IF EXISTS ai_call_stats_hourly;`，再前滚须重新应用迁移 |

---
## 动作词表
`ADD-TABLE` / `DROP-TABLE` / `ADD-COLUMN` / `DROP-COLUMN` / `ALTER-COLUMN` / `ADD-INDEX` / `DROP-INDEX`
