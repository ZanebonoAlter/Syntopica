package aisettings

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"syntopica-backend/internal/models"
)

func TestCallLogSuccessMode(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.AISettings{}))
	defer cachedMode.Store(CallLogSuccessMode())
	ctx := t.Context()
	require.NoError(t, LoadCallLogSuccessMode(ctx, db))
	require.Equal(t, SuccessOff, CallLogSuccessMode())
	for _, m := range []SuccessMode{SuccessAll, SuccessSampled} {
		require.NoError(t, SaveCallLogSuccessMode(ctx, db, m))
		require.Equal(t, m, CallLogSuccessMode())
		require.Error(t, SaveCallLogSuccessMode(ctx, db, "invalid"))
		require.NoError(t, LoadCallLogSuccessMode(ctx, db))
		require.Equal(t, m, CallLogSuccessMode())
	}
}
