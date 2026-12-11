package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	otelCodes "go.opentelemetry.io/otel/codes"
	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/htmltext"
	"syntopica-backend/internal/platform/tracing"
	"syntopica-backend/internal/reader/repository"
	tagging "syntopica-backend/internal/tagmanagement"
)

type ContentCompletionService struct {
	aiService *airouter.AIService
	router    *airouter.Router
}

type ContentCompletionArticleRef struct {
	ID     uint   `json:"id"`
	FeedID uint   `json:"feed_id"`
	Title  string `json:"title"`
}

type ContentCompletionOverview struct {
	PendingCount           int                             `json:"pending_count"`
	ProcessingCount        int                             `json:"processing_count"`
	LiveProcessingCount    int                             `json:"live_processing_count"`
	StaleProcessingCount   int                             `json:"stale_processing_count"`
	CompletedCount         int                             `json:"completed_count"`
	FailedCount            int                             `json:"failed_count"`
	BlockedCount           int                             `json:"blocked_count"`
	TotalCount             int                             `json:"total_count"`
	AIConfigured           bool                            `json:"ai_configured"`
	BlockedReasons         ContentCompletionBlockedReasons `json:"blocked_reasons"`
	StaleProcessingArticle *ContentCompletionArticleRef    `json:"stale_processing_article"`
}

type ContentCompletionBlockedReasons struct {
	WaitingForFirecrawlCount    int `json:"waiting_for_firecrawl_count"`
	FeedDisabledCount           int `json:"feed_disabled_count"`
	AIUnconfiguredCount         int `json:"ai_unconfigured_count"`
	ReadyButMissingContentCount int `json:"ready_but_missing_content_count"`
}

const (
	contentCompletionProcessingLease      = 30 * time.Minute
	contentCompletionClockSkewGracePeriod = 2 * time.Minute
)

func NewContentCompletionService() *ContentCompletionService {
	return &ContentCompletionService{
		aiService: airouter.NewAIService("", "", ""),
		router:    airouter.NewRouter(),
	}
}

func (s *ContentCompletionService) SetAICredentials(baseURL, apiKey, model string) {
	s.aiService = airouter.NewAIService(baseURL, apiKey, model)
}

func (s *ContentCompletionService) IsContentIncomplete(article *models.Article) bool {
	if article.SummaryStatus == "complete" || article.SummaryStatus == "failed" {
		return false
	}

	content := strings.TrimSpace(article.Content)
	if content == "" || content == strings.TrimSpace(article.Description) {
		return true
	}

	if len(content) < 200 {
		return true
	}

	return false
}

func (s *ContentCompletionService) CompleteArticle(ctx context.Context, articleID uint) error {
	ctx, span := otel.Tracer(tracing.ServiceName).Start(ctx, "ContentCompletionService.CompleteArticle")
	defer span.End()
	/*line backend-go/internal/domain/contentprocessing/content_completion_service.go:89:2*/ return s.CompleteArticleWithMetadata(ctx, articleID, false, nil)
}

func (s *ContentCompletionService) CompleteArticleWithForce(ctx context.Context, articleID uint, force bool) error {
	_, span := otel.Tracer(tracing.ServiceName).Start(ctx, "ContentCompletionService.CompleteArticleWithForce")
	defer span.End()
	/*line backend-go/internal/domain/contentprocessing/content_completion_service.go:93:2*/ return s.CompleteArticleWithMetadata(ctx, articleID, force, nil)
}

