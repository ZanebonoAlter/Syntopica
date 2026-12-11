package repository

import (
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"syntopica-backend/internal/models"
)

const defaultTranslationJobMaxAttempts = 3

var (
	ErrTranslationLeaseLost     = errors.New("translation job: lease lost")
	ErrTranslationSourceChanged = errors.New("translation job: article source changed")
)

// EnqueueTranslation reuses a pending/leased job or inserts one under the
// partial unique index. Hold the active row lock through the enclosing
// transaction so a worker cannot finish it before the caller marks pending.
func EnqueueTranslation(db *gorm.DB, articleID, feedID uint, reason string, force bool) (*models.TranslationJob, error) {
	if db == nil {
		return nil, gorm.ErrInvalidDB
	}
	if articleID == 0 || feedID == 0 {
		return nil, errors.New("translation job: article and feed ids are required")
	}

	var job models.TranslationJob
	err := db.Transaction(func(tx *gorm.DB) error {
		for range 3 {
			var active []models.TranslationJob
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				Where("article_id = ? AND status IN ?", articleID, []string{
					models.TranslationJobStatusPending, models.TranslationJobStatusLeased,
				}).Limit(1).Find(&active).Error; err != nil {
				return err
			}
			if len(active) > 0 {
				job = active[0]
				job.Force = job.Force || force
				job.Reason = reason
				return tx.Model(&job).Updates(map[string]any{"reason": job.Reason, "force": job.Force}).Error
			}

			job = models.TranslationJob{
				ArticleID: articleID, FeedID: feedID, Reason: reason, Force: force,
				Status: models.TranslationJobStatusPending, MaxAttempts: defaultTranslationJobMaxAttempts,
				AvailableAt: time.Now(),
			}
			res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&job)
			if res.Error != nil || res.RowsAffected > 0 {
				return res.Error
			}
			// A competing insert won; if it already finished, the next insert can succeed.
		}
		return errors.New("translation job: active job changed during enqueue")
	})
	if err != nil {
		return nil, err
	}
	return &job, nil
}

