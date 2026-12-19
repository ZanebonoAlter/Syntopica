package handler

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"syntopica-backend/internal/models"
	"syntopica-backend/internal/tagmanagement/repository"
)

func SearchTagsHandler(c *gin.Context) {
	q := c.Query("q")
	category := c.Query("category")
	limitStr := c.DefaultQuery("limit", "20")

	limit, err := strconv.Atoi(limitStr)
	if err != nil || limit < 1 || limit > 100 {
		limit = 20
	}

	if q == "" {
		c.JSON(http.StatusOK, gin.H{"success": true, "data": []models.TopicTag{}})
		return
	}

	var tags []models.TopicTag
	query := repository.Repo.DB().Where("(status = 'active' OR status = '' OR status IS NULL)").
		Where("label ILIKE ?", "%"+q+"%").
		Order("feed_count DESC, id DESC").
		Limit(limit)

	if category != "" {
		query = query.Where("category = ?", category)
	}

	if err := query.Find(&tags).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": tags})
}

func RegisterTagManagementRoutes(rg *gin.RouterGroup) {
	tags := rg.Group("/topic-tags")
	{
		tags.GET("/search", SearchTagsHandler)
	}
}
