package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"syntopica-backend/internal/admin/repository"
)

type stubDimensionReader struct {
	group *repository.EmbeddingDimension
}

func (s stubDimensionReader) DominantEmbeddingDimension(context.Context) (*repository.EmbeddingDimension, error) {
	return s.group, nil
}

func TestGetEmbeddingDimension(t *testing.T) {
	model := "bge-m3"
	for _, tc := range []struct {
		name  string
		group *repository.EmbeddingDimension
		want  string
	}{
		{"dominant", &repository.EmbeddingDimension{Dimension: 1024, Model: &model, Rows: 51234},
			`{"success":true,"data":{"empty":false,"dimension":1024,"model":"bge-m3","rows":51234}}`},
		{"empty", nil, `{"success":true,"data":{"empty":true,"dimension":null,"model":null,"rows":0}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			handler := func(c *gin.Context) { getEmbeddingDimension(c, stubDimensionReader{tc.group}) }
			resp := invokeHandler(t, handler, http.MethodGet, "/api/ai/embedding-dimension", nil, nil)
			require.Equal(t, http.StatusOK, resp.Code)
			require.JSONEq(t, tc.want, resp.Body.String())
		})
	}
}