// DeletePendingAutoTranslationJobsByFeed cancels work and clears its pending
// badge together. Force protects a manual request even if a later automatic
// enqueue reused the job and updated its reason.
func DeletePendingAutoTranslationJobsByFeed(db *gorm.DB, feedID uint) (int64, error) {
	if db == nil {
		return 0, gorm.ErrInvalidDB
	}
	if !db.Migrator().HasTable(&models.TranslationJob{}) {
		return 0, nil
	}
	var jobs []models.TranslationJob
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Returning{Columns: []clause.Column{{Name: "article_id"}}}).
			Where("feed_id = ? AND status = ? AND COALESCE(force, false) = false AND COALESCE(reason, '') <> ?",
				feedID, models.TranslationJobStatusPending, models.TranslationReasonManualAPITrigger).
			Delete(&jobs).Error; err != nil {
			return err
		}
		for _, job := range jobs {
			if err := tx.Model(&models.Article{}).
				Where("id = ? AND translation_status = ?", job.ArticleID, models.TranslationStatusPending).
				Updates(map[string]any{
					"translation_status": gorm.Expr("CASE WHEN TRIM(COALESCE(translated_content, '')) <> '' THEN ? ELSE ? END",
						models.TranslationStatusComplete, models.TranslationStatusIncomplete),
					"translation_error": "",
				}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return int64(len(jobs)), nil
}

// HasRunnableTagJob checks for immediately runnable or already leased tag work.
func HasRunnableTagJob(db *gorm.DB) (bool, error) {
	var row struct{ ID uint }
	res := db.Model(&models.TagJob{}).Select("id").
		Where("status = ? OR (status = ? AND available_at <= ?)", models.JobStatusLeased, models.JobStatusPending, time.Now()).
		Limit(1).Find(&row)
	return res.RowsAffected > 0, res.Error
}

// ClaimTranslationJobs returns both newly leased jobs and jobs terminated after
// a lost last attempt. Finish those jobs' article state in the same transaction
// so they don't leave a permanent pending badge after a crash.
func ClaimTranslationJobs(db *gorm.DB, limit int, lease time.Duration) (claimed, exhausted []models.TranslationJob, err error) {
	if limit <= 0 {
		return nil, nil, nil
	}
	// PostgreSQL stores timestamps at microsecond precision. Use the same
	// precision for the fencing token compared by subsequent lease writes.
	now := time.Now().Truncate(time.Microsecond)
	until := now.Add(lease)
	err = db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.TranslationJob{}).
			Where("status = ? AND lease_expires_at <= ?", models.TranslationJobStatusLeased, now).
			Updates(translationJobTransition(models.TranslationJobStatusPending)).Error; err != nil {
			return err
		}
		var spent []models.TranslationJob
		if err := tx.Model(&spent).Clauses(clause.Returning{}).
			Where("status = ? AND attempt_count >= max_attempts", models.TranslationJobStatusPending).
			Updates(map[string]any{
				"status": models.TranslationJobStatusFailed, "available_at": now,
				"last_error": gorm.Expr("COALESCE(NULLIF(last_error, ''), ?)", "翻译中断，已达到尝试上限"),
			}).Error; err != nil {
			return err
		}
		for i := range spent {
			if err := tx.Model(&models.Article{}).Where("id = ?", spent[i].ArticleID).
				Updates(translationStatusColumns(models.TranslationStatusFailed, spent[i].LastError)).Error; err != nil {
				return err
			}
		}
		exhausted = spent

		due := "status = ? AND available_at <= ? AND attempt_count < max_attempts"
		var candidates []models.TranslationJob
		if err := tx.Where(due, models.TranslationJobStatusPending, now).
			Order("created_at DESC, id DESC").Limit(limit).Find(&candidates).Error; err != nil {
			return err
		}
		for _, job := range candidates {
			res := tx.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
				Where(due, models.TranslationJobStatusPending, now).
				Updates(map[string]any{
					"status": models.TranslationJobStatusLeased, "attempt_count": gorm.Expr("attempt_count + 1"),
					"leased_at": now, "lease_expires_at": until,
				})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 {
				continue
			}
			job.Status, job.AttemptCount = models.TranslationJobStatusLeased, job.AttemptCount+1
			job.LeasedAt, job.LeaseExpiresAt = &now, &until
			claimed = append(claimed, job)
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return claimed, exhausted, nil
}

// LoadTranslationArticle selects only the columns used by translation. lock
// requires a transaction; callers that also write a job acquire that row first.
func LoadTranslationArticle(db *gorm.DB, articleID uint, lock bool) (*models.Article, error) {
	var article models.Article
	if lock {
		db = db.Clauses(clause.Locking{Strength: "NO KEY UPDATE"})
	}
	if err := db.Select("id", "feed_id", "title", "description", "content", "firecrawl_content", "firecrawl_status",
		"translated_content", "translation_status", "archived").First(&article, articleID).Error; err != nil {
		return nil, err
	}
	return &article, nil
}

// BeginTranslationJob reloads the leased job (manual enqueue may have promoted
// it) and captures the article revision to use for both result and error writes.
func BeginTranslationJob(db *gorm.DB, job *models.TranslationJob) (*models.Article, error) {
	var article *models.Article
	err := db.Transaction(func(tx *gorm.DB) error {
		var leased models.TranslationJob
		if err := ownedTranslationJob(tx, *job).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&leased).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTranslationLeaseLost
			}
			return err
		}
		var err error
		article, err = LoadTranslationArticle(tx, leased.ArticleID, true)
		if err != nil {
			return err
		}
		*job = leased
		if !job.Force && job.Reason != models.TranslationReasonManualAPITrigger {
			var feed models.Feed
			if err := tx.Select("auto_translate").First(&feed, job.FeedID).Error; err != nil {
				return err
			}
			hasTranslation := article.HasValidTranslation()
			if !feed.AutoTranslate || article.Archived || (hasTranslation && job.Reason != models.TranslationReasonContentChanged) {
				// An in-flight job may have requeued just after the switch was
				// turned off. Resolve it without starting a new model call. Do
				// this under the job lock so a concurrent manual trigger either
				// promotes this lease or gets a fresh job, never a no-op job ID.
				status := models.TranslationStatusIncomplete
				if hasTranslation {
					status = models.TranslationStatusComplete
				}
				updates := translationJobTransition(models.TranslationJobStatusCompleted)
				updates["last_error"] = ""
				if err := ownedTranslationJob(tx, *job).Updates(updates).Error; err != nil {
					return err
				}
				job.Status = models.TranslationJobStatusCompleted
				return tx.Model(&models.Article{}).Where("id = ?", article.ID).
					Updates(translationStatusColumns(status, "")).Error
			}
		}
		if article.TranslationStatus == models.TranslationStatusPending {
			return nil
		}
		return tx.Model(&models.Article{}).Where("id = ?", article.ID).
			Update("translation_status", models.TranslationStatusPending).Error
	})
	return article, err
}

