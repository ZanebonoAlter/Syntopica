<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- intent: pinned -->
<!-- constraint-domains: home-pipeline -->
<!-- diagrams: full(四格的主视觉各有「数据 → 形态」的映射，④ 日报轨道有六个日程态，主动作要从「下一步」区迁到四格按钮的强调规则上——这几条光看文字容易漏状态和归属，画出来才看得清) -->
<!-- ui-prototype-kind: functional -->

## Why

首页前景坞（底部四阶段条）现在是**文字当主角**：每格「判词 + 主视觉 + 推手 + 动作」四件，外加按钮里塞次要数字。实测截图里 ① 格是「775」大数字下另起一行「篇 · 近 24 小时入库」，再一行「自动刷新器 · 21:47 · 10 个源报错 → 正文补全 1 篇失败」，按钮写「读文章 · 未读 1,864」；③ 格四行榜单带小数分数加一行「活跃版块 12 · 归板率 50%」；④ 格大字「已出报」+ 胶囊「已出报」+ 覆盖点阵 + 三节点带时刻 + 「日报调度 · 21:00 / 兜底 23:30」。

这和项目自己的规范是反的：`standard/frontend/theming.md`「可观测数据展示分层」要求**静息态只用形态 / 色彩表达状态、数字只在 hover 或展开的探究区呈现**；`standard/frontend/interaction.md` 规定界面文字只承担「动作标签 / 状态结论 / 必要反馈」三类——「推手」那行说明文与「日报调度 · …」哪类都不是。动效同样空着：坞内源健康点阵、榜单行、档位带、步骤条节点、引擎卡体、覆盖点阵、折叠条全部 hover 零反馈，折叠 / 展开是 `v-show` 瞬切。

用户 2026-12-08 看图后的判断：文字为主角没设计性、没有动画、四格各有具体改法；对主线程提出的五条默认（删「下一步」区 / 真 favicon / marimekko 横带 / 折叠交叉淡入 / 按钮次要数字进 hover）答复「可以，按这个走流程」。

## What Changes

- **格子解剖从四件变三件**：每格 = 右上判词胶囊 + 一个纯图形主视觉 + 右下固定动作按钮。「推手」说明行、孤立大数字、按钮里的次要数字全部拿掉；数字只进 hover 浮层。
- **① 文章主视觉换成源图标阵**：每个源一枚 favicon 瓦片（复用既有 `FeedIcon.vue` 与后端 `/icons/feeds/<id>`，只补前端快照映射一行），边框色 = `refreshStatus`，报错源瓦片另降饱和（不只靠颜色）；格内只留一行状态结论「N 个源报错 →」（全正常时不出现）。hover 瓦片 → 源名 / 状态 / 最近一跑 / 报错 / 近 24h 入库篇数。「正文补全失败」脚注从坞里删除。
- **② 打标引擎卡去挤**：卡 = 卡名 + 右上失败徽章「N ⟳」（终态失败数 > 0 才出现；点击**真重试** `POST /{endpoint}/retry` 再重读快照——修掉现有「卡内重试只重读快照」的语义坑）+ 进度条 + 一行（模型短名 + 排队数）。「N 篇打标终态失败，重试」脚注行删除。
- **③ 版块主视觉换成 marimekko 横带**：全部活跃版块按关注度分宽、按档位分色深，放得下才写版块名；名次、小数分数、档位分布带、「活跃版块数 · 归板率」行全删。hover 段 → 版块名 / 关注度 / 档位。零新接口（`ranking` 本就是全量数组，现截前 4）。
- **④ 日报主视觉换成日程轨道**：三节点轨道（现在 → 出报 → 兜底），节点只标时刻；状态全由轨道形态表达（未到点 / 等队列 / 成稿中 / 已出报 / 0 板成稿 / 跑失败）。大字「已出报」、覆盖点阵、「日报调度 · …」说明行删除；「N / M 板有报」进出报节点 hover。新增**日报 AI 未配**判定位：`data_enrichment_*` 能力无路由 / 不可达 → 判词「未配 AI」+ 按钮「去配 AI」，按**关注**（琥珀）铺底、不入顶栏 N。
- **「下一步」区删除**：280px 让给四格均分。原「唯一主动作」逻辑改成**按钮强调规则**——第一个卡住阶段的格按钮渲染 `primary`，其余 `secondary`；无卡住时 ④「读日报」为 primary。读取失败的「读取失败 + 重试」挪到坞左端控制列（折叠按钮旁），全坞仍只有一个重试入口（引擎卡「没拿到」除外，沿用旧规）。
- **hover 反馈与折叠过渡**：瓦片 / 横带段 / 轨道节点 / 引擎卡体 hover 走 `AppTooltip`（既有外壳，多行内容）+ 120ms 换色；折叠 / 展开用透明度 + 位移交叉过渡（`--duration-base`），高度瞬切、相机补偿同步，**不动画布局属性**（守 `frontend-motion-contract`）。
- **折叠摘要条改形态**：四阶段名按状态着色 + 主动作按钮，数字全去（「卡在打标 · 今日入库 723 · 7 个板块值得关注 · 日报 10/12」这种串行摘要不再出现）。
- **无后端改动、无新轮询、无首屏新详情**：图标与日报 AI 配置位都是既有端点里已有的字段补映射（守红线 8）。
- 测试：`HomeForegroundDock.test.ts`（363 行、锁了一堆文案数字）重写为新解剖；`HomeMap.test.ts` 的 `open-queue` / `[data-home-dock-primary]` 接线断言随动。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `home-pipeline-map`
  - 「默认画面常驻四件与数字边界」：四件里的前景坞改为「四格 + 左端控制列」、无「下一步」区；默认画面允许的数字收窄到顶栏时钟与 N；折叠摘要条改为四阶段名按状态着色。
  - 「前景坞：四阶段串行条」：格子解剖改三件；四格主视觉分别改为源图标阵 / 引擎卡（带失败徽章）/ marimekko 横带 / 日程轨道；静息态零数字、明细进 hover；hover 元素零按钮；折叠有过渡且不动画高度。
  - 「前景坞：「下一步」与主动作」→ 拆为「前景坞：主动作归属与按钮强调」（主动作 = 第一个卡住阶段的格按钮，primary 强调；就地型 / 跳转型规则与 N 同源不变）+「前景坞：探究浮层」（hover 明细的内容与零按钮约束）+ 读取失败入口归左端控制列。

