package repository

import (
	"fmt"
	"math"
	"strings"
)

// 主体术语命中率反馈（topic-lane-subject-evidence task 4.2 / design D11）。
//
// 写入泳道主体词（含约束短词）时，基于该泳道的滚动候选窗口（与质心/首义读端点
// 同一份 ListCentroidWindowSections）统计「命中段落数 / 可判定段落数」：
//   - 可判定段落 = 窗口内有效标签集非空的段落（ResolveSectionValidTagIDs 同口径）；
//   - 命中段落 = 可判定段落中至少一个标签字面含该术语（大小写不敏感）。
//
// 只做字面 + 别名；SHALL NOT 用「到术语向量的距离阈值」补命中（spec）。可判定段落
// 为 0 时返回「无法评估」（hit_rate 为 null），绝不返回 0% 并据此说术语无效。

// Term sources in the feedback (one probe per term).
const (
	LaneTermSourceSubject    = "subject"
	LaneTermSourceAlias      = "alias"
	LaneTermSourceConstraint = "constraint"
)

// Feedback states.
const (
	LaneTermFeedbackOK          = "ok"
	LaneTermFeedbackLow         = "low"
	LaneTermFeedbackUndecidable = "undecidable"
)

// User-facing hints (shown verbatim by the client).
const (
	LaneTermFeedbackLowHint         = "术语可能与标签用词不一致：当前窗口内命中段落过少，请改用标签实际使用的词形或别名"
	LaneTermFeedbackUndecidableHint = "无法评估：当前窗口内没有可判定的段落（有效标签集为空）"
)

// LaneTermProbe is one term to measure over the lane's rolling window.
type LaneTermProbe struct {
	Term   string
	Source string
}

// LaneTermHitFeedback is the literal hit rate of one term.
type LaneTermHitFeedback struct {
	Term   string `json:"term"`
	Source string `json:"source"`
	// HitSections counts decidable sections with at least one tag label that
	// literally contains the term.
	HitSections int `json:"hit_sections"`
	// DecidableSections is the denominator (sections with a non-empty live
	// tag set) — identical for every term of one feedback.
	DecidableSections int `json:"decidable_sections"`
	// HitRate is nil (JSON null) when there is nothing to decide on.
	HitRate *float64 `json:"hit_rate"`
	// State is ok | low | undecidable.
	State string `json:"state"`
	// Hint is set for low and undecidable.
	Hint string `json:"hint,omitempty"`
}

// LaneSubjectTermsFeedback is the write endpoint's term feedback: the
// aggregate over the subject patterns (terms ∪ aliases) plus one entry per
// probed term (subject terms, aliases and constraint short terms).
type LaneSubjectTermsFeedback struct {
	HitSections       int      `json:"hit_sections"`
	DecidableSections int      `json:"decidable_sections"`
	HitRate           *float64 `json:"hit_rate"`
	State             string   `json:"state"`
	Hint              string   `json:"hint,omitempty"`
	// Window is the rolling-window size the feedback was computed over.
	Window int                   `json:"window"`
	Terms  []LaneTermHitFeedback `json:"terms"`
}

