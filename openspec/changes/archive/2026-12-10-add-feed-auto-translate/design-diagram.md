# add-feed-auto-translate · 设计图

> 图只画稳定骨架（结构、状态、消息），易变字段名与提示词细节见 design.md「核心逻辑（伪代码）」。块前一行写这张图回答什么问题，块后一句写图不表达的约束。

## 1. 表关系

这张图回答：翻译开关、译文、翻译作业各落在哪张表，作业和文章是什么对应关系。

```mermaid
erDiagram
    FEEDS ||--o{ ARTICLES : "feed_id"
    ARTICLES ||--o| TRANSLATION_JOBS : "article_id（未完成作业至多一条）"
    FEEDS ||--o{ TRANSLATION_JOBS : "feed_id（关开关时按它清未开始作业）"
    FEEDS {
        bool auto_translate "默认 false；只影响之后入队的文章"
    }
    ARTICLES {
        string translation_status "incomplete | pending | complete | failed | skipped"
        text translated_title "译名，可空"
        text translated_content "译文正文，只经详情接口下发"
        string translation_error "失败原因，可空"
        datetime translated_at "完成时间，可空"
    }
    TRANSLATION_JOBS {
        uint article_id "FK OnDelete CASCADE"
        uint feed_id
        string status "pending | leased | completed | failed"
        int attempt_count "领取时自增"
        int max_attempts "默认 3"
        string reason "入队原因"
        bool force "手动重译标记"
        datetime available_at "退避后可执行时间"
        datetime lease_expires_at "租约到期，10 分钟"
    }
```

图不表达：部分唯一索引的 SQL、claim 的条件 UPDATE、作业清理窗口（failed 30 天 / completed 24 小时）——见 design.md D4 与伪代码「worker 主循环」。

## 2. 译文状态机

这张图回答：一篇文章的翻译状态怎么流转，哪些情况不调模型，什么时候旧译文会被清掉。

```mermaid
stateDiagram-v2
    [*] --> incomplete: 文章入库（默认）
    incomplete --> skipped: 源文以中文为主 / 无正文（不调模型）
    incomplete --> pending: 入队（feed 开关开 或 手动触发）
    pending --> pending: 作业失败未超上限（退避后重试）
    pending --> complete: 全部分段成功，整篇原子落库
    pending --> failed: 超过重试上限 / 输出截断 / 空输出
    failed --> pending: 手动重译
    skipped --> pending: 手动触发
    complete --> pending: 手动重译（旧译文保留到新译文落库）
    complete --> incomplete: 正文变更（旧译文清空；开关开则再入队）
```

图不表达：失败退避分钟数、让路打标、暂停判据——那是 worker 的事，见第 3 张图。

## 3. 入队到完成的消息顺序

这张图回答：正文就绪后谁先谁后——入队、暂停判据、给打标签让路、领取、翻译、广播的先后。

```mermaid
sequenceDiagram
    participant R as reader 入库/抓取
    participant Q as translation_jobs
    participant W as 翻译 worker
    participant G as analysispause.IsPaused
    participant T as tag_jobs
    participant AI as airouter(topic_tagging)
    participant UI as 预览 ArticleStatusMenu
    R->>Q: 正文就绪 且 feed.auto_translate → 入队（失败只记日志）
    loop 每 1 秒
        W->>G: 用户暂停 或 健康门未就绪？
        G-->>W: 结果
        W->>T: 有可立即执行的打标作业？
        T-->>W: 结果
        alt 暂停 或 打标有活
            W->>W: 本轮不领取（恢复后自动继续）
        else 可执行
            W->>Q: 条件 UPDATE 领取 1 条（租约 10 分钟，抢不到即跳过）
            W->>AI: 逐段翻译（思考档 off、纯文本、10 分钟超时）
            AI-->>W: 译文 + usage（completion_tokens ≥ max_tokens 判截断）
            W->>Q: 成功 completed / 失败 MarkFailed + 退避
            W-->>UI: WS translation_completed / translation_failed
        end
    end
```

图不表达：中文跳过、正文变更失效、手动端点的复用语义——见第 2 张图与伪代码「手动端点」。

## 4. 预览默认源与手动入口

这张图回答：打开一篇文章时正文默认显示哪一份、用户改选后保持多久、「翻译本篇」从哪进。

```mermaid
flowchart TD
    A[打开文章] --> B{有有效译文?}
    B -- 没有 --> C[正文 = 现有默认源（原文 / Firecrawl）]
    B -- 有 --> D[默认选中「译文」，标题显示译名]
    C --> G[⋯ 菜单「翻译本篇」]
    D --> H[⋯ 菜单「重新翻译」]
    D --> E{用户在 ⋯ 菜单改选源?}
    E -- 改选原始 / Firecrawl --> F[本篇保持用户选择]
    E -- 不改 --> D
    G --> I[POST /api/articles/:id/translate → job_id]
    H --> I
    I --> J[WS translation_completed → 重取详情]
    J --> B
    K[切换到另一篇文章] --> A
```

图不表达：处理详情浮层的「翻译」行、状态图标四态聚合不含翻译、feed 开关只在订阅源设置——见 ui-design.md。
