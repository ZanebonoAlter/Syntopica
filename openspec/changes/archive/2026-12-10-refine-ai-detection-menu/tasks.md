## 1. 菜单项文案与互斥渲染 → G1,G2

- [x] 1.1 `front/app/features/articles/components/ArticleStatusMenu.vue`：把「交由模型重新判定」文案改为「判定是否AI生成」，同步更新组件 props 里 `manualRecheckLoading` 的注释说明（语义不变，仍是交回模型判）——验证：`grep -n "交由模型重新判定" front/app/features/articles/components/ArticleStatusMenu.vue` 无输出
- [x] 1.2 `front/app/features/articles/components/ArticleStatusMenu.vue`：新增判定状态计算属性（复用 `front/app/utils/aiDetection.ts` 的 `isAiSuspect`，输入 `props.article?.aiDetectionStatus`），人工标记项按状态互斥渲染——判定状态为 `suspect` 时只渲染「取消疑似 AI 标记」（点击发 `manual-ai-detection` `not_ai`、图标 `mdi:check-circle-outline`），其余状态（`unknown` / `not_ai` / 文章未就绪）只渲染「标记为疑似 AI 生成」（点击发 `manual-ai-detection` `suspect`、图标 `mdi:robot-outline`）；两项 SHALL NOT 同时出现——验证：在 `front/` 下执行 `pnpm test:unit app/features/articles/components/ArticleStatusMenu.test.ts --maxWorkers=2` 零失败（确认选中 1 个文件、28 条用例，不只看退出码）
- [x] 1.3 `front/app/features/articles/components/ArticleStatusMenu.test.ts`：既有检测相关用例改写为互斥口径，并补齐覆盖——四态表（`unknown` / `suspect` / `not_ai` / 文章未就绪）逐态断言「该出现的出现、另一半不出现」且模型判定项恒存在 1 项、同实例随 `aiDetectionStatus` 写回即时换项（不靠重挂载，防止计算属性退化成一次性读取）、模型判定入口文案与点击只发 `recheck-ai-detection`——验证：同 1.2 命令零失败

## 2. Review → G1,G2

- [x] 2.1 派 `code-review` 子线程审本 change 制品与实现，结论写进 `openspec/changes/refine-ai-detection-menu/review.md`（`### R-<N> <日期>【High|Medium|Low】<标题>` + 状态行；零发现写「审毕无发现」声明行）——验证：`bash scripts/harness/review-trace.sh openspec/changes/refine-ai-detection-menu` 退出码 0

## 3. 测试 → G1,G2

- [x] 3.1 前端门禁（受影响范围）：在 `front/` 下执行 `pnpm lint` 零错误、`pnpm exec nuxi typecheck` 零错误、`pnpm test:unit app/features/articles/components/ArticleStatusMenu.test.ts --maxWorkers=2` 零失败——验证：三条命令实测输出均无失败项
- [x] 3.2 前端构建：`cd front && pnpm build` 成功产出静态产物——验证：构建命令退出码 0

## 4. 文档 → G1,G2

<!-- doc-impact: flow -->

- [x] 4.1 `docs/reference/flow/reading.md`：更新「阅读页右侧文章主体」约束里「更多操作」⋯ 菜单的描述——补上疑似 AI 判定菜单组的两项（人工标记项按判定状态互斥二选一：疑似 AI 生成 → 「取消疑似 AI 标记」，其余 → 「标记为疑似 AI 生成」；模型判定入口文案「判定是否AI生成」），并修正「固定四项」为按现状的完整枚举——验证：`grep -n "判定是否AI生成" docs/reference/flow/reading.md` 命中
- [x] 4.2 归档后在 `docs/reference/flow/reading.md` 尾部「变更溯源」表追加一行，指向本 change 的 archive 目录——验证：`bash scripts/harness/check-standards.sh` E 段零失败
- [x] 4.3 `docs/reference/api/articles.md` 与 `docs/reference/flow/content-enrichment.md` 不改：本次只改前端呈现，后端接口与判定入队语义零变化（`POST /api/articles/:article_id/ai-detection/recheck` 的行为与 `ai_detection_enabled` 闸门口径均未变）——验证：git diff 中这两个文件零改动

## 5. 验证 → G1,G2

- [x] 5.1 `cd front && pnpm lint` — 期望：零错误零告警阻断
- [x] 5.2 `cd front && pnpm exec nuxi typecheck` — 期望：零类型错误
- [x] 5.3 在 `front/` 下 `pnpm test:unit app/features/articles/components/ArticleStatusMenu.test.ts --maxWorkers=2` — 期望：选中 1 个文件、全部用例通过、零失败
- [x] 5.4 `cd front && pnpm build` — 期望：构建成功
- [x] 5.5 `bash scripts/harness/doc-impact.sh verify openspec/changes/refine-ai-detection-menu` — 期望：零失败
- [x] 5.6 `bash scripts/harness/check-standards.sh --change refine-ai-detection-menu` — 期望：A–G 段零失败
- [x] 5.7 `bash scripts/harness/review-trace.sh openspec/changes/refine-ai-detection-menu` — 期望：退出码 0
