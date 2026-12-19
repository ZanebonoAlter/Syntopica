package core

import (
	"testing"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
)

func seedTag(t *testing.T, db *gorm.DB, slug, source string) models.TopicTag {
	t.Helper()
	tag := models.TopicTag{
		Slug:     slug,
		Label:    slug,
		Category: models.TagCategoryKeyword,
		Source:   source,
		Status:   "active",
	}
	require.NoError(t, db.Create(&tag).Error, "create tag "+slug)
	return tag
}

func seedArticle(t *testing.T, db *gorm.DB, feedID uint) models.Article {
	t.Helper()
	a := models.Article{FeedID: feedID}
	require.NoError(t, db.Create(&a).Error, "create article")
	return a
}

func seedFeed(t *testing.T, db *gorm.DB) models.Feed {
	t.Helper()
	f := models.Feed{Title: "test-feed"}
	require.NoError(t, db.Create(&f).Error, "create feed")
	return f
}
