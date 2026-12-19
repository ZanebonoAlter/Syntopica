<p align="center">
  <img src="img/readme/brand-mark.png" width="96" alt="Syntopica">
</p>

<h1 align="center">Syntopica</h1>

<p align="center">
  <strong>在信息洪流里，只追你关心的那几条线。</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GPL-3.0"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Docker%20%7C%20Linux-lightgrey" alt="Windows / Docker / Linux">
  <img src="https://img.shields.io/badge/AI-local%20or%20API-teal" alt="本地模型或 API">
  <a href="https://github.com/ZanebonoAlter/Syntopica/releases/latest"><img src="https://img.shields.io/github/downloads/ZanebonoAlter/Syntopica/total" alt="下载量"></a>
</p>

<p align="center">
  <a href="http://zanebono.top/">在线 Demo</a> ·
  <a href="https://www.bilibili.com/video/BV1T8U5zfE6i/">视频演示（2:57）</a> ·
  <a href="https://github.com/ZanebonoAlter/Syntopica/releases/latest">下载 Windows 版</a> ·
  <a href="https://sspai.com/post/119655">设计理念</a> ·
  <a href="docs/reference/architecture/map.md">文档</a>
</p>

<p align="center">
  <img src="img/readme/home-map.png" width="100%" alt="Syntopica 首页「脉络地图」：订阅源 → 抓取码头 → 打标车间 → 向量炉 → 标签库 → 日报 → 叙事工坊，一条线看到底">
</p>

Syntopica 是一个单用户的 AI 信息工作台：把 RSS、RSSHub 和网页收进来，让 AI 给每篇文章打标签，再由你用「板块 → 泳道 → 日报」把注意力一步步收窄。

> 不回答“今天又多了几篇”，只回答：我关注的这条线，今天走到哪了。

## 为什么做

信息源筛过一轮之后，剩下的仍然读不完。传统阅读器靠关键字和正则过滤，热榜工具要写提示词、追热点——两者都没解决同一个问题：**我关心的其实只有几个方向，却每天要在几千篇文章里找它们。**

所以 Syntopica 的做法是：

- 让 AI 只干它擅长的那件小事——给文章打标签，消费级电脑上的小模型就能跑；
- 把“关心什么”交还给人，用板块和泳道表达，而不是写提示词；
- 保留传统三栏阅读：AI 会出错，重要的事永远能回原文核对。

一句话概括设计哲学：**人不知道自己想要什么，但可以通过引导知道自己想要什么。**

## 核心三件事

### 1. 板块：文章自动归位

你定几个方向，给每个方向配一组标签，之后的文章按「标签命中 + 向量相似度 + 规则」自动归位——全程本地计算，不调用 LLM。

<p align="center">
  <img src="img/readme/radar.png" width="100%" alt="叙事工坊：各板块今天动了多少、3 日变化和最新日报">
</p>

<details>
<summary>板块是什么</summary>

板块是你给“我关心的方向”起的名字，比如国内新闻、开发者工具、美伊关系。创建板块时给它一组构成标签；新文章按标签命中、向量相似度和规则自动入板块，点标签能看到匹配证据。边界不合适时用「板块体检」修正，扩充建议由人确认。

详见 [版块 / 标签](docs/reference/flow/semantic-board.md)。

</details>

### 2. 泳道：把跨天的线索归成一条

想只看“最近的模型发布新闻”时，就给它起个名字——这条线就是泳道。选定之后，每天相关的新闻都会被吸进来。

<p align="center">
  <img src="img/readme/board-matrix.png" width="100%" alt="板块态势：行是泳道、列是日期、格子是当天线索数">
</p>

<details>
<summary>泳道是什么</summary>

泳道是板块里更细的一条线，比如 Agent 板块下的「LLM 发布新闻」「Agent 工具协作生态」。它来自日报里被采纳话题的聚类，是跨日期事件的集合；选定之后，每天相关标签的新闻都会被吸进这条泳道，日报和矩阵都优先展示它。

详见 [话题 / 图谱](docs/reference/flow/topic-graph.md)。

</details>

### 3. 日报：每天只读这一份

日报先给你关心泳道的进展，再兜住当天热门；读到值得记住的线索就「标为关键」，确认后它会挂到泳道的时间轴上。

<p align="center">
  <img src="img/readme/daily-report.png" width="100%" alt="日报：今日重点、关心的话题、其他动态，线索可标为关键">
</p>

<p align="center">
  <img src="img/readme/key-events.png" width="100%" alt="关键事件：人工确认的事件挂在泳道 × 日期轴上">
</p>

<details>
<summary>日报是什么</summary>

日报按「关心的话题」和「其他动态」分区。线索可以「标为关键」，AI 会给确认建议，但确认由人做；确认后的关键事件进入关键事件图，回看一条线怎么走到今天。缺报的日期可以在管线状态里补。

详见 [日报](docs/reference/flow/daily-report.md)。

</details>

## 装起来

### Windows（推荐）

