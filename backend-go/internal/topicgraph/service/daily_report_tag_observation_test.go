package service

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/topicgraph/repository"
)

func TestGenerateAndSaveReportKeepsSectionsWithUnresolvableTags(t *testing.T) {
	db := testutil.SetupTestDB(t)
	previousRepo, previousGenerate, previousSpawn := repository.Repo, generateDailyReportFn, spawnLaneSnapshotSettlement
	repository.InitRepository(db)
	spawnLaneSnapshotSettlement = func(uint) {}
	t.Cleanup(SetKeyEventRecommendationSpawnForTest(func(uint, uint, string) {}))
	t.Cleanup(func() {
		repository.Repo, generateDailyReportFn, spawnLaneSnapshotSettlement = previousRepo, previousGenerate, previousSpawn
	})
	board := seedBoard(t, db)
	day := repository.NormalizeReportDate(time.Now()).AddDate(0, 0, -8)
	generateDailyReportFn = func(_ context.Context, boardID uint, date time.Time) (*repository.BoardDailyReport, []repository.DailyReportSection, [][]repository.DailyReportThread, error) {
		return &repository.BoardDailyReport{SemanticBoardID: boardID, PeriodDate: date, Status: "completed"},
			[]repository.DailyReportSection{{ClusterLabel: "历史段落", ClusterTagIDs: repository.JSON(`[999999]`)}},
			[][]repository.DailyReportThread{nil}, nil
	}

	report, err := GenerateAndSaveReport(t.Context(), board, day)
	require.NoError(t, err)
	require.NotNil(t, report)
	require.Equal(t, &repository.WrittenSectionTags{References: 1, Dangling: 1}, report.WrittenSectionTags)
	var saved []repository.DailyReportSection
	require.NoError(t, db.Where("report_id = ?", report.ID).Find(&saved).Error)
	require.Len(t, saved, 1)
	require.Equal(t, "历史段落", saved[0].ClusterLabel)
	resolved, err := repository.Repo.ResolveSectionValidTagIDs([]uint{saved[0].ID})
	require.NoError(t, err)
	require.Empty(t, resolved[saved[0].ID], "no live tags means no evidence, not grounds to drop the section")
}
