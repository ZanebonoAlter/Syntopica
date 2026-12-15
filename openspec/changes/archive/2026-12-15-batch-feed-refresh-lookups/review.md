# batch-feed-refresh-lookups 代码实现审查（code-review）

- 审查对象：`backend-go/internal/reader/service/feed_service.go`（M）、`service/feed_service_test.go`（M）、`service/feed_service_batch_refresh_test.go`（新）、`repository/feed_article_lookup.go`（新）、`repository/feed_article_lookup_test.go`（新）；基线 `054c2116`（与 verify.md 基准一致）。
- 对照：delta spec `specs/rss-article-dedup/spec.md` 2 Requirement / 7 场景；design D1–D4；主规范 `openspec/specs/rss-article-dedup/spec.md` 既有 5 Requirement；红线摘要 reading #3/#6、scheduler #5/#6。
- 方法：读 diff + 新文件 → lint / gofmt / 定向测试 → **变异测试**（`go test -overlay`，不改仓库）→ 探针（SQLite + testcontainer PG）。所有结论除特别标注外均为实测。
- 审查日期：2026-12-15

## 结论

**有条件通过。阻断项 0 个，应修 4 个（都是测试判别力 / 验证记录缺口，实现本身实测正确），建议 3 个。**

实现兑现了 delta spec 的 7 个场景和 D1–D4：查重只剩按批的一条投影 SELECT（101 链接 / 100 与 10000 历史 → 恒 3 次 / 80 行），旧的全量 `Pluck("link")` 与逐篇 `First` 已清除；修订写入带 `id+feed_id+link+未归档+原始 title/description/content` 守卫，`RowsAffected=0` 不动任何派生状态；入队只传身份字段且下游四个消费方实测够用；批查询失败标 error、停后续、不回退逐篇。20 个变异里 16 个被现有测试杀灭；存活的 4 个全部是「用例声称覆盖但构造上无法区分」的测试缺口，对应实现经探针验证是对的（见应修 R-1 ~ R-3）。

## 实测记录

