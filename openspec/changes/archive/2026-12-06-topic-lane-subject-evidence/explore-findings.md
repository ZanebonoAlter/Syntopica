
## 实测证据：向量距离无法区分泳道应留/应甩，标签文字主体占比可以
<!-- goal: G1 -->

本机生产数据（2026-12-04）对泳道 #2888「DeepSeek及其harness生态新闻」逐段测量：
- 应留段（DeepSeek Harness 框架解析、DeepSeek 编码智能体+Harness）：最近标签距离 0.060/0.069，段到质心 0.032/0.054
- 应甩段（Qoder+Spring AI、Codex Remote/T3 Code、泛 AI 工具动态）：最近标签 0.099/0.136/0.108，段到质心 0.083/0.091/0.072
两者分离度仅 0.02–0.03，而 L1 入场阈值是 0.18 → 调阈值不可行。
换标签文字主体占比：应留 100%/100%/50%，应甩 25%/17%/0%。
另：泳道 #93 首义到质心 0.0061、#2888 0.0005，说明首义在当前 α=0.5 混合下已与质心同源，锚定功能失效（首义样本池只允许本话题现有成员 → 自举）。

**引用**：backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:ComputeTopicCentroid、backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:loadAnchorSectionVectors、openspec/changes/topic-lane-subject-evidence/design.md

<!-- pinned 2026-12-04T01:33:01Z -->

## 泳道归属链路的三个放行缺口与各自 file:symbol
<!-- goal: G2 -->

归属链路的三个放行缺口（实现期按此定位）：
1) 召回不设版块边界：recallLaneCandidates 明确「NOT limited to tags mounted on this board」，从当天全量 event tag 池召回；软排他 laneRecallExclusivityVerdict 只在「别版块明显更强(gap>=0.3)」时剔除，未挂载标签 own=other=0 → 必然放行（实测 #93 最近 30 段 62 个标签里有 54 个是多版块共享标签，跨版块现象主要来自标签复用而非泳道越界）。
2) 入场票在标签级买、段级整段使用：BucketTagsByCentroid 按单标签到质心距离分桶（L1<0.18 / L2 0.18-0.30），段落继承标签的 MatchedTopicID；planTopicAssignments 拿到 MatchedTopicID 就直接 anchor_hit，段落自身到质心的距离只写诊断不参与判断 → 24 标签的泛工具段靠 1 个 d=0.108 的标签整段进场。
3) 约束违例无落点：ApplyLaneConstraintGate 以整段标签集合判 AND 全腿覆盖，违例后 downgradeLaneGroupToNew 会先剔除 lane-recalled 标签，空组直接丢弃（现有红线 72）→ 用户侧看不到任何提示。

**引用**：backend-go/internal/topicgraph/service/daily_report_lane.go:applyLaneGroups、backend-go/internal/topicgraph/repository/daily_report_assignment.go:planTopicAssignments、backend-go/internal/topicgraph/repository/daily_report_lane_recall.go:recallLaneCandidates、backend-go/internal/topicgraph/service/daily_report_constraint.go:EvaluateLaneConstraintCoverage

<!-- pinned 2026-12-04T01:33:13Z -->

## 标签 id 悬空根因：EdgeGC 7 天回收 + 快照只存裸 id
<!-- goal: G1 -->

标签 id 悬空的根因是 EdgeGC 的 7 天边回收，不是写入遗漏、不是 id 重建、也不是读侧格式不匹配。

