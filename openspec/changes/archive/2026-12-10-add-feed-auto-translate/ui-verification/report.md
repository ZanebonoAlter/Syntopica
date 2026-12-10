# UI 验收报告 · add-feed-auto-translate

- **判定人**：impl-light 子线程（实机取证，只读判定，不改代码）
- **判据来源**：`openspec/changes/add-feed-auto-translate/ui-design.md` 的 `### Delivery Contract（v1 交付合同）` A-1…A-6（必验故事与必验视口）；组件测试清单见同文件 `## Acceptance`。`## Acceptance` 末尾那段 `A1…A6` 列表用的是**另一套编号**（A2=有译文文章、A5=处理详情浮层…），且多出「保存失败保持原态」等合同表里没有的故事——本报告一律以 Delivery Contract 表为准，该段旧列表按「与合同表冲突、疑为残留」记，未用于判定。
- **取证环境**：临时库 `syntopica_uiverify_tmp`（与真库同容器、独立库）+ 临时后端实例 `:5101`（`SERVER_PORT=5101`，`DATABASE_DSN` 指向临时库），前端用主线程已构建的静态产物（`backend-go/frontend/`，构建于 2026-12-10 09:50，产物里含 `自动翻译` / `翻译本篇` 字样，与源码一致）。**真库 `syntopica` 零写入**：取证前后 `translation_jobs=0`、`articles WHERE translation_status <> 'incomplete'`=0、`feeds WHERE auto_translate`=0 三项完全一致。
- **取证时间**：2026-12-10 10:00–10:20（Asia/Shanghai）
- **视口**：桌面 `1440x900`、手机 `390x844`；全部 PNG 的 IHDR 宽高已实测，与文件名里的尺寸逐一相符（截图平铺在本目录根下）。
- **种子数据**（临时库，取证后随库删除）：1 个订阅源（`auto_translate` 默认 `false`，其余 5 个处理开关关闭）+ 4 篇文章：①无正文、`translation_status=incomplete`；②有正文、`incomplete`；③有译文、`translated_title`/`translated_content` 齐备、`complete`；④`failed` + `translation_error='模型返回了未翻译的原文'`。
- **已知限制**（模型服务不可达 → 真实翻译不会发生、A-5 用种子译文验、组件测试兜底等）见文末「已知限制」节；本次不覆盖的旧编号故事也在那里。

### A-1 订阅源设置第 6 行「自动翻译」开关存在、默认关、即时保存、刷新后保持【pass】

依据：`A1-feed-toggle-default-off-1440x900.png`、`A1-feed-toggle-saved-on-1440x900.png`、`A1-feed-toggle-after-reload-1440x900.png`、`A1-feed-toggle-off-390x844.png`、`A1-feed-toggle-saved-on-390x844.png`、`A1-feed-toggle-after-reload-390x844.png`。两个视口都能看到第 6 行 `自动翻译` 与开关本体：种子值 `auto_translate=false` → 开关 `aria-checked=false`（默认关）；点一下后 `aria-checked=true` 且 `GET /api/feeds` 的 `auto_translate` 变 `true`（即时保存落库）；重新打开 `/settings?section=feeds&feed=1` 后 `aria-checked` 仍为 `true`（刷新保持）。390 视口因先做 1440 的把开关打开过，第一张是「关」态（与默认值同渲染），随后开→保存→刷新三态齐备。

### A-2 第 6 行与既有 5 行处理开关同组、排版一致，不是新增分区【pass】

依据：`A2-feed-toggle-group-1440x900.png`、`A2-feed-toggle-group-top-390x844.png`、`A2-feed-toggle-group-bottom-390x844.png`。DOM 核对：同一个 `.feed-detail__toggles` 容器里 6 个 `.feed-detail__toggle-row`，顺序为 AI 总结 / 刷新后自动总结 / 全文抓取 / AI 打标签 / AI 生成检测 / 自动翻译；第 6 行复用同一行的图标（`mdi:translate`）+ 标题 + 说明 + 右侧 `AppToggle`，行高与行距与上一行一致，没有出现新分区、新卡片或新入口。1440 一屏能看全 6 行；390 的详情滚动区只有约 420px，整组 433px 放不进一屏，故用上/下两张同视口截图覆盖全组（不是破版，是滚动区高度所限）。

### A-3 工具栏 ⋯ 菜单「翻译本篇」始终可见；无正文给行内中文提示，有正文入队显示翻译中【pass】

依据：`A3-translate-menu-visible-1440x900.png`、`A3-no-body-inline-hint-1440x900.png`、`A3-translation-pending-1440x900.png`、`A3-translation-pending-detail-1440x900.png`、`A3-translate-menu-visible-390x844.png`、`A3-no-body-inline-hint-390x844.png`、`A3-translation-pending-390x844.png`、`A3-translation-pending-detail-390x844.png`。取证时 feed 的 `auto_translate` 已被显式关回 `false`，两个视口打开 ⋯ 菜单都能看到「翻译本篇」（不依赖 feed 开关）；无正文文章点它 → 菜单内出现「没有可翻译的正文」（后端 409 文案）；有正文文章点它 → 文章 `translation_status` 变 `pending`、菜单项变禁用、处理详情浮层出现 `翻译：翻译中`。**偏差（记在这条下，不单列）**：设计里「菜单项 loading（转圈）+ 禁用」的加载态只兑现了「禁用」，转圈没出现；同一根因见文末「内容源分段缺失的根因」一节。

### A-4 能力路由页「主题提取」那行说明含「文章翻译」【fail】

依据：`A4-capability-routes-topic-tagging-1440x900.png`。截图里「主题提取」行的说明被 CSS 截断成「标签提取与语义操作（含版…」，**「文章翻译」四个字在 1440x900 视口内不可见**，所以按「看图判定」判 fail。文案本身是对的：该 `.swimlane__desc` 的文本与 `title` 属性都是「标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）」，组件测试也断言了含「文章翻译」；问题在呈现——`.swimlane__head` 固定 172px、`.swimlane__desc` 是 `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`，说明可用宽度只有 139px，原生 `title` 悬浮提示不进截图（已实测 hover 截不到）。这条是既有截断样式 + 本次加长文案叠加的结果，不是文案写错；修法（放宽 head 列宽 / 允许两行 / 缩短文案）需主线程或用户拍板。

### A-5 有译文文章默认显示译文正文与译名，内容源分段出现「译文」且默认选中，可切回原文【fail】

