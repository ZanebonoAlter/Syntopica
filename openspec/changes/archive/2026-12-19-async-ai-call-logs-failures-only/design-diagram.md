# design-diagram · async-ai-call-logs-failures-only

> `<!-- diagrams: full -->`：改了两张表的结构与持久化属性，写入路径从「调用方同步等库」变成「缓冲 → 单 goroutine 刷批」，还有停服排空与缓冲满丢弃两条分支——光看文字容易漏掉先后顺序。

## 1. 两张表的形态

这张图回答：`ai_call_logs` 变成什么样、新增的 `ai_call_stats_hourly` 长什么样、两张表之间有没有外键。

```mermaid
erDiagram
    AI_CALL_LOGS {
        bigserial id PK
        timestamptz created_at
        text operation
        text capability
        text route_name
        text provider_name
        text model
        bool success
        bool is_fallback
        int latency_ms
        text error_code
        text session_id
        text trace_id
        jsonb token_usage "null"
        jsonb request_meta
        text prompt
        text response_snippet
    }
    AI_CALL_STATS_HOURLY {
        timestamptz bucket_start PK
        text capability PK
        text route_name PK
        text provider_name PK
        text model PK
        bigint calls
        bigint failures
        bigint degraded
        bigint latency_sum_ms
        bigint prompt_tokens
        bigint completion_tokens
        bigint unlogged
        bigint dropped
    }
    AI_CALL_STATS_HOURLY }o..|| AI_CALL_LOGS : "同一批逻辑调用的计数与行（无外键，互不依赖）"
```

图不表达的约束：`ai_call_logs` 是 **UNLOGGED**（崩溃恢复后清空）、保留 7 天、索引从 7 个减到 6 个（去掉无查询使用的 `success` 索引）；`ai_call_stats_hourly` 是普通 logged 表、不自动清理（每行很小，一年约几万行）。这些在 `design.md` D7 / D11 与迁移 `20261219_0001` 里。

## 2. 一行日志从产生到落库

这张图回答：AI 调用什么时候返回、行什么时候进库、缓冲满了和停服时各发生什么。

```mermaid
sequenceDiagram
    participant R as Router（Chat / Embed）
    participant S as Store.LogCall
    participant W as CallLogWriter.Submit
    participant G as 写库 goroutine（唯一）
    participant D as PostgreSQL

    R->>S: 组装日志行（失败行 / 成功行，带「必记」标记）
    S->>W: Submit(row)（非阻塞）
    alt 普通成功行 且 模式为 off（或 sampled 未抽中）
        W-->>S: 立即返回，行不落库
        W->>W: 小时计数 unlogged +1
    else 失败行 / 必记行 / 抽中 / 模式 all
        alt 缓冲区（2048）有空位
            W->>W: 入队，立即返回
        else 缓冲区满
            W->>W: 丢弃，dropped +1，合并一条 WARN
        end
    end
    Note over S,R: AI 调用到此已返回，不等数据库
    loop 满 50 行 或 每 1 秒
        G->>D: 多行 INSERT（token_usage 空 / 非空分两组，10s 超时）
        G->>D: 小时计数 UPSERT（增量累加，10s 超时）
    end
    Note over G,D: 停服时：HTTP 与后台 worker 全停 → FlushAndStop（≤5s）排空 → logging.Close
```

图不表达的约束：刷批失败不重试行（计入 `dropped` + WARN），计数增量失败留在内存下个 tick 再试；模式的缓存 30 秒兜底刷新、保存设置时立即刷新——都在 D2 / D4 / D10。

## 3. 一行日志要不要进缓冲

这张图回答：哪些行无条件落库、哪些看开关、`sampled` 怎么抽。

```mermaid
flowchart TD
    A[一行日志] --> B{success=false 或 带「必记」标记}
    B -- 是 --> E[进缓冲区]
    B -- 否（首次尝试即成功的成功行） --> C{ai_call_log_success_mode}
    C -- off --> U[小时计数 unlogged +1，不落库]
    C -- sampled --> N{进程内顺序号 mod 10 == 0}
    N -- 否 --> U
    N -- 是 --> E
    C -- all --> E
    E --> F{缓冲区有空位}
    F -- 否 --> X[丢弃：dropped +1，合并 WARN]
    F -- 是 --> G[等刷批]
```

图不表达的约束：「必记」= 供应商顺位迁移后成功（`idx > 0`）或同供应商结构化降级后成功（最终档位 ≠ vendor 声明档位）；embedding 缓存命中的成功行属于「首次尝试即成功」，走开关。
