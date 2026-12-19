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

func tableExistsPG(t *testing.T, db *gorm.DB, table string) bool {
	t.Helper()
	var exists bool
	require.NoError(t, db.Raw(`SELECT to_regclass('public.' || ?) IS NOT NULL`, table).Row().Scan(&exists))
	return exists
}

// TestRetireOtelTracingMigration exercises migration 20261216_0001
// (retire-otel-tracing D2/D2b): one idempotent DROP TABLE IF EXISTS otel_spans
// and the four-part Description (动作 | 对象 | 原因 | 回退).
func TestRetireOtelTracingMigration(t *testing.T) {
	var migration database.Migration
	found := false
	for _, candidate := range database.ExportedPostgresMigrations() {
		if candidate.Version == "20261216_0001" {
			migration = candidate
			found = true
		}
	}
	require.True(t, found, "migration 20261216_0001 (drop otel_spans) must be registered")
	require.Nil(t, migration.Down, "删表迁移不可逆，Down 留空")

	// D2b 四段格式：动作 | 对象 | 原因 | 回退。
	parts := strings.Split(migration.Description, "|")
	require.Len(t, parts, 4, "description must have four segments (动作 | 对象 | 原因 | 回退), got %q", migration.Description)
	require.Contains(t, parts[0], "drop-table")
	require.Contains(t, parts[1], "otel_spans")
	require.Contains(t, parts[2], "原因")
	require.Contains(t, parts[3], "回退")

	up := migration.Up

	t.Run("drops existing table", func(t *testing.T) {
		db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.NoError(t, db.Exec(`CREATE TABLE otel_spans (id INTEGER PRIMARY KEY)`).Error)
		require.True(t, db.Migrator().HasTable("otel_spans"))

		require.NoError(t, up(db))
		require.False(t, db.Migrator().HasTable("otel_spans"), "otel_spans must be gone after the migration")
	})

	t.Run("idempotent when table is absent", func(t *testing.T) {
		db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		require.NoError(t, err)
		require.False(t, db.Migrator().HasTable("otel_spans"))

		require.NoError(t, up(db), "absent table must not error (DROP TABLE IF EXISTS)")
		require.NoError(t, up(db), "re-running must stay a no-op")
	})

	// Postgres case runs inside a transaction on the throwaway test container and
	// rolls back, so the shared golden schema is left untouched. Docker required;
	// skipped under -short.
	t.Run("postgres drops table and reruns cleanly", func(t *testing.T) {
		if testing.Short() {
			t.Skip("requires Postgres (testcontainers)")
		}
		tx := testutil.SetupTestDB(t).Begin()
		require.NoError(t, tx.Error)
		t.Cleanup(func() { tx.Rollback() })

		require.NoError(t, tx.Exec(`CREATE TABLE otel_spans (id BIGSERIAL PRIMARY KEY, trace_id CHAR(32) NOT NULL)`).Error)
		require.True(t, tableExistsPG(t, tx, "otel_spans"))

		require.NoError(t, up(tx))
		require.False(t, tableExistsPG(t, tx, "otel_spans"))

		require.NoError(t, up(tx), "second run on a database without otel_spans must not error")
	})
}

// TestRetireOtelTracingMigrationChainIdempotent covers task 3.2: the full
// migration chain drops an existing otel_spans table, and replaying the chain
// on a database that no longer has the table does not error while still
// recording the version. Runs on the isolated testcontainer; skipped under
// -short.
func TestRetireOtelTracingMigrationChainIdempotent(t *testing.T) {
	if testing.Short() {
		t.Skip("requires Postgres (testcontainers)")
	}
	db := testutil.SetupTestDB(t)

	applied := func() bool {
		var n int64
		require.NoError(t, db.Raw(`SELECT count(*) FROM schema_migrations WHERE version = '20261216_0001'`).Scan(&n).Error)
		return n > 0
	}
	inPgTables := func() bool {
		var found bool
		require.NoError(t, db.Raw(`SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'otel_spans')`).Scan(&found).Error)
		return found
	}
	// Restore the golden post-migration state regardless of where this test stops.
	t.Cleanup(func() {
		_ = db.Exec(`DROP TABLE IF EXISTS otel_spans`).Error
		_ = db.Exec(`INSERT INTO schema_migrations (version, driver) VALUES ('20261216_0001', 'postgres') ON CONFLICT DO NOTHING`).Error
	})

	// Old database: otel_spans still exists and the version is not recorded yet.
	require.NoError(t, db.Exec(`CREATE TABLE IF NOT EXISTS otel_spans (id BIGSERIAL PRIMARY KEY)`).Error)
	require.NoError(t, db.Exec(`DELETE FROM schema_migrations WHERE version = '20261216_0001'`).Error)
	require.True(t, tableExistsPG(t, db, "otel_spans"))
	t.Logf("before chain run: pg_tables 含 otel_spans = %v", inPgTables())

	// First chain run: DROP executes, table is gone, version recorded.
	require.NoError(t, database.RunMigrations(db))
	require.False(t, tableExistsPG(t, db, "otel_spans"))
	t.Logf("after first chain run: pg_tables 含 otel_spans = %v, version recorded = %v", inPgTables(), applied())
	require.True(t, applied())

	// Second chain run on a database without the table: replay the version (delete
	// the record so the Up closure really executes) — must not error and must
	// record the version again.
	require.NoError(t, db.Exec(`DELETE FROM schema_migrations WHERE version = '20261216_0001'`).Error)
	require.NoError(t, database.RunMigrations(db))
	require.False(t, tableExistsPG(t, db, "otel_spans"))
	t.Logf("after second chain run: pg_tables 含 otel_spans = %v, version recorded = %v", inPgTables(), applied())
	require.True(t, applied())
}