依据：`A5-translated-default-1440x900.png`、`A5-content-source-missing-1440x900.png`。前半个故事成立：打开有译文的文章，正文默认就是中文译文、标题显示译名「软件复杂度的隐性代价（示例译名）」，接口里 `content` 仍是英文原文、译文在独立字段（原文未被覆盖）。后半个故事**不成立**：⋯ 菜单里根本没有任何「内容源」分段，`原始内容 / Firecrawl 全文 / 译文` 三个按钮一个都不出现（DOM 里只剩一个 `.asm-seg` 为空的分隔符+空标签），用户没有把正文切回原文的入口，更谈不上「译文默认选中」。根因已定位（见文末「内容源分段缺失的根因」）。

### A-6 处理详情浮层「翻译」行按需出现、失败原因可见、状态图标四态不被污染【pass】

依据：`A6-processing-detail-translation-failed-1440x900.png`。工具栏「处理状态」浮层（`.asm-status-pop`）里多出第 4 行 `翻译 = 失败`（译文状态非未翻译时出现），下方红色行内文案就是 `模型返回了未翻译的原文`；正文仍是英文原文可读。状态图标仍是原有四态（工具栏琥珀时钟「处理状态：排队中」，来自抓取/总结链路，跟翻译失败无关）；列表行自己的状态浮层（`.row-status-popover`）仍只有 抓取/总结/标签 三行，没有被翻译行污染。

## 复验轮（R-2）判定

> 本节以上条目是第一轮（R-1）的原样保留；下面三条是本轮 delta 复验后的最新判定（同 A-ID 追加，按文件行序取最新）。本轮先用 `bash scripts/dev/deploy-frontend.sh --no-restart` 重建静态产物（2026-12-10 10:40 铺盘 `backend-go/frontend/`，未重启 5100 生产实例），再起临时库 `syntopica_uiverify_tmp` + 临时后端 `:5101` 取证。

### A-4 能力路由页「主题提取」那行说明含「文章翻译」且完整可见、其它能力行排版不破【pass】

复验：`A4-capability-routes-topic-tagging-1440x900.png`（IHDR 实测 1440x900）。本轮在 `:5101` 打开 `/settings?section=capability-routes`，`主题提取` 行说明换行成三行完整显示「标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）」，**「文章翻译（阅读页原文 / 译文切换）」在 1440x900 视口内肉眼可见**，上一轮的单行省略截断已消失。同页其余 7 个能力行 DOM 实测 `desc.scrollWidth === desc.clientWidth`（说明均未被截断）、行高随换行落在 78–106px、卡片区保持右对齐；文档 `scrollWidth 1440 === clientWidth 1440`（无横向溢出）。整页抽检见 `R2-fullview-capability-routes-1440x900.png`。修复触达 `front/app/features/ai/components/CapabilitySwimlane.vue`（`.swimlane__desc` 去掉 `white-space: nowrap` / `overflow: hidden` / `text-overflow: ellipsis`，改 `overflow-wrap: anywhere`）。

### A-5 有译文文章默认显示译文正文与译名，内容源分段出现「译文」且默认选中，可切回原文【pass】

复验：`A5-translated-default-1440x900.png`、`A5-content-source-segment-1440x900.png`、`A5-switch-back-original-1440x900.png`（均 1440x900，IHDR 实测一致）。打开临时库里有译文的文章（`/?article=2`）：正文默认是中文译文、`h1` 是译名「软件复杂度的隐性代价（示例译名）」；⋯ 菜单里 **「内容源」分段这次真的渲染出来了**，三个按钮 `原始内容 / Firecrawl 全文 / 译文` 齐备，`译文` 的 `aria-pressed=true`（默认选中）；点「原始内容」后正文切回英文原文、`h1` 回到原题 `The Hidden Cost of Software Complexity (Sample)`、`原始内容 aria-pressed=true`，回查临时库 `articles.content` 长度 431 / md5 `75bb6a08e910ef8956862edf097a5f65` 与点按前完全一致（原文一字未改），`translated_content` 157 字 / md5 `4048ac348e4b3708e080cb9e73787cea` 仍留在独立字段、未被覆盖。修复触达 `front/app/features/articles/components/ArticleStatusMenu.vue`（`items[].slot` 改名 `items[].kind`，避免 `@nuxt/ui` 按 `item.slot` 把内容源分段路由到不存在的 `#source` 插槽而整段丢失）。注：`A5-translated-default-1440x900.png` 本轮用重建后的产物重拍、覆盖了同名旧图（同一场景同一截法）；上一轮的失败证据 `A5-content-source-missing-1440x900.png` 原样保留未动。

### A-3 工具栏 ⋯ 菜单「翻译本篇」始终可见；无正文给行内中文提示，有正文入队显示翻译中【pass】

复验：`A3-translation-spinning-1440x900.png`、`A3-translation-spinning-390x844.png`、`A3-no-body-inline-hint-1440x900.png`、`A3-no-body-inline-hint-390x844.png`（IHDR 实测 1440x900 / 390x844），另附 3 倍 CSS 放大细部 `A3-translation-spinning-zoom-1440x900.png`（1440x900，仅用于看清断环图标，非常规视口证据）。有正文文章点「翻译本篇」后临时库 `articles.translation_status` 变 `pending`、`translation_jobs` 增 1 条；重开 ⋯ 菜单该项 `is-disabled`，图标 class 为 `iconify iconify--mdi animate-spin`（`mdi:loading` 断环，本轮截图里能看到断环而不是静态翻译图标）——两个视口都在图里同时可见「禁用灰化 + 断环转圈」。无正文文章点它仍给行内中文提示「没有可翻译的正文」，本轮该提示行恢复红色 `.asm-menu-error` 样式（上一轮是灰色普通文字）。「翻译本篇」不依赖 feed 开关：本轮临时库 `feeds.auto_translate=true` 时入口照常出现，上一轮 `false` 时也出现，两向都覆盖。修复触达同 `ArticleStatusMenu.vue`（`kind` 改名后 `#item` 单插槽按 `item.kind` 渲染，`spinning` 与 `kind:'error'` 样式才生效）。注：`A3-no-body-inline-hint-*.png` 本轮重拍覆盖同名旧图；`A3-translate-menu-visible-*`、`A3-translation-pending-*` 为第一轮图，未动。

## 内容源分段缺失的根因（A-5 判 fail 的直接原因，含 A-3 加载态缺失）

`ArticleStatusMenu.vue` 用 `AppDropdownMenu :items="menuItems"` + 只提供 `#item` 一个具名插槽，但 `items` 里每项都带 `slot` 字段（`'action' | 'heading' | 'error' | 'source'`）。`@nuxt/ui` 4.3.0 的 `DropdownMenuContent.vue` 是按 `<slot :name="item.slot || 'item'">` **分发**的：`item.slot='action'` 找的是 `#action` 插槽，找不到就回落到 Nuxt UI 自己的默认 item 渲染。结果：

