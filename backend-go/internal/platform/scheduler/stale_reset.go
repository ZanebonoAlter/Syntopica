package scheduler

import (
	"context"

	"syntopica-backend/internal/platform/database"
)

// ResetStaleTasks clears scheduler tasks left in 'running' by a previous
// process that terminated unexpectedly. It returns the number of rows reset.
func ResetStaleTasks(ctx context.Context) (int64, error) {
	result := database.DB.WithContext(ctx).Model(&SchedulerTask{}).
		Where("status = ?", "running").
		Updates(map[string]interface{}{
			"status":     "idle",
			"last_error": "reset on startup: previous process terminated unexpectedly",
		})
	return result.RowsAffected, result.Error
}
