package queueutil

import (
	"fmt"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

type claimTestJob struct {
	ID             uint `gorm:"primaryKey"`
	Status         string
	Priority       int
	AttemptCount   int
	MaxAttempts    int
	AvailableAt    time.Time
	LeasedAt       *time.Time
	LeaseExpiresAt *time.Time
	LastError      string
	CreatedAt      time.Time
}

func (claimTestJob) TableName() string {
	return "queueutil_claim_test_jobs"
}

func setupClaimTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s-%d?mode=memory&cache=shared", t.Name(), time.Now().UnixNano())), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("raw db handle: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	if err := db.AutoMigrate(&claimTestJob{}); err != nil {
		t.Fatalf("migrate test db: %v", err)
	}
	return db
}

func testClaimOptions(order []string) ClaimOptions[claimTestJob] {
	return ClaimOptions[claimTestJob]{
		PendingStatus: "pending",
		LeasedStatus:  "leased",
		FailedStatus:  "failed",
		Order:         order,
		ID:            func(job *claimTestJob) uint { return job.ID },
		OnClaimed: func(job *claimTestJob, now, leaseExpiry time.Time) {
			job.Status = "leased"
			job.AttemptCount++
			job.LeasedAt = &now
			job.LeaseExpiresAt = &leaseExpiry
		},
	}
}

func TestClaimJobsSortsAndFilters(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)
	past := base.Add(-time.Hour)
	futureExpiry := base.Add(time.Hour)

	oldLow := claimTestJob{Status: "pending", Priority: 0, MaxAttempts: 5, AvailableAt: past, CreatedAt: base.Add(-2 * time.Hour)}
	newHigh := claimTestJob{Status: "pending", Priority: 10, MaxAttempts: 5, AvailableAt: past, CreatedAt: base.Add(-3 * time.Hour)}
	newLow := claimTestJob{Status: "pending", Priority: 0, MaxAttempts: 5, AvailableAt: past, CreatedAt: base.Add(-10 * time.Minute)}
	future := claimTestJob{Status: "pending", Priority: 100, MaxAttempts: 5, AvailableAt: base.Add(time.Hour), CreatedAt: base.Add(-time.Hour)}
	leased := claimTestJob{Status: "leased", Priority: 100, MaxAttempts: 5, AvailableAt: past, CreatedAt: base.Add(-time.Hour), LeasedAt: &past, LeaseExpiresAt: &futureExpiry}
	exhausted := claimTestJob{Status: "pending", Priority: 100, AttemptCount: 5, MaxAttempts: 5, AvailableAt: past, CreatedAt: base.Add(-time.Hour)}
	rows := []claimTestJob{oldLow, newHigh, newLow, future, leased, exhausted}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatalf("seed rows: %v", err)
	}

	lease := 5 * time.Minute
	jobs, err := ClaimJobs(db, &claimTestJob{}, 2, lease, testClaimOptions([]string{"priority DESC", "created_at DESC"}))
	if err != nil {
		t.Fatalf("ClaimJobs: %v", err)
	}
	if len(jobs) != 2 {
		t.Fatalf("claimed jobs = %d, want 2", len(jobs))
	}
	if jobs[0].ID != rows[1].ID || jobs[1].ID != rows[2].ID {
		t.Fatalf("claimed ids = [%d %d], want [%d %d]", jobs[0].ID, jobs[1].ID, rows[1].ID, rows[2].ID)
	}
	for _, job := range jobs {
		if job.Status != "leased" || job.AttemptCount != 1 {
			t.Errorf("claimed job fields not written back: %+v", job)
		}
		if job.LeasedAt == nil || job.LeaseExpiresAt == nil {
			t.Fatalf("leased job missing lease timestamps: %+v", job)
		}
		if !job.LeaseExpiresAt.Equal(job.LeasedAt.Add(lease)) {
			t.Errorf("lease expiry = %v, want %v", job.LeaseExpiresAt, job.LeasedAt.Add(lease))
		}
	}

	var got []claimTestJob
	if err := db.Order("id ASC").Find(&got).Error; err != nil {
		t.Fatalf("load rows: %v", err)
	}
	if got[0].ID != rows[0].ID || got[0].Status != "pending" {
		t.Errorf("old low row should stay pending: %+v", got[0])
	}
	if got[1].ID != rows[1].ID || got[1].Status != "leased" || got[1].AttemptCount != 1 || got[1].LeasedAt == nil || got[1].LeaseExpiresAt == nil {
		t.Errorf("high priority row not persisted as leased: %+v", got[1])
	}
	if got[2].ID != rows[2].ID || got[2].Status != "leased" || got[2].AttemptCount != 1 || got[2].LeasedAt == nil || got[2].LeaseExpiresAt == nil {
		t.Errorf("new low row not persisted as leased: %+v", got[2])
	}
	if got[3].ID != rows[3].ID || got[3].Status != "pending" {
		t.Errorf("future row must not be claimed: %+v", got[3])
	}
	if got[4].ID != rows[4].ID || got[4].Status != "leased" {
		t.Errorf("already leased row must stay leased: %+v", got[4])
	}
	if got[5].ID != rows[5].ID || got[5].Status != "failed" {
		t.Errorf("exhausted row should be failed and unclaimed: %+v", got[5])
	}
}

