# Human Feedback — fix-lane-aux-label-create-entry

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-07【产品|frontend】辅助标签弹窗（topic-lane-subject-evidence 起）只在搜索零结果时才给「直接创建」；搜到一串沾边标签反而创建不了输入的词，与「有辅助标签优先用、没有就允许自己生成」的本意不符

- **状态**：已消化（「直接创建」常驻下拉末项、不点选即可添加、同名标签按选中处理；`LaneConstraintDialog.vue` 已改并经 review 5 条 + 真实页面复验，见 tasks.md / review.md / ui-verification/report.md）
- **原文要点**：辅助标签弹窗（topic-lane-subject-evidence 起）只在搜索零结果时才给「直接创建」；搜到一串沾边标签反而创建不了输入的词，与「有辅助标签优先用、没有就允许自己生成」的本意不符
- **已核实事实**：（待补——核实后再写影响面与后续动作；探索/搬运未核实属 fact-check，根因优先）
- **影响面**：（待补）
- **后续动作**：（待补）
