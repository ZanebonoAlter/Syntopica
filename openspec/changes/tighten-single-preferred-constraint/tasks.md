## 1. 标定（只读，先于一切实现）

- [ ] 1.1 只读采样：对全库每条 `preferred` 约束，取本版块近 30 天标签，算每个标签到约束锚的余弦距离，输出分布报告（`openspec/changes/tighten-single-preferred-constraint/calibration.md`）；验证方式为报告含采样窗、每约束的命中/未命中距离分布、样本量
- [ ] 1.2 人工标注一组「属于该主体 / 不属于」的标签，判断两个分布是否可分；验证方式为报告给出可分点或明确写「不可分」

## 2. 实现（方案由 1.2 决定，三选一）

- [ ] 2.1 按选定方案修改 `judgeLaneConstraintAnchor` 的 `len(peers) == 0` 分支；验证方式为单测覆盖「0.30 距离不命中」「近距离命中」「多约束路径逐字不变」
- [ ] 2.2 若采用独立上限：新增 `ai_settings` 键 `persistent_topic_constraint_single_max_distance`，loader 缺省回退标定值；验证方式为配置加载单测
- [ ] 2.3 若采用字面命中：复用 `matchesLaneSubject` 规则，直接读约束 term 与 `subject_aliases`；验证方式为单测覆盖大小写、别名、无主体词配置的泳道

## 3. 验证与文档

- [ ] 3.1 `cd backend-go && golangci-lint run ./internal/topicgraph/... && go vet ./internal/topicgraph/... && go test -count=1 ./internal/topicgraph/service ./internal/topicgraph/repository`
- [ ] 3.2 用 board 3030 / 泳道 #2888 重跑当日日报，确认「AI 图标设计」类标签不再命中 `DeepSeek`；验证方式为 `lane_membership_evidence` 无该标签的 preferred 命中
- [ ] 3.3 更新 `docs/reference/flow/daily-report.md` 红线 74 的单约束口径与 `docs/reference/flow/topic-graph.md` 变更溯源；`bash scripts/harness/doc-impact.sh verify openspec/changes/tighten-single-preferred-constraint`
- [ ] 3.4 `openspec validate tighten-single-preferred-constraint --strict` 无 error
