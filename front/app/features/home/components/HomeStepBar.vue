<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  now?: string | null
  scheduleTime?: string | null
  scheduleDeadline?: string | null
  state?: 'before' | 'waiting' | 'generating' | 'out' | 'overdue' | 'failed'
}>(), { state: 'before' })

const scheduleTone = {
  before: undefined,
  waiting: 'warning',
  generating: 'active',
  out: 'done',
  overdue: undefined,
  failed: 'error',
}

const nodes = computed(() => {
  const { now, scheduleTime, scheduleDeadline, state } = props
  return [
    {
      key: 'now',
      label: now ? `现在 ${now}` : '',
      tone: state === 'before' || state === 'waiting' ? 'active' : undefined,
    },
    {
      key: 'scheduled',
      label: scheduleTime ? `${scheduleTime} 出报` : '',
      tone: scheduleTone[state],
      mark: state === 'out' ? '✓' : state === 'failed' ? '×' : '',
    },
    {
      key: 'deadline',
      label: scheduleDeadline ? `${scheduleDeadline} 兜底` : '',
      tone: state === 'overdue' ? 'error' : undefined,
    },
  ].filter(node => node.label)
})

const stateText = {
  before: '',
  waiting: '等队列',
  generating: '生成中',
  out: '已出',
  overdue: '过了兜底还没出报',
  failed: '跑失败',
}
const label = computed(() => [...nodes.value.map(node => node.label), stateText[props.state]].filter(Boolean).join('，'))
</script>

<template>
  <div
    v-if="nodes.length"
    class="home-step-bar"
    :data-state="state"
    :style="{ '--step-inset': `${50 / nodes.length}%` }"
    role="img"
    :aria-label="label"
  >
    <div v-if="nodes.length > 1" class="home-step-bar__line" />
    <div
      v-for="node in nodes"
      :key="node.key"
      class="home-step-bar__node"
      :data-tone="node.tone"
    >
      <span class="home-step-bar__dot">{{ node.mark }}</span>
      <span>{{ node.label }}</span>
    </div>
  </div>
</template>

<style scoped>
.home-step-bar {
  position: relative;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  block-size: 28px;
  margin-block-start: 2px;
  white-space: nowrap;
}

.home-step-bar__line {
  position: absolute;
  inset-block-start: 4px;
  inset-inline: var(--step-inset);
  block-size: 2px;
  background: var(--color-border-strong);
}

[data-state='waiting'] .home-step-bar__line { background: var(--color-warning-text); }
[data-state='out'] .home-step-bar__line { background: var(--color-success); }
[data-state='overdue'] .home-step-bar__line,
[data-state='failed'] .home-step-bar__line { background: var(--color-error-text); }

.home-step-bar__node {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-inline-size: 0;
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 11px;
}

.home-step-bar__dot {
  display: grid;
  place-items: center;
  inline-size: 9px;
  block-size: 9px;
  border: 2px solid var(--color-bg-base);
  border-radius: 50%;
  background: var(--step-tone, var(--color-text-secondary));
  box-shadow: 0 0 0 1px var(--step-tone, var(--color-border-strong));
  color: var(--color-bg-base);
  font-size: 7px;
  line-height: 1;
}

[data-tone='active'] { --step-tone: var(--color-info); }
[data-tone='warning'] { --step-tone: var(--color-warning-text); }
[data-tone='error'] { --step-tone: var(--color-error-text); }
[data-tone='done'] { --step-tone: var(--color-success); }
</style>
