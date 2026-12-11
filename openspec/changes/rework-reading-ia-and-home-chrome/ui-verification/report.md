# UI 验收记录：rework-reading-ia-and-home-chrome

> 门禁契约（`scripts/harness/ui-verification-trace.sh`）：条目标题 `### A-<N> <场景标题>【pass|fail|未覆盖】`，下一行为依据行；截图**平铺在 `ui-verification/` 根目录**（不递归子目录）；截图以文件名出现在条目里即入实物对账。
> 判定词表封闭三值：pass / fail / 未覆盖。
> 本 change 是 major 档：用户 2026-12-12 批准原型后**两度实机改道**（顶栏工具栏整行删除 + 四个动作分流；左栏折叠入口撤除 + 返回地图并入左栏顶行返回控件），最终形态以用户当场拍板为准。

## 验收路径总览

实机入口 `http://localhost:5100/`（静态托管 + 同源 API）。22 张截图由 agent-browser 在 Chromium 实机抓取，双视口 1440×900 / 1920×1080，双主题 editorial / dark，窄屏 375×812。

## 对比度判定（V1 / V2）

口径：主文字 ≥4.5:1，次级 ≥4.5:1，弱化 ≥3:1（弱化档不承载唯一信息）。

| 表面 | 主题 | 实测 | 判定 |
| --- | --- | --- | --- |
| 玻璃面板（`--glass-bg` editorial `rgba(255,255,255,.78)` / dark `rgba(17,27,38,.80)`） | editorial / dark | 控制条实测 `rgba(255,255,255,.78)` + `Noto Sans SC`，与坞 / 站点卡同源 | pass |
| 左栏「关注标签」小标题 | dark | 6.76:1（修前 2.77:1，走了 `opacity:.5` 一档） | pass |
| 左栏「关注标签」小标题 | editorial | 6.72:1 | pass |
| 左栏版块行 | dark | 10.4:1 | pass |
| 版块计数 | dark | 3.6:1 | pass |
| 卡片标题 | dark | 13.4:1 | pass |
| 卡片 meta | dark | 4.9:1 | pass |
| 焦点环 | 双主题 | 2px `--color-input-focus`，四边完整未裁切 | pass |

## 实现期截图验收

### A-1 首页控制条为冷白玻璃且用自托管无衬线【pass】
依据：控制条实测 `background rgba(255,255,255,.78)`、`font Noto Sans SC`、hover 阴影单层 `rgba(16,24,40,.16) 0 12px 32px`——与前景坞 / 站点卡同源，**不再是米黄 `--color-bg-elevated`**，也没落回系统字体栈。截图：impl-home-1440-editorial.png、impl-home-1440-dark.png

### A-2 阅读层顶栏那行工具栏整行删除【pass】
依据：阅读层顶部**没有任何工具栏行**，三栏之上直接是首页那条控制条；`.embedded-list-tools` 已不存在。截图：impl-reading-1440-editorial.png、impl-reading-1440-dark.png、impl-reading-1920-editorial.png

### A-3 动作分流到位（全部标记已读 → 列表标题行）【pass】
依据：列表标题行「全部文章 2450」右侧依次是刷新图标与「全部标记已读」（`mdi:check-all`）图标按钮，与范围指示、条数同排；阅读层顶栏不再有这行。截图：impl-reading-1440-editorial.png、impl-reading-focus-1440-editorial.png

### A-4 动作分流到位（主题切换 → 顶栏控制条右端）【pass】
依据：顶栏控制条右端按钮清单实测为 `[暂停昼夜循环 / 新手指引 / 设置 / 通知 / 暂停分析 / 文章 / 叙事工坊 / 切换主题]`——**主题切换在、返回地图不在**（返回地图已并入左栏顶行）。截图：impl-controlbar-return-1440-editorial.png、impl-reading-1440-editorial.png

### A-5 动作分流到位（返回地图 → 左栏顶行的返回控件）【pass】
依据：阅读层一级时左栏顶行返回键 `aria-label="返回地图"`（`mdi:map`）；点文件夹进二级列表后**同一个控件**变成「返回文件夹」，二级列表显示「技术 6 个源」。顶栏控制条已无那个小地图图标。截图：impl-sidebar-back-1440-editorial.png、impl-sidebar-back-folder-1440-editorial.png

### A-6 左栏折叠入口已撤除【pass】
依据：`aside.app-sidebar` 内**没有任何**「折叠 / 收起 / 展开」控件，左栏顶部直接是「叙事工坊 / 发现订阅源 / 文章搜索」三项；底层 48px 窄条与折叠偏好存储保留（窄屏等既有调用不受影响）。截图：impl-reading-1440-editorial.png、impl-sidebar-favorite-1440-editorial.png

### A-7 左栏第一分区「我的关注」= 收藏 + 关注标签，图标区分【pass】
依据：分区标题为「我的关注」；收藏用星形（`mdi:star`）、全部关注用心形（`mdi:heart-outline`）、具体关注标签用三角标签形（`mdi:tag-multiple` / `mdi:tag`）；顶部**没有**「全部｜收藏」分段。截图：impl-sidebar-favorite-1440-editorial.png

### A-8 列表标题行常驻显示当前范围与条数【pass】
依据：全部态「全部文章 2450」；收藏筛选「收藏 · 208 篇」；关注标签「关注 · RSI · 3 篇」；版块「版块 · 中东… · 30 篇」——范围短语与实际过滤一致，条数复用既有分页总数。截图：impl-scope-favorite-1440-editorial.png、impl-scope-watched-1440-editorial.png、impl-scope-board-1440-editorial.png

