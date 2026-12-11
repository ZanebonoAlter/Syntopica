# §9 聚焦 review（任务 9.1）· 2026-12-05

> 审查范围：制品（`panel-data-binding.md` / 5 份 delta spec / `tasks.md` / `intent.md`）+ 批次 A–G 全部实现 diff。
> 实测：后端 `go test -short ./internal/reader/handler -run 'IngestStats|BoardHitStats'` ✅、`go test ./internal/platform/database -run ArticlesCreatedAt` ✅（含 Docker 事务外用例）、`go vet` ✅；前端单文件 `HomeMap`(11) / `HomeStationPanel`(8) / `HomeReadingLayer`(9) / `useHomeMapData`(18) / `deriveHomeMap`(24) / `HomeDailyReportLayer.integration`(5) / `HomeFunctionDialog`(4) / `FeedLayoutShell`(13) / `DailyReportDeskShell`(9) / `primitives-contract`(19) 全绿。
> 没跑：`pnpm build`、全量单测、UI 走查（11.4 / 13.8 另行）。只读结论里没实测的都标了「未实测」。

### R-1 2026-12-05【High】首页改版后前端「自动刷新源 + 刷完重取列表」整条能力静默消失，且没见决策记录
- **状态**：已采纳（用户 2026-12-05 拍板：认定退役。前端定时刷源不再在内嵌阅读层启用，靠后端 auto_refresh + 列表头刷新图标）
- **位置**：`front/app/features/shell/components/FeedLayoutShell.vue:54`、`front/app/features/home/components/HomeReadingLayer.vue:38`、`docs/reference/flow/reading.md:79`
- **问题**：改版前 `/` 就是 `FeedLayoutShell`，挂载时调 `useGlobalAutoRefresh({ onFeedRefreshed: refreshCurrentPage })`——前端按每个源的 `refresh_interval` 定时刷源，刷完自动重取当前列表。改版后：① 内嵌阅读层走 `embedded`，这一行被 `if (!props.embedded)` 跳过；② 非 embedded 的 `FeedLayoutShell` 全仓已无生产调用方（唯一使用方是 `HomeReadingLayer`，带 `embedded`）。结果：**前端定时刷源 + 刷完自动重取列表这条链在生产里死透了**，而 spec 写的是「三栏阅读的既有能力零损失」，`tasks.md` 也没有「主动退役」的记录。后端 `auto_refresh` 调度器（60s）仍在刷源，所以数据管线没断，但用户停在阅读层时列表不会再自己更新，得手点刷新图标。
- **证据**：`grep -rn "useGlobalAutoRefresh(" front/app` 只有 `FeedLayoutShell.vue:54`（带 `!embedded` 守卫）和 `useGlobalSettings.ts:83`（只 `updateFeedRefresh`，不启动）；`grep -rn FeedLayoutShell front/app` 非 embedded 零调用方。`reading.md:79` 写「自动刷新只适用于非内嵌阅读壳」——这句描述的是一条已经没人走的路径。
- **建议**：主线程二选一并留痕：(a) 认定为主动退役——`reading.md:79` 改成「首页内嵌层不再前端定时刷源，靠后端 `auto_refresh` + 列表头刷新图标」，完工汇报「部署后影响」加一条，并在二期清掉非 embedded 分支与 `useGlobalAutoRefresh` 的启动点；(b) 认定为遗漏——给 embedded 分支接回 `onFeedRefreshed`（注意这与首页红线 1「不自动触发抓取」的边界要写清：前端定时刷源本身就是一种自动抓取）。我倾向 (a)，但这是产品决定，不该由实现顺手定。

