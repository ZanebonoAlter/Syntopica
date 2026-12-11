# UI 验收取证 · rework-home-map-content-first（tasks 4.2 证据段）

> 本文件只记「做了什么动作 → 观察到什么 → 哪张图」，不下结论（判定与 `report.md` 由主线程写）。
> 取证时间：2026-12-06 14:2x–15:3x（本地时间）。取证对象：`http://localhost:3000/`（Nuxt dev server，工作区当前代码；未部署、未改后端、未改库）。
>
> **追加（2026-12-06 16:51–17:1x）**：代码又改了三处（默认机位 `r=160 / phi=0.47 / yaw=0.35 / target(42,12,-22)`、顶栏全局句移除、徽章引线终点改走墙身点），本文件末尾新增「F. 最终代码重拍」一节，覆盖了同名截图。**A–D 节里的机位读数与同名图已被 F 节覆盖，引用旧数字前先看 F 节。**

## 0. 环境与口径

- 浏览器：agent-browser（headless Chromium 152），独立 session，视口 1440×900 / 1920×1080（dpr 1）。
- 相机读数：借 `useHomeScene().onFrame()` 帧回调读取 `view.r` / `view.phi`，截图前的实测值写在下文各行（`r=` / `phi=`）。
- 相机操作方式（**未点任何写操作按钮**）：
  - 聚焦：调用 `HomeMap` 组件暴露的 `focusStation(id)`（与坞内「就地型主动作」/ 顶栏聚焦走同一个 `sceneRuntime.focusStation`，`cameraRig.focusStationOrbit`）。
  - 回默认机位：点画布左上「回全景」（真实点击），或调用同一暴露方法。
  - 缩放 / 旋转：向画布派发 `WheelEvent` / `PointerEvent`（与鼠标滚轮、拖拽同一条 `zoomRadius` / `rotateYaw` / `rotatePhi` 路径；`ZOOM_PER_WHEEL_PX=0.0011`、`0.005rad/px`、`0.004rad/px`）。
  - 关闭站点卡：调用组件内部 `closeStation()`（等价于点地图空白处），不是写操作。
- 截图卫生：Nuxt DevTools 悬浮层（`#nuxt-devtools-container` / `vue-tracer-overlay`，dev-only）在截图前用注入样式 `display:none` 隐藏，非产品改动。
- 页面在取证期间发生数次 Vite HMR 整页重载（控制台多次 `[vite] connected`），受影响的重拍已在行内注明；重拍后统一重新设置小时与机位。
- 主题：取证结束时已把 `localStorage['syntopica-theme']` 改回 `editorial`（现值为 `editorial`，`data-theme=editorial`）。
- 前景坞偏好现值：`localStorage['syntopica-home-dock'] = 'expanded'`。

## A. 主链路断言（1440×900，除注明外时刻 12:00）

### A-1 打开首页即见四阶段串行条 + 「下一步」区
- 动作：`open http://localhost:3000/`，等 `下一步` 文本出现，滑杆设 12:00（`mode=frozen`）。
- 观察：前景坞展开 208px，四阶段串行条 ① 文章 → ② 打标 → ③ 版块 → ④ 日报（段间有串行连线）+ 右侧「下一步」区（宽 280px）；地图舞台 692px 高；`document.documentElement.scrollWidth = 1440 = innerWidth`。
- 图：`a1-home-default-1440x900-12h.png`

### A-2 第一个异常阶段高亮 + 主动作是它的动作
- 动作：读 DOM（`.dock-stage` 的 `data-alert` / `data-highlight`），对坞与「下一步」区做元素截图。
- 观察：阶段态 `1:attention(highlight)`、`2:halted`、`3:normal`、`4:attention`；高亮落在 ① 文章（浅告警底 + 左侧竖线 + 阶段名告警色）；「下一步」区文案「卡在文章」+ 主动作按钮「处理订阅源」。同一帧全坞只有这一个主按钮（`[data-home-dock-primary]` 计数 1）。
- 图：`a2-dock-highlight-station1-nextstep-1440x900-12h.png`（坞与下一步区元素截图）

### A-3 顶栏「N 站需要关注」的 N 与坞内异常阶段数
- 动作 1：12:00 状态读顶栏态势元素。
  - 观察：顶栏处在**全局问题态**（三态互斥的最高优先级）：「今天还没日报；最近一期 2026-12-05 看日报」，**不出现** N。同一时刻坞内异常阶段 3 个（① attention、② halted、④ attention），高亮 1 个（①）。
  - 图：`a3-topbar-global-status-1440x900-12h.png`
- 动作 2：页面重载后 `todayReports` 端点未返回（`hasReportToday=null`）→ 全局问题不命中，顶栏切到 N 分支（14:5x 状态）。
  - 观察（两处数字都记下）：
    - 顶栏：**「6 站需要关注」**（`[data-testid=home-global-status]` 不存在 → 非全局问题分支）。
    - 带告警级的站点徽章：① attention、② attention、③ halted、④ halted、⑧ attention、⑨ halted → **6 站**（与 N 一致）。
    - 坞内异常阶段：① attention、② halted、④ attention → **3 个**；被高亮（`data-highlight`）的只有 ① 一个。
  - 图：`a3b-topbar-n-stations-1440x900.png`（顶栏元素）、`a3c-n-vs-dock-stages-1440x900.png`（同帧整屏：顶栏 N + 坞）

### A-4 点就地型主动作 → 相机近景 + 该站完整卡 + 「回全景」
- 动作：点 `[data-home-dock-primary]`（文案「处理订阅源」，`focusAndOpenStation(1)`）。
- 观察：URL 仍为 `/`；画布左上出现「↶ 回全景」；站点卡打开为完整态（标题「① 订阅源 · 信源港」，状态「11 个源抓取报错 / 20/31 源正常 / 最近抓取 12/06 14:16 / 近 7 天入板块率 52%」，动作「看信源」+ 报错源明细）；徽章 ① 处于 active（`data-active`）。
- 图：`a4-inplace-focus-station1-card-1440x900-12h.png`

### A-5 点「回全景」→ 回默认机位
- 动作：点 `.home-overview-button`。
- 观察：「回全景」控件消失（`cameraFocused=false`），`view.r` 回到默认 165 / `phi=0.32`，徽章层 `data-distant=false`；URL `/`；站点卡仍在（该动作只复位相机）。
- 图：`a5-return-overview-1440x900-12h.png`

### A-6 ③ 打标车间「看队列」→ 首页内 drawer
- 动作：点徽章 ③ → 卡内点「看队列」→ `Escape`。
- 观察：右侧 drawer 打开（宽 420px，标题「③ 打标车间 · 打标队列」），**URL 仍为 `/`（无 query 变化）**，地图仍可见（被压暗）；焦点落在 drawer 标题 `H2`；`Escape` 后 drawer 消失、`document.activeElement` 回到 `BUTTON「看队列」`。
- 图：`a6-tag-queue-drawer-url-unchanged-1440x900-12h.png`
- 补充：④ 向量炉同路径 → drawer「④ 向量炉 · 向量队列」，URL 仍 `/`，`activeElement=H2`（待处理 2 / 处理中 0 / 已完成 1205 / 失败 1，总体进度 100%（1205/1208））。
  - 图：`e-redline-embedding-queue-drawer-1440x900.png`

