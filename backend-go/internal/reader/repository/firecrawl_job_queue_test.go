package repository

import (
	"fmt"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
)

func setupFirecrawlJobQueueTestDB(t *testing.T) {
	t.Helper()

	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s-%d?mode=memory&cache=shared", t.Name(), time.Now().UnixNano())), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}

	database.DB = db
	InitRepository(database.DB)
	if err := database.DB.AutoMigrate(&models.Feed{}, &models.Article{}, &models.FirecrawlJob{}); err != nil {
		t.Fatalf("migrate test db: %v", err)
	}
}

func TestEnqueueFirecrawlJobDedupesActiveJob(t *testing.T) {
	setupFirecrawlJobQueueTestDB(t)

	feed := models.Feed{Title: "Feed", URL: fmt.Sprintf("https://example.com/%s", t.Name())}
	if err := database.DB.Create(&feed).Error; err != nil {
		t.Fatalf("create feed: %v", err)
	}

	article := models.Article{FeedID: feed.ID, Title: "Article", Link: "https://example.com/article", FirecrawlStatus: "pending"}
	if err := database.DB.Create(&article).Error; err != nil {
		t.Fatalf("create article: %v", err)
	}

	queue := NewFirecrawlJobQueue(database.DB)
	if err := queue.Enqueue(article); err != nil {
		t.Fatalf("first enqueue: %v", err)
	}
	if err := queue.Enqueue(article); err != nil {
		t.Fatalf("second enqueue: %v", err)
	}

	var count int64
	if err := database.DB.Model(&models.FirecrawlJob{}).Where("article_id = ?", article.ID).Count(&count).Error; err != nil {
		t.Fatalf("count jobs: %v", err)
	}
	if count != 1 {
		t.Fatalf("job count = %d, want 1", count)
	}
}

func TestClaimFirecrawlJobsReclaimsExpiredLease(t *testing.T) {
	setupFirecrawlJobQueueTestDB(t)

	now := time.Now().Add(-time.Hour)
	job := models.FirecrawlJob{
		ArticleID:      1,
		Status:         string(models.JobStatusLeased),
		AttemptCount:   1,
		MaxAttempts:    5,
		AvailableAt:    now,
		LeasedAt:       &now,
		LeaseExpiresAt: &now,
	}
	if err := database.DB.Create(&job).Error; err != nil {
		t.Fatalf("create job: %v", err)
	}

	queue := NewFirecrawlJobQueue(database.DB)
	jobs, err := queue.Claim(1, 5*time.Minute)
	if err != nil {
		t.Fatalf("claim jobs: %v", err)
	}
	if len(jobs) != 1 {
		t.Fatalf("claimed jobs = %d, want 1", len(jobs))
	}
	if jobs[0].Status != string(models.JobStatusLeased) {
		t.Fatalf("job status = %q, want leased", jobs[0].Status)
	}
	if jobs[0].LeaseExpiresAt == nil || !jobs[0].LeaseExpiresAt.After(time.Now()) {
		t.Fatalf("lease expiry = %#v, want future time", jobs[0].LeaseExpiresAt)
	}
}

