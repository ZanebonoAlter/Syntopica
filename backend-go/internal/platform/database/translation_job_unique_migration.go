package database

import (
	"fmt"

	"gorm.io/gorm"
)

// translationJobUniqueMigration implements 20261209_0001. It collapses any
// duplicate active translation jobs before creating the partial unique index
// that enforces "at most one pending/leased job per article".
//
// The merge keeps the lowest id, ORs force so a manual retry intent cannot be
// lost, and takes the latest non-empty reason. The operation is idempotent and
// skips non-postgres dialects, matching tagJobUniqueMigration.
func translationJobUniqueMigration() Migration {
	return Migration{
		Version:     "20261209_0001",
		Description: "add-feed-auto-translate: collapse duplicate active translation_jobs rows (keep the lowest id per article, merging force=OR / reason=latest non-empty into it) and add the partial unique index uq_translation_jobs_article_active ON translation_jobs (article_id) WHERE status IN ('pending','leased') so concurrent enqueues cannot double-insert (idempotent)",
		Up: func(db *gorm.DB) error {
			if db.Dialector == nil || db.Name() != "postgres" {
				return nil
			}
			if !tableExists(db, "translation_jobs") {
				return nil
			}
			if err := db.Exec(`
				WITH active AS (
					SELECT id, article_id, force, reason, updated_at
					FROM translation_jobs
					WHERE status IN ('pending', 'leased')
				),
				keep AS (
					SELECT article_id, MIN(id) AS keep_id
					FROM active
					GROUP BY article_id
				),
				merged AS (
					SELECT k.keep_id,
					       BOOL_OR(a.force) AS force,
					       (SELECT a2.reason FROM active a2
					         WHERE a2.article_id = k.article_id AND a2.reason <> ''
					         ORDER BY a2.updated_at DESC, a2.id DESC
					         LIMIT 1) AS reason
					FROM keep k
					JOIN active a ON a.article_id = k.article_id
					GROUP BY k.keep_id, k.article_id
				)
				UPDATE translation_jobs t
				SET force = m.force,
				    reason = COALESCE(m.reason, t.reason)
				FROM merged m
				WHERE t.id = m.keep_id`).Error; err != nil {
				return fmt.Errorf("merge duplicate active translation_jobs into the kept row: %w", err)
			}
			if err := db.Exec(`
				DELETE FROM translation_jobs
				WHERE status IN ('pending', 'leased')
				  AND id NOT IN (
					SELECT MIN(id) FROM translation_jobs
					WHERE status IN ('pending', 'leased')
					GROUP BY article_id
				  )`).Error; err != nil {
				return fmt.Errorf("collapse duplicate active translation_jobs: %w", err)
			}
			if err := db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_translation_jobs_article_active ON translation_jobs (article_id) WHERE status IN ('pending', 'leased')`).Error; err != nil {
				return fmt.Errorf("create uq_translation_jobs_article_active: %w", err)
			}
			return nil
		},
	}
}
