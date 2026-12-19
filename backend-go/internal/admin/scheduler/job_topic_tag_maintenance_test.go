package scheduler

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	tagging "syntopica-backend/internal/tagmanagement"
)

func TestTopicTagMaintenanceContinuesAfterFailure(t *testing.T) {
	previous := runMaintenance
	runMaintenance = func(context.Context) (tagging.TagMaintenanceStats, error) {
		return tagging.TagMaintenanceStats{
			RefCountUpdated:  3,
			FeedCountUpdated: 1,
			OrphanAuxDeleted: 2,
			FeedCountErr:     errors.New("feed count failed"),
		}, nil
	}
	t.Cleanup(func() { runMaintenance = previous })

	result, err := TopicTagMaintenanceJob(t.Context())
	require.NoError(t, err)
	require.Equal(t, "feed count failed", result.Data["feed_count_error"])
	require.NotContains(t, result.Data, "ref_count_error")
	require.NotContains(t, result.Data, "orphan_aux_error")
	require.EqualValues(t, 3, result.Data["ref_count_updated"])
	require.EqualValues(t, 1, result.Data["feed_count_updated"])
	require.EqualValues(t, 2, result.Data["orphan_aux_deleted"])
	require.Contains(t, result.Data, "started_at")
	require.Contains(t, result.Data, "finished_at")
	require.Equal(t, "tag maintenance (feed_count_updated=1, orphan_aux_deleted=2)", result.Summary)
}