### A-7 ⑨ 弹窗：每条待定推荐「采纳」/「忽略」+ 忽略二次确认
- 动作：点徽章 ⑨（GET 待定推荐）。
- 观察：居中 dialog（标题「发现订阅源 · 订阅咨询处」，实测宽 560px = 39% × 1440，CSS 上限 92vw），3 条待定推荐，每条都有「采纳」+「忽略」；弹窗顶部提示「发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览」；底部「候选目录 3,097 条 · 全部未探活」。
- 图：`a7-discovery-dialog-adopt-ignore-1440x900-12h.png`
- 动作：点第 1 条「忽略」（不点「采纳」）。
- 观察：出现二次确认 dialog（`.app-dialog-overlay` z-index 9500）：标题「忽略推荐？」、正文「忽略后这条推荐不再出现。」、按钮「取消」+「确认忽略」。
- 图：`a7b-ignore-confirm-dialog-1440x900-12h.png`
- 动作：点「取消」。
- 观察：确认框关闭；⑨ 弹窗仍开着，3 条推荐行原样保留（`忽略` 按钮计数仍为 3），URL `/`。**没有点过「确认忽略」，也没有点过任何「采纳」。**
- 备注：`find text "忽略" click` 首次被 dialog 吸顶头（`.app-dialog__header`）遮挡，改为对按钮元素派发 DOM `.click()` 后确认框正常出现。

### A-8 前景坞折叠 / 展开 + 刷新后保持
- 动作：读 `localStorage['syntopica-home-dock']` → 点「折叠前景坞」→ 读值 → `reload` → 读值 → 点「展开前景坞」。
- 观察：初始 `null`（默认展开 208px）→ 折叠后 `collapsed`、坞高 52px、摘要条「卡在文章 · 今日入库 325 · 日报 10/12」→ **重载后仍为 `collapsed` / 52px / 按钮 aria-label「展开前景坞」** → 展开后 `expanded` / 208px。
- 图：`a8-dock-collapsed-1440x900-12h.png`、`a8b-dock-collapsed-after-reload-1440x900.png`

### A-9 顶栏「叙事工坊」图标入口非空
- 动作：读 `.home-actions a[aria-label="叙事工坊"]` 的 SVG 与 href。
- 观察：`<svg width=18 height=18>` 内渲染出 1 个 `<path d>`（长度 176，起点 `M21 16V4H3v12h18…`，即 `mdi:monitor-dashboard` 路径），不是空壳；`href="/tags"`。
- 图：`a9-topbar-workshop-icon-rendered-1440x900.png`（顶栏右侧图标组元素截图）

### A-10 跳转型三项
- ③ 版块「看全部板块」→ URL `/tags`（标题「7 个板块值得关注」）。
  - 图：`a10a-jump-from-boards-to-tags-1440x900.png`
- ④ 日报「读最近一期」→ URL 不变（`/`），首页内打开日报阅读层（报头「Syntopica · 每日脉络 / 中东地缘政治与美伊关系 / 12 月 5 日 · 周六 · 8 篇文章 · 3 个话题」，工具条「← 较早一期 / 较新一期 / 重新生成这天 / 矩阵 / 返回地图」）。
  - 图：`a10b-jump-daily-report-layer-1440x900.png`
- ① 文章「读文章」→ URL 不变（`/`），首页内打开三栏阅读层（左：文件夹/标签栏；中：文章列表 2389 篇；右：空态「选择一篇文章开始阅读」）。
  - 图：`a10c-jump-reading-layer-1440x900.png`

### A-11 返回导航
- 动作 / 观察：
  1. 首页 → 点 ③「看全部板块」→ `/tags` → 点「返回上一处」（该处 `href="/"`，`history.state.back="/"`）→ 落到 `/`。
     - 图：`a11-back-from-tags-returns-home-1440x900.png`
  2. 来源非首页的样例：直接打开 `/search`（`history.state.back=null`，`href="/search"`）→ 点返回 → **仍停在 `/search`**（`useBackNavigation('/search')` 的默认家是自身）。
  3. 同上状态下用应用内路由跳 `/tags`（`history.state.back="/search"`，masthead 返回 `href="/search"`，不是 `/`）→ 点返回 → **回到 `/search`**。
     - 图：`a11a-tags-back-href-shows-source-search-1440x900.png`（此图是同帧 `/tags` 整屏，返回 href 值以上文 DOM 读数为准）
  4. 直接打开 `/tags`（无来源，`history.state.back=null`，`href="/tags"`）→ 点返回 → **仍停在 `/tags`**。

## B. 双视口

| 视口 | 默认机位整屏 | 聚焦近景 | 测量 |
| --- | --- | --- | --- |
| 1440×900 | `a1-home-default-1440x900-12h.png` | `d-near44-station1-1440x900-12h.png` | `innerWidth=1440`、`scrollWidth=1440`（无横向溢出）、`scrollHeight=900`；坞 208px / 宽 1440；画布 692px；`dock-track.scrollWidth=1440=clientWidth`（坞内无横向溢出）；⑨ 弹窗 560px（39vw ≤ 92vw）；drawer 420px |
| 1920×1080 | `b-1920x1080-default-panorama-12h.png` | `b-1920x1080-focus-near-station1-12h.png` | `innerWidth=1920`、`scrollWidth=1920`（无横向溢出）；`scrollHeight=1080`；坞 208px / 宽 1920；画布 872px；`dock-track.scrollWidth=1920=clientWidth` |

- 默认机位主体带位置：1440 下城镇带在 y≈280–420（坞顶边 692）；1920 下在 y≈300–520（坞顶边 872）——两档坞都没有盖住城镇带。
- 聚焦近景：`view.r=44`、`phi=0.32`；「回全景」控件在左上（x 24 / y 100），未遮挡任何徽章。

## C. 主题

| 主题 | 默认全景 | 折叠坞 |
| --- | --- | --- |
| editorial | `c-editorial-default-panorama-1440x900-12h.png`（同 `a1-…`） | `c-editorial-dock-collapsed-1440x900-12h.png`（同 `a8-…`） |
| dark | `c-dark-default-panorama-1440x900-12h.png` | `c-dark-dock-collapsed-1440x900-12h.png` |

- dark 折叠态读到的「展开」控件：`aria-label="展开前景坞"`，图标 `svg` 计算色 `rgba(255,255,255,0.9)`，坞底色 `rgb(8,12,18)`，图标 path 存在（`M7.41 15.41L12 10.83…`），肉眼可见（见上面 dark 折叠图右下角）。
- dark 下 3D 场景仍为纸模亮色（场景不跟产品主题），DOM 层（顶栏/坞/徽章）为深色；徽章文字转白。

## D. 美术机位矩阵（1440×900，除注明外 12:00）

### D-1 近景 `r≈44`（相机读数均写在文件名内容行）
| 站 | 文件 | 实测 |
| --- | --- | --- |
| ① 订阅源 | `d-near44-station1-1440x900-12h.png` | r=44 / phi=0.32 |
| ② 抓取码头 | `d-near44-station2-1440x900-12h.png` | r=44 / phi=0.32 |
| ③ 打标车间 | `d-near44-station3-1440x900-12h.png` | r=44 / phi=0.32 |
| ④ 向量炉 | `d-near44-station4-1440x900-12h.png` | r=44 / phi=0.32 |
| ⑦ 叙事工坊 | `d-near44-station7-1440x900-12h.png` | r=44 / phi=0.32 |
| ⑩ 读日报 | `d-near44-station10-1440x900-12h.png` | r=45.6 / phi=0.336（该站聚焦带遮挡退让，phi 略高于 0.32） |

