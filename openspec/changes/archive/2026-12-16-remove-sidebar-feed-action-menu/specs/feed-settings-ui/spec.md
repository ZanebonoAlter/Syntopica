# feed-settings-ui

## REMOVED Requirements

### Requirement: 主界面编辑入口统一跳转设置工作区

**Reason**: 主界面（首页阅读层 / 阅读页）左栏订阅源行尾的 `FeedActionMenu` 已整体移除（2026-12-16 用户拍板：编辑订阅源统一在设置工作区，行尾菜单隐藏以空出标题空间）；旧 requirement 以「主界面存在编辑订阅源菜单项」为前提，不再成立。

**Migration**: 无运行时迁移。原菜单里的「编辑订阅源」本就只是跳 `/settings?feed=<id>&section=feeds`，用户改从「设置 → 订阅源」进入；设置页深链定位能力保留。原菜单里的「标记为全部已读」在选中订阅源后的文章列表顶栏有同款按钮。

## ADDED Requirements

### Requirement: 订阅源编辑入口统一在设置工作区

编辑订阅源配置的统一入口 SHALL 是设置工作区的订阅源 section（`/settings?section=feeds`，并支持 `?feed=<id>` 深链定位到目标 feed 详情）。主界面（首页阅读层与独立阅读页）左栏的订阅源行 MUST NOT 渲染行尾操作菜单 / 三点按钮，也 MUST NOT 提供「编辑订阅源」或「标记为全部已读」菜单项；行尾空间留给订阅源标题。`EditFeedDialog` 组件 SHALL 保持移除；`/settings?feed=<id>&section=feeds` 深链定位能力 SHALL 保留。

#### Scenario: 左栏订阅源行无行尾操作菜单

- **WHEN** 用户打开首页阅读层或阅读页左栏查看任一订阅源行
- **THEN** 行尾不渲染三点按钮或「编辑订阅源 / 标记为全部已读」菜单，订阅源标题可用宽度增加

#### Scenario: 设置工作区编辑订阅源

- **WHEN** 用户进入设置页订阅源 section 并选中某一订阅源
- **THEN** 该 feed 在列表中被选中、详情编辑器展开，可修改分类 / 刷新间隔 / 最大文章数 / 管线开关等既有配置

#### Scenario: 深链目标不存在时优雅降级

- **WHEN** 深链 `/settings?feed=<id>&section=feeds` 携带的 feed id 在列表中不存在（如已删除）
- **THEN** 落到订阅源管理默认视图（无 feed 选中），不报错

#### Scenario: 删除订阅源能力保留

- **WHEN** 用户在设置工作区 feed 详情点击删除订阅源并确认
- **THEN** feed 及其文章按既有级联规则删除
