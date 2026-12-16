package reader

import (
	"context"

	"gorm.io/gorm"
	"syntopica-backend/internal/reader/repository"
)

// StaleResetStats carries the per-table reset counters of ResetStaleState and
// the translation step error (the only step whose error the startup caller
// logs).
type StaleResetStats struct {
	Feeds           int64
	Articles        int64
	FirecrawlJobs   int64
	DetectionJobs   int64
	TranslationJobs int64
	TranslationErr  error
}

func staleResetDB() *gorm.DB {
	if repository.Repo == nil {
		return nil
	}
	return repository.Repo.DB()
}

// ResetStaleFeeds clears feeds stuck in 'refreshing' at startup.
func ResetStaleFeeds(ctx context.Context) (int64, error) {
	db := staleResetDB()
	if db == nil {
		return 0, nil
	}
	return repository.ResetStaleFeeds(ctx, db)
}

// ResetStaleArticlesFirecrawl clears articles stuck in 'processing' firecrawl
// state at startup.
func ResetStaleArticlesFirecrawl(ctx context.Context) (int64, error) {
	db := staleResetDB()
	if db == nil {
		return 0, nil
	}
	return repository.ResetStaleArticlesFirecrawl(ctx, db)
}

// ResetStaleFirecrawlJobs clears firecrawl jobs stuck in 'leased' at startup.
func ResetStaleFirecrawlJobs(ctx context.Context) (int64, error) {
	db := staleResetDB()
	if db == nil {
		return 0, nil
	}
	return repository.ResetStaleFirecrawlJobs(ctx, db)
}

// ResetStaleDetectionJobs clears detection jobs stuck in 'leased' at startup.
func ResetStaleDetectionJobs(ctx context.Context) (int64, error) {
	db := staleResetDB()
	if db == nil {
		return 0, nil
	}
	return repository.ResetStaleDetectionJobs(ctx, db)
}

// ResetStaleTranslationJobs clears translation jobs stuck in 'leased' at
// startup.
func ResetStaleTranslationJobs(ctx context.Context) (int64, error) {
	db := staleResetDB()
	if db == nil {
		return 0, nil
	}
	return repository.ResetStaleTranslationJobs(ctx, db)
}

// ResetStaleState clears all reader-owned stale states (feeds, articles,
// firecrawl jobs, detection jobs, translation jobs) against the domain's
// initialized repository DB. Returns zero stats when the repository is not
// initialized.
func ResetStaleState(ctx context.Context) StaleResetStats {
	var stats StaleResetStats
	stats.Feeds, _ = ResetStaleFeeds(ctx)
	stats.Articles, _ = ResetStaleArticlesFirecrawl(ctx)
	stats.FirecrawlJobs, _ = ResetStaleFirecrawlJobs(ctx)
	stats.DetectionJobs, _ = ResetStaleDetectionJobs(ctx)
	stats.TranslationJobs, stats.TranslationErr = ResetStaleTranslationJobs(ctx)
	return stats
}