| 命令 | 结果 |
| --- | --- |
| `gofmt -l` 5 个改动文件 | 无输出 |
| `GOMAXPROCS=2 golangci-lint run ./internal/reader/...` | `0 issues.` |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/service ./internal/reader/repository` | `ok service 3.755s`、`ok repository 0.145s`；171 PASS / 0 FAIL；9 个新测试全跑（27 子用例）；既有 16 个 `TestRefreshFeed*`/`TestRefreshExistingArticle*` 函数数与基线一致且全绿 |
| `go test -count=1 -run TestLookupFeedArticlesByLinks ./internal/reader/repository`（testcontainer PG，黄金 schema） | 3 个用例 PASS（19.08s / 0.11s / 0.12s） |
| 探针 `TestProbeReviewPGRevisionGuard`（PG 黄金 schema，经 overlay 注入） | PASS（24.55s）：content-only 并发修订不被覆盖；`description/content` 为 NULL 的行守卫命中、UPDATE 生效写入新值 |
| 探针 `TestProbeReviewPerColumnGuard` / `ConflictDoesNotConsumeLimit` / `EmptyBatchZeroQueries`（SQLite） | 现实现全 PASS；分别能杀灭变异 M5a/M5b、M10、M15 |
| 容器对账 | 运行前仅 `52be468d6d8a syntopica-postgres`；两轮 PG 运行各新增 2 个容器（pg + ryuk），均已 `docker rm -f`，结束后集合与运行前一致；日常库未触碰 |

### 变异测试（`go test -overlay`，跑 9 个新测试）

| 变异 | 位置 | 结果 |
| --- | --- | --- |
| M1 去掉 `Select(...)`（变 SELECT *） | feed_article_lookup.go:35 | 被杀（DedupeQueryBudget、EmptyInputAndArchivedHits） |
| M2 去掉归档行 `CASE WHEN` 置空 | :36-38 | 被杀（同上） |
| M3 出错返回部分行 `rows, err` | :43 | 被杀（DiscardsPartialRowsOnError） |
| M14 去掉 `feed_id = ?` | :39 | 被杀（DedupeQueryBudget：跨源命中） |
| M16 去掉 `Order("id ASC")` | :40 | 存活——唯一索引下无重复行可测；按代码与原 `First + Order("id ASC")` 等价（未实测，不可测） |
| M15 去掉空批短路 | :29 | **存活** → R-3 |
| M4 查重失败改为 `continue` | feed_service.go:115-122 | 被杀（BatchLookupFailure 两子用例） |
| M5a 守卫去掉 content 列 | :299 | **存活** → R-1 |
| M5b 守卫去掉 description 列 | :299 | **存活** → R-1 |
| M6 守卫去掉 `COALESCE(archived,false) = false` | :298 | 被杀（archived after pre-read） |
| M7 去掉 `RowsAffected == 0 → return nil` | :304 | 被杀（三个竞争子用例） |
| M8a 批大小 50→35 | :30 | 被杀（second batch failure：首批须恰 50 行）——批大小被钉死为 50 |
| M8b 批大小 50→51 | :30 | 被杀（DedupeQueryBudget 3→2 次、CrossBatch、BatchLookupFailure） |
| M9 达上限 `continue` 而非 `break` | :169-171 | 被杀（MaxArticlesLimitAndQueryStop） |
| M10 Create 失败也计数 | :153-163 | **存活** → R-2 |
| M11 修订入队不传 Link | :339-343 | 被杀（URLSnapshot 断言） |
| M12 去掉 `PlainSummary` 归一 | :266-270 | 被杀（RevisionBeyondSummaryCap） |
| M13 去掉 `existing.Content == fresh.Content` 比较 | :271 | 被杀（同上） |
| M22 失败时不写 `updateFeedError` | :120 | 被杀（BatchLookupFailure） |
| M26 去掉 `if existing.Archived { return nil }` | :246 | 存活——SQL 置空 + UPDATE 守卫已兜住正确性；早返只省掉每条归档命中一条无效 UPDATE，是性能守卫（现有注释已说明「写放大」动机，不需动） |

---

## 阻断（High）

- 无。

## 应修（Medium）

### R-1 2026-12-15【Medium】并发竞争用例三列同改，逐列守卫无回归
- **状态**：待处理
- **位置**：backend-go/internal/reader/service/feed_service_batch_refresh_test.go:1064-1112（`concurrently revised after pre-read`，:1089 同时改 title/description/content）；被测 feed_service.go:299
- **问题**：场景「预读后发生竞争：内容已被其他刷新修订 → 不以过期快照覆盖新内容」最常见的真实形态是只改正文（标题/摘要不变，正是「第 300 字之后变化」那类修订）。现用例把三列一起改掉，守卫里任意一列在都能拦住，所以 `COALESCE(content,'') = ?`、`COALESCE(description,'') = ?` 两个条件各自是否生效没有被断言。
- **证据**：变异 M5a（守卫去掉 content 条件）、M5b（去掉 description 条件）跑 9 个新测试全部仍绿。探针 `TestProbeReviewPerColumnGuard`（content only / description only / title only 三个子用例）在现实现上 PASS，在 M5a/M5b 下分别 FAIL（`content-only concurrent revision was overwritten by stale snapshot: "stale-new-content"`）。
- **建议**：把该子用例改成表驱动，逐列并发（只改 content、只改 description、只改 title），每行断言该列保留对方写入值、标签不清、不入队。探针代码可直接搬用（审查临时目录里的 `zz_review_probe_test.go` P-A）。

### R-2 2026-12-15【Medium】「冲突插入不计新增」用例的构造无法区分计没计
- **状态**：待处理
- **位置**：backend-go/internal/reader/service/feed_service_batch_refresh_test.go:1114-1164（`insert conflict does not count as added`，:1124 `MaxArticles: 1`，只有 A 冲突 + B 两条）
- **问题**：限额检查在 Create 成功之后才做（feed_service.go:153-166），Create 失败走 `continue`。所以「冲突计 1」与「冲突计 0」在 [冲突 A, B] + 上限 1 的组合下后续行为完全一样（B 都会插入），用例名声称的「不计新增」实际没被验证；只验证了「其余可处理项继续」。
- **证据**：变异 M10（把 `articlesAdded++` 挪到 Create 之前）跑 9 个新测试全部仍绿。探针 `TestProbeReviewConflictDoesNotConsumeLimit`（上限 2 + [冲突 A, B, C]）：现实现 3 行、C 插入 ✓；M10 下 2 行、C 未插入（`articles=2 ... c inserted=0`）。
- **建议**：改成 `MaxArticles: 2`，条目 [A（注入冲突）, B, C]，断言 A 的竞争副本 + B + C 共 3 行且 C 存在——这样冲突若被计数，C 就会被上限挡掉。

### R-3 2026-12-15【Medium】`EmptyBatchSkipsQuery` 没断言零查询，仓库层短路在任何路径上都没被断言
- **状态**：待处理
- **位置**：backend-go/internal/reader/repository/feed_article_lookup_test.go:85-97（只断言 `err == nil` 和 `len(rows) == 0`）；被测 feed_article_lookup.go:29-31
- **问题**：tasks 2.1 明确要检查「空批零查询」，D2 写了「空批不查」。`RefreshFeed` 的 `orderedEntries` 只收非空 link、批永远非空（feed_service.go:87-112），所以 service 层的「empty document 零查询」证明的是循环没跑，不是仓库短路生效。仓库用例去掉短路后 GORM 生成 `link IN (NULL)` 照样 0 行无错，用例仍绿。
- **证据**：变异 M15（删掉 `if len(links) == 0 { return nil, nil }`）跑 `-short` 全部新测试仍绿；按代码推断 PG 用例同样不会红（未实测）。探针 `TestProbeReviewEmptyBatchZeroQueries` 用夹具自带 SQL 捕获 logger：现实现 nil / `[]string{}` 两次调用均 0 条 SQL ✓；M15 下 `empty batch issued 1 SQL statement(s)`。
- **建议**：在该用例里挂计数 logger（`db.Session(&gorm.Session{Logger: ...})` 再 `NewReaderRepository(session)`）或 `db.Callback().Query().Before("gorm:query")` 计数，断言 0；探针 P-C 可直接搬。

### R-4 2026-12-15【Medium】修订 UPDATE 守卫是新手写 SQL 谓词，verify.md 没有 PG 实证记录
- **状态**：待处理
- **位置**：backend-go/internal/reader/service/feed_service.go:298-299；openspec/changes/batch-feed-refresh-lookups/verify.md「命令与输出摘要」/「未验证项」（原文：PG 仅跑了投影 SQL 正确性测试）
- **问题**：`COALESCE(title,'') = ? AND COALESCE(description,'') = ? AND COALESCE(content,'') = ?` 与 `COALESCE(archived,false) = false` 是本次新加、发往真实 DB 的手写谓词，`title` 是 `varchar(500)`、其余 `text`，只在 SQLite 上跑过。`standard/backend/testing.md` §⚠️「改了发往真实 DB 的 SQL…必须在隔离的 testcontainer PostgreSQL 实际执行该查询…可用临时探针，不要求另留永久用例」。按规范不算违规，但 verify.md 缺这条实证，6.1「verify.md 汇总证据」过不了自己定的口径。
- **证据**：探针 `TestProbeReviewPGRevisionGuard` 在 testcontainer PG 黄金 schema 上 PASS：content-only 并发修订后库里保留对方值；`UPDATE articles SET description = NULL, content = NULL` 的行投影为空串、守卫命中、UPDATE 写入新值成功。
- **建议**：verify.md 补一行 PG 实证（命令 + 结果，可直接引用本审查的探针），或把 R-1 的逐列竞争用例落成 PG 用例（参考 `content_form_pg_test.go` 的 `testutil.SetupTestDB` 写法）一并覆盖。

## 建议（Low）

### R-5 2026-12-15【Low】新增 1341 行测试与既有用例重叠，建议收敛到守护本 change 契约的最小集
- **状态**：待处理
- **位置**：backend-go/internal/reader/service/feed_service_batch_refresh_test.go 整文件
- **问题**：`standard/shared/test-design.md`「永久业务测试只留两类…不按 Scenario 数、变体清单要求新增永久业务测试」。7 场景 1:1 铺开的 27 个子用例里，变体选择 6 例 ↔ 既有 `TestRefreshFeedDedupesRepeatedLinkWithinDocument`，派发矩阵 10 例 ↔ `TestEnqueueArticleProcessingTaggingMatrix` / `TestRefreshFeedEnqueues*`，旧口径摘要零写 ↔ `TestRefreshExistingArticleNormalizesStoredHTMLDescription`（verify.md 自己的缺口表也标了这些「已有覆盖」）。
- **证据**：文件 L525-602、L798-976、L667-750 与上述既有用例断言面重合。
- **建议**：保留只有本 change 才需要的守卫——查重预算（3 次/80 行 + 无逐篇回退）、归档投影置空、批失败、逐列守卫、身份字段入队、限额停批——其余删掉或合并为既有用例的一个断言；每留一处在 verify.md 写一句「为什么不是重复」。

### R-6 2026-12-15【Low】回调注入靠仓储内部扫描目标类型识别查重查询
- **状态**：待处理
- **位置**：feed_service_batch_refresh_test.go:1129、:1200、:1326（`tx.Statement.Dest.(*[]repository.FeedArticleProjection)`）
- **问题**：与仓储实现细节耦合，`FeedArticleProjection` 改名或仓储换成 `Scan` 目标不同类型时注入会静默不触发。好在对应用例都断言了 `injected.Load()` / `calls` / 查询次数，不会假绿，只是改仓储时测试会莫名其妙红。
- **证据**：三处类型断言；相关用例均有触发断言（:1141 `injected.Load()`；失败用例以 `queries` 次数断言调用发生）。
- **建议**：改为按 SQL 文本匹配（`strings.Contains(tx.Statement.SQL.String(), "link IN")`），或仓储导出一个供测试识别的标记列名常量。

### R-7 2026-12-15【Low】`assertProjectionLookupSQL` 用黑名单，白名单更贴合约
- **状态**：待处理
- **位置**：feed_service_batch_refresh_test.go:233-258
- **问题**：spec「不得…返回无关增强字段」。黑名单只拦 `SELECT *` 和 7 个列名，新增一个增强列（如 `content_form`）不会被拦。
- **证据**：:249-251 的 forbidden 列表。
- **建议**：断言 SELECT 列表恰为 `id, feed_id, link, archived, title, description, content` 七个表达式（去掉空白/换行后比对）。

---

## 逐项核对（brief 七点，确认无问题项的依据）

### 1. RefreshFeed 循环 — 通过
- 全历史 `Pluck("link")` / 逐篇 `First(&existing)` / `linkSet` 在 feed_service.go 中 grep 均无（`none`）；diff 确认删除（旧 :75-82、旧 :214-224）。
- 先 `newestEntryByLink(parsed.Entries)` 对整份文档选变体（:85），再按首现顺序收 `orderedEntries`（:87-101），每 50 一批（:103-112）；link 在 `orderedEntries` 内唯一，不存在跨批重复写入。实测 `TestRefreshFeedCrossBatchVariantSelection` 6 例：重复副本在第 51 条之后，51 唯一 link → 2 次查询 / 1 行 / 1 次更新。
- 空链接：:89 `if entry.Link == "" { continue }`；实测 `empty link skipped` 0 查询 0 行。
- MaxArticles 只计成功新增：:163 在 Create 成功且入队之后累加；Create 失败 `continue`（:153-158）。实现正确（探针 P-B：上限 2 + [冲突, B, C] → 3 行）。用例构造问题见 R-2。
- 达上限不再查后续批：:165-171 内外双 `break`；实测 `TestRefreshFeedMaxArticlesLimitAndQueryStop` 51 条上限 2 → 恰 1 次查询；变异 M9 被杀。
- 成功收尾照常：:174 `CleanupOldArticles` + :177-179 元数据 `Updates` 与旧代码一致；用例断言 `refresh_status = success`。批大小被 `second batch failure`（首批须恰 50 行）钉死为 50（变异 M8a/M8b 均被杀）。

### 2. LookupFeedArticlesByLinks — 通过
- 单条 SELECT、显式 7 列投影（feed_article_lookup.go:35-38），无 `SELECT *`；`COALESCE(archived,false)` 与旧守卫口径一致；归档行三列 `CASE WHEN … THEN ''`；空批短路（:29-31）；出错 `return nil, err`（:43）。
- `link IN ?` + 1 个 feed_id → 最多 51 个绑定参数，远低于 PG 65535 / modernc sqlite 32766 上限；`Order("id ASC")` + Go 侧「首行即最小 id」（feed_service.go:124-130）与旧 `First + Order("id ASC")` 代表行语义一致（唯一索引下无重复行，不可实测，按代码等价）。
- PG 实证：`TestLookupFeedArticlesByLinksProjectsFeedScopedRows` / `EmptyBatchSkipsQuery` / `TreatsNullArchivedAsActive` 3 个用例本机 testcontainer 跑全 PASS。变异 M1/M2/M3/M14 均被杀。

### 3. refreshExistingArticle — 通过
- 守卫：`id + feed_id + link + COALESCE(archived,false)=false`（:298）+ `COALESCE(title/description/content,'')` 原始投影值（:299），NULL 安全（探针 P-D 在 PG 上以 NULL 列命中并成功写入）。
- `RowsAffected=0 → return nil`（:304-308）在 Pluck 标签 / Delete / tag_count 校准 / `enqueueArticleProcessing` 之前；变异 M6/M7 被杀（archived / deleted / revised 三个竞争子用例断言标签保留、零作业）。
- 比较顺序不变：:266-270 先 `HasMarkup` → `PlainSummary` 归一库存摘要到独立变量 `storedDesc`，:271 再比 title / 归一摘要 / 完整 RSS 正文；`existing.Description` 原值只进守卫、`fresh.Description`（已清洗）进 `updates`，「区分原值和规范化值」成立。变异 M12/M13 被杀（`TestRefreshFeedRevisionBeyondSummaryCapAndLegacySummary`：旧口径 HTML 摘要零写零入队；正文第 300 字后变化触发更新、ID/收藏/已读不变、pub_date 更新、清标签、tag_count=0、入队）。
- 全文无 `Save(&existing)` / 以投影回写：`updates` 全部来自 `fresh`（:272-297）。

### 4. enqueueArticleProcessing 修订路径 — 通过
- 修订只传 `models.Article{ID, FeedID, Link}`（:339-343）。下游实读字段核对：`FirecrawlJobQueue.Enqueue` 用 `article.ID`、`article.Link`（URLSnapshot，firecrawl_job_queue.go:21-44）；`EnqueueAIDetectionJob(db, &feed, article.ID, reason)`；`TagJobQueue.Enqueue(TagJobRequest{ArticleID: article.ID, FeedName/CategoryName 来自 feed})`；`EnqueueAutoTranslationJob` 只用 `article.ID`，事务内 `LoadTranslationArticle(tx, article.ID, false)` 重读整行再判 `needsAutoTranslation(row, …)`、`enqueueArticleTranslation(tx, row, …)`（article_translation_enqueue.go:22-53、90）。没有任何消费方读未投影字段。
- 实测 `TestRefreshFeedDispatchMatchesLegacyQueueContract` 5 开关 × create/revise = 10 例：Firecrawl `URLSnapshot`、Detection reason `article_ingested`、Tag reason/FeedNameSnapshot/CategoryNameSnapshot、Translation reason `article_created`/`content_changed`、修订清标签 + 计数校准 + 译文失效；变异 M11（去掉 Link）被杀。红线 reading #3（打标时机与开关耦合）、scheduler #6（预埋状态位）未动。

### 5. 批查询失败 — 通过
- :115-122：`updateFeedError` + `return wrapped`，不走清理、不写成功元数据、不回退逐篇；之前批次已 autocommit 保留。实测 `TestRefreshFeedBatchLookupFailure`：首批失败 0 插入 / status=error / 无 `LIMIT 1` 回退 / 重试 51 行；第二批失败 8+50=58 行、末条未插、无归档（清理未跑）、重试 2 次/50 行/0 更新/59 行。变异 M4、M22 被杀。`TestLookupFeedArticlesByLinksDiscardsPartialRowsOnError`：部分行 + 报错 → `(nil, err)`；变异 M3 被杀。

### 6. 测试质量 — 基本通过，缺口见 R-1 ~ R-4
- 9 个新测试都断言了查询次数 / 返回行数 / 零写入 / 零作业等可观察结果，不是只跑通；变异 20 个杀 16 个。
- 无 `time.Sleep`、无 `t.Parallel`；并发用 GORM `After("gorm:query")` 回调确定性注入（冲突插入、部分行报错），不靠顺序碰巧。
- 夹具零出网：RSS 与频道 `<link>` 都指向 `httptest`（`startSwitchableRSSServer`），`newDedupeTestService` 把 iconStore 指到 `t.TempDir()`，favicon 探测落在本地 server；`https://example.invalid/...`、`https://example.com/...` 只是存储字符串不发请求。符合 testing.md「夹具不得访问真实外网」。
- 分层：service 层用内存 SQLite 与既有 `setupFeedsTestDB` 同模式（testing.md 允许 `reader/*` 用 SQLite）；repository 层用 `testutil.SetupTestDB`（PG，`-short` 自动 Skip），符合「repository 禁 SQLite」。仓库测试用 `package repository_test` 与同目录 `article_refs_test.go` 一致。

