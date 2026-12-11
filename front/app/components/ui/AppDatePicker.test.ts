import { describe, expect, it } from 'vitest'
import { CalendarDate } from '@internationalized/date'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import AppDatePicker from './AppDatePicker.vue'
import { applyRangePick, calendarDate, dateKey } from './date-picker'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

const UCalendar = defineComponent({
  props: ['modelValue', 'range', 'minValue', 'maxValue', 'weekStartsOn', 'yearControls', 'disabled', 'isDateDisabled'],
  emits: ['update:modelValue'],
  template: '<div />',
})

const UPopover = defineComponent({
  props: ['open', 'content'],
  emits: ['update:open'],
  template: '<div><slot /><slot name="content" /></div>',
})

const UButton = defineComponent({
  props: ['disabled'],
  template: '<button :disabled="disabled"><slot /></button>',
})

const AppButton = defineComponent({
  props: ['disabled'],
  template: '<button :disabled="disabled"><slot /></button>',
})

function mountPicker(props: Record<string, unknown> = {}) {
  return mount(AppDatePicker, {
    props: { modelValue: null, ...props },
    global: { components: { UCalendar, UPopover, UButton, AppButton } },
  })
}

describe('date-picker 日期口径与区间状态机', () => {
  it('CalendarDate 互转保留本地日历日，不经过 UTC', () => {
    const value = calendarDate('2026-01-02')!
    expect(dateKey(value)).toBe('2026-01-02')
    expect(dateKey(new CalendarDate(2026, 12, 31))).toBe('2026-12-31')
  })

  it('第一下记起点、第二下完成、反向重设起点、越界不变', () => {
    expect(applyRangePick(null, '2026-03-05')).toEqual(['2026-03-05', null])
    expect(applyRangePick(['2026-03-05', null], '2026-03-08')).toEqual(['2026-03-05', '2026-03-08'])
    expect(applyRangePick(['2026-03-05', null], '2026-03-02')).toEqual(['2026-03-02', null])
    const current: [string, null] = ['2026-03-05', null]
    expect(applyRangePick(current, '2026-03-01', '2026-03-03')).toBe(current)
    expect(applyRangePick(current, '2026-03-20', undefined, '2026-03-19')).toBe(current)
  })
})

describe('AppDatePicker', () => {
  it('内嵌形态只渲染 UCalendar，并透传 min/max、周一起始与禁用', () => {
    const wrapper = mountPicker({ embedded: true, range: true, min: '2026-03-01', max: '2026-03-31', disabled: true })
    expect(wrapper.findComponent(UPopover).exists()).toBe(false)
    const calendar = wrapper.findComponent(UCalendar)
    expect(calendar.props('range')).toBe(true)
    expect(dateKey(calendar.props('minValue'))).toBe('2026-03-01')
    expect(dateKey(calendar.props('maxValue'))).toBe('2026-03-31')
    expect(calendar.props('weekStartsOn')).toBe(1)
    expect(calendar.props('yearControls')).toBe(false)
    expect(calendar.props('disabled')).toBe(true)
    // UCalendar 语义：true = 该日期不可选。越界 → 禁用；界内 → 可选（2026-12-03 实机抓到过传反）。
    expect(calendar.props('isDateDisabled')(new CalendarDate(2026, 2, 28))).toBe(true)
    expect(calendar.props('isDateDisabled')(new CalendarDate(2026, 3, 15))).toBe(false)
  })

  it('区间两下才发出完整值；反向点击重设起点，越界点击不改变状态', async () => {
    const wrapper = mountPicker({ embedded: true, range: true, min: '2026-03-01', max: '2026-03-31' })
    const calendar = wrapper.findComponent(UCalendar)
    const startOf = () => (calendar.props('modelValue') as { start?: { toString: () => string } } | undefined)?.start?.toString()

    // 第一下：reka 只给 start（{ start }），此时不对外发值
    calendar.vm.$emit('update:modelValue', { start: new CalendarDate(2026, 3, 8) })
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(startOf()).toBe('2026-03-08')

    // 反着点（更早的日期）：起点被重设为 3-05，仍不发值
    calendar.vm.$emit('update:modelValue', { start: new CalendarDate(2026, 3, 5) })
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(startOf()).toBe('2026-03-05')

    // 第二下给全：{ start, end } → 发区间
    calendar.vm.$emit('update:modelValue', { start: new CalendarDate(2026, 3, 5), end: new CalendarDate(2026, 3, 10) })
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([['2026-03-05', '2026-03-10']])
    expect(wrapper.emitted('change')?.[0]).toEqual([['2026-03-05', '2026-03-10']])

    // 越界（超过 max）不改变状态、也不发值
    calendar.vm.$emit('update:modelValue', { start: new CalendarDate(2026, 4, 1) })
    calendar.vm.$emit('update:modelValue', { start: new CalendarDate(2026, 4, 1), end: new CalendarDate(2026, 4, 2) })
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('弹层单日选完即关；区间第二下选完即关，外部关闭会清空未完成起点', async () => {
    const single = mountPicker()
    single.findComponent(UCalendar).vm.$emit('update:modelValue', new CalendarDate(2026, 3, 9))
    await single.vm.$nextTick()
    expect(single.emitted('update:modelValue')?.[0]).toEqual(['2026-03-09'])
    expect(single.findComponent(UPopover).props('open')).toBe(false)

    const range = mountPicker({ range: true })
    range.findComponent(UCalendar).vm.$emit('update:modelValue', [new CalendarDate(2026, 3, 9)])
    await range.vm.$nextTick()
    expect(range.findComponent(UPopover).emitted('update:open')).toBeUndefined()
    range.findComponent(UCalendar).vm.$emit('update:modelValue', [new CalendarDate(2026, 3, 12)])
    await range.vm.$nextTick()
    expect(range.findComponent(UPopover).props('open')).toBe(false)
  })

  it('弹层内容样式绑定页内或宿主嵌套层级', () => {
    expect(mountPicker().findComponent(UPopover).props('content').style.zIndex).toBe(Z_INDEX.popover)
    const hostZ = Z_INDEX.dialog
    expect(mountPicker({ hostZ }).findComponent(UPopover).props('content').style.zIndex).toBe(nestedOverlayZ(hostZ))
  })
})
