package reader

import (
	"github.com/gin-gonic/gin"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/reader/handler"
	"syntopica-backend/internal/reader/search"
)

// RegisterRoutes registers all reader module routes under the given router group.
func RegisterRoutes(rg *gin.RouterGroup) {
	// add-article-search 2.6：搜索聚合端点。Service 在装配层构造——excerpt
	// 构建器在 reader/handler，search 包反向 import 会成环（2.8 后
	// handler 消费 search），由本装配点接线。
	searchRouter := airouter.NewRouter()
	search.SetDefaultService(search.NewService(
		database.DB,
		search.NewSemanticSearcher(database.DB, &search.AirouterEmbedder{Router: searchRouter}),
		&search.AirouterExpander{Router: searchRouter},
		handler.BuildArticleSearchExcerpt,
	))
	rg.GET("/search", search.HandleSearch)

	categories := rg.Group("/categories")
	{
		categories.GET("", handler.GetCategories)
		categories.POST("", handler.CreateCategory)
		categories.PUT("/:category_id", handler.UpdateCategory)
		categories.DELETE("/:category_id", handler.DeleteCategory)
	}

	feeds := rg.Group("/feeds")
	{
		feeds.GET("", handler.GetFeeds)
		// 静态段与 /:feed_id 同级共存（先例：articles 组的 /stats 与 /:article_id）。
		feeds.GET("/board-hit-stats", handler.GetBoardHitStats)
		feeds.GET("/ingest-stats", handler.GetIngestStats)
		feeds.GET("/:feed_id", handler.GetFeed)
		feeds.POST("", handler.CreateFeed)
		feeds.PUT("/:feed_id", handler.UpdateFeed)
		feeds.DELETE("/:feed_id", handler.DeleteFeed)
		feeds.POST("/:feed_id/refresh", handler.RefreshFeed)
		feeds.POST("/fetch", handler.FetchFeed)
		feeds.POST("/refresh-all", handler.RefreshAllFeeds)
	}

	articles := rg.Group("/articles")
	{
		articles.GET("/stats", handler.GetArticlesStats)
		articles.GET("", handler.GetArticles)
		articles.GET("/:article_id", handler.GetArticle)
		articles.POST("/:article_id/tags", handler.RetagArticleHandler)
		// 手动翻译 / 重译单篇（add-feed-auto-translate design D6）：与手动打标端点并排，
		// 不校验 feed 自动翻译开关；已有未完成作业时返回同一 job_id。
		articles.POST("/:article_id/translate", handler.TranslateArticle)
		articles.PUT("/:article_id", handler.UpdateArticle)
		// 疑似 AI 标记的显式重新判定（design D10 / task 4.7）：入队 manual_recheck
		// 作业，绕过判定执行前的「人工结论优先」跳过。
		articles.POST("/:article_id/ai-detection/recheck", handler.RecheckAIDetection)
		articles.PUT("/bulk-update", handler.BulkUpdateArticles)
	}

	opml := rg.Group("")
	{
		opml.POST("/import-opml", handler.ImportOPML)
		opml.GET("/export-opml", handler.ExportOPML)
	}

	contentCompletion := rg.Group("/content-completion")
	{
		contentCompletion.POST("/articles/:article_id/complete", handler.CompleteArticleContent)
		contentCompletion.POST("/feeds/:feed_id/complete-all", handler.CompleteFeedArticles)
		contentCompletion.GET("/articles/:article_id/status", handler.GetCompletionStatus)
		contentCompletion.GET("/overview", handler.GetCompletionOverview)
	}

	firecrawl := rg.Group("/firecrawl")
	{
		firecrawl.POST("/article/:id", handler.CrawlArticle)
		firecrawl.POST("/feed/:id/enable", handler.EnableFeedFirecrawl)
		firecrawl.GET("/status", handler.GetFirecrawlStatus)
		firecrawl.POST("/settings", handler.SaveFirecrawlSettings)
	}
}
