## 1. 拆档

- [x] 1.1 新增 `.pi/agents/code-review.md`（原 A/B/D 三段：制品 + 代码 + 跨模块），frontmatter 钉 `model: zai-coding-cn/glm-5.4` / `thinking: max` / `tools: read, grep, find, ls, bash, write`
- [x] 1.2 新增 `.pi/agents/ui-review.md`（原 C 段 + 设计质量四项 + 原型契约对照），同一模型钉死、不开 codemode；prompt 写明「截图/浏览器归 `impl-light`，本档只读证据」
- [x] 1.3 删除 `.pi/agents/change-review.md`

## 2. 同步引用

- [x] 2.1 `ui-design-gate` 白名单：`UI_DISPATCH_ALLOWED_AGENTS` 换入 `code-review` / `ui-review`，注释口径改为「带 shell + 报告用 write」，smoke 的 B10/E1c/E5/E6 同步
- [x] 2.2 `.pi/model-chains.json`：`review` 数组拆成 `code-review` / `ui-review` 两条（同序）
- [x] 2.3 `.pi/settings.json`：`agentOverrides` 的 `change-review` 键换成两档（死配置，仅保持可读）
- [x] 2.4 `scripts/harness/harness-retro.sh` 的 review 分类改 `typ LIKE '%review%'`；smoke 补 `code-review` / `ui-review` 两行 + `impl-light` 反例，断言 `review_disp == 4`
- [x] 2.5 注释级引用：`router-discipline.ts`、`ui-design-gate.ts` 头部注释、`.agents/skills/harness-facts/SKILL.md` 的 `ui-dispatch-allowed` 说明

## 3. 文档

- [x] 3.1 `AGENTS.md`：判断密集档段 + 角色档表（审查两行）+ 通用档段落
- [x] 3.2 `docs/reference/开发执行规范.md`：角色表、brief 最小集、分工判据表、档位选择、分档策略（顺带清掉写死的模型名）
- [x] 3.3 `docs/reference/harness/pi-extensions.md`：角色档段与白名单名单
- [x] 3.4 `openspec/changes/split-review-tiers/tasks.md` 文档节声明 `<!-- doc-impact: none(理由) -->`；`bash scripts/harness/doc-impact.sh verify openspec/changes/split-review-tiers` 通过
- [x] 3.5 本 change 无关的并发脏文件（本会话早前 `rework-home-map-content-first` 的 `front/app/features/home/**` 被 edit.map 累积带入归属）用 `doc-impact-excuse: flow=…` 显式豁免，理由写在 tasks 内联注释
<!-- doc-impact: none(档位定义与门禁白名单；harness 文档已更新 docs/reference/harness/pi-extensions.md + AGENTS.md，无 flow/api/database 影响) -->
<!-- doc-impact-excuse: flow=本会话早前（04:26-04:41 UTC）在 rework-home-map-content-first 下改的 front/app/features/home/** 被 edit.map 累积带入本 change 归属；与档位拆分无关 -->

## 4. 测试

- [x] 4.1 `node .pi/extensions/tests/ui-design-gate.smoke.cjs`（先 esbuild `.uig.cjs`/`.uige.cjs`）149 项全绿
- [x] 4.2 `bash scripts/harness/harness-retro.smoke.sh` 133 项全绿（新增新档名分类断言）
- [x] 4.3 grep 零活引用：`change-review` 仅存于历史（`openspec/changes/archive/**`、`events.db`、`docs/research/**`、`.pi/subagents/**` 历史 brief/排程）

## 5. 验证

- [x] 5.1 `openspec validate split-review-tiers --strict` 无 error
- [x] 5.2 `bash .pi/extensions/tests/run-smoke.sh` 全绿（2026-12-06 复跑：constraint-injection + harness 全家桶；tree load 抖动时单跑受影响 smoke）
- [x] 5.3 `bash scripts/harness/check-standards.sh` 本 change 相关零失败（唯一 FAIL 为 `align-feed-delete-button` 的既有 doc-impact，与本 change 无关）
- [x] 5.4 `bash scripts/harness/review-trace.sh openspec/changes/split-review-tiers` 退出码 0（review.md 建账 + 7 条修复已处置）
