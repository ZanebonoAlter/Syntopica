package repository

import (
	"fmt"
	"math"
	"strings"
)

const (
	laneSubjectEstablished    = "established"
	laneSubjectNotEstablished = "not_established"
	laneSubjectIndeterminate  = "indeterminate"
)

type laneSubjectTag struct {
	ID        uint   `json:"id"`
	Label     string `json:"label"`
	Model     string `json:"-"`
	Dimension int    `json:"-"`
}

type laneSubjectEvidence struct {
	State       string           `json:"state"`
	Reason      string           `json:"reason,omitempty"`
	Ratio       *float64         `json:"ratio"`
	MatchedTags []laneSubjectTag `json:"matched_tags"`
	TitleHit    bool             `json:"title_hit,omitempty"`
	// Diluted 表示主体词已命中，但命中比例低于配置阈值。只作诊断：
	// 它不改变 State（命中即成立），只提示「该段标签集合很杂」——
	// 2026-12-05 实测，其一次性把命中 4 个主体标签的段落错拒。
	Diluted bool `json:"diluted,omitempty"`
}

type laneAdmissionEvidence struct {
	RangeDistance *float64            `json:"range_distance"`
	RangePassed   bool                `json:"range_passed"`
	Subject       laneSubjectEvidence `json:"subject"`
}

func (e laneAdmissionEvidence) passes() bool {
	return e.RangePassed && e.Subject.State != laneSubjectNotEstablished
}

type laneMembershipSnapshot struct {
	CandidateTopicID uint                   `json:"candidate_topic_id"`
	Section          laneAdmissionEvidence  `json:"section"`
	RejectedAt       string                 `json:"rejected_at,omitempty"`
	RejectedGroup    *laneAdmissionEvidence `json:"rejected_group,omitempty"`
	Landing          string                 `json:"landing,omitempty"`
	// Tiebreak is set only when the 同距仲裁 decided the section (spec
	// topic-lane-constraint「preferred 命中在同距仲裁中生效」): the winner hit a
	// preferred constraint while the nearest lane did not, and the two range
	// distances were closer than preferred_tiebreak_margin. Both distances are
	// recorded verbatim — the arbitration rewrites nothing.
	Tiebreak *laneTiebreakRecord `json:"tiebreak,omitempty"`
}

// laneTiebreakReasonPreferred is the only tie-break reason today.
const laneTiebreakReasonPreferred = "preferred_tiebreak"

// laneTiebreakRecord is the audit trail of one 同距仲裁.
type laneTiebreakRecord struct {
	Reason string `json:"reason"`
	// Note is the human-readable verdict (「同距仲裁命中 preferred」).
	Note string `json:"note"`
	// WinnerTopicID is the lane that took the section; LoserTopicID is the lane
	// that was nearest by range evidence but lost the arbitration.
	WinnerTopicID uint `json:"winner_topic_id"`
	LoserTopicID  uint `json:"loser_topic_id"`
	// WinnerDistance / LoserDistance are the range evidence as computed —
	// never adjusted by the arbitration.
	WinnerDistance float64 `json:"winner_distance"`
	LoserDistance  float64 `json:"loser_distance"`
	// Margin is the arbitration window in force (preferred_tiebreak_margin).
	Margin float64 `json:"margin"`
	// PreferredTerms are the winner's preferred constraint terms the section hit.
	PreferredTerms []string `json:"preferred_terms"`
}

func laneSubjectPattern(text string) string {
	return strings.ToLower(strings.TrimSpace(text))
}

func laneSubjectPatterns(topic BoardPersistentTopic) []string {
	var patterns []string
	for _, term := range topic.SubjectTerms {
		if v := laneSubjectPattern(term); v != "" {
			patterns = append(patterns, v)
		}
	}
	if len(patterns) == 0 {
		return nil
	}
	for _, alias := range topic.SubjectAliases {
		if v := laneSubjectPattern(alias); v != "" {
			patterns = append(patterns, v)
		}
	}
	return patterns
}

// LaneTermLiteralPatterns includes the lane's aliases only when term is a subject term.
func LaneTermLiteralPatterns(topic BoardPersistentTopic, term string) []string {
	literal := laneSubjectPattern(term)
	if literal == "" {
		return nil
	}
	for _, subject := range topic.SubjectTerms {
		if laneSubjectPattern(subject) == literal {
			return laneSubjectPatterns(BoardPersistentTopic{
				SubjectTerms: []string{term}, SubjectAliases: topic.SubjectAliases,
			})
		}
	}
	return []string{literal}
}

// MatchesLaneTermLiteral checks the label using the lane subject's substring rule.
func MatchesLaneTermLiteral(text string, patterns []string) bool {
	return matchesLaneSubject(text, patterns)
}

