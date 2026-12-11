package repository

import (
	"database/sql/driver"
	"fmt"
	"strings"
	"time"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/logging"
	tagging "syntopica-backend/internal/tagmanagement"

	"gorm.io/gorm"
)

// BoardDailyReport — one report per board per day
//
// The (semantic_board_id, period_date) unique index is the DB-level guarantee
// behind SaveReport's find-then-create upsert: once the backfill scan adds a
// second writer, two concurrent generations for the same (board, day) would
// otherwise insert duplicate reports (flow/daily-report 红线 1). A conflicting
// insert now fails loudly and the caller logs/continues (offline-catchup H2).
type BoardDailyReport struct {
	ID                      uint      `gorm:"primarykey" json:"id"`
	SemanticBoardID         uint      `gorm:"index;uniqueIndex:idx_board_daily_reports_board_period,priority:1;not null" json:"semantic_board_id"`
	PeriodDate              time.Time `gorm:"type:date;not null;uniqueIndex:idx_board_daily_reports_board_period,priority:2" json:"period_date"`
	Title                   string    `json:"title"`
	Summary                 string    `json:"summary"`
	Highlights              JSON      `gorm:"type:jsonb" json:"highlights"`
	Dynamics                string    `gorm:"type:text" json:"dynamics"`
	ArticleCount            int       `json:"article_count"`
	EventTagCount           int       `json:"event_tag_count"`
	ClusterCount            int       `json:"cluster_count"`
	Status                  string    `gorm:"size:20;default:generating" json:"status"`
	RawClusters             JSON      `gorm:"type:jsonb" json:"raw_clusters,omitempty"`
	PrevReportID            *uint     `json:"prev_report_id,omitempty"`
	GenerationPromptVersion string    `gorm:"size:20" json:"generation_prompt_version,omitempty"`
	CreatedAt               time.Time `json:"created_at"`
	UpdatedAt               time.Time `json:"updated_at"`

	// Sections must always serialize as an array (see Threads note above).
	Sections []DailyReportSection `gorm:"foreignKey:ReportID" json:"sections"`

	WrittenSectionTags *WrittenSectionTags `gorm:"-" json:"-"`
}

func (BoardDailyReport) TableName() string {
	return "board_daily_reports"
}

// SectionRelation represents a many-to-many relation between sections across days.
// RelationType distinguishes edges produced by the Hungarian bipartite matcher
// (similarity) from edges written because both endpoints share the same
// PersistentTopic (identity). Identity edges bypass the 0.28 match penalty so a
// narrative chain survives cluster-label drift across days.
type SectionRelation struct {
	ID            uint      `gorm:"primarykey" json:"id"`
	FromSectionID uint      `gorm:"not null;index:idx_section_relations_from" json:"from_section_id"`
	ToSectionID   uint      `gorm:"not null;index:idx_section_relations_to" json:"to_section_id"`
	Distance      float64   `gorm:"not null" json:"distance"`
	RelationType  string    `gorm:"size:20;not null;default:similarity;index:idx_section_relations_type" json:"relation_type"`
	CreatedAt     time.Time `json:"created_at"`
}

func (SectionRelation) TableName() string {
	return "daily_report_section_relations"
}

// Persistent topic status values.
const (
	TopicStatusCandidate = "candidate" // freshly emerged narrative, under observation
	TopicStatusActive    = "active"    // promoted after consecutive hits
	TopicStatusArchived  = "archived"  // decayed past the decay window
)

// PersistentTopicConfidence values recorded on each DailyReportSection.
const (
	TopicConfAnchorHit = "anchor_hit" // L1/L2 lane anchored to an existing topic
	TopicConfAutoNew   = "auto_new"   // L3 new-narrative → opened a new candidate
	TopicConfUnmatched = "unmatched"  // section has no embedding, cannot assign
	TopicConfManual    = "manual"     // user manually assigned (manual topic lane)
)

// PersistentTopic source values.
const (
	TopicSourceAuto   = "auto"
	TopicSourceManual = "manual"
)

