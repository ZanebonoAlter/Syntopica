package service

import (
	"slices"

	"syntopica-backend/internal/topicgraph/repository"
)

// prepareLaneFallbacks carries channel provenance through section bucketing and
// same-day merging. The write transaction chooses the landing using the section
// vector and the live tags resolved from its persisted threads. It also judges
// the 同距仲裁 input (which lanes' preferred constraints the section's tags hit)
// here, where the day's tag vectors and the constraint rows are loaded.
func prepareLaneFallbacks(sections []repository.DailyReportSection, clusters []repository.ClusterGroup, tags []repository.TagInput, topics []repository.BoardPersistentTopic, opt LaneOption, cfg repository.PersistentTopicConfig) {
	rejectionsByTag := make(map[uint][]repository.LaneRejection)
	for _, group := range clusters {
		if len(group.LaneRejections) > 0 {
			for _, id := range group.TagIDs {
				rejectionsByTag[id] = group.LaneRejections
			}
		}
	}
	tagByID := make(map[uint]repository.TagInput, len(tags))
	for _, tag := range tags {
		tagByID[tag.ID] = tag
	}
	hasSubject := make(map[uint]bool, len(topics))
	for _, topic := range topics {
		hasSubject[topic.ID] = len(topic.SubjectTerms) > 0
	}
	for i := range sections {
		section := &sections[i]
		ids := mustUnmarshalTagIDs(section.ClusterTagIDs)
		if len(ids) == 0 && section.ClusterIndex >= 0 && section.ClusterIndex < len(clusters) {
			ids = clusters[section.ClusterIndex].TagIDs
		}
		section.LanePreferredHits = lanePreferredHitTopics(ids, topics, opt, cfg)
		var rejections []repository.LaneRejection
		for _, id := range ids {
			for _, rejection := range rejectionsByTag[id] {
				if !slices.Contains(rejections, rejection) {
					rejections = append(rejections, rejection)
				}
			}
		}
		if len(rejections) == 0 && (section.MatchedTopicID == nil || !hasSubject[*section.MatchedTopicID]) {
			continue
		}
		fallback := &repository.LaneFallbackOptions{
			Rejections:   rejections,
			BoardChannel: groupHasBoardChannel(ids, tagByID, opt),
		}
		if !fallback.BoardChannel && !opt.ConstraintLoadFailed {
			for _, topic := range topics {
				if !hasSubject[topic.ID] {
					continue
				}
				if coverage, _ := laneGroupConstraintCoverage(ids, topic.ID, opt, cfg); !coverage.Blocks() {
					fallback.ConstraintPassedIDs = append(fallback.ConstraintPassedIDs, topic.ID)
				}
			}
		}
		section.LaneFallback = fallback
	}
}

// lanePreferredHitTopics lists the lanes whose preferred constraints the tag
// set hits (同距仲裁 input, spec topic-lane-constraint). nil when no lane is
// hit — the assignment planner then skips the arbitration entirely. Judged on
// the same live label vectors the constraint gate uses, in topic order so the
// result is deterministic.
func lanePreferredHitTopics(tagIDs []uint, topics []repository.BoardPersistentTopic, opt LaneOption, cfg repository.PersistentTopicConfig) []repository.LanePreferredHit {
	if len(opt.ConstraintsByTopic) == 0 {
		return nil
	}
	labels := laneGroupLabelVectors(tagIDs, opt.LabelVectors)
	if len(labels) == 0 {
		return nil
	}
	var hits []repository.LanePreferredHit
	for _, topic := range topics {
		constraints := opt.ConstraintsByTopic[topic.ID]
		if len(constraints) == 0 {
			continue
		}
		if hit, terms := LanePreferredHit(constraints, labels, cfg); hit {
			hits = append(hits, repository.LanePreferredHit{TopicID: topic.ID, Terms: terms})
		}
	}
	return hits
}
