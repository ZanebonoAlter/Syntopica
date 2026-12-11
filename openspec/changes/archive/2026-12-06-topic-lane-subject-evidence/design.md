# 设计：泳道归属的主体证据

## Context

现状链路与失效位置见 `design-diagram.md` 图 1 / 图 2。约束的判定语义见 `openspec/specs/topic-lane-constraint/spec.md`「约束覆盖判定语义」，质心公式见 `openspec/specs/persistent-topic/spec.md`「PersistentTopic 质心表示」——后者明确写着设计意图是「防止宽口径话题质心漂移为『泛新闻磁铁』」，而用户实际观察到的是磁铁行为，本设计要解释并修正这个差距。

### 本机生产数据的实测结论（2026-12-04）

**观察 1：首义已经不起锚定作用。**

| 泳道 | 首义到质心距离 |
|---|---:|
| #93 LLM生态相关新闻 | 0.0061 |
| #2888 DeepSeek及其harness生态新闻 | 0.0005 |

首义与质心几乎重合。原因是自举：首义的候选池只允许「当前归属本话题的段落」，而质心正是这些段落的均值——两者同源，α=0.5 混合两个同源量等于恒等。所以「首义锚定、允许有限漂移」的设计在实践中退化成「纯自学习」，没有制动器。

**观察 2：多首义没有把 #93 撑宽。**

最近一次首义选 6 个节点，两两平均余弦距离 0.1746（最大 0.2634），到首义距离 0.035–0.148。节点本身是集中的，不存在「选了跨领域样本导致均值漂移」。

**观察 3：跨版块现象主要来自标签复用，不是泳道越界。**

#93 最近 30 条段落涉及 62 个标签，其中挂 1 个版块 8 个、2 个版块 26 个、3 个版块 28 个。同一事件标签被同时挂到「生成式 AI 与大模型厂商」「全球科技巨头动态」「开发者工具与开源生态」，因此别版块出现同类新闻未必是本泳道抢的。

**观察 4：向量距离在这条泳道上无法区分「该留」与「该甩」。**

| 段落 | 标签数 | 最近标签 d | 段到质心 d | 判定 |
|---|---:|---:|---:|---|
| DeepSeek Harness 框架解析 | 1–3 | 0.060 | 0.032 | 应留 |
| DeepSeek 编码智能体 + Harness 插件 | 2–6 | 0.069 | 0.054 | 应留 |
| Qoder + Spring AI 模块 | 6–18 | 0.099 | 0.083 | 应甩 |
| Codex Remote / T3 Code | 3–9 | 0.136 | 0.091 | 应甩 |
| 泛 AI 工具动态 | 8–24 | 0.108 | 0.072 | 应甩 |

分离度只有 0.02–0.03，而入场阈值是 0.18。**这不是调阈值能解决的问题。**

**观察 5：标签文字主体占比的分离度大一个数量级。**

| 段落 | 标签数 | 提到 DeepSeek/Harness 的标签 | 占比 |
|---|---:|---:|---:|
| DeepSeek Harness 框架解析 | 1 | 1 | 100% |
| DeepSeek 编码智能体 + Harness | 2 | 2 | 100% |
| DeepSeek super-agent + harness | 2 | 1 | 50% |
| 泛 AI 工具动态 | 8 | 2 | 25% |
| Qoder + Spring AI | 6 | 1 | 17% |
| Codex Remote / T3 Code | 3 | 0 | 0% |

**观察 6：实体表当前无法承担主体判定。**

`entity_registry` 已有 `DeepSeek`、`DeepSeek Harness` 两个实体，但近 30 天 4576 个候选标签中只有 116 个带实体提及（2.5%）。用它做主体判定等于对 97.5% 的内容判不可判。

### 第二轮调研（2026-12-04）——修正前一轮判断

**观察 7：α 不是有效旋钮。**

17 条泳道的 α 扫描（窗口 30 条，加权方式与库内质心逐位对齐验证：manual 泳道重算差 0.0002–0.006）：

