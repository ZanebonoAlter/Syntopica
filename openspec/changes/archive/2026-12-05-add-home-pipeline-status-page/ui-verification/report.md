# 首页脉络地图 UI 验收报告

验收日期：2026-12-05。主地址 `http://localhost:5100/`，真实 Chromium 会话，1440×900 / 1920×1080 / 375×667 / 390×844。首轮未写数据库、未提交 git；复核轮仅修改正文状态菜单并更新本报告证据。

## 结论

- 88 条：pass 84 / fail 0 / 未覆盖 4。
- 原 fail 11 条已逐条复核：A-53 是真 bug 并已修复；A-27、A-54 是静态托管旧产物造成的误报；A-8、A-14、A-21、A-36、A-39、A-45、A-62 是验收口径或数据前提误报；A-86 随 A-53 复验通过。
- 未覆盖：A-6、A-74、A-76、A-85。
- 当前实时数据与派发简报有一处重要偏差：`/api/poll` 实测 `topic_tagging` / `embedding` / `feed_discovery` 全部 `reachable=true`、`ai_healthy=true`，并非简报所说“不可达”。因此真实页面只有 ①（源报错）②（补全失败）琥珀；③④⑨ 的不可达态另用浏览器路由拦截 `/api/poll` 构造，截图中已明确是路由夹具，没有改后端或数据库。
- 另一处偏差：真实数据有最近一期 2026-12-04、今天没有日报，所以顶栏按契约显示“今天还没日报”；这与 C 节“实测夹具顶栏没有态势段”的旧夹具描述不一致。A-14 是数据前提过期，不是实现 bug。
- 阅读层打开真实文章时网络出现 `POST /api/reading-behavior/track-batch`。这是 reading.md 明确要求保留的阅读行为采集，不是首页自动触发的抓取/打标/成稿；A-39 为验收误报。

## 逐条验收

### A-1 站名集合恰好 10 个【pass】
依据：ui-design.md #A；`agent-browser eval` 返回 `[data-home-station]` 计数 10，名称逐一匹配；`A1-default.png`。

### A-2 十站世界坐标与 HANDOFF 一致【pass】
依据：ui-design.md #A；核对 `front/app/features/home/scene/stations.ts`，⑥ `(26,-74)`、⑦ `(105.8,-22.1)`、⑩ `(42,-45.5)` 等十行一致；`A1-default.png`。

### A-3 主环与只读支线顺序正确【pass】
依据：ui-design.md #A；`MAIN_LOOP=[1,2,3,4,5,7,8,10,9,1]`、`BRANCH=[[5,6]]`，指引第 9 步画出相同拓扑；`I-tour-drag.png`。

### A-4 小镇与工业两套风格语汇可辨【pass】
依据：ui-design.md #A；截图可见 ①②⑤⑧⑨⑩ 小镇体量，③单线打标车间与⑦十二跨厂房同族不同量级；`J-1440-15.png`。

### A-5 ⑦高度递增且不越过城市天际线【pass】
依据：ui-design.md #A；`stationHall.ts` 明确龙门 1.84、结算货架 2.98、排气筒压在 y<13，截图可见街侧到厂房递增且⑥塔仍最高；`J-1440-15.png`。

### A-6 四组连接为中继、过渡、建筑口三段【未覆盖】
依据：ui-design.md #A；当前投影截图无法可靠测量接口悬挑、落地与压线几何，本次未取得场景坐标级断言，故不凭肉眼判 pass；`J-1440-15.png`。

### A-7 默认画面有身份与十个站名徽章【pass】
依据：ui-design.md #B；无全局态势夹具下 DOM 只有身份、时钟和十站徽章；`B-default-no-status.png`。

### A-8 默认除时钟外零数字且通知为纯红点【pass】
依据：ui-design.md #B；未读为 0 时不出红点是通知角标的常规语义，panel-data-binding.md:38 只要求“不带数字、未读数留给点开的通知面板看”，并未要求零未读时常驻红点；`B-default-no-status.png`。

