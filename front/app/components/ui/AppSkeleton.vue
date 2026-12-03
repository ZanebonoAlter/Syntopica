<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  variant?: 'text' | 'rect' | 'circle'
  width?: string | number
  height?: string | number
  lines?: number
  label?: string
  dataTestid?: string
}>(), {
  variant: 'text',
  lines: 1,
})

const dimensions = computed(() => ({
  width: cssSize(props.width ?? (props.variant === 'circle' ? 40 : '100%')),
  height: props.variant === 'text' ? undefined : cssSize(props.height ?? (props.variant === 'circle' ? 40 : 56)),
}))
const lineHeight = computed(() => cssSize(props.height ?? 14))

const rows = computed(() => Math.max(1, Math.floor(props.lines)))

function cssSize(value: string | number) {
  return typeof value === 'number' ? `${value}px` : value
}
</script>

<template>
  <div
    class="app-skeleton"
    :class="`app-skeleton--${variant}`"
    :style="dimensions"
    :aria-hidden="label ? undefined : true"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :data-testid="dataTestid"
  >
    <span
      v-for="line in rows"
      :key="line"
      class="app-skeleton__line animate-skeleton"
      :style="{ height: lineHeight }"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.app-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.app-skeleton__line {
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--color-bg-sunken);
}

.app-skeleton--text .app-skeleton__line,
.app-skeleton--rect {
  border-radius: var(--radius-sm);
}

.app-skeleton--circle .app-skeleton__line {
  border-radius: 50%;
}
</style>
