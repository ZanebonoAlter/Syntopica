package board

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
)

func setupAuxHitsBackfillDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:aux-hits-%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.SemanticLabel{}, &tagmodels.TopicTagSemanticLabel{}, &tagmodels.BoardComposition{}, &tagmodels.TopicTagBoardLabel{}))
	for _, ddl := range []string{
		`CREATE TABLE ai_settings (key TEXT, value TEXT)`,
		`INSERT INTO semantic_labels (id,label,label_type,status,embedding) VALUES (20,'board','board','active',NULL),(2,'aux','auxiliary','active','[1,0]'),(3,'board aux','auxiliary','active','[1,0]'),(4,'other','auxiliary','active','[0,1]')`,
		`INSERT INTO board_composition (board_id,auxiliary_label_id) VALUES (20,3)`,
	} {
		require.NoError(t, db.Exec(ddl).Error)
	}
	return db
}

func TestBackfillAuxHitsIdempotent(t *testing.T) {
	db := setupAuxHitsBackfillDB(t)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_semantic_labels (topic_tag_id,semantic_label_id) VALUES (10,2),(10,4),(11,4)`).Error)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_board_labels (topic_tag_id,semantic_board_id,score,match_reason,direction_mismatch,aux_hits) VALUES (10,20,0.9,'max_sim',0,0),(11,20,0.9,'weighted',0,0)`).Error)
	svc := &SemanticBoardMatchingService{db: db, cache: packageBoardCache}
	result, err := svc.BackfillAuxHits(context.Background(), 100)
	require.NoError(t, err)
	require.Equal(t, BackfillAuxHitsResult{Updated: 2, Remaining: 0}, result)
	var rows []tagmodels.TopicTagBoardLabel
	require.NoError(t, db.Order("topic_tag_id").Find(&rows).Error)
	require.Len(t, rows, 2)
	require.Equal(t, 1, rows[0].AuxHits)
	require.Equal(t, 0, rows[1].AuxHits)
	for _, row := range rows {
		require.True(t, row.AuxHitsBackfilled)
	}

	result, err = svc.BackfillAuxHits(context.Background(), 100)
	require.NoError(t, err)
	require.Equal(t, BackfillAuxHitsResult{}, result, "true-zero row must not be recomputed")
}

func TestBackfillAuxHitsProcessesEveryBatch(t *testing.T) {
	db := setupAuxHitsBackfillDB(t)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_semantic_labels (topic_tag_id,semantic_label_id) VALUES (10,2),(10,4),(11,2),(11,4),(12,2),(12,4)`).Error)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_board_labels (topic_tag_id,semantic_board_id,score,match_reason,direction_mismatch,aux_hits) VALUES (10,20,0.9,'max_sim',0,0),(11,20,0.9,'weighted',0,0),(12,20,0.9,'direct_hit',0,0)`).Error)
	svc := &SemanticBoardMatchingService{db: db, cache: packageBoardCache}
	for i, remaining := range []int{2, 1, 0} {
		result, err := svc.BackfillAuxHits(context.Background(), 1)
		require.NoError(t, err)
		require.Equal(t, 1, result.Updated, "batch %d", i+1)
		require.Equal(t, remaining, result.Remaining, "batch %d", i+1)
	}
	result, err := svc.BackfillAuxHits(context.Background(), 1)
	require.NoError(t, err)
	require.Equal(t, BackfillAuxHitsResult{}, result)
	var rows []tagmodels.TopicTagBoardLabel
	require.NoError(t, db.Order("topic_tag_id").Find(&rows).Error)
	require.Len(t, rows, 3)
	for _, row := range rows {
		require.Equal(t, 1, row.AuxHits, "direct_hit must use cosine hits too")
		require.True(t, row.AuxHitsBackfilled)
	}
}

func TestBackfillAuxHitsCompositeKeepsZero(t *testing.T) {
	db := setupAuxHitsBackfillDB(t)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_semantic_labels (topic_tag_id,semantic_label_id) VALUES (10,2)`).Error)
	require.NoError(t, db.Exec(`INSERT INTO topic_tag_board_labels (topic_tag_id,semantic_board_id,score,match_reason,direction_mismatch,aux_hits) VALUES (10,20,1.0,'composite_hit',0,0)`).Error)
	svc := &SemanticBoardMatchingService{db: db, cache: packageBoardCache}
	result, err := svc.BackfillAuxHits(context.Background(), 100)
	require.NoError(t, err)
	require.Equal(t, BackfillAuxHitsResult{Updated: 1}, result)
	var row tagmodels.TopicTagBoardLabel
	require.NoError(t, db.First(&row).Error)
	require.Zero(t, row.AuxHits)
	require.True(t, row.AuxHitsBackfilled)
}
