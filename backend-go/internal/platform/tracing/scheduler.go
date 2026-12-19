package tracing

import (
	"context"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

func TraceSchedulerTick(schedulerName, trigger string, fn func(ctx context.Context)) {
	ctx, span := Tracer("scheduler").Start(
		context.Background(),
		"scheduler."+schedulerName+".cycle",
		trace.WithNewRoot(),
		trace.WithAttributes(
			attribute.String("scheduler.name", schedulerName),
			attribute.String("scheduler.trigger", trigger),
		),
	)
	defer span.End()

	fn(ctx)
}
