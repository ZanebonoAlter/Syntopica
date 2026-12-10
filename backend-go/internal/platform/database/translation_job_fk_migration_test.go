package database_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
)

// findTranslationJobFKMigration locates migration 20261210_0001's Up closure so
// the test drives it directly instead of only trusting the golden-schema build.
func findTranslationJobFKMigration(t *testing.T) func(*gorm.DB) error {
	t.Helper()
	for _, migration := range database.ExportedPostgresMigrations() {
		if migration.Version == "20261210_0001" {
			return migration.Up
		}
	}
	t.Fatal("migration 20261210_0001 (translation_jobs → articles FK) must be registered")
	return nil
}

// TestTranslationJobFKMigration exercises migration 20261210_0001 end-to-end:
//  1. pre-migration state (no FK) can hold an orphan job — the insert succeeds
//     precisely because the FK is absent;
//  2. the migration deletes the orphan BEFORE adding the FK (else ADD
//     CONSTRAINT would validate it and fail) and keeps the valid row;
//  3. the FK is ON DELETE CASCADE — hard-deleting the article removes its job;
//  4. the FK rejects new jobs for a missing article, and a second run is a no-op.
//
// Docker required. Skipped under -short.
func TestTranslationJobFKMigration(t *testing.T) {
	db := testutil.SetupTestDB(t)
	up := findTranslationJobFKMigration(t)

	// Hermetic setup against the shared process-singleton container: the golden
	// schema already applied this migration, so drop the FK to recreate the
	// pre-migration state the migration is meant to repair.
	require.NoError(t, db.Exec(`ALTER TABLE translation_jobs DROP CONSTRAINT IF EXISTS fk_translation_jobs_article`).Error)

	fkExists := func() bool {
		t.Helper()
		var exists bool
		require.NoError(t, db.Raw(`SELECT EXISTS (SELECT 1 FROM pg_constraint
			WHERE conname = 'fk_translation_jobs_article' AND conrelid = 'translation_jobs'::regclass)`).Scan(&exists).Error)
		return exists
	}
	require.False(t, fkExists(), "precondition: AutoMigrate must not create the FK (migrations are the source of truth)")

	feed := models.Feed{Title: "translation-fk-feed", URL: "https://example.com/translation-fk-feed"}
	require.NoError(t, db.Create(&feed).Error)
	article := models.Article{
		FeedID: feed.ID,
		Title:  "translation-fk-article",
		Link:   "https://example.com/translation-fk-article",
	}
	require.NoError(t, db.Create(&article).Error)

	const orphanArticleID = 999999
	orphan := models.TranslationJob{
		ArticleID:   orphanArticleID,
		FeedID:      feed.ID,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}
	require.NoError(t, db.Create(&orphan).Error, "precondition: without the FK an orphan job inserts fine")
	valid := models.TranslationJob{
		ArticleID:   article.ID,
		FeedID:      feed.ID,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}
	require.NoError(t, db.Create(&valid).Error)

	require.NoError(t, db.Transaction(up))

	require.True(t, fkExists(), "migration must add fk_translation_jobs_article")

	var count int64
	require.NoError(t, db.Raw(`SELECT count(*) FROM translation_jobs WHERE article_id = ?`, orphanArticleID).Scan(&count).Error)
	require.Zero(t, count, "migration must delete orphan jobs before adding the FK")
	require.NoError(t, db.Raw(`SELECT count(*) FROM translation_jobs WHERE id = ?`, valid.ID).Scan(&count).Error)
	require.EqualValues(t, 1, count, "jobs of existing articles must survive")

	orphanAfter := models.TranslationJob{
		ArticleID:   999998,
		FeedID:      feed.ID,
		Status:      models.TranslationJobStatusPending,
		MaxAttempts: 3,
		AvailableAt: time.Now(),
	}
	require.Error(t, db.Create(&orphanAfter).Error, "the FK must reject jobs whose article does not exist")

	// ON DELETE CASCADE: deleting the article removes its job.
	require.NoError(t, db.Exec(`DELETE FROM articles WHERE id = ?`, article.ID).Error)
	require.NoError(t, db.Raw(`SELECT count(*) FROM translation_jobs WHERE id = ?`, valid.ID).Scan(&count).Error)
	require.Zero(t, count, "FK must be ON DELETE CASCADE")

	// Idempotency: a second run is a no-op.
	require.NoError(t, db.Transaction(up))
	require.True(t, fkExists())
}
