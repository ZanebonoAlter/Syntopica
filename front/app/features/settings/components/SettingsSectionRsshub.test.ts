import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SettingsSectionRsshub from './SettingsSectionRsshub.vue'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api', () => ({
  useRsshubApi: () => ({
    getStatus: mocks.getStatus,
    saveSettings: mocks.saveSettings,
  }),
}))

const DEFAULT_URL = 'https://rsshub.example.test'
const CUSTOM_URL = 'https://rsshub.custom.example.test'

function mountSection() {
  return mount(SettingsSectionRsshub)
}

function action(wrapper: ReturnType<typeof mountSection>, label: string) {
  return wrapper.findAll('button, [role="button"]').find(button => button.text() === label)!
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.getStatus.mockResolvedValue({
    success: true,
    data: {
      rsshub_base_url: CUSTOM_URL,
      default: DEFAULT_URL,
      configured: true,
      rsshub_doc_base: 'https://docs.rsshub.app',
      rsshub_doc_base_default: 'https://docs.rsshub.app',
    },
  })
  mocks.saveSettings.mockResolvedValue({
    success: true,
    data: {
      rsshub_base_url: CUSTOM_URL,
      default: DEFAULT_URL,
      configured: true,
      rsshub_doc_base: 'https://docs.rsshub.app',
      rsshub_doc_base_default: 'https://docs.rsshub.app',
    },
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SettingsSectionRsshub', () => {
  it('loads the custom instance and shows the default and configured state', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(mocks.getStatus).toHaveBeenCalledOnce()
    expect((wrapper.get('[placeholder="http://your-rsshub-host:1200"]').element as HTMLInputElement).value)
      .toBe(CUSTOM_URL)
    expect(wrapper.text()).toContain(DEFAULT_URL)
    expect(wrapper.text()).toContain('已自定义')
  })

  it('saves an edited instance URL explicitly and shows success feedback', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await wrapper.get('[placeholder="http://your-rsshub-host:1200"]')
      .setValue('https://rsshub.next.example.test')
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({
      rsshub_base_url: 'https://rsshub.next.example.test',
    })
    expect(wrapper.text()).toContain('已保存')
  })

  it('restores the default URL as a draft and saves it only on explicit save', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await action(wrapper, '恢复默认').trigger('click')

    expect((wrapper.get('[placeholder="http://your-rsshub-host:1200"]').element as HTMLInputElement).value)
      .toBe(DEFAULT_URL)
    expect(mocks.saveSettings).not.toHaveBeenCalled()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()
    expect(mocks.saveSettings).toHaveBeenCalledWith({ rsshub_base_url: DEFAULT_URL })
  })

  it('shows a visible error when saving fails', async () => {
    mocks.saveSettings.mockResolvedValue({ success: false, error: 'unavailable' })
    const wrapper = mountSection()
    await flushPromises()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('保存 RSSHub 设置失败')
    expect(wrapper.text()).not.toContain('已保存')
  })

  it('disables the save action while a save request is pending', async () => {
    let resolveSave!: (value: unknown) => void
    mocks.saveSettings.mockReturnValue(new Promise((resolve) => { resolveSave = resolve }))
    const wrapper = mountSection()
    await flushPromises()

    const pendingClick = action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(action(wrapper, '保存设置').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('保存中…')

    resolveSave({ success: true })
    await pendingClick
    await flushPromises()
    expect(action(wrapper, '保存设置').attributes('disabled')).toBeUndefined()
  })
})
