
## 批量预读不能改变处理顺序及入队参数
<!-- goal: G2 -->

backend-go/internal/reader/service/feed_service.go:83–144 首现位置处理 newestEntryByLink，只有成功创建计 MaxArticles；:214–315 旧摘要投影、完整正文比较、按 ID 守卫归档，写成功才清标签并传 existing 给 enqueueArticleProcessing。:177–202 Firecrawl 早返，其他分支判定、打标、翻译需要检查传入 Article 字段，不能直接传裁剪行。

<!-- pinned 2026-12-15T12:48:55Z -->