因果链（全部代码事实）：
1) 文章超 `feeds.max_articles`（本机 31 个 feed 全为 100）→ `CleanupOldArticles` 置 `archived=true`（reader/service/feed_service.go:324/:385）；当前 81540/83910 篇已归档（97.2%）。
2) 每小时 `tagging.EdgeGC`（admin/scheduler/job_aux_label_cleanup.go:39，注册于 app/runtime.go:191-199）：`DefaultTagEdgeRetentionDays=7`（edge_gc.go:19），截止日 = 今天 0 点 − 7 天（edge_gc.go:88），删除「created_at < cutoff 且文章已归档」的 article_topic_tags（:112）。
3) `CleanupOrphanedTags`（edge_gc.go:122 → article_tagger.go:538-562）对已无任何边的标签执行 `DELETE FROM topic_tags`。
4) 级联放大：子表 `ON DELETE CASCADE`（20260820_0001）+ merged_into_id FK（postgres_migrations.go:786-798）会连带清 embeddings/board_labels/semantic_labels。
5) 日报快照 `cluster_tag_ids` / `threads.tag_ids` 是裸 jsonb id 数组，无 FK、无 label、无删除钩子，只在手工 rebucket 时重写（daily_report_rebucket.go:218/250）→ 标签被删后快照永久悬空。

数据证据：报告可解析率断点在「今天−7 天午夜」：11-26 报告 14.9% → 11-27 报告 100%，≤7 天窗口基线 99.7%（607/609）。全局三通道并集零标签 87.7%（7381/8413 段），近 30 天 65.9%。悬空 id 就是 topic_tags.id 的历史值（跨表命中检验：article_topic_tags.id 0.09%、articles.id 30.8% 属稠密 id 巧合）；topic_tags 无重建痕迹（id 单调稳定，merged_into_id 全 NULL，tag_merge_suggestions 0 条已应用）。

处置结论：id 回填对 >7 天报告不可行（备份 dump 里 32/32 抽查 id 也不存在）。可行方向是把标签身份(label)快照化并回填（quality_breakdown 覆盖 85.4% 悬空 distinct id），段级可用标签率可从 10.4% 提到 93.1%。

**引用**：backend-go/internal/tagmanagement/service/core/edge_gc.go:88、backend-go/internal/tagmanagement/service/core/article_tagger.go:538、backend-go/internal/admin/scheduler/job_aux_label_cleanup.go:39、backend-go/internal/topicgraph/service/daily_report_orchestrator.go:266、backend-go/internal/reader/service/feed_service.go:324

<!-- pinned 2026-12-04T03:18:13Z -->

## 修正工作面左栏五块清单与依赖面（删左栏影响面）
<!-- goal: G3 -->

代码事实（只读盘查 2026-12-04，供"清空左栏改弹窗"决策用）：

## 左栏实际内容（BoardComposeOverlay.vue:462-504，flex 纵向，无 grid 行定义）
1. LaneMemberList.vue:106-147「本泳道成员」：勾选框(checked, destructive)取消=移除、日期、标题、`接近度 x.xx（快照）`、`首义` 标、「定位」；块头=`窗口 N · 全部 M`+`归属 · 立即生效`。**无加成员入口**。
2. LaneMemberList.vue:149-198「更早成员」：仅 earlyMembers 非空；默认折叠（:79）；按月分堆、只读节点卡；无勾选/无移除。
3. LaneMemberList.vue:204-240「已移出（本次）」：仅 removed.length>0；每行「↩ 加回来」(restore)。
4. LaneAnchorScope.vue:166-296「首义范围」：首义来源结论行、来源节点四态（loading/error+重试/resolved/不可考）、「参与滚动计算的节点(N/窗口大小)」只读折叠块（默认收起 :92）、更早成员勾选组（默认折叠 :83）、窗口内勾选组（默认展开 :86）、sticky 底部 `lane-anchor-apply`「用选中的 N 个节点定首义」——**首义唯一提交入口**（:287-293 → BoardComposeOverlay.vue:493 → useLaneCorrection.ts:906）。
5. LaneConstraintScope.vue:100+「辅助标签」：逐条即时落库的增删 + required/preferred 切换，默认折叠。
`ui-design.md:29` IA 草图里的「朝口」**代码中不存在**（全仓只此一处字样）；草图还漏了「已移出」与「辅助标签」两块。

