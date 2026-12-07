<script setup lang="ts">
import { computed } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import { isLaggingAnchor, tierLabel } from '~/features/tags/components/console/boardRadarHelpers'
import type { StageLevel } from '../composables/deriveHomeMap'
import HomeBoardRanking from './HomeBoardRanking.vue'
import { activeBoards, count, percent } from './homeStationSummary'

const props = defineProps<{ snapshot: HomeMapSnapshot; level: StageLevel; loading: boolean; empty: boolean }>()
const emit = defineEmits<{ 'open-boards': [] }>()

const tierKind = { 热点: 'hot', 关注: 'attention', 常温: 'normal' } as const
const active = computed(() => activeBoards(props.snapshot))
const ranking = computed(() => {
  const overview = props.snapshot.overview
  const activeIds = active.value && new Set(active.value.map(board => board.id))
  return (overview?.boards ?? []).flatMap((row) => {
    if (activeIds && !activeIds.has(row.boardId)) return []
    if (row.dataUnavailable || row.attention === null || isLaggingAnchor(row.anchorDate, overview?.date)) return []
    const tier = tierLabel(row.attention)
    return tier ? [{ id: row.boardId, label: row.label, attention: row.attention, tier: tierKind[tier], tierLabel: tier }] : []
  }).sort((a, b) => b.attention - a.attention)
})
const normalCount = computed(() => ranking.value.filter(row => row.tier === 'normal').length)
const rate = computed(() => {
  const stats = props.snapshot.boardHitStats
  if (stats?.windowDays !== 7) return null
  const totals = stats.items.reduce((acc, row) => ({
    articles: acc.articles + row.articles,
    inBoard: acc.inBoard + row.inBoard,
  }), { articles: 0, inBoard: 0 })
  return totals?.articles ? percent(totals.inBoard / totals.articles) : null
})
const verdict = computed(() => {
  if (props.loading) return ''
  if (props.empty) return '第一批标签打出来后才会有版块'
  const top = ranking.value[0]
  return top ? `${top.label} · ${top.tierLabel}档` : ''
})
</script>

<template>
  <p class="dock-verdict">{{ verdict }}</p>
  <div class="dock-visual">
    <AppSkeleton v-if="loading" variant="rect" height="100%" aria-hidden="true" />
    <HomeBoardRanking
      v-else-if="!empty && ranking.length" :rows="ranking"
      :attention-count="ranking.length - normalCount" :normal-count="normalCount"
    />
  </div>
  <div class="dock-meta">
    <template v-if="!loading && !empty">
      <span v-if="active" class="meta-secondary">活跃 {{ count(active.length) }} 个</span>
      <span v-if="rate !== null" class="meta-secondary">归板率 {{ rate }}（近 7 天）</span>
    </template>
  </div>
  <div class="dock-stage-action">
    <template v-if="!loading && !empty">
      <AppButton class="dock-secondary" size="sm" variant="ghost" @click="emit('open-boards')">
        {{ level === 'unknown' ? '选叙事工坊' : '进叙事工坊' }}
      </AppButton>
    </template>
  </div>
</template>
