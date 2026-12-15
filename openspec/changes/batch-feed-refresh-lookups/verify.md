# batch-feed-refresh-lookups 验证记录

## 1. 基线对照（task 1.1 / 1.2）

- 基准提交：`054c2116054a30e2f851412e6f5602d8dc0e1e9d`（工作树另有其他会话脏改动，reader 相关文件基线未改）。
- 夹具：临时 `backend-go/internal/reader/service/zz_baseline_temp_test.go`（一次性，已删除），内存 SQLite、本地 httptest RSS 与频道 link（不出网）；feed 开关强制 `max_articles=0 / tagging_enabled=false / firecrawl_enabled=false`，AutoTranslate 关闭（每次新增仍触发一次翻译入队开关查询）。
- 改前查重 SQL 形态与字段：
  - `SELECT link FROM articles WHERE feed_id = ?`（全历史 Pluck，1 次/刷新）
  - `SELECT * FROM articles WHERE feed_id = ? AND link = ? ORDER BY id ASC LIMIT 1`（命中后逐篇 First 整行，命中数 N 次/刷新）
- 改前样本（`dedupe_select` = 上述两类；`source_metadata` = feeds SELECT/UPDATE；`queue` = 翻译入队开关 SELECT；归档清理仅 `max_articles` 生效时出现）：

| 样本 | 改前查重 SELECT | 改前查重返回行 | 其他 SQL 分类（改前） |
| --- | ---: | ---: | --- |
| 100 历史 + 101 链接（80 命中，未设上限） | 81 | 180 | 源元数据 SELECT 1 + UPDATE 1；插入 21；队列翻译入队 21；总 SQL 125 |
| 10000 历史 + 101 链接（80 命中，未设上限） | 81 | 10080 | 同源元数据 1+1；插入 21；队列 21；总 SQL 125 |
| 空输入（0 链接） | 1 | 0 | 源元数据 1+1；总 SQL 3 |
| 1 新链接 | 1 | 0 | 源元数据 1+1；插入 1；队列 1；总 SQL 5 |
| 49 新链接 | 1 | 0 | 源元数据 1+1；插入 49；队列 49；总 SQL 101 |
| 50 新链接 | 1 | 0 | 源元数据 1+1；插入 50；队列 50；总 SQL 103 |
| 51 新链接 | 1 | 0 | 源元数据 1+1；插入 51；队列 51；总 SQL 105 |
| 60 链接全归档命中 | 61 | 120 | 源元数据 1+1；总 SQL 63 |
| 60 链接长正文（20KB/条，无变化） | 61 | 120 | 源元数据 1+1；总 SQL 63 |
| 80 链接全部修订 | 81 | 160 | 源元数据 1+1；更新 80；标签清理相关 240；队列翻译入队 80；总 SQL 483 |

- 改前 101 组冷暖耗时与峰值 RSS（同一夹具，独立进程）：hist100 冷 27ms / 暖 26ms / VmHWM 36192 kB；hist10000 冷 45ms / 暖 46ms / VmHWM 68080 kB（peak 含夹具构造）。状态摘要：hist100 `count=121 digest=79b66fa1d4d75d5b`，hist10000 `count=10021 digest=060b0df8ccfa1ce0`。

### 已有覆盖与缺口（对照主规范 + 7 个场景）

| 场景 | 已有覆盖 | 缺口 |
| --- | --- | --- |
| 历史增长不放大查重结果 | 无 | 查询次数/返回行数/字段投影/跨源不命中 |
| 空输入与归档命中 | `TestRefreshExistingArticleFreezesArchivedRow`、`TestRefreshFeedFreezesArchivedRowButUpdatesFeedMetadata`（冻结语义） | 空输入零查询、归档批次只返回识别信息不取正文 |
| 跨批重复与新增限额 | `TestRefreshFeedDedupesRepeatedLinkWithinDocument`（选变体）、`TestCleanupOldArticlesUnlimited`（限额边界） | 晚于首批边界的新日期变体、MaxArticles 达上限即停止后续批次读取 |
| 旧摘要与超出摘要范围的修订 | `TestRefreshExistingArticleSkipsUnchangedHTMLDescription`、`TestRefreshExistingArticleNormalizesStoredHTMLDescription` | 正文第 300 字之后变化显式用例（现有改动段落较短） |
| 处理链不因投影改变 | `TestRefreshFeedEnqueuesTagJobWhenCompletionDisabled`、`TestRefreshFeedEnqueuesFirecrawlJobWhenEnabled`、`TestEnqueueArticleProcessingTaggingMatrix`、`TestRefreshFeedEnqueuesAIDetectionJob`、`TestRefreshExistingArticleStatusMatrix`、`TestRefreshFeedUpdatesChangedEntryAndClearsDerivedState` | 修订路径队列消息字段/原因（URLSnapshot、reason、翻译 reason）、同链接跨源、日期缺失/相等 |
| 预读后发生竞争 | 无 | 归档/删除/并发修订/唯一键冲突下过期快照不覆盖、不计新增 |
| 整批查询失败 | 无 | 部分结果后报错丢弃整批、刷新失败上报、不误插入、重试幂等、不回退逐篇读取 |

