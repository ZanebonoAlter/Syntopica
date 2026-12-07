<!-- complexity: complex -->
<!-- ui-impact: minor -->

# Tasks · rework-home-flow-status

> 契约源：`specs/home-pipeline-map/spec.md`、`specs/home-pipeline-data/spec.md`、`specs/ui-primitives/spec.md`、`design.md`（D1–D11 + 核心逻辑伪代码）、`design-diagram.md`（三条管线 + 日报状态机 + 顶栏取数）、`ui-design.md`（minor：复用 / 状态契约 + 版式定稿 + 实现注意四条）。前置 change `2026-12-06-rework-home-map-content-first` 已归档，不得重复其成果。目标编号见 `intent.md`（G1 不再把正常当异常 / G2 面板一眼给结论 / G3 日报按日程走）。

## 1. 判定层（`deriveHomeMap.ts`）→ G1、G3

- [x] 1.1 用例先行：把 `front/app/features/home/composables/deriveHomeMap.test.ts` 改成新契约的可观察用例——用户故事主线（S1 真实基线快照 → 全线正常 + 下一步读日报；引擎连不上 → 卡住 + 主动作；只有关注 → 留意、下一步仍是读日报；空库 → 去添加订阅源；poll 未对账 → 未知 + 重试）+ 两条有来源的 Bug 回归（① 正常快照被判「卡在文章」；② 21:00 前未出报被当异常、三份实现漂移），日报状态机用 `it.each` 覆盖边界跃迁；不提交逐 Scenario 白盒表，开发期探针用完删；先跑出红 —— 验证：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts --maxWorkers=2` 实现前为红、实现后全绿
- [x] 1.2 `capabilityState()` 改四态（`unconfigured / unreachable / reachable / unknown`），`aiConfigDestination()` 按四态给去向，文案区分「没配」与「连不上」—— 验证：用例「没配与连不上是两种状态」「无 route 去能力路由」「有 route 不可达去 AI 供应商」全绿
- [x] 1.3 `stationAlerts()` 按 spec「站点层条件表与动作去向」重写（卡住 / 关注两级），瑕疵不再进告警；新增 `stageNotes()` 产出脚注与日程句；阈值常量 `FEED_ERROR_ATTENTION_RATIO = 0.5` 与 `REPORT_OVERDUE_GRACE_MINUTES = 15` 落在 `deriveHomeMap.ts`，队列阈值沿用 `TAG_PENDING_BACKLOG_THRESHOLD` —— 验证：用例「几个源报错不算卡住」「过半源报错算关注」「自动刷新没在跑算卡住」「终态失败只是脚注」「源报错与补全失败」「空转」全绿
- [x] 1.4 `dailyReportTodayState()` 重写为日程态机（已出 / 等队列 / 生成中 / 未到点 / 0 板成稿 / 失败 / 该出没出 / 未知），新增 `dailyReportTodayLabel()` 给文案；出报与兜底时刻读字段 —— 验证：用例「日报未到点不是告警」「到点等队列不是告警」「过兜底没出报是卡住」「跑了但零成稿是事实不是异常」全绿，且 `grep -n "21:00" front/app/features/home/composables/deriveHomeMap.ts` 结果为 0
- [x] 1.5 `stageAlerts()` 增 `unknown` 档（判据缺失）；`alertedStationCount()` 拆为 `stuckCount()`（卡住阶段数 + ⑥⑨ 停摆站数）与 `attentionStageCount()`；`selectNextStep()` 只扫 `halted`，reason 三种（卡在X / 没有卡住的阶段 / 全线就绪），删除「卡在版块」分支 —— 验证：用例「第一个异常阶段拿主动作」「只有关注时下一步不指向它」「全线就绪」「判据缺失是未知不是正常」全绿；`grep -c "卡在版块" front/app/features/home/composables/deriveHomeMap.ts` 结果为 0
- [x] 1.6 用户追加（2026-12-06 拍板）两处判定层补行：①「日报定时没开」卡住行——`dailyReportTodayState()` 在已出之后增 `stopped` 态（poll 对账成功且 `daily_report` 行不在清单或 `status` 已关闭），`stationAlerts()` 出 ⑧ 停摆级行「日报定时没开，今晚不会出报」→ 看调度器，`nextStep` 给「日报定时没开 · 看调度器」（跳转型新增调度器页去向）；② 下一步的引擎分流——没配（`*_unconfigured`）→ 跳转型「卡在打标 · 去配 AI」直达 `aiConfigDestination()`，连不上 / 已暂停 → 就地型「卡在打标 · 处理打标」且去出问题的引擎所在站（③ 或 ④，不再固定 ③）；下游映射（步骤条、今日句、`HomeMap.runDockAction` 按 destination 导航）跟上 —— 验证：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts --maxWorkers=2` 新增「日报定时没开算卡住」「没配引擎时下一步是去配 AI」「连不上时去出问题的站」用例全绿；`openspec validate rework-home-flow-status` valid

