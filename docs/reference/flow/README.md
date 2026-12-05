# 业务流程（Flow）

> **业务设计层 · 五位一体活文档**：每个 flow 文档同时承载「需求说明 + 链路设计 + 业务约束 + 代码索引 + 变更溯源」，按"大功能"切分，跨前后端。
> 本目录**替代原用户手册目录（已删除）** 承接"系统能做什么、怎么用"的说明（面向使用视角的「需求说明」节）；API 参考唯一权威源为 `docs/reference/api/`。

## 这层装什么（五段式）

每个 `flow/<功能>.md` 固定五个二级标题（`scripts/harness/check-standards.sh` A 段校验齐全）：

1. **需求说明** — 功能给用户解决什么问题（面向使用视角）
2. **链路设计** — mermaid 流程图 + 状态流转
3. **业务约束与不变量** — 状态机/幂等/去重/限额等业务红线。**是 constraint-injection extension 的注入数据源（业务规范 what 段）**——apply 改代码前按命中 domain 自动注入 system prompt（见《开发执行规范》§0.6）。注入为双源，执行规范 how 段来自 `standard/` 文档头标 `doc-impact-applies` 且命中的「## Requirements」节。
4. **代码入口** — 后端 handler/service + 前端 feature 入口（含 `backend-go/internal/<domain>/` 包路径，context 靠它关联 flow↔domain）
5. **变更溯源** — archive change 链接表（见《开发执行规范》§12.2）

**不装**：代码怎么写（去 `standard/`）、架构骨架（去 `architecture/`）、跨功能传导耦合（去 `architecture/coupling-map.md`）。

## 权威中英词表（术语统一基准）

flow 文档与 UI 文案统一使用下列译名；与本表冲突的历史写法（如「板块」）属错别字，修正时以本表为准：

| 中文 | 英文/代码标识 | 说明 |
| ---- | -------------- | ---- |
| 版块 | semantic board（`semantic_labels.label_type='board'`） | 用户可管理的长期语义资产；历史误写「板块」一律修正为「版块」 |
| 话题 | persistent topic（`board_persistent_topics`） | 版块内跨日存活的话题框架 |
| 主题标签 | topic tag（`topic_tags`） | 文章级事件/主题标签 |
| 章节 | section（`daily_report_sections`） | 日报内聚类章节 |
| 叙事线 | thread（`daily_report_threads`） | 日报章节内的叙事线程；「叙事线」是 thread 的唯一合法中文指称 |
| 订阅发现候选 | feed recommendation（`feed_recommendations`） | 偏好向量推荐的订阅源候选 |

**「叙事」的合法用法登记**（其余场景改用「日报/叙事线/章节」语境）：

1. 产品页专有名「叙事工坊」（tags 页）——保留不改。
2. `evolution_narrative`（结构演化叙述）——data-enrichment 域活概念，指版块结构演化的叙述文本，与已下线的 narrative_boards/narrative_summaries 双轨无关。

> 历史背景：旧「叙事摘要双轨」（narrative_boards / narrative_summaries 表及生成链路）已随 retire-narrative-legacy 全量下线，日报（board_daily_reports）是其唯一承接者。

## 全局主链路

```mermaid
flowchart LR
  RSS[RSS 源] --> BACK[backend-go 拉取/解析]
  BACK --> PG[(PostgreSQL 持久化)]
  PG -.可选.-> ENRICH[全文抓取/内容补全]
  PG -.可选.-> SUMMARY[AI 总结]
  PG -.可选.-> DIGEST[Digest 聚合]
  PG -.可选.-> TAG[标签向量化/自动合并]
  ENRICH & SUMMARY & DIGEST & TAG --> API[backend API]
  API --> FETCH[前端 app/api 拉取]
  FETCH --> STORE[apiStore 映射]
  STORE --> DERIVE[派生 store / feature 组件]
  DERIVE --> UI[UI 渲染]
```

## 流程索引

