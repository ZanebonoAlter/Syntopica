package airouter

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"syntopica-backend/internal/models"
)

// rework-ai-model-manager-and-nav-badges 2.1：模型级测试的超时取 min(上限, vendor.timeout_seconds)，
// 供应商配的 600s 不该被等满。
func TestTestModelConnectionTimeoutUsesSmallerOfCapAndVendor(t *testing.T) {
	previous := modelTestTimeout
	modelTestTimeout = 200 * time.Millisecond
	t.Cleanup(func() { modelTestTimeout = previous })

	srv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		// 先排干请求体：服务端只在请求体读完后才后台监听连接，才能感知客户端超时断开。
		_, _ = io.Copy(io.Discard, r.Body)
		select {
		case <-r.Context().Done():
		case <-time.After(10 * time.Second): // 兜底，保证 Close 不会永久阻塞
		}
	}))
	t.Cleanup(srv.Close)

	vendor := models.AIVendor{ProviderType: ProviderTypeOpenAICompatible, BaseURL: srv.URL + "/v1", TimeoutSeconds: 600}
	model := models.AIModel{Name: "slow-model", ModelKind: ModelKindLLM}

	started := time.Now()
	_, err := TestModelConnection(context.Background(), vendor, model)
	require.Error(t, err)
	require.Contains(t, err.Error(), "context deadline exceeded")
	require.Less(t, time.Since(started), 5*time.Second)
}

// 未知供应商类型：unsupported，不发请求。
func TestTestModelConnectionRejectsUnsupportedVendor(t *testing.T) {
	_, err := TestModelConnection(context.Background(), models.AIVendor{ProviderType: "mystery"},
		models.AIModel{Name: "x", ModelKind: ModelKindLLM})
	require.Error(t, err)
	require.Contains(t, err.Error(), "unsupported")
}
