package repository

import (
	"context"

	"gorm.io/gorm"
	"syntopica-backend/internal/models"
)

// ResetStaleTagJobs clears tag jobs left leased by a previous process that
// terminated unexpectedly.
func ResetStaleTagJobs(ctx context.Context, db *gorm.DB) (int64, error) {
	result := db.WithContext(ctx).Model(&models.TagJob{}).
		Where("status = ?", "leased").
		Updates(map[string]interface{}{
			"status":           "pending",
			"leased_at":        nil,
			"lease_expires_at": nil,
		})
	return result.RowsAffected, result.Error
}