func (s *ContentCompletionService) CompleteArticleWithMetadata(ctx context.Context, articleID uint, force bool, metadata map[string]any) (err error) {
	_, span := otel.Tracer(tracing.ServiceName).Start(ctx, "ContentCompletionService.CompleteArticleWithMetadata")
	defer span.End()
	defer func() {
		if err != nil {
			span.SetStatus(otelCodes.Error, "error")
			span.RecordError(err)
		}
	}()
	/*line backend-go/internal/domain/contentprocessing/content_completion_service.go:97:2*/ var article models.Article
	if err := repository.Repo.DB().First(&article, articleID).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return fmt.Errorf("article not found")
		}
		return fmt.Errorf("failed to fetch article: %w", err)
	}

	if article.SummaryStatus == "complete" && !force {
		return nil
	}

	var feed models.Feed
	if err := repository.Repo.DB().First(&feed, article.FeedID).Error; err != nil {
		return fmt.Errorf("failed to fetch feed: %w", err)
	}

	if !feed.ArticleSummaryEnabled {
		return fmt.Errorf("AI summary not enabled for this feed")
	}

	// firecrawl 抓取彻底失败（终态 failed）时也允许降级走摘要，用 RSS description
	// 作为内容来源，避免文章因抓取失败永久拿不到摘要。
	if article.FirecrawlStatus != "completed" && article.FirecrawlStatus != "failed" {
		return fmt.Errorf("firecrawl not completed for this article (status=%s)", article.FirecrawlStatus)
	}

	if article.CompletionAttempts >= completionRetryLimit(&feed) && !force {
		article.SummaryStatus = "failed"
		article.CompletionError = "Max retries exceeded"
		article.SummaryProcessingStartedAt = nil
		_ = persistSummaryColumns(&article)
		return fmt.Errorf("max completion retries exceeded")
	}

	if force {
		article.AIContentSummary = ""
		article.ContentForm = ""
		article.SummaryGeneratedAt = nil
	}

	now := currentCompletionTime()
	claimed, err := s.claimArticleForCompletion(article.ID, force, now)
	if err != nil {
		return fmt.Errorf("claim article for completion: %w", err)
	}
	if !claimed {
		return nil
	}

	if err := repository.Repo.DB().First(&article, articleID).Error; err != nil {
		return fmt.Errorf("failed to reload claimed article: %w", err)
	}

	if !s.hasFallbackConfig() {
		if !s.hasRouteConfig() {
			if err := s.persistCompletionFailure(&article, &feed, "AI service not configured"); err != nil {
				return fmt.Errorf("persist completion failure: %w", err)
			}
			return fmt.Errorf("AI service not configured")
		}
	}

	// firecrawl 抓到全文用全文；失败时降级用正文源字段的文本投影。
	//
	// 不能用 article.Description：它是清洗后的纯文本摘要（≤300 字符），且对
	// 「整篇正文被隐藏根节点包裹」的源（智源社区）清洗结果为空串——那样
	// Firecrawl 一失败文章就永久拿不到整理稿。content 是未清洗的源站原文，
	// 比摘要更接近正文。
	//
	// 投影用 PlainTextAll 而非 PlainText：这里要的是「文章里有什么」，源站把
	// 自己的正文藏在 opacity:0 里只是它的样式决定，不代表内容不存在。
	contentToSummarize := strings.TrimSpace(article.FirecrawlContent)
	if contentToSummarize == "" {
		contentToSummarize = htmltext.PlainTextAll(article.Content)
	}
	if contentToSummarize == "" {
		contentToSummarize = strings.TrimSpace(article.Description)
	}
	if contentToSummarize == "" {
		if err := s.persistCompletionFailure(&article, &feed, "No content available for summary"); err != nil {
			return fmt.Errorf("persist completion failure: %w", err)
		}
		return fmt.Errorf("no content available for summary")
	}

	summary, err := s.summarizeContent(article.ID, article.FeedID, article.Title, contentToSummarize, metadata)
	if err != nil {
		if err := s.persistCompletionFailure(&article, &feed, err.Error()); err != nil {
			return fmt.Errorf("persist completion failure: %w", err)
		}
		return fmt.Errorf("AI summarization failed: %w", err)
	}

	now = currentCompletionTime()
	form, cleaned := parseContentFormMark(summary)
	article.AIContentSummary = strings.TrimSpace(cleaned)
	article.ContentForm = form
	article.SummaryStatus = "complete"
	article.CompletionError = ""
	article.SummaryGeneratedAt = &now
	article.SummaryProcessingStartedAt = nil

	if err := persistSummaryColumns(&article); err != nil {
		return fmt.Errorf("failed to save article: %w", err)
	}

	if feed.TaggingEnabled {
		if err := tagging.NewTagJobQueue(repository.Repo.DB()).Enqueue(tagging.TagJobRequest{
			ArticleID:    article.ID,
			FeedName:     feed.Title,
			CategoryName: tagging.FeedCategoryName(feed),
			ForceRetag:   false,
			Reason:       "summary_completed",
		}); err != nil {
			return fmt.Errorf("enqueue retag job after completion: %w", err)
		}
	}

	return nil
}

func (s *ContentCompletionService) ListReadyArticles(limit int) ([]models.Article, error) {
	var articles []models.Article
	staleBefore := staleCompletionStartedBefore(currentCompletionTime())

	query := repository.Repo.DB().
		Joins("JOIN feeds ON feeds.id = articles.feed_id").
		Where("articles.firecrawl_status IN ?", []string{"completed", "failed"}).
		Where("feeds.article_summary_enabled = ?", true).
		Where("feeds.completion_on_refresh = ?", true).
		Where("articles.summary_status = ? OR (articles.summary_status = ? AND (articles.summary_processing_started_at IS NULL OR articles.summary_processing_started_at <= ?))", "incomplete", "pending", staleBefore).
		Omit("tag_count", "relevance_score").
		Preload("Feed")

	if limit > 0 {
		query = query.Limit(limit)
	}

	if err := query.Find(&articles).Error; err != nil {
		return nil, err
	}

	return articles, nil
}