## 2. 数据层（归一与快照）→ G1、G3

- [x] 2.1 `front/app/api/normalizers/homeMap.ts`：`DailyReportSchedulerRaw` 放开 `next_run` / `last_run_summary`（`report_count` / `finished_at` / `trigger_source`）/ `database_state.last_error`，归一为 `nextRun` / `lastRun` / `lastError`；从 `schedulers[auto_refresh]` 归一 `status` / `lastRunStartedAt` / `scannedFeeds`；快照带 `now`（取 `poll.server_time`）—— 验证：`cd front && pnpm test:unit features/home/composables/useHomeMapData.test.ts --maxWorkers=2` 新增「放开字段」「裁掉其余调度器」用例全绿
- [x] 2.2 文案口径：入库数字一律写「近 24 小时入库」，归板率带「近 7 天」，终态失败不写「等重试」—— 验证：`grep -rn "今日入库\|等重试" front/app/features/home` 结果为 0

## 3. 界面层 → G2、G1

- [x] 3.1 新增 `front/app/components/ui/AppProgress.vue`（包 Nuxt UI `Progress`，支持单段 / 多段，带可访问名与现在值 / 最大值，减少动态效果下无过渡）+ `AppProgress.test.ts`；按 `code-style.md` §12 新增控件三步登记 `docs/reference/standard/frontend/theming.md` 统一组件表 —— 验证：`cd front && pnpm test:unit components/ui/AppProgress.test.ts components/ui/primitives-contract.test.ts --maxWorkers=2` 全绿，守卫基线未上调
- [x] 3.2 新增 feature-local 展示组件（`front/app/features/home/components/`）：`HomeStagePill.vue`（状态胶囊，不可点）、`HomeDotMatrix.vue`（点阵：`total` / `filled` / `alert`）、`HomeEngineCard.vue`（模型短名、排队大数字与单位同行、完成数、底部 `AppProgress`、连不上 / 已暂停徽标、没配空槽）、`HomeBoardRanking.vue`（前 4 名 + 档位分布带，数字写在带上方「关注 N · 常温 M」）、`HomeStepBar.vue`（现在 → 出报 → 兜底三节点）—— 验证：不单独建测试文件，经 3.3 的 `HomeForegroundDock.test.ts` 按角色 / 可访问名断言其渲染（不提交白盒账本）
- [x] 3.3 重写 `HomeDockArticles.vue` / `HomeDockTagging.vue` / `HomeDockBoards.vue` / `HomeDockReport.vue` 为「判词 + 一个主视觉 + 推手 + 一个动作」编排：头部状态胶囊、说明句固定两行高且不用省略号截断、主视觉区 96px 四格顶边对齐、文字不折行、元信息一行、动作贴底；四态齐全（骨架 / 空库 / 读取失败 / 正常），段缺失不画条不填 0 —— 验证：`cd front && pnpm test:unit features/home/components/HomeForegroundDock.test.ts --maxWorkers=2` 重写后全绿（含「每格一个主视觉且不折行」「没配引擎卡变空槽」「段缺失不画条」）
- [x] 3.4 `HomeForegroundDock.vue`：阶段铺底只跟 `attention` / `halted`（`unknown` 不铺底、显示读取失败 + 重试）；窄屏（<1240px 横向滚动）下 `.meta-link` 永不隐藏、只允许隐藏 `.meta-secondary`，动作行固定可见；折叠摘要条 reason 与展开态同源 —— 验证：用例「阶段告警级取最严重」「窄屏保留脚注动作」「折叠偏好持久化」全绿
- [x] 3.5 `HomeDockNextStep.vue` 与 `homeStationSummary.ts`：下一步只认卡住、reason 三种；「今天没出报」的文案与判定统一改为调用 `dailyReportTodayLabel()`，删掉 `homeStationSummary.ts` 与 `HomeDockReport.vue` 里各自拼的句子与 `|| '21:00'` 兜底 —— 验证：`grep -rn "21:00" front/app/features/home/components` 结果为 0；`HomeStationPanel.test.ts` 中 ⑧ 今日句用例全绿
- [x] 3.6 `HomeControlBar.vue`：态势段四态互斥（全局问题 ＞「N 处卡住」＞「M 处留意」＞ 全线正常），N、M 取自 `stuckCount()` / `attentionStageCount()`；「N 处卡住」点击仍是聚焦下一个卡住站并开完整卡（⑨ 只移相机），「M 处留意」无动作；顺手清掉 `HomeControlBar.vue` 里的字面量 `z-index: 1`（上一 change 遗留，`primitives-contract.test.ts` 当前就红在这一处）—— 验证：`cd front && pnpm test:unit features/home/components/HomeControlBar.test.ts components/ui/primitives-contract.test.ts --maxWorkers=2` 全绿（含「只有关注时显示留意」「三态优先级」「已清零清单零字面量层级」）
- [x] 3.7 `HomeStationPanel.vue` / `HomeBadgesLayer.vue`：完整卡一句话状态跟随新告警，脚注级问题（几个源报错 / 终态失败 / 正文补全失败）以次操作出现（看信源 / 重试 / 看调度器）；徽章两级样式与 `data-level` 映射不变，只是不再因脚注亮起 —— 验证：`cd front && pnpm test:unit features/home/components/HomeStationPanel.test.ts features/home/components/HomeBadgesLayer.test.ts --maxWorkers=2` 全绿（含「脚注级问题在完整卡里仍可处理」「瑕疵不打徽章」）

