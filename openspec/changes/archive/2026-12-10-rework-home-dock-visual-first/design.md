<!-- quant-claims: declared -->

## Context

前景坞（`front/app/features/home/components/HomeForegroundDock.vue`）是首页常驻四件之一：一条四阶段串行条（① 文章 → ② 打标 → ③ 版块 → ④ 日报）+ 固定 280px 的「下一步」区，默认展开 208px、可折叠成 52px 摘要条（`localStorage` 键 `syntopica-home-dock`）。数据全部来自 `/api/poll` 对账快照经 `deriveHomeMap.ts` 派生；源列表另从 `apiStore.feeds` 取（`useHomeMapData.ts:112-133`）。业务结构见 `design-diagram.md` 的日报轨道状态图、主动作归属图与重试顺序图。

现状问题（事实档 `docs/research/home-dock-redesign/explore-findings.md`）：

- 每格四件（判词 / 主视觉 / 推手 / 动作）+ 按钮次要数字。「推手」行是说明文，不属于 `interaction.md` 的文字三类职责；数字全铺在静息态，违反 `theming.md`「可观测数据展示分层」（正文极轻、分数进探究区）。
- hover 零反馈：源健康点阵、榜单行、档位带、步骤条节点、引擎卡体、覆盖点阵、折叠条；折叠 / 展开是 `v-show` 瞬切。
- 卡内「重试」只重读快照不调重试接口（`HomeMap.vue:205-209`），真重试在「看队列」drawer 内（`front/app/api/createQueueApi.ts:40`）。
- 数据面已有但没用上：`RssFeed.icon`（映射成 `HomeFeedItem` 时丢）、`ranking` 全量数组（组件 `slice(0,4)`）、`ai_health_routes` 含 `data_enrichment_*`（前端 `HOME_AI_CAPABILITY` 只映射三类）。

硬约束：首页只复用 `/api/poll`、不新开轮询、不首屏拉详情（红线 8）；拿不到的数不列不填 0（红线 4）；打标篇数与向量标签数不相加（红线 5）；动效只动 `transform` / `opacity`、不新写 `@keyframes` / `transition-all`（`frontend-motion-contract`）；控件只经 `App*` 外壳（`ui-primitives`）；图标必须构建期在本地子集（`refresh` / `chevron-down` / `chevron-up` / `check` 已在）。

## Goals / Non-Goals

- **Goals**：intent.md G1（四格图形为主、静息态零说明句零数字）、G2（hover 有反馈、折叠有过渡）、G3（删「下一步」区，四格各带右下固定按钮，失败数 + 重试进引擎卡右上）。
- **Non-Goals**：intent.md N1–N4；另：不改顶栏「N 处卡住」的计数口径、不改 `stationAlerts()`、不改站点 hover 小卡与完整卡。

## Decisions

### D1. 格子解剖三件：判词胶囊 + 纯图形主视觉 + 右下固定动作；推手行与静息态数字全删

