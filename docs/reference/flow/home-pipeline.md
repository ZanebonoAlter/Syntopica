# 首页脉络地图（Home Pipeline）

<!-- doc-impact-applies: front/app/features/home/, backend-go/internal/reader/handler/ | section=业务约束与不变量 -->
> 打开首页先看采集、分析到成稿的十个站；需要读文章或日报时，从地图进阅读层，不换首页地址。
> 原始文章的栏目、列表与正文见 [reading.md](reading.md)；日报内容与生成规则见 [daily-report.md](daily-report.md)。

## 需求说明

桌面 `/` 默认显示临海管线城、顶栏控制条与十个站名。顶栏只有遇到全局问题才显示「今日态势」；某一站出问题，只把该站徽章换成琥珀底，不加符号。默认不铺业务数字，通知只打未读红点。新手指引要手动点开，共 14 步，不用 `driver.js`；Esc、跳过或结束后回到指引按钮。

画布只画场景，文字、徽章与可操作入口都在 DOM。相机可以自由旋转、缩放和平移；场景时刻默认跟本机真实时间走，顶栏可手动开「演示加速」（96 秒一昼夜），拖时间轴即定格、点「现在」回实时。减少动态效果的设置只影响动画，不影响状态和按钮。WebGL 或场景加载失败时，徽章及其入口仍可用；切走浏览器标签页再切回会继续渲染，用户主动暂停的除外。3D 场景随昼夜变色、不跟产品主题；徽章、卡片、顶栏与指引用产品主题；打开阅读层后，阅读层和顶栏跟产品主题。窄于 768px 不加载地图，直接进入单栏阅读，文件夹从抽屉打开。

## 链路设计

```mermaid
flowchart LR
  Init[启动闸已有订阅源与分类] --> Snapshot[首页数据快照]
  Poll[既有轮询：队列、调度、AI 健康、通知] --> Snapshot
  Reads[首屏只读接口与按需读取] --> Snapshot
  Snapshot --> Rules[派生站点诊断、全局态势、头条]
  Rules --> Map[地图 DOM：徽章、顶栏、卡片]
  Map --> Actions[用户点入口：阅读层、功能弹窗或跳转]
```

主环为 ① → ② → ③ → ④ → ⑤ → ⑦ → ⑧ → ⑩ → ⑨ → ①；⑤ → ⑥ 是检索支线。地图不参与真实处理链调度。

| 站 | 看什么、能去哪 |
| --- | --- |
| ① 信源港 | 信源健康、报错原因、入板块率低的源与最近文章。点站先开卡，「阅读全部文章」和「最近文章」进原始文章阅读层；也能从顶栏「文章」直达。 |
| ② 抓取码头 | 近 24 小时各源入库篇数、正文补全状态；待补全数只针对开启自动总结的源。 |
| ③ 打标车间 | 引擎状态、打标队列和完成或失败数，单位是篇。问题从「看队列」或「去配 AI」处理。 |
| ④ 向量炉 | 向量队列、最老待处理任务等，单位是标签。问题从「看队列」或「去配 AI」处理。 |
| ⑤ 标签库 | 近 7 天入板块率、各源分布、辅助标签与复合标签数量、版块挂载分布；挂载数按关系计，可重复。 |
| ⑥ 站内搜索 | 直接开居中弹窗；语义检索不可用时，横幅提示还能搜关键词，并提供「去配 AI」。 |
| ⑦ 版块区 | 只列活跃版块，展示挂载数、关注档位、日报日期与滞后标记，不展示头条。每行可进叙事工坊。 |
| ⑧ 日报社 | 小卡看最近一期覆盖与今日是否出报；完整卡看最多三条头条和近七天缺口。每条头条打开对应版块、对应日期的日报；补填沿用叙事工坊入口。 |
| ⑨ 订阅咨询处 | 直接开居中弹窗，展示待定推荐前 3 条与候选目录规模。目录总数不代表探活结果；发现引擎不可用时给出原因和配置入口。 |
| ⑩ 读者阅览室 | 看最近一期覆盖和页边注；点击直接打开最近一期日报。沿用现有日报阅读界面，不是原始文章流，也不另做简版阅读台。 |

两种桌面阅读层都留在 `/`，保留地图顶栏，各栏独立滚动。原始文章层复用阅读壳的内嵌模式：全部／收藏可与文件夹或订阅源叠加；进文件夹只看它的源，能退回上一级。文章行菜单与正文状态菜单的「重新打标」都由用户主动发起。`/?article=<id>` 仍可打开指定文章；没有 `/articles` 页面。

## 业务约束与不变量

