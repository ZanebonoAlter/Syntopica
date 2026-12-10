# add-feed-auto-translate Review

审查范围：change `add-feed-auto-translate`（阶段 implement，三波实现、工作区未提交）。快照时间 2026-12-10 08:05–08:50；审查期间主线程在并行改工作区（08:10 新增外键迁移 `translation_job_fk_migration.go`、08:23 改 tasks.md 6.x、08:30 起写 docs/reference），本报告按 08:50 的快照下结论，行号以该快照为准。先读制品后读代码：对照五份 delta spec（article-translation / article-preview-dialog / feed-settings-ui / reading-article-pane / ai-capability-routing）、design D1–D9 与伪代码、ui-design T1–T4、tasks 第 1–3 / 5 节。代码范围限 brief 清单：后端 models / database（含审查期间新出现的 FK 迁移）/ reader 的 repository·service·handler / scheduler / ws / airouter / runtime，前端 types / stores / composables / api / settings / articles / utils / ai / 图标子集；清单外的脏文件（topicgraph、日报、home 场景、AppSkeleton、main.css、docs 等）未审。实测手段：`go test -overlay` 往 service 包注入 14 个临时用例（sqlite + fake router，不落仓库，已随临时目录清理）验证主行为；前端 5 个受影响测试文件实跑 66 例全过；未重跑全量、未跑 testcontainer、未起浏览器。总体判断：主链路（入队 → 让路 / 暂停闸门 → 分段翻译 → 原子落库与 fencing → WS）读码与实测都对得上契约；问题集中在「测试没建账」「前端手动抓全文后译文残留」「回显 / 字面量两类拒绝判定的边界」。

### R-1 2026-12-10【High】tasks 2.3 / 3.1 / 3.2 标了「已落地」的服务级、worker、claim、入队测试并不存在
- **状态**：已修复
- 处置（2026-12-10）：已补四组永久回归（`reader/repository/translation_job_claim_test.go`、`reader/service/article_translation_service_test.go`、`reader/service/translation_queue_test.go`、`reader/service/article_translation_chunker_test.go`，共 31 个顶层用例）：并发领取只有一方拿到 / 过期租约回收 / 超限转 failed / 租约 fencing 拒写；成功落五列且原文字段不动 / 截断 / 触 token 上限 / 空输出 / 回显 / 中文零调用 skipped / 多段第 3 段失败不落库 / 译名回落 / 等抓取上限 / 日韩不跳过 / 入队六分支；暂停不领取 / 打标让路（fake + 真 `HasRunnableTagJob`）/ 成功广播 / 中间重试不广播且最终失败才广播 / panic 两档 / 退避曲线；围栏整块 / 未闭合围栏 / ≤3000 runes / 无自然语言直通。前端另补 `useTagWebSocket.test.ts` 锁两类翻译事件的订阅。tasks 第 2 / 3 节的证据已改成事实。
- **位置**：openspec/changes/add-feed-auto-translate/tasks.md:12（2.3）、:16（3.1）、:17（3.2）；backend-go/internal/reader/service/ 下没有任何 article_translation*_test.go / translation_queue_test.go；internal/reader/repository/translation_job_queue_test.go 只有 4 例（复用 / 取消 / 缺表 / 级联删除），没有 claim 用例
- **问题**：spec 最要紧的几条行为——分段中途失败不落半截译文、关开关后积压不再翻译、暂停期间不翻译、打标优先、已有译文不重复翻译——零自动化回归，tasks 的「已落地」证据写的是不存在的测试。对照同构的判定作业：detection_job_queue_test.go 12 例、ai_detection_worker_test.go 6 例、ai_detection_enqueue_test.go 6 例、ai_detection_service_test.go 一整套。
- **证据**：`grep -rn "ClaimTranslationJobs\|pollTranslationQueue\|splitTranslationChunks\|checkTranslationOutput\|MarkTranslationJobCompleted\|MarkTranslationJobFailed\|BeginTranslationJob\|EnqueueAutoTranslationJob\|SaveCrawledArticle" --include=*_test.go internal` 零命中。审查用 overlay 临时测试实测当前行为是对的（截断 → failed 且译文列为空、原文字段不变；中文 → skipped 零调用；正文被改后的完成写入被 `ErrTranslationSourceChanged` 拒绝；`SaveCrawledArticle` 变源清译文、同稿保留；请求参数 topic_tagging / reader.article_translate / thinking off / 4096 与 200），缺的是回归锁而不是现行 bug。
- **建议**：补四组永久测试后把 tasks 证据改成事实——① repository：两个连接并发 `ClaimTranslationJobs` 同一作业只一方拿到、过期租约回收、`attempt>=max` 转 failed；② service（sqlite + fake router，照 `fakeAIDetectionRouter`）：成功落库原文字段不变 / 截断 / 空输出 / 回显 / 中文跳过 / 多段第 3 段失败不落库，`EnqueueAutoTranslationJob` 开关关不入队 + 已有译文跳过 + 入队失败返回 nil；③ worker：`IsPaused` 不领取、`HasRunnableTagJob` 为真让路、中间重试不广播 / 最终失败才广播；④ chunker：围栏不拆、超长段切点。前端 `useTagWebSocket` 对两类翻译事件的订阅也没有测试（现在整模块被 mock 掉，只是读码对上了 `translation_completed` / `translation_failed`）。