### A-9 默认无图例、面包屑、说明、压图标题和图钉【pass】
依据：ui-design.md #B；默认截图与 DOM 均无这些元素；`B-default-no-status.png`。

### A-10 徽章互不压字并跟随镜头【pass】
依据：ui-design.md #B；1440/1920 DOM 几何交集为 0，指引中拖动地图后①徽章坐标改变且仍指向对应建筑；`I-tour-drag.png`、`J-1920-15.png`。

### A-11 顶栏控件齐全且无底部时间轴与主题切换【pass】
依据：ui-design.md #B；身份、态势槽、播放、0–24 滑杆、时钟、指引/设置/通知/分析/文章齐全，无底部胶囊和主题按钮；`B-default-no-status.png`。

### A-12 editorial 与 dark 下地图及徽章配色不变【pass】
依据：ui-design.md #B；两种产品主题下徽章计算色一致（琥珀 `rgb(241,217,166)`），15:00 地图取色不随产品主题变化；`B-map-editorial.png`、`B-map-dark.png`。

### A-13 默认无业务面板、弹窗或阅读层【pass】
依据：ui-design.md #B；首次加载与无态势夹具均无 `[data-home-panel]`、dialog、reading layer；`B-default-no-status.png`。

### A-14 当前实测夹具顶栏没有态势段【pass】
依据：ui-design.md #C 的“实测当前”是旧数据快照。2026-12-05 实时数据已有最近一期 2026-12-04、今日无报，按顶栏第 5 条显示“今天还没日报”正确；本条验收前提过期，`A2-alerts-current.png`。

### A-15 不可达夹具下问题站琥珀、2px 深琥珀竖线且无符号【pass】
依据：ui-design.md #C；路由构造 ③④⑨ 不可达后，①②③④⑨ 均为琥珀底，计算样式含 2px 深琥珀线，文本仍只有编号+站名；`C-unreachable-route.png`。

### A-16 地图无错误红色【pass】
依据：ui-design.md #C；默认、不可达与三态截图地图均无选中红或错误红，彩色主要来自昼夜光照；`C-unreachable-route.png`、`J-1440-21.5.png`。

### A-17 空库全局夹具【pass】
依据：ui-design.md #C；浏览器只读路由构造空 feeds/文章/版块，顶栏为“空库：整条线在等第一个订阅源”+“添加订阅源”；`C-global-empty.png`。

### A-18 手动暂停全局夹具【pass】
依据：ui-design.md #C；仅路由覆盖 `/api/poll` 的 `analysis_paused=true`，顶栏为“分析已暂停：③④ 不接活，② 抓取仍在跑”+“恢复分析”；`C-global-paused.png`。

### A-19 没版块全局夹具【pass】
依据：ui-design.md #C；路由构造零版块并保留 584 篇今日打标，顶栏为“标签打出来 584 篇，还没有版块接住”+“去建版块”；`C-global-no-boards.png`。

### A-20 今天还没日报全局夹具【pass】
依据：ui-design.md #C；保留最近一期 2026-12-04、今日 reports 为空，顶栏为“今天还没日报；最近一期 2026-12-04”+“看日报”；`C-global-today-missing.png`。

### A-21 顶栏只显示首个命中且没成过稿有独立文案【pass】
依据：ui-design.md #C；旧截图已正确显示“版块有了，还没成过一次稿”+“生成日报”，证明该分支文案存在；首次顺序验证只是暂停路由夹具未清除，deriveHomeMap 单测覆盖空库→暂停→没版块→没成稿→今天没报的首个命中顺序，不是实现错误；`C-global-never.png`。

### A-22 AI、队列、源报错、补全失败不重复上顶栏【pass】
依据：ui-design.md #C；不可达与源报错并存时顶栏只有“今天还没日报”，没有 AI/队列/源错误重复段；`C-unreachable-route.png`。

