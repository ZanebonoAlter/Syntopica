package airouter

import (
	"context"
	"crypto/rand"

	"go.opentelemetry.io/otel/trace"
)

// ensureTraceID guarantees ctx carries a valid trace ID for ai_call_logs.trace_id.
//
// 背景（retire-otel-tracing）：tracer provider 退役后，otel 的 noop tracer 返回的
// span context 恒无 trace ID，Store.LogCall 会把 trace_id 留空；降级观测
// （QueryDegradations 按 trace_id 分组）便无法把一次调用的全部尝试拼成降级链。
// 解决办法是在每次调用的链起点补铸一个随机 trace ID 注入 ctx——不能放进
// Store.LogCall：它每次尝试调一次，放那里每条日志各自成组，链路仍然断。
func ensureTraceID(ctx context.Context) context.Context {
	if trace.SpanContextFromContext(ctx).HasTraceID() {
		return ctx
	}
	var tid trace.TraceID
	if _, err := rand.Read(tid[:]); err != nil {
		return ctx
	}
	if !tid.IsValid() {
		return ctx
	}
	return trace.ContextWithSpanContext(ctx, trace.NewSpanContext(trace.SpanContextConfig{TraceID: tid}))
}
