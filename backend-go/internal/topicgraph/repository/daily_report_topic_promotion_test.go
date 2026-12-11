package repository

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ── auto 候选转正时的首义口径统一（topic-lane-subject-evidence task 4.3 / D10）────
//
// 转正（用户显式操作）时 auto 候选的首义按「选中集均值」重定（选中集 = 转正时归属
// 本话题、向量可用的全部 section），追加 topic_anchor_overrides 留痕；选中集无法
// 确定时保留原首义并追加 promotion_untraceable 留痕作标记。命中计数不因转正变化。

// seedAutoCandidate creates an auto candidate whose 首义 is the generating
// section's raw vector (the pre-change auto_new semantics).
func seedAutoCandidate(t *testing.T, repo *TopicGraphRepository, boardID uint, hitCount int) BoardPersistentTopic {
	t.Helper()
	topic := BoardPersistentTopic{
		SemanticBoardID: boardID,
		Label:           "待转正候选",
		Embedding:       FloatsToPgVector([]float64{1, 0, 0}),
		Status:          TopicStatusCandidate,
		Source:          TopicSourceAuto,
		FirstSeenDate:   NormalizeReportDate(time.Now()),
		LastSeenDate:    NormalizeReportDate(time.Now()),
		HitCount:        hitCount,
		ConsecutiveHits: hitCount,
	}
	require.NoError(t, repo.db.Create(&topic).Error)
	return topic
}

func promotionTrail(t *testing.T, repo *TopicGraphRepository, topicID uint) []TopicAnchorOverride {
	t.Helper()
	var rows []TopicAnchorOverride
	require.NoError(t, repo.db.Where("topic_id = ?", topicID).Order("id ASC").Find(&rows).Error)
	return rows
}

// TestPromoteCandidate_RefindsAutoAnchorFromMemberMean covers spec scenario
// 「自动候选话题转正时首义口径统一」: the candidate's 首义 is the single generating
// section vector; after promotion it is the mean of the member set and no longer
// equal to that single vector; a trail row records old/new and the member ids.
func TestPromoteCandidate_RefindsAutoAnchorFromMemberMean(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 3)
	// s1 is the generating section (its vector IS the current 首义); s2 joined later.
	s1 := seedAnchorSection(t, repo.db, reportID, "s1", []float64{1, 0, 0}, &topic.ID)
	s2 := seedAnchorSection(t, repo.db, reportID, "s2", []float64{0, 1, 0}, &topic.ID)
	generating := topic.Embedding

	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err)
	assert.Equal(t, TopicStatusActive, got.Status)

	// 首义 = 选中集均值 ≠ 生成段落原向量。
	assertVecNotEqual(t, generating, got.Embedding)
	assertVecEqual(t, FloatsToPgVector([]float64{0.5, 0.5, 0}), got.Embedding)

	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, TopicAnchorSourcePromotionMembers, rows[0].Source)
	assert.Equal(t, AnchorOperatorSystem, rows[0].Operator)
	require.NotNil(t, rows[0].OldEmbedding)
	assertVecEqual(t, generating, *rows[0].OldEmbedding)
	assertVecEqual(t, got.Embedding, rows[0].NewEmbedding)
	assert.Equal(t, anchorInputSummary([]uint{s1.ID, s2.ID}), rows[0].InputSummary, "留痕记实际参与聚合的节点")

	// 命中计数与状态机红线：转正只改 status，命中计数不动。
	var reloaded BoardPersistentTopic
	require.NoError(t, repo.db.First(&reloaded, topic.ID).Error)
	assert.Equal(t, 3, reloaded.HitCount)
	assert.Equal(t, 3, reloaded.ConsecutiveHits)
	assert.Equal(t, TopicSourceAuto, reloaded.Source)

	// 质心已按新首义立即重算（标记已清），不再是旧值。
	assert.False(t, reloaded.CentroidPendingRecompute)
	assertVecEqual(t, FloatsToPgVector([]float64{0.5, 0.5, 0}), reloaded.Centroid)

	// 读侧：仍是自动首义，但节点集可考（origin 落到参与成员）。
	state, err := repo.GetTopicAnchorState(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, TopicAnchorSourceAuto, state.Source)
	assert.Equal(t, []uint{s1.ID, s2.ID}, state.SectionIDs)
	assert.Equal(t, "", state.EffectiveFrom)
	assert.True(t, state.AnchorOrigin.Resolved)
	require.NotNil(t, state.AnchorOrigin.SectionID)
	assert.Equal(t, s1.ID, *state.AnchorOrigin.SectionID)
	assert.Equal(t, TopicAnchorSourcePromotionMembers, state.AnchorOrigin.Reason)
	assert.Equal(t, 1, state.OverrideCount)
}

