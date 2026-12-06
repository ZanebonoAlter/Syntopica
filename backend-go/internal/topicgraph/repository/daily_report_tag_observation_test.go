package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/testutil"
)

func TestDailyReportTagObservationUsesSnapshotReferencesAndRecentDates(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repo := NewTopicGraphRepository(db)
	day := NormalizeReportDate(time.Now())
	board := seedTestBoard(t, db)
	topic := seedConstraintTopic(t, db, board, "tag observation", TopicStatusActive, 1)
	live := seedTestTopicTag(t, db, "live observation tag", "active")
	const missing = 999999

	today := seedTestReport(t, db, board, day)
	mixed := seedTestSectionWithTopic(t, db, today, "mixed", topic.ID, live, missing)
	empty := seedTestSectionWithTopic(t, db, today, "no references", topic.ID)
	threadOnlyID := seedTestSectionWithTopic(t, db, today, "reference in thread only", topic.ID)
	thread := DailyReportThread{ReportID: today, SectionID: threadOnlyID, Title: "thread", TagIDs: JSON(`[999999]`)}
	require.NoError(t, db.Omit("embedding").Create(&thread).Error)
	firstDay := seedTestReport(t, db, board, day.AddDate(0, 0, -6))
	dangling := seedTestSectionWithTopic(t, db, firstDay, "all missing", topic.ID, missing)
	old := seedTestReport(t, db, board, day.AddDate(0, 0, -7))
	seedTestSectionWithTopic(t, db, old, "aged out", topic.ID, missing)

	var sections []DailyReportSection
	require.NoError(t, db.Where("id IN ?", []uint{mixed, empty, threadOnlyID, dangling}).Order("id ASC").Find(&sections).Error)
	written, err := repo.ObserveWrittenSectionTags(t.Context(), sections)
	require.NoError(t, err)
	require.Equal(t, WrittenSectionTags{References: 3, Dangling: 2}, written)
	coverage, err := repo.ObserveSectionTagCoverage(t.Context(), sections, [][]DailyReportThread{nil, nil, {thread}, nil})
	require.NoError(t, err)
	require.Equal(t, SectionTagCoverage{Referenced: 3, Determinable: 1, EffectiveTags: 1}, coverage)
	zero, referenced, err := repo.CountRecentZeroTagSections(t.Context(), day)
	require.NoError(t, err)
	require.Equal(t, 2, zero)
	require.Equal(t, 3, referenced)
}
