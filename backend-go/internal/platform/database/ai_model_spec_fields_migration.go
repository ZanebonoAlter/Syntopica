package database

import (
	"fmt"

	"gorm.io/gorm"
)

// aiModelSpecFieldsMigration implements 20261214_0001
// (rework-ai-model-manager-and-nav-badges design D1/D2): three nullable spec
// columns plus supports_vision / metadata_source (NOT NULL DEFAULT) on ai_models.
//
// Startup runs AutoMigrate before versioned migrations, so on a live database
// these columns usually already exist — built from the model tags as nullable —
// and ADD COLUMN IF NOT EXISTS cannot add NOT NULL. The two NOT NULL columns are
// therefore finished with the standard "backfill NULLs → SET NOT NULL" helper,
// which no-ops once the constraint is in place. Existing values are never
// overwritten. Skips non-postgres dialects and no-ops when the table is absent.
func aiModelSpecFieldsMigration() Migration {
	return Migration{
		Version:     "20261214_0001",
		Description: "rework-ai-model-manager-and-nav-badges: add ai_models display_name / context_window / max_output_tokens / supports_vision / metadata_source, backfill then set NOT NULL on the latter two (idempotent)",
		Up: func(db *gorm.DB) error {
			if db.Dialector == nil || db.Name() != "postgres" || !tableExists(db, "ai_models") {
				return nil
			}
			if err := db.Exec(`ALTER TABLE ai_models
				ADD COLUMN IF NOT EXISTS display_name VARCHAR(200),
				ADD COLUMN IF NOT EXISTS context_window INTEGER,
				ADD COLUMN IF NOT EXISTS max_output_tokens INTEGER,
				ADD COLUMN IF NOT EXISTS supports_vision BOOLEAN NOT NULL DEFAULT FALSE,
				ADD COLUMN IF NOT EXISTS metadata_source VARCHAR(32) NOT NULL DEFAULT 'manual'`).Error; err != nil {
				return fmt.Errorf("add ai_models spec columns: %w", err)
			}
			for _, col := range [][2]string{{"supports_vision", "FALSE"}, {"metadata_source", "'manual'"}} {
				if err := ensureNotNullDefault(db, "ai_models", col[0], col[1]); err != nil {
					return err
				}
			}
			return nil
		},
		Down: nil,
	}
}
