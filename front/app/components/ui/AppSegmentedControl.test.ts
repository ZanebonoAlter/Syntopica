import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AppSegmentedControl from './AppSegmentedControl.vue'

const items = [
  { label: '全部', value: 'all' },
  { label: '启用', value: 'enabled' },
  { label: '停用', value: 'disabled' },
]

describe('AppSegmentedControl', () => {
  it('互斥单选组，选中项由 reka 提供 role=radio 与 aria-checked', () => {
    const wrapper = mount(AppSegmentedControl, {
      props: { modelValue: 'enabled', items, ariaLabel: '订阅源状态', dataTestid: 'feed-status' },
    })
    const radios = wrapper.findAll('[role="radio"]')
    expect(radios).toHaveLength(3)
    expect(radios[0]!.attributes('aria-checked')).toBe('false')
    expect(radios[1]!.attributes('aria-checked')).toBe('true')
    expect(radios[2]!.attributes('aria-checked')).toBe('false')
    expect(radios.every(radio => radio.attributes('aria-pressed') === undefined)).toBe(true)
    const group = wrapper.find('[role="radiogroup"]')
    expect(group.attributes('aria-label')).toBe('订阅源状态')
    expect(group.attributes('data-testid')).toBe('feed-status')
    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
  })

  it('键盘 → 移动焦点，激活当前互斥选项并发出 update:modelValue 与 change', async () => {
    const wrapper = mount(AppSegmentedControl, { props: { modelValue: 'all', items }, attachTo: document.body })
    const radios = wrapper.findAll('[role="radio"]')
    ;(radios[0]!.element as HTMLElement).focus()
    await wrapper.vm.$nextTick()
    await radios[0]!.trigger('keydown', { key: 'ArrowRight' })
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(radios[1]!.element)
    // happy-dom 不为原生 button 的空格 / 回车合成 click，直接激活当前项。
    await radios[1]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['enabled'])
    expect(wrapper.emitted('change')?.[0]).toEqual(['enabled'])
    wrapper.unmount()
  })

  it('disabled 禁用全部选项且不可选', async () => {
    const wrapper = mount(AppSegmentedControl, { props: { items, modelValue: 'all', disabled: true } })
    const radios = wrapper.findAll('[role="radio"]')
    for (const radio of radios) expect(radio.attributes('disabled')).toBeDefined()
    await radios[1]!.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.emitted('change')).toBeUndefined()
  })
})
