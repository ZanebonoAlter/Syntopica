# Human Feedback — add-lane-subject-terms-entry

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-10【流程|process】用户拍板把 fix-single-constraint-literal-coverage 并入本 change 做小任务，已合并制品、登记放弃旧 change 并取消 N1 限制

- **状态**：已消化
- **原文要点**：用户拍板把 fix-single-constraint-literal-coverage 并入本 change 做小任务，已合并制品、登记放弃旧 change 并取消 N1 限制
- **已核实事实**：旧 change 的 spec 块、探索发现、D9–D15 与后端任务已并入本 change；旧 change 已通过 change-abandon.sh 登记放弃并删除目录；intent N1 已改为「多约束口径不动，单条字面命中并入本 change」。
- **影响面**：proposal / intent / design / tasks / stage / explore-findings / design-diagram / topic-lane-constraint spec。
- **后续动作**：按合并后的 tasks 1–5 实现，后端与前端并行推进。
