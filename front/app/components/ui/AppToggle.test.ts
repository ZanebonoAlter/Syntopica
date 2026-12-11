import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppToggle from './AppToggle.vue'

function mountToggle(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
  return mount(AppToggle, { props, attrs })
}

describe('AppToggle', () => {
  it('使用 reka switch 语义并同步 checked', async () => {
    const wrapper = mountToggle({ modelValue: false, label: '自动刷新' })
    const control = wrapper.get('[role="switch"]')
    expect(control.attributes('aria-checked')).toBe('false')
    expect(control.attributes('aria-label')).toBe('自动刷新')
    await control.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[true]])
    await wrapper.setProps({ modelValue: true })
    expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-state="checked"]').exists()).toBe(true)
  })

  it('由 reka 原生 button 承担键盘语义，不添加自定义 role', () => {
    const wrapper = mountToggle({ modelValue: true })
    const control = wrapper.get('[role="switch"]')
    expect(control.element.tagName).toBe('BUTTON')
    expect(control.attributes('type')).toBe('button')
  })

  it('disabled 不响应点击或键盘', async () => {
    const wrapper = mountToggle({ modelValue: false, disabled: true })
    const control = wrapper.get('[role="switch"]')
    expect(control.attributes('disabled')).toBeDefined()
    await control.trigger('click')
    await control.trigger('keydown', { key: ' ' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('保留 label 与 aria-label / data-testid 透传', () => {
    const wrapper = mountToggle({ label: '开关' }, { 'data-testid': 'toggle' })
    expect(wrapper.text()).toBe('开关')
    expect(wrapper.attributes('data-testid')).toBe('toggle')
    expect(wrapper.get('[role="switch"]').attributes('aria-label')).toBe('开关')
  })

  it('无可见 label 时保留调用方 aria-label', () => {
    const wrapper = mountToggle({}, { 'aria-label': '启用' })
    expect(wrapper.get('[role="switch"]').attributes('aria-label')).toBe('启用')
  })
})
