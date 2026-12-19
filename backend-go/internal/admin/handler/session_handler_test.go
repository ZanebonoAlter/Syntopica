package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/admin/repository"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
)

// setupSessionTestDB migrates ai_call_logs only: retire-otel-tracing dropped
// otel_spans, so GetSession no longer joins a span timeline.
func setupSessionTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.AICallLog{}))
	database.DB = db
	repository.InitRepository(database.DB)
	return db
}

func newSessionContext(sessionID string) (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Params = gin.Params{{Key: "session_id", Value: sessionID}}
	ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)
	return ctx, recorder
}

// TestGetSession_EmptyState verifies the no-data path returns success=true with
// empty arrays (NOT 404), per design §1.4.
func TestGetSession_EmptyState(t *testing.T) {
	setupSessionTestDB(t)

	ctx, recorder := newSessionContext("no-such-session")
	GetSession(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var body map[string]interface{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))
	require.Equal(t, true, body["success"])
	require.Equal(t, "off", body["success_mode"])

	data := body["data"].(map[string]interface{})
	require.Equal(t, "no-such-session", data["session_id"])
	require.Empty(t, data["call_logs"].([]interface{}))
	require.NotContains(t, data, "timeline", "retire-otel-tracing D4: timeline key is gone")

	summary := data["summary"].(map[string]interface{})
	require.Equal(t, float64(0), summary["call_count"])
	require.NotContains(t, summary, "span_count", "span_count counted otel_spans rows; it is gone with the timeline")
	require.Equal(t, float64(0), summary["error_count"])
	require.Nil(t, summary["started_at"])
	require.Nil(t, summary["ended_at"])
	tokens := summary["total_tokens"].(map[string]interface{})
	require.Equal(t, float64(0), tokens["prompt"])
	require.Equal(t, float64(0), tokens["completion"])
	require.Equal(t, float64(0), tokens["total"])
}

// TestGetSession_AggregatesCallLogs verifies the session response still
// aggregates the business call logs (unchanged ai_call_logs query, shared
// trace_id kept on each item) and no longer carries the span timeline.
func TestGetSession_AggregatesCallLogs(t *testing.T) {
	db := setupSessionTestDB(t)
	const sessionID = "sess-aggregate"
	const traceID = "trace-aaa"

	// Two call logs sharing ONE trace_id.
	now := time.Now()
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "daily_report.cluster_tags", SessionID: sessionID, TraceID: traceID,
		Capability: "summary", Success: true, LatencyMs: 100, CreatedAt: now,
	}).Error)
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "daily_report.highlights", SessionID: sessionID, TraceID: traceID,
		Capability: "summary", Success: true, LatencyMs: 200, CreatedAt: now.Add(time.Second),
	}).Error)

	ctx, recorder := newSessionContext(sessionID)
	GetSession(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var body map[string]interface{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))
	require.Equal(t, true, body["success"])

	data := body["data"].(map[string]interface{})
	require.Equal(t, sessionID, data["session_id"])
	require.NotContains(t, data, "timeline")

	summary := data["summary"].(map[string]interface{})
	require.Equal(t, float64(2), summary["call_count"])
	require.NotContains(t, summary, "span_count")
	require.Equal(t, float64(0), summary["error_count"])
	require.NotNil(t, summary["started_at"])
	require.NotNil(t, summary["ended_at"])
	// The call-log time window bounds the summary now that spans are gone.
	require.Equal(t, now.Format(time.RFC3339Nano), summary["started_at"])
	require.Equal(t, now.Add(time.Second).Format(time.RFC3339Nano), summary["ended_at"])

	callLogs := data["call_logs"].([]interface{})
	require.Len(t, callLogs, 2)
	for _, cl := range callLogs {
		m := cl.(map[string]interface{})
		require.Equal(t, traceID, m["trace_id"])
	}
}

