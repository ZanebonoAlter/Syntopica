package tracing

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// TestDefaultConfigSampleRatioLow guards the nil-AppConfig fallback path in
// cmd/server/main.go: full sampling kept otel_spans at ~4.3GB steady state
// (820k spans/day), so the fallback must stay at the low default too.
func TestDefaultConfigSampleRatioLow(t *testing.T) {
	cfg := DefaultConfig()
	require.InDelta(t, 0.05, cfg.SampleRatio, 1e-9)
}

// Retention bounds are a safety property, not cosmetics: every extra day costs
// roughly 90MB of heap on the SD card, so "unset" and "insane" must both land
// on a known-safe value rather than being honored.
func TestNormalizeRetentionDays(t *testing.T) {
	cases := []struct {
		name string
		in   int
		want int
		clip bool
	}{
		{"unset falls back to default", 0, DefaultRetentionDays, true},
		{"negative falls back to default", -5, DefaultRetentionDays, true},
		{"lower bound preserved", 1, 1, false},
		{"typical value preserved", 3, 3, false},
		{"upper bound preserved", MaxRetentionDays, MaxRetentionDays, false},
		{"above cap clipped", MaxRetentionDays + 1, MaxRetentionDays, true},
		{"absurd value clipped", 3650, MaxRetentionDays, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, clipped := NormalizeRetentionDays(tc.in)
			if got != tc.want {
				t.Fatalf("NormalizeRetentionDays(%d) = %d, want %d", tc.in, got, tc.want)
			}
			if clipped != tc.clip {
				t.Fatalf("NormalizeRetentionDays(%d) clipped = %v, want %v", tc.in, clipped, tc.clip)
			}
		})
	}
}

// The retention value intentionally lives in the config layer (config.Tracing
// + TRACE_RETENTION_DAYS) and is consumed by the cleanup job; tracing only owns
// the safe bounds. Guard the constant itself so nobody quietly drops the
// default to 7 days again.
func TestDefaultRetentionDaysIsThree(t *testing.T) {
	if DefaultRetentionDays != 3 {
		t.Fatalf("DefaultRetentionDays = %d, want 3", DefaultRetentionDays)
	}
	if MaxRetentionDays != 30 {
		t.Fatalf("MaxRetentionDays = %d, want 30", MaxRetentionDays)
	}
}