- 原有顺序行为：`newestEntryByLink` 选变体，随后按 RSS 文档顺序遍历、每个非空 link 仅在首现位置处理一次；新增成功才累加 `articlesAdded`，达到 `MaxArticles` 立即退出整个处理循环，仍做 `CleanupOldArticles` 与 feed 成功状态写回。命中走 `refreshExistingArticle`，其错误只记日志不中断刷新。
- 原有入队字段：新增/修订共用 `enqueueArticleProcessing(feed, article, reason)`。Firecrawl 开启：`FirecrawlJobQueue.Enqueue(article)` 使用 `article.ID` 与 `article.Link`（写入 `URLSnapshot`）；关闭时：AI 判定用 `article.ID`（reason `article_ingested`），打标用 `article.ID`（reason `article_created`、FeedName=feed.Title、CategoryName=FeedCategoryName(feed)），翻译用 `article.ID`（依事务重读 feed/文章）且新增 reason `article_created`、修订 reason `content_changed`。归档行在 `refreshExistingArticle` 早返，不写、不清标签、不入队。

## 2. 实现与测试（task 2 / 3）

### 改动文件与关键函数

- `backend-go/internal/reader/repository/feed_article_lookup.go`（新增）
  - `FeedArticleProjection`：只读投影 `id, feed_id, link, archived, title, description, content`。
  - `LookupFeedArticlesByLinks(feedID, links)`：空切片直接返回 `(nil, nil)` 零查询；否则单条 `SELECT`（`feed_id = ? AND link IN ?`，`Order("id ASC")`），显式列投影，`COALESCE(archived, false)` 与旧口径一致，归档行在 SQL 中用 `CASE WHEN ... THEN ''` 清空 title/description/content；查询错误返回 `(nil, err)`，丢弃可能的部分结果；无 `SELECT *`、不取抓取正文/译文/AI 摘要等增强列。
- `backend-go/internal/reader/service/feed_service.go`（修改）
  - `feedLookupBatchSize = 50`。
  - `RefreshFeed`：移除全历史 `Pluck("link")` 与逐篇 `First`；先 `newestEntryByLink` 选变体，再按文档首现顺序收集非空唯一 link，每 50 个一批调用一次批量投影查询；空文档/空 link 零查询；批查询出错时丢弃整批、`updateFeedError` 标为失败并返回错误（不写成功状态、不跑清理、保留此前已提交批次、不回退逐篇读取）；新增成功才计数，达 `MaxArticles` 立即停止后续批次读取，成功收尾（`CleanupOldArticles` + 元数据写回）保持不变。
  - `refreshExistingArticle(feed, entry, existing repository.FeedArticleProjection)`：接受投影；归档早返；比较仍用库存摘要经 `PlainSummary` 归一后的值 + 完整 RSS 正文；UPDATE 以 `id + feed_id + link + COALESCE(archived,false)=false + COALESCE(title/description/content,'')` 原始投影值匹配（NULL 安全，守卫用原值、写入清洗后的摘要），`RowsAffected=0` 返回 nil 无动作；只有写入成功才清旧标签、校准 `tag_count`、失效翻译并调用 `enqueueArticleProcessing`，修订只传身份字段 `models.Article{ID, FeedID, Link}`，不把未投影字段的零值传给队列。
- `backend-go/internal/reader/service/feed_service_test.go`（修改）
  - 保留全部既有 `TestRefreshFeed*` / `TestRefreshExistingArticle*` 用例，仅把直接调用 `refreshExistingArticle` 的 6 处改为先经 `lookupExistingForTest` 取投影再传入（新增测试辅助函数）。
- `backend-go/internal/reader/service/feed_service_batch_refresh_test.go`（新增）
  - 带 SQL 捕获 logger 的内存 SQLite 夹具（feed 开关精确落库，唯一索引 `uq_articles_feed_link` 与翻译活动作业部分唯一索引，本地 httptest RSS，不出网）；7 场景回归测试与仓库错误路径测试。