### R-2 2026-12-10【Medium】手动抓全文成功后前端不同步「译文已失效」，旧译文继续当译文默认展示
- **状态**：已修复
- 处置（2026-12-10）：前端 `handleManualFirecrawl` 成功分支改走 `refreshArticleDetail(props.article.id)` 整篇重取（失败时回退原四字段兜底）；服务端清译文后前端「译文」源消失、默认源自动回落。回归用例已加进 `ArticleContentView.test.ts`（有译文 → 手动抓全文 → 译文源消失、渲染新正文）。
- **位置**：front/app/features/articles/composables/useArticleContentView.ts:320-335（`handleManualFirecrawl` 成功分支只回写 firecrawl 四字段）；后端 backend-go/internal/reader/handler/firecrawl_handler.go:98 → repository.SaveCrawledArticle（translation_job_queue.go:337-348）
- **问题**：服务端在重新抓到不同正文时会清空译名 / 译文并把状态置 `incomplete`（feed 开了自动翻译则再置 `pending`），但前端本地的 `translatedContent` / `translationStatus: 'complete'` 原样留着——「译文」源仍在且默认选中，用户看到的是上一版正文的译文。feed 自动翻译关（默认）时不会有任何 WS 事件来纠正，要重开文章才恢复。
- **证据**：后端侧实测（overlay 用例：RSS→全文清译文、同稿保留、变稿清空）；前端侧读码未实测：`syncCurrentArticle` 的 updates 里没有译文字段，随后的 `loadCompletionStatus` 也只回写 summary / firecrawl 字段。违反 spec「正文变更后译文失效」的 scenario「内容变更清空并重译：旧译文被清空、预览暂显原文」。
- **建议**：`handleManualFirecrawl` 成功后把那段局部回写换成 `await refreshArticleDetail(props.article.id)`（沿用其保留 read / favorite / excerpt 的口径），译文被清后 `activeContentSource` 会自动回落默认源；在 `ArticleContentView.test.ts` 锁一条「有译文 → 手动抓全文 → 译文源消失、显示原文」。

### R-3 2026-12-10【Medium】回显判定能被空白差异绕过：未翻译的原文会以 complete 落库并默认展示
- **状态**：已修复
- 处置（2026-12-10）：回显判定改为两侧同一规范化（去全部空白与零宽字符）后比较，并加兜底：输入含 ≥3 个拉丁词而输出无任何汉字 → 判回显（仍不可重试）。回归用例覆盖只差空格的回显。
- **位置**：backend-go/internal/reader/service/article_translation_service.go:235-253（`checkTranslationOutput`，`output == input` 才算回显）
- **问题**：输入是 `TrimSpace` 后的整段，模型只要顺手多一个空格、换个引号、补个句号就不再「等于输入」，于是一字未译的英文被当作译文写进 `translated_content`、状态 `complete`，预览默认切到这份「译文」。这是 spec「原样回显 → 整篇判失败」护栏的漏口，后果是静默错数据。
- **证据**：实测（sqlite + fake router）：正文 `Release notes`，模型返回 `Release  notes\n` → `status=complete translated="Release  notes"`。真实命中率待确认：上线后按 operation=`reader.article_translate` 抽成功审计行，看 `response_snippet` 里没有汉字的占比。
- **建议**：比较前对两侧做同一规范化（去掉全部空白、零宽字符与标点后再比）；再加一道兜底——输入段含 ≥3 个拉丁词而输出一个汉字都没有，同样走 `errTranslationEcho`（仍不可重试）。