- **结论**：每格 = 格头（阶段名 + 1px 细线 + 右端**刊头槽**）+ 一个主视觉（图形，零文字零数字，横贯格宽）。刊头槽每格一枚动作：正常态只写动作（下划线墨色文字链「读文章 →」），关注 / 卡住 / 日程态写「状态词 · 动作 →」（状态词告警色）；主动作 = 墨色实底小片骑在线端（2026-12-09 用户拍板「换到右上角」：动作是引导，顺着格头细线的读序走；此前右下按钮 → 页脚动作线两次被否，FB-2 / FB-3）。状态结论行只在异常时出现（①「N 个源报错 →」、④「还剩 N 篇」），全正常时不出现；正常态格头无状态词。数字全部进 hover（D6）。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`（格骨架样式）；Scenario「静息态零数字」。
- **取舍**：否「保留推手行但缩字号」——说明文不属于三类职责，缩了仍是噪音；否「推手信息挪进折叠条」——折叠条同样零数字（D9）。

### D2. ① 源图标阵：favicon 瓦片，边框色 = `refreshStatus`，报错源降饱和，容量外「+N」

- **结论**：`HomeFeedItem` 补 `icon` / `iconSource`（`useHomeMapData.ts` 映射各一行），瓦片复用 `front/app/components/feed/FeedIcon.vue`（props `icon` / `size` / `feedId`）。瓦片 24px、圆角 6px、1.5px 边框：`success` → `--color-border-medium`、`refreshing` → `--color-info`、`idle` → `--color-border-subtle`、`error` → `--color-error` + 图标 `filter: saturate(.35)`（形态冗余，不只靠颜色）；无 icon → `FeedIcon` 既有 RSS 兜底、排到末尾并降到 40% 不透明度（2026-12-09 实机验收：不自造首字色块，一堆兜底图标凑数要靠后变淡）。每行按格宽自适应（≥8 枚），超出容量末尾一枚「+N」溢出块。容器 `role="img"` + `aria-label`「N 个源，M 个报错」；瓦片不可聚焦、不可点。
- **落点**：`front/app/features/home/components/HomeDockArticles.vue`；Scenario「源图标阵」。
- **取舍**：否「字母色块」——favicon 后端已落盘、前端已有渲染件，一行映射即得，认得出比造得出强；否「瓦片可点跳源页」——L0 不新增控件，跳转走格子按钮。

### D3. ② 失败徽章 = 真重试：点击 → `POST /{endpoint}/retry` → 重对账

- **结论**：进度条 = 今日完成 ÷（今日完成 + 排队），只在有真实数字时填充，引擎不可达 / 没配时轨道空着（0 ÷ 0 不画满条，2026-12-09 实机验收修正）；引擎卡右上角徽章「N ⟳」仅在终态失败数 > 0 时出现（数字直接取 `tag.failed` / `embedding.failed`，不再像现在 `HomeDockTagging.vue:48` 那样用正则从「N 篇打标终态失败」字符串里抠数），是 `AppButton variant="ghost" size="sm"`，点击 → `createQueueApi(endpoint).retry()` → 成功后 `reconcileNow() + load()`；失败 `useNotify().error(后端文案)`；在途 `loading` + `disabled`。卡内压成：卡名 + 右上徽章 + 进度条 + **一行模型短名**（排队数进 hover，静息态零数字）。卡内原「重试」（只重读）脚注行删除；段缺失的「没拿到」+「重试」（重读）保留。
- **落点**：`front/app/features/home/components/HomeEngineCard.vue`（徽章）+ `front/app/features/home/components/HomeMap.vue`（emit 接线）；Scenario「失败徽章真重试」。
- **取舍**：否「徽章沿用只重读」——名为重试实为刷新，是语义坑；否「徽章打开 drawer 让用户再点重试」——多一步，且 drawer 里的重试调的就是同一接口。

### D4. ③ marimekko 横带：全量活跃版块，宽 ∝ 关注度，色深 = 档位

- **结论**：`ranking` 全量（不再 `slice(0,4)`）按 attention 降序，单行排布（段高 72px，撑满格视觉区；2026-12-09 实机验收由 36px 改），段宽 = 剩余宽 × attention / Σattention，最小 24px（不足者并入末尾「其他」段）；色：`hot` → `--color-accent` 85%、`attention` → `--color-warning` 75%、`normal` → `--color-bg-sunken` + `--color-border-subtle`；段内文字只在**能放 ≥2 字且与段底色对比 ≥4.5:1** 时写版块名（`nowrap` + `overflow: hidden`，不写省略号），放不下或对比不够就空（hover 与 `aria-label` 承担）。hover 120ms 提亮 + `AppTooltip`（版块名 / 关注度 / 档位）。名次、小数分、档位带、「活跃版块数 · 归板率」行全删。容器 `role="img"` + `aria-label`「活跃版块 N，热点 a / 关注 b」。
- **落点**：`front/app/features/home/components/HomeBoardRanking.vue`（重写为横带）+ `HomeDockBoards.vue`；Scenario「横带段数等于活跃版块数」。
- **取舍**：否「squarified treemap」——格子是横长条（≈300×110），12 块 squarified 每块太碎、名字放不下；否「段可点跳版块页」——L0 不新增控件，跳转走「进叙事工坊」。

### D5. ④ 日程轨道六态 + 日报 AI 未配 = 关注（不入 N）

- **结论**：三节点轨道（现在游标 → 出报 → 兜底），节点只标时刻（`HH:MM`）。轨道线与空心节点取 `--color-text-muted`（图形元素走 `prototype-content.md` V2 ≥3:1，实测 editorial 3.04 / dark 3.22），MUST NOT 用 `--color-border-*`（实测 1.69:1 连 V2 都不够）。状态 → 形态：未到点 = 游标在出报节点左侧、轨道未填、出报节点空心；等队列 = 游标贴出报节点、节点环 + 状态结论「还剩 N 篇」；成稿中 = 节点实心环 + 胶囊「成稿中」；已出报 = 轨道填到出报节点、出报节点实心 ✓、兜底节点暗；0 板成稿 = 同已出报但节点空心 + 胶囊「0 板成稿」；跑失败 / 该出没出 = 兜底节点 `--color-error` + 阶段卡住 + 按钮「处理日报」。**日报 AI 未配**：`HOME_AI_CAPABILITY` 补 `data_enrichment_analysis` / `data_enrichment_news`，两者都无路由或不可达且 `pollReconciled` → 阶段态 = 关注（琥珀）、胶囊「未配 AI」、轨道 40% 不透明、按钮「去配 AI」；**不改** `stationAlerts()`、不入顶栏 N。大字「已出报」、覆盖点阵、说明行删除；「今日 N / M 板有报」进出报节点 tooltip。
- **落点**：`front/app/api/normalizers/homeMap.ts`（`HOME_AI_CAPABILITY`）+ `front/app/features/home/composables/deriveHomeMap.ts`（④ 关注态）+ `HomeDockReport.vue` / `HomeStepBar.vue`（轨道）；Scenario「日报 AI 未配按关注铺底」。
- **取舍**：否「AI 未配算卡住入 N」——要改 `stationAlerts()` 与顶栏口径，牵动徽章 / 聚焦，且报告尚未失败，前置条件用关注足够；否「保留覆盖点阵」——已出报态下点阵是冗余信息，进 hover。

### D6. hover 明细走 `AppTooltip`（每元素一个），不新建浮层外壳

- **结论**：瓦片 / 横带段 / 轨道节点 / 引擎卡体 / 四个按钮各挂一个 `AppTooltip`（多行纯文本，零按钮），`delay` 沿用 400；预算 ≤ 52 实例（31 瓦片 + 12 段 + 3 节点 + 2 卡 + 4 按钮）。实现期实测坞挂载耗时，首帧 > 32ms 则改单浮层（`AppPopover` 锚容器 + 动态内容）并在 `review.md` 记录。
- **落点**：各 `HomeDock*.vue`；Scenario「hover 明细零按钮」。
- **取舍**：否「新建 `AppHoverCard` 外壳（reka `HoverCard`）」——tooltip 已满足只读明细且已登记，新壳要走三步登记，YAGNI；否「自绘 floating 层」——违 `ui-primitives`。

### D7. 「下一步」区删除 → 按钮强调规则；读取失败入口归左端控制列

- **结论**：`.dock-track` 从 `minmax(960px,1fr) 280px` 改为 `56px repeat(4, minmax(0,1fr))`：左端 56px 控制列（折叠按钮；首屏端点全失败且无旧值时多一枚 `--color-error` 的「重试」图标按钮，`aria-label`「读取失败，重试」，全坞唯一的全局重试）；四格均分（每格仍 ≥240px，视口 <1240px 坞内横向滚动）。主动作 = 第一个卡住阶段的动作渲染为墨色实底小片，其余为下划线文字链；无卡住且 ④ 不在关注态时 ④「读日报」实底；**④ 在关注态（日报 AI 未配）且无卡住时没有任何实底动作**；关注不拿实底。坞高从 208 降到 184（动作行 32px 撤销，主视觉直抵底部内边距）。就地型 / 跳转型动作表与 N 同源规则不变。`HomeDockNextStep.vue` 退役删除。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`（轨道布局 + 控制列）+ `deriveHomeMap.ts`（`primaryStage` 派生沿用）；Scenario「第一个卡住阶段的按钮是 primary」「读取失败时左端控制列有重试」。
- **取舍**：否「保留窄条只放主动作」——主动作就是某一格的按钮，再画一遍是重复；否「全局重试放进 ① 格」——① 的数据可能没坏，重试位置要与故障归属解耦。

