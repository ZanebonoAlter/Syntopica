package repository

import (
	"syntopica-backend/internal/models"
)

// FeedArticleProjection is the read-only row shape the refresh dedupe path
// compares against. It intentionally excludes crawl bodies, translations, AI
// summaries and the rest of the enhancement columns: the refresh loop must not
// pull them back from the database any more than it needs.
type FeedArticleProjection struct {
	ID          uint   `gorm:"column:id"`
	FeedID      uint   `gorm:"column:feed_id"`
	Link        string `gorm:"column:link"`
	Archived    bool   `gorm:"column:archived"`
	Title       string `gorm:"column:title"`
	Description string `gorm:"column:description"`
	Content     string `gorm:"column:content"`
}

// LookupFeedArticlesByLinks returns the projection rows for the given links in
// one feed. Archived rows carry identification only: title, description and
// content are blanked in SQL so the frozen body is not transferred back.
// NULL archived is treated as false (same coalesce rule as the old refresh
// guard). An empty link slice short-circuits without touching the database;
// any query error returns a nil slice so a partially scanned batch is never
// mistaken for lookup misses.
func (r *ReaderRepository) LookupFeedArticlesByLinks(feedID uint, links []string) ([]FeedArticleProjection, error) {
	if len(links) == 0 {
		return nil, nil
	}

	var rows []FeedArticleProjection
	err := r.db.Model(&models.Article{}).
		Select(`id, feed_id, link, COALESCE(archived, false) AS archived,
			CASE WHEN COALESCE(archived, false) THEN '' ELSE COALESCE(title, '') END AS title,
			CASE WHEN COALESCE(archived, false) THEN '' ELSE COALESCE(description, '') END AS description,
			CASE WHEN COALESCE(archived, false) THEN '' ELSE COALESCE(content, '') END AS content`).
		Where("feed_id = ? AND link IN ?", feedID, links).
		Order("id ASC").
		Find(&rows).Error
	if err != nil {
		return nil, err
	}
	return rows, nil
}
