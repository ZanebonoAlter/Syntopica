package scheduler

import (
	"context"
	"fmt"
	"time"

	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/platform/scheduler"
	tagging "syntopica-backend/internal/tagmanagement"
)

// runMaintenance is the seam tests replace to exercise the step-failure path
// without a database (design D3).
var runMaintenance = tagging.RunTopicTagMaintenance

// TopicTagMaintenanceJob reconciles tag counters and removes orphan auxiliary
// labels. It only orchestrates: the maintenance writes live in tagmanagement
// (RunTopicTagMaintenance); a failing step is recorded in Data and never
// escalates to a job error.
func TopicTagMaintenanceJob(ctx context.Context) (*scheduler.JobResult, error) {
	startedAt := time.Now()
	stats, err := runMaintenance(ctx)
	if err != nil {
		return nil, err
	}
	data := map[string]interface{}{"started_at": startedAt.Format(time.RFC3339)}
	recordError := func(step string, err error) {
		if err == nil {
			return
		}
		logging.Warnf("TopicTagMaintenance: %s failed: %v", step, err)
		data[step+"_error"] = err.Error()
	}

	recordError("ref_count", stats.RefCountErr)
	data["ref_count_updated"] = stats.RefCountUpdated

	recordError("feed_count", stats.FeedCountErr)
	data["feed_count_updated"] = stats.FeedCountUpdated

	recordError("orphan_aux", stats.OrphanAuxErr)
	if stats.OrphanAuxErr == nil && stats.OrphanAuxDeleted > 0 {
		logging.Infof("TopicTagMaintenance: cleaned up %d orphan auxiliary labels", stats.OrphanAuxDeleted)
	}
	data["orphan_aux_deleted"] = stats.OrphanAuxDeleted

	data["finished_at"] = time.Now().Format(time.RFC3339)

	return &scheduler.JobResult{
		Data:    data,
		Summary: fmt.Sprintf("tag maintenance (feed_count_updated=%d, orphan_aux_deleted=%d)", stats.FeedCountUpdated, stats.OrphanAuxDeleted),
	}, nil
}