- `backend-go/internal/reader/repository/feed_article_lookup_test.go`（新增）
  - `testutil.SetupTestDB` testcontainer PG 用例：投影正确性（跨源排除、归档空白、NULL archived 视为未归档）、空批零查询。

### 7 个场景对应测试

| spec 场景 | 回归测试（`backend-go/internal/reader/service/feed_service_batch_refresh_test.go` 等） |
| --- | --- |
| 历史增长不放大查重结果 | `TestRefreshFeedDedupeQueryBudgetDoesNotGrowWithHistory`（`100 history` / `10000 history` 子用例：均 3 次查重、80 行、SQL 无 `SELECT *`/增强字段、文章 SELECT 只有批查询、跨源同 link 不算命中、未变命中增强字段不漂移） |
| 空输入与归档命中 | `TestRefreshFeedEmptyInputAndArchivedHits`（`empty document` 零查询、`empty link skipped`、`archived hits` 2 次查询/60 行、冻结不改写不清标签不入队、投影文本列空白） |
| 跨批重复与新增限额 | `TestRefreshFeedCrossBatchVariantSelection`（6 个日期/首现变体子用例，重复副本在第 51 条之后，51 唯一 link 恰 2 次查重，仅 1 次内容更新）；`TestRefreshFeedMaxArticlesLimitAndQueryStop`（命中/归档不占限额、2 个新增后立即停止且只查 1 批、成功收尾） |
| 旧摘要与超出摘要范围的修订 | `TestRefreshFeedRevisionBeyondSummaryCapAndLegacySummary`（旧口径 HTML 摘要零写零入队不清标签；正文第 300 字后变化触发更新，保留 ID/收藏/已读，按规则更新发布日期，清标签/校准计数/入队，URLSnapshot 正确） |
| 处理链不因投影改变 | `TestRefreshFeedDispatchMatchesLegacyQueueContract`（create/revise × 5 组 Firecrawl/打标/判定/自动翻译开关：精确 job 数、Firecrawl `URLSnapshot`、Detection `article_ingested`、Tag reason/FeedNameSnapshot/CategoryNameSnapshot、Translation reason `article_created`/`content_changed`、标签清理与计数校准、翻译失效；既有 `TestEnqueueArticleProcessingTaggingMatrix`、`TestRefreshFeedEnqueuesAIDetectionJob`、`TestRefreshFeedEnqueuesFirecrawlJobWhenEnabled`、`TestRefreshFeedEnqueuesTagJobWhenCompletionDisabled` 继续绿） |
| 预读后发生竞争 | `TestRefreshFeedCompetitionAfterPreRead`（`archived after pre-read`、`deleted after pre-read`、`concurrently revised after pre-read`、`insert conflict does not count as added`：过期快照不覆盖不复活不清标签不入队；唯一键冲突不占 MaxArticles，后续条目继续，重试无重复） |
| 整批查询失败 | `TestRefreshFeedBatchLookupFailure`（`first batch failure inserts nothing`、`second batch failure keeps earlier committed batch`：丢弃整批/部分结果、标 error、不清理、不回退逐篇、首批已提交保留、重试幂等）；`TestLookupFeedArticlesByLinksDiscardsPartialRowsOnError`（部分行后报错返回 nil 行） |

### 命令与输出摘要

- `gofmt -l <改动的 5 个 Go 文件>` → 无输出（干净）
- `cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/service ./internal/reader/repository`
  → `ok syntopica-backend/internal/reader/service 3.742s`、`ok syntopica-backend/internal/reader/repository 0.139s`
- `cd backend-go && GOMAXPROCS=2 golangci-lint run ./internal/reader/...` → `0 issues.`
- `cd backend-go && GOMAXPROCS=2 go vet ./internal/reader/service ./internal/reader/repository ./internal/reader/handler ./internal/reader` → `VET_OK`
- `cd backend-go && GOMAXPROCS=2 go build ./internal/reader/...` → `BUILD_OK`
- 范围判定：`bash scripts/harness/change-scope.sh` 受其他会话 98 个脏文件干扰，仅采用其中 reader 域建议并按本任务红线只跑受影响包（未跑全量、未碰 5432 日常库）。
- 隔离 PG 验证（非 -short，仅新 repository 测试）：
  `cd backend-go && GOMAXPROCS=2 go test -count=1 -run 'TestLookupFeedArticlesByLinks' ./internal/reader/repository -v`
  → 3 个用例全部 PASS（`ProjectsFeedScopedRows` 18.87s 含一次性黄金 schema，`EmptyBatchSkipsQuery` 0.13s，`NullArchivedAsActive` 0.12s），`ok ... 19.142s`。
  - 容器对账：运行前 `docker ps -aq` 仅 `52be468d6d8a syntopica-postgres`；测试过程启动 `2ecc9aed0555`（pgvector）与 `793c06b54df2`（ryuk，日志显示 Reaper handshake failed）；进程结束后两者未自动回收，已立即 `docker rm -f 793c06b54df2 2ecc9aed0555` 并复核 `docker ps -aq` 前后集合一致（CONTAINERS_UNCHANGED）。

