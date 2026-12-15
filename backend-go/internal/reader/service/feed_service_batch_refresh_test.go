package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/reader/repository"
	tagRepo "syntopica-backend/internal/tagmanagement/repository"
)

// ============================================================================
// 批量预读刷新回归夹具（batch-feed-refresh-lookups 七场景）
// ============================================================================

type batchSQLRecord struct {
	SQL  string
	Rows int64
	Err  string
}

type batchSQLCapture struct {
	mu      sync.Mutex
	records []batchSQLRecord
}

func (c *batchSQLCapture) append(rec batchSQLRecord) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.records = append(c.records, rec)
}

func (c *batchSQLCapture) reset() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.records = nil
}

func (c *batchSQLCapture) snapshot() []batchSQLRecord {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]batchSQLRecord, len(c.records))
	copy(out, c.records)
	return out
}

type batchCaptureLogger struct {
	cap *batchSQLCapture
}

func (l *batchCaptureLogger) LogMode(gormlogger.LogLevel) gormlogger.Interface { return l }
func (l *batchCaptureLogger) Info(context.Context, string, ...interface{})     {}
func (l *batchCaptureLogger) Warn(context.Context, string, ...interface{})     {}
func (l *batchCaptureLogger) Error(context.Context, string, ...interface{})    {}
func (l *batchCaptureLogger) Trace(_ context.Context, _ time.Time, fc func() (string, int64), err error) {
	sql, rows := fc()
	errStr := ""
	if err != nil {
		errStr = err.Error()
	}
	l.cap.append(batchSQLRecord{SQL: sql, Rows: rows, Err: errStr})
}

func setupCapturedFeedsDB(t *testing.T) (*batchSQLCapture, *gorm.DB) {
	t.Helper()
	cap := &batchSQLCapture{}
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s-%d?mode=memory&cache=shared", t.Name(), time.Now().UnixNano())), &gorm.Config{
		Logger: &batchCaptureLogger{cap: cap},
	})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	database.DB = db
	repository.InitRepository(db)
	tagRepo.InitRepository(db)
	if err := db.AutoMigrate(
		&models.Feed{}, &models.Article{}, &models.Category{}, &models.TopicTag{}, &models.ArticleTopicTag{},
		&models.FirecrawlJob{}, &models.TagJob{}, &models.DetectionJob{}, &models.TranslationJob{},
		&models.ReadingBehavior{},
	); err != nil {
		t.Fatalf("migrate test db: %v", err)
	}
	if err := db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_articles_feed_link ON articles(feed_id, link)`).Error; err != nil {
		t.Fatalf("create article unique index: %v", err)
	}
	if err := db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_translation_jobs_article_active
		ON translation_jobs (article_id) WHERE status IN ('pending', 'leased')`).Error; err != nil {
		t.Fatalf("create translation active index: %v", err)
	}
	return cap, db
}

// createExactFeed creates the feed and then forces the caller's exact switch
// values into the row: GORM applies column defaults (max_articles=100,
// tagging_enabled=true) when a created struct carries zero values.
func createExactFeed(t *testing.T, requested models.Feed) models.Feed {
	t.Helper()
	feed := requested
	if err := database.DB.Create(&feed).Error; err != nil {
		t.Fatalf("create feed: %v", err)
	}
	if err := database.DB.Model(&models.Feed{}).Where("id = ?", feed.ID).Updates(map[string]interface{}{
		"max_articles":            requested.MaxArticles,
		"tagging_enabled":         requested.TaggingEnabled,
		"firecrawl_enabled":       requested.FirecrawlEnabled,
		"article_summary_enabled": requested.ArticleSummaryEnabled,
		"completion_on_refresh":   requested.CompletionOnRefresh,
		"ai_detection_enabled":    requested.AIDetectionEnabled,
		"auto_translate":          requested.AutoTranslate,
	}).Error; err != nil {
		t.Fatalf("force feed switches: %v", err)
	}
	var stored models.Feed
	if err := database.DB.First(&stored, feed.ID).Error; err != nil {
		t.Fatalf("reload feed: %v", err)
	}
	return stored
}

type batchRSSItem struct {
	title   string
	link    string
	desc    string
	content string
	pubDate string
}

func batchRSS(siteLink, channelTitle string, items []batchRSSItem) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n")
	b.WriteString(`<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>`)
	fmt.Fprintf(&b, `<title>%s</title><description>Feed for tests</description><link>%s</link>`, channelTitle, siteLink)
	for _, it := range items {
		b.WriteString("<item>")
		fmt.Fprintf(&b, "<title>%s</title><link>%s</link>", it.title, it.link)
		if it.desc != "" {
			fmt.Fprintf(&b, "<description><![CDATA[%s]]></description>", it.desc)
		}
		if it.content != "" {
			fmt.Fprintf(&b, "<content:encoded><![CDATA[%s]]></content:encoded>", it.content)
		}
		if it.pubDate != "" {
			fmt.Fprintf(&b, "<pubDate>%s</pubDate>", it.pubDate)
		}
		b.WriteString("</item>")
	}
	b.WriteString("</channel></rss>")
	return b.String()
}

func seedArticlesForTest(t *testing.T, articles []models.Article) {
	t.Helper()
	if len(articles) == 0 {
		return
	}
	if err := database.DB.CreateInBatches(&articles, 100).Error; err != nil {
		t.Fatalf("seed articles: %v", err)
	}
}

func countRowsForTest(t *testing.T, model interface{}, query string, args ...interface{}) int64 {
	t.Helper()
	var count int64
	if err := database.DB.Model(model).Where(query, args...).Count(&count).Error; err != nil {
		t.Fatalf("count rows: %v", err)
	}
	return count
}

func lookupQueryStats(records []batchSQLRecord) (queries int, rows int64, sqls []string) {
	for _, r := range records {
		upper := strings.ToUpper(strings.TrimSpace(r.SQL))
		if !strings.HasPrefix(upper, "SELECT") {
			continue
		}
		if !strings.Contains(r.SQL, "`articles`") && !strings.Contains(r.SQL, `"articles"`) {
			continue
		}
		if !strings.Contains(r.SQL, "link IN") {
			continue
		}
		queries++
		rows += r.Rows
		sqls = append(sqls, r.SQL)
	}
	return queries, rows, sqls
}

func articleSelectCount(records []batchSQLRecord) int {
	count := 0
	for _, r := range records {
		upper := strings.ToUpper(strings.TrimSpace(r.SQL))
		if !strings.HasPrefix(upper, "SELECT") {
			continue
		}
		if strings.Contains(r.SQL, "`articles`") || strings.Contains(r.SQL, `"articles"`) {
			count++
		}
	}
	return count
}

func contentArticleUpdateCount(records []batchSQLRecord) int {
	count := 0
	for _, r := range records {
		upper := strings.ToUpper(strings.TrimSpace(r.SQL))
		if !strings.HasPrefix(upper, "UPDATE") {
			continue
		}
		if !strings.Contains(r.SQL, "`articles`") && !strings.Contains(r.SQL, "UPDATE articles") {
			continue
		}
		lower := strings.ToLower(r.SQL)
		if strings.Contains(lower, "tag_count") || strings.Contains(lower, "set `archived`") || strings.Contains(lower, "set archived") {
			continue
		}
		count++
	}
	return count
}

func assertProjectionLookupSQL(t *testing.T, sqls []string) {
	t.Helper()
	if len(sqls) == 0 {
		t.Fatalf("expected at least one dedupe lookup query")
	}
	for _, sql := range sqls {
		if strings.Contains(sql, "SELECT *") {
			t.Fatalf("dedupe lookup must not SELECT *: %s", sql)
		}
		if !strings.Contains(sql, "COALESCE(archived, false)") {
			t.Fatalf("dedupe lookup must coalesce archived: %s", sql)
		}
		if !strings.Contains(sql, "CASE WHEN") {
			t.Fatalf("dedupe lookup must blank archived text columns in SQL: %s", sql)
		}
		lower := strings.ToLower(sql)
		for _, forbidden := range []string{
			"firecrawl_content", "translated_content", "ai_content_summary",
			"firecrawl_status", "translation_status", "summary_status", "image_url",
		} {
			if strings.Contains(lower, forbidden) {
				t.Fatalf("dedupe lookup must not select %s: %s", forbidden, sql)
			}
		}
	}
}

func jobCountsForTest(t *testing.T, articleID uint) (firecrawl, tag, detection, translation int64) {
	t.Helper()
	firecrawl = countRowsForTest(t, &models.FirecrawlJob{}, "article_id = ?", articleID)
	tag = countRowsForTest(t, &models.TagJob{}, "article_id = ?", articleID)
	detection = countRowsForTest(t, &models.DetectionJob{}, "article_id = ?", articleID)
	translation = countRowsForTest(t, &models.TranslationJob{}, "article_id = ?", articleID)
	return
}

