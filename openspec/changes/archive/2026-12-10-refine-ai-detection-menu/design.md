# refine-ai-detection-menu · 设计

## Context

当前状态：文章详情「更多操作」菜单的「手动操作」分组固定渲染三项——「标记为疑似 AI 生成」「取消疑似 AI 标记」「交由模型重新判定」。后两项并列存在，用户无法从菜单判断当前这篇文章是否已经被标记过；「交由模型重新判定」这个文案也读不出点下去会发生什么。

本文档只说明「怎么改」，为什么改见 `proposal.md`，行为契约见 `specs/ai-generated-article-detection/spec.md`。

约束：

- 判定状态字段已经是前端一等公民：`Article.aiDetectionStatus`（`front/app/types/article.ts`），归一化在 `front/app/api/normalizers/article.ts` 完成，`isAiSuspect`（`front/app/utils/aiDetection.ts`）是现成的状态判断工具。
- 菜单宿主 `ArticleContentView.vue` 已经把**合并后**的文章整条传给菜单（`article: mergedArticle.value`），人工标记成功后 `useArticleContentView.handleManualAiDetection` 会把新的 `aiDetectionStatus` 合并回宿主，因此菜单能拿到最新状态，**不需要**新增 prop。
- 后端接口与判定链路不动：本次不碰 `POST /api/articles/:id/ai-detection/recheck`，不碰 `manual-ai-detection` 的请求体。

## Goals / Non-Goals

Goals：

- 人工标记项按判定状态互斥渲染，菜单宽度与项数不增。
- 交回模型判定的入口文案改成用户原话「判定是否AI生成」。
- 判定状态改变后菜单项即时跟着变（不刷新页面）。

Non-Goals：

- 不改判定阈值、不改判定能力绑定、不改判定入队时机与优先级。
- 不加批量操作、不加二次确认弹窗、不调整菜单位置与图标语义。
- 不动后端任何代码。

## Decisions

### D1. 互斥判断放在菜单组件内，用现成工具函数读判定状态

- **结论**：在 `ArticleStatusMenu.vue` 内新增一个计算属性 `isSuspect = isAiSuspect(props.article?.aiDetectionStatus)`，据此二选一渲染人工标记项。
- **落点**：`front/app/features/articles/components/ArticleStatusMenu.vue`
- **取舍**：不选「两项都渲染、靠 `disabled` 表达互斥」——菜单里放一个永远点不动的项，会让人以为还有第三种状态；不选「宿主新增一个 `showCancelDetection` 布尔 prop 传进来」——判定状态已经在 `props.article` 里，再加一个 prop 就是同一份事实的两个来源，宿主与菜单可能不同步。

### D2. 文案直白化，用用户原话，不加解释性后缀

- **结论**：「交由模型重新判定」→「判定是否AI生成」。
- **落点**：`front/app/features/articles/components/ArticleStatusMenu.vue`
- **取舍**：不选「重新判定（AI）」或「判定是否 AI 生成（交回模型）」——用户原话就是「判定是否AI生成」，菜单项短、往下一眼能扫完，加后缀会把菜单一格拉长；组件 props 的注释里保留「交回模型判」的语义说明。

### D3. 后端与接口零改动

- **结论**：本次只改前端呈现层，接口、请求体、判定语义全部沿用现状。
- **落点**：无代码落点：proposal.md，因为本次只改前端呈现，后端接口与判定语义均不变
- **取舍**：不选「顺手把后端也加个 /recheck 之类的别名接口」——需求只是改文案和显示条件，加接口属于范围蔓延。

## 核心逻辑（伪代码）

关键数据结构：不变——`Article.aiDetectionStatus?: 'unknown' | 'suspect' | 'not_ai'`。

```ts
// ArticleStatusMenu.vue（组件内）
const isSuspect = computed(() => isAiSuspect(props.article?.aiDetectionStatus))

// 菜单项构造（伪代码，只列本 change 涉及的两项）
if (props.showManualDetectionAction) {
  items.push({
    kind: 'action',
    // 互斥二选一：suspect → 取消；其余 → 标记
    label: isSuspect.value ? '取消疑似 AI 标记' : '标记为疑似 AI 生成',
    icon: isSuspect.value ? 'mdi:check-circle-outline' : 'mdi:robot-outline',
    disabled: props.actionBusy || props.manualDetectionLoading,
    onSelect: () => emit('manual-ai-detection', isSuspect.value ? 'not_ai' : 'suspect'),
  })
  items.push({
    kind: 'action',
    label: '判定是否AI生成',
    icon: 'mdi:refresh',
    disabled: props.actionBusy || props.manualRecheckLoading,
    spinning: props.manualRecheckLoading,
    onSelect: () => emit('recheck-ai-detection'),
  })
}
```

控制流与边界分支：

1. `props.article` 为 `null`（宿主未加载完）：`isAiSuspect(undefined)` 返回 `false` → 渲染「标记为疑似 AI 生成」，不崩。
2. 判定状态为 `unknown` / `not_ai`：渲染「标记为疑似 AI 生成」，点击发 `suspect`。
3. 判定状态为 `suspect`：渲染「取消疑似 AI 标记」，点击发 `not_ai`。
4. `actionBusy` 为真：两项都置灰（既有行为，不变）。
5. `manualRecheckLoading` 为真：模型判定项转圈并置灰（既有行为，不变）。
6. 人工标记失败：`manualActionError` 仍走菜单内联错误位（既有行为，不变）。

## Risks / Trade-offs

- [Risk] 判定期望「用户手动标了 suspect 后菜单立刻变」——若宿主的合并逻辑没把新状态写回 `mergedArticle`，菜单项会停留在旧态 → Mitigation：实现时在 `ArticleStatusMenu.test.ts` 用 `setProps({ article: {...article, aiDetectionStatus: 'suspect'} })` 验证重渲染；实现阶段核对 `useArticleContentView.handleManualAiDetection` 已 `syncCurrentArticle(mergeArticlePutResponse(...))` 写入 `aiDetectionStatus`（已确认写入）。
- [Risk] 既有测试断言的是「两项都在」，改互斥后会红 → Mitigation：测试文件同步改写（任务 1.3），并在验证节跑该文件单测。
- [Trade-off] 互斥后菜单项变少，取消了「先看一眼另一个选项在不在」的可能 —— 这正是用户要的效果（不用再猜当前状态）。

## Migration Plan

无数据迁移、无接口变更、无配置变更。前端静态产物重新构建部署即可（`bash scripts/dev/deploy-frontend.sh`）。回滚 = 还原前端代码。

## Open Questions

无。
