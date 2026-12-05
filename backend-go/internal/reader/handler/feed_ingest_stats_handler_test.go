package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/reader/repository"
)

// 用例来源：openspec/changes/add-home-pipeline-status-page tasks 1.1 / 11.1（永久·API 主线）。
// 端点：GET /api/feeds/ingest-stats?hours=24（home-pipeline-data spec「ingest-stats
// 端点契约」+「ingest-stats 口径」；article-retention spec 的显式例外）。

// sqlRecorder records every statement GORM runs against a *gorm.DB so a test
// can assert an endpoint only issued SELECTs (read-only, no writes).
type sqlRecorder struct {
	logger.Interface
	mu    sync.Mutex
	stmts []string
}

func (r *sqlRecorder) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	sql, _ := fc()
	r.mu.Lock()
	r.stmts = append(r.stmts, sql)
	r.mu.Unlock()
}

func (r *sqlRecorder) statements() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]string, len(r.stmts))
	copy(out, r.stmts)
	return out
}

// reset drops statements recorded so far (seeding writes go through the same
// logger), so a test can assert only what the endpoint under test issued.
func (r *sqlRecorder) reset() {
	r.mu.Lock()
	r.stmts = nil
	r.mu.Unlock()
}

func setupIngestStatsTest(t *testing.T) (*gorm.DB, *gin.Engine, *sqlRecorder) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:ingest_stats_%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.Feed{}, &models.Article{}))
	rec := &sqlRecorder{Interface: logger.Discard}
	db.Config.Logger = rec
	database.DB = db
	repository.InitRepository(db)

	gin.SetMode(gin.TestMode)
	r := gin.New()
	feeds := r.Group("/api/feeds")
	// 与 routes.go 相同的注册方式：静态段先于 /:feed_id。
	feeds.GET("/ingest-stats", GetIngestStats)
	feeds.GET("/:feed_id", GetFeed)
	// 存量统计端点一并挂上，用来断言「同一请求不改存量统计的归档过滤」。
	articles := r.Group("/api/articles")
	articles.GET("/stats", GetArticlesStats)
	return db, r, rec
}

// seedIngestArticle seeds one article with independent pub_date / created_at
// ages so each 口径 branch (created_at vs pub_date, archived or not) can be
// exercised deterministically against "now".
func seedIngestArticle(t *testing.T, db *gorm.DB, feedID uint, pubAge, createdAge time.Duration, archived bool) models.Article {
	t.Helper()
	n := time.Now().UnixNano()
	pubDate := time.Now().Add(-pubAge)
	article := models.Article{
		FeedID:    feedID,
		Title:     fmt.Sprintf("a-%d", n),
		Link:      fmt.Sprintf("https://example.com/a-%d", n),
		PubDate:   &pubDate,
		CreatedAt: time.Now().Add(-createdAge),
		Archived:  archived,
	}
	require.NoError(t, db.Create(&article).Error)
	return article
}

type ingestStatsFeed struct {
	FeedID float64 `json:"feed_id"`
	Count  int64   `json:"count"`
}

type ingestStatsBody struct {
	Success bool `json:"success"`
	Data    struct {
		Hours int               `json:"hours"`
		Total int64             `json:"total"`
		Feeds []ingestStatsFeed `json:"feeds"`
	} `json:"data"`
}

func callIngestStats(t *testing.T, r *gin.Engine, query string) (int, ingestStatsBody, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/feeds/ingest-stats"+query, nil))
	var body ingestStatsBody
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body), rec.Body.String())
	return rec.Code, body, rec.Body.String()
}

func countsByFeed(feeds []ingestStatsFeed) map[float64]int64 {
	out := make(map[float64]int64, len(feeds))
	for _, f := range feeds {
		out[f.FeedID] = f.Count
	}
	return out
}

