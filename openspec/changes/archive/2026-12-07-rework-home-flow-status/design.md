# design · rework-home-flow-status

> 动机见 `proposal.md` §Why，行为契约见 `specs/`，长相见 `ui-design.md`；本文只写**怎么做**与**为什么这么做**。流程图在 `design-diagram.md`。

## Context

- 现有判定是三级纯函数流水线：`stationAlerts()` → `stageAlerts()` → `selectNextStep()`，顶栏聚合数 `alertedStationCount()` 与坞同源。病根是「任一瑕疵即站点告警」加「第一个异常阶段拿唯一主动作」，详见 change 的 `explore-findings.md`「首页『卡在X』判定链现状」。
- 判日报「该不该出」的字段（`next_run` / `last_run_summary` / `database_state.last_error`）poll 里早有，被 `DailyReportSchedulerRaw` 归一裁掉；后端真实流程是到点 → 等双队列清空 → 兜底强制生成（`job_daily_report.go:261-306`）。
- `feeds.errors` 是粘滞标记、`tag.failed` / `content.failed` 是终态计数——这些口径本 change 不改，只改解释。
- 约束：纯前端、不新增端点、只复用既有 `/api/poll`（红线 8）；ui-impact minor，前景坞结构与尺寸不变；`rework-home-scene-flow-and-art` 将直接消费本 change 的阶段状态驱动地图，判定必须从一个入口导出。

## Goals / Non-Goals

**Goals:**

- 正常运行不再亮灯：18:25 那种快照（入库 302、6/31 源报错、日报未到点）判为全线正常。
- 日报按后端真实日程判定（未到点 / 等队列 / 生成中 / 0 板 / 失败 / 该出没出），出报时刻与兜底时刻读字段不写死。
- 阶段状态成为唯一真源：顶栏聚合、坞高亮、下一步、站点卡、（后续）地图停机都从同一份派生结果取。
- 面板从「文字列表」改成「判词 + 主视觉 + 推手 + 动作」，文案不变。

**Non-Goals:**

- 不改后端口径、不加端点、不新开轮询；不碰 3D 场景；不给 ③ 版块设卡住条件；不做源新鲜度时长（数据没有）；不引图表库。

## Decisions

### D1. 判定输出分三条管线：告警、脚注、日报日程

- **结论**：`stationAlerts()` 只产出停摆级（卡住）与关注级行，瑕疵不再进告警；新增 `stageNotes()` 单独产出脚注（几个源报错 / 终态失败 / 等首批 / 日程句）；`dailyReportTodayState()` 重写为日程态机。阶段状态仍是 `normal | attention | halted` 三档，外加只在判据缺失时出现的 `unknown`（显示「读取失败 + 重试」，不计数、不铺底）；聚合数量与下一步只看 `halted`。
- **落点**：front/app/features/home/composables/deriveHomeMap.ts:stationAlerts
- **取舍**：否决「在现有告警上加一档 footnote 级别」——徽章两级样式、顶栏聚合、站点卡因果句都得加分支排除它；脚注走独立管线，旧消费者零改动。

### D2. 阈值集中为常量

- **结论**：沿用 `TAG_PENDING_BACKLOG_THRESHOLD = 200`（打标、向量共用），新增 `FEED_ERROR_ATTENTION_RATIO = 0.5`、`REPORT_OVERDUE_GRACE_MINUTES = 15`；判定函数只引用常量，MUST NOT 在组件里另写一套数字。
- **落点**：front/app/features/home/composables/deriveHomeMap.ts:TAG_PENDING_BACKLOG_THRESHOLD
- **取舍**：否决做成设置项——用户没要求可调；要调再开 change。

### D3. 日报日程态机按后端真实流程排序