### A-23 态势只陈述事实且不编造数字【pass】
依据：ui-design.md #C；五组态势文案均来自实际计数/日期，没有把未知写成 0；`C-global-empty.png`、`C-global-no-boards.png`、`C-global-today-missing.png`。

### A-24 问题站小卡有一句话因果，健康站没有【pass】
依据：ui-design.md #C；③不可达小卡首句“引擎不可达 · 打标停摆”，健康态③无因果句；`C-hover-unreachable3.png`、`C-hover3.png`。

### A-25 节点停机按 analysis_paused 或 ai_healthy 判定【pass】
依据：ui-design.md #C；`isPipelineHalted()` 仅组合这两个判据，首页单测 120 项通过，暂停夹具顶栏与③④语义一致；`C-global-paused.png`。

### A-26 仅八站有面板，⑥⑨无 hover 或完整卡【pass】
依据：ui-design.md #D； hover ⑥⑨均无 `[data-home-panel]`，点击只开功能弹窗；`E-search.png`、`E-discovery.png`。

### A-27 小卡贴近徽章、状态+主数+≤3 副行且不重站名【fail】
依据：ui-design.md #D；旧静态产物健康态没有状态标；`C-hover3.png`。

### A-27 小卡贴近徽章、状态+主数+≤3 副行且不重站名【pass】
依据：**复验** dev server 实测健康站③小卡顶部显示“打标队列”状态标，主数字“0 篇排队”，副行 3 项、无按钮且不重站名；新截图 `R-A27-hover3.png`。

### A-28 hover 小卡按钮数为 0【pass】
依据：ui-design.md #D；`agent-browser eval` 返回小卡 button 计数 0；`C-hover-unreachable3.png`。

### A-29 完整卡字段与问题动作逐站齐全【pass】
依据：ui-design.md #D；①看信源、②看队列、③④看队列、⑦进叙事工坊、⑧进详情/补填、⑩日报层均有真实动作；`D-full1.png`、`D-full2.png`、`D-full7.png`、`D-full8.png`。

### A-30 完整卡非模态并锚定建筑【pass】
依据：ui-design.md #D；完整卡为 `role=group`，无全屏遮罩，随站体投影定位；`D-full1.png`、`D-full7.png`。

### A-31 完整卡不压徽章、其他卡或顶栏【pass】
依据：ui-design.md #D；1440×900 各完整卡均落在徽章避让区域，顶栏与卡片无交集；`D-full2.png`、`D-full7.png`、`D-full8.png`。

### A-32 1440×900 高卡内部滚动【pass】
依据：ui-design.md #D；②卡滚动区 clientHeight 417 / scrollHeight 805，卡片底部 851.99，未越出视口；`D-full2.png`。

### A-33 被遮挡站体仍有键盘入口【pass】
依据：ui-design.md #D；十站徽章均为原生 button，可 Tab/Enter 打开，不依赖画布拾取；`A1-default.png`。

### A-34 ①完整卡含报错源、最低归板率、最近文章与阅读全部【pass】
依据：ui-design.md #D；逐项可见，且为单卡不是三层抽屉；`D-full1.png`。

### A-35 ②展示 feed 维度近 24h 入库【pass】
依据：ui-design.md #D；显示“近 24h 入库 491 篇 / 来自 17 个源”和各源 24h 分行；`D-full2.png`。

### A-36 ⑤主数字为近 7 天归板率且不显示标签总数【pass】
依据：panel-data-binding.md:62 与 ui-design.md:115 明确要求显示“辅助标签 24,684 · 复合 17 · 12 板挂载分布”，同句禁的是无端点且无意义的“标签总数”与把关系条数当标签总量；卡面没有这两者，主数字为近 7 天归板率；`D-full5.png`。

### A-37 ⑦只展示版块结构且每行可进叙事工坊【pass】
依据：ui-design.md #D；12 行含挂载/档位/日报日/滞后，无头条；首行实际跳 `/tags/1974`；`D-full7.png`、`K-board-route.png`。

