<!-- complexity: small -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯函数去重，无链路/数据流变化) -->
<!-- intent: pinned -->

## Why

架构调研（`arch-duplication.md` §1）把余弦正弦列为「最值得合并」：盘点后 12 个 `Cosine*` 命中里真正独立的数学实现是 9 份（3 个是统计/包装），全仓库都在算同一个 `dot/(√na·√nb)` 或 `1 - 该值`，但边界契约互相打架：零向量在不同处返回 `0` / `(0,true)` / `MaxFloat64` / `1.0` / `NaN`；维度不等有的报错、有的静默返回 0、有的返回 `MaxFloat64`；同一模块里两个同名 `cosineDistance` 零模长一个给 `MaxFloat64`、一个给 `1.0, nil`。今天不改任何行为，但同一件事多份实现已经出现语义漂移。

本 change 做 B3 第一刀：只合并**公式与边界契约完全相同**的 5 处（两族），其余（airouter / entity / discovery / merge / dedup / thread_relations / parity / float32 聚类 / SQL 侧 pgvector）一律不动。

## What Changes

- 新增叶子包 `backend-go/internal/platform/vecutil`（只依赖标准库 `math`）：
  - `Cosine(a, b []float64) (float64, bool)`：同长度非空且两模长非零返回 `(dot/(√na·√nb), true)`，否则 `(0, false)`（空/维度不等/零模长）。
  - `CosineDistance(a, b []float64) (float64, bool)`：`(1 - dot/(√na·√nb), true)`，其余同上 `false`。
- 5 处改为薄包装（保留原名/原签名/原边界返回值，调用点零改动）：
  - 相似度族（非法输入返回 `0`）：`tagmanagement/service/board.CosineSimilarity`（导出）、`tagmanagement/service/boardhealth.cosineSim`、`topicgraph/service.watch_materialize_sentence.cosineSimilarity`
  - 距离族（非法输入返回 `math.MaxFloat64`）：`topicgraph/repository.daily_report_assignment.cosineDistance`、`topicgraph/service.daily_report_lane.cosineFloats`
- 测试：`vecutil/cosine_test.go` 表驱动钉住同向/正交/反向/混合符号/维度不等/空向量/零模长/距离=1-sim，并做随机向量等价对拍；受影响包现有测试全绿。
- 文档：`docs/reference/standard/backend/package-layout.md` platform 清单补 `vecutil`。

## Capabilities

### 新增

- `cosine-math`：余弦相似度/距离的单一数学内核与合法/非法输入契约。

## Impact

- 代码：新增 2 文件（约 100 行含测试）；5 个文件各删约 10 行重复循环、改 3~7 行包装；无调用点改动。
- 运行时：零变化（同累加顺序、同表达式、同边界返回值）。
- 守门：无新增架构测试；`vecutil` 为叶子包（仅 stdlib），不触 depguard 规则。

## 非目标

见 intent.md N1～N4。
