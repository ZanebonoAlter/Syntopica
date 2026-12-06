package database

import "gorm.io/gorm"

func laneSubjectEvidenceMigration() Migration {
	return Migration{
		Version:     "20261204_0001",
		Description: "topic-lane-subject-evidence: nullable subject terms, aliases and section evidence; seed literal hit ratio threshold",
		Up: func(db *gorm.DB) error {
			if tableExists(db, "board_persistent_topics") {
				if err := withLockTimeout(db, "5s", func(tx *gorm.DB) error {
					return tx.Exec(`ALTER TABLE board_persistent_topics
						ADD COLUMN IF NOT EXISTS subject_terms jsonb,
						ADD COLUMN IF NOT EXISTS subject_aliases jsonb`).Error
				}); err != nil {
					return err
				}
			}
			if tableExists(db, "daily_report_sections") {
				if err := withLockTimeout(db, "5s", func(tx *gorm.DB) error {
					return tx.Exec(`ALTER TABLE daily_report_sections
						ADD COLUMN IF NOT EXISTS lane_membership_evidence jsonb`).Error
				}); err != nil {
					return err
				}
			}
			if tableExists(db, "ai_settings") {
				return db.Exec(`INSERT INTO ai_settings (key, value, description, created_at, updated_at)
					VALUES ('persistent_topic_lane_subject_threshold', '0.4',
						'Minimum literal subject tag ratio for configured report lanes', now(), now())
					ON CONFLICT (key) DO NOTHING`).Error
			}
			return nil
		},
		// Down drops only feature-owned data. Run within a transaction when
		// rolling back; AutoMigrate will recreate the columns on a new binary.
		Down: func(db *gorm.DB) error {
			if err := withLockTimeout(db, "5s", func(tx *gorm.DB) error {
				return tx.Exec(`ALTER TABLE IF EXISTS daily_report_sections
					DROP COLUMN IF EXISTS lane_membership_evidence`).Error
			}); err != nil {
				return err
			}
			if err := withLockTimeout(db, "5s", func(tx *gorm.DB) error {
				return tx.Exec(`ALTER TABLE IF EXISTS board_persistent_topics
					DROP COLUMN IF EXISTS subject_terms, DROP COLUMN IF EXISTS subject_aliases`).Error
			}); err != nil {
				return err
			}
			if tableExists(db, "ai_settings") {
				return db.Exec(`DELETE FROM ai_settings WHERE key = 'persistent_topic_lane_subject_threshold'`).Error
			}
			return nil
		},
	}
}