### D-2 近景 `r≈26`（聚焦后滚轮再拉近）
| 站 | 文件 | 实测 |
| --- | --- | --- |
| ① | `d-near26-station1-1440x900-12h.png` | r=27.2 / phi=0.321 |
| ② | `d-near26-station2-1440x900-12h.png` | r=26.7 / phi=0.32 |
| ③ | `d-near26-station3-1440x900-12h.png` | r=27.6 / phi=0.32 |
| ⑦ | `d-near26-station7-1440x900-12h.png` | r=27.6 / phi=0.32 |
| ⑩ | `d-near26-station10-1440x900-12h.png` | r=28.9 / phi=0.343 |

### D-3 ③ 近景四时刻（r=44 / phi=0.32）
- `d-station3-near44-06h-1440x900.png`（晨：冷蓝天顶、低对比、路面偏冷）
- `d-station3-near44-12h-1440x900.png`（正午：高亮、短影）
- `d-station3-near44-18h-1440x900.png`（黄昏：整场橙调、天顶与地平线色相分离可读）
- `d-station3-near44-23h-1440x900.png`（夜：窗与外墙溢光、路灯点亮，城镇带亮于海面）

### D-4 中景 / 远景
| 机位 | 文件 | 实测 |
| --- | --- | --- |
| 中景默认 12:00 | `d-mid165-default-1440x900-12h.png` | r=165.1 / phi=0.32 |
| 中景低仰角 12:00 | `d-mid165-lowphi014-1440x900-12h.png` | r=165 / phi=0.14 |
| 远景默认 12:00 | `d-far330-default-1440x900-12h.png` | r=330 / phi=0.32，徽章层 `data-distant=true`（徽章缩为编号点） |
| 远景 +60° 12:00 | `d-far330-yaw60-1440x900-12h.png` | r=330 / phi=0.32 / yaw 在默认 0.22 基础上 +1.047rad |
| 远景俯视 12:00 | `d-far330-phi142-topdown-1440x900-12h.png` | r=330 / phi=1.42，10 个徽章都在画面内 |
| 远景默认 18:00 | `d-far330-default-1440x900-18h.png` | r=330 / phi=0.32 / 18:00 |

### D-5 徽章归属（近景 r=44，聚焦 ③，默认朝向 + 左转 / 右转 30°）
- 默认朝向：可见徽章 ② ③ ④ ⑥ ⑨ ⑩；③ 徽章在 ③ 屋顶上方、引线落到屋面；④ 徽章在右上（1290,92）、**引线朝上指向天空**（见「阻断项观察」）。
  - 图：`d-badge-near44-default-1440x900-12h.png`
- 左转 30°（yaw +0.524rad）：可见徽章 ① ② ③ ④ ⑥ ⑨ ⑩；① 徽章在 (76,182)，未压「回全景」（该控件占 x 24–104 / y 100–135）；无徽章贴右边缘（最大右缘 1362 < 1392 钳位）。
  - 图：`d-badge-near44-yaw-left30-1440x900-12h.png`
- 右转 30°（相对默认 −0.524rad）：可见徽章 ③ ④ ⑤ ⑥ ⑧ ⑨ ⑩；⑥ 在 (535,91)、④ 在 (1097,273)，均未压顶栏（顶栏底 70）与坞（顶边 692）。
  - 图：`d-badge-near44-yaw-right30-1440x900-12h.png`

## 阻断项观察

1. **徽章脱离建筑（观察到，落在 ④ 向量炉）**：近景 `r=44` 聚焦 ③ 时，④ 徽章位于画面右上 (1290,92)，引线从徽章向上走约 70px 到 (1326,62) 结束在**没有建筑的天空**（坐标由 `.station-leaders__halted` 的 `d` 读出：`M1233.9 131.0L1325.9 62.0`）；同一帧 ③ 的引线（`M720.0 261.3L720.0 240.3`）正常落在屋面。默认机位 `r=165` 下 ④ 引线正常（`M759.7 247.4L759.7 272.4`）。根因线索：`buildCity.ts` 的 `updateAnchor()` 用 `visibleFrom()` 循环抬高锚点（`ANCHOR_LIFT_MAX` 上限），抬到高处后徽章被放在锚点下方，引线就朝上指向空中。
   - 证据图：`d-near44-station3-1440x900-12h.png`、`d-near44-station4-1440x900-12h.png`（该站自身视角引线正常）、`d-badge-near44-default-1440x900-12h.png`、`d-badge-near44-yaw-left30-1440x900-12h.png`、`d-badge-near44-yaw-right30-1440x900-12h.png`；另 `d-near26-station2-1440x900-12h.png` 右上角也有一条朝天空的 ③ 引线。
2. **方块云：未观察到**。远景 12:00 / 18:00 的云是扁片（12:00 米白扁长条、18:00 灰扁条），无立方体云。
   - 图：`d-far330-default-1440x900-12h.png`、`d-far330-default-1440x900-18h.png`、`b-1920x1080-default-panorama-12h.png`
3. **地形硬边：未观察到地形平面硬切**；远景 yaw+60° 时海岸线是一条很长的直线（设计上的直线岸线），远山与雾衔接处无接缝；1920 全景左上有一条山体立面直线（低多边形山体面）。
   - 图：`d-far330-yaw60-1440x900-12h.png`、`b-1920x1080-default-panorama-12h.png`
4. **悬空物件：未观察到**。① 灯塔/仓库、② 门机与吊具、③ 打标车间、④ 炉体与管廊、⑦ 长厅、⑩ 阅览室在 r=26 近景都落在地面/基座上，码头桩与系缆桩可见落地。
   - 图：`d-near26-station1-1440x900-12h.png`、`d-near26-station2-1440x900-12h.png`、`d-near26-station3-1440x900-12h.png`、`d-near26-station7-1440x900-12h.png`、`d-near26-station10-1440x900-12h.png`
5. **⑩ 被遮挡：未观察到**。r=26 / r=44 / 45.6 三档下 ⑩ 阅览室完整可见（相机遮挡退让生效，phi 从 0.32 抬到 0.336/0.343），徽章在屋顶上方。
   - 图：`d-near44-station10-1440x900-12h.png`、`d-near26-station10-1440x900-12h.png`

## E. 红线复核（界面表现）

- **红线 1（不自动触发抓取 / 打标 / 向量化 / 成稿）**：95s 请求采样里页面只发 GET，没有 POST / PUT / PATCH / DELETE（没有任何「触发」写请求）。打开首页、打开 ⑨ 弹窗、打开两个队列 drawer 都只产生 GET。
- **红线 2（因果句只标站点；顶栏不点名不重复）**：顶栏 N 分支只写「6 站需要关注」，不点站名、不出现因果句；因果句只出现在站点卡：① 「11 个源抓取报错」+「20/31 源正常」、③ 「引擎不可达 · 打标停摆，121 篇只增不减」、④ 「引擎不可达 · 停摆，2 标签只增不减」、⑧ 「今天未出报（21:00 生成）」。全局问题态只写「今天还没日报；最近一期 2026-12-05 看日报」。
  - 图：`a3b-topbar-n-stations-1440x900.png`、`a3c-n-vs-dock-stages-1440x900.png`、`a4-inplace-focus-station1-card-1440x900-12h.png`、`e-redline-station4-card-1440x900-12h.png`、`e-redline-station8-card-1440x900-12h.png`
