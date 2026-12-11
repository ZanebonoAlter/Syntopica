package repository

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// ── 首义范围集成测试（topic-lane-subject-evidence tasks 5.2） ─────────────────
//
// spec lane-first-recall「首义样本池放开到同版块」/ design D2：首义候选池 =「同版块 +
// 有向量 + 同维」，不再要求「当前归属本话题」。本测试把段落经真实写路径（SaveReport）
// 落库，使每条都带着完整的归属状态（lane_tier / confidence / distance /
// lane_membership_evidence / topic_status_at_report），再用「一条本话题成员 + 一条别的
// 泳道的成员 + 一条未归属（candidate 泳道）」的同版块选择集重设首义，断言：
//
//	① 重设成功，留痕与读侧一致；
//	② topic.embedding == 选中集均值（期望值由库内段落向量独立算出）；
//	③ 被选段落（及同报告其余段落）的每一列归属状态逐字节不变——首义是身份定义，
//	   不改写归属（design D1「首义与质心的作用域分离」）。

// sectionAssignmentColumns is the persisted membership state of one section —
// every column a 首义 rewrite must leave untouched.
type sectionAssignmentColumns struct {
	ID                          uint
	PersistentTopicID           *uint
	TopicMatchDistance          float64
	TopicMatchConfidence        string
	TopicStatusAtReport         *string
	LaneMembershipEvidence      string
	LaneTier                    string
	ManualAssignmentAt          *time.Time
	ManualAssignmentFromTopicID *uint
	ManualAssignmentAction      string
	BucketTitle                 string
	BucketIndex                 int
}

func loadSectionAssignments(t *testing.T, db *gorm.DB) map[uint]sectionAssignmentColumns {
	t.Helper()
	var rows []DailyReportSection
	require.NoError(t, db.Select("id", "persistent_topic_id", "topic_match_distance", "topic_match_confidence",
		"topic_status_at_report", "lane_membership_evidence", "lane_tier", "manual_assignment_at",
		"manual_assignment_from_topic_id", "manual_assignment_action", "bucket_title", "bucket_index").
		Order("id ASC").Find(&rows).Error)
	out := make(map[uint]sectionAssignmentColumns, len(rows))
	for _, row := range rows {
		out[row.ID] = sectionAssignmentColumns{
			ID: row.ID, PersistentTopicID: row.PersistentTopicID, TopicMatchDistance: row.TopicMatchDistance,
			TopicMatchConfidence: row.TopicMatchConfidence, TopicStatusAtReport: row.TopicStatusAtReport,
			LaneMembershipEvidence: string(row.LaneMembershipEvidence), LaneTier: row.LaneTier,
			ManualAssignmentAt: row.ManualAssignmentAt, ManualAssignmentFromTopicID: row.ManualAssignmentFromTopicID,
			ManualAssignmentAction: row.ManualAssignmentAction, BucketTitle: row.BucketTitle, BucketIndex: row.BucketIndex,
		}
	}
	return out
}

// topicIdentityColumns is what a 首义 rewrite of ANOTHER topic must not touch.
type topicIdentityColumns struct {
	ID              uint
	Status          string
	Embedding       string
	Centroid        string
	HitCount        int
	ConsecutiveHits int
	UpdatedAt       time.Time
}

func loadTopicIdentity(t *testing.T, db *gorm.DB, topicID uint) topicIdentityColumns {
	t.Helper()
	var topic BoardPersistentTopic
	require.NoError(t, db.Select("id", "status", "embedding", "centroid", "hit_count", "consecutive_hits", "updated_at").
		First(&topic, topicID).Error)
	return topicIdentityColumns{
		ID: topic.ID, Status: topic.Status, Embedding: topic.Embedding, Centroid: topic.Centroid,
		HitCount: topic.HitCount, ConsecutiveHits: topic.ConsecutiveHits, UpdatedAt: topic.UpdatedAt,
	}
}

