package repository_test

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/reader/repository"
)

// queryCountingLogger captures every Trace invocation so a repository test can
// assert zero SQL statements were issued for an empty batch.
type queryCountingLogger struct {
	mu    sync.Mutex
	count int
	sqls  []string
}

func (l *queryCountingLogger) LogMode(gormlogger.LogLevel) gormlogger.Interface { return l }
func (l *queryCountingLogger) Info(context.Context, string, ...interface{})     {}
func (l *queryCountingLogger) Warn(context.Context, string, ...interface{})     {}
func (l *queryCountingLogger) Error(context.Context, string, ...interface{})    {}
func (l *queryCountingLogger) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	sql, _ := fc()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.count++
	l.sqls = append(l.sqls, sql)
}

func (l *queryCountingLogger) reset() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.count = 0
	l.sqls = nil
}

func (l *queryCountingLogger) snapshot() (int, string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.count, strings.Join(l.sqls, "; ")
}

func TestLookupFeedArticlesByLinksProjectsFeedScopedRows(t *testing.T) {
	db := testutil.SetupTestDB(t)

	feedA := models.Feed{Title: "A", URL: "https://example.com/lookup-a"}
	if err := db.Create(&feedA).Error; err != nil {
		t.Fatalf("create feed A: %v", err)
	}
	feedB := models.Feed{Title: "B", URL: "https://example.com/lookup-b"}
	if err := db.Create(&feedB).Error; err != nil {
		t.Fatalf("create feed B: %v", err)
	}

	sharedLink := "https://example.com/lookup/shared"
	active := models.Article{
		FeedID: feedA.ID, Title: "active title", Description: "active desc", Content: "active body",
		Link: sharedLink, Archived: false,
		FirecrawlContent: "<p>crawled</p>", TranslatedContent: "translated", AIContentSummary: "ai summary",
	}
	if err := db.Create(&active).Error; err != nil {
		t.Fatalf("create active article: %v", err)
	}
	archivedLink := "https://example.com/lookup/archived"
	archived := models.Article{
		FeedID: feedA.ID, Title: "frozen title", Description: "frozen desc", Content: "frozen body",
		Link: archivedLink, Archived: true,
	}
	if err := db.Create(&archived).Error; err != nil {
		t.Fatalf("create archived article: %v", err)
	}
	crossFeed := models.Article{
		FeedID: feedB.ID, Title: "other feed", Description: "other desc", Content: "other body",
		Link: sharedLink,
	}
	if err := db.Create(&crossFeed).Error; err != nil {
		t.Fatalf("create cross-feed article: %v", err)
	}

	rows, err := repository.NewReaderRepository(db).LookupFeedArticlesByLinks(feedA.ID, []string{
		sharedLink, archivedLink, "https://example.com/lookup/missing",
	})
	if err != nil {
		t.Fatalf("lookup: %v", err)
	}
	if len(rows) != 2 {
		t.Fatalf("rows = %d, want 2 (cross-feed copy and missing link excluded)", len(rows))
	}

	byLink := make(map[string]repository.FeedArticleProjection, len(rows))
	for _, row := range rows {
		byLink[row.Link] = row
	}
	gotActive, ok := byLink[sharedLink]
	if !ok {
		t.Fatalf("active row missing from lookup result")
	}
	if gotActive.ID != active.ID || gotActive.FeedID != feedA.ID || gotActive.Archived {
		t.Fatalf("active projection identity = %+v, want id=%d feed=%d archived=false", gotActive, active.ID, feedA.ID)
	}
	if gotActive.Title != "active title" || gotActive.Description != "active desc" || gotActive.Content != "active body" {
		t.Fatalf("active projection content = %+v, want stored text fields", gotActive)
	}

	gotArchived, ok := byLink[archivedLink]
	if !ok {
		t.Fatalf("archived row missing from lookup result")
	}
	if gotArchived.ID != archived.ID || !gotArchived.Archived {
		t.Fatalf("archived projection identity = %+v, want id=%d archived=true", gotArchived, archived.ID)
	}
	if gotArchived.Title != "" || gotArchived.Description != "" || gotArchived.Content != "" {
		t.Fatalf("archived projection leaked text fields: %+v", gotArchived)
	}
}

func TestLookupFeedArticlesByLinksEmptyBatchSkipsQuery(t *testing.T) {
	db := testutil.SetupTestDB(t)

	counter := &queryCountingLogger{}
	session := db.Session(&gorm.Session{Logger: counter})
	repo := repository.NewReaderRepository(session)

	// Sanity: a non-empty lookup really does emit a statement through this
	// session logger, so a zero reading for the empty calls is meaningful.
	probeRows, err := repo.LookupFeedArticlesByLinks(1, []string{"https://example.invalid/lookup-probe"})
	if err != nil {
		t.Fatalf("probe lookup returned error: %v", err)
	}
	if len(probeRows) != 0 {
		t.Fatalf("probe lookup returned %d rows, want 0", len(probeRows))
	}
	if count, sqls := counter.snapshot(); count != 1 {
		t.Fatalf("session logger saw %d statements for non-empty probe, want 1: %s", count, sqls)
	}
	counter.reset()

	for _, links := range [][]string{nil, {}} {
		rows, err := repo.LookupFeedArticlesByLinks(1, links)
		if err != nil {
			t.Fatalf("empty lookup returned error: %v", err)
		}
		if len(rows) != 0 {
			t.Fatalf("empty lookup returned %d rows, want 0", len(rows))
		}
	}
	if count, sqls := counter.snapshot(); count != 0 {
		t.Fatalf("empty batch issued %d SQL statement(s), want 0: %s", count, sqls)
	}
}

func TestLookupFeedArticlesByLinksTreatsNullArchivedAsActive(t *testing.T) {
	db := testutil.SetupTestDB(t)

	feed := models.Feed{Title: "NullArchived", URL: "https://example.com/lookup-null-archived"}
	if err := db.Create(&feed).Error; err != nil {
		t.Fatalf("create feed: %v", err)
	}
	link := "https://example.com/lookup/null-archived"
	article := models.Article{FeedID: feed.ID, Title: "t", Description: "d", Content: "c", Link: link}
	if err := db.Create(&article).Error; err != nil {
		t.Fatalf("create article: %v", err)
	}
	if err := db.Exec("UPDATE articles SET archived = NULL WHERE id = ?", article.ID).Error; err != nil {
		t.Fatalf("set archived NULL: %v", err)
	}

	rows, err := repository.NewReaderRepository(db).LookupFeedArticlesByLinks(feed.ID, []string{link})
	if err != nil {
		t.Fatalf("lookup: %v", err)
	}
	if len(rows) != 1 {
		t.Fatalf("rows = %d, want 1", len(rows))
	}
	if rows[0].Archived {
		t.Fatalf("NULL archived must project as active, got archived=true")
	}
	if rows[0].Title != "t" || rows[0].Description != "d" || rows[0].Content != "c" {
		t.Fatalf("NULL archived row must keep projection text fields, got %+v", rows[0])
	}
}
