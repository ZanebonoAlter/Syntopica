package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/reader"
	tagqueue "syntopica-backend/internal/tagmanagement/handler"
	tagmanrepo "syntopica-backend/internal/tagmanagement/repository"
)

// setupPollTestDB wires an isolated Postgres (testcontainers) schema into
// every store the poll bundle reads: scheduler enrichment (admin repository),
// tag-queue counters (tagmanagement repository singleton) and notifications.
func setupPollTestDB(t *testing.T) {
	t.Helper()
	db := testutil.SetupTestDB(t)
	database.DB = db
	repository.InitRepository(db)
	reader.InitRepository(db)
	tagmanrepo.InitRepository(db)
}

func newPollRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	api := r.Group("/api")
	api.GET("/poll", GetPollBundle)
	api.GET("/schedulers/status", GetSchedulersStatus)
	api.GET("/tag-queue/status", tagqueue.GetTagQueueStatus)
	api.GET("/notifications/unread-count", GetUnreadCount)
	return r
}

// TestPollBundle pins the client-poll-budget contract: one request carries
// all resident status payloads (schedulers incl. top-level
// analysis_paused/ai_healthy, tag-queue counters, embedding-queue counters,
// unread count).
func TestPollBundle(t *testing.T) {
	if testing.Short() {
		t.Skip("requires Postgres (testcontainers)")
	}
	setupPollTestDB(t)
	t.Cleanup(func() { Reg = nil })
	Reg = &fakeRegistry{
		items: map[string]interface{}{"daily_report": fakeScheduler{}},
		order: []string{"daily_report"},
	}

	// recent_ingests seed: same feed, archived row is the newer ingest so the
	// assertions cover both ordering (created_at DESC) and the archived-up
	// exception (入库流量不过滤 archived).
	db := database.DB
	feed := models.Feed{Title: "入站源", URL: "https://example.com/recent-ingests-poll-test"}
	require.NoError(t, db.Create(&feed).Error)
	now := time.Now().UTC()
	archived := models.Article{
		FeedID:    feed.ID,
		Title:     "归档的新入站文章",
		Link:      "https://example.com/recent-ingests-archived",
		Archived:  true,
		CreatedAt: now,
	}
	normal := models.Article{
		FeedID:    feed.ID,
		Title:     "正常旧入站文章",
		Link:      "https://example.com/recent-ingests-normal",
		CreatedAt: now.Add(-time.Hour),
	}
	require.NoError(t, db.Create(&archived).Error)
	require.NoError(t, db.Create(&normal).Error)

	code, body := doJSON(t, newPollRouter(), "/api/poll")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["success"])

	// data carries the three sections — existing structure for schedulers.
	data, ok := body["data"].(map[string]any)
	require.True(t, ok, "data should be an object, got %T", body["data"])
	schedulers, ok := data["schedulers"].([]any)
	require.True(t, ok, "data.schedulers should be an array, got %T", data["schedulers"])
	require.Len(t, schedulers, 1)

	// tag_queue counters — key set mirrors GET /api/tag-queue/status.
	tagQueue, ok := data["tag_queue"].(map[string]any)
	require.True(t, ok, "tag_queue missing from bundle: %v", body)
	for _, key := range []string{"pending", "processing", "completed", "failed", "total"} {
		require.Contains(t, tagQueue, key)
	}

	// notifications.unread.
	notifications, ok := data["notifications"].(map[string]any)
	require.True(t, ok, "notifications missing from bundle: %v", body)
	require.Contains(t, notifications, "unread")

	// recent_ingests — 最近入站信号：数组、created_at 倒序、含 archived 行、
	// 窄投影字段齐（id/feed_id/feed_title/title/created_at）。
	recentRaw, exists := data["recent_ingests"]
	require.True(t, exists, "recent_ingests missing from bundle: %v", body)
	recent, ok := recentRaw.([]any)
	require.True(t, ok, "data.recent_ingests should be an array, got %T", recentRaw)
	require.Len(t, recent, 2)
	for _, item := range recent {
		row, ok := item.(map[string]any)
		require.True(t, ok, "recent_ingests item should be an object, got %T", item)
		for _, key := range []string{"id", "feed_id", "feed_title", "title", "created_at"} {
			require.Contains(t, row, key)
		}
		require.Equal(t, feed.Title, row["feed_title"])
		require.Equal(t, float64(feed.ID), row["feed_id"])
	}
	newest := recent[0].(map[string]any)
	older := recent[1].(map[string]any)
	require.Equal(t, float64(archived.ID), newest["id"], "newer archived ingest must come first")
	require.Equal(t, archived.Title, newest["title"])
	require.Equal(t, float64(normal.ID), older["id"])
	require.Equal(t, normal.Title, older["title"])

	// embedding_queue counters — the second queue of the daily-report
	// double-drain predicate (unit: tags, not articles). Key set mirrors the
	// snapshot struct.
	embeddingQueue, ok := data["embedding_queue"].(map[string]any)
	require.True(t, ok, "embedding_queue missing from bundle: %v", body)
	for _, key := range []string{"pending", "processing", "completed", "failed", "total", "completed_today"} {
		require.Contains(t, embeddingQueue, key)
	}

	// Top-level semantics preserved for zero-consumer-change distribution.
	require.Contains(t, body, "analysis_paused")
	require.Contains(t, body, "ai_healthy")
	require.Contains(t, body, "server_time")

	// Legacy endpoints stay registered and answer 200 so already-open tabs
	// never see a 404 (same test as the bundle: the tag-queue status reader
	// singleton binds once per process, so both legs must share one setup).
	r := newPollRouter()
	for _, path := range []string{
		"/api/schedulers/status",
		"/api/tag-queue/status",
		"/api/notifications/unread-count",
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		require.Equal(t, http.StatusOK, w.Code, "legacy endpoint %s must stay 200", path)
	}
}