## 操作入口矩阵
- 加成员：画布节点卡 LaneCorrectionCanvas.vue:1421-1428 / 右栏 LaneRecommendationList.vue:97-104 / 拖入成员区 :730-742。**左栏无**。
- 移除成员：左栏取消勾选 LaneMemberList.vue:127-134 / 画布节点卡 :1429-1437 / 拖出成员区。三处同写 setSectionAssignment(id,null)。
- 加回：左栏 LaneMemberList.vue:227-234 / 画布卡片 :1438-1445 / 拖回。
- 改首义勾选：左栏两勾选组 + 画布折叠带 LaneCorrectionCanvas.vue:1305-1324（仅 anchorNodes 的窗外子集，LANE_FOLD_MAX=6，超出只显示「+M」）；**提交只有左栏**——画布只有 confirm/cancel 条（:1045-1053），由 requestAnchorApply 打开，无第二个触发者。
- 只读信息（首义来源/来源节点/质心口径/成员总数 M/更早全量/已移出清单）：**左栏独占**，画布无等价物。
- 拖拽、缩放、改名（顶部内联编辑 BoardComposeOverlay.vue:352-370）均不在左栏。

## 删左栏的真正缺口
共享状态不构成阻断（anchorSelection/anchorNodes/earlyMembers 都在 useLaneCorrection，画布折叠带与右栏推荐照常）；缺的是**提交宿主**与**只读旁证**：
- 只有左栏服务的 composable 导出：anchorPool(:380)、totalMemberCount(:280)、anchorOrigin/anchorOriginKind/anchorLoading/anchorError/reloadAnchor/centroidScope/anchorSource（消费者仅 LaneAnchorScope）。anchorSourceLabel 还被画布确认条用。
- 不能删的：earlyMembers（→ earlierMemberNodes → 右栏候选质心池 :315 与首义池 :393，删了候选区会退化，有回归测试 :390-411）。

## 会红的测试
BoardComposeOverlay.correction.test.ts:123-129 / :132-145 / :147-154 / :296-306（断言 `lane-restore-101` 存在）/ :336-344。组件自带 mount 的 LaneMemberList/LaneAnchorScope/LaneConstraintScope 测试只要保留组件文件就不红；删文件才红（LaneMemberList.test.ts:70,78；LaneAnchorScope.test.ts:118,125,132,140,221）。useLaneCorrection.test.ts:199/:247-257/:341-424 断言 anchorPool/totalMemberCount，删导出才红。

## 契约冲突（必须先解）
- openspec/specs/lane-correction-surface/spec.md:12「SHALL NOT 用一个弹窗同时承载『看清选了哪些节点/重设定义面』」；:14/:49 三栏 380/300 与左栏五块；:29「设定首义 SHALL 仍只在左栏发起」；:33 数据全量口径；:35「全量在左栏首义范围面板的更早分组」；:41/:101-105 A-10 左栏可滚；:161-162 左右不重复。→ 删左栏需大量 spec delta。
- interaction.md:41 P4：多选须保留列表上下文 → panel/inline-edit，SHALL NOT dialog（本 change 的 I1/I2 以 panel-context-in-dialog 例外钉住）。
- 本 change ui-design.md：I7 pinned「不得删除原清单入口」；Layout Contract「复用现有三栏，不改栅格」；layout.md:218「布局模式/信息架构再变 MUST 回 ui-design.md 重置 ui-approval」。
- 栅格定义：BoardComposeOverlay.vue:859-861（380/1fr/300）；@media max-width:1279.98px 在 :1024-1027 用 `.bco__workbench`（同特异度、后置）把修正模式也覆盖成 240/280。AppPageShell 的 split 只支持单个 aside（AppPageShell.vue:47），两栏应保持 workspace + 本地 grid。

**引用**：front/app/features/tags/components/console/BoardComposeOverlay.vue:462-504、front/app/features/tags/components/console/LaneMemberList.vue:106、front/app/features/tags/components/console/LaneMemberList.vue:149、front/app/features/tags/components/console/LaneMemberList.vue:204、front/app/features/tags/components/console/LaneAnchorScope.vue:166、front/app/features/tags/components/console/LaneConstraintScope.vue:100、front/app/features/tags/composables/useLaneCorrection.ts:anchorPool、front/app/features/tags/composables/useLaneCorrection.ts:totalMemberCount、front/app/features/tags/components/console/LaneCorrectionCanvas.vue:1285-1326

