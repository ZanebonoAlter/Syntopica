package service

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/reader/repository"
)

var errTranslationAlreadyCurrent = errors.New("translation: no new work needed")

// EnqueueAutoTranslationJob is called after the article's source is durable.
// Queue failure is logged by the caller without affecting ingestion or tagging.
// The switch is decided by the locked re-read below, not by the caller's feed
// snapshot: a crawl or refresh that started before the user turned the switch on
// still has to enqueue the article it just made ready.
func EnqueueAutoTranslationJob(db *gorm.DB, feed *models.Feed, article *models.Article, reason string) error {
	if feed == nil || article == nil || article.ID == 0 {
		return nil
	}
	if db == nil {
		return gorm.ErrInvalidDB
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		// A crawl/refresh may have started before the switch was turned off.
		// Serialize with the switch + cancellation transaction, not its snapshot.
		var current models.Feed
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("auto_translate").First(&current, feed.ID).Error; err != nil {
			return err
		}
		if !current.AutoTranslate {
			return nil
		}
		row, err := repository.LoadTranslationArticle(tx, article.ID, false)
		if err != nil {
			return err
		}
		if !needsAutoTranslation(row, reason) {
			return nil
		}
		if strings.TrimSpace(articleTranslationSource(row)) == "" {
			return tx.Model(&models.Article{}).
				Where("id = ? AND COALESCE(content, '') = ? AND COALESCE(firecrawl_content, '') = ?", row.ID, row.Content, row.FirecrawlContent).
				Where("NOT EXISTS (SELECT 1 FROM translation_jobs WHERE article_id = ? AND status IN (?, ?))",
					row.ID, models.TranslationJobStatusPending, models.TranslationJobStatusLeased).
				Updates(map[string]any{"translation_status": models.TranslationStatusSkipped, "translation_error": ""}).Error
		}
		_, err = enqueueArticleTranslation(tx, row, reason, false)
		return err
	})
	if errors.Is(err, errTranslationAlreadyCurrent) || errors.Is(err, ErrTranslationNoContent) || errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	return err
}

func needsAutoTranslation(article *models.Article, reason string) bool {
	return !article.Archived && (!article.HasValidTranslation() ||
		reason == models.TranslationReasonContentChanged || reason == models.TranslationReasonManualAPITrigger)
}

func RequestArticleTranslation(ctx context.Context, articleID uint) (*models.TranslationJob, error) {
	if articleID == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return nil, gorm.ErrInvalidDB
	}
	var job *models.TranslationJob
	err := repository.Repo.DB().WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, err := repository.LoadTranslationArticle(tx, articleID, false)
		if err != nil {
			return err
		}
		if strings.TrimSpace(articleTranslationSource(row)) == "" {
			return ErrTranslationNoContent
		}
		job, err = enqueueArticleTranslation(tx, row, models.TranslationReasonManualAPITrigger, true)
		return err
	})
	return job, err
}

func enqueueArticleTranslation(tx *gorm.DB, article *models.Article, reason string, force bool) (*models.TranslationJob, error) {
	job, err := repository.EnqueueTranslation(tx, article.ID, article.FeedID, reason, force)
	if err != nil {
		return nil, err
	}
	// Use the same lock order as completion: job then article. If a worker
	// finished between the first read and Enqueue, undo redundant auto work.
	current, err := repository.LoadTranslationArticle(tx, article.ID, true)
	if err != nil {
		return nil, err
	}
	if !force && !needsAutoTranslation(current, reason) {
		return nil, errTranslationAlreadyCurrent
	}
	if strings.TrimSpace(articleTranslationSource(current)) == "" {
		return nil, ErrTranslationNoContent
	}
	if current.TranslationStatus == models.TranslationStatusPending {
		return job, nil
	}
	return job, tx.Model(&models.Article{}).Where("id = ?", current.ID).
		Updates(map[string]any{"translation_status": models.TranslationStatusPending, "translation_error": ""}).Error
}
