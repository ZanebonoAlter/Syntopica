# 表结构变更台账（`SCHEMA_CHANGELOG.md`）
<!-- doc-impact-applies: backend-go/internal/platform/database/ | section=表结构变更台账 -->
> 每次表结构变更（增删表 / 列 / 索引）在这里追加一行——离线可读的跨版本升级清单。
> 规则见 [`_conventions.md`](_conventions.md)「表结构变更规范」；迁移代码在 `backend-go/internal/platform/database/`。
> 迁移版本号 = `schema_migrations.version`，日期 = 迁移版本号前缀（`YYYYMMDD`）。
---
## 变更台账（新条目追加在表尾）

| 日期 | change | 迁移版本 | 动作 | 对象 | 可逆性 | 跨版本注意 | 回退 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-16 | `retire-otel-tracing` | `20261216_0001` | DROP-TABLE | `otel_spans` | 不可逆（表数据随 DROP 消失；本就 3 天 TTL、无 UI 消费、备份本就排除） | **旧应用连新库**：旧版启动时 `EnsureTracingTable` 自动重建空表并恢复写入（不报错，但表会重新长回磁盘）。**新应用连旧库**：升级首启迁移链直接 DROP，无需手工操作；`config.yaml` 残留 `tracing:` 段与 `TRACE_*` 环境变量被忽略，不影响启动。 | revert 提交 + 重启：`EnsureTracingTable` 自动重建空表（表结构回来、历史 span 不可恢复）。**回退后再前滚**：`schema_migrations` 已记 `20261216_0001`，迁移链会跳过、不会重跑；若回退期间 `EnsureTracingTable` 重建了空表，前滚后这张表会永久留下——须先手工 `DROP TABLE IF EXISTS otel_spans`（`psql -c` 无 dry-run，先 `count(*)` 留底并确认备份）再启动。当前迁移实现是裸 `DROP TABLE IF EXISTS`（无 `tableExists` 分支，表不存在也不报错），不会因重跑而补删。 |

---
## 动作词表
`ADD-TABLE` / `DROP-TABLE` / `ADD-COLUMN` / `DROP-COLUMN` / `ALTER-COLUMN` / `ADD-INDEX` / `DROP-INDEX`
