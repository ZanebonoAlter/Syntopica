# 配置指南

Syntopica 使用分层配置系统：后端 YAML 配置文件、覆盖文件值的环境变量，以及 Nuxt 运行时配置。AI 相关设置（LLM、Firecrawl、Digest）存储在数据库中，通过 Web UI 配置。

## 环境变量

### 后端（Go）

以下环境变量会覆盖 `backend-go/configs/config.yaml` 中的值，或为只有环境变量一途的进程开关（如 `DEMO_READ_ONLY` / `COMPRESS_MIN_BYTES` / `FINGENIUS_API_KEY`）。未设置时使用配置文件默认值或代码默认值。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `SERVER_PORT` | 否 | `"5100"` | 后端 HTTP 监听端口（避开 Windows 5000 端口 WSD/svchost 保留段冲突；该冲突为 Windows 特有，其他平台沿用同一默认值以保持跨平台统一） |
| `SERVER_LISTEN_ADDR` | 否 | *(未设置，等效 `:<SERVER_PORT>`)* | 完整监听地址 `host:port`，设置时**优先于 `SERVER_PORT`**（后者被忽略）。端口写 `0` = 由系统分配，实际端口只能从 stdout 的 `listening` 事件读（`{"event":"listening","port":N}`）——桌面壳本地模式用 `127.0.0.1:0` 走的就是这条。**服务器装法不要设**：设了就只监该地址，不再监听全接口 |
| `SERVER_MODE` | 否 | `"debug"` | Gin 模式：`"debug"`、`"release"` 或 `"test"` |
| `DATABASE_DRIVER` | 否 | `"postgres"` | 数据库驱动，主分支仅支持 `"postgres"` |
| `DATABASE_DSN` | 否 | `"host=127.0.0.1 user=postgres password=postgres dbname=syntopica port=5432 sslmode=disable TimeZone=Asia/Shanghai"` | PostgreSQL 连接字符串；显式设置时优先于包内库 |
| `DATABASE_MODE` | 否 | `"auto"` | 库来源：`auto` / `embedded` / `external`（详见下方「包内自带数据库」） |
| `SYNTOPICA_DATA_DIR` | 否 | Windows `%LOCALAPPDATA%\Syntopica`；其他 `~/.syntopica` | 本地数据根：`pgdata/`、`logs/`、`pgpass` |
| `SYNTOPICA_PG_BIN` | 否 | `<服务端 exe 所在目录>/pgsql/bin` | 包内 PostgreSQL 的 `bin` 目录 |
| `CORS_ORIGINS` | 否 | `"http://localhost:3000,http://localhost:3000"` | 逗号分隔的允许 CORS 来源列表（首尾空白会被裁剪）。**精确匹配**（`middleware/cors.go` 逐条比对，无通配回退）：跨 origin 部署时须逐个列出浏览器地址栏里的 origin；同源部署（前端由后端同源托管或反代提供）下不参与。见[部署指南](deployment.md)「多机 / 远程访问」节。 |
| `MIGRATIONS_ALLOW_DESTRUCTIVE` | 否 | *(未设置)* | 仅设为 `"1"` 时启用破坏性数据库迁移（含 `TRUNCATE`/`DROP` 的历史数据清理迁移）。**生产环境绝不设置**；dev/本地开发设 `"1"` 以执行历史数据清理。见 [部署指南](deployment.md#破坏性迁移开关)。 |
| `DEMO_READ_ONLY` | 否 | *(未设置)* | 公开只读 demo 开关，**仅裸 `1` 生效**（`middleware.IsDemoReadOnly()` 去空白后比较，但 `cmd/server/main.go` 用原值比较——写成 ` 1 ` 会出现「API 只读已生效、后台调度却照常启动」的半开状态）。置 `1` 时：① `/api` 挂 `middleware.ReadOnly()`——放行 OPTIONS 与 GET，其余方法 405 `read-only demo`，两个 merge-preview SSE GET 流也拦；② 不注册 `/ws`；③ 整个 `StartRuntime()` 跳过（无调度器、无启动自愈/序列对齐/孤儿收敛，保证演示快照零写入）。见[部署指南](deployment.md)「公开只读 Demo」与 `demo/docker-compose.demo.yml`（`DEMO_READ_ONLY: "1"`） |
| `SYNTOPICA_PARENT_PID` | 否 | *(未设置 = 不监视)* | 要监视的父进程号，必须是正整数。设置后每秒比较自身父进程号，一旦不一致即触发优雅关停（stdout 的 `shutdown` 事件 `reason` 为 `parent-exited`）。桌面壳 spawn sidecar 时自动注入壳的 pid，壳被强杀后 sidecar 数秒内自尽。非整数或 ≤0 记一条 Warn 后忽略。**服务器装法不要设**——nohup / setsid / systemd / 容器拉起时父进程先退是常态，设了会被误杀 |
| `TRACE_SAMPLE_RATIO` | 否 | `0.05` | OTel root span 采样比例（`ParentBased(TraceIDRatioBased)`）。`1.0`=全采；`<1.0` 按比例降采样；被采 root 的所有子 span（DB/出站 HTTP/业务）完整保留。非法值（不可解析或超出 0.0–1.0）回退默认 `0.05` 并打 warn。全采样下 otel_spans 日增 ~82 万行/600MB，故默认低采样；排障时临时设 `1.0` 重启即可恢复全采。 |
| `TRACE_RETENTION_DAYS` | 否 | `3` | `otel_spans` 保留天数（清理作业按此值算删除阈值，不再硬编码）。上限 **30**：`≤0` 或 `>30` 会被收敛（`≤0 → 3`、`>30 → 30`）并打一行 warn，不静默采纳。每多保留一天约多 90MB heap——这张表在 SD 卡上，别拿它当长期归档；另作长期分析请落到别的存储。见 [standard/backend/storage-io.md](standard/backend/storage-io.md)。 |
| `TRACE_INSTRUMENT_GORM` | 否 | *(未设置，等效启用)* | 设为 `"0"` 关闭 GORM DB 操作自动埋点（自写 `GORMTracePlugin`）。非 `"0"` 均视为启用。 |
| `TRACE_INSTRUMENT_HTTP` | 否 | *(未设置，等效启用)* | 设为 `"0"` 关闭出站 HTTP 自动埋点（`httpclient` 工厂的 otelhttp 包装）。非 `"0"` 均视为启用。 |
| `STORAGE_ICON_DIR` | 否 | `"data/icons"` | feed 图标本地化存储根目录（实际文件在 `feeds/` 子目录），由后端 `/icons` 静态路由对外服务 |
| `IMAGE_CACHE_MAX_MB` | 否 | `256` | 图片代理（`GET /api/image-proxy`）磁盘缓存总量上限（MB，整数）。超限按最近访问时间（mtime）从旧淘汰到 90% 水位；`"0"` 禁用缓存（每次回源）；负数/非法值回落默认。缓存目录固定 `data/image-cache/`（URL SHA-256 命名），**整目录删除即可热清缓存**（图床内容变更需强一致时），下次访问自动重建。 |
| `COMPRESS_MIN_BYTES` | 否 | `1024`（1 KiB） | 响应体 gzip 压缩的最小阈值（字节，整数）：小于该值的响应保持 identity（gzip 帧开销超过收益）。压缩在应用进程内做内容协商（`middleware.Compress()`，不交给反代）：每响应写 `Vary: Accept-Encoding`，跳过已压缩媒体类型/已带 `Content-Encoding` 的响应/WebSocket 升级/Range 请求/两个 merge-preview SSE 流。`0` = 全部压缩；负数/非法值回落默认 |
| `BOCHA_API_KEY` | 否 | *(空)* | **部署兜底**——博查 key 首选在设置界面「博查搜索」配（存 `ai_settings` 表，动态生效）。此 env 仅用于无界面/CI/容器部署，与 `configs/config.yaml` 的 `bocha.api_key` 同为兜底（优先级：界面 DB > env > config.yaml）。全空→`web_search` 降级 Noop（返回错误 JSON，agent 自降级、不阻断） |
| `BOCHA_ENDPOINT` | 否 | `"https://api.bochaai.com/v1/web-search"` | 博查通搜 endpoint（原始网页结果模式）的**兜底**值；界面可覆盖。仅在需要切换 endpoint（如代理/镜像）时设 |
| `COMTRADE_API_KEY` | 否 | *(空)* | UN Comtrade 订阅 key 的**兜底**（研究数据源域，change integrate-research-data-sources）。**首选在设置界面「研究数据源」配**（存 `ai_settings` 表 `comtrade_config`，动态生效免重启，同博查语义）；优先级：界面 DB > env > `configs/config.yaml` `comtrade.api_key`。全空→`un_comtrade` 源在目录中 disabled 且取数报「配置缺失」型 SOURCE_UNAVAILABLE（消息指向配置项），其余三源（EIA/JODI/WDI）匿名可用不受影响。key 获取：comtradedeveloper.un.org 订阅 Free APIs 产品（详见下方「研究数据源」节） |
| `FINGENIUS_API_KEY` | 否 | *(空)* | FinGenius 个股辩论服务的凭据（可选外部服务：分析员输出 `sectors[].symbols` 后由用户手动触发，6 角色 agent 多轮辩论 + 投票，结果经 `data_enrichment.debate_distill` 提炼存入 `stock_debate_result`）；非空时以 `Authorization: Bearer <key>` 发给 `FINGENIUS_BASE_URL`（默认 `http://localhost:8000`）。**仅环境变量可配**（`configs/config.yaml` 无对应键）；留空 = 不带鉴权头。辩论失败不阻塞循环 B 主流程（non-fatal，见 [flow/data-enrichment.md](flow/data-enrichment.md) §FinGenius 可选辩论） |
| `FRED_API_KEY` | 否 | *(空)* | FRED API key 的**兜底**（研究数据源域，change add-fast-frequency-datasources，同 Comtrade 动态链）。**首选在设置界面「研究数据源」配**（存 `ai_settings` 表 `fred_config`，动态生效免重启）；优先级：界面 DB > env > `configs/config.yaml` `fred.api_key`。全空→`fred` 源在目录中 disabled 且取数报「配置缺失」型 SOURCE_UNAVAILABLE，其余六源匿名可用不受影响。key 获取：stlouisfed.org 免费注册（1 分钟，详见下方「研究数据源」节） |

### 演示数据导出（dump-sanitizer CLI）

以下变量只对 `backend-go/cmd/dump-sanitizer`（脱敏导出 `demo/seed/seed.sql` 的命令行工具）生效，后端服务进程不读。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `RSSHUB_REWRITE` | 否 | `"rsshub.app=rsshub.app"` | RSSHub **源主机改写规则**，形如 `源host=目标host`：导出时命中 `源host` 的文章链接改写到 `目标host`（scheme 固定 `https`），避免演示数据泄漏自托管实例地址；非 URL / 主机不匹配原样保留。默认值等于「不改写」。仅影响导出产物，不影响运行期抓取。`scripts/deploy/sync-demo-weekly.sh` 优先取同名环境变量，其次读 `demo/seed/.rsshub-rewrite` 首行（gitignore，不入库），两者皆无时 fail-closed 中止导出（除非显式 `ALLOW_NO_RSSHUB_REWRITE=1`） |

### 桌面壳（desktop shell）

桌面壳有两种模式：**远程模式**（默认）窗口装载服务端已托管的 SPA（同源 `/api`），不启动本地后端；**本地模式**（`--local`）由壳自己 spawn 一个 Go 服务端二进制（sidecar），等它就绪后再导航到本机随机端口。模式只决定壳怎么拿页面，前端零改动。

模式解析顺序（`desktop/shell/src/config.rs:resolve`）：

| 优先级 | 来源 | 结果 |
| --- | --- | --- |
| 1 | `--server-url http://host:5100/`（或 `--server-url=...`） | 远程模式——显式地址最高优先，同时给了 `--local` 也走远程 |
| 2 | `--local` 或 `SYNTOPICA_LOCAL=1` | 本地模式 |
| 3 | `SYNTOPICA_SERVER_URL` > 本地配置 > 默认 `http://127.0.0.1:5100/` | 远程模式（地址优先级见下表） |

`SYNTOPICA_LOCAL` 只认裸 `1`，其他值视为未设置。

**远程模式的地址优先级**（即上表第 3 级展开）：

| 来源 | 形式 | 说明 |
|---|---|---|
| 启动参数 | `--server-url http://host:5100/` 或 `--server-url=...` | 最高优先级；非法值（无 scheme / 非 http(s)）会被忽略并落到下一级 |
| 环境变量 | `SYNTOPICA_SERVER_URL` | 同上语义 |
| 本地配置 | Windows `%LOCALAPPDATA%\Syntopica\shell.json`；Linux/macOS `~/.syntopica/shell.json`（字段 `server_url`） | 由失败页「修改地址」写入（临时文件 + rename 原子写）；文件损坏时回退默认且不覆写 |
| 默认值 | `http://127.0.0.1:5100/` | 全部缺省时使用 |

**本地模式的参数与环境变量**：

| 变量 | 必填 | 缺省 | 说明 |
| --- | --- | --- | --- |
| `--local`（参数）/ `SYNTOPICA_LOCAL=1` | 是（二选一） | — | 进入本地模式；显式 `--server-url` 在场时不生效 |
| `SYNTOPICA_SIDECAR_BIN` | 否 | 壳可执行文件同目录的 `syntopica-server` | sidecar 二进制路径。开发态（`cargo run`）下「壳同目录」是 `target/debug/`，实际用都要显式给 |
| `SYNTOPICA_SIDECAR_CWD` | 否 | 二进制所在目录 | sidecar 的工作目录。服务端的 `configs/`、`frontend/`、`logs/` 全是 cwd 相对路径，给错就找不到配置与静态页（仓库里对应 `backend-go/`） |

壳 spawn 时固定注入 `SERVER_LISTEN_ADDR=127.0.0.1:0`、`SYNTOPICA_PARENT_PID=<壳 pid>` 与边车工作目录，其余环境原样继承；**桌面端不再注入 `DATABASE_DSN`**（包内库由边车自己管）；sidecar 跑在独立进程组里，壳按行解析它的 stdout 事件（详见[架构文档](architecture/runtime.md)「先看启动主线」）。本地模式**不写** `shell.json`——失败页的「修改地址」在本地模式下被拒绝并提示（模式切换属首启页切片）。

编译与运行方式、已知限制见 [deployment.md](deployment.md)「桌面壳」与 [`desktop/README.md`](../../desktop/README.md)「本地壳」。

### 前端（Nuxt）

通过 `nuxt.config.ts` 的 `runtimeConfig` 设置，可用环境变量覆盖。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `NUXT_PUBLIC_API_BASE` | 否 | `"http://localhost:5100/api"` | 暴露给浏览器的 API 基础 URL。语义随运行形态不同：**dev 模式启动时读取**（改完要重启 dev server）；**静态产物**（`pnpm generate` / 镜像构建）在**构建期内联**，部署后再设同名环境变量无效。绝对地址用于「浏览器直连后端」（后端 CORS 白名单须放行前端 origin）；相对路径 `/api` 用于同源部署（前端由后端同源托管或反代提供，无跨域）。见[部署指南](deployment.md)「前端服务的三种形态」节。 |

### Docker Compose

以下变量由 Docker Compose 文件使用，Docker 外部无效。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `PORT` | 否 | `"5100"` | 应用容器（前端页面 + API + WebSocket + 图标同源）映射到宿主机的端口；demo 栈默认 `5080` |
| `POSTGRES_DB` | 否 | `"syntopica"` | PostgreSQL 数据库名 |
| `POSTGRES_USER` | 否 | `"postgres"` | PostgreSQL 用户名 |
| `POSTGRES_PASSWORD` | 否 | `"postgres"` | PostgreSQL 密码 |
| `POSTGRES_PORT` | 否 | `"5432"` | PostgreSQL 容器映射到宿主机的端口 |
| `TZ` | 否 | `"Asia/Shanghai"` | PostgreSQL 容器时区 |
| `GOPROXY` | 否 | *(空)* | 后端构建时的 Go 模块代理 |
| `GOSUMDB` | 否 | *(空)* | 后端构建时的 Go 校验数据库 |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | 否 | *(空)* | 代理设置，传递到构建上下文 |

> 旧版 `.env` 里可能残留 `FRONT_PORT` / `BACKEND_PORT`：两者**已不被任何 compose 文件读取**（前端不再有独立容器，后端端口改用 `PORT`），留着无害但会被误认为生效。

### Docker Compose（Firecrawl）

以下变量由 `deploy/compose/docker-compose.firecrawl.yml` 使用，仅在启动 Firecrawl 服务时有效。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `FIRECRAWL_PORT` | 否 | `"3002"` | Firecrawl API 映射到宿主机的端口 |
| `FIRECRAWL_REDIS_PORT` | 否 | `"6380"` | Firecrawl Redis 映射到宿主机的端口（避免与本地 Redis 冲突） |

> **注意**：Firecrawl 的 API URL 和 API Key 通过 Web UI 配置（存储在 `ai_settings` 表），而非环境变量。自部署时 API URL 默认为 `http://firecrawl:3002`（容器间通信）或 `http://localhost:3002`（宿主机访问）。

> **Firecrawl 现为可选兜底**：文章正文抓取默认走进程内 readability（纯 Go，零外部依赖）。仅当 readability 提取不到合格正文（SPA 站点）时才降级调用 Firecrawl。Firecrawl 服务可随时关闭而不影响 SSR 站点的正文抓取。

## 配置文件格式

后端从 `backend-go/configs/config.yaml` 读取 YAML 配置文件，通过 Viper 在启动时加载。默认配置即为 PostgreSQL 连接，即使没有配置文件也能正常工作。

> **注意：主分支仅支持 PostgreSQL 数据库驱动。SQLite 支持仅在 `sqlite` 分支可用。**

```yaml
server:
  port: "5100"
  mode: "debug"           # debug | release | test

database:
  driver: "postgres"
  dsn: "host=127.0.0.1 user=postgres password=postgres dbname=syntopica port=5432 sslmode=disable TimeZone=Asia/Shanghai"
  postgres:
    max_idle_conns: 25
    max_open_conns: 40
    conn_max_lifetime_minutes: 60
    conn_max_idle_time_minutes: 10
```

### 主要配置段

- **server** — 控制 HTTP 服务器端口和 Gin 运行模式。`release` 模式下 Gin 会抑制调试输出。
- **database** — 配置持久化层。`driver` 字段始终为 `"postgres"`。PostgreSQL 有独立的连接池调优参数（`max_open_conns` 40 / `max_idle_conns` 25，2026-11-19 起：雷达总览等聚合端点会并发取多个版块的数据，池子过小会让请求排队等连接——表现为「接口慢」而不是「查询慢」；`max_idle_conns` 需接近 `max_open_conns`，否则突发并发后连接被销毁、下次突发要重新握手）。
- **cors** — 跨域请求的允许来源、HTTP 方法和请求头。来源是列表形式；通过 `CORS_ORIGINS` 环境变量覆盖时，解析为逗号分隔的字符串。
- **entity_subject** — 全局实体主体归一身份层开关（`entity_subject.mode`，normalize-event-subject-entities）。**默认 `off`**（2026-11-10 决策：影子实验结束，实体层不接入事件线判定；避免实体注册表只增不减成为黑洞。代码与数据都保留，可通过配置切到 `shadow` 继续跑实验态）。本轮只实现 `off` / `shadow`，`active` **显式报错拒绝**。详见下方「实体主体归一（`entity_subject.mode`）」。

### 实体主体归一（`entity_subject.mode`）

事件标签的主体提及可以被归一到一套**全局稳定实体 ID**（`entity_registry` / `entity_mentions` / `entity_aux_links` 三表，见 [`database/tables/entity-subjects.md`](database/tables/entity-subjects.md)）。本开关控制这条链是否跑、写到哪：

| 模式 | 行为 | 部署后可见行为变化 |
| --- | --- | --- |
| `off`（默认） | 第一轮提示与 schema 与调用数**逐字不变**（不发 `subject_desc` 字段）；零二轮模型调用；零实体层写入；**不写** `topic_tags.metadata.entity_subject` 键 | **零变化**（= 上线前行为） |
| `shadow`（实验态） | 第一轮同一次调用额外产出主体原文与**稳定短身份说明**（零新增调用）；写入**限定三处**：实体层三表、正常 AI 审计（`ai_call_logs`）、`topic_tags.metadata.entity_subject` 独立惰性键 | 标签、事件线、日报、话题与界面可见字段全部不变；新字段当前**无读路径** |
| `active` | **本期未实现**：服务层返回明确错误（`entity_subject.mode=active 本期未实现…不会静默按 shadow 执行`），不静默降级为影子态 | 该链每次被调用时报错日志并跳过（启动阶段不校验、不阻断）；生产启用待有界评测达标后另开 change |

开启影子态（只改部署配置，不改代码）：

```yaml
entity_subject:
  mode: "shadow"   # off（默认）| shadow（实验态）| active（本期拒绝）
```

- 非法的 `entity_subject.mode` 值（如 `on`、`enable`）按 `off` 处理**并返回带原始值的错误**：错误写 error 日志后跳过该次归一，不会静默当 `shadow` 跑；
- **`shadow` 的延迟代价（同步执行，无异步）**：归一在打标管线内**同步**执行（`article_tagger.go:persistArticleTags` 的 event 分支直接调 `EntitySubjectHook`，**无 goroutine、无排队**），因此单篇打标耗时会叠加归一时长：**单个 event 标签最坏有界 ≤5 分钟**（`DefaultResolverConfig.TotalTimeout`；闸门等待 120s、单次模型调用 60s 各另有上限），**3 个 event 标签的文章最坏约 15 分钟**；且全局单键会话闸门（`entity_gate`）**串行**，吞吐 ≈ 1/闸内时长。**默认是 off，所以这段延迟默认不生效**；切到 `shadow` 才会生效——本地小模型（如 Qwen3.5-4B）单次二判可达数十秒，吞吐会明显下降；需要放开吞吐时保持 `entity_subject.mode` 为 `off`，或后续 change 做成异步；耗时数字是本期明确代价（design Risks），不承诺高并发；
- 回滚 = 配置改回 `off`（本就是默认）：归一链立即停写（存量数据全程零改动，三张实体表可整层删除，不被任何既有表引用）；
- 零改动不变量与写入边界见 `flow/topic-graph.md` 红线 13/14/15、`flow/semantic-board.md`、`flow/ai-summary.md`、`flow/daily-report.md` 对应红线；
- 评测入口 `cmd/entity-resolve-eval` **不受本开关控制**：它走显式影子路径、不写标签业务表，且需单独的真实模型额度授权。

## 必填与可选设置

所有设置都有默认值。应用程序无需任何配置文件或环境变量即可启动，使用 PostgreSQL 的合理默认值。

没有环境变量缺失会导致启动失败。配置加载代码（`config.go` 中的 `applyEnvOverrides`）仅当环境值非空时才覆盖，否则使用 YAML 文件或代码默认值。

唯一会导致启动失败的场景是数据库 DSN 无效或不可达 — `main.go` 中的 `database.InitDB` 调用会 `log.Fatalf`。

## 默认值

### 后端默认值

| 设置 | 默认值 | 来源 |
|---|---|---|
| Server port | `"5100"` | `viper.SetDefault` in `config.go` |
| Server mode | `"debug"` | `viper.SetDefault` in `config.go` |
| Database driver | `"postgres"` | `viper.SetDefault` in `config.go` |
| Database DSN | `"host=127.0.0.1 user=postgres password=postgres dbname=syntopica port=5432 sslmode=disable TimeZone=Asia/Shanghai"` | `viper.SetDefault` in `config.go` |
| Postgres max idle conns | `5` | `viper.SetDefault` in `config.go` |
| Postgres max open conns | `25` | `viper.SetDefault` in `config.go` |
| Postgres conn max lifetime | `60` min | `viper.SetDefault` in `config.go` |
| Postgres conn max idle time | `10` min | `viper.SetDefault` in `config.go` |
| CORS origins | `localhost:3000`, `localhost:3000` | `viper.SetDefault` in `config.go` |
| CORS methods | `GET, POST, PUT, DELETE, OPTIONS` | `viper.SetDefault` in `config.go` |
| CORS headers | `Content-Type, Authorization` | `viper.SetDefault` in `config.go` |
| Tracing enabled | `true` | `tracing.DefaultConfig()` |
| Tracing retention | `7` days | `tracing.DefaultConfig()` |
| Tracing sample ratio | `0.05` | `viper.SetDefault("tracing.sample_ratio")` in `config.go`（optimize-pg-storage：全采样日产 82 万 span/600MB，降为 0.05） |
| Tracing instrument GORM | `true` | `tracing.DefaultConfig()` / viper `tracing.instrument_gorm` |
| Tracing instrument HTTP | `true` | `tracing.DefaultConfig()` / viper `tracing.instrument_http` |
| Image cache max MB | `256`（`IMAGE_CACHE_MAX_MB` env） | `imageproxy.maxBytesFromEnv`（目录固定 `data/image-cache/`） |
| Entity subject mode | `"off"` | `viper.SetDefault("entity_subject.mode", "off")` in `config.go`，`configs/config.yaml` 的 `entity_subject.mode` 可覆盖（2026-11-10 决策：影子实验后默认关闭，实体层不接入事件线判定；`shadow` = 实验态，需显式配置开启；`active` 本期显式拒绝） |

订阅源归板率接口 `GET /api/feeds/board-hit-stats` 的进程内缓存由 `internal/reader/handler/feed_board_stats_handler.go` 的常量 `boardHitStatsCacheTTL` 固定为 10 分钟，无配置项。按窗口独立缓存；同一窗口并发未命中由 `singleflight` 合并成一次查询，查询出错不缓存。

### 前端默认值

| 设置 | 默认值 | 来源 |
|---|---|---|
| Public API base | `"http://localhost:5100/api"` | `nuxt.config.ts` |
| dev server host | `"0.0.0.0"` | `nuxt.config.ts`（修 Windows 下 localhost 只绑 ::1 的问题） |

## 日志

后端日志主干是 slog，`configs/config.yaml` 的 `log` 段：

```yaml
log:
  level: "info"            # debug | info | warn | error
  file:
    enabled: true          # 关闭时退回纯 stdout（脚本与单测依赖此语义）
    path: "logs/app.log"
    max_size_mb: 50        # 单文件上限，超出切分
    max_backups: 30        # 保留份数
    max_age_days: 30       # 保留天数
    compress: true         # 历史文件 gzip
```

通道约定（2026-11-24 `fix-log-stdout-rotation`）：

| 通道 | 去向 | 说明 |
| --- | --- | --- |
| slog（业务主干） | `logs/app.log` | 文件启用时**不再**扇出 stdout |
| Gin 访问 / 恢复日志 | `logs/app.log` | `gin.DefaultWriter` / `DefaultErrorWriter` 复用同一个 lumberjack 实例 |
| zap 桥（embedding / merge 队列） | `logs/app.log` | `NewZapLogger` 与 slog 同通道 |
| 启动横幅 / 进程级崩溃 stderr | `backend-go/nohup.out` | 仅兜底，正常运行时 KB 级 |

- 查看日志：`tail -f backend-go/logs/app.log`
- 临时回到 stdout（唯一进程级日志开关）：启动前 `LOG_CONSOLE=true`
- 调整级别：编辑 `log.level` 后重启后端（配置层不提供环境变量覆盖）
- 背景：改动前 slog / Gin / zap 三路都写 stdout，dev 栈把它重定向到无轮转的 `nohup.out`；2026-11-24 实测长到 756MB / 285 万行，同分区已用 79%。

## 各环境覆盖

### 本地开发

本地开发时默认值开箱即用：

- 后端运行在 `http://localhost:5100`，使用 PostgreSQL 数据库。
- 前端开发服务器（`pnpm dev`，绑 0.0.0.0）运行在 `http://localhost:3000`，API/WS 直连后端 5100。
- 无需配置文件或 `.env` 文件。
- 需要本地运行 PostgreSQL + pgvector，可通过 Docker 启动：

```bash
docker run -d --name rss-postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=syntopica pgvector/pgvector:pg18-trixie
```

### Docker（PostgreSQL + pgvector）— 推荐方式

```bash
docker compose --project-directory . -f deploy/compose/docker-compose.yml up -d
```

启动两个服务：

- **postgres**: PostgreSQL（pgvector:pg18-trixie）端口 5432，数据通过 `./data/` 目录持久化。
- **syntopica**: 应用容器（容器内 5000，宿主映射默认 `${PORT:-5100}`），内部连接 postgres 服务，并同源托管前端静态产物。

启动后：
- 应用（前端页面 + API + WebSocket + 图标）：`http://localhost:5100`
- API 基址：`http://localhost:5100/api`

## 数据库存储的设置（AI 功能）

AI 相关配置不存储在文件或环境变量中 — 通过 Web UI 管理并持久化到 PostgreSQL 的 `ai_settings` 表。后端通过 `aisettings` 包在运行时读取。

| 配置键 | 说明 |
|---|---|
| `summary_config` | 文章摘要 LLM 凭证（base URL、API key、model） |
| `auto_summary_config` | 自动摘要调度器设置（时间范围、模型参数） |
| `firecrawl_config` | Firecrawl 集成设置（启用、API URL、API key、模式、超时、最大内容长度） |
| `open_notebook_config` | Open Notebook digest 导出设置（启用、base URL、API key、model、目标笔记本、prompt 模式、自动发送日报/周报） |
| `rsshub_config` | RSSHub 实例配置（订阅源发现用，见下「订阅源发现」节；`rsshub_base_url` 缺省回落 `http://rsshub.app`） |
| `http_proxy_config` | 全局出站代理配置（**仅外部内容抓取链路**：feed 拉取 / 正文提取 / 文章外链图片；AI 调用等其余出站一律直连，见下「出站代理」节；`http_proxy_url` 空=直连） |
| `daily_report_time` | 日报生成最早时刻（HH:MM 格式，默认 `21:00`）；实际生成还受队列感知门控（双队列清空才出，见下一条） |
| `daily_report_deadline` | 日报兜底强制生成时刻（HH:MM 格式，默认 `23:30`；队列未清空时到点强制出报告；早于 `daily_report_time` 回退默认并告警） |
| `auto_start_models` | 本地模型自动拉起总开关（默认 `false`）：后端启动时，对「探测不通且配了 `start_command`」的 provider 自动执行启动命令拉起本地模型进程。见下「本地模型自动拉起」节 |
| `persistent_topic_match_threshold` | 新 section 锚定已有话题的余弦距离阈值（默认 `0.30`） |
| `persistent_topic_upgrade_threshold` | candidate 允许人工确认所需、同时为管理 UI 可见门槛的连续命中天数（默认 `3`；不会自动转 active） |
| `persistent_topic_candidate_decay_window` | candidate 被注入聚类 prompt 的观察窗口天数（默认 `7`）；仅用于 prompt 卫生过滤，不触发状态变更 |
| `persistent_topic_candidate_prompt_limit` | 每次聚类注入与归属锚定集合的 candidate 数量上限（默认 `20`） |
| `persistent_topic_cluster_threshold` | 历史回刷 complete-link 聚类阈值（默认 `0.28`） |
| `persistent_topic_lane_l1_threshold` | Lane L1 直挂阈值：当天 tag 到 topic **质心**余弦距离 < 此值直接归属该 topic（不调 LLM）。默认 `0.18`（实测把强挂率从首义向量 14% 提到 62%） |
| `persistent_topic_lane_l2_threshold` | Lane L2 弱区上限：距离在 `[l1, l2]` 的 tag 交 LLM 在 top-K 候选上做「留/换/新」三选一。默认 `0.30` |
| `persistent_topic_vacuum_ratio` | 吸尘器判定：topic 近窗口 `strong/(strong+mid)` < 此值则 `is_vacuum=true`，挂到它的 tag 从 L1 降级 L2 交 LLM 裁决。默认 `0.20` |
| `persistent_topic_centroid_window` | 质心计算取最近 N 条 section embedding 做均权平均（滚动均值侧）；section<2 退化首义向量。默认 `30` |
| `persistent_topic_centroid_anchor_weight` | 质心混合的**首义权重** α：`centroid = α·首义 embedding + (1-α)·滚动窗口均值`。默认 `0.5`——质心因此只做有界漂移（移动幅度 ≤ 纯滚动位移的 `1-α`），宽口径话题不会漂成「泛新闻磁铁」。α 为线性混合权重（匹配走 cosine 角度，滚动均值模长收缩，实际锚定效果略强于标称比例）。`0` = 纯滚动（旧行为），`1` = 纯首义（话题冻结）；值域外或解析失败回退默认 `0.5` 并告警。见 `flow/topic-graph.md` §话题质心 |
| `persistent_topic_vacuum_window` | 吸尘器吸引统计窗口（天）：按近 N 天归属该 topic 的 section 统计 strong/mid。默认 `7` |
| `persistent_topic_l2_candidate_k` | L2 LLM prompt 注入的 top-K 候选 topic 数（按质心距离排序）。默认 `5` |
| `lane_recall_top_k` | **泳道优先召回**每条 active 泳道一天最多召回的标签数（lane-first-recall）。默认 `8`（召回量拐点：8→12 只多 22%、8→6 掉 15%）；合法区间 `1..64`，缺失/非法/越界回退默认并记 warn。见 `flow/topic-graph.md`「泳道召回参数」 |
| `lane_recall_max_distance` | 泳道召回的距离上限：标签到泳道锚点（`centroid`，缺则首义 `embedding`）的余弦**距离** `>=` 此值不收。默认 `0.16`（≈90% 精度）；合法区间 `(0,1]`，缺失/非法回退默认并记 warn。**量纲**：标签级距离，不可与 section 级 `persistent_topic_lane_l1_threshold`(0.18) / `l2`(0.30) 混用 |
| `daily_report_section_merge_enabled` | 同日 section 两阶段合并（确定性 <0.20 + 灰区 LLM 仲裁）总开关。默认 `false`（关）——关闭时 section 按lane 管线原始分组落库；开启时合并仍受锚定边界约束（不同 `persistent_topic_id` / 新叙事↔锚定跨界禁止合并）。见 `flow/daily-report.md` 业务约束 12 |
| `persistent_topic_candidate_l1_gate_enabled` | **观察期门禁**：candidate topic 是否享有 L1 直挂资格。默认 `true`（开）——开启时最近话题为 candidate 的近距离 tag（距离 < `lane_l1_threshold`）降级进 L2 band 交 LLM 裁决，阻断「一次性新闻标题 candidate 靠同域 tag 无限续命」；关闭时回退 active/candidate 均可直挂的旧行为（在线回滚用，无需发版）。见 `flow/daily-report.md` 业务约束 14 |
| `daily_report_intra_bucket_enabled` | 泳道内主题分桶总开关（add-intra-lane-theme-bucketing）。默认 `true`——域型泳道的一条过宽 section 会被拆成 2-6 个主题方向；置 `false` 即回滚到「话题 × 天 = 单 section」现状（新列留空不影响读取）。见 `flow/daily-report.md` 业务约束 32 |
| `daily_report_intra_bucket_min_threads` | 分桶触发阈值（线索数，OR 条件的左支）：当日 thread 数 ≥ 此值触发。默认 `6` |
| `daily_report_intra_bucket_min_tags` | 分桶触发阈值（tag 数，OR 条件的右支）：聚类 tag 数 ≥ 此值触发。默认 `10`（叙事型泳道单条 ≤5 tags 永不触发，阈值同时是误伤保护） |
| `daily_report_backfill_budget_minutes` | 日报**缺档补填**整轮预算（分钟，add-daily-report-gap-backfill）。默认 `60`；缺失/非数字/≤0 回退默认并记 warn。耗尽即停止启动新的生成（不打断在途的那一格）、已完成保留、剩余缺口落留档并记终态 `budget_exhausted`。见 `flow/daily-report.md` 业务约束 67 |
| `tag_edge_retention_days` | 标签边（`article_topic_tags`）保留窗口天数，默认 `7`；缺失/非数字/≤0 回退默认并记 warn。一个键驱动三处同口径：① `aux_label_cleanup` 的边时间窗 GC（删 `created_at` 早于保留窗口下界日（本地日历天零点 − N 天）的边（仅归档文章）+ 收孤儿）；② 日报自动补档扫描窗口 `[today-N, today)`；③ `POST /api/daily-reports/generate` 与 `TriggerNowWithDate` 的重建守卫下界。见 `flow/daily-report.md` 业务约束 19/20 与 `flow/reading.md` 业务约束 6 |
| `board_health_magnet_gap` | 版块体检**磁铁信号阈值**（board-health-triage-advice）：构成标签对其「`direction_mismatch` 失败挂载子集」与「全部挂载 tag」的贴合均值差 `all_mean − failed_mean` **≥** 此值才判磁铁嫌疑（磁铁失灵病）。默认 `0.08`；取值须在 0-100（非法值/非数字回退默认）。详见下节「版块体检阈值（`ai_settings`）」 |
| `board_health_magnet_min_failed` | 版块体检**磁铁信号失败子集最小样本量**：本版块 `direction_mismatch=true` 的挂载 tag 数低于此值时，磁铁信号一律标 `insufficient`（**不硬凑**、不给嫌疑结论）。默认 `5`（必须 ≥ 1，否则回退默认）。详见下节「版块体检阈值（`ai_settings`）」 |
| `related_event_similarity_threshold` | **相关事件相似度阈值**（enable-story-cross-day-continuation，默认 `0.86`，有效闭区间 `[0,1]` 有限数）。在既有「匹配规则」弹窗里与入板匹配参数并列编辑（`GET/PUT /api/semantic-boards/matching-config`），**与入板阈值完全独立**：只决定「相关事件」列表的过滤，不参与命中即停顺序、不影响挂载。改它**不需重算向量**，下次展开即生效；缺行回退 0.86（2026-11-10 S3 实测后由 0.82 上调），存量非法值（非数字/NaN/Inf/越界）告警后同样回退。见下节「相关事件索引（`ai_settings`，related-events）」 |
| `lane_heat_candidate_weight` | **候选泳道热度权重**（retire-story-adopt-event-metrics D8，默认 `0.5`，有效闭区间 `[0,1]` 有限数）。泳道当天热度 = active 当天线索数 × 1.0 + candidate 当天线索数 × 本权重（`heat-v2-lane-clues-1d`），版块关注度 = 各泳道热度之和；在「匹配规则」弹窗「当天线索热度」块编辑（`GET/PUT /api/semantic-boards/matching-config`），缺项回退 0.5、存量坏值告警回退、非法提交整体拒绝不覆盖旧值。**只进热度，SHALL NOT 参与话题生命周期**（命中计数 / 转正门槛 / 归档都不读它）。见 `flow/semantic-board.md` 红线 29 与 `flow/topic-graph.md` 红线 2 |
| `related_event_index_generation` | **相关事件索引 generation**（默认 `g1`；不在 UI 暴露，由刷新 CLI `--generation` 写入）。`space_key` 的组成部分：供应商原地更换权重（模型名不变）时必须显式换 generation 并重建索引，否则旧向量仍被当作同空间使用。见下节「相关事件索引（`ai_settings`，related-events）」 |

这些设置通过 `aisettings.LoadSummaryConfig()`、`aisettings.LoadFirecrawlConfig()` 等函数加载，在前端设置页面中配置。

文章手动总结会在每次请求时重新读取 AI Provider 配置：优先使用 `summary` capability 的启用路由；未配置该路由时，回退到任一启用且具有 Base URL 和 Model 的 Provider。因此服务启动后新增 Provider 无需重启。API Key 对本地 Ollama、llama.cpp 或无需鉴权的 OpenAI-compatible 服务是可选项。

### 相关事件索引（`ai_settings`，related-events）

相关事件（`related-events` 能力）的派生向量索引不参与日常拉取，**必须显式刷新**：

```bash
cd backend-go
go run ./cmd/related-events --refresh --board <boardId>                # 只补缺失/失效项，可重复跑
go run ./cmd/related-events --refresh --board <boardId> --generation g2 # 换模型权重后显式换 generation
go run ./cmd/related-events --experiment --board <boardId>              # 只读历史试验（不写缓存）
```

- `--refresh`：按版块扫描当前有效 event 标签 → 用确定性文本（名称 + 描述 + 当前有效辅助标签，版本 `related-event-v1`）调 `embedding` 路由（operation `tagmanagement.related_event.embedding`，真实审计行）→ 每批 ≤32 条、30s 超时、串行。文本未变且同空间的行直接复用；失败项**不覆盖**旧有效行，重跑即可恢复。失败原因逐条输出（`invalid_source` / `text_too_long` / `embed_failed` / `space_mismatch` / 空向量/维度/非有限/零范数）。
- 查询端 `GET /api/semantic-boards/:id/tags/:tagId/related-events` **纯读**：不调模型、不写库；`ready/partial/not_ready` 如实返回覆盖状态（缺索引不会伪装成「没有相关事件」）。
- 空间解析：`space_key = provider=<vendor>|model=<model>|gen=<generation>`；解析取 `ai_routes(capability=embedding)` 首位可用绑定，只读 DB 不调模型。后备供应商返回**不同模型**时该批按 `space_mismatch` 拒绝写入（同维不同空间不混算）。
- 换模型/换 generation 后旧行不会参与计算，需重跑 `--refresh`；该表可随时清空重建（派生缓存，删掉只影响相关事件可用性）。

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `related_event_similarity_threshold` | `0.86` | 相似度阈值（`[0,1]` 有限数）；缺行/非法回退默认，告警一次 |
| `related_event_index_generation` | `g1` | 显式索引 generation（`space_key` 组成）；由 `--refresh --generation` 写入 |

### 版块体检阈值（`ai_settings`，board-health-triage-advice）

版块体检（每日纯读统计 + 标签级三病分诊）的全部阈值都存在 `ai_settings` 表（`key` / `value` 两列，唯一键 `key`），每轮体检开始时由 `internal/tagmanagement/service/boardhealth.LoadConfig()` 读取——**缺行或非法值一律回退下表默认**（无需重启，下轮体检即生效）。这组键没有专门的设置界面端点（与版块匹配的 `semantic_board_match_*` 走 `PUT /api/semantic-boards/matching-config` 不同），按 `ai_settings` 键值行维护。

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `board_health_min_sample_size` | `5` | 标签级贴合度分布的最小样本量；低于此值该标签标 `insufficient`（分布字段置 `null`） |
| `board_health_alert_threshold` | `60` | LLM 综合评分**低于**此值才发打扰裁决/通知（严格小于语义，`score >= 阈值` 不通知） |
| `board_health_notify_cooldown_days` | `3` | 同一版块的异常通知冷却天数 |
| `board_health_member_candidates_top` | `20` | 手动「版块扩充」主路从最新快照未收编清单取候选的条数上限（快照本身固定持久化 top 50） |
| `board_health_magnet_gap` | `0.08` | **磁铁信号阈值**：`all_mean − failed_mean ≥` 此值才判磁铁嫌疑（float，非法/非 0-100 回退默认） |
| `board_health_magnet_min_failed` | `5` | **磁铁信号失败子集最小样本量**（int，≤0 回退默认）；不足则信号 `insufficient`，不硬凑 |

**执行边界（改这两个阈值不会触发任何自动动作）**：

- 体检轮次**纯读**：只写 `board_health_snapshots` 快照（含分诊清单）与少量冷却内通知；**不写**匹配结果表、**不落**任何扩充建议 pending 行、**不改**任何标签描述/向量（红线 20）。
- 阈值只影响**体检信号计算**与喂给 LLM 分诊的**证据强度**，进而影响分诊建议的判据；**不会**自动摘除任何构成标签、**不会**自动重写描述、**不会**自动扩充版块——摘除走既有手动接口，描述修复必须用户逐项确认（新建持久修复任务），版块扩充建议仍必须用户手动触发（红线 10）。
- 磁铁信号只是**证据**不是判决：即使 `suspicious=true`，LLM 仍需结合失败挂载流向等证据裁决；「短名天花板」（短实体名 cosine 天然低）不算病症，MUST NOT 仅因 cosine 低判摘除。
- 调整阈值**不回溯**：历史快照原样保留（体检历史不覆盖），新阈值只影响之后的轮次。

链路背景与三病口径见 `docs/reference/flow/semantic-board.md` §版块体检三病分诊与共享描述修复。

### Provider 思考开关（`enable_thinking`）

`ai_providers.enable_thinking` 字段控制是否让被调用的模型进行推理思考——后端在请求体中透传 `chat_template_kwargs.enable_thinking=true`（适用于 Qwen3.x / Qwythos 等带思考模板的 llama.cpp 模型）。**注意语义**：该字段只控制「模型是否思考」，服务器会把思考内容分离到 `reasoning_content` 字段，`content` 始终是干净答案。

**典型场景：同一台本地模型，打标签不思考、生成日报思考**。靠配两条 provider 指向同一服务实现差异化（无需改代码）：

1. 后台新建 provider `qwythos-nothink`：`base_url=http://127.0.0.1:8080`、`model=<模型名>`、`enable_thinking=false`。挂到 `topic_tagging` route（打标签走它，省 token、更快）。
2. 后台新建 provider `qwythos-think`：同样的 `base_url` 和 `model`、`enable_thinking=true`。挂到 `digest_polish` route（日报走它，思考后质量更高）。

> 历史语义提示：该字段曾表示「事后剥离 `<think>` 标签」，migration `20260626_0001` 已将所有 provider 的该字段重置为 `false` 以兜底语义反转。升级后请按需手动开启日报 provider 的思考。

### 本地模型自动拉起（`auto_start_models`）

存 `ai_settings`（默认 `false`），经 `GET /api/ai/health` 读取、`PUT /api/ai/health/auto-start-models` 更新（前端设置页「AI 健康」面板开关）。开启时，后端启动健康检测（`internal/platform/aihealth`）对「探测不通 **且** 配了 `start_command`」的 provider 自动执行启动命令拉起本地模型进程（fire-and-forget 脱离执行 + 轮询复探 ≤45s），拉起后健康翻绿、分析类任务恢复运行。

> **安全提示**：开启后会执行 provider 的 `start_command`（任意本地命令），对单用户本地工具可接受，但命令需可信；不建议在多人/不可信环境开启。

### 数据增强（Data Enrichment）

数据增强功能（循环A新闻汇总 + 循环B三角色编排）依赖以下部署配置：

#### 1. `ai_routes` 表 seed 两条 Capability

| capability | 路由建议名 | 说明 |
|------------|-----------|------|
| `data_enrichment_news` | `data-enrichment-news` | 循环A新闻汇总（`summarize_context`），量大可配便宜模型 |
| `data_enrichment_analysis` | `data-enrichment-analysis` | 循环B分析认知（`interpret` / `tool_use` / `analyze` / `review_judge`）与版块链（`board_brief` / `board_method_select` / `board_hypothesize` / `board_synthesize`；调查共享研究循环复用 `tool_use`） |

两条路由均需在 `ai_routes` 表 seed 为启用状态，并绑定到 `ai_route_providers` 中的至少一个 provider。

#### 2. Qwen3 / Qwythos Provider 需配 `enable_thinking=false`

根据设计决策（design.md §11 决策①），`data_enrichment_news` 和 `data_enrichment_analysis` 路由中使用 Qwen3 / Qwythos 模板的本地 provider 必须设置 `enable_thinking=false`。这类模型在 thinking 模式下可能烧光 token 并导致 `content` 为空，当前 agent loop 的 system prompt + max_tokens 预算不兼容这种隐式思考模板。其他兼容供应商按各自协议与模型配置决定，不要为了处理响应慢而一刀切修改 thinking 开关。

> **注意**：此配置是 provider 级别的（`ai_providers` 表 `enable_thinking` 字段），不是 per-request 参数。domain 代码不做特殊处理，照常调用 `airouter.Router.Chat`。airouter 请求层始终透传 `chat_template_kwargs.enable_thinking = provider.EnableThinking`（参见 `openai_compatible.go` 的 `buildPayload`）。

#### 3. 板块编辑需开 `enrichment_enabled=true`

循环B增强仅对 `enrichment_enabled=true` 的板块（SemanticLabel）允许触发。用户需先在板块详情页的「分析」tab 中：
1. 开启 `enrichment_enabled` 开关（默认 false）
2. （可选）调整 `window_days`（默认 14）和 `context_layers`（默认 `["week","month","year","all"]`）
3. （可选）绑定数据源（`board_data_sources`）——**金融 source_type（`etf_quote`/`exchange_rate`/`gdelt_event`）已移除**，`web_search`/`fetch_page`/内部导航为 always-on 工具（无需绑定即可用）；该绑定机制保留为未来接入结构化外部源的扩展点

管理员无需额外配置；以上操作均可通过 Web UI 完成。

#### 4. 博查 web_search（可选，影响深度层证据质量）

循环B 的 `web_search` 工具默认降级（未配 key 时返回错误 JSON，agent 自判降级、不阻断）。配博查 key 后启用真实联网检索，分析员的深度层 `evidence_chain` 才能产出可核查的 web/page 证据。

- **只用通搜原始结果模式**（`summary:false`），**禁用 AI 总结模式**——AI summary 有幻觉风险，不可作可核查证据。深度层引用的外部正文经 `fetch_page` 抓自真实文档，不来自 AI 转述。
- **配 key（首选·设置界面）**：设置页「博查搜索」section（`GET/POST /api/settings/bocha`，存 `ai_settings` 表 `bocha_config`，照 Firecrawl）。界面改**即时生效、无需重启**（`BochaWebSearcher` 每次 `Search` 动态读 DB）。GET 返回脱敏 key（不回显完整值）；保存时 api_key 留空=不改、输入新值才覆盖。
- **配 key（兜底·无界面/部署）**：`configs/config.yaml` 的 `bocha.api_key` 或环境变量 `BOCHA_API_KEY`。优先级 **界面 DB > env > config.yaml > 空**。
- 无 key 时：`web_search`/`fetch_page` 降级，深度层仍产出但证据链弱（仅靠分层新闻 context）。

#### 5. Provider 超时（`ai_providers.timeout_seconds`，慢模型必调）

`data_enrichment_analysis` 路由指向的 provider 每次调用可设 HTTP 超时（`ai_providers.timeout_seconds`，DB 默认 120 秒；设置页 AI 供应商面板 / `PUT /api/ai/providers/:id` 可改）。**没有专用环境变量**，这是纯 DB 配置。

- **慢供应商建议 600 秒（10 分钟）**：版块调查链（`board_hypothesize` → 共享研究循环多轮 `tool_use` → `board_synthesize`）单次 LLM 调用在慢速模型上实测可达 6 分半（glm-5.3-flash 两次 HTTP 200 均在 358-389 秒），默认 120 秒会把这类调用拦腰截断。按 2026-08-31 用户决定：慢速 `data_enrichment_analysis` 供应商建议/当前操作口径调到 600 秒。
- **总 job 上限不变**：单次分析（简报/调查/单泳道）后台 job 硬上限 30 分钟（`analysisJobTimeout`），provider 超时只影响单次 LLM 调用，不动总预算。
- **修改即时生效、无需重启**：airouter 每次调用经 `LoadRouteWithProviders` 现查路由与 provider（`openai_compatible.go` 按当次 `provider.TimeoutSeconds` 建 client 超时）。
- 另：HTTP 成功但 assistant content 为空的响应会被 airouter 统一规范化为可重试失败（`error_code=empty_response`）并走 ordered fallback，不会把空文本当成功结果消费（board-level-deep-analysis 2026-08-31 修复，见 flow/ai-summary 与 standard/backend/ai-logging）。

#### 6. 分析方法卡（已整体退役，无配置文件项）

方法卡（`analysis_methods` 表）、设置页「分析方法」分区与 `/api/analysis-methods` CRUD **已于 2026-09-27 `restructure-settings-navigation` 全链移除**（选卡/清洗/注入/仓储/模型/表一并删除，迁移 `20260926_0001` DROP 表；事实零启用零注入，删除无行为损失），调查链前置阶段收敛为「假设生成」单步；旧参考角色（`reference_roles`）同批退役并被同一迁移 DROP。**因此当前没有任何方法卡配置项可配，也没有对应设置页分区**——本文档保留此节只为避免读者按旧文档去找入口。详见 [flow/data-enrichment.md](flow/data-enrichment.md) 变更溯源。

#### 6. 跨版块关系发现（add-evidence-backed-cross-board-relations，默认关闭）

全局预算/门槛存 `configs/config.yaml` 的 `cross_board_rel` 段（`CrossBoardRelationConfig`，代码默认值兜底见 `config.EffectiveCrossBoardRelationConfig`）：

| 键 | 默认 | 说明 |
| ---- | ---- | ---- |
| `auto_max_sources_per_brief` | 3 | 自动发现：每份新简报最多取几个 observation 发起发现。**-1 = 全局显式禁用**（effective 0）；未配置/0 = 用默认 3。**自动发现整体默认关闭**——板级开关不开启就永不自动跑 |
| `max_searches_per_run` | 4 | 单次发现 run 的 web_search 调用上限（scout 2-4 query + verifier 反证共享口径按阶段分别计数） |
| `max_fetches_per_run` | 2 | 单次 run 的 fetch_page 上限 |
| `max_loops_per_run` | 6 | scout loop 轮数上限 |
| `run_timeout_seconds` | 300 | 单次 run 整体超时 |
| `resolve_threshold` | 0.62 | 目标解析 top-1 最低分（embedding cosine 或词法归一分） |
| `resolve_margin` | 0.08 | top1-top2 最小差距——不足则 ambiguous（unresolved 不硬选） |
| `dismiss_cooldown_days` | 14 | 被驳回关系的同 suggestion_hash 冷却期 |
| `confirmed_ttl_hours` | 720 | confirmed 关系有效期（30 天，到期转 expired 不再注入简报） |
| `brief_max_relations` | 3 | 单份简报最多注入几条 confirmed 关系 |
| `brief_max_relation_runes` | 1200 | 简报注入块字符预算（超限截断并在快照记 truncated） |

**板级开关**（DB，非 yaml）：`semantic_labels.relation_auto_discovery_enabled`（默认 false，板块编辑弹窗可切）。层级关系：板级开关关 → 永不自动；开关开但全局 `auto_max_sources_per_brief` ≤ 0 → 仍不自动。手动「发现关联」不受这两个开关限制（按 source 互斥 + hash 幂等防重）。

博查 key 复用上文「数据增强 §4」同一配置（界面 > env > config.yaml）——跨版块发现的 Scout/Verify 检索走同一 web_search 后端；无 key 时诚实降级（gap 记录 `web_search_error`，不阻断）。

### 出站代理（`http_proxy_config`）

通过设置工作台「出站代理」section（`GET/POST /api/settings/proxy`）配置，存 `ai_settings.http_proxy_config`：

| 字段 | 默认值 | 说明 |
|------|--------|------|
| `http_proxy_url` | *(空)* | 全局出站代理地址；**仅外部内容抓取**（feed 拉取、正文提取、文章外链图片、**订阅源创建校验与预览**、**发现页候选可用性检测**）经此转发，AI 调用、数据增强、目录同步等强制直连（narrow-outbound-proxy-scope + unify-outbound-egress-policy）。支持 `http`/`https`/`socks5`。空=直连 |

- **回环地址自动直连**：即使配置了代理，目标为回环地址（`localhost` / `127.0.0.0/8` / `::1` / 空 host）的请求一律绕过代理直连（NO_PROXY 惯例）——本地托管模型（llama-server）的探测/推理不被代理 502 拦截（2026-08-19 修复，见 ai-health-reprobe）。

- **代理不可达熔断直连回退**（2026-09-17，见 outbound-proxy-failover）：拨代理本身失败（连接拒绝/拨号超时，如 Clash 进程退出）时，该请求立即直连重试（dial 阶段失败请求未发出，重试无副作用），并打开熔断 60 秒——窗口内所有请求直接直连零等待；到期放行单个请求试探代理（单飞，并发其余直连），代理路径通则自动接回、仍不通则续期。仅「拨代理失败」触发：代理活着但目标侧失败（502/CONNECT 拒绝/目标超时）不熔断也不直连重试（那类站点可能正是依赖代理的）。
- **保存真正即时生效**：代理 URL 原子存储、包级 failover transport 每请求动态读取——`httpclient.SetProxy` 运行时变更（换址/清空）对**所有抓取作用域内已构造 client**（含启动时建好的单例）立即生效，无需重启；换址同时重置熔断状态（新地址按健康对待）。重启后由 `cmd/server/main.go` 从该配置注入，无需重设。
- 与 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量的关系：本配置优先；当 `http_proxy_url` 为空时，抓取链路回落标准库 `ProxyFromEnvironment`（即环境变量作兜底）；非抓取链路强制直连，不读环境变量（narrow-outbound-proxy-scope）；代理故障降级直连的重试同样保留该兑底。
- **外部 URL 抓取的作用域与校验分层**（2026-12-03，见 unify-outbound-egress-policy）：用户/外部提供 URL 的抓取（建源校验、订阅源预览、候选可用性检测、信号页抓取）走 `internal/platform/safefetch` 的**策略层**——URL scheme 限制、DNS 解析后按 IP 策略判定、响应上限 2MiB、整体超时 10s、重定向逐跳校验；**通道层**由调用方按作用域注入（零值=直连）。
  - **`safefetch` 本身不读取本配置、也不读取环境变量**；它的出站通道只有两个来源：调用方不注入（=直连），或调用方注入抓取域通道（=本配置）。会随环境变量变化的是**抓取链路的既有客户端**（feed 拉取/正文/外链图：`http_proxy_url` 为空时回落 `ProxyFromEnvironment`，见上一条）；`safefetch` 这条路径不受环境变量影响。
  - **私有目标强制直连**：目标解析结果全部落在封禁网段（仅用户已授权的内网端点可放行）时走直连——代理位于另一网络位置，到不了本机局域网。
  - **拨号竞速**：直连拨 hostname（标准库双栈并行竞速、单地址超时独立于整单预算），并在每次真正连接前校验目标 IP；严格预检「任一解析地址为私有即整单拒绝」不放松。
  - **残余风险（如实记录）**：走代理时只有本地预检生效——代理会自行解析 DNS 并连接，逐连接 IP 校验只覆盖直连与回退直连。该窗口仅在运维显式配置代理时存在；不配置代理则与直连路径完全一致。
- 实现入口：`internal/platform/httpclient/`（`httpclient.go` 的 `SetProxy` 原子 URL + `failover.go` 的包级 failover transport：熔断器 3 态状态机 + `proxyDialContext` 拨号层错误打标，回环直连 `isLoopbackHost` 在路由函数内）；复用 `aisettings` 通用配置存储，与 RSSHub/Firecrawl 配置同机制。

### 订阅源发现（Feed Discovery）

订阅源发现（偏好向量画像 × RSSHub 路由目录 → 向量粗筛 + LLM 精排 → 推荐卡片）依赖以下配置。链路与业务约束见 [flow/discovery.md](flow/discovery.md)。

#### 1. RSSHub 实例地址（`rsshub_config`）

通过设置工作台「RSSHub」section（`GET/POST /api/settings/rsshub`）配置，存 `ai_settings.rsshub_config`：

| 字段 | 默认值 | 说明 |
|------|--------|------|
| `rsshub_base_url` | `http://rsshub.app`（`DefaultRSSHubBaseURL`） | 自建 RSSHub 实例地址；缺省/空回落默认值。目录同步与推荐订阅落地共用，改一处全链路生效 |

**官方文档基址（`rsshub_doc_base`）**：同经 `GET/POST /api/settings/rsshub` 配置（响应附 `rsshub_doc_base` + `rsshub_doc_base_default`），存 `ai_settings.rsshub_doc_base`。默认 `https://docs.rsshub.app`，用于推荐卡片「官方文档」链接生成（`{doc_base}/routes/{namespace}#{slug}`）。官方文档站国内可能访问受限，可配换镜像。链路见 [flow/discovery.md](flow/discovery.md) §参数可选值字典。

#### 2. `ai_routes` 表 seed 一条 Capability

| capability | 路由建议名 | 说明 |
|------------|-----------|------|
| `feed_discovery` | `feed-discovery-rerank` | 推荐精排 LLM（手动刷新 / 问答低频突发，并发 2）。**不与总结（`summary`/`digest_polish`）共用**，便于分清用量与单独配模型。问答与路由 embedding 仍用通用 `embedding` capability |

需在 `ai_routes` 表 seed 为启用状态并绑定至少一个 provider。未配置时精排会失败，问答/刷新返回错误（粗筛与状态机仍可用）。

#### 3. 发现 v2 配置（improve-discovery-recommendations，均存 `ai_settings` JSON blob）

| key | 默认值 | 说明 |
|------|--------|------|
| `discovery_seed_policy` | 窗口 30 天 / 上限 5 条 / 半衰期 7 天 / 成熟度 20 篇 / 预算 4 / 匹配阈值 0.78 / margin 0.03 | 兴趣衰减与种子预算七参数（design D3）：窗口超时置 inactive、半衰期降份额、行为成熟度让位、参与种子预算；版块匹配阈值+margin 双条件 |
| `discovery_lifecycle` | TTL 14 天 / 暂时不看冷却 30 天 | 推荐时效与冷却（design D5）：到期未入选自动退出默认列表（≠ 拒绝），冷却跨 source 生效 |
| `discovery_v2` | `true`（fail-open：缺省/读取失败均按启用） | v2 后台任务开关（design 迁移计划 6）：false = 停候选可用性检查/向量回补/run 维护三 job + 检查/回补入口返 503；**不管** ask/refresh 主链、候选 CRUD/导入导出、accept 建源；真回滚旧引擎需另做投影，本开关不包含 |

另有调度 interval 可覆盖：`candidate_availability_check` / `candidate_embedding_backfill` / `discovery_run_maintenance` 三 job（默认每小时，启动延迟 5 分钟；见 [flow/scheduler.md](flow/scheduler.md)）。候选向量回补单批默认 20 条（`CandidateEmbeddingBatchSizeDefault`，design D9 限批）。

#### 4. 调度间隔（可由 `/api/schedulers/:name/interval` 覆盖）

| 调度器 | 默认间隔 | 说明 |
|--------|----------|------|
| `preference_profile_update` | 3600 秒 | 偏好向量画像全量重算（纯向量算术，零 LLM） |
| `rsshub_catalog_sync` | 86400 秒（每日） | 拉取实例 `/api/namespace` 全量同步 + 增量可用性校验 + 新路由 embedding |

#### 4. 发现参数默认值（代码常量，当前不可经 UI 配置）

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `RecommendationTopNDefault` | 8 | 每版块粗筛 top-N |
| `DismissCooldownDaysDefault` | 30 天 | 推荐 dismiss 冷却期（跨 source 生效） |
| `SeedMatchThresholdDefault` | 0.5 | 问答 embedding 与板块向量匹配阈值（低于则落全局桶） |
| `SeedMergeAlphaDefault` | 0.4 | 种子加权合并系数 `new = normalize(α×incoming + (1−α)×existing)` |
| 可用性校验速率 | 2 req/s | example 路径异步限流 GET 的默认速率（`CheckAvailability` 参数可覆盖） |

管理员无需额外配置即可使用；以上发现参数为代码默认值，调优需改 `internal/admin/service/discovery_helpers.go` 常量。

## dsh 能源研究本地预设（外部工具，非 Syntopica 应用配置）

本地 dsh（DeepSeek Harness，版本前提 **0.1.2-rc.1**，Web UI `http://127.0.0.1:3080`）的「能源研究」用户预设：原油供需研究专用受限 agent——工具面 = 网页检索/抓取 + 提问 + 压缩 + **单个只读 MCP 服务器 `energy_data`（EIA WPSR 周报 + JODI Oil Primary 月度，见 `tools/energy-mcp/README.md`）**；无 Shell、文件编辑、委派能力。本节只描述外部工具配置，不影响 Syntopica 前后端。

| 位置 | 路径 | 说明 |
|------|------|------|
| 仓库配置源（唯一编辑点） | `config/dsh/presets/energy-research/`（`preset.yml` + `agent.cordis.yml`） | 进 git 可追溯；改动后需手动同步到 live |
| live 部署 | `C:/Users/Admin/.dsh/.agent-presets/energy-research/`（同两文件） | dsh 用户预设根目录，下一次 roster 读取自动发现，无需重启 |

- **同步方式**：将仓库源两文件逐字节复制到 live 目录；仓库源与 live 的 `diff` 输出须为零（逐字一致）。
- **选用**：dsh Web UI 新建会话时在预设选择器选「能源研究」（排在「标准模式」之后，`order: 20`）。预设只在会话尚未产出内容时可选；**旧会话与部署默认预设（standard）不受影响**（未改 `settings.yaml`/模型/权限/凭据）。
- **依赖同步（新会话生效前提）**：dsh 启动命令带 `uv --frozen --no-sync`，会话建立零安装等待——但改过 `tools/energy-mcp/pyproject.toml` 后必须先手动跑一次 `uv sync --frozen`（Windows cmd：`cd /d D:\project\Syntopica\tools\energy-mcp && uv sync --frozen`），否则新会话里服务器启动失败（preset 配 `failOnStartupError: true`，会中止预设应用并报错）。
- **工具与口径速查**（详见 `tools/energy-mcp/README.md`）：`mcp__energy_data__eia_wpsr_table1`（美国周度：库存 MMbbl / 供需 Mb/d）与 `mcp__energy_data__jodi_oil_primary`（各经济体月度，KBD/KBBL，不换算）；缺值映射 null 不转 0；`assessment_code` 原样透传（官方语义未核实）；`TIME_PERIOD` 是数据期非发布期，`last_modified` 仅为 HTTP 头未经证实；无 API key。
- **故障与回退**：删除 live 目录两配置文件中 `tool-energy-data`（mcp-client）行（或还原仓库 `config/dsh/presets/energy-research/` 改动前副本，旧版保存在 openspec change evidence `preset-backup/`）即恢复旧工具面，已运行会话不受影响；也可整目录删除停止提供该预设。
- **能力边界（诚实声明）**：专业数据仅 EIA/JODI 两个只读源已接入；**STEO 及其他专业接口仍未接入**，persona 已约束不假装查询过。工具白名单≠OS 沙箱隔离。搜索 `maxUses` 与 host `maxParallelToolCalls` 保持原样，**尚无整场 token/硬预算限制**。
- 行为契约为 openspec change `configure-dsh-energy-research`（spec：`dsh-research-preset`）与 `connect-dsh-energy-data-sources`（spec：`dsh-energy-mcp-tools`，energy_data 服务器行为契约）。


## 研究数据源（Syntopica 应用，非 dsh 外部工具）

后端内置七个只读研究数据源（change `integrate-research-data-sources` 建四源 + `add-fast-frequency-datasources` 扩三快频源，代码 `backend-go/internal/datasources/`），为研究分析供给结构化官方数值；本节是配置与口径速查。

**部署与配置**：

- 目录表 `data_sources` 启动时自动建表并 seed（幂等 upsert）；无迁移操作、无观测值落库（取数仅内存 TTL 缓存 900s，快照由消费方留存）。
- 需 key 的源：UN Comtrade 与 FRED，各自三级优先（**同博查语义**）：**设置界面「研究数据源」**（`ai_settings.comtrade_config` / `fred_config`，动态生效免重启）> env（`COMTRADE_API_KEY` / `FRED_API_KEY`）> `configs/config.yaml`（`comtrade.api_key` / `fred.api_key`）。
  - Comtrade key 获取路径（2026-09 实测）：`comtradedeveloper.un.org` → 用主站（comtradeplus.un.org）同一账号登录 → 右上 **Products** → 订阅 **Free APIs** 产品（自动批准）→ **Profile → Subscriptions** 显示 primary key。免费档 500 次/天；**保活**：账号长期（半年~一年）不登录门户且无 API 活动，key 会被移除需重新生成。
  - FRED key 获取路径：`stlouisfed.org` → 右上 **My Account** 注册（免费，1 分钟）→ **API Keys** 页生成 32 位 key。免费档限速宽松（研究 loop 场景无感）。
- 未配置 key 时：目录 API 中对应源行 `status=disabled` 带原因；probe/取数报「配置缺失」型 SOURCE_UNAVAILABLE（消息含配置项名）；其余源完全不受影响。目录 status 与取数**每次现读**配置（免重启翻转），设置 API 脱敏回显（已配置+末 4 位，不回显完整 key），空 key 保存不清除已存值、`enabled=false` 跳过界面值走兜底。

**七源口径速查**：

| 源 code | 数据 | 频度/滞后 | 单位纪律 |
| --- | --- | --- | --- |
| `eia_wpsr` | 美国原油库存（商业不含SPR/SPR/含SPR总量）与供需（产量/进出口） | 周度（周三发布上周五截止） | stocks=MMbbl、supply=Mb/d，不换算；仅美国不得称全球 |
| `jodi_oil_primary` | 96 经济体原油产量/进出口/期末库存（含中日韩美） | 月度，滞后 1.5~2 月 | KBD（流量）/KBBL（库存）不换算；缺失标记（`-`/`..`/`x`）映射 null 不转 0 |
| `wb_wdi` | 世界银行宏观年度指标（出口/GDP、燃料进口占比等） | 年度 | 指标原生单位；null 期保留 |
| `un_comtrade` | 全球 HS 商品双边贸易（金额+数量，分伙伴国） | 年度完整；月度滞后 4 月+（中国更长） | netWgt/qty=kg、primaryValue=USD；partner_code=0 为 World 合计行；M49 码（中156/日392/韩410/沙682）；原油 HS2709 |
| `yahoo_finance` | 日度价格行情（OHLC）。symbol 封闭枚举 15 个：能源期货 `CL=F`/`BZ=F`/`HO=F`/`RB=F`/`NG=F`、贵金属 `GC=F`/`SI=F`、股指 `^GSPC`/`^IXIC`/`^DJI`/`^VIX`、汇率 `JPY=X`/`EUR=X`/`USDCNY=X`、加密 `BTC-USD`；range=1mo/3mo/6mo/1y（缺省 1mo） | 日度，T+0（收盘后当日可得） | OHLC 原计价货币（`meta.currency` 透传）不换算；null 收盘价如实缺失；**非官方接口无 SLA**（匿名、结构漂移显式 SCHEMA_CHANGED） |
| `fred` | FRED 宏观/价格序列。series_id 格式 `^[A-Z0-9_]{1,64}$`（非枚举，格式即边界）；常用 `DCOILWTICO`/`DCOILBRENTEU`（WTI/Brent 日度现货）、`SOFR`、`DGS10`、`DTWEXBGS`；窗口缺省最近 1 年、显式起止 ≤10 年 | 日度，T+0~T+1 | units/frequency/title 原样透传不换算；缺失观测（`.`）映射 null 不转 0；需免费 key |
| `gdelt` | 新闻事件热度时间线。query 关键词（≤120 字符）+ mode=`timelinevol`（声量）/`timelinetone`（情绪）+ timespan=7d/30d/90d（缺省 7d；7d 小时级、30d/90d 日级） | 小时级（准实时聚合） | 无量纲热度/情绪指数；**非事实核查、非新闻正文**；匿名，免费档限流 1 次/5 秒（撞限流显式 429 失败记 gap，不阻断研究） |

**验证与排障**：

- `GET /api/datasources`：目录全量（含各源 status）。
- `POST /api/datasources/{code}/probe`：一次真实取数（最小参数集），返回摘要/耗时/`retrieved_at`；失败返回 `error_code`（`INVALID_ARGUMENT`=400 / `SOURCE_UNAVAILABLE`=`SCHEMA_CHANGED`=502，消息可区分配置缺失/网络/上游结构漂移）。probe 不改目录状态。
- 上游 CSV 结构漂移（如 EIA 改列）会显式报 `SCHEMA_CHANGED` 并驱逐缓存，不做模糊容错——这是预期行为，等待上游口径更新后重试。

**消费方式**：七源已注册为 agent 工具（`eia_wpsr_table1`/`jodi_oil_primary`/`wb_wdi`/`un_comtrade_trade`/`yahoo_chart`/`fred_series`/`gdelt_doc`，经 dataenrichment 工具注册表）；唯一授权消费方是板块信号研究 loop（board-signal-reports，用户显式触发「深入分析」），现有增强/问答/调查流程的默认工具集**不含**这些工具（spec「注入后现有工具面不变」）。probe 对三新源自动可用（`yahoo_finance` 取 CL=F 1mo、`fred` 取 DCOILWTICO、`gdelt` 取 oil 声量）。

## 包内自带数据库（桌面端）

桌面分发包带 PostgreSQL 18.7 + pgvector 0.8.7（`pgsql/`）。`database.mode` 决定库从哪来：

| 模式 | 行为 |
| --- | --- |
| `auto`（默认） | `DATABASE_DSN` 环境变量非空 → 外部库；否则能找到 `pgsql/bin/postgres` → 包内库；都没有 → 回落 DSN 默认值并记一条 Warn |
| `external` | 只用 DSN（服务器装法、测试）；不碰本地数据目录 |
| `embedded` | 必须用包内库；二进制缺失直接启动失败并报出期望路径 |

包内库的行为：

- 首启在 `SYNTOPICA_DATA_DIR/pgdata` 执行 `initdb`（UTF-8 / locale C / 随机口令写 `pgpass`），**之后每次复用**，绝不自动删数据目录。
- 只监听 `127.0.0.1`，端口从 `49152–65535` 随机候选并由 PostgreSQL 实际绑定（失败换下一个，最多 5 次）。
- 建库后、业务连接前执行 `CREATE EXTENSION IF NOT EXISTS vector`（包内库没有 docker 装法的 init 脚本，AutoMigrate 会先用到 `vector` 类型）。
- 关停先关连接池再 `pg_ctl stop -m fast`（12s）→ 超时 `-m immediate`；上次被强杀留下的 `postmaster.pid` 会在下次启动时清场。
- 日志在 `SYNTOPICA_DATA_DIR/logs/sidecar-YYYYMMDD.log`，stdout 只走生命周期 JSON 事件。
- **不要**把数据目录放在程序目录里：覆盖升级会连数据一起丢。
