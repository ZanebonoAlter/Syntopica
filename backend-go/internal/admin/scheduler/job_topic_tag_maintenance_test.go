package scheduler

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

func TestTopicTagMaintenanceFeedCounts(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t)

	feeds := []models.Feed{
		{Title: "f1", URL: "https://example.com/1"},
		{Title: "f2", URL: "https://example.com/2"},
	}
	for i := range feeds {
		require.NoError(t, db.Create(&feeds[i]).Error)
	}

	articles := []models.Article{
		{FeedID: feeds[0].ID, Title: "a1"}, // tag A via feed 1
		{FeedID: feeds[1].ID, Title: "a2"}, // tag A via feed 2 → distinct feeds = 2
		{FeedID: feeds[0].ID, Title: "a3"}, // tag B via feed 1 → distinct feeds = 1
	}
	for i := range articles {
		require.NoError(t, db.Create(&articles[i]).Error)
	}

	// Seed feed_count with stale values to prove reconciliation.
	tags := []models.TopicTag{
		{Label: "tagA", Slug: "tag-a", Category: "keyword", FeedCount: 99},
		{Label: "tagB", Slug: "tag-b", Category: "keyword", FeedCount: 5},
		{Label: "tagC", Slug: "tag-c", Category: "keyword", FeedCount: 7}, // no links → 0
	}
	for i := range tags {
		require.NoError(t, db.Create(&tags[i]).Error)
	}

	links := []models.ArticleTopicTag{
		{ArticleID: articles[0].ID, TopicTagID: tags[0].ID},
		{ArticleID: articles[1].ID, TopicTagID: tags[0].ID},
		{ArticleID: articles[2].ID, TopicTagID: tags[0].ID}, // same feed as a1
		{ArticleID: articles[2].ID, TopicTagID: tags[1].ID},
	}
	for i := range links {
		require.NoError(t, db.Create(&links[i]).Error)
	}

	updated, err := reconcileTopicTagFeedCounts(db)
	require.NoError(t, err)
	require.EqualValues(t, 3, updated)

	var got []int
	require.NoError(t, db.Model(&models.TopicTag{}).Order("id").Pluck("feed_count", &got).Error)
	require.Equal(t, []int{2, 1, 0}, got)

	timestamps := func() []time.Time {
		t.Helper()
		var times []time.Time
		require.NoError(t, db.Model(&models.TopicTag{}).Order("id").Pluck("updated_at", &times).Error)
		return times
	}
	before := timestamps()
	updated, err = reconcileTopicTagFeedCounts(db)
	require.NoError(t, err)
	require.Zero(t, updated)
	require.Equal(t, before, timestamps())

	require.NoError(t, db.Exec("DELETE FROM article_topic_tags WHERE topic_tag_id = ?", tags[1].ID).Error)
	updated, err = reconcileTopicTagFeedCounts(db)
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)
	got = nil
	require.NoError(t, db.Model(&models.TopicTag{}).Order("id").Pluck("feed_count", &got).Error)
	require.Equal(t, []int{2, 0, 0}, got)
}

func TestTopicTagMaintenanceFeedCountsFailure(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t)
	tx := db.Begin()
	require.NoError(t, tx.Error)
	defer tx.Rollback()
	require.NoError(t, tx.Exec("DROP TABLE article_topic_tags").Error)
	_, err := reconcileTopicTagFeedCounts(tx)
	require.Error(t, err)
}
