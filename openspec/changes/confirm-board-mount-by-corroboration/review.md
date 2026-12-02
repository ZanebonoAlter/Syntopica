# Review — confirm-board-mount-by-corroboration

> 审查范围：specs delta（tag-matching / board-api / daily-report-system）+ design D1–D6 + ui-design + 本 change 的后端/前端 diff。实测：`go test` 四包（board / repository / handler / topicgraph service）目标用例全绿；`pnpm test:unit useBoardArchive` 18 PASS；真库只读 `psql` 核对口径分布（本机库尚未跑迁移，`aux_hits` 列不存在，分布按 `match_reason` 推算）。

### R-1 2026-12-01【High】弱证据口径从「无强匹配」漂移为「任一 max_sim」，1140 对多标签 confirmed 文章被误标弱证据
- **状态**：已修复（按 review 建议与 design D6 本意：弱 = 无强匹配（任一可见对非 max_sim）∪ 文章级 tentative；SQL 第一子句恢复 `NOT EXISTS strong`，handler `weak_evidence = !hasStrong || tentative`；`IsWeakEvidence` 已移除（生产唯一调用点传 false，不再编码完整定义）。回归用例四篇：三 max_sim confirmed→弱（D6 两者并存）、单 keyword tentative→弱、单 weighted tentative→弱、direct_hit+max_sim 混合→不弱。子线程首版修成 `!confirmed` 偏离 spec，主线程改回）
- **位置**：`backend-go/internal/tagmanagement/service/board/archive.go:203-221`（`ApplyWeakEvidenceFilter`）；`backend-go/internal/tagmanagement/handler/board_match_handler.go:313-317, 350`（`weak_evidence` 字段）
- **问题**：改动前 weak = 「该文章在本版块没有任何强匹配（强 = 非 max_sim 可见对）」，即**最优证据**决定；改动后变成 `NOT EXISTS(任何可见对) OR EXISTS(任一 max_sim 对) OR tentative`，即**任一** max_sim 标签就把文章判弱。两者对「同时有 max_sim 与非 max_sim 标签」的文章不等价：这类文章原先是「有强匹配 → 不弱」，现在是「有 max_sim → 弱」。这与 quality 序 / 行内「最强匹配」展示（按最优 tier）自相矛盾：文章会显示「最强匹配 direct_hit 0.7」同时挂「弱证据」。spec 写的是「**扩展**为无匹配标签 ∪ max_sim ∪ tentative」（board-api / tag-matching delta），design D6 写「把 weak 定义为并集，复用全部既有 UI 位」，tasks 3.2 明确 `weak = NOT EXISTS strong ∨ article IN tentative`——三处都要求保留原 `NOT EXISTS strong` 子句，实现把它拆成了两个不等价的新子句。handler 侧 `weakEvidence[a.ID]`（任一 max_sim）与 SQL 侧同步漂移，所以字段与过滤彼此一致但都偏离契约；前端 `useBoardArchive.ts:109-110` 的回退注释「任一强即不弱」仍是旧口径，佐证漂移非有意。`TestBoardArticles_WeakFilter` 夹具每篇文章只有一个标签，无法暴露此差异。
- **证据**：真库只读查询（4868 个可见对）：`has_maxsim AND has_nonmax` = **1140** 对（全部 n≥2 即按标签数已 confirmed），旧口径弱证据 1419 对 → 新口径 2559 对。实例：article 4249《AI 写代码越快，企业越需要自己的 Harness》在版块 1980 挂 `Harness:max_sim:1.0` + `LLM Wiki:max_sim:0.836` + `AI 工程实践演进:direct_hit:0.7`——三事件标签、max_sim 满分，新实现判「弱证据」。
- **建议**：`ApplyWeakEvidenceFilter` 第一子句恢复为 `NOT EXISTS (可见对 AND COALESCE(match_reason,'') <> 'max_sim')`，再 `OR articles.id IN (tentative)`；handler `weak_evidence = len(tags)==0 || !hasStrong || tentative`，其中 `hasStrong` = 任一可见标签 `match_reason <> 'max_sim'`。`IsWeakEvidence(reason, tentative)` 的 `tentative` 参数在生产唯一调用点恒为 `false`（tentative 在文章层 OR 进去），函数已不再编码完整 weak 定义——要么改成接收标签列表的 `hasStrongEvidence(tags)`，要么把文章层逻辑内联，避免下一个调用方误用。`TestBoardArticles_WeakFilter` 夹具补一篇 `{direct_hit, max_sim}` 文章并断言不弱；`useBoardArchive.ts` 回退分支注释同步。

