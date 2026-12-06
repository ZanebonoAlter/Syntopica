package repository

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUnanchoredLaneLandingPriority(t *testing.T) {
	cfg := DefaultPersistentTopicConfig()
	cfg.CandidateL1GateEnabled = true
	topics := []BoardPersistentTopic{
		{ID: 1, Status: TopicStatusActive, Centroid: "[1,0]", SubjectTerms: []string{"wanted"}},
		{ID: 2, Status: TopicStatusCandidate, Centroid: "[1,0]", SubjectTerms: []string{"wanted"}},
		{ID: 3, Status: TopicStatusActive, Centroid: "[1,0]", SubjectTerms: []string{"wanted"}}, // constraint did not pass
		{ID: 4, Status: TopicStatusActive, Centroid: "[1,0.2]", SubjectTerms: []string{"wanted"}},
		{ID: 5, Status: TopicStatusActive, Centroid: "[1,0.2]", SubjectTerms: []string{"wanted"}},
	}
	tags := map[uint][]laneSubjectTag{10: {{ID: 20, Label: "wanted"}, {ID: 21, Label: "other"}}}
	section := DailyReportSection{ID: 10, LaneTier: "l3_new", Embedding: "[1,0]", ClusterLabel: "today's news"}
	for _, tc := range []struct {
		name       string
		board      bool
		eligible   []uint
		confidence string
		landing    string
		topic      uint
	}{
		{"board beats other lane", true, []uint{1, 2, 4, 5}, TopicConfAutoNew, laneLandingBoard, 0},
		{"evidenced alternate beats candidate", false, []uint{5, 4, 1, 2}, TopicConfAnchorHit, laneLandingOther, 4},
		{"candidate gate and rejected anchor cannot be bypassed", false, []uint{1, 2}, TopicConfAutoNew, laneLandingCandidate, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			section.LaneFallback = &LaneFallbackOptions{
				Rejections: []LaneRejection{{TopicID: 1, Reason: "l2_new"}}, BoardChannel: tc.board, ConstraintPassedIDs: tc.eligible,
			}
			decisions := planTopicAssignments([]DailyReportSection{section}, topics, cfg, time.Now(), tags)
			require.Len(t, decisions, 1)
			decision := decisions[0]
			assert.Equal(t, tc.confidence, decision.confidence)
			assert.Equal(t, tc.topic, decision.topicID)
			require.NotNil(t, decision.laneEvidence)
			assert.Equal(t, tc.landing, decision.laneEvidence.Landing)
			if tc.topic == 0 {
				require.NotNil(t, decision.newCandidate)
				assert.Equal(t, topicStatusPtr(TopicStatusCandidate), decision.topicStatusAtReport)
			} else {
				assert.Nil(t, decision.newCandidate)
				assert.Equal(t, tc.topic, decision.laneEvidence.CandidateTopicID)
			}
		})
	}
}

func TestNoLaneLandingProducesStructuredEvidence(t *testing.T) {
	var buf bytes.Buffer
	original := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(original) })
	day := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	section := DailyReportSection{ID: 10, LaneTier: "l3_new", LaneFallback: &LaneFallbackOptions{
		Rejections: []LaneRejection{{TopicID: 1, Reason: "l2_new"}},
	}}
	topics := []BoardPersistentTopic{{ID: 1, Status: TopicStatusActive, Centroid: "[1,0]", SubjectTerms: []string{"deepseek"}}}
	tags := map[uint][]laneSubjectTag{10: {{ID: 2, Label: "DeepSeek"}, {ID: 3, Label: "unrelated"}}}
	decisions := planTopicAssignments([]DailyReportSection{section}, topics, DefaultPersistentTopicConfig(), day, tags)
	require.Len(t, decisions, 1)
	decision := decisions[0]
	assert.Equal(t, TopicConfUnmatched, decision.confidence)
	assert.Nil(t, decision.newCandidate)
	logLaneLanding(9, day, section, decision)

	var record struct {
		Time   time.Time `json:"time"`
		Msg    string    `json:"msg"`
		Reason string    `json:"reason"`
		Ratio  *float64  `json:"subject_ratio"`
		Lanes  []uint    `json:"matched_lane_ids"`
	}
	require.NoError(t, json.Unmarshal(buf.Bytes(), &record))
	assert.False(t, record.Time.IsZero())
	assert.Equal(t, "daily_report_lane_no_landing", record.Msg)
	assert.Equal(t, "no_usable_section_embedding", record.Reason)
	require.NotNil(t, record.Ratio)
	assert.InDelta(t, 0.5, *record.Ratio, 1e-9)
	assert.Equal(t, []uint{1}, record.Lanes)

	buf.Reset()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	logLaneLanding(9, day, section, decision)
	assert.Contains(t, buf.String(), "subject_ratio=0.5")
}