| 类型 | 例 | α=0 / 0.25 / 0.5 | α=0.75 | α=1.0 |
|---|---|---|---|---|
| manual（首义=选中集均值） | #2888 / #93 / #2687 / #2887 | 三者差异 <0.001，L1 踢出数恒为 0 | 同样为 0 | 仍在 0–1 段 |
| auto（首义=单条 section 原向量） | #32 / #89 / #94 / #81 / #80 / #90 | 几乎不可区分 | +0–1 段 | **78–97% 全池段落越 0.18，窗口内 30/30 被踢出** |

结论：`α ∈ {0, 0.25, 0.5}` 之间对 L1 判定没有任何差异；断点只在 α=1.0。manual 泳道上的 α 混合在数学上已是恒等映射（首义↔窗口均值 0.0019–0.024）。**调 α 得不到想要的边界收紧效果。**

**观察 8：首义在两处规则的取值范围不一致。**

建泳道时的候选池是整版块的（`GetComposeCandidates` 只按 board + 时间窗 + embedding 过滤，`daily_report_manual_topic.go:293-310`），用户创建时可以挑任何同版块段落；但重设首义时 `loadAnchorSectionVectors` 用 `not_in_topic` 把范围收缩为「当前归属本话题的段落」。同一个语义动作，两处规则不同。

**观察 9：主体证据的数据地基目前不成立（关键阻塞）。**

全局口径（三通道，8413 段，2026-12-04 测）：

| 标签解析通道 | 引用 / 存活 | 悬空率 |
|---|---|---|
| `cluster_tag_ids → topic_tags` | 19964 / 1620 | 91.9% |
| `threads.tag_ids → topic_tags` | 24507 / 2798 | 88.6% |
| `threads.related_article_ids → article_topic_tags` | 8413 段 / 825 段 | 90.2% |
| 三通道段级并集 | 8413 段 / 1032 段 | **87.7% 零标签** |

近 30 天：2379 段中 811 段可解析（34.1%）；≤ 7 天：99.7%（607/609）。

> 分母口径：前几轮引用的「1499 引用 / 60%」与「42%（188/445）」是**版块 3030 的 30–45 天切片**，不是全局值，验收时不得用错分母。

先前那几张「主体占比 100% / 17% / 0%」的表是在**存活标签**上算的，判别力看着好，但 87.7% 的段落根本没有可解析标签，指标判不了它们。而 `#2888` 的 15 条段里有 5 条（9559/9270/9186/9110/8623）就是零标签，标题全含 DeepSeek——别名表救不回来，它们的标签 id 压根不存在。

**观察 12：悬空是 EdgeGC 的设计后果，不是脏数据。**

因果链（全部代码事实）：文章超 `feeds.max_articles` → 置 `archived=true`（`reader/service/feed_service.go:324/:385`，现 81540/83910 = 97.2%）→ 每小时 `EdgeGC` 删除「7 天前 + 已归档」的边（`tagmanagement/service/core/edge_gc.go:88/:112`，保留期 `DefaultTagEdgeRetentionDays=7`）→ `CleanupOrphanedTags` 硬删无边标签（`:122` → `article_tagger.go:538-562`）→ 子表 `ON DELETE CASCADE` 连带清向量/挂载 → 日报快照 `cluster_tag_ids` 是裸 id 数组，无 FK、无 label、无钩子（只在手工 rebucket 重写）。

数据断点与 `edge_gc.go:88` 的午夜截止线逐日吻合：11-26 报告可解析 14.9% → 11-27 报告 100%。

已排除：写入遗漏（存活引用 1595 对 label 与 `topic_tags.label` 100% 一致）、id 重建（id 单调稳定，无 TRUNCATE/DROP 迁移）、读侧格式不匹配（`cluster_tag_ids` 存的就是 `topic_tags.id`，跨表命中检验 `article_topic_tags.id` 仅0.09%）。