### R-2 2026-12-01【High】回填端点每次最多 1000 行、无循环无游标，「跑一次」留下约 3/4 存量行 aux_hits=0，单标签行被误判 tentative
- **状态**：已修复（新增 aux_hits_backfilled 标记，返回 updated/remaining，handler 循环回填至 remaining=0，并覆盖多批与 true-0 幂等用例）
- **位置**：`backend-go/internal/tagmanagement/service/board/semantic_board_matching.go:852-859, 901`（`BackfillAuxHits`）；`backend-go/internal/tagmanagement/handler/board_crud_handler.go:855-856`（端点固定传 `0` → limit 1000）
- **问题**：spec「存量行 SHALL 由**一次性迁移**回填」；tasks 8.1 写「跑一次 `backfill-aux-hits`」。实现是同步端点、单次 `Limit(1000)`、`Order(topic_tag_id, semantic_board_id)`、无游标、无 `limit` 参数、响应只有 `{updated}`——进度完全靠「已更新行离开 `aux_hits=0` 筛选」推进。存量待回填行（max_sim/weighted/hit_rate）= 4321 > 1000，一次调用只处理前 1000 行。tasks 8.4「回填前所有行按 confirmed 处理，行为与改动前一致」**不成立**：`DeriveConfirmed([{event, AuxHits:0}])` → tentative，未回填的单 event 标签文章会被默认折叠且不进日报——与 change 的初衷相反。次级问题：幂等靠 `WHERE aux_hits=0` 筛选而非值相等，真实 hits=0 的行（本库只有 weighted 且 maxSim≥1.0 才可能）每轮都被重新选中重算；叠加固定排序 + limit，若此类行 ≥ limit 会永久占住窗口、饿死后面的行。`TestBackfillAuxHitsIdempotent` 夹具两行 hits 都是 1，没有覆盖 true-0 行与多批场景。
- **证据**：真库 `topic_tag_board_labels` 按 match_reason 分布：max_sim 1124 / weighted 2811 / hit_rate 386（合计 4321）；`grep -n "Limit(limit)" semantic_board_matching.go` → :859；`board_crud_handler.go:856` 传 `0`。
- **建议**：端点内循环「直到某批扫描行数为 0」（不是 updated=0），或接受 `limit` 参数并返回 `{updated, scanned, remaining}` 让操作者知道要调几次；更贴合 spec 的做法是把回填放进迁移 `Up`（纯读向量不调模型，符合「一次性迁移」）。同时修正 tasks 8.4 的「回填前按 confirmed 处理」表述——回填前单标签行是 tentative，不是 confirmed。补一条 true-0 行 + limit 小于总行数的单测，断言后续行最终被处理。

### R-3 2026-12-01【Medium】direct_hit 行的 aux_hits 三处口径不一致：spec=余弦 hits、live=overlap、回填=跳过恒 0
- **状态**：已修复（direct_hit live 与回填均复用 scoreSemanticBoardSimilarity 的余弦 hits，回填覆盖全部未标记行且 composite_hit 保持 0）
- **位置**：`backend-go/internal/tagmanagement/service/board/semantic_board_matching.go:449`（live 写 `AuxHits: overlap`）、`:858`（回填 `match_reason IN ('max_sim','weighted','hit_rate')` 跳过 direct_hit）；spec `tag-matching`「aux_hits 持久化」
- **问题**：spec 定义 `aux_hits` 为「辅助词余弦 ≥ sim_threshold 的个数（与 `scoreSemanticBoardSimilarity` 的 hits 同源）」，并要求「**每行** aux_hits SHALL 等于按当前向量重算的 hits」。实现：(a) live 路径 direct_hit 分支不跑余弦，写 `overlap`（精确 aux ID 交集数 ≤ 余弦 hits）；(b) 回填直接跳过 direct_hit 行，存量 104 行恒 0。于是同一 event 标签：存量 direct_hit 行永远不满足条件 2，新写入的 direct_hit 行 overlap≥2 即满足。design D3 明确 direct_hit 不豁免、要和其它规则走同一套三条件，前提是条件 2 在 direct_hit 行上算的是同一个量。tasks 2.1 写「direct_hit / composite_hit 路径 AuxHits = overlap 数 / 0」说明是有意为之，但 spec 没同步，且 live 与回填两边也没对齐。影响面小（direct_hit 104 行）。
- **证据**：真库 direct_hit 行 104（其中 direction_mismatch=true 2）；`semantic_board_matching.go:449` vs `:858`。
- **建议**：二选一并同步 spec/tasks：(1) live 对 direct_hit 也调 `scoreSemanticBoardSimilarity` 取 hits（与 spec 定义一致，回填同时覆盖 direct_hit）；(2) 维持 overlap 语义，spec 改写为「direct_hit 行记 overlap 数」，回填对 direct_hit 行按 `countDirectSemanticBoardHits` 补齐。