- `slot:'action'` 的项（翻译本篇 / 标记疑似 AI …）走默认渲染 → 图标和文案还在，但 `item.spinning` 被丢掉（A-3 没有转圈），`disabled` 生效（所以只是「变灰」）。
- `slot:'error'` 的项（没有可翻译的正文 / 模型返回了未翻译的原文）被渲染成普通的 `DropdownMenu.Label`，`.asm-menu-error` 的红字样式失效（A-3/A-6 里那两行是灰黑小字，仍可读）。
- `slot:'source'` 的项是「内容源」分段组的唯一载体，默认渲染下没有任何内容 → **整个内容源切换消失**（A-5 判 fail 的直接原因），`showContentSourceToggle` 的分隔符和空标签还在。

单测没拦住是因为 `ArticleStatusMenu.test.ts` 把 `AppDropdownMenu` mock 成「对每一项都调用 `slots.item({item})`」，与真实组件的按 `item.slot` 分发行为不一致。修法方向（择一，主线程定）：① 调用方补齐 `#action` / `#heading` / `#error` / `#source` 四个具名插槽；② 去掉 `items[].slot` 让全部走 `#item`，`source` 段单独挪进 `#content`；③ 让 `AppDropdownMenu` 屏蔽 `slot` 字段（如把 `slot` 改名为内部字段）以保持 `#item` 单一入口。修完需同步把 mock 改成按 `item.slot` 分发，否则同样的漏网会再来一次。

> 复验轮（R-2）更新：根因已按方案③落地（`items[].slot` → `items[].kind`，`#item` 单插槽按 `kind` 分发），本节分析保留为历史；A-5 / A-3 的最新增定见上文「复验轮（R-2）判定」。

## 已知限制

- **本机模型服务不可达**（`http://10.11.12.111:8080/v1/models` connection refused，AI 健康门未就绪），真实翻译不会发生：A-5 的译文/译名用临时库种子数据验（打开即有译文就是默认视图），A-3 的有正文分支只走到「入队 + `pending`（翻译中）」，验不到译文真正落库后自动切译文；翻译作业在临时库里一直停在 `pending`（没有 worker 去 claim），这不是前端问题。
- **组件测试兜底**：`ArticleContentView.test.ts`（默认译文 / 切回原文 / PUT 合并不覆盖译文）、`ArticleStatusMenu.test.ts`（菜单项、源切换、浮层行）、`FeedDetailEditor.test.ts`（第 6 行 toggle）已覆盖逻辑层；本报告是实机补充，不代表逻辑层没被测。
- A-1「保存失败保持原态」、A-3 的「失败行内错误 + 可重试」等故事只出现在 `## Acceptance` 末尾那段旧编号列表里，不在 Delivery Contract 表内，本次未做实机取证（失败 PUT / 失败 WS 需拦截网络，属于组件测试覆盖范围）。
- 观察项（与本 change 无关、不参与判定）：阅读页大标题 `h1` 在 1440 下左右各溢出约 100px，左侧首字被裁（`No Body Article…` 显示成 `Body Article…`，所有文章共性，改前改后一致）。
- **本轮（R-2）仍受同一限制**：模型服务 `http://10.11.12.111:8080/v1/models` 依旧 connection refused，所以 A-3 只验到「入队 + pending（翻译中）」与菜单项禁用 + 断环，验不到译文真正落库后自动切译文；A-5 的译文/译名仍来自临时库种子数据（`translation_status=complete` + `translated_title` / `translated_content`），不是模型产出。临时库里那条翻译作业一直停在 `pending`（没有 worker claim），不是前端问题。
- 本轮临时库种子换成 4 篇文章（有正文 / 有译文 / 翻译失败 / 无正文）+ 1 个 `auto_translate=true` 的订阅源；证完随库删除，真库 `translation_jobs=0`、`articles.translation_status <> 'incomplete'`=0、`feeds.auto_translate`=0 取证前后一致。
- **本轮（R-3）仍受同一模型服务限制**：`http://10.11.12.111:8080/v1/models` 依旧 connection refused（AI 健康门未就绪），真实翻译不会发生；A-6 在途侧只验到「入队 + `pending`」，翻译作业停在 pending（无 worker claim），A-5 的译文 / 译名仍是临时库种子数据。
- **A-4 第一轮 fail 证据图已被同名覆盖**（`A4-capability-routes-topic-tagging-1440x900.png` 现盘上是 R-2 修复后的版本），第一轮「说明被截断」的 fail 画面无法复核；本轮起重拍一律用带轮次后缀的新文件名（本轮 A-5 用 `-r3-`）。
- **阅读页 `h1` 在 1440 视口首字被面板裁切**（`A5-translated-default-r3-1440x900.png` 里「软」字缺、`A6-no-status-icon-1440x900.png` 里「无」字缺）：既有 h1 溢出问题，非本 change 引入，不判 fail，建议单开 change 修（h1 受 760px 正文宽约束或允许换行）。

## 截图清单（本目录根下，文件名即视口）

| 文件 | A-ID | 视口 | 内容 |
| --- | --- | --- | --- |
| `A1-feed-toggle-default-off-1440x900.png` | A-1 | 1440x900 | 第 6 行开关默认关 |
| `A1-feed-toggle-saved-on-1440x900.png` | A-1 | 1440x900 | 点开后保存成功（开） |
| `A1-feed-toggle-after-reload-1440x900.png` | A-1 | 1440x900 | 刷新后仍为开 |
| `A1-feed-toggle-off-390x844.png` | A-1 | 390x844 | 关态（同默认值渲染） |
| `A1-feed-toggle-saved-on-390x844.png` | A-1 | 390x844 | 保存后开 |
| `A1-feed-toggle-after-reload-390x844.png` | A-1 | 390x844 | 刷新后仍为开 |
| `A2-feed-toggle-group-1440x900.png` | A-2 | 1440x900 | 6 行处理开关全貌 |
| `A2-feed-toggle-group-top-390x844.png` | A-2 | 390x844 | 同组上段（第 1–5 行 + 第 6 行顶部） |
| `A2-feed-toggle-group-bottom-390x844.png` | A-2 | 390x844 | 同组下段（含第 6 行完整） |
| `A3-translate-menu-visible-1440x900.png` | A-3 | 1440x900 | ⋯ 菜单「翻译本篇」 |
| `A3-no-body-inline-hint-1440x900.png` | A-3 | 1440x900 | 无正文 → 行内「没有可翻译的正文」 |
| `A3-translation-pending-1440x900.png` | A-3 | 1440x900 | 入队后菜单项禁用 |
| `A3-translation-pending-detail-1440x900.png` | A-3 | 1440x900 | 浮层「翻译：翻译中」 |
| `A3-translate-menu-visible-390x844.png` | A-3 | 390x844 | 同上（手机） |
| `A3-no-body-inline-hint-390x844.png` | A-3 | 390x844 | 同上（手机） |
| `A3-translation-pending-390x844.png` | A-3 | 390x844 | 同上（手机） |
| `A3-translation-pending-detail-390x844.png` | A-3 | 390x844 | 同上（手机） |
| `A4-capability-routes-topic-tagging-1440x900.png` | A-4 | 1440x900 | 主题提取行（说明被截断） |
| `A5-translated-default-1440x900.png` | A-5 | 1440x900 | 默认译文 + 译名 |
| `A5-content-source-missing-1440x900.png` | A-5 | 1440x900 | ⋯ 菜单无内容源分段（失败证据） |
| `A6-processing-detail-translation-failed-1440x900.png` | A-6 | 1440x900 | 浮层「翻译：失败」+ 失败原因 |

