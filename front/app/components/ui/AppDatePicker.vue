<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DateValue } from '@internationalized/date'
import AppButton from './AppButton.vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'
import { applyRangePick, calendarDate, dateKey, type DateRangePick } from './date-picker'

const props = withDefaults(defineProps<{
  modelValue?: string | [start: string, end: string] | null
  range?: boolean
  min?: string
  max?: string
  embedded?: boolean
  disabled?: boolean
  hostZ?: number
  ariaLabel?: string
  dataTestid?: string
}>(), {
  modelValue: null,
  range: false,
  embedded: false,
  ariaLabel: '选择日期',
})

const emit = defineEmits<{
  'update:modelValue': [value: string | [start: string, end: string]]
  change: [value: string | [start: string, end: string]]
}>()

const open = ref(false)
const pending = ref<DateRangePick>(null)
const overlayZ = computed(() => props.hostZ === undefined
  ? Z_INDEX.popover
  : nestedOverlayZ(props.hostZ))
const popoverContent = computed(() => ({
  class: 'app-date-picker__content',
  style: { zIndex: overlayZ.value },
}))

const calendarValue = computed<DateValue | DateValue[] | undefined>(() => {
  if (props.range) {
    const value = pending.value
      ?? (Array.isArray(props.modelValue) ? props.modelValue : null)
    if (!value?.[0]) return undefined
    const start = calendarDate(value[0])
    return start ? [start, ...(value[1] ? [calendarDate(value[1])!] : [])] : undefined
  }
  return calendarDate(typeof props.modelValue === 'string' ? props.modelValue : undefined)
})

const triggerLabel = computed(() => {
  if (props.range) {
    const value = pending.value ?? (Array.isArray(props.modelValue) ? props.modelValue : null)
    return value?.[0] ? `${value[0]} — ${value[1] ?? '选择结束日期'}` : '选择日期区间'
  }
  return typeof props.modelValue === 'string' ? props.modelValue : '选择日期'
})

watch(() => props.modelValue, () => { pending.value = null })

function onOpenChange(value: boolean) {
  open.value = value
  if (!value) pending.value = null
}

function onCalendarUpdate(value: DateValue | DateValue[]) {
  if (props.disabled) return
  const picked = Array.isArray(value) ? value[0] : value
  if (!picked || !isWithinBounds(picked)) return
  const key = dateKey(picked)
  let next: string | [string, string]

  if (props.range) {
    const nextPick = applyRangePick(pending.value, key, props.min, props.max)
    if (nextPick === pending.value) return
    pending.value = nextPick
    if (!nextPick?.[1]) return
    next = [nextPick[0], nextPick[1]]
    pending.value = null
  }
  else {
    next = key
  }

  emit('update:modelValue', next)
  emit('change', next)
  if (!props.embedded) open.value = false
}

function isWithinBounds(value: DateValue) {
  const key = dateKey(value)
  return (!props.min || key >= props.min) && (!props.max || key <= props.max)
}
</script>

<template>
  <UPopover
    v-if="!embedded"
    v-model:open="open"
    :content="popoverContent"
    @update:open="onOpenChange"
  >
    <AppButton
      variant="secondary"
      size="md"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :data-testid="dataTestid"
      class="app-date-picker__trigger"
    >
      {{ triggerLabel }}
    </AppButton>
    <template #content>
      <UCalendar
        :model-value="calendarValue"
        :range="range"
        :min-value="calendarDate(min)"
        :max-value="calendarDate(max)"
        :week-starts-on="1"
        :year-controls="false"
        :disabled="disabled"
        :aria-label="ariaLabel"
        :is-date-disabled="isWithinBounds"
        @update:model-value="onCalendarUpdate"
      />
    </template>
  </UPopover>
  <UCalendar
    v-else
    :model-value="calendarValue"
    :range="range"
    :min-value="calendarDate(min)"
    :max-value="calendarDate(max)"
    :week-starts-on="1"
    :year-controls="false"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :data-testid="dataTestid"
    :is-date-disabled="isWithinBounds"
    class="app-date-picker--embedded"
    @update:model-value="onCalendarUpdate"
  />
</template>
