# review — fix-feed-create-untitled-empty-category（2026-12-03）

审查范围：工作树内本 change 的制品（`proposal.md` / `ui-design.md` / `design.md` / `tasks.md` / `specs/feed-create-bootstrap/spec.md` / `specs/feed-settings-ui/spec.md` / `explore-findings.md`）+ 代码 diff（`backend-go/internal/reader/{service,handler}/**`、`backend-go/internal/discovery/service/recommendation_service.go`、`front/app/composables/useGlobalSettings.ts(+test)`、`front/app/features/settings/components/FeedMasterList.vue(+test)`、`docs/reference/api/feeds.md`）。只读审查，未改任何项目代码。

实测记录（本机，2026-12-03）：
- `cd backend-go && go test ./internal/reader/service ./internal/reader/handler` → ok / ok
- `cd backend-go && golangci-lint run ./internal/reader/... ./internal/discovery/...` → 0 issues
- `cd front && pnpm test:unit composables/useGlobalSettings.test.ts features/settings/components/FeedMasterList.test.ts --maxWorkers=2` → 27 passed
- `cd front && pnpm test:unit features/settings/components/SettingsSectionFeeds.test.ts components/ui/primitives-contract.test.ts --maxWorkers=2` → 25 passed
- `cd front && pnpm exec nuxi typecheck` → 无类型错误输出
- `openspec validate fix-feed-create-untitled-empty-category` → valid
- 真机冷启动三故事（造源站网络首刷）**未实测**：本机无运行中的后端（`127.0.0.1:8080` 无响应），story ③ 只有单测层面的证据

### R-1 2026-12-03【Medium】doc-impact 声明不全，`verify` 目前 2 FAIL（tasks 6.8「无缺失域」不成立）

- **状态**：已修复（tasks 文档节声明改 `flow, api`；`docs/reference/flow/reading.md` 补约束 16「创建时回填探测标题 + 立即首刷 + 刷新中状态必须收敛」与代码入口条目；`database` 加 `doc-impact-excuse`——未改表结构，只是 handler 测试 AutoMigrate 建临时库被启发式误判；`doc-impact.sh verify` 已通过）
- **位置**：`openspec/changes/fix-feed-create-untitled-empty-category/tasks.md:24`（`<!-- doc-impact: api -->`）
- **问题**：本 change 只声明了 `api`，但启发式对账报两项缺失，其中 `flow` 是真实缺口、`database` 是测试文件引起的误报。tasks 6.8 的期望是「无缺失域」，现在跑出来是 2 FAIL / exit 1，归档前必红。
- **证据**：
  - 命令：`bash scripts/harness/doc-impact.sh verify openspec/changes/fix-feed-create-untitled-empty-category`
  - 输出：`- 疑似遗漏: 改了 flow 相关代码未声明 flow` / `- 疑似遗漏: 改了 database 相关代码未声明 database` / `verify: … — 2 FAIL`，退出码 1
  - `flow` 命中原因（`scripts/harness/doc-impact.sh:230-234`）：`backend-go/internal/reader/service/feed_create_service.go` 属白名单域 service 层，改了 service 就必须声明 flow；而本 change 恰恰改了建源链路的对外行为（标题回填 + 首刷），`docs/reference/flow/reading.md` / `content-enrichment.md` 的 `doc-impact-applies` 都覆盖 `backend-go/internal/reader/`
  - `database` 命中原因（`scripts/harness/doc-impact.sh:240-249`）：`docImpactPaths.database = ["backend-go/internal/models"]` 未被命中，走的是 AutoMigrate 文本兜底，而命中的两个文件都是**测试**（`grep -ln "AutoMigrate"` → `internal/reader/service/feed_create_service_test.go`、`internal/reader/handler/feed_create_handler_test.go`），无表结构变更
- **建议**：声明 `<!-- doc-impact: api, flow -->` 并在 `docs/reference/flow/reading.md`（或 `content-enrichment.md`）「业务约束与不变量」补一句建源即回填标题/首刷的口径；`database` 一项若主线程判定为噪声，就在归档说明里写明「仅测试 AutoMigrate 命中」，不要靠改代码绕过（本 change 确实无表结构变更）。