### D8. 折叠过渡 = 交叉淡入 + 位移，高度瞬切

- **结论**：折叠：展开内容 `opacity 1→0` + `translateY(0→6px)`（`--duration-base` ease-in）→ 容器高度 184→52 瞬切 + `v-show` 切换 → 摘要条 `opacity 0→1` + `translateY(-4px→0)`（base ease-out）；展开反向。相机可视区补偿在高度切换帧同步。`prefers-reduced-motion` 走全局兜底。不动画 `height`，不写 `@keyframes`。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`；Scenario「折叠有过渡且不动画高度」。
- **取舍**：否「`height` 过渡（`interpolate-size` / grid-rows）」——`frontend-motion-contract` 禁动画布局属性，登记例外要改 spec 且坞每帧 reflow 拖画布；否「不动画」——用户点名要折叠复原有过渡。

### D9. 折叠摘要条 = 四阶段名按状态着色 + 主动作按钮，零数字

- **结论**：52px 条内容：`① 文章 ② 打标 ③ 版块 ④ 日报` 四个阶段名，颜色随阶段态（在流 → `--color-text-secondary`，关注 → `--color-warning-text`，卡住 → `--color-error-text` + 浅底 + 2px 竖线），右端一枚墨色实底主动作（与展开态同一规则）。「卡在打标 · 今日入库 723 · …」串行摘要删除；hover 阶段名 → tooltip 带该格数字。
- **落点**：`front/app/features/home/components/HomeForegroundDock.vue`（`.dock-summary`）；Scenario「折叠条零数字」。
- **取舍**：否「保留数字摘要」——与 D1 零数字口径冲突，且 52px 内的小字数字本就读不清。

## 核心逻辑（伪代码）

```ts
// ---- 关键数据结构（签名级） ----
type FeedStatus = 'idle' | 'refreshing' | 'success' | 'error'
type FeedTile = { id: FeedId; icon: string | null; title: string; status: FeedStatus
                ; lastRefreshAt: string | null; error: string | null; ingest24h: number | null }