<!-- pinned 2026-12-04T05:58:15Z -->

## 修正工作面 3.4–3.7 落地后的接线事实（3.8–3.11 接棒用）
<!-- goal: none -->

## 写入口单一钩子（3.10 草稿化只改一处）
- `front/app/features/tags/composables/useLaneCorrection.ts`：`UseLaneCorrectionOptions.submitChange?: (change: LaneCorrectionChange) => Promise<{success, error?}>`，默认实现按 `change.kind` 直连 API（`assignment`→`setSectionAssignment(sectionId, topicId|null)`；`anchor`→`updateTopicAnchor(topicId, sectionIds)`；`rename`→`updateTopic(topicId,{label})`）。`removeMember/attachMember/applyAnchor/commitRename` 全部经它，组件层不感知。宿主 `BoardComposeOverlay.vue` 目前**未传** submitChange（走默认直连）；3.10 在 `useLaneCorrection({...})` 处传草稿 sink 即可。
- `applyAnchor()` 现在**必须先 `requestAnchorApply()`**（`anchorConfirmOpen` 为 true 才执行），即定首义必经画布内确认条（I5）；`applyAnchor` 过滤无向量行并 `notifyWarn('已忽略 N 条无可用向量的段落')`，全部无向量则拒绝（`actionError` 含「没有可用向量」）。toast 文案「首义已更新，立即生效」（3.10 改草稿后要改）。
- `anchorSelection` 是「本轮待提交选择集」，不在 load/切窗时清空；移出成员**不**改它（首义与归属独立）。`toggleAnchorNode(id)` 仍存在（画布「更早」折叠带复选框用），`setAnchorSelection(ids)` 供弹窗回填。

## 首义候选池（3.4）
- `anchorCandidates`（全版块、不按时间过滤）= 时间线 `getBoardSectionTimeline(boardId, SECTION_TIMELINE_ALL_DAYS=0)` 行（含 `has_embedding=false` 行）← `earlyMembers` 覆盖 ← 窗口内 `sections` 覆盖；每行 `sourceGroup: 'self'|'other'|'none'`（按 `normalizeOwner`，含 `assignmentChanges` 会话内改挂归一）。
- `anchorCandidatesByDate` = 按 `anchorDateRange`('window'|'early'|'d30'|'d90'|'all') 过滤（纯前端；d30/d90 以 `windowLatest ?? windowTo` 为底）；`anchorPool` = 再按 `anchorScope`('all'|'self'|'other'|'none') 过滤。计数：`anchorWindowCount` / `anchorTotalCount` / `anchorRangeCount`。
- `loadAnchorCandidates(force=false)`：按 boardId 缓存（`timelineBoardId`），失败置 `anchorPoolError` 并清缓存键以便重试，seq 隔离迟到响应。`load()`/`applyWindowRange()` 末尾 `resolveHistoricalAnchors()`：人工首义有解析不到的节点时自动取时间线。宿主 `openPicker()` 打开弹窗前调一次。

