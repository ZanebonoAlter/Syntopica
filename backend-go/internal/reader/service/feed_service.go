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
	"syntopica-backend/internal/platform/htmltext"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/safefetch"
	"syntopica-backend/internal/platform/tracing"
	"syntopica-backend/internal/reader/repository"
	tagging "syntopica-backend/internal/tagmanagement"
)

// descriptionSummaryMaxRunes bounds the stored article summary length
// (spec article-description-sanitization: ≤300 字符). It shares the cleaning
// implementation with the list lede (internal/platform/htmltext) — same
// source, different cap: excerpt ≤200, summary ≤300.
const descriptionSummaryMaxRunes = 300

// feedLookupBatchSize caps how many distinct links one refresh dedupe SELECT
// carries. It is an initial ceiling, not a byte limit: long bodies still need
// peak-memory measurement.
const feedLookupBatchSize = 50

type FeedService struct {
	rssParser *RSSParser
	iconStore *IconStore
}

func NewFeedService() *FeedService {
	return &FeedService{
		rssParser: NewRSSParser(),
		iconStore: DefaultIconStore(),
	}
}

func (s *FeedService) RefreshFeed(ctx context.Context, feedID uint) (err error) {
	_, span := otel.Tracer(tracing.ServiceName).Start(ctx, "FeedService.RefreshFeed")
	defer span.End()
	defer func() {
		if err != nil {
			span.SetStatus(otelCodes.Error, "error")
			span.RecordError(err)
		}
	}()
	/*line backend-go/internal/domain/feeds/service.go:26:2*/ var feed models.Feed
	if err := repository.Repo.DB().First(&feed, feedID).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return fmt.Errorf("feed not found")
		}
		return err
	}

	parsed, err := s.rssParser.ParseFeedURL(feed.URL)
	if err != nil {
		s.updateFeedError(&feed, err)
		return err
	}

	now := time.Now().In(models.ShanghaiTZ)
	feed.Title = parsed.Title
	feed.Description = parsed.Description
	feed.LastUpdated = &now
	feed.LastRefreshAt = &now
	feed.RefreshStatus = "success"
	feed.RefreshError = ""

	if newIcon, newSource, ok := s.resolveFeedIcon(feed.ID, feed.Icon, feed.IconSource, parsed.Image, parsed.Link); ok {
		feed.Icon = newIcon
		feed.IconSource = newSource
	}

	// 文档内每个 link 只处理一个变体：先按 pubDate 最新选代表（pubDate 缺失或
	// 相等时回退首现，不再依赖「RSS 文档 newest-first」这条无法校验的惯例），
	// 再按首现位置收集待处理条目。遍历仍按文档顺序、在首现位置处理选中的
	// 变体，保持 MaxArticles「文档靠前优先」的既有语义；同 link 的后续副本
	// 跳过——同一文档内的重复副本即使首次处理失败也不该再走一遍。
	variants := newestEntryByLink(parsed.Entries)
	seenInDoc := make(map[string]bool, len(variants))
	orderedEntries := make([]ParsedEntry, 0, len(variants))
	for _, entry := range parsed.Entries {
		if entry.Link == "" {
			continue
		}
		if seenInDoc[entry.Link] {
			continue
		}
		seenInDoc[entry.Link] = true
		if chosen, ok := variants[entry.Link]; ok {
			entry = chosen
		}
		orderedEntries = append(orderedEntries, entry)
	}

	articlesAdded := 0
	for start := 0; start < len(orderedEntries); start += feedLookupBatchSize {
		end := start + feedLookupBatchSize
		if end > len(orderedEntries) {
			end = len(orderedEntries)
		}
		batch := orderedEntries[start:end]
		links := make([]string, 0, len(batch))
		for _, entry := range batch {
			links = append(links, entry.Link)
		}

		rows, lookupErr := repository.Repo.LookupFeedArticlesByLinks(feed.ID, links)
		if lookupErr != nil {
			// A failed dedupe read must not be mistaken for a batch of misses:
			// drop the whole batch, keep rows committed by earlier batches, do
			// not write success metadata or run cleanup, and report failure.
			wrapped := fmt.Errorf("lookup feed %d articles (batch ending at %d): %w", feed.ID, end, lookupErr)
			s.updateFeedError(&feed, wrapped)
			return wrapped
		}
		byLink := make(map[string]repository.FeedArticleProjection, len(rows))
		for _, row := range rows {
			// Order("id ASC") makes the first row the lowest id, matching the
			// old First(Order("id ASC")) representative for legacy duplicate rows.
			if _, exists := byLink[row.Link]; !exists {
				byLink[row.Link] = row
			}
		}

		reachedLimit := false
		for _, entry := range batch {
			if existing, ok := byLink[entry.Link]; ok {
				// Same link already stored in this feed: apply the update
				// semantics (dedupe-rss-articles D2) — skip when content is
				// unchanged, refresh the stored row when it actually changed.
				// Titles no longer participate in dedupe (live-news feeds roll
				// titles under one URL).
				if err := s.refreshExistingArticle(feed, entry, existing); err != nil {
					logging.Warnf("Error refreshing existing article for link %s (feed %d): %v", entry.Link, feed.ID, err)
				}
				continue
			}

			article := s.buildArticleFromEntry(feed, entry)

			if article.PubDate == nil {
				now := time.Now().In(models.ShanghaiTZ)
				article.PubDate = &now
			}

			if err := repository.Repo.DB().Create(&article).Error; err != nil {
				// Unique-index conflicts from a concurrent refresh of the same feed
				// land here and are swallowed on purpose (dedupe-rss-articles D5).
				continue
			}

			if err := s.enqueueArticleProcessing(feed, article, models.TranslationReasonArticleCreated); err != nil {
				logging.Errorf("Error enqueueing processing for article %d (feed %d): %v", article.ID, feed.ID, err)
			}

			articlesAdded++
			if feed.MaxArticles > 0 && articlesAdded >= feed.MaxArticles {
				reachedLimit = true
				break
			}
		}
		if reachedLimit {
			break
		}
	}

	s.CleanupOldArticles(&feed)

	// Don't save the stale processing switches: the refresh outlives edits to the feed.
	return repository.Repo.DB().Model(&feed).
		Select("title", "description", "last_updated", "last_refresh_at", "refresh_status", "refresh_error", "icon", "icon_source").
		Updates(&feed).Error
}