// BoardPersistentTopic is a durable narrative frame within a SemanticBoard.
// One board has N topics; each DailyReportSection is assigned to exactly one
// topic (1:N). Topics auto-promote from candidate→active after consecutive hits
// and decay to archived when no section references them for decay_window days.
type BoardPersistentTopic struct {
	ID              uint      `gorm:"primarykey" json:"id"`
	SemanticBoardID uint      `gorm:"not null;index:idx_persistent_topics_board_status,priority:1" json:"semantic_board_id"`
	Label           string    `gorm:"size:200;not null" json:"label"`
	Description     string    `gorm:"type:text" json:"description"`
	SubjectTerms    []string  `gorm:"serializer:json;type:jsonb" json:"-"`
	SubjectAliases  []string  `gorm:"serializer:json;type:jsonb" json:"-"`
	Embedding       string    `gorm:"type:vector" json:"-"`
	Status          string    `gorm:"size:20;not null;default:candidate;index:idx_persistent_topics_board_status,priority:2" json:"status"`
	Source          string    `gorm:"size:10;not null;default:auto" json:"source"`
	FirstSeenDate   time.Time `gorm:"type:date;not null" json:"first_seen_date"`
	LastSeenDate    time.Time `gorm:"type:date;not null" json:"last_seen_date"`
	HitCount        int       `gorm:"not null;default:1" json:"hit_count"`
	ConsecutiveHits int       `gorm:"not null;default:0" json:"consecutive_hits"`
	// Lane-driven clustering fields (daily-report-lane-driven-clustering).
	// Centroid is the mean of recent section embeddings (centroid_window);
	// it supersedes Embedding (the first-section 首义向量) as the matching
	// anchor. IsVacuum flags over-broad topics that attract tags without
	// strong matches; VacuumStrong/VacuumMid snapshot the attraction stats
	// over vacuum_window for the vacuum_ratio test.
	Centroid     string `gorm:"type:vector;default:NULL" json:"-"`
	IsVacuum     bool   `gorm:"not null;default:false" json:"is_vacuum"`
	VacuumStrong int    `gorm:"not null;default:0" json:"vacuum_strong"`
	VacuumMid    int    `gorm:"not null;default:0" json:"vacuum_mid"`
	// CentroidPendingRecompute marks the topic as "the centroid must be
	// recomputed in the next daily-report refresh round"
	// (lane-manual-correction D2). Manual corrections (re-anchoring the 首义 /
	// detaching / re-attaching a node) set it; a successful centroid refresh
	// clears it. The refresh scope is 「当日 touched 话题 ∪ 本列为 true 的话题」
	// — without the flag a lane without new hits that day would never pick up
	// the correction. The column is owned by explicit migration
	// 20261113_0001 (history rows stay false, no backfill, no extra recompute).
	CentroidPendingRecompute bool      `gorm:"not null;default:false" json:"centroid_pending_recompute"`
	CreatedAt                time.Time `json:"created_at"`
	UpdatedAt                time.Time `json:"updated_at"`
}

func (BoardPersistentTopic) TableName() string {
	return "board_persistent_topics"
}

// TopicAnchorOverride is an append-only audit row for a manual 首义 rewrite
// (lane-manual-correction D7 / task 1.4). Every manual re-anchoring appends
// one row; earlier rows are never updated nor deleted, so "who changed this
// lane's definition surface, when, and from what" stays answerable.
//
// The table is created by explicit migration 20261113_0002 (建表不依赖 gorm
// AutoMigrate), so this model is deliberately NOT registered for AutoMigrate.
type TopicAnchorOverride struct {
	ID uint `gorm:"primarykey" json:"id"`
	// TopicID points at the rewritten topic. No FK on purpose: the audit
	// trail must outlive a hard-deleted topic (append-only red line — a
	// cascade delete would silently drop history).
	TopicID uint `gorm:"not null;index:idx_topic_anchor_overrides_topic" json:"topic_id"`
	// OldEmbedding is the pre-rewrite 首义 vector; NULL when the topic had
	// no usable vector yet. NewEmbedding is the vector the rewrite wrote.
	OldEmbedding *string `gorm:"type:vector" json:"-"`
	NewEmbedding string  `gorm:"type:vector" json:"-"`
	// Source records the input mode. Only "selected_sections" exists today:
	// the 首义 is defined by a chosen node range, never by free text (D3).
	Source string `gorm:"size:32;not null" json:"source"`
	// InputSummary is the JSON array of the chosen section ids.
	InputSummary string `gorm:"type:text" json:"input_summary"`
	// Operator records who made the change. The deployment is single-user
	// without auth (AGENTS.md), so every manual correction is attributed to
	// the local user.
	Operator  string    `gorm:"size:64;not null;default:''" json:"operator"`
	CreatedAt time.Time `json:"created_at"`
}

func (TopicAnchorOverride) TableName() string {
	return "topic_anchor_overrides"
}

// SectionAssignmentOverride is an append-only audit row for one manual lane
// membership change (review R-2). The three trace columns on
// daily_report_sections only keep the **latest** change (they are overwritten
// by the next one), so a 「移除 → 加回」 pair used to erase the detach trail.
// This table keeps every change: what moved, from which lane to which lane,
// when and by whom.
//
// The table is created by explicit migration 20261113_0004 (建表不依赖 gorm
// AutoMigrate), so this model is deliberately NOT registered for AutoMigrate.
type SectionAssignmentOverride struct {
	ID uint `gorm:"primarykey" json:"id"`
	// SectionID points at the moved node. No FK on purpose: the audit trail
	// must outlive a hard-deleted section (append-only red line — a cascade
	// delete would silently drop history).
	SectionID uint `gorm:"not null;index:idx_section_assignment_overrides_section" json:"section_id"`
	// TopicIDFrom is the lane the node came from (NULL = 此前无归属).
	TopicIDFrom *uint `json:"topic_id_from"`
	// TopicIDTo is the lane the node went to (NULL = 移除，不再归属任何泳道).
	TopicIDTo *uint `json:"topic_id_to"`
	// Action is "detach" or "attach"（同 daily_report_sections 的留痕三列口径）.
	Action string `gorm:"size:16;not null" json:"action"`
	// Operator records who made the change. The deployment is single-user
	// without auth (AGENTS.md), so every manual correction is attributed to
	// the local user.
	Operator  string    `gorm:"size:64;not null;default:''" json:"operator"`
	CreatedAt time.Time `json:"created_at"`
}

func (SectionAssignmentOverride) TableName() string {
	return "section_assignment_overrides"
}

