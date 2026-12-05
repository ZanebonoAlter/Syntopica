## MODIFIED Requirements

### Requirement: 归档文章对列表与统计默认不可见

reader 列表与统计查询 SHALL 默认过滤 `archived = false`；文章列表 API SHALL 支持 `archived=true` 查询参数显式返回归档集。

**显式例外（add-home-pipeline-status-page）**：`GET /api/feeds/ingest-stats` 是按 `articles.created_at` 时间窗的**入库流量**统计，SHALL NOT 过滤归档行——`CleanupOldArticles` 会把「pub_date 老但刚入库」的文章立刻归档，过滤会把它们漏算。该例外只允许用于入库流量统计；**存量类**统计（全局 total / unread / favorite、feed 级 article_count / unread_count、活跃窗口计数）仍 SHALL 排除归档行，本 change 不改它们的口径。

#### Scenario: 列表默认不含归档文章

- **GIVEN** feed 存在归档文章
- **WHEN** 用户请求文章列表（不带 archived 参数）
- **THEN** 归档文章不出现在结果中

#### Scenario: 统计口径为活跃数

- **GIVEN** 全库存在归档文章
- **WHEN** 请求全局统计（total/unread/favorite）或 feed 级统计（article_count/unread_count）
- **THEN** 计数仅统计 archived = false 的文章

#### Scenario: 显式查询归档集

- **WHEN** 请求文章列表带 `archived=true`
- **THEN** 返回归档文章

#### Scenario: 入库流量统计不计归档过滤

- **GIVEN** 某文章 `pub_date` 为 30 天前、`created_at` 为 10 分钟前，且已被清理任务归档
- **WHEN** 请求 `GET /api/feeds/ingest-stats?hours=24`
- **THEN** 该文章计入其 feed 的近 24h 入库数；同一请求 SHALL NOT 改变任何存量统计的归档过滤