### R-4 2026-12-10【Low】整段没有可翻的自然语言（纯图片 / 版本号 / 表情）也送模型，模型原样返回就判永久失败
- **状态**：已修复
- 处置（2026-12-10）：分段时剥掉字面量后无可翻自然语言的段（拉丁字母 <3、或剥后已中文为主）标 verbatim 原样拼接、不发模型，不再因模型回显把整篇判死。chunker 两条用例锁住。
- **位置**：backend-go/internal/reader/service/article_translation_chunker.go:59-85（`appendTranslationProse` 不识别「无可译文本」）、article_translation_service.go:141-162（`translateBody` 只有 verbatim 段直通）
- **问题**：这类正文被当成普通段发给模型；模型回显后命中 `errTranslationEcho` → 不可重试 → `failed`。手动「重新翻译」结果相同，详情浮层和菜单里长期挂一条「模型返回了未翻译的原文」，而实际情况是没东西可翻（本应 `skipped`），还白调一次模型。
- **证据**：实测：`splitTranslationChunks("![](https://example.com/a.png)")` 得到 1 个非 verbatim 段；`checkTranslationOutput` 对 `## v1.2.3\n\n- 2026-01-01\n- ✅` 的原样返回判「未翻译的原文」。
- **建议**：分段时把「剥掉字面量与围栏后拉丁字母词数 < 3」的段直接标 `verbatim`（不发模型、原样拼接）；或回显判定对这类段按直通处理。

### R-5 2026-12-10【Low】字面量校验比 design 严（比顺序、比 HTML 写法），不可重试且未写进制品（疑点 2）
- **状态**：已修复
- 处置（2026-12-10）：字面量校验拆成 URL / 链接目标 / 行内代码 / HTML 标签四类，各走多重集比较（不比顺序；行内代码去反引号、HTML 归一化自闭合与大小写、URL 忽略尾部标点），仍不可重试。design.md「失败与边界分支」已补写这一类。
- **位置**：backend-go/internal/reader/service/article_translation_service.go:248-249、:10-11（`translationLiterals`）
- **问题**：design / spec 只列了截断、空输出、回显三类失败；实现多了一类「代码 / URL / 图片 / HTML 标签字面量序列不一致」，而且要求顺序完全一致。判断：疑点 2 成立——方向是对的（宁可失败也不落坏链接），但误杀后直接 failed、重试无解。
- **证据**：实测：译文里两条链接先后调换 → 判「改动了链接、代码或 HTML 标签」；`<br>` 被写成 `<br />` → 同；源文行内代码少一个反引号、模型补齐 → 同。
- **建议**：保留不可重试；URL / 图片改成不比顺序的多重集比较，HTML 标签比较前归一化自闭合写法；design.md「失败与边界分支」和 tasks 2.2 补上这一类。

### R-6 2026-12-10【Low】「等全文抓取」的延后不消耗尝试次数，抓取不结束就一直空转、徽标停在翻译中（疑点 4）
- **状态**：已修复
- 处置（2026-12-10）：等全文抓取设 2 小时上限（按作业 `created_at`）：超时后不再等，改用当前可得源文翻译，仍无正文则 `skipped` 收口，不再无限空转。design.md 已补该分支。
- **位置**：backend-go/internal/reader/service/article_translation_service.go:114-139（`checkTranslationCrawlReady`）、translation_queue.go:203-204、translation_job_queue.go:302-307（`ReleaseTranslationJob` 退还 attempt）
- **问题**：作业每分钟被领一次、判「等抓取」、退还 attempt、放回，`attempt_count` 永远是 0，`max_attempts` 管不到它；文章状态一直是 `pending`，菜单「翻译本篇」禁用、浮层写「翻译中」，其实是在等抓取。先纠正疑点 4 的前提：当前代码入库时并不是对所有 feed 都入队——feed_service.go:178-180 开了全文抓取的 feed 入库只入抓取作业；这条分支只在「旧翻译作业活到了重新抓取」或「给 feed 整体打开全文抓取」（firecrawl_handler.go:151-159 把存量文章置回 pending）时才走得到，正常会被抓取完成 / 终态失败解掉。
- **证据**：实测：连续 4 轮 claim → `job.status=pending attempt=0`，文章 `pending`，模型零调用。
- **建议**：给等待加上限（按 `created_at` 超过若干小时就按 RSS 正文翻或直接 failed「等待全文抓取超时」）；浮层把这一态写成「等待全文抓取」；design 补这条分支。