### R-2 2026-12-05【Medium】spec「渲染栈」仍写「正交投影」，实现是 PerspectiveCamera，归档会把假话同步进主 spec
- **状态**：已修复（spec「渲染栈」改为透视相机 PerspectiveCamera）
- **位置**：`openspec/changes/add-home-pipeline-status-page/specs/home-pipeline-map/spec.md:15` ↔ `front/app/features/home/scene/buildCity.ts:109`
- **问题**：spec 原文「渲染 SHALL 用 three.js 正交投影」；实现 `new T.PerspectiveCamera(fovForAspect(1), 1, 1, 2600)`。`tasks.md` 3.2 记了「用户已拍板：spec『正交投影』一句作废」，但 spec 文本没改。`openspec archive` 会把这句原样合进 `openspec/specs/home-pipeline-map/spec.md`，以后按 spec 验收的人必红。
- **证据**：`grep -n 正交投影 specs/home-pipeline-map/spec.md` → 15 行；`grep -n PerspectiveCamera scene/*.ts` → `buildCity.ts:109`。
- **建议**：改 spec 那一句为「透视相机（`PerspectiveCamera`，视角随宽高比自适应）」，不要留「实现时核」。

### R-3 2026-12-05【Medium】`useHomeScene.onFrame / onStationPick` 的取消函数在场景 boot 之后失效，回调退订不掉
- **状态**：已修复（Map 记活运行时取消句柄，attach/detach 成对；补 boot 前订阅后退订用例）
- **位置**：`front/app/features/home/scene/useHomeScene.ts:183`、`:194`、`:87-90`
- **问题**：订阅时若运行时还没建好（three 动态 import 没回来），`off` 被定成空函数；之后 `attachCallbacks()` 把 `frameCbs` 里的回调挂到运行时，但消费者手里那个取消函数仍然是空的——调用它只从 `frameCbs` 删掉，运行时里的订阅还在，每帧继续跑，直到整个场景销毁。触发路径：three 还在加载时（首帧约几百毫秒到一秒）点开某站完整卡或点「新手指引」，再关掉。影响有界（回调开头 `card.value` 为 null 就 return），但这是资源管理的正确性 bug，以后谁在回调里放重一点的活就会显形。
- **证据**：
  ```ts
  // useHomeScene.ts:183
  const off = runtime ? runtime.onFrame(cb) : () => {}   // boot 前订阅 → off 永远是空函数
  // useHomeScene.ts:88
  for (const cb of frameCbs) runtimeUnsubs.push(rt.onFrame(cb))  // boot 后挂到运行时，取消句柄没交回消费者
  ```
- **建议**：用 `Map<cb, () => void>` 记每个回调「当前活的运行时取消句柄」，`attachCallbacks` 写入、`detachCallbacks` 清空；`onFrame` 返回的取消函数 = 从 `frameCbs` 删 + 调用该 Map 里的句柄（有则调）。补一条单测：boot 前订阅、`vi.dynamicImportSettled()` 后取消，断言运行时 `frameCallbacks` 为空。

### R-4 2026-12-05【Medium】`usePollBundle` 的改动超出「纯增量」：embedding 段 ready 的语义从「曾经拿到过」变成「上一次响应里有」
- **状态**：已采纳（保留新语义并在 tasks 4.3 与 flow/home-pipeline.md 登记：ready 以最近一次响应为准）
- **位置**：`front/app/composables/usePollBundle.ts:184`
- **问题**：`tasks.md` 4.3 对这个文件的授权是「允许纯增量：加一个可选字段（1 行 + 类型），不得改其它对账逻辑」。实际 diff 除了加 `oldestPendingAgeSeconds` 一行，还把 `s.embeddingQueueReady.value = true` 从 `if (embedding_queue)` 块里挪了出来，改成 `Boolean(response.data.embedding_queue)`。行为差别：以前 ready 一旦 true 不再回 false；现在某次 poll 响应缺 `embedding_queue` 段就立刻回 false，④ 卡的队列行会当场消失。新语义其实更贴「段缺失不断言已清空」，但它是共享 composable 的语义变更，没在 tasks / flow 里登记。
- **证据**：`git diff front/app/composables/usePollBundle.ts` 第 184 行（见上）；`useEmbeddingQueueProgress.ts` 的 `EmbeddingQueueProgressState` 是设置页队列芯片也在用的类型。
- **建议**：要么回退那一行（保持纯增量），要么在 `tasks.md` 4.3 和 `flow/home-pipeline.md` 写明「ready 口径改为上次响应为准」并补一条 `usePollBundle` 单测（两次 reconcile，第二次缺段 → ready=false）。