## 组件接线（3.5/3.6/3.7）
- `LaneAnchorPickerDialog.vue` props：`candidates`(=anchorPool) / `boardCandidates`(=anchorCandidates) / `selection` / `anchorIds` / `dateRange` / `scope` / `loading` / `error` / `windowCount` / `totalCount` / `sourceLabel` / `originKind` / `originTitle` / `originDate` / `centroid`；emits：`update:modelValue`、`confirm(ids)`、`update:dateRange`、`update:scope`、`retry`、`retryOrigin`。会话集打开时 = selection（空则预勾 anchorIds）；勾选/确定不落库。
- `LaneCanvasActionBar.vue`：`count` / `applying`，emit `apply`；宿主里 `requestAnchorApply` **只出现一次**（`@apply`），测试用源码正则守住。
- 右栏三段：`LaneRecommendationList`（未改）→ `LaneMemberPanel`（成员 + 更早成员折叠，testid `lane-member-*` / `lane-early-*`）→ `LaneRemovedPanel`（常驻，空态 `lane-removed-empty`）。宿主 `.bco__workbench--correction` = `minmax(0,1fr) 300px`（≤1279.98px 右栏 280px）；中央列 `.bco__center-correction` = 画布 + 底条。
- 顶部条 `.bco__commands`（testid `lane-correction-commands`）：`lane-correction-open-picker`「挑选首义」+ `lane-correction-open-constraints`「辅助标签」（**临时**：`AppDialog size=md` 内挂 `LaneConstraintScope initial-expanded`，无计数徽标；3.8 迁成 `LaneConstraintDialog`）。3.10 的「保存 · N」放这里（I11）。
- 工作面 Esc 监听改为 `window.addEventListener('keydown', onKeydown, true)`（捕获阶段），先于 AppDialog 的 document 监听判断 `pickerOpen/constraintsOpen/confirmOpen/namingOpen`，同一次 Esc 不再既关弹窗又关工作面。
- primitives 基线：`rawButton` 437 → 429（删 LaneAnchorScope/LaneMemberList）。新组件只用 AppButton/AppSelect/AppInput/AppSkeleton/AppDialog（AppSelect 在弹窗内要 `:host-z="Z_INDEX.dialog"`）。

## 已知遗留 / 环境
- `LaneCorrectionCanvas.vue` / `LaneRecommendationList.vue` 注释里仍有「左栏」字样（未改，留给 3.8+ 顺手清理）。
- `pnpm build` 在本机（7GB 内存，Node 默认 heap 2GB）Nitro 步骤 OOM；`NODE_OPTIONS=--max-old-space-size=3072 pnpm build` 通过。
- 仓库有残留 `.git/index.lock`（Dec 4 15:00，非本会话产生），git 命令会报 index.lock 错。

**引用**：front/app/features/tags/composables/useLaneCorrection.ts:submitChange、front/app/features/tags/composables/useLaneCorrection.ts:anchorCandidates、front/app/features/tags/components/console/LaneAnchorPickerDialog.vue、front/app/features/tags/components/console/LaneCanvasActionBar.vue、front/app/features/tags/components/console/LaneMemberPanel.vue、front/app/features/tags/components/console/LaneRemovedPanel.vue、front/app/features/tags/components/console/BoardComposeOverlay.vue:bco__commands

<!-- pinned 2026-12-04T10:57:56Z -->

## 泳道归属段落级规划与约束引擎落点（4.1/4.3/4.4 实现依据）
<!-- goal: none -->

