// Package queueutil holds shared helpers for repository job queues.
package queueutil

import (
	"fmt"
	"time"

	"gorm.io/gorm"
)

// BackoffMinute returns the exponential failure backoff for an attempt count:
// attempt <= 1 maps to 1m, otherwise min(2^min(attempt-1,4), 30) minutes.
func BackoffMinute(attempt int) time.Duration {
	if attempt <= 1 {
		return time.Minute
	}
	backoff := time.Duration(1<<min(attempt-1, 4)) * time.Minute
	if backoff > 30*time.Minute {
		return 30 * time.Minute
	}
	return backoff
}

// ReclaimExpiredLeases resets leased rows whose lease has expired back to pending.
func ReclaimExpiredLeases(tx *gorm.DB, model any, leasedStatus, pendingStatus string, now time.Time) error {
	return tx.Model(model).
		Where("status = ? AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?", leasedStatus, now).
		Updates(map[string]any{
			"status":           pendingStatus,
			"leased_at":        nil,
			"lease_expires_at": nil,
		}).Error
}

// FailExhaustedPending marks pending rows that reached max_attempts as failed.
func FailExhaustedPending(tx *gorm.DB, model any, pendingStatus, failedStatus string, now time.Time) error {
	return tx.Model(model).
		Where("status = ? AND attempt_count >= max_attempts", pendingStatus).
		Updates(map[string]any{
			"status":       failedStatus,
			"available_at": now,
		}).Error
}

// CountJobStatuses counts rows per status key, wrapping errors with the label.
func CountJobStatuses(db *gorm.DB, model any, label string, statuses map[string]string) (map[string]int64, error) {
	counts := make(map[string]int64, len(statuses))
	for key, status := range statuses {
		var count int64
		if err := db.Model(model).Where("status = ?", status).Count(&count).Error; err != nil {
			return nil, fmt.Errorf("count %s %s: %w", key, label, err)
		}
		counts[key] = count
	}
	return counts, nil
}
