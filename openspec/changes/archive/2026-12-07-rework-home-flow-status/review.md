# Review · rework-home-flow-status

> 审查日期：2026-12-07（会话跨 12-06 夜，按实际审查日建账）· 审查人：code-review 子线程 · 对照：specs/home-pipeline-map、home-pipeline-data、ui-primitives / design.md D1–D11（含 1.6 追加两条）/ ui-design.md / flow 红线 9 条
>
> 审查范围：brief 列出的判定层 / 归一与数据 / 外壳与展示组件 / 前景坞 / 顶栏与站点层 / 三份文档；树上其它 change 的脏文件未碰。
>
> 审查方法：① 精读 deriveHomeMap.ts、normalizers/homeMap.ts、useHomeMapData.ts、HomeForegroundDock / HomeDockTagging / HomeDockReport / HomeEngineCard、HomeMap.vue、HomeControlBar.vue、HomeStationPanel.vue、AppProgress.vue；② 单文件单跑 12 个受影响测试（`pnpm test:unit <file> --maxWorkers=1`）全绿：deriveHomeMap 60 / useHomeMapData 25 / HomeForegroundDock 10 / HomeControlBar 2 / HomeStationPanel 26 / HomeBadgesLayer 14 / HomeMap 24 / HomeFunctionDialog 9 / HomeDailyReportLayer.integration 5 / AppProgress 3 / primitives-contract 19；③ 只读核对后端 poll 真实形状（`curl --noproxy '*' http://localhost:5100/api/poll`）与 `base.go` / `job_daily_report.go` / `scheduler_handler.go` / `aihealth.go`（HEAD 版本，后端脏文件属别的 change）；④ 用 esbuild 把判定层与归一层打成临时 bundle 在 `/tmp` 跑后端真实失败形状（未改仓库，用完已删）；⑤ grep 全包验证红线与文案。未开浏览器、未跑全量。

## 一、条目

### R-1 2026-12-07【High】「今天那次跑完记了错误 → 跑失败」是永远到不了的分支：日报跑失败后要等 2 小时 40 分钟才亮灯，且原因句说错
- **状态**：已修复（归一增留 last_execution_time；「跑失败」改看服务器今天的执行记录 + last_error，夹具换后端真实形状并补「21:05 跑失败立刻亮灯」用例）
- **位置**：front/app/features/home/composables/deriveHomeMap.ts:696-701；对照后端 backend-go/internal/platform/scheduler/base.go:417、:497-505
- **问题**：`dailyReportTodayState()` 把「跑失败」绑在 `run && isOnServerDay(run.startedAt)`（即 `last_run_summary` 存在且是今天）之后才看 `lastError`。但后端 `execute()` 在 `err != nil` 时写 `lastError` 的同时把 `lastResult = nil`，`GetTaskStatusDetails()` 只在 `lastResult != nil` 时才下发 `last_run_summary`——**失败那次永远没有 `last_run_summary`**。于是 `run === null`，整段被跳过，落到兜底判定：21:05 跑失败 → 23:45 之前显示「等打标清空再出报 · 最晚 23:30」且 ⑧ 无告警（实际队列是空的、调度器也不在跑）；23:45 之后才判「该出没出」，原因句写成「过了兜底时刻（23:30）还没出报，调度器没在跑」，动作对、因果错。违反 spec「站点层条件表」第 9 行（`今天那次成稿跑完且 last_error 非空 → 今天的日报跑失败了 → 去叙事工坊`）与「④ 日报阶段按日程判定」的「跑完且 `last_error` 非空 → 卡住『跑失败』」，也违反 G3「只有跑失败才亮灯」里「跑失败要亮灯」的一半。测试「今天跑了、有错 → 跑失败」（deriveHomeMap.test.ts:262）用的夹具是 `lastRun` 与 `lastError: 'boom'` 并存——这是后端不会产生的组合，断言的是夹具不是行为。
- **证据**：
  - 后端：`base.go:497-505` `if err != nil { s.failedRuns++; s.lastError = err.Error(); s.lastResult = nil }`；`base.go:417` `if s.lastResult != nil { … details["last_run_summary"] = summary }`；`job_daily_report.go`（HEAD）失败路径 `return nil, fmt.Errorf("failed to collect board IDs: %w", err)`。
  - 实测（esbuild 打包判定层，喂后端真实失败形状 `{status:"idle", is_executing:false, schedule_time:"21:00", schedule_deadline:"23:30", database_state:{last_error:"failed to collect board IDs: boom", last_execution_time:"2026-12-07T21:00:00+08:00"}}`，无 `last_run_summary`）：归一后 `lastRun: null, lastError: "failed to collect board IDs: boom"`；`now=21:15` → `waiting-queue` / 「等打标清空再出报 · 最晚 23:30」/ ⑧ 告警 `[]`；`now=23:20` → `waiting-queue`；`now=23:50` → `overdue` / 「过了兜底时刻（23:30）还没出报，调度器没在跑」。同一函数喂测试夹具形状（`last_run_summary` + `last_error` 并存）→ `failed`。
  - 本机真实 poll（2026-12-07 00:09）成功态的 `daily_report` 行：`database_state.last_execution_time` 与 `last_run_summary` 并存——说明 `last_execution_time` 成功失败都写（`runJob` 开跑即置 `s.lastRun = &now`），是现成的「那天那次执行」凭证。