func (s *ContentCompletionService) GetOverview() (*ContentCompletionOverview, error) {
	overview := &ContentCompletionOverview{}
	overview.AIConfigured = s.hasFallbackConfig() || s.hasRouteConfig()

	countQuery := []struct {
		assign func(int64)
		query  func(*gorm.DB) *gorm.DB
	}{
		{
			assign: func(count int64) { overview.PendingCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).
					Joins("JOIN feeds ON feeds.id = articles.feed_id").
					Where("articles.firecrawl_status = ? AND articles.summary_status = ?", "completed", "incomplete").
					Where("feeds.article_summary_enabled = ?", true)
			},
		},
		{
			assign: func(count int64) { overview.ProcessingCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).Where("summary_status = ?", "pending")
			},
		},
		{
			assign: func(count int64) { overview.CompletedCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).Where("summary_status = ?", "complete")
			},
		},
		{
			assign: func(count int64) { overview.FailedCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).Where("summary_status = ?", "failed")
			},
		},
		{
			assign: func(count int64) { overview.BlockedCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).
					Joins("JOIN feeds ON feeds.id = articles.feed_id").
					Where("articles.summary_status = ?", "incomplete").
					Where("articles.firecrawl_status <> ? OR feeds.article_summary_enabled = ?", "completed", false)
			},
		},
		{
			assign: func(count int64) { overview.TotalCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{})
			},
		},
	}

	for _, item := range countQuery {
		var count int64
		if err := item.query(repository.Repo.DB()).Count(&count).Error; err != nil {
			return nil, err
		}
		item.assign(count)
	}

	staleBefore := staleCompletionStartedBefore(currentCompletionTime())
	var staleCount int64
	if err := repository.Repo.DB().Model(&models.Article{}).
		Where("summary_status = ?", "pending").
		Where("summary_processing_started_at IS NULL OR summary_processing_started_at <= ?", staleBefore).
		Count(&staleCount).Error; err != nil {
		return nil, err
	}
	overview.StaleProcessingCount = int(staleCount)
	overview.LiveProcessingCount = 0

	var staleArticle models.Article
	if err := repository.Repo.DB().Where("summary_status = ?", "pending").Where("summary_processing_started_at IS NULL OR summary_processing_started_at <= ?", staleBefore).Order("summary_processing_started_at ASC").Order("created_at ASC").First(&staleArticle).Error; err == nil {
		overview.StaleProcessingArticle = ToArticleRef(staleArticle)
	}

	blockedQueries := []struct {
		assign func(int64)
		query  func(*gorm.DB) *gorm.DB
	}{
		{
			assign: func(count int64) { overview.BlockedReasons.WaitingForFirecrawlCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).
					Joins("JOIN feeds ON feeds.id = articles.feed_id").
					Where("articles.summary_status = ?", "incomplete").
					Where("feeds.article_summary_enabled = ?", true).
					Where("articles.firecrawl_status <> ?", "completed")
			},
		},
		{
			assign: func(count int64) { overview.BlockedReasons.FeedDisabledCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).
					Joins("JOIN feeds ON feeds.id = articles.feed_id").
					Where("articles.summary_status = ?", "incomplete").
					Where("feeds.article_summary_enabled = ?", false)
			},
		},
		{
			assign: func(count int64) { overview.BlockedReasons.ReadyButMissingContentCount = int(count) },
			query: func(db *gorm.DB) *gorm.DB {
				return db.Model(&models.Article{}).
					Joins("JOIN feeds ON feeds.id = articles.feed_id").
					Where("articles.firecrawl_status = ? AND articles.summary_status = ?", "completed", "incomplete").
					Where("feeds.article_summary_enabled = ?", true).
					Where("TRIM(COALESCE(articles.firecrawl_content, '')) = ''")
			},
		},
	}

	for _, item := range blockedQueries {
		var count int64
		if err := item.query(repository.Repo.DB()).Count(&count).Error; err != nil {
			return nil, err
		}
		item.assign(count)
	}

	if !overview.AIConfigured {
		overview.BlockedReasons.AIUnconfiguredCount = overview.PendingCount
	}

	return overview, nil
}

