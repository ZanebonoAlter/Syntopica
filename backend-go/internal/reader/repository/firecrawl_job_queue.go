package repository

import (
	"time"

	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/queueutil"
)

const defaultFirecrawlJobMaxAttempts = 5

type FirecrawlJobQueue struct {
	db *gorm.DB
}

func NewFirecrawlJobQueue(db *gorm.DB) *FirecrawlJobQueue {
	return &FirecrawlJobQueue{db: db}
}

func (q *FirecrawlJobQueue) Enqueue(article models.Article) error {
	now := time.Now()

	return q.db.Transaction(func(tx *gorm.DB) error {
		var existing []models.FirecrawlJob
		err := tx.Where("article_id = ? AND status IN ?", article.ID, []string{string(models.JobStatusPending), string(models.JobStatusLeased)}).
			Order("id DESC").
			Limit(1).
			Find(&existing).Error
		if err != nil {
			return err
		}
		if len(existing) > 0 {
			return nil
		}

		job := models.FirecrawlJob{
			ArticleID:    article.ID,
			Status:       string(models.JobStatusPending),
			Priority:     0,
			AttemptCount: 0,
			MaxAttempts:  defaultFirecrawlJobMaxAttempts,
			AvailableAt:  now,
			URLSnapshot:  article.Link,
		}
		return tx.Create(&job).Error
	})
}

func (q *FirecrawlJobQueue) Claim(limit int, lease time.Duration) ([]models.FirecrawlJob, error) {
	if limit <= 0 {
		return []models.FirecrawlJob{}, nil
	}

	now := time.Now()
	var jobs []models.FirecrawlJob
	err := q.db.Transaction(func(tx *gorm.DB) error {
		if err := queueutil.ReclaimExpiredLeases(tx, &models.FirecrawlJob{}, string(models.JobStatusLeased), string(models.JobStatusPending), now); err != nil {
			return err
		}

		if err := queueutil.FailExhaustedPending(tx, &models.FirecrawlJob{}, string(models.JobStatusPending), string(models.JobStatusFailed), now); err != nil {
			return err
		}

		if err := tx.Where("status = ? AND available_at <= ?", string(models.JobStatusPending), now).
			Order("priority DESC").
			Order("available_at ASC").
			Order("id ASC").
			Limit(limit).
			Find(&jobs).Error; err != nil {
			return err
		}

		leaseExpiry := now.Add(lease)
		claimed := jobs[:0]
		for i := range jobs {
			job := &jobs[i]
			res := tx.Model(&models.FirecrawlJob{}).
				Where("id = ? AND status = ?", job.ID, string(models.JobStatusPending)).
				Updates(map[string]any{
					"status":           string(models.JobStatusLeased),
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
			job.Status = string(models.JobStatusLeased)
			job.AttemptCount++
			job.LeasedAt = &now
			job.LeaseExpiresAt = &leaseExpiry
			claimed = append(claimed, *job)
		}
		jobs = claimed
		return nil
	})

	return jobs, err
}

func (q *FirecrawlJobQueue) MarkCompleted(jobID uint) error {
	return q.db.Model(&models.FirecrawlJob{}).
		Where("id = ?", jobID).
		Updates(map[string]any{
			"status":           string(models.JobStatusCompleted),
			"leased_at":        nil,
			"lease_expires_at": nil,
			"last_error":       "",
		}).Error
}

func (q *FirecrawlJobQueue) MarkFailed(job models.FirecrawlJob, errMsg string, backoff time.Duration) error {
	status := string(models.JobStatusPending)
	availableAt := time.Now().Add(backoff)
	updates := map[string]any{
		"status":           status,
		"leased_at":        nil,
		"lease_expires_at": nil,
		"last_error":       errMsg,
		"available_at":     availableAt,
	}
	if job.AttemptCount >= job.MaxAttempts {
		updates["status"] = string(models.JobStatusFailed)
		updates["available_at"] = time.Now()
	}
	return q.db.Model(&models.FirecrawlJob{}).Where("id = ?", job.ID).Updates(updates).Error
}

func (q *FirecrawlJobQueue) Stats() (map[string]int64, error) {
	return queueutil.CountJobStatuses(q.db, &models.FirecrawlJob{}, "firecrawl jobs", map[string]string{
		"pending": string(models.JobStatusPending),
		"leased":  string(models.JobStatusLeased),
		"failed":  string(models.JobStatusFailed),
	})
}