### 7. 包布局 — 通过
- `reader` 在 Domain 白名单；查询放 `internal/reader/repository/`（数据访问层）符合 `package-layout.md`「Domain 三层结构」；service → repository 同域引用，无 depguard 问题（lint 0 issues）。
- 无重复实现：`grep 'link IN \?|AND link = \?|ByLink\(|LookupFeedArticlesByLinks' internal` 非测试代码只有本新增与 `postgres_migrations.go:2960`（迁移里的 raw SQL）；旧查询原本内联在 service，移入仓储是往规范方向走。

### 主规范既有 Requirement 无回归
- (feed_id, link) 判重：查重按 `feed_id` 限定（变异 M14 被杀）；`TestRefreshFeedDedupesByLinkWithinFeed` / `KeepsCrossFeedCopies` / `DedupesByBaseLinkWhenFragmentDrifts` 全绿。
- 命中更新语义 / 旧口径摘要免疫 / 文档内重复 link 选最新变体 / 归档冻结：对应既有用例全绿 + 新用例（见第 3 点）。
- 并发刷新唯一键兜底、`Create` 失败吞错：逻辑未动（:153-158）。
- 跨 feed 打标复用、存量归并迁移：未触及。

## 移交

- 无 UI 类发现（ui-impact: none）。
- 给主线程：tasks 5.1（reading.md 刷新链路 / 错误边界）与 6.1（verify.md 汇总）仍开着，属正常顺序；做 6.1 时顺手处理 R-4。

## 目标对账

- G1：到了。隔离对照 101 链接 80 命中下查重 81→3 次、返回 180/10080→80 行（verify.md 基准表）；部署后自然刷源差分旧全源 link 查询与逐篇整行查询各 +0，新批量投影 48 次 / 2029 行（verify.md 部署节）。
- G2：到了。7 场景回归全绿（feed_service_batch_refresh_test.go 9 例 + feed_article_lookup_test.go 4 例，含审查整改 R-1～R-4）；修订守卫 PG 实证；部署后 27 success / 5 上游 error 与部署前一致。

## 归档留痕

- ⑥ 约束文档读取对账红项：本 change 实现期主线程已通过 `read` 完整读取 `docs/reference/flow/reading.md` 与 `docs/reference/flow/scheduler.md` 的「业务约束与不变量」节（本会话可见），但 constraint-injection 把读取事件记到了会话原绑定 change `establish-performance-baseline` 名下（events.db 15:05:14Z / 14:22:55Z 两条 `constraint.read`，boundChange 非本 change）。stage.md 未在实现期切到 implement，窗口终点停在 design。属记账归属错位，非约束未读；按逃生口留痕归档，后续 change 实现期须先切 stage。
