package repository

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
)

// ============================================================================
// 翻译作业领取 / 租约 fencing 包级测试（add-feed-auto-translate R-1）
// 文件型 sqlite：只有独立连接池才能验证「两个 worker 抢同一条作业」。
// ============================================================================

func openTranslationClaimDB(t *testing.T, dsn string) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	raw, err := db.DB()
	require.NoError(t, err)
	// 一个句柄一条连接：让两个句柄真的是两条独立连接，而不是同池复用。
	raw.SetMaxOpenConns(1)
	return db
}

func setupTranslationClaimTestDB(t *testing.T) (*gorm.DB, string) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s", filepath.Join(t.TempDir(), "claim.db"))
	db := openTranslationClaimDB(t, dsn)
	require.NoError(t, db.AutoMigrate(&models.Feed{}, &models.Article{}, &models.TranslationJob{}))
	// 生产迁移 20261210_0001 建的部分唯一索引（sqlite 测试库由 AutoMigrate 建模）。
	require.NoError(t, db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_translation_jobs_article_active
		ON translation_jobs (article_id) WHERE status IN ('pending', 'leased')`).Error)
	return db, dsn
}

// 两个独立连接同时领取同一条作业：只有一方拿到，attempt_count 只 +1。
func TestClaimTranslationJobsConcurrentClaimLeasesOnce(t *testing.T) {
	db, dsn := setupTranslationClaimTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-claim-race")
	job, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)

	second := openTranslationClaimDB(t, dsn)

	type claimResult struct {
		claimed []models.TranslationJob
		err     error
	}
	start := make(chan struct{})
	results := make(chan claimResult, 2)
	for _, handle := range []*gorm.DB{db, second} {
		go func(handle *gorm.DB) {
			<-start
			claimed, _, claimErr := ClaimTranslationJobs(handle, 1, time.Minute)
			results <- claimResult{claimed: claimed, err: claimErr}
		}(handle)
	}
	close(start)

	leased := 0
	for range 2 {
		result := <-results
		require.NoError(t, result.err)
		leased += len(result.claimed)
	}
	require.Equal(t, 1, leased, "同一条作业只能被一方领取")

	var got models.TranslationJob
	require.NoError(t, db.First(&got, job.ID).Error)
	require.Equal(t, models.TranslationJobStatusLeased, got.Status)
	require.Equal(t, 1, got.AttemptCount, "重复领取会让 attempt_count 跳变")
}

// 租约过期：leased → pending 被回收，可再次领取。
func TestClaimTranslationJobsReclaimsExpiredLease(t *testing.T) {
	db, _ := setupTranslationClaimTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-claim-expired")
	job, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)

	first, _, err := ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Len(t, first, 1)
	require.Equal(t, 1, first[0].AttemptCount)

	past := time.Now().Add(-time.Hour)
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
		Update("lease_expires_at", past).Error)

	before := time.Now().Add(-time.Second)
	reclaimed, exhausted, err := ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Empty(t, exhausted)
	require.Len(t, reclaimed, 1)
	require.Equal(t, job.ID, reclaimed[0].ID)
	require.Equal(t, 2, reclaimed[0].AttemptCount, "过期租约回收后重领要累计尝试次数")
	require.True(t, reclaimed[0].LeasedAt.After(before), "重领必须换新租约")

	var got models.TranslationJob
	require.NoError(t, db.First(&got, job.ID).Error)
	require.Equal(t, models.TranslationJobStatusLeased, got.Status)
}

// 用完重试次数的 pending 作业在领取时收口为 failed，文章同步转 failed。
func TestClaimTranslationJobsExhaustsSpentAttempts(t *testing.T) {
	db, _ := setupTranslationClaimTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-claim-exhausted")
	job, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", job.ID).
		Updates(map[string]any{
			"attempt_count": 3,
			"max_attempts":  3,
			"last_error":    "模型调用失败",
		}).Error)

	claimed, exhausted, err := ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Empty(t, claimed, "超限作业不能再被领取")
	require.Len(t, exhausted, 1)
	require.Equal(t, job.ID, exhausted[0].ID)

	var gotJob models.TranslationJob
	require.NoError(t, db.First(&gotJob, job.ID).Error)
	require.Equal(t, models.TranslationJobStatusFailed, gotJob.Status)
	require.Equal(t, "模型调用失败", gotJob.LastError, "预置的失败原因不能被占位文案覆盖")

	var gotArticle models.Article
	require.NoError(t, db.First(&gotArticle, article.ID).Error)
	require.Equal(t, models.TranslationStatusFailed, gotArticle.TranslationStatus)
	require.Equal(t, "模型调用失败", gotArticle.TranslationError)
}

// 租约 fencing：作业被回收重领后，旧持有者的完成写入必须被拒且不落库。
func TestMarkTranslationJobCompletedRejectsLostLease(t *testing.T) {
	db, _ := setupTranslationClaimTestDB(t)
	feed, article := seedTranslationArticle(t, db, "translation-fencing")
	_, err := EnqueueTranslation(db, article.ID, feed.ID, models.TranslationReasonArticleCreated, false)
	require.NoError(t, err)

	stale, _, err := ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Len(t, stale, 1)
	require.NoError(t, db.Model(&models.TranslationJob{}).Where("id = ?", stale[0].ID).
		Update("lease_expires_at", time.Now().Add(-time.Minute)).Error)

	fresh, _, err := ClaimTranslationJobs(db, 1, time.Minute)
	require.NoError(t, err)
	require.Len(t, fresh, 1)
	require.Equal(t, 2, fresh[0].AttemptCount)

	err = MarkTranslationJobCompleted(db, stale[0], models.TranslationStatusComplete, "译名", "译文")
	require.ErrorIs(t, err, ErrTranslationLeaseLost)

	var gotArticle models.Article
	require.NoError(t, db.First(&gotArticle, article.ID).Error)
	require.Empty(t, gotArticle.TranslatedContent, "丢租约的写入一个字都不能落库")
	require.Empty(t, gotArticle.TranslatedTitle)
	require.Nil(t, gotArticle.TranslatedAt)
	require.NotEqual(t, models.TranslationStatusComplete, gotArticle.TranslationStatus)

	var gotJob models.TranslationJob
	require.NoError(t, db.First(&gotJob, stale[0].ID).Error)
	require.Equal(t, models.TranslationJobStatusLeased, gotJob.Status, "新租约不能被旧持有者改写")
	require.Equal(t, 2, gotJob.AttemptCount)
}
