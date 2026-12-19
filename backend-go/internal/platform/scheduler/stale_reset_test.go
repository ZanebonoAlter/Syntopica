package scheduler

import (
	"fmt"
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/platform/database"
)

func setupSchedulerStaleResetDB(t *testing.T) *gorm.DB {
	t.Helper()
	prev := database.DB
	t.Cleanup(func() { database.DB = prev })

	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:scheduler-stale-reset-%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&SchedulerTask{}))
	database.DB = db
	return db
}

func TestResetStaleTasks(t *testing.T) {
	db := setupSchedulerStaleResetDB(t)

	running := SchedulerTask{Name: "job-running", Status: "running", LastError: "old"}
	idle := SchedulerTask{Name: "job-idle", Status: "idle", LastError: "keep me"}
	failed := SchedulerTask{Name: "job-failed", Status: "failed", LastError: "boom"}
	for _, task := range []*SchedulerTask{&running, &idle, &failed} {
		require.NoError(t, db.Create(task).Error)
	}

	updated, err := ResetStaleTasks(t.Context())
	require.NoError(t, err)
	require.EqualValues(t, 1, updated)

	var gotRunning SchedulerTask
	require.NoError(t, db.First(&gotRunning, running.ID).Error)
	require.Equal(t, "idle", gotRunning.Status)
	require.Equal(t, "reset on startup: previous process terminated unexpectedly", gotRunning.LastError)

	var gotIdle SchedulerTask
	require.NoError(t, db.First(&gotIdle, idle.ID).Error)
	require.Equal(t, "idle", gotIdle.Status)
	require.Equal(t, "keep me", gotIdle.LastError)

	var gotFailed SchedulerTask
	require.NoError(t, db.First(&gotFailed, failed.ID).Error)
	require.Equal(t, "failed", gotFailed.Status)
	require.Equal(t, "boom", gotFailed.LastError)

	updated, err = ResetStaleTasks(t.Context())
	require.NoError(t, err)
	require.Zero(t, updated)
}
