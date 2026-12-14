package scheduler

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/config"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/platform/tracing"
)

// TestLogCleanupJobRetention verifies the queue-job retention policy from
// add-notification-center (log-cleanup delta): completed rows are kept 1 day
// (daily reset), failed rows 30 days (TagQueuePanel retry stays usable), and
// an empty run is fine. Inherits the analysis-remediation coverage with the
// embedding window tightened 30d → 1d (test-cases「继承与调整」).
func TestLogCleanupJobRetention(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)
	// otel_spans 不在 AutoMigrate 模型清单里，由 tracing 初始化建表；测试中手动补齐
	// LogCleanupJob 触及的表，对齐生产 schema。
	require.NoError(t, tracing.EnsureTracingTable(db))

	now := time.Now()
	over24h := now.Add(-25 * time.Hour)  // completed: expired (>24h) → deleted
	under24h := now.Add(-23 * time.Hour) // completed: fresh (≤24h) → kept
	over30d := now.AddDate(0, 0, -31)    // failed: expired (>30d) → deleted
	under30d := now.AddDate(0, 0, -29)   // failed: fresh (≤30d) → kept (retry usable)

	// ── embedding_queues：白盒 C 边界两端（>24h 删 / ≤24h 留）+ failed 30d ──
	embeddingSeed := []models.EmbeddingQueue{
		{TagID: 1, Status: "completed", CreatedAt: over24h},  // → deleted
		{TagID: 2, Status: "completed", CreatedAt: under24h}, // → kept
		{TagID: 3, Status: "pending", CreatedAt: over24h},    // non-completed → kept
		{TagID: 4, Status: "failed", CreatedAt: over30d},     // failed expired → deleted
		{TagID: 5, Status: "failed", CreatedAt: under30d},    // failed fresh → kept
	}
	for i := range embeddingSeed {
		require.NoError(t, db.Create(&embeddingSeed[i]).Error)
	}

	// ── tag_jobs：completed 1d / failed 30d 两侧边界 ──
	tagSeed := []models.TagJob{
		{ArticleID: 1, Status: "completed", AvailableAt: over24h, CreatedAt: over24h},   // → deleted
		{ArticleID: 2, Status: "completed", AvailableAt: under24h, CreatedAt: under24h}, // → kept
		{ArticleID: 3, Status: "failed", AvailableAt: over30d, CreatedAt: over30d},      // → deleted
		{ArticleID: 4, Status: "failed", AvailableAt: under30d, CreatedAt: under30d},    // → kept (retry available)
		{ArticleID: 5, Status: "pending", AvailableAt: over24h, CreatedAt: over24h},     // active → kept
	}
	for i := range tagSeed {
		require.NoError(t, db.Create(&tagSeed[i]).Error)
	}

	// ── translation_jobs：与 tag_jobs 同口径 ──
	// translation_jobs 现在带 fk_translation_jobs_article（add-feed-auto-translate
	// 的迁移 20261210_0001），article_id 必须落在真实文章行上——先建 1 个 feed
	// 和 id=1..5 的 5 篇文章。(feed_id, link) 有唯一索引，link 逐篇区分。
	translationFeed := models.Feed{Title: "log-cleanup-translation-feed", URL: "https://example.com/log-cleanup-translation-feed"}
	require.NoError(t, db.Create(&translationFeed).Error)
	for articleID := uint(1); articleID <= 5; articleID++ {
		require.NoError(t, db.Create(&models.Article{
			ID:     articleID,
			FeedID: translationFeed.ID,
			Title:  fmt.Sprintf("log-cleanup-translation-article-%d", articleID),
			Link:   fmt.Sprintf("https://example.com/log-cleanup-translation-article-%d", articleID),
		}).Error)
	}
	translationSeed := []models.TranslationJob{
		{ArticleID: 1, FeedID: 1, Status: "completed", AvailableAt: over24h, CreatedAt: over24h},   // → deleted
		{ArticleID: 2, FeedID: 1, Status: "completed", AvailableAt: under24h, CreatedAt: under24h}, // → kept
		{ArticleID: 3, FeedID: 1, Status: "failed", AvailableAt: over30d, CreatedAt: over30d},      // → deleted
		{ArticleID: 4, FeedID: 1, Status: "failed", AvailableAt: under30d, CreatedAt: under30d},    // → kept
		{ArticleID: 5, FeedID: 1, Status: "pending", AvailableAt: over24h, CreatedAt: over24h},     // active → kept
	}
	for i := range translationSeed {
		require.NoError(t, db.Create(&translationSeed[i]).Error)
	}

	// ── firecrawl_jobs：同口径 ──
	firecrawlSeed := []models.FirecrawlJob{
		{ArticleID: 1, Status: "completed", AvailableAt: over24h, CreatedAt: over24h},   // → deleted
		{ArticleID: 2, Status: "completed", AvailableAt: under24h, CreatedAt: under24h}, // → kept
		{ArticleID: 3, Status: "failed", AvailableAt: over30d, CreatedAt: over30d},      // → deleted
		{ArticleID: 4, Status: "failed", AvailableAt: under30d, CreatedAt: under30d},    // → kept
		{ArticleID: 5, Status: "pending", AvailableAt: over24h, CreatedAt: over24h},     // active → kept
	}
	for i := range firecrawlSeed {
		require.NoError(t, db.Create(&firecrawlSeed[i]).Error)
	}

	// ai_embedding_cache retention is 14 days (hits land within a day of
	// write; 90d was pure disk waste at ~30KB/row).
	cacheSeed := []models.AIEmbeddingCache{
		{CacheKey: "stale", Model: "m", Operation: "tagmanagement.embedding", Embedding: []byte("[]"), CreatedAt: time.Now().AddDate(0, 0, -15)}, // expired → deleted
		{CacheKey: "fresh", Model: "m", Operation: "tagmanagement.embedding", Embedding: []byte("[]"), CreatedAt: under24h},                      // recent → kept
	}
	for i := range cacheSeed {
		require.NoError(t, db.Create(&cacheSeed[i]).Error)
	}

	result, err := LogCleanupJob(context.Background())
	require.NoError(t, err)
	require.NotNil(t, result)

	// embedding_queues：只剩 fresh completed (tag 2)、pending (tag 3)、fresh failed (tag 5)
	var embeddingStatuses []int64
	require.NoError(t, db.Model(&models.EmbeddingQueue{}).Order("tag_id").Pluck("tag_id", &embeddingStatuses).Error)
	require.Equal(t, []int64{2, 3, 5}, embeddingStatuses)

	// tag_jobs：fresh completed (2)、fresh failed (4)、active pending (5)
	var tagJobArticles []int64
	require.NoError(t, db.Model(&models.TagJob{}).Order("article_id").Pluck("article_id", &tagJobArticles).Error)
	require.Equal(t, []int64{2, 4, 5}, tagJobArticles)

	// translation_jobs：fresh completed (2)、fresh failed (4)、active pending (5)
	var translationJobArticles []int64
	require.NoError(t, db.Model(&models.TranslationJob{}).Order("article_id").Pluck("article_id", &translationJobArticles).Error)
	require.Equal(t, []int64{2, 4, 5}, translationJobArticles)

	// firecrawl_jobs：同口径
	var firecrawlArticles []int64
	require.NoError(t, db.Model(&models.FirecrawlJob{}).Order("article_id").Pluck("article_id", &firecrawlArticles).Error)
	require.Equal(t, []int64{2, 4, 5}, firecrawlArticles)

	var cacheKeys []string
	require.NoError(t, db.Model(&models.AIEmbeddingCache{}).Order("cache_key").Pluck("cache_key", &cacheKeys).Error)
	require.Equal(t, []string{"fresh"}, cacheKeys, "embedding cache TTL is 14 days")

	// scheduler.JobResult.Data 计数字段（task 2.2）
	data := result.Data
	require.Equal(t, int64(1), data["last_embedding_queue_deleted"])
	require.Equal(t, int64(2), data["last_tag_jobs_deleted"])
	require.Equal(t, int64(2), data["last_translation_jobs_deleted"])
	require.Equal(t, int64(2), data["last_firecrawl_jobs_deleted"])
	require.Equal(t, int64(4), data["last_queue_completed_deleted"])
	require.Equal(t, int64(4), data["last_queue_failed_deleted"])

	// ── 幂等：第二次运行删除 0 行且不报错（白盒 C 空跑） ──
	result2, err := LogCleanupJob(context.Background())
	require.NoError(t, err)
	require.Equal(t, int64(0), result2.Data["last_tag_jobs_deleted"])
	require.Equal(t, int64(0), result2.Data["last_translation_jobs_deleted"])
	require.Equal(t, int64(0), result2.Data["last_firecrawl_jobs_deleted"])
	require.Equal(t, int64(0), result2.Data["last_embedding_queue_deleted"])

	var tagCountAfter int64
	require.NoError(t, db.Model(&models.TagJob{}).Count(&tagCountAfter).Error)
	require.Equal(t, int64(3), tagCountAfter, "second run must not touch kept rows")
}