// TestPromoteCandidate_UntraceableKeepsOriginalAnchorAndMarks covers the brief's
// 「无法确定选中集时保留原首义且标记不可考」: no usable member section →
// the original 首义 is kept byte for byte, a promotion_untraceable trail row
// marks it, nothing is fabricated.
func TestPromoteCandidate_UntraceableKeepsOriginalAnchorAndMarks(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 3)
	// Members exist but none has a usable vector (retention / no embedding).
	seedAnchorSection(t, repo.db, reportID, "no vector", nil, &topic.ID)
	original := topic.Embedding

	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err, "不可考 SHALL NOT 阻断转正")
	assert.Equal(t, TopicStatusActive, got.Status)
	assertVecEqual(t, original, got.Embedding)

	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, TopicAnchorSourcePromotionUntraceable, rows[0].Source)
	assert.Equal(t, "[]", rows[0].InputSummary, "SHALL NOT 臆造选中集")
	assertVecEqual(t, original, rows[0].NewEmbedding)

	state, err := repo.GetTopicAnchorState(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, TopicAnchorSourceAuto, state.Source)
	assert.Empty(t, state.SectionIDs)
	assert.False(t, state.AnchorOrigin.Resolved)
	assert.Nil(t, state.AnchorOrigin.SectionID)
	assert.Equal(t, TopicAnchorSourcePromotionUntraceable, state.AnchorOrigin.Reason)
}

// TestPromoteCandidate_NoMembersIsUntraceable: a candidate without any member
// section (the pre-existing threshold test fixture) still promotes.
func TestPromoteCandidate_NoMembersIsUntraceable(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	topic := seedAutoCandidate(t, repo, boardID, 3)
	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err)
	assertVecEqual(t, topic.Embedding, got.Embedding)
	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, TopicAnchorSourcePromotionUntraceable, rows[0].Source)
}

// TestPromoteCandidate_SingleMemberDegeneratesToThatVector: with one usable
// member the mean IS that vector — the anchor does not change numerically, but
// the trail still records the member so the origin becomes traceable.
func TestPromoteCandidate_SingleMemberDegeneratesToThatVector(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 3)
	s1 := seedAnchorSection(t, repo.db, reportID, "s1", []float64{1, 0, 0}, &topic.ID)

	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err)
	assertVecEqual(t, topic.Embedding, got.Embedding)
	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, TopicAnchorSourcePromotionMembers, rows[0].Source)
	assert.Equal(t, anchorInputSummary([]uint{s1.ID}), rows[0].InputSummary)
	state, err := repo.GetTopicAnchorState(topic.ID)
	require.NoError(t, err)
	assert.True(t, state.AnchorOrigin.Resolved, "生成节点仍在 → 来源从不可考变为可考")
	require.NotNil(t, state.AnchorOrigin.SectionID)
	assert.Equal(t, s1.ID, *state.AnchorOrigin.SectionID)
}

