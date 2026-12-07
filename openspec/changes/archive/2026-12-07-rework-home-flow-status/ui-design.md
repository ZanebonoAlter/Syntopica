<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: ui-prototype/index.html -->

# rework-home-flow-status · UI 设计契约（minor：复用 / 状态契约）

> 判定规则（通断 / 快慢 / 瑕疵 / 日程四分、阈值表、日报状态机）以 `proposal.md` 与 `design.md` 为准；本文件只管**长什么样、复用什么、怎么验**。版式以 `ui-prototype/` 这版为准，用户 2026-12-06 在对话里确认「通过了」，四个别扭点记在 §复用组件与布局模式「实现注意」。

## 入口与入口变更

- **入口不变**：首页 `/` 的前景坞（`HomeForegroundDock.vue`：四阶段 + 「下一步」）与顶栏控制条（`HomeControlBar.vue`）。无新增路由、无新增弹层或 drawer。
- **前景坞四格内容变更**（结构、尺寸、折叠偏好、串行连线都不变）：
  - ① 文章：大数字「近 24 小时入库 N 篇」+ 源健康点阵（正常 / 报错源）+ 一行元信息 + 动作「读文章 · 未读 N」。
  - ② 打标：两张并排引擎卡（打标引擎 / 向量引擎），卡内 = 模型短名 + 排队数 + 完成数 + 4px 进度；没配 → 虚线空槽 + 「去配 AI」；段缺失 → 「没拿到」+「重试」。
  - ③ 版块：排行榜（前 4 名：名次 / 版块名 / 关注度，行背后按分值的浅底条）+ 档位分布带 + 元信息「活跃 N 个 · 归板率 N%（近 7 天）」。
  - ④ 日报：大字时刻或状态（「21:00 · 还有 N 分」「已出」「生成中」「等队列 · 还剩 N 篇」「没出报」「跑失败」「0 板成稿」）+ 覆盖点阵（N / M 板有报）+ 三节点步骤条（现在 → 出报 → 兜底）。
  - 状态做右上角胶囊（在流 / 关注 / 卡住 / 今晚出报 / 等队列 / 生成中 / 已出）；说明句只在有关注、卡住、日程时出现，固定一行高（超长允许两行，不许省略号截断判定句）。
- **「下一步」区**：唯一主动作只跟卡住走；没有卡住时 reason 写「全线就绪」（零关注）或「没有卡住的阶段」（有关注），动作「读日报」。
- **顶栏**：聚合数量改为「N 处卡住」（只数卡住的阶段 + 链外停摆的 ⑥⑨）；只有关注、没有卡住时显示琥珀「M 处留意」（随原型通过，pinned）。全局问题优先级与动作去向不变。

## 受影响状态

| 格 | loading（首屏未对账 / 骨架） | empty（空库） | error（读取失败 / 段缺失） | success |
| --- | --- | --- | --- | --- |
| ① 文章 | 骨架（`AppSkeleton`） | 胶囊「等首批」+「还没有订阅源」+ 动作「去添加订阅源」；不画点阵 | 胶囊「读取失败」；不画点阵、不写占位；底部仍是本格常规动作「读文章」，不另放「重试」 | 在流 / 关注（「N 个源报错，超过一半」）/ 卡住（「自动刷新没在跑」「全部源都报错」） |
| ② 打标 | 两张卡骨架 | 卡照常显示引擎 chip（配置是事实），卡内主数字区写「等文章进来」 | 向量段缺失 → 向量卡「没拿到」+「重试」；打标段缺失同理；格底部仍是「看队列」，不另放「重试」 | 引擎在跑 / 在消化 / 卡住（连不上 / 没配 / 已暂停，徽标在卡右上角） |
| ③ 版块 | 排行榜骨架 | 胶囊「还没有版块」+「第一批标签打出来后才会有版块」；不画排行榜与分布带 | 胶囊「读取失败」；底部仍是「选叙事工坊」，不另放「重试」 | 「今日最热」+ 排行榜 + 分布带 |
| ④ 日报 | 骨架 | 胶囊「还没出过报」+「有版块、有日报后这里显示进度」；不画点阵与步骤条 | 胶囊「读取失败」；不画占位条；底部仍是「读最近一期」（有往期时），不另放「重试」 | 日程句 / 事实句 / 卡住（跑失败、该出没出） |
| 下一步 | 骨架 | 「还没有订阅源 · 去添加订阅源」 | 「读取失败 · 重试」——全坞唯一的读取重试入口在下一步（spec「读取失败不显示就绪」：阶段不另放「重试」，例外只有队列段缺失的引擎卡） | 按卡住 / 关注 / 正常给 |
| 顶栏 | 不显示「全线正常」 | 全局问题「空库…」+「去添加订阅源」 | 不报全线正常，「读取失败」 | 全局问题 ＞「N 处卡住」＞「M 处留意」＞ 全线正常 |

