package handler

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
)

func TestManualArticleTranslation(t *testing.T) {
	setupArticlesHandlerTestDB(t)
	gin.SetMode(gin.TestMode)
	db := database.DB
	require.NoError(t, db.AutoMigrate(&models.TranslationJob{}))
	article := seedDetectionTestArticle(t) // feed auto-translation defaults off
	trigger := func(id uint) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Params = gin.Params{{Key: "article_id", Value: fmt.Sprint(id)}}
		c.Request = httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/articles/%d/translate", id), http.NoBody)
		TranslateArticle(c)
		return rec
	}

	require.Equal(t, http.StatusNotFound, trigger(article.ID+1).Code)
	empty := trigger(article.ID)
	require.Equal(t, http.StatusConflict, empty.Code)
	_, message, _ := decodeArticleResponse(t, empty)
	require.Equal(t, "没有可翻译的正文", message)
	var count int64
	require.NoError(t, db.Model(&models.TranslationJob{}).Count(&count).Error)
	require.Zero(t, count)

	at := time.Now()
	require.NoError(t, db.Model(&article).Updates(map[string]any{
		"content": "The original text.", "translated_content": "原来的译文。", "translated_title": "旧译名",
		"translated_at": at, "translation_status": models.TranslationStatusComplete,
	}).Error)
	first := trigger(article.ID)
	require.Equal(t, http.StatusOK, first.Code, first.Body.String())
	success, _, data := decodeArticleResponse(t, first)
	require.True(t, success)
	require.Equal(t, float64(article.ID), data["article_id"])
	require.Equal(t, models.TranslationJobStatusPending, data["status"])
	jobID, ok := data["job_id"].(float64)
	require.True(t, ok)
	require.NotZero(t, jobID)

	var job models.TranslationJob
	require.NoError(t, db.First(&job, uint(jobID)).Error)
	require.True(t, job.Force)
	require.Equal(t, models.TranslationReasonManualAPITrigger, job.Reason)
	require.NoError(t, db.Model(&job).Update("status", models.TranslationJobStatusLeased).Error)
	repeat := trigger(article.ID)
	require.Equal(t, http.StatusOK, repeat.Code, repeat.Body.String())
	_, _, data = decodeArticleResponse(t, repeat)
	require.Equal(t, jobID, data["job_id"])
	require.Equal(t, models.TranslationJobStatusLeased, data["status"])
	require.NoError(t, db.Model(&models.TranslationJob{}).Count(&count).Error)
	require.EqualValues(t, 1, count)

	stored := reloadArticle(t, article.ID)
	require.Equal(t, models.TranslationStatusPending, stored.TranslationStatus)
	require.Equal(t, "旧译名", stored.TranslatedTitle)
	require.Equal(t, "原来的译文。", stored.TranslatedContent)
	require.WithinDuration(t, at, *stored.TranslatedAt, time.Microsecond)
	require.Equal(t, "The original text.", stored.Content)

	require.NoError(t, db.Model(&job).Update("status", models.TranslationJobStatusFailed).Error)
	require.NoError(t, db.Model(&stored).Update("translation_status", models.TranslationStatusFailed).Error)
	retry := trigger(article.ID)
	require.Equal(t, http.StatusOK, retry.Code, retry.Body.String())
	_, _, data = decodeArticleResponse(t, retry)
	require.NotEqual(t, jobID, data["job_id"])
	require.Equal(t, models.TranslationJobStatusPending, data["status"])
	require.Equal(t, "原来的译文。", reloadArticle(t, article.ID).TranslatedContent)
}
