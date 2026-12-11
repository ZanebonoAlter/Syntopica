<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- intent: pinned -->

## Why

`change-review` 一个档塞了两类判据：代码/制品正确性（对照 spec 找「写了但没生效」）和 UI 验收（四态、交互、双视口、设计质量四项）。两类判据的读法不同，派发时只能靠 brief 每次重申「这次只审哪半」，模型容易串味：审代码时被设计质感分走注意力，审 UI 时又去挑 SQL 边界。

拆成两档后，每档的 prompt 只留一类判据，brief 也只剩「审什么对象」，不用再解释范围。代价是多一个档名要维护（门禁白名单、降级链、文档各一处）。

## What Changes

- 新增 `code-review` 档：change 制品（proposal / specs / tasks 对照 openspec 规范）+ 代码实现（重点抓「写了但没生效」）+ 跨模块一致性
- 新增 `ui-review` 档：UI 验收（四态 / 交互 / 危险操作 / 双视口）+ 设计质量四项（设计质感 / 原创性 / 工艺细节 / 功能可用性）+ 原型契约对照
  - 实机截图与浏览器操作**不归 ui-review**：由主线程派 `impl-light` 产出证据，ui-review 只读证据（截图文件）并核对条目，缺证据写「缺实机证据」
- 删除 `change-review` 档（`git rm .pi/agents/change-review.md`），历史派发与账本记录不动
- 同步引用：`ui-design-gate` 白名单、`.pi/model-chains.json`、`.pi/settings.json`、`harness-retro` 的 review 分类、档位引用文档三段
- 不改：review 报告格式（`### R-<N> ... - **状态**：`）、`review-trace` / spec-gate 判据、`ui-design` 原型档、`impl-*` 三档

## Impact

- Affected specs: `subagent-roles`、`subagent-model-routing`、`stage-agent-routing`、`ui-design-workflow`
- Affected code: `.pi/agents/`、`.pi/extensions/lib/ui-design-gate.ts`（白名单常量）、`.pi/extensions/tests/ui-design-gate.smoke.cjs`、`scripts/harness/harness-retro.sh`（分类口径）
- Affected config: `.pi/model-chains.json`、`.pi/settings.json`
- 用户可见变化：Subagents 页多出两个档、少一个档；`/subagent` 派发时 `change-review` 不再可用
- 旧数据：历史 `subagent.dispatch.type=change-review` 行保留，`harness-retro` 分类同时认新旧档名
