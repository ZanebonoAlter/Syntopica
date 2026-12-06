<script setup lang="ts">
/**
 * 右栏 · 关联推荐（unify-lane-workbench 3.1 / D5，从 `LaneMemberList.vue` 迁出）。
 *
 * 推荐行展示标题、来源泳道、估算接近度，以及「加入」「定位」。
 *
 * 契约：
 * - **估算接近度**：对当前有效成员质心的实时余弦距离换算（`1 − 距离`），
 *   与成员行的归属快照**不同名不同形**（fix-lane-metric-provenance 两把尺子）；
 *   接近度不可算时不显示数字（不伪造）。
 * - **来源泳道名**：属 candidate（动态）泳道的推荐行标注改挂来源；
 *   无来源不显示装饰性标签。
 * - 保存时禁止加入，仍可定位。
 * - 组件只收 props/emit，不调 API、不存成员集合（写操作统一走 useLaneCorrection）。
 */
import { computed } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import LanePanelBody from './LanePanelBody.vue'
import type { LaneCorrectionNode } from '~/features/tags/composables/useLaneCorrection'

const props = defineProps<{
  /** 关联推荐（成员质心口径的候选；按接近度降序在 composable 层已排序）。 */
  recommendations: LaneCorrectionNode[]
  pendingIds: string[]
  readOnly?: boolean
  loading?: boolean
  error?: string | null
}>()

const emit = defineEmits<{
  /** 「＋ 加入」→ 归回本泳道（与节点卡「加入」同一语义、同一份状态）。 */
  add: [id: string]
  /** 「定位」→ 画布聚焦该节点（只改选中态）。 */
  focus: [id: string]
  retry: []
}>()

/** 标题行计数（与推荐行同源；active 只读不在列表里）。 */
const countText = computed(() => `待选 · ${props.recommendations.length}`)

function isPending(id: string): boolean {
  return props.pendingIds.includes(id)
}

/** 估算接近度（两把尺子：推荐 = 实时估算，成员 = 归属快照——不同名不同形）。 */
function proximityText(node: LaneCorrectionNode): string {
  if (node.proximity === null) return ''
  return `估算接近度 ${node.proximity.toFixed(2)}`
}
</script>

<template>
  <section class="lrl-panel" data-testid="lane-recommend-panel" aria-label="待选推荐">
    <header class="lrl-head">
      <h3 class="lrl-title">待选推荐</h3>
      <span v-if="!loading && !error" class="lrl-count" data-testid="lane-recommend-count">{{ countText }}</span>
    </header>

    <LanePanelBody test-prefix="lane-recommend" label="待选推荐" :loading="loading" :error="error" @retry="emit('retry')">
      <ul v-if="recommendations.length" class="lrl-list" data-testid="lane-recommend-list">
        <li
          v-for="node in recommendations"
          :key="node.id"
          class="lrl-row"
          :data-testid="`lane-recommend-${node.id}`"
        >
          <div class="lrl-main">
            <span class="lrl-name" :title="node.title">{{ node.title }}</span>
            <div class="lrl-meta">
              <span>{{ node.date.slice(5) }}</span>
              <span v-if="node.topicLabel" data-testid="lane-recommend-source">来自 {{ node.topicLabel }}</span>
              <span v-if="proximityText(node)" :data-testid="`lane-recommend-prox-${node.id}`">{{ proximityText(node) }}</span>
            </div>
          </div>
          <div class="lrl-actions">
            <AppButton
              variant="ghost"
              size="sm"
              :aria-label="`在画布上定位 ${node.title}`"
              :data-testid="`lane-recommend-peek-${node.id}`"
              @click="emit('focus', node.id)"
            >定位</AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              :disabled="readOnly || isPending(node.id)"
              :aria-label="`把「${node.title}」加入本泳道`"
              :data-testid="`lane-recommend-add-${node.id}`"
              @click="emit('add', node.id)"
            >＋ 加入</AppButton>
          </div>
        </li>
      </ul>
      <p v-else class="lrl-empty" data-testid="lane-recommend-empty">没有新的关联推荐。</p>
    </LanePanelBody>
  </section>
</template>

<style scoped>
.lrl-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-bottom: 1px solid var(--color-border-medium);
}

.lrl-head {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 12px 8px;
}

.lrl-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.lrl-count {
  font-size: 11px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lrl-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.lrl-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 12px;
}

.lrl-row:last-child {
  border-bottom: 0;
}

.lrl-main {
  flex: 1 1 auto;
  min-width: 0;
}

.lrl-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-primary);
}

.lrl-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  font-size: 11px;
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.lrl-actions {
  display: flex;
  flex: none;
  gap: 4px;
}

.lrl-empty {
  margin: 4px 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}
</style>
