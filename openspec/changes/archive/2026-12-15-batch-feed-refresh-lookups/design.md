## Context

reader/service/feed_service.go 的 RefreshFeed 先 Pluck 全历史 link，再对命中的条目 First 整行。现有唯一索引 uq_articles_feed_link 已覆盖判重键。仅调整刷新循环内的读取，不把 CleanupOldArticles、状态写回或队列内部查询纳入查重预算。新旧对照使用构造 RSS 和隔离数据，不用真库压测。

## Goals / Non-Goals

- G1：数据库返回量受本批链接数约束。设实际开始处理的非空批数为 B，正常查重 SELECT 为 B 次；不限额且 U 个唯一非空链接时 B=ceil(U/50)。不承诺数据库扫描计划或固定耗时。
- G2：正常输入下结果、顺序和任务一致，异常时防止把读失败当成新文。
- N1/N2：不调索引、拆表、改变归档留存、刷新并行度、前端或 API。

## Decisions

### D1. 文档级选变体，按首现顺序惰性分批 → G1 G2
- **结论**: 先复用 newestEntryByLink，再按原顺序收集每个非空 link 的首次位置，装满 50 或到文档尾即查即处理。只持有当前批库内投影；不遍历 map 决定写顺序。成功新增才累加，达上限即退出整个处理循环，仍执行原有成功收尾。
- **落点**: backend-go/internal/reader/service/feed_service.go:RefreshFeed
- **取舍**: 分批后再去重会跨批双写；全量加载所有正文则放大峰值。50 是初始上限，不是字节硬限制，长正文需要测峰值。

### D2. 单批一次带条件投影的查询 → G1
- **结论**: reader/repository 使用绑定参数 feed_id = ? AND link IN ?，返回专用只读结构：id、feed_id、link、归档标记及 title、description、content；后三列对已归档使用 CASE 置空，NULL archived 与原 COALESCE 口径一致。按 link 建批内索引。空批不查；任何查询错误丢弃整批并经 RefreshFeed 失败收尾，不写成功状态、不执行后续清理，保留此前成功提交。
- **落点**: 2.1
- **取舍**: 两阶段查 ID 再取正文增加往返；不取完整 RSS 正文会漏掉超出摘要的修订。禁止用裁剪行 Save 回写。失败停止是相对旧 Pluck 未检查错误的有意收紧。

### D3. 修订写入以预读值为条件 → G2
- **结论**: 比较时另建清洗摘要，不改原始投影。仅差异行以 ID、本源、链接、仍未归档及原始标题/摘要/正文匹配为 UPDATE 条件（NULL 安全，区分原值和规范化值）。零影响跳过，下次刷新再判；不以旧值覆盖并发修订。仅写成功时按原逻辑失效翻译、清旧标签、校准计数并入队。新增仍靠唯一键兜底。保留其他逐条错误处理，不在整个文档上持锁。
- **落点**: backend-go/internal/reader/service/feed_service.go:refreshExistingArticle
- **取舍**: 仅凭 ID 检查归档不能防批量预读后的过期写；原值条件会增加实质修订的参数量，需单测高修订率场景。未命中的并发冲突不加逐行重查，不引入版本列。

### D4. 保留队列契约 → G2
- **结论**: 复用 enqueueArticleProcessing，修订只传满足现有消费方所需的身份字段，抓取需 ID/Link，判定与打标按 ID，翻译依原事务重读当前源开关和文章。验证 URLSnapshot、任务原因、开关及计数，不绕过队列自己的并发保护。
- **落点**: backend-go/internal/reader/service/feed_service.go:enqueueArticleProcessing
- **取舍**: 为入队额外逐篇读整行会抵消收益；不能把未投影字段当成已知空值。

## Risks / Trade-offs

历史全量型 RSS 仍可能返回多数文章。隔离对照须分开统计查重、实际处理链与总刷新时间，冷启动单列；若长正文峰值、阅读 P95 或修订性能显著变差，先缩批复测，不通过不部署。SQL 次数和业务结果是硬条件，样本不足不宣称提速。无 DDL，回退原 reader 代码并部署即可，不回滚用户数据。
