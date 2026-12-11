package handler

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"syntopica-backend/internal/platform/logging"
	"syntopica-backend/internal/topicgraph/repository"
	"syntopica-backend/internal/topicgraph/service"
)

// 辅助标签约束的读写端点（topic-lane-auxiliary-label-constraint tasks 5.1~5.3）。
//
// 契约要点（spec「约束管理接口」）：
//   - GET 只回元信息，**SHALL NOT** 返回 `term_embedding` 原始向量；
//   - PUT 是**全量覆盖**语义且幂等（相同请求重提结果相同；删除=在某次提交里省略）；
//   - 话题不存在 → 404；重复 term / 非法 mode / 越界 margin / 越界 max_distance
//     → 400 且 **SHALL NOT** 部分写入；
//   - 新增约束时顺带计算并持久化锤向量，计算失败返回错误且**不落库**。

// laneConstraintResponse is the API shape of one constraint. Deliberately a
// separate struct (not the model) so `term_embedding` can never leak into the
// response by accident.
type laneConstraintResponse struct {
	ID             uint     `json:"id"`
	TopicID        uint     `json:"topic_id"`
	Term           string   `json:"term"`
	Mode           string   `json:"mode"`
	Margin         *float64 `json:"margin"`
	MaxDistance    *float64 `json:"max_distance"`
	EmbeddingModel string   `json:"embedding_model"`
	AnchorSource   string   `json:"anchor_source"`
	AnchorHint     *string  `json:"anchor_hint,omitempty"`
	CreatedAt      string   `json:"created_at"`
	UpdatedAt      string   `json:"updated_at"`
}

func toLaneConstraintResponses(rows []repository.TopicLaneConstraint) []laneConstraintResponse {
	out := make([]laneConstraintResponse, 0, len(rows))
	for _, row := range rows {
		out = append(out, laneConstraintResponse{
			ID:             row.ID,
			TopicID:        row.TopicID,
			Term:           row.Term,
			Mode:           row.Mode,
			Margin:         row.Margin,
			MaxDistance:    row.MaxDistance,
			EmbeddingModel: row.EmbeddingModel,
			AnchorSource:   row.AnchorSource,
			AnchorHint:     row.AnchorHint,
			CreatedAt:      row.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
			UpdatedAt:      row.UpdatedAt.Format("2006-01-02T15:04:05Z07:00"),
		})
	}
	return out
}

// getTopicLaneConstraints handles GET /api/daily-reports/topics/:id/constraints.
// Also echoes the lane's subject terms / aliases (write path: PUT, task 4.2).
func getTopicLaneConstraints(c *gin.Context) {
	topicID, err := parseTopicID(c)
	if err != nil {
		return // parseTopicID already wrote the 400
	}
	topic, err := repository.Repo.GetTopic(topicID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "topic not found"})
			return
		}
		logging.Errorf("load topic %d for constraints: %v", topicID, err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "failed to load topic"})
		return
	}
	rows, err := repository.Repo.ListTopicLaneConstraints(topicID)
	if err != nil {
		logging.Errorf("list topic %d constraints: %v", topicID, err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "failed to list constraints"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"constraints":     toLaneConstraintResponses(rows),
		"subject_terms":   stringListOrEmpty(topic.SubjectTerms),
		"subject_aliases": stringListOrEmpty(topic.SubjectAliases),
	}})
}

// stringListOrEmpty serialises a nil slice as [] (never null) so the client
// can treat the field as an array unconditionally.
func stringListOrEmpty(items []string) []string {
	if items == nil {
		return []string{}
	}
	return items
}

// respondLaneConstraintError maps a constraint write failure onto HTTP: client
// payload problems answer 400 with the message verbatim, anchor computation
// failures answer 503 with the actionable Chinese reason, everything else stays
// a generic 500 (details only in the log).
//
// 为什么锤算不出来给 503 而不是 500：这条链路的失败源几乎总在 embedding 侧
// （服务没起 / 断网 / 换模型导致维度不符），客户端处置一致——修好 embedding
// 再重试（PUT 幂等、重试安全）。带原因的文案避免用户对着
// "failed to compute constraint anchors" 猜是短词填错还是服务挂了。
func respondLaneConstraintError(c *gin.Context, err error, logPrefix, fallback string) {
	var badRequest *service.LaneConstraintValidationError
	if errors.As(err, &badRequest) {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": badRequest.Error()})
		return
	}
	var anchorErr *service.LaneConstraintAnchorError
	if errors.As(err, &anchorErr) {
		logging.Errorf("%s: %v", logPrefix, err)
		c.JSON(http.StatusServiceUnavailable, gin.H{"success": false, "error": anchorErr.UserMessage()})
		return
	}
	logging.Errorf("%s: %v", logPrefix, err)
	c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": fallback})
}

// putTopicLaneConstraints handles PUT /api/daily-reports/topics/:id/constraints.
// Body: {"constraints":[{"term":"以色列","mode":"required","margin":null,"max_distance":null}],
//
//	"subject_terms":["DeepSeek"],"subject_aliases":["深度求索"]}
//
// — full replacement (omit an entry to delete it), idempotent. subject_terms /
// subject_aliases are optional: absent leaves them untouched, present replaces
// them (same transaction as the constraints). The response carries the
// 主体术语命中率反馈 (task 4.2): per-term hit / decidable section counts over the
// lane's rolling window, a hint when the rate is low, 「无法评估」 when nothing is
// decidable. The feedback is advisory and never rejects the write.
func putTopicLaneConstraints(c *gin.Context) {
	topicID, err := parseTopicID(c)
	if err != nil {
		return
	}
	var req struct {
		Constraints    []service.LaneConstraintRequest `json:"constraints"`
		SubjectTerms   *[]string                       `json:"subject_terms"`
		SubjectAliases *[]string                       `json:"subject_aliases"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "invalid body"})
		return
	}
	topic, err := repository.Repo.GetTopic(topicID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "topic not found"})
			return
		}
		logging.Errorf("load topic %d for constraint replace: %v", topicID, err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "failed to load topic"})
		return
	}
	// Each list is replaced only when present; an absent list keeps its
	// current value (a terms-only save must not wipe the aliases).
	var subject *service.LaneSubjectTermsRequest
	if req.SubjectTerms != nil || req.SubjectAliases != nil {
		subject = &service.LaneSubjectTermsRequest{}
		if req.SubjectTerms != nil {
			subject.Terms = *req.SubjectTerms
		} else {
			subject.Terms = topic.SubjectTerms
		}
		if req.SubjectAliases != nil {
			subject.Aliases = *req.SubjectAliases
		} else {
			subject.Aliases = topic.SubjectAliases
		}
	}

	result, err := service.ReplaceTopicLaneConfiguration(c.Request.Context(), topicID, req.Constraints, subject)
	if err != nil {
		// 校验错 → 400（不落库）；锚算不出（embedding 不可达 / 维度不符）→ 503
		// 且原文不变（什么都没写）。
		respondLaneConstraintError(c, err, fmt.Sprintf("replace topic %d constraints", topicID), "failed to persist constraints")
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"constraints":     toLaneConstraintResponses(result.Constraints),
		"subject_terms":   stringListOrEmpty(result.SubjectTerms),
		"subject_aliases": stringListOrEmpty(result.SubjectAliases),
		"term_feedback":   result.Feedback,
	}})
}
