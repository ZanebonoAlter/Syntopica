package tracing

import (
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/trace"
)

// ServiceName is the OpenTelemetry service.name used by every business span
// call site (`otel.Tracer(tracing.ServiceName).Start(...)`).
//
// retire-otel-tracing D1: the storage side (exporter / provider / GORM plugin /
// otelgin middleware) is retired, so no TracerProvider is registered and
// `Tracer` resolves to the SDK's no-op tracer — spans are non-recording, zero
// I/O, zero allocation. The call sites stay untouched on purpose.
const ServiceName = "syntopica"

func Tracer(name string) trace.Tracer {
	return otel.Tracer(name)
}
