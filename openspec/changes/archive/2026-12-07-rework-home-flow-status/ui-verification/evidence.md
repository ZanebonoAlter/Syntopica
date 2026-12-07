# 首页流程状态 · 截图取证

- **取证时间**：2026-12-07 00:18–00:24（UTC+08:00，最终保留的截图）。
- **对象**：`http://localhost:3000/`，当前工作区 Nuxt dev 首页。后端 `:5100` 保持原进程运行。
- **方法**：在 `front/` 运行 `/tmp/rhfs/capture/capture.cjs`。Playwright 用系统 `/usr/bin/chromium` 无头拍摄，ANGLE + SwiftShader 渲染 WebGL。各图用独立浏览器上下文，主题、坞折叠只在该上下文的 `localStorage` 预置。等首页、场景画布与本次业务内容出现，等网络空闲后截视口（`fullPage: false`）；交互图在点击后再等相机移动。首次启动中丢弃了加载页。Nuxt 多次收到 `ECONNRESET` 并重启后，用 `start-dev.sh --restart front` 单独重起前端，临时给 Nuxt 加 `--no-fork`；未改仓库配置。
- **响应底本**：用 `curl --noproxy '*'` 从 `:5100` 取真实 GET JSON，在原响应结构上改字段。`page.route` 只替换下面的 GET，其余放行。没有点击任务按钮，没有向 `/api/` 发送非 GET 请求。
  - **按情景修改**：`/api/poll`、`/api/feeds`、`/api/feeds/ingest-stats?hours=24`、`/api/daily-reports/today`。
  - **回放实取响应**：`/api/articles/stats`、`/api/semantic-boards`、`/api/semantic-boards/overview`、`/api/content-completion/overview`、`/api/feeds/board-hit-stats?window=7`、`/api/discovery/catalog/status`、`/api/annotations`、`/api/auxiliary-labels`、`/api/composite-labels`；空库图还改了其中前四项的数据。
  - **业务时间**：设 `/api/poll` 响应顶层 `server_time` 为 `2026-12-07T<时:分>:00+08:00`；同时调整日报行的 `next_run`（epoch 秒）。日报常规时刻 21:00、兜底 23:30，`/today` 回同日空 `reports`。顶栏地图时钟仍走拍摄机本地时钟，未用它模拟日报时间。
- **S1 基线**：用原型记录的读数重建：31 源、6 报错、近 24h 入库 302 篇；打标 0 排队、375 今日完成、4 终态失败；向量 0 排队、793 今日完成、1 终态失败。分析未暂停，AI 已就绪，两条引擎路由可达，自动刷新调度器未停，日报未到点（20:25）。未另行覆写最近一期、自动刷新上次运行、版块和未读读数；这些仍来自本次存底。

## 截图清单

### a1 · S1 全线正常 · editorial · 1440×900
[截图](a1-s1-all-clear-editorial-1440x900.png) — S1 基线，坞展开。图里有「全线正常」、入库 302、两条队列和终态失败脚注；日报写「今晚 21:00 出报」，下一步为「全线就绪 / 读日报」。

### a1 · S1 全线正常 · editorial · 1920×1080
[截图](a1-s1-all-clear-editorial-1920x1080.png) — 同 S1、坞展开，宽视口。两条引擎的短模型名完整显示，日报时间轨和最近一期覆盖数同框。

### a1 · S1 全线正常 · dark · 1440×900
[截图](a1-s1-all-clear-dark-1440x900.png) — 同 S1、坞展开，切深色。深色顶栏、两条队列、日报时间轨和「读日报」同框。

### a1 · S1 全线正常 · editorial · 1240×800
[截图](a1-s1-all-clear-editorial-1240x800.png) — 同 S1、坞展开，窄视口，未横向滚动。左端 6 源报错脚注与右端「读日报」同框，坞轨道的 `scrollWidth` 和 `clientWidth` 都为 1240。

### a1 · S1 坞折叠 · editorial · 1440×900
[截图](a1-s1-dock-collapsed-editorial-1440x900.png) — 同 S1，预置坞折叠。下方 52px 摘要条显示「全线就绪 · 近 24 小时入库 302 篇 · 日报 11/12」，右端有展开按钮。