- **红线 3（停机按 analysis_paused || !ai_healthy 判）**：界面侧只观察到结果态——③ / ④ 徽章为「停摆」，④ 卡写「引擎不可达 · 停摆」，② 坞内写「分析引擎不可达」，顶栏通知按钮写「通知（AI 模型未就绪）」；暂停/恢复入口未被点击（未点「暂停分析」）。布尔判据在代码里（`capabilityState` / `isPipelineHalted`），本次未在界面上构造 analysis_paused 分支。
- **红线 4（拿不到的数不列 / 不填 0 / 不写占位横线；不展示字段名/接口名/判据公式）**：坞与卡面文字都是短语（例：③「今天没有板块达到热点阈值 · 归板率 52%」、④「最近一期 12-05 · 10/12 板有报 / 今天未出报（21:00 生成）」）；⑧ 卡在没有可列行时行区为空（`dl` 行数 0），没有 0 或「—」占位；未见接口名 / 字段名 / 公式。④ 卡的「在岗 0 标签」是队列真实值（同帧 drawer「处理中 0」，总量 1208），不是「拿不到」的 0。
  - 图：`e-redline-station4-card-1440x900-12h.png`、`e-redline-station8-card-1440x900-12h.png`、`e-redline-embedding-queue-drawer-1440x900.png`
- **红线 5（向量队列段缺失不得解释为已清空；打标篇数与向量标签数不得相加）**：坞里 ② 段是「排队 121 · 今日完成 52」（打标），④ 段是日报（不是向量数），两处没出现求和数字；④ 卡与 drawer 都把向量数单列（2 待处理 / 0 处理中 / 1205 已完成 / 1 失败，总体进度 100%（1205/1208））。
  - 图：`a2-dock-highlight-station1-nextstep-1440x900-12h.png`、`e-redline-embedding-queue-drawer-1440x900.png`
- **红线 6（入库流量端点用 articles.created_at；Go 算时间窗且不过滤归档）**：界面侧只看到请求 `GET /api/feeds/ingest-stats?hours=24`，时间窗由服务端算（客户端不传日期区间）；口径实现不在本次取证范围（后端未改动）。
- **红线 7（源归板率缓存窗口只允许 7/30/90）**：请求为 `GET /api/feeds/board-hit-stats?window=7`；坞 ③ 段文案「归板率 52%」。
- **红线 8（首页只复用既有 /api/poll，不新开定时拉取、不首屏拉昂贵详情）**：95 秒采样（15:23:45–15:25:17）共 4 个节拍，间隔 30–31s，每次节拍**同一秒内**依次发出：
  `GET /api/poll` → `/api/articles/stats` → `/api/semantic-boards?status=active` → `/api/semantic-boards/overview` → `/api/daily-reports/today` → `/api/content-completion/overview` → `/api/discovery/catalog/status` → `/api/feeds/ingest-stats?hours=24` → `/api/annotations?page_size=1` → `/api/feeds/board-hit-stats?window=7`（共 10 个请求/节拍）。
  除这 4 组「poll + 同秒快照」外，95s 内**没有其它周期性请求**，也没有 `/api/articles/{id}`、`/api/feeds/recent`、`/api/discovery/recommendations` 这类昂贵详情出现在轮询里（后者只在手动打开 ⑨ 弹窗时拉一次）。
- **红线 9（最近一期与今天有无出报分别判断）**：坞 ④ 段同屏写两件事——「最近一期 12-05 · 10/12 板有报」与「今天未出报（21:00 生成）」；⑧ 卡写「今天未出报（21:00 生成）」。没有把两者合并成单一状态。

## 其他观察（非阻断项，供判定参考）

1. **站点卡标题重复**：③ 卡标题「③ 打标车间 · 打标车间」、④ 卡标题「④ 向量炉 · 向量炉」（主名与副标同词）；对照组 ① 「① 订阅源 · 信源港」、⑧ 「⑧ 日报 · 日报社」、⑨ 「⑨ 发现订阅源 · 订阅咨询处」正常。
   - 图：`a6-tag-queue-drawer-url-unchanged-1440x900-12h.png`、`e-redline-station4-card-1440x900-12h.png`
2. **中景主体带占比**：r=165 默认机位下，城镇带（最高塔顶 ≈y=90 到岸线 ≈y=210）约占 692px 舞台高的 17%–18%；若把前景水面也算进「主体带」则更大。数值供主线程对 `ui-design.md`「中景 ≥35%」条款自行比对。
   - 图：`d-mid165-default-1440x900-12h.png`
3. **⑦ 近景模块重复感**：r=27.6 下长厅的摊位是同一桌 + 同一白箱 + 等距排列，只有背景书架色条有差异。
   - 图：`d-near26-station7-1440x900-12h.png`、`d-near44-station7-1440x900-12h.png`
4. **顶栏 N 分支的出现条件**：本次只在 `todayReports` 未返回（`hasReportToday=null`）时出现「6 站需要关注」；数据齐全时顶栏是全局问题态。即 N 分支与全局问题分支在本次只读取证下不能同屏并存（三态互斥按 D12 工作）。
5. **场景渲染帧率**：headless（软件渲染）下实测约 1.7 fps（3s 内 5 帧），因此相机阻尼（`dampStep` 9/s，`dt` 上限 0.05）在截图前需要 8–10s 等待；文中各机位读数均为等待后实测值。
6. **页面重载**：取证期间 Vite HMR 触发数次整页重载（控制台 `[vite] connected` 多次），受影响的重拍：`d-near44-station4/7/10`（首次版本时刻不对，已重拍）、`a3b/a3c`（重载后 `todayReports` 缺失偶发出现 N 分支）。

## 截图清单（共 51 张，均在 `ui-verification/` 一层）

