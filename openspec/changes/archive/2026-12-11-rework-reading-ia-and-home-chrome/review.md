# review：审查意见与处置

> 审查档：`code-review`（制品 + 实现一致性，2026-12-12）。
> 处置口径：High MUST 修；Medium MUST 修或补契约；Low 择机修并留痕。

## 结论

| 档 | 编号 | 结论 |
| --- | --- | --- |
| High | R-1 | 已修（`ArticleListPanelView.vue:236` + 测试） |
| Medium | R-2 | 已补契约（`design.md` D2b + delta spec 新 Scenario + `ui-design.md` 口径 + `tasks.md`） |
| Medium | R-3 | 已修（`tasks.md` 补 `## N. 测试` 节与 `<!-- doc-impact: standard, flow -->` 标记） |
| Low | R-4 | 已修（沿用 `ThemeToggle`，`aria-label` 恢复状态化） |
| Low | R-5 | 已修（补 DOM 顺序断言）；「键盘聚焦出气泡」无自动化覆盖 → 留人工实机判定 |
| Low | R-6 | 已修（`proposal.md` 补 `complexity` / `diagrams` 标记；`?lane=` 表述与 spec 对齐） |
| — | R-7 | 移交 ui-review（关注标签图标区分、控制条玻璃阴影、顶栏气泡排版） |

**待处理：0**。

---

### R-1 2026-12-12【High】列表范围条数在空态 / 加载态 / 错误态显示 0
- **状态**：已修复

- **证据**：`ArticleListPanelView.vue:236` 新分支 `v-if="scopeLabel"` 恒渲染条数，而 `FeedLayoutShell` 的 `scopeLabel` 所有路径都返回非空串（兜底「全部文章」）→ 旧守卫 `v-else-if="articles.length && total > 0"` 成死代码；`paginationState.total` 初值 0，首屏加载 / 空范围 / 请求失败时显示「全部文章 0」「收藏 · 0 篇」。
- **违反**：主 spec `openspec/specs/reading-list-panel/spec.md:117`「空态 MUST NOT 填 0，MUST NOT 显示具体读数」——本 change 未 MODIFIED 该条。
- **加重**：新增用例 `ArticleListPanelView.test.ts:127` `['未分类文章', 0, '未分类文章 · 0 篇']` 把违规锁成了期望。
- **处置**：条数改为「有文章且 `total > 0`」才渲染；空 / 加载 / 错误态只留范围短语（范围不是读数）。测试改为断言「`total === 0` 时不出现 `· 0 篇`」，覆盖空 / 加载 / 失败三态。
- **状态**：已修。

### R-2 2026-12-12【Medium】新增「返回全部文章」退回入口——做了但 design / spec / tasks 都没写
- **状态**：已修复

- **证据**：`AppSidebarView.vue:129-139,229` 返回键显隐条件从 `activeFolder || watched-tags` 扩成 `returnsToFolder || favoritesOnly || selectedBoard`。
- **必要性**：分段控件移除后，它是 embedded 下**唯一**能退出收藏的路径（`handleFavoritesClick` 只置 true，不清 `favoritesOnly`）。
- **违反**：`ui-design.md:123`「不新增交互路径」；design D2 与 delta spec 只写「分段移除、`favoritesOnly` 不删」。
- **处置**：判定为**必要且正确**，但契约 MUST 补齐：
  - `design.md` 增 D2b（返回键承接「回到全部」的职能）与实现要点；
  - delta spec 的 MODIFIED「三栏阅读层」第 3 条补该规则，并新增 Scenario「收藏态退得出」；
  - `ui-design.md` 的「不新增交互路径」改为「分段控件退出职能迁移到顶行返回键，不是新增业务路径」；
  - `tasks.md` 第 2 节补该实现项，Scenario 映射表补一行。
- **既有覆盖**：`AppSidebarView.test.ts:130`（点「返回全部文章」）与 `FeedLayoutShell.test.ts:694`（收藏 / 关注 / 版块 / 返回全部各只拉一次对应范围）本就覆盖该行为。
- **状态**：已修（契约补齐，代码未动）。

### R-3 2026-12-12【Medium】tasks.md 尾三节不齐，归档门禁会红
- **状态**：已修复