### R-4 2026-12-01【Medium】`tentative_count`「随其他过滤」用例未真正过滤任何文章，实现正确但未被测试证明
- **状态**：已修复（夹具拆到 feed 1/2，断言 feed 2 折叠数为 1、feed 1 为 0，并修正计数查询的 GORM 语句隔离）
- **位置**：`backend-go/internal/tagmanagement/handler/board_match_handler_test.go:45`（`{"count follows other filters", "?feed_id=1", []int{2}, 1}`）
- **问题**：夹具两篇文章 `feed_id` 都是 1，`?feed_id=1` 不剔除任何行，`tentative_count=1` 就是全版块折叠总数——用例名声称的「count follows other filters」没被证明。实现本身正确：`board_match_handler.go:198-209` 的 `tentativeQuery` 从带全部过滤条件的 `countQuery` 派生（`Session(&gorm.Session{})` clone=2 复制语句，已核 gorm v1.25.12 源码），所以 `tentative_count` = 其他过滤条件下的折叠条数，与 spec「被折叠的条数」一致。缺口在测试。
- **证据**：夹具 DDL `INSERT INTO articles VALUES (1,1,...),(2,1,...)` 与 `INSERT INTO feeds VALUES (1,'feed')`。
- **建议**：加第二个 feed，把 tentative 文章放到 feed 2；用例改为 `?feed_id=2` → ids `[]`、count 1；`?feed_id=1` → ids `[2]`、count 0。这样才把「随其他过滤」锁住。

### 审毕无发现
- 审毕无发现（审查范围：`DeriveConfirmed` Go 与 `confirmedPairsSubquery` SQL 逐条件等价——运算符优先级 `A OR B AND C OR D` ≡ Go `len>=2 || (hasEvent&&hasKeyword) || (event&&aux>=2)`；person 类标签两边都只计入条件 3、不参与条件 1/2，口径一致（spec 未提，建议文档补一句）；`len(links)` 与 `COUNT(DISTINCT topic_tag_id)` 等价，依据 `article_topic_tags` 唯一索引 `idx_article_topic_tags_link(article_id, topic_tag_id)` + `topic_tag_board_labels` 复合主键；`tt.status='active'` 与方向不匹配过滤在子查询 / handler tagQuery / 日报主查询三处一致；boardID 经 `strconv.FormatUint` 拼接无注入面）。
- 审毕无发现（审查范围：日报 board 通道三条路径——主查询 `article_count`、`buildArticleContextForTag` LLM 上下文、`tagArticleMap` 的 artIDs——均已 JOIN confirmed 子查询；fallback 路径同样 JOIN；`collectBoardTags` 函数体内 `article_topic_tags` 的 8 处引用逐一核对，lane 通道（:875-878, :895）按 D4 未动且不读 confirmed；`collectLaneRecalledTags` 只读 `topic_tag_board_labels` 做排他分差，不受影响）。
- 审毕无发现（审查范围：缺口判定 `candidateBoardIDsForDate` 的 EXISTS 同时关联 `confirmed.semantic_board_id = topic_tag_board_labels.semantic_board_id` 与 `confirmed.article_id = articles.id`，跨版块形态未把 boardID 烧进 WHERE 而是正确相关；`confirmedArgs` 为空不污染参数序；真库 EXPLAIN 单日 48ms，子查询未按日期裁剪但可接受）。
- 审毕无发现（审查范围：`tentative_count` 实现——`include` 时恒 0、缺省时等于其他过滤条件下的折叠条数、`boardTagIDs` 为空早返回 0；GORM 对含 ` AND `/` OR ` 的原始条件在多表达式时自动加括号（`clause/where.go buildExprs` wrapInParentheses），顶层 OR 不会泄漏到外层 WHERE）。
- 审毕无发现（审查范围：`IsWeakEvidence` 唯一生产调用点 `board_match_handler.go:314` 传 `false`——正确，tentative 是文章级状态，在同函数 :350 以 `|| tentativeByArticle[a.ID]` 并入；参数本身在生产已死，处置见 R-1 建议）。
- 审毕无发现（审查范围：前端 `splitTentativeRows` 无 tentative 行时只返回 `{ rows }`，不追加 `tentativeRows`/`tentativeCount` 键（`Object.keys === ['rows']` 单测已锁）；`tentative === true` 严格判断，`undefined`/`'true'`/`1` 均按普通行；`load()` 固定 `tentative: 'include'`；`normalizeBoardArticle` 透传 `tentative` / `filtered_tags` / 顶层 `tentative_count`；`groupViews` 的 `count`/`weakCount` 仍是全量口径，唯一消费方是模板）。
- 审毕无发现（审查范围：`<details :data-testid="\`archive-tentative-${group.date}\`">`、`summary` 文案 `待确认 N 篇`、分组头 `archive-day-tentative` 文案 `待确认 K`（K=0 不渲染）、行内 `archive-tentative-flag` 文案 `待确认`，与 ui-design 验收映射逐字一致；tentative 行同时显示「弱证据」是 D6 明示的并存不互斥）。