// newestEntryByLink 按 link 分组选代表：同 link 多次出现时取 pubDate 最新的
// 变体；pubDate 缺失或相等时保留首次出现的那个（稳定回退，不依赖条目顺序）。
// 空 link 不参与（调用方直接跳过）。
func newestEntryByLink(entries []ParsedEntry) map[string]ParsedEntry {
	best := make(map[string]ParsedEntry, len(entries))
	for _, entry := range entries {
		if entry.Link == "" {
			continue
		}
		current, seen := best[entry.Link]
		if !seen {
			best[entry.Link] = entry
			continue
		}
		if entry.PubDate != nil && (current.PubDate == nil || entry.PubDate.After(*current.PubDate)) {
			best[entry.Link] = entry
		}
	}
	return best
}

func (s *FeedService) enqueueArticleProcessing(feed models.Feed, article models.Article, translationReason string) error {
	if feed.FirecrawlEnabled {
		return repository.NewFirecrawlJobQueue(repository.Repo.DB()).Enqueue(article)
	}

	// 疑似 AI 判定与打标/抓取相互独立（design D4 ③）：feed 未开全文抓取时，文章
	// 入库（含内容刷新）即用 RSS 正文判定。入队失败只记日志——不得阻断文章入库或
	// 打标（spec「判定失败不影响打标」）。
	if err := EnqueueAIDetectionJob(repository.Repo.DB(), &feed, article.ID, AIDetectionReasonArticleIngested); err != nil {
		logging.Warnf("Error enqueueing AI detection for article %d (feed %d): %v", article.ID, feed.ID, err)
	}

	var tagErr error
	if feed.TaggingEnabled {
		tagErr = tagging.NewTagJobQueue(repository.Repo.DB()).Enqueue(tagging.TagJobRequest{
			ArticleID:    article.ID,
			FeedName:     feed.Title,
			CategoryName: tagging.FeedCategoryName(feed),
			Reason:       "article_created",
		})
	}
	if err := EnqueueAutoTranslationJob(repository.Repo.DB(), &feed, &article, translationReason); err != nil {
		logging.Warnf("Error enqueueing translation for article %d (feed %d): %v", article.ID, feed.ID, err)
	}
	return tagErr
}

