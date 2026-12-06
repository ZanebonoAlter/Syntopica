package database_test

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
	_ "syntopica-backend/internal/topicgraph/repository"
)

func TestLaneConstraintAnchorSourceMigrationUpAndDown(t *testing.T) {
	db := testutil.SetupTestDB(t)
	var migration database.Migration
	for _, candidate := range database.ExportedPostgresMigrations() {
		if candidate.Version == "20261205_0002" {
			migration = candidate
			break
		}
	}
	require.NotNil(t, migration.Up)
	require.NotNil(t, migration.Down)
	rollback := errors.New("roll back anchor source migration fixture")

	err := db.Transaction(func(tx *gorm.DB) error {
		require.NoError(t, migration.Down(tx))
		require.NoError(t, tx.Exec(`INSERT INTO board_persistent_topics
			(semantic_board_id, label, first_seen_date, last_seen_date, hit_count)
			VALUES (987703, 'legacy anchor lane', CURRENT_DATE, CURRENT_DATE, 5)`).Error)
		require.NoError(t, tx.Exec(`INSERT INTO board_persistent_topic_constraints
			(topic_id, term, term_embedding, embedding_model)
			SELECT id, 'legacy term', '[1,0]'::vector, 'legacy-model'
			FROM board_persistent_topics WHERE label = 'legacy anchor lane'`).Error)
		require.NoError(t, migration.Up(tx))
		dataType, nullable := columnMeta(t, tx, "board_persistent_topic_constraints", "anchor_source")
		require.Equal(t, "character varying", dataType)
		require.Equal(t, "NO", nullable)
		var source, vector string
		var hint *string
		require.NoError(t, tx.Raw(`SELECT anchor_source, term_embedding::text, anchor_hint
			FROM board_persistent_topic_constraints WHERE term = 'legacy term'`).Row().Scan(&source, &vector, &hint))
		require.Equal(t, "term", source, "existing rows came from the bare-term path")
		require.Equal(t, "[1,0]", vector, "migration MUST NOT rewrite historical vectors")
		require.Nil(t, hint)
		require.NoError(t, migration.Up(tx), "migration replay is idempotent")
		require.NoError(t, migration.Down(tx))
		require.Zero(t, countColumns(t, tx, "board_persistent_topic_constraints", "anchor_source"))
		require.Zero(t, countColumns(t, tx, "board_persistent_topic_constraints", "anchor_hint"))
		return rollback
	})
	require.ErrorIs(t, err, rollback)
}
