package service

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/ws"
	"syntopica-backend/internal/reader/repository"
)

// ============================================================================
// 翻译 worker 包级测试（add-feed-auto-translate R-1）
// 闸门（暂停 / 让路）与 WS 出口都按可注入点驱动，不依赖全局健康探针与真 WS 客户端。
// ============================================================================

// captureTranslationEvents 接管 WS 出口，收集本轮广播的事件。
func captureTranslationEvents(t *testing.T) *[]any {
	t.Helper()
	var events []any
	previous := translationEvents
	translationEvents = func(message any) { events = append(events, message) }
	t.Cleanup(func() { translationEvents = previous })
	return &events
}

// openTranslationGate 是「模型健康、分析未暂停、没有打标待办」的闸门。
var openTranslationGate = translationGate{
	paused:    func() bool { return false },
	tagJobDue: func(*gorm.DB) (bool, error) { return false, nil },
}

// pendingTranslationJob enqueues without claiming: the poll tests let the worker
// claim, the direct process tests use leaseTranslationJob instead.
func pendingTranslationJob(t *testing.T, db *gorm.DB, feedID uint, articleID uint) models.TranslationJob {
	t.Helper()
	job, err := repository.EnqueueTranslation(db, articleID, feedID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)
	return *job
}

// 分析暂停期间不领取：作业保持 pending，模型零调用。
func TestPollTranslationQueueRespectsPause(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-pause", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	router := &fakeTranslationRouter{}
	events := captureTranslationEvents(t)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}),
		translationGate{paused: func() bool { return true }, tagJobDue: openTranslationGate.tagJobDue})

	require.Empty(t, router.calls, "暂停期间不得调用模型")
	require.Empty(t, *events)
	got := reloadTranslationJob(t, db, job.ID)
	require.Equal(t, models.TranslationJobStatusPending, got.Status)
	require.Zero(t, got.AttemptCount, "暂停不是一次尝试")
	require.NotEqual(t, models.TranslationStatusComplete, reloadArticle(t, db, article.ID).TranslationStatus)
}

// 打标签队列有可立即执行的作业时让路：翻译不领取。
func TestPollTranslationQueueYieldsToTagQueue(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-yield", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	router := &fakeTranslationRouter{}
	events := captureTranslationEvents(t)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}),
		translationGate{paused: func() bool { return false }, tagJobDue: func(*gorm.DB) (bool, error) { return true, nil }})

	require.Empty(t, router.calls, "打标优先时翻译本轮不得领取")
	require.Empty(t, *events)
	got := reloadTranslationJob(t, db, job.ID)
	require.Equal(t, models.TranslationJobStatusPending, got.Status)
	require.Zero(t, got.AttemptCount)
}

// 闸门真实查询：库里有待跑的标签作业时 HasRunnableTagJob 为真，翻译让路。
func TestPollTranslationQueueYieldsToRealTagJob(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-real-tag", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	require.NoError(t, db.Create(&models.TagJob{
		ArticleID:   article.ID,
		Status:      string(models.JobStatusPending),
		AvailableAt: time.Now().Add(-time.Minute),
	}).Error)
	router := &fakeTranslationRouter{}

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}),
		translationGate{paused: func() bool { return false }, tagJobDue: repository.HasRunnableTagJob})

	require.Empty(t, router.calls)
	require.Equal(t, models.TranslationJobStatusPending, reloadTranslationJob(t, db, job.ID).Status)
}

// 成功：广播 translation_completed，作业与文章都收尾。
func TestPollTranslationQueueBroadcastsCompleted(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-complete", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	router := &fakeTranslationRouter{replies: []translationReply{
		{content: "这个版本新增了导出按钮。"},
		{content: "发布说明"},
	}}
	events := captureTranslationEvents(t)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}), openTranslationGate)

	require.Len(t, *events, 1)
	completed, ok := (*events)[0].(ws.TranslationCompletedMessage)
	require.True(t, ok, "成功必须广播 translation_completed")
	require.Equal(t, "translation_completed", completed.Type)
	require.Equal(t, article.ID, completed.ArticleID)
	require.Equal(t, job.ID, completed.JobID)

	require.Equal(t, models.TranslationJobStatusCompleted, reloadTranslationJob(t, db, job.ID).Status)
	require.Equal(t, models.TranslationStatusComplete, reloadArticle(t, db, article.ID).TranslationStatus)
}

// 可重试错误：只退避重试、不广播；下次尝试耗尽后最终失败才广播。
func TestPollTranslationQueueBroadcastsOnlyFinalFailure(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-retry", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	router := &fakeTranslationRouter{replies: []translationReply{
		{err: &airouter.ProviderError{Message: "upstream timeout", Retryable: true}},
		{err: &airouter.ProviderError{Message: "upstream timeout", Retryable: true}},
	}}
	events := captureTranslationEvents(t)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}), openTranslationGate)

	require.Empty(t, *events, "中间重试不得打扰阅读")
	retried := reloadTranslationJob(t, db, job.ID)
	require.Equal(t, models.TranslationJobStatusPending, retried.Status)
	require.True(t, retried.AvailableAt.After(time.Now()), "重试必须排到退避之后")
	require.Equal(t, models.TranslationStatusPending, reloadArticle(t, db, article.ID).TranslationStatus)

	// 第二轮：把重试次数提到上限前一次，再触发一次可重试错误即最终失败。
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
		Updates(map[string]any{"attempt_count": 2, "max_attempts": 3, "available_at": time.Now()}).Error)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}), openTranslationGate)

	require.Len(t, *events, 1)
	failed, ok := (*events)[0].(ws.TranslationFailedMessage)
	require.True(t, ok, "最终失败必须广播 translation_failed")
	require.Equal(t, "translation_failed", failed.Type)
	require.Equal(t, article.ID, failed.ArticleID)
	require.Equal(t, job.ID, failed.JobID)
	require.NotEmpty(t, failed.Error)

	require.Equal(t, models.TranslationJobStatusFailed, reloadTranslationJob(t, db, job.ID).Status)
	got := reloadArticle(t, db, article.ID)
	require.Equal(t, models.TranslationStatusFailed, got.TranslationStatus)
	require.NotEmpty(t, got.TranslationError)
	require.Empty(t, got.TranslatedContent)
}