- **建议**：纯前端可修，不动后端。① 归一层放开 `database_state.last_execution_time` → `lastExecutionTime`；② 「跑失败」判据改为「`lastError` 非空 且 `lastExecutionTime` 落在服务器今天 且 `!isExecuting`」，放在未到点判定之后、兜底判定之前，不再要求 `lastRun` 存在；③ `lastRun` 存在时保留现有 `reportCount == 0 → empty-run` 分支；`reportCount > 0` 且 `/today` 为空（现返回 `not-due`，实测会跳过兜底判定）改为继续走兜底判定或返回 `unknown`，不要把「已过点」映射成「未到点」；④ 测试夹具改成后端真实形状（失败 = `lastError` 非空 + `lastRun: null` + `lastExecutionTime` 今天），再补一条 skip 运行形状（`last_run_summary` 只有 `started_at` + `skipped`、无 `report_count` → `unknown`）；design-diagram.md `Sched -->|只有跑失败、该出没出| Alerts` 那条边在修好前实际只有「该出没出」在流。

### R-2 2026-12-07【Medium】④ 日报格在「有版块、从未出报、今天未到点」这个正常态没有任何动作按钮
- **状态**：已修复（有版块、从未出报、未到点时 ④ 格动作「进叙事工坊」）
- **位置**：front/app/features/home/components/HomeDockReport.vue:85-97；front/app/features/home/components/HomeForegroundDock.vue:100；测试缺口 front/app/features/home/components/HomeForegroundDock.test.ts:209-221
- **问题**：④ 格底部动作链是 `halt → 因果动作` / `level === 'unknown' → 重试` / `latest || today.state === 'out' → 读最近一期 / 读日报`，三者都不命中时不渲染任何按钮。可达形态：有活跃版块、从没出过报（`latest === null`）、今天未到点（`not-due`）——此时 `stage.empty` 为 false（`activeCount > 0`），格被判成功态却零动作。违反 spec「前景坞：四阶段串行条」「每阶段格 SHALL 固定为判词 + 一个主视觉 + 推手 + 一个动作」。这是装好当天到第一次出报前的真实新手期状态（顶栏此时是全局问题「版块有了，还没成过一次稿 · 生成日报」）。
- **证据**：代码推理（未挂载实测）：实测 bundle 输出该形态 `daily: "not-due"`、`latest: null`、`global: never_reported`；HomeDockReport.vue:87/90/93 三个条件逐个排除。现有用例「还没有最近一期时报时照常，不画覆盖点阵」用的就是这份夹具，只断言了判词 / 无点阵 / 有步骤条，没断言动作——补一句 `expect(stage(4).find('.dock-secondary').exists()).toBe(true)` 即可复现。
- **建议**：该形态下给「进叙事工坊」（与 ③ 格、⑤ 卡同款，`emit('navigate', TAGS_PATH)`），与顶栏全局动作「生成日报」同一去向；或退一步显示禁用态的「读最近一期 · 还没有」。同时在 HomeForegroundDock.test.ts 的该用例补动作断言。

### R-3 2026-12-07【Medium】只有链外 ⑨ 卡住时，顶栏写「1 处卡住」而「下一步」写「全线就绪 · 读日报」，同屏自相矛盾
- **状态**：已修复（只有链外站卡住时 reason「四阶段都通，边上有站卡着」，排在读取失败之后）
- **位置**：front/app/features/home/composables/deriveHomeMap.ts:519-523
- **问题**：`selectNextStep` 只扫阶段 `halted`；⑨ 不在四阶段链上，停摆不点亮任何阶段（这点符合 spec），但零阶段卡住时 reason 直接取「全线就绪」，不看 `stuckCount` 是否因 ⑥⑨ 而非零。实测 `feed_discovery` 不可达、其余正常 → `stuckCount: 1`、`nextStep: {reason: "全线就绪", label: "读日报"}`、四阶段全 normal。顶栏「1 处卡住」与坞「全线就绪」并列，用户对不上。属 spec 空隙：map spec 写「没有卡住时…reason 写『全线就绪』（零关注）」「⑥⑨…只进 N」，两条各自成立但没写「只有链外卡住」时的 reason；design 伪代码同样没覆盖。可达性现实：本机 poll 此刻 `feed_discovery` 路由 `reachable=false`（本地模型未起），只要打标 / 向量换成本地模型之外的供应商而发现仍指本地模型，就是这个形态。
- **证据**：临时 bundle 实测输出见上；`countStuck()`（deriveHomeMap.ts:461-464）把 ⑥⑨ 计入 N，`selectNextStep` 不读它。
- **建议**：交主线程拍板二选一——① 实现层：链外停摆非零时 reason 取「没有卡住的阶段」（保留「读日报」动作），测试补「只有 ⑨ 卡住」用例；② 认可现状则在 spec「『下一步』与主动作」补一句「链外停摆不改下一步」。不建议改 N 的口径（D6 已拍板按阶段 + ⑥⑨ 计）。