### R-5 2026-12-05【Medium】完整卡一进 compact 态就把全部动作按钮一起藏掉，小桌面窗口下 ③④⑨ 的「去配 AI」入口会消失
- **状态**：已修复（compact=1 保留首条告警动作，compact=2 才全藏；补两条用例 + 768×600/500/420 实机）
- **位置**：`front/app/features/home/components/HomeStationPanel.vue:169-170`、`:209-212`
- **问题**：放不下时 `compact` 置 1 或 2，`full` 变 false，而模板里 `去配 AI / 看队列 / 看信源 / 阅读全部文章 / 进详情` 全部包在 `<template v-if="full">` 里。spec 允许「仍放不下则收成小卡或跳过副行」，但另一条 Requirement 写的是「每个出问题的站都有对应动作」。顶栏没有「去配 AI」，所以窗口矮一点（比如 768×600、或者顶栏换行变高）的用户在地图上就找不到修 AI 的入口了。
- **证据**：`HomeStationPanel.vue:209` `<template v-if="full">` 包住 `station-panel__actions`；`:169-170` 置 compact 的两行。
- **建议**：compact=1 时保留首条告警动作（`actions[0]`），只藏明细块；compact=2 才全藏。顺手在 `HomeStationPanel.test.ts` 加一条「compact=1 仍有按钮」。

### R-6 2026-12-05【Low】hover 小卡多了一行「数据截至」，超出 spec 列的四项内容；对应测试断言是空转
- **状态**：已修复（footer 加 full 条件；preview 夹具补非空 dataAsOf 后断言 hover 不出）
- **位置**：`front/app/features/home/components/HomeStationPanel.vue:304`、`HomeStationPanel.test.ts:125`
- **问题**：spec「hover 小卡是纯预览」写死内容 = 状态标 + 主数字 + ≤3 副行（+ 因果句）。模板的 footer 条件是 `asOf && !stale && compact !== 2`，没区分 preview / full，生产里有 `dataAsOf` 时 hover 卡底部会多一行。测试 `expect(preview.text()).not.toContain('数据截至')` 之所以过，是因为夹具 `dataAsOf` 为 null——它断言的是夹具，不是规则。
- **证据**：见上两处；`panel-data-binding.md` 决定 25「完整卡……卡底只留一行『数据截至 …』」说的是完整卡。
- **建议**：footer 加 `full` 条件；测试夹具给 `dataAsOf` 再断言 hover 不出、完整卡出。

### R-7 2026-12-05【Low】组件层散落 3 处字符串 id → 数字的转换，碰了 reading 红线 1 的边
- **状态**：已采纳（登记为既有数字 id 接口边界例外，见 tasks 4.3；api/dailyReports.ts 归另一 change，合入后再放宽）
- **位置**：`front/app/pages/index.vue:61-63`、`front/app/features/home/components/HomeDailyReportLayer.vue:48`、`front/app/features/articles/components/ArticleCardView.vue:71`
- **问题**：`Number(target.boardId)` / `Number(first.boardId)` / `retagArticle(Number(props.article.id))` 都在组件层做 id 转换。理由能理解——`DailyReportDeskShell` 的 `boardId: number`、`getBoardDailyReports(number)`、`retagArticle(number)` 是既有数字 id 接口，`pages/tags/[boardId]/[date].vue` 原本也是 `Number(route.params)`。但红线原文是「转换只在 API 模块 / useApiStore，组件层不得散落映射」，这里是三处。
- **证据**：见位置三行。
- **建议**：`retagArticle` 与 `getBoardDailyReports` 的入参放宽为 `string | number`、在 `api/` 内 `Number()`（`dailyReports.ts` 归别的 change，等它合入后补）；`HomeDailyReportLayer` 内部统一收字符串、只在调 API 那一刻转。做不到就 tasks 里登记为例外。

