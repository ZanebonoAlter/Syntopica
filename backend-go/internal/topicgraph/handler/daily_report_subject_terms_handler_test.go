package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	tagmodels "syntopica-backend/internal/tagmanagement/models"
	"syntopica-backend/internal/topicgraph/repository"
)

// ── 主体术语命中率反馈（topic-lane-subject-evidence task 4.2 / design D11）────
//
// PUT /api/daily-reports/topics/:id/constraints 接受可选的 subject_terms /
// subject_aliases（缺省不动、给全量覆盖，与约束同事务），并返回 term_feedback：
// 命中段落数 / 可判定段落数、低于阈值的提示、可判定段落为 0 时的「无法评估」。
// 窗口 = 该泳道最近 centroid_window 条 section；可判定段落的有效标签集按
// ResolveSectionValidTagIDs 的 cluster_tag_ids ∩ live tags 回退路径解析。

func seedSubjectTermTag(t *testing.T, db *gorm.DB, label string) uint {
	t.Helper()
	tag := models.TopicTag{Label: label, Slug: "slug-" + label + "-" + strconv.FormatInt(time.Now().UnixNano(), 36), Status: "active", Category: "event"}
	require.NoError(t, db.Create(&tag).Error)
	return tag.ID
}

// seedLaneWindowSection adds a section owned by topicID whose cluster_tag_ids
// reference the given live tags (nil = a dangling id only → 不可判定).
func seedLaneWindowSection(t *testing.T, db *gorm.DB, reportID uint, topicID uint, label string, tagIDs ...uint) repository.DailyReportSection {
	t.Helper()
	ids := make([]string, 0, len(tagIDs))
	for _, id := range tagIDs {
		ids = append(ids, strconv.FormatUint(uint64(id), 10))
	}
	if len(ids) == 0 {
		ids = []string{"999999"}
	}
	sec := repository.DailyReportSection{
		ReportID:          reportID,
		ClusterLabel:      label,
		ArticleCount:      1,
		Embedding:         repository.FloatsToPgVector([]float64{1, 0, 0}),
		ClusterTagIDs:     repository.JSON("[" + strings.Join(ids, ",") + "]"),
		PersistentTopicID: &topicID,
	}
	require.NoError(t, db.Create(&sec).Error)
	return sec
}

func putLaneConfiguration(t *testing.T, r *gin.Engine, topicID uint, body string) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPut, "/api/daily-reports/topics/"+strconv.FormatUint(uint64(topicID), 10)+"/constraints", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	var resp struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	if w.Code == http.StatusOK {
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &resp), w.Body.String())
	}
	return w, resp.Data
}

func TestGetTopicLaneConstraints_AnchorProvenance(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "anchor-provenance-board")
	topic := seedAnchorTopicRow(t, db, boardID, "anchor provenance", repository.TopicStatusActive)
	hint := "bare term hint"
	require.NoError(t, db.Create(&repository.TopicLaneConstraint{
		TopicID: topic.ID, Term: "DeepSeek", TermEmbedding: "[1,0]", EmbeddingModel: "model",
		Mode: repository.LaneConstraintModeRequired, AnchorSource: "term", AnchorHint: &hint,
	}).Error)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/daily-reports/topics/"+strconv.FormatUint(uint64(topic.ID), 10)+"/constraints", nil))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	assert.Contains(t, w.Body.String(), `"anchor_source":"term"`)
	assert.Contains(t, w.Body.String(), `"anchor_hint":"bare term hint"`)
	assert.NotContains(t, w.Body.String(), "term_embedding")
}

