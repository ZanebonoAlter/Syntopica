import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SettingsSectionProxy from './SettingsSectionProxy.vue'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api', () => ({
  useProxyApi: () => ({
    getStatus: mocks.getStatus,
    saveSettings: mocks.saveSettings,
  }),
}))

function mountSection() {
  return mount(SettingsSectionProxy)
}

function action(wrapper: ReturnType<typeof mountSection>, label: string) {
  return wrapper.findAll('button, [role="button"]').find(button => button.text() === label)!
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.getStatus.mockResolvedValue({
    success: true,
    data: { http_proxy_url: 'http://127.0.0.1:7890', configured: true },
  })
  mocks.saveSettings.mockResolvedValue({
    success: true,
    data: { http_proxy_url: 'http://127.0.0.1:7891', configured: true },
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SettingsSectionProxy', () => {
  it('loads the configured proxy and shows its enabled state', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(mocks.getStatus).toHaveBeenCalledOnce()
    expect((wrapper.get('[placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"]').element as HTMLInputElement).value)
      .toBe('http://127.0.0.1:7890')
    expect(wrapper.text()).toContain('已启用')
  })

  it('saves an edited proxy URL explicitly and shows success feedback', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await wrapper.get('[placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"]')
      .setValue('http://127.0.0.1:7891')
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({ http_proxy_url: 'http://127.0.0.1:7891' })
    expect(wrapper.text()).toContain('已保存')
  })

  it('keeps the saved status until the next edit', async () => {
    const wrapper = mountSection()
    await flushPromises()
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(3000)

    expect(wrapper.text()).toContain('已保存')
    await wrapper.get('[placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"]')
      .setValue('http://127.0.0.1:7892')
    expect(wrapper.text()).not.toContain('已保存')
  })

  it('retries a failed save through the shared status row', async () => {
    mocks.saveSettings.mockResolvedValueOnce({ success: false, error: 'invalid proxy' })
    const wrapper = mountSection()
    await flushPromises()
    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="save-status-retry"]').trigger('click')
    await flushPromises()
    expect(mocks.saveSettings).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('已保存')
  })

  it('clears the draft without saving until the explicit save action', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await action(wrapper, '清除代理').trigger('click')

    expect((wrapper.get('[placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"]').element as HTMLInputElement).value)
      .toBe('')
    expect(mocks.saveSettings).not.toHaveBeenCalled()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()
    expect(mocks.saveSettings).toHaveBeenCalledWith({ http_proxy_url: '' })
  })

  it('shows a visible error when saving fails', async () => {
    mocks.saveSettings.mockResolvedValue({ success: false, error: 'invalid proxy' })
    const wrapper = mountSection()
    await flushPromises()

    await action(wrapper, '保存设置').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('保存代理设置失败（请检查 URL 格式）')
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

    resolveSave({ success: true, data: { http_proxy_url: 'http://127.0.0.1:7890', configured: true } })
    await pendingClick
    await flushPromises()
    expect(action(wrapper, '保存设置').attributes('disabled')).toBeUndefined()
  })
  it('已配置代理：显示只读作用域说明（经代理 / 始终直连两栏）', async () => {
    const wrapper = mountSection()
    await flushPromises()

    const note = wrapper.get('[data-testid="proxy-scope-note"]')
    expect(note.text()).toContain('经代理')
    expect(note.text()).toContain('添加订阅源校验')
    expect(note.text()).toContain('发现页用例检测')
    expect(note.text()).toContain('始终直连')
    expect(note.text()).toContain('AI 调用')
    expect(note.text()).toContain('数据增强')
    expect(note.text()).toContain('内网地址')
  })

  it('未配置代理：说明为全部直连，且不出现启用态文案', async () => {
    mocks.getStatus.mockResolvedValueOnce({
      success: true,
      data: { http_proxy_url: '', configured: false },
    })
    const wrapper = mountSection()
    await flushPromises()

    expect(wrapper.get('[data-testid="proxy-scope-idle"]').text()).toContain('全部出站直连')
    expect(wrapper.find('[data-testid="proxy-scope-note"]').text()).not.toContain('经代理')
  })

  it('作用域不可编辑：页面无任何勾选框，也不展示 IP 清单概念', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('白名单')
    expect(wrapper.text()).not.toContain('允许的 IP')
  })
})
