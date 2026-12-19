# fix-section-embedding-unmatched-lanes · 设计

## Context

动机见 `proposal.md` §Why，调查记录见 `docs/research/daily-report-section-embedding-unmatched/explore-findings.md`。约束现状：

- section 向量在 `backend-go/internal/topicgraph/service/daily_report_orchestrator.go:318-336` **整份日报一次批量**调用；失败只 `Warnf`，section 向量保持空串，落库为 NULL（`Omit("embedding")`）。成功但向量数不足时静默不写（同一处 `else if`）。
- airouter 对每个 binding 只做一次 200ms 退避重试（`platform/airouter/router.go:804-848`），最终错误是 `errors.Join` 各 binding 的 `ProviderError` 包装；`ProviderError.Retryable` 标记网络类 / 限流类失败。
- 归属在 `SaveReport` 事务内完成（`repository/daily_report_assignment.go:147-156`）：无向量的 section 必走 `planUnanchoredSection` → `TopicConfUnmatched`（`repository/daily_report_lane_fallback.go:174,221`），**没有不依赖向量的归属兜底**。
- 前端分区：`front/app/features/tags/components/daily-report/dailyReportMagazine.ts:61-70` 按 `topic_status_at_report === 'active'` 分「关心的话题 / 其他动态」，unmatched section 的该字段为 NULL → 落「其他动态」。
- 线索行动作：`DailyReportTopicSection.vue:487-490` 把 `section.persistent_topic_id` 作为 `topic-id` 传给 `KeyEventMarkerActions.vue`；`topicId` 为 null 时按钮禁用并渲染「无有效话题归属，不能标记」（`:33`、`:84-86`）。
- 阅读台工具栏已有「重新生成这天」（`DailyReportReader.vue` `handleRegenerate`，带二次确认、进行中态、`regenerateBlockedReason` 守卫）。
- 约束：`topic_match_confidence` 四态口径、unmatched 仅限「embedding 为空」这一例外、无归属新标记返回 400——均不改。

## Goals / Non-Goals

**Goals:**

- 向量服务短暂抖动不再让整份日报掉出话题泳道。
- 真没归上时，用户在页面上看得到「几个分区、为什么、怎么办」，且线索行不再满屏重复。
- 零表结构变更、零 API 变更、不动 airouter 与归属算法。

**Non-Goals:**

- 不做「补向量并自动重新归属」（需新端点，用户选小修）。
- 不处理历史已落库的 unmatched 分区（靠重新生成）。
- 不改 watch 物化分区（设计上无话题）的任何呈现。

## Decisions

### D1. 重试放在 orchestrator 的 section 向量步骤（service 层 helper），不动 airouter 通用重试