func (s *ContentCompletionService) hasRouteConfig() bool {
	if s.router == nil {
		return false
	}
	model, vendor, _, err := s.router.ResolvePrimaryModel(airouter.CapabilitySummary)
	return err == nil && model != nil && vendor != nil &&
		strings.TrimSpace(vendor.BaseURL) != "" &&
		strings.TrimSpace(model.Name) != ""
}

func (s *ContentCompletionService) hasFallbackConfig() bool {
	return s.aiService != nil &&
		strings.TrimSpace(s.aiService.BaseURL) != "" &&
		strings.TrimSpace(s.aiService.Model) != ""
}

func (s *ContentCompletionService) summarizeContent(articleID uint, feedID uint, title, content string, metadata map[string]any) (string, error) {
	requestMeta := map[string]any{
		"article_id": articleID,
		"feed_id":    feedID,
		"title":      title,
	}
	for key, value := range metadata {
		requestMeta[key] = value
	}

	if s.router != nil {
		maxTokens := 16000
		result, err := s.router.Chat(context.Background(), airouter.ChatRequest{
			Operation:  "reader.content_completion",
			Capability: airouter.CapabilitySummary,
			Messages: []airouter.Message{
				{Role: "system", Content: s.aiService.GetSystemPrompt("zh")},
				{Role: "user", Content: s.aiService.PrepareArticleContent(title, content)},
			},
			MaxTokens: &maxTokens,
			Metadata:  requestMeta,
		})
		if err == nil {
			return strings.TrimSpace(result.Content), nil
		}
		if !s.hasFallbackConfig() {
			return "", err
		}
	}

	return s.aiService.SummarizeArticle(title, content, "zh")
}

func (s *ContentCompletionService) persistCompletionFailure(article *models.Article, feed *models.Feed, message string) error {
	article.CompletionError = message
	article.SummaryProcessingStartedAt = nil
	if article.CompletionAttempts >= completionRetryLimit(feed) {
		article.SummaryStatus = "failed"
	} else {
		article.SummaryStatus = "incomplete"
	}
	return persistSummaryColumns(article)
}

// Don't overwrite the translation or other article fields written during the model call.
func persistSummaryColumns(article *models.Article) error {
	return repository.Repo.DB().Model(&models.Article{}).
		Where("id = ?", article.ID).
		Updates(map[string]any{
			"summary_status":                article.SummaryStatus,
			"summary_generated_at":          article.SummaryGeneratedAt,
			"summary_processing_started_at": article.SummaryProcessingStartedAt,
			"completion_attempts":           article.CompletionAttempts,
			"completion_error":              article.CompletionError,
			"content_form":                  article.ContentForm,
			"ai_content_summary":            article.AIContentSummary,
		}).Error
}

func completionRetryLimit(feed *models.Feed) int {
	if feed == nil || feed.MaxCompletionRetries <= 0 {
		return 1
	}
	return feed.MaxCompletionRetries
}

func currentCompletionTime() time.Time {
	return time.Now().In(models.ShanghaiTZ)
}

func staleCompletionStartedBefore(now time.Time) time.Time {
	return now.Add(-(contentCompletionProcessingLease + contentCompletionClockSkewGracePeriod))
}

func (s *ContentCompletionService) claimArticleForCompletion(articleID uint, force bool, now time.Time) (bool, error) {
	updates := map[string]any{
		"summary_status":                "pending",
		"completion_error":              "",
		"summary_processing_started_at": now,
		"completion_attempts":           gorm.Expr("completion_attempts + 1"),
	}
	if force {
		updates["ai_content_summary"] = ""
		updates["content_form"] = ""
		updates["summary_generated_at"] = nil
	}

	query := repository.Repo.DB().Model(&models.Article{}).Where("id = ?", articleID)
	if force {
		query = query.Where("summary_status <> ? OR summary_processing_started_at IS NULL OR summary_processing_started_at <= ?", "pending", staleCompletionStartedBefore(now))
	} else {
		query = query.Where("summary_status = ? OR (summary_status = ? AND (summary_processing_started_at IS NULL OR summary_processing_started_at <= ?))", "incomplete", "pending", staleCompletionStartedBefore(now))
	}

	result := query.Updates(updates)
	if result.Error != nil {
		return false, result.Error
	}

	return result.RowsAffected > 0, nil
}

func ToArticleRef(article models.Article) *ContentCompletionArticleRef {
	return &ContentCompletionArticleRef{
		ID:     article.ID,
		FeedID: article.FeedID,
		Title:  article.Title,
	}
}