| 文件 | 内容 |
| --- | --- |
| `a1-home-default-1440x900-12h.png` | 首页默认全景（四阶段坞 + 下一步 + 地图），12:00 |
| `a2-dock-highlight-station1-nextstep-1440x900-12h.png` | 前景坞元素截图：① 高亮 + 主动作「处理订阅源」 |
| `a3-topbar-global-status-1440x900-12h.png` | 顶栏元素截图：全局问题态 |
| `a3b-topbar-n-stations-1440x900.png` | 顶栏元素截图：「6 站需要关注」 |
| `a3c-n-vs-dock-stages-1440x900.png` | 同帧整屏：顶栏 N=6 + 坞内 3 个异常阶段 |
| `a4-inplace-focus-station1-card-1440x900-12h.png` | 就地型主动作：近景 ① + 完整卡 + 回全景 |
| `a5-return-overview-1440x900-12h.png` | 点「回全景」后回默认机位 |
| `a6-tag-queue-drawer-url-unchanged-1440x900-12h.png` | ③ 打标队列 drawer（URL 不变、地图可见） |
| `a7-discovery-dialog-adopt-ignore-1440x900-12h.png` | ⑨ 弹窗：3 条推荐各带采纳/忽略 |
| `a7b-ignore-confirm-dialog-1440x900-12h.png` | 忽略二次确认框（取消 / 确认忽略） |
| `a8-dock-collapsed-1440x900-12h.png` | 前景坞折叠态（52px 摘要条） |
| `a8b-dock-collapsed-after-reload-1440x900.png` | 刷新后仍折叠 |
| `a9-topbar-workshop-icon-rendered-1440x900.png` | 顶栏右侧图标组：叙事工坊图标非空 |
| `a10a-jump-from-boards-to-tags-1440x900.png` | 点 ③「看全部板块」→ `/tags` |
| `a10b-jump-daily-report-layer-1440x900.png` | 点 ④「读最近一期」→ 日报阅读层 |
| `a10c-jump-reading-layer-1440x900.png` | 点 ①「读文章」→ 三栏阅读层 |
| `a11-back-from-tags-returns-home-1440x900.png` | 从 `/tags` 返回落到 `/` |
| `a11a-tags-back-href-shows-source-search-1440x900.png` | 来源为 `/search` 时的 `/tags` 整屏（返回 href=/search） |
| `b-1920x1080-default-panorama-12h.png` | 1920×1080 默认全景 |
| `b-1920x1080-focus-near-station1-12h.png` | 1920×1080 聚焦近景 ①（r≈44） |
| `c-editorial-default-panorama-1440x900-12h.png` | editorial 默认全景 |
| `c-editorial-dock-collapsed-1440x900-12h.png` | editorial 折叠坞 |
| `c-dark-default-panorama-1440x900-12h.png` | dark 默认全景 |
| `c-dark-dock-collapsed-1440x900-12h.png` | dark 折叠坞（展开控件可见） |
| `d-near44-station{1,2,3,4,7,10}-1440x900-12h.png` | 近景 r≈44 六站（6 张） |
| `d-near26-station{1,2,3,7,10}-1440x900-12h.png` | 近景 r≈26 五站（5 张） |
| `d-station3-near44-{06,12,18,23}h-1440x900.png` | ③ 近景四时刻（4 张） |
| `d-mid165-default-1440x900-12h.png` | 中景 r=165 默认仰角 |
| `d-mid165-lowphi014-1440x900-12h.png` | 中景 r=165 低仰角 phi=0.14 |
| `d-far330-default-1440x900-12h.png` | 远景 r=330 默认 12:00（徽章 LOD 点） |
| `d-far330-yaw60-1440x900-12h.png` | 远景 r=330 yaw+60° |
| `d-far330-phi142-topdown-1440x900-12h.png` | 远景 r=330 俯视 phi=1.42 |
| `d-far330-default-1440x900-18h.png` | 远景 r=330 默认 18:00 |
| `d-badge-near44-default-1440x900-12h.png` | 徽章归属：近景默认朝向 |
| `d-badge-near44-yaw-left30-1440x900-12h.png` | 徽章归属：近景左转 30° |
| `d-badge-near44-yaw-right30-1440x900-12h.png` | 徽章归属：近景右转 30° |
| `e-redline-station4-card-1440x900-12h.png` | ④ 向量炉卡（红线 4/5 观察面） |
| `e-redline-station8-card-1440x900-12h.png` | ⑧ 日报卡（红线 9 观察面） |
| `e-redline-embedding-queue-drawer-1440x900.png` | ④ 向量队列 drawer（红线 5 观察面） |

## F. 最终代码重拍（2026-12-06 16:51–17:09，默认机位 r=160 / phi=0.47 / yaw=0.35）

### F-0 口径

- **对象**：`http://localhost:3000/`（Nuxt dev server，工作区当前未提交代码）。**未起停任何服务、未部署、未动后端 / 数据库**；`deploy-frontend.sh` 未执行。
- **工具**：Playwright 1.58.2 + headless Chromium 152（`/usr/bin/chromium`，`--enable-unsafe-swiftshader` 软件渲染），视口 1440×900 / 1920×1080，dpr 1。Nuxt DevTools 悬浮层用注入样式隐藏（非产品改动）。
- **相机读数（本轮新增，比上一轮更严）**：外部注入包住 `WebGL2RenderingContext.prototype.uniformMatrix4fv`，从**最新一帧**上传的 4×4 矩阵里挑「rigid + 无 roll + 同值出现次数最多」的那个 viewMatrix（相机矩阵每个 program 上传一次，跟随相机位置的天空对象只有 1 次），解出 `yaw / phi / 相机位置`，再用场景自己 `onFrame` 回调的 `r` 反推 `target`。交叉校验：矩阵解出的 `phi` 与 `onFrame` 的 `phi` 差 `0.0000`；默认机位解出的 `target` 正好是 `(42, 12, -22)`。全程只读，未改产品代码。
- **相机操作**：与上一轮同一条路径——聚焦 = `HomeMap` 暴露的 `focusStation`；滚轮 / 拖拽 = 向画布派发 `WheelEvent` / `PointerEvent`（`zoomRadius` / `rotateYaw` / `rotatePhi`，0.0011 / 0.005 / 0.004 常量）；回全景 = 真点「回全景」。**每个机位截图前等 `r / phi / yaw / target` 连续 4 帧不变**（软件渲染 ≈8fps，阻尼尾巴 1–3s；首轮只等两帧，抓到了 `r=47.17 / 48.97 / 51.80` 的阻尼中途帧，已全部重拍为停稳帧 `r=44.00`）。
- **数据态**：整套 41 张统一在同一数据态下 —— **顶栏「4 站需要关注」、带告警级徽章 ①②③⑧、坞内 3 个异常阶段（① attention（高亮）、② attention、④ attention）**。取证期间数据态确实漂移过：16:1x 那一轮是「6 站」（含 ② ③ ④ ⑨ 停摆/告警），17:02 有 6 张赶上瞬时全局分支「版块有了，还没成过一次稿」（告警只剩 ①②③、④ 段正常），这 6 张已全部重拍回上述统一数据态。
- **动作边界**：只做折叠/展开、切主题（localStorage `syntopica-theme`）、点「忽略」到二次确认再点「取消」、Escape 关面板、拖时间轴、相机聚焦/滚轮/拖拽。**未点**「采纳」/「确认忽略」/「重试失败」/「重新打标」/暂停分析/任何保存。取证结束时 `localStorage`：`syntopica-theme=editorial`、`syntopica-home-dock=expanded`、`document.documentElement.dataset.theme=editorial`。

### F-1 默认全景 + 主题矩阵（各一张）

| 文件 | 内容 | 实测机位 |
| --- | --- | --- |
| `a1-home-default-1440x900-12h.png` | 首页默认全景（editorial 展开，12:00） | r=160.00 / phi=0.470 / yaw=+0.350 / target(42,12,-22) |
| `c-editorial-default-panorama-1440x900-12h.png` | 同上（主题矩阵 editorial） | r=160.00 / phi=0.470 / yaw=+0.350 |
| `c-editorial-dock-collapsed-1440x900-12h.png` | editorial 折叠坞（52px 摘要条，含「下一步」摘要） | 同上，`--home-dock-height=52px` |
| `c-dark-default-panorama-1440x900-12h.png` | dark 默认全景（展开） | 同上；`data-theme=dark` |
| `c-dark-dock-collapsed-1440x900-12h.png` | dark 折叠坞（展开控件在右下） | 同上；`data-theme=dark` |
| `c-dark-dock-collapsed-expand-control.png` | dark 折叠态「展开前景坞」控件元素截图（32×32 @ 1396,857） | `aria-label="展开前景坞"`，图标 path `M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6l-6 6l1.41 1.41Z`，图标色 `rgba(255,255,255,0.9)`，坞底色 `rgb(8,12,18)` |

