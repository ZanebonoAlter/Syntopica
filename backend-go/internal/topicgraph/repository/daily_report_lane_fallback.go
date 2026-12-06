package repository

import (
	"encoding/json"
	"log/slog"
	"math"
	"slices"
	"time"

	"gorm.io/gorm"
)

const (
	laneLandingBoard     = "board_channel"
	laneLandingOther     = "other_lane"
	laneLandingCandidate = "candidate"
	laneLandingNone      = "none"
)

func reviewSectionAnchor(section *DailyReportSection, vec []float64, tags []laneSubjectTag, anchors map[uint]topicAnchor, groups map[laneGroupKey]laneAdmissionEvidence, cfg PersistentTopicConfig) *laneMembershipSnapshot {
	anchor, ok := laneCandidateAnchor(section, anchors)
	if !ok {
		return nil
	}
	distance := cosineDistance(vec, anchor.Anchor)
	if len(anchor.SubjectPatterns) != 0 {
		return reviewLaneSection(section, anchor, distance, len(vec), tags, groups[laneGroupKey{section.ClusterIndex, anchor.ID}], cfg)
	}
	if len(vec) == 0 {
		return nil
	}
	return &laneMembershipSnapshot{CandidateTopicID: anchor.ID, Section: evaluateLaneAdmission(distance, nil, nil, laneVectorSpace{}, "", cfg)}
}

func laneSectionTitle(section *DailyReportSection) string {
	if title := section.BucketTitle; title != "" {
		return title
	}
	return section.ClusterLabel
}

// laneRangeCandidate is one lane a section could anchor to, with its range
// evidence and the section-level admission that evidence produced.
type laneRangeCandidate struct {
	anchor   topicAnchor
	distance float64
	evidence laneAdmissionEvidence
}

// laneEligibleForAlternate reports whether a lane other than the section's
// matched candidate may take the section without L2 adjudication: vacuum
// lanes never; candidate lanes only while the candidate L1 gate is off
// (candidate-topic-l2-gate, unchanged by the 同距仲裁).
func laneEligibleForAlternate(anchor topicAnchor, cfg PersistentTopicConfig) bool {
	return !anchor.IsVacuum && (!cfg.CandidateL1GateEnabled || anchor.Status == TopicStatusActive)
}

// preferredHitFor returns the preferred terms of topicID the section's tags
// hit, or nil when the section hits none of its preferred constraints.
func preferredHitFor(hits []LanePreferredHit, topicID uint) []string {
	for _, hit := range hits {
		if hit.TopicID == topicID {
			return hit.Terms
		}
	}
	return nil
}

// pickLaneCandidate returns the candidate with the smallest range distance
// (ties → the lower topic id). 同距仲裁（spec topic-lane-constraint「preferred
// 命中在同距仲裁中生效」, design D7）: when the nearest lane hits none of the
// section's preferred constraints but another candidate within
// cfg.PreferredTiebreakMargin of it does, the nearest such candidate wins and
// the returned record says so. The record is nil whenever the nearest simply
// wins. Distances are compared and reported as computed — nothing is
// adjusted, and a section without preferred hits gets the plain nearest pick.
func pickLaneCandidate(cands []laneRangeCandidate, hits []LanePreferredHit, cfg PersistentTopicConfig) (laneRangeCandidate, *laneTiebreakRecord) {
	nearest := 0
	for i := 1; i < len(cands); i++ {
		if cands[i].distance < cands[nearest].distance ||
			(cands[i].distance == cands[nearest].distance && cands[i].anchor.ID < cands[nearest].anchor.ID) {
			nearest = i
		}
	}
	if len(hits) == 0 || cfg.PreferredTiebreakMargin <= 0 || preferredHitFor(hits, cands[nearest].anchor.ID) != nil {
		return cands[nearest], nil
	}
	// Challenger: the nearest preferred-hitting lane inside the window.
	challenger := -1
	for i := range cands {
		if i == nearest || math.Abs(cands[i].distance-cands[nearest].distance) >= cfg.PreferredTiebreakMargin {
			continue
		}
		if preferredHitFor(hits, cands[i].anchor.ID) == nil {
			continue
		}
		if challenger < 0 || cands[i].distance < cands[challenger].distance ||
			(cands[i].distance == cands[challenger].distance && cands[i].anchor.ID < cands[challenger].anchor.ID) {
			challenger = i
		}
	}
	if challenger < 0 {
		return cands[nearest], nil
	}
	return cands[challenger], tiebreakRecord(cands[challenger], cands[nearest], preferredHitFor(hits, cands[challenger].anchor.ID), cfg.PreferredTiebreakMargin)
}

