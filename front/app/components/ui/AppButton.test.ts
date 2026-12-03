import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppButton from './AppButton.vue'

const UButtonStub = defineComponent({
  props: {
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
  it.each([
    ['primary', 'md'],
    ['secondary', 'sm'],
    ['ghost', 'lg'],
    ['danger', 'md'],
  ] as const)('透传 %s variant 与 %s size', (variant, size) => {
    const wrapper = mountButton({ variant, size })
    expect(wrapper.findComponent(UButtonStub).props()).toMatchObject({ variant, size, type: 'button' })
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
})
