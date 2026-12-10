<!-- complexity: complex -->

# Tasks: rework-glass-panel-visual

> 契约见 `ui-design.md`（L0，已 approved）+ `design.md`（D1–D10）+ `specs/`（四个 delta）。实现分批按**契约层**切：token 层 → 首页三处 → 阅读页三栏 → 动效。

## 0. 前置 → G1

- [x] 跑 `bash scripts/harness/concurrency-status.sh rework-glass-panel-visual`：`front/app/assets/css/main.css` 与 `docs/reference/standard/frontend/theming.md` 当前归属其他 active change 的脏文件桶，实现前确认冲突面与错峰顺序
- [x] 跑 `bash scripts/harness/intent-check.sh openspec/changes/rework-glass-panel-visual --phase apply`
- [x] 确认 `ui-design.md` 头部 `ui-approval: approved`（用户 2026-12-10 对话批准）

## 1. 批次 A：token 层 + 字体栈 + 玻璃外壳 → G1

- [x] `front/app/assets/css/main.css` 新增玻璃 token 族（`--glass-bg` / `--glass-blur` / `--glass-saturate` / 高光 / 勾边 / `--glass-shadow` 单层 / `--glass-card` / `--glass-text*`），两套主题各一套
- [x] `main.css` 新增面板冷灰 token（`--color-panel-sunken` / `--color-panel-skeleton` / `--color-pane-skeleton`）与 `--color-success-text`；**全局 `--color-bg-*` 不动**
- [x] `main.css` `@theme static` 新增 `--ease-spring` / `--ease-standard`；定义 `--font-sans`
- [x] `front/package.json` 加 `@fontsource/noto-sans-sc`（400 / 500 / 600 / 700），`main.css` 按 unicode-range 分片 import（与现有衬线同机制）
- [x] 新增 `front/app/components/ui/AppGlassSurface.vue`——唯一玻璃实现（底 + 模糊 + 双线描边 + 单层阴影 + 回退），四界面复用
- [x] 面板内卡片改用 `--glass-card`；状态徽章 / pill 文字色改 `-text` 系 token（原型遗留：pill 默认底仍用 `--color-bg-elevated`）—— 批次 B 已做

## 2. 批次 B：首页三处（坞 / 建筑 HUD / 队列抽屉） → G2

- [x] 坞：`HomeForegroundDock.vue` + 四格子组件改玻璃（统一一档 `.78` + 24px），内部卡片冷白；信息架构、字号阶梯、四格主视觉形态、状态四态、坞高 200/52 与折叠行为**不动**
- [x] 建筑 HUD：`HomeStationPanel.vue` 重排为「结论 + 主视觉 + ≤3 组 × ≤3 行」，行高 28–32px、组距 16px，超出部分进 hover 或既有动作；宽度 360 / 252 与数据口径不动
- [x] 队列抽屉：`TagQueuePanel.vue` / `EmbeddingQueuePanel.vue` 表格 → 三段卡片行（标题 ≤2 行 / 来源·时间 / 徽章 + 重试 + 错误摘要截断），行高 72–76px，抽屉 480px，列表底部渐隐遮罩，关闭按钮 + Esc
- [x] 空态降级：格头徽章、三数卡、筛选 chip、「重试失败 (N)」、左栏计数不显示读数也不填 0；空因按格 / 按区给；无动作时只写原因 + 说明为什么没有动作并收起格头动作
- [x] 错误态按格 / 按区给端点级原因 + 重试

## 3. 批次 C：阅读页三栏 + 版块分区 → G1

- [x] `FeedLayoutShell.vue` 三栏：左右两栏玻璃（12px 外距 + 16px 圆角 + 双线描边），阅读区不透明 `--panel-paper`（正文列宽 840px 沿用现状不动）
- [x] 左栏新增「版块」分区（用户 2026-12-10 拍板保留）：活跃版块 + **标签数**；点击在阅读层内过滤列表（走既有 `concept_id`，不跳转、不新增写路径、不新开轮询）；数据源 `GET /semantic-boards?status=active`
- [x] 列表行改冷白行卡 + 8px 留白；选中态沿用既有语义
- [x] `ArticleContent.css`：标题（`.article-title-full`）与导语（`.lede`）改 `var(--font-sans)`，**正文保留衬线**；纸面骨架用 `--color-pane-skeleton`

## 4. 批次 D：动效落地 → G3

