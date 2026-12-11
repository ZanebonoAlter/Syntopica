package database_test

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
)

func TestTranslationColumnsAutoMigrateHistoricalRows(t *testing.T) {
	db := testutil.SetupTestDB(t)
	rollback := errors.New("rollback historical translation migration probe")

	type result struct {
		feed      models.Feed
		article   models.Article
		articleID uint
	}
	var got result

	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`ALTER TABLE feeds DROP COLUMN IF EXISTS auto_translate`).Error; err != nil {
			return err
		}
		for _, column := range []string{
			"translated_title",
			"translated_content",
			"translation_status",
			"translation_error",
			"translated_at",
		} {
			if err := tx.Exec(fmt.Sprintf(`ALTER TABLE articles DROP COLUMN IF EXISTS %s`, column)).Error; err != nil {
				return err
			}
		}

		if err := tx.Raw(`INSERT INTO feeds (title, url) VALUES (?, ?) RETURNING id`,
			"historical-feed", "https://example.com/historical-feed").Row().Scan(&got.feed.ID); err != nil {
			return err
		}
		if err := tx.Raw(`INSERT INTO articles (feed_id, title, content, link) VALUES (?, ?, ?, ?) RETURNING id`,
			got.feed.ID, "historical-article", "original body", "https://example.com/historical-article").Row().Scan(&got.articleID); err != nil {
			return err
		}

		if err := tx.AutoMigrate(&models.Feed{}, &models.Article{}); err != nil {
			return err
		}
		if err := tx.First(&got.feed, got.feed.ID).Error; err != nil {
			return err
		}
		if err := tx.First(&got.article, got.articleID).Error; err != nil {
			return err
		}
		return rollback
	})
	if err != nil && !errors.Is(err, rollback) {
		t.Fatalf("historical migration probe: %v", err)
	}
	require.ErrorIs(t, err, rollback)

	require.False(t, got.feed.AutoTranslate)
	require.Equal(t, "historical-feed", got.feed.Title)
	require.Equal(t, "https://example.com/historical-feed", got.feed.URL)
	require.Equal(t, "historical-article", got.article.Title)
	require.Equal(t, "original body", got.article.Content)
	require.Equal(t, "https://example.com/historical-article", got.article.Link)
	require.Equal(t, models.TranslationStatusIncomplete, got.article.TranslationStatus)
	require.Empty(t, got.article.TranslatedTitle)
	require.Empty(t, got.article.TranslatedContent)
	require.Empty(t, got.article.TranslationError)
	require.Nil(t, got.article.TranslatedAt)
}

func findTranslationJobUniqueMigration(t *testing.T) func(*gorm.DB) error {
	t.Helper()
	for _, migration := range database.ExportedPostgresMigrations() {
		if migration.Version == "20261209_0001" {
			return migration.Up
		}
	}
	t.Fatal("migration 20261209_0001 (translation_jobs partial unique index) must be registered")
	return nil
}

// seedTranslationProbeArticles creates the article rows that migration
// 20261210_0001's FK requires: after it lands, every translation_jobs.article_id
// must resolve to an articles row.
func seedTranslationProbeArticles(t *testing.T, db *gorm.DB, ids ...uint) {
	t.Helper()
	feed := models.Feed{Title: "translation-probe-feed", URL: "https://example.com/translation-probe-feed"}
	require.NoError(t, db.Create(&feed).Error)
	for _, id := range ids {
		require.NoError(t, db.Create(&models.Article{
			ID:     id,
			FeedID: feed.ID,
			Title:  fmt.Sprintf("translation-probe-article-%d", id),
			Link:   fmt.Sprintf("https://example.com/translation-probe-article-%d", id),
		}).Error)
	}
}

func seedTranslationJob(t *testing.T, db *gorm.DB, articleID uint, status string, force bool, reason string, updatedAt time.Time) uint {
	t.Helper()
	job := models.TranslationJob{
		ArticleID:    articleID,
		FeedID:       1,
		Status:       status,
		AttemptCount: 0,
		MaxAttempts:  3,
		AvailableAt:  time.Now(),
		Force:        force,
		Reason:       reason,
	}
	require.NoError(t, db.Create(&job).Error)
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).Update("updated_at", updatedAt).Error)
	return job.ID
}

func TestTranslationJobUniqueMigrationCollapsesDuplicatesAndAddsIndex(t *testing.T) {
	db := testutil.SetupTestDB(t)
	up := findTranslationJobUniqueMigration(t)

	var recorded int64
	require.NoError(t, db.Raw(`SELECT count(*) FROM schema_migrations WHERE version = '20261209_0001'`).Scan(&recorded).Error)
	require.Equal(t, int64(1), recorded, "golden schema must have applied the translation migration")

	seedTranslationProbeArticles(t, db, 9201, 9202, 9203)
	require.NoError(t, db.Exec(`DROP INDEX IF EXISTS uq_translation_jobs_article_active`).Error)
	older := time.Now().Add(-2 * time.Hour)
	newer := time.Now().Add(-time.Hour)
	keepID := seedTranslationJob(t, db, 9201, models.TranslationJobStatusPending, false, models.TranslationReasonArticleCreated, older)
	seedTranslationJob(t, db, 9201, models.TranslationJobStatusLeased, true, models.TranslationReasonManualAPITrigger, newer)
	seedTranslationJob(t, db, 9201, models.TranslationJobStatusPending, false, "", older)
	singleID := seedTranslationJob(t, db, 9202, models.TranslationJobStatusPending, false, models.TranslationReasonArticleCreated, older)
	seedTranslationJob(t, db, 9203, models.TranslationJobStatusCompleted, false, models.TranslationReasonArticleCreated, older)
	seedTranslationJob(t, db, 9203, models.TranslationJobStatusFailed, false, models.TranslationReasonArticleCreated, older)

	require.NoError(t, up(db))

	var kept models.TranslationJob
	require.NoError(t, db.First(&kept, keepID).Error)
	require.True(t, kept.Force, "force must merge with OR")
	require.Equal(t, models.TranslationReasonManualAPITrigger, kept.Reason, "reason must come from the latest non-empty row")

	activeIDs := func(articleID uint) []uint {
		t.Helper()
		var ids []uint
		require.NoError(t, db.Raw(
			`SELECT id FROM translation_jobs WHERE article_id = ? AND status IN ('pending','leased') ORDER BY id`,
			articleID).Scan(&ids).Error)
		return ids
	}
	require.Equal(t, []uint{keepID}, activeIDs(9201))
	require.Equal(t, []uint{singleID}, activeIDs(9202))

	var terminalCount int64
	require.NoError(t, db.Raw(`SELECT count(*) FROM translation_jobs WHERE article_id = 9203`).Scan(&terminalCount).Error)
	require.Equal(t, int64(2), terminalCount)

	var indexCount int64
	require.NoError(t, db.Raw(
		`SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname='uq_translation_jobs_article_active'`).Scan(&indexCount).Error)
	require.Equal(t, int64(1), indexCount)

	duplicate := models.TranslationJob{
		ArticleID:   9202,
		FeedID:      1,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}
	require.Error(t, db.Create(&duplicate).Error, "a second active job must be rejected by the partial unique index")

	require.NoError(t, db.Create(&models.TranslationJob{
		ArticleID:   9203,
		FeedID:      1,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}).Error, "terminal rows must not occupy the partial index")

	require.NoError(t, up(db), "migration must be idempotent")
	require.Equal(t, []uint{keepID}, activeIDs(9201))
	require.Equal(t, []uint{singleID}, activeIDs(9202))
}
