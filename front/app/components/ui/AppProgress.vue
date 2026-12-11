<script setup lang="ts">
import { ProgressIndicator, ProgressRoot } from 'reka-ui'
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  value: number | null
  max: number
  secondary?: number
  status?: 'neutral' | 'warning' | 'error'
  label: string
  valueText?: string
  size?: 'xs' | 'sm' | 'md'
}>(), {
  status: 'neutral',
  size: 'md',
})

const maxValue = computed(() => Number.isFinite(props.max) && props.max > 0 ? props.max : 1)
const current = computed(() => props.value === null || !Number.isFinite(props.value)
  ? null
  : Math.min(maxValue.value, Math.max(0, props.value)))
const secondaryValue = computed(() => Math.min(
  maxValue.value - (current.value ?? 0),
  Math.max(0, props.secondary ?? 0),
))

function percent(value: number): string {
  return `${value / maxValue.value * 100}%`
}
</script>

<template>
  <UProgress
    v-if="current !== null && secondary === undefined"
    class="app-progress"
    :data-size="size"
    :data-status="status"
    :model-value="current"
    :max="maxValue"
    :size="size"
    :get-value-label="() => label"
    :get-value-text="() => valueText"
  />
  <ProgressRoot
    v-else
    class="app-progress app-progress__track"
    :data-size="size"
    :data-status="status"
    :model-value="current"
    :max="maxValue"
    :get-value-label="() => label"
    :get-value-text="() => current === null ? undefined : valueText"
  >
    <ProgressIndicator
      class="app-progress__completed"
      :style="{ inlineSize: current === null ? '30%' : percent(current) }"
    />
    <ProgressIndicator
      v-if="current !== null && secondaryValue > 0"
      class="app-progress__secondary"
      :style="{ inlineSize: percent(secondaryValue) }"
    />
  </ProgressRoot>
</template>

<style scoped>
.app-progress {
  --progress-accent: var(--color-info);
  --progress-secondary: color-mix(in srgb, var(--color-info) 45%, var(--color-bg-sunken));
  --progress-height: 8px;
}

.app-progress[data-size='xs'] { --progress-height: 4px; }
.app-progress[data-size='sm'] { --progress-height: 6px; }
.app-progress[data-status='warning'] { --progress-secondary: var(--color-warning-text); }
.app-progress[data-status='error'] { --progress-secondary: var(--color-error-text); }

.app-progress[data-status='warning'] :deep([data-slot='indicator']) { --progress-accent: var(--color-warning-text); }
.app-progress[data-status='error'] :deep([data-slot='indicator']) { --progress-accent: var(--color-error-text); }

.app-progress__track,
.app-progress :deep([data-slot='base']) {
  display: flex;
  inline-size: 100%;
  block-size: var(--progress-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-bg-sunken);
}

.app-progress__completed,
.app-progress :deep([data-slot='indicator']) {
  background: var(--progress-accent);
}

.app-progress :deep([data-slot='indicator']) {
  transition: transform var(--duration-base) ease;
}

.app-progress__secondary {
  background: var(--progress-secondary);
}

@media (prefers-reduced-motion: reduce) {
  .app-progress :deep([data-slot='indicator']) {
    transition: none;
  }
}
</style>
