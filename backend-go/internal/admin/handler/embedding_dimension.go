package handler

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
	"syntopica-backend/internal/admin/repository"
)

type embeddingDimensionReader interface {
	DominantEmbeddingDimension(context.Context) (*repository.EmbeddingDimension, error)
}

func GetEmbeddingDimension(c *gin.Context) {
	getEmbeddingDimension(c, repository.Repo)
}

func getEmbeddingDimension(c *gin.Context, reader embeddingDimensionReader) {
	group, err := reader.DominantEmbeddingDimension(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}
	data := gin.H{"empty": true, "dimension": nil, "model": nil, "rows": 0}
	if group != nil {
		data = gin.H{"empty": false, "dimension": group.Dimension, "model": group.Model, "rows": group.Rows}
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": data})
}
