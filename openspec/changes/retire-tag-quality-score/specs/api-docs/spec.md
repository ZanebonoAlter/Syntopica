## MODIFIED Requirements

### Requirement: schedulers.md SHALL list all registered schedulers

The `api/schedulers.md` document SHALL list exactly the schedulers registered in `backend-go/internal/app/runtime.go`, each with name, alias (if any), and description.

#### Scenario: Scheduler list matches runtime.go
- **WHEN** a developer reads the "支持的调度器" section
- **THEN** the table SHALL include every scheduler registered via `registry.Register` in `runtime.go`, among them:
  - `auto_refresh` - 自动刷新 RSS
  - `preference_profile_update` - 更新阅读偏好画像
  - `content_completion`（别名 `ai_summary`）- 文章内容补全
  - `firecrawl` - Firecrawl 全文抓取
  - `blocked_article_recovery` - 恢复阻塞文章
  - `daily_report` - 生成语义板日报
  - `topic_tag_maintenance` - 标签维护（对账辅助标签 ref_count、仅更新有变化的标签 feed_count、清理孤儿辅助标签）
  - `log_cleanup` - 清理过期日志与追踪数据
  - `aux_label_cleanup` - 清理无活跃引用的辅助标签

#### Scenario: BlockedArticleRecovery is visible
- **WHEN** a developer queries `GET /api/schedulers/status`
- **THEN** the response SHALL include `blocked_article_recovery`
- **AND** the scheduler SHALL be triggerable via `POST /api/schedulers/blocked_article_recovery/trigger`

#### Scenario: 已下线的质量分任务不再列出
- **WHEN** a developer reads the "支持的调度器" section
- **THEN** the table SHALL NOT list `tag_quality_score`（已于 retire-tag-quality-score 下线；`topic_tags.quality_score` 列冻结、无消费方）
