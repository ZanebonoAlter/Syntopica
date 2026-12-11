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
/* text 每行默认 14px；rect / circle 不传 height 时可见行填满根容器（否则只是容器里一条 14px 细条） */
const lineHeight = computed(() => {
  if (props.variant !== 'text' && props.height == null) return '100%'
  return cssSize(props.height ?? 14)
})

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
      class="app-skeleton__line"
      :style="{ height: lineHeight }"
      aria-hidden="true"
    >
      <span class="app-skeleton__sheen animate-skeleton" />
    </span>
  </div>
</template>

<style scoped>
.app-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.app-skeleton__line {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--color-skeleton-base);
}

.app-skeleton--circle .app-skeleton__line {
  border-radius: 50%;
}

.app-skeleton__sheen {
  position: absolute;
  inset: 0;
  transform: translateX(-100%);
  pointer-events: none;
  background: linear-gradient(90deg, transparent, var(--color-skeleton-highlight), transparent);
}

@media (prefers-reduced-motion: reduce) {
  .app-skeleton__sheen {
    animation: none;
  }
}
</style>
