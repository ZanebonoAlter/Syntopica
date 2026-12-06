<script setup lang="ts">
/**
 * 右栏 · 已选成员（topic-lane-subject-evidence 3.6 / I7；由原左栏 `LaneMemberList` 拆出，
 * 「已移出」段拆到 `LaneRemovedPanel.vue`）。
 *
 * 右栏三段之一：待选推荐 / **已选成员** / 已移出（本次），上下并置、各自内滚。
 *
 * 契约：
 * - **计数徽标 = 「窗口内 N · 全部 M」**（M = 本话题成员 section 总数 = 窗口内 + 窗口外，
 *   与挑选弹窗计数分开命名——那是版块候选总数）；后端没给全量口径时回退「N 条」。
 * - **成员接近度 = 归属快照口径**（「接近度 x.xx（快照）」）；估算口径只在待选推荐行
 *   （不同名不同形，fix-lane-metric-provenance）。
 * - **「更早成员 · N」折叠分组**（默认折叠）：窗口外的本话题成员，按月分堆、组内独立滚动；
 *   每条可点开节点卡（标题 / 日期 / 接近度 / 「更早成员」身份标）。
 * - **取消勾选 = 移除**（直接解除归属，不弹任何去处选择器）；与画布上「取消选中」在视觉上
 *   区分：这里用破坏性描边 + tooltip 说明，画布上是细圈。
 * - 成员行带「首义」标（该节点 ∈ 当前首义集）。
 * - 组件只收 props / emit，不调 API、不存成员集合（写操作统一走 useLaneCorrection）。
 */
import { computed, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import LanePanelBody from './LanePanelBody.vue'
import type { LaneCorrectionNode } from '~/features/tags/composables/useLaneCorrection'

const props = withDefaults(defineProps<{
  /** 本泳道成员（窗口内；计数与清单同源）。 */
  members: LaneCorrectionNode[]
  /** 更早成员（窗口外的本话题成员）；null = 后端未提供全量口径。 */
  earlyMembers?: LaneCorrectionNode[] | null
  /** 全量成员数（窗口成员 + 更早成员）；null = 无全量口径（回退只显示窗口数）。 */
  totalCount?: number | null
  /** 当前首义节点 id（成员行标「首义」）。 */
  anchorIds: string[]
  pendingIds: string[]
  draftIds?: string[]
  anchorDirty?: boolean
  readOnly?: boolean
  loading?: boolean
  error?: string | null
}>(), {
  earlyMembers: null,
  totalCount: null,
  anchorIds: () => [],
  pendingIds: () => [],
  draftIds: () => [],
})

const emit = defineEmits<{
  /** 取消勾选成员 → 移除（直接解除归属）。 */
  remove: [id: string]
  /** 「定位」→ 画布聚焦该节点（只改选中态）。 */
  focus: [id: string]
  retry: []
}>()

/** 计数徽标：全量口径可得 → 「窗口内 N · 全部 M」；不可得 → 回退「N 条」。 */
const countText = computed(() => {
  const n = props.members.length
  if (props.totalCount == null) return `${n} 条`
  return `窗口内 ${n} · 全部 ${props.totalCount}`
})

/** 更早成员按月分堆（月份倒序：最近的月份在前）。 */
interface EarlyMonthBucket {
  /** 分组键（YYYY-MM）。 */
  key: string
  /** 分组标题（如「10月」）。 */
  label: string
  nodes: LaneCorrectionNode[]
}

const earlyBuckets = computed<EarlyMonthBucket[]>(() => {
  const groups = new Map<string, LaneCorrectionNode[]>()
  for (const node of props.earlyMembers ?? []) {
    const key = node.date.slice(0, 7)
    const bucket = groups.get(key)
    if (bucket) bucket.push(node)
    else groups.set(key, [node])
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, nodes]) => ({ key, label: `${Number(key.slice(5, 7))}月`, nodes }))
})

const earlyCount = computed(() => earlyBuckets.value.reduce((sum, bucket) => sum + bucket.nodes.length, 0))