// 窗口下界按 articles.created_at 下推、不过滤 archived：「pub_date 30 天前 +
// created_at 10 分钟前 + 已归档」计入；「pub_date 今天 + created_at 3 天前」在 24h
// 窗内不计入、在 168h 窗内计入（窗口参数确实参与下界）。
func TestIngestStats_WindowIsCreatedAtAndKeepsArchived(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	fresh := seedIngestArticle(t, db, feed.ID, 30*24*time.Hour, 10*time.Minute, true)
	old := seedIngestArticle(t, db, feed.ID, 0, 72*time.Hour, false)

	code, body, raw := callIngestStats(t, r, "?hours=24")
	require.Equal(t, http.StatusOK, code, raw)
	require.True(t, body.Success)
	require.Equal(t, int64(1), body.Data.Total, "only the freshly ingested (archived) row is inside 24h")
	require.Equal(t, map[float64]int64{float64(feed.ID): 1}, countsByFeed(body.Data.Feeds))

	code, body, raw = callIngestStats(t, r, "?hours=168")
	require.Equal(t, http.StatusOK, code, raw)
	require.Equal(t, int64(2), body.Data.Total, "72h-old row (pub_date today) enters the 168h window")
	require.Equal(t, map[float64]int64{float64(feed.ID): 2}, countsByFeed(body.Data.Feeds))

	// 直接核对种子行确实是「新入库且已归档」与「入库 3 天且未归档」。
	var freshRow, oldRow models.Article
	require.NoError(t, db.First(&freshRow, fresh.ID).Error)
	require.NoError(t, db.First(&oldRow, old.ID).Error)
	require.True(t, freshRow.Archived)
	require.False(t, oldRow.Archived)
}

