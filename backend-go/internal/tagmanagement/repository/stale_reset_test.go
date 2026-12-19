package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

func TestStaleResetTagJobs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t).Begin()
	require.NoError(t, db.Error)
	defer db.Rollback()

	feed := models.Feed{Title: "stale-tag-jobs", URL: "https://example.com/stale-tag-jobs"}
	require.NoError(t, db.Create(&feed).Error)
	leasedArticle := models.Article{FeedID: feed.ID, Title: "leased", Link: "https://example.com/stale-tag-leased"}
	completedArticle := models.Article{FeedID: feed.ID, Title: "completed", Link: "https://example.com/stale-tag-completed"}
	require.NoError(t, db.Create(&leasedArticle).Error)
	require.NoError(t, db.Create(&completedArticle).Error)

	now := time.Now()
	leasedExpires := now.Add(time.Minute)
	leased := models.TagJob{
		ArticleID: leasedArticle.ID, Status: "leased", AvailableAt: time.Now(),
		LeasedAt: &now, LeaseExpiresAt: &leasedExpires, LastError: "old",
	}
	completedAt := now.Add(-time.Hour)
	completedExpires := completedAt.Add(time.Minute)
	completed := models.TagJob{
		ArticleID: completedArticle.ID, Status: "completed", AvailableAt: time.Now(),
		LeasedAt: &completedAt, LeaseExpiresAt: &completedExpires, LastError: "keep me",
	}
	require.NoError(t, db.Create(&leased).Error)
	require.NoError(t, db.Create(&completed).Error)

	updated, err := ResetStaleTagJobs(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotLeased models.TagJob
	require.NoError(t, db.First(&gotLeased, leased.ID).Error)
	require.Equal(t, "pending", gotLeased.Status)
	require.Nil(t, gotLeased.LeasedAt)
	require.Nil(t, gotLeased.LeaseExpiresAt)

	var gotCompleted models.TagJob
	require.NoError(t, db.First(&gotCompleted, completed.ID).Error)
	require.Equal(t, "completed", gotCompleted.Status)
	require.NotNil(t, gotCompleted.LeasedAt)
	require.NotNil(t, gotCompleted.LeaseExpiresAt)
	require.Equal(t, "keep me", gotCompleted.LastError)

	updated, err = ResetStaleTagJobs(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
}
