<!-- quant-claims: none -->

# Design · 失效引用的自愈

> 动机见 `proposal.md`（Why）。本文件只讲**怎么修**：判据、落点、取舍。

## Context

**事实一**：`daily_report_sections.id` 是**不稳定标识符**。日报重跑走 `SaveReport`（`backend-go/internal/topicgraph/repository/daily_report_repository.go`）：同一天已有报告时先 `Delete` 旧小节、再 `CreateInBatches` 插新行，id 由序列重新分配；缩桶（`daily_report_rebucket.go`）也会删多余桶行。表上没有指向 `board_daily_reports` 的外键，删小节不级联、不留痕。

**事实二**：人工修正的留痕把当时的 section id **快照**下来跨时间持久化——`topic_anchor_overrides.input_summary`（首义）与 `section_assignment_overrides.section_id`（归属）。两者对 section 都没有外键（留痕只追加是刻意设计，见 `lane_manual_correction_migration.go`）。

**事实三**：三处行为凑成死结（都在今天的代码里）：

| 位置 | 行为 | 后果 |
| --- | --- | --- |
| `GetTopicAnchorState`（`daily_report_anchor_read.go`） | 留痕 id 原样解析成 `section_ids` 回显 | 悬空 id 被当成「人工选定的有效节点」交给前端 |
| `anchorNodes`（`front/app/features/tags/composables/useLaneCorrection.ts`） | 找不到标题的 id 直接 `continue` | 失效节点在界面上隐形 → 用户看不见、也剔不掉（弹窗预勾的是一份含隐形成员的集合） |
| `validateAnchorSectionVectors`（`daily_report_topic_repository.go`） | 「不存在」命中即致命，整单拒绝 | 一条过期 id 让整次首义写入失败，且失败项永远留在草稿里重试 |

**事实四**：跨版块（`other_board`）、无可用向量（`no_embedding`）、维度不一致（`dim_mismatch`）三类不满足项在今天的语义里是**整单拒绝**——这是对的：它们代表「用户选错了」，必须报错。唯独「不存在」不是选错，是**引用老化**。

**约束**：

- 首义列只允许人工显式写入，算法不得改写（`lane-ops` 红线）；
- 留痕只追加，历史行不得被后续改写覆盖或删除；
- 读端点零写副作用（不得写表、不得改 `centroid`/`embedding`、不得置待重算标记）；
- 同日重跑整份覆盖是既有语义，本 change 不动。

## Goals / Non-Goals

**Goals**

1. 失效引用在读、写、界面三层都可自愈，且**用户看得见**。
2. 「用户选错」与「引用老化」的错误口径彻底分开。
3. 新留痕不再写入失效 id（否则每次重跑都会再产生一个悬空 id）。
4. 存量：唯一一条含悬空 id 的首义留痕不再阻塞保存。

**Non-Goals**（详见「否决方案」）

- 不改重跑的整份覆盖语义；
- 不让小节 id 变稳定（不实现「重跑复用旧 id」与「引入稳定 key」）；
- 不追溯改写历史留痕行；
- 不做「自动把失效节点替换成同日期最新节点」。

## Decisions

### D1. 写端点把「不存在」从致命错误降为「剔除并回报」
- **结论**: `validateAnchorSectionVectors` 对「该 id 在日报小节中已不存在」不再返回致命错误，改为计入 `dropped` 列表；`SetTopicAnchorFromSections` 用剩余样本继续聚合并落库，响应新增 `dropped_section_ids` 回报被剔除的 id。跨版块 / 无可用向量 / 维度不一致维持整单拒绝。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:validateAnchorSectionVectors`
- **取舍**: 备选是「维持整单拒绝、只靠前端剔除」——否决：前端剔除依据来自后端读端点，若写端点仍致命，任何持有旧 id 的客户端（含开着旧页面的）依然会被卡死；两层都容错才能真正止血。代价是「静默少了一个节点」，用响应里的 `dropped_section_ids` + 回执文案补偿。

### D2. 读端点剔除悬空 id 并单列回报
- **结论**: `GetTopicAnchorState` 把留痕 id 与现存小节求交集：`section_ids` 只含仍存在的节点，新增 `dropped_section_ids` 字段回报被剔除的 id（无则空数组）。既有的 `anchor_origin` / `centroid` 口径不变。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_anchor_read.go:GetTopicAnchorState`
- **取舍**: 备选是「读端点原样回显、由前端过滤」——否决：读端点是唯一权威，让每个客户端各写一遍过滤逻辑必然漂移（这正是今天 `anchorNodes` 静默 `continue` 的由来）。