// refreshExistingArticle applies the update semantics for an RSS entry whose
// link already exists in the feed (dedupe-rss-articles D2):
//
//   - title+summary+body unchanged → no-op (zero processing-chain cost);
//   - any of them changed → UPDATE content fields, reset the processing-chain
//     state exactly like a fresh insert (buildArticleFromEntry rules), clear
//     derived fields (crawl body / AI summary / completion bookkeeping), drop
//     stale topic tags, and re-enqueue processing. Retagging then rides the
//     existing completion-event path (tag_jobs reasons firecrawl_completed /
//     summary_completed / article_created) instead of calling the AI inline.
func (s *FeedService) refreshExistingArticle(feed models.Feed, entry ParsedEntry, existing repository.FeedArticleProjection) error {
	// 归档行是冻结快照（article-archive-instead-of-delete 语义的延伸）：不再跟进
	// 上游标题/正文修订，不清标签、不重入队——全量历史型源每轮回放归档行时不再
	// 产生写放大与无效作业。feed 元数据（title/last_refresh_at 等）照常更新，不受
	// 影响。归档是单向的：全仓没有置回 archived=false 的入口（当前无解档功能），
	// 若产品需要解档，届时再回到下面的正常比较路径。
	if existing.Archived {
		return nil
	}

	// The comparison must run against the CLEANED values on BOTH sides: the
	// stored summary is the plain-text projection of the source description
	// (≤300 runes), while the entry still carries the source document.
	// Comparing the raw entry against the stored row would never match for a
	// feed that ships the whole article as the item description (智源社区
	// does), so every refresh would re-run the whole processing chain.
	//
	// The stored side can still carry markup when the cleaning contract moved
	// after the row was written (the 62k-row backfill, or any future projection
	// change): normalize it through the same PlainSummary projection instead of
	// comparing across two different keys. Clean stored values short-circuit on
	// HasMarkup and compare as plain strings at zero parsing cost.
	//
	// The body source must be compared too: the cleaned summary is capped at
	// 300 runes, so a body change past that cap is invisible in the summary
	// but still has to refresh the row.
	storedDesc := existing.Description
	if htmltext.HasMarkup(storedDesc) {
		storedDesc = htmltext.PlainSummary(storedDesc, descriptionSummaryMaxRunes)
	}
	fresh := s.buildArticleFromEntry(feed, entry)
	if existing.Title == fresh.Title && storedDesc == fresh.Description && existing.Content == fresh.Content {
		return nil
	}

	updates := map[string]interface{}{
		"title":                         fresh.Title,
		"description":                   fresh.Description,
		"content":                       fresh.Content,
		"image_url":                     fresh.ImageURL,
		"author":                        fresh.Author,
		"summary_status":                fresh.SummaryStatus,
		"summary_generated_at":          nil,
		"summary_processing_started_at": nil,
		"completion_attempts":           0,
		"completion_error":              "",
		"content_form":                  "",
		"ai_content_summary":            "",
		"firecrawl_status":              fresh.FirecrawlStatus,
		"firecrawl_error":               "",
		"firecrawl_content":             "",
		"firecrawl_crawled_at":          nil,
	}
	repository.InvalidateArticleTranslation(updates)
	if fresh.PubDate != nil {
		updates["pub_date"] = fresh.PubDate
	}
	result := repository.Repo.DB().Model(&models.Article{}).
		Where("id = ? AND feed_id = ? AND link = ? AND COALESCE(archived, false) = false", existing.ID, feed.ID, existing.Link).
		Where("COALESCE(title, '') = ? AND COALESCE(description, '') = ? AND COALESCE(content, '') = ?", existing.Title, existing.Description, existing.Content).
		Updates(updates)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		// Lost a race with archive/delete/concurrent revision after the batch
		// pre-read: the stored row no longer matches the snapshot this update
		// was built from, so leave it alone (no tag drop, no re-enqueue).
		return nil
	}

	// Stale tags describe the old content: drop them (retag re-creates any
	// still-relevant tags once the refreshed chain completes).
	var oldTagIDs []uint
	if err := repository.Repo.DB().Model(&models.ArticleTopicTag{}).
		Where("article_id = ?", existing.ID).
		Pluck("topic_tag_id", &oldTagIDs).Error; err != nil {
		return err
	}
	if err := repository.Repo.DB().Where("article_id = ?", existing.ID).
		Delete(&models.ArticleTopicTag{}).Error; err != nil {
		return err
	}
	tagging.CleanupOrphanedTags(oldTagIDs)

	// The counter must follow the edges just dropped (the merge migration and
	// the cross-feed reuse path both maintain it; the read path only recomputes
	// it for some endpoints). Raw SQL on purpose: the model marks tag_count as
	// read-only (`gorm:"->"`), so GORM's Update() would silently skip it.
	if err := repository.Repo.DB().Exec(
		"UPDATE articles SET tag_count = (SELECT COUNT(*) FROM article_topic_tags WHERE article_id = ?) WHERE id = ?",
		existing.ID, existing.ID).Error; err != nil {
		logging.Warnf("Error recomputing tag_count for refreshed article %d: %v", existing.ID, err)
	}

	// Queue consumers only need identity fields on a revision: Firecrawl
	// snapshots ID+Link, detection and tagging key on ID, and translation
	// reloads the current feed switches and article row inside its own
	// transaction. Never pass unprojected fields as zero values.
	if err := s.enqueueArticleProcessing(feed, models.Article{
		ID:     existing.ID,
		FeedID: existing.FeedID,
		Link:   existing.Link,
	}, models.TranslationReasonContentChanged); err != nil {
		logging.Errorf("Error enqueueing processing for refreshed article %d (feed %d): %v", existing.ID, feed.ID, err)
	}
	return nil
}

