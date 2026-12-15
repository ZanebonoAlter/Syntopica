package scheduler

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

// TestLogCleanupJobRetention verifies the queue-job retention policy from
// add-notification-center (log-cleanup delta): completed rows are kept 1 day
// (daily reset), failed rows 30 days (TagQueuePanel retry stays usable), and
// an empty run is fine. Inherits the analysis-remediation coverage with the
// embedding window tightened 30d → 1d (test-cases「继承与调整」).
func TestLogCleanupJobRetention(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)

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
	// retire-otel-tracing D3：otel_spans 清理段已删，Data 里不得再有 otel 键。
	require.NotContains(t, data, "last_otel_spans_deleted")
	for key := range data {
		require.NotContains(t, key, "otel", "log_cleanup Data must not carry otel_spans keys anymore")
	}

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

	// 分批删除现在只剩 ai_call_logs 这条路（otel_spans 已退役），拿它做契约测试。
	seedExpiredCallLogs := func(t *testing.T, n int) {
		t.Helper()
		expired := time.Now().AddDate(0, 0, -10)
		rows := make([]models.AICallLog, 0, n)
		for i := 0; i < n; i++ {
			rows = append(rows, models.AICallLog{
				Operation:    "batch-contract-test",
				Capability:   "test",
				RouteName:    "test-route",
				ProviderName: "test-provider",
				Success:      true,
				CreatedAt:    expired.Add(time.Duration(i) * time.Second),
			})
		}
		require.NoError(t, db.Create(&rows).Error)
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
		seedExpiredCallLogs(t, 3)
		cutoff := time.Now().AddDate(0, 0, -7)
		c := &clocked{now: time.Now()}

		res, err := batchedDeleteExpired(context.Background(), db, "ai_call_logs", "created_at", cutoff,
			newOpts(c, 5000, 2*time.Second, time.Minute))
		require.NoError(t, err)
		require.Equal(t, int64(3), res.Deleted)
		require.Equal(t, 1, res.Batches)
		require.Equal(t, int64(0), res.Remaining)
		require.False(t, res.TimedOut)
		require.Empty(t, c.slept, "a single short batch must not pay the inter-batch pause")
	})

	t.Run("multiple batches sleep between batches only", func(t *testing.T) {
		seedExpiredCallLogs(t, 5)
		cutoff := time.Now().AddDate(0, 0, -7)
		c := &clocked{now: time.Now()}

		res, err := batchedDeleteExpired(context.Background(), db, "ai_call_logs", "created_at", cutoff,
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
		seedExpiredCallLogs(t, 10)
		cutoff := time.Now().AddDate(0, 0, -7)
		c := &clocked{now: time.Now()}

		// Budget of 5s with a 2s pause: batches start at t=0,2,4, then the
		// deadline (t=5) is reached and the fourth batch never starts.
		res, err := batchedDeleteExpired(context.Background(), db, "ai_call_logs", "created_at", cutoff,
			newOpts(c, 2, 2*time.Second, 5*time.Second))
		require.NoError(t, err)
		require.True(t, res.TimedOut)
		require.Equal(t, 3, res.Batches)
		require.Equal(t, int64(6), res.Deleted)
		require.Equal(t, int64(4), res.Remaining, "leftovers must be reported, not silently ignored")
	})
}

// TestLogCleanupJobEmptyRunSaysNoRows pins the "no rows to clean" wording the
// log-cleanup spec asks for: an idle run must be distinguishable in the log
// from a run that deleted nothing because it silently did nothing.
func TestLogCleanupJobEmptyRunSaysNoRows(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)

	result, err := LogCleanupJob(context.Background())
	require.NoError(t, err)
	require.Contains(t, result.Summary, "no rows to clean")
	require.Equal(t, int64(0), result.Data["last_ai_call_logs_deleted"])
	require.NotContains(t, result.Data, "last_otel_spans_deleted")
}
