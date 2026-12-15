package scheduler

import (
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
)

func useMaintenanceDB(t *testing.T, db *gorm.DB) {
	t.Helper()
	previous := repository.Repo
	repository.InitRepository(db)
	t.Cleanup(func() { repository.Repo = previous })
}

func TestTopicTagMaintenanceContinuesAfterFailure(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	conn, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, conn.Close()) })
	useMaintenanceDB(t, db)

	// Missing counter tables force both reconciliations to fail, but cleanup can succeed.
	require.NoError(t, db.Exec(`CREATE TABLE semantic_labels (
		id INTEGER PRIMARY KEY, label_type TEXT, ref_count INTEGER, protected BOOLEAN, status TEXT, created_at DATETIME
	)`).Error)
	require.NoError(t, db.Exec("CREATE TABLE board_composition (auxiliary_label_id INTEGER)").Error)
	require.NoError(t, db.Exec("INSERT INTO semantic_labels VALUES (1, 'auxiliary', 0, false, 'active', '2000-01-01')").Error)

	result, err := TopicTagMaintenanceJob(t.Context())
	require.NoError(t, err)
	require.NotEmpty(t, result.Data["ref_count_error"])
	require.NotEmpty(t, result.Data["feed_count_error"])
	require.NotContains(t, result.Data, "orphan_aux_error")
	require.EqualValues(t, 1, result.Data["orphan_aux_deleted"])
}

func TestTopicTagMaintenanceRefCounts(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t).Begin()
	require.NoError(t, db.Error)
	defer db.Rollback()
	useMaintenanceDB(t, db)
	tag := models.TopicTag{Label: "tag", Slug: "tag", Category: "keyword"}
	require.NoError(t, db.Create(&tag).Error)
	for i, count := range []int{9, 1, 2, 0, 0, 7} {
		slug := string(rune('a' + i))
		kind := "auxiliary"
		if slug == "f" {
			kind = "board"
		}
		require.NoError(t, db.Create(&models.SemanticLabel{
			Label: slug, Slug: slug, LabelType: kind, RefCount: count, Status: "active",
		}).Error)
	}
	// Exercise nullable legacy rows even on schemas that enforce NOT NULL.
	require.NoError(t, db.Exec("ALTER TABLE semantic_labels ALTER COLUMN ref_count DROP NOT NULL").Error)
	require.NoError(t, db.Exec("UPDATE semantic_labels SET ref_count = NULL WHERE slug = 'e'").Error)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_semantic_labels (topic_tag_id, semantic_label_id)
		SELECT ?, id FROM semantic_labels WHERE slug IN ('a', 'b')`, tag.ID).Error)

	for _, expected := range []int64{3, 0} {
		result, err := TopicTagMaintenanceJob(t.Context())
		require.NoError(t, err)
		require.NotContains(t, result.Data, "ref_count_error")
		require.Equal(t, expected, result.Data["ref_count_updated"])
		var counts []int
		require.NoError(t, db.Model(&models.SemanticLabel{}).Order("slug").Pluck("ref_count", &counts).Error)
		require.Equal(t, []int{1, 1, 0, 0, 0, 7}, counts)
	}
}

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

	require.NoError(t, db.Model(&tags[1]).UpdateColumn("feed_count", nil).Error)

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