### 改后复核样本与前后对照

改后同夹具（临时计数器同一实现，改后采集后已删除）：

| 样本 | 改前查重 SELECT / 行 | 改后查重 SELECT / 行 | 改前总 SQL | 改后总 SQL |
| --- | ---: | ---: | ---: | ---: |
| 100 历史 + 101 链接（80 命中） | 81 / 180 | 3 / 80 | 125 | 47 |
| 10000 历史 + 101 链接（80 命中） | 81 / 10080 | 3 / 80 | 125 | 47 |
| 空输入 | 1 / 0 | 0 / 0 | 3 | 2 |
| 1 新链接 | 1 / 0 | 1 / 0 | 5 | 5 |
| 49 新链接 | 1 / 0 | 1 / 0 | 101 | 101 |
| 50 新链接 | 1 / 0 | 1 / 0 | 103 | 103 |
| 51 新链接 | 1 / 0 | 2 / 0 | 105 | 106 |
| 60 链接全归档 | 61 / 120 | 2 / 60 | 63 | 4 |
| 60 链接长正文（20KB/条） | 61 / 120 | 2 / 60 | 63 | 4 |
| 80 链接全部修订 | 81 / 160 | 2 / 80 | 483 | 404 |

101 组性能与资源对照（同一隔离内存 SQLite 夹具；每格样本数 1；冷=新进程内首次刷新，暖=同进程删除本轮新增行后第二次刷新；峰值 RSS=进程 `/proc/self/status VmHWM`，含夹具构造，仅作对照不作内存收益结论）：

| 组 | 版本 | 查重 SELECT / 行 | 总耗时冷 / 暖 | 峰值 RSS | 结果摘要（count / digest） |
| --- | --- | ---: | ---: | ---: | --- |
| hist100 | 基准 | 81 / 180 | 27ms / 26ms | 36192 kB | 121 / `79b66fa1d4d75d5b` |
| hist100 | 改后 | 3 / 80 | 13ms / 13ms | 33760 kB | 121 / `79b66fa1d4d75d5b` |
| hist10000 | 基准 | 81 / 10080 | 45ms / 46ms | 68080 kB | 10021 / `060b0df8ccfa1ce0` |
| hist10000 | 改后 | 3 / 80 | 35ms / 35ms | 70928 kB | 10021 / `060b0df8ccfa1ce0` |

- 结果逐项一致：101 条组连续两次刷新后文章数、标题/摘要/正文/归档标记/链接的 SHA-256 摘要与基准完全相同（`79b66fa1d4d75d5b`、`060b0df8ccfa1ce0`），查重恰 3 次、80 行。
- 未测：并发阅读 P95（未搭应用侧/PG 并发阅读夹具，不编造）；生产 PG 查询计划与耗时未测；长正文峰值内存的 PG 侧表现未测。

## 3. 未验证项与回退

- 未验证项：
  - 并发阅读 P95、真实 PG 上的冷暖耗时/峰值内存与查询计划（当前仅隔离内存 SQLite 对照；PG 仅跑了投影 SQL 正确性测试）。
  - 生活数据/生产库未触碰、未压测；高修订率与长正文只记录隔离夹具的 SQL 计数与耗时，未用生产规模验证。
  - 前端、部署、队列内部 worker 行为未涉及（本轮范围外）。