### R-2 2026-12-03【Medium】创建后首刷把 `refresh_status` 置为 refreshing，而设置页不轮询 → 新条目 meta 行永久停在「刷新中…」

- **状态**：已修复（design D7 + tasks 1.4：`SettingsSectionFeeds.vue` 加有界轮询，挂载 / `@added` / 手动刷新后有 refreshing 源就按 2s 重取，无 refreshing 或 60s 上限停止，卸载清理；intent N1 同步收窄为「不接 WS 事件，但轮询收敛」；顺手修掉手动刷新在设置页也卡「刷新中…」的既有问题；`SettingsSectionFeeds.test.ts` 新增 5 例）
- **位置**：`backend-go/internal/reader/handler/feed_handler.go:252`（`markFeedRefreshing`）+ `front/app/features/settings/components/FeedMasterList.vue:106`（`formatStatus`）+ `front/app/features/settings/components/SettingsSectionFeeds.vue:46,111-113,190`
- **问题**：`CreateFeed` 在返回 201 之前同步把 `refresh_status` 写成 `refreshing`；前端建源成功后立刻重取列表（此时首刷 goroutine 还没跑完），拿到的就是 `refreshing`。而设置页没有任何轮询/事件监听（intent N1 明确不做），该行的 meta 只会显示「刷新中…」，直到用户重进页面或做别的触发 `fetchFeeds` 的动作。这正是本次要消除的「看起来没生效」同型症状——标题对了，状态文案却卡住。
- **证据**：
  - `front/app/stores/api.ts:180` 与 `SettingsSectionFeeds.vue:190`（`@added="reloadFeeds"`）：建源成功后**立即**两次 `fetchFeeds`
  - `SettingsSectionFeeds.vue` 全文无 `setInterval` / 无刷新完成事件订阅；`grep -n "setInterval" ` 无命中
  - 客户端 `useAutoRefresh` 只在 `refreshInterval > 0` 的到期任务后重取（默认 60 分钟），几分钟内的列表状态不会自愈
  - `ui-design.md`「success（添加订阅源后）」只写了「图标在首刷完成前是默认 mdi:rss，首刷完成后需重进/刷新才看到」——没写状态文案会卡住，属于设计契约漏项
- **建议**：三选一并落进 `ui-design.md`：①创建成功后推迟一次（如 1–2s）`fetchFeeds`，让首刷大概率已落库；②首刷完成复用既有 WebSocket 广播让列表刷新；③明确记录为已知状态（并评估是否干脆不在创建路径置 `refreshing`，让 worker 只写 success/error）。另注意创建 201 响应体里的 `refresh_status` 仍是内存结构体的空串（`buildFeedFromOptions` 未设该字段，`markFeedRefreshing` 只改库），与 spec「首刷期间 SHALL 反映刷新中状态」在响应边界上不一致，选 ③ 时应一并对齐。

### R-3 2026-12-03【Medium】探测标题回填无长度约束，超长 feed 标题会让建源落库失败（此前失败只发生在刷新）

- **状态**：已修复（tasks 2.4：回填点按 `feedTitleMaxRunes = 200` rune 安全截断，只截探测标题、不截显式 title 与 description；`TestCreateFeedWithVerificationTruncatesOverlongProbedTitle` 用 252 个中文字符验证截到 200 且不切半个字，反向验证过去掉截断用例会红）
- **位置**：`backend-go/internal/reader/service/feed_create_service.go:117-123`
- **问题**：`opts.Title = parsed.Title` 直接写入，`models.Feed.Title` 是 `gorm:"size:200"`。敏感差异在于**失败位置变了**：以前创建成功（标题 `Untitled Feed`）→ 刷新时写长标题失败（且那次 `Save` 的错误被忽略，只是刷不进去）；现在创建阶段就写，Postgres（`varchar(200)`）会拒绝 INSERT → 用户拿到 500，根本建不了这个源。
- **证据**：`backend-go/internal/models/feed.go:9` `Title string \`gorm:"size:200;not null"\``；`feed_service.go:62` `feed.Title = parsed.Title` 同样无截断（根因既有）；SQLite 内存库不校验长度，所以 `go test` 全绿也不暴露——**未实测（需 Postgres）**
- **建议**：回填前按 rune 截断到 200（`utf8`/rune 切片，别按 byte），最好与 `RefreshFeed` 的同一处共用一个小 helper，一次收掉两处。

