package database

import (
	"database/sql"
	"errors"
	"fmt"

	"gorm.io/gorm"
)

// articlesCreatedAtIndexMigration 实现 20261205_0001（add-home-pipeline-status-page
// task 1.2）：articles(created_at) 普通索引 idx_articles_created_at，供
// GET /api/feeds/ingest-stats 的时间窗聚合（created_at >= cutoff GROUP BY feed_id）
// 走索引范围扫描而不是全表扫。
//
// RunOutsideTx=true：CREATE INDEX CONCURRENTLY 不能进事务块（SQLSTATE 25001，
// code-style「迁移编写规范」的唯一出路），而 articles 是大表（≈85k 行且持续增长），
// 普通 CREATE INDEX 会拿 ShareLock 阻塞写入。事务外 Up 失败不记录版本、下次启动
// 重试；CONCURRENTLY 中途失败会留下 INVALID 索引。Up 先检查同名索引：已 VALID
// 就直接跳过，只有不存在或 INVALID 时才 DROP 后重建，避免重跑时把可用索引删掉。
//
// 非 postgres 方言（sqlite 模型单测）直接跳过：sqlite 测试库由 AutoMigrate 建模、
// 不走版本迁移。
func articlesCreatedAtIndexMigration() Migration {
	return Migration{
		Version:      "20261205_0001",
		Description:  "add-home-pipeline-status-page: CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_articles_created_at ON articles (created_at) for the ingest-stats time-window aggregate; drops a leftover INVALID index first (idempotent, runs outside a transaction)",
		RunOutsideTx: true,
		Up: func(db *gorm.DB) error {
			if db.Dialector == nil || db.Name() != "postgres" {
				return nil
			}
			if !tableExists(db, "articles") {
				return nil
			}
			// to_regclass 与未限定 schema 名的 DROP/CREATE 使用同一套 search_path。
			// 已 VALID 的同名索引保持原样；CONCURRENTLY 失败留下的 INVALID 索引
			// 不能靠 IF NOT EXISTS 修复，必须删除后重建。
			var valid bool
			err := db.Raw(`SELECT i.indisvalid FROM pg_index i WHERE i.indexrelid = to_regclass('idx_articles_created_at')`).Row().Scan(&valid)
			if err == nil && valid {
				return nil
			}
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("inspect idx_articles_created_at: %w", err)
			}
			if err := db.Exec(`DROP INDEX IF EXISTS idx_articles_created_at`).Error; err != nil {
				return fmt.Errorf("drop stale idx_articles_created_at: %w", err)
			}
			if err := db.Exec(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_articles_created_at ON articles (created_at)`).Error; err != nil {
				return fmt.Errorf("create idx_articles_created_at: %w", err)
			}
			return nil
		},
	}
}