## 4. Review 与验收 → G1、G2、G3

- [x] 4.1 派 `code-review` 子线程聚焦 review（审查 change 制品 + 本 change 的 diff：判定层逐条对 delta spec Scenario、界面层对 ui-design 契约、跨模块一致性：顶栏 / 坞 / 徽章 / 站点卡是否同源），意见按 High / Medium / Low 处置后在 `openspec/changes/rework-home-flow-status/review.md` 建账 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/rework-home-flow-status` 通过，High 条目状态均非「待处理」—— 实跑：code-review 建账 11 条（1 High + 8 Medium 已修复、2 Low 误报丢弃），`review-trace.sh` 通过，无「待处理」
- [x] 4.2 视觉取证：agent-browser 在 1440×900 / 1920×1080 双主题与 1240（坞内横向滚动）下截首页各态，对照 `ui-prototype/states/strips/` 建账 `openspec/changes/rework-home-flow-status/ui-verification/report.md`，重点核 `ui-design.md`「实现注意」四条（分布带数字在带上方、判定句不截断、窄屏脚注动作仍在、引擎卡「0 排队」同行）—— 验证：`bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-flow-status` 通过 —— 实跑：20 张（10 业务态 + 2 交互 + 双视口双主题 + 1100 横向滚动），三轮取证记录在 `ui-verification/evidence.md`
- [x] 4.3 派 `ui-review` 子线程按截图证据做 UI 验收（四态 / 交互与文案 / 双视口 / 原型契约对照），发现回修后重截 —— 验证：`ui-verification/report.md` 中无未处置的 fail 条目 —— 实跑：初判 35 pass / 4 fail / 11 未覆盖 → 返工 4 条（元信息行单行、窄屏分隔符、② 脚注保留对象与「失败」、格级不另放「重试」）→ 复核 41 pass / 0 fail / 9 未覆盖，主线程逐张看图后签署

## 5. 测试 → G1、G2、G3

- [x] 5.1 影响包判定：`bash scripts/harness/change-scope.sh`（路径 → 命令映射），按输出跑受影响包，不跑全量—— 实跑：`change-scope.sh` 对混合脏树给出 `go test -short ./internal/admin/...` + `pnpm lint`；其中后端命中来自无归属的 `job_daily_report*.go` 脏文件（非本 change），本 change 只有前端改动 → 跑前端
- [x] 5.2 前端单测（受影响文件，参数不带 `--`）：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts features/home/composables/useHomeMapData.test.ts features/home/components/HomeForegroundDock.test.ts features/home/components/HomeControlBar.test.ts features/home/components/HomeStationPanel.test.ts features/home/components/HomeBadgesLayer.test.ts components/ui/AppProgress.test.ts components/ui/primitives-contract.test.ts --maxWorkers=2`—— 实跑：12 文件 / 207 测试全绿（含 HomeReadingLayer、AppProgress、primitives-contract、layout-contract）
- [x] 5.3 前端静态检查：`cd front && pnpm lint && pnpm exec nuxi typecheck`—— 实跑：lint 0 error（5 warning 全在域外文件）；typecheck exit=0（0 错）
- [x] 5.4 域外红：撞见非本 change 引起的红测试 → `bash scripts/harness/test-patrol.sh --register <test_id> --context rework-home-flow-status` 登记后继续；本 change 自己的红先修—— 实跑：本轮唯一一条红是 `primitives-contract.test.ts`（`HomeControlBar.vue` 字面量层级，属本 change 辖区，已随 3.6 修掉转绿）；未撞见域外红，无需登记
- [x] 5.5 后端：本 change 无后端改动，不跑后端测试（`change-scope.sh` 若命中后端包，核对脏文件归属后再决定）—— 实跑：本 change 无后端改动；`change-scope.sh` 命中的 `internal/admin/...` 是无归属脏文件（日报 tag observation 相关），不属本 change → 不跑后端测试

