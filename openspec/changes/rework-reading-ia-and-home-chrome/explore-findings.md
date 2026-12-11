
## 首页读日报跳转与阅读层顶栏改 icon 的实现定位
<!-- goal: none -->

1) 读日报跳转：HomeForegroundDock:112 04 格按钮 emit('open-report') 无载荷 → HomeMap:346 openLatestDailyReport() 只取 derived.latestReportDate（date 无 boardId）→ pages/index.vue:66 openDailyReport 转 number 后给 HomeDailyReportLayer。boardId 其实已在 snapshot.overview.boards（RadarBoard: boardId+reportDate，服务端按 attention 降序），只差一根管道；取 `boards.find(b=>b.reportDate===latest)` 与 HomeDailyReportLayer 兜底同口径，零新请求。目标路由 /tags/[boardId]/[date] 已存在并校验参数（非法日期反查最近一期 replace）。
2) 阅读层顶栏 .embedded-list-tools 是 v-if="embedded" 独占（FeedLayoutShell:701），非 embedded 走 LayoutAppHeader=AppHeaderShell→AppHeaderView（header.app-header，:151-171 有 openDrawer / toggleSidebar 图标按钮）。四个按钮：窄屏 drawer 触发(702-707) / 折叠文件夹文字按钮(708-710) / 全部已读(712-717, markAllReadBlock:570 + reasonId:581) / slot embedded-actions(719-720) 由 HomeReadingLayer:39-42 注入 ThemeToggle+返回地图。折叠 toggleSidebar:666-668，折叠宽度 48px（AppSidebarView:216 内联 style），展开 256（SIDEBAR_DEFAULT_WIDTH，constants.ts:15）。
3) 列表标题行：ArticleListPanelView:233-244 panelTitle(:112-118 由 selectedCategory/currentFeed 推导) + props.total。范围原料都在 FeedLayoutShell：selectedCategory:66 / selectedBoard:68 + boards:69(HomeBoard.id,label) / selectedFeed:67 / favoritesOnly:111 / selectedWatchedTagId:177 + watchedTags:176(WatchedTag.label) / startDate:49 endDate:50；ArticleListPanelView 目前不接收 selectedBoard/favoritesOnly/watchedTag，需加 props 或在 shell 侧拼短语传下去。
4) AppGlassSurface 已支持 as（props as?:string 默认 div + <component :is>），既有 as="aside"(AppSidebarView:216)、as="section"(HomeForegroundDock:134)。HomeControlBar 根是 `<header class="home-control-bar">`(:80)，自身写了 background:var(--bar-surface)/border/box-shadow(:178-197) + 未声明 font-family；改成 <AppGlassSurface as="header" class="home-control-bar"> 即可，但本地 background/border/box-shadow 必须删掉（同特异性靠产物顺序不可依赖）。
5) AppSidebarView h2「文件夹」:272 与其中的「未分类」块 :273-282 都是 embedded+!collapsed+!activeFolder 限定；关注标签小标题 :283-286 两种模式都有（v-if 只判 collapsed/activeFolder）；「分类」h2 :348 两种模式都有；非 embedded 的未分类块 :407-413（条件 `showUncategorized && (activeFolder || (!embedded && uncategorizedFeeds.length>0))`）。非 embedded 左栏是同一组件另一分支（embedded prop 分叉，无「文件夹」h2，用 :244 收藏夹 + :238 全部文章），改名不影响它。

**引用**：front/app/features/home/composables/deriveHomeMap.ts:latestReportDate、front/app/features/home/components/HomeForegroundDock.vue:112、front/app/features/home/components/HomeMap.vue:346、front/app/components/ui/AppGlassSurface.vue、front/app/features/shell/components/FeedLayoutShell.vue:701、front/app/features/shell/components/ArticleListPanelView.vue:112、front/app/features/shell/components/AppSidebarView.vue:272

<!-- pinned 2026-12-11T00:03:23Z -->

## 左栏右侧计数被裁的真因与修法
<!-- goal: none -->

实机「130 显示成 13 / 1450 显示成 145」不是数字元素本身的问题，是左栏内容区整体宽过侧栏后被 `aside{overflow:hidden}` 裁掉，两层成因：

1) `AppSidebar.css` 的 `.app-sidebar` 是 `display:flex` 行向，而折叠钮 `.reading-sidebar-controls`（AppSidebarView 内，展开态恒渲染）是**在流的 flex 兄弟**，独占 48px 一列 → `.sidebar-content` 只拿到 256-48=208，且整块右移 48px（实机截图里所有行缩进 ~48px 即此）。
2) `.sidebar-content` 是 flex 项但没 `min-width:0`（默认 auto），行内 nowrap 标签（关注标签 `truncate` 无 min-w-0、分类名无 truncate）把它的 min-content 顶到 ~211+ → 滚动容器反而比侧栏宽，溢出被 aside 裁；行是它 100% 宽，所以计数行一起右移出可视区（`.category-btn` 211 vs 行内容 190 即此差）。

修法：`.app-sidebar{flex-direction:column}`（折叠钮独占顶行、内容吃满 256-16）＋`.sidebar-content{flex:1 1 auto;min-height:0;min-width:0}`（去掉 height:100%）＋`.category-item/.category-btn{min-width:0}`、`.category-btn{flex:1 1 0%}`＋`.count{flex:0 0 auto;margin-left:auto;white-space:nowrap}`＋`.badge{flex-shrink:0}`；模板把版块/未分类/分类/关注标签/全部关注/全部文章/收藏夹/叙事工坊/发现订阅源/文章搜索/收藏的标签 span 统一成 `min-w-0 flex-1 truncate`（数字恒完整、名字该省略时省略）。回归测试在 `AppSidebarView.test.ts`「行右侧计数不被裁」。

顺带发现非本 change 红线：`app/assets/css/scrollbar-style.test.ts` 表里仍列 `SettingsTabsNav.vue` 的 `.settings-tabs-nav__track`（该类已不存在，工作区干净），已 test-patrol 登记。

**引用**：front/app/components/layout/AppSidebar.css:.app-sidebar、front/app/components/layout/AppSidebar.css:.sidebar-content、front/app/components/layout/AppSidebar.css:.category-btn、front/app/components/layout/AppSidebar.css:.count、front/app/features/shell/components/AppSidebarView.vue:.reading-sidebar-controls、front/app/features/shell/components/AppSidebarView.vue:board-row、front/app/features/shell/components/AppSidebarView.test.ts:行右侧计数不被裁

<!-- pinned 2026-12-11T05:49:05Z -->