### 本轮新增截图清单（R-2，同上目录根下）

| 文件 | A-ID | 视口 | 内容 |
| --- | --- | --- | --- |
| `A5-translated-default-1440x900.png` | A-5 | 1440x900 | 复验：默认译文正文 + 译名（重拍） |
| `A5-content-source-segment-1440x900.png` | A-5 | 1440x900 | 复验：「内容源」三段按钮，译文选中 |
| `A5-switch-back-original-1440x900.png` | A-5 | 1440x900 | 复验：切回「原始内容」，原文未改 |
| `A3-translation-spinning-1440x900.png` | A-3 | 1440x900 | 复验：翻译中 → 菜单项禁用 + 断环转圈 |
| `A3-translation-spinning-zoom-1440x900.png` | A-3 | 1440x900 | 复验：同场景 3 倍 CSS 放大细部（仅看断环） |
| `A3-no-body-inline-hint-1440x900.png` | A-3 | 1440x900 | 复验：无正文 → 红字「没有可翻译的正文」 |
| `A3-translation-spinning-390x844.png` | A-3 | 390x844 | 复验：手机视口禁用 + 断环 |
| `A3-no-body-inline-hint-390x844.png` | A-3 | 390x844 | 复验：手机视口行内提示 |
| `A4-capability-routes-topic-tagging-1440x900.png` | A-4 | 1440x900 | 复验：主题提取说明换行后完整可见 |
| `R2-fullview-capability-routes-1440x900.png` | 抽检 | 1440x900 | 本轮同视口全量抽检（能力路由整页） |

### R-1

- mode: full
- items: A-1,A-2,A-3,A-4,A-5,A-6
- budget: ok
- reason: 首轮全量取证，交付合同 A-1…A-6 全部故事与必验视口一次拍齐
- convergence: 首轮基线，无更早轮次可比；A-4 / A-5 判 fail 后转修复
- shots: A1-feed-toggle-default-off-1440x900.png, A1-feed-toggle-saved-on-1440x900.png, A1-feed-toggle-after-reload-1440x900.png, A1-feed-toggle-off-390x844.png, A1-feed-toggle-saved-on-390x844.png, A1-feed-toggle-after-reload-390x844.png, A2-feed-toggle-group-1440x900.png, A2-feed-toggle-group-top-390x844.png, A2-feed-toggle-group-bottom-390x844.png, A3-translate-menu-visible-1440x900.png, A3-translate-menu-visible-390x844.png, A3-translation-pending-1440x900.png, A3-translation-pending-390x844.png, A3-translation-pending-detail-1440x900.png, A3-translation-pending-detail-390x844.png, A5-content-source-missing-1440x900.png, A6-processing-detail-translation-failed-1440x900.png

### R-2

- mode: delta
- parent: R-1
- items: A-4,A-5,A-3
- derived-from: front/app/features/articles/components/ArticleStatusMenu.vue → A-5,A-3；front/app/features/ai/components/CapabilitySwimlane.vue → A-4
- budget: ok
- shots: A5-translated-default-1440x900.png, A5-content-source-segment-1440x900.png, A5-switch-back-original-1440x900.png, A3-translation-spinning-1440x900.png, A3-translation-spinning-zoom-1440x900.png, A3-no-body-inline-hint-1440x900.png, A3-translation-spinning-390x844.png, A3-no-body-inline-hint-390x844.png, A4-capability-routes-topic-tagging-1440x900.png, R2-fullview-capability-routes-1440x900.png

## UI 验收审查结论（ui-review，2026-12-10）

- **审查人**：ui-review 子线程（只读复核；不起浏览器、不重拍、不跑 go / pnpm、不改代码、不勾 tasks）
- **审查对象**：本目录 27 张 PNG（磁盘实有 27 张；派发 brief 写「31 张」与磁盘不符，以磁盘为准）+ 本报告 R-1（full）/ R-2（delta）两轮账
- **判据**：`ui-design.md` 的 `### Delivery Contract（v1 交付合同）` A-1…A-6（必验故事 + 必验视口）+ `specs/reading-article-pane` / `specs/feed-settings-ui` / `specs/article-preview-dialog`；红线对照 `standard/frontend/layout.md`「Requirements」与 `standard/frontend/theming.md`「统一组件 / 动效 token」
- **方法**：27 张逐张读图；用 PIL 读每张 PNG 的 IHDR 真实宽高（不信文件名）；对关键区域做像素级亮度测量与放大裁片（只读，不改图，裁片落临时目录、已清）；必要时只读读代码佐证（不执行测试）
- **本轮不新增截图，因此不追加 `### R-3` 轮次账块**：`ui-verification-trace.sh` 的 `scan_rounds` 要求每个轮次块必须有非空 `shots`，本轮 shots 为空，写一个空 shots 的轮次块只会让机检报「缺 shots」。同理本节所有小标题一律用 `####`——`### A-N …【…】` 会被 `scan_report` 当成判定条目、`### R-N` 会被当成轮次块，避免污染机检解析。

#### A-1 订阅源设置第 6 行「自动翻译」开关：认可（pass，不改判）

- 依据图：`A1-feed-toggle-default-off-1440x900.png`、`A1-feed-toggle-saved-on-1440x900.png`、`A1-feed-toggle-after-reload-1440x900.png`、`A1-feed-toggle-off-390x844.png`、`A1-feed-toggle-saved-on-390x844.png`、`A1-feed-toggle-after-reload-390x844.png`（IHDR 实测 1440x900 ×3 / 390x844 ×3，与文件名一致）。
- 图上确凿：1440 三张里第 6 行「自动翻译」+ `文A` 翻译图标 + 说明「正文就绪后自动翻译成中文，预览里可切回原文；只影响开启后的新文章」+ 右侧开关都在；默认关那张开关是灰底、点开后变红底右位、刷新后那张仍是红底右位——「存在 / 关态 / 保存后开 / 刷新保持」四点在图上都能看到。390 三张同样看得到第 6 行与开关三态（关 → 开 → 刷新后仍开）。
- 需要说清的两点（不改判）：
  - 「默认关」的实机证据只有 1440 第一张。390 那张「关」是 1440 已经打开过之后重新关掉的状态（报告自己写了「先做 1440 的把开关打开过」），严格说它证明的是「关态渲染」而不是「从未改动时默认关」。默认 false 由 `FeedDetailEditor.test.ts` 与 `feed_handler_refresh_interval_test.go` 兜底。
  - 「提交 `auto_translate` 落库」是接口断言，图上不可验；但「刷新后仍为开」已经是用户可见的持久化证据，故事成立。