### a2 · S2 信源关注 · editorial · 1440×900
[截图](a2-s2-feed-attention-editorial-1440x900.png) — `feeds` 中 17/31 条 `refresh_status=error`，入库 141，20:25、全景、坞展开。顶栏「1 处留意」，文章格「17 个源报错，超过一半」，下一步「没有卡住的阶段 / 读日报」。

### a3 · S3 向量引擎连不上 · editorial · 1440×900
[截图](a3-s3-embedding-unreachable-editorial-1440x900.png) — `embedding` 路由 `reachable=false`、`ai_healthy=false`，向量 `pending=42`，打标路由仍可达，20:25、全景、坞展开。顶栏「1 处卡住」，打标格分列 0 篇排队和 42 个标签排队；有「去供应商」与「处理打标」。

### a3 · S3 向量引擎连不上 · editorial · 1920×1080
[截图](a3-s3-embedding-unreachable-editorial-1920x1080.png) — 同 S3、全景、坞展开，宽视口。完整短模型名「qwen3-embedding」、42 排队、④ 向量炉标记和下一步同框。

### a4 · S4 向量引擎没配 · editorial · 1440×900
[截图](a4-s4-embedding-unconfigured-editorial-1440x900.png) — 从 `ai_health_routes` 移除 `embedding`，保留向量 `pending=12`，20:25、全景、坞展开。打标格写「向量引擎没配，12 标签在等」，向量小格改显示「去配 AI / 还没配」，下一步也是「去配 AI」。

### a5 · S5 日报等打标 · editorial · 1440×900
[截图](a5-s5-report-waiting-queue-editorial-1440x900.png) — 21:10，日报行 `status=running`、`is_executing=true`；打标 `pending=40`、`processing=3`。全景、坞展开。顶栏「全线正常」，日报「等打标清空再出报（还剩 40 篇）· 最晚 23:30」。

### a6 · S6 过兜底未出报 · editorial · 1440×900
[截图](a6-s6-report-overdue-editorial-1440x900.png) — 23:50、日报调度器空闲且不在执行、去掉 `last_run_summary`，`next_run` 定为次日 21:00，今天空报。全景、坞展开。顶栏「1 处卡住」，日报「没出报」，下一步「该出没出 / 处理日报」。

### a7 · S6b 日报定时关闭 · editorial · 1440×900
[截图](a7-s6b-report-scheduler-stopped-editorial-1440x900.png) — 14:00，日报行 `status=stopped`、`is_executing=false`、`next_run=0`，今天空报。全景、坞展开。日报「定时没开」，坞和下一步都有「看调度器」。

### a8 · S7 向量队列段缺失 · editorial · 1440×900
[截图](a8-s7-embedding-queue-missing-editorial-1440x900.png) — 20:25，从 poll 删掉 `data.embedding_queue`；另设 `/api/embedding/queue/status` 回 500，但首屏未请求该独立端点。本图来自 poll 缺段。全景、坞展开；向量格显示「没拿到 / 重试」，未列向量排队数字，下一步「读取失败」。

### a9 · S8 空库 · editorial · 1440×900
[截图](a9-s8-empty-library-editorial-1440x900.png) — 20:25，`feeds.data=[]`、分页总数为 0；文章 total/unread/favorite、入库、双队列、补全计数清零；活动板列表和 overview 板列表为空，今天空报。全景、坞展开。图里有入库 0、「还没有版块」「还没出过报」；文章格和下一步显示「读取失败」，没有等到「等首批」。

### a10 · S9 poll 失败 · editorial · 1440×900
[截图](a10-s9-poll-failed-editorial-1440x900.png) — 新浏览器上下文，首个 `GET /api/poll` 回 500，其他轻量 GET 仍回快照。全景、坞展开。顶栏状态位仍呈占位块；打标格、版块格、日报格与下一步可见「读取失败」及「重试」。

### a11 · S3 点顶栏「1 处卡住」· editorial · 1440×900
[截图](a11-s3-topbar-focus-editorial-1440x900.png) — 同 S3。仅点一次顶栏「1 处卡住」，等相机移动后截。图里有「回全景」、④ 向量炉近景与完整卡，卡上写「42 标签排队」，左下仍是展开的流程坞。