// TestRefreshFeedDedupeQueryBudgetDoesNotGrowWithHistory covers scenario 1:
// identical input against 100 vs 10000 history rows yields the same 3 dedupe
// SELECTs returning 80 rows, scoped to the feed, without enhancement columns.
func TestRefreshFeedDedupeQueryBudgetDoesNotGrowWithHistory(t *testing.T) {
	cases := []struct {
		name         string
		historyTotal int
	}{
		{"100 history", 100},
		{"10000 history", 10000},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cap, db := setupCapturedFeedsDB(t)

			base := "http://127.0.0.1:0"
			var body string
			server := startSwitchableRSSServer(t, &body)
			base = server.URL
			items := make([]batchRSSItem, 0, 101)
			for i := 0; i < 101; i++ {
				link := fmt.Sprintf("%s/articles/item-%d", base, i)
				if i >= 80 {
					link = fmt.Sprintf("%s/articles/new-%d", base, i)
				}
				items = append(items, batchRSSItem{
					title:   fmt.Sprintf("item-%d", i),
					link:    link,
					desc:    fmt.Sprintf("desc-%d", i),
					pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
				})
			}
			body = batchRSS(base, "Budget Feed", items)

			feed := createExactFeed(t, models.Feed{Title: "Budget Feed", URL: base})

			history := make([]models.Article, 0, tc.historyTotal)
			for i := 0; i < 80; i++ {
				history = append(history, models.Article{
					FeedID: feed.ID, Title: items[i].title, Description: items[i].desc, Content: items[i].desc,
					Link: items[i].link, SummaryStatus: "complete", FirecrawlStatus: "completed",
					FirecrawlContent:  fmt.Sprintf("crawl-%d", i),
					TranslatedContent: fmt.Sprintf("translated-%d", i),
					AIContentSummary:  fmt.Sprintf("ai-summary-%d", i),
				})
			}
			for i := 80; i < tc.historyTotal; i++ {
				history = append(history, models.Article{
					FeedID: feed.ID, Title: fmt.Sprintf("filler-%d", i), Description: fmt.Sprintf("filler-desc-%d", i),
					Content:       fmt.Sprintf("filler-desc-%d", i),
					Link:          fmt.Sprintf("%s/history/filler-%d", base, i),
					SummaryStatus: "complete", FirecrawlStatus: "completed",
				})
			}
			seedArticlesForTest(t, history)

			// Another feed's copy of a link that is NEW for this feed must not
			// count as a hit.
			other := createExactFeed(t, models.Feed{Title: "Other", URL: base + "/other-feed"})
			if err := db.Create(&models.Article{
				FeedID: other.ID, Title: "cross-feed copy", Description: "other", Content: "other", Link: items[100].link,
			}).Error; err != nil {
				t.Fatalf("create cross-feed copy: %v", err)
			}

			cap.reset()
			svc := newDedupeTestService(t)
			if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
				t.Fatalf("refresh feed: %v", err)
			}
			records := cap.snapshot()

			queries, rows, sqls := lookupQueryStats(records)
			if queries != 3 {
				t.Fatalf("dedupe lookup queries = %d, want 3 (101 unique links in 50-link batches)", queries)
			}
			if rows != 80 {
				t.Fatalf("dedupe lookup returned rows = %d, want 80", rows)
			}
			assertProjectionLookupSQL(t, sqls)
			if got := articleSelectCount(records); got != queries {
				t.Fatalf("article SELECTs = %d, want only the %d batch lookups (no per-row fallback)", got, queries)
			}
			if updates := contentArticleUpdateCount(records); updates != 0 {
				t.Fatalf("article content updates = %d, want 0 for unchanged hits", updates)
			}

			if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != int64(tc.historyTotal+21) {
				t.Fatalf("feed articles = %d, want %d", got, tc.historyTotal+21)
			}
			if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", other.ID); got != 1 {
				t.Fatalf("other feed articles = %d, want 1 (cross-feed copy untouched)", got)
			}

			var hit models.Article
			if err := db.Where("feed_id = ? AND link = ?", feed.ID, items[0].link).First(&hit).Error; err != nil {
				t.Fatalf("load hit: %v", err)
			}
			if hit.FirecrawlContent != "crawl-0" || hit.TranslatedContent != "translated-0" || hit.AIContentSummary != "ai-summary-0" {
				t.Fatalf("unchanged hit enhancement fields drifted: %+v", hit)
			}
			var reloaded models.Feed
			if err := db.First(&reloaded, feed.ID).Error; err != nil {
				t.Fatalf("reload feed: %v", err)
			}
			if reloaded.RefreshStatus != "success" {
				t.Fatalf("refresh_status = %q, want success", reloaded.RefreshStatus)
			}
		})
	}
}

// TestRefreshFeedEmptyInputAndArchivedHits covers scenario 2: an empty document
// issues no dedupe query; archived-only hits return identification only, stay
// frozen, and neither clear tags nor enqueue work.
func TestRefreshFeedEmptyInputAndArchivedHits(t *testing.T) {
	t.Run("empty document", func(t *testing.T) {
		cap, _ := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		body = batchRSS(server.URL, "Empty Feed", nil)
		feed := createExactFeed(t, models.Feed{Title: "Empty Feed", URL: server.URL})

		cap.reset()
		svc := newDedupeTestService(t)
		if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
			t.Fatalf("refresh feed: %v", err)
		}
		records := cap.snapshot()
		queries, _, _ := lookupQueryStats(records)
		if queries != 0 {
			t.Fatalf("dedupe lookup queries = %d, want 0 for empty input", queries)
		}
		if got := articleSelectCount(records); got != 0 {
			t.Fatalf("article SELECTs = %d, want 0 for empty input", got)
		}
	})

	t.Run("empty link skipped", func(t *testing.T) {
		cap, _ := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		body = batchRSS(server.URL, "Empty Link Feed", []batchRSSItem{{title: "no link", link: "", desc: "desc"}})
		feed := createExactFeed(t, models.Feed{Title: "Empty Link Feed", URL: server.URL})

		cap.reset()
		svc := newDedupeTestService(t)
		if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
			t.Fatalf("refresh feed: %v", err)
		}
		records := cap.snapshot()
		queries, _, _ := lookupQueryStats(records)
		if queries != 0 {
			t.Fatalf("dedupe lookup queries = %d, want 0 for empty links", queries)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 0 {
			t.Fatalf("articles = %d, want 0 (empty link must be skipped)", got)
		}
	})

	t.Run("archived hits", func(t *testing.T) {
		cap, db := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		base := server.URL
		items := make([]batchRSSItem, 0, 60)
		archived := make([]models.Article, 0, 60)
		for i := 0; i < 60; i++ {
			link := fmt.Sprintf("%s/articles/archived-%d", base, i)
			items = append(items, batchRSSItem{
				title: fmt.Sprintf("new title %d", i), link: link, desc: fmt.Sprintf("new desc %d", i),
				pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
			})
			archived = append(archived, models.Article{
				FeedID: 0, Title: fmt.Sprintf("frozen title %d", i), Description: fmt.Sprintf("frozen desc %d", i),
				Content: fmt.Sprintf("frozen body %d", i), Link: link, Archived: true,
				SummaryStatus: "complete", FirecrawlStatus: "completed",
			})
		}
		body = batchRSS(base, "Archived Feed", items)
		feed := createExactFeed(t, models.Feed{Title: "Archived Feed", URL: base, FirecrawlEnabled: true, TaggingEnabled: true, AIDetectionEnabled: true, AutoTranslate: true})
		for i := range archived {
			archived[i].FeedID = feed.ID
		}
		seedArticlesForTest(t, archived)

		tag := models.TopicTag{Label: "frozen-tag", Slug: "frozen-tag", Category: "keyword", Status: "active"}
		if err := db.Create(&tag).Error; err != nil {
			t.Fatalf("create tag: %v", err)
		}
		var first models.Article
		if err := db.Where("feed_id = ? AND link = ?", feed.ID, items[0].link).First(&first).Error; err != nil {
			t.Fatalf("load archived article: %v", err)
		}
		if err := db.Create(&models.ArticleTopicTag{ArticleID: first.ID, TopicTagID: tag.ID, Score: 0.9, Source: "llm"}).Error; err != nil {
			t.Fatalf("create tag link: %v", err)
		}

		cap.reset()
		svc := newDedupeTestService(t)
		if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
			t.Fatalf("refresh feed: %v", err)
		}
		records := cap.snapshot()

		queries, rows, sqls := lookupQueryStats(records)
		if queries != 2 || rows != 60 {
			t.Fatalf("dedupe lookup = %d queries/%d rows, want 2/60 (60 archived links in two batches)", queries, rows)
		}
		assertProjectionLookupSQL(t, sqls)
		if got := articleSelectCount(records); got != queries {
			t.Fatalf("article SELECTs = %d, want only %d batch lookups", got, queries)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 60 {
			t.Fatalf("articles = %d, want 60 (no new insert for archived hits)", got)
		}
		var reloaded models.Article
		if err := db.First(&reloaded, first.ID).Error; err != nil {
			t.Fatalf("reload archived article: %v", err)
		}
		if reloaded.Title != "frozen title 0" || reloaded.Description != "frozen desc 0" || reloaded.Content != "frozen body 0" {
			t.Fatalf("archived row was rewritten: title=%q desc=%q content=%q", reloaded.Title, reloaded.Description, reloaded.Content)
		}
		if !reloaded.Archived {
			t.Fatalf("archived flag cleared")
		}
		if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", first.ID); got != 1 {
			t.Fatalf("archived tag links = %d, want 1 (no cleanup)", got)
		}
		if firecrawl, tagJobs, detection, translation := jobCountsForTest(t, first.ID); firecrawl+tagJobs+detection+translation != 0 {
			t.Fatalf("archived hit enqueued jobs: firecrawl=%d tag=%d detection=%d translation=%d", firecrawl, tagJobs, detection, translation)
		}

		// Archived projections carry identification only: text columns are blanked.
		links := make([]string, 0, len(items))
		for _, it := range items {
			links = append(links, it.link)
		}
		projections, err := repository.Repo.LookupFeedArticlesByLinks(feed.ID, links)
		if err != nil {
			t.Fatalf("lookup projections: %v", err)
		}
		if len(projections) != 60 {
			t.Fatalf("projections = %d, want 60", len(projections))
		}
		for _, row := range projections {
			if !row.Archived || row.Title != "" || row.Description != "" || row.Content != "" {
				t.Fatalf("archived projection leaked text fields: %+v", row)
			}
		}
	})
}

