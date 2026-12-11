## Purpose

版块文章列表 API 新增 tentative 过滤与确认状态下发；归档口径扩展为「无匹配标签 ∪ max_sim ∪ tentative」，tentative 文章在归档视图照常显示、默认折叠。

## MODIFIED Requirements

### Requirement: 归档口径的入日报标记与匹配证据

<!-- from: board-article-api (2026-05-26 board-interaction-overhaul) -->

`GET /api/semantic-boards/:id/articles` 返回的每篇文章 SHALL 附带：`in_report`（该文章 id 是否出现在查询窗口内任一日报分区线索的 `related_article_ids` 中）与既有 `filtered_tags` 的匹配证据（`match_reason`、`score`、`direction_mismatch`、新增 `aux_hits`、`tentative`）；`filtered_tags` 每项 SHALL 另带该标签的 `description`（取 `topic_tags.description` 既有字段，随现有 JOIN 返回，缺失时为空串）。文章级 SHALL 另带 `tentative`（该文章在本版块所有可见对均为 tentative 时为 true）。端点 SHALL 支持 `report_status` 过滤（`all` 默认 / `not_in_report` / `weak`），其中 `weak` 表示无匹配标签、匹配规则为 `max_sim`、或文章级 `tentative=true`（降级标记已退役，不再有「已降级」这一独立弱证据类别）。端点 SHALL 支持 `tentative` 参数（缺省 / `include`）：缺省时 SHALL 只返回非 tentative 文章并附 `tentative_count`（被折叠条数）；`include` 时 SHALL 返回全部可见对文章且 `tentative_count=0`。归档视图 SHALL 对 tentative 文章**照常显示**（不隐藏），默认折叠在日分组内可展开，并标注「待确认」。`sort=quality` SHALL 返回**全局**质量序（跨分页稳定）：排序键（文章最优证据层级与对应分数）下推到查询层计算，先全局排序后分页；无可见匹配证据的文章排在有证据文章之后。口径实现 SHALL 复用既有日报分区线索与匹配结果数据，MUST NOT 在接口层复制匹配公式。

#### Scenario: 质量序跨分页稳定

- **WHEN** 窗口内文章数超过单页上限且分页拉取 `sort=quality`
- **THEN** 任意页首篇文章的证据层级 SHALL 不劣于其后任何页的文章，拼接后即为全局质量序

#### Scenario: 标记未入日报
- **WHEN** 版块近 6 份日报的分区线索共覆盖 12 篇文章，列表返回 20 篇
- **THEN** 其中 12 篇 `in_report` SHALL 为 true，其余 8 篇为 false

#### Scenario: 标签描述随标签返回
- **WHEN** 文章命中「霍尔木兹海峡」标签且该标签在 topic_tags 有 description
- **THEN** `filtered_tags` 中该项 SHALL 携带该 description 原文；标签无 description 时 SHALL 为空串而非字段缺失

#### Scenario: 按遗漏过滤
- **WHEN** 请求带 `report_status=not_in_report`
- **THEN** 返回的文章 SHALL 全部为 `in_report=false`

#### Scenario: 弱证据过滤
- **WHEN** 请求带 `report_status=weak`
- **THEN** 返回的文章 SHALL 仅含无匹配标签、`match_reason=max_sim` 或 `tentative=true` 的条目

#### Scenario: 默认视图折叠待确认

- **WHEN** 请求未带 `tentative` 参数
- **THEN** 响应只含非 tentative 文章，`tentative_count` SHALL 等于被折叠条数

#### Scenario: 展开待确认

- **WHEN** 请求带 `tentative=include`
- **THEN** 响应含全部可见对文章，tentative 行的 `filtered_tags[].tentative` 为 true，`tentative_count=0`

#### Scenario: 归档视图保留 tentative

- **WHEN** 文章在本版块为 tentative
- **THEN** 归档视图 SHALL 在其所属日分组的「待确认」折叠组内显示该文章，分组头显示待确认计数

#### Scenario: 部分确认的文章

- **WHEN** 文章在本版块存在 confirmed 对
- **THEN** 文章级 `tentative` SHALL 为 false，归档视图按普通行显示
