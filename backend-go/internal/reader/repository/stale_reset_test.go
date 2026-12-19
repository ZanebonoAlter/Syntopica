package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

const staleResetErrorMessage = "reset on startup: previous process terminated unexpectedly"

func staleResetPG(t *testing.T) *gorm.DB {
	t.Helper()
	db := testutil.SetupTestDB(t).Begin()
	require.NoError(t, db.Error)
	t.Cleanup(func() { _ = db.Rollback().Error })
	return db
}

func staleResetFeed(t *testing.T, db *gorm.DB, name string) models.Feed {
	t.Helper()
	feed := models.Feed{Title: name, URL: "https://example.com/" + name, RefreshStatus: "idle"}
	require.NoError(t, db.Create(&feed).Error)
	return feed
}

func staleResetArticle(t *testing.T, db *gorm.DB, feedID uint, name string) models.Article {
	t.Helper()
	article := models.Article{FeedID: feedID, Title: name, Link: "https://example.com/" + name, FirecrawlStatus: "pending"}
	require.NoError(t, db.Create(&article).Error)
	return article
}

func staleResetLeaseTimes() (*time.Time, *time.Time) {
	now := time.Now()
	expires := now.Add(time.Minute)
	return &now, &expires
}

func TestStaleResetFeeds(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := staleResetPG(t)

	refreshing := models.Feed{
		Title: "refreshing", URL: "https://example.com/stale-refreshing",
		RefreshStatus: "refreshing", RefreshError: "old error",
	}
	idle := models.Feed{
		Title: "idle", URL: "https://example.com/stale-idle",
		RefreshStatus: "idle", RefreshError: "keep me",
	}
	require.NoError(t, db.Create(&refreshing).Error)
	require.NoError(t, db.Create(&idle).Error)

	updated, err := ResetStaleFeeds(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotRefreshing models.Feed
	require.NoError(t, db.First(&gotRefreshing, refreshing.ID).Error)
	require.Equal(t, "idle", gotRefreshing.RefreshStatus)
	require.Equal(t, staleResetErrorMessage, gotRefreshing.RefreshError)

	var gotIdle models.Feed
	require.NoError(t, db.First(&gotIdle, idle.ID).Error)
	require.Equal(t, "idle", gotIdle.RefreshStatus)
	require.Equal(t, "keep me", gotIdle.RefreshError)

	updated, err = ResetStaleFeeds(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}

func TestStaleResetArticlesFirecrawl(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := staleResetPG(t)
	feed := staleResetFeed(t, db, "stale-articles")

	processing := models.Article{
		FeedID: feed.ID, Title: "processing", Link: "https://example.com/stale-processing",
		FirecrawlStatus: "processing", FirecrawlError: "old error",
	}
	pending := models.Article{
		FeedID: feed.ID, Title: "pending", Link: "https://example.com/stale-pending",
		FirecrawlStatus: "pending", FirecrawlError: "keep me",
	}
	require.NoError(t, db.Create(&processing).Error)
	require.NoError(t, db.Create(&pending).Error)

	updated, err := ResetStaleArticlesFirecrawl(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotProcessing models.Article
	require.NoError(t, db.First(&gotProcessing, processing.ID).Error)
	require.Equal(t, "pending", gotProcessing.FirecrawlStatus)
	require.Equal(t, staleResetErrorMessage, gotProcessing.FirecrawlError)

	var gotPending models.Article
	require.NoError(t, db.First(&gotPending, pending.ID).Error)
	require.Equal(t, "pending", gotPending.FirecrawlStatus)
	require.Equal(t, "keep me", gotPending.FirecrawlError)

	updated, err = ResetStaleArticlesFirecrawl(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}

func TestStaleResetFirecrawlJobs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := staleResetPG(t)
	feed := staleResetFeed(t, db, "stale-firecrawl-jobs")
	leasedArticle := staleResetArticle(t, db, feed.ID, "firecrawl-leased")
	completedArticle := staleResetArticle(t, db, feed.ID, "firecrawl-completed")

	leasedAt, leaseExpiresAt := staleResetLeaseTimes()
	leased := models.FirecrawlJob{
		ArticleID: leasedArticle.ID, Status: "leased", AvailableAt: time.Now(),
		LeasedAt: leasedAt, LeaseExpiresAt: leaseExpiresAt, LastError: "old",
	}
	completedAt, completedExpiresAt := staleResetLeaseTimes()
	completed := models.FirecrawlJob{
		ArticleID: completedArticle.ID, Status: "completed", AvailableAt: time.Now(),
		LeasedAt: completedAt, LeaseExpiresAt: completedExpiresAt, LastError: "keep me",
	}
	require.NoError(t, db.Create(&leased).Error)
	require.NoError(t, db.Create(&completed).Error)

	updated, err := ResetStaleFirecrawlJobs(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotLeased models.FirecrawlJob
	require.NoError(t, db.First(&gotLeased, leased.ID).Error)
	require.Equal(t, "pending", gotLeased.Status)
	require.Nil(t, gotLeased.LeasedAt)
	require.Nil(t, gotLeased.LeaseExpiresAt)

	var gotCompleted models.FirecrawlJob
	require.NoError(t, db.First(&gotCompleted, completed.ID).Error)
	require.Equal(t, "completed", gotCompleted.Status)
	require.NotNil(t, gotCompleted.LeasedAt)
	require.NotNil(t, gotCompleted.LeaseExpiresAt)
	require.Equal(t, "keep me", gotCompleted.LastError)

	updated, err = ResetStaleFirecrawlJobs(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}

func TestStaleResetDetectionJobs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := staleResetPG(t)
	feed := staleResetFeed(t, db, "stale-detection-jobs")
	leasedArticle := staleResetArticle(t, db, feed.ID, "detection-leased")
	completedArticle := staleResetArticle(t, db, feed.ID, "detection-completed")

	leasedAt, leaseExpiresAt := staleResetLeaseTimes()
	leased := models.DetectionJob{
		ArticleID: leasedArticle.ID, Status: "leased", AvailableAt: time.Now(),
		LeasedAt: leasedAt, LeaseExpiresAt: leaseExpiresAt, LastError: "old",
	}
	completedAt, completedExpiresAt := staleResetLeaseTimes()
	completed := models.DetectionJob{
		ArticleID: completedArticle.ID, Status: "completed", AvailableAt: time.Now(),
		LeasedAt: completedAt, LeaseExpiresAt: completedExpiresAt, LastError: "keep me",
	}
	require.NoError(t, db.Create(&leased).Error)
	require.NoError(t, db.Create(&completed).Error)

	updated, err := ResetStaleDetectionJobs(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotLeased models.DetectionJob
	require.NoError(t, db.First(&gotLeased, leased.ID).Error)
	require.Equal(t, "pending", gotLeased.Status)
	require.Nil(t, gotLeased.LeasedAt)
	require.Nil(t, gotLeased.LeaseExpiresAt)

	var gotCompleted models.DetectionJob
	require.NoError(t, db.First(&gotCompleted, completed.ID).Error)
	require.Equal(t, "completed", gotCompleted.Status)
	require.NotNil(t, gotCompleted.LeasedAt)
	require.NotNil(t, gotCompleted.LeaseExpiresAt)
	require.Equal(t, "keep me", gotCompleted.LastError)

	updated, err = ResetStaleDetectionJobs(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}

func TestStaleResetTranslationJobs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := staleResetPG(t)
	feed := staleResetFeed(t, db, "stale-translation-jobs")
	leasedArticle := staleResetArticle(t, db, feed.ID, "translation-leased")
	completedArticle := staleResetArticle(t, db, feed.ID, "translation-completed")

	leasedAt, leaseExpiresAt := staleResetLeaseTimes()
	leased := models.TranslationJob{
		ArticleID: leasedArticle.ID, FeedID: feed.ID, Status: models.TranslationJobStatusLeased,
		MaxAttempts: 3, AvailableAt: time.Now(),
		LeasedAt: leasedAt, LeaseExpiresAt: leaseExpiresAt, LastError: "old",
	}
	completedAt, completedExpiresAt := staleResetLeaseTimes()
	completed := models.TranslationJob{
		ArticleID: completedArticle.ID, FeedID: feed.ID, Status: models.TranslationJobStatusCompleted,
		MaxAttempts: 3, AvailableAt: time.Now(),
		LeasedAt: completedAt, LeaseExpiresAt: completedExpiresAt, LastError: "keep me",
	}
	require.NoError(t, db.Create(&leased).Error)
	require.NoError(t, db.Create(&completed).Error)

	updated, err := ResetStaleTranslationJobs(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotLeased models.TranslationJob
	require.NoError(t, db.First(&gotLeased, leased.ID).Error)
	require.Equal(t, models.TranslationJobStatusPending, gotLeased.Status)
	require.Nil(t, gotLeased.LeasedAt)
	require.Nil(t, gotLeased.LeaseExpiresAt)

	var gotCompleted models.TranslationJob
	require.NoError(t, db.First(&gotCompleted, completed.ID).Error)
	require.Equal(t, models.TranslationJobStatusCompleted, gotCompleted.Status)
	require.NotNil(t, gotCompleted.LeasedAt)
	require.NotNil(t, gotCompleted.LeaseExpiresAt)
	require.Equal(t, "keep me", gotCompleted.LastError)

	updated, err = ResetStaleTranslationJobs(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}
