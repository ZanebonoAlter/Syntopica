package service

import (
	"slices"

	"syntopica-backend/internal/topicgraph/repository"
)

// prepareLaneFallbacks carries channel provenance through section bucketing and
// same-day merging. The write transaction chooses the landing using the section
// vector and the live tags resolved from its persisted threads. It also judges
// the 同距仲裁 input (which lanes' preferred constraints the section's tags hit)
// here, using the day's tag texts, vectors and constraint rows. The text track
// reads the section's pre-bucketing source group (the evidence the group gate
// judged); the vector track keeps reading the section's own tags.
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
		// 字面轨读分桶前的来源组：约束闸门落在 lane group 级，小节只是其中的一个桶。
		// 向量轨取数不动，相对偏好路径的输入保持原样。
		sourceIDs := section.LaneSourceTagIDs
		if len(sourceIDs) == 0 && section.ClusterIndex >= 0 && section.ClusterIndex < len(clusters) {
			sourceIDs = clusters[section.ClusterIndex].TagIDs
		}
		if len(sourceIDs) == 0 {
			sourceIDs = ids
		}
		var in laneGroupJudgement
		if len(opt.ConstraintsByTopic) > 0 {
			in.Vectors = laneGroupLabelVectors(ids, opt.LabelVectors)
			in.Texts = laneGroupLabelTexts(sourceIDs, tagByID)
			in.LabelsMissing = len(sourceIDs) > 0 && len(in.Texts) == 0
		}
		section.LanePreferredHits = lanePreferredHitTopics(in, topics, opt, cfg)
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
				in.Topic = topic
				if cov := laneGroupConstraintCoverage(in, len(sourceIDs), opt.ConstraintsByTopic[topic.ID], cfg); !cov.Blocks() {
					fallback.ConstraintPassedIDs = append(fallback.ConstraintPassedIDs, topic.ID)
				}
			}
		}
		section.LaneFallback = fallback
	}
}

// lanePreferredHitTopics lists the lanes whose preferred constraints the tag
// set hits (同距仲裁 input, spec topic-lane-constraint). nil when no lane is
// hit. Uses the same two tracks as the gate, and returns hits in topic order.
// A challenger must also clear its own required constraints (the group gate's
// verdict): a lane whose required constraints are violated cannot take a
// section through preferred, while an undecided one still can.
func lanePreferredHitTopics(in laneGroupJudgement, topics []repository.BoardPersistentTopic, opt LaneOption, cfg repository.PersistentTopicConfig) []repository.LanePreferredHit {
	if len(opt.ConstraintsByTopic) == 0 || (len(in.Vectors) == 0 && len(in.Texts) == 0) {
		return nil
	}
	var hits []repository.LanePreferredHit
	for _, topic := range topics {
		constraints := opt.ConstraintsByTopic[topic.ID]
		if len(constraints) == 0 {
			continue
		}
		in.Topic = topic
		if EvaluateLaneConstraintCoverage(in, constraints, cfg).Blocks() {
			continue
		}
		if hit, terms := LanePreferredHit(in, constraints, cfg); hit {
			hits = append(hits, repository.LanePreferredHit{TopicID: topic.ID, Terms: terms})
		}
	}
	return hits
}
