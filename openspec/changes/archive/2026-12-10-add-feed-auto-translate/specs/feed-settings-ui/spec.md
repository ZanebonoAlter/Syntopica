# Delta Spec：feed-settings-ui（自动翻译 toggle）

## ADDED Requirements

### Requirement: 订阅源详情展示自动翻译 toggle

订阅源设置 SHALL 在订阅源详情编辑区现有的处理开关组（AI 总结、刷新后自动总结、全文抓取、AI 打标签、AI 生成检测）末尾新增「自动翻译」开关，字段为 `auto_translate`，默认关闭，入口只在此处。该开关 MUST 复用既有行内 toggle 与受控即时保存：变更 SHALL 通过现有 feed 部分更新接口持久化，保存成功后开关才翻转，保存失败开关保持原状态并提示，刷新或重开设置后状态保持。该开关只控制是否对该 feed 之后入队的文章自动翻译，MUST NOT 改变其它处理开关的既有语义。

#### Scenario: 切换开关即时保存并保持

- **WHEN** 用户在某 feed 详情里打开或关闭「自动翻译」
- **THEN** 界面即时保存（经既有 feed 更新接口提交 `auto_translate` 字段），成功后开关翻转，刷新或重开设置仍显示该状态

#### Scenario: 默认关闭且关闭不产生翻译

- **WHEN** 新建 feed，或用户从未改动该开关
- **THEN** 自动翻译为关闭，且关闭状态下不为该 feed 自动入队翻译

#### Scenario: 保存失败保持原状态

- **WHEN** 开关切换后保存请求失败
- **THEN** 开关保持切换前的状态并显示错误提示，不出现界面显示已开启但服务端未保存的不一致
