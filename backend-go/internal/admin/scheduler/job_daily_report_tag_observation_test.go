package scheduler

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/scheduler"
	"syntopica-backend/internal/platform/testutil"
	dailyreport "syntopica-backend/internal/topicgraph"
	"syntopica-backend/internal/topicgraph/repository"
)

func TestDailyReportTagRatesUsesReferenceTotalsAndRecentSections(t *testing.T) {
	db := testutil.SetupTestDB(t)
	previous := dailyreport.Repo
	dailyreport.Repo = repository.NewTopicGraphRepository(db)
	t.Cleanup(func() { dailyreport.Repo = previous })
	today := repository.NormalizeReportDate(time.Now())
	report := repository.BoardDailyReport{SemanticBoardID: 1, PeriodDate: today, Title: "tag observation", Status: "completed"}
	require.NoError(t, db.Create(&report).Error)
	require.NoError(t, db.Omit("embedding").Create(&repository.DailyReportSection{
		ReportID: report.ID, ClusterLabel: "dangling", ClusterTagIDs: repository.JSON(`[999999]`),
	}).Error)

	written := dailyReportWrittenTags{complete: true}
	written.add(&repository.WrittenSectionTags{References: 1, Dangling: 1})
	written.add(&repository.WrittenSectionTags{References: 3})
	result := map[string]interface{}{}
	observeDailyReportTagRates(t.Context(), today, written, result)
	require.Equal(t, 0.25, result["write_dangling_rate"], "divide run totals, not the average of report rates")
	require.Equal(t, 1.0, result["zero_tag_rate_7d"], "all referenced sections lack live tags")

	written.add(nil)
	result = map[string]interface{}{}
	observeDailyReportTagRates(t.Context(), today, written, result)
	require.NotContains(t, result, "write_dangling_rate", "do not publish a partial rate")
	require.Equal(t, 1.0, result["zero_tag_rate_7d"], "independent observations remain available")
}

func TestDailyReportJobSucceedsWhenRecentTagObservationFails(t *testing.T) {
	db := setupDailyReportJobTest(t) // No daily_report_sections table: the observation query fails.
	today := midnightLocal(time.Now())
	seedReportBoardsForDate(t, db, today, 11)
	stubDailyReportGeneration(t, db)
	generate := generateAndSaveReport
	generateAndSaveReport = func(ctx context.Context, boardID uint, date time.Time) (*repository.BoardDailyReport, error) {
		report, err := generate(ctx, boardID, date)
		if report != nil {
			report.WrittenSectionTags = &repository.WrittenSectionTags{References: 2, Dangling: 1}
		}
		return report, err
	}
	require.NoError(t, db.AutoMigrate(&scheduler.SchedulerTask{}))
	previousHealth, previousHeal := runPostReportBoardHealthCheckup, launchLifelineHealAsync
	runPostReportBoardHealthCheckup = runPostBackfillBoardHealthCheckup
	launchLifelineHealAsync = func() {}
	t.Cleanup(func() { runPostReportBoardHealthCheckup, launchLifelineHealAsync = previousHealth, previousHeal })

	job := scheduler.New(scheduler.Config{
		Name:        "daily_report",
		Job:         DailyReportJob(today),
		Persistence: scheduler.NewTaskPersistence("daily_report", "daily report"),
	})
	job.TriggerNow()
	var task scheduler.SchedulerTask
	require.NoError(t, db.Where("name = ?", "daily_report").First(&task).Error)
	require.EqualValues(t, 1, task.SuccessfulExecutions)
	var result map[string]interface{}
	require.NoError(t, json.Unmarshal([]byte(task.LastExecutionResult), &result))
	require.EqualValues(t, 1, result["report_count"])
	require.Equal(t, 0.5, result["write_dangling_rate"])
	require.NotContains(t, result, "zero_tag_rate_7d")
}