**结论：历史 id 不可回填**——`>7` 天的边已被 GC 删光，备份 dump 抽查 32/32 个 id 也不在，`merged_into_id` 全 NULL 无映射。而**首义与质心只使用段落向量**（`aggregateEmbeddings` / `ComputeTopicCentroid` 均不读标签），所以悬空**不影响首义计算**，只影响「历史段落的主体证据」与「老日报的标签展示」。因此本 change 不修历史数据、不加快照列，只做观测（见 D9）。

**观察 10：现有约束当前零拦截，`#93` 的术语选错。**

库内 5 条约束**全部是 `mode='preferred'`**，而 `laneConstraintAnchors` 直接跳过非 required（`daily_report_constraint.go:243`）。所以「写 DeepSeek → harness 消失」不能归因于约束门禁，成因待查。另外 `#93` 配的 term 是 `模型发布`，而标签实际写法是「智谱发布 GLM-5.4 模型」「GLM-5.4 发布」，字面命中仅 3/30 段。

**观察 11：别名表是小增量，向量兜底精度极低。**

近 90 天：字面 `deepseek/深度求索/dsh` 命中 127 段；加别名只多 5 段（+4.1%）。用「到约束锚距离 <0.35」兜底会引入 712 个非字面标签（精确率约 6%），且 `DeepInfer`（真·DeepSeek 产物，0.2719）排在 `Claude-skills`(0.2182)、`Gemini`(0.2745) 之后。`deepseek` 与 `深度求索` 两种字面之间也不存在可切的分界（字面组中位数 0.269，非字面组 p2 = 0.292）。

## Goals / Non-Goals

**Goals:**

- 把「这条新闻讲的是谁」变成泳道归属的显式证据，而不是从向量距离里猜。
- 让首义重新成为身份定义，而不是历史命中的镜像。
- 让「命中了但不是本泳道的新闻」有明确落点，不再出现内容整段消失。
- 为每类证据定出可测口径，使后续实现可以按数字验收。

**Non-Goals:**

- 不枚举反例/禁词清单：泳道边界靠正例原型与主体证据表达，不靠穷举排斥项。
- 不建实体抽取/回填管线，也不依赖 `entity_mentions` 覆盖率提升。
- 不引入打分层或排序层——归属仍是准入判定，不是打分排序。
- 不重画版块挂载规则（`semantic-board` 的多锚点加权与排他不在本 change 范围）。

## Decisions

### D1. 首义与质心的作用域分离

- **结论**：首义只表达泳道身份（人工可显式修改并留痕），质心只用于匹配与诊断；自动学习不得扩大泳道身份边界，边界变更只能由显式人工操作触发。α 不作为边界收紧的旋钮使用，保持当前默认值直到 D10 解决首义语义不一致。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:ComputeTopicCentroid`
- **取舍**：靠调 α 收紧边界——否，实测 α∈{0, 0.25, 0.5} 对 L1 判定零差异（断点仅在 α=1.0，且那会把 auto 泳道 78–97% 段落踢出）；保留现状双向混合但不改首义来源——否，manual 泳道上混合已是恒等映射（首义↔窗口均值 0.0019–0.024），「有界漂移」实际退化为无界自学习。

### D2. 首义样本池从「本话题成员」放开到「同版块段落」

- **结论**：首义仍由用户手动选段落，候选池统一为「同版块段落」，建泳道与重设首义使用同一规则；保留「同版块 + 有 embedding + 同维」校验，取消 `not_in_topic`。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:loadAnchorSectionVectors`
- **取舍**：维持现状（建泳道时可选全版块、重设首义时只能选本话题成员）——否，同一个语义动作两套规则不是设计取舍而是前后不一致（观察 8）；彻底放开到跨版块——否，首义跨版块等于用别版块的定义污染本版块边界。

### D3. 归属需要主体证据，与向量距离并列