### R-8 2026-12-05【Low】时间轴拖到最右端（24 时）会回绕成 0，滑块从右跳回左
- **状态**：已修复（滑杆最右停在 23.99 显示 24:00，不回绕）
- **位置**：`front/app/features/home/components/HomeControlBar.vue:79`、`front/app/features/home/scene/clock.ts:12-14`
- **问题**：`AppRangeInput` 的 `max=24`，拖到底触发 `setClockHour(clock, 24)` → `wrapHour` 得 0 → `hour` ref 镜像成 0 → 滑块瞬间跳到最左。播放中不会碰到（恒在 [0,24)），只有手拖到尽头才出现。
- **证据**：`wrapHour(24) === 0`；`useHomeScene.ts` `watch(hour)` → `setClockHour` → `mirror()`。
- **建议**：滑杆 `max` 改 23.99，或 `setHour` 入口对 24 做一次 `Math.nextDown` / 钳到 23.99。

### R-9 2026-12-05【Low】打开 ⑩ 或顶栏「看日报」时又请求一次 `/semantic-boards/overview`，快照里明明已有
- **状态**：已修复（入口直接传快照 latestReportDate，缺数据才让日报层兜底）
- **位置**：`front/app/features/home/components/HomeDailyReportLayer.vue:43`
- **问题**：`openStation(10)` 和「看日报」都 `emit('open-daily-report', {})`，`resolveTarget({})` 走 `getOverview()` 重拉。首页数据层首屏已经拉过 overview，`derived.latestReportDate` 就是最大日报日期。多一次 60–100ms / 10KB 的请求，和 spec「⑦⑧⑩ 共用一份」的措辞不一致。
- **证据**：`HomeMap.vue:120` `case 10: emit('open-daily-report', {})`；`index.vue` `runStatusAction('view_report')` 同样传空。
- **建议**：`HomeMap` 在这两处直接传 `{ date: derived.latestReportDate }`（`resolveTarget` 的「只给日期」分支会取该期第一板，正好是现有行为），`getOverview` 分支留作兜底。

### R-10 2026-12-05【Low】`HomeMapSnapshot.dataAsOf` 的注释与实现口径对不上
- **状态**：已修复（dataAsOf 注释与严格口径对齐）
- **位置**：`front/app/api/normalizers/homeMap.ts:362` ↔ `front/app/features/home/composables/useHomeMapData.ts:234`
- **问题**：类型注释写「本轮至少一个端点成功且没有任何一段沿用旧值才刷新」；实现是「11 个端点本轮全部成功才刷新」。两者在正常情况下等价，但注释会让人以为「部分成功 + 无旧值」也算，读代码的人会误判。
- **证据**：见两处。
- **建议**：把注释改成和 `useHomeMapData.ts` 头注释一样的「11 个首屏端点本轮全部成功才刷新」。

### R-11 2026-12-05【Low】`useHomeScene` 的 `lateWatchers` 只在 `destroy()` 清，容器反复卸载重挂会累积并指向已销毁的运行时
- **状态**：已修复（teardownRuntime 同时停并清空 lateWatchers）
- **位置**：`front/app/features/home/scene/useHomeScene.ts:121`、`:99-105`、`:157-161`
- **问题**：每次 `boot()` 成功都 `lateWatchers.push(watch(...))`，闭包抓的是那一次的 `rt`；`teardownRuntime()`（容器卸载）不清它们。窗口宽窄来回切几次就有几个陈旧 watcher，各自对一个已 `dispose()` 的运行时调 `setSpaceHotkey`（目前只是赋个布尔值，无害，但脏）。
- **证据**：见行号。
- **建议**：`teardownRuntime()` 里一并停掉 `lateWatchers`。