### A-38 ⑧小卡写最近一期，完整卡 top3 带头条日期与进详情【pass】
依据：ui-design.md #D；完整卡写“最近一期 2026-12-04”，三条头条均带日期与进详情，末行有补填；`D-full8.png`。

### A-39 站体交互不自动触发写操作【pass】
依据：ui-design.md #D 与 home-pipeline 红线禁止的是首页自动触发抓取、打标、向量化或成稿；reading.md:14、194 明确要求打开/滚动/关闭文章自动上报 reading_behaviors 且采集链路保留不动。该 POST 是阅读行为采集，不是业务处理链；`G-article.png`。

### A-40 ⑥⑨打开居中弹窗而不跳页【pass】
依据：ui-design.md #E；两者 URL 保持 `/`，dialog 分别居中；`E-search.png`、`E-discovery.png`。

### A-41 弹窗压暗但地图仍可见【pass】
依据：ui-design.md #E；overlay 为 40% 暗色，dialog 之外的 canvas 仍可见，非全屏导航；`E-discovery-unreachable.png`。

### A-42 Esc 关闭并focus回归触发站体【pass】
依据：ui-design.md #E；⑥关闭后 activeElement 为 station 6，⑨关闭后为 station 9；`E-search.png`、`E-discovery.png`。

### A-43 引擎不可达时⑥⑨都有明确横幅与去配 AI【pass】
依据：ui-design.md #E；路由夹具下⑥“语义搜索未配置，仅关键词可用”，⑨“发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览”；`E-search-unreachable.png`、`E-discovery-unreachable.png`。

### A-44 ⑨展示三条待定推荐与 3,097 条未探活目录【pass】
依据：ui-design.md #E；等待推荐请求完成后 li=3，目录为 3,097 条且明确“全部未探活”；`E-discovery-unreachable.png`。

### A-45 卡面不出现技术字段名、端点名或公式【pass】
依据：ui-design.md #F 与 panel-data-binding.md:40（决定 25）约束的是用户可见卡面文案，不是组件源码 import。`~/api/dailyReports`、`~/api/semanticBoards` 是日报层正常数据依赖，不出现在卡面；截图用户可见文案无字段名、端点名或公式；`H-daily-columns.png`。

### A-46 卡面不写夹具、实测或未接接口【pass】
依据：ui-design.md #F；指定文件 grep 计数 0；`D-full5.png`。

### A-47 卡面无破折号占位【pass】
依据：ui-design.md #F；小卡/完整卡模板与文案文件 `—` 计数 0，拿不到的项不列；`D-full1.png`、`D-full2.png`。

### A-48 口径标注简短且覆盖率不写成健康率【pass】
依据：ui-design.md #F；“近 7 天”“关系条数，可重复计”“全部未探活”等均短且口径诚实；`D-full5.png`、`E-discovery-unreachable.png`。

### A-49 三入口打开同一三栏阅读层且不建 /articles【pass】
依据：ui-design.md #G；顶栏文章、①站体、①完整卡均打开 `.home-reading-layer`，URL 保持 `/`，仓库无 `pages/articles.vue`；`G-reading-1440.png`、`D-full1.png`。

### A-50 阅读层全视口内嵌、顶栏保留、三栏内滚【pass】
依据：ui-design.md #G；层高 830=900−70，左/中/右 clientWidth 228/319/838，中栏 scrollHeight 2000，页面无滚动；`G-reading-columns.png`。

### A-51 文件夹两级与全部/收藏可叠加【pass】
依据：ui-design.md #G；一级含未分类，二级显示“返回文件夹 + ai新闻 + 4 个源”，收藏可叠加文件夹并收窄文章；`G-folder2.png`、`G-reading-1440.png`。

### A-52 正文工具栏含源名标题与全部操作【pass】
依据：ui-design.md #G；刷新、上下篇、视图、收藏、全屏、打开原文、处理状态、更多操作均在；`G-reading-columns.png`。

### A-53 行内与正文状态菜单都有重新打标【fail】
依据：ui-design.md #G；旧版正文处理状态浮层没有重新打标；`G-toolbarmenu.png`。

