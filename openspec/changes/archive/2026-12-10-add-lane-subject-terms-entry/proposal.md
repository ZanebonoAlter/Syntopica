<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: daily-report, topic-graph -->
<!-- intent: pinned -->
<!-- diagrams: full(两件事都要看图才不混：主体词有两条写入路径，保存接口对约束是「不传就清空」，哪条路带什么得画出来；约束闸门多了一条「只有一条约束就走字面」的分叉，还有取不到标签文本时的放行分支，光看文字容易把「有参照锚」和「没参照锚」两条路的输入搞混) -->

## Why

两件事都出在泳道的「辅助标签」上，根子是同一块配置在界面上说不清、后端单条约束拦不住。

**主体词配不出来。** 后端早就有「主体词 / 别名」：标签文字含任一主体词才算这条泳道的内容，多个词之间是「或」，落点时机械复核、不调 LLM。保存接口也支持，但**前端从来没有编辑入口**。相反，「辅助标签」面板的输入框占位写着「输入主体词」，用户在那里输的词落库成的是**约束**（必须 / 偏好，多条之间是「且」）。#2888 真正起作用的主体词是调试时走接口写进去的，界面上看不见也改不了。三样东西——主体词（或）、必须（且）、偏好（裁判）——在界面上没有任何说明。

**单条「必须」形同虚设。** 话题只有一条可比约束时，没有参照锚，判定退化成「标签到锚的余弦距离 < 0.55 即满足」。2026-12-09 只读标定（四个版块、6 个约束锚）：版块内 **100% 的标签**到任一约束锚都在 0.55 以内，所以单条 required 对任何带标签的小节都判「满足」。#2888 当天 00:10 把 `DeepSeek` 改成 required，21:03 生成的日报照旧全放行——界面上配了硬门，实际什么都没拦。同一分支也给 preferred 喂「命中」，使单条 preferred 对每个小节都命中。前身 `tighten-single-preferred-constraint` 想靠标定后定阈值，标定结论是距离口径在单约束下不可用（实体型锚 0.25 仍放行约一成无关标签，泛词锚两组完全重叠），已放弃删除（commit a85d5eb2）。

## What Changes

- **主体词 / 别名有了编辑入口**：泳道修正工作面的「辅助标签」弹窗里新增「主体词」区（纯文本输入 + 「主体词 / 别名」切换 + 添加；列表可移除），和约束走同一份草稿、同一个「保存」；保存后展示后端返回的命中率反馈（逐词状态 + 汇总）。
- **新建泳道时可同时填主体词 / 别名**：建泳道接口新增两个可选字段，与约束同一事务写入、同一套校验。建泳道时不展示反馈（反馈在修正工作面保存时给）。
- **口径说明进 tooltip**：「必须」「偏好」「主体词」「别名」各有悬停说明（用 `AppTooltip`）；输入框占位不再把约束叫「主体词」。
- **入口改名**：右栏动作区按钮与新建面板块头由「辅助标签」改为「辅助标签与主体词」，徽标计数 = 约束条数 + 主体词数 + 别名数。
- **单条可比约束改字面命中**：某条约束在自身向量空间内没有其它约束锚可比时，覆盖判定不再看距离，改为「本组有效标签里至少一个的文字含该约束词」（大小写不敏感的子串包含）。约束词同时是话题主体词时，话题的主体词别名算作同一约束的字面写法（如 `DeepSeek` 的 `深度求索` / `dsh`）。required 与 preferred 共用这一判定；字面判定看本组全部有效标签的文本，不依赖向量。
- **多约束路径逐字不变**：有两条及以上可比约束时仍是相对偏好（`margin` + `max_distance`），行内覆写照旧生效；单约束路径不再使用 `margin` / `max_distance`。
- **不改**：多条约束的「且」与向量相对偏好口径；主体词的匹配规则；约束录入的数据模型；话题生命周期；L2 提示词里的「偏好术语」栏。

## Capabilities

### Modified Capabilities

- `lane-correction-surface`：「辅助标签约束弹窗的入口与草稿保存」的入口名称与计数口径；另新增三条 Requirement——主体词 / 别名编辑与命中率反馈、口径 tooltip、新建泳道面板的主体词表单。
- `topic-lane-constraint`：新增「单条可比约束按字面命中判定」；「约束覆盖判定语义」并入单条约束的字面口径，「约束判定对不可判情况一律放行」把单约束从「不可判、按绝对上限放行」改为「可判、按字面给出结论」；「手动建泳道可同时创建约束」增加可选的主体词 / 别名同事务写入。

## Impact

- 后端（均在 `backend-go/internal/topicgraph/`）：
  - 判定：`service/daily_report_constraint.go`（`judgeLaneConstraintAnchor` 的无 peers 分支、锚归一带字面写法、`EvaluateLaneConstraintCoverage` / `LanePreferredHit` 的输入新增标签文本轨）、`service/daily_report_lane.go` 与 `service/daily_report_lane_fallback.go`（三个入口把本组标签文本传下去，去掉「没有向量就不判 preferred」的早退）、`repository/daily_report_subject_evidence.go`（导出字面匹配的两个小函数供 service 复用，规则不变）。
  - 建泳道：`POST /api/semantic-boards/:id/persistent-topics/manual` 请求体新增可选 `subject_terms` / `subject_aliases`（handler、service、`CreateManualTopicWithConstraints`，复用 `ValidateLaneSubjectTermsInput` 与 `replaceTopicSubjectTermsTx`）。
- 前端：`api/dailyReports.ts`（类型与两个函数透出主体词与反馈）、`api/persistentTopics.ts`（`createManualLane` 扩参）、`useLaneCorrection.ts`（主体词基线 / 草稿 / 提交 / 反馈）、`useLaneCompose.ts`（新建提交）、`LaneConstraintDialog.vue`、`LaneConstraintScope.vue`、`BoardComposeOverlay.vue`（按钮文字与计数）。
- 测试：后端 `topicgraph/service`、`topicgraph/repository`（作废的单约束距离用例改写为字面用例，多约束用例一条不改）；前端 `LaneConstraintDialog.test.ts`（常量文案节点计数、`get('input')` 唯一性）、`LaneConstraintScope.test.ts`、`BoardComposeOverlay.correction.test.ts`（mock 形状、按钮文案、回执文案）、`useLaneCorrection.test.ts`、`useInlineCompose.test.ts`、`dailyReports.test.ts`。
- 数据：无 schema 变更、无迁移、无新配置键；判定在读侧，部署后下一份日报即生效，历史报告不回填。
- 文档：`docs/reference/api/daily-reports.md`（建泳道接口、主体词入口、单约束口径）、`docs/reference/flow/topic-graph.md`（红线 26 改写）、两份 flow 的变更溯源。

## 方案对比与确认（complex 档）

判定口径的备选、标定证据与否决理由见 `design.md` D9–D11（被否：独立紧上限、相对质心等价、字面 + 占比、只认约束词本身）；写入路径的备选见 D2 / D4。用户已在对话中确认方向（字面命中、建泳道时一起填、后端 + 前端完整改），标定数据即验证依据，不另做代码原型。