- **结论**：新增 `embedSectionTexts`，把「调用 + 判定 + 等待 + 重试」收敛成一个可单测的函数；orchestrator 只换调用点。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_section_embed.go:embedSectionTexts`
- **取舍**：否「调大 airouter 的 200ms 单次重试」——它对所有 capability 生效，影响面大，且无法表达「泳道归属完全依赖这一步、值得多等」；否「拆小批量逐段调用」——请求数变多、代码更复杂，治不了服务整体抖动（本次 3 个 section 本来就是一批）。

### D2. 重试判据与节奏：可重试错误或向量数不足才重试；最多 3 次尝试，间隔 2s / 6s；上下文取消立即退出

- **结论**：`ProviderError.Retryable`（经 `errors.As` 穿透 Join 与 `%w` 包装，并遍历 Join 的每个子错误——任一绑定可重试即重试）、provider 返回空结果（`Code=no_response`，等价于向量数 0 < 输入数）或返回向量数 < 输入数才重试；重试额度由 `sectionEmbedRetryBackoffs` 的长度决定；等待走包级缝 `sectionEmbedSleep`，`ctx.Done()` 优先。
- **落点**：Scenario「不可重试错误不重试」
- **取舍**：否「无条件重试」——输入非法这类永久失败白等 8 秒；否「更长 / 无限退避」——多版块串行时不能让一个坏服务拖垮整晚（生成任务 30 分钟预算）；否「`ai_settings` 在线可配」——这不是泳道匹配阈值的范围（红线 7），没有在线调参诉求，常量 + 包级缝足够。

### D3. 重试耗尽保持现有降级，只把日志从 warn 升到 error；不加表字段、不加报告级状态

- **结论**：失败后 section 无向量 → unmatched → `persistent_topic_id` NULL，日报照常生成；日志写版块 id / 尝试次数 / 受影响 section 数 / 后果。任务上下文被取消不在此列——只记 warn，不按「向量服务失败」记 error。
- **落点**：`backend-go/internal/topicgraph/service/daily_report_orchestrator.go`
- **取舍**：否「新增 report 级 degraded 标记列」——section 的 `topic_match_confidence='unmatched'` 已是持久化的可判定信号，零迁移；否「失败即中止日报生成」——把一次向量抖动升级成整份日报没有，比泳道没分上更糟。

### D4. 前端判定口径：`topic_match_confidence === 'unmatched'` 的 section 即「向量缺失未归属」

- **结论**：`dailyReportMagazine.ts` 新增纯函数 `countUnmatchedSections(sections)`，阅读台与线索行宿主共用同一口径。
- **落点**：`front/app/features/tags/components/daily-report/dailyReportMagazine.ts:countUnmatchedSections`
- **取舍**：否「按 `persistent_topic_id == null` 判」——会把设计上无话题的 watch_keyword 分区也算进去，提示会说谎；否「后端新增报告级聚合字段」——读接口不必为一个计数改契约，前端派生即可。

### D5. 提示放正文列最上方，动作只有「重新生成这天」且复用 `handleRegenerate`

- **结论**：新组件 `DailyReportUnmatchedNotice`（`count` / `regenerating` / `blockedReason` + `regenerate` 事件），作为阅读台 `<main class="drm-content">` 的第一个子节点，位于关注索引与分区列表之前。
- **落点**：`front/app/features/tags/components/daily-report/DailyReportUnmatchedNotice.vue`
- **取舍**：否「放进工具栏」——工具栏是日期导航，一条长句会把窄屏挤爆，且用户是在看到满屏「不能标记」时才需要解释，提示应紧贴出问题的内容；否「新增『补向量并重新归属』轻量动作」——需要新端点（用户已选小修），重新生成是现成的完整恢复路径；否「新弹窗 / 新确认」——重新生成自带二次确认。

### D6. unmatched 分区的线索行不再渲染无归属说明，按钮禁用 + title 保留

- **结论**：`KeyEventMarkerActions` 新增 `suppressUnownedNote` prop；宿主对 `topic_match_confidence === 'unmatched'` 的 section 传 true。
- **落点**：`front/app/features/tags/components/KeyEventMarkerActions.vue:suppressUnownedNote`
- **取舍**：否「删掉所有线索行的无归属说明」——单条无归属的健康日报没有报告级提示，就地说明仍是对 add-topic-key-event-markers「无归属显示说明」的兑现；否「隐藏标记按钮」——disabled + title 是现有可发现性来源，隐藏后用户反而不知道这里有功能。

### D7. 提示用关注级告警语义，只用 token，不加符号

- **结论**：浅底 `--color-warning-subtle` + 左侧 2px 竖线 `--color-warning` + 文字 `--color-warning-text`，正文级小字；editorial / dark 都走 token。
- **落点**：`front/app/features/tags/components/daily-report/DailyReportUnmatchedNotice.vue`
- **取舍**：否「停摆级（error）」——日报仍可读、多数功能可用，只是部分分区缺归属；否「toast」——toast 会消失，而这是这份日报的持续状态。

## 核心逻辑（伪代码）

### 关键数据结构（签名级）

```
// package service — daily_report_section_embed.go
type embedFunc = func(ctx, req airouter.EmbeddingRequest, cap airouter.Capability) (*airouter.EmbeddingResult, error)  // 既有类型，复用

var sectionEmbedRetryBackoffs = [...]time.Duration{2 * time.Second, 6 * time.Second}   // 第 n 次重试前的等待；长度 = 重试次数
var sectionEmbedSleep = func(ctx, d time.Duration) error                                // 包级缝，测试替换
    select { case <-ctx.Done(): return ctx.Err(); case <-time.After(d): return nil }

func embedSectionTexts(ctx, embed embedFunc, req airouter.EmbeddingRequest, want int) (result *EmbeddingResult, attempts int, err error)
func isRetryableEmbedErr(err error) bool          // errors.Is(errShortEmbedResult) || 任一（递归遍历 Unwrap() []error）*ProviderError 满足 Retryable || Code=="no_response"
var errShortEmbedResult = errors.New("embedding result shorter than input")             // 哨兵：向量数不足视同可重试失败
```

### 主流程

```
embedSectionTexts:
  attempts = 0
  loop:
    attempts += 1
    result, err = embed(ctx, req)
    if err == nil && result != nil && len(result.Embeddings) >= want:  return result, attempts, nil       // 成功
    if err == nil:                                                     err = fmt.Errorf("%w: got %d want %d", errShortEmbedResult, len(result.Embeddings), want)
    if !isRetryableEmbedErr(err):                                      return nil, attempts, err   // 不可重试：立刻放弃
    if attempts > len(sectionEmbedRetryBackoffs):                      return nil, attempts, err   // 重试额度用尽
    if sleepErr = sectionEmbedSleep(ctx, sectionEmbedRetryBackoffs[attempts-1]); sleepErr != nil:
                                                                      return nil, attempts, sleepErr   // 等待中取消 → 立即返回