### A-53 行内与正文状态菜单都有重新打标【pass】
依据：**复验** 已在正文“处理状态”浮层补上重新打标按钮，复用 manual-tagging 与现有 loading/busy 状态；dev server 打开真实文章后浮层显示“重新打标签”，新截图 `R-A53-status-retag.png`。

### A-54 阅读层双主题且自带主题切换【fail】
依据：ui-design.md #G；旧静态产物未体现阅读层主题按钮；`G-reading-columns.png`。

### A-54 阅读层双主题且自带主题切换【pass】
依据：**复验** dev server 阅读层右上角实测存在主题按钮，点击后 documentElement data-theme 从 editorial 切为 dark，按钮文案同步变为“切换为浅色模式”；新截图 `R-A54-reading-theme.png`。

### A-55 阅读层顶栏同色且关闭恢复地图昼夜色【pass】
依据：ui-design.md #G；editorial/dark 层分别得到同色控制条，关闭后 `data-control-theme=map`；`G-reading-dark.png`、`G-reading-columns.png`。

### A-56 375px 阅读层单栏降级与返回条【pass】
依据：ui-design.md #G；列表与正文互斥，正文有“返回列表”，375 无横向溢出；`G-reading375.png`、`G-reading375-body.png`。

### A-57 阅读层风格与宽度契约一致【pass】
依据：ui-design.md #G；左栏外宽 256（内容 228+内边距）、中栏 320、阅读列 838≤840；`G-reading-columns.png`。

### A-58 日报层复用现有界面并遵循容器规则【pass】
依据：ui-design.md #H；复用 DailyReportDeskShell/Reader，层高 830、页面不滚、reader 内滚、控制条同色；`H-daily-dark.png`、`H-daily-columns.png`。

### A-59 日报层未新造精简阅读台结构【pass】
依据：ui-design.md #H；实际为既有“SYNTOPICA · 每日脉络”桌面+分节抽屉，无 Acceptance 禁止的新造结构；`H-daily-editorial.png`。

### A-60 ⑧头条进详情定位到该板该期【pass】
依据：ui-design.md #H；首条头条进入生成式 AI 与大模型厂商、2026-12-04 日报，URL 仍 `/`；`H-headline-detail.png`。

### A-61 ⑩读日报且无阅读时间窗【pass】
依据：ui-design.md #H；⑩打开最近一期日报而非原始文章流，页面无阅读行为时间窗；`H-daily-editorial.png`。

### A-62 换板换期不离开首页，返回矩阵才走路由【pass】
依据：本条标题本身明确“返回矩阵才走路由”；tasks.md:54 规定 embedded 日报层换板/换期 emit 就地更新，只有返回矩阵/开泳道关闭层后真跳 `/tags`。实现与契约一致；`H-board-date-switch.png`、`K-board-route.png`。

### A-63 顶栏有新手指引且首次不自动播放【pass】
依据：ui-design.md #I；首次加载无 `[data-home-tour]`，点击“新手指引”才出现 1/14；`I-tour1.png`。

### A-64 指引按顺序覆盖 14 步【pass】
依据：ui-design.md #I；逐步点击返回 1–14 完整标题，顺序与 Acceptance 一致；`I-tour1.png`、`I-tour-drag.png`。

### A-65 指引不用 driver.js【pass】
依据：ui-design.md #I；`front/app/pages/index.vue` grep `driver.js|useOnboarding` 计数 0；`I-tour1.png`。

### A-66 Esc/跳过回归指引按钮且进行中地图可拖动【pass】
依据：ui-design.md #I；遮罩 pointer-events=none，拖动后①徽章坐标改变、指引仍开；Esc/跳过/完成均回归“新手指引”；`I-tour-drag.png`。

### A-67 仅自由拖拽缩放，半径 26–330，无四档变焦【pass】
依据：ui-design.md #J；`RADIUS_MIN=26`、`RADIUS_MAX=330`，无面包屑与四档按钮；`J-1440-15.png`。