type BoardSegment = { id: BoardId; label: string; attention: number
                    ; tier: 'hot' | 'attention' | 'normal'; widthPct: number; showLabel: boolean }
type TrackState = 'not_due' | 'waiting_queue' | 'drafting' | 'published' | 'zero_boards' | 'failed'
type ReportTrack = { state: TrackState; now: HHMM; due: HHMM; fallback: HHMM
                   ; remaining: number | null; covered: { boards: number; withReport: number } | null
                   ; aiConfigured: boolean | null }
type CellState = 'flow' | 'attention' | 'stuck' | 'schedule' | 'unknown'
type Action = { label: string; kind: 'local' | 'jump'; target: string; primary: boolean }
type Cell = { stage: 1 | 2 | 3 | 4; state: CellState; pill: string | null /* 仅关注 / 卡住 / 日程态有值；格头槽 = `${pill ? pill + ' · ' : ''}${action.label} →` */; summary: string | null
            ; visual: FeedTile[] | EngineCard[] | BoardSegment[] | ReportTrack; action: Action }

// ---- 主流程 ----
function deriveDock(snapshot, derived): { cells: Cell[]; globalReadFailed: boolean } {
  globalReadFailed = !derived.pollReconciled                 // 左端控制列据此多一枚重试
  if (globalReadFailed) return { cells: cellsUnknown(), globalReadFailed }   // 胶囊「读取失败」、不画主视觉、按钮 disabled
  cells = [articles(snapshot), tagging(snapshot), boards(snapshot), report(snapshot, derived)]
  stuck = cells.filter(c => c.state === 'stuck').map(c => c.stage)
  primary = stuck[0] ?? (cells[3].state === 'attention' ? null : 4)   // 第一个卡住；无则 ④，但 ④ 在关注态时不给（关注不拿 primary）
  for c of cells: c.action.primary = (c.stage === primary)
  return { cells, globalReadFailed: false }
}