### R-7 2026-12-10【Low】自动入队的开关闸门用的是流程开始时的 feed 快照，抓取 / 刷新途中打开开关会漏入队
- **状态**：已修复
- 处置（2026-12-10）：`EnqueueAutoTranslationJob` 入口不再看 feed 快照的开关值，只保留空值判断，开关判断全部交给事务内 `FOR SHARE` 加锁重读；回归用例覆盖「快照为 false、库里实际为 true → 仍入队」。
- **位置**：backend-go/internal/reader/service/article_translation_enqueue.go:20（`!feed.AutoTranslate` 直接返回，早于 :30 事务内加锁重读）；调用方传入的 feed 都是耗时操作之前读的：job_firecrawl.go:144-151、firecrawl_handler.go:37-39、feed_service.go:48
- **问题**：spec 说「开关从关变开只影响之后入队的文章」。用户在抓取 / 刷新进行中打开开关，这篇正文是在开关打开之后才就绪的，却因为快照是关的不入队。窗口等于一次抓取 / 刷新的时长，窄但真实。
- **证据**：读码；与同函数 :30-34 的 `FOR SHARE` 重读逻辑对照即可看出入口判断用的是旧值。
- **建议**：入口只保留 `feed == nil` / `article == nil` 判断，开关与否全部交给事务里的加锁重读（现有代码已经在那儿重读，删掉入口那半个条件即可）。

### R-8 2026-12-10【Low】日文源文被当成「中文为主」跳过，永远不会被翻译
- **状态**：已修复
- 处置（2026-12-10）：「中文为主」判定把平假名 / 片假名 / 谚文计入非中文证据（命中即不跳过），日文 / 韩文源文照常翻译；service 侧有回归用例。
- **位置**：backend-go/internal/reader/service/article_translation_chunker.go:129-140（`mostlyChineseTranslationSource` 只数汉字和拉丁字母）
- **问题**：日文里汉字多、拉丁字母几乎没有，`han >= latin` 恒成立 → `skipped`，浮层显示「无需翻译」。
- **证据**：实测：日文样本返回 `true`（韩文样本返回 `false`）。
- **建议**：把平 / 片假名计入分母，或命中假名即判非中文。

### R-9 2026-12-10【Low】前端两处死状态：`hasMenuContent` 恒真、`selectedContentSource` 只写不读
- **状态**：已修复
- 处置（2026-12-10）：`ArticleStatusMenu.vue` 的 `hasMenuContent` 与 `v-if` 已删（⋯ 按钮与第 4 项「翻译本篇 / 重新翻译」仍常驻）；`useArticleContentView.ts` 的 `selectedContentSource` 死状态已删（赋值点 / watch / return 全清），测试改为断言 `activeContentSource` 与渲染结果。
- **位置**：front/app/features/articles/components/ArticleStatusMenu.vue:196、:386；front/app/features/articles/composables/useArticleContentView.ts:81、:294、:503、:536、:552；ArticleContentView.test.ts:316
- **问题**：「翻译本篇」恒显之后 ⋯ 按钮本来就该常驻，`v-if="hasMenuContent"` 成了摆设；`selectedContentSource` 在四处被赋值但没有任何消费者，真正起作用的是 `activeContentSource`，而测试还在断言这个死值。
- **证据**：`grep -rn selectedContentSource app`（非测试）只剩 composable 内部的赋值与 return。
- **建议**：删掉这两个状态和 `v-if`；测试改为只断言 `activeContentSource` 与渲染结果。

### R-10 2026-12-10【Low】制品与实现文字漂移
- **状态**：已修复
- 处置（2026-12-10）：① design.md D9 补写外键迁移 `20261210_0001`（含「AutoMigrate 不建 FK、故单开一版」的原因），tasks 1.2 证据已同步；② ui-design.md 浮层「翻译」行改为「翻译中」一态（与实现 `translation_status=pending` 一致，不拆两态）；③ design.md「失败与边界分支」补写字面量校验（R-5）与等抓取分支（R-6）。
- **位置**：openspec/changes/add-feed-auto-translate/tasks.md:4（1.2）、design.md D4 / D9、ui-design.md:13
- **问题**：① 模型上的 `constraint:OnDelete:CASCADE` 在 `DisableForeignKeyConstraintWhenMigrating=true` 下不生效，真正的外键是审查期间主线程新补的 `20261210_0001`（translation_job_fk_migration.go），tasks 1.2 / design D9 还没写；② ui-design 写浮层「翻译」行有「排队中 / 翻译中」两态，实现只有「翻译中」（ArticleStatusMenu.vue:151）；③ design「失败与边界分支」缺字面量校验（R-5）与等抓取分支（R-6）。
- **证据**：见各条 file:line；design.md / ui-design.md 自 12-09 23:55 后未改。新补的 FK 迁移本身读过：先清孤儿再加约束、带 `lock_timeout`、幂等，配有 testcontainer 用例，未发现问题。
- **建议**：主线程更新 tasks 1.2 证据、design D9（迁移清单加 20261210_0001）与「失败与边界分支」；ui-design 的两态文案与实现二选一对齐。

