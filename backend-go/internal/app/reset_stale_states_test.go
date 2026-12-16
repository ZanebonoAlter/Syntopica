package app

// app 层启动重置的对照用例（change: move-stale-state-reset-to-domains）。
//
// spec `startup-stale-state-reset` 的三个 Scenario 只有 app 层这一处能钉住——7 步
// 调用顺序、日志文案与 `RowsAffected>0` 触发条件、translation 失败只 Warn 不阻断。
// 逐表 SQL 细节由各域 repository 用例覆盖，这里跑真实 `resetStaleStates()`：
//   - 隔离 PG（testcontainers），`-short` 跳过；事务包起来，结束回滚，不留数据。
//   - 残留行与「不该动」的行各插一份，断言目标行新状态、非目标行原样。
//   - 日志经 `logging.SetWriters` 捕获，按「LEVEL: msg」比对顺序与文案。

import (
	"bytes"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/logging"
	psched "syntopica-backend/internal/platform/scheduler"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/reader"
	readerrepo "syntopica-backend/internal/reader/repository"
	taggingdomain "syntopica-backend/internal/tagmanagement"
	tagrepo "syntopica-backend/internal/tagmanagement/repository"
)

// resetOnStartupError 是 7 段重置共用的错误文案，属于对外可见的库内状态，
// 逐字钉住（改文案要先改这里）。
const resetOnStartupError = "reset on startup: previous process terminated unexpectedly"

// staleResetWireGlobals 把域门面读的单例指到用例事务上（database.DB、两个
// repository.Repo），用例结束还原——域门面不接 db 参数，只能这样注入。
func staleResetWireGlobals(t *testing.T, db *gorm.DB) {
	t.Helper()
	prevDB, prevReader, prevTag := database.DB, readerrepo.Repo, tagrepo.Repo
	t.Cleanup(func() {
		database.DB = prevDB
		readerrepo.Repo = prevReader
		tagrepo.Repo = prevTag
	})
	database.DB = db
	reader.InitRepository(db)
	taggingdomain.InitRepository(db)
}

var staleResetLogLine = regexp.MustCompile(`level=(\w+) msg="((?:[^"\\]|\\.)*)"`)

// staleResetLogMsgs 按输出顺序返回「LEVEL: msg」。
func staleResetLogMsgs(out string) []string {
	var msgs []string
	for _, m := range staleResetLogLine.FindAllStringSubmatch(out, -1) {
		msgs = append(msgs, m[1]+": "+strings.ReplaceAll(m[2], `\"`, `"`))
	}
	return msgs
}