func TestClaimJobsAlternateOrder(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)

	first := claimTestJob{Status: "pending", MaxAttempts: 5, AvailableAt: base.Add(-10 * time.Minute)}
	second := claimTestJob{Status: "pending", MaxAttempts: 5, AvailableAt: base.Add(-30 * time.Minute)}
	third := claimTestJob{Status: "pending", MaxAttempts: 5, AvailableAt: base.Add(-10 * time.Minute)}
	rows := []claimTestJob{first, second, third}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatalf("seed rows: %v", err)
	}

	jobs, err := ClaimJobs(db, &claimTestJob{}, 3, time.Minute, testClaimOptions([]string{"priority DESC", "available_at ASC", "id ASC"}))
	if err != nil {
		t.Fatalf("ClaimJobs: %v", err)
	}
	if len(jobs) != 3 {
		t.Fatalf("claimed jobs = %d, want 3", len(jobs))
	}
	want := []uint{rows[1].ID, rows[0].ID, rows[2].ID}
	for i, id := range want {
		if jobs[i].ID != id {
			t.Fatalf("claimed ids = [%d %d %d], want %v", jobs[0].ID, jobs[1].ID, jobs[2].ID, want)
		}
	}
}

func TestClaimJobsReclaimsExpiredLease(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)
	expired := base.Add(-time.Hour)

	row := claimTestJob{Status: "leased", AttemptCount: 1, MaxAttempts: 5, AvailableAt: expired, LeasedAt: &expired, LeaseExpiresAt: &expired}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed row: %v", err)
	}

	jobs, err := ClaimJobs(db, &claimTestJob{}, 1, 5*time.Minute, testClaimOptions([]string{"priority DESC", "created_at DESC"}))
	if err != nil {
		t.Fatalf("ClaimJobs: %v", err)
	}
	if len(jobs) != 1 {
		t.Fatalf("claimed jobs = %d, want 1", len(jobs))
	}
	if jobs[0].ID != row.ID || jobs[0].Status != "leased" || jobs[0].AttemptCount != 2 {
		t.Fatalf("claimed job = %+v, want reclaimed leased with attempt 2", jobs[0])
	}
	if jobs[0].LeasedAt == nil || jobs[0].LeaseExpiresAt == nil || !jobs[0].LeaseExpiresAt.After(time.Now()) {
		t.Fatalf("reclaimed job lease timestamps = %+v", jobs[0])
	}

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "leased" || got.AttemptCount != 2 || got.LeasedAt == nil || got.LeaseExpiresAt == nil || !got.LeaseExpiresAt.After(time.Now()) {
		t.Fatalf("persisted reclaimed row = %+v", got)
	}
}

func TestClaimJobsLimitNonPositiveReturnsEmptySlice(t *testing.T) {
	db := setupClaimTestDB(t)
	row := claimTestJob{Status: "pending", MaxAttempts: 5, AvailableAt: time.Now().Add(-time.Hour)}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed row: %v", err)
	}

	for _, limit := range []int{0, -1} {
		jobs, err := ClaimJobs(db, &claimTestJob{}, limit, time.Minute, testClaimOptions([]string{"id ASC"}))
		if err != nil {
			t.Fatalf("ClaimJobs(limit=%d): %v", limit, err)
		}
		if jobs == nil || len(jobs) != 0 {
			t.Fatalf("ClaimJobs(limit=%d) = %#v, want non-nil empty slice", limit, jobs)
		}
	}

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "pending" || got.AttemptCount != 0 {
		t.Fatalf("row must stay untouched when limit <= 0: %+v", got)
	}
}

func TestMarkJobCompleted(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)
	leasedAt := base.Add(-time.Minute)
	leaseExpiry := base.Add(time.Minute)
	availableAt := base.Add(-time.Hour)

	row := claimTestJob{
		Status:         "leased",
		Priority:       7,
		AttemptCount:   2,
		MaxAttempts:    5,
		AvailableAt:    availableAt,
		LeasedAt:       &leasedAt,
		LeaseExpiresAt: &leaseExpiry,
		LastError:      "old failure",
	}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed row: %v", err)
	}

	if err := MarkJobCompleted(db, &claimTestJob{}, row.ID, "completed"); err != nil {
		t.Fatalf("MarkJobCompleted: %v", err)
	}

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "completed" {
		t.Errorf("status = %q, want completed", got.Status)
	}
	if got.LeasedAt != nil || got.LeaseExpiresAt != nil {
		t.Errorf("lease must be cleared, got leased_at=%v lease_expires_at=%v", got.LeasedAt, got.LeaseExpiresAt)
	}
	if got.LastError != "" {
		t.Errorf("last_error = %q, want empty", got.LastError)
	}
	if got.Priority != 7 || got.AttemptCount != 2 || got.MaxAttempts != 5 || !got.AvailableAt.Equal(availableAt) {
		t.Errorf("MarkJobCompleted changed unrelated fields: %+v", got)
	}
}