// TestRefreshFeedCrossBatchVariantSelection covers scenario 3: variant choice
// spans the whole document even when the chosen copy appears past a batch
// boundary, and each link is processed once at its first-appearance position.
func TestRefreshFeedCrossBatchVariantSelection(t *testing.T) {
	type variant struct{ title, desc, pubDate string }
	first := variant{"首现标题", "首现摘要", "Sun, 22 Mar 2026 09:00:00 GMT"}
	newer := variant{"更新副本标题", "更新副本摘要", "Mon, 23 Mar 2026 09:00:00 GMT"}
	older := variant{"更旧副本标题", "更旧副本摘要", "Sat, 21 Mar 2026 08:00:00 GMT"}
	undated := variant{"无日期副本标题", "无日期副本摘要", ""}

	cases := []struct {
		name     string
		first    variant
		repeated variant
		want     variant
	}{
		{"later copy with newer date wins across boundary", first, newer, newer},
		{"equal dates fall back to first appearance", first, variant{first.title + " copy", first.desc + " copy", first.pubDate}, first},
		{"later copy older date keeps first", first, older, first},
		{"later copy missing date keeps dated first", first, undated, first},
		{"first copy missing date, later dated copy wins", undated, first, first},
		{"both missing dates keep first", undated, variant{undated.title + " copy", undated.desc + " copy", ""}, undated},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cap, db := setupCapturedFeedsDB(t)
			var body string
			server := startSwitchableRSSServer(t, &body)
			base := server.URL
			dupLink := fmt.Sprintf("%s/articles/dup", base)

			items := make([]batchRSSItem, 0, 53)
			items = append(items, batchRSSItem{title: tc.first.title, link: dupLink, desc: tc.first.desc, pubDate: tc.first.pubDate})
			for i := 0; i < 50; i++ {
				items = append(items, batchRSSItem{
					title: fmt.Sprintf("filler-%d", i), link: fmt.Sprintf("%s/articles/filler-%d", base, i),
					desc: fmt.Sprintf("filler-desc-%d", i), pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
				})
			}
			// The repeated copy sits past the first 50-link batch boundary.
			items = append(items, batchRSSItem{title: tc.repeated.title, link: dupLink, desc: tc.repeated.desc, pubDate: tc.repeated.pubDate})
			body = batchRSS(base, "Cross Batch Feed", items)

			feed := createExactFeed(t, models.Feed{Title: "Cross Batch Feed", URL: base})
			seedArticlesForTest(t, []models.Article{{
				FeedID: feed.ID, Title: "stored-old-title", Description: "stored-old-desc", Content: "stored-old-desc",
				Link: dupLink, SummaryStatus: "complete", FirecrawlStatus: "completed",
			}})

			cap.reset()
			svc := newDedupeTestService(t)
			if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
				t.Fatalf("refresh feed: %v", err)
			}
			records := cap.snapshot()
			queries, rows, _ := lookupQueryStats(records)
			if queries != 2 {
				t.Fatalf("dedupe lookup queries = %d, want 2 for 51 unique links", queries)
			}
			if rows != 1 {
				t.Fatalf("dedupe lookup rows = %d, want 1 (only the duplicate link existed)", rows)
			}
			if updates := contentArticleUpdateCount(records); updates != 1 {
				t.Fatalf("article content updates = %d, want 1 (duplicate link handled once)", updates)
			}

			var stored models.Article
			if err := db.Where("feed_id = ? AND link = ?", feed.ID, dupLink).First(&stored).Error; err != nil {
				t.Fatalf("load duplicate link row: %v", err)
			}
			if stored.Title != tc.want.title || stored.Description != tc.want.desc {
				t.Fatalf("stored variant = %q/%q, want %q/%q", stored.Title, stored.Description, tc.want.title, tc.want.desc)
			}
			if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 51 {
				t.Fatalf("feed articles = %d, want 51 (one row per unique link)", got)
			}
		})
	}
}

// TestRefreshFeedMaxArticlesLimitAndQueryStop covers the limit half of scenario
// 3: hits and archived rows never consume MaxArticles, and reaching the limit
// stops the loop before any later batch is read.
func TestRefreshFeedMaxArticlesLimitAndQueryStop(t *testing.T) {
	cap, _ := setupCapturedFeedsDB(t)
	var body string
	server := startSwitchableRSSServer(t, &body)
	base := server.URL

	items := make([]batchRSSItem, 0, 51)
	for i := 0; i < 51; i++ {
		items = append(items, batchRSSItem{
			title: fmt.Sprintf("item-%d", i), link: fmt.Sprintf("%s/articles/item-%d", base, i),
			desc: fmt.Sprintf("desc-%d", i), pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
		})
	}
	body = batchRSS(base, "Limited Feed", items)
	feed := createExactFeed(t, models.Feed{Title: "Limited Feed", URL: base, MaxArticles: 2})

	seedArticlesForTest(t, []models.Article{
		{FeedID: feed.ID, Title: items[0].title, Description: items[0].desc, Content: items[0].desc, Link: items[0].link,
			SummaryStatus: "complete", FirecrawlStatus: "completed"},
		{FeedID: feed.ID, Title: "frozen old title", Description: "frozen old desc", Content: "frozen old body",
			Link: items[1].link, Archived: true, SummaryStatus: "complete", FirecrawlStatus: "completed"},
	})

	cap.reset()
	svc := newDedupeTestService(t)
	if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
		t.Fatalf("refresh feed: %v", err)
	}
	records := cap.snapshot()
	queries, rows, _ := lookupQueryStats(records)
	if queries != 1 {
		t.Fatalf("dedupe lookup queries = %d, want 1 (limit stops before the second batch is read)", queries)
	}
	if rows != 2 {
		t.Fatalf("dedupe lookup rows = %d, want 2 hits", rows)
	}

	if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 4 {
		t.Fatalf("feed articles = %d, want 4 (2 hits + 2 new within limit)", got)
	}
	for _, i := range []int{2, 3} {
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, items[i].link); got != 1 {
			t.Fatalf("item %d inserted = %d, want 1 (hit/archived must not consume MaxArticles)", i, got)
		}
	}
	if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, items[4].link); got != 0 {
		t.Fatalf("item 4 inserted = %d, want 0 (limit reached at 2 new)", got)
	}

	var reloaded models.Feed
	if err := database.DB.First(&reloaded, feed.ID).Error; err != nil {
		t.Fatalf("reload feed: %v", err)
	}
	if reloaded.RefreshStatus != "success" {
		t.Fatalf("refresh_status = %q, want success (successful tail still runs)", reloaded.RefreshStatus)
	}
}