### a12 · S3 点下一步「处理打标」· editorial · 1440×900
[截图](a12-s3-next-step-focus-editorial-1440x900.png) — 同 S3，从独立全景页点一次前景坞「处理打标」，等 ④ 完整卡和相机移动后截。可同时看到顶栏「1 处卡住」、④ 因果句、42 排队、卡内动作与坞内下一步。

## 拍摄中观察到的现象

- `a8` 顶栏写「全线正常」，打标格和下一步写「读取失败」。`a9` 的空库快照没有出现「等首批」，其文章格和下一步显示「读取失败」。`a10` 前景坞已有失败文案时，顶栏状态位是占位块。**已在第二轮复核**：`a8`、`a10` 顶栏均显示「读取失败」；`a9` 顶栏为「空库：整条线在等第一个订阅源」，① 格出现「等首批」，下一步是「还没有订阅源」，不见「读取失败」。
- 1440 和 1240 的展开坞中，模型名尾部有省略号；1920 展开图能看到完整短模型名。部分图底部中央有 Nuxt DevTools 浮标，叠在版块格或折叠坞上。**已在第二轮复核 1440 展开图**：`a1` 的模型名仍带省略号，但两条终态失败脚注完整同一行显示；部分重拍图底部中央仍有 DevTools 浮标。未重拍 1240 或 1920。
- `a11` 和 `a12` 的完整卡标题均为「④ 向量炉 · 向量炉」。图中能找到「去供应商」「去配 AI」「看调度器」；S1 文章格有「6 个源报错 →」信源入口，S2 静态画面未见字面「看信源」。没有点这些入口，也没有点「重试」。
- 逐张打开了 17 张 PNG；保留图中都有顶栏、3D 地图和前景坞。Playwright Chromium 已关闭；复查 `start-dev.sh status` 时 `:3000` 与 `:5100` 均仍监听，`/health` 为 200。

## 未能拍摄

无。`a8` 独立队列端点的 500 路由已预设但未被首屏请求，未将这张图记为该独立端点的 500 响应证据。**已在第二轮复核**：首屏仍不请求该 URL，重拍记录的是 `/api/poll` 成功但缺少向量队列段的画面。

## 第二轮（修复后重拍，2026-12-07）

六张均为 1440×900、editorial、全景、坞展开。复用上一轮 Playwright 脚本和 Chromium 软件渲染参数，每张用独立浏览器上下文；等「下一步」、场景画布和网络空闲后截视口，逐张打开确认顶栏、场景和前景坞同框。底本从 `:5100` 用 `curl --noproxy '*'` 实取；仅替换 GET 响应，未点按钮，六份日志均未记录非 GET API 请求。脚本和逐图请求日志在 `/tmp/rhfs/capture/round2/`。时间注入在 `/api/poll` 的响应顶层 `server_time`（`2026-12-06`、UTC+08:00）。此外回放了基础的 `/api/categories` GET 真响应；直接向 `:3000` 取这个 URL 返回的是 HTML，未将该环境响应混入最终截图。

