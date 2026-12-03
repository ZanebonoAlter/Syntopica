import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import AppSaveStatus from './AppSaveStatus.vue'

const UButton = defineComponent({
  props: ['disabled'],
  template: '<button :disabled="disabled"><slot /></button>',
})

describe('AppSaveStatus', () => {
  it('idle 保留最小占位且无操作', () => {
    const wrapper = mount(AppSaveStatus, { props: { status: 'idle' } })
    expect(wrapper.text()).toBe('')
    expect(wrapper.attributes('role')).toBe('status')
    expect(wrapper.attributes('aria-live')).toBe('polite')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it.each([
    ['saving', '保存中…'],
    ['saved', '已保存'],
  ] as const)('status=%s 显示对应状态结论', (status, message) => {
    const wrapper = mount(AppSaveStatus, { props: { status } })
    expect(wrapper.text()).toBe(message)
    expect(wrapper.attributes('data-status')).toBe(status)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('error 展示失败、错误原因与可访问的重试按钮', async () => {
    const wrapper = mount(AppSaveStatus, {
      props: { status: 'error', error: '网络异常', dataTestid: 'save-status' },
      global: { components: { UButton } },
    })
    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('网络异常')
    expect(wrapper.text()).toContain('重试')
    const retry = wrapper.get('button')
    expect(retry.attributes('aria-label')).toBe('重试保存')
    await retry.trigger('click')
    expect(wrapper.emitted('retry')).toEqual([[]])
  })
})
