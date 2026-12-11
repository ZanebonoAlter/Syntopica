<!-- diagrams: none(纯视觉改造：只改表面 token、字族与面板排版，无状态机 / 时序 / 数据流变化) -->
<!-- constraint-domains: home-pipeline, reading, content-enrichment -->

# Design: rework-glass-panel-visual

## 背景

用户在对话里定方向（详见 `intent.md`）：玻璃 HUD、衬线只留文章正文、范围 = 首页三处 + 阅读页三栏、覆盖旧的「纸与墨」坞合同。`proposal.md` 已列四条根因与受影响代码。本文件只定「改在哪、为什么这么改」，界面长相见 `ui-design.md`。

## Decisions

| ID | 决策 | 落点 | 取舍 |
| --- | --- | --- | --- |
| D1 | 新增**玻璃 token 族**（面板底 / 模糊 / 高光 / 勾边 / 阴影 / 圆角 / 冷墨文字三级），两套主题各一套 | `front/app/assets/css/main.css`（Layer 2 新增 glass 段） | 新建 token 族而不是改现有 `--color-bg-*`：后者被 tags 控制台等未纳入本次范围的面板共用，改了会越界 |
| D2 | **自托管无衬线中文字体**，面板统一 `var(--font-sans)` | `front/package.json`（`@fontsource/noto-sans-sc`）+ `front/app/assets/css/main.css`（`--font-sans`） | 自托管而不是靠系统栈：用户从 Windows 访问，系统栈落到宋体，是「黑宋体居多」的直接来源 |
| D3 | **衬线只留文章正文**：标题与导语改无衬线 | `front/app/components/article/ArticleContent.css`（`.article-title-full` / `.lede`） | 覆盖 `archive/2026-09-17-redesign-reading-pane` 的「标题 / 导语衬线」；阅读列版式与工具栏语言不动 |
| D4 | **四个界面玻璃统一一档**（`--glass-bg` `.78` + 24px 模糊），不分档 | `front/app/features/home/components/HomeForegroundDock.vue`（坞壳）+ `front/app/components/ui/AppGlassSurface.vue`（唯一玻璃实现） | 统一一档而不是分档：`.62` 档实测次级 4.29–4.31、弱化 2.75，不达对比度下限（用户 2026-12-10 拍板） |
| D5 | **建筑 HUD 骨架重排**：结论 + 主视觉 + ≤3 组，细节进 hover | `front/app/features/home/components/HomeStationPanel.vue` | 保留 252 / 360px 宽度与既有数据口径，只改排版层级与分组节奏 |
| D6 | **队列抽屉表格改卡片行**（7 列 → 3 段） | `front/app/features/settings/components/TagQueuePanel.vue`、`front/app/features/settings/components/EmbeddingQueuePanel.vue` | 减列而不是缩字号：420px 里塞 7 列必然挤，字号已到 12–14px 下限 |
| D7 | **阅读页三栏两级底色**：左右两栏玻璃，阅读区不透明纸面 | `front/app/features/shell/components/FeedLayoutShell.vue` | 阅读区不做玻璃：长文正文需要稳定底色，模糊 + 透底会降低可读性 |
| D8 | **玻璃容器收敛成一个外壳组件**，四界面复用 | `front/app/components/ui/AppGlassSurface.vue`（新增） | 四界面各写一套玻璃 CSS 会漂移；`theming.md`「统一组件」纪律要求复用 |
| D9 | **阅读层左栏新增「版块」分区**（用户 2026-12-10 拍板保留）：列活跃版块 + 文章数，点击在阅读层内过滤列表，复用「文件夹」过滤机制 | `front/app/features/shell/components/FeedLayoutShell.vue`（左栏）+ 既有版块概览端点 | 用户认为「原本没有，不过我觉得更好」；点击只过滤不跳转，不新增写路径，不新开轮询 |
| D10 | **现代化动效**：新增 `--ease-spring`（进场）/ `--ease-standard`（退场 + hover）两个缓动 token，面板 / 抽屉 / 浮层 / 列表入场与 hover 用统一语言 | `front/app/assets/css/main.css`（`@theme static`）+ `front/app/components/ui/AppGlassSurface.vue` | 用户批准时追加「注意现代化的动画应用」；只动 transform / opacity / box-shadow，`backdrop-filter` 不做动画 |

## 核心逻辑（伪代码）

N/A：本次只改表面（底色 / 描边 / 阴影 / 圆角 / 字族）与面板排版，不改任何控制流、数据口径、状态流转或接口。

## 风险与验证口径

- **玻璃 + WebGL 合成**：`HomeStationPanel.vue` 样式段注释已记录 Chromium 会把半透明条重绘到 WebGL 画布上；玻璃（半透明 + 模糊）会放大这个坑。MUST 在原型阶段实测（`ui-design.md` §Acceptance）。
- **blur 帧率**：WebGL 与 `backdrop-filter` 都在用户 Windows 客户端渲染，树莓派只出 API；地图有持续动画时 blur 每帧重采样，仍需实测。
- **字体分片**：Noto Sans SC 四字重按 unicode-range 分片按需加载，首屏可能有一次字体切换；`font-display` 策略与现有 serif 保持一致。
- **回退**：`backdrop-filter` 不可用或用户偏好减少透明时，玻璃面板回退到不透明 `--glass-card`（冷白），MUST NOT 回退到 editorial 的 `--color-bg-elevated`（米黄）——减少透明的用户不该拿到淡黄面板（`ui-design.md` §State Matrix）。