// TestRefreshFeedRevisionBeyondSummaryCapAndLegacySummary covers scenario 4: a
// body-only change past the 300-rune summary cap refreshes the row, while a
// legacy stored summary that cleans to the same text is a zero-write no-op.
func TestRefreshFeedRevisionBeyondSummaryCapAndLegacySummary(t *testing.T) {
	cap, db := setupCapturedFeedsDB(t)
	var body string
	server := startSwitchableRSSServer(t, &body)
	base := server.URL

	legacyLink := fmt.Sprintf("%s/articles/legacy", base)
	tailLink := fmt.Sprintf("%s/articles/tail", base)
	legacyMarkup := `<p>摘要<b>文本</b></p>`
	tailPrefix := strings.Repeat("正文段", 150) // > 300 runes
	oldPub := time.Date(2026, 1, 2, 3, 4, 5, 0, models.ShanghaiTZ)
	newPub := time.Date(2026, 3, 23, 9, 0, 0, 0, time.UTC)

	body = batchRSS(base, "Revision Feed", []batchRSSItem{
		{title: "legacy title", link: legacyLink, desc: legacyMarkup, pubDate: "Sun, 22 Mar 2026 09:00:00 GMT"},
		{title: "tail title", link: tailLink, desc: "short desc", content: tailPrefix + "TAIL-V1", pubDate: "Mon, 23 Mar 2026 09:00:00 GMT"},
	})
	feed := createExactFeed(t, models.Feed{
		Title: "Revision Feed", URL: base,
		FirecrawlEnabled: true, TaggingEnabled: true, ArticleSummaryEnabled: true, CompletionOnRefresh: true,
	})

	seedArticlesForTest(t, []models.Article{
		{
			FeedID: feed.ID, Title: "legacy title", Description: legacyMarkup, Content: legacyMarkup,
			Link: legacyLink, SummaryStatus: "complete", FirecrawlStatus: "completed",
			FirecrawlContent: "<p>keep legacy crawl</p>",
		},
		{
			FeedID: feed.ID, Title: "tail title", Description: "short desc", Content: tailPrefix + "TAIL-V0",
			Link: tailLink, PubDate: &oldPub, Favorite: true, Read: true,
			SummaryStatus: "complete", FirecrawlStatus: "completed",
			FirecrawlContent: "<p>old crawl</p>", AIContentSummary: "old ai", CompletionAttempts: 2,
		},
	})

	var legacy, tail models.Article
	if err := db.Where("feed_id = ? AND link = ?", feed.ID, legacyLink).First(&legacy).Error; err != nil {
		t.Fatalf("load legacy: %v", err)
	}
	if err := db.Where("feed_id = ? AND link = ?", feed.ID, tailLink).First(&tail).Error; err != nil {
		t.Fatalf("load tail: %v", err)
	}
	for _, art := range []models.Article{legacy, tail} {
		tag := models.TopicTag{Label: "keep-" + art.Link, Slug: fmt.Sprintf("rev-%d", art.ID), Category: "keyword", Status: "active"}
		if err := db.Create(&tag).Error; err != nil {
			t.Fatalf("create tag: %v", err)
		}
		if err := db.Create(&models.ArticleTopicTag{ArticleID: art.ID, TopicTagID: tag.ID, Score: 0.9, Source: "llm"}).Error; err != nil {
			t.Fatalf("create tag link: %v", err)
		}
		if err := db.Exec("UPDATE articles SET tag_count = 1 WHERE id = ?", art.ID).Error; err != nil {
			t.Fatalf("seed tag_count: %v", err)
		}
	}

	cap.reset()
	svc := newDedupeTestService(t)
	if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
		t.Fatalf("refresh feed: %v", err)
	}
	records := cap.snapshot()
	if queries, rows, _ := lookupQueryStats(records); queries != 1 || rows != 2 {
		t.Fatalf("dedupe lookup = %d/%d, want 1 query/2 rows", queries, rows)
	}
	if updates := contentArticleUpdateCount(records); updates != 1 {
		t.Fatalf("article content updates = %d, want 1 (legacy summary is a zero-write no-op)", updates)
	}

	var reloadedLegacy models.Article
	if err := db.First(&reloadedLegacy, legacy.ID).Error; err != nil {
		t.Fatalf("reload legacy: %v", err)
	}
	if reloadedLegacy.Description != legacyMarkup || reloadedLegacy.Content != legacyMarkup {
		t.Fatalf("legacy row rewritten: desc=%q content=%q", reloadedLegacy.Description, reloadedLegacy.Content)
	}
	if reloadedLegacy.FirecrawlStatus != "completed" || reloadedLegacy.FirecrawlContent != "<p>keep legacy crawl</p>" {
		t.Fatalf("legacy chain reset: status=%q crawl=%q", reloadedLegacy.FirecrawlStatus, reloadedLegacy.FirecrawlContent)
	}
	if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", legacy.ID); got != 1 {
		t.Fatalf("legacy tag links = %d, want 1", got)
	}
	if fc, tagJobs, det, tr := jobCountsForTest(t, legacy.ID); fc+tagJobs+det+tr != 0 {
		t.Fatalf("legacy no-op enqueued jobs: %d/%d/%d/%d", fc, tagJobs, det, tr)
	}

	var reloadedTail models.Article
	if err := db.First(&reloadedTail, tail.ID).Error; err != nil {
		t.Fatalf("reload tail: %v", err)
	}
	if reloadedTail.ID != tail.ID || !reloadedTail.Favorite || !reloadedTail.Read {
		t.Fatalf("tail identity/user state changed: id=%d favorite=%v read=%v", reloadedTail.ID, reloadedTail.Favorite, reloadedTail.Read)
	}
	if reloadedTail.Title != "tail title" || reloadedTail.Description != "short desc" {
		t.Fatalf("tail title/desc = %q/%q, want unchanged", reloadedTail.Title, reloadedTail.Description)
	}
	if reloadedTail.Content != tailPrefix+"TAIL-V1" {
		t.Fatalf("tail content was not refreshed past summary cap")
	}
	if reloadedTail.PubDate == nil || !reloadedTail.PubDate.Equal(newPub) {
		t.Fatalf("tail pub_date = %v, want %v", reloadedTail.PubDate, newPub)
	}
	if reloadedTail.FirecrawlStatus != "pending" || reloadedTail.FirecrawlContent != "" || reloadedTail.AIContentSummary != "" || reloadedTail.CompletionAttempts != 0 {
		t.Fatalf("tail chain reset incomplete: status=%q crawl=%q ai=%q attempts=%d",
			reloadedTail.FirecrawlStatus, reloadedTail.FirecrawlContent, reloadedTail.AIContentSummary, reloadedTail.CompletionAttempts)
	}
	if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", tail.ID); got != 0 {
		t.Fatalf("tail tag links = %d, want 0 (stale tags cleared)", got)
	}
	var tailTagCount int64
	if err := db.Model(&models.Article{}).Where("id = ?", tail.ID).Pluck("tag_count", &tailTagCount).Error; err != nil {
		t.Fatalf("read tag_count: %v", err)
	}
	if tailTagCount != 0 {
		t.Fatalf("tail tag_count = %d, want 0", tailTagCount)
	}
	if got := countRowsForTest(t, &models.FirecrawlJob{}, "article_id = ?", tail.ID); got != 1 {
		t.Fatalf("tail firecrawl jobs = %d, want 1", got)
	}
	var job models.FirecrawlJob
	if err := db.Where("article_id = ?", tail.ID).First(&job).Error; err != nil {
		t.Fatalf("load tail firecrawl job: %v", err)
	}
	if job.URLSnapshot != tailLink || job.Status != string(models.JobStatusPending) {
		t.Fatalf("tail firecrawl job = url=%q status=%q, want %q pending", job.URLSnapshot, job.Status, tailLink)
	}
}