### A-9 「全部标记已读」被拦时给出可访问的原因【pass】
依据：收藏筛选下**鼠标点击**该按钮，原因气泡立即出现，文案「全部标记已读 / 只看收藏时不能一键已读，先切回「全部」」；**没有**额外 toast（不双重提示）；按钮 `aria-disabled=true` 但 `disabled=false`、`tabIndex=0`，点击后焦点仍在该按钮，读屏可读原因。截图：impl-markall-blocked-1440-editorial.png

### A-10 左栏分区名称单行省略、右侧计数完整【pass】
依据：版块名走 `truncate` 单行不换行；计数 span 右缘 233px < 侧栏右缘 268px，**未被裁切**（修前显示「13」实际 130、「145」实际 1450）。截图：impl-sidebar-board-contrast-1440-dark.png、impl-reading-1440-dark.png

### A-11 阅读层正文空态说清下一步【pass】
依据：未选文章时正文区显示「选择一篇文章开始阅读」+「点击左侧文章列表查看内容」；非占位符、非空白。截图：impl-reading-1440-editorial.png、impl-reading-1920-editorial.png

### A-12 前景坞折叠竖条气泡：展开态向上且不压四格内容【pass】
依据：展开态气泡 `data-side="top"`（**向上**），右缘与 01 格首个 feed 图标约 5px 间隙，**未遮住**图标；文案「点击收起」。截图：impl-dock-tooltip-1440-editorial.png

### A-13 前景坞折叠竖条气泡：折叠态向右、文案「点击展开」【pass】
依据：折叠坞后气泡 `data-side="right"`（**向右**），文案「点击展开」；坞高与 56px 列宽未变。截图：impl-dock-collapsed-tooltip-1440-editorial.png

### A-14 「读日报」跳独立全屏页且不带 lane【pass】
依据：点前景坞 04 格「读日报」→ 实际 URL `http://localhost:5100/tags/1980/2026-12-10`（**无 `?lane=`**）；页面全屏独立、无首页导航栏与三栏，暖纸底 + 衬线 masthead（未玻璃化，tags 控制台不在本轮范围）。截图：impl-report-1440-editorial.png、impl-report-1440-dark.png

### A-15 焦点环可见且未被裁切【pass】
依据：键盘 Tab 聚焦「全部标记已读」，2px `--color-input-focus` 轮廓四边完整；左栏折叠钮已撤除后其位置无裁切问题。截图：impl-reading-focus-1440-editorial.png

### A-16 减少透明（`prefers-reduced-transparency: reduce`）回退冷白不透明【pass】
依据：浏览器级 `Emulation.setEmulatedMedia` 模拟，页面自证 `matchMedia('(prefers-reduced-transparency: reduce)').matches = true`；`.home-control-bar` 与 `.foreground-dock` 计算样式 `backgroundColor: rgb(255,255,255)`、`backdropFilter: none`——**冷白不透明回退，无米黄**。截图：impl-reduced-transparency-1440-editorial.png

### A-17 减少动效（`prefers-reduced-motion: reduce`）立即到终态【pass】
依据：`matchMedia('(prefers-reduced-motion: reduce)').matches = true`；玻璃面 `animationName: none`、`transitionDuration: 1e-05s`（按钮同为 1e-05s），无残留动画。截图：impl-reduced-motion-1440-editorial.png

### A-18 窄屏 375 阅读层保留主题切换且布局不破【pass】
依据：375px 窄屏阅读层顶部**无工具栏行**；右上角保留主题切换小按钮，左上为抽屉钮，两者**不冲突、不压正文**；返回地图在左栏顶行返回控件上。截图：impl-reading-narrow-375-editorial.png

### A-19 1920 视口不溢出、不重叠【pass】
依据：1920×1080 下三栏列宽与 1440 一致，无横向溢出、无重叠；正文列宽 840px 与版式未动。截图：impl-reading-1920-editorial.png

### A-20 分类区「未分类」入口【未覆盖】
依据：本机库里 20 个订阅源**全部已分类**，`uncategorizedFeeds.length = 0`，该入口按契约条件（仅当存在未归类源时显示）本就不渲染。**未伪造**该状态；该行为的自动化覆盖在 `AppSidebarView.test.ts`（四种模式组合断言）。

### A-21 首页 loading / error 态与读日报解析失败兜底【未覆盖】
依据：需要拦截首屏端点或构造「快照配不出最近一期版块」的状态，本轮实机取证未构造这两个场景，**无对应截图**。其行为有自动化覆盖：`HomeMap.test.ts`（读日报走最近一期且不额外发请求）、`useHomeMapData.test.ts`（读取失败保留旧值并标过期）。

## 已知不一致（设计内，不判 fail）

- **地图站标签「⑩ 读日报」与前景坞 04 格「读日报」行为不同**：前者打开首页内嵌日报浮层，后者跳独立日报页。⑩ 站是地图上的日报社站体，其浮层是既有功能，本轮按「不动四格主视觉与站体行为」处理。
- **收藏筛选与文件夹筛选叠加**：进文件夹后标题为「收藏 · 技术 · 65 篇」，返回一级后仍是「收藏 · 208 篇」——收藏是**筛选**不是层级，退出方式是再点一次「收藏」（契约已写明）。
- 控制台在验收期间无 JS 报错；仅有 2 个 feed 图标 404（`/icons/feeds/20.ico`、`/icons/feeds/16.ico`），走既有 fallback，不影响渲染。
