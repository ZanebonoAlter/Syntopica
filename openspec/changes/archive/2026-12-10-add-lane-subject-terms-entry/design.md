<!-- quant-claims: none -->

## Context

动机见 `proposal.md`「Why」。下面只放决定做法的事实，细则与行号见 `explore-findings.md`（前半是主体词入口，末尾「并入」一节是单条约束字面命中）。本 change 由两个 change 合并而成（2026-12-10 用户拍板），两件事共用同一块代码：泳道的约束与主体词配置。

**后端接口（现成的部分）**

- `GET /topics/:id/constraints` 回 `constraints` + `subject_terms` + `subject_aliases`，不带反馈；`PUT` 同路由：`constraints` 是**全量覆盖、缺省即清空**（handler 里是非指针切片），`subject_terms` / `subject_aliases` 是指针——缺省不动、出现即整列替换、`[]` 即清空。校验：trim、去空、忽略大小写去重、单条 ≤100 字、单列 ≤30 个；与约束同事务。`term_feedback` 只在 PUT 响应里（`hit_sections / decidable_sections / hit_rate(可为空) / state(ok|low|undecidable) / hint / window / terms[]`），`hint` 后端已给中文原文。
- 手动建泳道 `POST /semantic-boards/:id/persistent-topics/manual` 现在只收 `{label, section_ids, constraints}`，主体词列不写（API 文档写明是「本期限制」）。话题 JSON 不透出主体词两列，只能从 constraints 接口读。
- 现成可复用件：`ValidateLaneSubjectTermsInput`、`replaceTopicSubjectTermsTx(tx, topicID, subject)`（已经是事务内写法）。

**单条可比约束为什么拦不住**（2026-12-09 只读标定，样本 = 各版块全部带向量的有效标签，按「标签文字是否含约束词」分组，值 = 标签到约束锚的余弦距离）：

| 约束锚 | 含约束词的标签 p10–p90 | 其余标签 p10–p90 | 距离 < 0.25 的无关标签 |
| --- | --- | --- | --- |
| DeepSeek（#2888，tag 锚） | 0.09–0.23（39 个） | 0.26–0.40（1169 个） | ≈ 一成 |
| DeepSeek Harness（#2888，tag 锚） | 0.04–0.13（8 个） | 0.19–0.32（1200 个） | ≈ 0 |
| 模型发布（#93，泛词 term 锚） | 0.30–0.34（8 个） | 0.33–0.43（1428 个） | 两组完全重叠 |

版块内 100% 的标签到任一约束锚都在默认上限 0.55 以内，所以单条 required 对任何带标签的小节都判「满足」；单标签一成的误放行（0.25 档）意味着一段十几二十个标签基本必漏；泛词锚两组压根分不开。向量距离在「没有参照锚」时给不出有判别力的阈值。

**判定链现状**

- 判定核心是纯函数：`EvaluateLaneConstraintCoverage` → `judgeLaneConstraintAnchor`，无 peers 分支只看 `max_distance`（默认 0.55）；`LanePreferredHit` 走同一个 judge。
- 生产入口只有 4 个，全在 service：`laneGroupConstraintCoverage`（唯一包装，被 `ApplyLaneConstraintGate`、L2 复裁复检、`prepareLaneFallbacks` 使用）、`buildLaneConstraintStatusBlock`（L2 提示词，内部再判一次）、`lanePreferredHitTopics`（写 `section.LanePreferredHits`）、`LoadLaneConstraintOption`（唯一加载点）。
- 判定输入 `LaneLabelVector` 只有 TagID / Model / Vector，**没有标签文本**；加载时要求「有 semantic 向量 + 标签存活 + 有文章边」。两个闸门入口手里都有 `tagByID`（带 `Label`）但没往下传；`buildLaneConstraintStatusBlock` 只有组内首个标签的 label。
- 现成字面规则在 repository：`laneSubjectPatterns`（主体词 lower+trim，主体词非空才追加别名）、`matchesLaneSubject`（lower 后 `strings.Contains`）。约束短词已经在 `ComputeLaneTermHitFeedback` 里按这条规则算命中率，所以「约束词按字面判」不是新口径。两者未导出，导入方向是 service → repository。

**前端现状**

