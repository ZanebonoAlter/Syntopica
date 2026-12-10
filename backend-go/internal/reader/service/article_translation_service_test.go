package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/reader/repository"
)

// ============================================================================
// 文章翻译服务包级测试（add-feed-auto-translate R-1）
// ============================================================================

// translationReply 是第 N 次模型调用的剧本（正文各段按顺序，最后是译名）。
type translationReply struct {
	content      string
	finishReason string
	usage        *airouter.TokenUsage
	err          error
}

// fakeTranslationRouter 是翻译服务的 LLM 出口假实现：按剧本回应并记录请求。
type fakeTranslationRouter struct {
	replies  []translationReply
	calls    []airouter.ChatRequest
	failures []airouter.LocalFailure
}

func (f *fakeTranslationRouter) Chat(_ context.Context, req airouter.ChatRequest) (*airouter.ChatResult, error) {
	index := len(f.calls)
	f.calls = append(f.calls, req)
	if index >= len(f.replies) {
		return nil, fmt.Errorf("unexpected translation call %d", index+1)
	}
	reply := f.replies[index]
	if reply.err != nil {
		return nil, reply.err
	}
	return &airouter.ChatResult{
		Content:      reply.content,
		FinishReason: reply.finishReason,
		Usage:        reply.usage,
		RouteName:    "default",
		ProviderName: "fake-vendor",
		ModelName:    "fake-model",
	}, nil
}

func (f *fakeTranslationRouter) LogLocalFailure(_ context.Context, _ airouter.ChatRequest, failure airouter.LocalFailure) {
	f.failures = append(f.failures, failure)
}

func setupArticleTranslationTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := fmt.Sprintf("file:%s-%d?mode=memory&cache=shared", t.Name(), time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	raw, err := db.DB()
	require.NoError(t, err)
	raw.SetMaxOpenConns(1)

	database.DB = db
	repository.InitRepository(db)
	require.NoError(t, db.AutoMigrate(&models.Feed{}, &models.Article{}, &models.TagJob{},
		&models.TranslationJob{}, &models.FirecrawlJob{}))
	require.NoError(t, db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_translation_jobs_article_active
		ON translation_jobs (article_id) WHERE status IN ('pending', 'leased')`).Error)
	return db
}

func seedTranslationFeed(t *testing.T, db *gorm.DB, name string, autoTranslate, firecrawlEnabled bool) models.Feed {
	t.Helper()
	feed := models.Feed{
		Title:            name,
		URL:              fmt.Sprintf("https://example.com/%s", name),
		AutoTranslate:    autoTranslate,
		FirecrawlEnabled: firecrawlEnabled,
	}
	require.NoError(t, db.Create(&feed).Error)
	return feed
}

func seedTranslatableArticle(t *testing.T, db *gorm.DB, feedID uint, title, content, firecrawlContent string) models.Article {
	t.Helper()
	article := models.Article{
		FeedID:           feedID,
		Title:            title,
		Link:             fmt.Sprintf("https://example.com/%s/%d", t.Name(), time.Now().UnixNano()),
		Description:      "source description",
		Content:          content,
		FirecrawlContent: firecrawlContent,
	}
	require.NoError(t, db.Create(&article).Error)
	return article
}

// leaseTranslationJob enqueues then claims one job, mirroring the worker path.
func leaseTranslationJob(t *testing.T, db *gorm.DB, articleID, feedID uint) *models.TranslationJob {
	t.Helper()
	_, err := repository.EnqueueTranslation(db, articleID, feedID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)
	claimed, exhausted, err := repository.ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Empty(t, exhausted)
	require.Len(t, claimed, 1)
	return &claimed[0]
}

func newTranslationServiceForTest(db *gorm.DB, router TranslationChatRouter) *ArticleTranslationService {
	return NewArticleTranslationServiceWithRouter(db, router)
}

func reloadArticle(t *testing.T, db *gorm.DB, id uint) models.Article {
	t.Helper()
	var article models.Article
	require.NoError(t, db.First(&article, id).Error)
	return article
}

func reloadTranslationJob(t *testing.T, db *gorm.DB, id uint) models.TranslationJob {
	t.Helper()
	var job models.TranslationJob
	require.NoError(t, db.First(&job, id).Error)
	return job
}

// 成功：五个译文列落库，原始 title / content / description / 全文一个字不改。
func TestTranslateArticleStoresTranslationsWithoutTouchingSource(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-success", true, false)
	source := "The release adds a new export button and fixes two bugs."
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", source, "")
	router := &fakeTranslationRouter{replies: []translationReply{
		{content: "这个版本新增了导出按钮，并修复了两个问题。"},
		{content: "发布说明"},
	}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), job))

	require.Len(t, router.calls, 2, "一段正文 + 一次译名")
	for _, call := range router.calls {
		require.Equal(t, airouter.CapabilityTopicTagging, call.Capability)
		require.Equal(t, translationOperation, call.Operation)
		require.Equal(t, airouter.ThinkingOff, call.ThinkingLevel)
	}

	got := reloadArticle(t, db, article.ID)
	require.Equal(t, models.TranslationStatusComplete, got.TranslationStatus)
	require.Equal(t, "这个版本新增了导出按钮，并修复了两个问题。", got.TranslatedContent)
	require.Equal(t, "发布说明", got.TranslatedTitle)
	require.NotNil(t, got.TranslatedAt)
	require.Empty(t, got.TranslationError)

	require.Equal(t, "Release notes", got.Title, "原文标题不得被译名覆盖")
	require.Equal(t, source, got.Content, "原文正文不得被译文覆盖")
	require.Equal(t, "source description", got.Description)
	require.Empty(t, got.FirecrawlContent)

	require.Equal(t, models.TranslationJobStatusCompleted, reloadTranslationJob(t, db, job.ID).Status)
}

// 截断（finish_reason=length）→ 整篇失败，译文列全空。
func TestTranslateArticleRejectsTruncatedOutput(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-truncated", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	router := &fakeTranslationRouter{replies: []translationReply{{content: "这个版本新增了", finishReason: "length"}}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	err := newTranslationServiceForTest(db, router).Translate(context.Background(), job)
	require.ErrorIs(t, err, errTranslationTruncated)

	assertNoTranslationWritten(t, db, article.ID)
}

// 触到 max_tokens（无 finish_reason 也算截断）→ 失败。
func TestTranslateArticleRejectsOutputAtTokenCeiling(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-ceiling", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	router := &fakeTranslationRouter{replies: []translationReply{{
		content: "这个版本新增了导出按钮，并修复了两个问题。",
		usage:   &airouter.TokenUsage{CompletionTokens: translationChunkMaxTokens},
	}}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	err := newTranslationServiceForTest(db, router).Translate(context.Background(), job)
	require.ErrorIs(t, err, errTranslationTruncated)

	assertNoTranslationWritten(t, db, article.ID)
}

// 空输出 → 失败。
func TestTranslateArticleRejectsEmptyOutput(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-empty", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
	router := &fakeTranslationRouter{replies: []translationReply{{content: "  \n"}}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	err := newTranslationServiceForTest(db, router).Translate(context.Background(), job)
	require.ErrorIs(t, err, errTranslationEmpty)

	assertNoTranslationWritten(t, db, article.ID)
}

// 原样回显（含只差空白的回显）→ 失败，不落库。
func TestTranslateArticleRejectsEchoedOutput(t *testing.T) {
	cases := []struct {
		name   string
		source string
		reply  string
	}{
		{name: "完全一致", source: "Release notes", reply: "Release notes"},
		{name: "只差空白", source: "Release notes", reply: "Release  notes\n"},
		{name: "标点差异但一个汉字都没有", source: "The release adds a new export button", reply: "The release adds a new export button."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db := setupArticleTranslationTestDB(t)
			feed := seedTranslationFeed(t, db, "translation-echo-"+tc.name, true, false)
			article := seedTranslatableArticle(t, db, feed.ID, "Release notes", tc.source, "")
			router := &fakeTranslationRouter{replies: []translationReply{{content: tc.reply}}}
			job := leaseTranslationJob(t, db, article.ID, feed.ID)

			err := newTranslationServiceForTest(db, router).Translate(context.Background(), job)
			require.ErrorIs(t, err, errTranslationEcho)

			assertNoTranslationWritten(t, db, article.ID)
		})
	}
}

// 中文为主源文 → skipped 且零模型调用。
func TestTranslateArticleSkipsChineseSourceWithoutModelCall(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-chinese", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "中文标题", "这是一篇中文文章，用来验证翻译任务被直接跳过。", "")
	router := &fakeTranslationRouter{}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), job))

	require.Empty(t, router.calls, "中文源文不得调用模型")
	got := reloadArticle(t, db, article.ID)
	require.Equal(t, models.TranslationStatusSkipped, got.TranslationStatus)
	require.Empty(t, got.TranslatedContent)
	require.Nil(t, got.TranslatedAt)
}

// 多段正文第 3 段失败 → 整篇失败、译文列全空，前两段不写。
func TestTranslateArticleDoesNotStorePartialBody(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-partial", true, false)
	paragraph := strings.Repeat("Export the report and review the changes before publishing. ", 30)
	source := strings.Join([]string{paragraph, paragraph, paragraph}, "\n\n")
	article := seedTranslatableArticle(t, db, feed.ID, "Long release notes", source, "")
	router := &fakeTranslationRouter{replies: []translationReply{
		{content: "第一段译文。"},
		{content: "第二段译文。"},
		{content: "第三段译文", finishReason: "length"},
	}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	processTranslationJob(context.Background(), db, newTranslationServiceForTest(db, router), *job)

	require.Len(t, router.calls, 3, "三段正文各一次调用，第三段截断后停止")
	assertNoTranslationWritten(t, db, article.ID)

	got := reloadArticle(t, db, article.ID)
	require.Equal(t, models.TranslationStatusFailed, got.TranslationStatus)
	require.Equal(t, models.TranslationJobStatusFailed, reloadTranslationJob(t, db, job.ID).Status)
}

// 译名失败只回落原标题，正文译文照常落库。
func TestTranslateArticleFallsBackToOriginalTitle(t *testing.T) {
	db := setupArticleTranslationTestDB(t)
	feed := seedTranslationFeed(t, db, "translation-title-fallback", true, false)
	article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button and fixes two bugs.", "")
	router := &fakeTranslationRouter{replies: []translationReply{
		{content: "这个版本新增了导出按钮，并修复了两个问题。"},
		{err: errors.New("title call failed")},
	}}
	job := leaseTranslationJob(t, db, article.ID, feed.ID)

	require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), job))

	got := reloadArticle(t, db, article.ID)
	require.Equal(t, models.TranslationStatusComplete, got.TranslationStatus)
	require.Equal(t, "Release notes", got.TranslatedTitle, "译名失败必须回落原标题")
	require.Equal(t, "这个版本新增了导出按钮，并修复了两个问题。", got.TranslatedContent)
	require.Equal(t, "Release notes", got.Title)
}

// 等全文抓取有上限：新鲜作业继续等，超时后改用当前源文翻译（R-6）。
func TestTranslateArticleStopsWaitingForCrawlAfterLimit(t *testing.T) {
	source := "The release adds a new export button and fixes two bugs."

	t.Run("新鲜作业继续等抓取", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-crawl-fresh", true, true)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", source, "")
		require.NoError(t, db.Model(&models.Article{}).Where("id = ?", article.ID).
			Update("firecrawl_status", "pending").Error)
		router := &fakeTranslationRouter{}
		job := leaseTranslationJob(t, db, article.ID, feed.ID)

		err := newTranslationServiceForTest(db, router).Translate(context.Background(), job)
		require.ErrorIs(t, err, errTranslationAwaitCrawl)
		require.Empty(t, router.calls, "等抓取期间不得调用模型")
	})

	t.Run("超过等待上限用现有正文继续翻译", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-crawl-stale", true, true)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", source, "")
		require.NoError(t, db.Model(&models.Article{}).Where("id = ?", article.ID).
			Update("firecrawl_status", "pending").Error)
		router := &fakeTranslationRouter{replies: []translationReply{
			{content: "这个版本新增了导出按钮，并修复了两个问题。"},
			{content: "发布说明"},
		}}
		job := leaseTranslationJob(t, db, article.ID, feed.ID)
		require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
			Update("created_at", time.Now().Add(-translationCrawlWaitLimit-time.Minute)).Error)
		// Re-read the job the way the worker does; the deadline is judged on its snapshot.
		stale := reloadTranslationJob(t, db, job.ID)
		stale.Article = nil

		require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), &stale))

		require.Len(t, router.calls, 2)
		got := reloadArticle(t, db, article.ID)
		require.Equal(t, models.TranslationStatusComplete, got.TranslationStatus)
		require.Equal(t, "这个版本新增了导出按钮，并修复了两个问题。", got.TranslatedContent)
	})

	t.Run("超过等待上限且没有任何正文时跳过", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-crawl-stale-empty", true, true)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "", "")
		require.NoError(t, db.Model(&models.Article{}).Where("id = ?", article.ID).
			Update("firecrawl_status", "pending").Error)
		router := &fakeTranslationRouter{}
		job := leaseTranslationJob(t, db, article.ID, feed.ID)
		require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
			Update("created_at", time.Now().Add(-translationCrawlWaitLimit-time.Minute)).Error)
		stale := reloadTranslationJob(t, db, job.ID)
		stale.Article = nil

		require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), &stale))

		require.Empty(t, router.calls, "没有任何正文时不得调用模型")
		got := reloadArticle(t, db, article.ID)
		require.Equal(t, models.TranslationStatusSkipped, got.TranslationStatus)
		require.Empty(t, got.TranslatedContent)
	})
}

// 日文 / 韩文源文不得被当成「中文为主」跳过（R-8）。
func TestTranslateArticleTranslatesJapaneseAndKoreanSources(t *testing.T) {
	cases := []struct {
		name   string
		source string
	}{
		{name: "日文", source: "日本語の文章です。今日は新しい機能を追加しました。詳しくは以下をご覧ください。"},
		{name: "韩文", source: "한국어 문서입니다. 오늘은 새로운 기능을 추가했습니다. 자세한 내용은 아래를 참고하세요."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db := setupArticleTranslationTestDB(t)
			feed := seedTranslationFeed(t, db, "translation-foreign-"+tc.name, true, false)
			article := seedTranslatableArticle(t, db, feed.ID, "Release notes", tc.source, "")
			router := &fakeTranslationRouter{replies: []translationReply{
				{content: "这个版本新增了功能，详情见下文。"},
				{content: "发布说明"},
			}}
			job := leaseTranslationJob(t, db, article.ID, feed.ID)

			require.NoError(t, newTranslationServiceForTest(db, router).Translate(context.Background(), job))

			require.Len(t, router.calls, 2, "日文 / 韩文源文必须真的送模型")
			got := reloadArticle(t, db, article.ID)
			require.Equal(t, models.TranslationStatusComplete, got.TranslationStatus)
			require.Equal(t, "这个版本新增了功能，详情见下文。", got.TranslatedContent)
		})
	}
}

// 自动入队：开关关不入队、已有译文跳过、无正文记 skipped、快照开关不生效（R-7）。
func TestEnqueueAutoTranslationJobGates(t *testing.T) {
	t.Run("开关关不入队", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-enqueue-off", false, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")

		require.NoError(t, EnqueueAutoTranslationJob(db, &feed, &article, models.TranslationReasonArticleCreated))

		require.Zero(t, countTranslationJobs(t, db, article.ID))
	})

	t.Run("已有有效译文跳过", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-enqueue-existing", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
		require.NoError(t, db.Model(&models.Article{}).Where("id = ?", article.ID).
			Updates(map[string]any{
				"translated_content": "这个版本新增了导出按钮。",
				"translation_status": models.TranslationStatusComplete,
			}).Error)

		require.NoError(t, EnqueueAutoTranslationJob(db, &feed, &article, models.TranslationReasonArticleCreated))

		require.Zero(t, countTranslationJobs(t, db, article.ID))
	})

	t.Run("开关开但无正文记跳过且不入队", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-enqueue-nobody", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "", "")

		require.NoError(t, EnqueueAutoTranslationJob(db, &feed, &article, models.TranslationReasonArticleCreated))

		require.Zero(t, countTranslationJobs(t, db, article.ID))
		require.Equal(t, models.TranslationStatusSkipped, reloadArticle(t, db, article.ID).TranslationStatus)
	})

	// 抓取过程中用户打开了开关：入口快照说 false，库里是 true，仍须入队。
	t.Run("开关以库内加锁重读为准", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-enqueue-stale-snapshot", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")
		staleSnapshot := feed
		staleSnapshot.AutoTranslate = false

		require.NoError(t, EnqueueAutoTranslationJob(db, &staleSnapshot, &article, models.TranslationReasonArticleCreated))

		require.Equal(t, int64(1), countTranslationJobs(t, db, article.ID))
		require.Equal(t, models.TranslationStatusPending, reloadArticle(t, db, article.ID).TranslationStatus)
	})

	t.Run("入队出错只返回错误", func(t *testing.T) {
		dsn := fmt.Sprintf("file:%s-%d?mode=memory&cache=shared", t.Name(), time.Now().UnixNano())
		bare, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
		require.NoError(t, err)
		feed := models.Feed{ID: 1, Title: "bare"}
		article := models.Article{ID: 1, FeedID: 1, Title: "bare"}

		require.Error(t, EnqueueAutoTranslationJob(bare, &feed, &article, models.TranslationReasonArticleCreated))
	})

	t.Run("nil 参数直接返回 nil", func(t *testing.T) {
		db := setupArticleTranslationTestDB(t)
		feed := seedTranslationFeed(t, db, "translation-enqueue-nil", true, false)
		article := seedTranslatableArticle(t, db, feed.ID, "Release notes", "The release adds a new export button.", "")

		require.NoError(t, EnqueueAutoTranslationJob(db, nil, &article, models.TranslationReasonArticleCreated))
		require.NoError(t, EnqueueAutoTranslationJob(db, &feed, nil, models.TranslationReasonArticleCreated))
	})
}

// 回显 / 字面量判定的边界表（R-3 / R-5）。
func TestCheckTranslationOutputBoundaries(t *testing.T) {
	cases := []struct {
		name      string
		input     string
		output    string
		wantErr   *rejectedTranslation
		wantOK    bool
		wantValue string
	}{
		{
			name:    "只差空白的回显",
			input:   "Release notes",
			output:  "Release  notes\n",
			wantErr: errTranslationEcho,
		},
		{
			name:    "零宽字符回显",
			input:   "Release notes",
			output:  "Release\u200b notes",
			wantErr: errTranslationEcho,
		},
		{
			name:    "拉丁词整段原样返回",
			input:   "The release adds a new export button",
			output:  "The release adds a new export button.",
			wantErr: errTranslationEcho,
		},
		{
			name:      "两条链接顺序调换仍接受",
			input:     "See [one](https://example.com/a) and [two](https://example.com/b).",
			output:    "见 [两个](https://example.com/b) 和 [一个](https://example.com/a)。",
			wantOK:    true,
			wantValue: "见 [两个](https://example.com/b) 和 [一个](https://example.com/a)。",
		},
		{
			name:      "自闭合标签写法归一",
			input:     "Line one<br/>line two",
			output:    "第一行<br />第二行",
			wantOK:    true,
			wantValue: "第一行<br />第二行",
		},
		{
			name:      "行内代码去掉反引号后比较",
			input:     "Run `make build` before landing",
			output:    "落地前运行`make build`",
			wantOK:    true,
			wantValue: "落地前运行`make build`",
		},
		{
			name:      "链接末尾句号差异不误杀",
			input:     "Read more at https://example.com/a.",
			output:    "更多内容见 https://example.com/a。",
			wantOK:    true,
			wantValue: "更多内容见 https://example.com/a。",
		},
		{
			name:    "丢掉图片链接被拒",
			input:   "![shot](https://example.com/a.png) 看图",
			output:  "看这里",
			wantErr: errTranslationLiterals,
		},
		{
			name:    "改掉链接地址被拒",
			input:   "See [one](https://example.com/a).",
			output:  "见 [一个](https://example.com/other)。",
			wantErr: errTranslationLiterals,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			result := &airouter.ChatResult{Content: tc.output}
			got, invalid := checkTranslationOutput(result, tc.input, translationChunkMaxTokens)
			if tc.wantErr != nil {
				require.Same(t, tc.wantErr, invalid)
				require.Empty(t, got)
				return
			}
			require.Nil(t, invalid)
			require.True(t, tc.wantOK)
			require.Equal(t, tc.wantValue, got)
		})
	}
}

// 日文 / 韩文不得因为汉字 / 拉丁字母比例被当成中文（R-8）。
func TestMostlyChineseTranslationSource(t *testing.T) {
	cases := []struct {
		name string
		text string
		want bool
	}{
		{name: "简体中文", text: "这是一篇中文文章，内容足够长。", want: true},
		{name: "英文", text: "The release adds a new export button.", want: false},
		{name: "日文汉字为主含假名", text: "日本語の文章です。今日は新しい機能を追加しました。", want: false},
		{name: "韩文汉字为主含谚文", text: "한국어 문서입니다. 今日는 새로운 기능을 추가했습니다.", want: false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, mostlyChineseTranslationSource(tc.text))
		})
	}
}

func assertNoTranslationWritten(t *testing.T, db *gorm.DB, articleID uint) {
	t.Helper()
	got := reloadArticle(t, db, articleID)
	require.Empty(t, got.TranslatedContent, "失败时一个字都不能落库")
	require.Empty(t, got.TranslatedTitle)
	require.Nil(t, got.TranslatedAt)
	require.NotEqual(t, models.TranslationStatusComplete, got.TranslationStatus)
}

func countTranslationJobs(t *testing.T, db *gorm.DB, articleID uint) int64 {
	t.Helper()
	var count int64
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("article_id = ?", articleID).Count(&count).Error)
	return count
}