### Removed Capabilities

（无；「下一步」区的删除在 `home-pipeline-map` 内以 REMOVED Requirement 表达，能力本身保留）

## Impact

- **代码（全部 `front/app/features/home/`，纯前端）**
  - `components/HomeForegroundDock.vue`：去 280px 列、四格均分、左端控制列（折叠 + 读取失败重试）、折叠交叉过渡；`HomeDockNextStep.vue` 退役。
  - `components/HomeDockArticles.vue`：源图标阵（复用 `components/feed/FeedIcon.vue`）+ 一行状态结论；删脚注行。
  - `components/HomeEngineCard.vue` / `HomeDockTagging.vue`：失败徽章 + 真重试、去脚注行；`HomeBoardRanking.vue` → marimekko 横带（文件改名或重写，`HomeDockBoards.vue` 适配）；`HomeDockReport.vue` + `HomeStepBar.vue` → 日程轨道；`HomeDotMatrix.vue` 在坞内不再使用（其他引用方不动）。
  - `composables/useHomeMapData.ts`：`HomeFeedItem` 补 `icon` / `iconSource`；`front/app/api/normalizers/homeMap.ts`：`HOME_AI_CAPABILITY` 补 `data_enrichment_*` → 日报 AI 配置位；`composables/deriveHomeMap.ts`：④ 阶段「未配 AI」关注态、主动作强调规则、折叠条派生。
  - `HomeMap.vue`：`open-queue` 与 retry emit 接线随动。
- **测试**：`components/HomeForegroundDock.test.ts` 重写；`components/HomeMap.test.ts` 接线断言随动；`components/ui/primitives-contract.test.ts` 若坞组件进入 PILOT_FILES 则同步登记。
- **文档**：`docs/reference/flow/home-pipeline.md`「需求说明」前景坞段重写 + 归档后变更溯源；`standard/frontend/interaction-conventions.md` 若提及坞则随动（apply 期跑 `doc-impact.sh suggest` 定）。
- **不动**：`scene/`（归在跑的 rework-home-scene-flow-semantics / -cinematic-lighting）、顶栏控制条、站名徽章、站点 hover 小卡与完整卡、后端任何包。
- **风险**：④「日报 AI 未配」判定依赖 `ai_health_routes` 里 `data_enrichment_analysis/news` 的出现与否，未配 = 缺席，须与 `pollReconciled` 联合判「未知 / 未配」；约 46 个 `AppTooltip` 实例的性能须在实现期实测，超预算则改单浮层方案（design.md D6）。

## 2026-12-09 增补：现代化（FB-7 ~ FB-10）

实机验收后用户连续反馈「没质感」「20 年前的设计感（字体 / 大小 / 图标 / 动画）」，经五轮原型迭代（`ui-prototype/modern.html`）在对话内批准。方向「现代杂志 + 活的仪表」：无衬线 + 等宽数字、坞高 200、① 托盘筏 + 待修托盘、② 双 hero 引擎卡 + 加工线四态、③ 紧凑排行条 + 真数据版块卡（`overview.boards[]` 既有字段，零新接口）、④ 寄信轨道 + 轻心跳。动效规则放开为「允许只动 transform / opacity / box-shadow 的 keyframes」。契约见 delta spec 新增 Requirement「前景坞：现代视觉语言与动效」与 tasks §9。complexity / ui-impact 不变（complex / major），`ui-approval: approved` 沿用。