1. 到 [Releases](https://github.com/ZanebonoAlter/Syntopica/releases/latest) 下载 `syntopica-desktop-s0-windows-x64.zip`（约 150 MB）
2. 解压（建议先右键 zip → 属性 → 解除锁定，包未做代码签名）
3. 双击 `Syntopica.exe`

不需要 Docker，也不需要另装数据库：包里内嵌 PostgreSQL + pgvector，首次启动会用 10–30 秒准备本地数据库，然后在窗口里直接打开。数据放在 `%LOCALAPPDATA%\Syntopica\`。系统需要 WebView2（Win11 自带，缺失时程序会提示安装）。

### Docker（可选，适合服务器）

```bash
docker compose --project-directory . -f deploy/compose/docker-compose.yml up -d
```

访问 `http://localhost:5100`。默认拉取已发布镜像（`TAG` 见 `.env.example`）；要跑最新源码需先 `cd backend-go && CGO_ENABLED=0 go build -o syntopica ./cmd/server`，再 `up --build -d`。交互式引导脚本 `bash deploy/init.sh`（Windows：`.\deploy\init.ps1`）也能用，但它默认端口是 5000。

### 源码运行

```bash
docker compose -f docker-compose.pg.yml up -d
cd backend-go && go run cmd/server/main.go     # API http://localhost:5100/api
cd front && pnpm install && pnpm dev           # http://localhost:3000
```

### 必须配的 AI

**一个文本模型 + 一个 Embedding 模型**，任何 OpenAI 兼容服务都行（Ollama、llama.cpp 或远程 API）。在「设置 → AI 配置」里按「供应商 → 模型」添加，再用「能力路由」把任务指向模型。

最小可用只需绑两条路由：

| 能力路由 | 干什么 | 不配的后果 |
| --- | --- | --- |
| 主题提取 | 给文章打标签 | 文章能进库，但不分析 |
| 向量嵌入 | 给标签和文章打向量 | 语义匹配失效，出不了日报 |

其余路由（文章总结、日报润色、页边注问答、订阅源发现、AI 生成检测、数据增强）按需再配。

本地模型示例（Ollama）：

```bash
ollama pull qwen3:8b
ollama pull nomic-embed-text
ollama serve
```

llama.cpp 的 `llama-server` 命令、Docker 内访问宿主与显存参考见 [部署指南 · 本地 AI 推理](docs/reference/deployment.md#本地-ai-推理llamacpp)。完整配置项见 [配置说明](docs/reference/configuration.md)，环境变量没有必填项。

### 可选组件

| 组件 | 解决什么 | 不装的影响 |
| --- | --- | --- |
| RSSHub | 订阅源发现（目录同步、推荐）与 RSSHub 路由 | 发现功能不可用，普通 RSS 不受影响 |
| Firecrawl | 正文抓取兜底（默认进程内抽取） | 仅 SPA 页面抓不到正文 |
| 博查 / DeepSeek 联网搜索 | 数据增强的真实检索 / 日报页边注问答 | 对应功能降级，不阻断 |
| Comtrade / FRED key | 研究数据源中两源需要 key | 该两源停用，其余匿名可用 |

## 还有这些

| 功能 | 一句话 |
| --- | --- |
| 阅读工作台 | 传统三栏，原文 / 抓取正文 / AI 整理稿三种视图，收藏夹、关注标签、翻译 |
| 全文搜索 | 关键词 + 语义 + LLM 扩展，带命中原因 |
| 研究工作台 | 先发现信号（只存候选），再按预算深入研究，接七个公开数据源（alpha） |
| 板块体检 | 磁铁 / 短名 / 方向不符三类问题分诊，扩充建议均需人工确认 |
| 订阅源发现 | 按阅读行为生成兴趣画像，从 RSSHub 目录给带理由的推荐 |
| 运行状态 | 定时任务、队列、AI 健康门与降级观测、站内通知 |

## 边界

- 单用户、无认证，默认只放本机或可信内网。
- PostgreSQL + pgvector 是硬依赖；抓取、Embedding 和模型调用都要资源。
- 冷启动要积累文章；AI 管线有等待时间，日报可补，队列未清空时不能手动生成。
- AI 生成判定、板块体检评语、关键事件建议都是模型判断，可能错，重要结论回原文。
- 研究数据源是 alpha；价格只有 Yahoo/FRED，事件只有 GDELT 热度，不是事实核查。

## 技术栈

- **前端**：Nuxt 4、Vue 3、TypeScript、Pinia、Tailwind CSS v4
- **后端**：Go、Gin、GORM；PostgreSQL + pgvector
- **AI**：OpenAI 兼容 / Ollama / llama.cpp；供应商 → 模型两层，9 条能力路由与降级观测
- **桌面**：Tauri 2 壳 + 内嵌 PostgreSQL 的本地模式
- **可选服务**：RSSHub、Firecrawl、联网搜索 API；OpenTelemetry 观测

## 文档

- [架构与业务域地图](docs/reference/architecture/map.md)
- [业务流程文档](docs/reference/flow/)
- [部署指南](docs/reference/deployment.md)（含桌面壳、llama.cpp 本地推理与显存参考）
- [配置说明](docs/reference/configuration.md)
- [API 索引](docs/reference/api/_index.md) · [数据库文档](docs/reference/database/_index.md)
- [代码规范](docs/reference/standard/)

## 贡献

欢迎通过 Issue 描述真实使用场景、信息源兼容问题、错误归类或可复现缺陷。提交代码前请阅读根目录以及 `front/`、`backend-go/` 下的 `AGENTS.md`。

## License

[GNU General Public License v3.0](LICENSE)