// DailyReportSection — one section per cluster
type DailyReportSection struct {
	ID            uint   `gorm:"primarykey" json:"id"`
	ReportID      uint   `gorm:"index;not null" json:"report_id"`
	ClusterIndex  int    `json:"cluster_index"`
	ClusterLabel  string `gorm:"size:200" json:"cluster_label"`
	ClusterTagIDs JSON   `gorm:"type:jsonb" json:"cluster_tag_ids"`
	// Threads must always serialize as an array (never omitted/null): GORM
	// Preload yields a nil slice when the section has no thread rows (a legal
	// degradation path when the per-cluster threads LLM call fails), and the
	// frontend reader calls section.threads.filter directly. GetReportByID
	// normalizes nil to an empty slice before serializing.
	Threads          []DailyReportThread `gorm:"foreignKey:SectionID" json:"threads"`
	ArticleCount     int                 `json:"article_count"`
	BestTier         int                 `gorm:"default:0" json:"best_tier"`
	AvgScore         float64             `gorm:"default:0" json:"avg_score"`
	QualityBreakdown JSON                `gorm:"type:jsonb" json:"quality_breakdown"`
	Embedding        string              `gorm:"type:vector" json:"-"`
	// Persistent topic assignment. NOT NULL is intentionally omitted at the DB
	// layer to tolerate the backfill window and historical rows; the assignment
	// algorithm guarantees new sections are always assigned (except the
	// unmatched branch when Embedding is empty).
	PersistentTopicID *uint `gorm:"index" json:"persistent_topic_id,omitempty"`
	// TopicMatchDistance is the anchor distance to the topic centroid. NOT
	// omitempty: distance 0 is a legal value (perfect anchor), and omitting it
	// would read as “unknown” on the client side (fix-lane-metric-provenance
	// D11).
	TopicMatchDistance   float64 `json:"topic_match_distance"`
	TopicMatchConfidence string  `gorm:"size:20" json:"topic_match_confidence,omitempty"`
	TopicStatusAtReport  *string `gorm:"size:20" json:"topic_status_at_report"`
	// The attempted topic and evidence at report write time, not current membership.
	LaneMembershipEvidence JSON                 `gorm:"type:jsonb" json:"lane_membership_evidence,omitempty"`
	EmbeddingModel         string               `gorm:"-" json:"-"`
	LaneFallback           *LaneFallbackOptions `gorm:"-" json:"-"`
	// LanePreferredHits lists the lanes whose preferred constraints the
	// section's tags hit (nil = none judged → no arbitration, legacy behaviour).
	LanePreferredHits []LanePreferredHit `gorm:"-" json:"-"`
	// LaneSourceTagIDs is the pre-bucketing lane group's tag ids: the evidence
	// the group gate judged. Bucketing narrows ClusterTagIDs to one bucket;
	// the literal constraint track still reads the whole group, and same-day
	// merging unions the sources (nil = ClusterTagIDs is the whole group).
	LaneSourceTagIDs []uint `gorm:"-" json:"-"`
	// LaneTier records which lane produced this section's topic assignment:
	// l1_direct (centroid strong match), l2_llm (LLM keep/switch), l3_new
	// (new candidate). NULL on historical sections (pre-migration).
	LaneTier string `gorm:"size:16" json:"lane_tier,omitempty"`
	// Manual assignment trace (lane-manual-correction D7): the last manual
	// change of this section's lane membership — when it happened, which topic
	// it came from, and whether the action was detach or attach. All three
	// columns are nullable: NULL on historical rows and on algorithm-assigned
	// sections (=「no manual membership change」). Owned by explicit migration
	// 20261113_0003; never backfilled (历史快照不得回填).
	ManualAssignmentAt          *time.Time `json:"manual_assignment_at,omitempty"`
	ManualAssignmentFromTopicID *uint      `json:"manual_assignment_from_topic_id,omitempty"`
	ManualAssignmentAction      string     `gorm:"size:16" json:"manual_assignment_action,omitempty"`
	// BucketTitle / BucketIndex describe the intra-lane theme bucket
	// (add-intra-lane-theme-bucketing): when one cluster's daily content is
	// split into 2-6 theme directions, the sibling sections share
	// ClusterIndex and are distinguished by BucketIndex (0-based, group
	// unique) + a human direction name. Un-bucketed sections keep
	// BucketIndex=0 / BucketTitle=NULL (historical rows need no backfill).
	BucketTitle string `gorm:"size:200" json:"bucket_title,omitempty"`
	BucketIndex int    `gorm:"not null;default:0" json:"bucket_index"`
	// WatchID persists the owning materialized watch for watch_* sections
	// (filled at materialization since watch-materialize-llm-adjudication —
	// needed because the LLM daily title overwrites the parseable fixed
	// name). NULL on regular sections and historical watch sections (the
	// read path falls back to fixed-name / title parsing for those). No DB
	// FK: deleting a watch keeps its historical sections (spec: 删除保留历史).
	WatchID *uint `gorm:"index" json:"watch_id,omitempty"`
	// WatchLabel carries the owning watch's name for materialized sections
	// (lane_tier watch_keyword / watch_sentence) so the UI badge can show the
	// tracking source next to the LLM daily title. Transient — filled on the
	// read path, never persisted.
	WatchLabel string `gorm:"-" json:"watch_label,omitempty"`
	// PersistentTopic carries the nested topic brief for the daily-report
	// detail API, so the UI can classify sections by topic status (active vs
	// candidate). Transient — loaded via AttachTopicBriefsToReport, never
	// persisted. Mirrors SectionTimelineNode.PersistentTopic.
	PersistentTopic *PersistentTopicBrief `gorm:"-" json:"persistent_topic,omitempty"`
	// MatchedTopicID is the topic the lane bucketing/LLM picked for this
	// section; carried transiently (not persisted) for the lane-driven
	// assignment step (L1 direct / L2 keep-switch carry the owning topic id;
	// L3 sections leave it nil).
	MatchedTopicID *uint     `gorm:"-" json:"-"`
	CreatedAt      time.Time `json:"created_at"`
}