### R-4 2026-12-07【Medium】任一阶段判据缺失（如向量段缺失）时顶栏仍显示「全线正常」，而「下一步」显示「读取失败 · 重试」
- **状态**：已修复（顶栏五态：阶段 unknown / pollFailed → 读取失败；首拍未回时保持骨架不闪红）
- **位置**：front/app/features/home/components/HomeControlBar.vue:50-51、:96；front/app/features/home/composables/deriveHomeMap.ts:521
- **问题**：顶栏「全线正常」的条件是 `reportStatusReady && pollReconciled`，`reportStatusReady` 只看 `overview` / `todayReports` 两段；而「下一步」对**任一阶段 `unknown`** 都给「读取失败 · 重试」。实测 `embeddingQueue: null`、其余正常 → 阶段 `[normal, unknown, normal, normal]`、`stuckCount 0`、`attentionStageCount 0`、`nextStep.reason "读取失败"` → 顶栏走「全线正常」。结果：② 格胶囊「读取失败」、坞「下一步：读取失败 · 重试」、顶栏「全线正常」三处说法打架，且「全线正常」是对全线的断言，与红线「判据缺失 MUST NOT 判在流」的精神相抵。spec 对顶栏「读取失败」的触发只列了「首屏全失败 / overview / todayReports 任一失败无旧值」，实现照字面做了，但 spec 同一节也写「四态…读取失败显示『读取失败』」，没排除其它阶段未知。
- **证据**：临时 bundle 实测（`embeddingMissing` 一组）；HomeControlBar.vue:96 的条件只含 `reportStatusReady && snapshot?.pollReconciled`；HomeControlBar.test.ts 两个用例都没覆盖「poll 已对账、overview / today 正常、其它阶段 unknown」。
- **建议**：`HomeMapDerivation` 暴露 `hasUnknownStage`（或把 `stageAlerts` 传进 ControlBar），「全线正常」加前提「无 unknown 阶段」；有 unknown 时顶栏显示中性「读取失败」（动作仍只在坞）。HomeControlBar.test.ts 补该形态。

### R-5 2026-12-07【Medium】可删项：D6 / D4 的下游承接里有零消费者的导出与字段（旧判定链残留），测试还在给死代码上保险
- **状态**：已修复（删 alertedStations / hasReportToday / scannedFeeds / finishedAt / triggerSource 及其死代码测试）
- **位置**：front/app/features/home/composables/deriveHomeMap.ts:348（`alertedStations`）、:562（`hasReportToday`）、:857、:868；front/app/api/normalizers/homeMap.ts:184-187、:501-503、:515
- **问题**：全仓（排除测试与定义文件）grep：`alertedStations` 0 处、`hasReportToday` 0 处——它们是旧 `no_report_today` 告警与旧聚焦循环的残留，新链路已由 `stuckStations()` / `dailyReportTodayState()` 取代，但导出、`HomeMapDerivation` 字段、以及「日报派生（不变）」里对 `hasReportToday` 的测试都还在。D4 结论「只留首页要用的字段」，但归一出的 `HomeDailyReportRun.finishedAt` / `triggerSource`、`HomeAutoRefreshScheduler.scannedFeeds` 同样零消费者（`lastRunStartedAt` 与 `status` 有）。`isPipelineHalted` / `derived.halted` 也是 0 处，但 design Context 已声明留给 `rework-home-scene-flow-and-art` 消费，不在此列。
- **证据**：`grep -rnE "alertedStations|hasReportToday|scannedFeeds|triggerSource" app --include=*.vue --include=*.ts | grep -v .test. | grep -v deriveHomeMap.ts | grep -v normalizers/homeMap.ts` → 仅 `app/types/discovery.ts` / `app/api/discovery.ts` 的同名无关字段。
- **建议**：删 `alertedStations()` / `hasReportToday()` 及 `HomeMapDerivation` 两字段与对应「不变」测试；D4 三字段二选一——接进 ① 推手文案（`scannedFeeds`）或删，并在 design D4 回写实际保留清单。