func matchesLaneSubject(text string, patterns []string) bool {
	text = strings.ToLower(text)
	for _, pattern := range patterns {
		if strings.Contains(text, pattern) {
			return true
		}
	}
	return false
}

type laneVectorSpace struct {
	model     string
	dimension int
}

func (s laneVectorSpace) excludes(tag laneSubjectTag) bool {
	return (s.model != "" && tag.Model != "" && s.model != tag.Model) ||
		(s.dimension > 0 && tag.Dimension > 0 && s.dimension != tag.Dimension)
}

func evaluateLaneSubject(tags []laneSubjectTag, patterns []string, space laneVectorSpace, title string, threshold float64) laneSubjectEvidence {
	out := laneSubjectEvidence{
		State: laneSubjectIndeterminate, TitleHit: matchesLaneSubject(title, patterns),
		MatchedTags: []laneSubjectTag{},
	}
	if len(tags) == 0 {
		out.Reason = "no_valid_tags"
		return out
	}
	allOutsideSpace := true
	for _, tag := range tags {
		if !space.excludes(tag) {
			allOutsideSpace = false
		}
		if matchesLaneSubject(tag.Label, patterns) {
			out.MatchedTags = append(out.MatchedTags, tag)
		}
	}
	if allOutsideSpace {
		out.Reason = "cross_vector_space"
		return out
	}
	ratio := float64(len(out.MatchedTags)) / float64(len(tags))
	out.Ratio = &ratio
	out.State = laneSubjectNotEstablished
	// 2026-12-05 实测口径修正：命中 ≥1 个主体词标签即成立。
	// 旧口径用「命中数 / 标签总数 ≥ threshold」，但段落会挂十几个标签，
	// 真正的主体标签被无关标签稀释：实测一条带「DeepSeek Harness /
	// DeepSeek-V4.1-Flash / DSH」四条主体标签的段落，因共 10 个标签只得
	// ratio=0.2，被 0.4 阈值判为不成立。比例不再决定归属，只作为诊断信号
	// （Diluted）：比例低说明该段的标签集合很杂，值得回看，不应该拒掉它。
	if len(out.MatchedTags) > 0 {
		out.State = laneSubjectEstablished
		if threshold > 0 && ratio < threshold {
			out.Diluted = true
		}
	}
	return out
}

func evaluateLaneAdmission(distance float64, tags []laneSubjectTag, patterns []string, space laneVectorSpace, title string, cfg PersistentTopicConfig) laneAdmissionEvidence {
	subject := laneSubjectEvidence{State: laneSubjectIndeterminate, Reason: "subject_not_configured", MatchedTags: []laneSubjectTag{}}
	if len(patterns) != 0 {
		subject = evaluateLaneSubject(tags, patterns, space, title, cfg.LaneSubjectThreshold)
	}
	out := laneAdmissionEvidence{Subject: subject}
	if distance < math.MaxFloat64 && !math.IsInf(distance, 0) {
		out.RangeDistance = &distance
		// L1 is a tag-routing privilege. L2's ceiling bounds section admission
		// without changing which tags have to pass L2 adjudication.
		out.RangePassed = distance <= cfg.LaneL2Threshold
	}
	return out
}

func isLaneAnchorCandidate(section *DailyReportSection) bool {
	return section.MatchedTopicID != nil && (section.LaneTier == "l1_direct" || section.LaneTier == "l2_llm")
}

func laneCandidateAnchor(section *DailyReportSection, anchors map[uint]topicAnchor) (topicAnchor, bool) {
	if !isLaneAnchorCandidate(section) {
		return topicAnchor{}, false
	}
	anchor, ok := anchors[*section.MatchedTopicID]
	return anchor, ok
}

type laneGroupKey struct {
	clusterIndex int
	topicID      uint
}

// reviewLaneGroups evaluates the assembled group's retained content (including
// intra-lane buckets). The closest member section supplies range evidence; the
// union of resolved tags supplies subject evidence. Neither grants a section
// admission on its own: the assignment planner reviews each section again.
func reviewLaneGroups(sections []DailyReportSection, anchors map[uint]topicAnchor, tagsBySection map[uint][]laneSubjectTag, cfg PersistentTopicConfig) map[laneGroupKey]laneAdmissionEvidence {
	type groupEvidenceInput struct {
		seenTags map[uint]bool
		tags     []laneSubjectTag
		space    laneVectorSpace
		distance float64
	}
	groups := make(map[laneGroupKey]*groupEvidenceInput)
	for i := range sections {
		section := &sections[i]
		anchor, ok := laneCandidateAnchor(section, anchors)
		if !ok || len(anchor.SubjectPatterns) == 0 {
			continue
		}
		key := laneGroupKey{section.ClusterIndex, anchor.ID}
		group := groups[key]
		if group == nil {
			group = &groupEvidenceInput{seenTags: make(map[uint]bool), distance: math.MaxFloat64}
			groups[key] = group
		}
		for _, tag := range tagsBySection[section.ID] {
			if !group.seenTags[tag.ID] {
				group.seenTags[tag.ID] = true
				group.tags = append(group.tags, tag)
			}
		}
		vec, _ := repoParsePgVector(section.Embedding)
		if distance := cosineDistance(vec, anchor.Anchor); distance < group.distance {
			group.distance = distance
			group.space = laneVectorSpace{model: section.EmbeddingModel, dimension: len(vec)}
		}
	}
	decisions := make(map[laneGroupKey]laneAdmissionEvidence, len(groups))
	for key, group := range groups {
		decisions[key] = evaluateLaneAdmission(group.distance, group.tags, anchors[key.topicID].SubjectPatterns, group.space, "", cfg)
	}
	return decisions
}

