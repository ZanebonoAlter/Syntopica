# tasks：阅读层信息架构 + 首页 chrome 调整

> 五个目标（G1–G5）拆成实现批次。每批 MUST 跑完自己的验收命令再进下一批。
> 白名单外的文件一律不动；`front/app/features/tags/**`、`front/app/features/home/scene/**`、`backend-go/**` 禁止修改。

## 0. 前置 → G3

- [ ] 跑 `bash scripts/harness/intent-check.sh openspec/changes/rework-reading-ia-and-home-chrome --phase apply`
- [ ] 确认 `ui-design.md` 头部 `ui-approval: approved`（用户 2026-12-11 批准原型）
- [ ] 重新生成 iconify 子集：加 `mdi:map`（返回地图）→ `pnpm generate:icons`，核验 `front/app/assets/iconify-subset.json` 里有 `mdi:map`，且运行时零联网

## 1. 阅读层顶栏工具栏删除与四动作分流 → G1

> 2026-12-12 用户实机验收后改道：原方案「四个动作改 icon 留在顶栏」作废，那行工具栏整行删除。

- [ ] 删除 `.embedded-list-tools` 整块与它的 CSS（`FeedLayoutShell.vue:701` 起、`:904-912`、`:931-932`）；窄屏的 `mdi:menu` 抽屉入口**保留**
- [ ] **折叠左栏 → 左栏顶部**（`AppSidebarView.vue`）：icon `chevron-left`/`chevron-right`，`aria-label`「折叠左栏」/「展开左栏」，保留 `aria-expanded`；折叠态（48px 窄条）也能展开；MUST NOT 与左栏顶行的三个跳转项挤在一起
- [ ] **全部标记已读 → 列表面板标题行**（`ArticleListPanelView.vue` 的 `.panel-header`，与刷新图标、范围指示、条数并列）：icon `check-all`；`markAllReadBlock` / `aria-disabled` / `aria-describedby` / `handleMarkAllRead` 整套拦截机制**原样搬过去**，MUST NOT 退化成原生 `disabled`
- [ ] **主题切换 + 返回地图 → 首页顶栏控制条右端**（`HomeControlBar.vue`）：主题用 `ThemeToggle`（状态化 `aria-label`），**始终显示**；返回地图用 `mdi:map`，**仅在阅读层打开时显示**，点击关闭阅读层回地图
- [ ] 新位置的按钮 MUST 有**可见焦点环**（实机发现：icon 按钮聚焦时只有气泡提示焦点，焦点本身看不清）
- [ ] 测试：工具栏不再渲染；四个动作各自仍有入口且行为不变（含拦截）；返回地图的显示条件

## 2. 左栏 IA 重排 → G2

- [ ] `AppSidebarView.vue`：h2「文件夹」→「我的关注」（embedded only）
- [ ] 「我的关注」分区 = 收藏入口 + 关注标签小节；收藏用 `mdi:star`，关注标签用 `mdi:heart-outline`（不共用图标）
- [ ] 收藏入口复用既有 `favoritesClick` emit 与 `handleFavoritesClick`，MUST NOT 引入第三套收藏状态；`favoritesOnly` ref 保留
- [ ] 顶部「全部/收藏」分段移除；左栏顶行返回键扩成「文件夹 / 关注标签 / 收藏 / 版块 视图下都出现、点了回到全部」（分段控件退出职能的迁移）
- [ ] 「未分类」挪进「分类」区：合并 embedded 与非 embedded 两份重复实现成一份，覆盖两种模式 × `activeFolder` 两种状态
- [ ] 「关注标签」小标题显隐条件不动；「版块」分区不动
- [ ] 测试：收藏入口能筛出收藏；顶部无分段；未分类入口在两种模式与两种 `activeFolder` 下都在；图标不共用

## 3. 列表范围指示 → G2

- [ ] `FeedLayoutShell.vue` 侧拼好范围短语（版块 > 关注标签 > 收藏 > 分类/源 > 全部），传给 `ArticleListPanelView`
- [ ] `ArticleListPanelView.vue` / `ArticleListPanelShell.vue` 加 prop 并渲染「范围 · N 篇」
- [ ] 条数复用既有 `props.total`，MUST NOT 新开请求
- [ ] 测试：四个范围的指示文案正确；指示与实际过滤一致

## 4. 首页控制条玻璃化 → G3