func (DailyReportSection) TableName() string {
	return "daily_report_sections"
}

// DailyReportThread — one narrative thread, stored independently
type DailyReportThread struct {
	ID                uint    `gorm:"primarykey" json:"id"`
	ReportID          uint    `gorm:"index;not null" json:"report_id"`
	SectionID         uint    `gorm:"index;not null" json:"section_id"`
	Title             string  `json:"title"`
	Summary           string  `json:"summary"`
	TagIDs            JSON    `gorm:"type:jsonb" json:"tag_ids"`
	Confidence        float64 `gorm:"default:0" json:"confidence"`
	RelatedArticleIDs JSON    `gorm:"type:jsonb" json:"related_article_ids,omitempty"`
	// Articles 是 related_article_ids 的读路径投影（add-ai-generated-article-
	// detection 4.6）：带上每篇线索文章的标题与判定字段，供展开线索文章时直接
	// 呈现「疑似 AI 生成」标记。只在详情接口装配、不落库；投影成员与顺序跟
	// related_article_ids 完全一致，不增删成员（红线 45），条数即「N 篇」口径。
	Articles  []ThreadArticleRef `gorm:"-" json:"articles,omitempty"`
	Embedding string             `gorm:"type:vector" json:"-"`
	// FitDistance is a pointer so that nil ("no signal" — embed failure or
	// owning section without an embedding) is distinguishable from a real 0.0
	// ("perfect fit" — thread title embedding identical to its section's).
	// Under float64+omitempty both serialized to an absent `fit_distance`
	// field, conflating the best possible fit with no signal. nil is omitted by
	// omitempty; a non-nil 0.0 is serialized as `"fit_distance":0`. No DB
	// default so historical rows stay NULL per spec.
	FitDistance *float64 `json:"fit_distance,omitempty"`
	// Story identity (add-event-story-heat) is RETIRED as a read/write field
	// (retire-story-adopt-event-metrics): StoryID stays as a historical,
	// read-only column — new/rebuilt reports always write NULL and the API
	// SHALL NOT expose event-line identity any more (json:"-").
	// The FK (ON DELETE SET NULL) + index live in migration 20261105_0001.
	StoryID *uint `gorm:"index:daily_report_threads_story_idx" json:"-"`
	// Scope derives from the thread's event-tag count: >=2 event tags in
	// tag_ids => composite (综合稿，不建事件身份), else single. Tag stays
	// size-less (text) to match migration DDL exactly — a size here makes
	// AutoMigrate re-ALTER every startup and silently drop the migration-owned
	// NOT NULL (20261103_0002 incident chain).
	Scope string `gorm:"default:single" json:"scope"`
	// IsDevelopment marks "同一事件线的不同阶段（进展）" verdicts (design §5.2
	// layer 3); drives the dedup 进展 branch, never a heat input.
	IsDevelopment bool `gorm:"default:false" json:"is_development"`
	// StoryManual records a human "独立事件" verdict: the thread was manually
	// detached from its story (story_id forced NULL) and MUST NOT be re-hooked
	// by any later automatic attribution or backfill (event-story spec 人工拆分
	// 后不回滚). NOT NULL stays owned by migration 20261105_0001.
	StoryManual bool `gorm:"not null;default:false" json:"story_manual"`
	// DisplayTier is the cross-period dedup's display-layer carrier
	// (add-event-story-heat tasks 6.1-6.3): body=正文（默认）、flash=快讯
	// （重述降级）、hidden=未展示（预留）。Identity (story_id), signals and
	// heat NEVER read this column — 降级只改展示层. The read path (report
	// detail) keeps body-only this cycle (spec 允许快讯或丢弃，本期丢弃);
	// flash/hidden rows stay queryable for a future flash lane. Size-less
	// text, same AutoMigrate discipline as Scope (20261103_0002 incident
	// chain); NOT NULL owned by migration 20261105_0001.
	DisplayTier string    `gorm:"not null;default:body" json:"display_tier"`
	CreatedAt   time.Time `json:"created_at"`
}

func (DailyReportThread) TableName() string {
	return "daily_report_threads"
}

// ThreadArticleRef 是日报线索文章的读路径投影项（4.6）：只带列表行需要的
// id / 标题 / 判定字段，不携带任何正文类内容。
type ThreadArticleRef struct {
	ID                uint    `json:"id"`
	Title             string  `json:"title"`
	AIDetectionStatus string  `json:"ai_detection_status"`
	AIDetectionScore  float64 `json:"ai_detection_score"`
}

// Thread display-tier values (specs/daily-report-system 跨期重复降级；CHECK
// chk_daily_report_threads_display_tier owned by migration 20261105_0001).
const (
	ThreadDisplayTierBody   = "body"   // 正文（默认；进展/新来源/未归组均落这里）
	ThreadDisplayTierFlash  = "flash"  // 快讯（重述降级；本期读路径丢弃，字段留作未来快讯 UI）
	ThreadDisplayTierHidden = "hidden" // 未展示（预留位，自动判定不写）
)

