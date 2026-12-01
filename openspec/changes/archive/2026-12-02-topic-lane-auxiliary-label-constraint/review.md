# Review 台账：topic-lane-auxiliary-label-constraint

> 审查方式：子线程聚焦 review（`change-review` 档），审查范围 = 制品（proposal / design / tasks / specs / ui-design）+ 实现 diff（后端 `topicgraph` 约束链路、前端修正面配置块）。审查日期 2026-12-02。
> 审查者用 `/tmp/lanecheck/` 的临时探针跑真实代码取证（Go `-overlay`、前端外置 vitest config），探针未入库。下文「实测」均指该探针结果。
> 无发现项一并记录在末节，便于回溯。

### R-1 2026-12-02【High】修正面读写失败被当成功：503 无提示、既有约束被清空、重试即真删
- **状态**：已修复
- **证据**：`useLaneConstraint.ts` 只靠 `catch` 认失败，但真实 `apiClient` 失败返回 `{success:false}` 不抛错 → PUT 503 被当成功（界面 0 行、「未绑定辅助标签」、无错误提示、输入被清空）；用户重试后 PUT 载荷只剩新条目，服务端原有 required 被真删。GET 500 同样显示成空态。`LaneConstraintScope.test.ts` 用 `mockRejectedValueOnce` 造失败，与真实契约不符，所以测试是绿的。
- **处置**：`load()` / `commit()` 均判 `res.success`；失败保留既有 rows、保留输入、`actionError` 展示后端原文、`commit` 返回 `false`；读取中/失败时计数返回 `null`，组件显示 `—` 不冒充 `0`。测试改用 `resolve({success:false})` 并补 3 条回归（PUT 503 / GET 500 / 失败后重试载荷含全部既有条目）。验证：单文件 13 用例全绿 + typecheck 通过。

### R-2 2026-12-02【Medium】约束复裁降 new 时没剔除泳道召回标签（daily-report 红线 72 回归）
- **状态**：已修复
- **证据**：`ApplyLaneConstraintGate` 把违例 group 整组转 L3，组内泳道召回标签一起进 L3 新建 candidate；主管线在别处做了剔除，这里漏了。实测召回标签（tag 1）在 LLM=new / keep / 调用失败三种情况下都输出 `lane="l3" matched=nil tags=[1]`。
- **处置**：降 new 前按 `LaneRecalled` 剔除召回标签，剔空则整组移除；新增两条用例（全召回组不产生 candidate、混合组只保留普通标签）。验证：`go test ./internal/topicgraph/service -run 'TestConstraint|TestLane'` 通过。

### R-3 2026-12-02【Medium】复裁 LLM 调用失败时违例 group 一律转 L3 新建 candidate
- **状态**：已采纳（行为保留，口径补进 spec）
- **证据**：这是 lane 管线里唯一把 LLM 失败吞成持久状态变更的调用；spec/design D6 只定义「LLM 给出结果」后的分支，未定义失败。现有用例 `TestConstraintGate_LLMFailureNeverAnchors` 已钉住该行为。
- **处置**：保留「never-anchor 优先、不连带整份日报失败」的选择（与主管线「LLM 失败即整份失败」不同口径，但改口径会让日报因单点抖动整体作废，超出本 change 范围），并在 delta spec 增补 Scenario「约束复裁的 LLM 调用失败」如实写明；R-2 修复后此类 group 至少不会再借道召回标签自建泳道。若后续要统一口径，另开 change。

### R-4 2026-12-02【Medium】混合向量空间的 section 被拦，与 spec「不可判一律放行」和新写的红线 74 文本相悖
- **状态**：已修复
- **证据**：跨空间标签确实被跳过，但只要同空间还有别的标签，缺的那条腿就按「未覆盖」判违反。实测：双 required，一腿同空间命中、另一腿可比标签全异空间 → `violated uncovered=[黎巴嫩] blocks=true`。
- **处置**：某腿未覆盖且本次判定存在因 model/维度被跳过的标签 → 该腿记 `Undecided`，整体 `undecided` 放行；无跳过标签时仍是 `violated`（真违反行为不变）。同步改原钉死用例并新增「一腿同空间、一腿异空间」用例；delta spec 增补 Scenario「混合向量空间时未覆盖的腿判不可判」。

### R-5 2026-12-02【Medium】`preferred` 只进约束复裁提示词，常规 L2 不进，仅含 preferred 的话题上零效果
- **状态**：已修复
- **证据**：`buildL2Prompt` 无约束信息；偏好提示只在 `buildLaneConstraintStatusBlock`，而它只在有违例 group 时被调用。实测：仅含 preferred「真主党」的话题、3 个标签落 L2 弱区 → 1 次 LLM 调用，prompt 不含「真主党」「偏好」。
- **处置**：常规 L2 候选行追加非叙事线信号 `偏好: <术语>（仅提示不拦截）`；无 preferred 时不输出任何字符（golden prompt 逐字不变用例守住）；required 不进口常规 prompt（避免改行为）。不违反红线 10（非叙事线）。

### R-6 2026-12-02【Low】PUT 全量覆盖在并发下退化为并集
- **状态**：已修复
- **证据**：事务内读 existing 没加行锁，待删集合来自过期快照；400 轮并发提交 [A,B] 与 [A,C]，367 轮终态是 {A,B,C}。
- **处置**：事务开头对 `board_persistent_topics` 该行 `SELECT … FOR UPDATE`；新增串行两次不同集合 PUT → 终态严格等于最后一次的护栏用例。

