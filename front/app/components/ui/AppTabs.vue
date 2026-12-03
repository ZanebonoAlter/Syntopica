<script setup lang="ts">
import { useScopeAttrs } from './useScopeAttrs'
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui'

export interface TabItem {
  label: string
  value: string
}

const scopeAttrs = useScopeAttrs()

const props = withDefaults(defineProps<{
  modelValue?: string
  items: TabItem[]
  disabled?: boolean
  ariaLabel?: string
  dataTestid?: string
}>(), {
  disabled: false,
  ariaLabel: '标签页',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

function onChange(value: string | number) {
  const next = String(value)
  emit('update:modelValue', next)
  emit('change', next)
}
</script>

<template>
  <TabsRoot
    v-bind="scopeAttrs"
    :model-value="modelValue"
    orientation="horizontal"
    activation-mode="automatic"
    :data-testid="dataTestid"
    @update:model-value="onChange"
  >
    <TabsList class="app-tabs" :aria-label="ariaLabel">
      <TabsTrigger
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        :disabled="disabled"
        class="app-tabs__trigger"
      >
        {{ item.label }}
      </TabsTrigger>
    </TabsList>
  </TabsRoot>
</template>

<style scoped>
.app-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.app-tabs__trigger {
  min-height: 38px;
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 13px;
  transition: background-color var(--duration-fast) ease-out,
    color var(--duration-fast) ease-out,
    border-color var(--duration-fast) ease-out;
}

.app-tabs__trigger:hover:not(:disabled) {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}

.app-tabs__trigger:active:not(:disabled) {
  background: var(--color-bg-active);
}

.app-tabs__trigger[data-state="active"] {
  border-bottom-color: var(--color-accent);
  color: var(--color-accent);
}

.app-tabs__trigger:focus-visible {
  outline: 2px solid var(--color-input-focus);
  outline-offset: 2px;
}

.app-tabs__trigger:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