- [ ] `HomeControlBar.vue` 根元素换 `<AppGlassSurface as="header" class="home-control-bar" :data-control-theme="theme">`
- [ ] 删掉本地 `background` / `border` / `box-shadow`（MUST NOT 靠产物顺序决胜）；保留 `border-radius: 16px`
- [ ] 显式 `font-family: var(--font-sans)`；`--bar-surface` 变量若别处还在用则保留定义
- [ ] 实机双主题验对比度：主/次 ≥ 4.5:1、弱化 ≥ 3:1（不达标 MUST 报契约修订，MUST NOT 私自调色）
- [ ] 测试：控制条使用玻璃外壳且本地无背景样式；字体为 `--font-sans`

## 5. 四格折叠竖条气泡 → G3

- [ ] `HomeForegroundDock.vue` 的 `.dock-controls` chevron 按钮加 `AppTooltip`：展开态「点击收起」/ 折叠态「点击展开」
- [ ] 复用坞内既有 `AppTooltip` 形态（`:delay="400" multiline`）；保留 `aria-expanded` / `aria-label`
- [ ] 56px 列宽、四格布局、坞高与折叠偏好 MUST NOT 变；气泡展开态向上、折叠态向右
- [ ] **修实机缺陷**：展开态气泡向右展开时压住了 01 格第一排 feed 图标 —— 气泡 MUST NOT 挤占四格内容（口径：展开态向上、折叠态向右）
- [ ] 测试：两种状态的气泡文案

## 6. 「读日报」跳独立日报页 → G3

- [ ] 解析 `{ boardId, date }`：用首屏快照 `overview.boards` 按 `reportDate === latestReportDate` 配对（MUST NOT 额外发请求）
- [ ] 配对不到 → 回落既有 `/daily-reports/today?date=`；仍失败 → 留在首页 + 提示（MUST NOT 跳空白页）
- [ ] `pages/index.vue` 收到后 `router.push('/tags/<boardId>/<date>')`，**不带** `?lane=`
- [ ] `HomeDailyReportLayer` 组件与既有调用方（⑧ 站详情行）保留，MUST NOT 连带删
- [ ] ⑩ 站（日报社）不动
- [ ] 测试：跳转目标路由正确；解析失败时留在首页

## 7. Review 与门禁 → G1

- [ ] 派 `code-review` 子线程（审制品 + diff：契约对不对、实现有没有兑现契约、跨模块一致性），意见按 High / Medium / Low 处置后写入 `review.md` 建账
- [ ] `bash scripts/harness/intent-check.sh openspec/changes/rework-reading-ia-and-home-chrome --phase apply`
- [ ] `bash scripts/harness/check-standards.sh --change rework-reading-ia-and-home-chrome`
- [ ] `bash scripts/harness/doc-impact.sh verify openspec/changes/rework-reading-ia-and-home-chrome/`
- [ ] `bash scripts/harness/scenario-trace.sh openspec/changes/rework-reading-ia-and-home-chrome`
- [ ] `bash scripts/harness/review-trace.sh openspec/changes/rework-reading-ia-and-home-chrome`
- [ ] `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-reading-ia-and-home-chrome`

## 8. 测试 → G1

<!-- doc-impact: standard, flow -->

- [ ] 顶栏四动作：折叠 / 全部已读 / 主题 / 返回，行为与改版前一致；被拦时仍可聚焦并读到原因（`FeedLayoutShell.test.ts`）
- [ ] 左栏「我的关注」：收藏入口触发 `favorite=true`；「未分类」入口在 embedded × 非 embedded、`activeFolder` × 非 `activeFolder` 四种组合下都在（`AppSidebarView.test.ts`）
- [ ] 列表范围指示：版块 / 关注标签 / 收藏 / 分类源 / 全部 五档文案正确，且不额外发请求（`ArticleListPanelView.test.ts`）
- [ ] 控制条用玻璃外壳且本地无背景样式；字体为 `--font-sans`（`HomeControlBar.test.ts`）
- [ ] 折叠竖条两态气泡文案（`HomeForegroundDock.test.ts`）
- [ ] 读日报：跳转目标路由正确、零额外请求、解析失败时留在首页（`HomeMap.test.ts`）
- [ ] 主题按钮沿用 `ThemeToggle` 且 `aria-label` 随当前主题变化（`HomeControlBar.test.ts`）；阅读层内**不再**有主题按钮（`HomeReadingLayer.test.ts`）
- [ ] 空态不填 0：列表标题在 `total === 0` 时 MUST NOT 显示「· 0 篇」（`ArticleListPanelView.test.ts`）
- [ ] 图标子集自洽：源码用到的 `mdi:*` 全在 `front/app/assets/iconify-subset.json`，运行时零联网（`app/features/home/iconSubset.test.ts`）

