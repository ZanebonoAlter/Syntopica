## ADDED Requirements

### Requirement: 辅助标签聚类端点已下线

系统 SHALL NOT 提供 `GET /api/auxiliary-labels/clusters` 端点，也 SHALL NOT 在前端页面加载或打开标签池时请求任何辅助标签聚类接口。辅助标签池界面 SHALL NOT 渲染聚类簇（簇 chip / 簇视图）；标签列表、搜索、状态筛选、分页、禁用与 alias 合并 SHALL 与变更前一致。辅助标签的数据管道（打标产出、板块匹配、组合标签、升级建议前置聚类）SHALL 不受影响。

#### Scenario: 聚类端点不再存在
- **WHEN** 客户端请求 `GET /api/auxiliary-labels/clusters`
- **THEN** 路由不存在（404），不再执行 embedding 全量拉取或 O(N²) 聚类

#### Scenario: 进入叙事工坊不触发聚类
- **WHEN** 用户进入 `/tags` 总览页
- **THEN** 前端不发出 `/auxiliary-labels/clusters` 请求

#### Scenario: 标签池保留其它治理能力
- **WHEN** 用户在标签池弹窗搜索「AI」、禁用一个标签或把标签 A 合并为标签 B 的 alias
- **THEN** 列表/搜索/分页/禁用/合并行为与变更前一致，界面不出现簇 chip