// meanOfStoredEmbeddings averages the stored vectors of the given sections with
// a plain equal-weight mean — independent of aggregateEmbeddings on purpose, so
// the "首义 = 选中集均值" assertion does not compare the code against itself.
func meanOfStoredEmbeddings(t *testing.T, db *gorm.DB, sectionIDs []uint) []float64 {
	t.Helper()
	var rows []DailyReportSection
	require.NoError(t, db.Select("id", "embedding").Where("id IN ?", sectionIDs).Find(&rows).Error)
	require.Len(t, rows, len(sectionIDs))
	mean := []float64{0, 0, 0}
	for _, row := range rows {
		vec, err := repoParsePgVector(row.Embedding)
		require.NoError(t, err)
		require.Len(t, vec, len(mean))
		for i := range mean {
			mean[i] += vec[i] / float64(len(rows))
		}
	}
	return mean
}

// assertVecClose compares two parsed vectors element-wise at the given tolerance
// (assertVecEqual's fixed 1e-6 is too tight for values that went through two
// pgvector 6-decimal quantizations).
func assertVecClose(t *testing.T, expected, actual []float64, tolerance float64) {
	t.Helper()
	require.Len(t, actual, len(expected))
	for i := range expected {
		assert.InDelta(t, expected[i], actual[i], tolerance, "vector element %d differs", i)
	}
}

