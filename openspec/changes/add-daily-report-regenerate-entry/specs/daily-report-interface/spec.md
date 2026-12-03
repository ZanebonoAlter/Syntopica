## ADDED Requirements

### Requirement: 阅读页重生成当前日报日期

日报阅读页（`/tags/<boardId>/<date>` 及浮层阅读形态）在**该日日报已存在**时 SHALL 提供「重新生成这天」入口，作用域固定为当前板块 + 当前展示的日报日期（取自 `GET /daily-reports/:id` 的 `period_date`，SHALL NOT 取页面初始 URL 日期或客户端今天）。当天无日报时 SHALL NOT 显示该入口（沿用既有空态生成按钮）。

点击入口 SHALL 先弹危险样式二次确认，说明「既有章节与线索将被整份重写、页边注与人工锚定可能错位」；取消 SHALL NOT 发起任何请求。确认后 SHALL 调用 `POST /api/daily-reports/generate {date, board_id}`，按钮进入 pending 态且不可重复点击。

入口的可选日期下限 SHALL 取自服务端重建窗口（`GET /daily-reports/gaps` 响应的 `retention_days`），前端 SHALL NOT 硬编码 7 天；窗口下界早于当前展示日期的场景 SHALL 在触发前明确拒绝或提示，SHALL NOT 发起必然被服务端拒绝的请求。

#### Scenario: 已出日报的页面出现重生成入口

- **GIVEN** 12-01 的板块日报已生成，用户正在阅读该日报
- **WHEN** 页面渲染完成
- **THEN** 导航条 SHALL 显示「重新生成这天」按钮，且按钮的请求参数为 `{date: "12-01", board_id: 当前板块}`

#### Scenario: 空态不显示重生成入口

- **GIVEN** 12-01 的板块日报尚不存在
- **WHEN** 用户打开该日阅读页
- **THEN** 页面 SHALL 只显示既有「生成这一天」，SHALL NOT 显示「重新生成这天」

#### Scenario: 取消确认不发请求

- **GIVEN** 用户点击「重新生成这天」
- **WHEN** 在二次确认弹窗中取消
- **THEN** SHALL NOT 发起 `POST /api/daily-reports/generate`，既有日报保持不变

#### Scenario: 确认后整份覆盖并以当期日期为参数

- **GIVEN** 用户正在阅读 12-01 的日报，且在页面内已向前翻到 11-28 再翻回 12-01
- **WHEN** 确认重生成
- **THEN** 请求日期 SHALL 为当前渲染报告的 `period_date`（12-01），SHALL NOT 使用 URL 初始日期或客户端今天

#### Scenario: 重建完成后就地刷新

- **GIVEN** 重生成请求已被受理
- **WHEN** 该 `job_id` 的终态事件到达
- **THEN** 阅读页 SHALL 重新加载当前日报正文与页边注，SHALL NOT 要求用户手动刷新浏览器

### Requirement: 控制台按选中日期生成日报

板块控制台打开既有「生成日报」对话框时 SHALL 预填当前选中的日期与当前板块（本次之前默认 `todayKey()` + 全部板块）。对话框的日期输入 SHALL 以服务端重建窗口下界作为 `min`，超窗日期 SHALL 不可选，并 SHALL 给出「标签边已按窗口回收」的可读说明；若用户仍提交而被服务端拒绝，SHALL 原样展示服务端拒绝文案。

对话框在目标日期已有日报时 SHALL 在提交前说明这是整份覆盖（可复用既有确认弹窗），SHALL NOT 静默覆盖。

#### Scenario: 选中历史日期后打开对话框

- **GIVEN** 用户在板块矩阵中选中 12-01
- **WHEN** 打开「生成日报」对话框
- **THEN** 日期 SHALL 预填为 12-01，板块 SHALL 预选为当前板块

#### Scenario: 超窗日期不可选

- **GIVEN** 重建窗口为 7 天，今天是 12-02
- **WHEN** 用户尝试选择 11-20
- **THEN** 日期输入 SHALL 不接受该日期（或提交按钮禁用），并 SHALL 说明窗口下界原因

#### Scenario: 已有日报的目标日期需先确认覆盖

- **GIVEN** 12-01 的当前板块日报已存在
- **WHEN** 在控制台对话框中对 12-01 点击「开始生成」
- **THEN** SHALL 先弹危险确认说明整份覆盖与批注风险，确认后才发起请求

#### Scenario: 全部板块批量提交同样需要确认

- **GIVEN** 控制台对话框的板块作用域为「全部板块」，目标日期为 12-01
- **WHEN** 点击「开始生成」
- **THEN** SHALL 先弹批量危险确认（标题含「全部板块」、说明将重建该日期全部板块日报），取消 SHALL NOT 发起请求；批量场景 SHALL NOT 逐板块发查询请求判定是否已有日报

## MODIFIED Requirements

### Requirement: 重新生成今日日报的二次确认

<!-- from: radar-pipeline-status (2026-10-31 add-radar-pipeline-status)；本 change 泛化为「指定日期」 -->

当入口按钮处于「重新生成」语义（目标日期已有该板块日报）时，用户在板块勾选清单中确认替换后，系统 SHALL 再弹一次确认（复用全局确认弹窗，危险样式），说明既有日报的章节与线索将被重写、页边注与人工锚定可能错位。用户取消时 SHALL NOT 发起任何生成请求；用户确认后才 SHALL 发起重新生成。

该二次确认 SHALL 同时适用于目标日期为**今天**（雷达管线状态块）与**窗口内历史日期**（日报阅读页、控制台生成对话框）的重生成入口；三种入口的确认文案 SHALL 表达同一组风险（整份覆盖、批注/锚定错位），SHALL NOT 出现「历史日期无需确认」的例外。

#### Scenario: 取消确认不发起生成

- **GIVEN** 今日日报已出，用户展开勾选清单并点击确认替换
- **WHEN** 在二次确认弹窗中取消
- **THEN** SHALL NOT 发起生成请求，既有日报保持不变

#### Scenario: 确认后才发起重新生成

- **GIVEN** 同上
- **WHEN** 在二次确认弹窗中确认
- **THEN** 发起重新生成请求，按钮进入进度态

#### Scenario: 首次生成不需要二次确认

- **GIVEN** 今日日报尚未生成（按钮为「立即生成今日日报」）
- **WHEN** 用户在勾选清单中确认
- **THEN** 直接发起生成，SHALL NOT 弹出二次确认

#### Scenario: 历史日期重生成同样需要二次确认

- **GIVEN** 12-01 的板块日报已存在，用户在阅读页点击「重新生成这天」
- **WHEN** 确认框弹出
- **THEN** 文案 SHALL 说明整份覆盖与批注可能错位；取消 SHALL NOT 发请求，确认后才 SHALL 发起重建
