package database

import (
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
)

// 守住 20261205_0001 的接线（add-home-pipeline-status-page task 1.2）：版本恰好注册
// 一次、排在当时的链尾 20261204_0001 之后、声明 RunOutsideTx=true（CREATE INDEX
// CONCURRENTLY 不能进事务块）。不依赖 Docker，归档门禁与净环境都能跑。
func TestArticlesCreatedAtIndexMigrationRegistered(t *testing.T) {
	version := "20261205_0001"
	count := 0
	for _, m := range postgresMigrations() {
		if m.Version == version {
			count++
			if !m.RunOutsideTx {
				t.Fatalf("migration %s must declare RunOutsideTx=true: CREATE INDEX CONCURRENTLY cannot run inside a transaction (SQLSTATE 25001)", version)
			}
		}
	}
	if count != 1 {
		t.Fatalf("migration %s registered %d times, want exactly 1", version, count)
	}
	if version <= "20261204_0001" {
		t.Fatalf("migration %s must sort after the previous chain tail 20261204_0001", version)
	}
}

// 方言守卫：sqlite 上 Up 是 no-op（不报错、不建索引），连跑两次同样不报错——
// 模型单测库由 AutoMigrate 建模、不带生产才有的索引。
func TestArticlesCreatedAtIndexMigrationSkipsNonPostgres(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:articles-created-at-index-guard?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&models.Feed{}, &models.Article{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	up := articlesCreatedAtIndexMigration().Up
	for i := 0; i < 2; i++ {
		if err := up(db); err != nil {
			t.Fatalf("Up on sqlite (run %d) must be a no-op, got error: %v", i+1, err)
		}
	}

	var count int64
	if err := db.Raw(`SELECT count(*) FROM sqlite_master WHERE type='index' AND name = 'idx_articles_created_at'`).Scan(&count).Error; err != nil {
		t.Fatalf("query sqlite_master: %v", err)
	}
	if count != 0 {
		t.Fatalf("index idx_articles_created_at must not be created on sqlite (dialect guard)")
	}
}
