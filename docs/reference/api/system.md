# 系统信息

### GET /health

健康检查。两态：**服务进程已经监听、但初始化还没跑完**时返回 503，初始化完成后返回 200。消费方按状态码轮询、等到 200 再干活即可（change add-desktop-sidecar-bootstrap 起；此前这个端点只有 200 一种答案）。

就绪后（200）：

```json
{
  "status": "ready",
  "database": "connected",
  "state": "ready",
  "pg": "embedded"
}
```

启动期（503），以包内库首启为例：

```json
{
  "status": "starting",
  "state": "degraded",
  "stage": "pg_initdb",
  "stage_elapsed_ms": 4200,
  "pg": "embedded"
}
```

| 字段 | 说明 |
| --- | --- |
| `status` | 启动期为 `"starting"`，就绪后为 `"ready"` |
| `database` | 连上数据库后为 `"connected"`；包内库还没连上时不返回此字段 |
| `state` | 启动期为 `"degraded"`，就绪后为 `"ready"` |
| `stage` | 仅启动期返回：`pg_initdb` / `pg_start` / `pg_database` / `migrate`。外部库先连库再监听，启动阶段为 `migrate` |
| `stage_elapsed_ms` | 仅启动期返回：当前阶段已经过的毫秒数 |
| `pg` | 两态都会返回：`"embedded"` 表示包内库，`"external"` 表示外部库 |

启动期除了 `/health` 与 `POST /admin/shutdown`，还放行页面和静态资源（GET/HEAD 且不在 `/api` 下）。`/api` 和其他写请求返回 `503` + `Retry-After: 1`，响应体 `{"error":"starting","stage":"<阶段名>"}`，不执行任何业务逻辑；就绪后恢复正常路由。

**stdout 生命周期事件**：尝试使用包内库时，边车打开日志后，在查找 pgsql、开始监听前先发一条 `{"event":"stage","stage":"pg_initdb","log_path":"<边车日志路径>"}`；缺 pgsql 也能从这条事件找到日志。随后监听成功发 `listening`，包内库启动阶段变化时发 `stage`（同一阶段每 15 秒再报一次），初始化完成发 `ready`。

### POST /admin/shutdown

环回专用的优雅停机入口（change add-desktop-sidecar-bootstrap）：本机请求触发与 `SIGTERM` **完全相同**的关停序列。桌面壳关窗走这条路径；服务器装法也可以用它手动停服（Windows 没有 SIGTERM 语义、或者只想停一个裸跑进程时）。

**请求**：`POST /admin/shutdown`，必须带 `Content-Type: application/json`（`charset` 等参数可以有），体可以为空。

```bash
curl -s -X POST http://127.0.0.1:5100/admin/shutdown \
  -H 'Content-Type: application/json' -d '{"reason":"manual"}'
```