// TestResetStaleStatesOrderAndLogs 钉住：7 步顺序、7 条日志文案逐字不变、
// RowsAffected>0 才打、二调无残留行时不打日志。
func TestResetStaleStatesOrderAndLogs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	tx := testutil.SetupTestDB(t).Begin()
	require.NoError(t, tx.Error)
	t.Cleanup(func() { _ = tx.Rollback().Error })
	staleResetWireGlobals(t, tx)

	now := time.Now()
	exp := now.Add(time.Minute)
	lease := func() (*time.Time, *time.Time) { return &now, &exp }
	la, le := lease()

	// 每张表一份残留行 + 一份「不该动」的行。feeds/articles 分开建：三个 job
	// 表对同一 article 有部分唯一索引，同 article 只放一行。
	staleFeed := models.Feed{Title: "reset-refreshing", URL: "https://example.com/reset-refreshing", RefreshStatus: "refreshing", RefreshError: "old"}
	keepFeed := models.Feed{Title: "reset-idle", URL: "https://example.com/reset-idle", RefreshStatus: "idle", RefreshError: "keep me"}
	okFeed := models.Feed{Title: "reset-ok", URL: "https://example.com/reset-ok", RefreshStatus: "idle"}
	require.NoError(t, tx.Create(&staleFeed).Error)
	require.NoError(t, tx.Create(&keepFeed).Error)
	require.NoError(t, tx.Create(&okFeed).Error)

	mkArticle := func(feed models.Feed, title, fcStatus string) models.Article {
		a := models.Article{FeedID: feed.ID, Title: title, Link: "https://example.com/" + title, FirecrawlStatus: fcStatus}
		require.NoError(t, tx.Create(&a).Error)
		return a
	}
	processingArt := mkArticle(staleFeed, "reset-processing", "processing")
	pendingArt := mkArticle(staleFeed, "reset-pending", "pending")
	fcArt := mkArticle(okFeed, "reset-fc", "pending")
	tagArt := mkArticle(okFeed, "reset-tag", "pending")
	detArt := mkArticle(okFeed, "reset-det", "pending")
	trArt := mkArticle(okFeed, "reset-tr", "pending")

	task := psched.SchedulerTask{Name: "reset-running", Status: "running", LastError: "old"}
	require.NoError(t, tx.Create(&task).Error)
	fc := models.FirecrawlJob{ArticleID: fcArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	tag := models.TagJob{ArticleID: tagArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	det := models.DetectionJob{ArticleID: detArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	tr := models.TranslationJob{ArticleID: trArt.ID, FeedID: okFeed.ID, Status: models.TranslationJobStatusLeased, MaxAttempts: 3, AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	for _, row := range []any{&fc, &tag, &det, &tr} {
		require.NoError(t, tx.Create(row).Error)
	}

	var buf bytes.Buffer
	logging.SetWriters(&buf, &buf)
	t.Cleanup(logging.ResetWriters)

	resetStaleStates()

	want := []string{
		"INFO: Reset 1 scheduler task(s) stuck in 'running' state",
		"INFO: Reset 1 feed(s) stuck in 'refreshing' state",
		"INFO: Reset 1 article(s) stuck in 'processing' firecrawl state",
		"INFO: Reset 1 firecrawl job(s) stuck in 'leased' state",
		"INFO: Reset 1 tag job(s) stuck in 'leased' state",
		"INFO: Reset 1 detection job(s) stuck in 'leased' state",
		"INFO: Reset 1 translation job(s) stuck in 'leased' state",
	}
	got := staleResetLogMsgs(buf.String())
	require.Equal(t, want, got, "调用顺序 / 日志文案 / 触发条件与改前不一致\nraw:\n%s", buf.String())

	// 目标行改到新状态，非目标行零变化。
	var gotTask psched.SchedulerTask
	require.NoError(t, tx.First(&gotTask, task.ID).Error)
	require.Equal(t, "idle", gotTask.Status)
	require.Equal(t, resetOnStartupError, gotTask.LastError)

	var gotFeed models.Feed
	require.NoError(t, tx.First(&gotFeed, staleFeed.ID).Error)
	require.Equal(t, "idle", gotFeed.RefreshStatus)
	require.Equal(t, resetOnStartupError, gotFeed.RefreshError)
	var gotKeep models.Feed
	require.NoError(t, tx.First(&gotKeep, keepFeed.ID).Error)
	require.Equal(t, "keep me", gotKeep.RefreshError)

	var gotArt models.Article
	require.NoError(t, tx.First(&gotArt, processingArt.ID).Error)
	require.Equal(t, "pending", gotArt.FirecrawlStatus)
	require.Equal(t, resetOnStartupError, gotArt.FirecrawlError)
	var gotPending models.Article
	require.NoError(t, tx.First(&gotPending, pendingArt.ID).Error)
	require.Equal(t, "pending", gotPending.FirecrawlStatus)
	require.Empty(t, gotPending.FirecrawlError)

	type leaseRow struct {
		ID             uint
		Status         string
		LeasedAt       *time.Time
		LeaseExpiresAt *time.Time
	}
	for _, c := range []struct {
		table string
		id    uint
		want  string
	}{
		{"firecrawl_jobs", fc.ID, "pending"},
		{"tag_jobs", tag.ID, "pending"},
		{"detection_jobs", det.ID, "pending"},
		{"translation_jobs", tr.ID, models.TranslationJobStatusPending},
	} {
		var row leaseRow
		require.NoError(t, tx.Table(c.table).Select("id, status, leased_at, lease_expires_at").Where("id = ?", c.id).Scan(&row).Error, c.table)
		require.Equal(t, c.want, row.Status, c.table)
		require.Nil(t, row.LeasedAt, c.table)
		require.Nil(t, row.LeaseExpiresAt, c.table)
	}

	// 二调：已无残留行 → RowsAffected=0 → 一条日志都不打。
	buf.Reset()
	resetStaleStates()
	require.Empty(t, staleResetLogMsgs(buf.String()), "RowsAffected=0 不得打日志\nraw:\n%s", buf.String())
}

// TestResetStaleStatesTranslationErrorNotFatal 钉住：translation 步返回错误时
// 只打一条 Warn，不 panic、不中断后续启动流程（其余步骤照常跑）。
func TestResetStaleStatesTranslationErrorNotFatal(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	tx := testutil.SetupTestDB(t).Begin()
	require.NoError(t, tx.Error)
	t.Cleanup(func() { _ = tx.Rollback().Error })
	staleResetWireGlobals(t, tx)

	// 只让 translation 一步失败：把表改走（PG 的 DDL 是事务性的，随事务回滚）。
	require.NoError(t, tx.Exec("ALTER TABLE translation_jobs RENAME TO translation_jobs_reset_gone").Error)

	var buf bytes.Buffer
	logging.SetWriters(&buf, &buf)
	t.Cleanup(logging.ResetWriters)

	require.NotPanics(t, func() { resetStaleStates() })

	// GORM 自己的 SQL logger 也会为失败语句打一行 ERROR（改前同样有），这里只
	// 比对 app 层的 INFO/WARN 行。
	var appLines []string
	for _, m := range staleResetLogMsgs(buf.String()) {
		if strings.HasPrefix(m, "WARN: Reset ") || strings.HasPrefix(m, "INFO: Reset ") {
			appLines = append(appLines, m)
		}
	}
	require.Equal(t, 1, len(appLines), "只应有一条 app 层日志\nraw:\n%s", buf.String())
	require.True(t, strings.HasPrefix(appLines[0], "WARN: Reset translation job leases: "), appLines[0])
	t.Logf("translation 步错误以 Warn 呈现: %s", appLines[0])
}
