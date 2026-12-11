package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/reader/repository"
	"syntopica-backend/internal/reader/service"
)

type CreateFeedRequest struct {
	Title                 string `json:"title"`
	Description           string `json:"description"`
	URL                   string `json:"url" binding:"required"`
	CategoryID            *uint  `json:"category_id"`
	Icon                  string `json:"icon"`
	Color                 string `json:"color"`
	MaxArticles           int    `json:"max_articles"`
	RefreshInterval       int    `json:"refresh_interval"`
	ArticleSummaryEnabled bool   `json:"article_summary_enabled"`
	CompletionOnRefresh   bool   `json:"completion_on_refresh"`
	MaxCompletionRetries  int    `json:"max_completion_retries"`
	FirecrawlEnabled      bool   `json:"firecrawl_enabled"`
	TaggingEnabled        bool   `json:"tagging_enabled"`
	AutoTranslate         bool   `json:"auto_translate"`
}

type UpdateFeedRequest struct {
	Title                 string `json:"title"`
	Description           string `json:"description"`
	URL                   string `json:"url"`
	CategoryID            *uint  `json:"category_id"`
	Icon                  string `json:"icon"`
	Color                 string `json:"color"`
	MaxArticles           int    `json:"max_articles"`
	RefreshInterval       int    `json:"refresh_interval"`
	ArticleSummaryEnabled *bool  `json:"article_summary_enabled"`
	CompletionOnRefresh   *bool  `json:"completion_on_refresh"`
	MaxCompletionRetries  *int   `json:"max_completion_retries"`
	FirecrawlEnabled      *bool  `json:"firecrawl_enabled"`
	TaggingEnabled        *bool  `json:"tagging_enabled"`
	// AIDetectionEnabled 是订阅源级「AI 生成检测」开关（add-ai-generated-article-
	// detection design D4/D14）：前端 FeedDetailEditor 与其它处理管线 toggle 同层、
	// 即时保存，写的就是这个字段；缺它会让开关看似生效实则不落库。
	AIDetectionEnabled *bool `json:"ai_detection_enabled"`
	AutoTranslate      *bool `json:"auto_translate"`
}

func GetFeeds(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	perPage, _ := strconv.Atoi(c.DefaultQuery("per_page", "20"))
	categoryID, _ := strconv.Atoi(c.Query("category_id"))
	uncategorized := c.Query("uncategorized") == "true"

	query := repository.Repo.DB().Model(&models.Feed{})

	if categoryID > 0 {
		query = query.Where("category_id = ?", categoryID)
	}

	if uncategorized {
		query = query.Where("category_id IS NULL")
	}

	var total int64
	query.Count(&total)

	var feeds []models.Feed
	if err := query.Order("title ASC").Find(&feeds).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	feedIDs := make([]uint, len(feeds))
	for i, f := range feeds {
		feedIDs[i] = f.ID
	}

	type FeedStatRow struct {
		FeedID       uint
		ArticleCount int
		UnreadCount  int
	}
	var statRows []FeedStatRow
	if len(feedIDs) > 0 {
		repository.Repo.DB().Model(&models.Article{}).
			Select("feed_id, COUNT(*) as article_count, SUM(CASE WHEN NOT read THEN 1 ELSE 0 END) as unread_count").
			Where("feed_id IN ?", feedIDs).
			Group("feed_id").
			Scan(&statRows)
	}

	statMap := make(map[uint]models.FeedStats, len(statRows))
	for _, row := range statRows {
		statMap[row.FeedID] = models.FeedStats{
			ArticleCount: row.ArticleCount,
			UnreadCount:  row.UnreadCount,
		}
	}

	data := make([]map[string]interface{}, 0, len(feeds))
	start := 0
	if perPage < 10000 {
		start = (page - 1) * perPage
		if start >= len(feeds) {
			start = len(feeds)
		}
	}
	end := len(feeds)
	if perPage < 10000 {
		end = start + perPage
		if end > len(feeds) {
			end = len(feeds)
		}
	}

	for i := start; i < end; i++ {
		stats := statMap[feeds[i].ID]
		data = append(data, feeds[i].ToDict(&stats))
	}

	resultPage := page
	resultPerPage := perPage
	if perPage >= 10000 {
		resultPage = 1
		resultPerPage = len(feeds)
	}
	if resultPerPage == 0 {
		resultPerPage = 1
	}

	pages := int(total) / resultPerPage
	if int(total)%resultPerPage > 0 {
		pages++
	}
	if perPage >= 10000 {
		pages = 1
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    data,
		"pagination": gin.H{
			"page":     resultPage,
			"per_page": resultPerPage,
			"total":    total,
			"pages":    pages,
		},
	})
}