### R-6 2026-12-07【Medium】D7 与 ui-primitives spec 写「AppProgress 包 Nuxt UI Progress（多段 values）」，实现的多段分支绕过 Nuxt UI 直接用 reka-ui
- **状态**：已修复（design D7 结论改为「单段包 Nuxt UI Progress、分段与不确定态在外壳内直接用 reka-ui」；ui-primitives delta 核对无「多段 values」字样）
- **位置**：front/app/components/ui/AppProgress.vue:33（单段 `UProgress`）、:44（多段 `ProgressRoot`）；openspec/changes/rework-home-flow-status/design.md:65；openspec/changes/rework-home-flow-status/specs/ui-primitives/spec.md:5
- **问题**：spec SHALL「`AppProgress` 包 Nuxt UI `Progress`：支持单段与多段」，D7 结论「包 Nuxt UI `Progress`（多段 `values` 对应『今日完成 + 排队中』）」。实现：只有单段走 `UProgress`；多段（首页唯一用到的形态）用 reka-ui `ProgressRoot` + 两个 `ProgressIndicator` 自拼。实现本身没问题（已核对 Nuxt UI `Progress.vue`：`values` 不存在，`max` 为数组时是「步骤」语义，做不了两段堆叠；theming.md 也如实登记「单段用 `UProgress`，分段及不确定态用 reka-ui `Progress`」），可访问名 / 范围 / 减动无过渡都满足。问题在制品字面与实现不一致，归档同步主 spec 时会把「包 Nuxt UI」带进主库。
- **证据**：`front/node_modules/@nuxt/ui/dist/runtime/components/Progress.vue` props 无 `values`；`theming.md` 登记行；AppProgress.test.ts 三条用例经桩 `UProgress`（内含真 `ProgressRoot`）断言 aria 属性通过。
- **建议**：回写 D7 与 ui-primitives spec 措辞为「单段包 `UProgress`；多段 / 不确定态用 reka-ui `Progress`（`UProgress` 的底层）」，与 theming.md 对齐。

### R-7 2026-12-07【Medium】文档漂移三处：flow 仍写「②『看队列』去调度器页」、红线 2 正文漏列两种卡住、design D3 结论漏 `stopped`
- **状态**：已修复（flow:17 改为「② 看队列同样开抽屉、按出事引擎开对应队列」；红线 2 细节补「定时被关 / 跑完记错」两种卡住；design D3 结论补 stopped 与 last_execution_time）
- **位置**：docs/reference/flow/home-pipeline.md:17、:81；openspec/changes/rework-home-flow-status/design.md:41
- **问题**：① flow:17 沿用上一 change 的「②『看队列』仍去 `/settings?section=runtime-status&tab=schedulers`」——新 ② 完整卡没有任何叫「看队列」的按钮，补全失败脚注是「看调度器」（去向相同、名字不同），健康态次操作是「看订阅源」；② flow:81 红线 2 正文解释 ⑧ 时只写「只有过了兜底再宽限 15 分钟仍无报…才算卡住，才进 ⑧ 的停摆计数」，漏了「跑失败」「定时没开」两种同样进 ⑧ 停摆计数的卡住，与同文 :17、:88（红线 9）三处并列的写法不一致；③ design D3 结论的状态顺序「已出 → 等队列 → 生成中 → 未到点 → 0 板成稿 → 跑失败 → 该出没出」没有把 1.6 追加的 `stopped` 补进去（伪代码段与 Open Questions 有，结论段没有）。
- **证据**：三处原文见位置；代码侧 ② 卡动作 = `HomeStationPanel.vue:47-58`（alerts 的 `view_schedulers`「看调度器」+ 脚注 `content_failed` → 「看调度器」+ 健康态「看订阅源」）。
- **建议**：flow:17 改「② 补全失败『看调度器』去调度器页」；flow:81 补齐「跑失败 / 定时没开 / 该出没出」三种；design D3 结论补 `stopped`。

