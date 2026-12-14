package scheduler

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/platform/config"
	"syntopica-backend/internal/platform/scheduler"
	"syntopica-backend/internal/platform/tracing"
)

// Log-retention batching knobs (guard-sd-card-io-pressure 2.3).
//
// Why batching at all: a single DELETE over 647MB / 667k rows of `otel_spans`
// is itself one giant write transaction; the 2026-12-10 freeze was driven by
// dirty-page volume turning into checkpoint fsync pressure, not by raw write
// throughput. 5000 rows/batch with a 2s pause keeps each commit small enough
// that checkpoint work interleaves instead of pile-driving the card.
const (
	logCleanupBatchSize     = 5000
	logCleanupBatchInterval = 2 * time.Second
	logCleanupMaxDuration   = 10 * time.Minute

	// batchQueryTimeout bounds the non-DELETE statements (id selection runs
	// outside the batch transaction, and the leftover count runs after it), so
	// a stalled index scan cannot outlive the job's own ceiling.
	batchQueryTimeout = 30 * time.Second
)

// errStatementTimeout is PostgreSQL SQLSTATE 57014 (query_canceled), which is
// what `SET LOCAL statement_timeout` raises when a batch outlives its budget.
// It is a normal stop signal here, not a job failure.
const sqlStateQueryCanceled = "57014"

// traceRetentionDays resolves the effective `otel_spans` retention: config value
// when present, otherwise the tracing default, always clamped into the supported
// range. Read here rather than threaded through the registry signature: jobs are
// plain `func(ctx)` values, and adding a parameter would touch every caller for
// one read-only setting.
func traceRetentionDays() int {
	days := 0
	if config.AppConfig != nil {
		days = config.AppConfig.Tracing.RetentionDays
	}
	days, _ = tracing.NormalizeRetentionDays(days)
	return days
}

// batchDeleteResult reports what a batched delete actually accomplished. A
// timed-out run is not an error: the leftovers wait for the next tick.
type batchDeleteResult struct {
	Deleted   int64
	Remaining int64 // -1 when the remaining count could not be taken
	TimedOut  bool
	Batches   int
}

// batchDeleteOptions is exported-by-struct rather than by-function-with-many
// params so tests can inject a no-op sleep and a fake clock.
type batchDeleteOptions struct {
	BatchSize   int
	Interval    time.Duration
	MaxDuration time.Duration
	sleep       func(time.Duration)
	now         func() time.Time
}

func defaultBatchDeleteOptions() batchDeleteOptions {
	return batchDeleteOptions{
		BatchSize:   logCleanupBatchSize,
		Interval:    logCleanupBatchInterval,
		MaxDuration: logCleanupMaxDuration,
		sleep:       time.Sleep,
		now:         time.Now,
	}
}

// batchedDeleteExpired deletes rows older than cutoff from one table in bounded
// batches, each in its own transaction.
//
// Contract (spec `log-cleanup`): <=BatchSize rows per batch, independent commit
// per batch, ~Interval pause between batches, hard ceiling on total duration,
// and leftover count reported when the ceiling is hit. `table` and
// `cutoffColumn` are compile-time constants from this file, never user input.
func batchedDeleteExpired(ctx context.Context, db *gorm.DB, table, cutoffColumn string, cutoff any, opts batchDeleteOptions) (batchDeleteResult, error) {
	res := batchDeleteResult{Remaining: -1}
	deadline := opts.now().Add(opts.MaxDuration)

	for {
		// Check the ceiling before doing work, and again before sleeping: the
		// per-batch statement_timeout (below) is what actually bounds an
		// in-flight batch, so the loop only has to avoid *starting* more work.
		if !opts.now().Before(deadline) {
			res.TimedOut = true
			break
		}

		// Fetch one extra id: that extra row is the "there is another batch"
		// probe, so an exactly-full batch does not pay an extra interval.
		// 这条 SELECT 在批量事务外，不受 statement_timeout 约束，得自己带超时。
		var ids []int64
		selectCtx, cancelSelect := context.WithTimeout(ctx, queryBudget(opts, deadline))
		selectErr := db.WithContext(selectCtx).Table(table).
			Where(cutoffColumn+" < ?", cutoff).
			Order("id").Limit(opts.BatchSize+1).
			Pluck("id", &ids).Error
		cancelSelect()
		if selectErr != nil {
			return res, fmt.Errorf("failed to select expired %s rows: %w", table, selectErr)
		}
		if len(ids) == 0 {
			res.Remaining = 0
			return res, nil
		}

		lastBatch := len(ids) <= opts.BatchSize
		if !lastBatch {
			ids = ids[:opts.BatchSize]
		}

		// Bound this batch by whatever budget is left. SET LOCAL applies for the
		// rest of the transaction, so an over-long DELETE is cancelled by the
		// server instead of silently blowing past MaxDuration.
		budget := deadline.Sub(opts.now())
		if budget < time.Second {
			budget = time.Second
		}

		// 每批的 DELETE 自己开了事务，外层的 deadline 管不到它；
		// 所以把剩余预算变成 statement_timeout 交给 PG 执行，超时即 57014。
		err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec(fmt.Sprintf("SET LOCAL statement_timeout = %d", budget.Milliseconds())).Error; err != nil {
				return err
			}
			deleted := tx.Exec(fmt.Sprintf("DELETE FROM %s WHERE id IN ?", table), ids)
			if deleted.Error != nil {
				return deleted.Error
			}
			res.Deleted += deleted.RowsAffected
			res.Batches++
			return nil
		})
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == sqlStateQueryCanceled {
				res.TimedOut = true
				break
			}
			return res, fmt.Errorf("failed to delete expired %s rows: %w", table, err)
		}

		if lastBatch {
			res.Remaining = 0
			return res, nil
		}

		// Sleep, but never past the deadline.
		pause := opts.Interval
		if left := deadline.Sub(opts.now()); left < pause {
			pause = left
		}
		if pause > 0 {
			opts.sleep(pause)
		}
	}

	// Timed out: report what is left so the caller can log it instead of
	// pretending the table is clean. Count failure stays -1 (unknown), which is
	// honest and does not fail the job.
	var remaining int64
	countCtx, cancelCount := context.WithTimeout(ctx, queryBudget(opts, deadline))
	countErr := db.WithContext(countCtx).Table(table).Where(cutoffColumn+" < ?", cutoff).Count(&remaining).Error
	cancelCount()
	if countErr == nil {
		res.Remaining = remaining
	}
	return res, nil
}