- 代码侧旁证（只读）：`FeedDetailEditor.vue:360-374` 第 6 行用 `AppToggle` + `mdi:translate` + `data-testid="feed-toggle-auto-translate"`；全仓只有这一处自动翻译开关（feed 卡片 / 预览里没有第二个），符合 T1「入口只此一处」。

#### A-2 第 6 行与既有 5 行同组、排版一致：认可（pass，不改判）

- 依据图：`A2-feed-toggle-group-1440x900.png`、`A2-feed-toggle-group-top-390x844.png`、`A2-feed-toggle-group-bottom-390x844.png`（IHDR 1440x900 / 390x844 ×2）。
- 图上确凿：1440 一屏看全 6 行（AI 总结 / 刷新后自动总结 / 全文抓取 / AI 打标签 / AI 生成检测 / 自动翻译），同一张卡里、同一套「图标 + 标题 + 说明 + 右侧开关」版式，第 6 行与第 5 行行距一致，没有新分区 / 新卡片 / 新入口。390 上/下两张合起来覆盖全组（详情滚动区高度所限，不是破版）。
- 记账提醒（不改判）：`A2-feed-toggle-group-1440x900.png` 与 `A1-feed-toggle-after-reload-1440x900.png` 的 md5 完全相同（`2fec1af589`），即 A-2 的 1440 证据是复用 A-1 刷新后那张，不是独立截图。图上内容仍覆盖 A-2 要看的东西，判定成立，账上应写明「复用」。

#### A-3 ⋯ 菜单「翻译本篇」始终可见 + 无正文行内提示 + 有正文翻译中：认可（pass，不改判），但报告对 1440 那张图的描述要修正

- 最新依据图：`A3-translation-spinning-1440x900.png`、`A3-translation-spinning-390x844.png`、`A3-no-body-inline-hint-1440x900.png`、`A3-no-body-inline-hint-390x844.png`（IHDR 1440x900 / 390x844 各两张）；R-1 的 `A3-translate-menu-visible-1440x900.png`、`A3-translate-menu-visible-390x844.png`、`A3-translation-pending-1440x900.png`、`A3-translation-pending-390x844.png`、`A3-translation-pending-detail-1440x900.png`、`A3-translation-pending-detail-390x844.png` 六张仍在盘。
- 图上确凿：
  - 「翻译本篇」在两个视口的 ⋯ 菜单里都看得到（1440 放大裁片里是 `文A` 翻译图标 + 深色文字；390 同）。
  - 无正文文章点它 → 菜单底部出现红字粉底「没有可翻译的正文」，1440 与 390 两张都在图上（红色 `.asm-menu-error` 样式本轮确实生效）。
  - 有正文文章点它 → 菜单项变灰 + 左侧出现断环（`mdi:loading`）而不是静态翻译图标；处理详情浮层出现「翻译 = 翻译中」（`A3-translation-pending-detail-1440x900.png`）。
- 与报告描述的偏差（不改判，但必须写清）：1440 那张 spinning 图里**四项菜单文字全部变灰**——实测该图菜单项文字最暗亮度 167，而正常态（`A3-translate-menu-visible-1440x900.png` / `A3-no-body-inline-hint-1440x900.png`）是 26；390 同场景那张只有「翻译本篇」变灰，其余三项最暗亮度仍是 26。两张图是**两种状态**，不是报告写的「两个视口都在图里同时可见禁用灰化 + 断环转圈」。代码侧解释（只读）：`useArticleContentView.ts:167-170` 的 `actionBusy` 含 `manualTranslationLoading`，请求在飞时其余手动操作一并禁用——这正符合 spec「同一时刻至多一个手动操作 / 其他手动操作不可同时触发」；390 那张是请求已返回、DB 已是 `pending`，于是只剩「翻译本篇」禁用。结论：行为合规，报告措辞需改；若要彻底排除「桌面端整菜单降透明度」，补一次 DOM 复核（`is-disabled` 落在哪几项）即可。
- 不可验项：「不依赖 feed 开关」的两向覆盖——R-1（feed 关）有图；R-2 声称 feed `auto_translate=true` 时入口照常出现，这是临时库断言，图上看不出来（文章页不显示该开关）。不过「关着也出现」已足以证明不依赖开关，故事成立。

#### A-4 能力路由「主题提取」说明含「文章翻译」：认可（pass，不改判），但第一轮 fail 的证据图已被同名覆盖

- 依据图：`A4-capability-routes-topic-tagging-1440x900.png`（IHDR 1440x900）。
- 图上确凿：「主题提取」行说明折成三行完整显示「标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）」，「文章翻译」四个字在 1440x900 视口内肉眼可见，上一轮的单行省略号消失；同页其余能力行说明完整、无横向溢出。
- 行高 78px → 106px 是否破版：**不算破版**。判断依据：无溢出、无重叠、无截断、文字完整可读，行高随内容变高是正常流式行为；`layout.md` 的四模式约束的是容器宽度与栏数，不是行高。工艺上偏挤（见下面发现 4），不阻断。
- 证据链问题（要记账，不改判）：这张图在 R-1 里是「说明被截断」的 fail 证据，R-2 用同名文件覆盖重拍（现文件 mtime 10:50），而本报告 R-1 的截图清单仍写「主题提取行（说明被截断）」——**第一轮 fail 的画面已经不存在**；`### R-1` 的 `shots` 也漏登了 `A4-capability-routes-topic-tagging-1440x900.png` 与 `A5-translated-default-1440x900.png` 两张（R-1 清单表里却列了它们）。最新 pass 不受影响，但历史 fail 无法复核。

#### A-5 有译文默认显示译文与译名、内容源「译文」默认选中、可切回原文：认可（pass，不改判），附一条必须写进限制的观察