### R-4 2026-12-03【Medium】显式 `title` 在首刷后即被源标题覆盖：spec「用户自定义标题不被覆盖」只在响应那一瞬间成立

- **状态**：已驳回（既有行为：`RefreshFeed` 一直无条件用源标题覆盖，60s 定时刷新本就会盖掉自定义标题，本 change 只缩短窗口、不改变结果，intent N4 明确不动刷新链路；spec 措辞已收紧为只约束创建那一刻，`reading.md` 约束 16 显式登记「自定义标题不持久」。「是否让自定义标题持久」属产品决策，建议另开 change）
- **位置**：`backend-go/internal/reader/service/feed_service.go:62`（`feed.Title = parsed.Title`，无条件）+ 本次新增的 `feed_handler.go:252-253`
- **问题**：`feed-create-bootstrap` 的 Requirement 正文写的是「请求显式携带非空 `title` 时 SHALL 以请求值为准（用户自定义标题不被覆盖）」——无限定语。实现只在响应边界满足：首刷（本次新增的秒级动作）里 `RefreshFeed` 无条件用源标题覆盖 `feed.Title`，几秒后列表/详情就变回源标题。模型里没有「标题是用户自定义」的标记位（图标有 `icon_source=custom`，标题没有对应物）。根因是既有 refresh 行为（此前 ≤60s 的定时刷新也会覆盖），本次把窗口从「≤60s」缩到「秒级」，让该 Scenario 事实上不可复现。
- **证据**：`models/feed.go` 无 title 自定义标记字段；`feed_service.go:62-63` 直接赋值；`feed_create_service_test.go` 只断言 `CreateFeedWithVerification` 的返回值，不覆盖首刷后状态，因此现有测试无法发现
- **建议**：主线程裁决二选一——①在 refresh 里对「用户显式给的标题」加保护（需新增标记字段，改动面较大，可能超出本 change 范围）；②把 spec 措辞收窄到「创建响应中的 `title` 为用户值」，并把「首刷会以源标题覆盖」写进 `Risks`（与 N1 同级记录）。当前状态是 spec 承诺 > 实现，不能就这么归档。补充：前端当前不传 `title`（N3），实际触达者只有 API / OPML 导入 / 订阅发现调用方，所以定级 Medium。

### R-5 2026-12-03【Medium】tasks.md 全部未勾选，6.7 的 `ui-verification/report.md` 未建账

- **状态**：已修复（tasks 按实际进度逐条勾选；`ui-verification/report.md` 已建账 4 条判定：A-1 pass / A-2 未覆盖（后端 safefetch 直连 github 超时，环境）/ A-3 未覆盖（同上）/ A-4 pass（被动验证，轮询路径真机 2.7s 收敛）；`ui-verification-trace.sh` 通过，截图 7 张落本地）
- **位置**：`openspec/changes/fix-feed-create-untitled-empty-category/tasks.md`（全文 `- [ ]`）
- **问题**：代码与测试已落地（见上方实测记录），但 tasks.md 一个勾都没有；`ui-design.md` Acceptance 与 tasks 6.7 都要求冷启动人工/agent-browser 走查并建账 `ui-verification/report.md`，该目录/文件目前不存在。归档门禁虽不逐个校验 checkbox（`scripts/harness/archive-readiness.sh` 只查尾三节 + doc-impact），但 verify / 交接阶段无法据此判断完成度，且 6.7 属于「报了什么就欠什么」的验收项。
- **证据**：`grep -c "\- \[x\]" tasks.md` → 0；`ls openspec/changes/fix-feed-create-untitled-empty-category/` 无 `ui-verification/`
- **建议**：收尾时把已实测项勾上（1.1/1.2/1.3/2.1/2.2/2.3/4.1/4.2/5.1/6.1-6.5 可勾，我有实测证据）；6.7 要么补建账（`ui-impact: minor` 门禁不强制，但 tasks 自己写了），要么显式标为「未做/由用户手验」并说明原因。

