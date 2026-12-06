package repository

import (
	"context"
	"regexp"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// ── 质心身份边界回归（topic-lane-subject-evidence task 4.4 / spec persistent-topic
// 「首义不被算法改写」「质心学习不扩张身份边界」）────
//
// 质心刷新的三个入口（单话题增量刷新 / 日报后 RefreshBoardCentroids / 存量重算
// RecomputeTopicCentroids）只写 `centroid` 列（GORM 附带的 updated_at 除外，
// RefreshBoardCentroids 另按设计清 centroid_pending_recompute 标记），SHALL NOT
// 改写首义 embedding、主体词 / 别名、辅助标签约束，也不碰 status / 命中计数。
// 断言方式：截获测试连接上实际执行的 SQL，按语句逐一核对 SET 列集合。

type sqlCapture struct {
	mu     sync.Mutex
	stmts  []string
	tables []string
}

var (
	setClauseRe = regexp.MustCompile(`(?is)\bSET\b(.*?)\bWHERE\b`)
	insertRe    = regexp.MustCompile(`(?is)^INSERT INTO "([^"]+)"`)
	updateRe    = regexp.MustCompile(`(?is)^UPDATE "([^"]+)"`)
)

func (c *sqlCapture) record(tx *gorm.DB) {
	sql := tx.Statement.SQL.String()
	c.mu.Lock()
	defer c.mu.Unlock()
	c.stmts = append(c.stmts, sql)
	lower := strings.ToLower(sql)
	switch {
	case strings.HasPrefix(lower, "update "):
		m := updateRe.FindStringSubmatch(sql)
		table := ""
		if m != nil {
			table = m[1]
		}
		c.tables = append(c.tables, table)
	case strings.HasPrefix(lower, "insert "):
		m := insertRe.FindStringSubmatch(sql)
		table := ""
		if m != nil {
			table = m[1]
		}
		c.tables = append(c.tables, table)
	default:
		c.tables = append(c.tables, "")
	}
}

func (c *sqlCapture) setColumns(index int) []string {
	m := setClauseRe.FindStringSubmatch(c.stmts[index])
	if m == nil {
		return nil
	}
	cols := strings.Split(m[1], ",")
	out := make([]string, 0, len(cols))
	for _, col := range cols {
		name := strings.TrimSpace(strings.SplitN(col, "=", 2)[0])
		out = append(out, strings.Trim(name, `"`))
	}
	sort.Strings(out)
	return out
}

// captureWrites registers a post-hook on the connection's Update / Create /
// Delete callbacks so every statement the test's calls execute is recorded.
func captureWrites(t *testing.T, db *gorm.DB) *sqlCapture {
	t.Helper()
	capture := &sqlCapture{}
	name := "test:capture_centroid_identity"
	require.NoError(t, db.Callback().Update().After("gorm:update").Register(name, capture.record))
	require.NoError(t, db.Callback().Create().After("gorm:create").Register(name, capture.record))
	require.NoError(t, db.Callback().Delete().After("gorm:delete").Register(name, capture.record))
	t.Cleanup(func() {
		_ = db.Callback().Update().Remove(name)
		_ = db.Callback().Create().Remove(name)
		_ = db.Callback().Delete().Remove(name)
	})
	return capture
}

func (c *sqlCapture) reset() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.stmts, c.tables = nil, nil
}

// assertOnlyCentroidWrites checks every captured UPDATE targets
// board_persistent_topics and sets only allowed columns; no INSERT/DELETE ran.
func (c *sqlCapture) assertOnlyCentroidWrites(t *testing.T, allowed ...string) {
	t.Helper()
	c.mu.Lock()
	defer c.mu.Unlock()
	require.NotEmpty(t, c.stmts, "质心刷新 SHALL 至少写一次 centroid")
	allow := append([]string{"centroid", "updated_at"}, allowed...)
	for i, sql := range c.stmts {
		assert.True(t, strings.HasPrefix(strings.ToLower(sql), "update "), "statement %d SHALL be an UPDATE: %s", i, sql)
		assert.Equal(t, "board_persistent_topics", c.tables[i], "statement %d SHALL target board_persistent_topics: %s", i, sql)
		cols := c.setColumns(i)
		for _, col := range cols {
			assert.Contains(t, allow, col, "statement %d writes a column outside the centroid boundary: %s", i, sql)
		}
		assert.Contains(t, cols, "centroid", "statement %d SHALL write centroid: %s", i, sql)
	}
}

// topicIdentity is the snapshot of everything a centroid refresh must not touch.
type topicIdentity struct {
	Embedding       string
	SubjectTerms    []string
	SubjectAliases  []string
	Label           string
	Status          string
	Source          string
	HitCount        int
	ConsecutiveHits int
	Constraints     []TopicLaneConstraint
	OverrideCount   int64
}