// TestPromoteCandidate_MixedDimensionsParticipatingOnly: a member whose vector
// dimension differs (older embedding model) does not participate and is not
// recorded, same as manual lane creation.
func TestPromoteCandidate_MixedDimensionsParticipatingOnly(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 3)
	s1 := seedAnchorSection(t, repo.db, reportID, "s1", []float64{1, 0, 0}, &topic.ID)
	seedAnchorSection(t, repo.db, reportID, "s2", []float64{0, 1}, &topic.ID) // 2-dim: skipped
	s3 := seedAnchorSection(t, repo.db, reportID, "s3", []float64{0, 1, 0}, &topic.ID)

	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err)
	assertVecEqual(t, FloatsToPgVector([]float64{0.5, 0.5, 0}), got.Embedding)
	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, anchorInputSummary([]uint{s1.ID, s3.ID}), rows[0].InputSummary)
}

// TestPromoteCandidate_ManualAnchorUntouched: a candidate whose 首义 the user
// already rewrote keeps the manual anchor; no promotion row is appended.
func TestPromoteCandidate_ManualAnchorUntouched(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 3)
	seedAnchorSection(t, repo.db, reportID, "s1", []float64{0, 0, 1}, &topic.ID)
	seedAnchorSection(t, repo.db, reportID, "s2", []float64{0, 1, 0}, &topic.ID)
	manual := FloatsToPgVector([]float64{0, 1, 1})
	require.NoError(t, repo.db.Model(&BoardPersistentTopic{}).Where("id = ?", topic.ID).Update("embedding", manual).Error)
	require.NoError(t, repo.db.Create(&TopicAnchorOverride{
		TopicID: topic.ID, NewEmbedding: manual, Source: TopicAnchorSourceSelectedSections,
		InputSummary: anchorInputSummary([]uint{999}), Operator: AnchorOperatorUser,
	}).Error)

	active := TopicStatusActive
	got, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.NoError(t, err)
	assertVecEqual(t, manual, got.Embedding) // 人工首义 SHALL NOT 被转正改写
	rows := promotionTrail(t, repo, topic.ID)
	require.Len(t, rows, 1)
	assert.Equal(t, TopicAnchorSourceSelectedSections, rows[0].Source)
	state, err := repo.GetTopicAnchorState(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, TopicAnchorSourceManual, state.Source)
}

// TestPromoteCandidate_BelowThresholdWritesNothing: the occurrence threshold
// still gates the promotion and nothing is written when it fails.
func TestPromoteCandidate_BelowThresholdWritesNothing(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	reportID := seedTestReport(t, repo.db, boardID, time.Now())
	topic := seedAutoCandidate(t, repo, boardID, 1)
	seedAnchorSection(t, repo.db, reportID, "s1", []float64{0, 1, 0}, &topic.ID)

	active := TopicStatusActive
	_, err := repo.UpdateTopic(topic.ID, nil, &active)
	require.ErrorContains(t, err, "累计命中")
	assert.Empty(t, promotionTrail(t, repo, topic.ID))
	var reloaded BoardPersistentTopic
	require.NoError(t, repo.db.First(&reloaded, topic.ID).Error)
	assert.Equal(t, TopicStatusCandidate, reloaded.Status)
	assertVecEqual(t, topic.Embedding, reloaded.Embedding)
}

// TestPromoteCandidate_RenameInSameTransaction: label and status land together.
func TestPromoteCandidate_RenameInSameTransaction(t *testing.T) {
	repo := setupManualTopicTestDB(t)
	boardID := seedTestBoard(t, repo.db)
	topic := seedAutoCandidate(t, repo, boardID, 3)
	label := "转正并改名"
	got, err := repo.UpdateTopic(topic.ID, &label, strPtr(TopicStatusActive))
	require.NoError(t, err)
	assert.Equal(t, TopicStatusActive, got.Status)
	assert.Equal(t, label, got.Label)
}

func assertVecNotEqual(t *testing.T, expected, actual string) {
	t.Helper()
	want, err := repoParsePgVector(expected)
	require.NoError(t, err)
	got, err := repoParsePgVector(actual)
	require.NoError(t, err)
	different := len(want) != len(got)
	for i := 0; i < len(want) && i < len(got) && !different; i++ {
		if want[i] != got[i] {
			different = true
		}
	}
	assert.True(t, different, "vectors should differ: %s vs %s", expected, actual)
}
