
## 12-01 泳道 0 根因：质心待重算 + L1 直挂，重生成不生效

## 12-01「LLM 生态泳道 = 0」只读诊断结论（2026-12-02）

日期是 **2026-12-01**（不是 2025）；板块表是 `semantic_labels`（label_type='board'），board id **1980**；报告 `board_daily_reports.id=1687`（status completed，14 聚类 + 1 watch section = 15 行）。

### 事实
- 相关两条 section：`9944`（14 tag，含 tag 309784「阶跃星辰推出旗舰大模型 Step 5」）→ `lane_tier=l1_direct`、`persistent_topic_id=971`（具身智能与世界模型）、距离 0.0772/`anchor_hit`；`9953`（tag 310600「阶跃星辰揭晓 HungerG 真身」）→ `l3_new`、新建 candidate topic `2846`（is_vacuum）。
- 「LLM 生态」= `board_persistent_topics.id=93`（label「LLM生态相关新闻」，active，hit_count=162，consecutive_hits=0，last_seen_date=2026-11-30，is_vacuum=f）。12-01 该 topic section 数 = 0，是当天唯一断档的 active 泳道。
- 当前锚点下 cosine：tag 309784 → 971 = **0.1084**（rank1）→ 93 = **0.1194**（rank2）。差 0.011 ⟹ 命中 L1 直挂分支（`<0.18` 且 971 active 非 vacuum），**根本不进 LLM**（`service/daily_report_lane.go:198-200`）。生产日志 `ai_call_logs.id=3092053`（decide_l2_tags）的 16 条 decisions 不含 309784，佐证当天也是 L1 直挂。
- tag 310600 → 2846 = 0.0626（rank1，candidate 被 L1 gate 降级进 L2）→ 93 = 0.2451（第 4 候选）；LLM 判 `new` 才开出 2846。
- 阈值实际值：l1=0.18 / l2=0.30 / l2_candidate_k=5（`ai_settings` 与代码默认一致）；`persistent_topic_candidate_l1_gate_enabled` 默认 true；`centroid_anchor_weight`=0.5。
- 辅助标签约束表 `board_persistent_topic_constraints`：board 1980 **0 行**，对 93/971 不生效。

### 核心结论：「改首义 + 重生成」当前不会生效
1. **首义修改从未落地**：`topic_93.centroid_pending_recompute = true`（updated_at 2026-12-02 09:43:37，operator=user 通过 `topic_anchor_overrides.id=6` 重设首义），但 `topicAnchorVec` 优先用 **centroid**（`daily_report_lane.go:116-124`），而质心只由 `RefreshBoardCentroids` 重算。
2. **重算时机晚于判定**：`SaveReport` 在事务提交**后**才 `RefreshBoardCentroids(board, touched ∪ pending)`（`repository/daily_report_repository.go:405-410`）。也就是说：重生成这一天的泳道判定仍然用**旧质心**，新质心只影响下一次。**改首义后重生成一次 ⇒ 泳道不变**（要第二次，或先手工触发重算）。
3. `POST /api/daily-reports/recompute-topic-centroids?board_id=<id>` 存在（`handler/daily_report_handler.go:122-124`、`:1528+`，异步、幂等），但**前端没有任何入口**。
4. 输入还在，不会被窗口拒绝：今天 2026-12-02，保留窗口 7 天，下界 11-25；12-01 的 `article_topic_tags` 无一条 `created_at < 11-25`；41 个 tag 100% 有 semantic embedding 与 article 边。**但 `topic_tag_board_labels` 只剩 36/41 挂 board 1980**（丢的 5 个：309554、309844、310514、311247、311259），`collectBoardTags` 从该表取，重跑池会从 41 → 36（309784 仍在）。
5. **重跑 ≠ 同样输入（自指污染）**：12-01 那次运行自己创建了 candidate 2842-2846（created_at=2026-12-01 21:01:31），现在它们抢走了原 41 tag 中 8 个的 argmin；重跑会把 8 个 tag 吸附到上次自造话题，section 数/标题/分档都会变。
6. 整报重建的副作用：`SaveReport` 全量替换 threads+sections；`section_assignment_overrides` append-only 不回放（人工修正全丢）；`planLifecycle` 会对命中话题 `hit_count+1`（反复重跑喂歪泳道热度）。

### 对实现的影响
- 只加「重生成入口」**修不好**这个案例：step5 主条目是确定性 L1 直挂 971，重跑一万次也不进 93。
- 要让「改首义 → 重生成」生效，必须保证 **lane 判定前质心已刷新**：要么前端先调 `recompute-topic-centroids?board_id=` 再 generate（异步竞态），要么后端在判定前刷新 pending 质心，要么保存首义时同步重算该 topic 质心。
- 真正低副作用的能力是「只重算泳道归属、不重写文案/批注」，但后端目前没有该路径（现有只有单 section 人工改判 `PATCH /sections/:id/assignment`、`POST /topics/:id/split`）。

**引用**：backend-go/internal/topicgraph/repository/daily_report_repository.go:SaveReport、backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:RefreshBoardCentroids、backend-go/internal/topicgraph/service/daily_report_lane.go:BucketTagsByCentroid、backend-go/internal/topicgraph/handler/daily_report_handler.go:triggerRecomputeTopicCentroids

<!-- pinned 2026-12-02T02:08:31Z -->