/** 「更早成员」分组是否展开（默认折叠：折叠态不占高）。 */
const earlyOpen = ref(false)
/** 打开节点卡的更早成员 id（同一时刻只开一张）。 */
const openCardId = ref<string | null>(null)

function toggleCard(id: string): void {
  openCardId.value = openCardId.value === id ? null : id
}

function isAnchor(id: string): boolean {
  return props.anchorIds.includes(id)
}

function isPending(id: string): boolean {
  return props.pendingIds.includes(id)
}

/**
 * 接近度展示（没有距离口径就不显示 —— 不伪造数字）。
 * 成员 / 更早成员 = 归属快照；估算口径在待选推荐行（不同名不同形）。
 */
function proximityText(node: LaneCorrectionNode): string {
  if (node.proximity === null) return ''
  return `接近度 ${node.proximity.toFixed(2)}（快照）`
}
</script>

<template>
  <section class="lmp-panel" data-testid="lane-members-panel" aria-label="已选成员">
    <header class="lmp-head">
      <h3 class="lmp-title">已选成员</h3>
      <span v-if="!loading && !error" class="lmp-count" data-testid="lane-members-count">{{ countText }}</span>
    </header>
    <LanePanelBody test-prefix="lane-members" label="已选成员" :loading="loading" :error="error" @retry="emit('retry')">
      <ul v-if="members.length" class="lmp-list" data-testid="lane-members-list">
        <li
          v-for="node in members"
          :key="node.id"
          class="lmp-row"
          :class="{ 'is-anchor': isAnchor(node.id) }"
          :data-testid="`lane-member-${node.id}`"
        >
          <AppButton
            variant="secondary"
            size="sm"
            icon-only
            class="size-6 shrink-0"
            role="checkbox"
            aria-checked="true"
            :disabled="readOnly || isPending(node.id)"
            title="取消勾选即移出本泳道"
            :aria-label="`${node.title} · 本泳道成员（取消勾选即移出）`"
            :data-testid="`lane-member-check-${node.id}`"
            @click="emit('remove', node.id)"
          ><span aria-hidden="true">✓</span></AppButton>
          <div class="lmp-main">
            <span class="lmp-name" :title="node.title">{{ node.title }}</span>
            <div class="lmp-meta">
              <span class="lmp-date">{{ node.date.slice(5) }}</span>
              <span v-if="proximityText(node)" class="lmp-prox" data-testid="lane-member-prox">{{ proximityText(node) }}</span>
              <span v-if="isAnchor(node.id)" class="lmp-tag" data-testid="lane-member-anchor-tag">{{ anchorDirty ? '首义草稿' : '首义' }}</span>
              <span v-if="draftIds.includes(node.id)" class="lmp-draft">未保存</span>
            </div>
          </div>
          <AppButton
            variant="secondary"
            size="sm"
            class="shrink-0"
            :aria-label="`在画布上定位 ${node.title}`"
            :data-testid="`lane-member-locate-${node.id}`"
            @click="emit('focus', node.id)"
          >定位</AppButton>
        </li>
      </ul>
      <p v-else class="lmp-empty" data-testid="lane-members-empty">窗口内没有已选成员。</p>

      <!-- 更早成员（窗口外的本话题成员）：次级子分区（默认折叠，展开后按月分堆） -->
      <details v-if="earlyCount" class="lmp-early" data-testid="lane-early-group">
        <summary class="lmp-early__summary" data-testid="lane-early-toggle">更早成员 · {{ earlyCount }}</summary>
        <div class="lmp-early__body scroll-thin">
          <div
            v-for="bucket in earlyBuckets"
            :key="bucket.key"
            class="lmp-bucket"
            :data-testid="`lane-early-month-${bucket.key}`"
          >
            <p class="lmp-bucket-title">{{ bucket.label }}</p>
            <ul class="lmp-list lmp-list--bucket scroll-thin">
              <li
                v-for="node in bucket.nodes"
                :key="node.id"
                class="lmp-row lmp-row--early"
                :class="{ 'is-open': openCardId === node.id }"
                :data-testid="`lane-early-member-${node.id}`"
              >
                <AppButton
                  variant="ghost"
                  size="sm"
                  class="lmp-early__open"
                  :aria-label="`查看「${node.title}」的节点卡`"
                  :data-testid="`lane-early-peek-${node.id}`"
                  @click="toggleCard(node.id)"
                >
                  <span class="lmp-date">{{ node.date.slice(5) }}</span>
                  <span class="lmp-name" :title="node.title">{{ node.title }}</span>
                </AppButton>
                <span v-if="isAnchor(node.id)" class="lmp-tag" data-testid="lane-early-anchor-tag">{{ anchorDirty ? '首义草稿' : '首义' }}</span>
                <span v-if="draftIds.includes(node.id)" class="lmp-draft">未保存</span>
                <!-- 节点卡（更早成员不在画布上：无画布定位） -->
                <div v-if="openCardId === node.id" class="lmp-card" :data-testid="`lane-early-card-${node.id}`">
                  <strong class="lmp-card__title">{{ node.title }}</strong>
                  <span class="lmp-card__meta">
                    {{ node.date }}<template v-if="proximityText(node)"> · {{ proximityText(node) }}</template>
                  </span>
                  <span class="lmp-card__meta">更早成员</span>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </details>
    </LanePanelBody>
  </section>
