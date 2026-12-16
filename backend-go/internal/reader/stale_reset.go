package reader

import (
	"context"
	"fmt"

	"gorm.io/gorm"
	"syntopica-backend/internal/reader/repository"
)

// staleResetDB 取域内已初始化的 DB；未初始化时返回错误而不是静默 0。
// 5 张表的残留行不会被重置本身就是个信号，吞掉它等于让启动期零日志零报错。
func staleResetDB() (*gorm.DB, error) {
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return nil, fmt.Errorf("stale reset: database unavailable")
	}
	return repository.Repo.DB(), nil
}

// ResetStaleFeeds clears feeds stuck in 'refreshing' at startup.
func ResetStaleFeeds(ctx context.Context) (int64, error) {
	db, err := staleResetDB()
	if err != nil {
		return 0, err
	}
	return repository.ResetStaleFeeds(ctx, db)
}

// ResetStaleArticlesFirecrawl clears articles stuck in 'processing' firecrawl
// state at startup.
func ResetStaleArticlesFirecrawl(ctx context.Context) (int64, error) {
	db, err := staleResetDB()
	if err != nil {
		return 0, err
	}
	return repository.ResetStaleArticlesFirecrawl(ctx, db)
}

// ResetStaleFirecrawlJobs clears firecrawl jobs stuck in 'leased' at startup.
func ResetStaleFirecrawlJobs(ctx context.Context) (int64, error) {
	db, err := staleResetDB()
	if err != nil {
		return 0, err
	}
	return repository.ResetStaleFirecrawlJobs(ctx, db)
}

// ResetStaleDetectionJobs clears detection jobs stuck in 'leased' at startup.
func ResetStaleDetectionJobs(ctx context.Context) (int64, error) {
	db, err := staleResetDB()
	if err != nil {
		return 0, err
	}
	return repository.ResetStaleDetectionJobs(ctx, db)
}

// ResetStaleTranslationJobs clears translation jobs stuck in 'leased' at
// startup.
func ResetStaleTranslationJobs(ctx context.Context) (int64, error) {
	db, err := staleResetDB()
	if err != nil {
		return 0, err
	}
	return repository.ResetStaleTranslationJobs(ctx, db)
}