- 审毕无发现（审查范围：`design.md` D1–D6「落点」四选一形式与可解析性 —— D1 `useGlobalSettings.ts:feedsByCategory`、D2 `FeedMasterList.vue:filteredByCategory`、D3 `feed_create_service.go:VerifySubscriptionURLWithOptions`、D4 `feed_handler.go:CreateFeed`、D5 引用 delta Scenario「探测标题回填」（两处字符一致）、D6「无代码落点：docs/reference/api/feeds.md，因为纯文档修订」，全部可在仓库解析，无空泛表述）

- 审毕无发现（审查范围：`specs/feed-create-bootstrap/spec.md` 两条 Requirement 的 7 个 Scenario —— 每条都有 WHEN/THEN 且可验证（回填/显式优先/落默认值/验证失败不建源/首刷自动有内容/首刷失败不改创建响应/409 不首刷），与 `feed_create_service_test.go` 三个新用例 + `feed_create_handler_test.go` 两个新用例一一对得上，未发现不可验证或与实现矛盾之处（R-4 的措辞问题单列））

- 审毕无发现（审查范围：`specs/feed-settings-ui/spec.md` —— ADDED「订阅源主列表按全量分类建组」四个 Scenario 全部有 GIVEN/WHEN/THEN；MODIFIED「订阅源列表窗口选择与排序筛选」与 `openspec/specs/feed-settings-ui/spec.md:160-186` 逐条对比，4 个 bullet + 5 个 Scenario 全部保留、无静默丢弃，只把「空分类不显示」收窄为「仅筛选开启期间」）

- 审毕无发现（审查范围：`proposal.md` 头部 marker + 制品骨架 —— `complexity: simple` / `ui-impact: minor` / `diagrams: none(理由)` / `intent: pinned` 齐全，`stage.md` 有 `constraint-domains: content-enrichment, reading`，`tasks.md` 有 `<!-- doc-impact: api -->` 与尾三节（4 测试 / 5 文档 / 6 验证），`.openspec.yaml` 存在，`openspec validate` → valid）

- 审毕无发现（审查范围：后端 goroutine 与测试接缝 —— `go refreshFeedWorker(feed.ID)` 的函数值在**调用方 goroutine** 求值后才起协程，不存在「起协程时读包级变量被测试换装截胡」的竞态；`grep -rn "t.Parallel" *.go` 在 `internal/reader/handler` 无命中，包内用例串行，`stubRefreshFeedWorker` 的 `t.Cleanup` 还原 + `waitFor` 等送达足够；无超时/无 recover 与手动刷新 `RefreshFeed`（`feed_handler.go:461-463`）及 OPML `refreshImportedFeed` 完全同构，未新增风险面）

- 审毕无发现（审查范围：`VerifySubscriptionURLWithOptions` 调用方全量 grep —— 生产仅 2 处：`feed_create_service.go:111`（新建源）与 `discovery/service/recommendation_service.go:309`（`normalized, _, err :=` 已同步，该路径自传候选 `Title`，语义不变）；薄包装 `VerifySubscriptionURL` 生产已零调用，仅 `feed_create_service_test.go:189` 用，行为不变（`safefetch.Options{}`）；`ParseFeedBody` 成功时恒返回非 nil（`rss_parser.go:87` → `convertGofeedToParsed` 里 `parsed := &ParsedFeed{…}`），回填处无 nil 解引用）

- 审毕无发现（审查范围：前端四条边界路径 —— 筛选：`filteredByCategory` 只在 `q || lowHitOnly` 时丢空组，B6-12 保持；搜索：空分类被丢且「未找到匹配的订阅源」分支由 `totalFeeds > 0` 守住，不误报整体空态；深链：`SettingsSectionFeeds.vue:50` 的 `allFeeds` 由 `Object.values(feedsByCategory).flat()` 得来，空数组 flat 后不改变 feed 集合，`?feed=<id>` 的 `feeds.find` 仍能命中（目标 feed 所属分类必然非空）；折叠：占位行位于 `v-show="!collapsedCategories[categoryName]"` 容器内（`FeedMasterList.vue:244` 在 205 行的 `v-show` div 内），随分组头折叠；`isEmptyState` 与 `filterEmpty` 互斥（`filterEmpty` 新增 `!isEmptyState` 守卫），「只有空分类 + 筛选开启」落到筛选空结果 + 复位而非整体空态，已有用例覆盖。按 name 建 key 的「未分类」碰撞为 design Risks 已记录的既有行为，本次不修）