func TestMarkJobFailedBelowMaxAttempts(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)
	leasedAt := base.Add(-time.Minute)
	leaseExpiry := base.Add(time.Minute)
	availableAt := base.Add(-time.Hour)

	row := claimTestJob{
		Status:         "leased",
		AttemptCount:   1,
		MaxAttempts:    5,
		AvailableAt:    availableAt,
		LeasedAt:       &leasedAt,
		LeaseExpiresAt: &leaseExpiry,
		LastError:      "old",
	}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed row: %v", err)
	}

	backoff := 2 * time.Minute
	before := time.Now()
	if err := MarkJobFailed(db, &claimTestJob{}, row.ID, 1, 5, "boom", backoff, "pending", "failed"); err != nil {
		t.Fatalf("MarkJobFailed: %v", err)
	}
	after := time.Now()

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "pending" {
		t.Errorf("status = %q, want pending", got.Status)
	}
	if got.LeasedAt != nil || got.LeaseExpiresAt != nil {
		t.Errorf("lease must be cleared, got leased_at=%v lease_expires_at=%v", got.LeasedAt, got.LeaseExpiresAt)
	}
	if got.LastError != "boom" {
		t.Errorf("last_error = %q, want boom", got.LastError)
	}
	if got.AvailableAt.Before(before.Add(backoff-2*time.Second)) || got.AvailableAt.After(after.Add(backoff+2*time.Second)) {
		t.Errorf("available_at = %v, want around %v", got.AvailableAt, before.Add(backoff))
	}
}

func TestMarkJobFailedAtMaxAttempts(t *testing.T) {
	db := setupClaimTestDB(t)
	base := time.Now().Truncate(time.Second)
	leasedAt := base.Add(-time.Minute)
	leaseExpiry := base.Add(time.Minute)
	availableAt := base.Add(-time.Hour)

	row := claimTestJob{
		Status:         "leased",
		AttemptCount:   5,
		MaxAttempts:    5,
		AvailableAt:    availableAt,
		LeasedAt:       &leasedAt,
		LeaseExpiresAt: &leaseExpiry,
		LastError:      "old",
	}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed row: %v", err)
	}

	before := time.Now()
	if err := MarkJobFailed(db, &claimTestJob{}, row.ID, 5, 5, "exhausted", 10*time.Minute, "pending", "failed"); err != nil {
		t.Fatalf("MarkJobFailed: %v", err)
	}
	after := time.Now()

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "failed" {
		t.Errorf("status = %q, want failed", got.Status)
	}
	if got.LeasedAt != nil || got.LeaseExpiresAt != nil {
		t.Errorf("lease must be cleared, got leased_at=%v lease_expires_at=%v", got.LeasedAt, got.LeaseExpiresAt)
	}
	if got.LastError != "exhausted" {
		t.Errorf("last_error = %q, want exhausted", got.LastError)
	}
	if got.AvailableAt.Before(before.Add(-2*time.Second)) || got.AvailableAt.After(after.Add(2*time.Second)) {
		t.Errorf("available_at = %v, want near now (backoff ignored at max attempts)", got.AvailableAt)
	}
}

func TestClaimJobsSkipsRowWhenCASLosesRace(t *testing.T) {
	db := setupClaimTestDB(t)
	now := time.Now()
	row := claimTestJob{Status: "pending", MaxAttempts: 5, AvailableAt: now.Add(-time.Minute)}
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("create row: %v", err)
	}

	opts := testClaimOptions([]string{"priority DESC", "created_at DESC"})
	opts.ID = func(*claimTestJob) uint { return row.ID + 9999 }
	called := false
	baseOnClaimed := opts.OnClaimed
	opts.OnClaimed = func(job *claimTestJob, now, leaseExpiry time.Time) {
		called = true
		baseOnClaimed(job, now, leaseExpiry)
	}

	claimed, err := ClaimJobs(db, &claimTestJob{}, 5, time.Minute, opts)
	if err != nil {
		t.Fatalf("ClaimJobs: %v", err)
	}
	if len(claimed) != 0 {
		t.Fatalf("claimed = %d rows, want 0 when CAS affects no row", len(claimed))
	}
	if called {
		t.Fatal("OnClaimed called despite RowsAffected=0")
	}

	var got claimTestJob
	if err := db.First(&got, row.ID).Error; err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if got.Status != "pending" || got.AttemptCount != 0 || got.LeasedAt != nil || got.LeaseExpiresAt != nil {
		t.Errorf("row must stay untouched, got status=%q attempt=%d leased_at=%v lease_expires_at=%v", got.Status, got.AttemptCount, got.LeasedAt, got.LeaseExpiresAt)
	}
}