// TopicRecentBrief captures a section's recent content for context injection
// (Slice D: lane context injection). The content is the section's actual tag
// labels on that day (fact fingerprint) — NOT cluster_label (frozen by the
// orchestrator's topic-label overwrite, zero information) and NOT thread
// narratives (prompt-hygiene red line: no historical narrative injection).
// Scope: active AND candidate topics (candidates flow through L2 adjudication
// and need content to judge). Carried transiently between repository and
// service — never persisted directly.
type TopicRecentBrief struct {
	TopicID    uint      `json:"topic_id"`
	SectionID  uint      `json:"section_id"`
	TagLabels  []string  `json:"tag_labels"` // up to 5 active tag labels resolved from cluster_tag_ids
	PeriodDate time.Time `json:"period_date"`
}

// JSON is a custom type for GORM jsonb columns.
type JSON []byte

func (j JSON) Value() (driver.Value, error) {
	if j == nil {
		return nil, nil
	}
	return string(j), nil
}

func (j *JSON) Scan(value interface{}) error {
	if value == nil {
		*j = nil
		return nil
	}
	var bytes []byte
	switch v := value.(type) {
	case []byte:
		bytes = v
	case string:
		bytes = []byte(v)
	default:
		return fmt.Errorf("failed to unmarshal JSON value: %v", value)
	}
	*j = append((*j)[0:0], bytes...)
	return nil
}

func (j JSON) MarshalJSON() ([]byte, error) {
	if j == nil {
		return []byte("null"), nil
	}
	return j, nil
}

func (j *JSON) UnmarshalJSON(data []byte) error {
	*j = append((*j)[0:0], data...)
	return nil
}

// floatsToPgVector converts a float64 slice to pgvector string format: [0.1,0.2,0.3]
func FloatsToPgVector(v []float64) string {
	parts := make([]string, len(v))
	for i, f := range v {
		parts[i] = fmt.Sprintf("%f", f)
	}
	return "[" + strings.Join(parts, ",") + "]"
}

// TagInput mirrors narrative.TagInput for use in the daily report pipeline.
type TagInput struct {
	ID           uint    `json:"id"`
	Label        string  `json:"label"`
	Category     string  `json:"category"`
	Description  string  `json:"description"`
	ArticleCount int     `json:"article_count"`
	Source       string  `json:"source"`
	MatchReason  string  `json:"match_reason"`
	Score        float64 `json:"score"`
	// AISuspectRatio 是该标签名下当天文章里判定为「疑似 AI 生成」的比例（0-1）。
	// 只参与名额竞争截断排序的末位因子（design D9）：占比高者靠后，不改变候选
	// 成员集合、标签去重与泳道分桶。
	AISuspectRatio float64 `json:"ai_suspect_ratio,omitempty"`
	// ArticleContext carries representative article titles + summaries for the LLM prompt so
	// highlights/threads are grounded in actual event content, not just tag names. Populated in
	// collectBoardTags from up to 3 representative articles per tag.
	ArticleContext    string `json:"article_context,omitempty"`
	LaneRecallTopicID uint   `json:"-"`
}

// ClusterGroup represents a group of tags clustered by the LLM.
// MatchedTopicID carries the LLM's pick of an existing PersistentTopic for
// this group (nil when the LLM judges it a new narrative). Validated by the
// assignment step against the supplied topic set to drop hallucinated IDs.
type ClusterGroup struct {
	GroupName      string `json:"group_name"`
	TagIDs         []uint `json:"tag_ids"`
	MatchedTopicID *uint  `json:"matched_topic_id,omitempty"`
	// Lane-driven clustering outcome (Wave2 fills these; Wave1 carries the
	// fields so the struct/JSON shape is stable before the algorithm lands).
	Decision       string          `json:"decision,omitempty"`        // keep / switch / new (L2)
	TargetTopicID  *uint           `json:"target_topic_id,omitempty"` // L2 keep/switch target
	Lane           string          `json:"lane,omitempty"`            // l1 / l2 / l3
	LaneRejections []LaneRejection `json:"-"`
}

// LaneRejection carries a tag-level rejection into section assignment without
// making a second copy of the group or writing another assignment.
type LaneRejection struct {
	TopicID uint   `json:"topic_id"`
	Reason  string `json:"reason"`
}

type LaneFallbackOptions struct {
	Rejections          []LaneRejection
	BoardChannel        bool
	ConstraintPassedIDs []uint
}

// LanePreferredHit is one lane whose preferred constraints a section's tag
// set hits — the 同距仲裁 input (topic-lane-subject-evidence D7). The service
// layer judges it with the day's tag vectors (the constraint engine lives
// there) and carries it on the section; the assignment planner only compares
// it against range evidence.
type LanePreferredHit struct {
	TopicID uint
	// Terms are the preferred constraint terms that were hit (evidence text).
	Terms []string
}

