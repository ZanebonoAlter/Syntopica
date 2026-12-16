## Context

`arch-duplication.md` §1 的 12 个 `Cosine*` 命中经 explore 逐份核对：真正独立的数学实现 9 份（3 个是统计/平均/包装），全部是 plain cosine `dot/(√na·√nb)` 或 `1 - 该值`。其中 5 份**公式与边界契约完全相同**：

| 族 | 位置 | 函数 | 非法输入（空/维度不等/零模长） |
|---|---|---|---|
| 相似度（返回 0） | `internal/tagmanagement/service/board/semantic_board_matching.go:1033` | `CosineSimilarity(a,b []float64) float64`（导出，`service.go:129` 再导出，4 非测 + 5 测调用点） | `0` |
| 相似度 | `internal/tagmanagement/service/boardhealth/metrics.go:23` | `cosineSim(a,b []float64) float64`（2 调用点；注释自认「third identical math copy」因避 import cycle 有意重复） | `0` |
| 相似度 | `internal/topicgraph/service/watch_materialize_sentence.go:122` | `cosineSimilarity(a,b []float64) float64`（1 调用点，边界测试最全） | `0` |
| 距离（返回 MaxFloat64） | `internal/topicgraph/repository/daily_report_assignment.go:40` | `cosineDistance(a,b []float64) float64`（14 非测调用点） | `math.MaxFloat64` |
| 距离 | `internal/topicgraph/service/daily_report_lane.go:98` | `cosineFloats(a,b []float64) float64`（4 调用点） | `math.MaxFloat64` |

其余 4 份真实现有各自契约（airouter/entity 报 error、discovery 返回 `(0,false)`、merge 返回 `(1.0, err/nil)`、thread_relations 返回 NaN）及 3 份变体（parity 冻结公式、float32 归一化点积、SQL pgvector）——本 change 一律不动。

为什么新开 `platform/vecutil` 而不是指向 `airouter.CosineSimilarity`：① `board/semantic_board_expand.go:14` 已 import `boardhealth`，boardhealth 不能 import board（原注释说的 import cycle）；② airouter 的契约是 `(float64, error)` + 空向量报错，不能直接承载「非法输入返回 0 / MaxFloat64」；③ airouter 有 9 个调用点，改它冒无谓风险。新叶子包只 import `math`，任何层都能依赖。

## Goals / Non-Goals

- G1 5 处收敛到一个内核，两族边界语义不变。G2 其他余弦实现、调用点、签名零变化。
- N1 不改任何边界语义。N2 不动 airouter/entity/discovery/merge/dedup/thread_relations/parity/float32/SQL。N3 不改表/接口/配置。N4 不引第三方依赖。

## Decisions

### D1. 新叶子包 `internal/platform/vecutil`：内核带 ok，调用方自己映射哨兵 → G1 G2

- **结论**：

  ```go
  package vecutil

  // Cosine returns the plain cosine similarity of a and b and true.
  // It returns (0, false) when the vectors are empty, have different
  // lengths, or either has zero norm.
  func Cosine(a, b []float64) (float64, bool)

  // CosineDistance returns 1 - Cosine and true under the same validity rules.
  func CosineDistance(a, b []float64) (float64, bool)
  ```

  内核逐字沿用旧实现的单循环累加顺序与表达式：`for i := range a { dot += a[i]*b[i]; na += a[i]*a[i]; nb += b[i]*b[i] }`，再 `dot / (math.Sqrt(na) * math.Sqrt(nb))`；`CosineDistance` 直接返回 `1 - dot/(math.Sqrt(na)*math.Sqrt(nb))`（与 `1 - s` 同一求值顺序）。
- **落点**：`backend-go/internal/platform/vecutil/cosine.go`、`cosine_test.go`。
- **取舍**：内核返回 `(float64, bool)` 而不是 error / 哨兵值——哨兵值因调用族而异（0 / MaxFloat64），由调用方映射；`bool=false` 统一表示「不可判定」。不把旧函数完全替换成 vecutil 直接调用，而是保留旧函数名做薄包装：调用点零改动、测试断言零改动、导出 API（`board.CosineSimilarity`）零变化。

### D2. 5 个薄包装保留原名原签名 → G1 G2

| 文件 | 改后函数体 |
|---|---|
| `board/semantic_board_matching.go` | `func CosineSimilarity(a, b []float64) float64 { s, _ := vecutil.Cosine(a, b); return s }` |
| `boardhealth/metrics.go` | `func cosineSim(a, b []float64) float64 { s, _ := vecutil.Cosine(a, b); return s }`（注释更新：第三份拷贝已收进 vecutil） |
| `topicgraph/service/watch_materialize_sentence.go` | `func cosineSimilarity(a, b []float64) float64 { s, _ := vecutil.Cosine(a, b); return s }` |
| `topicgraph/repository/daily_report_assignment.go` | `if d, ok := vecutil.CosineDistance(a, b); ok { return d }; return math.MaxFloat64` |
| `topicgraph/service/daily_report_lane.go` | 同上 |

`math` import：相似度族 3 个文件不再用 `math` 则删 import；距离族仍用 `math.MaxFloat64` 保留。

### D3. 测试：内核表驱动 + 随机等价对拍 + 既有包测试 → G1 G2

- `vecutil/cosine_test.go`：
  - 表驱动：同向=1 / 正交=0 / 反向=-1 / 混合符号 / 距离=1-sim；
  - 非法：长度不等、a 空、b 空、a 零模长、b 零模长 → `(0, false)`（Cosine 与 CosineDistance 都测）；
  - 随机等价对拍：固定种子生成 100 组随机向量（长度 2~16），对每组比对新内核与测试内手写的旧参考公式（逐位相等 `==`）。
- 5 个调用方文件：**不改既有测试**；新增一个轻量边界断言集中在一个测试文件（例如 `board/cosine_wrapper_test.go`、`topicgraph/service/cosine_wrapper_test.go`、`topicgraph/repository/cosine_distance_wrapper_test.go` 各 1 个小用例）钉住「非法输入返回 0 / MaxFloat64」的契约，防以后有人把包装改回 error 或改哨兵。

### D4. 文档

- `docs/reference/standard/backend/package-layout.md:51` platform 目录清单补 `vecutil`（只加词，不改规则）。
- `arch-duplication.md`（docs/srs，gitignore）标注第一刀落地与 3 处误算——不入库，主线程顺手改。

### 已知风险 / 盲区

- float64 加法顺序：旧实现都是单循环按索引顺序累加 `dot`/`na`/`nb`；内核必须保持完全相同的累加顺序与表达式，否则低位可能有 ulp 差异（随机等价对拍逐位 `==` 守门）。
- 不动边界语义意味着若 board 的「维度不等返回 0」本身是隐患，本次不修（N1），留给后续单独评估。