| 文件 / 状态 | 注入 | 画面对照 | 实际观察 |
| --- | --- | --- | --- |
| [a1-s1-all-clear-editorial-1440x900.png](a1-s1-all-clear-editorial-1440x900.png) · S1 全线正常（重拍） | 20:25，S1 基线；`auto_refresh.last_run_summary.started_at=2026-12-06T20:21:30+08:00`。 | ①「自动刷新 20:21」；② 两条终态失败脚注含「重试」、不裁字。 | 顶栏「全线正常」；① 显示「自动刷新 20:21」；② 的「4 篇打标终态失败 · 重试」「1 个标签向量终态失败 · 重试」都完整可见，本视口下同一行，未出现换行。 |
| [a8-s7-embedding-queue-missing-editorial-1440x900.png](a8-s7-embedding-queue-missing-editorial-1440x900.png) · S7 向量队列段缺失（重拍） | `/api/poll` 仍返回 200，只删 `data.embedding_queue`；预设 `/api/embedding/queue/status` 为 500，但日志无该路径请求。现有首屏轻量端点里没有独立向量队列请求。 | 顶栏「读取失败」而非「全线正常」；②「读取失败」不铺错误底。 | 顶栏为红色「读取失败」；② 状态徽章写「读取失败」，格子未铺红色错误底，向量小卡写「没拿到」和「重试」；下一步为「读取失败」＋「重试」。 |
| [a9-s8-empty-library-editorial-1440x900.png](a9-s8-empty-library-editorial-1440x900.png) · S8 空库（重拍） | feeds、版块和今日日报列表为空；文章、入库和两条队列计数归零。 | 顶栏为空库提示＋「去添加订阅源」；①「等首批」；下一步「还没有订阅源」＋「去添加订阅源」；不出现「读取失败」。 | 顶栏实际字样为「空库：整条线在等第一个订阅源」＋「去添加订阅源」，不是字面「还没有订阅源」；① 徽章「等首批」，说明「还没有订阅源」；下一步「还没有订阅源」＋「去添加订阅源」。画面不见「读取失败」。 |
| [a10-s9-poll-failed-editorial-1440x900.png](a10-s9-poll-failed-editorial-1440x900.png) · S9 poll 失败（重拍） | `/api/poll` 从第一拍起固定返回 500；其余日志中请求的 API 均为 200。 | 顶栏「读取失败」，不是骨架；下一步「读取失败」＋「重试」。 | 顶栏为有文字的「读取失败」徽章，未见骨架；下一步显示「读取失败」＋「重试」。 |
| [a13-s6c-report-run-failed-editorial-1440x900.png](a13-s6c-report-run-failed-editorial-1440x900.png) · S6c 日报跑失败（新增） | 21:15；`daily_report` 为 `idle`、`is_executing=false`；`last_execution_time=2026-12-06T21:05:12+08:00`，`last_error=generate: llm timeout`；删 `last_run_summary`，当天无日报。 | 顶栏「1 处卡住」；④「卡住」「今天的日报跑失败了」；下一步「日报跑失败」＋「处理日报」。 | 顶栏「1 处卡住」；④ 格铺红色浅底，徽章「卡住」、说明「今天的日报跑失败了」、大字「跑失败了」；下一步「日报跑失败」＋「处理日报」。 |
| [a14-s10-discovery-only-stuck-editorial-1440x900.png](a14-s10-discovery-only-stuck-editorial-1440x900.png) · S10 只有发现订阅源卡住（新增） | S1 基线上，仅将 `feed_discovery` 路由改为 `reachable=false`。 | 顶栏「1 处卡住」；四格无卡住；下一步「四阶段都通，边上有站卡着」＋「读日报」；⑨ 停摆级徽章。 | 顶栏「1 处卡住」；①② 标签「在流」，③「今日最热」，④「今晚出报」，四格都没有「卡住」标签或红底。下一步「四阶段都通，边上有站卡着」换为两行，按钮「读日报」。图中仅⑨「发现订阅源」徽章为浅红底、红线、红字。 |

未能拍摄的截图：无。未取得的请求证据：`a8` 独立向量队列 URL 的 500（首屏未请求）。本轮 Playwright Chromium 已退出，未动其他浏览器；`:3000`、`:5100` 仍监听，`/health` 为 200。

## 第三轮（UI 验收返工后重拍，2026-12-07）

沿用第二轮实取 GET 底本、系统 Chromium 软件渲染参数，每个状态和视口用新浏览器上下文。脚本、DOM 读数与逐图请求日志在 `/tmp/rhfs/capture/round3/`；没有点击按钮，日志未记录非 GET API 请求。以下五张 PNG 均逐张打开，画面包含顶栏、地图和前景坞。前端已用 `start-dev.sh stop front` 停止；后端 `:5100` 原进程未动，`/health` 返回 200。

