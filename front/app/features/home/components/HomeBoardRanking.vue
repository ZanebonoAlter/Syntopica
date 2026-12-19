<script setup lang="ts">
import { computed, ref } from 'vue'
import { Icon } from '@iconify/vue'
import type { RadarBoard } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import { attentionText, tierLabel, trendOf } from '~/features/tags/components/console/boardRadarHelpers'
import HomeBoardHoverCard from './HomeBoardHoverCard.vue'

const props = defineProps<{ boards: RadarBoard[] }>()
const expanded = ref(false)

const known = computed(() => props.boards
  .filter(board => board.attention !== null)
  .toSorted((a, b) => (b.attention ?? 0) - (a.attention ?? 0)))
const unknown = computed(() => props.boards.filter(board => board.attention === null))
const top = computed(() => known.value.slice(0, 5))
const tail = computed(() => known.value.slice(5))
const visible = computed(() => expanded.value ? [...top.value, ...tail.value] : top.value)
const maxAttention = computed(() => known.value.reduce((max, board) => Math.max(max, board.attention ?? 0), 0))
const hotCount = computed(() => props.boards.filter(board => tierLabel(board.attention) === '热点').length)
const attentionCount = computed(() => props.boards.filter(board => tierLabel(board.attention) === '关注').length)
const summaryLabel = computed(() => `活跃版块 ${props.boards.length}，热点 ${hotCount.value} / 关注 ${attentionCount.value}`)

function tierKey(board: RadarBoard) {
  const tier = tierLabel(board.attention)
  return tier === '热点' ? 'hot' : tier === '关注' ? 'attention' : tier === '常温' ? 'normal' : 'unknown'
}

function trendIcon(dir: 'up' | 'down' | 'flat') {
  return dir === 'up' ? 'mdi:arrow-up' : dir === 'down' ? 'mdi:arrow-down' : 'mdi:minus'
}

function fillWidth(board: RadarBoard) {
  if (board.attention === null || maxAttention.value <= 0) return '0%'
  return `${board.attention / maxAttention.value * 100}%`
}

function ariaLabelOf(board: RadarBoard) {
  const fields = [board.label]
  const attention = attentionText(board.attention)
  const trend = trendOf(board)
  if (attention !== '\u2014') fields.push(`关注度 ${attention}`)
  if (trend.text !== '\u2014') fields.push(`环比 ${trend.text}`)
  return fields.join('，')
}

function graphicLabelOf(board: RadarBoard) {
  return [board.label, attentionText(board.attention), trendOf(board).text]
    .filter(part => part !== '\u2014')
    .join(' ')
}

function hasTrend(board: RadarBoard) {
  return trendOf(board).text !== '\u2014'
}
</script>

<template>
  <div class="board-ranking" role="group" :aria-label="summaryLabel">
    <div class="rank-list" :class="{ 'is-expanded': expanded }">
      <template v-for="(board, index) in visible" :key="board.boardId">
        <AppTooltip :delay="400" tone="surface" class="rank-row__tip">
          <NuxtLink
            class="rank-row" :to="`/tags/${board.boardId}`" :data-board="board.boardId"
            :data-tier="tierKey(board)" :style="{ '--rank-index': index }"
            :aria-label="ariaLabelOf(board)"
          >
            <span class="rank-row__name">{{ board.label }}</span>
            <span class="rank-row__graphic" role="img" :aria-label="graphicLabelOf(board)">
              <span class="rank-row__track"><span class="rank-row__fill" :style="{ width: fillWidth(board) }" /></span>
              <span class="rank-row__meta">
                <span class="rank-row__value">{{ attentionText(board.attention) }}</span>
                <Icon v-if="hasTrend(board)" :icon="trendIcon(trendOf(board).dir)" class="rank-trend" :class="`is-${trendOf(board).dir}`" aria-hidden="true" />
              </span>
            </span>
          </NuxtLink>
          <template #content>
            <HomeBoardHoverCard :board="board" />
          </template>
        </AppTooltip>
      </template>

      <AppButton
        v-if="tail.length"
        variant="ghost" size="sm" class="rank-row rank-row--summary"
        :aria-expanded="expanded" @click="expanded = !expanded"
      >
        <span class="rank-row__name" role="img" :aria-label="`其他 ${tail.length} 板`">其他 {{ tail.length }} 板</span>
        <span class="rank-row__track" aria-hidden="true" />
        <span class="rank-row__meta" aria-hidden="true">
          <Icon icon="mdi:chevron-down" class="rank-summary-chev" :class="{ 'is-open': expanded }" />
        </span>
      </AppButton>

      <div v-if="unknown.length" class="rank-row rank-row--unknown" data-tier="unknown">
        <span class="rank-row__name" role="img" :aria-label="`${unknown.length} 个版块热度未知`">{{ unknown.length }} 个版块热度未知</span>
        <span class="rank-row__track" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.board-ranking {
  container: board-ranking / inline-size;
  height: var(--dock-visual-height, 128px);
  min-width: 0;
}

