<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  rows?: ReadonlyArray<{
    id: string | number
    label: string
    attention?: number | null
    tier?: 'hot' | 'attention' | 'normal'
  }>
  attentionCount?: number | null
  normalCount?: number | null
}>()

const rows = computed(() => props.rows?.slice(0, 4) ?? [])
const maxAttention = computed(() => Math.max(0, ...rows.value.map(row => row.attention ?? 0)))
const hasTierCounts = computed(() => props.attentionCount != null || props.normalCount != null)
const tierTotal = computed(() => props.attentionCount != null && props.normalCount != null
  ? props.attentionCount + props.normalCount
  : 0)

function barWidth(attention: number): string {
  return `${maxAttention.value > 0 ? attention / maxAttention.value * 100 : 0}%`
}
</script>

<template>
  <div class="home-board-ranking">
    <ol v-if="rows.length" class="home-board-ranking__list" aria-label="今日版块热度前四">
      <li
        v-for="(row, index) in rows"
        :key="row.id"
        class="home-board-ranking__row"
        :data-tier="row.tier"
        :style="row.attention != null ? { '--rank-width': barWidth(row.attention) } : undefined"
      >
        <span class="home-board-ranking__rank">{{ index + 1 }}</span>
        <span class="home-board-ranking__name">{{ row.label }}</span>
        <span v-if="row.attention != null" class="home-board-ranking__score">{{ row.attention.toFixed(1) }}</span>
      </li>
    </ol>
    <div v-if="hasTierCounts">
      <div class="home-board-ranking__legend">
        <span v-if="attentionCount != null">关注 {{ attentionCount }}</span>
        <span v-if="attentionCount != null && normalCount != null" aria-hidden="true"> · </span>
        <span v-if="normalCount != null">常温 {{ normalCount }}</span>
      </div>
      <div v-if="tierTotal > 0" class="home-board-ranking__band" aria-hidden="true">
        <span v-if="attentionCount" :style="{ flex: attentionCount }" data-tier="attention" />
        <span v-if="normalCount" :style="{ flex: normalCount }" data-tier="normal" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-board-ranking {
  display: flex;
  flex-direction: column;
  inline-size: 100%;
  min-inline-size: 0;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.home-board-ranking__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.home-board-ranking [data-tier='hot'] { --rank-color: var(--color-accent); }
.home-board-ranking [data-tier='attention'] {
  --rank-fill: color-mix(in srgb, var(--color-accent) 35%, transparent);
}
.home-board-ranking [data-tier='normal'] { --rank-color: var(--color-text-muted); }

.home-board-ranking__row {
  position: relative;
  display: grid;
  grid-template-columns: 22px fit-content(100%) auto;
  align-items: center;
  gap: 4px;
  block-size: 19px;
  padding-inline: 4px;
  font-size: 12px;
  line-height: 19px;
}

.home-board-ranking__row::before {
  position: absolute;
  inset-block: 1px;
  inset-inline-start: 0;
  inline-size: var(--rank-width, 0%);
  border-radius: 3px;
  background: color-mix(in srgb, var(--rank-fill, var(--rank-color, var(--color-text-secondary))) 18%, transparent);
  content: '';
}

.home-board-ranking__row > span { position: relative; }

.home-board-ranking__rank {
  color: var(--rank-color, var(--color-text-muted));
  font-size: 18px;
  font-weight: 700;
}

.home-board-ranking__name {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.home-board-ranking__score {
  font-size: 16px;
  font-weight: 700;
}

.home-board-ranking__legend {
  color: var(--color-text-secondary);
  font-size: 9px;
  line-height: 12px;
}

.home-board-ranking__band {
  display: flex;
  gap: 2px;
  block-size: 8px;
  overflow: hidden;
  border-radius: 999px;
}

.home-board-ranking__band > span {
  background: color-mix(in srgb, var(--rank-color, var(--color-accent)) 25%, var(--color-bg-sunken));
}
</style>