### D3. 跨版块仍致命，且与「不存在」用不同文案
- **结论**: `other_board` 保持致命，文案「节点 %d 不属于当前版块」不变；「不存在」不再作为错误文案出现，改为 `dropped_section_ids` 里的事实陈述。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:validateAnchorSectionVectors`
- **取舍**: 无备选：跨版块是「用户选错了节点」，与老化不同源，合并处理会掩盖真实错误。

### D4. 新留痕只记实际参与聚合的 id
- **结论**: 写入时 `input_summary` 记**剔除后**的集合，失效 id 不再进入新留痕。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:SetTopicAnchorFromSections`
- **取舍**: 备选是「留痕记用户提交的原样集合（含失效 id）」——否决：留痕的语义是「实际参与聚合的节点集」，记入没参与聚合的 id 会让下一次读端点再次拿到悬空 id，问题原地复发。

### D5. 全部节点都失效时给出可读拒绝，不写空首义
- **结论**: 剔除后若没有任何可用样本，写入端点返回 4xx，文案点明「所选节点已随日报重跑失效，请重新挑选」，不写空向量、不返回 5xx。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:SetTopicAnchorFromSections`
- **取舍**: 无备选：空首义会让质心退化成噪声，且留痕会追加一条无意义的改写。

### D6. 界面把失效节点显式画出来并提供一键剔除
- **结论**: 「挑选首义」弹窗内新增失效节点提示区（列出 id + 「已随日报重生成失效」），提供「剔除失效节点」单步动作（草稿级、不写库、不二次确认）；保存回执说明剔除了几个。详见 `ui-design.md`。
- **落点**: `front/app/features/tags/components/console/LaneAnchorPickerDialog.vue`
- **取舍**: 备选是「画布上画幽灵卡片」——否决：画布按日期定位节点，失效节点已无日期，画上去会变成无坐标的语义漂移；备选「弹窗内直接自动剔除、只给一句提示」——否决：用户会不知道自己少了什么，首义是「这条泳道是什么」的定义面，集合变化必须可见。

### D7. 客户端剔除的依据是后端权威清单，不是客户端猜测
- **结论**: 前端只剔除两类 id：读端点 `dropped_section_ids` 里的、归属变更 4xx 里点名的。SHALL NOT 用「本地没见过就当它没了」的启发式（会误删窗口外的历史节点）。
- **落点**: `front/app/features/tags/composables/useLaneCorrection.ts:saveDraft`
- **取舍**: 备选是「用时间线 + 候选 + 更早成员的并集做存活判断」——否决：这些集合按窗口与加载进度变化，缺项不等于已删，启发式会误伤；真相只在后端。

### D8. 归属路径给可区分的错误文案，并让客户端把该节点移出草稿
- **结论**: `PATCH /daily-reports/sections/:id/assignment` 命中已删除小节时返回 4xx，文案点明「该节点已被日报重生成替换」；客户端收到后把该节点移出草稿并告知，不再反复提交同一个死 id。
- **落点**: `backend-go/internal/topicgraph/handler/daily_report_assignment_handler.go`
- **取舍**: 备选是「沿用 404 + section not found 的英文文案」——否决：用户看不懂英文，也看不出「重跑导致的」与「我选错了」的区别。

### D9. 存量修正以追加新留痕体现，历史行不改写
- **结论**: 失效引用的修正 SHALL 以追加新留痕行体现，SHALL NOT 原地改写历史留痕行的输入摘要。当前唯一一条含悬空 id 的首义留痕（id=7）已在 2026-12-07 人工重设时追加了新行（id=14，输入摘要为剔除后的 10 个 id），历史行 id=7 按只追加语义保留。
- **落点**: `openspec/changes/fix-lane-anchor-stale-section-ids/specs/lane-ops/spec.md` 的 Scenario「修正失效引用不追溯改写历史」
- **取舍**: 备选是「用一次性 UPDATE 把历史行里的悬空 id 抹掉」——否决：留痕记的是「当时选了什么」这一历史事实，抹掉它等于伪造历史；只追加是既有红线。

### D10. 手动建泳道复用同一套校验，按同样的口径剔除
- **结论**: 手动建泳道（`CreateManualTopicWithConstraints`）复用 `validateAnchorSectionVectors`，因此同样受益于「不存在 → 剔除」；剔除后无任何可用样本时同样返回可读拒绝。建话题入口的节点来自实时候选，正常不会命中失效引用，此处属防御性一致。
- **落点**: `backend-go/internal/topicgraph/repository/daily_report_manual_topic.go:CreateManualTopicWithConstraints`
- **取舍**: 无备选：两条路共用一个校验函数，分叉处理会留下「同一个 id 在两条路上行为不同」的坑。

## 核心逻辑（伪代码）

```text
// ── 数据结构（签名级）────────────────────────────────────────────
type AnchorSelectionError struct {
    SectionID uint
    Reason    string   // other_board | no_embedding | dim_mismatch（致命）
    Message   string
}

