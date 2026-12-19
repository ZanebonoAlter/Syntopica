## 1. 新内核包 → G1

- [x] 1.1 新建 `backend-go/internal/platform/vecutil/cosine.go`：`Cosine(a, b []float64) (float64, bool)` 与 `CosineDistance(a, b []float64) (float64, bool)`；单循环按索引顺序累加 `dot`/`na`/`nb`，`dot / (math.Sqrt(na) * math.Sqrt(nb))`；空/长度不等/零模长→`(0, false)`。只 import `math`。（已验证：import 仅 `math`，gofmt 干净）
- [x] 1.2 新建 `vecutil/cosine_test.go`：表驱动（同向 1 / 正交 0 / 反向 -1 / 混合符号 / 距离=1-sim）+ 非法输入（长度不等、a 空、b 空、a 零模长、b 零模长 各测 Cosine 与 CosineDistance）+ 固定种子 100 组随机向量与测试内旧参考公式逐位 `==` 对拍。（已验证：`go test ./internal/platform/vecutil/` ok）

## 2. 5 处薄包装 → G1 G2

- [x] 2.1 `tagmanagement/service/board/semantic_board_matching.go` `CosineSimilarity` → 调 `vecutil.Cosine`（保留导出签名）；`math` import 保留（同文件仍有 `math.Round/Max/Inf`）。
- [x] 2.2 `tagmanagement/service/boardhealth/metrics.go` `cosineSim` → 调 `vecutil.Cosine`，更新「第三份拷贝」注释；删不再用的 `math` import（确认同文件无其他 math 引用）。（已验证：已删 `math`，注释改为 thin wrapper around platform/vecutil.Cosine）
- [x] 2.3 `topicgraph/service/watch_materialize_sentence.go` `cosineSimilarity` → 调 `vecutil.Cosine`；删不再用的 `math` import。（已验证：已删 `math`）
- [x] 2.4 `topicgraph/repository/daily_report_assignment.go` `cosineDistance` 与 `topicgraph/service/daily_report_lane.go` `cosineFloats` → 调 `vecutil.CosineDistance`，`!ok` 返回 `math.MaxFloat64`。（已验证：两处包装仅剩转发，保留 `math` import）
- [x] 2.5 新增 3 个小边界测试（board / topicgraph service / topicgraph repository 各 1 文件或各自就近纳入）：钉住相似度族非法输入返回 0、距离族返回 `math.MaxFloat64`。（已验证：`board/cosine_wrapper_test.go`、`topicgraph/service/cosine_wrapper_test.go`、`topicgraph/repository/cosine_distance_wrapper_test.go`）

## 3. 测试 → G1 G2

- [x] 3.1 负载检查 `awk '$1>=2.5{exit 2}' /proc/loadavg`（<2.5 才跑）。（已验证：loadavg 1.06 → 通过）
- [x] 3.2 `cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/vecutil/ ./internal/tagmanagement/service/board/ ./internal/tagmanagement/service/boardhealth/ ./internal/topicgraph/service/ ./internal/topicgraph/repository/`。（已验证：5 包全 ok）
- [x] 3.3 `golangci-lint run ./internal/platform/vecutil/ ./internal/tagmanagement/service/board/ ./internal/tagmanagement/service/boardhealth/ ./internal/topicgraph/service/ ./internal/topicgraph/repository/`；`go vet` 同包；`go build ./...`。（已验证：lint 0 issues、vet OK、build OK）

## 4. 文档 → G1

<!-- doc-impact: flow/semantic-board.md flow/topic-graph.md standard/backend/package-layout.md -->
- [x] 4.1 `docs/reference/standard/backend/package-layout.md:51` platform 清单补 `vecutil`。（已验证：行尾追加 `, vecutil`）

## 5. Review → G1 G2

- [x] 5.1 派 code-review：对照 spec 与 D1~D4，重点审「累加顺序/表达式是否逐位一致」「5 个包装边界返回值是否原样」「其余 4 份真实现与 3 份变体是否零改动」「vecutil 是否只依赖 stdlib」。review.md 建账并收发现。（验证：阻断 0 / 应修 0 / 建议 6，逐位比对 6 万+组零不一致）
- [x] 5.2 收 review 建议：补 `boardhealth/cosine_wrapper_test.go`；`cosineDistance` 注释改 `MaxFloat64`；spec Requirement 1 收窄范围；vecutil 加极值/边界维度随机分档对拍；tasks 文案修正；R-6（CosineDistance 去重）驳回保留内联。（验证：`GOMAXPROCS=2 go test -short -count=1 -p 2` 影响包全绿；golangci-lint 0 issues）

## 6. 验证 → G1 G2

- [x] 6.1 写 verify.md（改动前后片段对照、影响包测试与 lint 输出）；部署另征许可（纯函数重构，重启后 `/health` + 观测即可）。（verify.md 已写；部署待用户许可）