// computeLaneTermHitFeedback is the pure measurement: labels holds each
// window section's live tag labels (absent / empty = 不可判定), patterns are
// the lower-cased subject patterns for the aggregate, probes the per-term
// breakdown. Pure so the three states are unit-testable without a database.
func computeLaneTermHitFeedback(labels map[uint][]string, windowSize int, patterns []string, probes []LaneTermProbe, minRate float64) LaneSubjectTermsFeedback {
	out := LaneSubjectTermsFeedback{State: LaneTermFeedbackUndecidable, Window: windowSize, Terms: make([]LaneTermHitFeedback, 0, len(probes))}
	for _, tags := range labels {
		if len(tags) > 0 {
			out.DecidableSections++
		}
	}
	if out.DecidableSections == 0 {
		out.Hint = LaneTermFeedbackUndecidableHint
		for _, probe := range probes {
			out.Terms = append(out.Terms, LaneTermHitFeedback{
				Term: probe.Term, Source: probe.Source, State: LaneTermFeedbackUndecidable, Hint: LaneTermFeedbackUndecidableHint,
			})
		}
		return out
	}
	// decidable > 0 from here on: every rate is a real number, 0 included.
	judge := func(hits int) (*float64, string, string) {
		r := float64(hits) / float64(out.DecidableSections)
		if r < minRate {
			return &r, LaneTermFeedbackLow, LaneTermFeedbackLowHint
		}
		return &r, LaneTermFeedbackOK, ""
	}
	if len(patterns) > 0 {
		hits := 0
		for _, tags := range labels {
			if len(tags) > 0 && matchesAnyPattern(tags, patterns) {
				hits++
			}
		}
		ptr, state, hint := judge(hits)
		out.HitSections, out.HitRate, out.State, out.Hint = hits, ptr, state, hint
	} else {
		// No subject patterns configured: the aggregate has nothing to measure;
		// per-term entries below still carry the constraint short terms.
		out.State = LaneTermFeedbackUndecidable
	}
	for _, probe := range probes {
		pattern := []string{strings.ToLower(strings.TrimSpace(probe.Term))}
		hits := 0
		for _, tags := range labels {
			if len(tags) > 0 && matchesAnyPattern(tags, pattern) {
				hits++
			}
		}
		ptr, state, hint := judge(hits)
		out.Terms = append(out.Terms, LaneTermHitFeedback{
			Term: probe.Term, Source: probe.Source, HitSections: hits, DecidableSections: out.DecidableSections,
			HitRate: ptr, State: state, Hint: hint,
		})
	}
	return out
}

// matchesAnyPattern reports whether any label literally contains any pattern
// (both sides already lower-cased / trimmed by the callers). Same rule as
// matchesLaneSubject, applied per label instead of per section title.
func matchesAnyPattern(labels, patterns []string) bool {
	for _, label := range labels {
		if matchesLaneSubject(label, patterns) {
			return true
		}
	}
	return false
}

// ComputeLaneTermHitFeedback measures the probes over the lane's rolling
// window (persistent_topic_centroid_window sections, newest first — the very
// set the centroid and the 首义 read endpoint show). Read-only: it never
// writes and never flags a recompute. The floor is
// persistent_topic_subject_term_hit_rate_min.
func (r *TopicGraphRepository) ComputeLaneTermHitFeedback(topicID uint, probes []LaneTermProbe) (*LaneSubjectTermsFeedback, error) {
	cfg := LoadPersistentTopicConfig(r.db)
	window := cfg.CentroidWindow
	if window <= 0 {
		window = DefaultPersistentTopicConfig().CentroidWindow
	}
	minRate := cfg.SubjectTermHitRateMin
	if minRate <= 0 {
		minRate = DefaultPersistentTopicConfig().SubjectTermHitRateMin
	}
	var topic BoardPersistentTopic
	if err := r.db.Select("id", "subject_terms", "subject_aliases").First(&topic, topicID).Error; err != nil {
		return nil, fmt.Errorf("load topic %d for term feedback: %w", topicID, err)
	}
	rows, err := r.ListCentroidWindowSections(topicID, window)
	if err != nil {
		return nil, err
	}
	ids := make([]uint, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.SectionID)
	}
	labels := make(map[uint][]string, len(ids))
	if len(ids) > 0 {
		tagsBySection, err := r.loadLaneSubjectTags(ids)
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			var labelsForSection []string
			for _, tag := range tagsBySection[id] {
				if label := strings.TrimSpace(tag.Label); label != "" {
					labelsForSection = append(labelsForSection, label)
				}
			}
			labels[id] = labelsForSection
		}
	}
	feedback := computeLaneTermHitFeedback(labels, len(rows), laneSubjectPatterns(topic), probes, minRate)
	if feedback.HitRate != nil && math.IsNaN(*feedback.HitRate) {
		feedback.HitRate = nil // defensive: never surface NaN to the client
	}
	return &feedback, nil
}