// TestRefreshFeedDispatchMatchesLegacyQueueContract covers scenario 5 across
// create/revise and the Firecrawl/tagging/detection/translation switches: the
// projection path must keep the queue inputs, reasons and switch gating.
func TestRefreshFeedDispatchMatchesLegacyQueueContract(t *testing.T) {
	switchCases := []struct {
		name          string
		firecrawl     bool
		tagging       bool
		autoTranslate bool
		detection     bool
	}{
		{"firecrawl on", true, true, true, true},
		{"all switches off", false, false, false, false},
		{"tagging only", false, true, false, false},
		{"auto translate only", false, false, true, false},
		{"tagging + detection + translate", false, true, true, true},
	}

	for _, tc := range switchCases {
		for _, phase := range []string{"create", "revise"} {
			t.Run(tc.name+"/"+phase, func(t *testing.T) {
				_, db := setupCapturedFeedsDB(t)
				cat := models.Category{Name: "Tech"}
				if err := db.Create(&cat).Error; err != nil {
					t.Fatalf("create category: %v", err)
				}
				var body string
				server := startSwitchableRSSServer(t, &body)
				base := server.URL
				link := fmt.Sprintf("%s/articles/dispatch", base)
				body = batchRSS(base, "Dispatch Feed", []batchRSSItem{{
					title: "fresh title", link: link, desc: "fresh desc",
					pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
				}})
				feed := createExactFeed(t, models.Feed{
					Title: "Dispatch Feed", URL: base, CategoryID: &cat.ID,
					FirecrawlEnabled: tc.firecrawl, TaggingEnabled: tc.tagging,
					AutoTranslate: tc.autoTranslate, AIDetectionEnabled: tc.detection,
				})

				var seededID uint
				if phase == "revise" {
					seedArticlesForTest(t, []models.Article{{
						FeedID: feed.ID, Title: "stale title", Description: "stale desc", Content: "stale desc",
						Link: link, SummaryStatus: "complete", FirecrawlStatus: "completed",
						TranslatedTitle: "旧译名", TranslatedContent: "旧译文", TranslationStatus: models.TranslationStatusComplete,
					}})
					var seeded models.Article
					if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&seeded).Error; err != nil {
						t.Fatalf("load seeded: %v", err)
					}
					seededID = seeded.ID
					tag := models.TopicTag{Label: "stale", Slug: "dispatch-stale", Category: "keyword", Status: "active"}
					if err := db.Create(&tag).Error; err != nil {
						t.Fatalf("create tag: %v", err)
					}
					if err := db.Create(&models.ArticleTopicTag{ArticleID: seeded.ID, TopicTagID: tag.ID, Score: 0.5, Source: "llm"}).Error; err != nil {
						t.Fatalf("create tag link: %v", err)
					}
					if err := db.Exec("UPDATE articles SET tag_count = 1 WHERE id = ?", seeded.ID).Error; err != nil {
						t.Fatalf("seed tag_count: %v", err)
					}
				}

				svc := newDedupeTestService(t)
				if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
					t.Fatalf("refresh feed: %v", err)
				}
				var article models.Article
				if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&article).Error; err != nil {
					t.Fatalf("load article: %v", err)
				}
				if phase == "revise" && article.ID != seededID {
					t.Fatalf("article id changed: %d -> %d", seededID, article.ID)
				}
				if article.Title != "fresh title" || article.Description != "fresh desc" {
					t.Fatalf("article content = %q/%q, want fresh", article.Title, article.Description)
				}

				wantFirecrawl := int64(0)
				if tc.firecrawl {
					wantFirecrawl = 1
				}
				wantDetection := int64(0)
				wantTag := int64(0)
				wantTranslation := int64(0)
				if !tc.firecrawl {
					if tc.detection {
						wantDetection = 1
					}
					if tc.tagging {
						wantTag = 1
					}
					if tc.autoTranslate {
						wantTranslation = 1
					}
				}

				if got := countRowsForTest(t, &models.FirecrawlJob{}, "article_id = ?", article.ID); got != wantFirecrawl {
					t.Fatalf("firecrawl jobs = %d, want %d", got, wantFirecrawl)
				}
				if wantFirecrawl == 1 {
					var job models.FirecrawlJob
					if err := db.Where("article_id = ?", article.ID).First(&job).Error; err != nil {
						t.Fatalf("load firecrawl job: %v", err)
					}
					if job.URLSnapshot != link || job.Status != string(models.JobStatusPending) {
						t.Fatalf("firecrawl job = url=%q status=%q, want %q pending", job.URLSnapshot, job.Status, link)
					}
				}

				if got := countRowsForTest(t, &models.DetectionJob{}, "article_id = ?", article.ID); got != wantDetection {
					t.Fatalf("detection jobs = %d, want %d", got, wantDetection)
				}
				if wantDetection == 1 {
					var job models.DetectionJob
					if err := db.Where("article_id = ?", article.ID).First(&job).Error; err != nil {
						t.Fatalf("load detection job: %v", err)
					}
					if job.Reason != AIDetectionReasonArticleIngested || job.Status != string(models.JobStatusPending) {
						t.Fatalf("detection job = reason=%q status=%q", job.Reason, job.Status)
					}
				}

				if got := countRowsForTest(t, &models.TagJob{}, "article_id = ?", article.ID); got != wantTag {
					t.Fatalf("tag jobs = %d, want %d", got, wantTag)
				}
				if wantTag == 1 {
					var job models.TagJob
					if err := db.Where("article_id = ?", article.ID).First(&job).Error; err != nil {
						t.Fatalf("load tag job: %v", err)
					}
					if job.Reason != "article_created" || job.FeedNameSnapshot != "Dispatch Feed" || job.CategoryNameSnapshot != "Tech" || job.Status != string(models.JobStatusPending) {
						t.Fatalf("tag job = reason=%q feed=%q category=%q status=%q",
							job.Reason, job.FeedNameSnapshot, job.CategoryNameSnapshot, job.Status)
					}
				}

				if got := countRowsForTest(t, &models.TranslationJob{}, "article_id = ?", article.ID); got != wantTranslation {
					t.Fatalf("translation jobs = %d, want %d", got, wantTranslation)
				}
				if wantTranslation == 1 {
					var job models.TranslationJob
					if err := db.Where("article_id = ?", article.ID).First(&job).Error; err != nil {
						t.Fatalf("load translation job: %v", err)
					}
					wantReason := models.TranslationReasonArticleCreated
					if phase == "revise" {
						wantReason = models.TranslationReasonContentChanged
					}
					if job.Reason != wantReason || job.ArticleID != article.ID || job.FeedID != feed.ID {
						t.Fatalf("translation job = reason=%q article=%d feed=%d, want %q %d %d",
							job.Reason, job.ArticleID, job.FeedID, wantReason, article.ID, feed.ID)
					}
				}

				if phase == "revise" {
					if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", article.ID); got != 0 {
						t.Fatalf("stale tag links = %d, want 0", got)
					}
					var tagCount int64
					if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Pluck("tag_count", &tagCount).Error; err != nil {
						t.Fatalf("read tag_count: %v", err)
					}
					if tagCount != 0 {
						t.Fatalf("tag_count = %d, want 0", tagCount)
					}
					if article.TranslatedTitle != "" || article.TranslatedContent != "" || article.TranslatedAt != nil {
						t.Fatalf("stale translation was not invalidated: %+v", article)
					}
					wantStatus := models.TranslationStatusIncomplete
					if wantTranslation == 1 {
						wantStatus = models.TranslationStatusPending
					}
					if article.TranslationStatus != wantStatus {
						t.Fatalf("translation_status = %q, want %q", article.TranslationStatus, wantStatus)
					}
				}
			})
		}
	}
}

