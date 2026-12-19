# cosine-math Specification

## Purpose

TBD - created by archiving change unify-cosine-math. Update Purpose after archive.

## Requirements

### Requirement: 余弦数学内核单一实现

本 change 收敛的 5 处纯余弦相似度与距离计算（见「5 处调用方保留原契约」Requirement）MUST 由 `platform/vecutil` 的单一内核实现；这 5 处调用方 MUST NOT 再各自手写 `dot/(√na·√nb)` 循环。其它自带独立错误/数值契约的余弦实现（airouter / entity / discovery / merge / dedup / thread_relations / parity / float32 聚类 / SQL pgvector）不在本要求范围。

#### Scenario: 合法输入返回相似度与距离
- **WHEN** 传入两个等长、非空、模长非零的 `[]float64`
- **THEN** `vecutil.Cosine` 返回 `(dot/(√na·√nb), true)`；`vecutil.CosineDistance` 返回 `(1 - dot/(√na·√nb), true)`；同向向量得 1 与 0，正交得 0 与 1，反向得 -1 与 2

#### Scenario: 非法输入统一 ok=false
- **WHEN** 两向量长度不等、任一为空或任一零模长
- **THEN** `vecutil.Cosine` 与 `vecutil.CosineDistance` 返回 `(0, false)`，不得 panic、不得返回 NaN / Inf

### Requirement: 5 处调用方保留原契约

`board.CosineSimilarity`、`boardhealth.cosineSim`、`watch_materialize_sentence.cosineSimilarity` MUST 对非法输入返回 `0`；`daily_report_assignment.cosineDistance`、`daily_report_lane.cosineFloats` MUST 对非法输入返回 `math.MaxFloat64`。函数名、签名与调用点 MUST 保持不变。

#### Scenario: 相似度族非法输入返回 0
- **WHEN** 以长度不等/空/零模长向量调用上述 3 个相似度函数
- **THEN** 返回 `0`

#### Scenario: 距离族非法输入返回 MaxFloat64
- **WHEN** 以长度不等/空/零模长向量调用上述 2 个距离函数
- **THEN** 返回 `math.MaxFloat64`（不是 `1.0`、不是 `+Inf`）

#### Scenario: 数值等价且其余余弦实现不动
- **WHEN** 对相同的合法向量集合分别算旧公式（参考实现）与新内核
- **THEN** 结果逐位相等；`airouter.CosineSimilarity`、`entity_repository`、`discovery`、`merge`、`dedup`、`thread_relations`、parity、float32 聚类与 SQL 侧余弦均零改动