### R-8 2026-12-07【Medium】Scenario「卡面无技术字」的 grep 命令按字面执行不是 0，当门禁跑会误红
- **状态**：已修复（Scenario「卡面无技术字」改为只查 <template> 段，script 段与注释不在限）
- **位置**：openspec/changes/rework-home-flow-status/specs/home-pipeline-map/spec.md:185-188
- **问题**：Scenario 写「对卡 / 弹窗 / 阅读层的模板与文案文件执行 `grep -c -E 'attempt_count|cluster_label|analysis_paused|ai_healthy|/api/|board-hit-stats|ai_health_routes'` → 结果为 0」。对首页 18 个卡面相关文件按字面跑：HomeFunctionDialog.vue 1、HomeControlBar.vue 1、HomeDockTagging.vue 1、deriveHomeMap.ts 4——命中全部在 `<script>`（`alert?.kind === 'analysis_paused'` 这类 kind 字面量）或头注释，`<template>` 段逐文件 awk 扫描为 0。实现满足 Scenario 意图（用户可见文案无技术字），但验证命令字面不成立；归档同步到主 spec 后 verify 阶段照命令跑会红。
- **证据**：命令与结果见「四、不变量 grep 记录」第 3 条。
- **建议**：Scenario 的命令改成只扫模板段（如 `awk '/^<template>/{t=1} t' <files> | grep -c -E …`）或把措辞改成「模板与用户可见字符串」，并在 tasks §7 补这一条的实际执行方式。

### R-9 2026-12-07【Medium】② 打标格底部「看队列」在只有向量积压时固定打开打标队列
- **状态**：已修复（② 格「看队列」按告警的 queue 开对应队列，无告警默认打标）
- **位置**：front/app/features/home/components/HomeDockTagging.vue:102
- **问题**：底部动作链 `halt → 按告警去向` / `unknown → 重试` / 其余 `emit('open-queue', 'tag')`。阶段为关注且告警在 ④（`embedding_backlog`，判词「排队 N 标签，在消化」）时，格内唯一按钮「看队列」打开的是打标队列 drawer，与判词说的那台引擎对不上。spec 站点层条件表 ④ 关注行的动作是「看队列」（④ 的队列），坞格是对它的编排。`halt` 分支已按 `alert.queue` 分流，关注态没沿用。
- **证据**：代码；HomeForegroundDock.test「窄屏只隐藏纯说明字；脚注可分别打开各自队列」只测了脚注两条链接的 `['tag'], ['embedding']`，没测关注态底部按钮。
- **建议**：底部「看队列」取 `alert?.queue ?? 'tag'`，补一条用例。

### R-10 2026-12-07【Low】`!ai_healthy` 而 ③④ 路由可达时站点层无停机行（疑似违反红线 3）
- **状态**：误报丢弃（核实后端 `aihealth.go:74-77` `coreHealthCapabilities = {embedding, topic_tagging}`，`ai_healthy` 与 ③④ 引擎行同源同拍；除降级去抖瞬态外不成立）
- **位置**：front/app/features/home/composables/deriveHomeMap.ts:236-281、:130-133
- **问题**：曾怀疑 `isPipelineHalted()` 为 true 时站点层可能无任何行。
- **证据**：`backend-go/internal/platform/aihealth/aihealth.go:411-422` 核心路由硬条件只看 embedding 与 topic_tagging；`analysispause/gate.go:56` `UserPaused() || !aihealth.Healthy()`。

### R-11 2026-12-07【Low】兜底宽限边界用 `>` 而非 `>=`（23:45:00 整不算「过了 15 分钟」）
- **状态**：误报丢弃（spec 写「过了兜底时刻 15 分钟」，`nowMs > deadline + 15min` 是字面；测试已钉 23:45:00 不亮、23:45:01 亮）
- **位置**：front/app/features/home/composables/deriveHomeMap.ts:709
- **问题**：曾怀疑边界差一秒。
- **证据**：deriveHomeMap.test.ts `it.each`「兜底 + 宽限那一秒 → 还没过」「兜底 + 宽限后一秒 → 该出没出」两条。

## 二、旧能力去向表（capability-parity，旧调用点按 `git show HEAD:<path>` 核对）

