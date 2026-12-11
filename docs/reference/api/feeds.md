# 订阅 Feeds

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/feeds` | 获取订阅列表 |
| GET | `/api/feeds/:feed_id` | 获取单个订阅 |
| GET | `/api/feeds/board-hit-stats` | 源 × 板块命中统计（只读聚合） |
| GET | `/api/feeds/ingest-stats` | 各订阅源近期入库篇数（只读聚合） |
| POST | `/api/feeds` | 创建订阅 |
| PUT | `/api/feeds/:feed_id` | 更新订阅 |
| DELETE | `/api/feeds/:feed_id` | 删除订阅 |
| POST | `/api/feeds/:feed_id/refresh` | 刷新单个订阅 |
| POST | `/api/feeds/fetch` | 预览 Feed URL |
| POST | `/api/feeds/refresh-all` | 刷新所有订阅 |

---

### GET /api/feeds

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `page` | int | 1 | 页码 |
| `per_page` | int | 20 | 每页条数，≥10000 返回全部 |
| `category_id` | int | - | 按分类过滤 |
| `uncategorized` | string | - | `true` 查未分类 |

返回带分页的订阅列表，含 `article_count` 和 `unread_count`。

### GET /api/feeds/:feed_id

单个订阅详情，含文章统计。

### GET /api/feeds/ingest-stats

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `hours` | int | 24 | 近多少小时，允许 `1`–`168`；未传或留空用默认值，非整数或超出范围返回 `400` |

按 `articles.created_at` 统计，Go 侧算出 `now - hours` 并把窗口下界作为查询参数；不用文章发布日期，也不按数据库日期截断。只读，不触发抓取或补全。入库流量统计**不过滤归档**：旧文刚入库便被归档也算入；文章总数、未读数和订阅源文章数等存量统计的归档规则不变。

`200` 示例：`{ "success": true, "data": { "hours": 24, "total": 3, "feeds": [{ "feed_id": 7, "count": 3 }] } }`。`feed_id` 是数字；`feeds` 不含窗口内零篇的源，没有入库时为 `[]`，`total` 为 `0`。查询失败返回 `500`。

### GET /api/feeds/board-hit-stats

源视角只读聚合：窗口内每个订阅源的文章三分解（入板块 / 有标签未入板块 / 未打标两分）与板块分布。全量源一次批量返回（不逐源 N+1）；**只读**：不写库、不触发打标或匹配。

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `window` | int | 7 | 统计窗口天数，白名单 `7`/`30`/`90`；非法值（如 `14`/`0`/`abc`）返回 `400`，**不回退默认值** |

返回 `{ "success": true, "data": { "items": [...] } }`，`items` 每条：

| 字段 | 类型 | 说明 |
|------|------|------|
| `feed_id` | uint | 订阅源 ID |
| `title` | string | 订阅源名 |
| `tagging_enabled` | bool | 是否开启打标（关闭的源照常返回，不特殊处理） |
| `articles` | int | 窗口内文章总数 |
| `in_board` | int | 命中文章数（去重后） |
| `tagged_no_board` | int | 有标签但未命中板块 |
| `untagged_pending` | int | 无标签且打标排队中（存在 pending/leased 任务） |
| `untagged_settled` | int | 无标签且已处理完（completed/failed/从未入队） |
| `hit_rate` | float | `in_board / articles`，`articles=0` 时为 0 |
| `boards` | array | 命中板块分布 `[{board_id, label, articles}]`，空数组非 null |

成功结果在后端进程内缓存 10 分钟，`window=7/30/90` 各自一条。缓存未命中或到期时重新查询；同窗口的并发查询合为一次，失败不缓存。

口径三条硬约束（唯一权威 `openspec/specs/tag-matching/spec.md`，唯一实现 `internal/tagmanagement/service/sourcestats/`）：

1. **按文章去重**：所有计数以文章为单位去重（`COUNT(DISTINCT id)`，布尔位用 `EXISTS` 不 JOIN），不因一篇文章多标签/多板块重复计数；
2. **含已归档文章**：窗口内 `archived=true` 的文章计入，**不过滤归档位**（高频源超 `max_articles` 被归档的文章往往是命中主力，排除会得出相反结论）；
3. **限窗口**：按 `coalesce(pub_date, created_at) >= now - window 天` 界定，不做全量统计（老文章打标覆盖低，全量会把所有老源冤枉成杂音源）。

窗口内 0 篇的源照常返回（`articles=0`、`hit_rate=0`、`boards=[]`）。恒等式：每源 `articles == in_board + tagged_no_board + untagged_pending + untagged_settled`；`boards` 各项之和可大于 `in_board`（同一文章命中多板块各计一次）。

### POST /api/feeds

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `url` | string | 是 | RSS feed URL |
| `title` | string | 否 | 不传时取 feed 自身标题，取不到才默认 `Untitled Feed`；传了以传入为准 |
| `description` | string | 否 | 不传时取 feed 自身描述；传了以传入为准 |
| `category_id` | uint* | 否 | 分类 ID |
| `icon` | string | 否 | 图标值（iconify id、图片 URL，或系统本地化后的 `/icons/feeds/<id>.<ext>` 同源路径——由 RefreshFeed 自动管理，不建议手填）。传入非空值时 `icon_source` 置为 `custom`；不传则默认 `mdi:rss` + `icon_source=fallback` |
| `color` | string | 否 | 默认 `#8b5cf6` |
| `max_articles` | int | 否 | 默认 `100` |
| `refresh_interval` | int | 否 | 刷新间隔（分钟），默认 `60` |
| `ai_summary_enabled` | bool | 否 | 启用 AI 总结 |
| `article_summary_enabled` | bool | 否 | 启用文章级总结 |
| `completion_on_refresh` | bool | 否 | 刷新时自动补全 |
| `max_completion_retries` | int | 否 | 补全最大重试次数 |
| `firecrawl_enabled` | bool | 否 | 启用 Firecrawl |
| `auto_translate` | bool | 否 | 自动翻译开关（add-feed-auto-translate），默认 `false`；界面入口只在订阅源设置的处理开关组（第 6 行「自动翻译」） |

