# refine-ai-detection-menu · Review

同一篇文章内，两条菜单文案和互斥逻辑符合契约。实测发现一个宿主旧问题：人工操作没回完就切到另一篇，旧响应会把当前文章和菜单状态一起覆盖。

### R-1 2026-12-10【Medium】切换文章后旧人工标记响应会覆盖新文章
- **状态**：已驳回（本轮不修：该写回缺陷早于本 diff 存在，影响抓取/总结/打标/翻译等全部手动操作的写回路径，属宿主层修复；本 change 范围限定菜单呈现，宿主层修复另立 change 承接，待用户确认后开）
- **位置**：`front/app/features/articles/composables/useArticleContentView.ts:270`、`:399`；`front/app/features/shell/components/FeedLayoutShell.vue:702`
- **问题**：请求发给文章 A，但成功响应按 `await` 之后的 `props.article` 写回；切到文章 B 后，B 的 ID、内容和菜单状态会被 A 的响应覆盖。
- **证据**：用真实 composable、模拟 API 延迟实测：从 `A/101/suspect` 发起取消，切到 `B/202/unknown` 后才返回 A 的成功响应；预期宿主仍为 `B/202/unknown`，实际 `mergedArticle` 变为 `A/101/not_ai`。阅读页传入 `selectedArticle`，切篇不按文章 ID 重建该宿主。无切篇时写回 `not_ai/manual` 正常。
- **建议**：在发请求前记录文章 ID；响应只更新对应文章，切篇后的当前详情、错误位和请求状态不得被旧请求覆盖。补一条延迟响应＋切篇测试。宿主问题在本 diff 前已存在，由主线程决定并入修复还是另立回归。

### R-2 2026-12-10【Medium】用例拦不住菜单一直保留初始判定状态
- **状态**：已修复（测试补同实例切换用例：`unknown → suspect → not_ai` 逐次断言换项；反证已实测——把 `isSuspect` 改成 `ref` 一次性读取后该用例失败、其余 27 条仍绿）
- **位置**：`openspec/changes/refine-ai-detection-menu/design.md:89`；`front/app/features/articles/components/ArticleStatusMenu.test.ts:506`
- **问题**：四态用例分别新挂载，没有验证设计承诺的「同一菜单收到人工判定写回后立即换项」。
- **证据**：把 `ArticleStatusMenu.vue:102` 的判定计算仅在测试转译内改为一次性读取初始值，原有 27 个用例仍全绿。对未改动的实现增加内存探针，同一实例 `unknown → suspect → not_ai` 能正确切换；当前实现正常，缺的是永久回归用例。
- **建议**：对同一挂载实例更新 `article.aiDetectionStatus`，断言每次更新后的正确项出现、另一项消失，不靠重挂载。

### R-3 2026-12-10【Medium】疑似态丢掉模型判定入口时原测试仍全绿
- **状态**：已修复（四态表新增断言：模型判定项在四种判定状态下各出现 1 次；另断言人工项点击不发 `recheck-ai-detection`、模型项点击不发 `manual-ai-detection`）
- **位置**：`openspec/changes/refine-ai-detection-menu/specs/ai-generated-article-detection/spec.md:7`、`:13`、`:19`；`front/app/features/articles/components/ArticleStatusMenu.test.ts:506`、`:547`
- **问题**：三条判定状态 Scenario 都要求同时呈现模型判定项，但四态表只断言了人工项，模型入口的单独用例仅用默认 `unknown`。
- **证据**：只在 Vitest 转译内移除 `suspect` 状态的「判定是否AI生成」，27 个用例仍全绿。当前实现没有这个漏项。
- **建议**：在四态表按菜单项精确文本断言「判定是否AI生成」各出现一次，并保留人工项的正反断言；点击模型项时断言只发送一次无参数的 `recheck-ai-detection`，不发送人工标记事件。

### R-4 2026-12-10【Medium】验收命令的路径前缀导致 Vitest 没有选中测试
- **状态**：已修复（tasks.md 1.2 / 3.1 / 5.3 统一改为「在 `front/` 下执行 `pnpm test:unit app/features/... --maxWorkers=2`」，并写明确认选中 1 个文件）
- **位置**：`openspec/changes/refine-ai-detection-menu/tasks.md:4`、`:13`、`:28`
- **问题**：任务 3.1 和 5.3 已在 `front` 下运行，过滤路径却保留了 `front/`；任务 1.2 也未声明执行目录，仓库根没有 `package.json`。
- **证据**：从 `front` 运行带 `front/app/…` 的过滤命令，实测 `No test files found, exiting with code 1`；同一环境改为 `app/…` 后执行 1 个文件、27 条全过。两次均用 `--maxWorkers=2 --no-cache --configLoader runner`。
- **建议**：把 1.2、3.1、5.3 统一写成从 `front` 执行 `pnpm test:unit app/features/articles/components/ArticleStatusMenu.test.ts --maxWorkers=2`，验收确认选中 1 个文件，不只看退出码。