function articles(snapshot): Cell {
  feeds = snapshot.feeds.items.map(f => toTile(f))            // icon = f.icon ?? null；ingest24h 查 ingestStats.feeds，缺则 null
  errors = feeds.filter(t => t.status === 'error').length
  state = feeds.length === 0 ? 'flow' : autoRefreshStopped(snapshot) ? 'stuck' : errors / feeds.length > 0.5 ? 'attention' : 'flow'
  return { stage: 1, state, pill: state === 'flow' ? null : pillFor(state),
           summary: errors > 0 ? `${errors} 个源报错` : null,
           visual: feeds.length === 0 ? [] : fit(feeds, capacity(cellWidth)),   // 超出 → 末尾一枚 { label: `+${rest}` }
           action: feeds.length === 0 ? local('去添加订阅源', 'station:1')
                  : autoRefreshStopped(snapshot) ? jump('看调度器', '/settings/scheduler')
                  : jump('读文章', 'reading-layer') }
}

function boards(snapshot): Cell {
  ranking = activeBoards(snapshot).filter(b => !b.dataUnavailable && b.attention !== null).sortBy(attention.desc)
  total = sum(ranking.attention) || 1
  segments = ranking.map(b => ({ ...b, widthPct: max(24 / cellWidthPx * 100, 100 * b.attention / total) }))
  segments = mergeTooNarrowIntoOthers(segments)               // 并入末尾「其他」段
  for s of segments: s.showLabel = fitsChars(s.label, widthPx(s) - 8) >= 2
  return { stage: 3, state: 'flow', pill: null, summary: null   // ③ 没有卡住条件
         , visual: segments, action: segments.length === 0 ? local('还没有版块', 'none') : jump('进叙事工坊', '/tags') }
}

function report(snapshot, derived): Cell {
  ai = capability('data_enrichment_analysis') ?? capability('data_enrichment_news')
  aiConfigured = derived.pollReconciled ? (ai.routes.length > 0 && ai.routes.some(r => r.reachable)) : null
  state = stepState(snapshot.today)                           // 既有日程态机，六态
  stageState = (state === 'failed' || !snapshot.scheduler.enabled) ? 'stuck'
              : (aiConfigured === false ? 'attention' : 'schedule')
  action = state === 'failed' ? jump('处理日报', '/tags')
          : !snapshot.scheduler.enabled ? jump('看调度器', '/settings/scheduler')
          : aiConfigured === false ? jump('去配 AI', aiConfigDestination())
          : jump('读日报', 'reading-layer:report')
  return { stage: 4, state: stageState, pill: pillFor(state, aiConfigured)   // 未到点 / 已出报 → null；等队列 / 成稿中 / 0 板成稿 / 未配 AI / 卡住 → 状态词
         , summary: state === 'waiting_queue' ? `还剩 ${snapshot.today.remaining} 篇` : null
         , visual: track(state, snapshot.now, scheduler.scheduleTime, scheduler.scheduleDeadline, todayReports.covered)
         , action }
}