// Highlight represents a key highlight in the daily report.
//
// retire-story-adopt-event-metrics：来源从「事件线」改为「当天同事件聚簇」。
// cluster_id 是聚簇代表标签 id（同版块一跳可解析，无需新表）；article_count /
// cluster_mode / data_as_of / research_at 都是服务端快照（模型不输出数字）。
// 旧的 story_id / story_heat / heat_* / is_progress 字段随事件线退役：历史
// JSON 里的旧键读取时被忽略、写回时不再落库，SHALL NOT 对外透出事件线身份。
type Highlight struct {
	// ClusterID is the cluster's representative event-tag id (null on the tag
	// fallback path / historical rows).
	ClusterID *uint `json:"cluster_id,omitempty"`
	// ArticleCount is the content-identity-deduped article count of the
	// cluster (0 is a legal value; nil means "no snapshot", never fabricated 0).
	ArticleCount *int `json:"article_count,omitempty"`
	// ClusterMode is the real 口径 label of the generation run
	// （向量聚簇 / 语义向量兜底 / 主体近似）.
	ClusterMode string `json:"cluster_mode,omitempty"`
	// DataAsOf is the report day the snapshot covers (YYYY-MM-DD).
	DataAsOf string `json:"data_as_of,omitempty"`
	// ResearchAt is the generation instant of the snapshot.
	ResearchAt *time.Time `json:"research_at,omitempty"`
	Title      string     `json:"title"`
	Reason     string     `json:"reason"`
	TagIDs     []uint     `json:"tag_ids"`
}

// Thread represents a narrative thread within a cluster section.
type Thread struct {
	Title             string  `json:"title"`
	Summary           string  `json:"summary"`
	TagIDs            []uint  `json:"tag_ids"`
	Confidence        float64 `json:"confidence"`
	RelatedArticleIDs []uint  `json:"related_article_ids,omitempty"`
}

// HotspotDigestCard is a lightweight card used in digest listing by topic tag.
type HotspotDigestCard struct {
	ID          uint                         `json:"id"`
	Title       string                       `json:"title"`
	Link        string                       `json:"link"`
	FeedName    string                       `json:"feed_name"`
	FeedIcon    string                       `json:"feed_icon,omitempty"`
	FeedColor   string                       `json:"feed_color,omitempty"`
	PublishedAt string                       `json:"published_at,omitempty"`
	Tags        []tagging.AggregatedTopicTag `json:"tags,omitempty"`
}

// ArticleTagData represents aggregated data from article_topic_tags for graph building.
type ArticleTagData struct {
	ArticleID uint
	FeedID    uint
	FeedTitle string
	FeedColor string
	TopicTag  *models.TopicTag
	Score     float64
}

// ensureSectionEmbeddingDimension keeps daily_report_sections.embedding aligned
// with the runtime embedding dimension and keeps its float32 HNSW index in place.
// Called once at startup via tagging.RegisterVectorDimEnsurer.
func ensureSectionEmbeddingDimension(dim int) {
	db := Repo.DB()
	if db == nil {
		return
	}

	ensureVectorColumnDimensionAndIndex(db, "daily_report_sections", "embedding", "idx_daily_report_sections_embedding", dim)
}

// ensurePersistentTopicEmbeddingDimension keeps board_persistent_topics.embedding
// aligned with the runtime embedding dimension and keeps its float32 HNSW index in
// place. Mirrors ensureSectionEmbeddingDimension; called at startup via
// tagging.RegisterVectorDimEnsurer.
func ensurePersistentTopicEmbeddingDimension(dim int) {
	db := Repo.DB()
	if db == nil {
		return
	}

	ensureVectorColumnDimensionAndIndex(db, "board_persistent_topics", "embedding", "idx_board_persistent_topics_embedding", dim)
}

// ensureVectorColumnDimensionAndIndex keeps a vector column's dimension contract
// and its float32 HNSW index aligned with the runtime embedding dimension.
//
// Three branches (unify-vector-column-dimension design D3/D4 + gap B):
//
//  1. The column is already a dimensionless vector (target shape): **no ALTER**.
//     A float32 HNSW index cannot be built on a dimensionless column (pgvector
//     reports "column does not have dimensions"), and a leftover one pins the
//     column to its old dimension (new-dimension writes get rejected) — drop it.
//  2. The column is vector(dim) and matches the runtime dimension: ensure the
//     index exists (create it when missing).
//  3. The column is vector(some other N): **migration transition branch** — only
//     reachable on databases that have not yet run the unification migration; the
//     original DROP INDEX + ALTER + rebuild self-healing path is kept here.
//
// dim > 2000 (pgvector float32 HNSW hard limit): the index is skipped and logged —
// the semantic path falls back to an exact scan.
func ensureVectorColumnDimensionAndIndex(db *gorm.DB, table, column, indexName string, dim int) {
	typeStr, err := database.VectorColumnType(db, table, column)
	if err != nil {
		return // column may not exist yet
	}

	expected := fmt.Sprintf("vector(%d)", dim)
	switch typeStr {
	case "vector":
		// Branch 1: already dimensionless — never ALTER it back to a fixed
		// dimension (that would re-introduce the schema/runtime split).
		if exists, err := database.VectorIndexExists(db, indexName); err == nil && exists {
			logging.Infof("Dropping legacy float32 HNSW index %s: a dimensionless column cannot host a float32 HNSW index and the stale index pins the column to its old dimension", indexName)
			_ = db.Exec("DROP INDEX IF EXISTS " + indexName).Error //nolint:gosec // G202: 索引名是包内常量
		}
		return
	case expected:
		// Branch 2: column dimension matches the runtime dimension.
		ensureFloat32HNSWIndex(db, table, column, indexName, dim)
		return
	}

	// Branch 3: migration transition — the column still carries an outdated
	// dimension constraint; keep the original self-healing ALTER.
	logging.Infof("Altering %s.%s from %s to %s", table, column, typeStr, expected)
	// The lock guard is a session-level SET + RESET pinned to one connection:
	// this runs outside a transaction (SET LOCAL outside a transaction block is
	// a no-op, so the guard would silently fail and the ALTER could block
	// writes indefinitely).
	alterErr := db.Connection(func(tx *gorm.DB) error {
		defer func() {
			_ = tx.Exec("RESET lock_timeout").Error
		}()
		if err := tx.Exec("SET lock_timeout = '5s'").Error; err != nil {
			return err
		}
		_ = tx.Exec("DROP INDEX IF EXISTS " + indexName).Error //nolint:gosec // G202: 索引名是包内常量
		return tx.Exec(fmt.Sprintf(
			"ALTER TABLE %s ALTER COLUMN %s TYPE %s", table, column, expected,
		)).Error
	})
	if alterErr != nil {
		logging.Warnf("Failed to alter %s.%s to %s: %v", table, column, expected, alterErr)
		return
	}
	ensureFloat32HNSWIndex(db, table, column, indexName, dim)
}