- **结论**：`dailyReportTodayState()` 输入 `now`（取 `poll.server_time`）、`todayReports`、归一后的日报调度器（`scheduleTime / scheduleDeadline / nextRun / isExecuting / lastRun / lastError`）与两个队列长度，按顺序取首个命中：已出 → 定时没开（卡住）→ 等队列 → 生成中 → 未到点 → 跑失败（卡住；看 `last_execution_time` + `last_error`，MUST NOT 依赖跑失败时不会下发的 `last_run_summary`）→ 0 板成稿 → 该出没出（卡住）；判据缺失返回 `unknown`。「还有 N 分」= `nextRun − now`，每拍 poll 重算。
- **落点**：front/app/features/home/composables/deriveHomeMap.ts:dailyReportTodayState
- **取舍**：否决「前端写死 21:00 + 宽限」——后端有等队列与兜底两道延迟，写死必然漂移（现在的三份实现已经漂了）；否决「后端新出状态端点」——poll 已带全部所需字段，加端点违反红线 8。

### D4. 归一放开被裁的调度器字段

- **结论**：`DailyReportSchedulerRaw` 增留 `next_run`、`last_run_summary`（`report_count / finished_at / trigger_source`）、`database_state.last_error`，归一为 `nextRun / lastRun / lastError / lastExecutionTime`（`last_run_summary` 只留 `report_count`，`database_state` 增留 `last_execution_time`）；同时从 `schedulers[auto_refresh]` 归一 `status / lastRunStartedAt`，供 ① 推手与「自动刷新没在跑」判定。另由 `usePollBundle` 暴露「最近一次对账是否失败」（`pollFailed`，成功即清），快照透传给顶栏判「读取失败」。只留首页要用的字段，其余 15 个调度器不进快照。
- **落点**：front/app/api/normalizers/homeMap.ts:DailyReportSchedulerRaw
- **取舍**：否决「整段 `schedulers` 原样透传」——会把 17 个调度器塞进响应式快照，白占内存且字段名 snake_case 散落（红线：归一只在 API 层）。

### D5. 引擎可达性拆成四态

- **结论**：`capabilityState()` 从三态改为 `unconfigured | unreachable | reachable | unknown`：无该 capability 路由 = `unconfigured`（文案「…没配」，去能力路由）；有路由全部 `reachable=false` = `unreachable`（文案「…连不上」，去供应商）；poll 未对账 = `unknown`。`aiConfigDestination()` 按四态给去向。
- **落点**：front/app/features/home/composables/deriveHomeMap.ts:capabilityState
- **取舍**：否决新增独立字段表示「没配」——同一函数多返回一个值，调用点按类型收窄即可，改动最小。

### D6. 聚合数量按「卡住阶段 + 链外停摆站」计

- **结论**：`alertedStationCount()` 拆成 `stuckCount()`（= 卡住阶段数 + ⑥⑨ 停摆站数）与 `attentionStageCount()`；顶栏变为 全局问题 ＞「N 处卡住」＞ 读取失败（任一阶段判据缺失，或 poll 对账失败且首屏已加载完）＞「M 处留意」＞ 全线正常；`selectNextStep()` 只扫 `halted`，零卡住时 reason 取「全线就绪」或「没有卡住的阶段」，只有链外 ⑥⑨ 卡住时写「四阶段都通，边上有站卡着」。
- **落点**：front/app/features/home/composables/deriveHomeMap.ts:selectNextStep
- **取舍**：否决「N 仍按站数计」——③④ 都卡时顶栏 2、坞里只亮 1 格，用户对不上数（现在的「N 可大于阶段数」就是这个别扭）。

### D7. 进度条走新增外壳 AppProgress

- **结论**：新增 `front/app/components/ui/AppProgress.vue` 单段包 Nuxt UI `Progress`，分段与不确定态在外壳内直接用 reka-ui 的 `ProgressRoot` / `ProgressIndicator`（Nuxt UI 4.3 的 `Progress` 不支持多值；两段 =「今日完成 + 排队中」），带可访问名与现在值 / 最大值，减少动态效果下无过渡；按 `code-style.md` §12 新增控件三步登记进 `theming.md` 统一组件表；功能组件 MUST NOT 手写 `role="progressbar"`。
- **落点**：Scenario「进度条只经 AppProgress」
- **取舍**：否决手写 div 进度条——`primitives-contract.test.ts` 守卫与 `ui-primitives` 契约要求只经外壳；否决引图表库——两段进度条不值得一个依赖。