- `api/dailyReports.ts` 的两个函数把 `subject_terms` / `term_feedback` 全丢了，也没有类型；`client.ts` 不做 snake→camel 归一，必须按 snake 读（现有 `normalizeLaneConstraint` 读 camel 是既存 bug，别照抄）。
- 修正工作面的数据流在 `useLaneCorrection.ts`：`loadConstraints` 入基线与草稿，`submitChange` 是唯一写入口，每项变更一次 PUT；transport 把 `term_feedback` 丢了。弹窗 `LaneConstraintDialog.vue` 是纯受控视图。
- 新建泳道的面板 `LaneConstraintScope.vue` 恒为草稿态、没有 topic id，上游 `useLaneCompose.save()` → `createManualLane(boardId, label, ids, constraints)`；建话题成功即 `emit('saved')` + 关窗。所以「建完再补一次 PUT」不可靠：补写失败留下「有泳道无主体词」，反馈也没地方显示。
- 把约束叫「主体词」的文案只有一处：`LaneConstraintScope.vue` 的输入框占位。tooltip 必须用 `AppTooltip`（规范禁用原生 `title`）；spec「产品界面不承载解说性长句」点名 tooltip 是合规承载方式。泳道约束界面只有「必须 / 偏好」两个模式标签，没有解释判定方式的文案。
- 守卫：`primitives-contract.test.ts` 只数裸控件与 z-index，`title=` 不计，基线不用动；但新增控件不能是裸 `<button>`。

**约束**：有两条及以上可比约束时的相对偏好路径必须逐字不变；不改主体词匹配规则；新建面板不展示反馈（没有 topic id 就算不出）；无 schema、无配置键。

## Goals / Non-Goals

**Goals:**

- 主体词 / 别名在两个入口都配得出：修正工作面弹窗（保存后看反馈）、新建泳道面板（随建泳道一次写入）。
- 三样东西的口径在界面上说得清，且不写常驻长句。
- 保存主体词不会把已有约束洗掉。
- 单条可比约束给出明确的覆盖 / 未覆盖结论：required 真拦，preferred 命中面收窄。
- 字面判定看本组全部有效标签的文本，不被「有没有向量」绑架；多约束路径的输出与现状逐字一致，并用测试锁住。

**Non-Goals:**

- 不做「打开弹窗即显示当前命中率」（反馈只在写路径返回）。
- 不把 `PUT` 的 `constraints` 改成缺省不动（后端口径不动，前端整集带上即可）。
- 不顺手替换行内既有的原生 `:title="row.anchorHint"`（它不是可访问名，不在规范禁止范围内）。
- 不做主体词自动生成，不动多条约束的「且」与相对偏好。
- 不给约束单独配别名（沿用泳道主体词别名，且只跟随同名的约束词）；不引入占比门槛；不靠调紧距离阈值。
- 不处理「约束锚向量读不出来」的脏行（写入路径已校验，现状丢弃）。
- 不往 `lane_membership_evidence` 写约束闸结论，不改 L2 提示词的偏好术语栏。

## 核心逻辑（伪代码）

### 一、主体词入口：关键数据结构

```
# front/app/api/dailyReports.ts（按 snake_case 读）
LaneSubjectTerms = { subject_terms: string[]; subject_aliases: string[] }
LaneTermFeedback = { hit_sections; decidable_sections; hit_rate: number | null;
                     state: 'ok' | 'low' | 'undecidable'; hint?: string; window; terms: TermFeedbackItem[] }
getTopicLaneConstraints(id)            -> ApiResponse<LaneSubjectTerms & { constraints }>
putTopicLaneConstraints(id, constraints, subject?: LaneSubjectTerms)
                                       -> ApiResponse<LaneSubjectTerms & { constraints; term_feedback }>

# front/app/features/tags/composables/useLaneCorrection.ts
subjectBaseline: LaneSubjectTerms | null     # 与约束基线一起就绪；null = 禁止保存
subjectDraft:    LaneSubjectTerms
subjectFeedback: LaneTermFeedback | null     # 最近一次成功 PUT 的反馈
草稿项 += { kind: 'subject-term', action: 'add' | 'remove', list: 'terms' | 'aliases', value }

# 后端
CreateManualTopicWithConstraints(boardID, label, sectionIDs, constraints, subject *LaneSubjectTermsInput)
```

### 二、主体词入口：主流程