- 审毕无发现（审查范围：红线核对 —— `reading.md` #4 图标状态机：创建路径未写 `icon`（`buildFeedFromOptions` 只在用户传 icon 时置 `custom`，否则 `mdi:rss` + `fallback`），首刷的 `resolveFeedIcon` 对 `custom` 直接 return 不动（`feed_service.go:462-464`），未绕过状态机、未把文章封面当图标；#1 前端 id 字符串化 / camelCase：本次只在 composable 里做 `c.id === feed.category` 的字符串等值比较，未新增组件层映射）

- 审毕无发现（审查范围：规范核对 —— 新增 DOM 只有一个 `<p>` 占位行，未新增裸 `<button>`、未绕开 `App*` 外壳；未新增动效/时长（无 transition/毫秒字面量），`primitives-contract.test.ts` 19 tests 保持绿、基线未改；后端未新增 raw SQL 拼接（`markFeedRefreshing` 走 GORM `Updates(map)` 参数化），本 change 无 AI 调用、无新增日志面，`golangci-lint` 0 issues）

- 审毕无发现（审查范围：OPML 路径对外行为 —— `refreshImportedFeed` 仍是包级变量接缝，导入仍在单个 goroutine 内**串行**遍历 `feedsAdded`、仅对新建 feed 触发、响应仍 `async_update: true`；`RefreshFeed` 的错误在 worker 内静默返回与改动前 `_ =` 等价；`feed_handler.go` 复用同一对积木只是消除重复，未改编排）

- 审毕无发现（审查范围：`docs/reference/api/feeds.md` 与实现一致性 —— `title`/`description` 默认值描述与 `feed_create_service.go:117-123` + `buildFeedFromOptions:217-219` 一致；「落库后异步首刷一次（解析图标、拉首批文章、写回 `last_refresh_at`），首刷结果不影响本响应，失败进 `refresh_status`/`refresh_error`」与 `feed_handler.go:252-253` + `feed_service.go:66-73`/`updateFeedError` 一致；409 行为描述未变）

## 附：观察（不阻断，不计入条目）

- `markFeedRefreshing` 会清 `refresh_error`，而改动前 OPML 的 `refreshImportedFeed` 不清——OPML 路径存在一个**可观察的小变化**（导入重试成功后旧错误文案会先被清空）。这与手动刷新口径一致，属顺带修正；如果主线程要严守 intent N2「不改 OPML 路径」，需在 design D4 补一句。
- 搜索框有内容且**全库零订阅源**（`totalFeeds === 0`，但有分类）时，列表区三个分支都不命中，落成空白（`FeedMasterList.vue:255` 的 `v-else-if` 被 `totalFeeds > 0` 挡住）。改动前同样如此，属既有空档，未定级。
- `VerifySubscriptionURL` 薄包装生产已无调用方（只剩单测），是本次签名迁移的自然结果；若要收口可在后续 change 一并删除，不必现在动。

## 目标对账

- G1：到了
  - 依据：真机 A-1 pass（`ui-verification/report.md`：新建空分类后左栏立刻出现分组头 + 计数 0 + 占位行，首页侧边栏同口径）；`useGlobalSettings.test.ts` / `FeedMasterList.test.ts` 共 10 例。
- G2：到了
  - 依据：`feed_create_service_test.go` 三例（探测标题回填 / 显式 title 优先 / 空标题落默认）+ `feed_create_handler_test.go` 断言 201 响应 `data.title` 为探测标题；前端 `@added → reloadFeeds` 路径由 `SettingsSectionFeeds.test.ts` 覆盖。真机 A-2 因后端 `safefetch` 直连测试源超时未覆盖（环境，非本 change 缺陷）——建议用户用自己本来要加的源目视确认。
- G3：到了
  - 依据：`feed_create_handler_test.go` 断言创建成功后 `refreshFeedWorker` 恰好被调一次、409 / 验证失败不触发；首刷执行体就是手动刷新那条既有 `RefreshFeed`；设置页「刷新中…」收敛轮询真机被动验证 2.7s（A-4）。真机 A-3（首页几秒内有文章）因同一环境原因未覆盖。