// ensureFloat32HNSWIndex creates the float32 HNSW index when dim ≤ 2000
// (pgvector float32 HNSW hard limit).
func ensureFloat32HNSWIndex(db *gorm.DB, table, column, indexName string, dim int) {
	if dim > 2000 {
		logging.Infof("Skipping HNSW index on %s.%s: dimension %d > 2000 limit", table, column, dim)
		return
	}
	stmt := fmt.Sprintf("CREATE INDEX IF NOT EXISTS %s ON %s USING hnsw (%s vector_cosine_ops)", indexName, table, column) //nolint:gosec // G201: 索引名/表名/列名是包内常量
	if err := db.Exec(stmt).Error; err != nil {
		logging.Warnf("Failed to create HNSW index on %s.%s: %v", table, column, err)
	}
}

// ── Topic Watch entities ────────────────────────────────────────────────────

// TopicWatchStatus values.
const (
	WatchStatusActive = "active"
	WatchStatusPaused = "paused"
)

// Topic watch types: how a watch participates in the daily report
// (watch-materialized-topic). Two families:
//   - hint tracks (label / keyword): read-only hit overlay, zero report impact;
//   - materialized tracks (keyword_topic / sentence_topic): append a real
//     section to each day's report (see specs/watch-materialized-topic).
//
// label — AI semantic matching (batch single-shot at daily-report end);
// keyword — pure text matching against threads title+summary, zero AI;
// keyword_topic — materialized: aggregate the day's keyword-matching articles
// into an ephemeral section (no persistent topic, zero AI);
// sentence_topic — materialized: embed the sentence once, retrieve the day's
// related auxiliary labels, aggregate into a section owned by a dedicated
// source=manual persistent topic.
const (
	WatchTypeLabel         = "label"
	WatchTypeKeyword       = "keyword"
	WatchTypeKeywordTopic  = "keyword_topic"
	WatchTypeSentenceTopic = "sentence_topic"
)

// BoardTopicWatch is a user-declared watch on a SemanticBoard. Hint tracks
// (label / keyword) stay a read-only overlay: no shared foreign keys with
// BoardPersistentTopic, no lifecycle impact. Materialized tracks extend the
// report itself: keyword_topic appends an ephemeral section (still no topic
// link), while sentence_topic owns a dedicated persistent topic via
// PersistentTopicID (created at first materialization, archived when the
// watch is deleted with confirmation).
type BoardTopicWatch struct {
	ID              uint   `gorm:"primarykey" json:"id"`
	SemanticBoardID uint   `gorm:"not null;index" json:"semantic_board_id"`
	Label           string `gorm:"size:200;not null" json:"label"`
	// Query is the sentence_topic retrieval sentence (the embedding input);
	// empty falls back to Label. Hint tracks ignore it.
	Query string `gorm:"type:text" json:"query,omitempty"`
	// Type selects the track: 'label' (AI semantic, default for historical
	// rows), 'keyword' (pure text), 'keyword_topic' / 'sentence_topic'
	// (materialized). CHECK constraint is owned by migration 20260825_0001
	// (AutoMigrate cannot express it).
	Type string `gorm:"size:16;not null;default:label" json:"type"`
	// EmbeddingCache caches the sentence_topic query vector: embedded once at
	// creation, invalidated by label/query PATCH, lazily recomputed at the next
	// daily-report generation when NULL. Dimension is runtime-determined
	// (same convention as SemanticLabel.Embedding).
	EmbeddingCache *string `gorm:"type:vector" json:"-"`
	// PersistentTopicID links a sentence_topic watch to its dedicated
	// source=manual persistent topic (set at first materialization). NULL for
	// every other track. FK (ON DELETE SET NULL) owned by migration
	// 20260825_0001.
	PersistentTopicID *uint     `gorm:"index" json:"persistent_topic_id,omitempty"`
	Status            string    `gorm:"size:20;not null;default:active" json:"status"`
	CreatedAt         time.Time `json:"created_at"`
	UpdatedAt         time.Time `json:"updated_at"`

	Hits []TopicWatchHit `gorm:"foreignKey:WatchID;constraint:OnDelete:CASCADE" json:"hits,omitempty"`
}

func (BoardTopicWatch) TableName() string { return "board_topic_watches" }