- **结论**：段落归属需同时判定两类证据：向量距离（是否够近）与标签文字主体占比（是否在讲这个主体）。主体占比为 0 的段落不得锚定该泳道，即使向量距离很近。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_lane.go:assembleLaneGroups`
- **取舍**：只收紧向量阈值（0.18 下调）——否，实测两类段落只差 0.02–0.03，收紧会把合法内容一起误伤；改用实体表——否，覆盖率 2.5%。

### D4. 段落级复核取代「标签级买票、段级整段使用」

- **结论**：段落获得 `MatchedTopicID` 后，须按该段落自身的距离与主体证据再复核一次；不通过的段落退回新的显示位，而不是沿用标签级的命中结论直接落库。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_assignment.go:planTopicAssignments`
- **取舍**：维持现状（`MatchedTopicID != nil` 即 `anchor_hit`，段落距离只写诊断）——否，实测 24 标签的泛工具段靠 1 个 d=0.108 的标签整段进场。

### D5. 主体证据的前置条件是标签数据完整性

- **结论**：主体证据的判定对象是「生产判定通道能解析出的有效标签集」（`threads.related_article_ids → article_topic_tags`，与 `ResolveSectionValidTagIDs` 同口径），并以「可判定 / 不可判定」区分零标签段落；别名表只作小增量（近 90 天 +4%），不得使用向量距离兑底别名。**但在这之前必须先修掉标签 id 悬空（见 D9），否则 62% 的段落不可判定。**
- **落点**：`backend-go/internal/topicgraph/service/daily_report_constraint.go:laneConstraintAnchors`
- **取舍**：直接用 `cluster_tag_ids` 当判定集——否，该字段 91.9% 的 id 在 `topic_tags` 里不存在，用它判定等于对大部分段落算出一个假的「主体占比 0%」；用实体表——否，覆盖率 2.5%；用距离 <0.35 兑底别名——否，精确率约 6%。

### D6. 约束违例不得让内容消失

- **结论**：约束不满足导致不锚定时，经泳道召回通道进入的内容须回落到「版块通道归属 / 其他泳道 / 新建 candidate」之一；系统不得在无落点的情况下直接丢弃，也不得在有替代落点时把内容静默降级为不可见。**这条与现有红线（泳道召回标签判 new 必须丢弃）冲突，属本 change 要修改的口径。用户已于 2026-12-04 明确认可改此红线。**
- **落点**：`backend-go/internal/topicgraph/service/daily_report_lane.go:downgradeLaneGroupToNew`
- **取舍**：维持现有「召回标签判 new 直接丢弃」——否，用户实测 Harness 内容整段消失且界面无任何提示，无从判断是「没抓到」还是「被约束挡掉」。

### D7. `preferred` 语义定为「不拦截 + 同距仲裁 + L2 提示」

- **结论**：`preferred` 不参与拦截，在两条泳道距离接近时作为仲裁因素让带偏好的泳道优先，同时保留 L2 提示词中的作用；对外表述写清「偏好：不拦截，距离接近时优先」。
- **落点**：`openspec/specs/topic-lane-constraint/spec.md`
- **取舍**：做成真正加权/打分层——否，整条链路是阈值二分门、无排序层，加权重需要重塑分桶；改叫「提示」放弃偏好能力——否，用户明确需要表达「优先，但别把别的挡掉」。