| 文件 | 注入 | 画面对照 | 实际观察 |
| --- | --- | --- | --- |
| [a1-s1-all-clear-editorial-1440x900.png](a1-s1-all-clear-editorial-1440x900.png) | S1：20:25；31 源、6 报错、302 篇入库；两条队列失败数 4 篇、1 个标签；`auto_refresh.last_run_summary.started_at=2026-12-06T20:21:30+08:00`。 | ① 刷新、源报错、正文补全脚注同一行；② 两组脚注分开。 | ①「刷新 20:21 · 6 个源报错 → · 正文补全 11 篇失败」同一行，行首无点，两条链接都在；②「4 篇打标 · 重试 · 1 个标签向量 · 重试」同一行。③ 归板率与④ 调度信息仍各占一行。 |
| [a1-s1-all-clear-editorial-1240x800.png](a1-s1-all-clear-editorial-1240x800.png) | 同 S1，只改视口。 | ① 隐藏刷新说明，不留行首点；② 保留脚注对象。 | ① 直接以「6 个源报错 →」起行，后接正文补全脚注，无折行；② 两个「重试」分别跟着「4 篇打标」「1 个标签向量」。③④ 元信息仍各占一行。 |
| [a8-s7-embedding-queue-missing-editorial-1440x900.png](a8-s7-embedding-queue-missing-editorial-1440x900.png) | S1 上 `/api/poll` 返回 200，但删掉 `data.embedding_queue`；预设独立队列端点为 500，首屏未请求。 | ① 同一行；② 向量卡「没拿到」保留重试，格底显示「看队列」。 | ① 从「刷新 20:21」起，无折行或孤立点。② 打标进度仍在，有打标脚注；向量卡只有「没拿到」和「重试」，没有 0 或进度条。格底是「看队列」，「下一步」有读取重试。 |
| [a10-s9-poll-failed-editorial-1440x900.png](a10-s9-poll-failed-editorial-1440x900.png) | 首拍起 `/api/poll` 固定 500，其他已请求的业务 GET 为 200。 | 四格底不加重试，保留可用数字和常规动作；两张引擎卡与「下一步」有重试。 | 全坞 **3** 处「重试」：打标引擎、向量引擎、「下一步」。格底从左到右是「读文章 · 未读 1,831」「看队列」「选叙事工坊」「读最近一期」；日报覆盖点阵仍在。 |
| [a15-s1-all-clear-editorial-1100x800.png](a15-s1-all-clear-editorial-1100x800.png) | S1，坞滚动到最左，`scrollLeft=0`。 | 脚注动作保留，「下一步」右半在视口外。 | 坞滚动区宽 1240px，视口内宽 1100px；① 两个脚注动作与② 两组带对象的「重试」均在左侧可见、各占一行。③④ 纯说明元信息不显示；「下一步」右侧在视口外。Nuxt DevTools 浮标叠在③ 格底部动作上。 |

S1 元信息行宽度实测（CSS px）。余量为元信息行右边缘减最右可见子项右边缘；三档均实测到四格的 `scrollWidth = clientWidth`。1920×1080 本轮仅重测 DOM，不覆盖旧图。

| 视口 | 每格 `scrollWidth / clientWidth` | ① 文章余量 | ② 打标余量 | ③ 版块余量 | ④ 日报余量 |
| --- | --- | ---: | ---: | ---: | ---: |
| 1440×900 | 265 / 265 | 21.58 | 80.50 | 81.56 | 110.91 |
| 1920×1080 | 385 / 385 | 119.58 | 112.50 | 201.56 | 230.91 |
| 1240×800 | 215 / 215 | 39.28 | 30.50 | 31.56 | 60.91 |

#### 补充重拍（② 脚注保留「失败」）

- [1440×900](a1-s1-all-clear-editorial-1440x900.png)：② 格「4 篇打标失败 · 重试 · 1 个标签向量失败 · 重试」在同一行。
- [1240×800](a1-s1-all-clear-editorial-1240x800.png)：② 格「4 篇打标失败 · 重试 · 1 个向量失败 · 重试」在同一行。
- [1100×800](a15-s1-all-clear-editorial-1100x800.png)：② 格同 1240 的两组脚注在同一行；坞停在最左，「下一步」右侧在视口外。

② 格元信息行余量为行右边缘到最右可见子项右边缘的距离（CSS px）：

| 视口 | scrollWidth / clientWidth | 右侧余量 |
| --- | --- | ---: |
| 1920×1080 | 385 / 385 | 112.50 |
| 1440×900 | 265 / 265 | 36.50 |
| 1240×800 | 215 / 215 | 8.50 |
| 1100×800 | 215 / 215 | 8.50 |

四档两组脚注的顶部坐标分别相同，均为单行；1920 档显示完整「终态失败」。