## 段落级归属规划（repository，纯函数，可无库单测）
- 入口 `repository/daily_report_assignment.go:planTopicAssignments(sections, topics, cfg, today, tagsBySection)`；唯一生产调用方 `assignAndUpdateTopics`（SaveReport 事务内，`daily_report_repository.go:372`）。
- 每个 section：`reviewSectionAnchor`（`daily_report_lane_fallback.go`）只看 `MatchedTopicID` 的锚（centroid→embedding 回退）：范围 = `d(section.Embedding, anchor) <= cfg.LaneL2Threshold`；配置了主体词的话题再走 `reviewLaneSection`（范围 + 主体 + group 证据）。通过 → anchor_hit，`distance = cosineDistance(vec, anchor.Anchor)`（入库距离 = 到所归话题锚的真实距离）。未通过 → `planUnanchoredSection`：board_channel 落点 / `alternateLane`（遍历 `section.LaneFallback.ConstraintPassedIDs`，取最近且范围+主体 established 的、非 vacuum、候选门禁开时须 active；并列取小 id）/ candidate(auto_new)。
- 判定快照 `laneMembershipSnapshot{candidate_topic_id, section{range_distance, range_passed, subject}, rejected_at, rejected_group, landing}` 序列化进 `daily_report_sections.lane_membership_evidence`（`daily_report_subject_evidence.go`）。
- `section.LaneFallback`（`LaneFallbackOptions{Rejections, BoardChannel, ConstraintPassedIDs}`）与 `LaneMembershipEvidence` 是 `gorm:"-"` 瞬态字段，由 service `prepareLaneFallbacks`（`service/daily_report_lane_fallback.go`，orchestrator:351 唯一调用）在 SaveReport 前填充。
- 约束覆盖引擎（向量相对偏好）在 **service** 包 `daily_report_constraint.go`：`laneConstraintAnchors`（只取 required 行）、`EvaluateLaneConstraintCoverage`、`laneConstraintEffectiveMargin/MaxDistance`（行覆盖→ai_settings 全局默认 margin 0.05 / max_distance 0.55）。service 的 `opt.LabelVectors`（`ListLaneConstraintLabelVectors`，当日标签向量）只在 service 层可得；repository 不能 import service。
- 配置：`repository.PersistentTopicConfig` + `LoadPersistentTopicConfig(db)` 读 `ai_settings` key 列表；默认在 `DefaultPersistentTopicConfig()`。并非所有 key 都有 seed（`centroid_anchor_weight` 无 seed）。
- 首义：`board_persistent_topics.embedding`；留痕表 `topic_anchor_overrides{topic_id, old_embedding, new_embedding NOT NULL, source varchar(32), input_summary text, operator varchar(64), created_at}`，source/operator 无 CHECK；读侧 `GetTopicAnchorState`（`daily_report_anchor_read.go`）：有留痕行→`source="manual"`+`section_ids`=最新行 input_summary，无行→`"auto"`+`anchor_origin.resolved=false`。前端 `useLaneCorrection.ts` 用 `source==='manual'` 判「人工（N 个节点）」否则「自动（创建话题时写入）」。
- 转正路径：`UpdateTopic(topicID, nil, &"active")`（`daily_report_topic_repository.go:655`，handler `updateTopic` PATCH /daily-reports/topics/:id），校验 `HitCount >= UpgradeThreshold`，单条 `Updates(map)`，不重算质心、不重建关系。`planLifecycle` 不改 status。
- 质心刷新三入口均经 `UpdateCentroidOnSectionChange` = `ComputeTopicCentroid` + `Update("centroid", …)`（GORM 自动附 updated_at）：`RefreshBoardCentroids`（touched ∪ pending，成功后 `clearCentroidPendingFlag` 条件清标记）、`RecomputeTopicCentroids`、`SetSectionTopicAssignment` 等。
- 主体词/别名：`BoardPersistentTopic.SubjectTerms/SubjectAliases`（jsonb，迁移 20261204_0001），**当前无任何写接口**（只有读：`laneSubjectPatterns`）；前端也未用。约束写接口 PUT /api/daily-reports/topics/:id/constraints → `service.ReplaceTopicLaneConstraints` → `Repo.ReplaceTopicLaneConstraints`（全量覆盖、幂等）。主体命中率窗口口径按 design 观察（"#93 最近 30 段"）= 话题滚动窗口 `ListCentroidWindowSections(topicID, cfg.CentroidWindow)`。
- 测试基建：repository 层禁 SQLite，PG 集成测试走 `testutil.SetupTestDB(t)`（testcontainers，`-short` 跳过）；纯函数测试（planTopicAssignments / EvaluateLaneConstraintCoverage）无需库。已有 `TestUpdateCentroidOnSectionChange_DoesNotTouchEmbedding`（仅断言 embedding）。

**引用**：backend-go/internal/topicgraph/repository/daily_report_assignment.go:planTopicAssignments、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:alternateLane、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:laneMembershipSnapshot、backend-go/internal/topicgraph/service/daily_report_constraint.go:EvaluateLaneConstraintCoverage、backend-go/internal/topicgraph/service/daily_report_lane_fallback.go:prepareLaneFallbacks、backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:UpdateTopic、backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:UpdateCentroidOnSectionChange、backend-go/internal/topicgraph/repository/daily_report_anchor_read.go:GetTopicAnchorState