- **证据**：`bash scripts/harness/check-tasks-tail.sh <change>` → 缺「## N. 测试」与 `<!-- doc-impact: domain -->`。
- **处置**：重排尾三节为「## 8. 测试」「## 9. 验证」「## 10. 文档」，测试任务集中到测试节（9 条断言清单），并在测试节加 `<!-- doc-impact: standard, flow -->`。
- **状态**：已修。

### R-4 2026-12-12【Low】主题切换没用 `ThemeToggle`，可访问名丢了方向
- **状态**：已修复

- **证据**：`HomeReadingLayer.vue:44-48` 原为手搭 `AppButton` + `Icon`，`aria-label` 固定「切换深浅主题」；`ThemeToggle.vue` 自身的 `aria-label` 是状态化的（`isDark ? '切换为浅色模式' : '切换为深色模式'`）。
- **违反**：`ui-design.md` 的 Component Reuse 表写「沿用 `ThemeToggle`」「行为不动」。
- **主线程判定**：主线程先前口头认可「静态文案」，经 review 指出与 `ui-design.md` 冲突后**改判**——以契约为准。
- **处置**：顶栏主题按钮改用 `<ThemeToggle variant="icon" size="sm" />`，外套 `AppTooltip` 气泡（文案同样状态化）；`ThemeToggle.vue` 增 `title?: string | null` prop（默认 `undefined` 保持原行为，传 `null` 去掉原生 title，避免与气泡双提示）；相关测试断言改状态化。
- **状态**：已修。

### R-5 2026-12-12【Low】三处断言偏弱，其中「键盘聚焦出气泡」全仓无自动化覆盖
- **状态**：已修复

- **证据**：`FeedLayoutShell.test.ts` 的 `focus()` 断言只能证「没被打原生 disabled」，证不了 Tab 顺序；`HomeControlBar.test.ts` 标题写「阅读层主题传入后」但只切 prop；`HomeForegroundDock.test.ts` 的 `placement="right"` 靠 stub 透传间接读出。气泡聚焦靠 Reka `TooltipTrigger` 的 `focus → onOpen`，**未浏览器实测**。
- **处置**：
  - 补 DOM 顺序断言（折叠 → 全部已读 → 主题 → 返回），保留 `focus()` 断言（它验的是「被拦时仍可聚焦」，有意义）；
  - 「气泡在键盘聚焦时出现」**留人工实机判定**，进 `ui-verification/report.md`，并注明自动化未覆盖的原因（Reka 内部实现，jsdom 无法触发真实 focus 事件链）。
- **状态**：已修（部分留人工）。

### R-6 2026-12-12【Low】proposal 制品两处不一致
- **状态**：已修复

- **证据**：`proposal.md` 缺 `<!-- complexity -->` / `<!-- diagrams -->`（近 6 个归档 change 均有）；`proposal.md:44` 仍写「可带 `?lane=`」，与 design D9 / delta spec「MUST NOT 带 `?lane=`」相反。
- **处置**：补 `<!-- complexity: complex -->` 与 `<!-- diagrams: none(...) -->` 标记；`?lane=` 表述改为「**不带** `?lane=`——desk 页不消费该参数」。
- **状态**：已修。

### R-7 2026-12-12【Low】移交 ui-review 的三处视觉项
- **状态**：已修复（第 1 项已在修复批次还原图标区分；第 2、3 项转 ui-review 实机判定）

以下不归 code-review 判（只报位置与现象），转 UI 验收档：

1. `AppSidebarView.vue:308,318`：关注标签的抽象 / 具体原本靠 `tag` / `tag-multiple` 两种图标区分 → **主线程复核后判定为本 change 造成的退化，已在修复批次中还原**（抽象 `mdi:tag-multiple`、具体 `mdi:tag`，收藏 `mdi:star`）；该项转由 ui-review 复核还原后的视觉可辨性。
2. 控制条套 `AppGlassSurface` 后多了 hover 抬到 `--shadow-strong` 与进场位移动画，与 ui-design「单层软阴影」口径需双主题实机看。
3. 顶栏四个 `tone="surface"` 气泡都是纯文本，内边距 / 字号取决于 Nuxt UI 类合并，需实机看。

