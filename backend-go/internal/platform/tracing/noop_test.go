package tracing

import (
	"context"
	"testing"
)

// TestTracerWithoutProviderIsNoop guards retire-otel-tracing D1: no
// TracerProvider is registered anymore, so otel.Tracer resolves to the SDK's
// no-op tracer and Start returns a non-recording span (documented OpenTelemetry
// SDK behaviour). That is what makes the 20+ untouched business
// `otel.Tracer(...).Start(...)` call sites zero-I/O.
func TestTracerWithoutProviderIsNoop(t *testing.T) {
	_, span := Tracer("x").Start(context.Background(), "s")
	defer span.End()

	if span.IsRecording() {
		t.Fatal("span must not be recording when no TracerProvider is registered")
	}
}

// TestTraceSchedulerTickRunsFn guards that the scheduler entry wrapper keeps
// running the job body after the tracing backend is retired.
func TestTraceSchedulerTickRunsFn(t *testing.T) {
	var (
		called bool
		gotCtx context.Context
	)
	TraceSchedulerTick("demo", "test", func(ctx context.Context) {
		called = true
		gotCtx = ctx
	})

	if !called {
		t.Fatal("TraceSchedulerTick did not invoke fn")
	}
	if gotCtx == nil {
		t.Fatal("TraceSchedulerTick passed a nil context to fn")
	}
}
