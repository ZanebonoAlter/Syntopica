/**
 * Nuxt UI 组件的测试桩（vitest 专用）。
 *
 * 为什么需要：外壳组件（AppButton / AppSelect / AppPopover…）里的 `U*` 走 Nuxt 自动导入，
 * 不显式 import `@nuxt/ui`——它的运行时依赖 `#build/ui/*` 虚拟模块，vitest 下解析不了。
 * 于是挂载任何用了外壳的页面组件时，`U*` 都 unresolved（渲染成 `<ubutton>` 空元素、控制台
 * 一串 "Failed to resolve component"）。这里给每个用到的 `U*` 一个**够用的原生替身**：
 * 根元素与真实组件同语义（按钮就是 `<button>`、下拉就是 `<select>`、浮层打开就渲染
 * 内容），页面测试按角色 / 可访问名 / 可见文案写的断言不用改。
 *
 * 注册在 vitest.setup.ts（`config.global.components`），所有 mount 默认可用；单个测试
 * 用 `global.components` 注册同名桩即可覆盖（外壳自己的单测就是这么钉透传契约的）。
 * 桩只管 DOM 形态与事件，不管样式、层级、定位——那些靠实机验收。
 */
import { ProgressRoot } from 'reka-ui'
import { cloneVNode, defineComponent, h, type PropType, type VNode } from 'vue'

type MenuItem = { label?: string; value?: unknown; disabled?: boolean; onSelect?: () => void } | string

function itemValue(item: MenuItem, valueKey = 'value'): unknown {
  return typeof item === 'string' ? item : (item as Record<string, unknown>)[valueKey]
}

function itemLabel(item: MenuItem, labelKey = 'label'): string {
  if (typeof item === 'string') return item
  return String((item as Record<string, unknown>)[labelKey] ?? '')
}

function ymdToFields(value: string): { year: number; month: number; day: number } | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : undefined
}

function fieldsToYmd(value: unknown): string {
  const v = value as { year?: number; month?: number; day?: number } | undefined
  if (!v || typeof v.year !== 'number') return ''
  return `${v.year}-${String(v.month).padStart(2, '0')}-${String(v.day).padStart(2, '0')}`
}

/** 触发器包装：默认槽首个 VNode 加上展开态与点击切换（与 reka 的 trigger 行为对齐） */
function useTriggerFactory(props: { open: boolean; disabled?: boolean }, toggle: () => void) {
  return (nodes: VNode[]): VNode[] =>
    nodes.map((node, index) => {
      if (index !== 0 || !node || typeof node !== 'object') return node
      return cloneVNode(node, {
        'aria-expanded': String(props.open),
        'aria-haspopup': 'dialog',
        'data-state': props.open ? 'open' : 'closed',
        onClick: (event: Event) => {
          if (props.disabled) return
          event.stopPropagation()
          toggle()
        },
      })
    })
}

export const UButton = defineComponent({
  name: 'UButton',
  inheritAttrs: false,
  props: {
    type: { type: String as PropType<'button' | 'submit' | 'reset'>, default: 'button' },
    disabled: Boolean,
    loading: Boolean,
    variant: String,
    color: String,
    size: String,
    icon: [String, Object, Array] as PropType<unknown>,
    leadingIcon: [String, Object, Array] as PropType<unknown>,
    trailingIcon: [String, Object, Array] as PropType<unknown>,
    label: String,
    to: [String, Object] as PropType<unknown>,
    href: String,
    target: String,
    block: Boolean,
    square: Boolean,
    loadingAuto: Boolean,
  },
  setup(props, { slots, attrs }) {
    return () => {
      const kids: VNode[] = []
      const leading = slots.leading?.() ?? []
      if (props.loading && !leading.length) {
        kids.push(h('span', { 'aria-hidden': 'true', 'data-testid': 'spinner' }))
      }
      kids.push(...leading, ...(slots.default?.() ?? []), ...(slots.trailing?.() ?? []))
      if (!kids.length && props.label) kids.push(props.label)
      const tag = props.to || props.href ? 'a' : 'button'
      const busy = props.disabled || props.loading
      return h(
        tag,
        {
          ...attrs,
          type: tag === 'button' ? props.type : undefined,
          href: props.href || undefined,
          disabled: busy || undefined,
          // 真实 UButton 不碰按钮上的 aria-disabled（调用方的透传原样落到根元素）；桩也不能拿自己算的 undefined 盖掉它
          'aria-disabled': busy || (attrs['aria-disabled'] as string | undefined),
          'aria-busy': props.loading || undefined,
          'data-variant': props.variant,
          'data-color': props.color,
          'data-size': props.size,
        },
        kids,
      )
    }
  },
})

