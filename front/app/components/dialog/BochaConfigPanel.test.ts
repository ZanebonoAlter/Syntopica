import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AppToggle from '~/components/ui/AppToggle.vue'
import BochaConfigPanel from './BochaConfigPanel.vue'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api', () => ({
  useBochaApi: () => ({
    getStatus: mocks.getStatus,
    saveSettings: mocks.saveSettings,
  }),
}))

const STATUS = {
  enabled: true,
  endpoint: 'https://api.bochaai.com/v1/web-search',
  api_key_configured: true,
}

function mountPanel() {
  return mount(BochaConfigPanel, {
    global: { components: { AppToggle } },
  })
}

function action(wrapper: ReturnType<typeof mountPanel>, label: string) {
  return wrapper.findAll('button, [role="button"]').find(button => button.text() === label)!
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.getStatus.mockResolvedValue({ success: true, data: STATUS })
  mocks.saveSettings.mockResolvedValue({ success: true, data: STATUS })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('BochaConfigPanel', () => {
  it('loads the endpoint and explains that a blank key preserves the configured key', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(mocks.getStatus).toHaveBeenCalledOnce()
    expect((wrapper.get('[placeholder="https://api.bochaai.com/v1/web-search"]').element as HTMLInputElement).value)
      .toBe(STATUS.endpoint)
    expect(wrapper.find('[placeholder="已配置，留空保持不变"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('当前已配置 Key，留空保存不修改')
    expect(wrapper.findComponent(AppToggle).props('modelValue')).toBe(true)
  })

  it('saves a blank API key to preserve the existing key', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({
      enabled: true,
      endpoint: STATUS.endpoint,
      api_key: '',
    })
    expect(wrapper.text()).toContain('已保存')
  })

  it('saves an edited endpoint and replacement API key explicitly', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[placeholder="https://api.bochaai.com/v1/web-search"]')
      .setValue('https://bocha.example.test/v1/web-search')
    await wrapper.get('[placeholder="已配置，留空保持不变"]').setValue('sk-new')
    wrapper.findComponent(AppToggle).vm.$emit('update:modelValue', false)
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({
      enabled: false,
      endpoint: 'https://bocha.example.test/v1/web-search',
      api_key: 'sk-new',
    })
  })

  it('shows a visible error when saving fails', async () => {
    mocks.saveSettings.mockResolvedValue({ success: false, error: 'invalid key' })
    const wrapper = mountPanel()
    await flushPromises()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('保存博查搜索设置失败')
    expect(wrapper.text()).not.toContain('已保存')
  })

  it('disables saving while the request is pending', async () => {
    let resolveSave!: (value: unknown) => void
    mocks.saveSettings.mockReturnValue(new Promise((resolve) => { resolveSave = resolve }))
    const wrapper = mountPanel()
    await flushPromises()

    const pendingClick = action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(action(wrapper, '保存设置').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('保存中…')

    resolveSave({ success: true, data: STATUS })
    await pendingClick
    await flushPromises()
    expect(action(wrapper, '保存设置').attributes('disabled')).toBeUndefined()
  })
})