## 目标对账

- G1：到了 —— 阅读层顶栏那行工具栏整行删除；动作分流（全部标记已读→列表标题行、主题切换→顶栏控制条、返回地图→左栏顶行返回控件并按层级返回）；左栏顶部折叠入口按用户二次拍板撤除（底层 `toggleSidebar` 与 48px 窄条视图保留）
- G2：到了 —— 左栏第一分区改「我的关注」，收藏移入并复用既有 `favorite=true` 过滤；顶部「全部｜收藏」分段移除；「未分类」挪进「分类」区并合并为一份渲染；各分区名称单行省略、右侧计数完整可见
- G3：到了 —— 首页控制条改统一玻璃外壳（`AppGlassSurface`）+ 显式 `--font-sans`，本地背景 / 描边 / 阴影删净；前景坞最左 56px 折叠竖条补「点击收起 / 点击展开」动态气泡（展开态向上、折叠态向右，不挤占四格内容）；04 格「读日报」跳既有独立日报页 `/tags/<boardId>/<date>`（零额外请求、不带 `?lane=`）

## 第二轮：ui-review（UI 验收，2026-12-12）

> 依据：`ui-verification/` 下 14 张实机截图（逐张看图 + 像素对比度实测）。

### R-8 2026-12-12【High】`AppTooltip` 的 `placement` 全仓失效，折叠竖条气泡压住四格内容
- **状态**：已修复
- **证据**：`AppTooltip.vue:40` 把 `placement` 传给 `UTooltip`，但 Nuxt UI v3 的 Tooltip **没有 `placement` prop**（只认 `content.side`，默认 `bottom`）→ 全仓 `AppTooltip` 的 top / right / left 一律失效。实机 DOM：展开态 `data-side="bottom"`（压住 01 格第一排源图标），折叠态 `data-side="top"`（契约要求向右）。
- **违反**：`specs/home-pipeline-map`「展开态 MUST 向上、折叠态 MUST 向右、气泡 MUST NOT 挤占四格内容」+ `ui-design.md` 改道记录。
- **处置**：`AppTooltip` 把 `placement` 正确映射到 `content.side`（保留 8px 间距与碰撞回退，字符串 / 多行 / 自绘插槽三种用法继续可用）；全仓 79 处调用逐一排查（55 处省略方向、20 处显式 bottom 行为不变，其余 4 处：折叠竖条 top/right、两处「回到顶部」left、「全部标记已读」改 top）。实机复拍确认两态方向正确且不压内容。
- **移交 code-review 的那项**（「AppTooltip 的 placement 是组件级缺陷，影响全仓所有 top/right/left 气泡」）并入本条。

### R-9 2026-12-12【Medium】左栏版块行的标签数被右边缘截断
- **状态**：已修复
- **证据**：「中东地缘政治与美伊关系 13…」「生成式 AI 与大模型厂商 1459」→ 数字被切（1459 只剩 145）。根因：`AppSidebarView.vue:357` 标签 span 缺 `flex-1 min-w-0`；`AppSidebar.css:145` 的 `.count` 缺 `shrink-0`。
- **违反**：版块计数（标签数）属契约信息，数字不可读即信息丢失。
- **处置**：根因是 `.app-sidebar` 的横向 flex 让折叠钮独占 48px 一列、`.sidebar-content` 缺 `min-width:0` 被 `truncate` 标签撑到 ~211px 超出侧栏被 `overflow:hidden` 裁掉。改为纵向 flex + `.sidebar-content { flex:1 1 auto; min-width:0 }` + `.count { flex:0 0 auto; margin-left:auto; white-space:nowrap }` + 标签 span `min-w-0 flex-1 truncate`；分类 / 版块 / 关注标签 / 收藏 / 全部关注同类问题一并修。左栏宽度契约（256 / 48）未动。