## 9. 验证 → G1

- [ ] `cd front && pnpm lint` → 0 error
- [ ] `cd front && NODE_OPTIONS=--max-old-space-size=3584 pnpm exec nuxi typecheck` → 无类型错误
- [ ] `cd front && pnpm test:unit app/features/home app/features/shell app/components/ui --maxWorkers=2` → 全绿
- [ ] `cd front && pnpm build` → 构建成功（**主线程统一跑**）
- [ ] `bash scripts/dev/deploy-frontend.sh` → 静态产物铺到 `backend-go/frontend/` 并健康检查通过
- [ ] agent-browser 实机验收五条路径（首页 → 点读文章 → 阅读层顶栏 hover / 键盘聚焦；首页 → 点读日报 → 独立日报页 → 返回；首页 → 折叠条 hover；首页 → 控制条双主题；左栏收藏 / 关注标签筛选），双视口 1440×900 + 1920×1080，判定建账 `ui-verification/report.md`

### Scenario 映射

| Scenario | 测试文件 |
| --- | --- |
| 判据缺失时顶栏不写全线正常 | front/app/features/home/components/HomeMap.test.ts |
| 三态优先级 | front/app/features/home/components/HomeMap.test.ts |
| 点「N 站需要关注」聚焦到站 | front/app/features/home/components/HomeMap.test.ts |
| 只有关注时显示留意 | front/app/features/home/components/HomeMap.test.ts |
| 空库显示全局问题 | front/app/features/home/components/HomeMap.test.ts |
| 顶栏不放主题切换 | front/app/features/home/components/HomeControlBar.test.ts |
| 控制条用玻璃外壳且不自带底色 | front/app/features/home/components/HomeControlBar.test.ts |
| 阅读层打开时控制条同色 | front/app/features/home/components/HomeControlBar.test.ts |
| 阅读层切主题地图不变 | front/app/features/home/scene/dayNight.test.ts |
| 暗色主题下地图 DOM 层可读 | 人工（双主题实机截图判定，见 ui-verification/report.md） |
| 浅色主题下观感不变 | 人工（双主题实机截图判定，见 ui-verification/report.md） |
| 左栏两级 | front/app/features/shell/components/AppSidebarView.test.ts |
| 三个跳转项保留 | front/app/features/shell/components/AppSidebarView.test.ts |
| 点版块在阅读层内过滤 | front/app/features/shell/components/FeedLayoutShell.test.ts |
| 版块不新开轮询 | front/app/features/shell/components/FeedLayoutShell.test.ts |
| 收藏态退得出 | front/app/features/shell/components/AppSidebarView.test.ts |
| 收藏移入「我的关注」且仍能筛出收藏 | front/app/features/shell/components/AppSidebarView.test.ts |
| 未分类入口不消失 | front/app/features/shell/components/AppSidebarView.test.ts |
| 顶栏 icon 按钮的行为不变 | front/app/features/shell/components/FeedLayoutShell.test.ts |
| 顶栏放主题切换 | front/app/features/home/components/HomeControlBar.test.ts |
| 阅读层打开时顶栏有返回地图 | front/app/features/home/components/HomeControlBar.test.ts |
| 没开阅读层时没有返回地图 | front/app/features/home/components/HomeControlBar.test.ts |
| 列表头部显示当前范围 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 收藏范围有指示 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 关注标签范围有指示 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 全部范围有指示 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 指示不引发额外请求 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 全部标记已读在标题行且拦得住 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 展开态悬停折叠竖条 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 折叠态悬停折叠竖条 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 点「读日报」进独立页 | front/app/features/home/components/HomeMap.test.ts |
| 跳转不额外发请求 | front/app/features/home/components/HomeMap.test.ts |
| 解析不到时留在首页 | front/app/features/home/components/HomeMap.test.ts |

## 10. 文档 → G2

- [ ] `docs/reference/flow/reading.md`：左栏「我的关注」分区 + 收藏入口 + 列表范围指示 + 顶栏工具栏删除与四动作分流，归档前补「业务约束与不变量」与变更溯源
- [ ] `docs/reference/flow/home-pipeline.md`：控制条玻璃化 + 折叠竖条气泡 + 读日报跳独立页，归档前补变更溯源
- [ ] `docs/reference/standard/frontend/layout.md`：若引入新的固定视口栅格或浮层层级，补登记
- [ ] `docs/reference/standard/frontend/theming.md`：若控制条新增 token，补登记
