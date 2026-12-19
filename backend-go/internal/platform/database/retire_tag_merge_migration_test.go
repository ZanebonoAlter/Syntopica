package database_test

import (
	"strings"
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
)

// TestRetireTagMergeMigration exercises migration 20261218_0001
// (retire-tag-merge D3): one idempotent migration dropping both retired
// tables and the four-part Description (动作 | 对象 | 原因 | 回退).
func TestRetireTagMergeMigration(t *testing.T) {
	var migration database.Migration
	found := false
	for _, candidate := range database.ExportedPostgresMigrations() {
		if candidate.Version == "20261218_0001" {
			migration = candidate
			found = true
		}
	}
	require.True(t, found, "migration 20261218_0001 (drop tag merge tables) must be registered")
	require.Nil(t, migration.Down, "删表迁移不可逆，Down 留空")

	// D2b 四段格式：动作 | 对象 | 原因 | 回退。
	parts := strings.Split(migration.Description, "|")
	require.Len(t, parts, 4, "description must have four segments (动作 | 对象 | 原因 | 回退), got %q", migration.Description)
	require.Contains(t, parts[0], "drop-table")
	require.Contains(t, parts[1], "tag_merge_suggestions")
	require.Contains(t, parts[1], "merge_reembedding_queues")
	require.Contains(t, parts[2], "原因")
	require.Contains(t, parts[3], "回退")

	up := migration.Up

	t.Run("drops existing tables", func(t *testing.T) {
		db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.NoError(t, db.Exec(`CREATE TABLE tag_merge_suggestions (id INTEGER PRIMARY KEY)`).Error)
		require.NoError(t, db.Exec(`CREATE TABLE merge_reembedding_queues (id INTEGER PRIMARY KEY)`).Error)
		require.True(t, db.Migrator().HasTable("tag_merge_suggestions"))
		require.True(t, db.Migrator().HasTable("merge_reembedding_queues"))

		require.NoError(t, up(db))
		require.False(t, db.Migrator().HasTable("tag_merge_suggestions"), "tag_merge_suggestions must be gone after the migration")
		require.False(t, db.Migrator().HasTable("merge_reembedding_queues"), "merge_reembedding_queues must be gone after the migration")
	})

	t.Run("idempotent when tables are absent", func(t *testing.T) {
		db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.False(t, db.Migrator().HasTable("tag_merge_suggestions"))
		require.False(t, db.Migrator().HasTable("merge_reembedding_queues"))

		require.NoError(t, up(db), "absent tables must not error (DROP TABLE IF EXISTS)")
		require.NoError(t, up(db), "re-running must stay a no-op")
	})

	// Postgres case runs inside a transaction on the throwaway test container and
	// rolls back, so the shared golden schema is left untouched. Docker required;
	// skipped under -short.
	t.Run("postgres drops tables and reruns cleanly", func(t *testing.T) {
		if testing.Short() {
			t.Skip("requires Postgres (testcontainers)")
		}
		tx := testutil.SetupTestDB(t).Begin()
		require.NoError(t, tx.Error)
		t.Cleanup(func() { tx.Rollback() })

		require.NoError(t, tx.Exec(`CREATE TABLE tag_merge_suggestions (id BIGSERIAL PRIMARY KEY, new_label TEXT NOT NULL)`).Error)
		require.NoError(t, tx.Exec(`CREATE TABLE merge_reembedding_queues (id BIGSERIAL PRIMARY KEY, status TEXT NOT NULL)`).Error)
		require.True(t, tableExistsPG(t, tx, "tag_merge_suggestions"))
		require.True(t, tableExistsPG(t, tx, "merge_reembedding_queues"))

		require.NoError(t, up(tx))
		require.False(t, tableExistsPG(t, tx, "tag_merge_suggestions"))
		require.False(t, tableExistsPG(t, tx, "merge_reembedding_queues"))

		require.NoError(t, up(tx), "second run on a database without the tables must not error")
	})
}

// TestRetireTagMergeMigrationChainIdempotent covers the full migration chain:
// it drops existing retired tables and replaying the chain on a database that
// no longer has them does not error while still recording the version. Runs
// on the isolated testcontainer; skipped under -short.
func TestRetireTagMergeMigrationChainIdempotent(t *testing.T) {
	if testing.Short() {
		t.Skip("requires Postgres (testcontainers)")
	}
	db := testutil.SetupTestDB(t)

	applied := func() bool {
		var n int64
		require.NoError(t, db.Raw(`SELECT count(*) FROM schema_migrations WHERE version = '20261218_0001'`).Scan(&n).Error)
		return n > 0
	}
	inPgTables := func(table string) bool {
		var found bool
		require.NoError(t, db.Raw(`SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = ?)`, table).Scan(&found).Error)
		return found
	}
	// Restore the golden post-migration state regardless of where this test stops.
	t.Cleanup(func() {
		_ = db.Exec(`DROP TABLE IF EXISTS tag_merge_suggestions`).Error
		_ = db.Exec(`DROP TABLE IF EXISTS merge_reembedding_queues`).Error
		_ = db.Exec(`INSERT INTO schema_migrations (version, driver) VALUES ('20261218_0001', 'postgres') ON CONFLICT DO NOTHING`).Error
	})
	// Old database: tables still exist and the version is not recorded yet.
	require.NoError(t, db.Exec(`CREATE TABLE IF NOT EXISTS tag_merge_suggestions (id BIGSERIAL PRIMARY KEY)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE IF NOT EXISTS merge_reembedding_queues (id BIGSERIAL PRIMARY KEY)`).Error)
	require.NoError(t, db.Exec(`DELETE FROM schema_migrations WHERE version = '20261218_0001'`).Error)
	require.True(t, tableExistsPG(t, db, "tag_merge_suggestions"))
	require.True(t, tableExistsPG(t, db, "merge_reembedding_queues"))

	require.NoError(t, database.RunMigrations(db))
	require.False(t, tableExistsPG(t, db, "tag_merge_suggestions"))
	require.False(t, tableExistsPG(t, db, "merge_reembedding_queues"))
	require.False(t, inPgTables("tag_merge_suggestions"))
	require.True(t, applied())

	// Second chain run on a database without the tables: replay the version
	// (delete the record so the Up closure really executes) — must not error
	// and must record the version again.
	require.NoError(t, db.Exec(`DELETE FROM schema_migrations WHERE version = '20261218_0001'`).Error)
	require.NoError(t, database.RunMigrations(db))
	require.False(t, tableExistsPG(t, db, "tag_merge_suggestions"))
	require.False(t, tableExistsPG(t, db, "merge_reembedding_queues"))
	require.True(t, applied())
}