func tiebreakRecord(winner, loser laneRangeCandidate, terms []string, margin float64) *laneTiebreakRecord {
	return &laneTiebreakRecord{
		Reason:         laneTiebreakReasonPreferred,
		Note:           "同距仲裁命中 preferred",
		WinnerTopicID:  winner.anchor.ID,
		LoserTopicID:   loser.anchor.ID,
		WinnerDistance: winner.distance,
		LoserDistance:  loser.distance,
		Margin:         margin,
		PreferredTerms: terms,
	}
}

// arbitratePrimaryWithPreferred applies the 同距仲裁 to a section whose
// matched candidate passed admission: a lane whose preferred constraints the
// section's tags hit may take the section when its range distance lies within
// cfg.PreferredTiebreakMargin of the matched candidate's and its subject is
// established on the section's own tags — the same bar alternateLane holds.
// An indeterminate subject (no valid tags / subject not configured / cross
// vector space) never takes a section from a matched candidate that passed:
// 「不知道是啥」不能成为把段落送进陌生泳道的背书. The group gate is not re-run for
// the challenger — the assembled group's evidence belongs to the matched
// candidate, not to it.
//
// The matched candidate is returned unchanged whenever the section hits no
// preferred constraint (or already hits its own), so lanes without preferred
// rows keep byte-identical behaviour; the window check keeps clear gaps
// untouched (spec「preferred 不改变明显差距的归属」).
func arbitratePrimaryWithPreferred(section *DailyReportSection, vec []float64, tags []laneSubjectTag, byID map[uint]topicAnchor, primary topicAnchor, review *laneMembershipSnapshot, cfg PersistentTopicConfig) (topicAnchor, *laneMembershipSnapshot) {
	if len(section.LanePreferredHits) == 0 || cfg.PreferredTiebreakMargin <= 0 || preferredHitFor(section.LanePreferredHits, primary.ID) != nil {
		return primary, review
	}
	primaryDist := cosineDistance(vec, primary.Anchor)
	cands := []laneRangeCandidate{{anchor: primary, distance: primaryDist, evidence: review.Section}}
	space := laneVectorSpace{model: section.EmbeddingModel, dimension: len(vec)}
	for _, hit := range section.LanePreferredHits {
		anchor, ok := byID[hit.TopicID]
		if !ok || !laneEligibleForAlternate(anchor, cfg) {
			continue
		}
		distance := cosineDistance(vec, anchor.Anchor)
		if math.Abs(distance-primaryDist) >= cfg.PreferredTiebreakMargin {
			continue
		}
		evidence := evaluateLaneAdmission(distance, tags, anchor.SubjectPatterns, space, laneSectionTitle(section), cfg)
		if !evidence.RangePassed || evidence.Subject.State != laneSubjectEstablished {
			continue
		}
		cands = append(cands, laneRangeCandidate{anchor: anchor, distance: distance, evidence: evidence})
	}
	if len(cands) == 1 {
		return primary, review
	}
	winner, record := pickLaneCandidate(cands, section.LanePreferredHits, cfg)
	if winner.anchor.ID == primary.ID {
		return primary, review
	}
	if record == nil {
		// The challenger was already the nearest inside the window; the
		// matched candidate still lost the section, so the trail must say so.
		record = tiebreakRecord(winner, cands[0], preferredHitFor(section.LanePreferredHits, winner.anchor.ID), cfg.PreferredTiebreakMargin)
	}
	return winner.anchor, &laneMembershipSnapshot{CandidateTopicID: winner.anchor.ID, Section: winner.evidence, Tiebreak: record}
}