// TestRefreshFeedCompetitionAfterPreRead covers scenario 6: a stale pre-read
// snapshot must not overwrite concurrent archive/delete/revision, and a unique
// key conflict on insert does not count as a new article.
func TestRefreshFeedCompetitionAfterPreRead(t *testing.T) {
	t.Run("archived after pre-read", func(t *testing.T) {
		_, db := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		base := server.URL
		link := fmt.Sprintf("%s/articles/race-archive", base)
		feed := createExactFeed(t, models.Feed{Title: "Race Archive", URL: base, FirecrawlEnabled: true, TaggingEnabled: true})
		seedArticlesForTest(t, []models.Article{{
			FeedID: feed.ID, Title: "v1 title", Description: "v1 desc", Content: "v1 desc", Link: link,
			SummaryStatus: "complete", FirecrawlStatus: "completed",
		}})
		var article models.Article
		if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&article).Error; err != nil {
			t.Fatalf("load article: %v", err)
		}
		tag := models.TopicTag{Label: "race", Slug: "race-archive", Category: "keyword", Status: "active"}
		if err := db.Create(&tag).Error; err != nil {
			t.Fatalf("create tag: %v", err)
		}
		if err := db.Create(&models.ArticleTopicTag{ArticleID: article.ID, TopicTagID: tag.ID, Score: 0.5, Source: "llm"}).Error; err != nil {
			t.Fatalf("create tag link: %v", err)
		}

		projection := lookupExistingForTest(t, feed.ID, link)
		if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Update("archived", true).Error; err != nil {
			t.Fatalf("archive concurrently: %v", err)
		}
		svc := newDedupeTestService(t)
		entry := ParsedEntry{Title: "v2 title", Description: "v2 desc", Content: "v2 desc", Link: link}
		if err := svc.refreshExistingArticle(feed, entry, projection); err != nil {
			t.Fatalf("refreshExistingArticle: %v", err)
		}

		var reloaded models.Article
		if err := db.First(&reloaded, article.ID).Error; err != nil {
			t.Fatalf("reload article: %v", err)
		}
		if reloaded.Title != "v1 title" || reloaded.Description != "v1 desc" || !reloaded.Archived {
			t.Fatalf("stale snapshot rewrote archived row: %+v", reloaded)
		}
		if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", article.ID); got != 1 {
			t.Fatalf("archived race dropped tags: links=%d, want 1", got)
		}
		if fc, tagJobs, det, tr := jobCountsForTest(t, article.ID); fc+tagJobs+det+tr != 0 {
			t.Fatalf("archived race enqueued jobs: %d/%d/%d/%d", fc, tagJobs, det, tr)
		}
	})

	t.Run("deleted after pre-read", func(t *testing.T) {
		_, db := setupCapturedFeedsDB(t)
		base := "http://127.0.0.1:0"
		var body string
		server := startSwitchableRSSServer(t, &body)
		base = server.URL
		link := fmt.Sprintf("%s/articles/race-delete", base)
		feed := createExactFeed(t, models.Feed{Title: "Race Delete", URL: base, FirecrawlEnabled: true, TaggingEnabled: true})
		seedArticlesForTest(t, []models.Article{{
			FeedID: feed.ID, Title: "v1 title", Description: "v1 desc", Content: "v1 desc", Link: link,
			SummaryStatus: "complete", FirecrawlStatus: "completed",
		}})
		var article models.Article
		if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&article).Error; err != nil {
			t.Fatalf("load article: %v", err)
		}
		projection := lookupExistingForTest(t, feed.ID, link)
		if err := db.Delete(&models.Article{}, article.ID).Error; err != nil {
			t.Fatalf("delete concurrently: %v", err)
		}

		svc := newDedupeTestService(t)
		entry := ParsedEntry{Title: "v2 title", Description: "v2 desc", Content: "v2 desc", Link: link}
		if err := svc.refreshExistingArticle(feed, entry, projection); err != nil {
			t.Fatalf("refreshExistingArticle: %v", err)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 0 {
			t.Fatalf("deleted row resurrected: count=%d", got)
		}
		if fc, tagJobs, det, tr := jobCountsForTest(t, article.ID); fc+tagJobs+det+tr != 0 {
			t.Fatalf("deleted race enqueued jobs: %d/%d/%d/%d", fc, tagJobs, det, tr)
		}
	})

	t.Run("concurrently revised after pre-read", func(t *testing.T) {
		type concurrentCase struct {
			name      string
			column    string
			value     string
			wantTitle string
			wantDesc  string
			wantBody  string
		}
		cases := []concurrentCase{
			{"content only", "content", "other refresh content", "v1 title", "v1 desc", "other refresh content"},
			{"description only", "description", "other refresh desc", "v1 title", "other refresh desc", "v1 desc"},
			{"title only", "title", "other refresh title", "other refresh title", "v1 desc", "v1 desc"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				_, db := setupCapturedFeedsDB(t)
				var body string
				server := startSwitchableRSSServer(t, &body)
				base := server.URL
				link := fmt.Sprintf("%s/articles/race-revise", base)
				feed := createExactFeed(t, models.Feed{
					Title: "Race Revise", URL: base,
					FirecrawlEnabled: true, TaggingEnabled: true, AIDetectionEnabled: true, AutoTranslate: true,
				})
				oldTranslatedAt := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
				seedArticlesForTest(t, []models.Article{{
					FeedID: feed.ID, Title: "v1 title", Description: "v1 desc", Content: "v1 desc", Link: link,
					SummaryStatus: "complete", FirecrawlStatus: "completed",
					TranslatedTitle: "旧译名", TranslatedContent: "旧译文", TranslatedAt: &oldTranslatedAt,
					TranslationStatus: models.TranslationStatusComplete,
				}})
				var article models.Article
				if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&article).Error; err != nil {
					t.Fatalf("load article: %v", err)
				}
				tag := models.TopicTag{Label: "race-revise", Slug: "race-revise", Category: "keyword", Status: "active"}
				if err := db.Create(&tag).Error; err != nil {
					t.Fatalf("create tag: %v", err)
				}
				if err := db.Create(&models.ArticleTopicTag{ArticleID: article.ID, TopicTagID: tag.ID, Score: 0.5, Source: "llm"}).Error; err != nil {
					t.Fatalf("create tag link: %v", err)
				}
				if err := db.Exec("UPDATE articles SET tag_count = 1 WHERE id = ?", article.ID).Error; err != nil {
					t.Fatalf("seed tag_count: %v", err)
				}

				projection := lookupExistingForTest(t, feed.ID, link)
				if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Update(tc.column, tc.value).Error; err != nil {
					t.Fatalf("concurrent %s revision: %v", tc.column, err)
				}

				svc := newDedupeTestService(t)
				entry := ParsedEntry{Title: "stale v2 title", Description: "stale v2 desc", Content: "stale v2 desc", Link: link}
				if err := svc.refreshExistingArticle(feed, entry, projection); err != nil {
					t.Fatalf("refreshExistingArticle: %v", err)
				}
				var reloaded models.Article
				if err := db.First(&reloaded, article.ID).Error; err != nil {
					t.Fatalf("reload article: %v", err)
				}
				if reloaded.Title != tc.wantTitle || reloaded.Description != tc.wantDesc || reloaded.Content != tc.wantBody {
					t.Fatalf("stale snapshot overwrote concurrent %s revision: title=%q desc=%q content=%q, want %q/%q/%q",
						tc.column, reloaded.Title, reloaded.Description, reloaded.Content, tc.wantTitle, tc.wantDesc, tc.wantBody)
				}
				if reloaded.TranslatedTitle != "旧译名" || reloaded.TranslatedContent != "旧译文" ||
					reloaded.TranslatedAt == nil || !reloaded.TranslatedAt.Equal(oldTranslatedAt) ||
					reloaded.TranslationStatus != models.TranslationStatusComplete {
					t.Fatalf("stale revision invalidated translation: %+v", reloaded)
				}
				if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", article.ID); got != 1 {
					t.Fatalf("stale %s revision dropped tags: links=%d, want 1", tc.column, got)
				}
				var tagCount int64
				if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Pluck("tag_count", &tagCount).Error; err != nil {
					t.Fatalf("read tag_count: %v", err)
				}
				if tagCount != 1 {
					t.Fatalf("stale %s revision recalibrated tag_count to %d, want 1", tc.column, tagCount)
				}
				if fc, tagJobs, det, tr := jobCountsForTest(t, article.ID); fc+tagJobs+det+tr != 0 {
					t.Fatalf("stale %s revision enqueued jobs: %d/%d/%d/%d", tc.column, fc, tagJobs, det, tr)
				}
			})
		}
	})

	t.Run("unrelated column change still allows refresh", func(t *testing.T) {
		_, db := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		base := server.URL
		link := fmt.Sprintf("%s/articles/race-unrelated", base)
		feed := createExactFeed(t, models.Feed{Title: "Race Unrelated", URL: base, FirecrawlEnabled: true, TaggingEnabled: true})
		seedArticlesForTest(t, []models.Article{{
			FeedID: feed.ID, Title: "v1 title", Description: "v1 desc", Content: "v1 desc", Link: link,
			SummaryStatus: "complete", FirecrawlStatus: "completed",
			TranslatedTitle: "旧译名", TranslatedContent: "旧译文", TranslationStatus: models.TranslationStatusComplete,
		}})
		var article models.Article
		if err := db.Where("feed_id = ? AND link = ?", feed.ID, link).First(&article).Error; err != nil {
			t.Fatalf("load article: %v", err)
		}
		tag := models.TopicTag{Label: "race-unrelated", Slug: "race-unrelated", Category: "keyword", Status: "active"}
		if err := db.Create(&tag).Error; err != nil {
			t.Fatalf("create tag: %v", err)
		}
		if err := db.Create(&models.ArticleTopicTag{ArticleID: article.ID, TopicTagID: tag.ID, Score: 0.5, Source: "llm"}).Error; err != nil {
			t.Fatalf("create tag link: %v", err)
		}
		if err := db.Exec("UPDATE articles SET tag_count = 1 WHERE id = ?", article.ID).Error; err != nil {
			t.Fatalf("seed tag_count: %v", err)
		}

		projection := lookupExistingForTest(t, feed.ID, link)
		if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Updates(map[string]interface{}{
			"favorite": true, "read": true,
		}).Error; err != nil {
			t.Fatalf("concurrent unrelated column update: %v", err)
		}

		svc := newDedupeTestService(t)
		entry := ParsedEntry{Title: "v2 title", Description: "v2 desc", Content: "v2 desc", Link: link}
		if err := svc.refreshExistingArticle(feed, entry, projection); err != nil {
			t.Fatalf("refreshExistingArticle: %v", err)
		}
		var reloaded models.Article
		if err := db.First(&reloaded, article.ID).Error; err != nil {
			t.Fatalf("reload article: %v", err)
		}
		if reloaded.Title != "v2 title" || reloaded.Description != "v2 desc" || reloaded.Content != "v2 desc" {
			t.Fatalf("unrelated column change blocked refresh: title=%q desc=%q content=%q", reloaded.Title, reloaded.Description, reloaded.Content)
		}
		if !reloaded.Favorite || !reloaded.Read {
			t.Fatalf("user state lost on refresh: favorite=%v read=%v", reloaded.Favorite, reloaded.Read)
		}
		if reloaded.TranslatedTitle != "" || reloaded.TranslatedContent != "" || reloaded.TranslatedAt != nil ||
			reloaded.TranslationStatus != models.TranslationStatusIncomplete {
			t.Fatalf("refresh did not invalidate translation: %+v", reloaded)
		}
		if got := countRowsForTest(t, &models.ArticleTopicTag{}, "article_id = ?", article.ID); got != 0 {
			t.Fatalf("stale tag links = %d, want 0", got)
		}
		var tagCount int64
		if err := db.Model(&models.Article{}).Where("id = ?", article.ID).Pluck("tag_count", &tagCount).Error; err != nil {
			t.Fatalf("read tag_count: %v", err)
		}
		if tagCount != 0 {
			t.Fatalf("tag_count = %d, want 0", tagCount)
		}
		if fc, tagJobs, det, tr := jobCountsForTest(t, article.ID); fc != 1 || tagJobs+det+tr != 0 {
			t.Fatalf("jobs = firecrawl %d / tag %d / detection %d / translation %d, want 1/0/0/0", fc, tagJobs, det, tr)
		}
	})

	t.Run("insert conflict does not count as added", func(t *testing.T) {
		run := func(t *testing.T, injectConflict bool) (models.Feed, []models.Article, []batchRSSItem, bool) {
			t.Helper()
			_, db := setupCapturedFeedsDB(t)
			var body string
			server := startSwitchableRSSServer(t, &body)
			base := server.URL
			items := make([]batchRSSItem, 0, 3)
			for i, suffix := range []string{"a", "b", "c"} {
				items = append(items, batchRSSItem{
					title: fmt.Sprintf("conflict %s", suffix), link: fmt.Sprintf("%s/articles/conflict-%s", base, suffix),
					desc: fmt.Sprintf("conflict %s desc", suffix), pubDate: fmt.Sprintf("Sun, 22 Mar 2026 09:0%d:00 GMT", i),
				})
			}
			body = batchRSS(base, "Conflict Feed", items)
			feed := createExactFeed(t, models.Feed{Title: "Conflict Feed", URL: base, MaxArticles: 2, TaggingEnabled: true})

			var injected atomic.Bool
			var injectErr error
			if injectConflict {
				db.Callback().Query().After("gorm:query").Register("test:inject_article_conflict", func(tx *gorm.DB) {
					if _, ok := tx.Statement.Dest.(*[]repository.FeedArticleProjection); !ok || injected.Load() {
						return
					}
					injected.Store(true)
					dup := models.Article{FeedID: feed.ID, Title: items[0].title, Description: items[0].desc, Content: items[0].desc, Link: items[0].link}
					injectErr = db.Session(&gorm.Session{NewDB: true}).Create(&dup).Error
				})
			}

			svc := newDedupeTestService(t)
			if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
				t.Fatalf("refresh feed: %v", err)
			}
			if injectConflict {
				if !injected.Load() {
					t.Fatalf("conflict injection callback did not fire")
				}
				if injectErr != nil {
					t.Fatalf("conflict injection failed: %v", injectErr)
				}
			}

			var articles []models.Article
			if err := db.Where("feed_id = ?", feed.ID).Order("id ASC").Find(&articles).Error; err != nil {
				t.Fatalf("load articles: %v", err)
			}
			return feed, articles, items, injected.Load()
		}

		t.Run("conflict does not consume limit", func(t *testing.T) {
			feed, articles, items, injected := run(t, true)
			if !injected {
				t.Fatalf("conflict injection did not fire")
			}
			if len(articles) != 3 {
				t.Fatalf("articles = %d, want 3 (raced copy + B + C; conflict must not consume MaxArticles)", len(articles))
			}
			for _, it := range items {
				if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, it.link); got != 1 {
					t.Fatalf("link %q rows = %d, want 1", it.link, got)
				}
			}
			var tagJobs int64
			if err := database.DB.Model(&models.TagJob{}).Count(&tagJobs).Error; err != nil {
				t.Fatalf("count tag jobs: %v", err)
			}
			if tagJobs != 2 {
				t.Fatalf("tag jobs = %d, want 2 (exactly B and C counted as successful additions)", tagJobs)
			}

			svc := newDedupeTestService(t)
			if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
				t.Fatalf("retry refresh: %v", err)
			}
			if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 3 {
				t.Fatalf("articles after retry = %d, want 3 (no duplicate)", got)
			}
		})

		t.Run("no-conflict control", func(t *testing.T) {
			feed, articles, items, _ := run(t, false)
			if len(articles) != 2 {
				t.Fatalf("articles = %d, want 2 (A and B reach MaxArticles; C stops)", len(articles))
			}
			for i, it := range items {
				want := int64(0)
				if i < 2 {
					want = 1
				}
				if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, it.link); got != want {
					t.Fatalf("link %q rows = %d, want %d", it.link, got, want)
				}
			}
			var tagJobs int64
			if err := database.DB.Model(&models.TagJob{}).Count(&tagJobs).Error; err != nil {
				t.Fatalf("count tag jobs: %v", err)
			}
			if tagJobs != 2 {
				t.Fatalf("tag jobs = %d, want 2 (same successful new count as conflict case)", tagJobs)
			}
		})
	})
}