func reviewLaneSection(section *DailyReportSection, anchor topicAnchor, distance float64, dimension int, tags []laneSubjectTag, group laneAdmissionEvidence, cfg PersistentTopicConfig) *laneMembershipSnapshot {
	title := section.BucketTitle
	if title == "" {
		title = section.ClusterLabel
	}
	space := laneVectorSpace{model: section.EmbeddingModel, dimension: dimension}
	own := evaluateLaneAdmission(distance, tags, anchor.SubjectPatterns, space, title, cfg)
	snapshot := &laneMembershipSnapshot{CandidateTopicID: anchor.ID, Section: own}
	if !own.passes() {
		snapshot.RejectedAt = "section"
	} else if !group.passes() {
		snapshot.RejectedAt = "group"
		snapshot.RejectedGroup = &group
	}
	return snapshot
}

func sectionsWithLaneSubject(sections []DailyReportSection, topics []BoardPersistentTopic) []uint {
	configured := make(map[uint]bool)
	for _, topic := range topics {
		if len(laneSubjectPatterns(topic)) != 0 {
			configured[topic.ID] = true
		}
	}
	var ids []uint
	for i := range sections {
		section := &sections[i]
		needsTags := isLaneAnchorCandidate(section) && configured[*section.MatchedTopicID]
		if fallback := section.LaneFallback; !needsTags && fallback != nil {
			needsTags = len(fallback.ConstraintPassedIDs) != 0
			for _, rejection := range fallback.Rejections {
				needsTags = needsTags || configured[rejection.TopicID]
			}
		}
		// 同距仲裁的挑战者（arbitratePrimaryWithPreferred）只凭 LanePreferredHits 就能
		// 接手段落，并按本段标签判主体证据；不在这里选上，挑战者就会拿 nil 标签算出
		// no_valid_tags（2026-12 report 1740 / section 10361：主泳道无主体词，靠 preferred
		// 被推进一条配了主体词的泳道，落库 indeterminate）。
		for _, hit := range section.LanePreferredHits {
			needsTags = needsTags || configured[hit.TopicID]
		}
		if needsTags {
			ids = append(ids, section.ID)
		}
	}
	return ids
}

func (r *TopicGraphRepository) loadLaneSubjectTags(sectionIDs []uint) (map[uint][]laneSubjectTag, error) {
	validBySection, err := r.ResolveSectionValidTagIDs(sectionIDs)
	if err != nil {
		return nil, err
	}
	var ids []uint
	for _, valid := range validBySection {
		ids = append(ids, valid...)
	}
	if len(ids) == 0 {
		return nil, nil
	}

	var tags []laneSubjectTag
	if err := r.db.Raw(`
		SELECT tt.id, tt.label, e.model, e.dimension
		FROM topic_tags tt
		LEFT JOIN LATERAL (
			SELECT model, vector_dims(embedding) AS dimension
			FROM topic_tag_embeddings
			WHERE topic_tag_id = tt.id AND embedding_type = 'semantic' AND embedding IS NOT NULL
			ORDER BY updated_at DESC NULLS LAST, id DESC
			LIMIT 1
		) e ON true
		WHERE tt.id IN ?`, sortedUniqueUintIDs(ids)).Scan(&tags).Error; err != nil {
		return nil, fmt.Errorf("load resolved tags for lane subject evidence: %w", err)
	}
	byID := make(map[uint]laneSubjectTag, len(tags))
	for _, tag := range tags {
		byID[tag.ID] = tag
	}
	out := make(map[uint][]laneSubjectTag, len(validBySection))
	for sectionID, valid := range validBySection {
		for _, id := range valid {
			// EdgeGC may have removed a resolved label before this read.
			if tag, ok := byID[id]; ok {
				out[sectionID] = append(out[sectionID], tag)
			}
		}
	}
	return out, nil
}