- [x] 面板 / 抽屉 / 浮层入场与消失：`opacity` + `transform`，`--duration-base` + `--ease-spring`（进场）/ `--ease-standard`（退场）
- [x] hover：卡片 `translateY(-1px)` + 单层阴影加深，120–160ms；玻璃面板 hover 只动 `box-shadow` 与描边高光 `opacity`
- [x] 状态切换交叉淡入 160ms（不动布局属性）；数字变化 520ms 轻闪；列表行 8px 上浮 + 40ms 错落 ≤540ms
- [x] `prefers-reduced-motion` 下全部 `none` 且终态可见；基态 `opacity: 1` / `transform: none`；MUST NOT 出现 `backdrop-filter` 动画、`transition-all`、布局属性过渡、无限脉冲（除加工线流动 / 状态点呼吸 / 信心跳）

## 5. Review → G1

- [x] 派 `code-review` 子线程聚焦 review（审查制品 + diff：契约对不对、实现有没有兑现契约、跨模块一致性），意见按 High / Medium / Low 处置后写入 `review.md` 建账（两轮复审 + 一轮降级重派，共 20 条建账全部处置，零待处理）

## 6. 测试 → G1

- [x] `AppGlassSurface` 单测：回退态（`backdrop-filter` 不可用 / 减少透明 → 冷白不透明）、双线描边、`box-shadow` 单层
- [x] 建筑 HUD 分组 ≤3 / 每组 ≤3 行、队列抽屉无表格、空态不填 0、版块点击过滤列表——按 §2「永久业务测试只留 API 主线与真实 Bug 回归」判定是否需要落测试，白盒探针用完即弃
  - 判定：四条均为**用户可见行为契约**（不是白盒实现细节），已落永久测试：
    · HUD 分组与动作不截断 → `front/app/features/home/components/HomeStationPanel.test.ts`（`① 动作超过 3 个也不截断`、`② 补全失败看调度器`）；
    · 队列抽屉无表格 / 空态不填 0 → `front/app/features/settings/components/TagQueuePanel.test.ts` + `front/app/features/ai/components/EmbeddingQueuePanel.test.ts`（「首页抽屉空态：读数随态降级」）；
    · 版块点击过滤列表 → `front/app/features/shell/components/FeedLayoutShell.test.ts`（「按版块筛选」「从版块换到源 / 普通分类时重置版块」）；
  - 玻璃表面的视觉断言（颜色 / 模糊 / 描边）留在 `ui-verification/report.md` 的人工 + 截图通道，不写成白盒 CSS 单测
- [x] `front/app/components/ui/primitives-contract.test.ts` 基线不升（新增 `AppGlassSurface` 不得引入原生控件）

## 7. 文档 → G1

<!-- doc-impact: standard, flow -->

- [x] `docs/reference/standard/frontend/theming.md` 登记：玻璃 token 族、面板冷灰 token、`--color-success-text`、`--font-sans`、缓动 token、`AppGlassSurface` 统一组件
- [x] `docs/reference/standard/frontend/prototype-content.md` 已在本 change 修订（V2 同类表面分层 / V6 用途判据 + 描边不算阴影 / 占位白名单七类），归档前复核
- [x] `docs/reference/standard/frontend/layout.md`：若实现引入新的固定视口栅格或浮层层级，补登记
  - 已补 3 条 Requirement：「阅读列 breakout 宽度按容器查询收敛」「首页阅读层的底边 MUST 锚在地图画布底边」「首页 embedded 阅读层的表面透明约定」
- [x] `docs/reference/flow/reading.md`：读层左栏新增「版块」分区（用户 2026-12-10 拍板）+ 三栏表面改玻璃 + 标题导语改无衬线，归档前补「业务约束与不变量」与变更溯源
- [x] `docs/reference/flow/home-pipeline.md`：前景坞 / 建筑 HUD / 队列抽屉表面改玻璃 + HUD 分组 + 队列卡片行，归档前补变更溯源

## 8. 验证 → G1

