package repository

import (
	"context"
	"time"

	"gorm.io/gorm"

	"syntopica-backend/internal/models"
)

// 标签维护写入（change move-topic-tag-maintenance-to-tagmanagement / B1）：
// 三段维护 SQL 从 admin/scheduler/job_topic_tag_maintenance.go 原样搬入，
// SQL 字面、WHERE 条件、cutoff 一天均逐字符不变。写入权归 tagmanagement 域。

// ReconcileAuxRefCounts recomputes semantic_labels.ref_count for every
// auxiliary label from its topic_tag_semantic_labels rows.
func ReconcileAuxRefCounts(ctx context.Context, db *gorm.DB) (int64, error) {
	refs := db.WithContext(ctx).Exec(`
		UPDATE semantic_labels AS s SET ref_count = c.cnt
		FROM (
			SELECT l.id, COUNT(tsl.topic_tag_id) AS cnt
			FROM semantic_labels l
			LEFT JOIN topic_tag_semantic_labels tsl ON tsl.semantic_label_id = l.id
			WHERE l.label_type = 'auxiliary'
			GROUP BY l.id
		) c
		WHERE s.id = c.id AND s.label_type = 'auxiliary' AND s.ref_count IS DISTINCT FROM c.cnt`)
	return refs.RowsAffected, refs.Error
}

// ReconcileTopicTagFeedCounts is the cross-package entry for the unexported
// reconcileTopicTagFeedCounts (same package tests call the implementation).
func ReconcileTopicTagFeedCounts(ctx context.Context, db *gorm.DB) (int64, error) {
	return reconcileTopicTagFeedCounts(ctx, db)
}

func reconcileTopicTagFeedCounts(ctx context.Context, db *gorm.DB) (int64, error) {
	updated := db.WithContext(ctx).Exec(`
		UPDATE topic_tags t SET feed_count = s.c
		FROM (
			SELECT att.topic_tag_id AS id, COUNT(DISTINCT a.feed_id) AS c
			FROM article_topic_tags att
			JOIN articles a ON a.id = att.article_id
			GROUP BY att.topic_tag_id
		) s
		WHERE s.id = t.id AND t.feed_count IS DISTINCT FROM s.c`)
	if updated.Error != nil {
		return 0, updated.Error
	}

	// Tags with no matching articles are absent from the grouped result.
	reset := db.WithContext(ctx).Exec(`
		UPDATE topic_tags t SET feed_count = 0
		WHERE t.feed_count IS DISTINCT FROM 0 AND NOT EXISTS (
			SELECT 1 FROM article_topic_tags att
			JOIN articles a ON a.id = att.article_id
			WHERE att.topic_tag_id = t.id
		)`)
	return updated.RowsAffected + reset.RowsAffected, reset.Error
}

// DeleteOrphanAuxLabels removes active auxiliary labels without references that
// are at least one day old and not pinned by board_composition.
func DeleteOrphanAuxLabels(ctx context.Context, db *gorm.DB) (int64, error) {
	cutoff := time.Now().AddDate(0, 0, -1)
	result := db.WithContext(ctx).Where(
		"label_type = ? AND ref_count = 0 AND protected = false AND status = ? AND created_at < ? AND id NOT IN (SELECT auxiliary_label_id FROM board_composition)",
		"auxiliary", "active", cutoff,
	).Delete(&models.SemanticLabel{})
	return result.RowsAffected, result.Error
}
