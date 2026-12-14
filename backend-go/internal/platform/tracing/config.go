package tracing

// otel_spans retention bounds. The table lives on the SD card, and every
// retained day costs roughly 90MB of heap at the post-truncation span volume
// (2026-12-10 measured 647MB / 667,945 rows under the old 7-day window).
const (
	// DefaultRetentionDays is used when nobody configures anything. Three days
	// still covers the routine question "why was yesterday's request slow".
	DefaultRetentionDays = 3
	// MaxRetentionDays caps operator overrides: past this the table grows faster
	// than the daily cleanup can reclaim, which is exactly the SD-card IO risk
	// this bound exists to prevent.
	MaxRetentionDays = 30
)

// NormalizeRetentionDays clamps an operator-provided retention window into
// [1, MaxRetentionDays] and reports whether the value had to change, so callers
// can warn once instead of silently honoring an out-of-range setting.
// Non-positive values mean "unset" and fall back to DefaultRetentionDays.
func NormalizeRetentionDays(days int) (int, bool) {
	if days <= 0 {
		return DefaultRetentionDays, true
	}
	if days > MaxRetentionDays {
		return MaxRetentionDays, true
	}
	return days, false
}

type Config struct {
	Enabled       bool
	TableName     string
	BufferSize    int
	FlushInterval int
	Debug         bool

	// SampleRatio controls head sampling of root spans via
	// ParentBased(TraceIDRatioBased(ratio)). 1.0 = sample all; <1.0 samples a
	// fraction of root spans; child spans of a sampled root are always kept.
	SampleRatio float64
	// InstrumentGORM toggles gormotel plugin mounting (DB operation spans).
	InstrumentGORM bool
	// InstrumentHTTP toggles otelhttp transport wrapping in httpclient factory.
	InstrumentHTTP bool
}

func DefaultConfig() Config {
	return Config{
		Enabled:        true,
		TableName:      "otel_spans",
		BufferSize:     100,
		FlushInterval:  5,
		SampleRatio:    0.05,
		InstrumentGORM: true,
		InstrumentHTTP: true,
	}
}