读取失败的恢复路径：格内「重试」与「下一步」的「重试」都只触发一次既有 poll 对账重拉（不新开定时器），成功后回到 success。

## 复用组件与布局模式

- **layout mode**：`workspace`（画布铺满、页面不滚动），沿用 `/` 脉络地图的登记例外。前景坞自由宽度沿用上一版契约：展开 208px、折叠 52px、四阶段等宽（每段 min 240px）+「下一步」区 280px、视口 <1240px 坞内单行横向滚动。目标视口 1440×900、1920×1080；`<768px` 回落阅读壳（不在本 change）。
- **四格骨架**（版式定稿）：头部一行（左标题、右状态胶囊）→ 可选说明句一行（12px，占位固定）→ 主视觉区 96px 且四格顶边对齐 → 元信息一行（11px，不折行）→ 动作行贴底。主数字 28–32px 粗体、`font-variant-numeric: tabular-nums`；任何文字不折行，模型名超长用省略号 + 完整名进 `aria-label` 与自绘提示（不用原生 `title`）。

| 用途 | 复用 / 新增 |
| --- | --- |
| 顶栏聚合数量、下一步主动作、格内动作、没配引擎时的「去配 AI」 | `AppButton` |
| 四格与顶栏骨架 | `AppSkeleton` |
| 引擎卡底部 4px 进度（两段：今日完成 + 排队中） | **新增 `AppProgress`**（包 Nuxt UI `Progress`，按 `code-style.md` §12 新增控件三步，登记进 `theming.md` 统一组件表；`role="progressbar"` 带可读名与现在值 / 最大值；减少动态效果下无过渡动画） |
| 源健康点阵、覆盖点阵、排行榜、档位分布带、三节点步骤条、引擎卡 | 首页 feature-local 展示组件（放 `features/home/components/`），不是通用控件；颜色只用 `main.css` 语义 token，档位色沿用标签控制台雷达的档位色（design 阶段核对 token 名） |
| 悬浮提示 | `AppTooltip` |
| 站点卡 / 徽章 / 队列 drawer | 沿用 `HomeStationPanel` / `HomeBadgesLayer` / 既有 420px 队列 drawer，只改内容与态 |

**实现注意**（用户 2026-12-06 看原型后点名，原型里还别扭、实现时必须改）：

1. ③ 档位分布带：数字不塞进 8px 带里，写在带上方「关注 N · 常温 M」。
2. 说明句过长（如「卡住：过了兜底时刻（23:30）还没出报，调度器没在跑」）：占位固定两行高，不许省略号截断判定句。
3. 窄屏（<1240px 横向滚动模式）：每格仍保持 min 240px，元信息不整段隐藏——**脚注动作（「重试」「N 个源报错 →」）必须保留**，只删纯说明字（② 只删「终态失败」，留「4 篇打标 · 重试」「1 个标签向量 · 重试」，MUST NOT 删到只剩两个没有对象的「重试」；① 整条删「自动刷新 HH:MM」且行首不留分隔符）；动作行永远可见。
4. 引擎卡：大数字与单位同行「0 排队」「42 排队」，下一行「375 完成 · 今日」；模型短名先用满卡宽再省略。

