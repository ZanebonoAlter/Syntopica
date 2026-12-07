<script setup lang="ts">
import { computed } from 'vue'

import AppTooltip from '~/components/common/AppTooltip.vue'
import AppProgress from '~/components/ui/AppProgress.vue'

const props = withDefaults(defineProps<{
  kind: 'tag' | 'embedding'
  state?: 'ready' | 'unreachable' | 'paused' | 'unconfigured' | 'missing' | 'waiting'
  model?: string | null
  pending?: number | null
  completedToday?: number | null
  tone?: 'neutral' | 'warning' | 'error'
}>(), { state: 'ready' })

defineSlots<{
  action?: () => unknown
}>()

const title = computed(() => props.kind === 'tag' ? '打标引擎' : '向量引擎')
const progressLabel = computed(() => props.kind === 'tag' ? '打标进度' : '向量进度')
const modelName = computed(() => props.model?.split(/[/\\]/).at(-1)?.replace(/\.gguf$/i, ''))
const tone = computed(() => props.tone ?? (
  props.state === 'unreachable' ? 'error' : props.state === 'paused' ? 'warning' : 'neutral'
))
const progress = computed(() => {
  const { completedToday, pending, kind } = props
  if (completedToday == null || pending == null) return null
  const unit = kind === 'tag' ? '篇' : '个标签'
  return {
    value: completedToday,
    secondary: pending,
    max: completedToday + pending,
    valueText: `今日完成 ${completedToday} ${unit}，排队 ${pending} ${unit}`,
  }
})

const format = new Intl.NumberFormat('zh-CN')
</script>

<template>
  <section class="home-engine-card" :data-state="state" :data-tone="tone" :aria-label="title">
    <div class="home-engine-card__head">
      <span>{{ title }}</span>
      <span v-if="state === 'unreachable'" class="home-engine-card__badge">连不上</span>
      <span v-else-if="state === 'paused'" class="home-engine-card__badge">已暂停</span>
    </div>

    <AppTooltip v-if="state !== 'unconfigured' && modelName && model" :content="model">
      <span class="home-engine-card__model" tabindex="0" role="group" :aria-label="model">
        <span aria-hidden="true">{{ modelName }}</span>
      </span>
    </AppTooltip>

    <div v-if="state === 'unconfigured'" class="home-engine-card__empty">
      <slot name="action" />
      <span>还没配</span>
    </div>
    <div v-else-if="state === 'missing'" class="home-engine-card__empty">
      <span>没拿到</span>
      <slot name="action" />
    </div>
    <div v-else-if="state === 'waiting'" class="home-engine-card__waiting">等文章进来</div>
    <template v-else>
      <div v-if="pending != null" class="home-engine-card__queue">
        <span class="home-engine-card__number">{{ format.format(pending) }}</span>
        <span class="home-engine-card__caption">排队</span>
      </div>
      <div v-if="completedToday != null" class="home-engine-card__caption">
        {{ format.format(completedToday) }} 完成 · 今日
      </div>
      <AppProgress
        v-if="progress"
        v-bind="progress"
        class="home-engine-card__progress"
        :label="progressLabel"
        :status="tone"
        size="xs"
      />
    </template>
  </section>
</template>

<style scoped>
.home-engine-card {
  --engine-queue: var(--color-text-primary);
  position: relative;
  display: flex;
  flex-direction: column;
  min-inline-size: 0;
  block-size: 96px;
  padding: 7px 7px 9px;
  border: 1px solid var(--color-border-medium);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.home-engine-card[data-state='unreachable'] { border-color: var(--color-error-text); }
.home-engine-card[data-state='paused'] { border-color: var(--color-warning-text); }
.home-engine-card[data-state='unconfigured'] {
  border-style: dashed;
  background: transparent;
}

.home-engine-card[data-tone='error'] { --engine-queue: var(--color-error-text); }
.home-engine-card[data-tone='warning'] { --engine-queue: var(--color-warning-text); }

.home-engine-card__head {
  display: flex;
  flex: 0 0 12px;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 12px;
}

.home-engine-card__badge {
  flex: none;
  padding-inline: 3px;
  border: 1px solid currentColor;
  border-radius: 4px;
  font-size: 8px;
  line-height: 10px;
}

[data-state='unreachable'] .home-engine-card__badge { color: var(--color-error-text); }
[data-state='paused'] .home-engine-card__badge { color: var(--color-warning-text); }

.home-engine-card__model {
  display: block;
  min-inline-size: 0;
  margin-block-start: 3px;
  overflow: hidden;
  color: var(--color-text-primary);
  font-size: 12px;
  font-weight: 600;
  line-height: 14px;
  text-overflow: ellipsis;
}

.home-engine-card__queue {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-block-start: 3px;
}

.home-engine-card__number {
  color: var(--engine-queue);
  font-size: 28px;
  font-weight: 700;
  line-height: 30px;
  letter-spacing: -.03em;
}

.home-engine-card__caption {
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 12px;
}

.home-engine-card__progress {
  position: absolute;
  inset: auto 0 0;
  border-radius: 0 0 7px 7px;
  overflow: hidden;
}

.home-engine-card__empty,
.home-engine-card__waiting {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
}

.home-engine-card__empty {
  flex-direction: column;
  gap: 5px;
  font-size: 10px;
  line-height: 12px;
}

.home-engine-card__waiting {
  font-size: 13px;
  font-weight: 600;
}
</style>
