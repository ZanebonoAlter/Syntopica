## Context

`preferred` 约束的覆盖判定（`judgeLaneConstraintAnchor`）有两种口径：

- **多约束（有 peers）**：相对偏好——标签到本约束锚的距离，要比到其它 required/preferred 锚的距离小一个 margin（默认 0.05），且有绝对上限兜底。
- **单约束（`len(peers) == 0`）**：没有参照物，**只看绝对上限** `maxDistance`（默认 `persistent_topic_constraint_max_distance_default = 0.55`）。

单约束分支的注释写的是「相对偏好无参照，只看绝对上限」。问题在于 0.55 这个上限是为「多约束场景下排除离群标签」设的兜底值，被单独拿来当判据时没有任何判别力：本机实测标签「AI 图标设计」到「DeepSeek」锚距离 0.3030 即判命中，而 0.30 恰好是泳道范围门槛（`persistent_topic_lane_l2_threshold`）。

## Goals / Non-Goals

- **Goal**：单约束 `preferred` 的命中要有判别力——命中应意味着「这个标签确实更接近该主体」，而不只是「没远到离谱」。
- **Goal**：用真实分布标定，不拍脑袋定阈值。
- **Non-Goal**：不改多约束相对偏好口径；不改 `required`；不让 `preferred` 参与拦截或成为 required 的参照集。
- **Non-Goal**：不回填历史约束锚（锚来源问题已由父 change 处理）。

## Decisions

### D1. 标定先行，无可分点则不收紧

实施第一步是只读采样：对每条 preferred 约束，取本版块近 30 天标签，算每个标签到约束锚的余弦距离，按「人工可判断是否属于该主体」分两组看分布。若两组在某个距离上可分，取该点附近为阈值；若不可分，说明向量口径在单约束下天然无效，转向字面命中（D2 方案 C），并如实记录。

- **理由**：父 change 已证明「向量距离无法区分应留/应甩」（差 0.02–0.03 vs 阈值 0.18）。单约束场景很可能重演，先验证再定方案，避免又调出一个只在某批语料上成立的数。

### D2. 候选方案（三选一，由 D1 决定）

| 方案 | 做法 | 适用前提 |
|---|---|---|
| A · 相对等价 | 单约束时要求「标签到锚的距离」显著小于「标签到同泳道质心的距离」× (1−margin) | 标签到质心的距离有判别力 |
| B · 独立紧上限 | 新增 `persistent_topic_constraint_single_max_distance`，默认由标定得出，显著小于 0.55 | D1 发现可分点 |
| C · 字面命中 | 单约束 preferred 退化为与主体词同一套字面匹配（`strings.Contains`，含别名） | D1 发现不可分 |

三个方案都**只动 `len(peers) == 0` 分支**，多约束路径逐字不变。

### D3. 单约束 preferred 命中减少是预期行为

收紧后，同距仲裁与 L2 偏好提示会随之变少。这与 D17（挑战者须主体成立）方向一致：偏好是在「两边都确定是自己的」时做选择，不是给「不知道是啥」的内容开绿灯。

## Risks / Trade-offs

- **方案 A** 依赖泳道质心；质心尚未重算的新建泳道可能不准。缓解：质心缺失时退回方案 B 的上限。
- **方案 C** 对「写了别名但没配主体词」的泳道不生效（`laneSubjectPatterns` 在 `SubjectTerms` 为空时返回 nil，只配别名 = 未配，父 change 已钉死此口径）。缓解：约束字面匹配直接读约束 term 与 `subject_aliases`，不依赖主体词是否配置。
- 全库仅 3 条单约束泳道，样本小；标定结论应标注样本量，不做过度推广。

## Migration Plan

- 无 schema 变更。若采用方案 B，新增 `ai_settings` 键，loader 缺省回退默认，不写 seed 行（同 `centroid_anchor_weight` 先例）。
- 历史约束行不动；判定是读侧的，改完即生效。

## Open Questions

- 标定采样用哪个时间窗？倾向与 `ListCentroidWindowSections` 同为 30 天，保持口径一致。
- 方案 A 的「显著小于」取多少？倾向沿用 `ConstraintMarginDefault = 0.05`，不另设参数。
