package repository

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

func seedTranslationArticle(t *testing.T, db *gorm.DB, name string) (models.Feed, models.Article) {
	t.Helper()
	feed := models.Feed{Title: name, URL: fmt.Sprintf("https://example.com/%s", name)}
	require.NoError(t, db.Create(&feed).Error)
	article := models.Article{
		FeedID: feed.ID,
		Title:  name,
		Link:   fmt.Sprintf("https://example.com/%s/article", name),
	}
	require.NoError(t, db.Create(&article).Error)
	return feed, article
}

func TestEnqueueTranslationReusesActiveJob(t *testing.T) {
	db := testutil.SetupTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-reuse")

	first, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)
	require.NotZero(t, first.ID)

	second, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonContentChanged, true)
	require.NoError(t, err)
	require.Equal(t, first.ID, second.ID, "an active job must be reused")
	require.True(t, second.Force, "force must be upgraded")
	require.Equal(t, models.TranslationReasonContentChanged, second.Reason)

	third, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)
	require.Equal(t, first.ID, third.ID)
	require.True(t, third.Force, "force must never be downgraded")
	require.Equal(t, models.TranslationReasonArticleCreated, third.Reason)

	var count int64
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("article_id = ?", article.ID).Count(&count).Error)
	require.Equal(t, int64(1), count)

	duplicate := models.TranslationJob{
		ArticleID:   article.ID,
		FeedID:      feed.ID,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}
	require.Error(t, db.Create(&duplicate).Error, "the partial unique index must reject a second active job")

	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", first.ID).
		Update("status", models.TranslationJobStatusCompleted).Error)
	fourth, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonManualAPITrigger, true)
	require.NoError(t, err)
	require.NotEqual(t, first.ID, fourth.ID, "a completed job must not block re-enqueueing")
}

func TestDeletePendingAutoTranslationJobsByFeed(t *testing.T) {
	db := testutil.SetupTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-delete")
	_, manualArticle := seedTranslationArticle(t, db, "translation-delete-manual")
	_, leasedArticle := seedTranslationArticle(t, db, "translation-delete-leased")
	otherFeed, otherArticle := seedTranslationArticle(t, db, "translation-delete-other")
	now := time.Now()

	jobs := []models.TranslationJob{
		{ArticleID: article.ID, FeedID: feed.ID, Status: models.TranslationJobStatusPending, Reason: models.TranslationReasonArticleCreated, AvailableAt: now},
		{ArticleID: manualArticle.ID, FeedID: feed.ID, Status: models.TranslationJobStatusPending, Reason: models.TranslationReasonManualAPITrigger, AvailableAt: now},
		{ArticleID: leasedArticle.ID, FeedID: feed.ID, Status: models.TranslationJobStatusLeased, Reason: models.TranslationReasonArticleCreated, AvailableAt: now},
		{ArticleID: otherArticle.ID, FeedID: otherFeed.ID, Status: models.TranslationJobStatusPending, Reason: models.TranslationReasonArticleCreated, AvailableAt: now},
	}
	for i := range jobs {
		require.NoError(t, db.Create(&jobs[i]).Error)
	}

	deleted, err := DeletePendingAutoTranslationJobsByFeed(db, feed.ID)
	require.NoError(t, err)
	require.Equal(t, int64(1), deleted)

	var remaining []models.TranslationJob
	require.NoError(t, db.Order("id").Find(&remaining).Error)
	require.Len(t, remaining, 3)
	for _, job := range remaining {
		require.False(t, job.ID == jobs[0].ID, "pending automatic job must be deleted")
	}
}

func TestDeletePendingAutoTranslationJobsByFeedMissingTable(t *testing.T) {
	db := testutil.SetupTestDB(t)
	rollback := errors.New("rollback missing-table probe")
	var deleted int64
	var callErr error

	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Migrator().DropTable(&models.TranslationJob{}); err != nil {
			return err
		}
		deleted, callErr = DeletePendingAutoTranslationJobsByFeed(tx, 1)
		return rollback
	})
	require.ErrorIs(t, err, rollback)
	require.NoError(t, callErr)
	require.Zero(t, deleted)
}

func TestDeleteArticlesByFeedRemovesTranslationJobs(t *testing.T) {
	db := testutil.SetupTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-article-delete")
	_, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)

	require.NoError(t, NewReaderRepository(db).DeleteArticlesByFeed(feed.ID))

	var count int64
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("article_id = ?", article.ID).Count(&count).Error)
	require.Zero(t, count, "article dependent cleanup must remove translation jobs")
}