### R-12 2026-12-05【Low】首屏 11 个端点还没回来时点站，完整卡是「空壳」没有加载态
- **状态**：已修复（完整卡缺数且首屏读取中只显示「还在取…」，无占位符无假数字）
- **位置**：`front/app/features/home/composables/useHomeMapData.ts:160`（`loading` 没被任何组件消费）、`HomeStationPanel.vue` 模板
- **问题**：首拉最慢的是 `board-hit-stats` 首次 miss（实测 1.17s）和 `content-completion/overview`（0.45s）。这段时间点开 ② 或 ⑤，看到的是标题 + 状态 chip、没有主数字也没有任何「读取中」提示，像坏了。spec 只规定了失败态（不列），没规定加载态，但 UI 验收的四态里有「加载」。
- **证据**：`grep -rn "data.loading\|:loading" HomeMap.vue HomeStationPanel.vue` 零命中。
- **建议**：`HomeMap` 把 `data.loading` 传给面板，`snapshot` 相关段为 null 且 loading 时主数字位置出一行「读取中…」（不放占位横线）。

### R-13 2026-12-05【Low】晦涩处缺「为什么」：面板的 `compact` 三态、`placementSignature`、un-compact 复核、`MAX_SHIFT=96`、fit / place 分工都没写
- **状态**：已修复（compact 退路 / placementSignature 防震荡 / 外壳裁切+内层滚动的 Chromium 成因均已注明）
- **位置**：`front/app/features/home/components/HomeStationPanel.vue:130-171`、`front/app/features/home/components/homeStationPlacement.ts:1-5`、`:67`
- **问题**：brief 点名要看的两处——`homeStationPlacement` 两个函数的分工（`fit` = 给完整卡算「可用高度预算」、允许内滚；`place` = 给 hover 卡 / 指引卡算「无重叠整块落点」）只靠函数名暗示；`HomeStationPanel.place()` 里 `compact` 0/1/2 各是什么、为什么 compact=1 时要先用 `fullWidth/fullHeight` 复核一次再决定回 0、`placementSignature` 挡的是哪条闭环（`place` → 改 style → ResizeObserver → `place`），全无注释。我花了半小时才确认不会震荡，下一个人还得再花。
- **证据**：见行号；文件里只有一条 CSS 注释（Chromium 画条）说明了「为什么滚动放内层」。
- **建议**：`homeStationPlacement.ts` 加文件头 6–8 行写分工与「预算最大者优先、等预算按上→下→右→左」；`place()` 开头写 `compact` 三态与防震荡不变量（un-compact 复核与 full 态拟合用同一组入参，结果必然一致）。

### R-14 2026-12-05【Low】索引迁移重跑时会先 DROP 掉已经 VALID 的索引再重建
- **状态**：已修复（先查 to_regclass + indisvalid，VALID 直接跳过；INVALID 才重建）
- **位置**：`backend-go/internal/platform/database/articles_created_at_index_migration.go:36-40`
- **问题**：`DROP INDEX IF EXISTS` 无条件执行。正常首次部署没问题（索引不存在，DROP 不拿表锁）；但「Up 成功、记账失败」后的重跑会把好端端的索引删掉重建——DROP 拿 ACCESS EXCLUSIVE 锁、重建期间查询无索引。这是 code-style 原文做法，不算违规，只是可以更稳。
- **证据**：pg 用例 `TestArticlesCreatedAtIndexMigration_PostgresIdempotent` 证明的是「有残留 → 替换」，没覆盖「有 VALID 索引 → 不动」。
- **建议**：DROP 前查 `pg_index.indisvalid`，只有 INVALID 才删；或 `CREATE INDEX CONCURRENTLY IF NOT EXISTS` 先试、失败再 DROP 重建。

### R-15 2026-12-05【Low】归板率缓存没有 feed 增删失效，10 分钟内新源不在统计、已删源仍在
- **状态**：已修复（InvalidateBoardHitStatsCache + generation，feed 增删/改打标开关/OPML 导入后失效）
- **位置**：`backend-go/internal/reader/handler/feed_board_stats_handler.go:115-139`
- **问题**：缓存 key 只有 `windowDays`。用户在阅读层加一个源、或删一个源，① 卡「入板块率最低的源」和 ⑤ 卡分布在 ≤10 分钟内还是旧的。前端按 `feedId` 与实时 feeds 列表 join，已删源会被自然丢掉，所以不崩，只是不准。spec 只要求 TTL + single-flight + 错误不缓存（这三条都做到了），这条是额外观察。
- **证据**：`computeBoardHitStats` 入参仅 `windowDays`；`feed_crud_handler.go` 无缓存失效调用。
- **建议**：feed Create/Delete/Update(tagging_enabled) 时 `boardHitStats.invalidate(window)`；或在 ①⑤ 卡面标「最多 10 分钟前」。