```json
{ "reason": "manual" }
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `reason` | 否 | 关停原因，进 `shutdown` 生命周期事件与关停日志。空或省略记 `http:unspecified`，带值记 `http:<reason>` |

**响应**：两道闸都过就**立即** `200` + `{"accepted":true}`，然后异步执行关停（先应答再关，否则 `srv.Shutdown` 会等在途请求、把这次响应自己卡到超时）。这个响应不在 `/api` 的 `success`/`data` 信封里——它是进程控制端点，不是业务接口。关停序列的步骤见 [runtime.md](../architecture/runtime.md)「优雅退出怎么做」。

| 状态码 | 条件 | 后续 |
| --- | --- | --- |
| `200` | 连接来自环回地址且 `Content-Type` 是 `application/json` | 返回 `{"accepted":true}`，进程随后优雅关停（包内库也停止），以退出码 0 退出 |
| `400` | 两道闸都过了，但请求体不是合法 JSON | 服务继续运行 |
| `403` | 连接对端不是环回地址（`127.0.0.0/8`、`::1`） | 服务继续运行 |
| `415` | `Content-Type` 不是 `application/json` | 服务继续运行 |

**闸门语义**：

- **环回按连接对端地址判定**（`RemoteAddr`），不看 `X-Forwarded-For`、不用客户端 IP 推断。经反向代理或隧道转发过来时对端是代理进程，会拿到 403——这个端点只在同机直连时可用。
- JSON 闸顺带挡掉跨源「简单请求」CSRF：跨源发 JSON 需要预检，而 CORS 中间件对未授权 Origin 不回 ACAO。
- **幂等**：关停序列在进程内只跑一次（与信号、父进程监视共用同一个 `sync.Once`）。重复发请求每次都回 200，但序列不会双跑。
- **启动期也可用**：`/health` 还报 degraded 时，关停会取消正在进行的包内库启动；其他初始化阶段在当前步骤返回后跳过后续步骤，不发 `ready`。
- **壳退出**：`SYNTOPICA_PARENT_PID` 为正整数且边车 stdin 是管道时，读到 EOF 走同一关停序列，`shutdown` 事件的 `reason` 为 `parent-exited`。Unix 也能用父进程号变化检测；Windows 靠管道。

### GET /api/image-proxy

外链图片代理：对目标图片注入 Referer/UA 后转发，绕开图床防盗链；内置磁盘缓存（change add-image-proxy，链路说明见 flow/reading.md §外链图片代理加载）。

**请求**：`GET /api/image-proxy?url=<urlencoded>`

| 参数 | 说明 |
|---|---|
| `url` | 目标图片地址，须 urlencode；仅 `http`/`https` |

**行为**：

- 注入 `Referer`（默认取图片自身 `scheme://host/`，per-host 可覆盖）与浏览器 UA 后转发上游，15s 超时。
- 命中 `data/image-cache/` 直接返回（响应头 `X-Image-Proxy-Cache: HIT`），未命中回源后落缓存（`MISS`；仅 200 + `image/*` 缓存，上限 `IMAGE_CACHE_MAX_MB` 默认 256MB）。
- 上游非 200 响应原样透传状态码（含 403），不写缓存——前端按既有降级渲染。
- 拒绝指向代理自身 host 的 URL（防循环）。

**错误码**：

| 状态码 | 条件 |
|---|---|
| `400` | 缺 `url` / 非 http(s) / 无 host / 指向代理自身 host |
| `502` | 上游不可达 |
| `504` | 上游超时（15s） |

### GET /api/tasks/status

全局任务状态汇总，返回所有后台队列的即时状态。

```json
{
  "success": true,
  "data": {
    "queue_size": 5,
    "active_tasks": 2,
    "tasks": [
      {
        "type": "summary_queue",
        "status": "running",
        "batch_id": "...",
        "total_jobs": 10,
        "completed_jobs": 5,
        "failed_jobs": 1,
        "pending_jobs": 4
      },
      {
        "type": "content_completion",
        "status": "running",
        "pending_count": 5,
        "processing_count": 1,
        "overview": { ... }
      },
      {
        "type": "firecrawl",
        "status": "running",
        "queue_size": 3,
        "processing_count": 1
      }
    ]
  }
}
```

### GET /api/poll

前端常驻状态的单一批量对账端点（harden-go-same-origin-serving，client-poll-budget 契约）：一次请求同时返回调度器状态、标签队列计数、Embedding 队列计数、通知未读数与最近入站文章，替代前端三处独立轮询。复用分项端点的既有查询，**三个旧端点保留**（`/api/schedulers/status`、`/api/tag-queue/status`、`/api/notifications/unread-count`）供已打开的旧标签页继续工作。

`tag_queue` 与 `embedding_queue` 是日报双队列清空判据的两个环节，**量纲不同**：前者按**文章**（`tag_jobs.article_id`），后者按**标签**（`embedding_queues.tag_id`）——不得合并为同一计数。日报自动生成要求两者均 `pending + processing == 0`；只暴露标签队列会让客户端误判「队列已清空」。

