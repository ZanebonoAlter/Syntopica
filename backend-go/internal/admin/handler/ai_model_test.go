package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/modelcatalog"
)

// rework-ai-model-manager-and-nav-badges 2.1 / 2.3：模型级测试与 models.dev 目录查询端点。
// 上游一律用 httptest 假服务，不碰真实网络。

type capturedRequest struct {
	path string
	body map[string]any
}

// captureUpstream 起假上游，记录每个请求的路径与 JSON 请求体；响应由 respond 决定。
func captureUpstream(t *testing.T, respond http.HandlerFunc) (*httptest.Server, *[]capturedRequest) {
	t.Helper()
	var mu sync.Mutex
	var requests []capturedRequest
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		mu.Lock()
		requests = append(requests, capturedRequest{path: r.URL.Path, body: body})
		mu.Unlock()
		respond(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv, &requests
}

func chatOK(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"pong"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`))
}

func pointVendorAt(t *testing.T, db *gorm.DB, vendor models.AIVendor, srv *httptest.Server, timeoutSeconds int) {
	t.Helper()
	require.NoError(t, db.Model(&vendor).Updates(map[string]any{
		"base_url": srv.URL + "/v1", "timeout_seconds": timeoutSeconds,
	}).Error)
}

func TestTestAIModelLLMSuccess(t *testing.T) {
	db := setupAIAdminTestDB(t)
	srv, requests := captureUpstream(t, chatOK)
	vendor, seeded := seedVendorWithModels(t, db, "local", "qwen3")
	pointVendorAt(t, db, vendor, srv, 600)
	var before models.AIModel
	require.NoError(t, db.First(&before, seeded[0].ID).Error)

	rec := invokeHandler(t, TestAIModel, http.MethodPost, "/api/ai/models/:id/test", paramID("id", seeded[0].ID), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body := decodeAIAdminBody(t, rec)
	require.Equal(t, true, body["success"])
	require.NotEmpty(t, body["message"])
	data := body["data"].(map[string]any)
	require.Equal(t, "llm", data["model_kind"])
	require.GreaterOrEqual(t, data["latency_ms"].(float64), float64(0))

	// 最小请求：目标模型、max_tokens=1、一条 user "ping"。
	require.Len(t, *requests, 1)
	sent := (*requests)[0]
	require.Equal(t, "/v1/chat/completions", sent.path)
	require.Equal(t, "qwen3", sent.body["model"])
	require.Equal(t, float64(1), sent.body["max_tokens"])
	require.Equal(t, "ping", sent.body["messages"].([]any)[0].(map[string]any)["content"])

	// 不写调用日志、不改模型行。
	var logs int64
	require.NoError(t, db.Model(&models.AICallLog{}).Count(&logs).Error)
	require.Zero(t, logs)
	var after models.AIModel
	require.NoError(t, db.First(&after, seeded[0].ID).Error)
	require.Equal(t, before, after)
}

func TestTestAIModelEmbeddingSuccess(t *testing.T) {
	db := setupAIAdminTestDB(t)
	respond := func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"embedding":[0.1,0.2],"index":0}],"model":"bge-m3","usage":{"prompt_tokens":1,"total_tokens":1}}`))
	}
	srv, requests := captureUpstream(t, respond)
	vendor, _ := seedVendorWithModels(t, db, "local")
	pointVendorAt(t, db, vendor, srv, 600)
	// 未启用的 embedding 模型也要能测：模型级测试不看启用状态。
	emb := models.AIModel{VendorID: vendor.ID, Name: "bge-m3", ModelKind: airouter.ModelKindEmbedding, Enabled: false}
	require.NoError(t, db.Create(&emb).Error)

	rec := invokeHandler(t, TestAIModel, http.MethodPost, "/api/ai/models/:id/test", paramID("id", emb.ID), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body := decodeAIAdminBody(t, rec)
	require.Equal(t, true, body["success"])
	require.Equal(t, "embedding", body["data"].(map[string]any)["model_kind"])

	require.Len(t, *requests, 1)
	sent := (*requests)[0]
	require.Equal(t, "/v1/embeddings", sent.path)
	require.Equal(t, []any{"ping"}, sent.body["input"])
	require.Equal(t, "bge-m3", sent.body["model"])
}

func TestTestAIModelUpstreamFailureIsBusinessResult(t *testing.T) {
	db := setupAIAdminTestDB(t)
	respond := func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":{"message":"Invalid API key","type":"invalid_request_error"}}`))
	}
	srv, requests := captureUpstream(t, respond)
	vendor, seeded := seedVendorWithModels(t, db, "local", "qwen3")
	pointVendorAt(t, db, vendor, srv, 600)
	path := "/api/ai/models/:id/test"

	rec := invokeHandler(t, TestAIModel, http.MethodPost, path, paramID("id", seeded[0].ID), nil)
	require.Equal(t, http.StatusOK, rec.Code, "上游失败是业务结果，不是 5xx")
	body := decodeAIAdminBody(t, rec)
	require.Equal(t, false, body["success"])
	require.Contains(t, body["message"], "Invalid API key")
	require.Equal(t, "llm", body["data"].(map[string]any)["model_kind"])

	// 未知供应商类型：unsupported 并跳过，不再发请求。
	require.NoError(t, db.Model(&vendor).Update("provider_type", "mystery").Error)
	rec = invokeHandler(t, TestAIModel, http.MethodPost, path, paramID("id", seeded[0].ID), nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body = decodeAIAdminBody(t, rec)
	require.Equal(t, false, body["success"])
	require.Contains(t, body["message"], "unsupported")
	require.Len(t, *requests, 1)
}