| 旧能力 | 旧调用点（HEAD） | 新去向 | 结论 |
| --- | --- | --- | --- |
| 下一步「处理订阅源」 | `selectNextStep` stage 1 就地型 → ① | 同；触发条件收窄为 ① 卡住（自动刷新没在跑 / 全部报错） | 保持 |
| 下一步「处理打标」 | 固定 ③ | 就地型去出问题的引擎所在站（③ 或 ④）；引擎没配改跳转型「去配 AI」直达能力路由 | 保持（1.6 增强） |
| 下一步「进叙事工坊」（卡在版块） | stage 3 跳转 `/tags` | 分支删除（spec 明令、tasks 1.5 验证 `grep 卡在版块 = 0`）；③ 格底部「进叙事工坊」与 ⑤ 完整卡「进叙事工坊」仍到 `/tags` | 按契约删除 |
| 下一步「读日报」（今日未出报） | `no_report_today` 关注行 → 日报阅读层 | 未到点不再当异常；零卡住时主动作「读日报」→ 日报阅读层；④ 格「读最近一期 / 读日报」；⑧ 完整卡「读最近一期」（仅有最近一期时列） | 保持 |
| 下一步「去添加订阅源」/「重试」 | 同 | 同；「重试」走 `usePollBundle().reconcileNow()` + `data.load()`，无新定时器 | 保持 |
| 顶栏「N 站需要关注」聚焦循环 | `alertedStations`（卡住 + 关注） | 「N 处卡住」只循环 `stuckStations`（卡住）；「M 处留意」无动作 | 按契约变更 |
| 站点卡「看队列」③④（`tag_failed` / `analysis_paused` / 积压） | `settingsPathRuntimeQueue` → 首页内 drawer | 保持；终态失败脚注「重试」也走 drawer（内含「重试失败任务」） | 保持 |
| 站点卡「看信源」（`feed_errors` / `dock_idle`） | `SETTINGS_PATH_FEEDS` | ① 脚注「看信源」、② 等首批「看信源」、① 过半 / 全部报错 | 保持 |
| 站点卡 `content_failed` | action `view_queue` 但路径是调度器页（标签与去向不符） | 「看调度器」→ `/settings?section=runtime-status&tab=schedulers` | 修正（标签与去向一致） |
| 站点卡「去配 AI」 | `aiConfigDestination()` | 保持；没配 → 能力路由、连不上 → 供应商；⑨ 弹窗「去配 AI」保持；没配引擎卡与 ② 格底部新增入口 | 保持 |
| 站点卡「读最近一期」（`no_report_today`） | `read_latest_report` | 日程脚注「读最近一期」 | 保持 |
| 全局动作 add_feed / resume_analysis / create_board / generate_report | `runStatusAction` | 未改（`generate_report` 仍是跳 `/tags`，不触发生成） | 保持 |

**遗漏**：无。

## 三、主故事走查（按代码链路 + 临时 bundle 实测，未开浏览器）

1. **引擎连不上 →「下一步 · 处理打标」→ 相机到 ④ + ④ 卡打开 → 卡里去供应商**：`embedding_unreachable`（halted，`actionPath = /settings?section=ai-providers`）→ 阶段 2 halted → `nextStep = {in-place, station 4, 卡在打标, 处理打标}` → `HomeMap.runDockAction` → `focusAndOpenStation(4)` → `focusStation` + `openStation(4, false)`（④ 是 panel 站，`activeStation = 4`，完整卡打开）→ ④ 卡按钮「去配 AI」（`actionLabels[configure_ai]`，spec 站点层表原文「去配 AI（供应商）」）→ `navigate('/settings?section=ai-providers')`（路由存在，`SettingsWorkspace.vue:44`）。**不断**。备注：完整卡按钮文案是「去配 AI」而非 brief 写的「去供应商」；「去供应商」是 ② 格底部按钮（`HomeDockTagging.haltLabel`，ui-design D8）。
2. **日报过兜底没出 →「下一步 · 处理日报」→ `/tags`**：`daily_report_overdue` → 阶段 4 halted → `nextStep = {jump, destination '/tags', 该出没出, 处理日报}` → `navigateToDestination('/tags')`。**不断**。
3. **正常晚上 →「读日报」→ 阅读层**：零卡住零关注 → `nextStep = {jump, destination 'daily-report', 全线就绪, 读日报}` → `openLatestDailyReport()` → `emit('open-daily-report', { date })`。**不断**。
4. **源过半报错（关注）→ 顶栏「1 处留意」→ ① 卡里「看信源」**：`feed_errors_majority` → `attentionStageCount = 1`、`stuckCount = 0` → 顶栏「1 处留意」（span，无动作）；点 ① → 完整卡状态句「17 个源报错，超过一半」+「看信源」→ `/settings?section=feeds`。**不断**。

补一条与 R-3 相关的走查：**只有发现引擎连不上** → 顶栏「1 处卡住」（点击只移相机到 ⑨，不开弹窗）+ 坞「全线就绪 · 读日报」——链路本身通，但两句矛盾（见 R-3）。

## 四、不变量 grep 记录（命令与结果，均在 `front/` 下执行）

