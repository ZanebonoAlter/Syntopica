# tag-merge-retirement Specification

## Purpose

TBD - created by archiving change retire-tag-merge. Update Purpose after archive.

## Requirements

### Requirement: 标签合并功能整体下线

系统 SHALL NOT 再提供标签合并能力：前端不再有「标签合并」入口与 `TagMergePreview`/`TagMergeGroup` 组件；后端 `/api/topic-tags/merge`、`/api/topic-tags/merge-with-name`、`/api/topic-tags/merge-preview*`（含 scan/evaluate 的 SSE 流）与 `/api/embedding/merge-reembedding/*` 路由全部移除（返回 404）；`HardMergeTags`/`MergeTags`/merge 建议扫描与 LLM 评估/merge 再嵌入队列 worker/`RecordMergeSuggestions` 写入调用全部删除；`tagger` 创建新标签时不再写 `tag_merge_suggestions`。

#### Scenario: 旧合并接口 404

- **WHEN** 调用 `POST /api/topic-tags/merge`、`POST /api/topic-tags/merge-with-name`、`GET /api/topic-tags/merge-preview*` 或 `GET /api/embedding/merge-reembedding/status`
- **THEN** 返回 404，且同组保留路由（`GET /api/topic-tags/search`、embedding queue 路由、tag queue 路由）不受影响

#### Scenario: 前端入口消失

- **WHEN** 打开版块态势「更多」菜单
- **THEN** 不渲染 `radar-more-merge` 按钮；其它入口（升级/回填/匹配规则/辅助标签池）仍在

#### Scenario: 后台不再运行 merge re-embedding worker

- **WHEN** 后端启动
- **THEN** 启动日志不再出现 merge re-embedding worker 行，worker 的 Start/Stop 调用与模型注册均已删除

### Requirement: 两张合并相关表由新迁移删除

系统 SHALL 通过新增版本迁移 `20261218_0001` 在事务内 `DROP TABLE IF EXISTS tag_merge_suggestions` 与 `DROP TABLE IF EXISTS merge_reembedding_queues`；历史迁移 SHALL NOT 被改写；迁移幂等（表已不存在不报错）。

#### Scenario: 迁移后表不存在且重启幂等

- **WHEN** 部署重启后查询 `pg_tables`
- **THEN** `tag_merge_suggestions` 与 `merge_reembedding_queues` 均不存在，`schema_migrations` 记录 `20261218_0001`；再次启动迁移链不报错

#### Scenario: 备份脚本同步移除已删表

- **WHEN** 检查 `scripts/db/backup-key-tables.sh` 与 `backup-key-tables.smoke.sh`
- **THEN** 表清单不含 `merge_reembedding_queues`

### Requirement: 保留项不受影响

辅助标签 alias 合并（`AuxiliaryLabelPool` 及其后端接口）、`GET /api/topic-tags/search`、常规 `embedding_queues` 的 event_keyword 刷新、`topic_tag_embeddings` 三类型读取与其它队列 SHALL 与变更前一致。

#### Scenario: 常规标签搜索与辅助标签合并仍可用

- **WHEN** 调用 `GET /api/topic-tags/search?q=AI` 或在辅助标签池执行 alias 合并
- **THEN** 返回 200 且行为不变
