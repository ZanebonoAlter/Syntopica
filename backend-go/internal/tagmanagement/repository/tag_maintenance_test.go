package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
)

func TestTopicTagMaintenanceRefCounts(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t).Begin()
	require.NoError(t, db.Error)
	defer db.Rollback()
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
		updated, err := ReconcileAuxRefCounts(t.Context(), db)
		require.NoError(t, err)
		require.Equal(t, expected, updated)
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

	updated, err := reconcileTopicTagFeedCounts(t.Context(), db)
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
	updated, err = reconcileTopicTagFeedCounts(t.Context(), db)
	require.NoError(t, err)
	require.Zero(t, updated)
	require.Equal(t, before, timestamps())

	require.NoError(t, db.Exec("DELETE FROM article_topic_tags WHERE topic_tag_id = ?", tags[1].ID).Error)
	updated, err = reconcileTopicTagFeedCounts(t.Context(), db)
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
	_, err := reconcileTopicTagFeedCounts(t.Context(), tx)
	require.Error(t, err)
}

func TestTopicTagMaintenanceDeleteOrphanAuxLabels(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	db := testutil.SetupTestDB(t)
	old := time.Now().Add(-48 * time.Hour)

	board := models.SemanticLabel{Label: "board", Slug: "del-orphan-board", LabelType: "board", Status: "active", CreatedAt: old}
	orphan := models.SemanticLabel{Label: "orphan", Slug: "del-orphan-aux", LabelType: "auxiliary", RefCount: 0, Status: "active", CreatedAt: old}
	recent := models.SemanticLabel{Label: "recent", Slug: "del-recent-aux", LabelType: "auxiliary", RefCount: 0, Status: "active", CreatedAt: time.Now()}
	protected := models.SemanticLabel{Label: "protected", Slug: "del-protected-aux", LabelType: "auxiliary", RefCount: 0, Status: "active", Protected: true, CreatedAt: old}
	referenced := models.SemanticLabel{Label: "referenced", Slug: "del-referenced-aux", LabelType: "auxiliary", RefCount: 2, Status: "active", CreatedAt: old}
	disabled := models.SemanticLabel{Label: "disabled", Slug: "del-disabled-aux", LabelType: "auxiliary", RefCount: 0, Status: "disabled", CreatedAt: old}
	composed := models.SemanticLabel{Label: "composed", Slug: "del-composed-aux", LabelType: "auxiliary", RefCount: 0, Status: "active", CreatedAt: old}
	for _, label := range []*models.SemanticLabel{&board, &orphan, &recent, &protected, &referenced, &disabled, &composed} {
		require.NoError(t, db.Create(label).Error)
	}
	require.NoError(t, db.Create(&tagmodels.BoardComposition{BoardID: board.ID, AuxiliaryLabelID: composed.ID}).Error)

	deleted, err := DeleteOrphanAuxLabels(t.Context(), db)
	require.NoError(t, err)
	require.EqualValues(t, 1, deleted)

	var slugs []string
	require.NoError(t, db.Model(&models.SemanticLabel{}).
		Where("slug LIKE ?", "del-%").Order("slug").Pluck("slug", &slugs).Error)
	require.Equal(t, []string{
		"del-composed-aux", "del-disabled-aux", "del-orphan-board",
		"del-protected-aux", "del-recent-aux", "del-referenced-aux",
	}, slugs)
}