### R-11 2026-12-10【Low】翻译状态曾让状态图标在「只开了自动翻译」的每篇文章上出现
- **状态**：已修复
- 位置**：front/app/features/articles/components/ArticleStatusMenu.vue（`hasStatusSignal`）；发现于 UI 验收审查的「移交 code-review」意见（`ui-verification/report.md` 末尾审查结论节）
- 问题：`hasStatusSignal` 把 `showTranslationDetail` 当成状态信号，而后者在「翻译状态非 incomplete **或** 该 feed 开着 `auto_translate`」时都为真 —— 于是开了自动翻译的源里每一篇从未翻译的文章都会多出一个状态图标，与 `ui-design.md` Delivery Contract 的 A-6「翻译行按需出现、不进状态图标四态聚合」相悖，也给用户平白添噪。
- 处置：状态图标的出现条件收窄为「翻译状态恰为 `pending`（作业在途，此时浮层必须可达）」；翻译 `complete` / `failed` / `skipped` / `incomplete` 一律不再单独撑起图标，四态取值本身未动。处理详情浮层里「翻译」行的显隐规则保持原样（「非 incomplete 或 feed 开着自动翻译」）。补 3 条回归用例（pending 出图标 / complete 不出 / incomplete + 开关开时不出图标但浮层行仍在）。

## A. 五份 delta spec 逐 Requirement 兑现核对

**specs/article-translation（11 条）**

1. 自动翻译开关默认关闭 — 兑现。models/feed.go:32（default false）；feed_handler.go:35 / 56 / 376-377；置 true 只更新列、不回填；PG 历史行用例 `TestTranslationColumnsAutoMigrateHistoricalRows`。
2. 开启后新文章照打标签规则入队 — 兑现。五个入队点：feed_service.go:198（article_created、content_changed）、job_firecrawl.go:260（firecrawl_completed）、:215（firecrawl_failed_fallback）、firecrawl_handler.go:114（manual_firecrawl_completed）；唯一入口 article_translation_enqueue.go:19；入队失败只 Warn；关开关取消 translation_job_queue.go:71-103（leased 不动、手动作业保留，handler 与 repository 测试覆盖）。
3. 翻译作业只在模型健康且分析未暂停时执行 — 兑现，但无自动化（R-1）。translation_queue.go:158（`analysispause.IsPaused()`）、:162-167（`HasRunnableTagJob` 让路）。
4. 翻译调用复用打标签能力路由 — 兑现。article_translation_service.go:172-175，实测请求 `capability=topic_tagging op=reader.article_translate thinking=off maxTokens=4096/200 json=false`；未新增 capability；审计走 Router 每次 HTTP + `LogLocalFailure` 记语义拒绝；useAIRoutes.ts:37 文案含「文章翻译」。
5. 译文独立存储且只经详情下发 — 兑现。article_handler.go:421（详情）对 :604（PUT 仍 `ToDict()`）；`ToListDict`（models/article.go:161）、`articleListColumns`、搜索投影 `articleSearchSelect` 未动；版块文章列表 board_match_handler.go:329 仍 `ToDict()`；三处都有测试。
6. 翻译保留正文结构与资源链接 — 兑现，带两处保留意见：分段 / 围栏整块不拆 / 截断即失败实测通过；字面量校验严于 spec（R-5）；回显判定可绕过（R-3）。
7. 源文为中文或无可译正文时跳过 — 兑现（中文零调用 skipped、手动 409 实测）；日文误判见 R-8。
8. 正文变更后译文失效 — 后端兑现（同一条 UPDATE 清译文 feed_service.go:279-284；重抓变源清译文；手动重译保留旧译文，handler 测试）；前端手动抓全文后残留见 R-2。
9. 翻译失败不阻断且结果缓存幂等 — 兑现。退避 1 / 2 / 4 分钟 cap 30、`max_attempts=3`（translation_queue.go:229-231、models/job_queue.go:84）；已有译文自动入队跳过（article_translation_enqueue.go:59-62）。
10. 手动按需翻译单篇文章 — 兑现。article_handler.go:498-531、routes.go:56；`TestManualArticleTranslation` 覆盖 404 / 409 / 复用同一 job_id / 重译保留旧译文 / 失败后再触发。
11. 翻译完成与失败实时推送 — 兑现。hub.go:96-111；worker 只在最终失败发 `translation_failed`；前端 useArticleContentView.ts:529-546 命中当前文章重取详情、用户已改选则保持（组件测试两向覆盖）。

