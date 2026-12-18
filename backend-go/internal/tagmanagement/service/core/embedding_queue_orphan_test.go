package core

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/tagmanagement/repository"
)

func setupEmbeddingQueueOrphanTest(t *testing.T) *EmbeddingQueueService {
	t.Helper()
	db := testutil.SetupTestDB(t)
	repository.InitRepository(db)
	return NewEmbeddingQueueService(nil)
}

// ── worker 兜底：tag 已删除的任务在 processNext 中被直接删除，不进 failed ──
func TestEmbeddingQueueProcessNext_DropsTaskForMissingTag(t *testing.T) {
	s := setupEmbeddingQueueOrphanTest(t)

	orphan := models.EmbeddingQueue{TagID: 99999, Status: models.EmbeddingQueueStatusPending}
	require.NoError(t, s.db.Create(&orphan).Error)

	s.processNext()

	var count int64
	require.NoError(t, s.db.Model(&models.EmbeddingQueue{}).Where("id = ?", orphan.ID).Count(&count).Error)
	assert.Zero(t, count, "orphan task should be deleted, not marked failed")
}

// ── RetryFailed：孤儿 failed 任务被清掉，正常 failed 任务被重置为 pending ──
func TestEmbeddingQueueRetryFailed_DropsOrphansAndResetsRealFailures(t *testing.T) {
	s := setupEmbeddingQueueOrphanTest(t)

	tag := models.TopicTag{Slug: "orphan-retry", Label: "orphan-retry", Category: "keyword", Source: "llm", Status: "active"}
	require.NoError(t, s.db.Create(&tag).Error)

	orphanFailed := models.EmbeddingQueue{TagID: 88888, Status: models.EmbeddingQueueStatusFailed}
	realFailed := models.EmbeddingQueue{TagID: tag.ID, Status: models.EmbeddingQueueStatusFailed}
	require.NoError(t, s.db.Create(&orphanFailed).Error)
	require.NoError(t, s.db.Create(&realFailed).Error)

	retried, err := s.RetryFailed()
	require.NoError(t, err)
	assert.EqualValues(t, 1, retried, "only the real failure should be reset to pending")

	var orphanCount int64
	require.NoError(t, s.db.Model(&models.EmbeddingQueue{}).Where("id = ?", orphanFailed.ID).Count(&orphanCount).Error)
	assert.Zero(t, orphanCount, "orphan failed task should be deleted on retry")

	var real models.EmbeddingQueue
	require.NoError(t, s.db.Where("id = ?", realFailed.ID).First(&real).Error)
	assert.Equal(t, models.EmbeddingQueueStatusPending, real.Status)
	assert.Empty(t, real.ErrorMessage)
}
