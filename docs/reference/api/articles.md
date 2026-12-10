# 文章 Articles

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/articles/stats` | 文章统计 |
| GET | `/api/articles` | 文章列表 |
| GET | `/api/articles/:article_id` | 单篇文章 |
| POST | `/api/articles/:article_id/tags` | 重新打标签 |
| POST | `/api/articles/:article_id/translate` | 手动翻译 / 重译单篇（add-feed-auto-translate） |
| POST | `/api/articles/:article_id/ai-detection/recheck` | 重新判定疑似 AI（显式重判） |
| PUT | `/api/articles/:article_id` | 更新文章（已读/收藏/疑似 AI 人工标记） |
| PUT | `/api/articles/bulk-update` | 批量更新 |

---

### GET /api/articles/stats

```json
{
  "success": true,
  "data": { "total": 1500, "unread": 320, "favorite": 45 }
}
```

### GET /api/articles

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `page` | int | 1 | 页码 |
| `per_page` | int | 20 | 缺省 20；`≤0` 视作 20；超上限按 100 返回并记 WARN 日志 |
| `feed_id` | int | - | 按订阅源 |
| `category_id` | int | - | 按分类 |
| `uncategorized` | string | - | `true` 未分类 |
| `read` | string | - | `true`/`false` |
| `favorite` | string | - | `true`/`false` |
| `search` | string | - | 标题或描述模糊搜索 |
| `start_date` | string | - | `YYYY-MM-DD` |
| `end_date` | string | - | `YYYY-MM-DD` |
| `watched_tag_ids` | string | - | 逗号分隔的标签 ID |
| `sort_by` | string | - | `relevance`（仅 watched_tag_ids 模式下有效） |

按发布日期降序，含 `tag_count`。使用 `watched_tag_ids` 时支持 `sort_by=relevance` 按标签相关度排序。

**窄投影（slim-article-list-payload）**：列表接口只返回扫描-选择字段。列表字段：`id` / `feed_id` / `category_id` / `title` / `link` / `image_url` / `pub_date` / `author` / `read` / `favorite` / `archived` / `summary_status` / `summary_generated_at` / `firecrawl_status` / `firecrawl_error` / `firecrawl_crawled_at` / `completion_error` / `created_at` / `tag_count` / `relevance_score`（仅 `sort_by=relevance` 分支有值）/ `excerpt` / `ai_detection_status`。**不返回** `content` / `description` / `firecrawl_content` / `ai_content_summary` / `translated_content` / `translated_title`（正文类字段与译文均为**详情接口专属**），也不返回 `summary_processing_started_at` / `completion_attempts` / `content_form`——正文、译文正文与完整导语走详情接口（列表行字段集不因翻译变化，add-feed-auto-translate）。

> **疑似 AI 标记（add-ai-generated-article-detection）**：列表行只给判定状态 `ai_detection_status`（`unknown` 未判定 / `suspect` 疑似 AI 生成 / `not_ai` 已确认非 AI），**字段恒存在**（未判定也给 `unknown`，不省略键）；置信分 / 来源 / 判定时间与判定样本一律不在列表下发（见 `flow/reading.md` 约束 9）。

- `excerpt`：由 `description`（抽取后为空则回退 `content`）去 HTML 标签、还原实体、折叠空白后的纯文本，**≤200 字符**；源无实质内容（无字母/数字）时为空串 `""`；**与正文重复时（归一化后相同，或导语 ≥40 字符且被正文包含）也为空串**——去重 guard 本就会隐藏这类导语，下发只会造成首帧闪现；导语来自正文兜底（`description` 无实质文本）且该文章无 Firecrawl 正文时也为空串——展示正文就是 `content`，导语必然重复；字段恒存在。
- `per_page`：缺省 20；`≤0` 视作 20；`>100` 按 100 返回**并记一条 WARN 日志**（含请求值与路径，不再静默截断）。

### GET /api/articles/:article_id

单篇文章，附带标签列表。正文类字段（`content` / `description` / `firecrawl_content` / `ai_content_summary`）为**详情接口专属**，列表接口不返回（列表只给 `excerpt`）；本接口契约不变：

```json
{
  "success": true,
  "data": {
    "id": 42,
    "feed_id": 1,
    "category_id": 2,
    "title": "文章标题",
    "description": "...",
    "content": "...",
    "link": "https://...",
    "image_url": "https://...",
    "pub_date": "2025-03-10 08:00:00",
    "author": "...",
    "read": false,
    "favorite": false,
    "summary_status": "complete",
    "ai_content_summary": "...",
    "firecrawl_status": "completed",
    "firecrawl_content": "...",
    "ai_detection_status": "suspect",
    "ai_detection_score": 0.83,
    "ai_detection_source": "llm",
    "ai_detection_at": "2026-11-20 21:00:00",
    "translated_title": "",
    "translated_content": "",
    "translation_status": "incomplete",
    "translation_error": "",
    "translated_at": null,
    "tag_count": 3,
    "tags": [ ... ]
  }
}
```

**译文字段（add-feed-auto-translate，仅详情下发）**：

| 字段 | 类型 | 取值 / 语义 |
|------|------|------|
| `translated_title` | string | 模型译名（≤500）；未翻译或译名失败时为空串（前端回落原标题） |
| `translated_content` | string | 译文正文（Markdown）；无译文为空串。**只在详情接口下发**（`ToDictWithTranslation`） |
| `translation_status` | string | `incomplete`（未翻译）/ `pending`（排队或进行中）/ `complete` / `failed` / `skipped`（中文源文或无可译正文，零模型调用） |
| `translation_error` | string | 最近一次最终失败原因；无失败为空串 |
| `translated_at` | string\|null | 译文落库时间（CST 格式化）；无译文为 `null` |

无译文时五个字段恒存在（空串 / `incomplete` / `null`；`translation_status` 列默认 `incomplete`，存量行迁移后即为该值），与引入翻译前旧客户端兼容。`PUT /api/articles/:article_id` 与版块文章列表的响应走 `ToDict()`，**不含译文字段**。

**疑似 AI 判定四元组（详情是唯一给出完整四字段的读路径）**：

| 字段 | 类型 | 取值 / 语义 |
|------|------|------|
| `ai_detection_status` | string | `unknown`（未判定 / 未开该 feed 开关 / 判定失败）/ `suspect`（疑似 AI 生成）/ `not_ai`（已确认非 AI）；空串入库时归一为 `unknown` |
| `ai_detection_score` | float | 0-1 置信分；未判定与人工取消标记为 `0`，人工标记为界值（`suspect`=1 / `not_ai`=0） |
| `ai_detection_source` | string | `llm`（自动判定）/ `manual`（人工标记）/ 空串（未判定） |
| `ai_detection_at` | string\|null | 判定时间（CST 格式化）；未判定为 `null` |

### POST /api/articles/:article_id/tags

异步重新生成标签。接口会把任务写入 `tag_jobs` 队列，立即返回 `job_id`；前端需监听 WebSocket `tag_completed` 事件或轮询 job 状态获取最终标签结果。

```json
{
  "success": true,
  "message": "标签任务已提交，请稍后刷新查看结果",
  "data": {
    "job_id": 18,
    "article_id": 42,
    "status": "pending"
  }
}
```

对应的 WebSocket 完成消息：

```json
{
  "type": "tag_completed",
  "article_id": 42,
  "job_id": 18,
  "tags": [
    {
      "slug": "ai-agent",
      "label": "AI Agent",
      "category": "keyword",
      "score": 0.92,
      "icon": "mdi:robot"
    }
  ]
}
```

### POST /api/articles/:article_id/translate

手动翻译 / 重译单篇（add-feed-auto-translate，镜像手动打标端点）：只入队、不调模型，**不校验 `feed.auto_translate`**（开关只管自动入队）。

```json
{
  "success": true,
  "message": "翻译任务已提交，请稍后刷新查看结果",
  "data": { "job_id": 128, "article_id": 42, "status": "pending" }
}
```

| 情况 | 行为 |
|------|------|
| 文章不存在 | `404` `{"success":false,"error":"Article not found"}` |
| 无可翻译正文（`firecrawl_content` 与 `content` 都空） | `409` `{"success":false,"error":"没有可翻译的正文","code":"no_content"}`，不建作业 |
| 已有未完成作业（`pending` / `leased`） | 复用该作业，返回同一 `job_id`，不重复入队 |
| 已有有效译文 | 视为重译：置 `translation_status=pending`、作业 `force=true`，旧译文保留到新译文落库 |
| 上次最终失败 | 重新入队（`failed → pending` 语义），无单独重试端点 |
| 文章 ID 非法 | `400` `{"success":false,"error":"Invalid article ID"}` |

结果经 WebSocket 广播：完成（含「已判定无需翻译」的 `skipped`）为 `translation_completed` `{type, article_id, job_id}`，最终失败为 `translation_failed` `{type, article_id, job_id, error}`（只在 `max_attempts=3` 耗尽时发）。

### PUT /api/articles/:article_id

更新已读/收藏状态：

```json
{ "read": true, "favorite": false }
```

返回更新后的文章（含 `tag_count`）。**响应不含译文字段**（走 `ToDict()`，add-feed-auto-translate）：前端合并时对 `translated*` / `translation*` 缺键一律跳过，不得覆盖本地译文。

#### 疑似 AI 的人工标记 / 取消标记（add-ai-generated-article-detection）

复用同一 PUT 接口，与已读/收藏**正交**（不带这两个键时行为完全不变）：

```json
{ "ai_detection_status": "suspect", "ai_detection_source": "manual" }
```

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `ai_detection_status` | string | 否 | 只认 `suspect` / `not_ai` / `unknown`（大小写与首尾空白容忍）；其他值 → `400` 且不改库。`unknown` = 取消标记，同时清空 `ai_detection_score` / `ai_detection_source` / `ai_detection_at` |
| `ai_detection_source` | string | 否 | 只认 `manual`（空串仅在 `status=unknown` 时合法——取消标记本就要清空来源，与省略同义，review R-14）；伪造 `llm` 或其他值 → `400` 且不改库（服务端不允许客户端自称自动结论）。只给 `source` 不给 `status` 同样 `400` |

落库语义：标记写 `ai_detection_source=manual` + 判定时间 + 置信分界值（`suspect` 写 1、`not_ai` 写 0）；写完后**自动判定不得覆盖**（判定作业执行前会跳过已有人工结论的文章），除非用户显式调下面的重判端点。

### POST /api/articles/:article_id/ai-detection/recheck

显式重新判定（add-ai-generated-article-detection）：入队一条 `reason=manual_recheck` 的判定作业（`priority` 插到自动入队作业之前），执行时**绕过「人工结论优先」的跳过**，即自动结论可以覆盖人工结论。

- **不判 feed 开关**：`feed.ai_detection_enabled=false` 时也生效（开关管的是「内容就绪时是否自动判定」，显式重判是独立动作）。
- 不自带同步返回值：判定在 worker 侧异步执行，接口只回作业信息。

```json
{
  "success": true,
  "message": "重新判定已提交，请稍后刷新查看结果",
  "data": { "job_id": 128, "article_id": 42, "status": "pending" }
}
```

`400` 文章 ID 非法；`404` 文章不存在；`500` 入队失败或查不到作业行。重复点击不会产生第二条未完成作业（同文章 `pending`/`leased` 作业原地更新）。

### PUT /api/articles/bulk-update

至少提供一个更新字段和一个过滤条件：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `ids` | uint[] | 否 | 按 ID 列表 |
| `feed_id` | uint* | 否 | 按订阅源 |
| `category_id` | uint* | 否 | 按分类 |
| `uncategorized` | bool* | 否 | 未分类 |
| `read` | bool* | 否 | 已读状态 |
| `favorite` | bool* | 否 | 收藏状态 |

过滤优先级：`ids` > `feed_id` > `category_id` > `uncategorized`。

成功时 `message` 为受影响的行数。