**specs/article-preview-dialog（1 条）** — 兑现。默认译文 + 译名（`displayTitle`）、⋯ 菜单切回、正文上方零新增控件（`ArticleContentPreviewPanel.vue` 未改，锁测试 15 例通过）。

**specs/feed-settings-ui（1 条）** — 兑现。FeedDetailEditor.vue:360-374 第 6 行、受控无乐观写（FE-7 测试）；四处映射 types/feed.ts、stores/api.ts、useGlobalSettings.ts 齐全。

**specs/reading-article-pane（3 条）** — 兑现。⋯ 菜单四项（前三项按 feed 开关显隐、翻译恒显）；内容源三项且各按自身可用性出现（顺手修掉了原先「没该源也渲染按钮」）；处理详情按需加翻译行 + 完成时间 + 失败原因；状态图标形态仍只看 `getArticlePipelineState`（测试断言 aria-label 不变）。文案差异见 R-10。

**specs/ai-capability-routing（2 条）** — 兑现。后端 operation 固定；「主题提取」说明含文章翻译（测试）；九条能力说明未动。

旧能力去向：⋯ 菜单三项→四项（新增）、内容源两项→三项（新增 + 按可用性显隐）、处理详情三行→四行（按需新增）、feed 开关五行→六行（新增）——全部是「新增 / 已迁移」，无遗漏、无退役项。三条真人主故事读码与现有测试都能走通（「开开关等新文章自动出中文」「暂停期间不翻译、恢复后继续」没有自动化，归 R-1）。

## B. 红线落地核对

- 审毕无发现（审查范围：reading 1 / 3 / 5 / 7 / 9、ai-summary 1 / 2 / 3 / 7 / 11、content-enrichment 13 / 14 / 15 / 16、scheduler 7）

逐条依据：
- reading 9 / content-enrichment 13：`ToDict()`（models/article.go:108-142）没加译文键；`ToDictWithTranslation()`（:147）全仓只有 `GetArticle` 一处调用；`ToListDict`、`articleListColumns`、搜索投影未动；版块文章列表仍 `ToDict()`；`PUT /api/articles/:id` 响应仍 `ToDict()`（测试断言五个键都不存在）；非测试代码里没有把 `models.Article` 结构体直接 JSON 出去的接口。
- reading 1：译文字段只在 api/normalizers/article.ts:103-129 映射，feed 开关映射在 stores/api.ts；组件里没有散落的 snake_case。
- reading 5：`mdi:translate` 在子集里（共 188 个图标，`iconify-subset.test.ts` 通过；子集文件本就在 HEAD，不需要重提）。
- reading 7 / content-enrichment 14 / 15 / 16 / reading 3：预览面板未改；译文相关写入集中在 translation_job_queue.go 与 article_translation_enqueue.go，只碰 `translated_*` / `translation_*` 列，原 `title` / `content` / `description` 列没有任何写入点；判变比较与归档冻结逻辑未动（feed_service.go:214-286，只是同一条 UPDATE 里多了清译文）；打标与判定的入队顺序未动。
- ai-summary 1 / 2 / 3 / 7 / 11：Operation / Capability 非空；capability 枚举未扩；并发走 `Router.Chat` 的 capability 桶；每次 HTTP 尝试由 Router 写审计（router.go:272-298、:352-368），语义拒绝由 `LogLocalFailure` 补一行（article_translation_service.go:195、:206）；思考档显式 `off`，在 wire 之前钳制。
- scheduler 7：worker 领取前判 `analysispause.IsPaused()`，与打标 worker 同一道门（translation_queue.go:158）。
- 观察（不立项）：worker 每秒一轮 `HasRunnableTagJob` + claim 事务，即使全库没有 feed 开自动翻译；与打标 / 判定 worker 同款节奏，不是回归。

## C. read-then-write 竞态与原子性