func (s *FeedService) updateFeedError(feed *models.Feed, err error) {
	now := time.Now().In(models.ShanghaiTZ)
	feed.RefreshStatus = "error"
	feed.RefreshError = err.Error()
	feed.LastRefreshAt = &now
	repository.Repo.DB().Model(feed).
		Select("refresh_status", "refresh_error", "last_refresh_at").Updates(feed)
}

func (s *FeedService) CleanupOldArticles(feed *models.Feed) {
	maxArticles := feed.MaxArticles
	if maxArticles <= 0 || maxArticles >= 9999 {
		return
	}

	// Only active articles count against the window — archived rows must not
	// erode it (design D4), otherwise every refresh would archive fresh
	// articles while the feed fills up with historical archived rows.
	var articleCount int64
	repository.Repo.DB().Model(&models.Article{}).
		Where("feed_id = ? AND archived = ?", feed.ID, false).
		Count(&articleCount)

	logging.Infof("[cleanup] feed %d: max=%d, active=%d", feed.ID, maxArticles, articleCount)

	if int(articleCount) <= maxArticles {
		logging.Infof("[cleanup] feed %d: skip, active article count within limit", feed.ID)
		return
	}

	var allArticles []struct {
		ID       uint
		Favorite bool
	}
	repository.Repo.DB().Model(&models.Article{}).
		Select("id, favorite").
		Where("feed_id = ? AND archived = ?", feed.ID, false).
		Order("pub_date DESC").
		Find(&allArticles)

	var keepIDs []uint
	candidates := make([]uint, 0)

	for _, a := range allArticles {
		if a.Favorite {
			keepIDs = append(keepIDs, a.ID)
		} else {
			candidates = append(candidates, a.ID)
		}
	}

	logging.Infof("[cleanup] feed %d: keep=%d (favorite), archive candidates=%d", feed.ID, len(keepIDs), len(candidates))

	remaining := maxArticles - len(keepIDs)
	if len(candidates) > 0 {
		toArchive := candidates
		if remaining > 0 && len(candidates) > remaining {
			toArchive = candidates[remaining:]
		}
		if len(toArchive) > 0 {
			logging.Infof("[cleanup] feed %d: archiving %d articles, IDs=%v", feed.ID, len(toArchive), toArchive)

			// Behaviors go away; the row, its text fields and its
			// article_topic_tags edges stay (edges are reclaimed by the
			// time-window GC, not by archiving).
			repository.Repo.DB().Where("article_id IN ?", toArchive).Delete(&models.ReadingBehavior{})

			// Archive the rows (search_vector retired with add-article-search
			// migration 20261013_0002 — nothing else to clear).
			repository.Repo.DB().Model(&models.Article{}).Where("id IN ?", toArchive).
				Updates(map[string]interface{}{"archived": true})
		} else {
			logging.Infof("[cleanup] feed %d: no articles to archive", feed.ID)
		}
	}
}

func (s *FeedService) FetchFeedPreview(feedURL string) (title, description string, err error) {
	_, parsed, err := verifySubscriptionURL(context.Background(), feedURL, safefetch.Options{})
	if err != nil {
		return "", "", err
	}
	return parsed.Title, parsed.Description, nil
}

