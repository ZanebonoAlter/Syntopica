package tagging

import (
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/tagmanagement/repository"
)

// maintenanceSQLite 只建第一段与第三段需要的表：topic_tag_semantic_labels 和
// topic_tags 故意不建，让前两步因缺表失败，用来验证「单步失败继续」契约
// （spec topic-tag-maintenance「单步失败继续」）。
func maintenanceSQLite(t *testing.T) *gorm.DB {
	t.Helper()
	prev := repository.Repo
	t.Cleanup(func() { repository.Repo = prev })

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.Exec(`CREATE TABLE semantic_labels (
		id integer primary key, label text, slug text, label_type text,
		ref_count integer, protected boolean, status text, created_at datetime)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE board_composition (
		id integer primary key, auxiliary_label_id integer)`).Error)
	InitRepository(db)
	return db
}

func TestRunTopicTagMaintenanceContinuesAfterStepFailure(t *testing.T) {
	db := maintenanceSQLite(t)
	require.NoError(t, db.Exec(`INSERT INTO semantic_labels
		(id, label, slug, label_type, ref_count, protected, status, created_at)
		VALUES (1, 'orphan', 'orphan', 'auxiliary', 0, false, 'active', ?)`,
		time.Now().AddDate(0, 0, -3)).Error)

	stats, err := RunTopicTagMaintenance(t.Context())
	require.NoError(t, err, "单步失败不得升级为 job 错误")
	require.Error(t, stats.RefCountErr, "缺 topic_tag_semantic_labels 表，第一步应失败")
	require.Error(t, stats.FeedCountErr, "缺 topic_tags 表，第二步应失败")
	require.NoError(t, stats.OrphanAuxErr, "第三步不应被前两步失败影响")
	require.EqualValues(t, 1, stats.OrphanAuxDeleted, "孤儿辅助标签应被第三步清掉")
}

func TestRunTopicTagMaintenanceRequiresInitializedRepository(t *testing.T) {
	prev := repository.Repo
	repository.Repo = nil
	t.Cleanup(func() { repository.Repo = prev })

	_, err := RunTopicTagMaintenance(t.Context())
	require.Error(t, err, "repository 未初始化时应返回错误")
}