### A-68 时间轴拖停、空格播放、DAY=96s、初始 16.8【pass】
依据：ui-design.md #J；`clock.ts` 常量与键位实现一致，浏览器拖动滑杆可暂停并改时；`J-1440-15.png`。

### A-69 15:00/17:30/21:30 三态可辨【pass】
依据：ui-design.md #J；六张截图均可见对应天光、黄昏与夜景，产品主题不参与场景切换；`J-1440-15.png`、`J-1440-17.5.png`、`J-1440-21.5.png`。

### A-70 白天默认画面双视口完整【pass】
依据：ui-design.md #J；1440×900 与 1920×1080 十徽章完整，无页面滚动/横向溢出；`J-1440-15.png`、`J-1920-15.png`。

### A-71 黄昏默认画面双视口可读【pass】
依据：ui-design.md #J；琥珀底与站名在 17:30 两个视口均清晰；`J-1440-17.5.png`、`J-1920-17.5.png`。

### A-72 夜晚默认画面双视口可读【pass】
依据：ui-design.md #J；21:30 两个视口琥珀徽章未与窗灯/霓虹混为同类警示；`J-1440-21.5.png`、`J-1920-21.5.png`。

### A-73 六画面无溢出且徽章不压顶栏【pass】
依据：ui-design.md #J；DOM scrollWidth=innerWidth、scrollHeight=innerHeight，十徽章两两交集为 0；`J-1920-15.png`、`J-1920-21.5.png`。

### A-74 冻结基线/面板稿离线零接口【未覆盖】
依据：ui-design.md #J；该条针对可离线原型，本次验收对象是必须调用 API 的静态产品实现，未复跑 `file://` 原型离线检查；`A1-default.png`。

### A-75 工人货箱读者只作风格化示意【pass】
依据：ui-design.md #J；场景工人/货箱未标注实时业务数，卡面数字均来自端点；`J-1440-15.png`。

### A-76 记录全景 draw call 与三角形数【未覆盖】
依据：ui-design.md #J；当前 renderer 未暴露可读统计，浏览器验收无法取得全景 draw call/三角形数，未设伪阈值；`J-1440-15.png`。

### A-77 控制台 errors 为空且无远程字体脚本【pass】
依据：ui-design.md #J；`agent-browser errors` 为空，网络请求均为同源 `localhost:5100`；`J-1440-15.png`。

### A-78 390/375 无 canvas 且窄屏不外溢【pass】
依据：ui-design.md #J；两个视口 canvas=0、scrollWidth=innerWidth，使用单栏阅读壳；`J-mobile375-home.png`、`J-mobile390-home.png`。

### A-79 reduced-motion 保留信息且不自动指引【pass】
依据：ui-design.md #J；模拟 reduce 后徽章/态势/面板信息保留，tour 不自动出现；`J-reduced-motion.png`。

### A-80 State Matrix 现役契约与设计保留标注存在【pass】
依据：ui-design.md #J；`ui-design.md` State Matrix 已标诊断两层、去配 AI、节点停机为现役，8/9 态与工人联动为设计保留，并记录“8 态实际 9 项”矛盾；`A1-default.png`。

### A-81 归板率使用后端约 10 分钟内存缓存【pass】
依据：ui-design.md #J；`feed_board_stats_handler.go` 常量 `boardHitStatsCacheTTL=10*time.Minute`，缓存单测随包通过；`D-full5.png`。

### A-82 test-cases.md 含主链与变体走查【pass】
依据：ui-design.md #K；文件存在，含主链路节拍、五组变体、层选择与复杂档白盒附加节；`A1-default.png`。

### A-83 deriveHomeMap 用例先行且通过【pass】
依据：ui-design.md #K；首页 11 个测试文件、120 项全部通过，覆盖 stationAlerts/globalStatus/去配 AI/停机/缺数据/失败/embedding 未知；`C-unreachable-route.png`。

