# Human Feedback — standardize-ui-primitives-and-motion

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-02【产品|fact-check】方向纠偏（R1 骨架轮）：用户要的不是换一两个组件/日历，而是整个项目的公用前端组件体系更新 + 规则建立，以页面为试点（三栏阅读页、全局设置页）；proposal/ui-design 的落地对象从「3 个日期点」改成「试点页整页收口」，R1 骨架作废重出

- **状态**：已消化（proposal / design / ui-design 已按新方向重写，R1 骨架重出并经用户确认）
- **原文要点**：方向纠偏（R1 骨架轮）：用户要的不是换一两个组件/日历，而是整个项目的公用前端组件体系更新 + 规则建立，以页面为试点（三栏阅读页、全局设置页）；proposal/ui-design 的落地对象从「3 个日期点」改成「试点页整页收口」，R1 骨架作废重出
- **已核实事实**：探索轮把用户「整个项目公用组件体系 + 规则」的诉求缩成了「3 个日期点 + 基元总览」，选项 framing 由主线程给出、未回问真实范围；试点两页盘点见 explore-findings（阅读页 78 裸按钮 / 9 处手写层级，设置页 7 裸下拉 / 手搓 tabs）。
- **影响面**：proposal / design / ui-design 三份重写（v2）；新增组件家族 5 件（Tabs / SegmentedControl / DropdownMenu / Popover / Skeleton / Pagination / SaveStatus）、词表第 8 模式 popover、层级档位 header 900 / popover 950；第一版骨架作废。
- **后续动作**：探索轮给用户选项前先用一句话复述「我理解的范围是……对吗」；页面试点类需求先盘页面再出选项（规范整理去向：开发执行规范 §3 脑暴 / 探索纪律）。
