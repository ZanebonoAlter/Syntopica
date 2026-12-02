## 1. 确认口径与 SQL 派生 → G1

- [x] 1.1 `backend-go/internal/tagmanagement/service/board/archive.go` 的 `DeriveConfirmed`：在现有「多锚点规则」判断之后补一条——`link.Category == "event" && (link.MatchReason == "max_sim" || link.MatchReason == "weighted") && link.AuxHits >= 2` 直接 `return true`；注释写清「仅 event，keyword 的 aux_hits 不算互证；aux_hits=1 仍是单点巧合」。 —— 验证：`cd backend-go && go test ./internal/tagmanagement/service/board -run TestDeriveConfirmed -v` 通过
- [x] 1.2 同文件 `confirmedPairsSubquery`：在 confirmed 表达式里补第四个 OR 分支 `COUNT(DISTINCT CASE WHEN tt.category = 'event' AND tbl.match_reason IN ('max_sim','weighted') AND tbl.aux_hits >= 2 THEN tbl.topic_tag_id END) > 0`；保持 `direction_mismatch` 与 `tt.status='active'` 过滤原样，不改任何挂载打分/阈值。 —— 验证：`grep -nE "AuxHits >= 2|aux_hits >= 2" backend-go/internal/tagmanagement/service/board/archive.go` 命中 Go 与 SQL 两行
- [x] 1.3 检查全仓无第二份确认派生：`grep -rniE "count\(distinct case when tt\.category" backend-go/internal --include=*.go | grep -v _test` 只应命中 `archive.go` 一个文件（3 行，均在 `confirmedPairsSubquery` 内）。 —— 验证：命令输出全部行都属于 `backend-go/internal/tagmanagement/service/board/archive.go`

## 2. Review → G1

- [x] 2.1 派 `change-review` 子线程审「制品 + diff」：重点核对 Go/SQL 两份派生是否逐条件等价（event 限定、`max_sim`/`weighted` 限定、`aux_hits>=2`、`direction_mismatch` 排除、person 不计）、spec 场景与代码是否一致、文档是否还留着旧口径。意见按 High/Medium/Low 处置后写入本 change 的 `review.md`。 —— 验证：`review.md` 存在且每条意见有「已修复 / 不修（理由）」状态

## 3. 测试 → G1

- [x] 3.1 扩展 `backend-go/internal/tagmanagement/service/board/archive_test.go` 的 `TestDeriveConfirmed`：新增 `event + max_sim + aux_hits=2 → true`、`event + weighted + aux_hits=2 → true`、`event + max_sim + aux_hits=1 → false`、`event + weighted + aux_hits=1 → false`、`keyword + max_sim + aux_hits=2 → false`（已有则保留）、`keyword + hit_rate → true`（已有则保留）六类断言。 —— 验证：`cd backend-go && go test ./internal/tagmanagement/service/board -run TestDeriveConfirmed -v` 全部通过
- [x] 3.2 在 `backend-go/internal/topicgraph/service/collect_board_tags_test.go`（testcontainer 夹具）补一条：同一天同一版块 seed 两个 event 标签——A 的 `aux_hits=2`、B 的 `aux_hits=1`——断言 `collectBoardTags` 返回 A 的文章、不返回 B 的文章；再 seed 一个 keyword `max_sim/aux_hits=2` 的单挂载文章，断言仍被排除。 —— 验证：`cd backend-go && go test ./internal/topicgraph/service -run TestCollectBoardTags -v` 通过
- [x] 3.3 核对 SQL 与 Go 等价：用 3.2 的夹具对同一组挂载分别调 `DeriveConfirmed` 与 `ConfirmedPairsSubquery`，断言 confirmed 集合一致。 —— 验证：同一测试文件内新增的等价性断言通过

## 4. 文档 → G1

<!-- doc-impact: flow, api, database -->

- [x] 4.1 `docs/reference/flow/semantic-board.md`：条件表补第 ④ 行「event 标签以 `max_sim`/`weighted` 挂载且 `aux_hits ≥ 2` → confirmed」；「条件 ② 以 `match_reason` 为准」段补一句说明条件 ④ 的 event-only 边界；红线 40 同步；更新 `aux_hits` 段落「不单独作确认依据」的措辞（改为「keyword 不单独；event 命中 ≥2 计入条件 ④」）。 —— 验证：`grep -n "aux_hits ≥ 2\|aux_hits>=2" docs/reference/flow/semantic-board.md` 命中条件表与红线
- [x] 4.2 `docs/reference/flow/daily-report.md` 约束 73 的「confirmed 对」引用补一句「confirmed 含 event 辅助词命中 ≥2 的第 ④ 条件」；不重复展开派生细节。 —— 验证：`grep -n "辅助词命中" docs/reference/flow/daily-report.md` 命中
- [x] 4.3 `docs/reference/api/semantic-boards.md`：`filtered_tags[].aux_hits` 说明从「不单独作确认依据」改为「keyword 不单独；event 的 `aux_hits ≥ 2` 参与文章级确认（条件 ④）」。 —— 验证：`grep -n "条件 ④\|条件④" docs/reference/api/semantic-boards.md` 命中
- [x] 4.4 `docs/reference/database/tables/semantic-labels.md`：`topic_tag_board_labels` 字段表补 `aux_hits`（迁移 `20261201_0001`，含义 + 条件 ④ 的读取方式）。 —— 验证：`grep -n "aux_hits" docs/reference/database/tables/semantic-labels.md` 命中字段行
- [x] 4.5 归档时在 `docs/reference/flow/semantic-board.md` 的「变更溯源」表补一行指向本 change 归档目录。 —— 验证：`grep -n "confirm-single-event-by-aux-hits" docs/reference/flow/semantic-board.md` 命中一行

## 5. 验证 → G1

- [x] 5.1 `cd backend-go && go test ./internal/tagmanagement/service/board ./internal/topicgraph/service ./internal/tagmanagement/handler ./internal/topicgraph/repository` —— 期望：全部通过
- [x] 5.2 `cd backend-go && golangci-lint run ./... && go vet ./...` —— 期望：0 error
- [x] 5.3 `cd backend-go && go build ./...` —— 期望：构建成功
- [x] 5.4 只读数据核对（`SELECT`，不改数据）：12-01 中东版块 tentative 由 11 降到 8、美国新闻由 27 降到 23；「是不是登录了反重力，就可以安全官方订阅？」仍为 tentative。 —— 期望：查询结果与数字一致（SQL 走 `docker exec syntopica-postgres psql`，只 SELECT）
- [x] 5.5 `bash scripts/harness/check-tasks-tail.sh openspec/changes/confirm-single-event-by-aux-hits` —— 期望：✓ 通过
- [x] 5.6 `bash scripts/harness/doc-impact.sh verify openspec/changes/confirm-single-event-by-aux-hits` —— 期望：无缺失域
- [x] 5.7 `bash scripts/harness/check-standards.sh --change confirm-single-event-by-aux-hits` —— 期望：无新增失败段
