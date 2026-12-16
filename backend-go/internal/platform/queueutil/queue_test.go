package queueutil

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

type testJob struct {
	ID             uint `gorm:"primaryKey"`
	Status         string
	AttemptCount   int
	MaxAttempts    int
	AvailableAt    time.Time
	LeasedAt       *time.Time
	LeaseExpiresAt *time.Time
}

func (testJob) TableName() string {
	return "queueutil_test_jobs"
}

func setupQueueUtilDB(t *testing.T) *gorm.DB {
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

	if err := db.AutoMigrate(&testJob{}); err != nil {
		t.Fatalf("migrate test db: %v", err)
	}
	return db
}

func TestBackoffMinute(t *testing.T) {
	cases := []struct {
		attempt int
		want    time.Duration
	}{
		{0, time.Minute},
		{1, time.Minute},
		{2, 2 * time.Minute},
		{3, 4 * time.Minute},
		{4, 8 * time.Minute},
		{5, 16 * time.Minute},
		{6, 16 * time.Minute},
		{100, 16 * time.Minute},
	}
	for _, tc := range cases {
		if got := BackoffMinute(tc.attempt); got != tc.want {
			t.Errorf("BackoffMinute(%d) = %v, want %v", tc.attempt, got, tc.want)
		}
	}
}

func TestReclaimExpiredLeases(t *testing.T) {
	db := setupQueueUtilDB(t)
	now := time.Now().UTC().Truncate(time.Second)

	expired := now.Add(-time.Minute)
	future := now.Add(time.Minute)
	leasedAt := now.Add(-2 * time.Minute)

	rows := []testJob{
		{ID: 1, Status: "leased", LeasedAt: &leasedAt, LeaseExpiresAt: &expired},
		{ID: 2, Status: "leased", LeasedAt: &leasedAt, LeaseExpiresAt: &future},
		{ID: 3, Status: "leased", LeasedAt: &leasedAt, LeaseExpiresAt: nil},
		{ID: 4, Status: "pending", LeasedAt: &leasedAt, LeaseExpiresAt: &expired},
	}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatalf("seed rows: %v", err)
	}

	if err := ReclaimExpiredLeases(db, &testJob{}, "leased", "pending", now); err != nil {
		t.Fatalf("ReclaimExpiredLeases: %v", err)
	}

	var got []testJob
	if err := db.Order("id ASC").Find(&got).Error; err != nil {
		t.Fatalf("load rows: %v", err)
	}

	if got[0].Status != "pending" || got[0].LeasedAt != nil || got[0].LeaseExpiresAt != nil {
		t.Errorf("expired leased row not reclaimed: %+v", got[0])
	}
	if got[1].Status != "leased" || got[1].LeasedAt == nil || got[1].LeaseExpiresAt == nil {
		t.Errorf("future lease row must stay untouched: %+v", got[1])
	}
	if got[2].Status != "leased" || got[2].LeasedAt == nil || got[2].LeaseExpiresAt != nil {
		t.Errorf("NULL lease_expires_at row must stay untouched: %+v", got[2])
	}
	if got[3].Status != "pending" || got[3].LeasedAt == nil || got[3].LeaseExpiresAt == nil {
		t.Errorf("pending row must stay untouched: %+v", got[3])
	}
}

func TestFailExhaustedPending(t *testing.T) {
	db := setupQueueUtilDB(t)
	now := time.Now().UTC().Truncate(time.Second)
	oldAvailable := now.Add(-time.Hour)

	rows := []testJob{
		{ID: 1, Status: "pending", AttemptCount: 5, MaxAttempts: 5, AvailableAt: oldAvailable},
		{ID: 2, Status: "pending", AttemptCount: 2, MaxAttempts: 5, AvailableAt: oldAvailable},
		{ID: 3, Status: "leased", AttemptCount: 9, MaxAttempts: 5, AvailableAt: oldAvailable},
	}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatalf("seed rows: %v", err)
	}

	if err := FailExhaustedPending(db, &testJob{}, "pending", "failed", now); err != nil {
		t.Fatalf("FailExhaustedPending: %v", err)
	}

	var got []testJob
	if err := db.Order("id ASC").Find(&got).Error; err != nil {
		t.Fatalf("load rows: %v", err)
	}

	if got[0].Status != "failed" || !got[0].AvailableAt.Equal(now) {
		t.Errorf("exhausted pending row should be failed with available_at=now: %+v", got[0])
	}
	if got[0].AttemptCount != 5 || got[0].MaxAttempts != 5 {
		t.Errorf("exhausted row other columns changed: %+v", got[0])
	}
	if got[1].Status != "pending" || !got[1].AvailableAt.Equal(oldAvailable) {
		t.Errorf("pending row below max attempts must stay untouched: %+v", got[1])
	}
	if got[2].Status != "leased" || !got[2].AvailableAt.Equal(oldAvailable) {
		t.Errorf("leased row must stay untouched: %+v", got[2])
	}
}

func TestCountJobStatuses(t *testing.T) {
	db := setupQueueUtilDB(t)

	rows := []testJob{
		{ID: 1, Status: "pending"},
		{ID: 2, Status: "pending"},
		{ID: 3, Status: "leased"},
		{ID: 4, Status: "failed"},
		{ID: 5, Status: "completed"},
	}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatalf("seed rows: %v", err)
	}

	stats, err := CountJobStatuses(db, &testJob{}, "firecrawl jobs", map[string]string{
		"pending": "pending",
		"leased":  "leased",
		"failed":  "failed",
	})
	if err != nil {
		t.Fatalf("CountJobStatuses: %v", err)
	}
	if len(stats) != 3 || stats["pending"] != 2 || stats["leased"] != 1 || stats["failed"] != 1 {
		t.Fatalf("unexpected stats: %#v", stats)
	}

	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("raw db handle: %v", err)
	}
	if err := sqlDB.Close(); err != nil {
		t.Fatalf("close db: %v", err)
	}

	_, err = CountJobStatuses(db, &testJob{}, "firecrawl jobs", map[string]string{"pending": "pending"})
	if err == nil {
		t.Fatal("expected error from closed db")
	}
	if !strings.HasPrefix(err.Error(), "count pending firecrawl jobs: ") {
		t.Errorf("unexpected error message: %v", err)
	}
}