- 回退办法：只涉及 Go reader 代码与测试，无 DDL、无迁移、无索引/队列内部改动、不改配置和前端。回退时还原 `backend-go/internal/reader/service/feed_service.go` 与两个测试文件、删除 `backend-go/internal/reader/repository/feed_article_lookup.go` 及对应测试并重新部署后端即可；不回滚任何用户数据，存量旧摘要与归档行保持原样。
- 部署后影响与需要的操作：(a) 刷新查重从「全历史链接 + 逐篇整行」改为每次最多 50 链接一条投影查询；新增/修订/归档冻结/收藏保护/处理链派发结果不变；唯一有意行为收紧是批查询失败时刷新直接标失败并停止后续批次（不再把读失败当未命中继续）。(b) 无需用户手动操作、无需重建数据或改配置。(c) 旧数据无降级：存量旧口径摘要继续按 `PlainSummary` 归一比较，归档快照继续冻结。后端部署需另行征得许可。

## 4. 审查整改（code-review R-1～R-4）

本轮只补测试判别力与验证记录，未改 `feed_service.go` / `feed_article_lookup.go` 业务逻辑，改动文件仅两个测试文件与 `verify.md`。

### R-1 逐列并发守卫与无关列对照

- 位置：`backend-go/internal/reader/service/feed_service_batch_refresh_test.go`
- 测试名：
  - `TestRefreshFeedCompetitionAfterPreRead/concurrently_revised_after_pre-read/content_only`
  - `.../description_only`
  - `.../title_only`
  - `TestRefreshFeedCompetitionAfterPreRead/unrelated_column_change_still_allows_refresh`（对照）
- 覆盖与断言：预读后分别只并发改写 `content` / `description` / `title`；每个子用例断言对方写入值保留、翻译字段与状态（`TranslatedTitle`/`TranslatedContent`/`TranslatedAt`/`TranslationStatus=complete`）不变、标签链接仍为 1、`tag_count` 仍为 1、四类队列任务均为 0（证明 RowsAffected=0 后不失效翻译、不清标签、不校准计数、不入队）。对照组只改 `favorite/read`：刷新仍成功写入新内容，`favorite/read` 保留，译文失效、旧标签与 `tag_count` 清零、Firecrawl 任务 1 条（防止守卫过宽）。
- 输出摘要：4 个子用例全部 PASS（`TestRefreshFeedCompetitionAfterPreRead` 0.11s）。
- 变异实证（`go test -overlay`，仓库不改）：去掉守卫 content 条件（M5a）→ `content_only` FAIL（`stale snapshot overwrote concurrent content revision ...`）；去掉 description 条件（M5b）→ `description_only` FAIL；旧存活变异已被杀灭。

### R-2 唯一键冲突不计新增（上限 2 + 三条 + 对照组）

- 位置：`backend-go/internal/reader/service/feed_service_batch_refresh_test.go`
- 测试名：
  - `TestRefreshFeedCompetitionAfterPreRead/insert_conflict_does_not_count_as_added/conflict_does_not_consume_limit`
  - `.../no-conflict_control`
- 覆盖与断言：`MaxArticles=2`、条目 `[A（查询回调注入竞争副本制造唯一键冲突）, B, C]`；冲突组断言最终 3 行（竞争副本 + B + C 均存在）、恰好 2 条入队 TagJob（B/C 成功新增）、重试后仍 3 行无重复；无冲突对照组 A/B 插入、C 被上限挡掉、2 条 TagJob。冲突者若被计入新增则 C 会被挡掉，构造可区分。
- 输出摘要：2 个子用例 PASS；变异 M10（`articlesAdded++` 前移到 Create 前）→ 冲突子用例 FAIL（`articles = 2, want 3 (raced copy + B + C; conflict must not consume MaxArticles)`）。

### R-3 空批零查询真正断言零条 SQL

- 位置：`backend-go/internal/reader/repository/feed_article_lookup_test.go`
- 测试名：`TestLookupFeedArticlesByLinksEmptyBatchSkipsQuery`
- 覆盖与断言：自建 `queryCountingLogger`（实现 GORM `logger.Interface` 并统计 `Trace` 次数）经 `db.Session(&gorm.Session{Logger: counter})` 注入；先用一条非空 link 查询做 logger 有效性探针（断言计数恰为 1）再 reset，随后 `nil` 与 `[]string{}` 两次空批调用断言计数为 0 且无 SQL 文本。
- 输出摘要：PG testcontainer 运行 `go test -count=1 -run 'TestLookupFeedArticlesByLinks' ./internal/reader/repository` 3 个用例 PASS（`ProjectsFeedScopedRows` 20.60s，`EmptyBatchSkipsQuery` 0.11s，`NullArchivedAsActive` 0.12s），`ok ... 20.865s`；变异 M15（删除空批短路）→ `EmptyBatchSkipsQuery` FAIL（`empty batch issued 2 SQL statement(s), want 0: SELECT id, feed_id, link, COALESCE(archived, false) AS archived, ...`，非 -short PG 实测 33.17s FAIL）。