### D8. 四格拆成编排组件 + 五个展示小组件

- **结论**：`HomeDockArticles/Tagging/Boards/Report.vue` 重写为编排（拿派生结果、拼元信息、放动作），新增 feature-local 展示组件 `HomeStagePill`（状态胶囊）、`HomeDotMatrix`（点阵：total / filled / alert）、`HomeEngineCard`（引擎卡）、`HomeBoardRanking`（排行榜 + 档位分布带）、`HomeStepBar`（三节点步骤条）；它们不是通用控件，不登记 `components/ui/`。
- **落点**：front/app/features/home/components/HomeDockTagging.vue
- **取舍**：否决全部内联进四个 HomeDock——每格 100+ 行模板没法单测、排版规则会散落；否决放进 `components/ui/` 当通用控件——目前只有首页用，登记通用控件要走新增控件三步、收益不成比例。

### D9. 「今天没出报」三份实现合一

- **结论**：文案与判定都由 `deriveHomeMap.ts` 的 `dailyReportTodayState()` + 新增 `dailyReportTodayLabel()` 给出；`homeStationSummary.ts` 的 `todayLabel` 与 `HomeDockReport.vue` 都改为调用它，MUST NOT 各自拼句、各自兜底 21:00。
- **落点**：front/app/features/home/components/homeStationSummary.ts
- **取舍**：无备选：红线 2「同一件事不在两处说」，三份实现已经漂移出三种说法。

### D10. 窄屏只删说明字，不删脚注动作

- **结论**：<1240px 坞内横向滚动模式下每格仍 min 240px；元信息行里 `.meta-link`（重试 / N 个源报错 →）永不隐藏，只允许隐藏 `.meta-secondary`（纯说明字）；动作行固定贴底可见。
- **落点**：front/app/features/home/components/HomeForegroundDock.vue
- **取舍**：否决「窄屏整段隐藏元信息」——原型里这么做过，结果连「重试」入口一起没了。

### D11. 用例先行、表驱动，直接对应 delta spec 的 Scenario

- **结论**：永久测试只收两类（`test-design.md` JIT 摘要）：① 用户故事主线——`deriveHomeMap.test.ts` 用几份真实形状的快照断言可观察契约（顶栏态 / 下一步 / 卡住数 / 留意数 / 脚注），`HomeForegroundDock` / `HomeControlBar` / `HomeStationPanel` / `HomeBadgesLayer` 四份现有组件测试按新契约改写（四态、唯一主动作、窄屏链接仍在）；② 有来源的 Bug 回归——「正常快照被判卡住」「21:00 前未出报被当异常」。日报状态机用 `it.each` 覆盖边界跃迁；新增展示组件不单独建测试，经坞的测试按角色 / 可访问名断言；`AppProgress` 作为公用外壳留一份可访问性契约测试；不用快照测试、不提交逐 Scenario 白盒表，开发期探针用完删。
- **落点**：front/app/features/home/composables/deriveHomeMap.test.ts
- **取舍**：否决「按 delta spec 逐 Scenario 建用例」——那是白盒账本，规范明令不提交，判定表一改就全红却看不出是哪条规则变了；也否决快照测试，同理。

## 核心逻辑（伪代码）

### 关键数据结构

```
deriveHomeMap(snapshot) -> {
  global,                 # 顶栏层全局问题（不变）
  alerts: StationAlert[], # 只有 halted / attention 两级
  notes:   StageNote[],   # 脚注与日程句：不计数、不铺底、不进徽章
  stages:  { stage, level: normal | attention | halted | unknown }[],
  stuckCount, attentionStageCount, nextStep, dailyReport, halted, headlines
}
StationAlert   = { station, kind, level, message, action, actionPath }
StageNote      = { stage, kind, message, action?, actionPath? }
DailyTodayState = out | stopped | waiting-queue | generating | not-due | empty-run | failed | overdue | unknown
CapabilityState = unconfigured | unreachable | reachable | unknown
常量：TAG_PENDING_BACKLOG_THRESHOLD = 200，FEED_ERROR_ATTENTION_RATIO = 0.5，REPORT_OVERDUE_GRACE_MINUTES = 15
```

