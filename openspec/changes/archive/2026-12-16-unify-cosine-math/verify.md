# verify.md — unify-cosine-math

日期：2026-12-16 · 机器：树莓派 4 核（重活前 `awk '$1>=2.5{exit 2}' /proc/loadavg` 已核，实测 load1 1.07～1.28）

提交链：`d5a1255c`（实现）→ `3b34de54`（收 review 建议）。

## 1. 5 处包装前后对照（任务 2）

改前（`git show d5a1255c^:<file>`）5 个函数体内各自手写单循环 `dot/(math.Sqrt(na)*math.Sqrt(nb))` + 边界判断约 12~15 行；改后全部只剩转发：

| 文件 | 函数 | 改后体 | 非法输入返回值 |
|---|---|---|---|
| `tagmanagement/service/board/semantic_board_matching.go` | `CosineSimilarity`（导出） | `s, _ := vecutil.Cosine(a, b); return s` | 0 |
| `tagmanagement/service/boardhealth/metrics.go` | `cosineSim` | 同上 | 0 |
| `topicgraph/service/watch_materialize_sentence.go` | `cosineSimilarity` | 同上 | 0 |
| `topicgraph/repository/daily_report_assignment.go` | `cosineDistance` | `if d, ok := vecutil.CosineDistance(a, b); ok { return d }; return math.MaxFloat64` | `math.MaxFloat64` |
| `topicgraph/service/daily_report_lane.go` | `cosineFloats` | 同上 | `math.MaxFloat64` |

内核 `vecutil/cosine.go`：单循环按索引累加 `dot`/`na`/`nb`，表达式 `dot / (math.Sqrt(na) * math.Sqrt(nb))`；非法（空/长度不等/零模长）返回 `(0, false)`；只 import `math`。

## 2. 逐位等价与未动清单（任务 1/2 验收）

- code-review 对拍（review.md 实测表）：旧 5 个函数体逐字提取与新内核编进同一二进制，内核层 60,796 组 + 真实包装层每包 30,526 组（含 NaN/±Inf/次正规/上下溢/维度 1~1024）全部 `Float64bits` 零不一致；arm64 上内核与旧实现同形 `FMADDD` 融合一致。
- 仓库内 `vecutil/cosine_test.go`：表驱动 + 固定种子 100 组（2~16）+ `TestCosineRandomRegimesParity` 四档（长度 1 / 长度 1024 / 1e-150 / 1e150 各 50 组）逐位相等。
- 未动清单：`git diff --name-only d5a1255c^..3b34de54` 只有 13 个文件（见下），airouter / entity_repository / discovery / merge / dedup / thread_relations / parity / float32 聚类 / SQL `<=>` 均零改动；调用点、导出签名（含 `service.go` 再导出）零改动；`go.mod/go.sum` 未动。

## 3. `git diff --stat`（`d5a1255c^..3b34de54`）

```
 backend-go/internal/platform/vecutil/cosine.go     |  41 ++++++
 .../internal/platform/vecutil/cosine_test.go       | 144 +++++++++++++++++++++
 .../service/board/cosine_wrapper_test.go           |  15 +++
 .../service/board/semantic_board_matching.go       |  17 +--
 .../service/boardhealth/cosine_wrapper_test.go     |  15 +++
 .../tagmanagement/service/boardhealth/metrics.go   |  25 +---
 .../repository/cosine_distance_wrapper_test.go     |  16 +++
 .../repository/daily_report_assignment.go          |  18 +--
 .../topicgraph/service/cosine_wrapper_test.go      |  16 +++
 .../topicgraph/service/daily_report_lane.go        |  16 +--
 .../service/watch_materialize_sentence.go          |  17 +--
 docs/reference/standard/backend/package-layout.md  |   2 +-
 openspec/changes/unify-cosine-math/tasks.md        |  31 +++++
 13 files changed, 301 insertions(+), 72 deletions(-)
```

## 4. 测试 / lint（任务 3）

| 命令 | 结果 |
|---|---|
| `gofmt -l` 本次触碰文件 | 空 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/vecutil/ ./internal/tagmanagement/service/board/ ./internal/tagmanagement/service/boardhealth/ ./internal/topicgraph/service/ ./internal/topicgraph/repository/` | 5 包全 `ok` |
| `golangci-lint run` 同 5 包 | 0 issues |
| `go vet` 同 5 包 / `go build ./...` | 通过 |
| code-review | 阻断 0 / 应修 0 / 建议 6；R-1~R-5 已修复、R-6 已驳回（见 review.md） |

## 5. 部署验证（待用户许可）

纯函数替换，无接口/表/配置变化；部署获批后重启后端核对 `/health` 200 与日志正常即可。

实际部署（2026-12-16 19:01:24）：负载 load1 1.30（< 2.5，无 go test/vitest/nuxi，容器数 1）→ `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` 重启成功（PID 526901，`/health` 200、首页 200、`Server listening on :5100` 19:01:24.936）。启动后 19:01 起日志 0 条 `level=ERROR`；纯函数替换无接口/表/配置变化。
