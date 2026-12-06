<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- constraint-domains: daily-report, topic-graph -->

## Why

`preferred` 约束在**只有一条**的泳道上判定过松：没有其它约束作参照时，「相对偏好」退化成只看绝对上限，而默认上限 `persistent_topic_constraint_max_distance_default = 0.55`。结果是只要标签向量离约束锚够近就算命中，近到什么程度没有下限。

2026-12-05 生产实测（board 3030 / 泳道 #2888「DeepSeek及其harness生态新闻」，唯一约束 `DeepSeek / preferred`）：标签「AI 图标设计」到约束锚的余弦距离 **0.3030**，被判命中。这条内容与 DeepSeek 无关，却凭这次命中在同距仲裁里赢过了主泳道（后被 topic-lane-subject-evidence D17 的准入收紧拦住，但**命中判定本身仍然成立**）。

对照量级：泳道范围门槛 `persistent_topic_lane_l2_threshold = 0.30`。一个**离主体 0.30** 的标签算「命中主体」，与「够近到可以进泳道」是同一个数——偏好约束此时不提供任何超出范围证据的判别力。

### 本机数据（2026-12-05 只读核实）

```text
board_persistent_topic_constraints：5 条，全部 preferred，0 条 required
按泳道：3 条泳道只有 1 条约束（75% 落在「无参照物」退化路径），1 条有 2 条
max_distance 显式设置：0 条（全靠默认 0.55）
anchor_source：term 4 条 / tag 1 条（4 条仍是裸词锚，见 topic-lane-subject-evidence 的锚修复）
```

## What Changes

- **收紧单约束 `preferred` 的命中判定**：无参照物时不再只用 0.55 绝对上限，改为一个有判别力的口径。候选方向（实施时用真实分布标定，本 change 不预设结论）：
  - 单约束时沿用相对口径的等价形式：要求该标签到锚的距离**显著**小于它到同泳道质心的距离（或小于泳道 L2 门槛的一个比例），而不是只比 0.55 小；
  - 或为单约束场景引入独立的、更紧的上限（`persistent_topic_constraint_single_max_distance`），默认值由标定得出；
  - 或单约束时要求**字面**命中（与主体词同一套 `strings.Contains`），把语义判定留给多约束场景。
- **标定先行**：实施前先出一份只读采样报告——全库 preferred 约束下，命中标签到锚的距离分布 vs 未命中标签的分布，看两个分布在哪里可分。没有可分点就不收紧，如实记录。
- **不改**：多约束泳道的相对偏好口径；`required` 判定；`preferred` 不拦截、不参与 required 参照集的原则（topic-lane-constraint 现行口径）；D17 的仲裁准入收紧。

## Capabilities

### Modified Capabilities

- `topic-lane-constraint`：约束覆盖判定语义——单约束 `preferred` 的命中条件。

## Impact

- 代码：`backend-go/internal/topicgraph/service/daily_report_constraint.go`（`judgeLaneConstraintAnchor` 的 `len(peers) == 0` 分支、`laneConstraintEffectiveMaxDistance`）；可能新增一个 `ai_settings` 键。
- 影响面小：全库仅 3 条单约束泳道；无 UI 变更；无 schema 变更（若新增配置键走 `ai_settings`，loader 回退默认）。
- 风险：收紧后单约束泳道的 preferred 命中会变少，同距仲裁与 L2 偏好提示随之减少。这是预期行为——偏好本就应在「两边都确定是自己的」时才做选择。

## 关联

- 父 change：`topic-lane-subject-evidence`（design D17 记录了本问题的发现过程与「另开 change」的决定）。
- 前置依赖：无。D17 已上线，本 change 可独立实施。
