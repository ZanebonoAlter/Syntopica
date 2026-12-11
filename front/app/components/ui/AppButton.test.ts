import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppButton from './AppButton.vue'

const UButtonStub = defineComponent({
  props: {
    color: { type: String, default: undefined },
    variant: { type: String, default: undefined },
    size: { type: String, default: undefined },
    disabled: Boolean,
    loading: Boolean,
    type: { type: String, default: 'button' },
  },
  emits: ['click'],
  setup(props, { slots, emit }) {
    return () => h('button', {
      type: props.type,
      disabled: props.disabled,
      onClick: (event: MouseEvent) => emit('click', event),
    }, [slots.leading?.(), slots.default?.()])
  },
})

function mountButton(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
  return mount(AppButton, {
    props,
    attrs,
    slots: { default: '保存' },
    global: { components: { UButton: UButtonStub } },
  })
}

describe('AppButton', () => {
  // 自有 variant 必须翻译成库的 (color, variant)：只透 variant 名会被库的 compoundVariants
  // 按 color=primary 上色，ghost/secondary 被染成主色（2026-12-03 实机抓到设置页顶栏全红）。
  it.each([
    ['primary', 'md', 'primary', 'solid'],
    ['secondary', 'sm', 'neutral', 'outline'],
    ['ghost', 'lg', 'neutral', 'ghost'],
    ['danger', 'md', 'error', 'solid'],
  ] as const)('variant=%s → color=%s/variant=%s，size=%s 透传', (variant, size, color, libVariant) => {
    const wrapper = mountButton({ variant, size })
    expect(wrapper.findComponent(UButtonStub).props()).toMatchObject({
      color,
      variant: libVariant,
      size,
      type: 'button',
    })
  })

  it.each([
    ['primary', 'active:bg-primary/90', true],
    ['secondary', 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]', true],
    ['ghost', 'active:bg-[color-mix(in_srgb,var(--ui-bg-elevated),var(--ui-text)_12%)]', false],
    ['danger', 'active:bg-error/90', true],
  ] as const)('variant=%s 使用对应按压背景和缩放', (variant, background, scales) => {
    const button = mountButton({ variant }).get('button')
    expect(button.classes()).toContain(background)
    expect(button.classes().includes('active:scale-[.98]')).toBe(scales)
  })

  it('带可访问名的纯图标按钮只改变按压背景', () => {
    const wrapper = mount(AppButton, {
      props: { iconOnly: true },
      attrs: { 'aria-label': '关闭' },
      slots: { default: () => h('svg') },
      global: { components: { UButton: UButtonStub } },
    })
    expect(wrapper.get('button').classes()).toContain('active:bg-primary/90')
    expect(wrapper.get('button').classes()).not.toContain('active:scale-[.98]')
  })

  it('透传 type 与 aria/data/class，并转发点击', async () => {
    const wrapper = mountButton({ type: 'submit' }, {
      class: 'caller-class',
      'aria-label': '保存',
      'data-testid': 'save-button',
    })
    const button = wrapper.find('button')
    expect(button.attributes('type')).toBe('submit')
    expect(button.attributes('aria-label')).toBe('保存')
    expect(button.attributes('data-testid')).toBe('save-button')
    expect(button.classes()).toContain('caller-class')
    expect(button.classes()).toContain('active:scale-[.98]')
    await button.trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('loading 保留标签、显示 spinner，并阻止重复点击', async () => {
    const wrapper = mountButton({ loading: true }, { 'aria-label': '提交' })
    expect(wrapper.findComponent(UButtonStub).props()).toMatchObject({ loading: true, disabled: true })
    expect(wrapper.find('[aria-hidden="true"].animate-spin').exists()).toBe(true)
    expect(wrapper.text()).toBe('保存')
    expect((wrapper.find('button').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('disabled 原样传给 UButton', () => {
    const wrapper = mountButton({ disabled: true })
    expect(wrapper.findComponent(UButtonStub).props('disabled')).toBe(true)
    expect((wrapper.find('button').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('把调用方的 scoped 作用域属性转发到根按钮（否则页面 BEM 样式全部失效）', () => {
    const Parent = defineComponent({
      setup: () => () => h(AppButton, { variant: 'ghost', class: 'page__item' }, () => '项'),
    })
    ;(Parent as unknown as { __scopeId?: string }).__scopeId = 'data-v-page-scope'
    const wrapper = mount(Parent, { global: { components: { UButton: UButtonStub } } })
    const button = wrapper.find('button')
    expect(button.classes()).toContain('page__item')
    expect(button.attributes()).toHaveProperty('data-v-page-scope')
  })
})