### D8. 跨版块召回保留通道，但边界判定前置
- **结论**：泳道召回通道继续允许召回未挂本版块的标签（这是发现新内容的能力来源），但未挂载标签的排他判定不能默认放行：需按「该标签是否已挂其他版块且本版块无任何挂载证据」区分，并对这类标签叠加主体证据门槛。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_lane_recall.go:recallLaneCandidates`
- **取舍**：直接封死跨版块召回（只召回本版块挂载标签）——否，会让「本版块还没挂载但确实属于本泳道」的新内容永远进不来，回到「版块挂载决定一切」的老问题。

### D9. 标签悬空只做观测，不回填历史、不加快照列

- **结论**：悬空的成因是 EdgeGC 的 7 天边回收 + 孤儿标签硬删（`design.md` 观察 12）。首义与质心不读标签，故悬空不影响首义；影响面仅为「历史段落的主体证据」与「老日报的标签展示」。本 change **不修历史数据、不加快照列**，只做两件事：① 把 `ResolveSectionValidTagIDs` 接进实际判定路径（当前零生产调用方）；② 把「写入时悬空率」与「≤7 天零标签率」写进 `daily_report` 任务已有的 `last_execution_result`，不推送、不建表。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_constraint_repository.go:ResolveSectionValidTagIDs`
- **取舍**：标签身份快照化（新增 `cluster_tags` 列 + 回填 label，段级可用标签 10.4% → 93.1%）——否，当前不需要用历史数据，回填只为「拿历史扫阈值」与「老日报显示」服务，收益不抵一次写库；pin 被引用标签阻止 GC（方案 B）——否，与 `article-retention` 语义直接冲突、embedding 容量长期增长，且救不回已丢历史。若日后需要用历史数据扫阈值，再单独开 change 做快照列。

### D10. 首义语义在 auto / manual 两类泳道上统一

- **结论**：auto 候选泳道转正时，首义不得直接沿用「生成它的那一条 section 原向量」，需与 manual 同口径（选中集均值）或明确标定为「单样本首义」并在质心混合时区别对待；在此之前 α 不可解释，不得用 α 调边界。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_assignment.go`
- **取舍**：两类泳道各自定义、文档里写清楚——否，α=1 时 auto 泳道 78–97% 段落越线、manual 泳道零变化，同一个参数在两处含义完全不同，无法对外解释。

### D11. 主体术语用词必须对齐标签实际词汇

- **结论**：泳道主体词不得直接用自然语言短语（如 `模型发布`），需落到标签体系实际使用的词形或别名上；配置时就地给出「当前窗口命中 N 段」的反饋，命中过低时提示换词。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_constraint.go:ReplaceTopicLaneConstraints`
- **取舍**：保留自由文本术语、靠用户自己踩坑——否，`#93` 配 `模型发布` 后字面命中仅 3/30 段，用户看到的是「约束没用」而不是「词选错了」。

### D12. 修正工作面从三栏改为两栏，左栏功能重新分配

- **结论**：删除修正工作面左栏（380px），工作面改为「画布主区 + 右栏 300px」。分配：成员清单与「已移出 + 加回」→ 右栏；首义勾选与只读旁证 → 挑选弹窗；首义提交 → 画布底部常驻操作条（全仓唯一调用点 `requestAnchorApply` 需新宿主）；辅助标签 → 顶部条按钮 + 弹窗。
- **落点**：`front/app/features/tags/components/console/BoardComposeOverlay.vue`
- **取舍**：保留左栏只把首义搬进弹窗——否，用户明确表示左栏难交互，局部改解决不了信息架构问题；把成员多选也塞进弹窗——否，撞 `interaction.md:41` P4（多选须保留列表上下文），且会让「泳道里现在有谁」变成要开关弹窗才能看。

### D13. 左栏删除需同步重写 lane-correction-surface 契约

- **结论**：`lane-correction-surface` 现有条款中「三栏 / 五块 / 左栏」相关约定（含「SHALL NOT 用一个弹窗同时承载看清选了哪些节点与重设定义面」与约 40 处「左栏」表述）都需随本 change 重写，不得让实现与规范背离；同时按 `layout.md:218` 重置 `ui-approval`。
- **落点**：`openspec/specs/lane-correction-surface/spec.md`
- **取舍**：保留旧条款另加例外登记——否，旧条款同时「禁止弹窗承载两件事」又「要求左栏承载」，例外登记会让规范自相矛盾。

### D14. 两层准入的边界：段级「不可判定放行」不豁免组级与约束层