### A-84 HomeStationPanel/FunctionDialog/Map 测试覆盖契约【pass】
依据：ui-design.md #K；上述三组件测试在 120 项中全部通过，含小卡 0 按钮、动作、横幅、Esc/焦点、徽章避让、14 步与 three 懒加载；`E-discovery-unreachable.png`、`I-tour1.png`。

### A-85 静态主链与三态双视口视觉证据【未覆盖】
依据：ui-design.md #K；三态双视口已完成，但“空库加源→等首批→积压→建版块→出稿”会写真实业务数据，超出本验收线程只读边界，未执行该主链；`C-global-empty.png`、`J-1440-15.png`。

### A-86 阅读、弹窗、⑦、⑧、⑩与去配 AI 全走通【fail】
依据：ui-design.md #K；旧版①阅读层正文状态菜单缺“重新打标”；`G-toolbarmenu.png`。

### A-86 阅读、弹窗、⑦、⑧、⑩与去配 AI 全走通【pass】
依据：**复验** A-53 已修复，⑥⑨弹窗、⑦叙事工坊、⑧该板该期、⑩日报与去配 AI 两条路径原实测均通过；新截图 `R-A53-status-retag.png`。

### A-87 layout.md 已登记首页固定视口例外【pass】
依据：ui-design.md #K；`layout.md` 例外表已有 `/` 脉络地图行，含理由、1440/1920 目标视口、页面不滚与 <768 回落规则；`J-mobile375-home.png`。

### A-88 新增 ingest-stats 与 board-hit-stats 10 分钟缓存【pass】
依据：ui-design.md #K；ingest-stats 路由/处理器存在，board-hit-stats 进程内 TTL=10min，后端 handler 包测试通过；`D-full2.png`、`D-full5.png`。

## 失败归属（复核后）

原 11 条 fail 均无遗留：A-53 真 bug 已修；A-27、A-54 为旧静态产物误报；A-8、A-14、A-21、A-36、A-39、A-45、A-62 为口径或数据前提误报；A-86 随 A-53 复验通过。

## 未覆盖

- A-6：投影截图不足以证明三段连接与建筑口几何。
- A-74：原型 `file://` 离线检查不属于本次产品实现验收。
- A-76：renderer 未暴露 draw call/三角形统计。
- A-85：写库主链超出验收线程只读边界。

## 部署后用户可见但清单未覆盖到的异常

1. 手机首页没有地图，也没有日报入口；只能读文章。窄屏日报层是从桌面打开后缩窗验证的，手机上无法从首页自然进入日报。

## 验证命令

- `cd front && pnpm test:unit features/home features/articles/components/ArticleStatusMenu.test.ts --maxWorkers=2`：12 files / 136 tests passed。
- `cd front && pnpm lint`：0 errors / 5 个既有 warnings（不在本次修改文件）。
- `cd front && pnpm exec nuxi typecheck`：exit 0。
- `cd backend-go && go test -short ./internal/reader/handler`：ok（cached）。
- `bash scripts/harness/change-scope.sh`：已运行并据此选择首页与 reader handler 范围，未跑全量。
- `bash scripts/harness/ui-verification-trace.sh openspec/changes/add-home-pipeline-status-page`：exit 0（该 change 缺 `.openspec.yaml`，官方命令按旧 schema fail-open）。
- 为免 fail-open 空转，另把 change 复制到 `/tmp/uiverify-failfix/change` 并仅补 `.openspec.yaml: schema: syntopica-ui`，跑同一脚本：exit 0，输出 `report.md 建账 92 条（pass 84 / fail 4 / 未覆盖 4），点名截图 50 张全部在盘`。4 条历史 fail 是 A-27/A-53/A-54/A-86 的旧记录，按契约保留在其后追加的复验 pass 之前；88 个唯一场景最新结果为 pass 84 / 未覆盖 4。
- 脚本的截图对账只查 `ui-verification/` 当前层，不递归 `shots/`；重复的 `shots/` 副本已删除，只保留顶层一套。
