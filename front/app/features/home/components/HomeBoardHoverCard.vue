<script setup lang="ts">
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import type { RadarBoard } from '~/api'
import { attentionText, tierLabel, trendOf } from '~/features/tags/components/console/boardRadarHelpers'

const props = defineProps<{ board: RadarBoard }>()
const tier = computed(() => tierLabel(props.board.attention))
const tierKey = computed(() => tier.value === '热点' ? 'hot' : tier.value === '关注' ? 'attention' : tier.value === '常温' ? 'normal' : 'unknown')
const trend = computed(() => trendOf(props.board))
const hasTrend = computed(() => trend.value.text !== '\u2014')
const matrix = computed(() => props.board.clueDays
  ? Array.from({ length: 14 }, (_, index) => props.board.clueDays?.[index] ?? null)
  : null)
const matrixMax = computed(() => Math.max(...(props.board.clueDays ?? [1]), 1))
const lanes = computed(() => props.board.lanes.toSorted((a, b) => b.threadCount14d - a.threadCount14d).slice(0, 3))
const laneMax = computed(() => Math.max(...lanes.value.map(lane => lane.threadCount14d), 1))

function matrixInk(value: number | null) {
  if (value === null) return 'var(--color-panel-sunken)'
  return `color-mix(in srgb, var(--color-text-primary) ${8 + value / matrixMax.value * 22}%, var(--glass-card))`
}
</script>

<template>
  <div class="board-card" :data-tier="tierKey">
    <div class="board-card__head">
      <span class="board-card__name">{{ board.label }}</span>
      <span class="board-card__badge">{{ tier ?? '热度未知' }}</span>
      <span v-if="board.attention !== null" class="board-card__attention">{{ attentionText(board.attention) }}</span>
    </div>
    <div class="board-card__sub">
      <span v-if="hasTrend" class="board-card__trend" :class="`is-${trend.dir}`">{{ trend.text }}</span>
      <span v-if="board.tagCount != null">挂 {{ board.tagCount }} 个标签</span>
    </div>
    <div class="board-card__block">
      <div class="board-card__title">近 14 日线索</div>
      <div v-if="matrix" class="board-card__matrix">
        <span v-for="(value, index) in matrix" :key="index" class="board-card__cell" :style="{ background: matrixInk(value) }" />
      </div>
      <div v-else class="board-card__unknown">热度未知</div>
    </div>
    <div class="board-card__block">
      <div class="board-card__title">热度最高的泳道</div>
      <div v-if="lanes.length" class="board-card__lanes">
        <div v-for="(lane, index) in lanes" :key="lane.topicId" class="board-card__lane">
          <span class="board-card__lane-rank">{{ String(index + 1).padStart(2, '0') }}</span>
          <div class="board-card__lane-main">
            <div class="board-card__lane-head">
              <span class="board-card__lane-name">{{ lane.label }}</span>
              <span class="board-card__lane-count">{{ lane.threadCount14d }}</span>
            </div>
            <span class="board-card__lane-track">
              <span class="board-card__lane-fill" :style="{ width: `${lane.threadCount14d / laneMax * 100}%` }" />
            </span>
          </div>
        </div>
      </div>
      <div v-else class="board-card__unknown">暂无泳道数据</div>
    </div>
    <div class="board-card__footer">
      <p v-if="board.reportTitle" class="board-card__report">{{ board.reportTitle }}</p>
      <div class="board-card__hint">点击进版块 <Icon icon="mdi:arrow-right" class="size-3.5" aria-hidden="true" /></div>
    </div>
  </div>
</template>

<style scoped>
.board-card {
  width: 296px;
  max-width: 300px;
  padding: 14px;
  border-radius: 12px;
  /* 底色 / 阴影 / 描边由 AppTooltip tone="surface" 提供，卡只画档位顶线 */
  color: var(--color-text-primary);
}

.board-card[data-tier='hot'] { box-shadow: inset 0 2px 0 var(--color-accent); }
.board-card[data-tier='attention'] { box-shadow: inset 0 2px 0 var(--color-warning); }
.board-card__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.board-card__name {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.board-card__badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-text-primary) 10%, var(--glass-card));
  color: var(--color-text-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
}
.board-card[data-tier='hot'] .board-card__badge { background: var(--color-accent-subtle); color: var(--color-accent-hover); }
.board-card[data-tier='attention'] .board-card__badge { background: var(--color-warning-subtle); color: var(--color-warning-text); }
.board-card__attention {
  margin-inline-start: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.board-card__sub { display: flex; align-items: center; gap: 6px; margin-block-start: 6px; color: var(--color-text-secondary); font-size: 12px; }
.board-card__trend { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-weight: 600; }
.board-card__trend.is-up { color: var(--color-accent); }
.board-card__trend.is-down,
.board-card__trend.is-flat { color: var(--color-text-muted); }
.board-card__block { margin-block-start: 10px; }
.board-card__title { margin-block-end: 6px; color: var(--color-text-muted); font-size: 12px; }
.board-card__matrix { display: grid; grid-template-columns: repeat(14, 1fr); gap: 2px; }
.board-card__cell { aspect-ratio: 1; border-radius: 2px; }
.board-card__unknown { color: var(--color-text-muted); font-size: 12px; }
.board-card__lanes { display: flex; flex-direction: column; gap: 8px; }
.board-card__lane { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; }
.board-card__lane-rank { color: var(--color-text-muted); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; line-height: 18px; }
.board-card__lane-main { min-width: 0; }
.board-card__lane-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.board-card__lane-name { overflow: hidden; color: var(--color-text-primary); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.board-card__lane-count { flex: none; color: var(--color-text-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; font-weight: 600; }
.board-card__lane-track { display: block; height: 3px; margin-block-start: 4px; overflow: hidden; border-radius: 999px; background: color-mix(in srgb, var(--color-text-primary) 7%, var(--glass-card)); }
.board-card__lane-fill { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--color-text-primary) 22%, var(--glass-card)); }
.board-card__footer { margin-block-start: 12px; padding-block-start: 8px; border-block-start: 1px solid var(--color-border-subtle); }
.board-card__report {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.board-card__hint { display: inline-flex; align-items: center; gap: 5px; margin-block-start: 6px; color: var(--color-text-primary); font-size: 12px; font-weight: 600; }
</style>