</template>

<style scoped>
.lmp-panel {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  min-height: 0;
  min-width: 0;
  border-bottom: 1px solid var(--color-border-medium);
}

.lmp-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 12px 8px;
  flex: none;
}

.lmp-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.lmp-count {
  font-size: 11px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lmp-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.lmp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 12px;
}

.lmp-row:last-child {
  border-bottom: 0;
}

.lmp-main {
  flex: 1 1 auto;
  min-width: 0;
}

.lmp-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.lmp-date {
  flex: none;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lmp-name {
  display: block;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-primary);
  line-height: 15px;
}

.lmp-row.is-anchor .lmp-name {
  color: var(--color-accent-hover);
}

.lmp-tag {
  flex: none;
  font-size: 10px;
  color: var(--color-accent-hover);
  border: 1px dashed var(--color-accent);
  border-radius: 3px;
  padding: 0 4px;
}

.lmp-prox {
  font-size: 10px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.lmp-draft {
  font-size: 11px;
  color: var(--color-accent-hover);
}

.lmp-empty {
  margin: 4px 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

/* ---------- 更早成员：次级子分区（从属「已选成员」，视觉降级 + 明确分隔） ---------- */
.lmp-early {
  margin-top: 3px;
  border-top: 1px dashed var(--color-border-strong);
}

.lmp-early__summary {
  min-height: 28px;
  padding: 5px 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: background-color var(--duration-fast) ease-out;
}

.lmp-early__summary:hover {
  background: var(--color-bg-hover);
}

.lmp-early__body {
  max-height: 190px;
  overflow: auto;
  overscroll-behavior: contain;
}

.lmp-bucket + .lmp-bucket {
  margin-top: 6px;
}

.lmp-bucket-title {
  margin: 6px 0 2px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}

/* 每一堆内部独立滚动（不让某一堆吃掉整块高度）。 */
.lmp-list--bucket {
  max-height: 110px;
  overflow: auto;
}

.lmp-row--early {
  flex-wrap: wrap;
}

.lmp-row--early .lmp-date,
.lmp-row--early .lmp-name {
  color: var(--color-text-secondary);
}

.lmp-early__open {
  flex: 1 1 auto;
  min-width: 0;
  text-align: left;
}

/* 节点卡（更早成员不在画布上：无画布定位）。 */
.lmp-card {
  flex: 1 0 100%;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 4px 0 6px;
  padding: 6px 8px;
  border: 1px solid var(--color-border-medium);
  border-radius: 4px;
  background: var(--color-bg-base);
}

.lmp-card__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lmp-card__meta {
  font-size: 10px;
  color: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}
</style>
