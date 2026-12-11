<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与变更

全局设置 → 订阅源 → 订阅源详情右上角。刷新右侧的垃圾桶改用标准危险按钮。

## 受影响状态

常态、悬停、按下、焦点、禁用样式交由组件。刷新请求在途（`loading`）仍禁用；确认与取消行为不变。

## 复用组件与布局模式

沿用详情面板和原按钮位置；复用 AppButton、AppTooltip、AppConfirmDialog，无需原型。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 点击删除仍打开全局危险确认 | dialog | 跳过二次确认 | 复用既有契约 |

## Data Provenance

无新增数据；按钮沿用当前详情已选订阅源的 ID。

## 验收映射

- 正常态图标可见、可聚焦、使用标准危险色；刷新请求在途时禁用。视觉与交互实跑复核（agent-browser 走真实页面）：全局设置 → 订阅源 → 详情，常态/刷新在途/确认框逐一确认。
- 危险操作确认契约：点击删除仍玩起全局确认弹窗，取消不删。
- 组件测试映射：`front/app/composables/useGlobalSettings.test.ts`（删除确认与取消回归）、`front/app/features/settings/components/FeedDetailEditor.test.ts`（按钮渲染与刷新中禁用）。
- 标准控件基线：`front/app/components/ui/primitives-contract.test.ts`。
