package vecutil

import (
	"math"
	"math/rand/v2"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// refCosine is the pre-unification reference formula (single loop, same
// accumulation order and expression) the kernel must match bit-for-bit.
func refCosine(a, b []float64) (float64, bool) {
	if len(a) != len(b) || len(a) == 0 {
		return 0, false
	}
	var dot, na, nb float64
	for i := range a {
		dot += a[i] * b[i]
		na += a[i] * a[i]
		nb += b[i] * b[i]
	}
	if na == 0 || nb == 0 {
		return 0, false
	}
	return dot / (math.Sqrt(na) * math.Sqrt(nb)), true
}

func TestCosineTable(t *testing.T) {
	cases := []struct {
		name     string
		a, b     []float64
		wantSim  float64
		wantDist float64
	}{
		{"same direction", []float64{2, 0, 0}, []float64{5, 0, 0}, 1, 0},
		{"orthogonal", []float64{1, 0}, []float64{0, 3}, 0, 1},
		{"opposite", []float64{1, 0, 0}, []float64{-4, 0, 0}, -1, 2},
		{"mixed signs", []float64{1, 2, -3}, []float64{-1, 2, -3}, 12.0 / 14.0, 1 - 12.0/14.0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			sim, ok := Cosine(tc.a, tc.b)
			require.True(t, ok)
			assert.InDelta(t, tc.wantSim, sim, 1e-12)

			dist, ok := CosineDistance(tc.a, tc.b)
			require.True(t, ok)
			assert.InDelta(t, tc.wantDist, dist, 1e-12)
			assert.InDelta(t, 1-sim, dist, 1e-12, "distance = 1 - similarity")
		})
	}
}

func TestCosineInvalidInputs(t *testing.T) {
	cases := []struct {
		name string
		a, b []float64
	}{
		{"length mismatch", []float64{1, 2}, []float64{1, 2, 3}},
		{"a empty", []float64{}, []float64{1, 2}},
		{"b empty", []float64{1, 2}, []float64{}},
		{"both nil", nil, nil},
		{"a zero norm", []float64{0, 0}, []float64{1, 2}},
		{"b zero norm", []float64{1, 2}, []float64{0, 0}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			sim, ok := Cosine(tc.a, tc.b)
			assert.False(t, ok)
			assert.Equal(t, 0.0, sim)
			assert.False(t, math.IsNaN(sim) || math.IsInf(sim, 0))

			dist, ok := CosineDistance(tc.a, tc.b)
			assert.False(t, ok)
			assert.Equal(t, 0.0, dist)
			assert.False(t, math.IsNaN(dist) || math.IsInf(dist, 0))
		})
	}
}

func TestCosineRandomParityWithReference(t *testing.T) {
	rng := rand.New(rand.NewPCG(20261216, 3))
	for trial := 0; trial < 100; trial++ {
		n := 2 + rng.IntN(15) // 2..16
		a := make([]float64, n)
		b := make([]float64, n)
		for i := range a {
			a[i] = rng.Float64()*4 - 2
			b[i] = rng.Float64()*4 - 2
		}

		gotSim, gotOk := Cosine(a, b)
		wantSim, wantOk := refCosine(a, b)
		require.Equal(t, wantOk, gotOk, "trial %d", trial)
		require.False(t, math.IsNaN(gotSim), "trial %d", trial)
		require.True(t, gotSim == wantSim, "trial %d: cosine %v != %v", trial, gotSim, wantSim)

		gotDist, gotOk := CosineDistance(a, b)
		require.Equal(t, wantOk, gotOk, "trial %d", trial)
		require.True(t, gotDist == 1-wantSim, "trial %d: distance %v != %v", trial, gotDist, 1-wantSim)
	}
}

// TestCosineRandomRegimesParity extends the uniform [-2,2) parity check to the
// extreme-magnitude and edge-dimension regimes where overflow/underflow and
// long accumulations live.
func TestCosineRandomRegimesParity(t *testing.T) {
	regimes := []struct {
		name   string
		minLen int
		maxLen int
		scale  float64
	}{
		{"length 1", 1, 1, 1},
		{"long 1024", 1024, 1024, 1},
		{"tiny magnitude", 2, 16, 1e-150},
		{"huge magnitude", 2, 16, 1e150},
	}
	for _, rg := range regimes {
		rng := rand.New(rand.NewPCG(20261216, 3))
		for trial := 0; trial < 50; trial++ {
			n := rg.minLen
			if rg.maxLen > rg.minLen {
				n += rng.IntN(rg.maxLen - rg.minLen + 1)
			}
			a := make([]float64, n)
			b := make([]float64, n)
			for i := range a {
				a[i] = (rng.Float64()*4 - 2) * rg.scale
				b[i] = (rng.Float64()*4 - 2) * rg.scale
			}
			gotSim, gotOk := Cosine(a, b)
			wantSim, wantOk := refCosine(a, b)
			require.Equal(t, wantOk, gotOk, "%s trial %d", rg.name, trial)
			require.Equal(t, math.Float64bits(wantSim), math.Float64bits(gotSim), "%s trial %d", rg.name, trial)
			gotDist, gotOk := CosineDistance(a, b)
			require.Equal(t, wantOk, gotOk, "%s trial %d", rg.name, trial)
			wantDist := 1 - wantSim
			require.Equal(t, math.Float64bits(wantDist), math.Float64bits(gotDist), "%s trial %d", rg.name, trial)
		}
	}
}