### R-5 2026-12-10【Low】交互台账把已有下拉菜单登记为 command
- **状态**：已修复（`ui-design.md` 互动台账两条 pinned 决策模式改为 `popover`、forbidden 填词表值 `dialog`，互斥/位置/图标约束保留在决策正文）
- **位置**：`openspec/changes/refine-ai-detection-menu/ui-design.md:44`、`:45`；`docs/reference/standard/frontend/interaction.md:32`、`:43`、`:90`
- **问题**：两条 pinned 决策的模式与实际复用的菜单契约不符，`forbidden` 栏也填了非模式枚举，不能按统一词表对账。
- **证据**：UI 制品第 7、27 行写的是触发按钮上的既有 `AppDropdownMenu`，而两条台账填 `command`；P6 强制此类菜单用 `popover`，第 32 行直接列「文章处理状态菜单」为实例。第 90 行要求 `forbidden` 的值来自模式词表。
- **建议**：把台账模式记录为实际的 `popover`，把禁用 `dialog` 写成模式值；保留互斥、位置和图标等约束在决策正文，不改现有交互。

### R-6 2026-12-10【Low】阅读页文档误把常显翻译归进 feed 显隐项
- **状态**：已修复（改为逐项说明：手动抓取 / 生成总结按 feed 能力开关显隐，手动打标看全局 AI 能力，翻译项常显）
- **位置**：`docs/reference/flow/reading.md:234`；`front/app/features/articles/components/ArticleStatusMenu.vue:222`；`front/app/features/articles/components/ArticleContentView.vue:94`
- **问题**：这次把「前三项按 feed 能力开关显隐」改为「前四项」，将翻译卷入 feed 显隐，与同一句「翻译项常显」矛盾。
- **证据**：抓取和总结按 feed 能力开关，打标看 `isAIEnabled`（`front/app/composables/useAI.ts:53`），而翻译项在 `ArticleStatusMenu.vue:252` 无条件加入。新增的疑似 AI 两项描述与正常路径相符。
- **建议**：逐项说明抓取、总结看 feed 开关，手动打标看全局 AI 能力，翻译常显；保留判定组的两项说明。

## 场景对账

实际 delta spec 有 **5** 条 `#### Scenario:`（第 7、13、19、25、30 行）。brief 写了 6 条，未指明第六条；请主线程确认，不把组件空值测试当成 spec 原文的一条。

| Scenario | 核对结果 |
| --- | --- |
| 未判定文章只呈现标记项 | `unknown` 显示标记＋模型项，不显示取消；点标记发 `suspect`。 |
| 已判定疑似 AI 生成只呈现取消项 | `suspect` 显示取消＋模型项，不显示标记；点取消发 `not_ai`。 |
| 已确认非 AI 只呈现标记项 | `not_ai` 显示标记＋模型项，不显示取消；点标记发 `suspect`。 |
| 人工标记项的结论与菜单文案一致 | 模拟成功实测：取消提交 `ai_detection_status: not_ai`、`ai_detection_source: manual`，不切篇时同一文章的 `mergedArticle` 写回相同结论；切篇时见 R-1。 |
| 模型判定入口文案固定 | 菜单精确匹配「判定是否AI生成」。组件点击和宿主 mock 分别实测：点击发出事件，宿主只调用一次 `recheckAIDetection(articleId)`，本地判定字段不变；静态核对 `front/app/api/articles.ts:42` → `backend-go/internal/reader/handler/article_handler.go:692` 的既有 POST 入队路径，未调用真库。 |

四态组件用例覆盖 `unknown`、`suspect`、`not_ai` 与 `article: null`；空值有标记项、无取消项且不抛错，实际阅读页无文章时不挂菜单（`ArticleContentView.vue:142`）。两个人工文案无包含关系，正项按完整菜单项文本查找；内存探针强制两项并存时，四条反面断言均失败。

## 制品、范围与验证

- `openspec validate refine-ai-detection-menu --strict` 通过。proposal 五个头部标记齐；intent 的 G1/G2 与提案、菜单规则一致；minor 四节及两个结构化表齐；design D1–D3 均为「结论／落点／取舍」，两个组件路径及无代码决策承接的 `proposal.md` 均可解析；tasks 的测试／文档／验证尾节齐，命令问题见 R-4。
- 本 change 可归属的代码和流程文档 diff 为 `ArticleStatusMenu.vue`、`ArticleStatusMenu.test.ts`、`docs/reference/flow/reading.md`。判定后端、API、依赖清单和 `iconify-subset.json` 无相关 diff，三枚图标都沿用原有值。工作树另有首页、调度等不相关未提交改动，不归入本 change。
- 定向组件测试 **27/27 通过**。另用未落盘的 Vitest 探针验证同实例切换、模拟 API 写回及反例；未跑 build，未修改代码。

## 目标对账

- G1：到了（「手动操作」组交回模型判定的入口文案为「判定是否AI生成」，`ArticleStatusMenu.test.ts` 断言菜单精确文本命中、点击发出 `recheck-ai-detection`）
- G2：到了（人工标记项按 `aiDetectionStatus` 互斥二选一，四态用例逐态断言另一半不出现；同实例写回切换用例覆盖即时换项）
