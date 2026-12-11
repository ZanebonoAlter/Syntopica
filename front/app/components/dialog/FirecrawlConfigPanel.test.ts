import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AppToggle from '~/components/ui/AppToggle.vue'
import FirecrawlConfigPanel from './FirecrawlConfigPanel.vue'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api', () => ({
  useFirecrawlApi: () => ({
    getStatus: mocks.getStatus,
    saveSettings: mocks.saveSettings,
  }),
}))

const STATUS = {
  enabled: true,
  api_url: 'https://firecrawl.example.test',
  mode: 'crawl',
  timeout: 120,
  max_content_length: 100000,
  api_key_configured: true,
}

function mountPanel() {
  return mount(FirecrawlConfigPanel, {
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

describe('FirecrawlConfigPanel', () => {
  it('loads the saved configuration on mount', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(mocks.getStatus).toHaveBeenCalledOnce()
    expect((wrapper.get('[placeholder="http://localhost:11235"]').element as HTMLInputElement).value)
      .toBe(STATUS.api_url)
    expect((wrapper.get('[min="10"]').element as HTMLInputElement).value).toBe('120')
    expect((wrapper.get('[min="1000"]').element as HTMLInputElement).value).toBe('100000')
    expect(wrapper.findComponent(AppToggle).props('modelValue')).toBe(true)
  })

  it('saves all edited fields explicitly and shows success feedback', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[placeholder="http://localhost:11235"]').setValue('https://firecrawl.next.example.test')
    await wrapper.get('[placeholder="fkc-..."]').setValue('fkc-new')
    await wrapper.get('[min="10"]').setValue('90')
    await wrapper.get('[min="1000"]').setValue('150000')
    wrapper.findComponent(AppToggle).vm.$emit('update:modelValue', false)
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({
      enabled: false,
      api_url: 'https://firecrawl.next.example.test',
      api_key: 'fkc-new',
      mode: 'crawl',
      timeout: 90,
      max_content_length: 150000,
    })
    expect(wrapper.text()).toContain('已保存')
    expect(wrapper.text()).not.toContain('保存失败')

    await vi.advanceTimersByTimeAsync(3000)
    expect(wrapper.text()).toContain('已保存')
  })

  it('shows a visible error when saving fails', async () => {
    mocks.saveSettings.mockResolvedValue({ success: false, error: 'invalid config' })
    const wrapper = mountPanel()
    await flushPromises()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('保存 Firecrawl 设置失败')
    expect(wrapper.text()).not.toContain('已保存')
    expect(action(wrapper, '重试').exists()).toBe(true)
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
    expect(action(wrapper, '保存设置').attributes('aria-busy')).toBe('true')

    resolveSave({ success: true, data: STATUS })
    await pendingClick
    await flushPromises()
    expect(action(wrapper, '保存设置').attributes('disabled')).toBeUndefined()
  })
})
