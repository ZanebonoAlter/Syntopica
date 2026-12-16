<!-- intent: pinned -->
<!-- pinned 2026-12-16T13:57:26.513Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# extract-queue-claim-skeleton · 用户意图

## 原话

- U1 「展开讲下下一刀做啥」（2026-12-16T13:53:19.039Z）
- U2 「<skill name="i-have-adhd" location="/home/zanebono/.pi/agent/git/github.com/ayghri/i-have-adhd/skills/i-have-adhd/SKILL.md">
  References are relative to /home/zanebono/.pi/agent/git/github.com/ayghri/i-have-adhd/skills/i-have-adhd.
  
  # i-have-adhd
  
  The reader has ADHD. Output is not just brief. It is 」（2026-12-16T13:55:54.319Z，原文 7053 字，截前 300 字）
- U3 「可以，开工吧」（2026-12-16T13:56:36.121Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | detection、firecrawl、tag_job 三个同构队列的 Claim 主体、MarkCompleted、MarkFailed 收敛到 `platform/queueutil` 公共泛型 helper，SQL 与行为不变（排序、限流、CAS、租约、空值守卫差异、时间字段、错误返回） | 让主线程把三个队列改后方法体与测试输出给你看：方法体只剩参数装配与一行委托，公共基座和三个仓储测试全绿 | U1、U3 |
| G2 | 其余队列（translation、embedding、merge_reembedding）、三套 Enqueue 冲突语义、表结构/索引/迁移、启动重置、Stats/backoff 与 firecrawl 命名零变化 | 让主线程搜给你看未动清单与变更文件清单 | U1、U3 |

## 不做

- N1 不统一三队列排序键（detection/tag_job 用优先级+创建时间，firecrawl 用优先级+可执行时间+id），不统一 Enqueue 去重/合并语义。（U1、U3）
- N2 不改各队列空值守卫差异（仅 detection 在 Claim/Mark 前检查空 db 返回 `gorm.ErrInvalidDB`；firecrawl/tag_job 保持无守卫），不修任何旧账。（U1、U3）
- N3 不碰 translation_jobs 的 fencing/文章状态联动、embedding/merge_reembedding 状态机、schema/索引/迁移/retention、firecrawl 改名。（U1、U3）
- N4 不新增第三方依赖；queueutil 仍只用标准库与现有 GORM。

## 来源

- U1 之后主线程给出的 B4 第二刀方案（Claim 泛型骨架 + MarkCompleted/MarkFailed）；U3 用户批准开工。