// ---- 失败与边界 ----
// 端点失败且无旧值 → 该格 unknown：胶囊「读取失败」、不画主视觉、按钮 disabled；全局重试只在左端控制列（引擎卡「没拿到」除外）
// feeds 为空 → ①「等首批」+「去添加订阅源」，不画瓦片；ranking 为空 → ③「还没有版块」不画横带；icon 缺失 → `FeedIcon` RSS 兜底、排到末尾并降到 40% 不透明度
// 失败徽章：retry() 在途 loading+disabled（防重复）；失败 → notify.error(后端文案)，徽章数字不回滚（下次对账刷新）
// 折叠：高度瞬切帧同步相机补偿；reduced-motion 走全局兜底
```

## 可量化断言

| # | 断言 | 口径 | 验证 |
| --- | --- | --- | --- |
| Q1 | 展开态静息（无 hover）四格内独立说明句 = 0、大字展示数字 = 0，数字只允许长在图形容器（`role="img"`）内（≤12px 次级墨）；**信息自足**：不 hover 每格能回答——① 源数 / 报错数、② 排队 / 今日 / 失败、③ 最热版块与值、④ 上期几板 / 今天出没出；允许的文本另含：4 阶段名 + 4 枚动作（文案不带数字）+ 异常态状态词（≤1 / 格）+ ≤1 行状态结论 / 格 | 数字文本节点 = 叶子元素 `textContent` 匹配 `/\d/` 且不属于胶囊 / 按钮 / 状态结论 / 溢出块 / 节点时刻标签的个数 | `HomeForegroundDock.test.ts`：fixture 带全部数字字段（775 / 1,864 / 14.0 / 53% / 12/12），断言上述口径计数 = 0 |
| Q2 | 瓦片数 = min(feeds.total, 容量 − 1) + 1 个溢出块（溢出块占一格），超出时恰 1 个溢出块，文本 = `+${total − (容量 − 1)}` | 容量 = 3 行 × 每行枚数，每行 = floor((格内宽 + 8) / 36)（瓦片 28 + 间距 8），封顶 31（Q5 浮层预算）；288px → 24，1440 视口（格内约 298–321px）→ 24–27，1920 → 33 封顶 31 | 单测固定格内宽 288px（每行 8，容量 24） |
| Q3 | 横带段数 = 过滤后 `ranking.length`；窄于 24px 的段并入「其他」，但剩余段数（含「其他」）≥ `ceil(length / 2)`；宽度百分比之和 = 100 ± 0.5 | DOM 段计数 vs 派生数组长度；`style.width` 求和 | 单测：12 版块 fixture @ 321px → 段数 ∈ [6, 12]；@ 216px → 段数 ≥ 6；Σwidth ∈ [99.5, 100.5] |
| Q4 | 折叠过渡两段合计 ≤ 400ms（2 × `--duration-base`），容器 `transition-property` 不含 `height` | 计算样式 | 单测读 `--duration-base` = 200ms；`grep -c 'height' HomeForegroundDock.vue` 的 transition 行 = 0 |
| Q5 | 全坞 `AppTooltip` 实例数 ≤ 52，且 = 可 hover 元素数（无重复挂载） | `findAllComponents({ name: 'AppTooltip' }).length` | 单测 fixture（31 源 / 12 版块 / 3 节点 / 2 卡 / 4 动作）→ 52 |
| Q6 | 日报 AI 未配：`ai_health_routes` 无 `data_enrichment_*` 且 `pollReconciled` → ④ 态 = attention、胶囊「未配 AI」；顶栏 N 与改前相同 | 派生函数输出 | `deriveHomeMap.test.ts` 新增：同一 fixture 加 / 去 `data_enrichment_*` 路由，N 不变、④ 态 schedule ↔ attention |

## Risks / Trade-offs

- 约 52 个 tooltip 实例的挂载成本（D6 有单浮层退路）。
- 「日报 AI 未配」判定依赖后端把 `data_enrichment_*` 路由列进 `ai_health_routes`（事实档：`dataenrichment/capability.go:7-11`、`aihealth.go:338-406`）；实现期若发现未列，退为「不显示未配」而不是猜。
- `HomeForegroundDock.test.ts` 363 行锁了大量旧文案，「窄屏保留脚注动作」场景随脚注退役，须在 delta spec 显式 REMOVED。
- 折叠高度瞬切视觉上可能显得「跳」——原型阶段看效果，不行再议登记例外（改 `frontend-motion-contract` 需另开 change）。

## Migration Plan

- 纯前端、无数据迁移、无配置变更；`HomeDockNextStep.vue` 删除；`localStorage` 键 `syntopica-home-dock` 沿用（折叠偏好不丢）。
- 部署：`bash scripts/dev/deploy-frontend.sh`；用户可见变化见完工汇报「部署后影响」节。
