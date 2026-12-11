package service

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"syntopica-backend/internal/platform/airouter"
	"syntopica-backend/internal/topicgraph/repository"
)

// laneGateFixture builds a 3-tag day around one active topic at [1,0]:
//   - tag 101 at dist ~0.2 → L2, lane-recalled
//   - tag 102 at dist ~0.2 → L2, board channel
//   - tag 103 at dist ~0.4 → L3 (keeps the pipeline on the LLM path)
func laneGateFixture() ([]repository.TagInput, []repository.BoardPersistentTopic, map[uint][]float64) {
	topic := repository.BoardPersistentTopic{
		ID:       7,
		Label:    "黄仁勋风波及英伟达股价、产品发布",
		Status:   repository.TopicStatusActive,
		Centroid: repository.FloatsToPgVector(unit(1, 0)),
	}
	tags := []repository.TagInput{
		{ID: 101, Label: "英伟达暂停东南亚芯片交付", MatchReason: laneRecallTagReason},
		{ID: 102, Label: "英伟达挂载标签", MatchReason: "max_sim"},
		{ID: 103, Label: "远处噪声", MatchReason: "max_sim"},
	}
	emb := map[uint][]float64{
		101: unit(0.8, 0.6),  // dist 0.2 → L2
		102: unit(0.8, -0.6), // dist 0.2 → L2
		103: unit(0.6, 0.8),  // dist 0.4 → L3
	}
	return tags, []repository.BoardPersistentTopic{topic}, emb
}

func TestLaneRecallL2NewKeepsOneUnanchoredGroup(t *testing.T) {
	tags, topics, emb := laneGateFixture()
	calls := stubLaneChat(t, `{"decisions":[{"tag_id":101,"decision":"new"},{"tag_id":102,"decision":"new"}]}`)

	groups, err := ClusterTagsLane(context.Background(), tags, topics, emb, nil, laneCfg(),
		WithLaneRecalledTags(map[uint]bool{101: true}))
	require.NoError(t, err)
	require.Len(t, *calls, 1, "only the L2 adjudication runs: the L3 pool stays at 2 tags")

	indexes := groupIndexesOf(groups, 101)
	require.Len(t, indexes, 1)
	assert.Nil(t, groups[indexes[0]].MatchedTopicID)
	assert.Equal(t, []repository.LaneRejection{{TopicID: 7, Reason: "l2_new"}}, groups[indexes[0]].LaneRejections)
	assert.Len(t, groupIndexesOf(groups, 102), 1, "board-channel tag judged new keeps the existing L3 path")
}

func TestLaneRecallOutsideRangeKeepsOneUnanchoredGroup(t *testing.T) {
	topic := repository.BoardPersistentTopic{
		ID: 7, Status: repository.TopicStatusActive,
		Centroid: repository.FloatsToPgVector(unit(1, 0)),
	}
	tags := []repository.TagInput{
		{ID: 201, Label: "lane witness far from anchors", MatchReason: laneRecallTagReason},
		{ID: 202, Label: "board tag far from anchors", MatchReason: "max_sim"},
	}
	emb := map[uint][]float64{
		201: unit(0.6, 0.8), // dist 0.4 → L3
		202: unit(0.6, -0.8),
	}
	groups, err := ClusterTagsLane(context.Background(), tags, []repository.BoardPersistentTopic{topic}, emb, nil, laneCfg(),
		WithLaneRecalledTags(map[uint]bool{201: true}))
	require.NoError(t, err)
	indexes := groupIndexesOf(groups, 201)
	require.Len(t, indexes, 1)
	assert.Nil(t, groups[indexes[0]].MatchedTopicID)
	assert.Len(t, groupIndexesOf(groups, 202), 1)
}

func TestLaneRecallL3BucketKeepsUnmarkedTags(t *testing.T) {
	topic := repository.BoardPersistentTopic{
		ID: 7, Status: repository.TopicStatusActive,
		Centroid: repository.FloatsToPgVector(unit(1, 0)),
	}
	tags := []repository.TagInput{{ID: 301, Label: "far", MatchReason: "weighted"}}
	emb := map[uint][]float64{301: unit(0.6, 0.8)}

	groups, err := ClusterTagsLane(context.Background(), tags, []repository.BoardPersistentTopic{topic}, emb, nil, laneCfg())
	require.NoError(t, err)
	assert.NotEmpty(t, groupIndexesOf(groups, 301))
}

// TestLaneRecallL2FailureKeepsExistingAbort pins the ACTUAL current behaviour of
// the L2 call-failure path: ClusterTagsLane returns the error and does not fabricate
// an L3 fallback. A provider failure is not a successful `new` decision.
func TestLaneRecallL2FailureKeepsExistingAbort(t *testing.T) {
	tags, topics, emb := laneGateFixture()
	prev := clusterChatFn
	clusterChatFn = func(context.Context, string, string, *airouter.JSONSchema, string) (string, error) {
		return "", errors.New("provider down")
	}
	t.Cleanup(func() { clusterChatFn = prev })

	groups, err := ClusterTagsLane(context.Background(), tags, topics, emb, nil, laneCfg(),
		WithLaneRecalledTags(map[uint]bool{101: true}))
	require.Error(t, err, "current behaviour: the board's report generation fails, it is not degraded")
	assert.Nil(t, groups)
}

// TestLaneRecallOptionMerge pins that the constraint option and the lane-recall
// marker compose (they arrive as separate variadic options from the orchestrator).
func TestLaneRecallOptionMerge(t *testing.T) {
	merged := laneConstraintOption([]LaneOption{
		WithLaneConstraints(map[uint][]repository.TopicLaneConstraint{7: nil}, nil),
		WithLaneRecalledTags(map[uint]bool{101: true}),
	})
	assert.Contains(t, merged.ConstraintsByTopic, uint(7))
	assert.True(t, merged.LaneRecalled[101])
}

func groupIndexesOf(groups []repository.ClusterGroup, id uint) []int {
	var out []int
	for i, g := range groups {
		for _, tagID := range g.TagIDs {
			if tagID == id {
				out = append(out, i)
				break
			}
		}
	}
	return out
}