### R-16 2026-12-05【Low】`user-onboarding` delta 写「三栏阅读层……继续在侧栏显示 FeedEmptyGuide」，实现与原契约都是内容区
- **状态**：已修复（user-onboarding delta「侧栏」改为「内容区」）
- **位置**：`openspec/changes/add-home-pipeline-status-page/specs/user-onboarding/spec.md:71`
- **问题**：`FeedEmptyGuide` 在 `FeedLayoutShell` 里一直渲染在 `.content-panel`（`tasks.md` 6.1 也是这么写的），不在侧栏。delta 的「继续在侧栏」用词与事实不符，归档后主 spec 会留下一句错话。
- **证据**：`HomeReadingLayer.test.ts` 用例名「空库指引仍在内容区」；`FeedLayoutShell.vue` 模板 `FeedEmptyGuide` 位于内容区。
- **建议**：把「侧栏」改成「内容区」。

### R-17 2026-12-05【Low】① 「最近文章」实际展示的是「最近刷新过的那一个源」的 5 篇，不是全局最近
- **状态**：误报丢弃（契约 panel-data-binding.md:58 的数据源即 /articles?feed_id=，后端只支持 pub_date DESC 排序，不存在「全局最近入库」口径）
- **位置**：`front/app/features/home/components/HomeMap.vue:132-146`
- **问题**：`recentFeedId` 取 `lastRefreshAt` 最大的源（都没刷新时间则取第一个），再拉 `/articles?feed_id=`。这是照 `panel-data-binding.md` 的数据源列（`/articles?feed_id=`）做的，不算违规；但卡面标题写「最近文章」，用户会以为是全库最近。留个观察，看主线程要不要改标题为「<源名> 最近文章」。
- **证据**：见行号。
- **建议**：小节标题带上源名，或改用不带 `feed_id` 的列表接口取全局最近 5 篇（仍是列表窄投影，不违红线 13）。

---

## 统计

High 1 条 / Medium 4 条（R-2 ~ R-5）/ Low 12 条（R-6 ~ R-17）。**P0（硬红线违反）0 条**：逐站字段出处、禁用字段（`report.dynamics` / `display_tier` / `story_id` / `/reading-behavior/stats` / `catalog.status.ok|broken` / `database_state.total_executions` / `poll.server_time`）全部 grep 零命中；首屏 11 端点清单无贵端点，⑨ 推荐确实「点开才发」（`HomeMap.test.ts` 断言 `loadPendingRecommendations` 只在开 ⑨ 后调一次）；`dataAsOf` 严格口径成立；hover 卡 0 按钮；控制条无 AI 健康图标；地图零 CSS 变量耦合；无 `/articles` 路由；首页入口无 driver.js / useOnboarding。

## spec 覆盖对照（`home-pipeline-map` 共 31 条，brief 写 30 条）

31 条都能找到实现证据，没有「完全没做」的。对得上的关键证据：