// TestBatchedDeleteExpiredContract covers the batching semantics from the
// `log-cleanup` spec delta (guard-sd-card-io-pressure 2.3 / task 7.4): a single
// short batch must not pay the inter-batch pause, long runs must split, and the
// total-duration ceiling must stop the job leaving a measurable remainder
// instead of running until the table is empty.
//
// The keyword here is *observable*: the pause is injected, so the assertions see
// exactly which durations the loop asked for rather than wall-clock guessing.
func TestBatchedDeleteExpiredContract(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)
	require.NoError(t, tracing.EnsureTracingTable(db))

	seedExpiredSpans := func(t *testing.T, n int) {
		t.Helper()
		// 3 days is the default retention; everything here is well past it.
		expired := time.Now().AddDate(0, 0, -10).UnixNano()
		rows := make([]map[string]any, 0, n)
		for i := 0; i < n; i++ {
			rows = append(rows, map[string]any{
				"trace_id":             fmt.Sprintf("batch-test-%d", i),
				"span_id":              fmt.Sprintf("span-%d", i),
				"name":                 "test-span",
				"start_time_unix_nano": expired + int64(i),
				"end_time_unix_nano":   expired + int64(i) + 1000,
			})
		}
		require.NoError(t, db.Table("otel_spans").Create(&rows).Error)
	}

	type clocked struct {
		now   time.Time
		slept []time.Duration
	}
	newOpts := func(c *clocked, batchSize int, interval, maxDuration time.Duration) batchDeleteOptions {
		return batchDeleteOptions{
			BatchSize:   batchSize,
			Interval:    interval,
			MaxDuration: maxDuration,
			now:         func() time.Time { return c.now },
			sleep: func(d time.Duration) {
				c.slept = append(c.slept, d)
				c.now = c.now.Add(d)
			},
		}
	}

	t.Run("single batch does not sleep", func(t *testing.T) {
		seedExpiredSpans(t, 3)
		cutoff := time.Now().AddDate(0, 0, -3).UnixNano()
		c := &clocked{now: time.Now()}

		res, err := batchedDeleteExpired(context.Background(), db, "otel_spans", "start_time_unix_nano", cutoff,
			newOpts(c, 5000, 2*time.Second, time.Minute))
		require.NoError(t, err)
		require.Equal(t, int64(3), res.Deleted)
		require.Equal(t, 1, res.Batches)
		require.Equal(t, int64(0), res.Remaining)
		require.False(t, res.TimedOut)
		require.Empty(t, c.slept, "a single short batch must not pay the inter-batch pause")
	})

	t.Run("multiple batches sleep between batches only", func(t *testing.T) {
		seedExpiredSpans(t, 5)
		cutoff := time.Now().AddDate(0, 0, -3).UnixNano()
		c := &clocked{now: time.Now()}

		res, err := batchedDeleteExpired(context.Background(), db, "otel_spans", "start_time_unix_nano", cutoff,
			newOpts(c, 2, 2*time.Second, time.Minute))
		require.NoError(t, err)
		require.Equal(t, int64(5), res.Deleted)
		require.Equal(t, 3, res.Batches, "5 rows / batch 2 = 3 batches")
		require.Equal(t, int64(0), res.Remaining)
		require.False(t, res.TimedOut)
		// 3 batches produced 2 pauses; the last batch returns before sleeping.
		require.Len(t, c.slept, 2)
		for _, d := range c.slept {
			require.Equal(t, 2*time.Second, d)
		}
	})

	t.Run("duration ceiling stops early and reports remainder", func(t *testing.T) {
		seedExpiredSpans(t, 10)
		cutoff := time.Now().AddDate(0, 0, -3).UnixNano()
		c := &clocked{now: time.Now()}

		// Budget of 5s with a 2s pause: batches start at t=0,2,4, then the
		// deadline (t=5) is reached and the fourth batch never starts.
		res, err := batchedDeleteExpired(context.Background(), db, "otel_spans", "start_time_unix_nano", cutoff,
			newOpts(c, 2, 2*time.Second, 5*time.Second))
		require.NoError(t, err)
		require.True(t, res.TimedOut)
		require.Equal(t, 3, res.Batches)
		require.Equal(t, int64(6), res.Deleted)
		require.Equal(t, int64(4), res.Remaining, "leftovers must be reported, not silently ignored")
	})
}

