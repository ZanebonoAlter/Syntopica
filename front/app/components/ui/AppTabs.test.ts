import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AppTabs from './AppTabs.vue'

const items = [
  { label: 'AI 路由', value: 'ai' },
  { label: '数据源', value: 'data' },
  { label: '运行状态', value: 'runtime' },
]

describe('AppTabs', () => {
  it('只渲染触发器，并由 reka 提供 role=tab 与 aria-selected', () => {
    const wrapper = mount(AppTabs, { props: { modelValue: 'data', items, ariaLabel: '设置分区' } })
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(3)
    expect(wrapper.find('[role="tabpanel"]').exists()).toBe(false)
    expect(tabs[1]!.attributes('aria-selected')).toBe('true')
    expect(tabs[0]!.attributes('aria-selected')).toBe('false')
    expect(wrapper.find('[role="tablist"]').attributes('aria-label')).toBe('设置分区')
  })

  it('键盘 → 切换焦点并选中下一项，发出 update:modelValue 与 change', async () => {
    const wrapper = mount(AppTabs, { props: { modelValue: 'ai', items }, attachTo: document.body })
    const tabs = wrapper.findAll('[role="tab"]')
    ;(tabs[0]!.element as HTMLElement).focus()
    await wrapper.vm.$nextTick()
    await tabs[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['data'])
    expect(wrapper.emitted('change')?.[0]).toEqual(['data'])
    wrapper.unmount()
  })

  it('disabled 禁用全部触发器', () => {
    const wrapper = mount(AppTabs, { props: { items, disabled: true } })
    for (const tab of wrapper.findAll('[role="tab"]')) {
      expect(tab.attributes('disabled')).toBeDefined()
    }
  })
})
