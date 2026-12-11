# fix-home-dock-retry-pill · 代码与制品审查

**9 条评审意见已修复。** 真实回包字段、断点与三位数预算、窄卡条件隐藏头像、结构守卫及制品口径均已对齐；R-3 用纯前端合成探针完成 1440 / 1920 / 三位数复验，未点真实重试、未改数据。

### R-1 2026-12-10【High】重试成功提示读错字段，真实请求只会显示兜底文案
- **状态**：已修复
- **修复依据**：`HomeMap.vue` 改读顶层 `response.message`，兜底改为「重试请求已完成，请查看队列结果」；`createQueueApi.ts` 及 `tagQueue.ts` / `embeddingQueue.ts` 的 retry 返回类型改为 `ApiResponse<void>`，两处设置页调用方不读 `data`，无需额外改动。`HomeMap.test.ts` 覆盖不带 `data` 的 5 / 0 顶层文案、缺文案兜底、失败数字不回滚；首页定向测试 297 条全绿。
- **位置**：`front/app/features/home/components/HomeMap.vue:214-226`、`front/app/features/home/components/HomeMap.test.ts:346-350`、`front/app/api/createQueueApi.ts:17-20,38-40`
- **问题**：两个现有 retry 端点都把 `message` 放在响应顶层，`HomeMap` 却读 `data?.message`。实际重排 5 个和实际重排 0 个都会提示「已重试失败任务」；后者尤其容易误导。成功分支在对账前提示一次的位置没有问题，错的是取值。
- **证据**：`backend-go/internal/tagmanagement/handler/tag_queue_handler.go:231-234`、`backend-go/internal/tagmanagement/handler/embedding_queue_handler.go:64-67` 都返回顶层 `message`；`front/app/api/client.ts:73-78` 分开透传 `data.data` 和 `data.message`。离线把真实形状的 200 回包送入实际 API client、队列 API 与 `retryQueue`：两端 `data=undefined`、`message` 分别为「已重试 5 / 0 个失败任务」，实际 toast 均为兜底，随后才对账。单测伪造了 `data.message` 才能通过。`ui-verification/report.md:45-51,63` 未抓到现场 toast，所引代码与单测不能证明原文案；`tasks.md:34` 的 5.4 仍未完成。
- **建议**：直接用 `response.message`；若真缺文案，兜底只说「重试请求已完成，请查看队列结果」，不声称重排了任务。队列 retry 类型改为只承诺顶层信封（如 `ApiResponse<void>`），单测按真实回包覆盖 5、0 和失败；修复后再更新 A-3、完成 5.4。不改后端。

### R-2 2026-12-10【High】149px 断点与列宽预算不能保证卡名完整
- **状态**：已修复
- **修复依据**：断点改 `max-width: 172px`，新增 `compactPill = failed >= 100` 与 `.engine-retry.is-compact .engine-retry__word`；预算守卫与 R-3 实机探针均确认 1920「失败 100」时身份列 83.89px、卡名 `84 == 84`。
- **位置**：`front/app/features/home/components/HomeEngineCard.vue:130-150,170-212`、`openspec/changes/fix-home-dock-retry-pill/specs/home-pipeline-map/spec.md:5,21-31`
- **问题**：`max-width: 149px` 不覆盖契约写的 `149px < 宽度 < 150px`。到了 150px，宽版三列也装不下「失败 5」和完整卡名；1920 下失败数变成三位数仍会截断。身份列是 `minmax(0, 1fr)`，药丸则渲染无位数上限的真实 `queue.failed`。
- **证据**：Scoped CSS 编译后，两处 `:has(.engine-retry)` 选择器同优先级；≤149px 的后置两列确实覆盖宽版，不是级联失效。按 `ui-verification/report.md:73-74` 实量和当前 CSS 离线核算：150px 时身份列约 `150 − 40 − 2×6 − 61.4 = 36.6px`，小于卡名固有宽 `59.41px`；1920 的 `67.09px` 是「失败 5」的结果，换成「失败 100」按实量等宽数字约再减 `14.4px`，只剩 `52.69px`。失败数来自实际终态计数，无一位数限制（`backend-go/internal/tagmanagement/handler/tag_queue_handler.go:39,73-74`）。坞和卡均用比例列，中间和小数宽度可达（`HomeForegroundDock.vue:225,247,254-263`、`HomeDockTagging.vue:44-48`，同组件目录）。以上两个反例未另开浏览器实测；R-2 探针只证实两档的单数字样本。
- **建议**：先为卡名留足固有宽，再让头像或药丸在空间不足时紧凑化，保留真实失败数和可访问名称。把断点写成同一个精确条件；如果要缩小「≥150px 一律显示全称」的适用范围，先对齐契约。补 149 / 149.5 / 150px 和 1920 多位数（含 loading）反例。

