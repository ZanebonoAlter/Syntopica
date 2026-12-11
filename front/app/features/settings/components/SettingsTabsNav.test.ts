import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SettingsTabsNav from './SettingsTabsNav.vue'

const TABS = [
  { key: 'router', label: 'AI 路由' },
  { key: 'datasources', label: '数据源与网络' },
  { key: 'runtime', label: '运行状态' },
]

function mountTabs(modelValue = 'router') {
  const onUpdate = vi.fn()
  const wrapper = mount(SettingsTabsNav, {
    props: { tabs: TABS, modelValue, 'onUpdate:modelValue': onUpdate },
    attachTo: document.body,
  })
  return { wrapper, onUpdate }
}

function tabByName(wrapper: ReturnType<typeof mountTabs>['wrapper'], label: string) {
  return wrapper.findAll('[role="tab"]').find(tab => tab.text() === label)!
}

describe('SettingsTabsNav', () => {
  it('renders the navigation tabs and marks the current item', () => {
    const { wrapper } = mountTabs('datasources')

    expect(wrapper.findAll('[role="tab"]').map(tab => tab.text())).toEqual([
      'AI 路由',
      '数据源与网络',
      '运行状态',
    ])
    expect(tabByName(wrapper, '数据源与网络').attributes('aria-selected')).toBe('true')
    expect(tabByName(wrapper, 'AI 路由').attributes('aria-selected')).toBe('false')
  })

  it('emits the selected tab key through update:modelValue with ArrowRight', async () => {
    const { wrapper, onUpdate } = mountTabs()
    const current = tabByName(wrapper, 'AI 路由')
    ;(current.element as HTMLElement).focus()
    await wrapper.vm.$nextTick()

    await current.trigger('keydown', { key: 'ArrowRight' })

    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('datasources')
    wrapper.unmount()
  })

  it('reflects a controlled modelValue change without owning navigation state', async () => {
    const { wrapper, onUpdate } = mountTabs()

    await wrapper.setProps({ modelValue: 'runtime' })

    expect(tabByName(wrapper, '运行状态').attributes('aria-selected')).toBe('true')
    expect(tabByName(wrapper, 'AI 路由').attributes('aria-selected')).toBe('false')
    expect(onUpdate).not.toHaveBeenCalled()
  })
})
