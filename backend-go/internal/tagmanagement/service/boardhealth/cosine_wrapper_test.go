package boardhealth

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// cosineSim keeps the similarity-family sentinel: invalid input ⇒ 0.
func TestCosineSimWrapperInvalidInputs(t *testing.T) {
	assert.Equal(t, 0.0, cosineSim([]float64{1, 2}, []float64{1, 2, 3}), "length mismatch ⇒ 0")
	assert.Equal(t, 0.0, cosineSim(nil, nil), "empty ⇒ 0")
	assert.Equal(t, 0.0, cosineSim([]float64{0, 0}, []float64{1, 2}), "zero norm ⇒ 0")
	assert.InDelta(t, 1.0, cosineSim([]float64{2, 0}, []float64{3, 0}), 1e-12)
}
