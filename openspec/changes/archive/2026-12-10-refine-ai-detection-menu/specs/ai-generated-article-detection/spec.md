## ADDED Requirements

### Requirement: 疑似 AI 人工操作菜单的呈现

文章详情页的人工操作菜单 SHALL 按文章当前判定状态呈现人工标记项：判定状态为「疑似 AI 生成」时 SHALL 只呈现「取消疑似 AI 标记」，判定状态为「未判定」或「已确认非 AI」时 SHALL 只呈现「标记为疑似 AI 生成」；两项 SHALL NOT 同时呈现。菜单 SHALL 提供一个把判定交回模型的入口，该入口文案 SHALL 为「判定是否AI生成」，其行为 SHALL 与既有的显式重新判定一致（入队异步判定作业，可覆盖人工结论）。

#### Scenario: 未判定文章只呈现标记项

- **WHEN** 文章判定状态为「未判定」
- **THEN** 人工操作菜单 SHALL 呈现「标记为疑似 AI 生成」与「判定是否AI生成」
- **AND** SHALL NOT 呈现「取消疑似 AI 标记」

#### Scenario: 已判定疑似 AI 生成只呈现取消项

- **WHEN** 文章判定状态为「疑似 AI 生成」
- **THEN** 人工操作菜单 SHALL 呈现「取消疑似 AI 标记」与「判定是否AI生成」
- **AND** SHALL NOT 呈现「标记为疑似 AI 生成」

#### Scenario: 已确认非 AI 只呈现标记项

- **WHEN** 文章判定状态为「已确认非 AI」
- **THEN** 人工操作菜单 SHALL 呈现「标记为疑似 AI 生成」与「判定是否AI生成」
- **AND** SHALL NOT 呈现「取消疑似 AI 标记」

#### Scenario: 人工标记项的结论与菜单文案一致

- **WHEN** 文章判定状态为「疑似 AI 生成」且用户点击呈现出来的人工标记项
- **THEN** 系统 SHALL 按「取消疑似 AI 标记」处理，即把判定状态置为「已确认非 AI」且判定来源记为人工标记

#### Scenario: 模型判定入口文案固定

- **WHEN** 用户打开文章详情页的人工操作菜单
- **THEN** 交回模型判定的入口 SHALL 显示为「判定是否AI生成」
- **AND** 用户点击该入口后 SHALL 入队一条异步判定作业，SHALL NOT 由前端直接改写本地判定字段