// TestLogCleanupJobUsesConfiguredTraceRetention proves the retention setting is
// actually consumed (spec `otel-business-tracing`: a config field nobody reads
// is not an implementation). Uses a NON-default value on purpose: asserting
// with 3 days would stay green even if the job hardcoded "now-3d" again.
func TestLogCleanupJobUsesConfiguredTraceRetention(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)
	require.NoError(t, tracing.EnsureTracingTable(db))

	prev := config.AppConfig
	t.Cleanup(func() { config.AppConfig = prev })
	config.AppConfig = &config.Config{}
	config.AppConfig.Tracing.RetentionDays = 1

	now := time.Now()
	rows := []map[string]any{
		// 2 days old → outside a 1-day window → deleted
		{"trace_id": "retention-old", "span_id": "s1", "name": "old",
			"start_time_unix_nano": now.AddDate(0, 0, -2).UnixNano(),
			"end_time_unix_nano":   now.AddDate(0, 0, -2).UnixNano() + 1000},
		// 12 hours old → inside the window → kept
		{"trace_id": "retention-fresh", "span_id": "s2", "name": "fresh",
			"start_time_unix_nano": now.Add(-12 * time.Hour).UnixNano(),
			"end_time_unix_nano":   now.Add(-12*time.Hour).UnixNano() + 1000},
	}
	require.NoError(t, db.Table("otel_spans").Create(&rows).Error)

	result, err := LogCleanupJob(context.Background())
	require.NoError(t, err)
	require.Equal(t, 1, result.Data["last_otel_spans_retention_days"],
		"job must use the configured retention, not a hardcoded default")
	require.Equal(t, int64(1), result.Data["last_otel_spans_deleted"])

	// trace_id is CHAR(32), so plucked values come back space-padded.
	var kept []string
	require.NoError(t, db.Table("otel_spans").Order("trace_id").Pluck("trace_id", &kept).Error)
	for i := range kept {
		kept[i] = strings.TrimSpace(kept[i])
	}
	require.Equal(t, []string{"retention-fresh"}, kept)

	// Out-of-range values converge instead of silently widening the window.
	config.AppConfig.Tracing.RetentionDays = 365
	require.Equal(t, tracing.MaxRetentionDays, traceRetentionDays())
	config.AppConfig.Tracing.RetentionDays = 0
	require.Equal(t, tracing.DefaultRetentionDays, traceRetentionDays())
}

// TestLogCleanupJobEmptyRunSaysNoRows pins the "no rows to clean" wording the
// log-cleanup spec asks for: an idle run must be distinguishable in the log
// from a run that deleted nothing because it silently did nothing.
func TestLogCleanupJobEmptyRunSaysNoRows(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)
	require.NoError(t, tracing.EnsureTracingTable(db))

	prev := config.AppConfig
	t.Cleanup(func() { config.AppConfig = prev })
	config.AppConfig = &config.Config{}
	config.AppConfig.Tracing.RetentionDays = tracing.DefaultRetentionDays

	result, err := LogCleanupJob(context.Background())
	require.NoError(t, err)
	require.Contains(t, result.Summary, "no rows to clean")
	require.Equal(t, int64(0), result.Data["last_otel_spans_deleted"])
}
