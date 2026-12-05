package database_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"

	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
)

// TestArticlesCreatedAtIndexMigration_PostgresValidIndexIsNoOp 在一次性 testcontainer 上
// 守住 20261205_0001（add-home-pipeline-status-page task 1.2）：真实迁移路径
// （RunMigrations → RunOutsideTx）已把它记进 schema_migrations；重跑时已有 VALID
// 索引必须只做检查，不执行 DROP/CREATE。需要 Docker，-short 下跳过。
func TestArticlesCreatedAtIndexMigration_PostgresValidIndexIsNoOp(t *testing.T) {
	db := testutil.SetupTestDB(t)
	up := findArticlesCreatedAtIndexMigration(t)

	var recorded int64
	require.NoError(t, db.Raw(`SELECT count(*) FROM schema_migrations WHERE version = '20261205_0001'`).Scan(&recorded).Error)
	require.Equal(t, int64(1), recorded, "golden schema must have applied 20261205_0001 through the outside-tx path")
	requireArticlesCreatedAtIndexValid(t, db)

	statements := captureIndexMigrationSQL(t, db)
	require.NoError(t, up(db), "re-running Up with a VALID index must be a no-op")
	require.NotEmpty(t, *statements, "the migration must inspect the existing index")
	require.Contains(t, strings.ToUpper(strings.Join(*statements, " ")), "PG_INDEX")
	for _, statement := range *statements {
		upper := strings.ToUpper(strings.TrimSpace(statement))
		require.False(t, strings.HasPrefix(upper, "DROP INDEX"), "must not drop a VALID index: %s", statement)
		require.False(t, strings.HasPrefix(upper, "CREATE INDEX"), "must not rebuild a VALID index: %s", statement)
	}
	requireArticlesCreatedAtIndexValid(t, db)
}

// TestArticlesCreatedAtIndexMigration_PostgresRebuildsInvalidIndex 用重复 created_at
// 让 CREATE UNIQUE INDEX CONCURRENTLY 真实失败并留下 INVALID 同名索引，再验证 Up
// 会删除残索引并重建为 VALID 的普通 articles(created_at) 索引。
func TestArticlesCreatedAtIndexMigration_PostgresRebuildsInvalidIndex(t *testing.T) {
	db := testutil.SetupTestDB(t)
	up := findArticlesCreatedAtIndexMigration(t)

	require.NoError(t, db.Exec(`DROP INDEX IF EXISTS idx_articles_created_at`).Error)
	feed := models.Feed{Title: "index-migration", URL: "https://example.com/index-migration.xml"}
	require.NoError(t, db.Create(&feed).Error)
	createdAt := time.Now().Add(-time.Hour)
	require.NoError(t, db.Create(&[]models.Article{
		{FeedID: feed.ID, Title: "a", Link: "https://example.com/index-migration/a", CreatedAt: createdAt},
		{FeedID: feed.ID, Title: "b", Link: "https://example.com/index-migration/b", CreatedAt: createdAt},
	}).Error)
	require.Error(t, db.Exec(`CREATE UNIQUE INDEX CONCURRENTLY idx_articles_created_at ON articles (created_at)`).Error,
		"duplicate created_at must leave an INVALID concurrent index")
	requireArticlesCreatedAtIndexValid(t, db, false)

	statements := captureIndexMigrationSQL(t, db)
	require.NoError(t, up(db), "Up must replace an INVALID leftover index")
	require.True(t, containsIndexDDL(*statements, "DROP INDEX"), "an INVALID index must be dropped before rebuilding")
	require.True(t, containsIndexDDL(*statements, "CREATE INDEX CONCURRENTLY"), "an INVALID index must be rebuilt concurrently")
	requireArticlesCreatedAtIndexValid(t, db)

	var indexDef string
	require.NoError(t, db.Raw(
		`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_articles_created_at'`,
	).Row().Scan(&indexDef))
	require.Contains(t, indexDef, "articles USING btree (created_at)", "index must be on articles(created_at), got: %s", indexDef)
	require.NotContains(t, indexDef, "UNIQUE", "the rebuilt index must be the migration's ordinary index")
}

func captureIndexMigrationSQL(t *testing.T, db *gorm.DB) *[]string {
	t.Helper()
	var statements []string
	const callbackName = "test:capture_articles_created_at_index_migration_sql"
	capture := func(tx *gorm.DB) {
		statements = append(statements, tx.Statement.SQL.String())
	}
	db.Callback().Query().Before("gorm:query").Register(callbackName, capture)
	db.Callback().Row().Before("gorm:row").Register(callbackName, capture)
	db.Callback().Raw().Before("gorm:raw").Register(callbackName, capture)
	t.Cleanup(func() {
		db.Callback().Query().Remove(callbackName)
		db.Callback().Row().Remove(callbackName)
		db.Callback().Raw().Remove(callbackName)
	})
	return &statements
}

func containsIndexDDL(statements []string, prefix string) bool {
	for _, statement := range statements {
		if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(statement)), prefix) {
			return true
		}
	}
	return false
}

func requireArticlesCreatedAtIndexValid(t *testing.T, db *gorm.DB, want ...bool) {
	t.Helper()
	expected := true
	if len(want) > 0 {
		expected = want[0]
	}
	var valid bool
	require.NoError(t, db.Raw(
		`SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname = 'idx_articles_created_at'`,
	).Row().Scan(&valid))
	require.Equal(t, expected, valid, "idx_articles_created_at indisvalid must be %t", expected)
}

func findArticlesCreatedAtIndexMigration(t *testing.T) func(*gorm.DB) error {
	t.Helper()
	for _, m := range database.ExportedPostgresMigrations() {
		if m.Version == "20261205_0001" {
			return m.Up
		}
	}
	t.Fatal("migration 20261205_0001 (idx_articles_created_at) must be registered in postgresMigrations()")
	return nil
}