主色：进度与点阵的「正常 / 完成」段用 `--color-info`（随原型通过）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 每格只有一个动作；整条坞唯一主动作在「下一步」，只跟卡住走 | panel | 格内出现第二个按钮；没配引擎时「去配 AI」是替换该引擎卡而非追加 | pinned |
| D2 | 瑕疵脚注是跳转链接（「N 个源报错 →」去订阅源设置、「重试」去队列 drawer），不弹层 | page | 脚注做成弹窗或二次确认 | pinned |
| D3 | 状态胶囊不可点，只有动作可点 | panel | 胶囊做成按钮或带 hover 反馈 | pinned |
| D4 | 「看队列」沿用首页内 420px 右侧 drawer（`autoRefresh=false`），不跳设置页 | drawer | 跳 `/settings` 队列页；drawer 内自动刷新 | pinned |
| D5 | 读取失败的就地「重试」只触发一次既有 poll 对账重拉 | panel | 新开定时器、整页刷新、自动重试 | pinned |
| D6 | 图表全部自绘（点阵 / 排行榜 / 步骤条 / `AppProgress`），不引图表库 | panel | 引入 ECharts / Chart.js / Unovis 等依赖 | pinned |
| D7 | 「M 处留意」只在有关注、无卡住时出现；关注不计入「N 处卡住」 | panel | 把关注算进卡住数；关注拿走唯一主动作 | pinned（变更来源：用户 2026-12-06 原型通过） |
| D8 | 「下一步」按钮跟卡住的原因分流：引擎**没配** → 跳转型「去配 AI」直达配置；引擎**连不上 / 已暂停** → 就地型「处理打标」，相机去出问题的引擎所在站；面板底部动作按告警去向（S3「去供应商」/ S4「去配 AI」）；读取失败（unknown）不铺错误底，胶囊中性「读取失败」+ 重试 | panel | 下一步一律写「处理打标」；unknown 阶段铺错误底 | pinned（变更来源：原型 S3 / S4 / S7 + 2026-12-06 实现期裁定） |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 近 24 小时入库 | api /api/feeds/ingest-stats?hours=24 | `total`；文案 MUST 写「近 24 小时」，不写「今日」 |
| 源正常 / 报错数 | 表 feeds.refresh_status | 启动闸拿到的 `apiStore.feeds` 按状态计数；粘滞标记，无时长，分不清「刚失败」与「死了一周」 |
| 自动刷新最近一跑 | api /api/poll → data.schedulers[auto_refresh] | `last_run_summary.started_at` / `scanned_feeds` / `status` |
| 未读数 | api /api/articles/stats | `unread` |
| 打标队列（排队 / 在岗 / 今日完成 / 终态失败） | api /api/poll → data.tag_queue | 单位篇；`failed` 是近 30 天终态，只能当脚注 |
| 向量队列 | api /api/poll → data.embedding_queue | 单位标签；段缺失 = 没拿到，不画、不填 0 |
| 引擎模型名与可达性 | api /api/poll → ai_health_routes | `primary_model` / `vendor` / `reachable`，配置上的主模型；「没配」= 无该 capability 路由 |
| 版块关注度与档位 | api /api/semantic-boards/overview | `attention`；档位派生 ≥14.5 热点 / ≥2.3 关注 / 其余常温 |
| 活跃版块数 | api /api/semantic-boards?status=active | 计数 |
| 归板率 | api /api/feeds/board-hit-stats?window=7 | 派生 ΣinBoard / Σarticles |
| 日报最近一期 / 覆盖 | api /api/semantic-boards/overview | 各板 `report_date` 最大值；等于最近一期的板数 / 板总数 |
| 日报今天是否出报 | api /api/daily-reports/today | 有无行 |
| 日报出报时刻 / 兜底 / 下次执行 / 是否在跑 / 上次结果 | api /api/poll → data.schedulers[daily_report] | `schedule_time` / `schedule_deadline` / `next_run` / `is_executing` / `last_run_summary` / `database_state.last_error`——本 change 放开归一（现在被裁掉） |
| 现在 | api /api/poll → server_time | 步骤条游标与「还有 N 分」的基准 |
| 还有 N 分 | 派生 next_run − server_time | 下一拍 poll 重算，不另起定时器 |

## Prototype

- 文件：`ui-prototype/index.html`（单文件可点原型，夹具内联，file:// 直开）、`ui-prototype/fixture.json`、`ui-prototype/datamap.md`（主线程写的数据地图）、`ui-prototype/README.md`（打开方式、场景索引、待确认记录）、`ui-prototype/states/`（13 张整图）与 `ui-prototype/states/strips/`（13 张「顶栏 + 坞」拼条）。
- 场景：S0 加载 / S1 正常（2026-12-06 20:25 本机真实快照）/ S2 源报错过半（关注）/ S3 向量引擎连不上（卡住）/ S4 没配向量引擎 / S5 日报等队列 / S6 过兜底没出报 / S7 向量段读取失败 / S8 空库；另有深色主题、折叠态、1240、1920 各一张。S2 起为示例态，控制条有「示例数据」小标。
- 审批：minor 不设审批门；用户 2026-12-06 在对话里看过 `states/strips/` 后确认「通过了」，§复用组件与布局模式「实现注意」四条为附带条件。

## 验收映射

| 契约 | 验证 |
| --- | --- |
| 四分法判定、阈值、日报状态机、下一步与聚合数量 | `front/app/features/home/composables/deriveHomeMap.test.ts`（重写） |
| poll 字段放开归一（`next_run` / `last_run_summary` / `database_state.last_error`）与「没配 / 连不上」拆分 | `front/app/features/home/composables/useHomeMapData.test.ts` |
| 四格骨架、状态胶囊、引擎卡、点阵、排行榜、步骤条、折叠摘要条、下一步唯一主动作 | `front/app/features/home/components/HomeForegroundDock.test.ts`（重写） |
| 顶栏「N 处卡住」「M 处留意」三态互斥 | `front/app/features/home/components/HomeControlBar.test.ts` |
| 徽章两级样式不变、只跟卡住 / 关注 | `front/app/features/home/components/HomeBadgesLayer.test.ts` |
| 站点卡状态句跟随新判定、「没配」与「连不上」分开 | `front/app/features/home/components/HomeStationPanel.test.ts` |
| `AppProgress` 四态与可访问名 | `front/app/components/ui/AppProgress.test.ts`（新增）+ `front/app/components/ui/primitives-contract.test.ts` 基线只减不增 |
| 版式：1440×900 / 1920×1080 双主题、1240 横向滚动下脚注动作仍在、文字无折行 | agent-browser 截图对照 `ui-prototype/states/strips/`，在 `ui-verification/report.md` 建账 |
