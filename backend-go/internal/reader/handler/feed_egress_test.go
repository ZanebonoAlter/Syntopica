package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"syscall"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/httpclient"
	"syntopica-backend/internal/platform/safefetch"
	"syntopica-backend/internal/reader/service"
)

func callFeedPreview(t *testing.T, body string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/feeds/fetch", bytes.NewBufferString(body))
	ctx.Request.Header.Set("Content-Type", "application/json")
	FetchFeed(ctx)
	return rec
}

func TestFeedPreviewAndCreateShareCrawlPolicy(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	refreshes := stubRefreshFeedWorker(t)
	t.Cleanup(service.SetSubscriptionFetcher(nil))

	const target = "http://192.0.2.19/feed.xml"
	var calls atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.String() != target {
			t.Errorf("proxy received %q, want %q", r.URL, target)
		}
		_, _ = fmt.Fprint(w, handlerValidRSS)
	}))
	defer proxy.Close()
	require.NoError(t, httpclient.SetProxy(proxy.URL))
	t.Cleanup(func() { require.NoError(t, httpclient.SetProxy("")) })

	body := `{"url":"` + target + `"}`
	preview := callFeedPreview(t, body)
	require.Equal(t, http.StatusOK, preview.Code, preview.Body.String())
	var response struct {
		Data struct {
			Title       string `json:"title"`
			Description string `json:"description"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(preview.Body.Bytes(), &response))
	require.Equal(t, "H", response.Data.Title)
	require.Equal(t, "d", response.Data.Description)

	create := callCreateFeed(t, body)
	require.Equal(t, http.StatusCreated, create.Code, create.Body.String())
	refreshes.waitFor(t, 1)
	var feed models.Feed
	require.NoError(t, db.Where("url = ?", target).First(&feed).Error)
	require.Equal(t, response.Data.Title, feed.Title)
	require.Equal(t, response.Data.Description, feed.Description)
	require.EqualValues(t, 2, calls.Load())
}

func TestFeedPreviewAndCreateReturnFiveSafeErrorCodes(t *testing.T) {
	setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	require.NoError(t, httpclient.SetProxy(""))

	const sensitive = "http://secret-user:secret-pass@10.0.0.7/intranet?token=secret-token"
	unreachable := fmt.Errorf("dial %s: %w", sensitive, syscall.ENETUNREACH)
	for _, tc := range []struct {
		code    string
		message string
		err     error
	}{
		{"target_unreachable", "检查地址", &net.DNSError{Name: sensitive, IsNotFound: true}},
		{"proxy_required", "配置出站代理", unreachable},
		{"proxy_unreachable", "回退直连也失败", &httpclient.ProxyUnreachableError{Err: unreachable}},
		{"not_a_feed", "不是 RSS 或 Atom", nil},
		{"internal_address_forbidden", "未经授权不允许访问", fmt.Errorf("blocked %s: %w", sensitive, &safefetch.PrivateAddressError{IP: net.ParseIP("10.0.0.7")})},
	} {
		t.Run(tc.code, func(t *testing.T) {
			t.Cleanup(service.SetSubscriptionFetcher(func(context.Context, string, safefetch.Options) (*safefetch.Result, error) {
				return &safefetch.Result{StatusCode: http.StatusOK, Body: []byte("<html>" + sensitive + "</html>")}, tc.err
			}))
			const body = `{"url":"https://example.com/feed"}`
			preview, create := callFeedPreview(t, body), callCreateFeed(t, body)
			require.JSONEq(t, preview.Body.String(), create.Body.String())
			for _, response := range []*httptest.ResponseRecorder{preview, create} {
				require.Equal(t, http.StatusBadRequest, response.Code)
				var payload struct {
					Code    string `json:"error_code"`
					Message string `json:"error"`
				}
				require.NoError(t, json.Unmarshal(response.Body.Bytes(), &payload))
				require.Equal(t, tc.code, payload.Code)
				require.Contains(t, payload.Message, tc.message)
				for _, secret := range []string{sensitive, "10.0.0.7", "intranet", "secret-user", "secret-pass", "secret-token"} {
					require.NotContains(t, response.Body.String(), secret)
				}
			}
		})
	}
}

func TestFeedPreviewAndCreateRejectPrivateTargetsWithoutLeaking(t *testing.T) {
	db := setupCreateFeedHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	t.Cleanup(service.SetSubscriptionFetcher(nil))

	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { calls.Add(1) }))
	defer server.Close()
	require.NoError(t, httpclient.SetProxy(server.URL))
	t.Cleanup(func() { require.NoError(t, httpclient.SetProxy("")) })

	privateURL := server.URL + "/intranet?token=secret-token"
	credentialURL := "http://secret-user:secret-pass@127.0.0.1/intranet?token=secret-token"
	for _, tc := range []struct{ url, code string }{
		{privateURL, "internal_address_forbidden"},
		{credentialURL, "target_unreachable"},
	} {
		body := `{"url":"` + tc.url + `"}`
		preview, create := callFeedPreview(t, body), callCreateFeed(t, body)
		require.JSONEq(t, preview.Body.String(), create.Body.String())
		for _, response := range []*httptest.ResponseRecorder{preview, create} {
			require.Equal(t, http.StatusBadRequest, response.Code)
			actual := response.Body.String()
			require.Contains(t, actual, `"error_code":"`+tc.code+`"`)
			for _, secret := range []string{tc.url, "127.0.0.1", "intranet", "secret-user", "secret-pass", "secret-token"} {
				require.NotContains(t, actual, secret)
			}
		}
	}
	require.Zero(t, calls.Load(), "neither direct nor proxy may receive a rejected request")
	var count int64
	require.NoError(t, db.Model(&models.Feed{}).Count(&count).Error)
	require.Zero(t, count)
}