- 依据图：`A5-translated-default-1440x900.png`、`A5-content-source-segment-1440x900.png`、`A5-switch-back-original-1440x900.png`（IHDR 均 1440x900）；R-1 失败证据 `A5-content-source-missing-1440x900.png` 原样在盘。
- 图上确凿：
  - 打开有译文的文章：正文默认是中文译文（1./2./3. 三节渲染正常）、`h1` 是译名；⋯ 菜单里「内容源」分段这次真的在，`原始内容 / Firecrawl 全文 / 译文` 三个 `AppButton` 齐备，「译文」是实底 + 加粗的选中态（放大裁片可辨），另两项是描边态。
  - 点「原始内容」后：选中态移到「原始内容」，正文回到英文原文，`h1` 回到原题。
  - 列表行仍显示原文标题、没有译文或翻译状态标记（符合「列表行不出现译文 / 标题仍显示原文」）。
- 与报告描述的偏差（不改判）：**译名在 1440 下首字被裁**。实测 `h1` 墨迹左边界落在阅读面板左边框（x≈591）之外，画面上标题是从「杂度的隐性代价（示例译名）」开始的，首字「软」被面板裁掉；`A5-switch-back-original-1440x900.png` 的英文原题同样左右都被裁。报告已把 h1 溢出记为「与本 change 无关、改前改后一致」的观察，我同意不判 fail，但 A-5 必验故事里的「默认显示译名」在 1440 视口只做到**部分可见**，必须写进限制，并建议单开一个 change 修（h1 应受 760px 正文宽度约束或允许换行）。
- 不可验项：译文是临时库种子数据（模型服务不可达，报告已如实写明）；「原文一字未改」的 md5 断言图上不可验，图上能看到的证据是「切回后英文原文完整可读、译文与原文并存」。

#### A-6 处理详情浮层「翻译」行按需出现 + 失败原因可见 + 不污染四态：认可（pass，不改判），建议归档前补一次终版复拍

- 依据图：`A6-processing-detail-translation-failed-1440x900.png`（IHDR 1440x900）。
- 图上确凿：处理详情浮层第 4 行「翻译 = 失败」（红字），下方粉底红字「模型返回了未翻译的原文」完整可读；工具栏状态图标仍是琥珀时钟（排队中，来自抓取/总结链路），正文仍是英文原文可读。
- 四条限制（不改判）：
  - 证据是 R-1 产物（10:15），早于 R-2 的 10:40 重建；修复只动 ⋯ 菜单 items 的 `slot → kind` 分发（`ArticleStatusMenu.vue:212-287 / 400-406`），浮层代码路径未变，所以图仍具代表性，但严格说终版产物没复拍过这一条。
  - 「按需出现」的**缺席侧**（未翻译 + feed 自动翻译关闭 → 没有翻译行）没有任何实机图；而且 R-2 种子把 feed 设成 `auto_translate=true`，代码 `useArticleContentView.ts:157-162` 在 feed 开启时对所有文章都显示翻译行，等于这个环境拍不到缺席侧。组件测试已断言缺席侧（`ArticleStatusMenu.test.ts:452-453`）。
  - 本报告「内容源分段缺失的根因」一节说 A-6 里那两行是「灰黑小字」，与图不符——图上一直是红字粉底。历史描述失准，建议顺手改掉。
  - 报告称「列表行自己的状态浮层仍只有三行」无图为证。
- 建议（不自行改代码）：R-3 delta 补一张「未翻译文章 + feed 自动翻译关闭」的处理详情浮层截图，一次同时补齐缺席侧与终版产物。

#### 四态 / 红线 / 设计质量四项（逐项结论）

- 状态四态（翻译相关）：loading（菜单项禁用 + 断环）✓；empty（无译文 → 无「译文」源）✓（R-1 的 `A3-translate-menu-visible-1440x900.png` 里菜单只有手动操作组）；error（菜单内红字 + 浮层红字）✓；正常（译文默认 + 源切换）✓。「保存失败保持原态」「失败可重试」不在合同表内，只有组件测试，报告已如实写明。
- 阅读页正文上方不放状态条 / 手动操作：全部文章截图里正文上方只有既有的 feed 行 / 日期 / 副标题 / 「前往原文阅读」按钮，翻译没有新增任何正文上方控件 ✓（`ArticleContentPreviewPanel` 的锁测试继续守住）。
- 列宽 ≤760px 居中、去卡片化：正文行宽实测约 755px（x≈626 → 1380），在 760px 内 ✓；但正文在面板内左对齐、面板仍是带边框卡片——这是既有 reader 面板形态，本 change 未改，不判 fail。`h1` 溢出被裁是唯一实质问题（见 A-5）。
- 控件只用 `App*` 外壳：内容源三按钮是 `AppButton variant="ghost"`（`ArticleStatusMenu.vue:411-441`）、feed 开关是 `AppToggle`、菜单是 `AppDropdownMenu`、浮层是 `AppPopover` ✓，没有新写裸控件。
- 动效只用时长 token：转圈用 `animate-spin` + `mdi:loading`，与全仓既有写法一致（`FeedDetailEditor.vue:147` 等 20 余处），`theming.md` 的时长 token 约束针对过渡时长，本 change 未新增写死时长 ✓。
- mdi 图标来自本地子集：`iconify-subset.json` 里 `mdi:loading`（544 行）与 `mdi:translate`（879 行）都在 ✓，图上两个图标都渲染出来了。
- 文案与交互：中文提示通顺（「没有可翻译的正文」「模型返回了未翻译的原文」「正文就绪后自动翻译成中文，预览里可切回原文；只影响开启后的新文章」）；本 change 没有危险操作（翻译不覆盖原文、无删除），无需确认路径；禁用态在 390 图上可辨（灰化 + 断环），在 1440 图上与「整组变灰」混在一起（见 A-3）；行内错误是红字粉底，可读性够。
- 设计质量四项：
  - 设计质感：与既有设置页 / 阅读页同一套配色与版式，翻译没有引入新风格，整体协调 ✓。
  - 原创性：本 change 是既有控件的项与状态扩展（minor、无原型），不涉及新页面，原创性不适用，不判。
  - 工艺细节：字号层级 / 间距 / 对比度与既有一致；两处瑕疵——A-4 说明挤在窄列折三行、A-5 译名首字被裁。
  - 功能可用性：入口在设置第 6 行与 ⋯ 菜单，能看懂、能找到、能切回原文 ✓。

#### 发现（按严重度）

