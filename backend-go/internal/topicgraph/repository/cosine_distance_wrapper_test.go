package repository

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
)

// cosineDistance keeps the distance-family sentinel: invalid input ⇒ MaxFloat64.
func TestCosineDistanceWrapperInvalidInputs(t *testing.T) {
	assert.Equal(t, math.MaxFloat64, cosineDistance([]float64{1, 2}, []float64{1, 2, 3}), "length mismatch ⇒ MaxFloat64")
	assert.Equal(t, math.MaxFloat64, cosineDistance(nil, nil), "empty ⇒ MaxFloat64")
	assert.Equal(t, math.MaxFloat64, cosineDistance([]float64{0, 0}, []float64{1, 2}), "zero norm ⇒ MaxFloat64")
	assert.InDelta(t, 0.0, cosineDistance([]float64{2, 0}, []float64{3, 0}), 1e-12)
}