// queryBudget gives an out-of-transaction statement what is left of the job's
// budget, floored at one second so a nearly-exhausted run still gets a usable
// query instead of an instant cancellation.
func queryBudget(opts batchDeleteOptions, deadline time.Time) time.Duration {
	left := deadline.Sub(opts.now())
	if left > batchQueryTimeout {
		return batchQueryTimeout
	}
	if left < time.Second {
		return time.Second
	}
	return left
}

// LogCleanupJob deletes expired ai_call_logs, otel_spans, ai_embedding_cache
// and queue-job rows (add-notification-center: queue retention daily reset).
//
// Queue retention (白盒 C, spec log-cleanup delta):
//   - completed rows: kept 1 day (daily reset — total counts then reflect
//     active work + today's completions)
//   - failed rows: kept 30 days (TagQueuePanel retry entry stays usable)
func LogCleanupJob(ctx context.Context) (*scheduler.JobResult, error) {
	db := repository.Repo.DB()

	// ai_call_logs keeps its historical 7-day window; only otel_spans became
	// configurable (guard-sd-card-io-pressure 2.4). Both deletions are batched
	// because either table can be large enough that a single DELETE would itself
	// be the kind of giant write transaction that triggered the 2026-12-10 freeze.
	aiCallLogsCutoff := time.Now().AddDate(0, 0, -7)
	aiCallLogsResult, err := batchedDeleteExpired(ctx, db, "ai_call_logs", "created_at", aiCallLogsCutoff, defaultBatchDeleteOptions())
	if err != nil {
		return nil, fmt.Errorf("failed to clean ai_call_logs: %w", err)
	}
	aiCallLogsDeleted := aiCallLogsResult.Deleted

	// Retention is read from config (default 3 days, hard cap 30): keeping the
	// old hardcoded 7 days was the difference between ~650MB and ~280MB of heap
	// on a card whose fsync latency drives whole-machine stalls.
	otelRetentionDays := traceRetentionDays()
	otelCutoff := time.Now().AddDate(0, 0, -otelRetentionDays)
	otelSpansResult, err := batchedDeleteExpired(ctx, db, "otel_spans", "start_time_unix_nano", otelCutoff.UnixNano(), defaultBatchDeleteOptions())
	if err != nil {
		return nil, fmt.Errorf("failed to clean otel_spans: %w", err)
	}
	otelSpansDeleted := otelSpansResult.Deleted

	// Embedding cache rows older than 14 days are stale: same-name model
	// upgrades repopulate fresh vectors anyway, and old ones would shadow-hit.
	// 14d (not 90d): hits overwhelmingly land within a day of write (nightly
	// processing windows), so longer retention was pure disk waste at
	// ~30KB/row for jsonb vectors.
	embeddingCacheCutoff := time.Now().AddDate(0, 0, -14)
	result := db.Exec("DELETE FROM ai_embedding_cache WHERE created_at < ?", embeddingCacheCutoff)
	if result.Error != nil {
		return nil, fmt.Errorf("failed to clean ai_embedding_cache: %w", result.Error)
	}
	embeddingCacheDeleted := result.RowsAffected

	// Queue-job retention (log-cleanup delta, 2026-09): completed rows are
	// history-only processing artifacts — the business results live elsewhere
	// (article_tags / firecrawl_status), so a 1-day window gives the literal
	// "daily reset". The old 30-day window was pointless at ~2400 rows/day
	// (measured 72k accumulation). failed rows keep 30 days for panel retry.
	completedCutoff := time.Now().Add(-24 * time.Hour)
	failedCutoff := time.Now().AddDate(0, 0, -30)

	embeddingCompletedDeleted, embeddingFailedDeleted, err := cleanQueueJobsStatus("embedding_queues", completedCutoff, failedCutoff)
	if err != nil {
		return nil, err
	}
	tagJobsCompletedDeleted, tagJobsFailedDeleted, err := cleanQueueJobsStatus("tag_jobs", completedCutoff, failedCutoff)
	if err != nil {
		return nil, err
	}
	translationJobsCompletedDeleted, translationJobsFailedDeleted, err := cleanQueueJobsStatus("translation_jobs", completedCutoff, failedCutoff)
	if err != nil {
		return nil, err
	}
	firecrawlCompletedDeleted, firecrawlFailedDeleted, err := cleanQueueJobsStatus("firecrawl_jobs", completedCutoff, failedCutoff)
	if err != nil {
		return nil, err
	}

	totalDeleted := aiCallLogsDeleted + otelSpansDeleted + embeddingCacheDeleted +
		embeddingCompletedDeleted + embeddingFailedDeleted +
		tagJobsCompletedDeleted + tagJobsFailedDeleted +
		translationJobsCompletedDeleted + translationJobsFailedDeleted +
		firecrawlCompletedDeleted + firecrawlFailedDeleted

	// spec「No rows to clean」要求空跑时可从日志看出结论；只在真的一行没删时加这句，
	// 免得把「有清理但少了」也写成 no rows。
	prefix := ""
	if totalDeleted == 0 {
		prefix = "no rows to clean; "
	}

	return &scheduler.JobResult{
		Data: map[string]interface{}{
			"last_ai_call_logs_deleted": aiCallLogsDeleted,
			"last_otel_spans_deleted":   otelSpansDeleted,
			// 分批删除的可观测面：保留期真的被读了、有没有因总时长到顶而留下尾巴。
			// 没有这三项就无法区分「表本来就干净」与「作业提早收工」。
			"last_otel_spans_retention_days": otelRetentionDays,
			"last_otel_spans_batches":        otelSpansResult.Batches,
			"last_otel_spans_remaining":      otelSpansResult.Remaining,
			"last_otel_spans_timed_out":      otelSpansResult.TimedOut,
			"last_ai_call_logs_batches":      aiCallLogsResult.Batches,
			"last_ai_call_logs_remaining":    aiCallLogsResult.Remaining,
			"last_ai_call_logs_timed_out":    aiCallLogsResult.TimedOut,
			"last_embedding_cache_deleted":   embeddingCacheDeleted,
			"last_embedding_queue_deleted":   embeddingCompletedDeleted,
			"last_tag_jobs_deleted":          tagJobsCompletedDeleted + tagJobsFailedDeleted,
			"last_translation_jobs_deleted":  translationJobsCompletedDeleted + translationJobsFailedDeleted,
			"last_firecrawl_jobs_deleted":    firecrawlCompletedDeleted + firecrawlFailedDeleted,
			"last_queue_completed_deleted":   embeddingCompletedDeleted + tagJobsCompletedDeleted + translationJobsCompletedDeleted + firecrawlCompletedDeleted,
			"last_queue_failed_deleted":      embeddingFailedDeleted + tagJobsFailedDeleted + translationJobsFailedDeleted + firecrawlFailedDeleted,
		},
		Summary: prefix + fmt.Sprintf("ai_call_logs=%d (batches=%d, remaining=%d, timedOut=%t), otel_spans=%d/%dd (batches=%d, remaining=%d, timedOut=%t), ai_embedding_cache=%d, embedding_queues=%d, tag_jobs=%d, translation_jobs=%d, firecrawl_jobs=%d",
			aiCallLogsDeleted, aiCallLogsResult.Batches, aiCallLogsResult.Remaining, aiCallLogsResult.TimedOut,
			otelSpansDeleted, otelRetentionDays, otelSpansResult.Batches, otelSpansResult.Remaining, otelSpansResult.TimedOut,
			embeddingCacheDeleted,
			embeddingCompletedDeleted+embeddingFailedDeleted, tagJobsCompletedDeleted+tagJobsFailedDeleted,
			translationJobsCompletedDeleted+translationJobsFailedDeleted, firecrawlCompletedDeleted+firecrawlFailedDeleted),
	}, nil
}

// cleanQueueJobsStatus deletes expired completed and failed rows from a job
// table with a `status` string column and created_at index. Idempotent: a
// second run deletes 0 rows (test-cases 白盒 C).
func cleanQueueJobsStatus(table string, completedCutoff, failedCutoff time.Time) (completed, failed int64, err error) {
	db := repository.Repo.DB()
	result := db.Exec(
		fmt.Sprintf("DELETE FROM %s WHERE status = 'completed' AND created_at < ?", table), completedCutoff)
	if result.Error != nil {
		return 0, 0, fmt.Errorf("failed to clean %s completed: %w", table, result.Error)
	}
	completed = result.RowsAffected

	result = db.Exec(
		fmt.Sprintf("DELETE FROM %s WHERE status = 'failed' AND created_at < ?", table), failedCutoff)
	if result.Error != nil {
		return completed, 0, fmt.Errorf("failed to clean %s failed: %w", table, result.Error)
	}
	return completed, result.RowsAffected, nil
}