```
loadConstraints(topicId):
    res = GET
    constraintBaseline = res.constraints ?? []; subjectBaseline = res.subject_* ?? []   # 旧响应缺字段按 []
    draft = baseline 的副本; subjectFeedback = null

addSubjectTerm(list, value) / removeSubjectTerm(list, value):
    v = trim(value)
    校验: 空 / 长度 > 100 / 该列 > 30 / 忽略大小写与已有词重复 → 失败: 输入框下内联提示, return（不发请求）
    subjectDraft[list] = subjectBaseline[list] ± v; push 草稿项（标未保存）; 「保存 · N」+1

save():
    逐个草稿项 submitChange:
        kind == 'constraint'   → PUT(constraints = 目标整集)                              # 现状
        kind == 'subject-term' → PUT(constraints = constraintBaseline 整集,                 # 必须整集带上
                                     subject_terms, subject_aliases)
                              成功: subjectBaseline = 本次提交值
                              失败: 该项保留在草稿并标错, 基线与反馈不变
    任一 PUT 成功且有 term_feedback → subjectFeedback = 它

render(dialog):
    行 = 基线叠草稿; 别名行带「别名」小标
    行徽标 = feedback.terms 中 source ∈ {subject, alias} 的项:
             ok → 命中 N 段; low → 命中率低（tooltip = hint）; undecidable → 暂无法评估
    汇总行 = feedback.decidable == 0 → 暂无法评估; 否则 命中 X / 可判定 Y 段

createLane(新建面板):
    subjectDraft 由面板经 update:draftSubjectTerms 上报
    save() → POST manual(label, section_ids, constraints, subject_terms, subject_aliases)   # 一次请求
    成功 → 关窗（现状）; 失败 → 面板与草稿保留, 内联提示; 不发第二次请求
```

### 三、主体词入口：失败与边界分支

- **GET 失败**：基线为 null，禁止保存（现状口径，主体词同样适用）。
- **旧 mock / 旧响应没有 `subject_*`**：按 `[]` 处理，不报错、不清空（不打包就不发这两列）。
- **保存顺序**：主体词项与约束项谁先谁后不影响终态——每次 PUT 都带完整约束集。
- **反馈的时效**：反馈对应「最近一次成功保存」之后的配置；随后再改草稿时反馈不清空，直到下一次保存成功覆盖。
- **新建被拒**（主体词非法 400 / 网络 503）：话题、约束、主体词都不落库，面板保留草稿。
- **部署顺序**：前端先于后端上线时，建泳道请求里的主体词会被旧后端忽略（Go 绑定默认忽略未知字段）——上线时后端先生效。

### 四、单条可比约束按字面命中：数据结构

```
# repository（新增导出；规则复用 laneSubjectPatterns / matchesLaneSubject，不复制逻辑）
LaneTermLiteralPatterns(topic BoardPersistentTopic, term string) -> []string
MatchesLaneTermLiteral(text string, patterns []string) -> bool

# service
laneGroupJudgement = {                    # 一个 lane group 的判定输入（两轨）
    Topic   BoardPersistentTopic            # 主体词 / 别名，给字面写法用
    Vectors []LaneLabelVector               # 向量轨：取数与过滤同现状
    Texts   []string                        # 文本轨：本组全部有效标签的 label
}
laneConstraintAnchor = { term, vec, model, margin, maxDistance, hasMaxDistance,
                        literal []string }  # literal 由 Topic + Term 生成
EvaluateLaneConstraintCoverage(in, constraints, cfg) -> LaneConstraintCoverage
LanePreferredHit(in, constraints, cfg) -> (hit bool, terms []string)
```

### 五、单条可比约束按字面命中：判定流程

```
judge(anchor, peers, in):
    if peers 为空:                                   # 字面轨（新）
        for text in in.Texts:
            if MatchesLaneTermLiteral(text, anchor.literal): return 被覆盖
        return 未覆盖
    for label in in.Vectors:                         # 向量轨（与现状逐字一致）
        if label 不可比(无向量 / 模型或维度不同): skipped = true; continue
        d = dist(label, anchor)
        if anchor.hasMaxDistance and d >= anchor.maxDistance: continue
        if 对所有 peer 都有 d + anchor.margin < dist(label, peer): return 被覆盖
    if 一个可比标签都没有: return 不可判
    return 未覆盖

coverage(in, constraints, cfg):
    if in.Vectors 为空 and in.Texts 为空: return 满足      # 无标签：跳过检查
    anchors = 有可用向量的 required 约束 → 归一（literal = LaneTermLiteralPatterns(Topic, Term)）
    if anchors 为空: return 满足（话题确有 required 行则不可判）
    for a in anchors:
        peers = 其它同向量空间的 required 锚
        verdict[a] = judge(a, peers, in)
    全被覆盖 → 满足；任一未覆盖 → 违反；否则 → 不可判

laneGroupTexts(tagIDs, tagByID):                     # 三个入口共用
    texts = [tagByID[id].Label for id in tagIDs if id in tagByID]   # 不按有无向量过滤
    if tagIDs 非空 and texts 为空: Warn(daily_report_lane_constraint_labels_missing)
    return texts
```

