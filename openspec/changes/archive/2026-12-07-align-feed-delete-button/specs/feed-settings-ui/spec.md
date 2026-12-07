## ADDED Requirements

### Requirement: 订阅源详情删除按钮使用统一危险控件

设置工作区的订阅源详情 SHALL 通过标准危险 AppButton 展示「删除订阅源」图标入口，保留可访问名称及全局危险确认。刷新中 SHALL 禁用删除按钮。

#### Scenario: 图标按钮按标准渲染

- **WHEN** 用户打开订阅源详情
- **THEN** 刷新按钮右侧展示图标未被压缩的标准危险按钮，可访问名称为「删除订阅源」

#### Scenario: 刷新中无法发起删除

- **WHEN** 刷新请求在途（详情面板 `loading`）
- **THEN** 删除按钮不可用
