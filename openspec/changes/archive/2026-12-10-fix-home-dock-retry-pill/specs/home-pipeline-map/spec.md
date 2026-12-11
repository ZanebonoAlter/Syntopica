## MODIFIED Requirements

### Requirement: 前景坞：失败徽章与日报 AI 判定

**引擎卡失败徽章**：终态失败数 > 0 时卡内 SHALL 出现「失败 N + 刷新图标」ghost 重试片，位置在格头右端（卡片右上角），与头像、身份块（卡名 + 模型）同一行中线对齐；重试片 MUST 位于加工线等装饰层之上、命中测试可达（`document.elementFromPoint` 在药丸中心 MUST 命中药丸自身或其子元素），MUST NOT 被 `.engine-line` 一类后序定位兄弟覆盖；加工线、流料片、状态词、计数行等装饰层 MUST `pointer-events: none`。卡内容宽 < 173px 的窄卡 SHALL 在渲染了重试片时隐藏头像、重试片只留「N ⟳」；失败数为三位数时 SHALL 同样只留「N ⟳」；任何宽度下卡名 MUST 完整不省略；`aria-label` 仍为全称；有片时状态词不得与重试片重叠。（失败数 `--color-error-text`）；点击 SHALL 调既有 `POST /{endpoint}/retry` 后重对账快照，在途 `loading` + `disabled`，失败 MUST `useNotify().error(后端文案)` 且数字不回滚；成功 SHALL 用后端响应**顶层** `message`（形如「已重试 N 个失败任务」）提示一次，MUST NOT 静默完成。数字 MUST 直接取队列段的 `failed` 字段，MUST NOT 从脚注文案里解析；段缺失的「没拿到」+「重试」仍是只重读、不调写接口。

**日报 AI 未配**：`data_enrichment_analysis` 与 `data_enrichment_news` 两类能力都无路由或不可达、且 poll 已对账时，④ 阶段态 SHALL 为关注（琥珀浅底 + 竖线 + 阶段名琥珀色）、胶囊「未配 AI」、轨道 40% 不透明、按钮「去配 AI」；该判定 MUST NOT 进入 `stationAlerts()`、MUST NOT 改变顶栏 N。poll 未对账时 MUST NOT 判「未配」。

#### Scenario: 失败徽章真重试

- **GIVEN** `tagging_queue.failed = 13`
- **WHEN** 用户点打标引擎卡的「失败 13 ⟳」重试片
- **THEN** 发出 `POST` 到打标队列的 retry 端点，按钮进入 loading + disabled；成功后按接口响应顶层 `message` 提示「已重试 N 个失败任务」、快照重对账、徽章按新失败数更新或消失；失败时 `useNotify().error` 且徽章仍为「失败 13」

#### Scenario: 药丸不被装饰层遮挡

- **GIVEN** 引擎卡因终态失败渲染了重试药丸
- **WHEN** 用户把指针移到药丸中心并点击
- **THEN** 指针下方的顶层元素是药丸（不是加工线或状态词），点击触发 `POST /retry`；药丸与头像、身份块（卡名 + 模型）垂直中线一致

#### Scenario: 宽卡药丸带全称不挤卡名

- **GIVEN** 卡内容宽 ≥ 173px（1920 双卡布局 ~180px）
- **WHEN** 引擎卡渲染带全称的「失败 5 ⟳」药丸
- **THEN** 头像 / 卡名 / 药丸三列共处一行且互不重叠，卡名「打标引擎」完整不出现省略号（`scrollWidth <= clientWidth`），药丸仍在格头右端、与头像及身份块中线偏差 ≤ 2px

#### Scenario: 窄卡药丸只留数字

- **GIVEN** 卡内容宽 < 173px（1440 双卡布局）
- **WHEN** 引擎卡渲染 `失败 5`
- **THEN** 隐藏头像、药丸显示「5 ⟳」、卡名「打标引擎」完整；点击仍按 `aria-label` 命中同一个重试动作

#### Scenario: 日报 AI 未配按关注铺底

- **GIVEN** `ai_health_routes` 里没有 `data_enrichment_analysis` / `data_enrichment_news`、poll 已对账、今日未到点
- **WHEN** 首页渲染
- **THEN** ④ 格浅琥珀底 + 竖线 + 阶段名琥珀色，胶囊「未配 AI」，轨道 40% 不透明，按钮「去配 AI」；四枚动作均为文字链（关注不拿实底）；顶栏 N 与坞内计数不受影响

## ADDED Requirements

### Requirement: 重试结果的可见反馈

重试接口返回后，前端 SHALL 用接口响应**顶层** `message`（形如「已重试 N 个失败任务」）给一次 success 提示，MUST NOT 静默完成——失败数因再次失败而不变时，用户要能区分「没点动」与「点了又失败」。接口返回 `success: false` 或抛异常时 SHALL 用 `error` 提示。

#### Scenario: 重试后失败数不变

- **GIVEN** 5 条终态失败任务的失败原因是内容级的（模型输出非法 JSON），重试后仍会失败
- **WHEN** 用户点重试片并等待对账
- **THEN** toast 显示「已重试 5 个失败任务」，失败数仍是 5——这是真实结果，不是没点动
