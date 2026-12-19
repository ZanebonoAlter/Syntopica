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
	return queueutil.ClaimJobs(q.db, &models.FirecrawlJob{}, limit, lease, queueutil.ClaimOptions[models.FirecrawlJob]{
		PendingStatus: string(models.JobStatusPending),
		LeasedStatus:  string(models.JobStatusLeased),
		FailedStatus:  string(models.JobStatusFailed),
		Order:         []string{"priority DESC", "available_at ASC", "id ASC"},
		ID:            func(job *models.FirecrawlJob) uint { return job.ID },
		OnClaimed: func(job *models.FirecrawlJob, now, leaseExpiry time.Time) {
			job.Status = string(models.JobStatusLeased)
			job.AttemptCount++
			job.LeasedAt = &now
			job.LeaseExpiresAt = &leaseExpiry
		},
	})
}

func (q *FirecrawlJobQueue) MarkCompleted(jobID uint) error {
	return queueutil.MarkJobCompleted(q.db, &models.FirecrawlJob{}, jobID, string(models.JobStatusCompleted))
}

func (q *FirecrawlJobQueue) MarkFailed(job models.FirecrawlJob, errMsg string, backoff time.Duration) error {
	return queueutil.MarkJobFailed(q.db, &models.FirecrawlJob{}, job.ID, job.AttemptCount, job.MaxAttempts, errMsg, backoff, string(models.JobStatusPending), string(models.JobStatusFailed))
}

func (q *FirecrawlJobQueue) Stats() (map[string]int64, error) {
	return queueutil.CountJobStatuses(q.db, &models.FirecrawlJob{}, "firecrawl jobs", map[string]string{
		"pending": string(models.JobStatusPending),
		"leased":  string(models.JobStatusLeased),
		"failed":  string(models.JobStatusFailed),
	})
}