- 结论：除 R-6 / R-7 外无问题。
- claim 三步在一个事务里（translation_job_queue.go:117-178）：过期 leased→pending、超限 pending→failed（RETURNING 实测能拿到行并把文章置 failed，不存在「写了没生效」）、逐行条件 UPDATE + `RowsAffected==0` 跳过；`now` 截到微秒，与 fencing 比较同精度。
- fencing：所有结果写入都经 `ownedTranslationJob`（:309-312，id + status=leased + leased_at + attempt_count），`finishTranslationJob` 在 RowsAffected==0 时返回 `ErrTranslationLeaseLost` 并整事务回滚（:275-300）；`ReleaseTranslationJob` 退还 attempt 后，旧租约的 `(leased_at, attempt_count)` 组合不会再出现。入队复用时改 reason / force 不校验租约，这是有意的（不是结果写入）。
- 入队复用 / 开关切换 / 取消三者串行化：自动入队先对 feed 行 `FOR SHARE` 再读开关（article_translation_enqueue.go:30-34），关开关的事务先 `UPDATE feeds` 再删 pending 作业再回写文章（feed_handler.go:382-391），两者在 feed 行锁上排队，READ COMMITTED 下后到的一方读到对方提交后的值；锁顺序一律 feed → job → article，没有交叉。
- 落库事务：实测「正文被改后的完成写入被拒、旧译文不复活」（`ErrTranslationSourceChanged`，作业保持 leased 等 release 重跑）；半截译文不可能落库（全部段成功后才进 `MarkTranslationJobCompleted`，截断实测 failed 且译文列为空）。
- `refreshExistingArticle` 清译文与重新入队之间：在飞的旧作业完成时源文比对失败被拒；理论上唯一的窗口是「worker 在清译文之后领到旧作业、又在入队之前翻完」，后果是同一新正文被翻两次，不是旧译文复活。
- 观察（不立项）：手动触发 `RequestArticleTranslation` 不拿 feed 行锁，极端时序下「关开关删作业 → 回写文章 incomplete」可能落在「手动刚插了新作业」之后，文章短暂显示未翻译；下一次 claim 的 `BeginTranslationJob` 会重新置 pending，自愈。要堵的话在 translation_job_queue.go:88 的回写条件里加 `NOT EXISTS 活跃作业`。

## D. 丢失更新审计

- 审毕无发现（审查范围：所有在耗时操作之后写 articles / feeds 行的路径）

审计清单（非测试代码；articles 表已无任何整结构 `Save`，也没有结构体式 `Updates(&article)`）：
- 打标签完成：tagmanagement/service/core/article_tagger.go:404 裸 SQL 只写 `tag_count`。
- AI 判定完成：ai_detection_worker.go:183 的快照只读；ai_detection_service.go:351 `Updates(map)` 只写判定列。
- 全文抓取：job_firecrawl.go:237 / firecrawl_handler.go:98 走 `SaveCrawledArticle`，写入列 = 调用方 map（firecrawl_status / crawled_at / image_url / summary_status / firecrawl_content）+ 变源时的译文清空；抓取前的状态写是单列 / 两列 `Updates`（job_firecrawl.go:169、firecrawl_handler.go:78、:82-83）。
- 内容补全：`persistSummaryColumns`（content_completion_service.go:439-450）七列 = 函数里实际改动的全部字段（SummaryStatus / SummaryGeneratedAt / SummaryProcessingStartedAt / CompletionAttempts / CompletionError / ContentForm / AIContentSummary），没有漏。
- 手动处理器：PUT `UpdateArticle`（article_handler.go:588）与 `BulkUpdateArticles` 都是 map `Updates`。
- 收藏 / 归档 / 已读：FeedLayoutShell.vue:296-316、stores/articles.ts:43-48 / 122-133 / 205-213、useArticleFavoriteToggle.ts:37 都只回写自己改的那个字段、不合并 PUT 响应；归档 feed_service.go:389 单列。
- `ReaderRepository.SaveArticle`（reader/repository/repository.go:578）在非测试代码里零调用，当前没人用。
- feeds 侧：`RefreshFeed` 服务（feed_service.go:152-153）与 handler（feed_handler.go:495）、`updateFeedError`（feed_service.go:325）改成按列后，列清单与函数里实际改动的字段逐一对应（实测 `refresh_error` 清空会落库、并发的 `auto_translate` 改动不被覆盖）；`EnableFeedFirecrawl` 的响应值不受影响（实测 GORM `Model(&feed).Update` 会写回结构体）。

## E. 失败分类