### R-3 2026-12-10【Medium】窄卡没有药丸时也隐藏了头像
- **状态**：已修复
- **修复依据**：头像隐藏规则改为 `.engine-head:has(> .engine-retry) .engine-avatar`；1440 探针撤离后真实窄卡头像 computed `display: grid`、40×40px，有药丸时才为 0×0。
- **位置**：`front/app/features/home/components/HomeEngineCard.vue:54-66,130-141,207-211`、`openspec/changes/fix-home-dock-retry-pill/ui-design.md:10,17-21`
- **问题**：契约说失败数为 0 时格头仍是头像 + 卡名/模型；现在两台引擎的窄卡无论有没有重试药丸都不显示头像。
- **证据**：静态核对（未另开浏览器）：按钮有 `queue.failed > 0` 的条件，窄卡内的 `.engine-avatar { display: none }` 却没有 `:has(.engine-retry)` 条件；只有两列覆盖带条件。R-2 撤去探针后只报身份列宽度，未验收这一状态的头像（`ui-verification/report.md:75`）。
- **建议**：只在 `.engine-head:has(> .engine-retry)` 下隐藏头像；补窄卡无药丸时保留原格头的断言或验收。

### R-4 2026-12-10【Medium】结构守卫挡不住两列规则丢失、定位和装饰层回退
- **状态**：已修复
- **修复依据**：守卫精确锁定默认 / 宽版 / 窄版三支列模板，收集全部 `.engine-retry` 规则体禁止 `position/top/right`，保留四层 `pointer-events: none`，锁定 172px 与带头像条件的隐藏规则；预算改为现行 53.4 / 22.2 / 36.6px 内容宽，并覆盖三位数 83.4px ≥ 64px。
- **位置**：`front/app/features/home/components/HomeForegroundDock.test.ts:296-332`
- **问题**：单测只取第一个匹配的规则体，既不看两处 `:has` 的实际列模板，也会遗漏后置覆盖。`height: 24px` 可误匹配 `min-height: 24px`；`display: grid` 又对等价的空白格式过严。
- **证据**：不改工作树，抽出当前测试体并逐个换入内存中的反例。删宽版三列、删窄版两列、追加更具体的药丸绝对定位、追加 `pointer-events: auto`、把 `height` 改回 28px 而保留 `min-height: 24px`，守卫全通过；只把 `display: grid` 写成等价的 `display:grid`，守卫反而失败。现值 `gap: 6px`、`padding: 0 4px` 下，180px / 120px 的两条算式确实得 `66.6px / 83.8px`；问题是没有锁住算式依赖的列模板、最终生效的声明与位数假设。
- **建议**：保留 DOM 父子与点击断言；按选择器和 `@container` 作用域核对两支列模板、相关声明的最终值，精确区分 `height` / `min-height`，不要把空白写法当契约。用上述反例验证守卫会失败，实机负责验证实际命中和截断。

### R-5 2026-12-10【Medium】delta spec 会覆盖未授权变更的队列与日报约束
- **状态**：已修复
- **修复依据**：MODIFIED 需求按核准文本写入，恢复 `failed` 直读、段缺失只读、失败数字不回滚、日报 `stationAlerts()` / 顶栏 N / poll 未对账约束；原场景全部保留，窄卡 GIVEN 改 `< 173px`，ADDED 明确顶层 `message`。`openspec validate fix-home-dock-retry-pill` 通过（仅既有长文本 warning）。
- **位置**：`openspec/changes/fix-home-dock-retry-pill/specs/home-pipeline-map/spec.md:3-14,33-37`、`openspec/specs/home-pipeline-map/spec.md:1206-1222`
- **问题**：`MODIFIED` 整条替换后，不只改药丸的位置和提示，还丢了旧约束：失败数必须直接读 `failed`、段缺失的重试只能读、写接口失败不动徽章数字；日报 AI 未配不得进入 `stationAlerts()`、poll 未对账不得判未配，也不再是显式要求。
- **证据**：对照当前主 spec 与 delta，删除的是上述要求，不只是旧 `28px` / 轨道位置；`intent.md:23-24` 明确不改队列语义及坞的其它部分。`openspec validate fix-home-dock-retry-pill` 返回 valid（另有一条文本过长 warning），不能证明这些条款仍被保留。未发现当前实现随之改变这些语义。
- **建议**：恢复未变部分的原约束及失败场景的数字断言，仅替换本次获准改动的条文；篇幅过长可把示例挪到场景。

### R-6 2026-12-10【Medium】proposal 缺少 diagrams 声明，归档门禁明确失败
- **状态**：已修复
- **修复依据**：头部已补指定 `<!-- diagrams: none(...) -->`；`bash scripts/harness/diagrams-trace.sh openspec/changes/fix-home-dock-retry-pill` 退出 0。
- **位置**：`openspec/changes/fix-home-dock-retry-pill/proposal.md:1-4`、`docs/reference/开发执行规范.md:721-734`
- **问题**：头部声明了 `complexity`、`ui-impact`、`constraint-domains`，但没有 `diagrams`；simple 不豁免这一项。
- **证据**：`bash scripts/harness/diagrams-trace.sh openspec/changes/fix-home-dock-retry-pill` 退出 1，报「缺 diagrams marker」。
- **建议**：补合法声明，如 `<!-- diagrams: none(只挪卡内的重试按钮并显示现有接口提示，队列流程不变) -->`；重跑该门禁。