func GetFeed(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("feed_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Invalid feed ID",
		})
		return
	}

	var feed models.Feed
	if err := repository.Repo.DB().First(&feed, uint(id)).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			c.JSON(http.StatusNotFound, gin.H{
				"success": false,
				"error":   "Feed not found",
			})
		} else {
			c.JSON(http.StatusInternalServerError, gin.H{
				"success": false,
				"error":   err.Error(),
			})
		}
		return
	}

	var stats models.FeedStats
	repository.Repo.DB().Model(&models.Article{}).
		Select("COUNT(*) as article_count, SUM(CASE WHEN NOT read THEN 1 ELSE 0 END) as unread_count").
		Where("feed_id = ? AND archived = ?", feed.ID, false).
		Group("feed_id").
		Scan(&stats)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    feed.ToDict(&stats),
	})
}

// CreateFeed POST /api/feeds — 建源统一走共享建源服务（design D9）：地址规范化 →
// 有界安全抓取 + RSS 解析验证 → 短事务按规范化 URL 去重/建源。handler 只做参数
// 解析与错误映射；验证失败不建源（400），地址已存在返回 409（复用既有 Feed）。
func CreateFeed(c *gin.Context) {
	var req CreateFeedRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Feed URL is required",
		})
		return
	}

	svc := service.NewFeedCreateService(repository.Repo.DB())
	feed, created, err := svc.CreateFeedWithVerification(c.Request.Context(), req.URL, service.FeedCreateOptions{
		Title:                 req.Title,
		Description:           req.Description,
		CategoryID:            req.CategoryID,
		Icon:                  req.Icon,
		Color:                 req.Color,
		MaxArticles:           req.MaxArticles,
		RefreshInterval:       req.RefreshInterval,
		ArticleSummaryEnabled: req.ArticleSummaryEnabled,
		CompletionOnRefresh:   req.CompletionOnRefresh,
		MaxCompletionRetries:  req.MaxCompletionRetries,
		FirecrawlEnabled:      req.FirecrawlEnabled,
		TaggingEnabled:        req.TaggingEnabled,
		AutoTranslate:         req.AutoTranslate,
	})
	if err != nil {
		writeFeedFetchError(c, err)
		return
	}
	if !created {
		c.JSON(http.StatusConflict, gin.H{
			"success": false,
			"error":   "Feed with this URL already exists",
		})
		return
	}

	InvalidateBoardHitStatsCache()

	// 创建成功后异步首刷（design D4）：照手动刷新先同步置 refreshing（创建响应返回后
	// 列表接口即可见「刷新中」），再走同一条 worker 拉文章/解图标。响应仍是同步 201；
	// 首刷失败只写 refresh_status / refresh_error，不回滚建源。409 与验证失败路径不触发。
	markFeedRefreshing(feed.ID)
	go refreshFeedWorker(feed.ID)

	c.JSON(http.StatusCreated, gin.H{
		"success": true,
		"data":    feed.ToDict(&models.FeedStats{}),
		"message": "Feed created successfully",
	})
}

// writeFeedFetchError 输出建源/预览失败：分类错误回 400 并带 error_code；
// 其余（含 DB 失败）回 500。500 分支必须留服务端日志——对外文案已脱敏，
// 不记日志会让真实原因彻底不可查（review R-2）。
func writeFeedFetchError(c *gin.Context, err error) {
	var feedErr *service.FeedFetchError
	if errors.As(err, &feedErr) {
		c.JSON(http.StatusBadRequest, gin.H{
			"success":    false,
			"error":      feedErr.Error(),
			"error_code": feedErr.Code,
		})
		return
	}
	logging.Errorf("feed fetch failed (unclassified): %v | path=%s", err, c.Request.URL.Path)
	c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "处理订阅源失败，请稍后重试。"})
}