### R-7 2026-12-02【Low】`max_distance=0` 的语义与 spec 公式相反
- **状态**：已采纳（文档化，不改实现）
- **证据**：单 required、`max_distance=0`、tag 距锚 0.826 → `undecided`（放行）；按公式 `d < 0` 应为违反。全局 `max_distance_default=0` 同样让单约束话题静默失效。
- **处置**：在 API 文档写明「行内 `max_distance` 写 `0` 表示不设绝对上限（单约束话题因此无法判定并放行）」；与 `margin` 的 0 语义一并写清。改实现会动 spec 判定语义、超出归档范围。

### R-8 2026-12-02【Low】界面任一次写操作都会把行内 `margin` / `max_distance` 覆写清成 null
- **状态**：已修复
- **证据**：`toRows` / `toPayload` 丢掉两个字段。实测：服务端原有 `以色列 margin=0.08,max=0.45`，仅切换另一行模式 → PUT 全部 `null`，覆写消失。
- **处置**：`LaneConstraintRow` 保留 `margin` / `maxDistance`，`toPayload` 原样回传；新增用例（仅切 mode 后两行参数仍是原值）。

### R-9 2026-12-02【Low】三处静默放行，锚不生效时没有可见信号
- **状态**：已采纳（如实记录为已知限制）
- **证据**：维度校验只在同一 `embedding_model` 已有存量向量时才比对；采样失败跳过校验；解析不了的脏约束行直接丢弃无日志。换模型后新建约束返回 200 但永远判 `undecided`。
- **处置**：proposal 已声明该限制，本轮补进 `design.md` Open Questions、`ui-design.md` 已知陷阱与 API 文档（维度校验适用范围）。不做代码改动，避免引入新的拒绝路径影响写入可用性。

### R-10 2026-12-02【Low】两条近义 required 会让话题被全拦，没有护栏
- **状态**：已采纳（已知陷阱留档）
- **证据**：两锚间距约 0.0006、margin 0.05 时，任何标签（含两条各放一个标签）都覆盖不了任何一腿，结果 `violated uncovered=[以色列 以国]`，且无报错。
- **处置**：这是相对偏好判定的数学性质（要「比另一个锚近至少 margin」），写入 `ui-design.md` 已知陷阱；写侧不加距离校验（会新增拒绝路径与 spec 改动），由用户在修正面自行纠正。

### R-11 2026-12-02【Low】制品与实现不一致
- **状态**：已修复
- **证据与处置**：
  - `design.md` D10「新建模式不提供约束配置」→ 改为「新建模式提供同一块的草稿模式（见 D12）」。
  - `proposal.md`「`preferred` 仅加权不拦截」→ 改为「只进 L2 提示词、不拦截也不进相对偏好参照集（见 D11）」；Impact 的接入点由 `daily_report_assignment.go` 改为真实落点 `service/daily_report_lane.go:ApplyLaneConstraintGate`（并补 `daily_report_constraint_repository.go` / handler 文件）。
  - `tasks.md` 头注「第 6 组延后」→ 改为两批均已交付；6.2 的验证文件改成实际存在的 `LaneConstraintScope.test.ts`；6.4 的「新建模式不渲染」改为草稿模式口径；6.5 去掉不存在的截图验收，指向组件测试与布局契约；4.1 的判定输入描述改为「当日 lane group 标签 + live 向量」。
  - 死代码：删掉无调用方的 `DeleteTopicLaneConstraint`（无路由、无测试）；`ResolveSectionValidTagIDs` 保留并在 4.1 说明它是「`cluster_tag_ids` 92.8% 悬空」的白盒证据，不在闸门主路径。

## 审毕无发现（审查范围）

- **判定数学**：`margin` 不等号方向与 spec 一致（恰好等于 margin 不算覆盖）；「同一 tag 不得独自满足两条 required」数学上强制（同空间需 `m_i + m_j < 0`），效果核对全档 `both=0` 印证。
- **判定输入来源**：闸门不读 `cluster_tag_ids`，走当日 lane group 标签 + `article_topic_tags` 存在性过滤。
- **事务边界**：约束行与建话题同一事务（`daily_report_manual_topic.go`），锚在事务外算，任一步失败整体回滚；回滚用例通过。
- **503 文案**：原因是常量串，不含主机/URL，原始错误只进日志。
- **草稿模式**：零 GET、零 PUT，两个 overlay 均 `v-if` 挂载，无残留状态。
- **保存失败（命名弹窗路径）**：弹窗保持打开、成员不丢、未 emit `saved`，重开清旧错。
- **闸门位置**：lane group 级（`assembleLaneGroups` 之后、`planTopicAssignments` 之前），违例走一次 LLM 复裁、`lane_tier` 仍 `l2_llm`，preferred 不拦截也不进参照集。
- **红线 1/7/8、不改状态**：约束代码不触碰 `hit_count` / `status` / `centroid_pending_recompute`。
- **审查者未实测**：`nuxi typecheck` 与全量 `pnpm lint` 由作者侧补跑；浏览器视口未验（本 change 按 minor 档以组件测试为验收证据，口径见 `ui-design.md`）。