### R-7 2026-12-10【Low】格头中线契约写“卡名”，验收量的是名称和模型的整块
- **状态**：已修复
- **修复依据**：`ui-design.md` 与 delta spec 统一为「头像、身份块（卡名 + 模型）同一行中线」；report A-2 注释同步为身份块口径，历史实测数字未改。
- **位置**：`openspec/changes/fix-home-dock-retry-pill/specs/home-pipeline-map/spec.md:5,19,25`、`openspec/changes/fix-home-dock-retry-pill/ui-verification/report.md:41,73-74`
- **问题**：场景写「与头像、卡名垂直中线一致」，验收实际判据是头像和 `.engine-identity` 整块的中线；照字面量 `h3` 会判 fail。
- **证据**：现有报告记录身份块中心与药丸中心差 0px，同时注明卡名文字行高 8px。设计本身把卡名和模型放在同一列（`design.md:11`），不是要求再挪动药丸。
- **建议**：在 spec、UI 契约引用同一测量对象 `.engine-identity`，说明它包含卡名与模型；不要为了对齐文字行去改 CSS。

### R-8 2026-12-10【Low】首页 flow 的重试路径仍写成不存在的地址
- **状态**：已修复
- **修复依据**：flow 已写实际存在的 `POST /api/tag-queue/retry` 与 `POST /api/embedding/queue/retry`，并同步顶层 `message` 口径。
- **位置**：`docs/reference/flow/home-pipeline.md:13`、`front/app/features/home/components/HomeMap.vue:57`
- **问题**：本次更新坞描述时沿用了旧写法 `POST /api/queues/{tag|embedding}/retry`，与代码和实机验收日志不同。
- **证据**：前端使用 `tag-queue` / `embedding/queue`，后端也是这两个组注册 `/retry`（`tag_queue_handler.go:288-292`、`embedding_queue_handler.go:80-84`，均在 `backend-go/internal/tagmanagement/handler/`）。
- **建议**：文档写实际的 `POST /api/tag-queue/retry` 和 `POST /api/embedding/queue/retry`；不改路由。

### R-9 2026-12-10【Low】类型检查验收命令缺少前端工作目录
- **状态**：已修复
- **修复依据**：5.2 已补 `cd front &&`，参数仍不带 `--`；本轮按该完整命令执行 typecheck 通过。
- **位置**：`openspec/changes/fix-home-dock-retry-pill/tasks.md:31-33`
- **问题**：5.2 没写 `cd front`，与相邻验证项不同，从仓库根不能直接照抄。
- **证据**：在仓库根用同一入口只探测版本，`NODE_OPTIONS=--max-old-space-size=3072 pnpm exec nuxi --version` 退出 1，`Command "nuxi" not found`。这不否定 R-2 在前端目录执行的类型检查结果。
- **建议**：5.2 命令前补 `cd front &&`，保留原期望结果。

## 其余核对

- **位置、指针与旧样式**：药丸是 `.engine-head` 流内子元素，本身没有旧 `position/top/right` 或 28px 高度。报告 A-1 记录药丸中心可命中、A-3 记录实际 POST；R-2 的双视口探针对「失败 5」的位置及卡名复验通过。四个装饰层的 `pointer-events: none` 不会禁用父级触发器：`HomeEngineCard.vue:70-71` 的 `.engine-body` 是默认插槽根，`AppTooltip.vue:40-48` 透传，Nuxt UI 4.3.0 `dist/runtime/components/Tooltip.vue:45-46` 以 `as-child` 挂 Reka Trigger，`TooltipTrigger.js:36-44,59-65` 的 `pointermove` 落到该根元素。hover 本轮未另开浏览器实测。
- **首页红线**：对照 `docs/reference/flow/home-pipeline.md:94-105`，本次 diff 未引入自动打标或重试、额外 fetch/轮询或缺失数补 0；写操作仍从显式点击进入，重试后沿用原有对账路径，未改后端。
- **局部验证**：在 `front/` 运行 `pnpm exec vitest run app/features/home/components/HomeForegroundDock.test.ts app/features/home/components/HomeMap.test.ts --maxWorkers=2 --no-cache --configLoader runner --reporter=dot`，2 文件、45 测试全绿；绿色不覆盖 R-1 的真实回包及 R-2 的宽度反例。未跑全量、未部署、未点真实队列。

## 移交

- 修复后由验收档补一条真实回包的 toast 证据，并复核断点附近、多位数及无药丸窄卡；不要把本轮静态核对或原有单数字探针当成这些场景的实机证据。