export const USelect = defineComponent({
  name: 'USelect',
  inheritAttrs: false,
  props: {
    modelValue: [String, Number, Boolean, Object, Array] as PropType<unknown>,
    items: { type: Array as PropType<MenuItem[]>, default: () => [] },
    placeholder: String,
    disabled: Boolean,
    valueKey: { type: String, default: 'value' },
    labelKey: { type: String, default: 'label' },
    size: String,
    multiple: Boolean,
  },
  emits: ['update:modelValue', 'change', 'blur', 'focus'],
  setup(props, { emit, attrs }) {
    return () =>
      h(
        'select',
        {
          ...attrs,
          disabled: props.disabled || undefined,
          value: props.modelValue === null || props.modelValue === undefined ? '' : (props.modelValue as string),
          onChange: (event: Event) => {
            const raw = (event.target as HTMLSelectElement).value
            const picked = props.items.find(item => String(itemValue(item, props.valueKey)) === raw)
            const next = picked ? itemValue(picked, props.valueKey) : raw
            emit('update:modelValue', next)
            emit('change', next)
          },
          onBlur: (event: FocusEvent) => emit('blur', event),
          onFocus: (event: FocusEvent) => emit('focus', event),
        },
        [
          props.placeholder ? h('option', { value: '', disabled: true }, props.placeholder) : null,
          ...props.items.map(item =>
            h('option', { value: String(itemValue(item, props.valueKey)) }, itemLabel(item, props.labelKey)),
          ),
        ],
      )
  },
})

export const UPopover = defineComponent({
  name: 'UPopover',
  inheritAttrs: false,
  props: {
    open: Boolean,
    disabled: Boolean,
    mode: { type: String, default: 'click' },
    content: Object as PropType<Record<string, unknown>>,
    arrow: Boolean,
    portal: Boolean,
  },
  emits: ['update:open'],
  setup(props, { slots, emit }) {
    const wrapTrigger = useTriggerFactory(props, () => emit('update:open', !props.open))
    return () =>
      h('span', { 'data-popover-root': '', 'data-state': props.open ? 'open' : 'closed' }, [
        ...wrapTrigger((slots.default?.({ open: props.open }) ?? []).filter(Boolean)),
        props.open && !props.disabled
          ? h(
              'div',
              { role: 'dialog', 'data-popover-content': '', 'data-state': 'open' },
              slots.content?.({ open: props.open }) ?? [],
            )
          : null,
      ])
  },
})

export const UDropdownMenu = defineComponent({
  name: 'UDropdownMenu',
  inheritAttrs: false,
  props: {
    open: Boolean,
    disabled: Boolean,
    items: { type: Array as PropType<unknown[]>, default: () => [] },
    content: Object as PropType<Record<string, unknown>>,
    mode: String,
    portal: Boolean,
  },
  emits: ['update:open', 'select'],
  setup(props, { slots, emit }) {
    const wrapTrigger = useTriggerFactory(props, () => emit('update:open', !props.open))
    const pick = (item: unknown) => {
      emit('select', item)
      emit('update:open', false)
    }
    const renderItem = (item: unknown, index: number) => {
      if (item && typeof item === 'object' && Array.isArray(item)) return item.map(renderItem)
      const menu = item as MenuItem
      const label = itemLabel(menu)
      const disabled = typeof menu === 'object' && menu !== null && menu.disabled === true
      return h(
        'button',
        {
          key: `${label}-${index}`,
          type: 'button',
          role: 'menuitem',
          disabled: disabled || undefined,
          onClick: (event: Event) => {
            event.stopPropagation()
            pick(item)
          },
        },
        label,
      )
    }
    return () =>
      h('span', { 'data-dropdown-root': '', 'data-state': props.open ? 'open' : 'closed' }, [
        ...wrapTrigger((slots.default?.() ?? []).filter(Boolean)),
        props.open && !props.disabled
          ? h(
              'div',
              { role: 'menu', 'data-dropdown-content': '', 'data-state': 'open' },
              slots.content
                ? (slots.content() ?? [])
                : (props.items as unknown[]).map(renderItem),
            )
          : null,
      ])
  },
})