type AnchorFromSectionsResult struct {
    TopicID           uint   `json:"topic_id"`
    Source            string `json:"source"`
    SelectedSections  []uint `json:"selected_sections"`
    DroppedSectionIDs []uint `json:"dropped_section_ids"`   // 新增
    OverrideCount     int    `json:"override_count"`
    EffectiveFrom     string `json:"effective_from"`
}

type TopicAnchorState struct {
    // ... 既有字段
    SectionIDs        []uint `json:"section_ids"`          // 只含仍存在的
    DroppedSectionIDs []uint `json:"dropped_section_ids"`  // 新增
}

// ── 读路径：GetTopicAnchorState ─────────────────────────────────
func GetTopicAnchorState(topicID uint) (*TopicAnchorState, error) {
    topic := loadTopic(topicID)              // 不存在 → ErrTopicNotFound
    rows  := loadLatestOverride(topicID)     // 只追加表的最新一行
    if rows == nil { state.Source = auto; state.SectionIDs = []; return state }

    ids := parseAnchorInputSummary(rows.InputSummary)
    alive, dropped := splitAliveAndDropped(ids)   // 一次 WHERE id IN ? 查现存小节
    state.Source            = manual
    state.SectionIDs        = alive                // 只有仍存在的
    state.DroppedSectionIDs = dropped              // 失效引用单列
    resolveAnchorOrigin(state)     // 不变：来源节点可考/不可考
    assembleAnchorCentroid(state)  // 不变：滚动窗口口径
    return state                     // 零写副作用保持
}

// ── 写路径：SetTopicAnchorFromSections ───────────────────────────
func SetTopicAnchorFromSections(topicID uint, sectionIDs []uint, operator string) (*AnchorFromSectionsResult, error) {
    unique := dedupeSectionIDs(sectionIDs)
    if len(unique) == 0 { return nil, errNoSectionsProvided }        // 既有语义
    topic := loadTopic(topicID)
    if topic.archived { return nil, ErrTopicArchived }               // 既有语义

    rows    := loadSections(topic.SemanticBoardID, unique)            // 内连接日报表
    samples, dropped, fatal := validateAnchorSectionVectors(topic.SemanticBoardID, unique, rows)
    if fatal != nil { return nil, fatal }        // other_board / no_embedding / dim_mismatch → 整单拒绝
    if len(samples) == 0 {
        return nil, errAllSectionsStale          // 4xx：所选节点已随日报重跑全部失效
    }
    mean := aggregateEmbeddings(samples)        // mean pooling（既有口径）
    if len(mean) == 0 { return nil, errAggregateIncomplete }

    tx {
        topics.embedding = mean; topics.centroid_pending_recompute = true
        appendOverride(input_summary = idsOf(samples))   // 只记实际参与聚合的 id（D4）
    }
    refreshCentroidsAfterCommit(topic.SemanticBoardID, topicID)      // 既有语义（提交后立即重算）
    return &AnchorFromSectionsResult{ ..., DroppedSectionIDs: dropped }, nil
}

// ── 校验：validateAnchorSectionVectors ───────────────────────────
func validateAnchorSectionVectors(boardID uint, ids []uint, rows []row) (samples, dropped []sample, fatal *error) {
    byID := indexByID(rows)
    for _, id := range ids {
        row, ok := byID[id]
        if !ok {
            dropped = append(dropped, id)          // 老化引用：剔除，不致命（D1）
            continue
        }
        if row.BoardID != boardID { return nil, nil, fatalOtherBoard(row.BoardID) }  // 致命（D3）
        vec := parseVector(row.Embedding)
        if len(vec) == 0 { return nil, nil, fatalNoEmbedding(id) }   // 致命（既有语义）
        if dim != 0 && len(vec) != dim { return nil, nil, fatalDimMismatch(id) }    // 致命（既有语义）
        samples = append(samples, sample{id, vec, row.LaneTier, row.Day})
    }
    return
}

// ── 归属路径：SetSectionTopicAssignment ─────────────────────────
func SetSectionTopicAssignment(sectionID uint, targetTopicID *uint) (*AssignmentChangeResult, error) {
    row := loadSectionRow(sectionID)
    if row == nil {
        return nil, errSectionGone      // 4xx，文案点名「已被日报重生成替换」（D8）
    }
    // ... 既有校验顺序：话题存在 → 同 board → 非 archived → 无归属/幂等
}