// 响应形状：data = { hours, total, feeds[]{feed_id, count} }；hours 缺省 24；
// 空库时 feeds 是 [] 不是 null、total 为 0。
func TestIngestStats_ResponseShapeAndDefaultHours(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	seedIngestArticle(t, db, feed.ID, 0, time.Hour, false)

	var raw struct {
		Success bool `json:"success"`
		Data    struct {
			Hours int               `json:"hours"`
			Total int64             `json:"total"`
			Feeds []json.RawMessage `json:"feeds"`
		} `json:"data"`
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/feeds/ingest-stats", nil))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &raw))
	require.True(t, raw.Success)
	require.Equal(t, 24, raw.Data.Hours, "hours defaults to 24")
	require.Equal(t, int64(1), raw.Data.Total)
	require.Len(t, raw.Data.Feeds, 1)
	var keys map[string]interface{}
	require.NoError(t, json.Unmarshal(raw.Data.Feeds[0], &keys))
	require.Len(t, keys, 2, "each feeds[] entry has exactly feed_id and count: %v", keys)
	require.Equal(t, float64(feed.ID), keys["feed_id"], "feed_id is a JSON number (project convention)")
	require.Equal(t, float64(1), keys["count"])

	// 空库：feeds 是 [] 不是 null，total 为 0。
	_, r2, _ := setupIngestStatsTest(t)
	code, body, bodyRaw := callIngestStats(t, r2, "")
	require.Equal(t, http.StatusOK, code, bodyRaw)
	require.Equal(t, int64(0), body.Data.Total)
	require.NotNil(t, body.Data.Feeds, "feeds must be [] rather than null on an empty library")
	require.Empty(t, body.Data.Feeds)
	require.Contains(t, bodyRaw, `"feeds":[]`)
}

// total = Σcount，跨源分组；窗口内 0 篇的源不出现在 feeds[]。
func TestIngestStats_TotalIsSumAcrossFeeds(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	first := seedBHFeed(t, db, "first", true)
	second := seedBHFeed(t, db, "second", true)
	seedBHFeed(t, db, "idle", true) // 窗口内 0 篇 → 不出现
	for i := 0; i < 2; i++ {
		seedIngestArticle(t, db, first.ID, time.Hour, time.Hour, false)
	}
	for i := 0; i < 3; i++ {
		seedIngestArticle(t, db, second.ID, time.Hour, 2*time.Hour, true)
	}

	code, body, raw := callIngestStats(t, r, "?hours=24")
	require.Equal(t, http.StatusOK, code, raw)
	require.Equal(t, int64(5), body.Data.Total)
	require.Equal(t, map[float64]int64{float64(first.ID): 2, float64(second.ID): 3}, countsByFeed(body.Data.Feeds))
	require.Equal(t, []float64{float64(first.ID), float64(second.ID)},
		[]float64{body.Data.Feeds[0].FeedID, body.Data.Feeds[1].FeedID}, "feeds ordered by feed_id")
}

// hours 边界：1 与 168 合法。
func TestIngestStats_HoursBoundariesAccepted(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	seedIngestArticle(t, db, feed.ID, 0, 30*time.Minute, false)

	for _, q := range []string{"?hours=1", "?hours=168"} {
		code, body, raw := callIngestStats(t, r, q)
		require.Equal(t, http.StatusOK, code, q+" "+raw)
		require.Equal(t, int64(1), body.Data.Total, q)
	}
}

// 非法 hours（非整数 / <1 / >168）→ 400 + 统一错误体，不静默回落默认值。
func TestIngestStats_InvalidHoursReturns400(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	seedIngestArticle(t, db, feed.ID, 0, time.Minute, false) // 有数据也不许被当成默认窗返回

	for _, q := range []string{"?hours=abc", "?hours=0", "?hours=-1", "?hours=169", "?hours=1.5", "?hours=24h"} {
		code, _, raw := callIngestStats(t, r, q)
		require.Equal(t, http.StatusBadRequest, code, q+" "+raw)
		require.Contains(t, raw, `"success":false`, q)
		require.Contains(t, raw, "invalid hours", q)
	}
}

// 只读：请求期间只发 SELECT，表行数不变。
func TestIngestStats_IsReadOnly(t *testing.T) {
	db, r, rec := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	seedIngestArticle(t, db, feed.ID, 0, time.Minute, true)

	var articlesBefore int64
	require.NoError(t, db.Model(&models.Article{}).Count(&articlesBefore).Error)
	rec.reset()

	code, _, raw := callIngestStats(t, r, "?hours=24")
	require.Equal(t, http.StatusOK, code, raw)

	stmts := rec.statements()
	require.NotEmpty(t, stmts, "the aggregate must have hit the database")
	for _, s := range stmts {
		upper := strings.ToUpper(strings.TrimSpace(s))
		require.True(t, strings.HasPrefix(upper, "SELECT"), "ingest-stats must only SELECT, got: %s", s)
	}
	var articlesAfter int64
	require.NoError(t, db.Model(&models.Article{}).Count(&articlesAfter).Error)
	require.Equal(t, articlesBefore, articlesAfter)
}

// 同一份已归档新入库数据：ingest-stats 计入，而存量统计 /articles/stats 仍排除
// 归档行（显式例外只落在入库流量统计，存量口径不动）。
func TestIngestStats_StockStatsKeepArchivedFilter(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)
	seedIngestArticle(t, db, feed.ID, 30*24*time.Hour, 10*time.Minute, true) // 归档
	seedIngestArticle(t, db, feed.ID, 0, 10*time.Minute, false)              // 活跃

	_, body, raw := callIngestStats(t, r, "?hours=24")
	require.Equal(t, int64(2), body.Data.Total, raw)

	statsRec := httptest.NewRecorder()
	r.ServeHTTP(statsRec, httptest.NewRequest(http.MethodGet, "/api/articles/stats", nil))
	require.Equal(t, http.StatusOK, statsRec.Code, statsRec.Body.String())
	var stats struct {
		Data struct {
			Total int64 `json:"total"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(statsRec.Body.Bytes(), &stats))
	require.Equal(t, int64(1), stats.Data.Total, "stock statistics must still exclude the archived row")
}

// 端点与既有 GET /api/feeds/:feed_id 路由共存，/ingest-stats 不被当作 feed_id。
func TestIngestStats_RouteCoexistenceWithFeedID(t *testing.T) {
	db, r, _ := setupIngestStatsTest(t)
	feed := seedBHFeed(t, db, "a", true)

	code, _, raw := callIngestStats(t, r, "")
	require.Equal(t, http.StatusOK, code, raw)

	feedRec := httptest.NewRecorder()
	r.ServeHTTP(feedRec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/feeds/%d", feed.ID), nil))
	require.Equal(t, http.StatusOK, feedRec.Code, feedRec.Body.String())
	require.Contains(t, feedRec.Body.String(), `"title":"a"`)
}

// 聚合失败 → 500：把全局仓储指到一个未迁移的库即可触发 SQL 错误。
func TestIngestStats_AggregationFailureReturns500(t *testing.T) {
	_, r, _ := setupIngestStatsTest(t)
	empty, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:broken_ingest_%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	repository.InitRepository(empty)
	defer repository.InitRepository(database.DB)

	code, _, raw := callIngestStats(t, r, "?hours=24")
	require.Equal(t, http.StatusInternalServerError, code, raw)
	require.Contains(t, raw, `"success":false`)
}
