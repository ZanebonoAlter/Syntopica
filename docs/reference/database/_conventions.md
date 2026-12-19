# 表结构变更规范（`database/_conventions.md`）
<!-- doc-impact-applies: backend-go/internal/platform/database/ | section=表结构变更规范 -->
> 本文只回答一个问题：**改表结构（增删表 / 列 / 索引）要走什么流程**。
> 表结构事实本身（FK 真相、向量列、索引与约束总览）在 [`tables/_conventions.md`](tables/_conventions.md)；表结构变更台账在 [`SCHEMA_CHANGELOG.md`](SCHEMA_CHANGELOG.md)。
---
## 表结构变更规范
1. **增 / 删表、列、索引一律走版本迁移**（`backend-go/internal/platform/database/postgres_migrations.go` 或同目录下的 `*_migration.go` 工厂函数），**禁止手工 `psql DDL`**。手工敲的 DDL 不进迁移链，新库与升级库会分叉，灾备恢复重放迁移链时也对不上。
2. **迁移 Description 四段格式**：`动作 | 对象 | 原因 | 回退`。例：`drop-table | otel_spans | 原因 retire-otel-tracing：369 MB 无 UI 消费（仅调试 API，前端零引用） | 回退：revert 提交后 EnsureTracingTable 自动重建空表，历史 span 不可恢复（本就 3 天 TTL）`。`schema_migrations.description` 留在库里，排查时不必翻代码。
3. **删表前核对三件事**：① AutoMigrate / `EnsureXxxTable` 注册已移除（不然重启又建回来）；② 清理任务与读方已移除（`log_cleanup` / API / handler 里不再查这张表）；③ 备份排除清单或保留策略已更新（含该表的备份脚本 / 恢复文档）。
4. **破坏性迁移的门控**：`MIGRATIONS_ALLOW_DESTRUCTIVE` 门控**仅用于「用户数据不可逆」场景**（正文数据、用户配置、不可再生的记录）。纯日志 / 缓存 / 追踪类表经 change 明确授权后可直接执行，**不加门控**——加了门控会让多数部署残留空表壳，手工 `psql DROP` 又绕开了迁移链。
5. **每次结构变更同步追加一行台账**到 [`SCHEMA_CHANGELOG.md`](SCHEMA_CHANGELOG.md)（日期 / change / 迁移版本 / 动作 / 对象 / 可逆性 / 跨版本注意 / 回退）。只靠 `schema_migrations.description` 查不起来（要连库），台账是离线可读的跨版本升级清单。
6. **跨版本兼容性必须写明**：旧应用连新库会怎样、新应用连旧库会怎样（例如旧版应用启动会不会自动重建表、新版应用首启会不会 DROP、残留配置键会不会导致启动失败）。两步都要写，别只写自己那一半。