### R-10 2026-12-12【Low】dark 下「关注标签」小标题对比度 ≈2.77:1（低于弱化 3:1）
- **状态**：已修复
- **证据**：文字 `(121,127,126)` / 底 `(50,61,57)` ≈ 2.77:1；editorial 同项 3.03:1 勉强达标。根因：走了 `opacity: .5` 一档。
- **违反**：`ui-design.md` State Matrix「弱化 ≥ 3:1」。
- **处置**：改用既有 `--glass-text-secondary`，实测 dark 6.76:1 / editorial 6.72:1；未改全局 token。

### R-11 2026-12-12【Low】「全部标记已读」气泡遮住第一张卡片标题
- **状态**：已修复
- **证据**：`impl-reading-focus-1440-editorial.png` 气泡盖住「A股重大调整！震荡原」上半行。
- **处置**：R-8 修好后 `placement="top"` 生效，实机复拍确认气泡不再遮住首卡标题。

### R-12 2026-12-12【High】「全部标记已读」被拦时，鼠标点击路径没有任何可见反馈
- **状态**：已修复
- **证据**：实机点击被拦按钮时，气泡立即关闭（Reka `TooltipTrigger` 在按下 / 点击时调 `onClose`），页面也**没有出现 toast**（`notify.warn` 已入队但 toast 约 300ms 后仍透明、约 850ms 才可见）→ 用户点了得不到任何反馈。键盘聚焦路径正常（`aria-disabled=true`、`disabled=false`、`tabIndex=0`）。
- **违反**：「三栏阅读层」MODIFIED 与「列表标题行常驻显示当前范围」ADDED「拦截与原因说明 MUST 保留」。
- **处置**：被拦时**受控打开**原因气泡（`ArticleListPanelView.vue`），不发事件、不发批量操作请求；`AppTooltip` 未传 `open` 时保持原行为（79 处用法不受影响）；实测点击后气泡出现、无额外 toast、按钮仍可聚焦。

### R-13 2026-12-12【Low】`HomeMap.test.ts` 减动模式用例缺 `settleScene()`，场景 ready 断言假红
- **状态**：已修复
- **证据**：场景初始化依赖 three 的**动态 import**，需 `await vi.dynamicImportSettled()` 才 settle；该用例只 `await flushPromises()` → `sceneReady=false` → 「播放昼夜循环」按钮带 `disabled`，断言假红（单独跑也红）。
- **处置**：该用例改用文件内既有的 `settleScene()`（与其它用例一致）。属测试时序修正，产品行为无变化（实机首页正常渲染）。

### 第二轮观察（不判问题）
- 控制条 hover 阴影是单层 `--shadow-strong`，符合「单层软阴影」。
- 焦点环用 `--color-input-focus`、与 `AppTabs.vue:94` 写法一致，2px 未被裁切。
- 截图子线程报的「dark 下卡片标题偏暗」**不成立**（实测 13.4:1）。
- dark 下左栏版块区对比度达标。

## 审查中确认无问题的部分

- **G1**：`aria-disabled` / `aria-describedby` / sr-only 原因节点原样保留，`markAllReadBlock` 四种拦截未动；DOM 顺序 = 折叠 → 全部已读 → spacer → 主题 → 返回；按钮本体文字为空有用例。
- **G2**：embedded 走 `favoritesOnly`（`buildArticleFilters` → `favorite=true`），非 embedded 走 `selectedCategory='favorites'`；无第三套收藏状态；「未分类」只剩一份渲染，四种组合均覆盖。
- **G3**：根元素确为 `AppGlassSurface as="header"`；本地 `background` / `border` / `box-shadow` 与 `--bar-line` 已删，`--bar-surface` 保留；`font-family: var(--font-sans)`、`border-radius: 16px` 在。
- **G4**：只包了一层 `AppTooltip`（`placement="right" :delay="400" multiline`），`aria-expanded` / `aria-label` 在，56px / 坞高 / 偏好存储的 CSS 一行没动。
- **G5**：`latestReportDate` 本就是 `overview.boards[].reportDate` 的最大值，正常路径零请求；兜底与 `HomeDailyReportLayer.vue` 同口径；目标路由存在；不带 lane；解析失败 `notify.error` 留首页；⑩ 站与 ⑧ 站调用方保留。
- **红线扫描**：diff 新增行无 `transition` / `animation` / `backdrop-filter` / 全局 token 改动；新增 mdi 图标全在本地子集，运行时零联网。
