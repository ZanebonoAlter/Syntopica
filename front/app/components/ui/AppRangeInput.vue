<script setup lang="ts">
import { useScopeAttrs } from './useScopeAttrs'

const scopeAttrs = useScopeAttrs()

defineProps<{
  modelValue: number
  min: number
  max: number
  step: number
  ariaLabel: string
  ariaValueText?: string
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).valueAsNumber)
}
</script>

<template>
  <input
    v-bind="scopeAttrs"
    type="range"
    :value="modelValue"
    :min="min"
    :max="max"
    :step="step"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :aria-valuetext="ariaValueText"
    @input="onInput"
  />
</template>