## 6. 文档 → G1、G2、G3

<!-- doc-impact: flow,standard -->

- [x] 6.1 `docs/reference/flow/home-pipeline.md`：「需求说明」前景坞段改写为四件套（判词 + 主视觉 + 推手 + 动作：源健康点阵 / 两张引擎卡 / 排行榜 + 分布带 / 覆盖点阵 + 步骤条）、顶栏段改「N 处卡住 / M 处留意」、「链路设计」阶段聚合图换成三条管线（可引 `design-diagram.md`）；**不变量 2 改写**（聚合数量只数卡住、关注另计、因果句仍只在站点）、**不变量 9 补日程判定**（到点等队列、兜底强制、宽限 15 分钟）；「变更溯源」留归档时补
- [x] 6.2 `docs/reference/standard/frontend/theming.md`：「统一组件」表登记 `AppProgress`（用途、props、状态、禁写对象：手写 `role="progressbar"`）
- [x] 6.3 `docs/reference/architecture/map.md`：补新增组件入口（`AppProgress`、五个展示组件）与 `stageNotes()` / `dailyReportTodayState()`

## 7. 验证 → G1、G2、G3

- [x] 7.1 `cd front && pnpm lint` → 0 error（域外 warning 另记）—— 实跑：0 error（5 warning 全在域外文件 `useArticleContentView.ts` / `detective-wall/utils.test.ts` / `schedulerMeta.test.ts`）
- [x] 7.2 `cd front && pnpm exec nuxi typecheck` → exit=0—— 实跑：exit=0（0 错）
- [x] 7.3 5.2 列出的受影响文件单测 → 全绿—— 实跑：12 文件 / 207 测试全绿
- [x] 7.4 `grep -rn "今日入库\|等重试\|卡在版块" front/app/features/home --include=*.vue` → 0 行（`.test.ts` 里只剩回归用例断言「不出现等重试」的两行，属预期）→ 实跑：0 行
- [x] 7.5 `grep -rn "21:00" front/app/features/home` → 0 行（出报时刻只来自调度器字段）—— 实跑：0 行
- [x] 7.6 `grep -rc 'role="progressbar"' front/app/features/home/components/*.vue | grep -v ':0'` → 无输出（进度条只经 `AppProgress`）—— 实跑：无输出
- [x] 7.7 `openspec validate rework-home-flow-status` → valid—— 实跑：valid
- [x] 7.8 `bash scripts/harness/diagrams-trace.sh openspec/changes/rework-home-flow-status` → exit=0—— 实跑：exit=0（full，3 张图）
- [x] 7.9 `bash scripts/harness/review-trace.sh openspec/changes/rework-home-flow-status` → 通过—— 实跑：通过（11 条）
- [x] 7.10 `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-flow-status` → 通过 —— 实跑：通过（50 条合法判定：pass 41 / fail 0 / 未覆盖 9）
- [x] 7.11 `bash scripts/harness/doc-impact.sh verify openspec/changes/rework-home-flow-status` → exit=0（声明 flow,standard）—— 实跑：通过（声明 flow,standard；文件 3 个；启发式 ownership）
- [x] 7.12 `bash scripts/harness/check-standards.sh --change rework-home-flow-status` → exit=0 —— 实跑：通过 385 / 失败 0 / 警告 2（两条 WARN 是 home-pipeline-data / home-pipeline-map 主 spec 缺 domain marker 的既有观察期提示，不阻断）
- [x] 7.13 `bash scripts/dev/deploy-frontend.sh`（构建 → 铺 `backend-go/frontend/` → 重启后端 → 健康检查），让日常访问的静态托管跟上 —— 验证：脚本末尾健康检查 200 —— 实跑：✅ 部署完成（构建 → 铺盘 index.html 09:42 → 后端重启 PID 786576 → /health 200）；产物含本轮新增样式类与「四阶段都通」文案
- [x] 7.14 `curl --noproxy '*' -s -o /dev/null -w '%{http_code}' http://localhost:5100/` → 200 —— 实跑：200
