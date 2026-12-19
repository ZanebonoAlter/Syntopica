package database_test

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
)

// TestAIModelSpecFieldsMigration exercises migration 20261214_0001
// (rework-ai-model-manager-and-nav-badges 1.1). Postgres cases run inside a
// transaction on the throwaway test container and roll back, so the shared
// golden schema is left untouched. Docker required; skipped under -short.
func TestAIModelSpecFieldsMigration(t *testing.T) {
	var up func(*gorm.DB) error
	for _, migration := range database.ExportedPostgresMigrations() {
		if migration.Version == "20261214_0001" {
			require.Nil(t, migration.Down, "加列迁移不可逆，Down 留空")
			up = migration.Up
		}
	}
	require.NotNil(t, up, "migration 20261214_0001 (ai_models spec fields) must be registered")

	begin := func(t *testing.T) *gorm.DB {
		t.Helper()
		tx := testutil.SetupTestDB(t).Begin()
		require.NoError(t, tx.Error)
		t.Cleanup(func() { tx.Rollback() })
		return tx
	}

	t.Run("sqlite no-op", func(t *testing.T) {
		db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.NoError(t, db.Exec("CREATE TABLE ai_models (id INTEGER)").Error)
		require.NoError(t, up(db))
		require.False(t, db.Migrator().HasColumn("ai_models", "metadata_source"))
	})

	// 存量表没有这几列：加列带默认值，旧行拿到 false / manual；重跑不改已有值。
	t.Run("postgres adds columns to legacy table", func(t *testing.T) {
		tx := begin(t)
		require.NoError(t, tx.Exec("CREATE TEMP TABLE ai_models (id INTEGER PRIMARY KEY)").Error)
		require.NoError(t, tx.Exec("INSERT INTO ai_models VALUES (1)").Error)

		require.NoError(t, up(tx))

		var legacy models.AIModel
		require.NoError(t, tx.Raw(`SELECT display_name, context_window, max_output_tokens,
			supports_vision, metadata_source FROM ai_models WHERE id = 1`).Scan(&legacy).Error)
		require.Equal(t, models.AIModel{MetadataSource: "manual"}, legacy, "旂数据：可空规格为 NULL、图片输入关闭、来源 manual")

		require.NoError(t, tx.Exec(`UPDATE ai_models SET display_name = 'chat', context_window = 4096,
			max_output_tokens = 512, supports_vision = TRUE, metadata_source = 'models_dev' WHERE id = 1`).Error)
		require.NoError(t, up(tx), "重复执行幂等")
		var kept bool
		require.NoError(t, tx.Raw(`SELECT display_name = 'chat' AND context_window = 4096
			AND max_output_tokens = 512 AND supports_vision AND metadata_source = 'models_dev'
			FROM ai_models WHERE id = 1`).Scan(&kept).Error)
		require.True(t, kept)
	})

	// 真实库的路径：AutoMigrate 先按 model tag 建出可空列并留有 NULL，迁移要回填并落 NOT NULL。
	t.Run("postgres materializes not null on nullable columns", func(t *testing.T) {
		tx := begin(t)
		require.NoError(t, tx.Exec(`ALTER TABLE ai_models
			ALTER COLUMN supports_vision DROP NOT NULL,
			ALTER COLUMN metadata_source DROP NOT NULL`).Error)
		var id int
		require.NoError(t, tx.Raw(`INSERT INTO ai_models (vendor_id, name, enabled, supports_vision, metadata_source)
			VALUES (0, 'migration-test-null', false, NULL, NULL) RETURNING id`).Row().Scan(&id))

		require.NoError(t, up(tx))

		var backfilled models.AIModel
		require.NoError(t, tx.Raw("SELECT supports_vision, metadata_source FROM ai_models WHERE id = ?", id).Scan(&backfilled).Error)
		require.False(t, backfilled.SupportsVision, "NULL 回填为 false")
		require.Equal(t, "manual", backfilled.MetadataSource, "NULL 回填为 manual")

		// 只读查系统目录：在同一事务里故意撞 NOT NULL 会让整个事务作废，后续语句都执行不了。
		isNotNull := func(column string) bool {
			t.Helper()
			var nullable string
			require.NoError(t, tx.Raw(`SELECT is_nullable FROM information_schema.columns
				WHERE table_schema = 'public' AND table_name = 'ai_models' AND column_name = ?`, column).Row().Scan(&nullable))
			return nullable == "NO"
		}
		require.True(t, isNotNull("metadata_source"), "metadata_source 应为 NOT NULL")
		require.True(t, isNotNull("supports_vision"), "supports_vision 应为 NOT NULL")

		var defaults models.AIModel
		require.NoError(t, tx.Raw(`INSERT INTO ai_models (vendor_id, name, enabled)
			VALUES (0, 'migration-test-defaults', false) RETURNING supports_vision, metadata_source`).Scan(&defaults).Error)
		require.False(t, defaults.SupportsVision, "省略两列时走列默认值")
		require.Equal(t, "manual", defaults.MetadataSource)

		require.NoError(t, up(tx), "约束已就位时重复执行幂等")
		var defaulted models.AIModel
		require.NoError(t, tx.Raw("SELECT supports_vision, metadata_source FROM ai_models WHERE id = ?", id).Scan(&defaulted).Error)
		require.Equal(t, backfilled, defaulted)
	})
}
