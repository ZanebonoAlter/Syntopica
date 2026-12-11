<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

interface Props {
  modelValue?: boolean
  disabled?: boolean
  label?: string
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

function onUpdate(value: boolean) {
  if (!props.disabled) emit('update:modelValue', value)
}
</script>

<template>
  <div class="app-toggle" :class="{ 'is-disabled': disabled }">
    <SwitchRoot
      :model-value="modelValue"
      :disabled="disabled"
      :aria-label="label || $attrs['aria-label']"
      class="app-toggle__track"
      @update:model-value="onUpdate"
    >
      <SwitchThumb class="app-toggle__thumb" />
    </SwitchRoot>
    <span v-if="label" class="app-toggle__label">{{ label }}</span>
  </div>
</template>

<style scoped>
.app-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.app-toggle.is-disabled {
  opacity: 0.4;
}

.app-toggle__track {
  display: flex;
  align-items: center;
  width: 38px;
  height: 22px;
  padding: 2px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-sunken);
  cursor: pointer;
  transition: background-color var(--duration-fast) ease-out, border-color var(--duration-fast) ease-out;
}

.app-toggle__track:focus-visible {
  outline: 2px solid var(--color-input-focus);
  outline-offset: 2px;
}

.app-toggle__track[data-state="checked"] {
  border-color: var(--color-accent);
  background: var(--color-accent);
}

.app-toggle__track:disabled {
  cursor: not-allowed;
}

.app-toggle__thumb {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: var(--radius-sm);
  background: var(--color-text-muted);
  transition: transform var(--duration-fast) ease-out, background-color var(--duration-fast) ease-out;
}

.app-toggle__thumb[data-state="checked"] {
  background: var(--color-text-inverted);
  transform: translateX(16px);
}

.app-toggle__label {
  font-size: 14px;
  color: var(--color-text-secondary);
}
</style>