> 新建时不接受 `ai_detection_enabled`（订阅源级「AI 生成检测」开关，默认 `false`）——建后用 `PUT /api/feeds/:feed_id` 开启。

`201`：返回创建的订阅。服务端在落库后会**异步首刷一次**（解析图标、拉首批文章、写回 `last_refresh_at`），首刷结果不影响本响应，失败进 `refresh_status` / `refresh_error`。`409`：URL 已存在。

**验证失败（400）带稳定 `error_code`**（`POST /api/feeds` 与 `POST /api/feeds/fetch` 同源同分类，文案已脱敏，不含解析到的 IP / 内网 URL 原文 / 凭据）：

| error_code | 含义 |
| --- | --- |
| `target_unreachable` | 目标连不上（地址失效、DNS 失败、已配代理时的超时） |
| `proxy_required` | 未配置代理时的超时/网络不可达——可能需要出站代理 |
| `proxy_unreachable` | 已尝试代理但拨代理失败，回退直连仍失败 |
| `not_a_feed` | 返回内容不是可解析的 RSS/Atom |
| `internal_address_forbidden` | 地址解析到内网且未经端点授权 |

### PUT /api/feeds/:feed_id

只更新请求体中明确提供的字段。布尔字段需显式包含才生效。

| 字段 | 类型 | 说明 |
|------|------|------|
| `ai_detection_enabled` | bool | 「AI 生成检测」开关（add-ai-generated-article-detection，默认 `false`，逐源人工开启）。只有 `true` 时该源文章才会在三个内容就绪节点（全文抓取成功 / 抓取终态失败降级 / 未开抓取时入库）入 `detection_jobs` 判定队列；与 `tagging_enabled` 互不联动，关闭即不再产生新判定作业（存量判定结论保留） |
| `auto_translate` | bool | 「自动翻译」开关（add-feed-auto-translate，默认 `false`）。只有 `true` 时该源文章才在内容就绪节点（入库 / 全文抓取成功 / 抓取终态失败降级 / 手动抓全文完成 / 刷新判变）入 `translation_jobs`；与 `tagging_enabled` 互不联动。**关→开只影响之后入队的文章（MUST NOT 回填历史）**；**开→关在同一事务里删该 feed 的 `pending` 自动翻译作业（手动触发的不删）并把停在中途的文章复位（有译文→`complete`，否则→`incomplete`）**，正在跑的作业跑完为止 |

`GET /api/feeds` 与详情响应也回这两个字段（`feed.ToDict()` 的 `ai_detection_enabled` 与 `auto_translate`）。

传入非空 `icon` 时，`icon_source` 自动置为 `custom`（用户主权图标，后续 RefreshFeed 不会覆盖）。

### DELETE /api/feeds/:feed_id

删除订阅及其关联文章；本地化图标文件（`data/icons/feeds/<feed_id>.*`，若存在）一并清理，清理失败不阻断删除。

### GET /icons/*

静态路由，直接服务 `storage.icon_dir` 目录（默认 `data/icons`），提供本地化后的 feed 图标（如 `/icons/feeds/42.png`）。独立于前端产物托管，dev 与生产模式均可用；文件不存在返回 `404`。

### POST /api/feeds/:feed_id/refresh

后台刷新，`202 Accepted`：

```json
{ "success": true, "message": "Started refreshing feed in background" }
```

### POST /api/feeds/fetch

预览 RSS URL：

```json
{ "url": "https://example.com/feed.xml" }
```

返回 `{ "title": "...", "description": "..." }`。

### POST /api/feeds/refresh-all

`202`：

```json
{
  "success": true,
  "message": "Started refreshing all feeds in background",
  "data": { "total_feeds": 15 }
}
```
