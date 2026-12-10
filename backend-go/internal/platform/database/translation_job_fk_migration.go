package database

import (
	"fmt"

	"gorm.io/gorm"
)

// translationJobFKMigration implements 20261210_0001. The TranslationJob model
// declares `constraint:OnDelete:CASCADE`, but this project runs AutoMigrate with
// DisableForeignKeyConstraintWhenMigrating=true, so that tag is inert and the
// real database has no FK on translation_jobs.article_id — deleting an article
// leaves its translation jobs behind as orphans.
//
// It is a separate version instead of an edit to 20261209_0001 because that
// migration is already recorded in schema_migrations on existing databases:
// changing its body would never re-run.
//
// Orphan rows (any status) are removed first: ADD CONSTRAINT validates every
// existing row, and a job whose article is gone can never be claimed or
// completed — keeping them would only make the migration (and boot) fail.
// Idempotent (the DELETE is repeatable, the FK add is guarded by a pg_constraint
// existence probe). Skips non-postgres dialects and no-ops when the table is
// absent (models not registered on this build).
func translationJobFKMigration() Migration {
	return Migration{
		Version:     "20261210_0001",
		Description: "add-feed-auto-translate: delete orphan translation_jobs rows (article_id missing from articles, any status) then add fk_translation_jobs_article FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE — AutoMigrate cannot create it because foreign keys are globally disabled during migration (idempotent)",
		Up: func(db *gorm.DB) error {
			if db.Dialector == nil || db.Name() != "postgres" {
				return nil
			}
			if !tableExists(db, "translation_jobs") {
				return nil
			}

			// 1. 孤儿清理必须无条件执行，否则 ADD CONSTRAINT 校验存量行失败 →
			//    迁移报错 → 启动失败。引用已删文章的作业是垃圾数据，不套
			//    IsDestructiveAllowed 守卫（守卫按 db-migration-safety spec 只留给
			//    TRUNCATE/DROP）。
			if err := db.Exec(`DELETE FROM translation_jobs WHERE article_id NOT IN (SELECT id FROM articles)`).Error; err != nil {
				return fmt.Errorf("clean orphan translation_jobs: %w", err)
			}

			// 2. 补 FK ON DELETE CASCADE（幂等 pg_constraint 守卫）。ADD CONSTRAINT
			//    FOREIGN KEY 与 UNIQUE 同构（AccessExclusiveLock + 全表行校验），
			//    按 db-migration-execution spec「长锁 DDL」套 withLockTimeout 守卫。
			return withLockTimeout(db, "5s", func(tx *gorm.DB) error {
				if err := tx.Exec(`DO $$ BEGIN
						IF NOT EXISTS (
							SELECT 1 FROM pg_constraint WHERE conname = 'fk_translation_jobs_article'
						) THEN
							ALTER TABLE translation_jobs
								ADD CONSTRAINT fk_translation_jobs_article
								FOREIGN KEY (article_id) REFERENCES articles(id)
								ON DELETE CASCADE;
						END IF;
					END $$`).Error; err != nil {
					return fmt.Errorf("add fk_translation_jobs_article: %w", err)
				}
				return nil
			})
		},
	}
}