// TopicWatchHit records a single AI-detected match between a watch and a
// daily-report section. Each row is a read-only overlay that SHALL NOT
// change any section's persistent_topic_id or any topic's status.
type TopicWatchHit struct {
	ID         uint      `gorm:"primarykey" json:"id"`
	WatchID    uint      `gorm:"not null;uniqueIndex:idx_watch_section_report" json:"watch_id"`
	SectionID  uint      `gorm:"not null;uniqueIndex:idx_watch_section_report" json:"section_id"`
	ReportID   uint      `gorm:"not null;uniqueIndex:idx_watch_section_report" json:"report_id"`
	PeriodDate time.Time `gorm:"type:date;not null" json:"period_date"`
	Reason     string    `gorm:"type:text" json:"reason"`
	CreatedAt  time.Time `json:"created_at"`
	// WatchLabel and WatchType are populated by GetWatchHitsByReport's active
	// watch join. They are transient and are not persisted on hit writes.
	WatchLabel string `gorm:"-" json:"watch_label"`
	WatchType  string `gorm:"-" json:"watch_type"`
}

func (TopicWatchHit) TableName() string { return "topic_watch_hits" }

// TopicLaneSnapshot is a lane's rolling situation snapshot
// (overview-lane-dynamics design D2): one row per persistent topic,
// overwritten by each daily-report settlement (每泳道保留一份当前快照).
// Purely derived cache — recomputable from report data on the next report
// day, so no backfill is needed. FK ON DELETE CASCADE (deleting a topic
// removes its snapshot) is owned by migration 20260910_0001 — AutoMigrate
// runs with DisableForeignKeyConstraintWhenMigrating and cannot create it.
type TopicLaneSnapshot struct {
	ID                uint      `gorm:"primarykey" json:"id"`
	PersistentTopicID uint      `gorm:"not null;uniqueIndex:idx_topic_lane_snapshots_topic" json:"persistent_topic_id"`
	RollingSummary    string    `gorm:"type:text;not null" json:"rolling_summary"` // ≤200字态势句
	RollingDetail     string    `gorm:"type:text" json:"rolling_detail"`           // 存量历史长版；新结算固定写空（slim-lane-snapshot-trend）
	AsOfDate          time.Time `gorm:"type:date;not null" json:"as_of_date"`      // 汇总截止（=最近一份已完成报告期）
	CreatedAt         time.Time `json:"created_at"`
	UpdatedAt         time.Time `json:"updated_at"`
}

func (TopicLaneSnapshot) TableName() string { return "topic_lane_snapshots" }

// ── 辅助标签约束（topic-lane-auxiliary-label-constraint）──────────────────────

// Lane constraint modes (spec topic-lane-constraint「约束表的列约束与索引」：
// mode SHALL 受 CHECK 约束为 required/preferred 二态，默认 required).
const (
	LaneConstraintModeRequired  = "required"
	LaneConstraintModePreferred = "preferred"
)

// LaneConstraintTermMaxLen is the term length ceiling (spec「约束锚向量计算与
// 向量空间标识」：短词 SHALL 受长度上限约束（100 字符）).
const LaneConstraintTermMaxLen = 100

// TopicLaneConstraint is one auxiliary-label constraint bound to a persistent
// topic — the admission gate that stops a wide topic from being colonised by
// one-sided content.
//
// 约束以**向量**承载（Term + TermEmbedding + EmbeddingModel），不存 tag id 集合：
// 标签边按 tag_edge_retention_days（默认 7 天）回收、孤立标签随之清理，基于 tag
// id 的约束会在 7 天后自行失效，向量则与 GC 无关（design D1）。
//
// Margin / MaxDistance 是**可空的覆写**：为空即取 ai_settings 的全局默认
// （persistent_topic_constraint_margin_default / ..._max_distance_default），
// 非空即该约束的显式覆写（design D4）。空值语义让改全局默认对存量约束生效。
//
// The table is created by explicit migration 20261124_0001 (建表不依赖 gorm
// AutoMigrate), so this model is deliberately NOT registered for AutoMigrate —
// the CHECK constraints, the (topic_id, term) unique index and the ON DELETE
// CASCADE foreign key all live in the migration.
type TopicLaneConstraint struct {
	ID      uint   `gorm:"primarykey" json:"id"`
	TopicID uint   `gorm:"not null;index:idx_board_persistent_topic_constraints_topic" json:"topic_id"`
	Term    string `gorm:"size:100;not null" json:"term"`
	// TermEmbedding is the anchor vector of Term. Never exposed through the API
	// (spec「读取约束列表」：SHALL NOT 返回 term_embedding 原始向量).
	TermEmbedding string `gorm:"type:vector" json:"-"`
	// EmbeddingModel is the vector space of TermEmbedding. Judgement SKIPS tags
	// whose model differs (design D7：跨空间 tag 既不判满足也不判违反).
	EmbeddingModel string `gorm:"size:100;not null" json:"embedding_model"`
	// AnchorSource records whether the anchor came from a tag's semantic
	// vector or the approximate bare-term embedding. It is provenance, not a
	// judgement input.
	AnchorSource string    `gorm:"size:16;not null;default:term" json:"anchor_source"`
	AnchorHint   *string   `gorm:"type:text" json:"anchor_hint,omitempty"`
	Mode         string    `gorm:"size:16;not null;default:required" json:"mode"`
	Margin       *float64  `gorm:"type:numeric" json:"margin"`
	MaxDistance  *float64  `gorm:"type:numeric" json:"max_distance"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

func (TopicLaneConstraint) TableName() string {
	return "board_persistent_topic_constraints"
}