func UpdateFeed(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("feed_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Invalid feed ID",
		})
		return
	}

	var feed models.Feed
	if err := repository.Repo.DB().First(&feed, uint(id)).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			c.JSON(http.StatusNotFound, gin.H{
				"success": false,
				"error":   "Feed not found",
			})
		} else {
			c.JSON(http.StatusInternalServerError, gin.H{
				"success": false,
				"error":   err.Error(),
			})
		}
		return
	}

	// Read raw body first to preserve it for later field checking
	rawBody, err := c.GetRawData()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Failed to read request body",
		})
		return
	}

	var bodyMap map[string]interface{}
	if err := json.Unmarshal(rawBody, &bodyMap); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Failed to parse JSON",
		})
		return
	}

	var req UpdateFeedRequest
	if err := json.Unmarshal(rawBody, &req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Invalid request body",
		})
		return
	}

	updates := make(map[string]interface{})
	if req.Title != "" {
		updates["title"] = req.Title
	}
	if req.Description != "" {
		updates["description"] = req.Description
	}
	if req.URL != "" {
		updates["url"] = req.URL
	}
	// presence check: distinguish "field not provided" from "explicitly clear (null)"
	if _, exists := bodyMap["category_id"]; exists {
		updates["category_id"] = req.CategoryID // *uint; nil = clear category
	}
	if req.Icon != "" {
		updates["icon"] = req.Icon
		updates["icon_source"] = "custom"
	}
	if req.Color != "" {
		updates["color"] = req.Color
	}
	if _, exists := bodyMap["max_articles"]; exists {
		updates["max_articles"] = req.MaxArticles
	}
	if _, exists := bodyMap["refresh_interval"]; exists {
		updates["refresh_interval"] = req.RefreshInterval
	}
	if _, exists := bodyMap["article_summary_enabled"]; exists && req.ArticleSummaryEnabled != nil {
		updates["article_summary_enabled"] = *req.ArticleSummaryEnabled
	}
	if _, exists := bodyMap["completion_on_refresh"]; exists && req.CompletionOnRefresh != nil {
		updates["completion_on_refresh"] = *req.CompletionOnRefresh
	}
	if _, exists := bodyMap["max_completion_retries"]; exists && req.MaxCompletionRetries != nil {
		updates["max_completion_retries"] = *req.MaxCompletionRetries
	}
	if _, exists := bodyMap["firecrawl_enabled"]; exists && req.FirecrawlEnabled != nil {
		updates["firecrawl_enabled"] = *req.FirecrawlEnabled
	}
	if _, exists := bodyMap["tagging_enabled"]; exists && req.TaggingEnabled != nil {
		updates["tagging_enabled"] = *req.TaggingEnabled
	}
	if _, exists := bodyMap["ai_detection_enabled"]; exists && req.AIDetectionEnabled != nil {
		updates["ai_detection_enabled"] = *req.AIDetectionEnabled
	}
	if _, exists := bodyMap["auto_translate"]; exists && req.AutoTranslate != nil {
		updates["auto_translate"] = *req.AutoTranslate
	}

	db := repository.Repo.DB()
	var errUpdate error
	if updates["auto_translate"] == false {
		// Serialize the switch with automatic enqueue and cancel pending jobs
		// before the new switch value becomes visible.
		errUpdate = db.Transaction(func(tx *gorm.DB) error {
			if err := tx.Model(&feed).Updates(updates).Error; err != nil {
				return err
			}
			_, err := repository.DeletePendingAutoTranslationJobsByFeed(tx, feed.ID)
			return err
		})
	} else {
		errUpdate = db.Model(&feed).Updates(updates).Error
	}
	if errUpdate != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": errUpdate.Error()})
		return
	}
	if _, exists := bodyMap["tagging_enabled"]; exists {
		InvalidateBoardHitStatsCache()
	}

	// Trigger cleanup if MaxArticles was updated
	if _, exists := bodyMap["max_articles"]; exists {
		repository.Repo.DB().First(&feed, feed.ID)
		feed.MaxArticles = req.MaxArticles
		service.NewFeedService().CleanupOldArticles(&feed)
	}

	var stats models.FeedStats
	repository.Repo.DB().Model(&models.Article{}).
		Select("COUNT(*) as article_count, SUM(CASE WHEN NOT read THEN 1 ELSE 0 END) as unread_count").
		Where("feed_id = ? AND archived = ?", feed.ID, false).
		Group("feed_id").
		Scan(&stats)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    feed.ToDict(&stats),
	})
}

func DeleteFeed(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("feed_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Invalid feed ID",
		})
		return
	}

	var feed models.Feed
	if err := repository.Repo.DB().First(&feed, uint(id)).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			c.JSON(http.StatusNotFound, gin.H{
				"success": false,
				"error":   "Feed not found",
			})
		} else {
			c.JSON(http.StatusInternalServerError, gin.H{
				"success": false,
				"error":   err.Error(),
			})
		}
		return
	}

	// Feed, its articles and the daily-report references to those articles go
	// together: the repository method owns the transaction (heal-dangling-article-refs D2).
	if err := repository.Repo.DeleteFeedCascade(feed.ID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	InvalidateBoardHitStatsCache()

	// Clean up the feed's locally stored icon files (best effort; failures are
	// logged inside and must not block or fail the deletion).
	service.DeleteFeedIconFiles(feed.ID)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Feed deleted successfully",
	})
}