// MarkTranslationJobCompleted commits only translation fields, together with
// the job transition. Neither a lost lease nor an obsolete input can publish.
func MarkTranslationJobCompleted(db *gorm.DB, job models.TranslationJob, status, title, content string) error {
	values := translationStatusColumns(status, "")
	if content != "" {
		values["translated_title"] = title
		values["translated_content"] = content
		values["translated_at"] = time.Now()
	}
	updates := translationJobTransition(models.TranslationJobStatusCompleted)
	updates["last_error"] = ""
	return finishTranslationJob(db, job, updates, values)
}

// MarkTranslationJobFailed records the error on both rows, with backoff only
// for a retryable attempt with budget left.
func MarkTranslationJobFailed(db *gorm.DB, job models.TranslationJob, message string, backoff time.Duration, retryable bool) (bool, error) {
	final := !retryable || job.AttemptCount >= job.MaxAttempts
	updates := translationJobTransition(models.TranslationJobStatusPending)
	updates["last_error"] = message
	updates["available_at"] = time.Now().Add(backoff)
	status := models.TranslationStatusPending
	if final {
		updates["status"] = models.TranslationJobStatusFailed
		updates["available_at"] = time.Now()
		status = models.TranslationStatusFailed
	}
	return final, finishTranslationJob(db, job, updates, translationStatusColumns(status, message))
}

func finishTranslationJob(db *gorm.DB, job models.TranslationJob, jobUpdates, articleUpdates map[string]any) error {
	return db.Transaction(func(tx *gorm.DB) error {
		res := ownedTranslationJob(tx, job).Updates(jobUpdates)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrTranslationLeaseLost
		}
		article := tx.Model(&models.Article{}).Where("id = ?", job.ArticleID)
		if src := job.Article; src != nil {
			article = article.Where("title = ? AND COALESCE(description, '') = ? AND COALESCE(content, '') = ? AND COALESCE(firecrawl_content, '') = ?",
				src.Title, src.Description, src.Content, src.FirecrawlContent)
		}
		res = article.Updates(articleUpdates)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrTranslationSourceChanged
		}
		return nil
	})
}

// ReleaseTranslationJob refunds an attempt that couldn't run on the current
// source (or was interrupted by shutdown), without touching a successor lease.
func ReleaseTranslationJob(db *gorm.DB, job models.TranslationJob, delay time.Duration) error {
	updates := translationJobTransition(models.TranslationJobStatusPending)
	updates["available_at"] = time.Now().Add(delay)
	updates["attempt_count"] = gorm.Expr("attempt_count - 1")
	return ownedTranslationJob(db, job).Updates(updates).Error
}

func ownedTranslationJob(db *gorm.DB, job models.TranslationJob) *gorm.DB {
	return db.Model(&models.TranslationJob{}).Where("id = ? AND status = ? AND leased_at = ? AND attempt_count = ?",
		job.ID, models.TranslationJobStatusLeased, job.LeasedAt, job.AttemptCount)
}

func translationJobTransition(status string) map[string]any {
	return map[string]any{"status": status, "leased_at": nil, "lease_expires_at": nil}
}

func translationStatusColumns(status, message string) map[string]any {
	return map[string]any{"translation_status": status, "translation_error": message}
}

// InvalidateArticleTranslation adds the translation reset to the same UPDATE
// as the source change; clearing it in a second statement would leave a window
// where an older translation could still look current.
func InvalidateArticleTranslation(updates map[string]any) {
	updates["translated_title"] = ""
	updates["translated_content"] = ""
	updates["translated_at"] = nil
	updates["translation_status"] = models.TranslationStatusIncomplete
	updates["translation_error"] = ""
}

// SaveCrawledArticle writes the new crawl body and invalidates any translation
// of the previous source. Compare against the locked row, not the snapshot
// taken before the HTTP call. Only the crawl/summary columns in updates and the
// translation reset are touched.
func SaveCrawledArticle(db *gorm.DB, articleID uint, markdown string, updates map[string]any) error {
	return db.Transaction(func(tx *gorm.DB) error {
		article, err := LoadTranslationArticle(tx, articleID, true)
		if err != nil {
			return err
		}
		if translationSource(article.FirecrawlContent, article.Content) != translationSource(markdown, article.Content) {
			InvalidateArticleTranslation(updates)
		}
		updates["firecrawl_content"] = markdown
		return tx.Model(&models.Article{}).Where("id = ?", articleID).Updates(updates).Error
	})
}

func translationSource(crawled, original string) string {
	if strings.TrimSpace(crawled) != "" {
		return crawled
	}
	return original
}
