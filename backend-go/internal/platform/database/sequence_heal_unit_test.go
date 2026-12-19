package database

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// TestSequenceNeedsHealBoundaryMatrix covers the six input classes required by
// the sequence-drift-self-heal spec (tasks 2.5): called/uncalled × behind/ahead,
// the empty table (MAX(id) is NULL → 0), and the exact tie (next == max(id)),
// which the spec explicitly says is still drift. It runs without a database —
// the decision is a pure function (design D6).
func TestSequenceNeedsHealBoundaryMatrix(t *testing.T) {
	cases := []struct {
		name       string
		lastValue  int64
		isCalled   bool
		maxID      int64
		wantHeal   bool
		wantTarget int64
	}{
		{"called and behind", 1, true, 34, true, 35},
		{"called and ahead", 40, true, 34, false, 35},
		{"uncalled and behind", 1, false, 34, true, 35},
		{"uncalled and ahead", 10, false, 5, false, 6},
		{"empty table", 1, false, 0, false, 1},
		{"next equals max", 34, false, 34, true, 35},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			needsHeal, target := SequenceNeedsHeal(tc.lastValue, tc.isCalled, tc.maxID)
			require.Equal(t, tc.wantHeal, needsHeal)
			require.Equal(t, tc.wantTarget, target)
		})
	}
}