- 六张均为 `document.documentElement.scrollWidth = 1440 = innerWidth`、`scrollHeight = 900 = innerHeight`（无横向溢出）。
- dark 下 3D 场景仍是纸模亮色，DOM 层（顶栏 / 坞 / 徽章）转深色；徽章文字转白。

### F-2 双视口（1920×1080）

| 文件 | 内容 | 实测机位 |
| --- | --- | --- |
| `b-1920x1080-default-panorama-12h.png` | 1920 默认全景 12:00 | r=160.00 / phi=0.470 / yaw=+0.350 / target(42,12,-22)；`scrollWidth=1920=innerWidth` |
| `b-1920x1080-focus-near-station1-12h.png` | 1920 聚焦近景 ①（停稳后） | r=44.00 / phi=0.470 / yaw=+0.350 / target(-37.15,4.9,13.31) |

### F-3 顶栏 N 态（同帧三项都记）

- **顶栏**：`.home-status` 文本 **「4 站需要关注」**，`[data-testid=home-global-status]` 不存在（本轮全局问题分支未命中），类名 `home-status home-status--attention`；元素截图 `a3b-topbar-n-stations-1440x900.png`（顶栏 980×54 @ 230,16）。
- **带告警级的徽章站号**：① attention、② attention、③ attention、⑧ attention → **4 站**（与顶栏 N 一致）。④、⑨ 本轮无 `data-level`；⑤ ⑥ ⑦ ⑩ 无告警级。
- **坞内异常阶段**：① attention（`data-highlight=attention`，唯一高亮）、② attention、④ attention → **3 个**；③ 这一帧没有 `data-alert`（正常态），也没有 `data-highlight`。
- **同帧整屏**：`a3c-n-vs-dock-stages-1440x900.png`（顶栏 N 与坞内四阶段同屏）。
- 顶栏其余元素：①图标 ⓘ、⚙、🔔（通知按钮）、暂停键、面板键、叙事工坊图标；时间轴 12:00、模式「定格中（点「现在」回到实时）」的按钮可点区。

### F-4 中景（r=160，新默认仰角）

| 文件 | 内容 | 实测 |
| --- | --- | --- |
| `d-mid160-default-1440x900-12h.png` | 中景默认仰角（= 新默认机位） | r=160.00 / phi=0.470 / yaw=+0.350 |
| `d-mid160-lowphi014-1440x900-12h.png` | 中景低仰角 | r=160.00 / phi=0.140 / yaw=+0.350 |

### F-5 远景（r=330）

| 文件 | 内容 | 实测 |
| --- | --- | --- |
| `d-far330-default-1440x900-12h.png` | 远景新默认朝向（只滚轮拉远，不转向） | r=329.99 / phi=0.470 / yaw=+0.350；徽章层 `data-distant=true`（编号圆点） |
| `d-far330-yaw022-phi032-1440x900-12h.png` | 旧矩阵朝向（用拖拽转到） | r=330.00 / phi=0.320 / yaw=+0.220 |
| `d-far330-phi142-topdown-1440x900-12h.png` | 俯视 | r=330.00 / phi=1.420 / yaw=+0.220（沿用上一张朝向） |
| `d-far330-default-1440x900-18h.png` | 新默认朝向 18:00 | r=330.00 / phi=0.470 / yaw=+0.350 |

- 四张 `data-distant=true`；10 个徽章都在画面内（俯视帧 10 个编号圆点全部可见）。

### F-6 近景（聚焦后相机读数）

`r≈44` 六站（聚焦）——全部停稳帧：

| 站 | 文件 | 实测 |
| --- | --- | --- |
| ① 订阅源 | `d-near44-station1-1440x900-12h.png` | r=44.00 / phi=0.470 / target(-37.15,4.9,13.31) |
| ② 抓取码头 | `d-near44-station2-1440x900-12h.png` | r=44.00 / phi=0.470 / target(-0.14,6.81,8.8) |
| ③ 打标车间 | `d-near44-station3-1440x900-12h.png` | r=44.00 / phi=0.470 / target(22,8.85,-6) |
| ④ 向量炉 | `d-near44-station4-1440x900-12h.png` | r=44.00 / phi=0.470 / target(46.31,12.89,-6) |
| ⑦ 叙事工坊 | `d-near44-station7-1440x900-12h.png` | r=44.00 / phi=0.470 / target(105.8,8.44,-18.35) |
| ⑩ 读日报 | `d-near44-station10-1440x900-12h.png` | r=44.00 / phi=0.470 / target(44.43,9.14,-44.7) |

`r≈26` 五站（聚焦后滚轮再拉近）：

| 站 | 文件 | 实测 |
| --- | --- | --- |
| ① | `d-near26-station1-1440x900-12h.png` | r=26.00 / phi=0.470 / target(-37.15,4.9,13.31) |
| ② | `d-near26-station2-1440x900-12h.png` | r=26.00 / phi=0.470 / target(-0.15,6.81,8.8) |
| ③ | `d-near26-station3-1440x900-12h.png` | r=26.00 / phi=0.470 / target(22,8.85,-6) |
| ⑦ | `d-near26-station7-1440x900-12h.png` | r=26.00 / phi=0.470 / target(105.8,8.44,-18.35) |
| ⑩ | `d-near26-station10-1440x900-12h.png` | r=26.00 / phi=0.470 / target(44.43,9.14,-44.7) |

- 本轮 `focusStation` 在 1440×900 下 10 个站都直接落在 r=44.00（没有触发遮挡退让）；1920 视图聚焦 ① 也是 44.00（上一轮 1920 的 51.8 是阻尼中途帧）。

### F-7 徽章归属三朝向（近景 r=44，聚焦 ③）——引线终点逐条对照

做法：读 `.station-leaders__normal/attention/halted` 的 `d` 拆成线段，再读 `getStationScreenPoints()` 里该站的 `fallback`（墙身点：footprint 中心、40% 高度）与 `roof`（包围盒顶）屏幕坐标，逐条比对。

**默认朝向（yaw=+0.350，`d-badge-near44-default-1440x900-12h.png`）**，可见徽章 ②③④⑨⑩：

| 站 | 引线 from → to（屏上 CSS px） | 纵向 dy | 终点对应的锚点 |
| --- | --- | --- | --- |
| ② | (131.5,327.1) → (87.6,434.3) | +107.2 | ② fallback (87.6,434.3) |
| ③ | (720.0,266.1) → (720.0,363.5) | +97.4 | ③ fallback (720,363.5) |
| ④ | (1337.2,127.8) → (1290.2,389.3) | +261.5 | ④ fallback (1290.2,389.3) |
| ⑨ | (880.0,150.5) → (880.0,129.5) | **−21.0** | ⑨ fallback (880,129.5)；⑨ roof y=40.1 |
| ⑩ | (1140.9,144.3) → (1129.7,176.3) | +32.0 | ⑩ fallback (1129.7,176.3) |

