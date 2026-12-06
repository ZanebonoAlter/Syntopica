# Review 台账

审查范围：本 change 的制品（proposal / design / specs / tasks / ui-design）与实现 diff（后端 `topicgraph` + 前端 `features/tags`）。审查形式为子线程聚焦复核、生产数据实测、浏览器双视口验收三类，均在本 change 生命周期内发生。

### R-1 2026-12-05【High】主体证据按「命中比例 ≥ 阈值」判定，标签多的段落被稀释拒绝

- **状态**：已修复
- **问题**：`established` 判据为 `ratio >= 0.4`。段落常挂十几个标签，真主体标签被稀释。生产实测：一条带「DeepSeek Harness / DeepSeek-V4.1-Flash / DSH 自主完成 LLM Wiki 安装」四条主体标签的段落，因共 10 个标签只得 `ratio=0.2`，被拒并落到 board_channel。
- **处置**：改为「命中 ≥1 个主体词标签即成立」，比例降为 `diluted` 诊断（design D16）；段级与组级共用同一判定；零命中仍拒。
- **验证**：单测覆盖 1/24 稀释命中→成立、零命中→拒、组内 1/4→成立；生产重跑确认该段进 2888。

### R-2 2026-12-05【High】偏好仲裁的选段盲区，段落被推进陌生泳道却用空标签算证据

- **状态**：已修复
- **问题**：`sectionsWithLaneSubject` 只看主泳道与 `LaneFallback`，不看 `LanePreferredHits`；而 `arbitratePrimaryWithPreferred` 只凭 `LanePreferredHits` 就能推进配了主体词的泳道，推进后用 `tags=nil` 算证据 → `no_valid_tags` → 放行。生产实例 report 1740 / section 10361（主泳道 502 → 被推进 2888）。
- **处置**：选段补 `LanePreferredHits` 来源；仲裁挑战者须「范围通过且主体 `established`」才能赢；仲裁改变归属时补 `daily_report_lane_preferred_tiebreak` 日志（design D17）。
- **验证**：新增 5 组用例；生产重跑确认 10361 回到 502、2888 只保留真正带 DeepSeek 标签的段、仲裁日志 0 条（本次无仲裁改归属）。

### R-3 2026-12-05【High】辅助标签的锚向量与标签向量跨语境比较

- **状态**：已修复
- **问题**：标签向量文本为 `label + ". " + description + aliases + category`，而约束锚为「裸词 + event」，判定阈值按标签↔标签分布标定。拿裸词向量比带描述的标签向量，命中率与误判不可控。用户实测提出质疑。
- **处置**：约束锚优先复用本版块同名标签的 semantic 向量（label 先于 aliases，忽略大小写/首尾空白）；无可用标签向量才退回裸词，并落 `anchor_source` / `anchor_hint`；同词重提仅在新匹配时升级，不回填历史向量。
- **验证**：实测 `anchor_source` 由 `term` 升级为 `tag`；单测覆盖命中标签/别名/无向量/维度不符四条路径。

### R-4 2026-12-05【Medium】零标签段落在组级复核中的边界未定

- **状态**：已采纳
- **问题**：段级「不可判定放行」是否应豁免组级复核与约束覆盖，规格未写明。若豁免，等于「组里有一段标签被回收，整组绕过主体门禁」。
- **处置**：明确**不豁免**——零标签段在组级不贡献可判定标签，组整体不通过时随组被拒（design D14，spec 加限定句）。

### R-5 2026-12-05【Low】`lane_tier` 与最终落点混用会误读

- **状态**：已采纳
- **问题**：经 other_lane 回落的段落，`lane_tier` 仍是分桶来源（如 `l3_new`），与 `confidence=anchor_hit` 看起来不一致。
- **处置**：判定为**非缺陷**——`lane_tier` 记召回层级、`landing` 记最终落点，两个问题不同；写入 design D15 并约束界面以 `landing` 为准，不回写 `lane_tier`。

### R-6 2026-12-05【Low】告警日志口径：candidate 落点该记 fallback 还是 no_landing

- **状态**：误报丢弃
- **问题**：实现记 `daily_report_lane_fallback`（landing=candidate），`no_landing` 只在确实无处可去时记。审查一度按「落 candidate 即 no_landing」提出不一致。
- **处置**：实现正确——candidate 是落点、不算丢。以实现为准，`design`/`flow` 已按此口径书写。

### R-7 2026-12-05【Low】全局实心主按钮浅色对比度 4.18:1 低于 AA

- **状态**：已驳回（本 change 不处理，另开 change）
- **问题**：`--ui-primary: var(--color-accent)`（`#d94a4a`）白字仅 4.18:1，全站所有 primary 按钮同此组合。本次两处（挑选弹窗确定、右栏保存）已局部修到 5.29:1。
- **处置**：改全局 token 会同时影响链接、图标、边框等所有强调色使用点，属全站视觉变更，超出本 change 的 UI 审批范围。建议单独评审。

### R-8 2026-12-05【Low】单条 preferred 约束无参照物时覆盖判定过松

- **状态**：已驳回（本 change 不处理，已另开 change）
- **问题**：`len(peers)==0` 退化为只看绝对上限 0.55，实测「AI 图标设计」到「DeepSeek」锚距离 0.3030 即判命中，而 0.30 恰是泳道范围门槛。
- **处置**：另开 `tighten-single-preferred-constraint`，要求标定先行、三候选方案由分布决定。本 change D17 的准入收紧已挡住它「推进陌生泳道」的危害，但命中判定本身未改。

## 目标对账

- G1：到了
  - 依据：每条被锚定段落的 `lane_membership_evidence` 同时记录范围证据（`range_distance` / `range_passed`）与主体证据（`state` / `ratio` / `matched_tags` / `diluted`），随段落落库为快照、不事后重算。生产报告已可逐条回答「是距离还是主体词让它进来的」。回归基线保证未配主体词的泳道行为与改动前逐条一致。
- G2：到了
  - 依据：未锚定内容按「版块通道 → 其他泳道 → candidate」取唯一落点，`no_landing` 只在确实无处可去时记。2026-12-05 生产实测：`no_landing=0`，`lane_fallback=1`（landing=board_channel），无内容凭空消失。
- G3：到了
  - 依据：首义候选池从「本话题成员」放开到「同版块段落」，跨版块仍拒绝；建话题与重设共用同一校验。浏览器双视口验收通过（挑选弹窗可勾选其他泳道的段落、确定后进草稿、保存后生效），集成测试断言「重设首义不改被选段落归属」。
- N1：守住了
  - 依据：边界由「主体词命中」这一正例通道表达，未引入反例/禁词枚举。
- N2：守住了
  - 依据：`preferred` 只做「不拦截 + 同距仲裁 + L2 提示」，未引入打分排序层，未重塑分桶链路（`lane_tier` 语义原样保留）。