// TestRefreshFeedBatchLookupFailure covers scenario 7: a batch SELECT error
// discards the whole batch, stops the refresh as failed without inserting or
// falling back to per-row reads, keeps earlier committed batches, and retries
// idempotently.
func TestRefreshFeedBatchLookupFailure(t *testing.T) {
	runFailureScenario := func(t *testing.T, failOnCall int32, seedHistory int, maxArticles int) (*batchSQLCapture, *gorm.DB, models.Feed, []batchRSSItem, *atomic.Bool) {
		t.Helper()
		cap, db := setupCapturedFeedsDB(t)
		var body string
		server := startSwitchableRSSServer(t, &body)
		base := server.URL
		items := make([]batchRSSItem, 0, 51)
		for i := 0; i < 51; i++ {
			items = append(items, batchRSSItem{
				title: fmt.Sprintf("new-title-%d", i), link: fmt.Sprintf("%s/articles/item-%d", base, i),
				desc: fmt.Sprintf("new-desc-%d", i), pubDate: "Sun, 22 Mar 2026 09:00:00 GMT",
			})
		}
		body = batchRSS(base, "Failure Feed", items)
		feed := createExactFeed(t, models.Feed{Title: "Failure Feed", URL: base, MaxArticles: maxArticles})
		history := make([]models.Article, 0, seedHistory)
		for i := 0; i < seedHistory; i++ {
			history = append(history, models.Article{
				FeedID: feed.ID, Title: fmt.Sprintf("old-%d", i), Description: fmt.Sprintf("old-desc-%d", i),
				Content: fmt.Sprintf("old-desc-%d", i), Link: fmt.Sprintf("%s/history/old-%d", base, i),
				SummaryStatus: "complete", FirecrawlStatus: "completed",
			})
		}
		seedArticlesForTest(t, history)

		var fail atomic.Bool
		fail.Store(true)
		var calls atomic.Int32
		db.Callback().Query().After("gorm:query").Register("test:fail_batch_lookup", func(tx *gorm.DB) {
			rows, ok := tx.Statement.Dest.(*[]repository.FeedArticleProjection)
			if !ok {
				return
			}
			call := calls.Add(1)
			if !fail.Load() || call != failOnCall {
				return
			}
			// Simulate a driver that already produced partial rows before
			// surfacing an error: the repository must discard them.
			*rows = append(*rows, repository.FeedArticleProjection{
				ID: 999999, FeedID: feed.ID, Link: items[len(items)-1].link, Title: "partial-row",
			})
			tx.AddError(errors.New("lookup boom (partial results)"))
		})
		return cap, db, feed, items, &fail
	}

	t.Run("first batch failure inserts nothing", func(t *testing.T) {
		cap, db, feed, _, fail := runFailureScenario(t, 1, 0, 0)
		svc := newDedupeTestService(t)
		cap.reset()
		err := svc.RefreshFeed(context.Background(), feed.ID)
		if err == nil {
			t.Fatalf("refresh returned nil error, want batch lookup failure")
		}
		if !strings.Contains(err.Error(), "lookup feed") {
			t.Fatalf("refresh error = %v, want lookup feed failure", err)
		}
		records := cap.snapshot()
		queries, rows, sqls := lookupQueryStats(records)
		if queries != 1 || rows != 0 {
			t.Fatalf("dedupe lookup = %d/%d, want 1 attempt/0 accepted rows", queries, rows)
		}
		for _, sql := range sqls {
			if strings.Contains(strings.ToLower(sql), "limit 1") {
				t.Fatalf("failed lookup fell back to per-row read: %s", sql)
			}
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 0 {
			t.Fatalf("articles = %d, want 0 (failed batch must not insert)", got)
		}
		var reloaded models.Feed
		if err := db.First(&reloaded, feed.ID).Error; err != nil {
			t.Fatalf("reload feed: %v", err)
		}
		if reloaded.RefreshStatus != "error" || !strings.Contains(reloaded.RefreshError, "lookup feed") {
			t.Fatalf("feed status = %q error=%q, want error mentioning lookup feed", reloaded.RefreshStatus, reloaded.RefreshError)
		}

		fail.Store(false)
		if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
			t.Fatalf("retry refresh: %v", err)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 51 {
			t.Fatalf("articles after retry = %d, want 51", got)
		}
	})

	t.Run("second batch failure keeps earlier committed batch", func(t *testing.T) {
		cap, db, feed, items, fail := runFailureScenario(t, 2, 8, 55)
		svc := newDedupeTestService(t)
		cap.reset()
		err := svc.RefreshFeed(context.Background(), feed.ID)
		if err == nil {
			t.Fatalf("refresh returned nil error, want second batch failure")
		}
		records := cap.snapshot()
		queries, _, sqls := lookupQueryStats(records)
		if queries != 2 {
			t.Fatalf("dedupe lookup queries = %d, want 2 attempts", queries)
		}
		for _, sql := range sqls {
			if strings.Contains(strings.ToLower(sql), "limit 1") {
				t.Fatalf("failed lookup fell back to per-row read: %s", sql)
			}
		}
		if got := articleSelectCount(records); got != queries {
			t.Fatalf("article SELECTs = %d, want only the %d batch lookups", got, queries)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 58 {
			t.Fatalf("articles = %d, want 58 (8 seeded + 50 from first batch; failed batch not inserted)", got)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, items[50].link); got != 0 {
			t.Fatalf("last link inserted = %d, want 0", got)
		}
		if got := countRowsForTest(t, &models.Article{}, "archived = ?", true); got != 0 {
			t.Fatalf("archived rows = %d, want 0 (cleanup must not run on failed refresh)", got)
		}
		var reloaded models.Feed
		if err := db.First(&reloaded, feed.ID).Error; err != nil {
			t.Fatalf("reload feed: %v", err)
		}
		if reloaded.RefreshStatus != "error" {
			t.Fatalf("refresh_status = %q, want error", reloaded.RefreshStatus)
		}

		fail.Store(false)
		cap.reset()
		if err := svc.RefreshFeed(context.Background(), feed.ID); err != nil {
			t.Fatalf("retry refresh: %v", err)
		}
		retryRecords := cap.snapshot()
		q, r, _ := lookupQueryStats(retryRecords)
		if q != 2 || r != 50 {
			t.Fatalf("retry dedupe lookup = %d/%d, want 2 queries/50 rows", q, r)
		}
		if updates := contentArticleUpdateCount(retryRecords); updates != 0 {
			t.Fatalf("retry content updates = %d, want 0 (first 50 unchanged hits)", updates)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ?", feed.ID); got != 59 {
			t.Fatalf("articles after retry = %d, want 59 (51 new + 8 seeded, no duplicates)", got)
		}
		if got := countRowsForTest(t, &models.Article{}, "feed_id = ? AND link = ?", feed.ID, items[50].link); got != 1 {
			t.Fatalf("last link inserted after retry = %d, want 1", got)
		}
	})
}

// TestLookupFeedArticlesByLinksDiscardsPartialRowsOnError covers repository
// error handling directly: a driver that fills rows then reports an error must
// yield (nil, err), never a partial batch that the refresh could treat as misses.
func TestLookupFeedArticlesByLinksDiscardsPartialRowsOnError(t *testing.T) {
	_, db := setupCapturedFeedsDB(t)
	var fired atomic.Bool
	db.Callback().Query().After("gorm:query").Register("test:partial_lookup_error", func(tx *gorm.DB) {
		rows, ok := tx.Statement.Dest.(*[]repository.FeedArticleProjection)
		if !ok || fired.Swap(true) {
			return
		}
		*rows = append(*rows, repository.FeedArticleProjection{ID: 42, Link: "https://example.invalid/partial"})
		tx.AddError(errors.New("driver error after rows"))
	})

	rows, err := repository.Repo.LookupFeedArticlesByLinks(1, []string{"https://example.invalid/partial"})
	if err == nil {
		t.Fatalf("lookup error = nil, want driver error")
	}
	if rows != nil {
		t.Fatalf("lookup rows = %+v, want nil on error (partial batch discarded)", rows)
	}
}

// TestRefreshExistingArticleRevisionGuardOnPG solidifies the isolated-PG
// evidence for the hand-written revision UPDATE guard: a per-column concurrent
// revision must leave RowsAffected=0 (stale snapshot cannot overwrite it), while
// NULL description/content rows still match the COALESCE guard and update.
func TestRefreshExistingArticleRevisionGuardOnPG(t *testing.T) {
	db := testutil.SetupTestDB(t)
	database.DB = db
	repository.InitRepository(db)
	tagRepo.InitRepository(db)

	feed := models.Feed{Title: "PG Guard", URL: "http://127.0.0.1:1/pg-guard", FirecrawlEnabled: true, TaggingEnabled: true}
	if err := db.Create(&feed).Error; err != nil {
		t.Fatalf("create feed: %v", err)
	}
	svc := newDedupeTestService(t)

	// Case 1: content-only concurrent revision must not be overwritten.
	link1 := "http://127.0.0.1:1/pg-guard/content-only"
	seed := models.Article{FeedID: feed.ID, Title: "v1 title", Description: "v1 desc", Content: "v1 content", Link: link1}
	if err := db.Create(&seed).Error; err != nil {
		t.Fatalf("create seed article: %v", err)
	}
	projection, err := repository.Repo.LookupFeedArticlesByLinks(feed.ID, []string{link1})
	if err != nil || len(projection) != 1 {
		t.Fatalf("lookup projection: rows=%d err=%v", len(projection), err)
	}
	if err := db.Model(&models.Article{}).Where("id = ?", seed.ID).Update("content", "concurrent content").Error; err != nil {
		t.Fatalf("concurrent content revision: %v", err)
	}
	entry := ParsedEntry{Title: "stale v2 title", Description: "stale v2 desc", Content: "stale v2 content", Link: link1}
	if err := svc.refreshExistingArticle(feed, entry, projection[0]); err != nil {
		t.Fatalf("refreshExistingArticle: %v", err)
	}
	var reloaded models.Article
	if err := db.First(&reloaded, seed.ID).Error; err != nil {
		t.Fatalf("reload article: %v", err)
	}
	if reloaded.Content != "concurrent content" || reloaded.Title != "v1 title" || reloaded.Description != "v1 desc" {
		t.Fatalf("PG stale snapshot overwrote concurrent revision: title=%q desc=%q content=%q",
			reloaded.Title, reloaded.Description, reloaded.Content)
	}

	// Case 2: NULL description/content rows match COALESCE guards and update.
	link2 := "http://127.0.0.1:1/pg-guard/null-columns"
	nullSeed := models.Article{FeedID: feed.ID, Title: "null title", Description: "placeholder", Content: "placeholder", Link: link2}
	if err := db.Create(&nullSeed).Error; err != nil {
		t.Fatalf("create null seed article: %v", err)
	}
	if err := db.Exec("UPDATE articles SET description = NULL, content = NULL WHERE id = ?", nullSeed.ID).Error; err != nil {
		t.Fatalf("null description/content: %v", err)
	}
	nullProjection, err := repository.Repo.LookupFeedArticlesByLinks(feed.ID, []string{link2})
	if err != nil || len(nullProjection) != 1 {
		t.Fatalf("lookup null projection: rows=%d err=%v", len(nullProjection), err)
	}
	if nullProjection[0].Description != "" || nullProjection[0].Content != "" {
		t.Fatalf("NULL columns did not project as empty strings: %+v", nullProjection[0])
	}
	nullEntry := ParsedEntry{Title: "null updated", Description: "null updated desc", Content: "null updated content", Link: link2}
	if err := svc.refreshExistingArticle(feed, nullEntry, nullProjection[0]); err != nil {
		t.Fatalf("refreshExistingArticle on NULL row: %v", err)
	}
	var nullReloaded models.Article
	if err := db.First(&nullReloaded, nullSeed.ID).Error; err != nil {
		t.Fatalf("reload null article: %v", err)
	}
	if nullReloaded.Title != "null updated" || nullReloaded.Description != "null updated desc" || nullReloaded.Content != "null updated content" {
		t.Fatalf("PG NULL guard did not match: title=%q desc=%q content=%q",
			nullReloaded.Title, nullReloaded.Description, nullReloaded.Content)
	}
}
