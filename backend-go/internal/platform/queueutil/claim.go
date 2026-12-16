package queueutil

import (
	"time"

	"gorm.io/gorm"
)

// ClaimOptions configures ClaimJobs for one queue model.
type ClaimOptions[T any] struct {
	PendingStatus string
	LeasedStatus  string
	FailedStatus  string
	Order         []string
	ID            func(*T) uint
	OnClaimed     func(job *T, now, leaseExpiry time.Time)
}

// ClaimJobs reclaims expired leases, fails exhausted pending rows, then leases
// up to limit due pending rows with per-row optimistic CAS updates.
func ClaimJobs[T any](db *gorm.DB, model any, limit int, lease time.Duration, opts ClaimOptions[T]) ([]T, error) {
	if limit <= 0 {
		return []T{}, nil
	}

	now := time.Now()
	var jobs []T
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := ReclaimExpiredLeases(tx, model, opts.LeasedStatus, opts.PendingStatus, now); err != nil {
			return err
		}
		if err := FailExhaustedPending(tx, model, opts.PendingStatus, opts.FailedStatus, now); err != nil {
			return err
		}

		query := tx.Model(model).Where("status = ? AND available_at <= ?", opts.PendingStatus, now)
		for _, order := range opts.Order {
			query = query.Order(order)
		}
		if err := query.Limit(limit).Find(&jobs).Error; err != nil {
			return err
		}

		leaseExpiry := now.Add(lease)
		claimed := jobs[:0]
		for i := range jobs {
			jobID := opts.ID(&jobs[i])
			res := tx.Model(model).
				Where("id = ? AND status = ?", jobID, opts.PendingStatus).
				Updates(map[string]any{
					"status":           opts.LeasedStatus,
					"attempt_count":    gorm.Expr("attempt_count + 1"),
					"leased_at":        now,
					"lease_expires_at": leaseExpiry,
				})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 {
				continue
			}
			opts.OnClaimed(&jobs[i], now, leaseExpiry)
			claimed = append(claimed, jobs[i])
		}
		jobs = claimed
		return nil
	})
	return jobs, err
}

// MarkJobCompleted marks a job completed and releases its lease.
func MarkJobCompleted(db *gorm.DB, model any, jobID uint, completedStatus string) error {
	return db.Model(model).
		Where("id = ?", jobID).
		Updates(map[string]any{
			"status":           completedStatus,
			"leased_at":        nil,
			"lease_expires_at": nil,
			"last_error":       "",
		}).Error
}

// MarkJobFailed records the failure and requeues the job with backoff, or
// marks it failed once attempts reached the maximum.
func MarkJobFailed(db *gorm.DB, model any, jobID uint, attemptCount, maxAttempts int, errMsg string, backoff time.Duration, pendingStatus, failedStatus string) error {
	status := pendingStatus
	availableAt := time.Now().Add(backoff)
	updates := map[string]any{
		"status":           status,
		"leased_at":        nil,
		"lease_expires_at": nil,
		"last_error":       errMsg,
		"available_at":     availableAt,
	}
	if attemptCount >= maxAttempts {
		updates["status"] = failedStatus
		updates["available_at"] = time.Now()
	}
	return db.Model(model).Where("id = ?", jobID).Updates(updates).Error
}
