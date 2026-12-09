# Human Feedback — tighten-ui-acceptance-round-budget

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-09【流程|process】proposal 只列了两条强优化，增量复验被判成中等强度没进 change，用户当场补要求（U4）

- **状态**：已消化
- **原文要点**：增量复验 也得加一下
- **已核实事实**：上一轮我把「增量复验」归为中等强度（理由：只减每轮量、不减轮数），只在告知里提了一句「可同批进，也可先做 A 观察再动 C」，没有列进 change 范围。用户 U4 当场纠正：这条就是强优化。
- **影响面**：proposal「What Changes」第 3 条、新能力 spec `ui-acceptance-round-budget` 的「复验必须走增量最小集」Requirement、tasks 第 1/2/6 组、intent G3。
- **后续动作**：已补：proposal 列入增量复验最小集 + 终版收敛依据；spec 增 Requirement 与三个 Scenario；report 轮次账设计成 `mode: delta` + `parent` + `derived-from`；脚本对账 delta 块（tasks 1.2）。

### FB-2 2026-12-09【流程|process】开 change 建档时漏了非 schema 制品：intent.md 目标表、proposal 的 intent/diagrams marker、stage.md、tasks 各节 → G 编号、explore-findings 落盘

- **状态**：已消化
- **原文要点**：按规范还有 intend.md 这些要补
- **已核实事实**：`openspec new change` 只生成 `intent.md` 空模板（目标表为空、原话只有机器摘抄）与 `.openspec.yaml`；proposal/specs/design/tasks 的其余内容都是手写，于是我漏了：§0.6 步骤 1 的 intent.md「目标/不做」+ proposal 头部 `<!-- intent: pinned -->`、§13 的 `<!-- diagrams: ... -->` 与 stage.md、apply 相位的「每个 `## <n>.` 任务节 → G<n>」、以及 Router 纪律要求的 pin_finding 落 `explore-findings.md`。实测 `intent-check.sh --phase propose` 当时报 `intent-marker-missing` 与 `intent-goal-missing`。
- **影响面**：`intent-check.sh` 的 propose/apply/archive 三相、归档门禁 ⑧（diagrams marker）与 ⑩（目标对账）、实现阶段的 explore-findings 注入。
- **后续动作**：已补：intent.md（G1–G3 目标表 + N1–N3 不做 + U4 原话）、proposal 头部 `<!-- intent: pinned -->` 与 `<!-- diagrams: none(...) -->`、`stage.md`（stage: propose）、tasks 六个任务节挂 `→ G1/G2/G3`、三条 pin_finding 落 `explore-findings.md`。propose/chain/apply 已绿，archive 相待 review.md 的「## 目标对账」（tasks 6.6）。