- 结论：除 R-3 / R-4 外无问题。
- 截断（`FinishReason=length` 或 `completion_tokens >= max_tokens`）、空输出、回显、字面量被改 → `*rejectedTranslation` → `MarkTranslationJobFailed(retryable=false)` 一次即 failed、不退避（article_translation_service.go:235-253、translation_job_queue.go:261-273；截断实测 failed 且译文列为空）。
- 可重试（ProviderError 5xx / 网络 / 超时 / 路由未配置 / DB 错误）→ 作业 pending + 退避 1 / 2 / 4 分钟，文章保持 pending、错误只做备注；第 3 次 final → failed（translation_queue.go:208-217、:229-231）。
- `translation_failed` 只在最终失败与 claim 的超限分支广播，中间重试不打扰（translation_queue.go:175-177、:215-216）。
- 上下文超限这类确定性 4xx 会白重试两次（每次都有审计），不立项。
- R-3（回显可绕过）与 R-4（无可译正文被当回显）是本组两处边界问题。

## F. 主线程预审四疑点

1. claim 顺序 — 不成立。打标 claim 是 `priority DESC, created_at DESC`（tag_job_queue.go:195-196），翻译没有 priority，`created_at DESC, id DESC`（translation_job_queue.go:151）就是同一口径；spec「入队规则一致」说的是入队，不必改 spec，design 可顺手写一句。
2. 字面量校验 — 成立（比 design 严），见 R-5：保留不可重试，放宽顺序与 HTML 写法，补制品。
3. 手动作业被自动入队改写 — 不成立。复用时 `force` 只升不降（translation_job_queue.go:44），取消与 worker 闸门都认 `force`（:81、:217），实测手动 → 自动复用后关开关 `deleted=0`；退避 / 释放路径都不碰 `force`。
4. 入库即入队 — 前提与当前代码不符（开全文抓取的 feed 入库不入翻译作业，feed_service.go:178-180），「等抓取」只是旧作业存活 / 整 feed 开抓取时的兜底；问题改成 R-6：等待无上限 + 徽标文案，design 补分支即可。

## G. 前端

- 结论：除 R-2 / R-9 / R-10 外无问题。
- ⋯ 菜单三项→四项、内容源两项→三项、处理详情翻译行按需、状态图标四态不随翻译变：均有组件测试，实跑通过。
- `translation_completed` 刷新：命中当前文章才重取详情，`userContentSourceOverride` 有值时不动用户选择（useArticleContentView.ts:529-538，测试两向覆盖）；重取后没有译文时 `activeContentSource` 自动回落默认源，不会出现空白正文。
- PUT 响应缺键不覆盖：`normalizeArticleTranslation` 只在载荷真带键时才产出字段（api/normalizers/article.ts:103-129），`mergeArticlePutResponse` 再兜一层（useArticleContentView.ts:46-54），且收藏 / 已读路径根本不合并 PUT 响应——可靠。
- 图标：`mdi:translate` 在子集内。
- 移交 ui-review（不展开）：① 「翻译本篇」项同时承担加载态，feed 自动翻译排队（含暂停分析期间）会让该项长时间禁用 + 旋转；② 用户没改选时译文到达会原地换正文，滚动位置不重置。

## H. 测试质量

- 结论：除 R-1 外无问题。
- 已有的永久测试测的是契约不是 mock：handler 测试打真 handler + sqlite，覆盖详情含译文 / PUT·列表·版块不含译文 / 手动翻译主线 / 关开关取消作业；前端组件测试断言 DOM 与 composable 行为。
- testcontainer：`TestTranslationColumnsAutoMigrateHistoricalRows` 确实先在「没有新列」的表上插历史行再 AutoMigrate（事务里 drop 列 → 插行 → 迁移 → 断言 → 回滚），覆盖「存量行拿默认值」；唯一索引用例直接驱动迁移函数并验证第二条活跃作业被拒。
- 缺口全部归到 R-1：service / worker / claim / 入队四组零覆盖，tasks 证据不实；前端 `useTagWebSocket` 的新订阅无测试。

## 结论

- High 1 条（R-1）、Medium 2 条（R-2、R-3）、Low 7 条（R-4 ～ R-10）。
- 进 UI 验收前必须先修：R-2（否则「重新抓全文后还是旧译文」一验就露）。
- 可与 UI 验收并行、但归档前必须清：R-1（至少补 API 主线与真实回归的最小集，并把 tasks 2.3 / 3.1 / 3.2 证据改成事实）、R-3、R-10。
- 其余 Low 可排在验收后处理；R-4 / R-5 / R-6 上线后用 ai_call_logs 的失败码分布回检再定优先级。