// TestGetSession_TokenAggregationAndErrorCount verifies total_tokens sums
// prompt/completion/total across call logs (empty token_usage skipped) and
// error_count counts failed logs.
func TestGetSession_TokenAggregationAndErrorCount(t *testing.T) {
	db := setupSessionTestDB(t)
	const sessionID = "sess-tokens"
	const traceID = "trace-bbb"
	now := time.Now()

	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op1", SessionID: sessionID, TraceID: traceID,
		Success: true, TokenUsage: `{"prompt":100,"completion":20,"total":120}`, CreatedAt: now,
	}).Error)
	// Empty token_usage must be skipped, not counted as parse error.
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op2", SessionID: sessionID, TraceID: traceID,
		Success: false, TokenUsage: "", ErrorCode: "timeout", CreatedAt: now.Add(time.Second),
	}).Error)
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op3", SessionID: sessionID, TraceID: traceID,
		Success: true, TokenUsage: `{"prompt":50,"completion":10,"total":60}`, CreatedAt: now.Add(2 * time.Second),
	}).Error)

	ctx, recorder := newSessionContext(sessionID)
	GetSession(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var body map[string]interface{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))

	summary := body["data"].(map[string]interface{})["summary"].(map[string]interface{})
	require.Equal(t, float64(3), summary["call_count"])
	require.Equal(t, float64(1), summary["error_count"])
	tokens := summary["total_tokens"].(map[string]interface{})
	require.Equal(t, float64(150), tokens["prompt"])
	require.Equal(t, float64(30), tokens["completion"])
	require.Equal(t, float64(180), tokens["total"])
}

// TestGetSession_FailureRowUsageCountedAndReasoningKeyIgnored 锁定失败行
// usage 记账后的聚合口径（fix-deepseek-thinking-empty-response）：修正前失败行
// token_usage 恒 NULL，total_tokens 事实上只含成功行；修正后 empty_response 等
// 失败行开始携带 usage（provider 已真实计费），聚合将其计入总量——账实相符，
// 空思考烧掉的 token 在 session 视图直接可见。reasoning 附加键不破坏三键解析
// （tokenUsageAgg 只读基础三键，未知键被 json.Unmarshal 忽略）。
func TestGetSession_FailureRowUsageCountedAndReasoningKeyIgnored(t *testing.T) {
	db := setupSessionTestDB(t)
	const sessionID = "sess-failure-usage"
	now := time.Now()

	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op-fail", SessionID: sessionID,
		Success: false, ErrorCode: "empty_response",
		TokenUsage:      `{"prompt":100,"completion":1536,"total":1636,"reasoning":1536}`,
		ResponseSnippet: "finish_reason=length; provider returned empty response content",
		CreatedAt:       now,
	}).Error)
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op-ok", SessionID: sessionID,
		Success: true, TokenUsage: `{"prompt":50,"completion":10,"total":60}`, CreatedAt: now.Add(time.Second),
	}).Error)

	ctx, recorder := newSessionContext(sessionID)
	GetSession(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var body map[string]interface{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))

	summary := body["data"].(map[string]interface{})["summary"].(map[string]interface{})
	require.Equal(t, float64(2), summary["call_count"])
	require.Equal(t, float64(1), summary["error_count"])
	tokens := summary["total_tokens"].(map[string]interface{})
	require.Equal(t, float64(150), tokens["prompt"])
	require.Equal(t, float64(1546), tokens["completion"])
	require.Equal(t, float64(1696), tokens["total"])
}

// TestGetSession_MultipleTraceIDs verifies one session spanning two trace_ids
// still returns every call log (the ai_call_logs query is trace-agnostic), with
// no timeline key in the response.
func TestGetSession_MultipleTraceIDs(t *testing.T) {
	db := setupSessionTestDB(t)
	const sessionID = "sess-multi"
	now := time.Now()

	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op1", SessionID: sessionID, TraceID: "trace-1", Success: true, CreatedAt: now,
	}).Error)
	require.NoError(t, db.Create(&models.AICallLog{
		Operation: "op2", SessionID: sessionID, TraceID: "trace-2", Success: true, CreatedAt: now.Add(time.Second),
	}).Error)

	ctx, recorder := newSessionContext(sessionID)
	GetSession(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var body map[string]interface{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &body))

	data := body["data"].(map[string]interface{})
	summary := data["summary"].(map[string]interface{})
	require.Equal(t, float64(2), summary["call_count"])
	require.Len(t, data["call_logs"].([]interface{}), 2)
	require.NotContains(t, data, "timeline")
}
