package service

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
)

// cosineFloats keeps the distance-family sentinel: invalid input ⇒ MaxFloat64.
func TestCosineFloatsWrapperInvalidInputs(t *testing.T) {
	assert.Equal(t, math.MaxFloat64, cosineFloats([]float64{1, 2}, []float64{1, 2, 3}), "length mismatch ⇒ MaxFloat64")
	assert.Equal(t, math.MaxFloat64, cosineFloats(nil, nil), "empty ⇒ MaxFloat64")
	assert.Equal(t, math.MaxFloat64, cosineFloats([]float64{0, 0}, []float64{1, 2}), "zero norm ⇒ MaxFloat64")
	assert.InDelta(t, 0.0, cosineFloats([]float64{2, 0}, []float64{3, 0}), 1e-12)
}
