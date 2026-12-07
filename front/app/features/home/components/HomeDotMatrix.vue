<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  total?: number | null
  filled?: number | null
  alert?: number | null
  variant?: 'sources' | 'coverage'
  label: string
  caption?: string
}>(), { variant: 'sources' })

const groups = computed(() => {
  const { total, filled, alert, variant } = props
  if (total == null || total <= 0 || filled == null) return []

  const counts = [filled, alert ?? 0, total - filled - (alert ?? 0)]
  const tones = ['filled', 'alert', 'empty'] as const
  const limit = Math.min(total, variant === 'coverage' ? 36 : 60)
  let dotsLeft = limit
  let countLeft = total

  // Preserve a dot for each nonempty group when the grid is scaled down.
  return counts.flatMap((count, index) => {
    if (count <= 0 || dotsLeft <= 0) return []
    const reserved = counts.slice(index + 1).filter(n => n > 0).length
    const dots = Math.min(dotsLeft - reserved, Math.max(1, Math.round(count / countLeft * dotsLeft)))
    dotsLeft -= dots
    countLeft -= count
    return [{ tone: tones[index], dots }]
  })
})
</script>

<template>
  <div v-if="groups.length" class="home-dot-matrix" :data-variant="variant">
    <div class="home-dot-matrix__grid" role="img" :aria-label="label">
      <template v-for="group in groups" :key="group.tone">
        <span v-for="n in group.dots" :key="n" class="home-dot-matrix__dot" :data-tone="group.tone" />
      </template>
    </div>
    <span v-if="caption" class="home-dot-matrix__caption">{{ caption }}</span>
  </div>
</template>

<style scoped>
.home-dot-matrix {
  --matrix-columns: 11;
  --matrix-dot-size: 7px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  min-inline-size: 0;
  white-space: nowrap;
}

.home-dot-matrix[data-variant='coverage'] {
  --matrix-columns: 6;
  --matrix-dot-size: 8px;
  gap: 4px;
}

.home-dot-matrix__grid {
  display: grid;
  grid-template-columns: repeat(var(--matrix-columns), var(--matrix-dot-size));
  gap: 3px;
}

.home-dot-matrix__dot {
  inline-size: var(--matrix-dot-size);
  block-size: var(--matrix-dot-size);
  border-radius: 2px;
  background: var(--color-text-secondary);
}

.home-dot-matrix__dot[data-tone='filled'] { background: var(--color-info); }
.home-dot-matrix__dot[data-tone='alert'] { background: var(--color-warning); }

.home-dot-matrix__caption {
  color: var(--color-text-secondary);
  font-size: 9px;
  line-height: 11px;
}

[data-variant='coverage'] .home-dot-matrix__caption {
  font-size: 8px;
  line-height: 10px;
}
</style>