**左转 30°（yaw=+0.874 = 0.35+0.524，`d-badge-near44-yaw-left30-1440x900-12h.png`）**，可见徽章 ①②③④⑨：

| 站 | 引线 from → to | dy | 终点锚点 |
| --- | --- | --- | --- |
| ① | (198.2,146.3) → (143.0,222.4) | +76.1 | ① fallback |
| ② | (255.6,219.7) → (280.4,301.4) | +81.7 | ② fallback |
| ③ | (720.0,266.0) → (720.0,363.5) | +97.5 | ③ fallback |
| ④ | (1271.9,219.7) → (1242.7,560.3) | +340.6 | ④ fallback |
| ⑨ | (1134.6,188.9) → (1134.6,167.9) | **−21.0** | ⑨ fallback；⑨ roof y=65.5 |

**右转 30°（yaw=−0.173 = 0.35−0.524，`d-badge-near44-yaw-right30-1440x900-12h.png`）**，可见徽章 ③④⑧⑨⑩：

| 站 | 引线 from → to | dy | 终点锚点 |
| --- | --- | --- | --- |
| ③ | (720.0,266.0) → (720.0,363.5) | +97.5 | ③ fallback |
| ④ | (1231.3,117.9) → (1176.5,270.8) | +152.9 | ④ fallback |
| ⑧ | (1318.9,115.3) → (1293.5,111.3) | **−4.0** | ⑧ fallback (1293.5,111.3)；⑧ roof y=55.5 |
| ⑨ | (641.1,145.5) → (641.1,124.5) | **−21.0** | ⑨ fallback；⑨ roof y=36.8 |
| ⑩ | (865.0,112.6) → (861.7,138.3) | +25.7 | ⑩ fallback |

- 三帧共 15 条引线，**终点全部等于该站 `fallback`（墙身点）**，没有一条落在 `roof`（抬升后的包围盒顶）或更上方——即终点不再取自抬升锚点。
- 屏上**向上画**的只有 4 条：⑨ 三个朝向（dy=−21.0）和 ⑧ 右转（dy=−4.0）。它们的终点在各自**屋顶点之下**（⑨ roof y=40.1/65.5/36.8 vs 终点 y=129.5/167.9/124.5；⑧ roof y=55.5 vs 终点 y=111.3，屏幕 y 向下增大），即落在建筑立面上方。
- ⑨ 的 −21px 是因为徽章被放在了墙身点**下方** 21px（徽章 96×30，⑨ box y=136/174/131，墙身点 y=129.5/167.9/124.5），引线从徽章中心向上接到墙面。
- 上一轮记为「④ 引线朝上指向天空（`M1233.9 131.0L1325.9 62.0`）」的同一机位，本轮 ④ 的引线是 (1337.2,127.8) → (1290.2,389.3)，向下 261.5px 落到 ④ 墙身点。

### F-8 ③ 近景四时刻（r=44，默认朝向）

| 文件 | 内容 | 实测 |
| --- | --- | --- |
| `d-station3-near44-06h-1440x900.png` | 06:00（冷蓝天顶、低对比、路灯亮） | r=44.00 / phi=0.470 / yaw=+0.350 / target(22,8.85,-6) |
| `d-station3-near44-12h-1440x900.png` | 12:00（高亮、短影） | 同上 |
| `d-station3-near44-18h-1440x900.png` | 18:00（整场橙调、路灯亮） | 同上 |
| `d-station3-near44-23h-1440x900.png` | 23:00（窗与外墙溢光、窗格亮） | 同上 |

### F-9 主链路交互（相机变了，重拍对齐）

| 文件 | 动作 → 观察到什么 |
| --- | --- |
| `a4-inplace-focus-station1-card-1440x900-12h.png` | 点坞内主动作「处理订阅源」（`[data-home-dock-primary]`）→ 相机近景 ①（r=44.00 / phi=0.470 / target(−37.15,4.9,13.31)）+ ① 站卡 + 左上「回全景」 |
| `a5-return-overview-1440x900-12h.png` | 点「回全景」→ r=159.98 / phi=0.470 / yaw=+0.350 / target(41.97,11.99,−22) |
| `a6-tag-queue-drawer-url-unchanged-1440x900-12h.png` | 点 ③ 徽章 → 站卡 →「看队列」→ 首页内 drawer（地图仍可见）；URL 前后都是 `/`（`location.pathname+search` 相同）。抽屉标题「③ 打标车间 · 打标队列」，等列表加载完成后读到：活跃任务 **185**（待处理+打标中）、今日完成 **71**、失败 **1**，表格 20 行，筛选 chip 全部/待处理/打标中/已完成/失败 + 分页；**未点**「重试失败 (1)」 |
| `a7-discovery-dialog-adopt-ignore-1440x900-12h.png` | 点 ⑨ 徽章 → 弹窗「发现订阅源 · 订阅咨询处」，顶部提示「发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览 / 去配 AI」，每条待定推荐各有「采纳」「忽略」（含评分，如 0.80） |
| `a7b-ignore-confirm-dialog-1440x900-12h.png` | 点第 1 条「忽略」→ 二次确认框出现：「忽略推荐？」+「忽略后这条推荐不再出现。」+「取消」/「确认忽略」（红色）；随后点「取消」，弹窗内容仍在（文本与确认前一致），未提交任何写请求 |
| `a8b-dock-collapsed-after-reload-1440x900.png` | 折叠坞 → 重新加载 → 仍折叠（`localStorage['syntopica-home-dock']=collapsed`，`--home-dock-height=52px`） |
| `a9-topbar-workshop-icon-rendered-1440x900.png` | 顶栏右侧图标组元素截图（clip 244×56 @ 967,15）：叙事工坊图标 `svg` 存在、`path` 的 `d` 长度 176、图标色 `rgb(26,26,26)` |

- a7b 的确认框是**二阶 dialog**（DOM 里 `[role="dialog"]` 计数为 1，确认框叠在弹窗内部层），背景整体模糊。

### F-10 阻断项观察（逐项，只记观察）