### 六、单条可比约束按字面命中：失败与边界分支

- **两轨皆空**（本组既无可比向量也无标签文本）：跳过约束检查，不判违反（现状口径）。
- **本组有 tagID 但文本一条都取不到**：记 Warn `daily_report_lane_constraint_labels_missing`，按不可判放行——数据缺口不变成误拦，也不静默。
- **无向量 / 跨向量空间的标签**：不进向量轨（相对偏好路径照旧跳过它），文字仍在文本轨。
- **多条 required 分属不同向量空间**：每条都没有 peers，各自走字面轨，全部要覆盖。
- **单条 required 字面未命中**：记 Info `daily_report_lane_constraint_literal_miss`（preferred 不记），结论违反 → 降 L2 约束复裁。
- **锚向量读不出（脏行）**：现状丢弃不变；话题只剩这一条时等同「无锚」，走满足 / 不可判（现状行为，不在本 change 处理）。

## Decisions

### D1. 主体词是「词」不是「标签」：纯文本输入 + 类型切换

- **结论**：主体词与别名共用一个纯文本输入、「主体词 / 别名」切换与「添加」（回车等同添加），列表合并显示、别名行加小标；不复用约束项那套标签搜索下拉。
- **落点**：`front/app/features/tags/components/console/LaneConstraintDialog.vue`
- **取舍**：被否「复用约束的标签搜索 combobox」——别名可以是「dsh」这类不是标签的写法，搜索联想会把人带向「必须选个标签」；那套同名 / 直接创建语义是为约束锚服务的，套在主体词上是两套语义并存。

### D2. 两列进同一份草稿、同一个「保存」；PUT 永远带完整约束集

- **结论**：主体词 / 别名与约束同基线、同草稿、同 `submitChange` 写入口；主体词草稿项的 PUT 固定带上当前完整约束基线。
- **落点**：`front/app/features/tags/composables/useLaneCorrection.ts`
- **取舍**：被否「主体词单独一个保存按钮」——撞「草稿与显式保存」的单一写入口（`useLaneCorrection.test.ts` 已锁定）；被否「主体词单独 PUT 且不带 constraints」——接口对 `constraints` 是全量覆盖、缺省即清空，会把约束洗掉。

### D3. 反馈只在保存后展示，逐行徽标 + 汇总行，文案用后端 `hint` 原文

- **结论**：每次保存成功后用响应里的 `term_feedback` 刷新；`decidable = 0` 显示「暂无法评估」，不显示 0%。
- **落点**：Scenario「无可判定段落时显示暂无法评估」
- **取舍**：被否「打开弹窗即显示当前命中率」——反馈只在写路径返回，要做得发一次等价 PUT（带写副作用）或加后端端点，都超出本 change。

### D4. 建泳道接口收主体词，同事务写入

