package repository

import (
	"context"

	"gorm.io/gorm"
	"syntopica-backend/internal/models"
)

// ResetStaleFeeds clears feeds left in 'refreshing' by a previous process that
// terminated unexpectedly.
func ResetStaleFeeds(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.Feed{}).
		Where("refresh_status = ?", "refreshing").
		Updates(map[string]interface{}{
			"refresh_status": "idle",
			"refresh_error":  "reset on startup: previous process terminated unexpectedly",
		})
	return result.RowsAffected, result.Error
}

// ResetStaleArticlesFirecrawl clears articles left in 'processing' firecrawl
// state by a previous process that terminated unexpectedly.
func ResetStaleArticlesFirecrawl(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.Article{}).
		Where("firecrawl_status = ?", "processing").
		Updates(map[string]interface{}{
			"firecrawl_status": "pending",
			"firecrawl_error":  "reset on startup: previous process terminated unexpectedly",
		})
	return result.RowsAffected, result.Error
}

// ResetStaleFirecrawlJobs clears firecrawl jobs left leased by a previous
// process that terminated unexpectedly.
func ResetStaleFirecrawlJobs(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.FirecrawlJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	return result.RowsAffected, result.Error
}

// ResetStaleDetectionJobs clears detection jobs left leased by a previous
// process that terminated unexpectedly.
func ResetStaleDetectionJobs(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.DetectionJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	return result.RowsAffected, result.Error
}

// ResetStaleTranslationJobs clears translation jobs left leased by a previous
// process that terminated unexpectedly.
func ResetStaleTranslationJobs(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.TranslationJob{}).
		Where("status = ?", models.TranslationJobStatusLeased).
		Updates(map[string]any{
			"status":           models.TranslationJobStatusPending,
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	return result.RowsAffected, result.Error
}