func TestSetTopicAnchorFromSections_SameBoardNonMembersAnchorWithoutTouchingMembership(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	setAnchorWeight(t, repo.db, "0.5")
	alpha := LoadPersistentTopicConfig(repo.db).CentroidAnchorWeight

	laneA := seedAnchorTopic(t, repo.db, boardID, "lane A", TopicStatusActive, []float64{1, 0, 0})
	laneB := seedAnchorTopic(t, repo.db, boardID, "lane B", TopicStatusActive, []float64{0, 1, 0})
	for _, topic := range []BoardPersistentTopic{laneA, laneB} {
		require.NoError(t, repo.db.Model(&BoardPersistentTopic{}).Where("id = ?", topic.ID).
			Update("centroid", topic.Embedding).Error)
	}

	// Sections written through the real path: two A members, one B member and an
	// unassigned new narrative (it opens a candidate lane of its own).
	report := &BoardDailyReport{SemanticBoardID: boardID, PeriodDate: NormalizeReportDate(time.Now()), Status: "completed"}
	sections := []DailyReportSection{
		{ClusterIndex: 0, ClusterLabel: "A member one", Embedding: vecStr(1, 0, 0), LaneTier: "l1_direct", MatchedTopicID: &laneA.ID},
		{ClusterIndex: 1, ClusterLabel: "A member two", Embedding: vecStr(0.8, 0.6, 0), LaneTier: "l1_direct", MatchedTopicID: &laneA.ID},
		{ClusterIndex: 2, ClusterLabel: "B member", Embedding: vecStr(0, 1, 0), LaneTier: "l1_direct", MatchedTopicID: &laneB.ID},
		{ClusterIndex: 3, ClusterLabel: "new narrative", Embedding: vecStr(0, 0, 1), LaneTier: "l3_new"},
	}
	require.NoError(t, repo.SaveReport(report, sections, nil))
	memberA1, memberA2, memberB, unassigned := sections[0].ID, sections[1].ID, sections[2].ID, sections[3].ID

	// Precondition: the selection really spans membership states (one own member,
	// another lane's member, a section with no lane of its own beyond a candidate).
	saved := loadSectionAssignments(t, repo.db)
	require.Equal(t, &laneA.ID, saved[memberA1].PersistentTopicID)
	require.Equal(t, &laneA.ID, saved[memberA2].PersistentTopicID)
	require.Equal(t, &laneB.ID, saved[memberB].PersistentTopicID)
	require.Equal(t, TopicConfAutoNew, saved[unassigned].TopicMatchConfidence)
	require.NotNil(t, saved[unassigned].PersistentTopicID)
	candidateID := *saved[unassigned].PersistentTopicID
	assert.NotEqual(t, laneA.ID, candidateID)
	for _, id := range []uint{memberA1, memberA2, memberB} {
		require.Equal(t, TopicConfAnchorHit, saved[id].TopicMatchConfidence)
		require.NotEmpty(t, saved[id].LaneMembershipEvidence, "anchored sections carry their admission snapshot")
	}
	laneBBefore, candidateBefore := loadTopicIdentity(t, repo.db, laneB.ID), loadTopicIdentity(t, repo.db, candidateID)

	selection := []uint{memberA1, memberB, unassigned}
	result, err := repo.SetTopicAnchorFromSections(laneA.ID, selection, AnchorOperatorUser)
	require.NoError(t, err, "同版块非成员段落 SHALL 可用于定首义")

	// ① result + audit trail + read side agree.
	assert.Equal(t, laneA.ID, result.TopicID)
	assert.Equal(t, TopicAnchorSourceSelectedSections, result.Source)
	assert.Equal(t, selection, result.SectionIDs)
	assert.Equal(t, 1, result.OverrideCount)
	assert.Equal(t, AnchorEffectiveFromImmediate, result.EffectiveFrom)
	var overrides []TopicAnchorOverride
	require.NoError(t, repo.db.Where("topic_id = ?", laneA.ID).Find(&overrides).Error)
	require.Len(t, overrides, 1)
	require.NotNil(t, overrides[0].OldEmbedding)
	assertVecEqual(t, vecStr(1, 0, 0), *overrides[0].OldEmbedding)
	assert.Equal(t, TopicAnchorSourceSelectedSections, overrides[0].Source)
	assert.Equal(t, AnchorOperatorUser, overrides[0].Operator)
	assert.Equal(t, fmt.Sprintf("[%d,%d,%d]", selection[0], selection[1], selection[2]), overrides[0].InputSummary)
	state, err := repo.GetTopicAnchorState(laneA.ID)
	require.NoError(t, err)
	assert.Equal(t, TopicAnchorSourceManual, state.Source)
	assert.Equal(t, selection, state.SectionIDs)
	assert.Equal(t, 1, state.OverrideCount)

	// ② 首义 = 选中集均值 (expectation computed from the stored section vectors).
	expectedAnchor := meanOfStoredEmbeddings(t, repo.db, selection)
	assertVecClose(t, []float64{1.0 / 3, 1.0 / 3, 1.0 / 3}, expectedAnchor, 1e-9)
	var reloadedA BoardPersistentTopic
	require.NoError(t, repo.db.First(&reloadedA, laneA.ID).Error)
	assertVecEqual(t, FloatsToPgVector(expectedAnchor), reloadedA.Embedding)
	assertVecEqual(t, FloatsToPgVector(expectedAnchor), overrides[0].NewEmbedding)
	assert.False(t, reloadedA.CentroidPendingRecompute, "质心已随首义立即重算")
	// centroid = α·首义 + (1-α)·mean(A 的成员)，成员仍是 memberA1 / memberA2。
	// pgvector stores 6 decimals, so the blend is compared at 1e-5 (two
	// quantizations: the stored anchor and the stored blend).
	storedAnchor, err := repoParsePgVector(reloadedA.Embedding)
	require.NoError(t, err)
	meanA := meanOfStoredEmbeddings(t, repo.db, []uint{memberA1, memberA2})
	centroid := make([]float64, len(storedAnchor))
	for i := range centroid {
		centroid[i] = alpha*storedAnchor[i] + (1-alpha)*meanA[i]
	}
	storedCentroid, err := repoParsePgVector(reloadedA.Centroid)
	require.NoError(t, err)
	assertVecClose(t, centroid, storedCentroid, 1e-5)

	// ③ 归属不变：every section column byte-identical, the other lanes untouched.
	assert.Equal(t, saved, loadSectionAssignments(t, repo.db), "定首义 SHALL NOT 改写任何段落的归属")
	assert.Equal(t, laneBBefore, loadTopicIdentity(t, repo.db, laneB.ID))
	assert.Equal(t, candidateBefore, loadTopicIdentity(t, repo.db, candidateID))
	var otherOverrides int64
	require.NoError(t, repo.db.Model(&TopicAnchorOverride{}).
		Where("topic_id IN ?", []uint{laneB.ID, candidateID}).Count(&otherOverrides).Error)
	assert.Zero(t, otherOverrides)
}
