<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- intent: pinned -->
<!-- diagrams: none(仅按钮控件样式替换，无结构或链路变化) -->

## Why

全局设置的订阅源详情仍保留自绘删除按钮样式，新按钮的默认内边距挤小了垃圾桶图标。

## What Changes

- 右上角删除入口使用统一危险按钮与图标模式，保留提示、禁用条件和确认流程。

## Capabilities

### Modified Capabilities

- `feed-settings-ui`：补充订阅源详情删除按钮的控件约定。

## Impact

仅改订阅源详情前端样式。无需配置变更或数据迁移。
