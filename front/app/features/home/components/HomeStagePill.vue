<script setup lang="ts">
withDefaults(defineProps<{
  label: string
  tone?: 'neutral' | 'success' | 'warning' | 'error'
}>(), { tone: 'neutral' })
</script>

<template>
  <span class="home-stage-pill" :data-tone="tone">{{ label }}</span>
</template>

<style scoped>
.home-stage-pill {
  flex: none;
  padding: 2px 7px;
  border: 1px solid var(--color-border-strong);
  border-radius: 999px;
  color: var(--color-text-secondary);
  font-size: 10px;
  line-height: 12px;
  white-space: nowrap;
}

.home-stage-pill[data-tone='success'] {
  border-color: color-mix(in srgb, var(--color-success) 45%, var(--color-border-medium));
  background: var(--color-success-subtle);
  color: color-mix(in srgb, var(--color-success) 65%, var(--color-text-primary));
}

.home-stage-pill[data-tone='warning'] {
  border-color: var(--color-warning-text);
  background: var(--color-warning-subtle);
  color: var(--color-warning-text);
}

.home-stage-pill[data-tone='error'] {
  border-color: var(--color-error-text);
  background: var(--color-error-subtle);
  color: var(--color-error-text);
}
</style>
