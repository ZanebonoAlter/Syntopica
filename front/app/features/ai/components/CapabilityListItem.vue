<script setup lang="ts">
import AppButton from '~/components/ui/AppButton.vue'
import { routeLabels, type RouteTier } from '../composables/useAIRoutes'

defineProps<{
  capability: string
  tier: RouteTier['key']
  count: number
  selected: boolean
}>()
</script>

<template>
  <AppButton
    variant="ghost"
    class="cap-item"
    :aria-current="selected ? 'true' : undefined"
    :data-capability="capability"
    :data-tier="tier"
  >
    <span>{{ routeLabels[capability] }}</span>
    <span v-if="count" class="state">已配 {{ count }}</span>
    <span v-else class="state empty">未配置</span>
  </AppButton>
</template>

<style scoped>
.cap-item {
  position: relative;
  width: 100%;
  justify-content: space-between;
  padding: 10px 12px;
  font-size: 14px;
  color: var(--color-text-primary);
}
.cap-item:hover { background: var(--color-bg-hover); }
.cap-item[aria-current] {
  background: var(--color-accent-subtle);
  color: var(--color-accent-hover);
  font-weight: 600;
}
.state { color: var(--color-text-secondary); font-size: 12px; white-space: nowrap; }
.cap-item[data-tier="required"]:has(.empty) { --signal: var(--color-error-text); }
.cap-item[data-tier="critical"]:has(.empty) { --signal: var(--color-warning-text); }
.cap-item:not([data-tier="optional"]):has(.empty)::before {
  content: "";
  position: absolute;
  inset: 8px auto 8px 0;
  width: 2px;
  background: var(--signal);
}
.empty { color: var(--signal, var(--color-text-secondary)); font-weight: 500; }
</style>