// Claim 排序：priority DESC → available_at ASC → id ASC；只取 due pending，
// 耗尽行置 failed 不领取，limit 生效，租约字段写回并持久化。
func TestClaimFirecrawlJobsOrdersByPriorityAvailableAtAndID(t *testing.T) {
	setupFirecrawlJobQueueTestDB(t)

	base := time.Now().Truncate(time.Second)
	past := base.Add(-time.Hour)
	rows := []models.FirecrawlJob{
		{ArticleID: 11, Status: string(models.JobStatusPending), Priority: 0, MaxAttempts: 5, AvailableAt: base.Add(-5 * time.Minute)},
		{ArticleID: 12, Status: string(models.JobStatusPending), Priority: 10, MaxAttempts: 5, AvailableAt: base.Add(-time.Minute)},
		{ArticleID: 13, Status: string(models.JobStatusPending), Priority: 0, MaxAttempts: 5, AvailableAt: base.Add(-30 * time.Minute)},
		{ArticleID: 14, Status: string(models.JobStatusPending), Priority: 0, MaxAttempts: 5, AvailableAt: base.Add(-30 * time.Minute)},
		{ArticleID: 15, Status: string(models.JobStatusPending), Priority: 100, MaxAttempts: 5, AvailableAt: base.Add(time.Hour)},
		{ArticleID: 16, Status: string(models.JobStatusPending), Priority: 100, AttemptCount: 5, MaxAttempts: 5, AvailableAt: past},
	}
	if err := database.DB.Create(&rows).Error; err != nil {
		t.Fatalf("seed jobs: %v", err)
	}

	queue := NewFirecrawlJobQueue(database.DB)
	lease := 5 * time.Minute
	before := time.Now()
	firstBatch, err := queue.Claim(2, lease)
	after := time.Now()
	if err != nil {
		t.Fatalf("first claim: %v", err)
	}
	if len(firstBatch) != 2 {
		t.Fatalf("first batch = %d jobs, want 2", len(firstBatch))
	}
	if firstBatch[0].ID != rows[1].ID || firstBatch[1].ID != rows[2].ID {
		t.Fatalf("first batch ids = [%d %d], want [%d %d]", firstBatch[0].ID, firstBatch[1].ID, rows[1].ID, rows[2].ID)
	}
	for _, job := range firstBatch {
		if job.Status != string(models.JobStatusLeased) || job.AttemptCount != 1 {
			t.Errorf("claimed fields not written back: %+v", job)
		}
		if job.LeasedAt == nil || job.LeaseExpiresAt == nil {
			t.Fatalf("claimed job missing lease timestamps: %+v", job)
		}
		if !job.LeaseExpiresAt.Equal(job.LeasedAt.Add(lease)) {
			t.Errorf("lease expiry = %v, want %v", job.LeaseExpiresAt, job.LeasedAt.Add(lease))
		}
		if job.LeasedAt.Before(before.Add(-2*time.Second)) || job.LeasedAt.After(after.Add(2*time.Second)) {
			t.Errorf("leased_at = %v, want near now", job.LeasedAt)
		}
	}

	secondBatch, err := queue.Claim(10, lease)
	if err != nil {
		t.Fatalf("second claim: %v", err)
	}
	if len(secondBatch) != 2 {
		t.Fatalf("second batch = %d jobs, want 2", len(secondBatch))
	}
	if secondBatch[0].ID != rows[3].ID || secondBatch[1].ID != rows[0].ID {
		t.Fatalf("second batch ids = [%d %d], want [%d %d]", secondBatch[0].ID, secondBatch[1].ID, rows[3].ID, rows[0].ID)
	}

	var got []models.FirecrawlJob
	if err := database.DB.Order("id ASC").Find(&got).Error; err != nil {
		t.Fatalf("load jobs: %v", err)
	}
	if got[0].Status != string(models.JobStatusLeased) || got[0].AttemptCount != 1 || got[0].LeasedAt == nil || got[0].LeaseExpiresAt == nil {
		t.Errorf("low late row not persisted as leased: %+v", got[0])
	}
	if got[1].Status != string(models.JobStatusLeased) || got[1].AttemptCount != 1 || got[1].LeasedAt == nil || got[1].LeaseExpiresAt == nil {
		t.Errorf("high priority row not persisted as leased: %+v", got[1])
	}
	if got[4].Status != string(models.JobStatusPending) || got[4].AttemptCount != 0 {
		t.Errorf("future row must not be claimed: %+v", got[4])
	}
	if got[5].Status != string(models.JobStatusFailed) {
		t.Errorf("exhausted row should be failed and unclaimed: %+v", got[5])
	}
}

// MarkCompleted 清空租约与 last_error 并置 completed。
func TestMarkCompletedFirecrawlJobClearsLeaseAndError(t *testing.T) {
	setupFirecrawlJobQueueTestDB(t)

	now := time.Now()
	leaseExpiry := now.Add(time.Minute)
	job := models.FirecrawlJob{
		ArticleID:      31,
		Status:         string(models.JobStatusLeased),
		Priority:       4,
		AttemptCount:   2,
		MaxAttempts:    5,
		AvailableAt:    now,
		LeasedAt:       &now,
		LeaseExpiresAt: &leaseExpiry,
		LastError:      "previous failure",
	}
	if err := database.DB.Create(&job).Error; err != nil {
		t.Fatalf("create job: %v", err)
	}

	if err := NewFirecrawlJobQueue(database.DB).MarkCompleted(job.ID); err != nil {
		t.Fatalf("mark completed: %v", err)
	}

	var got models.FirecrawlJob
	if err := database.DB.First(&got, job.ID).Error; err != nil {
		t.Fatalf("reload job: %v", err)
	}
	if got.Status != string(models.JobStatusCompleted) {
		t.Errorf("status = %q, want completed", got.Status)
	}
	if got.LeasedAt != nil || got.LeaseExpiresAt != nil {
		t.Errorf("lease must be cleared, got leased_at=%v lease_expires_at=%v", got.LeasedAt, got.LeaseExpiresAt)
	}
	if got.LastError != "" {
		t.Errorf("last_error = %q, want empty", got.LastError)
	}
	if got.Priority != 4 || got.AttemptCount != 2 || got.MaxAttempts != 5 {
		t.Errorf("MarkCompleted changed unrelated fields: %+v", got)
	}
}