1. **Medium｜A-4 第一轮 fail 证据图被同名覆盖 + R-1 轮次账漏登两张图**。位置：`A4-capability-routes-topic-tagging-1440x900.png`（mtime 10:50）与本报告 `### R-1` 的 `shots` / 截图清单表。问题：R-1 的 fail 结论现在无法用图复核（清单仍写「说明被截断」，文件里已是修复后版本）；`R-1 shots` 缺 `A4-capability-routes-topic-tagging-1440x900.png` 与 `A5-translated-default-1440x900.png`。建议：R-1 清单表补一句「该图已被 R-2 同名覆盖，原 fail 画面不可复核」，以后重拍改用带轮次后缀的新文件名。证据：md5 `1065d85b79`、mtime、`### R-1` shots 列表。
2. **Medium｜A-5 译名在 1440 下首字被面板裁切**。位置：`A5-translated-default-1440x900.png` / `A5-switch-back-original-1440x900.png` 的 `h1`。问题：必验故事「默认显示译名」在 1440 只部分可见（首字「软」被裁，英文原题左右都被裁）。判断：既有 h1 溢出，与本 change 无关，不判 fail；建议单开 change 修（h1 受 760px 约束或允许换行）。证据：`h1` 墨迹左边界 < 面板左边框 x≈591。
3. **Medium｜A-6 证据早于终版产物 + 「按需出现」缺席侧无实机图**。位置：`A6-processing-detail-translation-failed-1440x900.png`（10:15）。问题：见 A-6 四条限制。建议 R-3 补拍一张「未翻译 + feed 关闭」的浮层。证据：文件 mtime；`useArticleContentView.ts:157-162`；`ArticleStatusMenu.test.ts:452-453`（组件测试已覆盖缺席侧）。
4. **Low｜A-4 说明挤在约 172px 窄列折三行、末行孤行，右侧大片空白**。位置：`A4-capability-routes-topic-tagging-1440x900.png` 主题提取行。判断：不破版（无溢出 / 无重叠 / 无截断），只算工艺建议——放宽 `.swimlane__head` 列宽、让说明跨列或两行上限、或把文案收短（如「…与文章翻译（原文 / 译文切换）」）。
5. **Low｜A-3 报告把 1440 与 390 两张不同状态的图当同一状态描述**。见 A-3；行为合规，措辞需改。
6. **Low｜两张「独立证据」实为同文件**：`A2-feed-toggle-group-1440x900.png` 与 `A1-feed-toggle-after-reload-1440x900.png` 同 md5（`2fec1af589`）；`R2-fullview-capability-routes-1440x900.png` 与 `A4-capability-routes-topic-tagging-1440x900.png` 同 md5（`1065d85b79`），「整页抽检」没有提供额外证据。
7. **Low｜A-1「默认关」的实机证据只有 1440 一张**（390 的关态是重新关掉的）。
8. **观察｜R-2 的有正文文章正文出现未渲染的字面量 `##`**（`A3-translation-spinning-1440x900.png` / `A3-translation-spinning-390x844.png`），而同批 R-1 文章正文渲染正常；疑为种子正文单行拼接（无换行）导致 markdown 未解析，不是渲染回归，但建议用真实多行正文复拍一次确认。
9. **移交 code-review（不展开）｜`ArticleStatusMenu.vue:104-110` 的 `hasStatusSignal` 把 `showTranslationDetail` 计入状态图标出现条件**：只有翻译状态、无抓取/总结信号的文章现在也会出现工具栏状态图标（四态形态不变，但「出现与否」被翻译影响）；spec 要求「翻译状态 MUST NOT 改变状态图标的四态聚合」——形态未变、出现条件变了，无截图覆盖，请代码审查判定。
10. **移交 code-review（不展开）｜图上不可验的后端/接口断言**：A-4「与后端 `topic_tagging` 供血关系一致」、A-5「原文 md5 一字未改」、A-1「`GET /api/feeds` 的 `auto_translate` 变 true」。

#### 已知限制与不可验证项（汇总）

- 模型服务不可达（`http://10.11.12.111:8080/v1/models` connection refused）：真实翻译不会发生。A-5 的译文 / 译名是临时库种子；A-3 只验到「入队 + pending」，验不到译文落库后自动切译文；翻译作业一直停在 `pending`（无 worker claim）。
- 临时库种子（4 篇文章 + 1 个 feed）已随库删除；真库三项计数取证前后一致是报告的断言，本轮未复核数据库。
- 本轮为只读复核：未起浏览器、未重拍、未跑 go / pnpm；报告里「组件测试兜底」的说法本轮只做了测试文件与断言的阅读，没有实际执行测试。
- 目录实有 27 张 PNG（1440x900 ×17、390x844 ×10），27 张 IHDR 宽高与文件名逐一相符；派发 brief 写的「31 张」与磁盘不符。

#### 总评

六条必验的最新判定我都认可，**无改判**：A-1 / A-2 / A-3 / A-4 / A-5 / A-6 均为 pass，且每条依据点名的截图真实存在、IHDR 与声明视口一致、图上确有其物——第 6 行开关、三个内容源按钮、译文默认选中、断环转圈、路由说明里的「文章翻译」、浮层失败红字都能在图上看到。**可以进归档**；归档前建议做两件不阻断的事：① 补一次 R-3 delta（一张「未翻译 + feed 自动翻译关闭」的处理详情浮层），让 A-6 的证据落到终版产物并补上缺席侧；② 把「A-4 第一轮 fail 证据被同名覆盖」「A-5 译名首字被裁（既有 h1 溢出）」写进归档说明，后者建议单开 change 修。

## 复验轮（R-3）判定

> 本节是第三轮（R-3，`mode: delta`）复验，追加在 R-1 / R-2 与审查结论之后（同一 A-ID 按文件行序取最新）。本轮只做两件事：① 用 11:13 重建的静态产物（`front/.output/public` → `backend-go/frontend/`，11:14 铺盘，**未重启 5100 生产实例**）重拍 A-6 的四个子场景，替换掉 10:15 那批早于重建的旧证据；② 顺手确认 A-5 仍成立。A-1 / A-2 / A-3 / A-4 本轮不重跑，最新判定沿用上文。取证环境：临时库 `syntopica_uiverify_tmp`（先 `CREATE EXTENSION vector` 再起后端，避开上一轮的扩展缺失）+ 临时后端 `:5101`，真库零写入。

### A-6 处理详情浮层「翻译」行按需出现、失败时原因可见、状态图标四态不被污染【pass】

复验：`A6-translation-failed-detail-1440x900.png`、`A6-translation-pending-icon-1440x900.png`、`A6-translation-row-absent-1440x900.png`、`A6-no-status-icon-1440x900.png`、`A6-complete-with-translated-at-still-icon-1440x900.png`（五张 IHDR 实测均 1440x900，全部由本轮重建产物 + 临时库 `syntopica_uiverify_tmp` + `:5101` 实机拍，不复用 10:15 的旧图）。四个子场景的实际结果：

