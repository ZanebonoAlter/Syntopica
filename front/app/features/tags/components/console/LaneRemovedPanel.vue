<script setup lang="ts">
/**
 * 右栏 · 已移出（本次）（topic-lane-subject-evidence 3.6 / I7；由原左栏 `LaneMemberList` 拆出，
 * 成员段在 `LaneMemberPanel.vue`）。
 *
 * 右栏三段之一：待选推荐 / 已选成员 / **已移出（本次）**，上下并置、各自内滚。
 *
 * 契约：
 * - 只装**本轮会话**移走的节点（刷新页面即清空，符合「本次」语义）；每条带「↩ 加回来」
 *   （归回本泳道，归属置信 manual）。
 * - 段常驻：没有移出节点时显示段内空态（右栏三段不因数据为空而消失）。
 * - 组件只收 props / emit，不调 API、不存成员集合（写操作统一走 useLaneCorrection）。
 */
import AppButton from '~/components/ui/AppButton.vue'
import LanePanelBody from './LanePanelBody.vue'
import type { LaneCorrectionNode } from '~/features/tags/composables/useLaneCorrection'

const props = withDefaults(defineProps<{
  /** 本次移出的节点。 */
  removed: LaneCorrectionNode[]
  pendingIds: string[]
  draftIds?: string[]
  readOnly?: boolean
  loading?: boolean
  error?: string | null
}>(), {
  pendingIds: () => [],
  draftIds: () => [],
})

const emit = defineEmits<{
  /** 「加回来」→ 归回本泳道。 */
  restore: [id: string]
  retry: []
}>()

function isPending(id: string): boolean {
  return props.pendingIds.includes(id)
}
</script>

<template>
  <section class="lrp-panel" data-testid="lane-removed-group" aria-label="已移出（本次）">
    <header class="lrp-head">
      <h3 class="lrp-title">已移出（本次）</h3>
      <span v-if="!loading && !error" class="lrp-count" data-testid="lane-removed-count">{{ removed.length }} 条</span>
    </header>
    <LanePanelBody test-prefix="lane-removed" label="已移出" :loading="loading" :error="error" @retry="emit('retry')">
      <ul v-if="removed.length" class="lrp-list" data-testid="lane-removed-list">
        <li
          v-for="node in removed"
          :key="node.id"
          class="lrp-row"
          :data-testid="`lane-removed-${node.id}`"
        >
          <div class="lrp-main">
            <span class="lrp-name" :title="node.title">{{ node.title }}</span>
            <span class="lrp-date">{{ node.date.slice(5) }}</span>
            <span v-if="draftIds.includes(node.id)" class="lrp-draft">未保存</span>
          </div>
          <AppButton
            variant="secondary"
            size="sm"
            class="shrink-0"
            :disabled="readOnly || isPending(node.id)"
            :aria-label="`把「${node.title}」加回本泳道`"
            :data-testid="`lane-restore-${node.id}`"
            @click="emit('restore', node.id)"
          >↩ 加回来</AppButton>
        </li>
      </ul>
      <p v-else class="lrp-empty" data-testid="lane-removed-empty">本次未移出节点。移出后可在这里加回。</p>
    </LanePanelBody>
  </section>
</template>

<style scoped>
.lrp-panel {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  min-height: 0;
  min-width: 0;
}

.lrp-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 12px 8px;
  flex: none;
}

.lrp-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.lrp-count {
  font-size: 11px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lrp-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.lrp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 37px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 12px;
}

.lrp-row:last-child {
  border-bottom: 0;
}

.lrp-main {
  flex: 1 1 auto;
  min-width: 0;
}

.lrp-name {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-secondary);
  text-decoration: line-through;
  line-height: 15px;
}

.lrp-date {
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lrp-draft {
  margin-inline-start: 6px;
  color: var(--color-accent-hover);
  font-size: 11px;
}

.lrp-empty {
  margin: 4px 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}
</style>
