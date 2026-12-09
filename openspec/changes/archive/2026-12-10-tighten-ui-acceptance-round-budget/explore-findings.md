
## 实机验收轮成本结构（events.db 实测）
<!-- goal: G1 -->

数据源 `.pi/harness/events.db`（查法：子会话 session.rollup 的 durationSec/steps/toolCalls/tokens.output，按 parentSessionId 与 subagent.dispatch 时间对齐）。

① 时长≈步数（近线性）：20–59 步中位 7 分钟、60–119 步中位 14 分钟、≥120 步中位 36 分钟（n=133，p90≈1 小时）。验收类（desc 含 验收/截图/复验/复拍）且 ≥120 步：n=18，中位 41 分钟 / 184 步 / 11.5 秒每步 / 106k 输出 token。
② 单轮样本：`rework-home-dock-visual-first` 12-09 12:33「第九轮：现代化实机验收 A1–A12」= 54 分钟 / 160 步 / 159 工具调用 / 输出 76.8k / 输入 169k / cost $0.11；rollup 快照从 26.7k input 涨到 169k。
③ 生成占比锚点：工具 ≤5 次且 out ≥4k 的子会话 = 2717 out-tok/min（≈45 tok/s）⇒ 76.8k 约 28 分钟纯生成，余 ~26 分钟 ≈ 159 次工具（~10 秒/次）。
④ 排除项：门禁不是原因（`pnpm lint` 中位 3.4s、`go build` 17.7s、子会话走 child-session bypass 零 gate.check）；上下文膨胀不是原因（按 input 规模分桶的区间吞吐非单调：<40k 1131 / 40-80k 1686 / 80-120k 2248 / ≥120k 1847 out-tok/min）。
⑤ 证据体积：全库 `spill.write` 的 tool 分布以 `read` 居首（450 次、均 45KB），即读图/读文件是上下文大头。

**引用**：.pi/harness/events.db、openspec/changes/tighten-ui-acceptance-round-budget/proposal.md

<!-- pinned 2026-12-09T15:02:46Z -->

## 验收轮数与全量重拍的乘数（dock change 明细）
<!-- goal: G3 -->

同一 change 一天 10 轮验收即第二轮乘数。`rework-home-dock-visual-first` 12-08 14:54 → 12-09 13:46：10 轮验收类派发、子会话净时间 181 分钟（轮均 18 分钟），描述里 4 轮带「终版截图」（02:14 第四轮、03:38 第六轮、05:54 第八轮、13:46 第十轮），中途还夹 5 轮原型修改（07:06/07:28/08:35/09:37/10:20）——原型一改，已验收项全部重拍。

全库口径（`subagent.dispatch` desc 匹配）：`终版` 8 次、`重拍/补拍` 14 次、`复验` 22 次；验收轮数 top：dock 10、add-home-pipeline-status-page 8、rework-home-scene-flow-and-art 6、rework-home-flow-status 5、rework-home-scene-flow-semantics 4。

机制：复验单位是「全量 A1–A12」，不是「受影响项」，所以每修一处 = 一次全量成本；轮间还夹部署/构建/主线程汇报，进一步放大 wall clock。

**引用**：openspec/changes/tighten-ui-acceptance-round-budget/design.md、openspec/changes/tighten-ui-acceptance-round-budget/specs/ui-acceptance-round-budget/spec.md

<!-- pinned 2026-12-09T15:02:55Z -->

## 轮次账实现落点与既有契约（脚本/规范/模板位置）
<!-- goal: G2 -->

实现落点（动手前先读这几处，别重探）：

① 脚本：`scripts/harness/ui-verification-trace.sh` —— 现为单遍只读对账：解析 `ui-impact` 分档 → major 走 `scan_report`（`### A-<N> …【pass|fail|未覆盖】`）+ `shot_exists` 实物对账 + 每锚最新判定 fail 阻断；minor 走指名映射；none 走 `## N/A Reason`；旧 schema fail-open。轮次账扫描应作为独立函数（如 `scan_rounds`）加在 `scan_report` 之后、出口判定之前，复用既有 `shot_exists` 与中文输出风格；头注释有契约段落，需同步补 R 块字段说明。
② 格式契约源：`openspec/specs/ui-verification-trace-gate/spec.md`（`report.md 建账格式契约` 要求）与 `openspec/specs/ui-design-workflow/spec.md`（`UI 完成验收必须对照批准基线` 要求）——delta spec 已写进本 change `specs/` 两个文件，实现按它们逐条对账。
③ 规范落点：`docs/reference/开发执行规范.md` §5.3「端到端验证规范」已有「取证留痕（整轮 UI 取证 / 伪造回包类浏览器作业）」段（含 record --contact-sheet、只对关键判据图读图、增量落盘），新「验收轮预算与增量复验」小节应紧邻该段追加，不要另开章节；`standard/frontend/layout.md` 的「major UI change 双视口验收」Requirement 只需加互指一句。
④ 派发模板：`.pi/agents/impl-light.md`（常规实现档，取证轮实际执行者）与 `.pi/agents/ui-review.md`（审查档，只读证据不重拍）——两个文件都是 frontmatter + 正文，模板段加在正文约束区。
⑤ 既有 smoke：`scripts/harness/ui-verification-trace.smoke.sh` 用例编号已用到 ㉑–㉔（v1 段 D01–D24 默认 skip），新轮次账用例接在活跃区末尾，别复用编号。

**引用**：scripts/harness/ui-verification-trace.sh、openspec/specs/ui-verification-trace-gate/spec.md、docs/reference/开发执行规范.md、.pi/agents/impl-light.md、.pi/agents/ui-review.md

<!-- pinned 2026-12-09T15:06:08Z -->