func planUnanchoredSection(idx int, section *DailyReportSection, vec []float64, tags []laneSubjectTag, anchors []topicAnchor, byID map[uint]topicAnchor, evidence *laneMembershipSnapshot, cfg PersistentTopicConfig, today time.Time) topicAssignmentDecision {
	decision := topicAssignmentDecision{sectionIdx: idx, confidence: TopicConfUnmatched, laneTier: section.LaneTier, laneEvidence: evidence}
	fallback := section.LaneFallback
	if fallback != nil {
		decision.laneRejections = slices.Clone(fallback.Rejections)
	}
	if evidence != nil && evidence.RejectedAt != "" {
		decision.laneRejections = append(decision.laneRejections, LaneRejection{evidence.CandidateTopicID, "membership_" + evidence.RejectedAt})
	} else if isLaneAnchorCandidate(section) && fallback != nil {
		decision.laneRejections = append(decision.laneRejections, LaneRejection{*section.MatchedTopicID, "anchor_unavailable"})
	}
	if len(decision.laneRejections) > 0 && decision.laneEvidence == nil {
		id := decision.laneRejections[0].TopicID
		anchor := byID[id]
		distance := cosineDistance(vec, anchor.Anchor)
		decision.laneEvidence = &laneMembershipSnapshot{
			CandidateTopicID: id,
			RejectedAt:       decision.laneRejections[0].Reason,
			Section:          evaluateLaneAdmission(distance, tags, anchor.SubjectPatterns, laneVectorSpace{section.EmbeddingModel, len(vec)}, section.BucketTitle, cfg),
		}
	}

	hasBoardLanding := fallback != nil && fallback.BoardChannel
	if decision.laneEvidence != nil {
		usableVector := cosineDistance(vec, vec) < math.MaxFloat64
		switch {
		case hasBoardLanding:
			decision.laneEvidence.Landing = laneLandingBoard
			if !usableVector {
				return decision
			}
		case !usableVector:
			// A failed embedding cannot seed a comparable candidate. Keep the
			// section in the report as unmatched, but record the lost assignment.
			decision.laneEvidence.Landing = laneLandingNone
			return decision
		default:
			if alt, review := alternateLane(section, vec, tags, byID, decision.laneRejections, cfg); review != nil {
				decision.topicID = alt.ID
				decision.distance = *review.Section.RangeDistance
				decision.confidence = TopicConfAnchorHit
				decision.topicStatusAtReport = topicStatusPtr(alt.Status)
				decision.laneEvidence = review
				return decision
			}
			decision.laneEvidence.Landing = laneLandingCandidate
		}
	}
	if len(vec) == 0 {
		return decision
	}
	_, decision.distance, _ = findNearestAnchor(vec, anchors)
	decision.confidence = TopicConfAutoNew
	decision.laneTier = "l3_new"
	decision.newCandidate = &candidateTopicSpec{label: section.ClusterLabel, embedding: section.Embedding, firstSeen: today}
	decision.topicStatusAtReport = topicStatusPtr(TopicStatusCandidate)
	return decision
}

func alternateLane(section *DailyReportSection, vec []float64, tags []laneSubjectTag, anchors map[uint]topicAnchor, rejections []LaneRejection, cfg PersistentTopicConfig) (topicAnchor, *laneMembershipSnapshot) {
	if section.LaneFallback == nil {
		return topicAnchor{}, nil
	}
	var cands []laneRangeCandidate
	for _, id := range section.LaneFallback.ConstraintPassedIDs {
		anchor, ok := anchors[id]
		if !ok || !laneEligibleForAlternate(anchor, cfg) || slices.ContainsFunc(rejections, func(r LaneRejection) bool { return r.TopicID == id }) {
			continue
		}
		distance := cosineDistance(vec, anchor.Anchor)
		evidence := evaluateLaneAdmission(distance, tags, anchor.SubjectPatterns, laneVectorSpace{section.EmbeddingModel, len(vec)}, section.BucketTitle, cfg)
		if !evidence.RangePassed || evidence.Subject.State != laneSubjectEstablished {
			continue
		}
		cands = append(cands, laneRangeCandidate{anchor: anchor, distance: distance, evidence: evidence})
	}
	if len(cands) == 0 {
		return topicAnchor{}, nil
	}
	winner, record := pickLaneCandidate(cands, section.LanePreferredHits, cfg)
	return winner.anchor, &laneMembershipSnapshot{CandidateTopicID: winner.anchor.ID, Section: winner.evidence, Landing: laneLandingOther, Tiebreak: record}
}