- **失败侧**（`A6-translation-failed-detail-1440x900.png`）：打开 `translation_status='failed'` / `translation_error='模型返回了未翻译的原文'` / 译文列为空的文章，浮层四行是 `全文抓取 = 抓取成功 / AI 总结 = 待总结 / 标签 = 待打标签 / 翻译 = 失败`（红字），下方红底那行就是失败原因原文；工具栏状态图标仍是原有四态里的琥珀时钟（`aria-label = 处理状态：排队中`，来自抓取完成 + 待总结链路），没有被翻译失败牵成红色 —— 四态聚合未被污染。
- **在途侧**（`A6-translation-pending-icon-1440x900.png`）：点 ⋯ 菜单「翻译本篇」后临时库 `articles.translation_status` 变 `pending`、`translation_jobs` 增 1 条（无 worker claim，一直停在 pending）；**状态图标出现**（点击前 DOM `document.querySelectorAll('.status-btn').length === 0`，点击并等一次重渲染后为 1，label `处理状态：排队中`），浮层里 `翻译 = 翻译中`（蓝色 `info`）。
- **缺席侧**（`A6-translation-row-absent-1440x900.png`，本轮新增）：文章 `translation_status='incomplete'` 且所属 feed `auto_translate=false`（源乙），浮层只有 `全文抓取 = 抓取成功 / AI 总结 = 待总结 / 标签 = 待打标签` 三行，**没有「翻译」行**（DOM 断言：`.asm-row` 里无以「翻译」开头的行）。
- **不撑图标侧**（`A6-no-status-icon-1440x900.png`，本轮新增）：翻译 `complete`（`translated_at` 为空）且没有抓取 / 总结 / 明细信号的文章，工具栏只剩 地球 / 收藏 / 全屏 / 新窗口 / ⋯ 五个按钮，**没有状态图标**（DOM `.status-btn` 计数 0，对照 `A6-translation-failed-detail-1440x900.png` 同一位置多一颗琥珀时钟）；同一判定在「翻译 `incomplete` + 所属 feed `auto_translate=true`」的文章上复现（点「翻译本篇」前 `.status-btn` 计数同为 0）——这正是 `hasStatusSignal` 收窄要解决的场景。
- **偏差（如实记，不改判）**：`complete` **且 `translated_at` 有值**的文章仍会出现状态图标。`A6-complete-with-translated-at-still-icon-1440x900.png` 里工具栏有琥珀时钟、浮层 `翻译 = 已翻译` + `翻译时间：2026-12-10 10:47`；根因是 `useArticleContentView.ts:245-260` 的 `detailLines` 把「翻译时间」算成明细行，命中 `hasStatusSignal` 的 `detailLines.length > 0` 分支，而不是四态被翻译状态污染。真实数据里 `complete` 基本都带 `translated_at`（翻译服务同写），所以「翻译 `complete` 不再单独撑起图标」实际只在 `translated_at` 为空时成立；要不要把「翻译时间」明细一并排除出图标信号，属实现口径，交 code-review 判定。

### A-5 有译文文章默认显示译文正文与译名，内容源分段出现「译文」且默认选中，可切回原文【pass】

复验：`A5-translated-default-r3-1440x900.png`、`A5-switch-back-original-r3-1440x900.png`（均 1440x900，本轮新文件名带 `-r3-` 后缀，不覆盖前两轮同名图）。打开临时库里 `translation_status='complete'` + `translated_title` / `translated_content` 齐备的文章：正文默认是中文译文（DOM 命中「复杂度很少以单个 bug 的形式出现」）、`h1` 是译名「软件复杂度的隐性代价（示例译名）」；⋯ 菜单「内容源」分段出现 `原始内容 / 译文` 两个按钮（该文没有 Firecrawl 全文，第三项不出现符合规则），`译文 aria-pressed=true`（默认选中）、`原始内容 aria-pressed=false`；点「原始内容」后 `h1` 回原题 `The Hidden Cost of Software Complexity (Sample)`、正文回英文原文、`原始内容 aria-pressed=true` / `译文 aria-pressed=false`，⋯ 菜单首项仍是「重新翻译」。A-5 故事成立，未新增 fail。

#### 本轮新增截图清单（R-3，同上目录根下）

| 文件 | A-ID | 视口 | 内容 |
| --- | --- | --- | --- |
| `A6-translation-failed-detail-1440x900.png` | A-6 | 1440x900 | 复验：翻译失败 → 浮层「翻译 = 失败」+ 失败原因红字（重建产物） |
| `A6-translation-pending-icon-1440x900.png` | A-6 | 1440x900 | 复验：入队后状态图标出现 + 浮层「翻译 = 翻译中」 |
| `A6-translation-row-absent-1440x900.png` | A-6 | 1440x900 | 复验：未翻译 + feed 自动翻译关 → 浮层无「翻译」行 |
| `A6-no-status-icon-1440x900.png` | A-6 | 1440x900 | 复验：翻译 complete（无 translated_at）、无其它信号 → 工具栏无状态图标 |
| `A6-complete-with-translated-at-still-icon-1440x900.png` | A-6 | 1440x900 | 偏差证据：complete 且有 translated_at → 图标仍在（来源「翻译时间」明细行） |
| `A5-translated-default-r3-1440x900.png` | A-5 | 1440x900 | 复验：默认译文 + 译名 + 「译文」默认选中 |
| `A5-switch-back-original-r3-1440x900.png` | A-5 | 1440x900 | 复验：切回「原始内容」，原文完整可读 |

> 本轮的同视口全量抽检直接用上面这批整页帧（每张都是 1440x900 的完整应用画面：顶栏 + 左栏 + 列表 + 阅读面板 + 浮层/菜单，不是裁剪片），不另拍一张：一张独立命名的 fullview 截图在当时浏览器守护进程报错后拍成了空白图（5.8 KB 纯白），已删除、未入账，避免拿无效图充数。

#### 本轮偏差与未覆盖（R-3）

- **未覆盖**：A-6 的「列表行状态浮层不被翻译行污染」仍无实机图（`row-status-popover` 只在列表行悬停 ⋯ 时出现，本轮没单独取证）；A-1 / A-2 / A-3 / A-4 本轮未重跑，判定沿用 R-2。
- **偏差**：见上文 A-6「偏差」条（`complete` + `translated_at` 仍会出现图标，来源是「翻译时间」明细行而非四态聚合）。
- **已知限制**（已并入「已知限制」节）：模型服务不可达；A-4 第一轮 fail 图被同名覆盖；阅读页 `h1` 首字被裁（既有问题，不判 fail）。

### R-3

- mode: delta
- parent: R-2
- items: A-6,A-5
- derived-from: front/app/features/articles/components/ArticleStatusMenu.vue → A-6（`hasStatusSignal` 收窄；A-5 本轮仅顺带复确认，无代码触达）
- budget: ok
- shots: A6-translation-failed-detail-1440x900.png, A6-translation-pending-icon-1440x900.png, A6-translation-row-absent-1440x900.png, A6-no-status-icon-1440x900.png, A6-complete-with-translated-at-still-icon-1440x900.png, A5-translated-default-r3-1440x900.png, A5-switch-back-original-r3-1440x900.png