1. 红线 1（首页不自动触发）：`grep -rnE "\.(run|trigger|generate|retryAll|refreshAll|regenerate|rebuild|backfill|accept|dismiss|setAnalysisPaused|…)\(" app/features/home` 排除场景运行时与数组方法后，仅 `HomeFunctionDialog.vue` 的 `acceptRecommendation / dismissRecommendation`（用户点「采纳 / 忽略」）与 `HomeMap.vue` 的 `setAnalysisPaused`（用户点暂停 / 恢复）——都是用户主动动作，本 change 未新增写调用；`runStatusAction('generate_report')` 是 `navigateTo('/tags')` 不触发生成。**通过**。
2. 红线 8（无新轮询）：`grep -rnE "setInterval|setTimeout|usePoll|new Fetch|useIntervalFn|useTimeoutFn|\$fetch|useFetch" app/features/home` → 只命中 `useHomeMapData.ts` 既有 `usePollBundle().ensureStarted()` 与 `HomeMap.vue` 既有 `reconcileNow()`；useHomeMapData.test「同周期仅九个轻量 GET 各一次；不新增定时器、轮询源或焦点触发器」在跑。**通过**。
3. 卡面文案纪律（spec Scenario 三条，对首页 18 个卡面相关文件）：
   - 技术字 `grep -c -E 'attempt_count|cluster_label|analysis_paused|ai_healthy|/api/|board-hit-stats|ai_health_routes'`：非 0 文件 HomeFunctionDialog.vue 1 / HomeControlBar.vue 1 / HomeDockTagging.vue 1 / deriveHomeMap.ts 4；`awk '/^<template>/{t=1} t && /…/'` 逐文件扫模板段 → **0 行**。用户可见文案无技术字；命令字面问题见 R-8。
   - `grep -c '—'`：模板文件全 0；deriveHomeMap.ts 1 处在头注释（中文破折号）。**通过**。
   - `grep -nE '夹具|实测|未接接口|fixture'` → 0。**通过**。
   - `grep -rnE "今日入库|等重试|卡在版块|引擎不可达" app/features/home`（排除测试）→ 0；`grep -rn "21:00" app/features/home` → 0；`grep -rc 'role="progressbar"' app/features/home/components/*.vue` → 全 0。**通过**。
4. 红线 2（顶栏不点名、N 与坞同源）：HomeControlBar.vue 态势段只有「全局句 / N 处卡住 / M 处留意 / 全线正常 / 读取失败 / 骨架」；`analysis_paused` 全局句显示「分析已暂停」（全句只在 `data-full-message`）；`stuckCount` / `attentionStageCount` / `stuckStations` 与坞同取 `HomeMap.derived`。**通过**。
5. 红线 4 / 5（拿不到不填 0、向量段缺失 ≠ 清空、量纲不相加）：`HomeEngineCard.vue` `pending == null` / `completedToday == null` / `progress == null` 分别不渲染；`HomeDockTagging` 段缺失 → `state 'missing'`「没拿到 + 重试」无进度条；`drained` 是两段各自 `pending + processing === 0` 的与，不是相加；「还剩 N 篇」只取 `tagQueue.pending`；`HomeStationPanel` ③④「看队列」在队列为 null 时不加。**通过**。
6. 红线 3：`isPipelineHalted()` = `pollReconciled ? analysisPaused || !aiHealthy : false`，与诊断归属分离（测试「节点停机判定独立于诊断归属」）。**通过**。
7. 站点层条件表 16 行 + 脚注表 9 行文案与去向逐字对表：全部一致。两处 spec 内部措辞差异（不算实现问题）：脚注表「正文补全 N 篇失败（终态）」而同表 Scenario「源报错与补全失败」与实现都不带「（终态）」；脚注表 ⑧ 未到点写「今晚 HH:MM 出报」而「④ 日报阶段按日程判定」段与实现是「今晚 HH:MM 出报 · 还有 N 分」。

## 五、design 落点复核（D1–D11 + 1.6 两条）

- D1 `deriveHomeMap.ts:stationAlerts` ✓、D2 `:TAG_PENDING_BACKLOG_THRESHOLD` ✓、D3 `:dailyReportTodayState` ✓、D4 `normalizers/homeMap.ts:DailyReportSchedulerRaw` ✓、D5 `:capabilityState` ✓、D6 `:selectNextStep`（模块内私有函数，存在）✓、D7 Scenario「进度条只经 AppProgress」✓（ui-primitives spec:15）、D8 `HomeDockTagging.vue` ✓（五个展示组件均存在且经坞的测试按角色 / 可访问名断言，无独立测试文件）、D9 `homeStationSummary.ts` ✓（与 `HomeDockReport.vue` 都调 `dailyReportTodayLabel()`，`grep 21:00` 为 0）、D10 `HomeForegroundDock.vue` ✓（`.meta-link` 不隐藏、`@media (width < 1240px)` 只隐藏 `.meta-secondary`，测试读源码钉住）、D11 `deriveHomeMap.test.ts` ✓、1.6 ①② 均有承接（`stopped` 态 + ⑧ 停摆行 + `nextStep` 调度器页去向；`_unconfigured` 分流）。tasks §5 测试 / §6 文档 / §7 验证三节齐。
- 「有结论无下游承接」：D4 归一字段中 `scannedFeeds` / `finishedAt` / `triggerSource`、D6 拆分后残留的 `alertedStations()` / `hasReportToday()` → 见 R-5；D7 手段与实现不一致 → 见 R-6；D3 结论漏 `stopped` → 见 R-7。其余无。

