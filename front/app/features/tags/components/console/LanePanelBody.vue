<script setup lang="ts">
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'

defineProps<{
  testPrefix: string
  label: string
  loading?: boolean
  error?: string | null
}>()

defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="lpb scroll-thin" :aria-busy="loading || undefined">
    <AppSkeleton v-if="loading" :lines="3" :label="`正在加载${label}`" :data-testid="`${testPrefix}-loading`" />
    <div v-else-if="error" class="lpb-error" :data-testid="`${testPrefix}-error`">
      <span role="status">{{ error }}</span>
      <AppButton
        variant="secondary"
        size="sm"
        :aria-label="`重试加载${label}`"
        :data-testid="`${testPrefix}-retry`"
        @click="$emit('retry')"
      >重试</AppButton>
    </div>
    <slot v-else />
  </div>
</template>

<style scoped>
.lpb {
  flex: 1 1 auto;
  min-height: 0;
  max-height: 190px;
  padding: 4px 12px 8px;
  overflow: auto;
  overscroll-behavior: contain;
}

.lpb-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.lpb-error > :last-child {
  flex: none;
}
</style>
