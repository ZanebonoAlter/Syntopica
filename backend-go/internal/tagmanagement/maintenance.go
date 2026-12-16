package tagging

import (
	"context"
	"fmt"

	"syntopica-backend/internal/tagmanagement/repository"
)

// TagMaintenanceStats carries the three step counters and per-step errors of
// RunTopicTagMaintenance. The scheduler maps them onto the historical
// scheduler_tasks.last_execution_result JSON keys (ref_count_updated /
// feed_count_updated / orphan_aux_deleted, and <step>_error on failure).
type TagMaintenanceStats struct {
	RefCountUpdated  int64
	FeedCountUpdated int64
	OrphanAuxDeleted int64
	RefCountErr      error
	FeedCountErr     error
	OrphanAuxErr     error
}

// RunTopicTagMaintenance reconciles auxiliary label ref counts, topic tag feed
// counts and removes orphan auxiliary labels against the domain's initialized
// repository DB. The three steps run in order; a failing step is recorded in
// the matching Err field and the remaining steps still run (loose-coupling job
// semantics, unchanged from the pre-move admin implementation).
func RunTopicTagMaintenance(ctx context.Context) (TagMaintenanceStats, error) {
	var stats TagMaintenanceStats
	if repository.Repo == nil || repository.Repo.DB() == nil {
		return stats, fmt.Errorf("topic tag maintenance: database unavailable")
	}
	db := repository.Repo.DB()

	stats.RefCountUpdated, stats.RefCountErr = repository.ReconcileAuxRefCounts(ctx, db)
	stats.FeedCountUpdated, stats.FeedCountErr = repository.ReconcileTopicTagFeedCounts(ctx, db)
	stats.OrphanAuxDeleted, stats.OrphanAuxErr = repository.DeleteOrphanAuxLabels(ctx, db)

	return stats, nil
}
