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

func TestLaneSubjectEvidenceMigrationUpAndDown(t *testing.T) {
	db := testutil.SetupTestDB(t)
	var migration database.Migration
	for _, candidate := range database.ExportedPostgresMigrations() {
		if candidate.Version == "20261204_0001" {
			migration = candidate
			break
		}
	}
	require.NotNil(t, migration.Up)
	require.NotNil(t, migration.Down)
	const setting = "persistent_topic_lane_subject_threshold"
	rollback := errors.New("roll back migration fixture")

	for _, populated := range []bool{false, true} {
		name := "empty tables"
		if populated {
			name = "legacy rows"
		}
		t.Run(name, func(t *testing.T) {
			err := db.Transaction(func(tx *gorm.DB) error {
				require.NoError(t, migration.Down(tx))
				if populated {
					require.NoError(t, tx.Exec(`INSERT INTO board_persistent_topics
						(semantic_board_id, label, first_seen_date, last_seen_date, hit_count)
						VALUES (987702, 'legacy subject lane', CURRENT_DATE, CURRENT_DATE, 5)`).Error)
					require.NoError(t, tx.Exec(`INSERT INTO daily_report_sections (report_id, cluster_label)
						VALUES (987702, 'legacy subject section')`).Error)
				}
				require.NoError(t, migration.Up(tx))
				for _, c := range []struct{ table, column string }{
					{"board_persistent_topics", "subject_terms"},
					{"board_persistent_topics", "subject_aliases"},
					{"daily_report_sections", "lane_membership_evidence"},
				} {
					dataType, nullable := columnMeta(t, tx, c.table, c.column)
					require.Equal(t, "jsonb", dataType)
					require.Equal(t, "YES", nullable)
				}
				var value string
				require.NoError(t, tx.Raw(`SELECT value FROM ai_settings WHERE key = ?`, setting).Row().Scan(&value))
				require.Equal(t, "0.4", value)
				require.NoError(t, tx.Exec(`UPDATE ai_settings SET value = '0.6' WHERE key = ?`, setting).Error)
				require.NoError(t, migration.Up(tx))
				require.NoError(t, tx.Raw(`SELECT value FROM ai_settings WHERE key = ?`, setting).Row().Scan(&value))
				require.Equal(t, "0.6", value, "migration replay must not overwrite online tuning")
				if populated {
					var laneUnchanged, sectionUnchanged bool
					require.NoError(t, tx.Raw(`SELECT hit_count = 5 AND subject_terms IS NULL AND subject_aliases IS NULL
						FROM board_persistent_topics WHERE label = 'legacy subject lane'`).Row().Scan(&laneUnchanged))
					require.NoError(t, tx.Raw(`SELECT lane_membership_evidence IS NULL FROM daily_report_sections
						WHERE cluster_label = 'legacy subject section'`).Row().Scan(&sectionUnchanged))
					require.True(t, laneUnchanged)
					require.True(t, sectionUnchanged)
				}
				require.NoError(t, migration.Down(tx))
				require.Zero(t, countColumns(t, tx, "board_persistent_topics", "subject_terms"))
				require.Zero(t, countColumns(t, tx, "board_persistent_topics", "subject_aliases"))
				require.Zero(t, countColumns(t, tx, "daily_report_sections", "lane_membership_evidence"))
				var count int
				require.NoError(t, tx.Raw(`SELECT count(*) FROM ai_settings WHERE key = ?`, setting).Row().Scan(&count))
				require.Zero(t, count)
				if populated {
					require.NoError(t, tx.Raw(`SELECT hit_count FROM board_persistent_topics
						WHERE label = 'legacy subject lane'`).Row().Scan(&count))
					require.Equal(t, 5, count)
					require.NoError(t, tx.Raw(`SELECT count(*) FROM daily_report_sections
						WHERE cluster_label = 'legacy subject section'`).Row().Scan(&count))
					require.Equal(t, 1, count)
				}
				return rollback
			})
			require.ErrorIs(t, err, rollback)
		})
	}
}
