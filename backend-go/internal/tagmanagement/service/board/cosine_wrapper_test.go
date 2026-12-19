package board

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// CosineSimilarity keeps the similarity-family sentinel: invalid input ⇒ 0.
func TestCosineSimilarityWrapperInvalidInputs(t *testing.T) {
	assert.Equal(t, 0.0, CosineSimilarity([]float64{1, 2}, []float64{1, 2, 3}), "length mismatch ⇒ 0")
	assert.Equal(t, 0.0, CosineSimilarity(nil, nil), "empty ⇒ 0")
	assert.Equal(t, 0.0, CosineSimilarity([]float64{0, 0}, []float64{1, 2}), "zero norm ⇒ 0")
	assert.InDelta(t, 1.0, CosineSimilarity([]float64{2, 0}, []float64{3, 0}), 1e-12)
}
