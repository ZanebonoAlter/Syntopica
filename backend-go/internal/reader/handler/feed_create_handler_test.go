package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/safefetch"
	"syntopica-backend/internal/reader/repository"
	"syntopica-backend/internal/reader/service"
)

// ── CreateFeed handler 迁移到共享建源服务后的回归（4.5）──
//
// 建源统一走 service.CreateFeedWithVerification：地址规范化 → 安全抓取 + RSS 解析
// 验证 → 短事务按规范化 URL 去重/建源。handler 只做参数解析与错误映射。

const handlerValidRSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>H</title><link>https://example.com</link>
<description>d</description><item><title>i</title><link>https://example.com/1</link></item></channel></rss>`

func setupCreateFeedHandlerTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:create_feed_handler_%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.Feed{}))
	database.DB = db
	repository.InitRepository(database.DB)
	return db
}

// mockHandlerFetch 注入可控抓取，返回调用计数。
func mockHandlerFetch(t *testing.T, status int, body string, err error) *int {
	t.Helper()
	calls := 0
	restore := service.SetSubscriptionFetcher(func(_ context.Context, rawURL string, _ safefetch.Options) (*safefetch.Result, error) {
		calls++
		if err != nil {
			return nil, err
		}
		return &safefetch.Result{StatusCode: status, Body: []byte(body), FinalURL: rawURL}, nil
	})
	t.Cleanup(restore)
	return &calls
}

func callCreateFeed(t *testing.T, body string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/feeds", bytes.NewBufferString(body))
	ctx.Request.Header.Set("Content-Type", "application/json")
	CreateFeed(ctx)
	return rec
}

// 迁移后正常建源：规范化地址 + 安全验证通过 → 201 且落库。
func TestCreateFeedHandlerCreatesVerifiedFeed(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	calls := mockHandlerFetch(t, 200, handlerValidRSS, nil)
	refreshes := stubRefreshFeedWorker(t) // 建源成功会触发首刷 goroutine，必须换装并等它送达

	rec := callCreateFeed(t, `{"url":"HTTPS://Feeds.Example.com:443/tech.xml","title":"Tech"}`)
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	require.Equal(t, 1, *calls)
	refreshes.waitFor(t, 1)

	var feed models.Feed
	require.NoError(t, db.Where("url = ?", "https://feeds.example.com/tech.xml").First(&feed).Error)
	require.Equal(t, "Tech", feed.Title)

	// 同地址重复建源 → 409（复用既有 Feed，不再建第二个）。
	dup := callCreateFeed(t, `{"url":"https://feeds.example.com/tech.xml"}`)
	require.Equal(t, http.StatusConflict, dup.Code, dup.Body.String())

	var count int64
	require.NoError(t, db.Model(&models.Feed{}).Count(&count).Error)
	require.Equal(t, int64(1), count)
}

// stubRefreshFeedWorker 换装创建后首刷的后台 worker 为无副作用收集器（复用 opml_test.go 的
// refreshedFeedIDs）：真实 worker 走网络 + 全局 repository，goroutine 会在用例结束后继续写库。
func stubRefreshFeedWorker(t *testing.T) *refreshedFeedIDs {
	t.Helper()
	collector := &refreshedFeedIDs{}
	prev := refreshFeedWorker
	refreshFeedWorker = collector.record
	t.Cleanup(func() { refreshFeedWorker = prev })
	return collector
}

