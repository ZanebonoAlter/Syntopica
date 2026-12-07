# design-diagram · add-daily-report-regenerate-entry

> 位置约定：本文件是 change 根的非 schema 制品（不进 `openspec validate` 的 delta 解析）。
> 图只承担结构、路径与时序；结论与取舍仍由 `design.md` 的 D1–D9 承担。

## 图 1：阅读页「重新生成这一天」跨层时序

这张图回答的问题：用户点一次「重新生成这一天」，请求怎么出去、失败怎么回话、完成后正文怎么自己换新。

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant R as DailyReportReader.vue
    participant C as useConfirm（危险确认）
    participant A as POST /api/daily-reports/generate
    participant G as 后端生成闸（单板单日）
    participant W as WS daily_report_progress / daily_report_done
    participant P as getDailyReportDetail（轮询兜底）

    U->>R: 点「重新生成这一天」
    R->>C: 二次确认（整份覆盖 / 批注可能失效）
    C-->>R: 取消 或 确认
    R->>R: 取消 → 不发请求，按钮恢复可点
    R->>A: generateDailyReport({date: period_date, board_id})
    alt 早于窗口下界（today - retention_days）
        A-->>R: 4xx 超窗文案
        R-->>U: 原样透出，按钮恢复可点
    else 全局闸被定时日报占用
        A-->>R: 409 already_running
        R-->>U: 原样透出，不自动重试
    else 受理
        A-->>R: job_id
        R->>R: 记 job_id，按钮进 pending
        G->>W: 广播进度与终态（带 job_id）
        W-->>R: 事件到达
        R->>R: job_id 不匹配 → 丢弃
        R->>R: 匹配 → loadReports() 刷新正文与页边注
        Note over R,P: WS 60s 无终态 → 5s 轮询兜底
        P-->>R: status=completed 且 updated_at 变化 → loadReports()
    end
```

图不表达的约束：生成管线内部的泳道归属算法与 LLM 裁决细节（不在本 change 范围）；批注在整份覆盖后降级为文本匹配的既有行为；`retention_days` 可由 `ai_settings` 覆盖，取值由服务端下发。

## 图 2：首义/归属修正后质心立即重算

这张图回答的问题：用户改完首义点保存，质心什么时候真的变、失败时谁来兜底。

```mermaid
flowchart TD
    A[改首义 / detach / attach] --> B[事务内：写数据 + centroid_pending_recompute=true]
    B --> C{事务提交成功?}
    C -- 否 --> D[回滚：不重算，标记随事务回滚]
    C -- 是 --> E[提交后立即 RefreshBoardCentroids（受影响话题）]
    E --> F{重算成功?}
    F -- 是 --> G[质心更新 + 清 centroid_pending_recompute]
    F -- 否 --> H[保留 centroid_pending_recompute=true]
    H --> I[下一次日报生成时重试]
    G --> J[effective_from = immediate（界面不再说「次日生效」）]
```

图不表达的约束：在途日报仍可能用旧质心判定（UI 只承诺下一次触发生效）；命中计数仍由下一次日报生成维护，本次不动；质心刷新按话题串行且幂等。