| # | 需求 | 证据 |
| --- | --- | --- |
| 1 | 十站与拓扑 | `scene/stations.ts:24-35` 坐标与 `HANDOFF.md` §1 逐行一致；`MAIN_LOOP` / `BRANCH` 同表 |
| 2 | 渲染栈 | `useHomeScene.ts:108` 唯一动态 import；`clock.ts` 96s/16.8；`cameraRig.ts:10-11` 26–330；**「正交投影」文字与实现不符 → R-2** |
| 3 | 画布不承载文字 | `sceneRuntime.ts:73` `aria-hidden`；10 个 DOM 按钮；`HomeMap.test.ts` 键盘开站用例 |
| 4 | 默认画面只一个数字 | `HomeMap.test.ts:152-153` 正则断言只剩时钟 |
| 5–8 | 控制条 / 徽章 / 顶栏层 | `HomeControlBar.vue`、`HomeBadgesLayer.vue`、`deriveHomeMap.ts:globalStatus` |
| 9–10 | 站点层 | `deriveHomeMap.ts:stationAlerts` 8 行与 spec 表逐条一致（文案骨架、动作去向、量纲） |
| 11 | 停机判定 | `deriveHomeMap.ts:isPipelineHalted`（视觉 8/9 态按 spec 零实现，仅用于 ③④ 状态 chip「分析已停」） |
| 12–16 | 小卡 / 完整卡 / 去配 AI / 文案 / 放置 | `HomeStationPanel.vue` + `homeStationSummary.ts` + `homeStationPlacement.ts`；**compact 态藏动作 → R-5；hover 多一行 → R-6** |
| 17 | ⑥⑨ 弹窗横幅 | `HomeFunctionDialog.vue:72-75` |
| 18–22 | 三栏阅读层 | `HomeReadingLayer.vue`、`FeedLayoutShell.vue` embedded 分支、`AppSidebarView.vue` 两级、`ArticleCardView.vue` 行内菜单 |
| 23–25 | 日报层 / ⑧ 进详情 / ⑦ 行 | `HomeDailyReportLayer.vue:resolveTarget` 直落 `{boardId,date}`；`openBoard` → `/tags?board=` |
| 26 | 只读边界 | 内嵌层点源不 `refreshFeed`（`HomeReadingLayer.test.ts:190`） |
| 27–29 | 新手指引 | `HomeTour.vue` 14 步、`pointer-events:none`、Esc 让弹窗、焦点回归；grep driver.js 0 |
| 30 | 路由 | `ls pages | grep articles` → 0；`AppHeaderView` 已摘 tour 入口 |
| 31 | 降级 | `HomeMap.test.ts` three reject / 375px / reduced-motion 三条用例 |

## 能力去向复核（旧 `/` 三栏 → 新首页，`git show HEAD:FeedLayoutShell.vue` / `AppHeaderView.vue` 核）

| 旧入口 | 新承接 | 判定 |
| --- | --- | --- |
| 侧栏「全部文章 / 收藏夹」 | 阅读层左栏「全部｜收藏」分段 | 已迁移 |
| 侧栏「叙事工坊 / 发现订阅源 / 文章搜索」 | ⑦ 站 + 卡行、⑨ 弹窗、⑥ 弹窗（弹窗内留「打开完整搜索 / 订阅发现」链接） | 主动退役（spec 明文） |
| 顶栏 刷新 / 全部已读 / 折叠侧栏 | 阅读层列表头刷新图标、`embedded-list-tools` 全部已读 / 折叠文件夹 | 已迁移 |
| 顶栏 设置 / 通知 / 暂停分析 | 控制条同名图标（通知改纯红点） | 已迁移 |
| 顶栏 主题切换 / AI 健康图标 / 队列芯片 | 阅读层内 ThemeToggle；③④⑨ 徽章；③ 卡 | 主动退役（spec 明文） |
| 顶栏「新手引导」（driver.js 5 步） | 控制条「新手指引」14 步 DOM 挖洞 | 已迁移 |
| `/?article=` 深链 | `index.vue:openArticleLink` → 阅读层定位正文 | 已迁移（`HomeReadingLayer.test.ts:167`） |
| 点侧栏源 → `refreshFeed` + 轮询 | 只读文章，不抓取 | 主动退役（`reading.md:79` 有记） |
| **前端定时刷源 + 刷完重取列表** | 无 | **遗漏 → R-1** |
| 首次访问自动 tour | 不自动播放 | 主动退役（spec 明文） |

