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

const calendarValue = computed(() => {
  if (props.range) {
    const value = pending.value
      ?? (Array.isArray(props.modelValue) ? props.modelValue : null)
    if (!value?.[0]) return undefined
    const start = calendarDate(value[0])
    if (!start) return undefined
    const end = value[1] ? calendarDate(value[1]) : undefined
    // reka 的 RangeCalendar 用 `{ start, end? }` 对象（不是数组）；只给 start 表示「等第二下」
    return end ? { start, end } : { start }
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

function onCalendarUpdate(value: unknown) {
  if (props.disabled) return
  // reka：单选吐 DateValue；区间吐 `{ start, end? }`（2026-12-03 实机抓到传数组会全变
  // undefined-undefined-undefined）。两种形状都归一化，数组只为兼容旧调用方。
  let start: DateValue | undefined
  let end: DateValue | undefined
  if (Array.isArray(value)) {
    [start, end] = value as DateValue[]
  }
  else if (value && typeof value === 'object' && 'start' in value) {
    const range = value as { start?: DateValue, end?: DateValue }
    start = range.start
    end = range.end
  }
  else {
    start = value as DateValue | undefined
  }
  if (!start) return

  if (!props.range) {
    if (!isWithinBounds(start)) return
    const key = dateKey(start)
    emit('update:modelValue', key)
    emit('change', key)
    if (!props.embedded) open.value = false
    return
  }

  if (end) {
    if (!isWithinBounds(start) || !isWithinBounds(end)) return
    const from = dateKey(start)
    const to = dateKey(end)
    const next: [string, string] = from <= to ? [from, to] : [to, from]
    pending.value = null
    emit('update:modelValue', next)
    emit('change', next)
    if (!props.embedded) open.value = false
    return
  }

  if (!isWithinBounds(start)) return
  const nextPick = applyRangePick(pending.value, dateKey(start), props.min, props.max)
  if (nextPick === pending.value) return
  pending.value = nextPick
}

/**
 * UCalendar 的 `isDateDisabled` 语义是「返回 true = 该日期不可选」，与本文件
 * `isWithinBounds`（true = 可选）相反。传反了会让界面上所有正常日期变灰、越界日期可选
 * （2026-12-03 实机验收抓到）。这里取反后传，两边语义各自保持自然。
 */
function isWithinBounds(value: DateValue) {
  const key = dateKey(value)
  return (!props.min || key >= props.min) && (!props.max || key <= props.max)
}

function isDateDisabled(value: DateValue) {
  return !isWithinBounds(value)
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
    :fixed-weeks="false"
        :disabled="disabled"
        :aria-label="ariaLabel"
        :is-date-disabled="isDateDisabled"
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
    :fixed-weeks="false"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :data-testid="dataTestid"
    :is-date-disabled="isDateDisabled"
    class="app-date-picker--embedded"
    @update:model-value="onCalendarUpdate"
  />
</template>
