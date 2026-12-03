<script setup lang="ts">
import { computed } from 'vue'
import { useScopeAttrs } from './useScopeAttrs'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

type SelectItem = { label: string, value: string } | string

const scopeAttrs = useScopeAttrs()

const props = withDefaults(defineProps<{
  modelValue?: string | null
  items: SelectItem[]
  placeholder?: string
  disabled?: boolean
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  hostZ?: number
  ariaLabel?: string
  dataTestid?: string
}>(), {
  modelValue: null,
  size: 'md',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const normalizedItems = computed(() => props.items.map(item =>
  typeof item === 'string' ? { label: item, value: item } : item,
))
const overlayZ = computed(() => props.hostZ === undefined
  ? Z_INDEX.popover
  : nestedOverlayZ(props.hostZ))
const contentStyle = computed(() => ({ zIndex: overlayZ.value }))

function onUpdate(value: string) {
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <USelect
    v-bind="scopeAttrs"
    :model-value="modelValue"
    :items="normalizedItems"
    value-key="value"
    :placeholder="placeholder"
    :disabled="disabled"
    :size="size"
    :aria-label="ariaLabel"
    :data-testid="dataTestid"
    :content="{ style: contentStyle }"
    class="w-full"
    @update:model-value="onUpdate"
  />
</template>
