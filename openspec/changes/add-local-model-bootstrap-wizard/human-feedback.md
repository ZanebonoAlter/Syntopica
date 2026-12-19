# Human Feedback — add-local-model-bootstrap-wizard

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-17【产品|frontend】原型文本太多影响理解；启动命令应一键附带应用而不作为长文本常显（本地拉起本来就执行 start_command）

- **状态**：已消化（原型文案精简 + 启动命令默认折叠，契约与原型同步完成）
- **原文要点**：原型文本太多影响理解；启动命令应一键附带应用而不作为长文本常显（本地拉起本来就执行 start_command）
- **已核实事实**：原型四步区块每步都带解释句与逐行「示例数据」标记（子视图可见文本约 1600 字）；启动命令以等宽长文本常显在两条预览卡里，但提交时 Apply 已把命令写入 `ai_vendors.start_command`，既有自动拉起（aihealth reprobe）直接执行，用户不需要复制
- **影响面**：`ui-prototype/index.html` 两个画面（空态入口、四步子视图 ①②③④）、`ui-prototype/fixture.json` 说明字段；`ui-design.md` Information Architecture（④ 行 + 文案克制条款）、Data Provenance、明确不做、Acceptance A-5、Prototype 节
- **后续动作**：① `ui-design.md` 加「文案克制」条款（只留标签/数值/状态，解释句只在阻断失败时出现，示例标集中一处，公式用短标签）与「启动命令默认收起可展开」；② 原型去掉解释句与逐行示例标，④ 预览卡启动命令改成「已附带 · 提交后自动拉起执行 + 查看启动命令」折叠（`aria-expanded`，DOM 里 2 个 `pre` 折叠态可见 0、展开 1）；③ 子视图可见文本 1600 → 1095 字（折叠态）；④ 重验 `openspec validate --strict` valid、`ui-prototype-check` ✓