| 文档 | 大功能 | 涉及 domain / feature |
| ------ | -------- | ---------------------- |
| [home-pipeline.md](./home-pipeline.md) | 首页脉络地图（十站诊断、功能弹窗、内嵌阅读） | reader / home, shell |
| [reading.md](./reading.md) | 主阅读页（启动/切分类/切feed/打开文章） | reader / shell, articles |
| [content-enrichment.md](./content-enrichment.md) | 文章内容增强（Firecrawl 全文/整理稿） | dataenrichment, reader / articles |
| [data-enrichment.md](./data-enrichment.md) | 数据富化编排（爬取/补全/向量化的编排链） | dataenrichment |
| [ai-summary.md](./ai-summary.md) | AI 总结批量生成 | reader / ai |
| [daily-report.md](./daily-report.md) | 日报 / Digest 聚合 | admin(daily_report) / ai |
| [topic-graph.md](./topic-graph.md) | 话题图谱（PersistentTopic 归属/展示） | topicgraph / tags |
| [semantic-board.md](./semantic-board.md) | 语义版块（管理/匹配/升级/治理面板） | tagmanagement / tags |
| [scheduler.md](./scheduler.md) | 定时任务（横切：feed刷新/状态回传/手动trigger） | admin(scheduler) / settings |

## 约束

- 不再维护本地镜像数组同步链，不再使用 `syncToLocalStores()`
- 组件层优先消费已映射好的前端模型
- 与后端交互的细节只应停留在 `app/api` 和 store

## 变更溯源