// 创建成功后异步首刷（spec「创建后自动有内容」「URL 重复不触发首刷」）：走手动刷新同一条
// worker 恰好一次、feed 先被置为 refreshing；响应仍是 201 且结构不变（success/data/
// message）；同地址再建 → 409，不再触发、既有行状态不动。
func TestCreateFeedHandlerTriggersFirstRefreshOnce(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	mockHandlerFetch(t, 200, handlerValidRSS, nil)
	refreshes := stubRefreshFeedWorker(t)

	rec := callCreateFeed(t, `{"url":"https://feeds.example.com/a.xml"}`)
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())

	var body struct {
		Success bool `json:"success"`
		Data    struct {
			ID    uint   `json:"id"`
			Title string `json:"title"`
		} `json:"data"`
		Message string `json:"message"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.True(t, body.Success)
	require.Equal(t, "H", body.Data.Title, "探测标题随创建响应返回（D3）")
	require.Equal(t, "Feed created successfully", body.Message)
	require.NotZero(t, body.Data.ID)

	ids := refreshes.waitFor(t, 1)
	require.Equal(t, []uint{body.Data.ID}, ids, "首刷应针对刚创建的 feed 触发恰好一次")

	var feed models.Feed
	require.NoError(t, db.First(&feed, body.Data.ID).Error)
	require.Equal(t, "refreshing", feed.RefreshStatus, "首刷期间状态与手动刷新一致")
	require.NotNil(t, feed.LastRefreshAt)
	require.Equal(t, "", feed.RefreshError)

	// 同地址重复建源 → 409：不触发首刷，既有行状态不动。
	dup := callCreateFeed(t, `{"url":"https://feeds.example.com/a.xml"}`)
	require.Equal(t, http.StatusConflict, dup.Code, dup.Body.String())
	require.Len(t, refreshes.snapshot(), 1, "409 路径不得再触发首刷")
	require.NoError(t, db.First(&feed, body.Data.ID).Error)
	require.Equal(t, "refreshing", feed.RefreshStatus)
}

// 验证失败不建源也不首刷（spec「验证失败不创建」）：400、零 worker 调用、零落库。
func TestCreateFeedHandlerVerificationFailureDoesNotRefresh(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	mockHandlerFetch(t, 0, "", safefetch.ErrTimeout)
	refreshes := stubRefreshFeedWorker(t)

	rec := callCreateFeed(t, `{"url":"https://example.com/slow"}`)
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Empty(t, refreshes.snapshot(), "验证失败路径不得触发首刷")

	var count int64
	require.NoError(t, db.Model(&models.Feed{}).Count(&count).Error)
	require.Equal(t, int64(0), count)
}

// HTTP 200 但非 RSS → 400，不建源。
func TestCreateFeedHandlerRejectsNonRSSBody(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	mockHandlerFetch(t, 200, "<html><body>nope</body></html>", nil)

	rec := callCreateFeed(t, `{"url":"https://example.com/page"}`)
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), `"error_code":"not_a_feed"`)

	var count int64
	require.NoError(t, db.Model(&models.Feed{}).Count(&count).Error)
	require.Equal(t, int64(0), count)
}

// 非法/超长地址 → 400，且不发起抓取。
func TestCreateFeedHandlerRejectsInvalidURLLocally(t *testing.T) {
	setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	calls := mockHandlerFetch(t, 200, handlerValidRSS, nil)

	for _, body := range []string{
		`{"url":"ftp://example.com/feed"}`,
		`{"url":"https://example.com/"` + strings.Repeat("a", 600) + `"}`,
	} {
		rec := callCreateFeed(t, body)
		require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	}
	require.Equal(t, 0, *calls, "非法地址须在抓取前就地拒绝")
}

// 验证失败错误经 handler 回传为 400 且可读。
func TestCreateFeedHandlerMapsVerificationError(t *testing.T) {
	setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	mockHandlerFetch(t, 0, "", safefetch.ErrTimeout)

	rec := callCreateFeed(t, `{"url":"https://example.com/slow"}`)
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())

	var body struct {
		Success bool   `json:"success"`
		Error   string `json:"error"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.False(t, body.Success)
	// 未配代理时的超时一律提示「可能需要代理」：境外站点被丢包表现为超时而不是
	// ENETUNREACH，只认 errno 会让这一类实际不可达（review R-1）。
	require.Contains(t, body.Error, "可能需要在设置 → 代理中配置出站代理")
	require.Contains(t, rec.Body.String(), `"error_code":"proxy_required"`)
}

// 已配代理时的超时仍归类为目标不可达（代理已在用，不是缺代理）。
func TestCreateFeedHandlerTimeoutWithProxyIsTargetUnreachable(t *testing.T) {
	setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	mockHandlerFetch(t, 0, "", safefetch.ErrTimeout)
	require.NoError(t, httpclient.SetProxy("http://127.0.0.1:1"))
	t.Cleanup(func() { require.NoError(t, httpclient.SetProxy("")) })

	rec := callCreateFeed(t, `{"url":"https://example.com/slow"}`)
	require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	require.Contains(t, rec.Body.String(), `"error_code":"target_unreachable"`)
}