func snapshotTopicIdentity(t *testing.T, repo *TopicGraphRepository, topicID uint) topicIdentity {
	t.Helper()
	var topic BoardPersistentTopic
	require.NoError(t, repo.db.First(&topic, topicID).Error)
	var constraints []TopicLaneConstraint
	require.NoError(t, repo.db.Where("topic_id = ?", topicID).Order("id ASC").Find(&constraints).Error)
	var overrides int64
	require.NoError(t, repo.db.Model(&TopicAnchorOverride{}).Where("topic_id = ?", topicID).Count(&overrides).Error)
	// Normalise for comparison after reload (timestamps of constraint rows are
	// not part of identity).
	for i := range constraints {
		constraints[i].CreatedAt, constraints[i].UpdatedAt = time.Time{}, time.Time{}
	}
	return topicIdentity{
		Embedding: topic.Embedding, SubjectTerms: topic.SubjectTerms, SubjectAliases: topic.SubjectAliases,
		Label: topic.Label, Status: topic.Status, Source: topic.Source,
		HitCount: topic.HitCount, ConsecutiveHits: topic.ConsecutiveHits,
		Constraints: constraints, OverrideCount: overrides,
	}
}

// seedCentroidIdentityFixture builds a lane whose identity is fully populated:
// a distinct 首义, subject terms + aliases, a required and a preferred
// constraint, and three member sections pulling the centroid elsewhere.
func seedCentroidIdentityFixture(t *testing.T, repo *TopicGraphRepository) (boardID uint, topic BoardPersistentTopic) {
	t.Helper()
	boardID = seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic = BoardPersistentTopic{
		SemanticBoardID: boardID,
		Label:           "DeepSeek 生态",
		Embedding:       FloatsToPgVector([]float64{1, 0, 0}),
		Status:          TopicStatusActive,
		Source:          TopicSourceManual,
		FirstSeenDate:   NormalizeReportDate(time.Now()),
		LastSeenDate:    NormalizeReportDate(time.Now()),
		HitCount:        5,
		ConsecutiveHits: 2,
		SubjectTerms:    []string{"DeepSeek"},
		SubjectAliases:  []string{"深度求索", "dsh"},
	}
	require.NoError(t, repo.db.Create(&topic).Error)
	for i, vec := range [][]float64{{0, 1, 0}, {0, 0, 1}, {0, 1, 1}} {
		seedAnchorSection(t, repo.db, reportID, "s"+string(rune('1'+i)), vec, &topic.ID)
	}
	require.NoError(t, repo.ReplaceTopicLaneConstraints(topic.ID, []LaneConstraintInput{
		{Term: "DeepSeek", Mode: LaneConstraintModeRequired, TermEmbedding: FloatsToPgVector([]float64{1, 0, 0}), EmbeddingModel: "qwen3-embedding"},
		{Term: "dsh", Mode: LaneConstraintModePreferred, TermEmbedding: FloatsToPgVector([]float64{0, 1, 0}), EmbeddingModel: "qwen3-embedding"},
	}))
	return boardID, topic
}

// TestCentroidRefresh_WritesOnlyCentroidColumn covers spec「首义不被算法改写」
// and task 4.4 for all three refresh entry points: the SQL each one executes
// sets only centroid (+updated_at; the pending flag for the board round), and
// the lane's identity — 首义, subject terms / aliases, constraints, status,
// hit counters, trail rows — is byte-identical afterwards.
func TestCentroidRefresh_WritesOnlyCentroidColumn(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID, topic := seedCentroidIdentityFixture(t, repo)
	before := snapshotTopicIdentity(t, repo, topic.ID)
	capture := captureWrites(t, repo.db)

	t.Run("UpdateCentroidOnSectionChange", func(t *testing.T) {
		capture.reset()
		require.NoError(t, repo.UpdateCentroidOnSectionChange(nil, topic.ID))
		capture.assertOnlyCentroidWrites(t)
		assert.Equal(t, before, snapshotTopicIdentity(t, repo, topic.ID))
	})

	t.Run("RecomputeTopicCentroids", func(t *testing.T) {
		capture.reset()
		updated, failed, err := repo.RecomputeTopicCentroids(context.Background(), &boardID)
		require.NoError(t, err)
		assert.Equal(t, 1, updated)
		assert.Zero(t, failed)
		capture.assertOnlyCentroidWrites(t)
		assert.Equal(t, before, snapshotTopicIdentity(t, repo, topic.ID))
	})

	t.Run("RefreshBoardCentroids with pending flag", func(t *testing.T) {
		require.NoError(t, repo.db.Model(&BoardPersistentTopic{}).Where("id = ?", topic.ID).Update("centroid_pending_recompute", true).Error)
		capture.reset()
		updated, failed := repo.RefreshBoardCentroids(boardID, nil)
		assert.Equal(t, 1, updated)
		assert.Zero(t, failed)
		// The board round additionally clears the pending flag by design (D2);
		// that is the only other column it may write.
		capture.assertOnlyCentroidWrites(t, "centroid_pending_recompute")
		after := snapshotTopicIdentity(t, repo, topic.ID)
		assert.Equal(t, before, after)
		var reloaded BoardPersistentTopic
		require.NoError(t, repo.db.First(&reloaded, topic.ID).Error)
		assert.False(t, reloaded.CentroidPendingRecompute)
		assertVecEqual(t, before.Embedding, reloaded.Embedding) // 首义 SHALL NOT 被质心刷新改写
		assert.NotEmpty(t, reloaded.Centroid)
	})
}