`recent_ingests`（2026-12-19 `rework-home-transport-and-board-bays`，首页 ②→③ 卡车只读气泡用）：最近入站的 ≤8 篇文章，`articles.created_at DESC, articles.id DESC`，按红线 6 用 `created_at` 且**不过滤 archived**（入库流量例外，不得套到存量统计）；窄投影 `{ id, feed_id, feed_title, title, created_at }`，`feed_title` 来自 INNER JOIN `feeds`（源已删的文章自然不出现）；无文章时为 `[]`。查询失败沿既有口径整包 500（客户端保旧值、气泡不冒）。

**响应**：

```json
{
  "success": true,
  "data": {
    "schedulers": [],
    "tag_queue": { "pending": 0, "processing": 0, "completed": 0, "failed": 0, "total": 0, "completed_today": 0 },
    "embedding_queue": { "pending": 0, "processing": 0, "completed": 0, "failed": 0, "total": 0, "completed_today": 0 },
    "notifications": { "unread": 0 },
    "recent_ingests": [
      { "id": 200749, "feed_id": 11, "feed_title": "示例源", "title": "示例文章标题", "created_at": "2026-12-19T00:13:39+08:00" }
    ]
  },
  "analysis_paused": false,
  "analysis_paused_at": "",
  "ai_healthy": true,
  "ai_health_routes": [],
  "server_time": "2026-09-24T22:00:00+08:00"
}
```

`embedding_queue` 段缺失（旧后端）时客户端 SHALL 按「未知」处理，不得推断该队列已清空。

| 字段 | 说明 |
|---|---|
| `data.schedulers` | 调度器状态数组，结构同 `GET /api/schedulers/status` 的 `data` |
| `data.tag_queue` | 队列计数，结构同 `GET /api/tag-queue/status` 的 `data` |
| `data.notifications.unread` | 未读数，同 `GET /api/notifications/unread-count` |
| `analysis_paused` / `ai_healthy` / `ai_health_routes` | 顶层全局态，语义同 `GET /api/schedulers/status` 顶层字段 |
| `server_time` | 服务端时间（RFC3339），供前端时钟对齐 |

只读 demo 模式（调度器未注册）下 `data.schedulers` 为空数组、整体 HTTP 200（非 5xx，契约见 `flow/scheduler.md` 业务约束 #8）。

### GET /api/settings/proxy

读全局出站代理地址（`ai_settings.http_proxy_config`），供设置工作台「出站代理」section 回显。

```json
{ "success": true, "data": { "http_proxy_url": "http://127.0.0.1:7890", "configured": true } }
```

| 字段 | 说明 |
| --- | --- |
| `http_proxy_url` | 已配代理地址；未配为空串 |
| `configured` | `http_proxy_url` 非空即 `true` |

### POST /api/settings/proxy

写全局出站代理地址并**即时生效**（所有经 `httpclient.New` 构造的 client 共享同一 failover transport，每个请求现读，已建的常驻 client 也不用重启）。

```json
{ "http_proxy_url": "http://127.0.0.1:7890" }
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `http_proxy_url` | 是 | 代理地址，前后空白剔除；**空串 = 清除代理恢复直连**（此时回落标准库 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量）；仅接受 `http` / `https` / `socks5` |

地址非法、scheme 不支持或请求体非法 JSON → `400`（不污染全局代理状态）；写库失败 → `500`。成功返回 `{ "success": true }`。

影响范围：feed 抓取、Firecrawl、LLM 等**所有外部请求**都经此代理；回环地址（`localhost` / `127.0.0.0/8` / `::1`）**始终直连**（本地模型探测/推理不被代理拦截），代理不可达时自动熔断降级为直连（详见 [configuration.md](../configuration.md)「出站代理」节）。启动时从 `http_proxy_config` 回灌一次，因此重启后配置保持有效。