- **结论**：`POST /persistent-topics/manual` 新增可选 `subject_terms` / `subject_aliases`，复用同一校验与事务内写法；任一非法整单拒绝。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_manual_topic.go:CreateManualTopicWithConstraints`
- **取舍**：被否「建完泳道再补一次 PUT」——建话题成功即关窗，补写失败留下「有泳道无主体词」的半成品且无处显示反馈；被否「新建面板不提供入口」——每条新泳道都要多走一步，正是这次混淆的来源之一。

### D5. tooltip 用 `AppTooltip`，四条文案钉死

- **结论**：「必须」「偏好」「主体词」「别名」的说明走 `AppTooltip`，文案按 `ui-design.md` D2，不写常驻句。
- **落点**：`front/app/components/common/AppTooltip.vue`
- **取舍**：被否「原生 `title`」——规范禁用，键盘与触屏也够不着；被否「常驻说明句」——撞 spec「产品界面不承载解说性长句」。

### D6. 入口改名「辅助标签与主体词」，徽标计入主体词与别名

- **结论**：右栏动作区按钮与新建面板块头改名，徽标 = 约束条数 + 主体词数 + 别名数。
- **落点**：`front/app/features/tags/components/console/BoardComposeOverlay.vue`
- **取舍**：被否「保留『辅助标签』原名 + 只靠 tooltip 指路」——主体词藏在名不副实的入口后面，不悬停就发现不了，这正是这次混淆的来源。

### D7. 前端 API 层补类型，按 snake_case 读

- **结论**：`dailyReports.ts` 新增 `LaneSubjectTerms` / `LaneTermFeedback`，两个函数透出主体词与反馈；响应一律按 snake_case 字段读。
- **落点**：`front/app/api/dailyReports.ts`
- **取舍**：被否「照 `normalizeLaneConstraint` 读 camel」——`client.ts` 不做归一，那条路运行时恒为 undefined，是既存 bug。

### D8. 「constraints 缺省即清空」的风险由前端兜住

- **结论**：不改后端口径；前端每次保存主体词都整集带约束，并用用例锁住。
- **落点**：Scenario「保存主体词时带上完整约束集」
- **取舍**：被否「把 `constraints` 也改成缺省不动」——会让同一路由两套缺省语义，且旧调用方依赖「空数组即清空」，不在本 change 动。

### D9. 无参照锚一律字面命中，不设距离阈值

- **结论**：约束在自身向量空间内没有其它约束锚可比时，「被覆盖」⟺ 本组有效标签里存在至少一个标签文字（大小写不敏感的子串包含）含该约束词的字面写法；`margin`、`max_distance` 与标签向量都不参与。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_constraint.go:judgeLaneConstraintAnchor`
- **取舍**：被否「独立紧上限」（前身 change 的方案 B）——标定显示 0.25 仍放行约一成无关标签，一段十几二十个标签基本必漏；被否「相对质心等价」（方案 A）——同样没有可分点，还依赖质心；被否「字面 + 占比」——2026-12-05 用户已否比例口径（带 4 个主体标签的真 Harness 段落只占 20% 会被误拦）。

### D10. 判定输入拆两轨：向量轨原样，文本轨新增

- **结论**：判定输入改为「话题 + 向量轨 + 文本轨」。向量轨就是现状的 `[]LaneLabelVector`，取数与过滤一字不动；文本轨是本组全部有效标签的 label，在三个入口由 `tagByID` 按 group tagIDs 现场组装，不查库、不按有无向量过滤，无向量标签只进文本轨。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_lane.go:laneGroupConstraintCoverage`
- **取舍**：被否「给 `LaneLabelVector` 加 Label、让加载器把无向量标签也返回」——无向量标签一旦进向量轨会把 `skippedCrossSpace` 置真，多约束路径的「违反」会翻成「不可判放行」，破坏逐字不变；被否「复用 `loadLaneSubjectTags`」——它按 sectionID 取、是 repository 内部类型，而闸门在 lane group 级，口径对不上。

### D11. 字面写法 = 约束词 + 同名主体词的别名；匹配器在 repository 导出复用

- **结论**：约束词 lower+trim 后作为 pattern；当话题配了主体词且约束词（忽略大小写）是其中之一时，追加话题的主体词别名（同样 lower+trim）。匹配 = lower(text) 对每个 pattern 做 `strings.Contains`。repository 新增两个导出小函数（生成 patterns、判断命中），内部直接走现有 `laneSubjectPatterns` / `matchesLaneSubject` 的规则，service 不复制逻辑。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_subject_evidence.go:laneSubjectPatterns`
- **取舍**：被否「只认约束词本身」——2026-12-07 的真 DSH 段落（标签 `DSH` / `dsh-market-pro`，无 `DeepSeek` 字面）会被 required「DeepSeek」误拦，而多条约束表达不了同义（相对偏好要求锚彼此可分）；被否「别名对所有约束无条件生效」——主体词的别名不是别的约束词的同义词（主体「以色列」的别名「内塔尼亚胡」不该满足 required「黎巴嫩」）；被否「在 service 里重写 5 行匹配」——两处规则会漂移。

### D12. preferred 同口径；早退看两轨；L2 偏好术语栏不动