### 主流程

```
stationAlerts(s):
  if !s.pollReconciled: return []                        # 未知不判
  for (cap, st) in [(topicTagging, ③), (embedding, ④)]:
    cs = capabilityState(s, cap)
    if   cs == unconfigured: push halted  「<引擎>没配，N 在等」
    elif cs == unreachable:   push halted  「<引擎>连不上，N 在等」
    elif s.analysisPaused:    push halted  「分析已暂停 · …不接活」
    elif queue.pending > 200: push attention「排队 N，在消化」
  f = s.feeds; ing = s.ingestStats?.total
  if f.total > 0 and autoRefreshNotRunning(s):          push halted ①「自动刷新没在跑」
  if f.total > 0 and f.errors == f.total:               push halted ①「全部源报错」
  if 0 < f.errors and f.errors >= f.total / 2 and f.errors < f.total: push attention ①
  if 有存量 and ing == 0 and autoRefreshRunning(s) and f.errors < f.total: push attention ②「近 24 小时没有新文章」
  dr = dailyReportTodayState(s)
  if dr == stopped:                                   push halted ⑧「日报定时没开，今晚不会出报」→ 看调度器
  if dr in {failed, overdue}:                            push halted ⑧
  if capabilityState(s, feedDiscovery) in {unconfigured, unreachable}: push halted ⑨
  return alerts（按表序）

dailyReportTodayState(s):
  if s.todayReports?.reports.length > 0: return out
  sch = s.dailyReportScheduler; now = s.now（poll.server_time）
  if s.pollReconciled and (sch == null or sch.status == stopped): return stopped   # 定时没开，今晚不会出报（用户 2026-12-06 拍板补行）
  if sch == null or now == null: return unknown
  drained = 两个队列都已知且 pending + processing 都为 0
  if sch.isExecuting: return drained ? generating : waiting-queue
  if now < 今天 HH:MM 的 scheduleTime: return not-due        # 比墙钟，不比 nextRun：窗口内后端把 nextRun 滚成一分钟后、兜底后滚到明天
  if 今天有执行记录（lastExecutionTime 是服务器今天）: lastError 缺失 → unknown；lastError 非空 → failed；有 lastRun 且 reportCount == 0 → empty-run
  if now > 今天 HH:MM 的 scheduleDeadline + 15 分钟: return overdue
  return waiting-queue                                   # 过了出报点、没到兜底、调度器还没起来

stages = 每阶段 level = 该阶段所属站告警的最严重级；判据缺失的阶段 = unknown
stuckCount          = |{stage: level == halted}| + |⑥⑨ 中有 halted 告警的站|
attentionStageCount = |{stage: level == attention}|

selectNextStep(s, stages):
  if !s or s.pollFailed: return retry「读取失败 · 重试」   # poll 连续失败（即使有旧值）时与顶栏同口径
  if s.feeds?.total == 0: return 就地型 ①「还没有订阅源 · 去添加订阅源」
  first = stages 中第一个 level == halted
  if first.stage == 2:
    a = 该阶段第一条停摆告警
    if a.kind 以 _unconfigured 结尾: return 跳转型「卡在打标 · 去配 AI」→ aiConfigDestination(a.capability)   # 没配 = 去另一个工作面
    return 就地型「卡在打标 · 处理打标」→ a.station（③ 打标车间或 ④ 向量炉，哪台引擎出事去哪）
  if first.stage == 4: return 跳转型「处理日报」→ /tags（跑失败 / 该出没出）或「看调度器」→ 调度器页（定时没开）
  if first.stage == 1: return 就地型「卡在文章 · 处理订阅源」→ ①
  if 任一阶段 unknown 或日报判据缺失: return retry
  if 只有 ⑥⑨ 卡住（无卡住阶段）: return 跳转型「四阶段都通，边上有站卡着 · 读日报」   # 排在 retry 之后：判据缺失时说不清「四阶段都通」
  if 任一阶段 attention: return 跳转型「没有卡住的阶段 · 读日报」
  if 日报两判据都有值:     return 跳转型「全线就绪 · 读日报」
  return retry「读取失败 · 重试」

stageNotes(s):
  ①: 1 ≤ f.errors < f.total/2 → 「N 个源报错 →」；content.failed > 0 → 「正文补全 N 篇失败」
  ③: tag.failed > 0        → 「N 篇打标终态失败 · 重试」
  ④: embedding.failed > 0  → 「N 个标签向量终态失败 · 重试」
  ②: articles.unarchived == 0 and f.total > 0 → 「等首批」
  ④: dailyReport in {not-due, waiting-queue, generating, empty-run} → 对应日程句 / 事实句
```