1. **徽章脱离（含引线指向天空）**：按 F-7 的逐条坐标对照，**未观察到引线终点离开建筑**——15 条引线的终点全部等于该站墙身点（`fallback`）。屏上向上的 4 条（⑨ 三朝向 −21px、⑧ 右转 −4px）终点仍在各自屋顶点之下，落在立面区域。相关图：`d-badge-near44-default-1440x900-12h.png`、`d-badge-near44-yaw-left30-1440x900-12h.png`、`d-badge-near44-yaw-right30-1440x900-12h.png`、`d-near44-station3/4-1440x900-12h.png`、`d-near26-station2-1440x900-12h.png`（上一轮该图右上角有朝天的 ③ 引线）。
2. **方块云**：**未观察到**。12:00 / 18:00 / 低仰角三种机位下云都是扁片或扁长条（a1、`d-far330-default-1440x900-12h.png`、`d-far330-default-1440x900-18h.png`、`d-mid160-lowphi014-1440x900-12h.png`、`b-1920x1080-default-panorama-12h.png` 顶部）。
3. **地形硬边**：**未观察到地形平面的硬切**。可见的直边是低多边形山体面（`b-1920x1080-default-panorama-12h.png` 左上与右侧山体、`d-far330-default-1440x900-12h.png` 上部山脊）与设计上的直线岸线（`d-far330-yaw022-phi032-1440x900-12h.png` 左侧海岸、`d-far330-phi142-topdown-1440x900-12h.png` 岸线）；俯视帧的地/水交界是渐变沙带，无平面切断线。
4. **悬空物件**：**未观察到**。近景 ① 灯塔与仓库、② 门机（吊具由缆索吊着、四条支腿落在码头面）、③ 打标车间与进立面的管廊/立管塔、⑦ 长厅摊位与屋顶烟囱、⑩ 阅览室与廊柱都落在地面或基座上；船在水面、系缆桩与栈桥落地。图：`d-near26-station1/2/3/7/10-1440x900-12h.png`、`d-near44-station1/2/3/7/10-1440x900-12h.png`。
5. **⑩ 被遮挡**：**未观察到**。r=44 与 r=26 两档 ⑩ 阅览室完整可见（相机没有触发遮挡退让，r 精确到 44.00 / 26.00），徽章在屋顶上方、引线向下落在屋面。图：`d-near44-station10-1440x900-12h.png`、`d-near26-station10-1440x900-12h.png`。
6. **其他观察（供判定参考，非阻断项）**：
   - 近景 r=26 下 ⑦ 长厅的摊位仍是同一张桌 + 同一白色展箱 + 等距排列，只有背景书架色条不同（`d-near26-station7-1440x900-12h.png`）。
   - ③ 站卡标题仍是「③ 打标车间 · 打标车间」（主名与副标同词），见 `a6-tag-queue-drawer-url-unchanged-1440x900-12h.png`；同一帧坞内 ② 段文案「排队 111 · 今日完成 145」与抽屉读数（活跃 185 / 今日完成 71）不是同一时刻的值（抽屉是打开时另拉的一次快照，中间隔了约 9s）。
   - 顶栏在取证期间出现过两次非 N 态（一帧「读取失败」、一帧「版块有了，还没成过一次稿 / 生成日报」），均出现在重新加载后的最初几秒，随下一轮 poll 回到「4 站需要关注」；受影响帧已重拍。

### F-11 性能重测（新默认机位；脚本与产物在 `/tmp/homeart-perf-final/`）

方法与上一轮完全相同（`measure.mjs` 复制后只改机位）：Playwright `addInitScript` 包住 `WebGL2RenderingContext.prototype` 的 5 个绘制入口（`drawArrays` / `drawElements` / `drawArraysInstanced` / `drawElementsInstanced` / `drawRangeElements`），累加调用数与三角形数；`requestAnimationFrame` 首尾快照求差除以帧数。**未改产品代码**。1440×900、dpr 1、画布 CSS 1440×692 / buffer 1440×692（未超采样）、12:00 定格、每机位 3 次采样（每次 23 帧）、SwiftShader 软件渲染。

| 机位 | draw call / 帧（中位，3 次范围） | 三角形 / 帧（中位，范围） | 非三角形 draw / 帧 | 其中 instanced | fps 中位（跨轮不可比） |
| --- | --- | --- | --- | --- | --- |
| 新默认 r=160 / phi=0.47 / yaw=0.35 / target(42,12,−22) 12:00 | **414**（414–414） | **57,568**（57,568–57,568） | **61** | 0 | 7.5 |
| 远景 r=330 新默认朝向 12:00 | **426**（426–426） | **57,624**（57,624–57,624） | **63** | 0 | 8.1 |
| 近景 ③ r=44 12:00 | **232**（232–232） | **54,644**（54,644–54,644） | **39** | 0 | 7.5 |
| 近景 ③ r=44 18:00 | **233**（233–233） | **54,646**（54,646–54,646） | **39** | 0 | 7.8 |

上一轮（同一脚本，旧默认 r=165 / phi=0.32）对照：`r=165` → 403 call / 57,486 三角形 / 55 非三角形 draw；`r=330 默认朝向` → 410 / 57,516 / 56；`近景 ③ 12:00` → 225 / 54,616 / 35；`近景 ③ 18:00` → 225 / 54,616 / 35。

差异（本轮 − 上一轮，注意两轮之间美术代码也改过，不只是机位）：

- 新默认 vs 旧默认：**+11 call（+2.7%）**、**+82 三角形（+0.14%）**、非三角形 draw +6。
- 远景 r=330：+16 call（+3.9%）、+108 三角形（+0.19%）、+7。
- 近景 ③ 12:00：+7 call（+3.1%）、+28 三角形（+0.05%）、+4；18:00：+8 call、+30 三角形、+4。
- 每机位 3 次采样的 call / 三角形计数**完全一致（min=max，波动 0）**——绘制量在这套测量里是确定性的；fps 会随机器负载变（上一轮 4.0–4.9fps，本轮 7.5–8.1fps），**不能跨轮当性能对比用**。
- 近景 12:00 与 18:00 的差：+1 call、+2 三角形（与上一轮同为 +0 / +0 量级），即晨昏机位不改变绘制量。
- 本轮**未复测**上一轮 `measure.mjs` 末尾的 dpr 上限（`deviceScaleFactor=3`）那一段——本轮任务只要求这四档机位。

### F-12 文件清单 / 删除 / 未重拍

- 本节写入 41 张（含 3 张元素截图 `a3b` / `c-dark-dock-collapsed-expand-control` / `a9`），全部在 `ui-verification/` 一层，没有子目录。
- **删除的作废文件（5 张）**：
  - `a3-topbar-global-status-1440x900-12h.png` —— 顶栏全局句（「今天还没日报；最近一期 …」）已从产品移除，该状态不存在。
  - `d-mid165-default-1440x900-12h.png`、`d-mid165-lowphi014-1440x900-12h.png` —— 旧默认机位 r=165/phi=0.32，已由 `d-mid160-default-*`、`d-mid160-lowphi014-*` 取代。
  - `d-far330-yaw60-1440x900-12h.png` —— 以旧默认朝向（yaw=0.22）为基准的 +60°，基准已不存在，本轮远景矩阵按新朝向重拍（`d-far330-default-*` + `d-far330-yaw022-phi032-*` + `d-far330-phi142-topdown-*` + `d-far330-default-*18h`）。
  - `a8-dock-collapsed-1440x900-12h.png` —— 与 `c-editorial-dock-collapsed-1440x900-12h.png` 同一状态（折叠坞、默认机位），后者已按新机位重拍；刷新后保持折叠仍用 `a8b-dock-collapsed-after-reload-1440x900.png`。
- **上一轮保留未重拍（9 张）**：`a2-dock-highlight-station1-nextstep-1440x900-12h.png`（坞元素截图）、`a10a/a10b/a10c`、`a11`、`a11a`（路由跳转与返回；其中 `a10b` / `a10c` 的整屏背景里仍是旧默认机位的地图）、`e-redline-station4-card-*`、`e-redline-station8-card-*`、`e-redline-embedding-queue-drawer-*`（站卡 / drawer 元素截图，不含相机机位）。
- 目录现有 PNG 总数：**50 张**。