## 六、移交（跨类，判定归 ui-review，不在此展开）

- `HomeDockReport.vue:41` 上午「还有 N 分」会出现「今晚 21:00 出报 · 还有 660 分」（bundle 实测 10:00），是否只在临近出报时才显示分钟数。
- `HomeDockArticles.vue:59` 脚注「正文补全 N 篇失败」是链接，文案不带去向（点了去调度器页），与同排「N 个源报错 →」不一致。
- `HomeFunctionDialog.vue:172` ⑨「去配 AI」是裸 `NuxtLink`，ui-design 复用表写 `AppButton`。
- 首屏端点先于 poll 对账返回的瞬态（未实测）：`loading=false` 且 `pollReconciled=false` 时四格胶囊短暂显示「读取失败」而非骨架。
- 完整卡 ④「去配 AI」与 ② 格「去供应商」两套叫法是否统一（各自符合 spec 表与 ui-design D8）。

## 七、审毕无发现

- 审毕无发现（审查范围：归一层 next_run 单位与裁字段——epoch 秒→毫秒、ISO 兼容、0/null/非法→null、只留 daily_report 与 auto_refresh 两行、last_error 空串与 null 分开，useHomeMapData.test 两条归一用例在跑）
- 审毕无发现（审查范围：useHomeMapData 的 now 透传与轮询——now 原样取 poll:server-time，无新 timer，watch 既有对账戳）
- 审毕无发现（审查范围：红线 1 / 2 / 3 / 4 / 5 / 8 的实现与 grep 验证，见第四节 1–6 条）
- 审毕无发现（审查范围：站点层条件表 16 行与脚注表 9 行的条件、阈值、因果句、动作去向逐字对表；判定顺序、过半 ≥ 1/2、宽限 15 分钟、未到点比墙钟、服务器时区解析、stopped 三前提、③④ 同站只出一条）
- 审毕无发现（审查范围：AppProgress 可访问性——aria-label / valuemin / valuenow / valuemax / valuetext 经 reka-ui 真组件断言，max=0 兜底，多段无过渡）
- 审毕无发现（审查范围：事件契约——HomeForegroundDock 八个 emit、HomeStationPanel 四个 emit、HomeControlBar focus-station 在 HomeMap 全部有绑定且有子组件来源，无悬空监听）
- 审毕无发现（审查范围：测试质量——12 文件单跑全绿；结构为用户故事主线 + 两条有来源的 Bug 回归 + 日报状态机 it.each 边界，无逐 Scenario 白盒账本、无快照测试；除 R-1 指出的夹具形状外，toMatchObject 均为合理的子集断言）
- 审毕无发现（审查范围：文档一致——theming.md 的 AppProgress 登记行与 map.md 的组件 / 函数入口与代码一致；flow 文档三处漂移见 R-7）
- 审毕无发现（审查范围：settings 四条去向路由与 runtime-status 两个 tab 在 SettingsWorkspace.vue / legacyRedirects.ts 均存在）

## 目标对账

- G1：到了
  - 依据：判定层改四分法（通断 / 快慢 / 瑕疵 / 日程），源报错只做脚注或关注、日报未到点 / 等队列 / 兜底强制都不算卡住；`deriveHomeMap.test.ts`「6 个源报错 + 日报未到点 → 四格在流、下一步『全线就绪』」；截图 `ui-verification/a1-s1-all-clear-editorial-1440x900.png`（6 个源报错、未到点，顶栏「全线正常」）
- G2：到了
  - 依据：四格 = 判词胶囊 + 一个主视觉 + 推手 + 一个动作；② 两条队列各一条进度条带模型名，没配换成「去配 AI」直达能力路由；`HomeForegroundDock.test.ts` / `AppProgress.test.ts`；截图 `a1-s1-all-clear-editorial-1440x900.png`（四格四件套）、`a4-s4-embedding-unconfigured-editorial-1440x900.png`（虚线空槽 + 「去配 AI」）
- G3：到了
  - 依据：日报日程态机 `dailyReportTodayState()`，按 `schedule_time` 墙钟判未到点、队列未清判等队列、过了兜底 + 15 分钟无报或跑失败才卡住；`deriveHomeMap.test.ts` 日程用例；截图 `a1-s1-all-clear-editorial-1440x900.png`（「今晚 21:00 出报」）、`a5-s5-report-waiting-queue-editorial-1440x900.png`（「等打标清空再出报（还剩 40 篇）· 最晚 23:30」，顶栏全线正常）、`a13-s6c-report-run-failed-editorial-1440x900.png`（跑失败亮灯）
