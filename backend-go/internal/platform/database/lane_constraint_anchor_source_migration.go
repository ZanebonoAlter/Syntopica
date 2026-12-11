package database

import "gorm.io/gorm"

// laneConstraintAnchorSourceMigration records anchor provenance. Existing rows
// were all created by the bare-term path, so the schema default describes them
// accurately; no historical vector is recomputed or rewritten here.
func laneConstraintAnchorSourceMigration() Migration {
	return Migration{
		Version:     "20261205_0002",
		Description: "topic-lane-subject-evidence: record lane constraint anchor source and hint without backfilling vectors",
		Up: func(db *gorm.DB) error {
			if !tableExists(db, "board_persistent_topic_constraints") {
				return nil
			}
			return withLockTimeout(db, "5s", func(tx *gorm.DB) error {
				return tx.Exec(`ALTER TABLE board_persistent_topic_constraints
					ADD COLUMN IF NOT EXISTS anchor_source varchar(16) NOT NULL DEFAULT 'term',
					ADD COLUMN IF NOT EXISTS anchor_hint text`).Error
			})
		},
		Down: func(db *gorm.DB) error {
			return withLockTimeout(db, "5s", func(tx *gorm.DB) error {
				return tx.Exec(`ALTER TABLE IF EXISTS board_persistent_topic_constraints
					DROP COLUMN IF EXISTS anchor_hint, DROP COLUMN IF EXISTS anchor_source`).Error
			})
		},
	}
}