.rank-list {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.rank-list.is-expanded { justify-content: flex-start; gap: 6px; }

.rank-row {
  position: relative;
  display: grid;
  flex: none;
  grid-template-columns: 104px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  height: 20px;
  min-width: 0;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-primary);
  text-align: start;
  text-decoration: none;
  transition: background-color var(--duration-fast) ease;
}

.rank-row:hover,
.rank-row:focus-visible { background: color-mix(in srgb, var(--color-text-primary) 6%, transparent); }

.rank-row__name {
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-row__graphic {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.rank-row__track {
  position: relative;
  display: block;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-panel-sunken);
}

.rank-row__fill {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  border-radius: inherit;
  background: color-mix(in srgb, var(--color-text-primary) 12%, var(--glass-card));
  opacity: 1;
  transform: scaleX(1);
  transform-origin: left center;
  animation: rank-grow var(--duration-slow) ease-out backwards;
  animation-delay: calc(var(--rank-index) * var(--duration-fast) / 3);
}

.rank-row[data-tier='hot'] .rank-row__fill {
  background: color-mix(in srgb, var(--color-text-primary) 30%, var(--glass-card));
  box-shadow: inset 0 2px var(--color-accent);
}
.rank-row[data-tier='attention'] .rank-row__fill { background: color-mix(in srgb, var(--color-text-primary) 20%, var(--glass-card)); }

.rank-row__meta {
  /* 值列定宽（3.5em 等宽 + 12px 箭头），各行条轨右端对齐（第九轮：auto 宽差 5px） */
  display: inline-grid;
  grid-template-columns: 3.5em 12px;
  align-items: center;
  justify-content: end;
  gap: 4px;
  color: var(--color-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.rank-row__value { color: var(--color-text-primary); font-size: 13px; font-weight: 600; text-align: end; }
.rank-trend { width: 12px; height: 12px; color: var(--color-text-muted); }
.rank-trend.is-up { color: var(--color-accent); }
.rank-trend.is-down,
.rank-trend.is-flat { color: var(--color-text-muted); }

.rank-row--summary,
.rank-row--unknown { grid-template-columns: 104px minmax(0, 1fr) auto; color: var(--color-text-secondary); }
.rank-row--summary .rank-row__name,
.rank-row--unknown .rank-row__name { color: var(--color-text-secondary); }
.rank-row--summary:hover { background: color-mix(in srgb, var(--color-text-primary) 6%, transparent); }
.rank-row--unknown:hover { background: transparent; }
.rank-summary-chev { width: 14px; height: 14px; color: var(--color-text-muted); transition: transform var(--duration-fast) ease; }
.rank-summary-chev.is-open { transform: rotate(180deg); }

@keyframes rank-grow {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

@container board-ranking (min-width: 380px) {
  .rank-row { grid-template-columns: 128px minmax(0, 1fr); }
  .rank-row--summary,
  .rank-row--unknown { grid-template-columns: 128px minmax(0, 1fr) auto; }
}

@media (prefers-reduced-motion: reduce) {
  .rank-row__fill { animation: none; }
  .rank-summary-chev { transition: none; }
}
</style>
