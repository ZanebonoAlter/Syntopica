<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline, reading, content-enrichment -->
<!-- diagrams: none(纯视觉层改造：表面材质 / 字体 / 面板内信息分组 / 动效 token，未新增或改动任何数据流、状态机与实体关系；信息架构层面只做了「阅读层左栏新增版块分区」一处，既有四格主视觉与坞的信息架构不变，文字描述即可说清，无需图) -->
<!-- intent: pinned -->

# Proposal: 首页与阅读页面板改玻璃质感（去淡黄 / 去宋体 / 重排骨架）

## Why

用户对首页面板的观感不满：淡黄底 + 黑宋体居多、面板从地图上「露出一截」、阅读页面板简陋、右侧处理队列挤在一起没有空间感、建筑点开的 HUD 基本是文字堆。讨论后定位到四条根因，都不是「杂志风」本身的问题：

1. **三层底色亮度差只有 2–5%，面板浮不起来**。editorial 主题 `main.css:167-169`：base `#faf7f2` / elevated `#f5f0e6` / sunken `#e8dfd1` 是同一片米黄；阴影只有 `0 1px 3px rgba(26,26,26,.06)`（`main.css:120`）。分块只能靠 1px 细线，层次等于没有。
2. **无衬线中文字体完全没自托管，靠系统兜底**。全站只自托管 `Noto Serif SC`（`front/package.json:41`、`main.css:33-37`）；面板的「无衬线」全靠系统字体栈。用户从 Windows 访问，系统栈不可控，落到宋体 —— 这是「黑宋体居多」的直接来源。坞显式写了 sans（`HomeForegroundDock.vue:295`），HUD 什么也没写、纯继承。
3. **HUD 是文字堆不是面板**。`HomeStationPanel.vue` 样式段：252/360px 宽、12px 字号、`gap: 8px`、行 `padding-block: 2px`、块间只有一条 `border-top`，十几组 `dl` 键值行连排，没有视觉锚点。
4. **队列抽屉把 7 列表格塞进 420px**。`TagQueuePanel.vue:249-282`：`table w-full text-sm`、`py-2 px-3`、每列 `max-w-[100px]/[120px]/[200px]` + truncate，行高 36–40px、只有 hairline 分隔。

另有一条色温冲突：地图是低饱和灰绿 + 沙色，面板是暖米黄，同色系但更脏，面板像贴上去的一层黄纸。

## What Changes

- **新增玻璃表面层**：`theme-system` 增加玻璃 token（面板底 `rgba(255,255,255,.62)` + `backdrop-filter: blur(16px) saturate(1.4)`、内侧高光 + 外侧勾边双线描边、两层软阴影、圆角分级 16 / 12 / 6、冷墨文字三级）。首页底部坞、建筑 HUD、队列抽屉、阅读页左右两栏改玻璃；**阅读区正文保持不透明纸面**（长文阅读需要稳定底色）。两套主题都要成立。
- **无衬线字体栈自托管**：引入 `@fontsource/noto-sans-sc`（400/500/600/700，unicode-range 分片按需加载，与现有 serif 同一机制），面板 / 坞 / HUD / 列表统一 `var(--font-sans)`，不再靠继承。**衬线只留文章正文**：`ArticleContent.css` 的标题（`.article-title-full`）与导语（`.lede`）从衬线改无衬线，正文保留衬线。
- **面板骨架重排**（与底色方向正交，三处都做）：
  - 建筑 HUD：改成「一句结论 + 一个主视觉 + ≤3 个分组」，每组 ≤3 行，行高 28–32px、组距 16px，细节挪到 hover。
  - 队列抽屉：7 列表格 → 卡片行（标题 / 来源·时间 / 状态徽章 + 重试次数），行高约 56px，组间 12px。
  - 阅读页三栏：现在三栏同底色 + hairline（靠间隙和圆角分离），改成两级底色 + 列表行留白。
- **覆盖两份已批准的视觉合同**（保留信息架构，只换表面与字族）：
  - `archive/2026-12-10-rework-home-dock-visual-first/ui-design.md` 的「纸与墨」表面作废；其信息架构、字号阶梯、四格主视觉形态、状态四态、动效纪律（只动 transform/opacity/box-shadow、禁 `transition-all`）**继续有效**。
  - `archive/2026-09-17-redesign-reading-pane/ui-design.md` 的「标题 / 导语衬线」作废；阅读列版式与工具栏语言继续有效。

不做：数据口径与接口、坞高（200/52）与折叠行为、四格主视觉形态与信息架构、地图 3D 场景、tags 控制台面板、任何新的写操作或交互路径。

## Capabilities

### New Capabilities

无（不新增能力，只改既有界面的表面与排版契约）。

### Modified Capabilities

- `home-pipeline-map`: 前景坞 / 站点完整卡 / 站名徽章 / 面板放置与避让的表面与字族契约（纸墨 → 玻璃 + 无衬线）。
- `reading-list-panel`: 文章列表 surface 与行留白（单一 surface → 玻璃两栏 + 阅读区纸面）。
- `reading-article-pane`: 主体底色与标题 / 导语字族（衬线 → 无衬线，正文保留衬线）。
- `theme-system`: 新增玻璃 token 族 + 自托管无衬线中文字体栈。

## Impact

**受影响代码（只读盘点，file:line 见 ui-design 阶段细化）**

- 首页：`front/app/features/home/components/HomeForegroundDock.vue`（坞壳，`:207-219` 定位与底色、`:295` 字体）、`HomeDockArticles.vue` / `HomeEngineCard.vue` / `HomeBoardRanking.vue` / `HomeDockReport.vue` / `HomeBoardHoverCard.vue`（四格与浮层）、`HomeStationPanel.vue`（建筑 HUD）、`HomeMap.vue:386-392`（队列抽屉宿主）。
- 队列抽屉：`front/app/features/settings/components/TagQueuePanel.vue`、`EmbeddingQueuePanel.vue`。
- 阅读页：`front/app/features/shell/components/FeedLayoutShell.vue`（三栏壳）、`front/app/components/article/ArticleContent.css:85,150,172`（衬线标题 / 导语）、列表与侧栏样式（`ArticleCard.css` / `ArticleListPanel.css` / `AppSidebar.css`）。
- 主题：`front/app/assets/css/main.css`（Layer 2 token）、`front/package.json`（新增字体包）。

**风险与待验证**

- **玻璃 + WebGL 合成**：`HomeStationPanel.vue` 样式段注释已记录「Chromium 会把浅蓝条重绘到 WebGL 画布上」；玻璃（半透明 + 模糊）会放大这个坑。MUST 在原型阶段实测，不能留到实现。
- **blur 开销**：WebGL 与 `backdrop-filter` 都在用户 Windows 客户端渲染（树莓派只出 API），性能顾虑低于原判，但仍需实测帧率；地图有持续动画时 blur 每帧重采样。
- **字体分片体积与首屏切换**：Noto Sans SC 四个字重的 unicode-range 分片按需加载，首屏可能出现一次字体切换；`font-display` 策略与现有 serif 保持一致。
- **两处未定的设计取值**（留给 `ui-design.md` L0 评审裁）：底部坞是否整条玻璃（倾向更高不透明度 `.78` + `blur(24px)`，避免地图内容干扰四格阅读）；阅读页左右两栏用玻璃还是冷灰。

## 流程

`ui-impact: major` → 先出 `ui-design.md`（八节 + 三节结构化声明）与 `ui-prototype/`，用户对话明确批准（`ui-approval: approved`）后才可派实现子线程。