三条真人主故事（未实测，按代码推演 + 对应单测）：① 首页 → 点 ①「阅读全部文章」→ 阅读层 → 「返回地图」/Esc → 地图，焦点回 ① 徽章（`finishPanelAction` 先聚焦徽章再 emit，`rememberTrigger` 抓到的是徽章）；② 无活跃泳道但有日报 → ⑧ 头条「进详情」→ `resolveTarget` 直落该板该期，不碰泳道（`integration.test.ts:73`）；③ `/?article=` → 桌面：开阅读层并直取正文；窄屏：`openArticleLink` 先于 `openReading({})`，不会闪一下空列表（`index.vue:84-87` 顺序正确，无竞态）。

## 不建议改的（看到过、判断合理）

- **内嵌层不调 `useGlobalAutoRefresh`**：与首页红线 1「不自动触发抓取」一致；要改的是「没留决策记录」（R-1），不是这一行本身。
- **内嵌层点源不 `refreshFeed`**：spec「地图交互不触发任务」+ 只读边界；刷新入口保留在列表头。
- **`PerspectiveCamera`**：用户拍板（tasks 3.2），只是 spec 文本要跟上（R-2）。
- **`DROP INDEX IF EXISTS` 先于 CONCURRENTLY**：code-style 原文做法；R-14 是「可以更稳」不是违规。
- **⑨ 弹窗「全部未探活」硬编码**：`ok/broken` 是死字段、spec 原文要求只标「全部未探活」；若将来探活有聚合端点再改。
- **控制条 / 徽章 / 卡片用字面量色值**：地图固定昼夜配色、不跟产品主题（决定 8），控件外壳仍是 `App*`，`primitives-contract` 基线 437→429 只降不升（下调来自别的 change，本 change 新增文件零裸 button）。
- **`city.dispose()` 不调 `k.dispose()`**：核过 `ownGeometry / own / ownTexture` 登记的资源全部挂在场景对象上，traverse 已覆盖；`renderer.dispose + forceContextLoss + canvas.remove + 7 个监听移除 + RO.disconnect` 齐全。
- **徽章层放不下时整层退回居中网格**：只在退化视口触发，比压字强。
- **`dataAsOf` 用客户端时间不取 `poll.server_time`**：tasks 4.3 明文决策（`server_time` 前端零消费）。
- **③ 引擎不可达且排队 0 时省略「N 篇只增不减」**：不编数字，符合「拿不到 / 为零不硬写」。
- **顶栏层第 4 行要求 overview 全无日期才命中**：没有 overview 就不能证明「从没成过稿」，不命中是对的。
- **Esc 多处监听（HomeMap section / 阅读层 document / 指引 capture / 抽屉 window）**：逐条核过优先级与 `defaultPrevented` / `[role="dialog"]` 守卫，不互相抢；`HomeReadingLayer.test.ts:211` 有 375px 用例。
- **`FeedLayoutShell` 非 embedded 分支零变化**：逐行核过 12 处 `embedded` 守卫与 `v-if="!embedded"`，`FeedLayoutShell.test.ts`(13) / `DailyReportDeskShell.test.ts`(9) 全绿；深链 `?lane / ?annotation / ?cluster / ?story / ?fallback` 搬到 `pages/tags/[boardId]/[date].vue` 后语义不变。
- **`HomeBadgesLayer` 与 `HomeMap` 在 boot 前订阅 `onFrame`**：它们的卸载与容器卸载同时发生，`teardownRuntime` 会清，实际不漏；漏的是 boot 窗口内开关的卡 / 指引（R-3）。

## 备注

- brief 说「30 条需求」，`home-pipeline-map/spec.md` 实际 31 条 Requirement（多一条「节点停机判定独立于诊断归属」）。
- `backend-go/internal/platform/database/postgres_migrations.go` 本 change 只加了 `articlesCreatedAtIndexMigration()` 一行注册；版本 `20261205_0001` 唯一、runner 按 Version 排序去重（`migrator.go:158`），插在链中间无副作用；同行尾部的 `laneSubjectEvidenceMigration / laneConstraintAnchorSourceMigration` 属别的 change，未审。