// ── 前端：草稿保存前核对 ─────────────────────────────────────────
async function saveDraft() {
    // 剔除依据 = 后端权威清单（D7），不做「本地没见过就算没了」的启发式
    if (anchorDroppedIds.length) {
        anchorSectionIds.value = anchorSectionIds.value.filter(id => !anchorDroppedIds.includes(id))
        notifyWarn(`已剔除 ${anchorDroppedIds.length} 个失效节点（日报重生成后已不存在）`)
    }
    for (const item of draftItems.value) {
        try {
            await item.commit()                       // 逐项提交，失败项留在草稿
            receipts.push(ok(item))
        } catch (e) {
            if (e.isStaleSection) {                   // 归属路径的 4xx 文案命中（D8）
                removeFromDraft(item.sectionId)        // 移出草稿，不再重试
                notifyWarn(`节点已随日报重生成失效，已从待保存中移除`)
            }
            receipts.push(fail(item, e))
        }
    }
}
```

## 风险与取舍

- **[风险] 剔除后聚合口径变了，用户可能没注意到首义含义变了** → 缓解：响应 `dropped_section_ids` + 回执文案「已剔除 N 个失效节点」+ 弹窗内失效节点区三处同时告知；失效节点在界面上带 id 可见。
- **[风险] 写端点从「全有全无」变成「能算就算」，可能掩盖用户的真实意图错误** → 缓解：只有「不存在」被降级；跨版块 / 无向量 / 维度不一致仍然整单拒绝（D3）；被剔除的 id 逐个回报，不吞。
- **[风险] `dropped_section_ids` 是新增响应字段，旧前端忽略它** → 缓解：字段只增不改（旧前端照常工作，只是没有失效节点提示）；后端在旧前端下仍能完成写入（这正是解封需要的）。
- **[风险] 读端点每次多一次 `IN` 查询** → 缓解：一次查询覆盖全部 id（`WHERE id IN ?`），与 `resolveAnchorOrigin` 现有的做法同款；不改表结构、无新索引。
- **[风险] 存量里还有别的悬空引用** → 缓解：一次性清理脚本跑完即知；当前核查结果是首义留痕 1 条、归属留痕 0 条、批注 2 条（`section_id=0`，属「无小节锚点」的既有语义，不是悬空）。

## 否决方案（治本讨论）

用户明确要求把「治本」写进讨论，这里给结论与理由，**但不实现**。

**T1 · 重跑时按 `(report_id, cluster_index)` 复用旧小节行 id**（保留 id、改写行内容）
- 好处：留痕 id 永不变老。
- 否决理由：聚类数量与顺序会变。`cluster_index=2` 在重跑后可能是**另一个节点**（旧 id 指向新内容）——**静默错指比显式失效更危险**。留痕会指向一个语义已变的节点，而用户看不到任何异常。要做，必须额外引入「节点身份变更」的显式标记（例如 `content_hash` 变化时把旧 id 标为「已换内容」并要求用户确认），复杂度与风险都远超容错层。

**T2 · 引入稳定 key（如 `report_id + cluster_key` 或内容哈希）作为引用**
- 好处：引用不再依赖自增 id。
- 否决理由：要改的不止首义留痕，还有归属留痕、批注锚点、小节关系表、话题成员快照、质心窗口取数…… 全链路换引用口径，迁移成本与回归面都远超本 change，且当前痛点（一条悬空 id 卡死保存）用容错层已经解决。

**T3 · 接受 id 不稳定，把「引用可能失效」写成显式契约**（本 change 的选择）
- 读端点剔除 + 写端点剔除 + 界面可见可剔 + 新留痕不再写入失效 id。
- 代价：每次重跑后，旧留痕里的失效 id 会被自动剔除（历史事实仍保留在历史行里）；用户在界面看到的是「当前仍有效的节点集」。

**结论**：做 T3。T1/T2 留作后续讨论，需要「节点身份变更」这一层显式建模时才值得动。

## 迁移计划

1. **后端先行**：`dropped_section_ids` 只增不改；旧前端不受影响。
2. **前端跟进**：失效节点区 + 一键剔除 + 草稿剔除 + 回执文案。
3. **存量清理**：一次性脚本扫 `topic_anchor_overrides.input_summary` 与 `section_assignment_overrides.section_id`，把已失效的 id 剔出**当前生效集合**（首义留痕按 D9 追加新行，不改历史行；归属留痕按其自身语义处理）。
4. **回滚**：后端改动集中在校验与响应字段，回滚即恢复「全有全无」语义；新增字段被旧代码忽略，无需数据迁移回滚。

## Open Questions

- 「手动建泳道」入口的响应是否也要回报被剔除的 id？—— 本 change 取「不新增字段」（该入口的节点来自实时候选，命中失效引用属防御性场景），若后续要在该入口显式提示，另开 change。
- `daily_report_sections` 的历史留痕（`report_annotations.section_id`）在重跑后如何降级—— 已归档的 `2026-12-07-add-daily-report-regenerate-entry` 已定「降级为引用文本匹配」，本 change 不重复处理，只在文档里交叉引用。
