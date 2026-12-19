package repository

import "context"

type EmbeddingDimension struct {
	Dimension int
	Model     *string
	Rows      int64 `gorm:"column:row_count"`
}

// DominantEmbeddingDimension reads persisted output, not the current model binding.
func (r *AdminRepository) DominantEmbeddingDimension(ctx context.Context) (*EmbeddingDimension, error) {
	var result EmbeddingDimension
	query := r.db.WithContext(ctx).Table("topic_tag_embeddings").
		Select("dimension, model, COUNT(*) AS row_count").
		Where("dimension IS NOT NULL").
		Group("dimension, model").
		Order("COUNT(*) DESC, dimension ASC, model ASC").
		Limit(1).Scan(&result)
	if query.Error != nil || query.RowsAffected == 0 {
		return nil, query.Error
	}
	return &result, nil
}