// 不可重试（截断）：一次即 failed 并广播。
func TestPollTranslationQueueRejectsWithoutRetry(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-reject", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	job := pendingTranslationJob(t, db, feed.ID, article.ID)
	router := &fakeTranslationRouter{replies: []translationReply{{content: "这个版本新增了", finishReason: "length"}}}
	events := captureTranslationEvents(t)

	pollTranslationQueue(context.Background(), db, newTranslationServiceForTest(db, router), make(chan struct{}), openTranslationGate)

	require.Len(t, router.calls, 1, "拒绝性错误不消耗重试预算")
	require.Len(t, *events, 1)
	require.Equal(t, models.TranslationJobStatusFailed, reloadTranslationJob(t, db, job.ID).Status)
	require.Equal(t, models.TranslationStatusFailed, reloadArticle(t, db, article.ID).TranslationStatus)
}

// 单段翻译 panic：不炸 worker，按可重试错误记录；到上限则收尾为失败并广播。
func TestProcessTranslationJobRecoversPanic(t *testing.T) {
	t.Run("还有重试预算", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-worker-panic-retry", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
		job := leaseTranslationJob(t, db, article.ID, feed.ID)
		events := captureTranslationEvents(t)

		processTranslationJob(context.Background(), db, newTranslationServiceForTest(db, &panicTranslationRouter{}), *job)

		require.Empty(t, *events, "中间重试不广播")
		got := reloadTranslationJob(t, db, job.ID)
		require.Equal(t, models.TranslationJobStatusPending, got.Status, "panic 必须被记成一次可重试失败，而不是挂死租约")
		require.Contains(t, got.LastError, "翻译任务异常")
		require.Empty(t, reloadArticle(t, db, article.ID).TranslatedContent)
	})

	t.Run("最后一次尝试", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-worker-panic-final", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
		job := leaseTranslationJob(t, db, article.ID, feed.ID)
		require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
			Update("max_attempts", 1).Error)
		job.MaxAttempts = 1
		events := captureTranslationEvents(t)

		processTranslationJob(context.Background(), db, newTranslationServiceForTest(db, &panicTranslationRouter{}), *job)

		require.Len(t, *events, 1, "没有重试预算时必须广播最终失败")
		require.Equal(t, models.TranslationJobStatusFailed, reloadTranslationJob(t, db, job.ID).Status)
		got := reloadArticle(t, db, article.ID)
		require.Equal(t, models.TranslationStatusFailed, got.TranslationStatus)
		require.Empty(t, got.TranslatedContent)
	})
}

// panicTranslationRouter 在 Chat 返回前 panic，模拟模型客户端内部崩溃。
type panicTranslationRouter struct{}

func (p *panicTranslationRouter) Chat(context.Context, airouter.ChatRequest) (*airouter.ChatResult, error) {
	panic("simulated router panic")
}

func (p *panicTranslationRouter) LogLocalFailure(context.Context, airouter.ChatRequest, airouter.LocalFailure) {
}

// 等全文抓取的作业被退还：attempt 退回、不广播、文章仍 pending。
func TestProcessTranslationJobReleasesWhileAwaitingCrawl(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-worker-await-crawl", true, true)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	require.NoError(t, db.Model(&models.Article{}).Where("id = ?", article.ID).
		Update("firecrawl_status", "pending").Error)
	job := leaseTranslationJob(t, db, article.ID, feed.ID)
	router := &fakeTranslationRouter{}
	events := captureTranslationEvents(t)

	processTranslationJob(context.Background(), db, newTranslationServiceForTest(db, router), *job)

	require.Empty(t, router.calls)
	require.Empty(t, *events, "等抓取不是失败，不该打扰用户")
	released := reloadTranslationJob(t, db, job.ID)
	require.Equal(t, models.TranslationJobStatusPending, released.Status)
	require.Zero(t, released.AttemptCount, "等抓取必须退还尝试次数")
	require.True(t, released.AvailableAt.After(time.Now()), "等抓取要延后一分钟再试")
	require.Equal(t, models.TranslationStatusPending, reloadArticle(t, db, article.ID).TranslationStatus)
}

// 重试退避与打标签同口径：1 / 2 / 4 分钟，上限 30 分钟。
func TestTranslationFailureBackoff(t *testing.T) {
	cases := map[int]time.Duration{
		1: time.Minute, 2: 2 * time.Minute, 3: 4 * time.Minute, 6: 30 * time.Minute, 9: 30 * time.Minute,
	}
	for attempt, want := range cases {
		require.Equal(t, want, translationFailureBackoff(attempt), fmt.Sprintf("attempt %d", attempt))
	}
}