export const UTooltip = defineComponent({
  name: 'UTooltip',
  props: {
    text: String,
    content: null as PropType<unknown>,
    disabled: Boolean,
    delay: [Number, Object] as PropType<unknown>,
    placement: String,
    open: Boolean,
  },
  setup(props, { slots }) {
    return () =>
      h(
        'span',
        { 'data-tooltip-root': '', 'data-state': props.open ? 'open' : 'closed' },
        [
          ...(slots.default?.() ?? []),
          props.open && !props.disabled
            ? h('span', { role: 'tooltip', 'data-tooltip-content': '' }, String(props.text ?? props.content ?? ''))
            : null,
        ],
      )
  },
})

/**
 * UCalendar 桩：单日一个 `<input type="date">`，区间两个（`data-testid="calendar-start"` /
 * `"calendar-end"`）。对外吐 `{ year, month, day }` 鸭子类型（外壳只读这三个字段）。
 */
export const UCalendar = defineComponent({
  name: 'UCalendar',
  props: {
    modelValue: [Object, Array] as PropType<unknown>,
    range: Boolean,
    minValue: [Object, String] as PropType<unknown>,
    maxValue: [Object, String] as PropType<unknown>,
    disabled: Boolean,
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const min = () => (typeof props.minValue === 'string' ? props.minValue : fieldsToYmd(props.minValue))
    const max = () => (typeof props.maxValue === 'string' ? props.maxValue : fieldsToYmd(props.maxValue))
    const startValue = () => {
      const v = props.modelValue
      return fieldsToYmd(Array.isArray(v) ? v[0] : v)
    }
    const endValue = () => (Array.isArray(props.modelValue) ? fieldsToYmd(props.modelValue[1] ?? props.modelValue[0]) : '')
    // reka RangeCalendar 吐 `{ start, end? }` 对象、单选吐 DateValue——桩必须同形状，
    // 否则外壳按数组写也能过测试、到实机就全 undefined（2026-12-03 踩过）。
    const onStart = (event: Event) => {
      const fields = ymdToFields((event.target as HTMLInputElement).value)
      if (!fields) return
      emit('update:modelValue', props.range ? { start: fields } : fields)
    }
    const onEnd = (event: Event) => {
      const fields = ymdToFields((event.target as HTMLInputElement).value)
      if (!fields) return
      const current = props.modelValue as { start?: unknown } | undefined
      const start = Array.isArray(current) ? current[0] : current?.start
      emit('update:modelValue', { start: start ?? fields, end: fields })
    }
    return () =>
      h(
        'div',
        { role: 'group', 'data-testid': 'calendar', 'data-range': props.range ? 'true' : 'false' },
        [
          h('input', {
            type: 'date',
            'data-testid': 'calendar-start',
            disabled: props.disabled || undefined,
            min: min() || undefined,
            max: max() || undefined,
            value: startValue(),
            onChange: onStart,
          }),
          props.range
            ? h('input', {
                type: 'date',
                'data-testid': 'calendar-end',
                disabled: props.disabled || undefined,
                min: min() || undefined,
                max: max() || undefined,
                value: endValue(),
                onChange: onEnd,
              })
            : null,
        ],
      )
  },
})

const UProgress = defineComponent({
  name: 'UProgress',
  props: {
    modelValue: { type: Number, default: null },
    max: Number,
    size: String,
    getValueLabel: Function as PropType<(value: number | null | undefined, max: number) => string | undefined>,
    getValueText: Function as PropType<(value: number | null | undefined, max: number) => string | undefined>,
  },
  setup(props) {
    return () => h('div', [h(ProgressRoot, {
      modelValue: props.modelValue,
      max: props.max,
      getValueLabel: props.getValueLabel,
      getValueText: props.getValueText,
    })])
  },
})

export const nuxtUiStubs = { UButton, USelect, UPopover, UDropdownMenu, UTooltip, UCalendar, UProgress }