### 观察（不计入发现，供主线程判断）
- `report_status=weak` 不带 `tentative=include` 时，tentative 行会被缺省过滤剔除——spec「weak SHALL 包含 tentative 对」与「缺省 SHALL 只返回非 tentative」在该组合下互斥；唯一消费方归档视图固定传 include，当前无影响。
- `BoardArchiveView.vue` 在 `<details>` 内复制了约 95 行 `ar-row` 模板而非抽共用片段；「零新组件」约束下可接受，但今后行内任何改动需同步两处，现有单测只覆盖 details 内的 `archive-status` 与 `archive-tentative-flag`。
- 迁移 `20261201_0001` 版本号排序在全部既有迁移之后（`migrator.go:209` 按 Version 排序），`ADD COLUMN IF NOT EXISTS` 与模型 `not null;default:0` 一致。

### R-5 2026-12-01【High】条件 2 初版「event 标签 aux_hits≥2」口径两次失准：放走目标案例 / 误收 hit_rate keyword
- **状态**：已修复（条件 2 改为「任一标签以多锚点规则 composite_hit / direct_hit / hit_rate 挂载」，不以类别限定、不以 aux_hits 数值判定；Go / SQL / 单测 / spec / proposal / design D3 / flow / api 文档七处同步）
- **位置**：`archive.go:DeriveConfirmed` / `confirmedPairsSubquery`；`specs/tag-matching/spec.md` 条件 2；`design.md` D3；`docs/reference/flow/semantic-board.md` 条件表与红线 40；`docs/reference/api/semantic-boards.md:1026`
- **问题**：页面核对发现「入人工智能 0.90 · 命中率 0.90」的 confirmed 行进了待确认——keyword 标签经 L1/L2 去重累积多个辅助词后走 hit_rate，`aux_hits=2` 但条件 2 只认 event。中间态改成「不限类别 aux_hits≥2」后目标案例 189386 反而 confirmed（「AI 生成」2 个辅助词全中，本质同一个词）。根因是分界线选错了量：event/keyword 类别和 aux_hits 数值都不是「多锚点」的代理，`match_reason` 才是——三个多锚点规则的触发条件本身就要求 ≥2 个辅助词在版块内。实测单标签对：多锚点规则 445 对 vs max_sim / weighted 2852 对。
- **处置**：初版 D3「direct_hit 不豁免」收回——其本意是防单 keyword 直接撞，但 direct_hit 要求 ≥2 辅助词与 composition 精确同记录且占比 ≥0.5，比 hit_rate 还强。review 子线程 R-1 时未发现（它审的是口径实现一致性，不是口径本身），页面核对抓到。