// TestPutTopicLaneConstraints_TermFeedbackNormalHitRate: the term matches the
// tag vocabulary → hit / decidable counts, ok state, no hint; the subject
// terms are persisted and echoed.
func TestPutTopicLaneConstraints_TermFeedbackNormalHitRate(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "term-feedback-ok-board")
	reportID := seedAnchorReport(t, db, boardID, time.Now())
	topic := seedAnchorTopicRow(t, db, boardID, "DeepSeek 生态", repository.TopicStatusActive)
	t1 := seedSubjectTermTag(t, db, "DeepSeek-V4 发布")
	t2 := seedSubjectTermTag(t, db, "DeepSeek 发布新模型")
	t3 := seedSubjectTermTag(t, db, "unrelated tools")
	seedLaneWindowSection(t, db, reportID, topic.ID, "s1", t1, t3)
	seedLaneWindowSection(t, db, reportID, topic.ID, "s2", t2)
	seedLaneWindowSection(t, db, reportID, topic.ID, "s3", t3)

	w, data := putLaneConfiguration(t, r, topic.ID, `{"constraints":[],"subject_terms":["DeepSeek"],"subject_aliases":["深度求索"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	assert.Equal(t, []any{"DeepSeek"}, data["subject_terms"])
	assert.Equal(t, []any{"深度求索"}, data["subject_aliases"])

	feedback, ok := data["term_feedback"].(map[string]any)
	require.True(t, ok, "响应 SHALL 包含 term_feedback: %s", w.Body.String())
	assert.InDelta(t, 2.0, feedback["hit_sections"], 1e-9)
	assert.InDelta(t, 3.0, feedback["decidable_sections"], 1e-9)
	assert.InDelta(t, 2.0/3, feedback["hit_rate"], 1e-9)
	assert.Equal(t, repository.LaneTermFeedbackOK, feedback["state"])
	_, hasHint := feedback["hint"]
	assert.False(t, hasHint, "ok 状态不带提示")

	stored, err := repository.Repo.GetTopic(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, []string{"DeepSeek"}, stored.SubjectTerms)
	assert.Equal(t, []string{"深度求索"}, stored.SubjectAliases)

	// GET 回同样的主体词。
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/daily-reports/topics/"+strconv.FormatUint(uint64(topic.ID), 10)+"/constraints", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), `"subject_terms":["DeepSeek"]`)
	assert.Contains(t, w.Body.String(), `"subject_aliases":["深度求索"]`)
}

// TestPutTopicLaneConstraints_TermFeedbackLowHitRateHints: the term is a
// natural-language phrase the tags never use → low state + 「术语可能与标签用词
// 不一致」, and the write is still accepted (spec: SHALL NOT 静默接受 ≠ 拒绝).
func TestPutTopicLaneConstraints_TermFeedbackLowHitRateHints(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "term-feedback-low-board")
	reportID := seedAnchorReport(t, db, boardID, time.Now())
	topic := seedAnchorTopicRow(t, db, boardID, "LLM 生态相关新闻", repository.TopicStatusActive)
	tags := []uint{
		seedSubjectTermTag(t, db, "智谱发布 GLM-5.4 模型"),
		seedSubjectTermTag(t, db, "GLM-5.4 发布"),
		seedSubjectTermTag(t, db, "DeepSeek 发布"),
		seedSubjectTermTag(t, db, "本地部署评测"),
	}
	seedLaneWindowSection(t, db, reportID, topic.ID, "s1", tags[0], tags[3])
	seedLaneWindowSection(t, db, reportID, topic.ID, "s2", tags[1], tags[2])
	seedLaneWindowSection(t, db, reportID, topic.ID, "s3", tags[3])

	w, data := putLaneConfiguration(t, r, topic.ID, `{"constraints":[],"subject_terms":["模型发布"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	feedback := data["term_feedback"].(map[string]any)
	assert.InDelta(t, 0.0, feedback["hit_sections"], 1e-9)
	assert.InDelta(t, 3.0, feedback["decidable_sections"], 1e-9)
	assert.InDelta(t, 0.0, feedback["hit_rate"], 1e-9)
	assert.Equal(t, repository.LaneTermFeedbackLow, feedback["state"])
	assert.Contains(t, feedback["hint"], "术语可能与标签用词不一致")

	stored, err := repository.Repo.GetTopic(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, []string{"模型发布"}, stored.SubjectTerms, "低命中 SHALL NOT 拒绝写入")

	// 约束短词同样进入命中率反馈（含约束短词）。
	seedLaneConstraintRows(t, db, topic.ID, "发布")
	w, data = putLaneConfiguration(t, r, topic.ID, `{"constraints":[{"term":"发布","mode":"preferred"}]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	terms := data["term_feedback"].(map[string]any)["terms"].([]any)
	require.Len(t, terms, 2, "主体词 + 约束短词各一条")
	var constraintTerm map[string]any
	for _, raw := range terms {
		if entry := raw.(map[string]any); entry["source"] == repository.LaneTermSourceConstraint {
			constraintTerm = entry
		}
	}
	require.NotNil(t, constraintTerm, "约束短词 SHALL 进入命中率反馈: %v", terms)
	assert.Equal(t, "发布", constraintTerm["term"])
	assert.InDelta(t, 2.0, constraintTerm["hit_sections"], 1e-9, "两条段落有「发布」字面（2/3 ≥ 阈值 → ok）")
	assert.Equal(t, repository.LaneTermFeedbackOK, constraintTerm["state"])
}

// TestPutTopicLaneConstraints_TermFeedbackUndecidable: every window section
// has an empty effective tag set → 「无法评估」 with a null rate, never 0%.
func TestPutTopicLaneConstraints_TermFeedbackUndecidable(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "term-feedback-undecidable-board")
	reportID := seedAnchorReport(t, db, boardID, time.Now())
	topic := seedAnchorTopicRow(t, db, boardID, "新泳道", repository.TopicStatusActive)
	seedLaneWindowSection(t, db, reportID, topic.ID, "dangling only") // cluster_tag_ids 全悬空

	w, data := putLaneConfiguration(t, r, topic.ID, `{"constraints":[],"subject_terms":["DeepSeek"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	feedback := data["term_feedback"].(map[string]any)
	assert.InDelta(t, 0.0, feedback["decidable_sections"], 1e-9)
	assert.Nil(t, feedback["hit_rate"], "可判定段落为 0 → hit_rate 为 null")
	assert.Equal(t, repository.LaneTermFeedbackUndecidable, feedback["state"])
	assert.Contains(t, feedback["hint"], "无法评估")
	assert.NotContains(t, feedback["hint"], "不一致")
	assert.NotContains(t, w.Body.String(), `"hit_rate":0`, "SHALL NOT 返回 0%")
	terms := feedback["terms"].([]any)
	require.Len(t, terms, 1)
	assert.Equal(t, repository.LaneTermFeedbackUndecidable, terms[0].(map[string]any)["state"])
}

// TestPutTopicLaneConstraints_SubjectListsAreIndependentAndAtomic: an absent
// list keeps its stored value; an invalid subject term (too long) rejects the
// whole write, constraints included.
func TestPutTopicLaneConstraints_SubjectListsAreIndependentAndAtomic(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "term-feedback-atomic-board")
	topic := seedAnchorTopicRow(t, db, boardID, "原子性", repository.TopicStatusActive)
	require.NoError(t, db.Model(&repository.BoardPersistentTopic{}).Where("id = ?", topic.ID).
		Updates(map[string]any{"subject_terms": `["DeepSeek"]`, "subject_aliases": `["dsh"]`}).Error)

	// terms only → aliases untouched.
	w, data := putLaneConfiguration(t, r, topic.ID, `{"constraints":[],"subject_terms":["DeepSeek V4"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	assert.Equal(t, []any{"DeepSeek V4"}, data["subject_terms"])
	assert.Equal(t, []any{"dsh"}, data["subject_aliases"])

	// invalid subject term → 400 and the constraint write is rolled back with it.
	seedLaneConstraintRows(t, db, topic.ID, "以色列")
	tooLong := strings.Repeat("长", repository.LaneSubjectTermMaxLen+1)
	w, _ = putLaneConfiguration(t, r, topic.ID, fmt.Sprintf(`{"constraints":[{"term":"以色列","mode":"preferred"}],"subject_terms":[%q]}`, tooLong))
	require.Equal(t, http.StatusBadRequest, w.Code, w.Body.String())
	rows, err := repository.Repo.ListTopicLaneConstraints(topic.ID)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, repository.LaneConstraintModeRequired, rows[0].Mode, "主体词非法 → 约束改动一并回滚")
	stored, err := repository.Repo.GetTopic(topic.ID)
	require.NoError(t, err)
	assert.Equal(t, []string{"DeepSeek V4"}, stored.SubjectTerms)

	// Explicit empty list clears.
	w, data = putLaneConfiguration(t, r, topic.ID, `{"constraints":[],"subject_terms":[]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	assert.Equal(t, []any{}, data["subject_terms"])
	assert.Equal(t, []any{"dsh"}, data["subject_aliases"])
}

func TestCreateManualTopic_SubjectLists(t *testing.T) {
	r, db := setupAnchorHandlerPGTest(t)
	boardID := seedAnchorBoard(t, db, "manual-subject-board")
	reportID := seedAnchorReport(t, db, boardID, time.Now())
	tagID := seedSubjectTermTag(t, db, "DeepSeek")
	require.NoError(t, db.Create(&tagmodels.TopicTagBoardLabel{TopicTagID: tagID, SemanticBoardID: boardID}).Error)
	require.NoError(t, db.Create(&tagmodels.TopicTagEmbedding{
		TopicTagID: tagID, EmbeddingType: "semantic", EmbeddingVec: "[1,0,0]", Dimension: 3, Model: "tag-model",
	}).Error)

	const constraint = `,"constraints":[{"term":"DeepSeek","mode":"required"}]`
	tooLong := strings.Repeat("长", repository.LaneSubjectTermMaxLen+1)
	for _, tc := range []struct {
		name, fields string
		terms        []string
		aliases      []string
		constrained  bool
		wantStatus   int
	}{
		{name: "omitted", terms: []string{}, aliases: []string{}, wantStatus: http.StatusOK},
		{
			name:   "constraints and normalized terms",
			fields: constraint + `,"subject_terms":[" DeepSeek ","deepseek","  "],"subject_aliases":["深度求索"," DSH ","dsh"]`,
			terms:  []string{"DeepSeek"}, aliases: []string{"深度求索", "DSH"}, constrained: true, wantStatus: http.StatusOK,
		},
		{name: "aliases only", fields: `,"subject_aliases":["dsh"]`, terms: []string{}, aliases: []string{"dsh"}, wantStatus: http.StatusOK},
		{name: "too long", fields: constraint + fmt.Sprintf(`,"subject_terms":[%q]`, tooLong), wantStatus: http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			section := seedAnchorSectionRow(t, db, reportID, tc.name, nil)
			body := fmt.Sprintf(`{"label":%q,"section_ids":[%d]%s}`, tc.name, section.ID, tc.fields)
			url := fmt.Sprintf("/api/semantic-boards/%d/persistent-topics/manual", boardID)
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, url, strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			r.ServeHTTP(w, req)
			require.Equal(t, tc.wantStatus, w.Code, w.Body.String())

			if tc.wantStatus == http.StatusBadRequest {
				assert.Contains(t, w.Body.String(), "exceeds 100 characters")
				var count int64
				require.NoError(t, db.Model(&repository.BoardPersistentTopic{}).
					Where("semantic_board_id = ? AND label = ?", boardID, tc.name).Count(&count).Error)
				assert.Zero(t, count, "invalid subject terms must reject the whole create")
				return
			}

			var created struct {
				Data struct {
					Topic repository.BoardPersistentTopic `json:"topic"`
				} `json:"data"`
			}
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &created))
			topicID := created.Data.Topic.ID
			require.NotZero(t, topicID)

			w = httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/daily-reports/topics/%d/constraints", topicID), nil))
			require.Equal(t, http.StatusOK, w.Code, w.Body.String())
			var config struct {
				Data struct {
					Constraints    []laneConstraintResponse `json:"constraints"`
					SubjectTerms   []string                 `json:"subject_terms"`
					SubjectAliases []string                 `json:"subject_aliases"`
				} `json:"data"`
			}
			require.NoError(t, json.Unmarshal(w.Body.Bytes(), &config))
			assert.Equal(t, tc.terms, config.Data.SubjectTerms)
			assert.Equal(t, tc.aliases, config.Data.SubjectAliases)
			if tc.constrained {
				require.Len(t, config.Data.Constraints, 1)
				assert.Equal(t, "DeepSeek", config.Data.Constraints[0].Term)
				assert.Equal(t, topicID, config.Data.Constraints[0].TopicID)
			} else {
				assert.Empty(t, config.Data.Constraints)
			}
		})
	}
}