- **结论**：零标签段落在**段级主体判定**上放行（state=indeterminate），但同簇组级复核仍按该组**可判定标签**聚合；组整体不通过时，该段随组一并被拒。理由：若让「不可判定」豁免组级，等于给整组开后门——只要组里有一段标签被回收，整组绕过主体门禁。
- **落点**：`repository/daily_report_subject_evidence.go:reviewLaneGroups`（组聚合只看 tag ID，零标签段无 tag 贡献）
- **取舍**：不把零标签段从组里摘出来单独判定——那会换成「同簇结论不一致」，与 2.4 的组级复核目的相反。

### D15. `lane_tier` 只记召回层级，落点由 `landing` 记

- **结论**：经 other_lane / board_channel 回落的段落，`lane_tier` 保留原召回层级（如 `l3_new`），最终落点写在 `lane_membership_evidence.landing`。两者本就回答不同问题（怎么被召回的 / 最后落在哪里），SHALL NOT 为了一致性把 `lane_tier` 回写成落点值。
- **落点**：`repository/daily_report_assignment.go`（`laneTier: sec.LaneTier`）、`lane_membership_evidence`
- **取舍**：读侧若把 `lane_tier` 当落点展示会误导——界面以 `landing` 为准，这条约束写入 6.x 文档。

## Risks / Trade-offs

- **[关键词式主体证据会漏召中文别称与型号前缀]** → 别名表随泳道维护 + 不可判放行 + 用占比而非存在性；上线前在真实数据上扫阈值。
- **[段级复核会让更多内容落到新叙事，日报看起来变碎]** → 落点是新的显示位而非丢弃；新叙事仍走 candidate 累积机制，用户可转正。
- **[首义样本池放开后，用户可能选到远处段落导致泳道骤变]** → 首义变更已有留痕表 `topic_anchor_overrides`，可回滚；样本池放开只影响人工操作，不影响自动流程。
- **[D6 改动触到现有红线]** → 先在 spec 层确认口径，再按 change 隔离实现；未确认前不实现。
- **[主体词配置把负担转给用户]** → 未配置主体词的泳道行为完全不变（开关式启用），不给存量泳道带来回归。

## Migration Plan

1. 口径定稿后先做只读巡检：对存量泳道跑一遍「向量命中但主体占比为 0」的清单，确认影响面与误伤率（不动数据）。
2. 主体词/别名若需要持久化，再评估存储位置（沿用 `board_persistent_topic_constraints` 还是新增列），该决策留给实现 change。
3. 质心公式调整后按现成入口 `POST /api/daily-reports/recompute-topic-centroids` 重算存量质心。
4. 回滚：α、阈值、主体词开关均可运行时回退；首义与质心变更均可由留痕表回滚。

## Open Questions

- 主体占比阈值的具体取值：已决定做成可配置参数（默认值待实现时在真实数据上扫定，候选区间 0.4–0.6），不影响契约与任务拆分。
- 存量泳道是否要给默认建议主体词：**已决定不做**。未配置主体词的泳道保持「证据不启用、行为不变」，避免自动误配把存量泳道的归属带偏。
- 段落标题是否作为独立加权证据：**已决定不加权**，仅作弱证据通道，不得单独构成主体成立（见 `lane-membership-evidence` 对应 scenario）。

### D16. 主体证据判定改为「命中即成立」，比例降级为诊断（2026-12-05 生产实测修正）

- **背景**：2.x 实现按「命中标签数 / 有效标签数 ≥ 阈值(0.4)」判成立。2026-12-05 配置 #2888 主体词后重跑实测暴露两个对称错误：
  - 一条带 4 个 DeepSeek 主体标签的段（DeepSeek Harness / DeepSeek-V4.1-Flash / DSH 自主完成 LLM Wiki 安装）因共 10 个标签只得 ratio=0.2 → 被拒；
  - 两条只有 1 个悬空标签的泛 AI 内容因「不可判定」放行 → 进了同一泳道。
  - 结果：该进的被拒、不该进的被放，正是用户最初两个抱怨的同一根因。