### R-4 修订 UPDATE 守卫的隔离 PG 实证

- 审查阶段探针（review.md 记录，`go test -overlay` 注入、未入库）：`TestProbeReviewPGRevisionGuard` 在 testcontainer PG 黄金 schema 上 PASS（24.55s）：content-only 并发修订后保留对方值；`description/content` 为 NULL 的行投影为空串、守卫命中、UPDATE 写入新值成功。
- 守卫 SQL 形态（GORM 生成，Postgres 占位符为 `$n`）：
  `UPDATE "articles" SET ... WHERE id = $1 AND feed_id = $2 AND link = $3 AND COALESCE(archived, false) = false AND COALESCE(title, '') = $4 AND COALESCE(description, '') = $5 AND COALESCE(content, '') = $6`
- 已固化为回归用例（非 -short 自动 skip）：`backend-go/internal/reader/service/feed_service_batch_refresh_test.go` 的 `TestRefreshExistingArticleRevisionGuardOnPG`，覆盖 content-only 并发修订不被过期快照覆盖，以及 `description/content` 设为 NULL 后投影为空串、守卫命中并成功写入新值。
- 输出摘要：`GOMAXPROCS=2 go test -count=1 -run 'TestRefreshExistingArticleRevisionGuardOnPG' ./internal/reader/service -v` → `--- PASS: TestRefreshExistingArticleRevisionGuardOnPG (11.01s)`、`ok ... 11.046s`。

### 本轮复核命令与容器对账

- `gofmt -l` 两个测试文件 → 无输出。
- `GOMAXPROCS=2 golangci-lint run ./internal/reader/...` → `0 issues.`
- `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/service ./internal/reader/repository` → `ok service 3.862s`、`ok repository 0.139s`（全绿）。
- 容器对账：运行前 `docker ps -aq` 仅 `52be468d6d8a syntopica-postgres`；repository PG 运行新增 `41cb0aa081fb`、`e03537f14a3d`，service PG 运行新增 `0c670fa7d260`、`81f2f1bf3892`，M15 PG 变异运行新增 `a50452527ae3`、`d77a180cdde9`；每轮结束后均已 `docker rm -f`，最终 `docker ps -aq` 与运行前集合一致（`CONTAINERS_UNCHANGED`，仅日常库容器，未触碰）。
- 未改业务逻辑文件：`backend-go/internal/reader/service/feed_service.go`、`backend-go/internal/reader/repository/feed_article_lookup.go` 无新改动；未 commit。

## 主线程收尾（2026-12-15 22:25）

- 4.1：code-review 有条件通过（阻断 0 / 应修 4 / 建议 3），R-1～R-4 已由实现线程整改并追加于上节。
- 5.1：`docs/reference/flow/reading.md` 新增「刷新查重限于本批链接」链路节，红线新增第 16 条，后续条目顺延为 17～20。
- 6.1：场景对照、查询预算、审查整改均见本文件；**未测**并发阅读 P95、真实库性能、冷缓存总耗时。
- 部署影响：后端重启后刷源查重 SQL 从「全源历史 + 逐篇整行」变为「本批每 50 链接 1 次投影」；无迁移、无配置、无前端发布；回退 = 回滚 reader 两个文件并重启。**后端部署待用户许可**。

## 部署与自然周期验证（2026-12-15 22:25–22:39）

- 提交 `c072a26c`；22:25 `start-dev.sh back --restart` 后 `/health`、页面、`/api/feeds` 均 200，默认并发（未带 GOMAXPROCS）。
- 22:38:24 auto_refresh 到期触发 15 个源。pg_stat_statements 前后差分（同窗、无重置）：
  - 旧全源 link 查询 `-1064298613555765276`：149 → 149 次（+0）
  - 旧逐篇整行查询 `6884710846381888318`：11407 → 11407 次（+0）
  - 新批量投影查询：48 次，返回 2029 行，累计 181.5 ms，均值 3.7～7.1 ms
- 两条旧 SQL 在新版本下零调用，证明全历史 Pluck 与逐篇 First 已不再执行；读取量由本次 RSS 条目数决定。
- 刷新结果 27 success / 5 error；5 个 error 为上游 HTTP 503 与「Failed to detect feed type」，部署前同样存在，与本次改动无关。
- 未测：并发阅读 P95、冷缓存总耗时。下一轮 60 分钟后再次差分可复核稳定性。
