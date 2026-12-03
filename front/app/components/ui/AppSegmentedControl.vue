<script setup lang="ts">
import { useScopeAttrs } from './useScopeAttrs'
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'

export interface SegmentedItem {
  label: string
  value: string
}

const scopeAttrs = useScopeAttrs()

const props = withDefaults(defineProps<{
  modelValue?: string
  items: SegmentedItem[]
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  ariaLabel?: string
  dataTestid?: string
}>(), {
  size: 'md',
  disabled: false,
  ariaLabel: '筛选选项',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

function onChange(value: string) {
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <RadioGroupRoot
    v-bind="scopeAttrs"
    :model-value="modelValue"
    orientation="horizontal"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :data-testid="dataTestid"
    :data-size="size"
    class="app-segmented"
    @update:model-value="onChange"
  >
    <RadioGroupItem
      v-for="item in items"
      :key="item.value"
      :value="item.value"
      :disabled="disabled"
      class="app-segmented__item"
    >
      {{ item.label }}
    </RadioGroupItem>
  </RadioGroupRoot>
</template>

<style scoped>
.app-segmented {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--color-border-medium);
  border-radius: var(--radius-sm);
  background: var(--color-bg-sunken);
}

.app-segmented__item {
  min-height: 28px;
  padding: 4px 12px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 13px;
  white-space: nowrap;
  transition: background-color var(--duration-fast) ease-out,
    color var(--duration-fast) ease-out;
}

.app-segmented[data-size="sm"] .app-segmented__item {
  min-height: 24px;
  padding: 2px 9px;
  font-size: 12px;
}

.app-segmented[data-size="lg"] .app-segmented__item {
  min-height: 34px;
  padding: 6px 16px;
  font-size: 14px;
}

.app-segmented__item:hover:not(:disabled) {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.app-segmented__item:active:not(:disabled) {
  background: var(--color-bg-active);
}

.app-segmented__item[data-state="checked"] {
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-subtle);
}

.app-segmented__item:focus-visible {
  outline: 2px solid var(--color-input-focus);
  outline-offset: 2px;
}

.app-segmented__item:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