func RefreshFeed(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("feed_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Invalid feed ID",
		})
		return
	}

	var feed models.Feed
	if err := repository.Repo.DB().First(&feed, uint(id)).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"success": false,
			"error":   "Feed not found",
		})
		return
	}

	now := time.Now()
	feed.RefreshStatus = "refreshing"
	feed.LastRefreshAt = &now
	feed.RefreshError = ""
	repository.Repo.DB().Model(&feed).
		Select("refresh_status", "refresh_error", "last_refresh_at").Updates(&feed)

	go func() {
		refreshFeedWorker(uint(id))
	}()

	c.JSON(http.StatusAccepted, gin.H{
		"success": true,
		"message": "Started refreshing feed in background",
	})
}

// refreshFeedWorker 走 FeedService.RefreshFeed 刷新单个订阅源，是手动刷新与创建后首刷
// 共用的唯一后台执行体。包级变量是测试接缝（同 opml.go 的 refreshImportedFeed）：
// 后台刷新会走真实网络 + 全局 repository，单测必须换装无副作用实现，否则 goroutine
// 在用例结束后继续写库、串扰下一个用例。生产语义不变。
var refreshFeedWorker = func(feedID uint) {
	feedService := service.NewFeedService()
	if err := feedService.RefreshFeed(context.Background(), feedID); err != nil {
		return
	}
}

// markFeedRefreshing 把订阅源置为「刷新中」：写 refresh_status / last_refresh_at 并清空
// 上次 refresh_error，与手动刷新 handler 写的字段一致。只动这三列（不像 Save 整行回写），
// 供创建后首刷与 OPML 导入共用。
func markFeedRefreshing(feedID uint) {
	now := time.Now()
	repository.Repo.DB().Model(&models.Feed{}).Where("id = ?", feedID).Updates(map[string]interface{}{
		"refresh_status":  "refreshing",
		"last_refresh_at": &now,
		"refresh_error":   "",
	})
}

func FetchFeed(c *gin.Context) {
	var req struct {
		URL string `json:"url" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "Feed URL is required",
		})
		return
	}

	feedService := service.NewFeedService()
	title, description, err := feedService.FetchFeedPreview(req.URL)
	if err != nil {
		writeFeedFetchError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"title":       title,
			"description": description,
		},
	})
}

func RefreshAllFeeds(c *gin.Context) {
	var feeds []models.Feed
	if err := repository.Repo.DB().Find(&feeds).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	if len(feeds) == 0 {
		c.JSON(http.StatusOK, gin.H{
			"success": true,
			"message": "No feeds to refresh",
		})
		return
	}

	feedIDs := make([]uint, len(feeds))
	for i, feed := range feeds {
		feedIDs[i] = feed.ID
	}

	now := time.Now()
	repository.Repo.DB().Model(&models.Feed{}).Where("id IN ?", feedIDs).
		Updates(map[string]interface{}{
			"refresh_status":  "refreshing",
			"last_refresh_at": &now,
			"refresh_error":   "",
		})

	go func(ids []uint) {
		refreshAllFeedsWorker(ids)
	}(feedIDs)

	c.JSON(http.StatusAccepted, gin.H{
		"success": true,
		"message": "Started refreshing all feeds in background",
		"data": gin.H{
			"total_feeds": len(feeds),
		},
	})
}

func refreshAllFeedsWorker(feedIDs []uint) {
	feedService := service.NewFeedService()
	sem := make(chan struct{}, 3)
	var wg sync.WaitGroup

	for _, id := range feedIDs {
		wg.Add(1)
		sem <- struct{}{}
		go func(feedID uint) {
			defer wg.Done()
			defer func() { <-sem }()
			defer func() {
				if r := recover(); r != nil {
					logging.Errorf("[refresh-all] PANIC refreshing feed %d: %v", feedID, r)
					resetFeedStatus(feedID, fmt.Sprintf("panic: %v", r))
				}
			}()
			if err := feedService.RefreshFeed(context.Background(), feedID); err != nil {
				logging.Errorf("[refresh-all] Error refreshing feed %d: %v", feedID, err)
				// RefreshFeed may not have updated status for some error paths (e.g. feed not found, Save failure)
				resetFeedStatus(feedID, err.Error())
			}
		}(id)
	}
	wg.Wait()
}

// resetFeedStatus sets a feed to "error" status, but only if it's still in "refreshing" state.
// This avoids overwriting a concurrent status change (e.g. from auto-refresh completing it).
func resetFeedStatus(feedID uint, errMsg string) {
	now := time.Now().In(models.ShanghaiTZ)
	repository.Repo.DB().Model(&models.Feed{}).Where("id = ? AND refresh_status = ?", feedID, "refreshing").Updates(map[string]interface{}{
		"refresh_status":  "error",
		"refresh_error":   errMsg,
		"last_refresh_at": &now,
	})
}
