## ADDED Requirements

### Requirement: 合并端点下发最近入站文章信号

首页场景的运输物件气泡需要「最近入站的文章」这类常驻信号。合并对账端点 `/api/poll` SHALL 在既有各段之外**同请求**下发最近入站文章信号（`data.recent_ingests`），客户端 MUST NOT 为它另建周期性请求。信号 SHALL 是小量（≤ 8 条）、窄投影（`id` / `feed_id` / `feed_title` / `title` / `created_at`），按 `articles.created_at DESC, articles.id DESC` 取，不过滤 `archived`；MUST NOT 携带正文等大列。字段缺失或为空时，客户端 SHALL 视为「没有新入站」，MUST NOT 用占位或 0 填补。

#### Scenario: 最近入站文章随合并端点下发
- **WHEN** 客户端请求合并对账端点
- **THEN** 响应 SHALL 在 `data` 中给出 ≤ 8 条最近入站文章（`id` / `feed_id` / `feed_title` / `title` / `created_at`），按 `created_at` 倒序

#### Scenario: 缺失时不猜
- **WHEN** 合并对账端点的响应不含 `recent_ingests` 段
- **THEN** 客户端 SHALL 视为没有新入站（不冒气泡），MUST NOT 用占位或 0 填补