- **结论**：`LanePreferredHit` 的无 peers 分支同样按字面命中；`lanePreferredHitTopics` 的早退由「没有向量」改成「两轨都为空」。`buildLaneConstraintStatusBlock` 里偏好术语栏继续无条件列出全部 preferred 词（它是泳道配置的静态说明，spec 场景要求列出）。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_lane_fallback.go:lanePreferredHitTopics`
- **取舍**：被否「preferred 保留距离口径」——同一个 judge 两套语义，且「每个小节都命中」让仲裁输入与主体标签解析失真；被否「偏好术语栏只列命中词」——改变 L2 提示词契约，超出本 change。

### D13. 边界：两轨皆空才跳过；有标签却取不到文本按不可判放行并告警

- **结论**：本组既无可比向量也无标签文本 → 跳过约束检查（现状口径）。本组有 tagID 但一个标签文本都取不到 → 记一条 Warn 并按不可判放行（数据缺口不该变成误拦，但不能静默）。单条 required 字面未命中 → 记一条 Info（含 board / report / topic_id / 约束词 / 组内标签数 / 标签文本截断），preferred 不记。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_lane.go:ApplyLaneConstraintGate`
- **取舍**：被否「取不到文本一律判违反」——上游一个小缺口会变成大面积误拦；被否「静默放行不记日志」——2026-12-09 的困惑正是「没生效」和「没命中」分不开。

### D14. 多约束路径「逐字不变」靠回归用例锁定

- **结论**：有 peers 时的相对偏好、margin、绝对上限、跨空间跳过、混合空间不可判，现有用例一条不改断言；另加一条「文本轨里多出一个不在向量轨的标签」的用例，断言多约束结论与没有该标签时一致。
- **落点**：tasks.md 1.3
- **取舍**：被否「只靠代码审阅」——`skippedCrossSpace` 这类标志位最容易被输入变化悄悄翻转，必须有断言。

### D15. 红线与文档随口径同步

- **结论**：`topic-graph.md` 红线 26 现句「MUST NOT 退化为单一绝对距离」改为「有可比约束锚时用相对偏好；单条可比约束时按标签文字字面命中，不读距离 / margin / max_distance，不依赖向量」；两份 flow 的变更溯源表各补一行；API 文档约束一节补一句单约束口径、建泳道接口补主体词字段。
- **落点**：`docs/reference/flow/topic-graph.md`
- **取舍**：无备选：红线 26 与新实现直接矛盾，不改会误导后续 change。

## Risks / Trade-offs

- [弹窗多了一组表单，`md` 档会挤] → 行列表用既有 `scroll-thin` 滚动，主体词与别名合并成一个列表；只加两个区头、一行反馈。
- [测试守卫]：常量文案节点计数（`toBe(8)`）与 15 处 `dialog.get('input')` 都会红 → 限定 `data-testid` 选择器，计数按新增的区头与汇总行调整并在用例里写明理由。
- [徽标语义变了]（原来只数约束）→ 回执与 tooltip 里把「约束 / 主体词 / 别名」分清楚；变更溯源写明。
- [前端先于后端上线，新建时填的主体词被旧后端静默忽略] → 上线顺序后端先；完工汇报写明。
- [收紧后单 required 泳道内容变少（#2888 最明显）] → 预期行为；别名兜住同义写法；`literal_miss` 日志可逐段核对被拦的是谁。
- [子串匹配对很短的别名会误命中（如别名 `ai`）] → 沿用主体词已在用的同一条规则，用户在主体词上已见过同样行为；别名下限校验不在本 change。
- [行内 `margin` / `max_distance` 对单约束不再生效] → 2026-12-05 核实全库 0 条显式设置过这两列；文档写明。
- [今天的三段稀释内容（如「Gemini 生图站 + DeepSeek 修硬盘」）仍会留在 #2888] → 字面命中只管「有没有这个词」，不管纯度；稀释段继续带「已稀释」标记供回看（12-05 口径）。
- [别的会话同时在改 `topicgraph/service`] → 动手前后跑 `bash scripts/harness/concurrency-status.sh add-lane-subject-terms-entry`。

## Migration Plan

- 无 schema 变更、无数据迁移、无新配置键。后端先上线（判定口径 + 新增可选字段，旧前端不传照旧），前端随后铺盘；重启后端后下一份日报即按新口径判定。
- 回滚：回退两端提交即可；已写入的主体词列是既有数据，不受影响；历史报告不回填。