<!-- pinned 2026-12-04T12:18:41Z -->

## 归属落点的落库形状与日志口径（5.1–5.3 测试依据）
<!-- goal: G2 -->

- 持久化快照 `daily_report_sections.lane_membership_evidence`（repository.laneMembershipSnapshot）字段：candidate_topic_id / section{range_distance,range_passed,subject{state,reason,ratio,matched_tags[{id,label}],title_hit}} / rejected_at / landing / tiebreak。「回落原因」= rejected_at：约束闸门拒绝写 `required_constraint_uncovered`，L2 判 new 写 `l2_new`，段级复核写 `section`/`group`。landing ∈ board_channel / other_lane / candidate / none；无回落时 evidence 仅在 anchor_hit 行写惰性快照（subject=indeterminate, reason=subject_not_configured），auto_new/unmatched 的 legacy 行为 NULL。
- 日志：landing=candidate 记 `daily_report_lane_fallback`（Info，landing=candidate），**不是** no_landing；`daily_report_lane_no_landing`（Warn）只在 landing=none（段落无可用向量，reason=no_usable_section_embedding）时发，带 subject_state / subject_ratio。brief 里「落 candidate 并写 no_landing」与实现不一致，按 spec「确实无落点而丢弃时记录」口径测试。
- 落 other_lane 时 topic_match_distance = 到接手泳道锚的距离，lane_tier 仍是分桶来源（l3_new），不改写。
- 约束违例回落到 board_channel 的段落 confidence=auto_new + 新 candidate（label=段落 ClusterLabel），违例泳道不记命中。
- 坑：board_persistent_topics.hit_count 列默认 1（gorm default:1），新建话题即 hit_count=1；「未命中」断言必须 before/after 比较，不能断 0。
- 测试基建：service 包可做端到端 = ClusterTagsLane(打桩 clusterChatFn) → 仿 orchestrator 盖章段落 → prepareLaneFallbacks → SaveReport → GetReportByID；日志用 slog.SetDefault(JSONHandler→buffer) 捕获（包内无 t.Parallel）；ResolveSectionValidTagIDs 走 thread.related_article_ids→article_topic_tags→topic_tags，回落 cluster_tag_ids∩live。SaveReport 把无向量段落放第二批插入，持久化 id 顺序≠sections 顺序，按 cluster_index 对位。

**引用**：backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:logLaneLanding、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:planUnanchoredSection、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:laneMembershipSnapshot、backend-go/internal/topicgraph/service/daily_report_lane_fallback.go:prepareLaneFallbacks、backend-go/internal/topicgraph/repository/daily_report_models.go:BoardPersistentTopic

<!-- pinned 2026-12-04T14:11:47Z -->

## 10361 no_valid_tags 根因：preferred 仲裁推进了未参与标签解析的泳道
<!-- goal: G1 -->

报告 1740 / section 10361 的 `no_valid_tags` 不是 ResolveSectionValidTagIDs 的 SQL 问题，而是**该段从未进入解析集合**。

1) `prepareLaneFallbacks`（service/daily_report_lane_fallback.go:14-64）先无条件给每个 section 算 `LanePreferredHits`（第 37 行），随后「rejections 为空 && MatchedTopicID 无主体词」时直接 `continue`（第 46 行）→ `LaneFallback` 保持 nil。10361 的 MatchedTopicID=502（AGENT编程工具相关，subject_terms/aliases 均空、零约束）、无 rejection ⇒ LaneFallback=nil，但 LanePreferredHits 仍带 2888（DeepSeek）。

2) `sectionsWithLaneSubject`（repository/daily_report_subject_evidence.go:250-272）只看 `isLaneAnchorCandidate && configured[*MatchedTopicID]` 和 `LaneFallback`，**不看 LanePreferredHits** ⇒ configured[502]=false、fallback=nil ⇒ 10361 不进 `ResolveSectionValidTagIDs`。这就是「SQL 手跑能查出、落库却为空」的全部差异（解析集合漏选，不是查询失败）。