- **结论**：`established` 判据改为「命中 ≥1 个主体词标签」。`ratio` 照算、照落库，但只作诊断：低于配置阈值时标 `diluted=true` 提示「命中被无关标签稀释」，不改变结论。阈值因此不再决定归属，仅用于诊断标记。
- **落点**：`repository/daily_report_subject_evidence.go:evaluateLaneSubject`（段级与组级共用同一判定）、`laneSubjectEvidence.Diluted`。
- **边界**：零命中仍判 `not_established` 并拒绝；不可判定（空标签集 / 全跨向量空间）仍放行；未配主体词的泳道行为不变。
- **取舍**：不调阈值、不加权重、不改分组链路——阈值调参只能缓解某个具体语料，不解决「标签越多越容易被拒」的结构问题。

### D17. 偏好仲裁的选段盲区：「不知道是啥」不能赢仲裁，也不能从别人手里抢内容（2026-12-05 生产实测修正）

- **背景**：`sectionsWithLaneSubject` 决定「哪些段落要解析标签」，只看主泳道与 `LaneFallback` 两个来源，不看 `LanePreferredHits`；而 `arbitratePrimaryWithPreferred` 恰恰只凭 `LanePreferredHits` 就能把段落推进一个配了主体词的泳道。两条口径不重叠，标签在闸门之间掉了：段落被推进 2888 后用空标签算主体证据，落库 `no_valid_tags`（不可判定）→ 放行。生产实例 report 1740 / section 10361，主泳道 502（无主体词）被推进 2888（有主体词「DeepSeek」）。反事实验证：把标签 318341/318342 喂进去，同一段判回 502。
- **影响面**：近 7 天 `no_valid_tags` 共 1 段，交叉校验 100% 属本 bug，真无标签 0 段。今天 2 次仲裁、2 次都推进了「该段从未参与解析」的泳道。
- **结论（两道独立的闸）**：
  1. 选段补来源——`LanePreferredHits` 命中的泳道只要配了主体词，该段就纳入标签解析；
  2. 仲裁收紧——挑战者必须「范围通过 **且** 主体 `established`」才能赢，`indeterminate`（`no_valid_tags` / `subject_not_configured` / `cross_vector_space`）与 `not_established` 一律不得成为把段落送进陌生泳道的背书，与 `alternateLane` 口径对齐。
- **边界（明确不修）**：主泳道**自己**命中偏好时走函数开头的提前返回，不进准入检查。即「没配主体词的泳道作为主泳道时照常保留自己的内容」（如 report 1733 的 2645「以色列」，`subject_not_configured` 仍保留，只多一条仲裁留痕）。这是对的：本条修的是「把内容推到**陌生**泳道」，不是「主泳道保留自己命中偏好的内容」；动主路径的提前返回会影响所有泳道的正常归属。
- **可观测性**：仲裁路径原先零日志（snapshot 不带 `Landing`，`logLaneLanding` 直接 return）。现只要有 `Tiebreak` 就发 `daily_report_lane_preferred_tiebreak`（Info，带 board_id / report_date / section_id / winner_topic_id / loser_topic_id / 两个距离 / preferred_terms）。
- **落点**：`repository/daily_report_subject_evidence.go:sectionsWithLaneSubject`、`repository/daily_report_lane_fallback.go:arbitratePrimaryWithPreferred` / `logLaneLanding`；测试 `repository/daily_report_preferred_subject_test.go`。
- **实测**：修复后重跑 3030，section 10361 回到 502、无仲裁记录；带 4 个 DeepSeek 标签的段进 2888（`established + diluted`，距离 0.093）；仲裁日志 0 条。
- **遗留（另开 change）**：单条 preferred 无参照物时约束覆盖退化为绝对上限 0.55，「AI 图标设计」到「DeepSeek」余弦距离 0.30 也判命中。本条修复后它不再能把内容推进陌生泳道，但仍影响主泳道仲裁留痕与约束覆盖判定，需拿真实数据标定——已另开 `tighten-single-preferred-constraint`。
