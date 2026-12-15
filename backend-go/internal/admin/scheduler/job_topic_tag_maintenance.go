package scheduler

import (
	"context"
	"fmt"
	"time"

	"gorm.io/gorm"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/scheduler"
)

// TopicTagMaintenanceJob reconciles tag counters and removes orphan auxiliary labels.
func TopicTagMaintenanceJob(ctx context.Context) (*scheduler.JobResult, error) {
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return nil, fmt.Errorf("topic tag maintenance: database unavailable")
	}
	db := repository.Repo.DB().WithContext(ctx)
	data := map[string]interface{}{"started_at": time.Now().Format(time.RFC3339)}
	recordError := func(step string, err error) {
		logging.Warnf("TopicTagMaintenance: %s failed: %v", step, err)
		data[step+"_error"] = err.Error()
	}

	if err := db.Exec(`
		UPDATE semantic_labels
		SET ref_count = (
			SELECT COUNT(*) FROM topic_tag_semantic_labels
			WHERE semantic_label_id = semantic_labels.id
		)
		WHERE label_type = 'auxiliary'`).Error; err != nil {
		recordError("ref_count", err)
	}

	updated, err := reconcileTopicTagFeedCounts(db)
	if err != nil {
		recordError("feed_count", err)
	}
	data["feed_count_updated"] = updated

	cutoff := time.Now().AddDate(0, 0, -1)
	result := db.Where(
		"label_type = ? AND ref_count = 0 AND protected = false AND status = ? AND created_at < ? AND id NOT IN (SELECT auxiliary_label_id FROM board_composition)",
		"auxiliary", "active", cutoff,
	).Delete(&models.SemanticLabel{})
	if result.Error != nil {
		recordError("orphan_aux", result.Error)
	}
	data["orphan_aux_deleted"] = result.RowsAffected
	data["finished_at"] = time.Now().Format(time.RFC3339)

	return &scheduler.JobResult{
		Data:    data,
		Summary: fmt.Sprintf("tag maintenance (feed_count_updated=%d, orphan_aux_deleted=%d)", updated, result.RowsAffected),
	}, nil
}

func reconcileTopicTagFeedCounts(db *gorm.DB) (int64, error) {
	updated := db.Exec(`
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
	reset := db.Exec(`
		UPDATE topic_tags t SET feed_count = 0
		WHERE t.feed_count IS DISTINCT FROM 0 AND NOT EXISTS (
			SELECT 1 FROM article_topic_tags att
			JOIN articles a ON a.id = att.article_id
			WHERE att.topic_tag_id = t.id
		)`)
	return updated.RowsAffected + reset.RowsAffected, reset.Error
}