3) `planTopicAssignments`（repository/daily_report_assignment.go:143-170）：primary=502 无主体词 ⇒ review 为 subject_not_configured 且 `passes()`=true（`laneAdmissionEvidence.passes()` 只拒 `not_established`，indeterminate 放行）⇒ 进入 `arbitratePrimaryWithPreferred`（repository/daily_report_lane_fallback.go:131-167）。挑战者 2888 距离 0.1761 与 502 的 0.1729 差 0.0032 < PreferredTiebreakMargin(0.01)，且 `evaluateLaneAdmission(distance, tags=nil, patterns=["DeepSeek","深度求索","dsh"], …)` 得 `no_valid_tags`（indeterminate）也 passes ⇒ 仲裁把段落判给 2888，并把这份空标签证据原样写进 `lane_membership_evidence`（替代了 primary 的那份证据）。

结论：优先级链是「MatchedTopicID 未配置主体词 → 不解析标签」与「LanePreferredHits 可把同段推进另一个配置了主体词的泳道」互不沟通。修法首选在 sectionsWithLaneSubject 里加 `for _, hit := range section.LanePreferredHits { if configured[hit.TopicID] { needsTags = true } }`；同时建议 arbitration 要求挑战者 `Subject.State == established`（与 `alternateLane` 第 240 行口径一致），否则 no_valid_tags 永远能给陌生泳道背书。

旁证：`arbitratePrimaryWithPreferred` 产出的 snapshot 不带 `Landing` ⇒ `logLaneLanding` 直接 return（daily_report_lane_fallback.go:303-311），本次事故零日志，只有 DB 里 tiebreak 记录可查。

诱发因素（另一条线）：2888 唯一约束是 preferred「DeepSeek」，无 peers 时 `judgeLaneConstraintAnchor` 退化为绝对上限判定（cfg ConstraintMaxDistanceDefault=0.55）；318341「AI 图标设计」标签向量到「DeepSeek」锚 cos 距离 0.3030 < 0.55 ⇒ 判为 preferred 命中。即 preferred 软约束目前几乎等于「0.55 内全算命中」。

**引用**：backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:250-272 sectionsWithLaneSubject、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:274 loadLaneSubjectTags、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:131-167 arbitratePrimaryWithPreferred、backend-go/internal/topicgraph/repository/daily_report_lane_fallback.go:303 logLaneLanding、backend-go/internal/topicgraph/service/daily_report_lane_fallback.go:14-64 prepareLaneFallbacks、backend-go/internal/topicgraph/repository/daily_report_assignment.go:143-170 planTopicAssignments

<!-- pinned 2026-12-05T15:50:35Z -->

## 主体词口径：只配别名 = 未配主体词
<!-- goal: none -->

`laneSubjectPatterns(topic)` 在 `SubjectTerms` 全为空白时**直接返回 nil**，`SubjectAliases` 根本不看——别名只是 term 的附加项，不是替代项。所以「只配别名不配 term」的泳道在 `sectionsWithLaneSubject` 的 `configured`、`topicAnchor.SubjectPatterns`、`evaluateLaneAdmission` 三处全按「未配主体词」处理（→ subject_not_configured / indeterminate）。这是**故意钉死**的既有口径：`TestLaneWithoutSubjectMatchesLegacyAssignmentsRowForRow` 用 `{SubjectTerms:["  "], SubjectAliases:["alias alone"]}` 走 legacy 路径。后续改 preferred 距离阈值 / 主体词配置 UI 时别假设「有别名就算配了」。实现 10361 修复（sectionsWithLaneSubject 补 LanePreferredHits 来源）时踩到，测试 fixture 已按此口径调整。

**引用**：backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:laneSubjectPatterns、backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:sectionsWithLaneSubject、backend-go/internal/topicgraph/repository/daily_report_subject_evidence_test.go:TestLaneWithoutSubjectMatchesLegacyAssignmentsRowForRow

<!-- pinned 2026-12-05T16:18:42Z -->
