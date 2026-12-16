
## B3 第一刀：5 处余弦实现与哨兵契约
<!-- goal: none -->

B3 第一刀事实：5 处同契约余弦实现（全部 plain cosine，单循环 dot/na/nb 按索引顺序累加，表达式 `dot / (math.Sqrt(na) * math.Sqrt(nb))`）：相似度族返 0（空/长度不等/零模长）——`backend-go/internal/tagmanagement/service/board/semantic_board_matching.go` `CosineSimilarity`（导出，`service.go:129` 再导出，4 非测+5 测调用点）、`backend-go/internal/tagmanagement/service/boardhealth/metrics.go` `cosineSim`（2 调用点）、`backend-go/internal/topicgraph/service/watch_materialize_sentence.go` `cosineSimilarity`（1 调用点）；距离族返 `math.MaxFloat64`——`backend-go/internal/topicgraph/repository/daily_report_assignment.go` `cosineDistance`（14 非测调用点）、`backend-go/internal/topicgraph/service/daily_report_lane.go` `cosineFloats`（4 调用点，注意同 service 包另有 `daily_report_merge.go` 的 string 版 `cosineDistance` 不动）。新叶子包 `backend-go/internal/platform/vecutil`（只 import math）：`Cosine(a,b []float64) (float64,bool)` / `CosineDistance(a,b []float64) (float64,bool)`，非法输入 `(0,false)`。boardhealth 不能 import board（board/semantic_board_expand.go:14 已 import boardhealth）。不动：airouter.CosineSimilarity、entity_repository.CosineSimilarity、discovery cosineSim、merge.cosineDistance、dedup.tagCosine、thread_relations、parity、float32 聚类、SQL pgvector `<=>`。文档 `docs/reference/standard/backend/package-layout.md:51` platform 清单补 vecutil。

<!-- pinned 2026-12-16T09:28:48Z -->