type fallbackCandidateKey struct {
	tagIDs string
	bucket int
}

type fallbackCandidateIDs map[fallbackCandidateKey][]uint

func fallbackKey(section DailyReportSection) (fallbackCandidateKey, bool) {
	var ids []uint
	if json.Unmarshal(section.ClusterTagIDs, &ids) != nil || len(ids) == 0 {
		return fallbackCandidateKey{}, false
	}
	slices.Sort(ids)
	encoded, _ := json.Marshal(slices.Compact(ids))
	return fallbackCandidateKey{string(encoded), section.BucketIndex}, true
}

func loadReplacedFallbackCandidates(tx *gorm.DB, report *BoardDailyReport) (fallbackCandidateIDs, error) {
	var sections []DailyReportSection
	err := tx.Table("daily_report_sections AS s").
		Select("s.cluster_tag_ids, s.bucket_index, s.persistent_topic_id").
		Joins("JOIN board_persistent_topics t ON t.id = s.persistent_topic_id").
		Where("s.report_id = ? AND s.topic_match_confidence = ?", report.ID, TopicConfAutoNew).
		Where("s.lane_membership_evidence->>'landing' IN ?", []string{laneLandingBoard, laneLandingCandidate}).
		Where("t.semantic_board_id = ? AND t.status = ? AND t.first_seen_date = ?", report.SemanticBoardID, TopicStatusCandidate, report.PeriodDate.Format("2006-01-02")).
		Order("s.id ASC").Scan(&sections).Error
	if err != nil {
		return nil, err
	}
	result := make(fallbackCandidateIDs)
	for _, section := range sections {
		if key, ok := fallbackKey(section); ok {
			result[key] = append(result[key], *section.PersistentTopicID)
		}
	}
	return result, nil
}

func (ids fallbackCandidateIDs) take(section DailyReportSection, claimed map[uint]bool) uint {
	key, ok := fallbackKey(section)
	if !ok {
		return 0
	}
	for len(ids[key]) > 0 {
		id := ids[key][0]
		ids[key] = ids[key][1:]
		if !claimed[id] {
			return id
		}
	}
	return 0
}

func logLaneLanding(boardID uint, period time.Time, section DailyReportSection, decision topicAssignmentDecision) {
	snapshot := decision.laneEvidence
	if snapshot == nil {
		return
	}
	// 同距仲裁改写了归属就留一条。arbitratePrimaryWithPreferred 产出的快照不带
	// Landing，下面的落地日志覆盖不到它；alternateLane 路径会连落地日志一起出两条。
	if record := snapshot.Tiebreak; record != nil {
		slog.Info("daily_report_lane_preferred_tiebreak",
			"board_id", boardID, "report_date", period.Format("2006-01-02"), "section_id", section.ID,
			"winner_topic_id", record.WinnerTopicID, "loser_topic_id", record.LoserTopicID,
			"winner_distance", record.WinnerDistance, "loser_distance", record.LoserDistance,
			"preferred_terms", record.PreferredTerms)
	}
	if snapshot.Landing == "" {
		return
	}
	ids := make([]uint, 0, len(decision.laneRejections))
	for _, rejection := range decision.laneRejections {
		if rejection.TopicID != 0 && !slices.Contains(ids, rejection.TopicID) {
			ids = append(ids, rejection.TopicID)
		}
	}
	if snapshot.Landing == laneLandingNone {
		subject := snapshot.Section.Subject
		if snapshot.RejectedGroup != nil {
			subject = snapshot.RejectedGroup.Subject
		}
		var ratio any
		if subject.Ratio != nil {
			ratio = *subject.Ratio
		}
		slog.Warn("daily_report_lane_no_landing",
			"board_id", boardID, "report_date", period.Format("2006-01-02"), "section_id", section.ID,
			"reason", "no_usable_section_embedding", "lane_rejections", decision.laneRejections, "matched_lane_ids", ids,
			"subject_state", subject.State, "subject_ratio", ratio)
		return
	}
	slog.Info("daily_report_lane_fallback",
		"board_id", boardID, "report_date", period.Format("2006-01-02"), "section_id", section.ID,
		"landing", snapshot.Landing, "priority", "board_channel > other_lane > candidate", "matched_lane_ids", ids)
}
