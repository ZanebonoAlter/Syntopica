## MODIFIED Requirements

### Requirement: Global theme ownership

用户选择的主题 SHALL 同时作用于 Feed、Tags、TopicGraph、Global Settings，以及首页脉络地图模式的 DOM 层（站名徽章、站点卡、顶栏控制条、新手指引遮罩与舞台底色）。首页 3D 场景配色不在此列，由昼夜循环决定（见 `home-pipeline-map`）。页面 SHALL NOT 在挂载时强制覆盖用户主题；首页地图模式 MUST NOT 因未打开阅读层而把控制条或徽章固定为浅色配色。

#### Scenario: Navigate between pages

- **GIVEN** 用户已选择 `editorial`
- **WHEN** 用户依次进入 Tags 和 TopicGraph
- **THEN** `<html data-theme>` 保持 `editorial`
- **AND** 返回 Feed 后仍保持 `editorial`

#### Scenario: 首页地图模式随主题

- **GIVEN** 用户已选择 `dark`
- **WHEN** 用户打开 `/`（未开阅读层）
- **THEN** 站名徽章、站点卡与顶栏控制条使用 dark token，深底浅字
- **AND** 3D 场景配色与 editorial 下相同

#### Scenario: 返回首页主题不被覆盖

- **GIVEN** 用户已选择 `dark`
- **WHEN** 用户从 `/settings` 返回 `/`
- **THEN** `<html data-theme>` 仍为 `dark`，首页 DOM 层按 dark 渲染