orchestrator — section 向量步骤:
  embedTexts, embedIndices = 逐 section 组装内容化文本（不变）
  if len(embedTexts) == 0: 跳过（不变）
  result, attempts, err = embedSectionTexts(spanCtx, airouter.NewRouter().Embed,
                        req{Input: embedTexts, Operation: "section.embedding", Metadata{operation, board_id}}, len(embedTexts))
  if err != nil:
      if ctx 已取消（Canceled / DeadlineExceeded）: Warnf("… cancelled … after %d attempts")
      elif attempts > 1: Errorf("daily-report: section embedding failed for board %d after %d attempts: %v (%d sections stay without embedding → unmatched)", ...)
      else:            Warnf(既有文案)
  else: for j, idx in embedIndices: sections[idx].Embedding / EmbeddingModel = result[j]（不变）
  → SaveReport 事务内 assignAndUpdateTopics：无向量 section → planUnanchoredSection → unmatched（不变）

阅读台:
  unmatched = countUnmatchedSections(selectedDetail.sections)        // topic_match_confidence === 'unmatched'
  <main class="drm-content">
    <DailyReportUnmatchedNotice v-if 渲染条件由组件内 count>0 决定
        :count="unmatched" :regenerating="regenerating" :blocked-reason="regenerateBlockedReason" @regenerate="handleRegenerate"/>
    …关注索引、qualityZones 分区列表（不变）
  线索行（DailyReportTopicSection）:
    <KeyEventMarkerActions … :topic-id="section.persistent_topic_id"
        :suppress-unowned-note="section.topic_match_confidence === 'unmatched'"/>
    → suppress 为 true 时 hasDetail 不含「无有效话题归属，不能标记」；按钮仍 disabled，title 保留原因
```

### 失败与边界

```
- embed 返回 (nil, nil)：len(nil) == 0 < want → 按向量数不足处理，不 panic。
- 进入步骤前 ctx 已取消：首次调用失败（可重试）→ sleep 立即返回 ctx.Err() → 返回，不发第二次请求。
- want == 0：调用点不会进入（len(embedTexts) > 0 才调用）；helper 对 want == 0 的非 nil 结果直接成功返回。
- 多版块串行 + 向量服务整体停摆：每份日报最多多等 2s + 6s，互不影响；日志逐版块留痕。
- 提示组件：count == 0 → 整块 v-if 不渲染（非 visibility:hidden）；regenerating → 按钮 loading + disabled；
  blockedReason 非空 → disabled + title = 原因；双主题只取 token。
- 重新生成后 selectedDetail 换成新日报（:key = report.id 触发翻页）→ unmatched 计数重算 → 无 unmatched 则提示自然消失。
- 重新生成后向量仍失败：提示再次出现（count 取新值），不会出现「提示消失但分区仍无归属」。
```

## Risks / Trade-offs

- [向量服务长时间停摆时每份日报多等约 8 秒] → 只在失败路径等待；在生成任务 30 分钟预算内；日志逐版块留痕便于定位。
- [重新生成会重跑聚类与 LLM，内容可能变] → 按钮走既有二次确认（确认框已写明整份覆盖）；提示文案只说「重新生成后会重新归属」，不承诺内容不变。
- [unmatched 口径依赖后端常量字符串] → 前端类型注释已有同一取值集（`dailyReports.ts` `'anchor_hit' | 'auto_new' | 'unmatched'`），本 change 把判定收敛到 `countUnmatchedSections` 一处并加单测。
- [历史日报超出重建窗口] → 按钮禁用并给出拦截原因（复用 `regenerateBlockedReason`），提示文字仍如实说明现状。

## Migration Plan

- 无表结构、无配置、无 API 变更；部署即生效。
- 回滚：还原 orchestrator 调用点与前端三处文件即可，没有数据需要回滚。
- 12-18 日本新闻日报的数据修复：部署后等模型服务可达，在阅读台点「重新生成这天」。