- [x] `cd front && pnpm lint` → 无 error
- [x] `cd front && NODE_OPTIONS=--max-old-space-size=3584 pnpm exec nuxi typecheck` → 无类型错误（2048MB 会 OOM，3584 通过）
- [x] `cd front && pnpm test:unit <受影响文件...> --maxWorkers=2` → 全绿（32 文件 / 260 用例）
- [x] `cd front && pnpm build` → 构建成功（**主线程统一跑**，两个实现子线程已跑过 typecheck）
- [x] `bash scripts/harness/check-standards.sh` → 无阻断项
- [x] `bash scripts/harness/doc-impact.sh verify openspec/changes/rework-glass-panel-visual/` → 通过（声明: standard, flow）
- [x] `bash scripts/harness/review-trace.sh openspec/changes/rework-glass-panel-visual` → review 痕迹齐
- [x] `bash scripts/dev/deploy-frontend.sh` → 静态产物铺到 `backend-go/frontend/` 并健康检查通过
- [x] `agent-browser open http://localhost:5100/` → 首页与阅读页面板为冷白玻璃、无宋体回落；玻璃叠 WebGL 画布无重绘异常；减少透明 / 减少动效下回退与停动效正确
  - 本机（树莓派 Linux，无头 Chromium 152 + 生产静态产物 `:5100`）已验：冷白玻璃无米黄、无宋体回落；玻璃叠 WebGL 无发灰/锯齿/错位；`prefers-reduced-transparency: reduce` 下五个面 `backgroundColor: rgb(255,255,255)` + `backdropFilter: none`（冷白不透明回退），主文字 15.3–17.9:1；`prefers-reduced-motion: reduce` 下全部面板 `opacity: 1` + `animation: none`，抽屉/HUD 关闭在同一事件内完成卸载、焦点回触发控件、零残留。
  - **留待 Windows 实机**：地图持续动画时的帧率（红线要求树莓派不记帧率，见 `ui-verification/report.md` A-10 未覆盖）；`@supports not (backdrop-filter)` 分支（需重启浏览器关特性，其与减少透明分支声明逐字相同）。

<!-- scenario→测试文件映射（scenario-trace 门禁对账；「人工」= agent-browser 实机验收留痕） -->
| Scenario | 测试文件 |
| --- | --- |
| 静息可见（不 hover、动画结束后） | front/app/features/home/components/HomeForegroundDock.test.ts |
| 加工线宽屏无缝 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 减动偏好 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 坞是冷白玻璃而非米黄纸带 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 玻璃回退仍是冷白 | front/app/components/ui/AppGlassSurface.test.ts |
| 每个出问题的站都有动作 | front/app/features/home/components/HomeStationPanel.test.ts |
| 脚注级问题在完整卡里仍可处理 | front/app/features/home/components/HomeStationPanel.test.ts |
| 完整卡不是模态 | front/app/features/home/components/HomeStationPanel.test.ts |
| 健康态也有次操作 | front/app/features/home/components/HomeStationPanel.test.ts |
| 完整卡是分组面板而非键值长堆 | front/app/features/home/components/HomeStationPanel.test.ts |
| 左栏两级 | front/app/features/shell/components/AppSidebarView.test.ts |
| 三个跳转项保留 | front/app/features/shell/components/AppSidebarView.test.ts |
| 点版块在阅读层内过滤 | front/app/features/shell/components/AppSidebarView.test.ts |
| 版块不新开轮询 | front/app/features/shell/components/AppSidebarView.test.ts |
| 队列任务不再挤在表格里 | front/app/features/settings/components/TagQueuePanel.test.ts |
| 滚到底时遮罩消失 | front/app/features/settings/components/TagQueuePanel.test.ts |
| 空态不出现自相矛盾的读数 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 没有动作时不编动作 | front/app/features/home/components/HomeForegroundDock.test.ts |
| 错误态说清什么失败 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 打开文章 | 人工 |
| 宽屏阅读列收窄 | 人工 |
| 面板窄于阅读列 | 人工 |
| 去卡片化 | 人工 |
| 衬线只留正文 | 人工 |
| 面板单一 surface | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 行内元数据去重 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| 空态按区给空因 | front/app/features/shell/components/ArticleListPanelView.test.ts |
| Dark Feed reader | 人工 |
| Editorial Tags header | 人工 |
| 玻璃面板在两套主题下都可读 | front/app/components/ui/AppGlassSurface.test.ts |
| 面板内卡片不叠第二层玻璃 | front/app/components/ui/AppGlassSurface.test.ts |
| 减少透明时回退到冷白 | front/app/components/ui/AppGlassSurface.test.ts |
| 骨架与底轨不显黄 | 人工 |
| 徽章文字在深底上可读 | 人工 |
| Windows 上不再落到宋体 | 人工 |

- [x] 人工 / agent-browser 验收：走 `ui-design.md` 主故事（首页四格 → 点建筑 HUD → 队列抽屉 → 阅读层三栏 → 版块过滤），判定建账 `ui-verification/report.md`（14 张实现期实机截图 + 对比度实测，7 条判定 pass 5 / 未覆盖 2）