// MarkFailed 两分支的接线回归。
func TestMarkFailedFirecrawlJobBranches(t *testing.T) {
	setupFirecrawlJobQueueTestDB(t)

	base := time.Now()
	leaseExpiry := base.Add(time.Minute)
	oldAvailable := base.Add(-time.Hour)
	seed := []models.FirecrawlJob{
		{
			ArticleID:      41,
			Status:         string(models.JobStatusLeased),
			AttemptCount:   1,
			MaxAttempts:    5,
			AvailableAt:    oldAvailable,
			LeasedAt:       &base,
			LeaseExpiresAt: &leaseExpiry,
			LastError:      "old",
		},
		{
			ArticleID:      42,
			Status:         string(models.JobStatusLeased),
			AttemptCount:   5,
			MaxAttempts:    5,
			AvailableAt:    oldAvailable,
			LeasedAt:       &base,
			LeaseExpiresAt: &leaseExpiry,
			LastError:      "old",
		},
	}
	if err := database.DB.Create(&seed).Error; err != nil {
		t.Fatalf("seed jobs: %v", err)
	}
	belowJob, maxJob := seed[0], seed[1]

	queue := NewFirecrawlJobQueue(database.DB)
	backoff := 2 * time.Minute
	before := time.Now()
	if err := queue.MarkFailed(belowJob, "transient", backoff); err != nil {
		t.Fatalf("mark failed below max: %v", err)
	}
	if err := queue.MarkFailed(maxJob, "exhausted", 10*time.Minute); err != nil {
		t.Fatalf("mark failed at max: %v", err)
	}
	after := time.Now()

	var gotBelow models.FirecrawlJob
	if err := database.DB.First(&gotBelow, belowJob.ID).Error; err != nil {
		t.Fatalf("reload below-max job: %v", err)
	}
	if gotBelow.Status != string(models.JobStatusPending) {
		t.Errorf("below-max status = %q, want pending", gotBelow.Status)
	}
	if gotBelow.LeasedAt != nil || gotBelow.LeaseExpiresAt != nil {
		t.Errorf("below-max lease must be cleared: %+v", gotBelow)
	}
	if gotBelow.LastError != "transient" {
		t.Errorf("below-max last_error = %q, want transient", gotBelow.LastError)
	}
	if gotBelow.AvailableAt.Before(before.Add(backoff-2*time.Second)) || gotBelow.AvailableAt.After(after.Add(backoff+2*time.Second)) {
		t.Errorf("below-max available_at = %v, want near %v", gotBelow.AvailableAt, before.Add(backoff))
	}

	var gotMax models.FirecrawlJob
	if err := database.DB.First(&gotMax, maxJob.ID).Error; err != nil {
		t.Fatalf("reload max-attempt job: %v", err)
	}
	if gotMax.Status != string(models.JobStatusFailed) {
		t.Errorf("max-attempt status = %q, want failed", gotMax.Status)
	}
	if gotMax.LeasedAt != nil || gotMax.LeaseExpiresAt != nil {
		t.Errorf("max-attempt lease must be cleared: %+v", gotMax)
	}
	if gotMax.LastError != "exhausted" {
		t.Errorf("max-attempt last_error = %q, want exhausted", gotMax.LastError)
	}
	if gotMax.AvailableAt.Before(before.Add(-2*time.Second)) || gotMax.AvailableAt.After(after.Add(2*time.Second)) {
		t.Errorf("max-attempt available_at = %v, want near now", gotMax.AvailableAt)
	}
}