### 失败与边界分支

- **poll 未对账**：`alerts`、`notes` 为空，所有阶段 `unknown`，顶栏不报全线正常，「下一步」给「重试」。
- **向量队列段缺失**：向量引擎卡显示「没拿到 + 重试」；`drained` 无法证明，日报态照常按其余判据走（执行中 → `waiting-queue` 但不写「还剩 N」）；④ 向量炉不判在流也不判卡住。
- **调度列表缺失 / 无 auto_refresh 项**：只有对账成功才允许判「自动刷新没在跑」，否则该条件跳过。
- **时区**：`scheduleTime` / `scheduleDeadline` 是服务器本地 `HH:MM`，用 `poll.server_time` 的日期与时区拼当天时刻再比较；「还有 N 分」优先用 `nextRun`。
- **重复调用**：全部纯函数，随既有 poll 对账戳每次重算一次，不新开定时器、不缓存跨拍状态。
- **同站多条**：③ 同时「连不上」与「排队 > 200」只出停摆那条（引擎停了谈不上消化）；① 同时「全部报错」与「过半」只出卡住那条。

## Risks / Trade-offs

- [「自动刷新没在跑」依赖调度列表里有 `auto_refresh`] → 判定要求 poll 对账成功且列表里无该项或其 `status` 为 disabled 才判卡住；对账未成功按未知，不判卡住；`tasks.md` 里加一条对真实 poll 形状的用例。
- [`feeds.errors` 粘滞，「过半」可能把早死的源长期算关注] → 这正是「关注」而非「卡住」的定位；真正断流由「全部报错」与「近 24 小时零入库」兜住；源新鲜度时长属数据缺口，本 change 不补。
- [归一放开字段后 poll 响应变大] → 只多三个调度器的几个标量，可忽略。
- [新增「M 处留意」是顶栏第四态] → 用户已随原型通过；`flow/home-pipeline.md` 红线 2 的措辞在文档任务里同步改写。
- [组件拆分多出 6 个文件] → 换单测可读性与排版规则集中，文件本身很小。
- [原型四个别扭点] → 已写进 `ui-design.md`「实现注意」，验收时对照。

## Migration Plan

纯前端改动，随常规前端部署（`bash scripts/dev/deploy-frontend.sh`）上线；无数据迁移、无配置变更、`localStorage` 键不变；回滚 = 回退前端构建产物。

## Open Questions

- 源数超过 60 时源健康点阵的排布（换环形还是缩点）可在实现时按观感定，不影响契约与任务拆分。
- 引擎卡模型短名的省略位置（卡宽随视口变）可在实现时按「先占满卡宽再省略」微调。
- 已拍板（2026-12-06）：日报定时被关且今天尚无报 → 卡住行「日报定时没开，今晚不会出报」→ 看调度器；引擎没配时下一步是跳转型「去配 AI」，连不上 / 已暂停是就地型「处理打标」且去出问题的引擎所在站（原型 S3 / S4 即如此，spec 原先写窄了，已改）。