| 日期 | 变更 | 摘要 | 归档位置 |
|------|------|------|----------|
| 2026-07-20 | docs-harness-consolidation | flow 升级五位一体活文档（需求/链路/业务约束/代码入口/溯源）；业务约束节作为注入数据源（时为 `doc-impact.sh context`，2026-08-22 起由 constraint-injection extension 接管，见 port-constraint-injection）；原 user-guide 定位由 flow「需求说明」节承接 | [archive/2026-07-20-docs-harness-consolidation](../../../openspec/changes/archive/2026-07-20-docs-harness-consolidation) |
| 2026-08-21 | add-change-scope | 新增 `scripts/harness/change-scope.sh` 改动范围→最小验证命令机械判定（路径三档映射，未命中不猜）；quality-gate turn_end 升级自动跑影响包 `go test -short`（DB 集成测试 -short 自动 skip）。「测试只跑影响包」从自觉规则变机械执行 | [archive/2026-08-21-add-change-scope](../../../openspec/changes/archive/2026-08-21-add-change-scope) |
| 2026-08-21 | amend-dev-workflow | 测试纪律改用例先行（Scenario 即黑盒用例+复杂档白盒用例，顺序解绑，bug 先复现底线不变）；调研两级落点（change research.md / `docs/research/`），experience 回归纯踩坑复盘 | [archive/2026-08-21-amend-dev-workflow](../../../openspec/changes/archive/2026-08-21-amend-dev-workflow) |
| 2026-08-23 | port-constraint-injection | 移植 constraint-injection extension（harness 层每 turn 注入：flow「业务约束与不变量」节级注入 + standard JIT 路径命中 + 关键词命中粘性保前缀缓存 + pin_finding 两级落点）；`doc-impact.sh context` 子命令退役，9 个 flow 文档脚注数据源表述改指 extension | [archive/2026-08-23-port-constraint-injection](../../../openspec/changes/archive/2026-08-23-port-constraint-injection) |
| 2026-08-23 | harness-facts-tier-a | harness 层事实库落地（`.pi/harness/events.db` 六类事件记账：constraint.inject / pin.write / pin.read / gate.check / subagent.dispatch / session.start），constraint-injection 注入与 pin 读写经 lib/harness-log 自报，模型零参与；flow 文档作为注入数据源的机制不变，仅新增记账维度 | [archive/2026-08-23-harness-facts-tier-a](../../../openspec/changes/archive/2026-08-23-harness-facts-tier-a) |
| 2026-08-23 | constraint-domain-declaration | 约束注入改业务域显式声明：proposal.md 头部 `constraint-domains` 标记声明即注入（change 全文退出关键词命中源，根治 harness 类 change 撞车误注入）；9 个 flow 文档头部补 `doc-impact-applies` 标签成为 JIT 路径命中单一真相源（json jitDocs 退役） | [archive/2026-08-23-constraint-domain-declaration](../../../openspec/changes/archive/2026-08-23-constraint-domain-declaration) |
| 2026-08-23 | constraint-injection-tier-b | 注入工程升级两件：① 注入块总量预算（budgetBytes 默认 32K）+ 分层降级（keyword→jit→findings digest→域声明→占位，永不真丢，降级确定性保前缀缓存），constraint.inject 附 degraded 记账；② 档位持久化（mode.set 事件）+ 会话边界恢复三路径（resume/reload 两段式、startup 冷启动同 sessionId 恢复——真实链路返工实证 quit 重启走 startup）。事件词汇六类→七类，flow 约束节内容与辖区不变 | [archive/2026-08-23-constraint-injection-tier-b](../../../openspec/changes/archive/2026-08-23-constraint-injection-tier-b) |
| 2026-08-24 | retire-narrative-legacy | narrative 遗留双轨清算：DROP narrative_summaries/narrative_boards（20260824_0001 destructive）、删 models/admin 死方法/死路由/dump-sanitizer 条目、NarrativeGenerateDialog→DailyReportGenerateDialog；本 README 落权威中英词表（版块/话题/主题标签/章节/叙事线/订阅发现候选）+「叙事」合法用法登记 | [`openspec/changes/archive/2026-08-24-retire-narrative-legacy`](../../../openspec/changes/archive/2026-08-24-retire-narrative-legacy) |
| 2026-08-23 | fix-mode-recovery-cross-session | 档位恢复勘误：砍掉 tier-b 第 2 段「全局最新 mode.set 兜底」——多 pi 窗口并行是常态，全局最新几乎必然属其他窗口（实测探索窗口 reload 被灌入他窗口 implementation 档）；resume/reload/startup 三路径统一仅按同 sessionId 取数，/resume 用目标会话自身 id 必中，兜底防御场景不存在 | [archive/2026-08-23-fix-mode-recovery-cross-session](../../../openspec/changes/archive/2026-08-23-fix-mode-recovery-cross-session) |
| 2026-08-26 | harness-observability-fixes | harness 观测面修复三件：① gate.check diag 用 truncateDiagGate 节最小字节下限（不丢 FAIL 行）；② quality-gate 增量路由（触发集=本回合相对快照新增/变化路径，非 git 累积 diff）+ 失败粘性（上回合失败未转绿纯对话也重跑）；③ telemetry 补 subagent.complete 回填（完成派发也有账；**该事件已于 slim-harness-ledger 退役**，子线程成本/终态改由子会话 `session.rollup` 经 `parentSessionId` 归父）。事件词汇七类不变，仅补完成态记账 | [archive/2026-08-26-harness-observability-fixes](../../../openspec/changes/archive/2026-08-26-harness-observability-fixes) |
| 2026-08-26 | test-case-entry-gate | 白盒用例反馈前置两件：① 复杂度声明制——proposal 头 MUST 携 `<!-- complexity: complex\|simple -->`（判定标准：状态机≥3状态/算法/多模块协议任一命中，义务家在开发执行规范 §2，openspec 官方 skill 不植入定制项）；② entry-gate 动工入口门禁——implementation 档 + 缺 test-cases*.md 时 steer 提醒进上下文（声明 complex=强提醒，simple/未声明+4 词兜底=质询），spec-gate ⑤a 归档同步声明优先。补文档义务从归档末端提前到动工瞬间，不再全靠自觉 | [archive/2026-08-26-test-case-entry-gate](../../../openspec/changes/archive/2026-08-26-test-case-entry-gate) |
| 2026-09-02 | harness-quick-wins | 事实库复盘四快赢：① pnpm lint 启用 eslint --cache（cmd.exe 原生增量 2~6s，旧全量 22.3s 黑洞退役）；② quality-gate 后端三命令并行 + lint 先行短路哨兵（编译失败跳过必红同因命令，未执行不记账）；③ gate.check 成功事件改采样记账（会话首条与转绿锚点必记，其后每 5 连续成功记 1 条，失败仍全量）；④ steer 催修分级（曾绿变红=[回归]强催，从未绿=[中间态]轻提示）。AGENTS.md/harness-facts skill 补齐 8 扩展全景档 | [archive/2026-09-02-harness-quick-wins](../../../openspec/changes/archive/2026-09-02-harness-quick-wins) |
| 2026-09-16 | add-same-origin-deploy | 同源反代部署制品落地：Caddy（Docker）/nginx（系统包）双入口，均反代 /api、/ws、/icons、/health 到 :5100，静态产物或 dev 二模式；静态模式下 NUXT_PUBLIC_API_BASE=/api 必须构建期给（SPA runtimeConfig 内联）。部署形态详见 deployment.md | [archive/2026-09-16-add-same-origin-deploy](../../../openspec/changes/archive/2026-09-16-add-same-origin-deploy) |
| 2026-09-16 | loading-progress-tips | 全局加载提示体验：加载态文案/骨架与进度提示统一化，减少白屏与空白等待感；纯前端 UX 变更，无链路变化 | [archive/2026-09-16-loading-progress-tips](../../../openspec/changes/archive/2026-09-16-loading-progress-tips) |
| 2026-09-16 | spa-loading-ux | SPA 静态托管加载态优化：app.vue 首屏 loading 与路由切换过渡衔接，静态托管（无 SSR）下首屏不再是白屏；配套 deployment.md 静态形态说明 | [archive/2026-09-16-spa-loading-ux](../../../openspec/changes/archive/2026-09-16-spa-loading-ux) |
| 2026-09-23 | add-sql-safety-guard | SQL 安全硬闸（2026-09-22 `psql -c` TRUNCATE…CASCADE 清库事故复盘，软约束升级工具边界拦截）：新增 `.pi/extensions/sql-safety-guard.ts` Bash 类工具前置拦截——命令同时命中「psql 执行入口」∧「TRUNCATE/DROP」且无放行条件即 block；逃生口三条件（尾注 `# allow-truncate-drop` 授权 / BEGIN+ROLLBACK 同现 / 一次性容器），`psql -f` 读文件扫描两词；红线文档 AGENTS.md「验证含副作用的 SQL 一律不碰真库」行 + `standard/backend/testing.md` §🛑 随 change 落地 | [archive/2026-09-23-add-sql-safety-guard](../../../openspec/changes/archive/2026-09-23-add-sql-safety-guard) |
| 2026-09-23 | aggregate-concurrent-gate-warns | 门禁提醒收敛（harness-retro 判定 concurrent-mixed/dirty-tree 软提醒失效组后）：同会话同指纹失败改边沿触发注入（状态未变零注入，首次/指纹变化/转绿收尾保留，执行频率与归档前全绿硬要求不变）；`policy.decision(concurrent-mixed)` warn 每指纹会话内至多一条；新增 `scripts/harness/gate-status.sh` 只读 facts 库查询各门禁红/绿状态替代持续提醒；失败输出包锚点（`# pkg`/`FAIL pkg`）解析归属，外部包级失败不再 fail-open 成 [回归] | [archive/2026-09-23-aggregate-concurrent-gate-warns](../../../openspec/changes/archive/2026-09-23-aggregate-concurrent-gate-warns) |
| 2026-09-27 | refresh-readme-2026-10 | 仓库 README 2026-10 版刷新：分层去重（521→约 320 行，理念/旅程/功能全景唯一归属）；事实修正（端口 5000→5100、2 处死链清理、「兑底」错别字）；同源部署形态（Go 单进程 :5100 托管静态+API+WS）入快速开始；llama.cpp 命令行外链 deployment.md。纯文档 change，无代码/链路变化 | [archive/2026-09-27-refresh-readme-2026-10](../../../openspec/changes/archive/2026-09-27-refresh-readme-2026-10) |
| 2026-09-28 | split-retro-warn-classes | harness-retro ④ 段软提醒失效组拆双类：情报型 warn（concurrent-mixed/dirty-tree/foreign-breakage，告知归属不期待服从动作）与真失效分离，不再计入失效率误报；`--lifecycle` 同口径。纯 harness 观测面修正，无业务链路变化 | [archive/2026-09-28-split-retro-warn-classes](../../../openspec/changes/archive/2026-09-28-split-retro-warn-classes) |
| 2026-09-29 | add-change-lifecycle-retro | harness-retro 新增 `--lifecycle <change>` 单 change 体检卡（生命周期全景：测试执行/UI 工作流卡点/每任务成本/催修健康度/abandon 终态），数据全部取自 events.db 既有事件，替代手写 SQL 拼装；纯 harness 观测面，无业务链路变化 | [archive/2026-09-29-add-change-lifecycle-retro](../../../openspec/changes/archive/2026-09-29-add-change-lifecycle-retro) |
| 2026-09-29 | add-foreign-gate-steer-attribution | 门禁 steer 归因修复两处击穿：① 失败指纹改取行号+首个稳定特征（时间戳日志行不再每轮变指纹，重复抑制真正生效）；② 启动基线快照比对——本会话零编辑且失败路径 ⊆ 基线时判 [外部]，修复压力不再落在无责会话；归因异常不再静默（记 foreign-breakage 供 harness-retro 考古） | [archive/2026-09-29-add-foreign-gate-steer-attribution](../../../openspec/changes/archive/2026-09-29-add-foreign-gate-steer-attribution) |
| 2026-09-30 | add-capability-route-descriptions | 能力路由泳道行供血对象说明：8 条能力行头各增一行「供血对象」小字（`routeDescriptions` 与 `routeLabels` 同源维护，缺省不渲染），文案与真实调用链对齐——重点口径 `digest_polish`=日报生成+泳道趋势近14天档、`data_enrichment_news`=话题生命线月/年归档（与日报无关）；纯前端文案层，无后端/数据模型变化 | [archive/2026-09-30-add-capability-route-descriptions](../../../openspec/changes/archive/2026-09-30-add-capability-route-descriptions) |
| 2026-10-11 | add-retro-lifecycle-rollup | harness-retro 全局报告补人工反馈面：⑦效能看板后新增人工反馈巡检段（human-feedback.md 采集纪律：高返工波次 × 零反馈条数=漏采信号跨 change 巡视），补齐 --lifecycle 单卡独有信号在全局视图的盲区；纯 harness 观测面，无业务链路变化 | [archive/2026-10-11-add-retro-lifecycle-rollup](../../../openspec/changes/archive/2026-10-11-add-retro-lifecycle-rollup) |
| 2026-10-11 | add-review-trace-gate | 归档门禁加 review 痕迹对账（spec-gate 检查⑤）：review.md 建账或 proposal 头 `<!-- review: waived -->` 显式豁免，两者皆无阻断归档；存量 in-flight 不豁免——「子线程聚焦 review」从自觉规则变机器强制，修复 review 覆盖率不可统计问题；纯 harness 门禁，无业务链路变化 | [archive/2026-10-11-add-review-trace-gate](../../../openspec/changes/archive/2026-10-11-add-review-trace-gate) |
| 2026-10-11 | fix-tag-merge-scan-flaky | tag merge 全量扫描测试 flaky 修复：TestStartFullScan_RejectsConcurrent 改注入 stub repo（原调真 StartFullScan 的后台 goroutine 在断言后读到 nil 全局 Repo panic 崩测试二进制，09-24 与 10-11 两次巡检同源）；纯测试稳定性修复，无业务链路变化 | [archive/2026-10-11-fix-tag-merge-scan-flaky](../../../openspec/changes/archive/2026-10-11-fix-tag-merge-scan-flaky) |
| 2026-10-14 | add-ui-verification-trace-gate | 归档门禁 UI 验收证据从关键词字样升级为实物对账（spec-gate 检查⑥'单一事实源 scripts/harness/ui-verification-trace.sh）：major 档 ui-verification/report.md 建账（A-N 判定条目+依据行+未覆盖写原因）+ 点名截图存在性，minor 档指名道姓（组件测试路径真实存在 / report.md ≥1 条判定条目），none 档 N/A 一致，旧 schema fail-open；check-tasks-tail 增第三道防线（major 档 tasks 须含指向 ui-verification/report.md 的任务行）+ archive-readiness 聚合⑦项；opencli→agent-browser 工具口径全仓收敛 + ui-acceptance→ui-verification 存量迁移；纯 harness 门禁，无业务链路变化 | [archive/2026-10-14-add-ui-verification-trace-gate](../../../openspec/changes/archive/2026-10-14-add-ui-verification-trace-gate) |
| 2026-10-15 | 2026-10-12-review-task-frontload | 域外欠账清偿（check-standards 溯源出窗拦截）：review 任务前置——§0.6 complex 档 tasks 模板固定含 Review 节 + 步骤 4 前移 + §11 门禁③描述联动；纯 harness 流程，无业务链路变化 | [archive/2026-10-12-review-task-frontload](../../../openspec/changes/archive/2026-10-12-review-task-frontload) |
| 2026-11-26 | add-diagram-and-pseudocode-layer | 决策制品图形化：diagrams marker 判据反转——默认画图（`full(理由)` 必须有 design-diagram.md 且含 mermaid / `none(理由)` 写明为何不画 / marker 缺失归档门禁红），此前「可选 + 只在判据成立时画 + 不设门禁」实测没人画；图类补 ER 图（erDiagram）与用例图（flowchart+subgraph）；规范写明图 SHALL 在对话里贴 mermaid 源码块（pi-web 对话渲染 mermaid，落盘为归档、贴出才是给用户看）；design.md 新增强制节「核心逻辑（伪代码）」（关键数据结构 / 主流程控制流 / 失败边界分支，到函数签名+关键分支），同样默认要有、none 写理由 | [archive/2026-11-26-add-diagram-and-pseudocode-layer](../../../openspec/changes/archive/2026-11-26-add-diagram-and-pseudocode-layer) |
| 2026-11-26 | add-router-discipline-nudge | 主线程派发纪律从自觉改可观测：两个行为信号触发软提醒（单次 read >200 行 / 同一文件连续 edit ≥3 次），`.pi/extensions/router-discipline.ts` steer 提醒该派子线程（每会话每类一次，不阻断）；豁免走 `router-discipline.sh --excuse "理由"`，理由非空才生效并记 policy=router-discipline / action=bypass 进事实库；起因是实测一次会话主线程 995 次工具调用、子线程派发仅 25 次，「只调度不写实现」此前纯靠自觉 | [archive/2026-11-26-add-router-discipline-nudge](../../../openspec/changes/archive/2026-11-26-add-router-discipline-nudge) |
| 2026-11-26 | add-spec-domain-index | spec 域索引：177 个 openspec/specs/*/spec.md 头部加 `<!-- domain: -->`（10 业务域 + 5 工具域封闭取值、支持多值），此前按名称前缀分组 96 个落 `other`、改功能串不起历史；新增 `scripts/harness/domain-history.sh <域>` 按「delta capability → main spec domain」两跳推导域的 spec 清单 / 历史 change 时间线 / flow 红线与冲突提示（526 个历史 delta 覆盖 93%）；doc-authoring.md 登记语法，归档门禁对新 capability 无 domain marker 仅 warn 不 block；不合并 spec、不改正文 | [archive/2026-11-26-add-spec-domain-index](../../../openspec/changes/archive/2026-11-26-add-spec-domain-index) |
| 2026-11-26 | add-ui-prototype-mechanics-gate | 原型机械检查收敛到做得可信的一件：规范先分两类原型（功能原型适用检查 / 视觉探索用 proposal 头 `ui-prototype-kind: exploratory` 声明豁免）；只机器化「危险操作必须有二次确认」（不依赖 CSS 解析的事实判断），热区 / 焦点 / 悬停三件评审实测只能判「字样在不在」撤回机器检查、保留为人核设计下限写进 prototype-content.md（热区 24×24 等）；起因是「44px 热区」这条规范在权威文档里根本不存在、原型返工复盘全靠「下次注意」 | [archive/2026-11-26-add-ui-prototype-mechanics-gate](../../../openspec/changes/archive/2026-11-26-add-ui-prototype-mechanics-gate) |
| 2026-11-26 | add-ui-pseudocode-chain-gate | UI 分层改判产物依赖链、不判自报阶段：事实库 39 条 ui-stage-missing vs 0 条 ui-stage-scope-out，证明依赖自报 marker 的分层规则从未被触发；改为 design.md「核心逻辑（伪代码）」→ ui-design.md 八节 → skeleton/ → index.html → fixture.json 逐环判文件存在性（缺则 block：ui-pseudocode-missing / ui-chain-out-of-order），major 批准（ui-approval: approved）时刻伪代码必须在，minor 不背骨架链，`ui-skip: <环>(理由)` 显式出口（理由非空才豁免）；reasonCode 白名单 9→11 | [archive/2026-11-26-add-ui-pseudocode-chain-gate](../../../openspec/changes/archive/2026-11-26-add-ui-pseudocode-chain-gate) |
| 2026-11-29 | slim-harness-ledger | 事实账簿降噪五件（降信噪比与体积，门禁与清理行为不变）：① 子线程降载记账降为每会话一条（曾占 policy.decision 的 96.6%）；② `edit.map` 归属集合未变化不落库；③ `session.rollup` 节流抬到每 20 回合或 token 增量超过 50%；④ 退役从未触发过的 `subagent.complete`，retro 子线程 token 占比改由子会话 rollup 归父计算；⑤ `dev-process-guard` 只提醒本会话制造的泄漏、同进程组跨会话去重。部署后 1.75 天初检（每百次派发归一化）：降载行 -98.6% / edit.map -77% / rollup -71% / 孤儿提醒 -86% | [archive/2026-11-29-slim-harness-ledger](../../../openspec/changes/archive/2026-11-29-slim-harness-ledger) |
| 2026-11-30 | 2026-11-30-externalize-project-profile | 项目布局外置（harness 基础设施）：新增 `.pi/project.json`（`stack.backend.root` / `stack.frontend.root`）与 `.pi/constraint-injection.json` 的 `domainDir` / `redlineSection`，引擎六处读配置不再硬编码 `backend-go`/`front`/`docs/reference/flow`/「业务约束与不变量」；缺省值与改前硬编码逐字一致，配置缺失/字段非法回落缺省并提示一次——本 flow 的域目录与红线节名因此变成可配置项，文档内容与红线文本零改动 | [archive/2026-11-30-externalize-project-profile](../../../openspec/changes/archive/2026-11-30-externalize-project-profile) |
