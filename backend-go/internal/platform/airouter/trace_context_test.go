package airouter

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"go.opentelemetry.io/otel/trace"
	"syntopica-backend/internal/models"
)

// R-1（retire-otel-tracing）：无 provider 时 tracer 只剩 noop，span 不带 trace ID。
// Router.Chat 链起点必须自铸一个合法 trace ID，否则 ai_call_logs.trace_id 全空、
// 降级观测失去分组键。
func TestRouterChatSynthesizesTraceIDForCallLog(t *testing.T) {
	db := setupAIRouterTestDB(t)
	store := NewStore(db)
	seedSingleChatBinding(t, db, "p-trace-id")

	router := NewRouterWithStore(store)
	router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
		"p-trace-id": {content: "ok"},
	}})

	_, err := router.Chat(context.Background(), ChatRequest{
		Operation:  "test.trace_id",
		Capability: CapabilitySummary,
		Messages:   []Message{{Role: "user", Content: "hi"}},
	})
	require.NoError(t, err)

	callLogs.drain(nil)
	var log models.AICallLog
	require.NoError(t, db.First(&log, "operation = ?", "test.trace_id").Error)
	require.NotEmpty(t, log.TraceID, "trace_id 不能为空：降级观测按它分组")
	require.Len(t, log.TraceID, 32, "trace_id 应为 32 位 hex")
	_, err = trace.TraceIDFromHex(log.TraceID)
	require.NoError(t, err, "trace_id 必须能解析为合法 trace ID")
}

// R-1：同一次 Router.Chat 的降级链（失败行 + 兜底成功行）必须共享同一个
// trace ID——这是 QueryDegradations 还原 fallback 事件的前提。
func TestRouterChatFallbackRowsShareTraceID(t *testing.T) {
	router, db := seedChatFailover(t)
	router.RegisterClient(ProviderTypeOpenAICompatible, &fakeProviderClient{responses: map[string]fakeChatReply{
		"primary-empty": {content: ""},
		"backup":        {content: "ok from backup"},
	}})

	result, err := router.Chat(context.Background(), ChatRequest{
		Operation:  "test.trace_id_fallback",
		Capability: CapabilitySummary,
		Messages:   []Message{{Role: "user", Content: "hi"}},
	})
	require.NoError(t, err)
	require.True(t, result.UsedFallback)

	logs := chatCallLogs(t, db)
	require.Len(t, logs, 2)
	require.NotEmpty(t, logs[0].TraceID)
	require.Equal(t, logs[0].TraceID, logs[1].TraceID, "同一次调用的失败行与兜底成功行必须共享 trace_id")
	_, err = trace.TraceIDFromHex(logs[0].TraceID)
	require.NoError(t, err, "trace_id 必须能解析为合法 trace ID")
}