func TestTestAIModelNotFoundAndBadRequest(t *testing.T) {
	setupAIAdminTestDB(t)
	path := "/api/ai/models/:id/test"

	rec := invokeHandler(t, TestAIModel, http.MethodPost, path, paramID("id", 9999), nil)
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Contains(t, decodeAIAdminBody(t, rec)["error"], "model not found")

	rec = invokeHandler(t, TestAIModel, http.MethodPost, path, gin.Params{{Key: "id", Value: "abc"}}, nil)
	require.Equal(t, http.StatusBadRequest, rec.Code)
}

// 供应商超时 1 秒：请求约 1 秒后被截断并返回 success=false，而不是等 client 默认的 600 秒。
func TestTestAIModelTimesOutAtVendorTimeout(t *testing.T) {
	db := setupAIAdminTestDB(t)
	release := make(chan struct{})
	respond := func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done(): // 客户端超时断开后立刻结束
		case <-time.After(10 * time.Second): // 兜底，保证 Close 不会永久阻塞
		}
	}
	srv, _ := captureUpstream(t, respond)
	t.Cleanup(func() { close(release) })
	vendor, seeded := seedVendorWithModels(t, db, "local", "qwen3")
	pointVendorAt(t, db, vendor, srv, 1)

	started := time.Now()
	rec := invokeHandler(t, TestAIModel, http.MethodPost, "/api/ai/models/:id/test", paramID("id", seeded[0].ID), nil)
	require.Less(t, time.Since(started), 5*time.Second)
	require.Equal(t, http.StatusOK, rec.Code)
	body := decodeAIAdminBody(t, rec)
	require.Equal(t, false, body["success"])
	// ctx 与 http.Client.Timeout 同时 1s，具体文案在 context deadline exceeded / Client.Timeout exceeded 间竞态。
	message := strings.ToLower(body["message"].(string))
	require.True(t, strings.Contains(message, "timeout") || strings.Contains(message, "deadline"), body["message"])
	require.Greater(t, body["data"].(map[string]any)["latency_ms"].(float64), float64(0))
}

func TestLookupModelMetadata(t *testing.T) {
	setupAIAdminTestDB(t)
	srv, _ := captureUpstream(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"anthropic":{"id":"anthropic","name":"Anthropic","models":{"claude-sonnet-4":{"name":"Claude Sonnet 4","modalities":{"input":["text","image"]},"limit":{"context":200000,"output":64000}},"claude-nomod":{"name":"Claude NoMod","limit":{"context":1000}}}}}`))
	})
	previous := lookupModelMetadata
	t.Cleanup(func() { lookupModelMetadata = previous })
	lookupModelMetadata = modelcatalog.New(modelcatalog.WithBaseURL(srv.URL)).Lookup
	path := "/api/ai/model-catalog/lookup?model=claude-sonnet-4&vendor=anthropic"

	rec := invokeHandler(t, LookupModelMetadata, http.MethodGet, path, nil, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body := decodeAIAdminBody(t, rec)
	require.Equal(t, true, body["success"])
	require.Equal(t, true, body["found"])
	require.NotEmpty(t, body["message"])
	require.NotContains(t, body, "reason")
	data := body["data"].(map[string]any)
	require.Equal(t, "models.dev", data["source"])
	require.Equal(t, "anthropic", data["provider_id"])
	require.Equal(t, "Claude Sonnet 4", data["model_name"])
	require.Equal(t, float64(200000), data["context_window"])
	require.Equal(t, float64(64000), data["max_output_tokens"])
	require.Equal(t, true, data["supports_vision"])

	// 目录未提供图片模态信息：supports_vision 序列化为 JSON null（不输出 false）。
	rec = invokeHandler(t, LookupModelMetadata, http.MethodGet, "/api/ai/model-catalog/lookup?model=claude-nomod", nil, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body = decodeAIAdminBody(t, rec)
	require.Equal(t, true, body["found"])
	data = body["data"].(map[string]any)
	require.Contains(t, data, "supports_vision")
	require.Nil(t, data["supports_vision"])

	// 未命中：200 + not_found，不带 data。
	rec = invokeHandler(t, LookupModelMetadata, http.MethodGet, "/api/ai/model-catalog/lookup?model=nope", nil, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body = decodeAIAdminBody(t, rec)
	require.Equal(t, false, body["found"])
	require.Equal(t, "not_found", body["reason"])
	require.NotContains(t, body, "data")
	require.NotEmpty(t, body["message"])

	// 上游不可达：200 + upstream_unavailable，不报 5xx。
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	lookupModelMetadata = modelcatalog.New(modelcatalog.WithBaseURL(closed.URL)).Lookup
	rec = invokeHandler(t, LookupModelMetadata, http.MethodGet, path, nil, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	body = decodeAIAdminBody(t, rec)
	require.Equal(t, false, body["found"])
	require.Equal(t, "upstream_unavailable", body["reason"])
	require.NotContains(t, body, "data")
	require.NotEmpty(t, body["message"])

	// 缺 model 参数 → 400。
	rec = invokeHandler(t, LookupModelMetadata, http.MethodGet, "/api/ai/model-catalog/lookup?vendor=anthropic", nil, nil)
	require.Equal(t, http.StatusBadRequest, rec.Code)
}