1. **首页不得自动触发抓取、打标、向量化或成稿，只能通过已有入口承接用户主动动作**：浏览地图、开卡和打开阅读层不会代用户发任务；「重新打标」「暂停／恢复分析」沿用现有动作，「生成日报」「补填」只带用户去叙事工坊。**前端按源定时刷源（`useGlobalAutoRefresh`）也已退役**（2026-12-05 用户拍板，见 `reading.md`「刷新订阅源」段）——刷源只由后端 `auto_refresh` 调度器承担，内嵌阅读层不启动前端定时器，列表要拿最新文章靠中栏刷新图标；这是有意拆除而非遗漏，不要「修」回去。
2. **站点问题只标在对应站点，顶栏只显示首个命中的全局问题**：站点可同时告警，AI 不可达不进顶栏；顶栏依次看空库、手动暂停、还没版块、还没成过稿、今天还没日报，没有命中就不占位置。
3. **打标与向量节点停机按 `analysis_paused || !ai_healthy` 判，不能拿诊断归属代替停机判定**：没有手动暂停，不等于引擎能接活。「去配 AI」按能力查路由：没有路由去能力路由；已有路由但不可达去 AI 供应商。首页不改配置。
4. **卡片拿不到的数不列、不填 0、不写占位横线，卡面不得展示字段名、接口名或判据公式**：接口失败时旧值可保留并标过期，没有旧值则省略。首屏 11 个端点全部成功才显示本轮「数据截至」。悬停卡只预览，没有按钮；动作放在完整卡或功能弹窗。
5. **向量队列段缺失不得解释为队列已清空，打标篇数与向量标签数不得相加**：不补 Firecrawl 四态、标签总数、待定推荐总数、探活聚合、上次目录同步时间、worker 池、日报进度或阅读行为时间窗。
6. **入库流量端点用 `articles.created_at`，由 Go 算时间窗且不过滤归档；该例外不能套到存量统计**：旧文刚入库便归档也算进流量；文章总数、未读数与订阅源存量沿用原有过滤。
7. **源归板率缓存不能改变按文章去重、含归档、只允许 7／30／90 天窗口三条口径**：查询仍由 `sourcestats` 唯一实现。按窗口缓存 10 分钟，并发未命中合并，失败不缓存。信源港和标签库共用同一份首页数据。
8. **首页只复用既有 `/api/poll` 轮询，不得新开定时拉取或在首屏拉昂贵详情**：沿用 60 秒最多 4 次的轮询预算；日报缺口、最近文章、待定推荐等到相应卡片或弹窗打开再拉。首页复用启动闸获取的源数据，不用阅读层按分类筛出来的源列表算全站规模。前端 ID 和字段命名只在 API 层或 `useApiStore` 归一。
9. **日报卡的最近一期与今天有无出报要分别判断，不得把出报失败或当日无料猜成具体状态**：最近一期取各版块日报日期最大值；今天有无用当天日报接口。头条取概览现有顺序的前三行，跳过无可用关注度或标题的行；每条保存自己的版块和日报日期。

## 代码入口

- 页面与舞台：`front/app/pages/index.vue`、`front/app/features/home/components/HomeMap.vue`、`front/app/features/home/scene/`（仅地图模式动态加载 three.js；`scene/routes.ts` 是车流与路面箭头共用折线的唯一真源；`scene/clock.ts` 的 live / demo / frozen 三模式决定场景时刻）。
- 数据归一和诊断：`front/app/api/homeMap.ts`、`front/app/features/home/composables/useHomeMapData.ts`、`front/app/features/home/composables/deriveHomeMap.ts`。
- 卡片、弹窗、指引和原始文章阅读：`front/app/features/home/components/` 中的 `HomeStationPanel.vue`、`HomeFunctionDialog.vue`、`HomeTour.vue`、`HomeReadingLayer.vue`；底层阅读壳为 `front/app/features/shell/components/FeedLayoutShell.vue`。
- 日报阅读层：`front/app/features/home/components/HomeDailyReportLayer.vue`，复用 `front/app/features/tags/components/daily-report/DailyReportDeskShell.vue` 与 `front/app/features/tags/components/DailyReportReader.vue`。
- 只读端点：`backend-go/internal/reader/routes.go`、`backend-go/internal/reader/handler/feed_ingest_stats_handler.go`（入库计数）、`backend-go/internal/reader/handler/feed_board_stats_handler.go`（归板率缓存）。入库索引迁移见 [内容表](../database/tables/content.md)的 `articles` 一节。

- 轮询口径：首页只复用 `front/app/composables/usePollBundle.ts`，不新开定时器；其中 embedding 段 `ready` 以**最近一次响应为准**（某次缺该段即回 false，④ 卡队列行如实消失，对齐红线 5「段缺失不得解释为队列已清空」）。

## 变更溯源

| 日期 | 归档位置 | 说明 |
| --- | --- | --- |
| 2026-12-05 | `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/` | 首页 `/` 由三栏文章流改为十站脉络地图（本 flow 首版）：三维海岸城市 + 10 站徽章、hover 预览 / 点位完整卡、⑥⑨ 居中弹窗、① 三栏与 ⑩ 日报两个内嵌阅读层、14 步新手指引；新增 `GET /api/feeds/ingest-stats` 与 `articles.created_at` 索引迁移 `20261205_0001`；前端按源定时刷源退役 |
| 2026-12-06 | `openspec/changes/archive/2026-12-06-fix-home-scene-render-clock-theme/` | 首版遗留四件修正：地面分层改坡带共用采样线 + polygonOffset、道具按面抬升；箭头折线与车流共用 `scene/routes.ts` 并修正朝向；渲染循环拆分主动 / 被动停并补 WebGL 上下文恢复；场景时刻改跟真实时间（live/demo/frozen，演示加速手动开启）；首页 DOM 层接产品主题而 3D 场景仍只随昼夜；相机 near 1→5 |