func (s *FeedService) buildArticleFromEntry(feed models.Feed, entry ParsedEntry) models.Article {
	article := models.Article{
		FeedID: feed.ID,
		Title:  entry.Title,
		// The summary is cleaned at the ingestion boundary: some feeds put the
		// whole article HTML into the item description (智源社区 does), and the
		// reader would then render a multi-kilobyte third-party document as
		// the lede.
		Description:     htmltext.PlainSummary(entry.Description, descriptionSummaryMaxRunes),
		Content:         entry.Content,
		Link:            entry.Link,
		ImageURL:        entry.ImageURL,
		PubDate:         entry.PubDate,
		Author:          entry.Author,
		SummaryStatus:   "complete",
		FirecrawlStatus: "completed",
	}

	if feed.FirecrawlEnabled {
		article.FirecrawlStatus = "pending"
		if feed.ArticleSummaryEnabled && feed.CompletionOnRefresh {
			article.SummaryStatus = "incomplete"
		}
	} else if feed.ArticleSummaryEnabled && feed.CompletionOnRefresh {
		article.SummaryStatus = "pending"
	}

	return article
}

// localIconPresent reports whether the local icon file backing a DB-stored
// "/icons/..." path is still on disk. An unwired store (partial construction)
// keeps the legacy freeze semantics rather than risking a nil dereference in
// the download pipeline.
func (s *FeedService) localIconPresent(localIconPath string) bool {
	if s.iconStore == nil {
		return true
	}
	return s.iconStore.LocalIconExists(localIconPath)
}

// resolveFeedIcon applies the icon source state machine and the candidate
// download pipeline to decide whether and how to recompute a feed's icon.
//
// Skip rules:
//   - custom (or any non-empty non-auto/fallback source) → frozen, never touched;
//   - auto + icon already a local /icons/ path **whose file still exists on
//     disk** → frozen (a good downloaded icon must not be clobbered by a
//     transient remote failure: no download, no homepage probe);
//   - auto + local /icons/ path whose file is gone (icon dir wiped, or the DB
//     was restored from a dump without the runtime files) → the pipeline runs
//     again to heal the dangling path;
//   - auto + still-remote icon (legacy unlocalized data) → pipeline runs to
//     complete localization;
//   - fallback / empty (legacy rows) → pipeline runs.
//
// Candidate order (each verified by actually downloading): parsed.Image (RSS
// <image>) → homepage <link rel="icon"> href → {host}/favicon.ico guess. The
// homepage probe only runs when the RSS image is absent or failed to download.
// The first candidate that downloads successfully is stored locally and
// returned as icon=/icons/feeds/<id>.<ext>, icon_source=auto. When every
// candidate fails the feed stays fallback (mdi:rss) — icon failures never fail
// the refresh.
//
// Returns (icon, iconSource, ok): ok=false means the icon must be left
// untouched (custom, or auto with a still-present localized icon).
func (s *FeedService) resolveFeedIcon(feedID uint, currentIcon, currentSource, parsedImage, siteLink string) (icon, source string, ok bool) {
	if currentSource != "auto" && currentSource != "fallback" && currentSource != "" {
		return "", "", false // custom (or unknown): do not touch
	}
	if currentSource == "auto" && strings.HasPrefix(currentIcon, "/icons/") && s.localIconPresent(currentIcon) {
		return "", "", false // auto + already-localized (file on disk): skip the whole pipeline
	}
	if parsedImage != "" {
		if local, err := s.iconStore.SaveFeedIcon(feedID, parsedImage); err == nil {
			return local, "auto", true
		} else {
			logging.Infof("icon: RSS image download failed for feed %d, trying next candidate: %v", feedID, err)
		}
	}
	// RSS image absent or failed: probe the site homepage once, then guess.
	// Reached both by fallback/legacy rows and by auto rows whose local file is
	// missing (self-healing the dangling /icons/ path).
	for _, candidate := range s.rssParser.ProbeFaviconCandidates(siteLink) {
		if candidate == "" {
			continue
		}
		if local, err := s.iconStore.SaveFeedIcon(feedID, candidate); err == nil {
			return local, "auto", true
		} else {
			logging.Infof("icon: candidate %q download failed for feed %d: %v", candidate, feedID, err)
		}
	}
	return "mdi:rss", "fallback", true
}
