package service

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/topicgraph/repository"
)

func TestConstraintViolationReturnsToBoardGroupingBeforeAlternate(t *testing.T) {
	f := newConstraintGateFixture()
	f.tags = []repository.TagInput{
		{ID: 1, Label: f.tags[0].Label, MatchReason: "weighted", LaneRecallTopicID: 7},
		{ID: 3, Label: "board three", MatchReason: "weighted"},
		{ID: 4, Label: "board four", MatchReason: "weighted"},
	}
	f.topics = append(f.topics, repository.BoardPersistentTopic{
		ID: 8, Status: repository.TopicStatusActive, Centroid: "[0.9,0.43589]", SubjectTerms: []string{"以色列"},
	})
	var calls []string
	previous := clusterChatFn
	clusterChatFn = func(_ context.Context, _, _ string, _ *airouter.JSONSchema, operation string) (string, error) {
		calls = append(calls, operation)
		if operation == "daily_report.constraint_l2_rework" {
			return `{"decisions":[{"tag_id":1,"decision":"switch","target_topic_id":8}]}`, nil
		}
		return `{"groups":[{"group_name":"版块分组","tag_ids":[1,3]},{"group_name":"另一段","tag_ids":[1,4]}]}`, nil
	}
	t.Cleanup(func() { clusterChatFn = previous })
	groups, err := ClusterTagsLane(context.Background(), f.tags, f.topics, f.emb, nil, laneCfg(), f.option)
	require.NoError(t, err)
	assert.Equal(t, []string{"daily_report.constraint_l2_rework", "daily_report.cluster_new_narrative"}, calls)
	indexes := groupIndexesOf(groups, 1)
	require.Len(t, indexes, 1)
	assert.Nil(t, groups[indexes[0]].MatchedTopicID)
	assert.Equal(t, "版块分组", groups[indexes[0]].GroupName)
	assert.Equal(t, []uint{1, 3}, groups[indexes[0]].TagIDs)
}

func TestConstraintViolationLandingsSurviveReportRebuild(t *testing.T) {
	db := testutil.SetupTestDB(t)
	repo := repository.NewTopicGraphRepository(db)
	previous := repository.Repo
	repository.Repo = repo
	t.Cleanup(func() { repository.Repo = previous })
	boardID, day := seedBoard(t, db), repository.NormalizeReportDate(time.Now())
	f := newConstraintGateFixture()
	f.topics[0].SemanticBoardID = boardID
	f.topics[0].FirstSeenDate = day
	f.topics[0].LastSeenDate = day
	f.topics[0].Embedding = f.topics[0].Centroid
	require.NoError(t, repo.CreateTopic(nil, &f.topics[0]))
	f.tags[0].MatchReason = "weighted" // board channel, rescued by lane recall
	f.tags[1].MatchReason = laneRecallTagReason
	f.tags[0].LaneRecallTopicID, f.tags[1].LaneRecallTopicID = f.topics[0].ID, f.topics[0].ID
	f.emb[2] = f.emb[1]
	f.labelVectors[2] = f.labelVectors[1]
	f.option = WithLaneConstraints(f.option.ConstraintsByTopic, f.labelVectors)
	stubLaneChat(t, `{"decisions":[{"tag_id":1,"decision":"keep"}]}`)

	cfg := laneCfg()
	groups, err := ClusterTagsLane(context.Background(), f.tags, f.topics, f.emb, nil, cfg, f.option)
	require.NoError(t, err)
	require.Len(t, groups, 2)
	report := &repository.BoardDailyReport{SemanticBoardID: boardID, PeriodDate: day, Status: "completed"}
	candidateByTag := make(map[uint]uint)
	for run := range 2 {
		var sections []repository.DailyReportSection
		var threads [][]repository.DailyReportThread
		for i, group := range groups {
			require.Nil(t, group.MatchedTopicID)
			sections = append(sections, repository.DailyReportSection{
				ClusterIndex: i, ClusterLabel: group.GroupName, ClusterTagIDs: marshalJSONArray(group.TagIDs),
				LaneTier: clusterLaneToTier(group.Lane), Embedding: "[1,0]",
			})
			threads = append(threads, []repository.DailyReportThread{{Title: group.GroupName, TagIDs: marshalJSONArray(group.TagIDs)}})
		}
		prepareLaneFallbacks(sections, groups, f.tags, f.topics, f.option, cfg)
		require.NoError(t, repo.SaveReport(report, sections, threads))
		detail, err := repo.GetReportByID(report.ID)
		require.NoError(t, err)
		require.Len(t, detail.Sections, 2)
		seen := make(map[uint]bool)
		for _, section := range detail.Sections {
			ids := mustUnmarshalTagIDs(section.ClusterTagIDs)
			require.Len(t, ids, 1)
			id := ids[0]
			assert.False(t, seen[id], "tag %d must land exactly once", id)
			seen[id] = true
			require.Len(t, section.Threads, 1)
			assert.Equal(t, repository.TopicConfAutoNew, section.TopicMatchConfidence)
			require.NotNil(t, section.PersistentTopicID)
			var topic repository.BoardPersistentTopic
			require.NoError(t, db.First(&topic, *section.PersistentTopicID).Error)
			assert.Equal(t, repository.TopicStatusCandidate, topic.Status)
			assert.Equal(t, 1, topic.ConsecutiveHits)
			assert.Equal(t, 1, topic.HitCount)
			var evidence struct{ Landing string }
			require.NoError(t, json.Unmarshal(section.LaneMembershipEvidence, &evidence))
			if id == f.tags[0].ID {
				assert.Equal(t, "board_channel", evidence.Landing)
			} else {
				assert.Equal(t, "candidate", evidence.Landing)
			}
			if run == 0 {
				candidateByTag[id] = topic.ID
			} else {
				assert.Equal(t, candidateByTag[id], topic.ID)
			}
		}
		assert.Equal(t, map[uint]bool{1: true, 2: true}, seen)
	}
}
