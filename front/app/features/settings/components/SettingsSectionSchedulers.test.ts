import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SettingsSectionSchedulers from './SettingsSectionSchedulers.vue'

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/api', () => ({
  useAIAdminApi: () => ({
    getSettings: mocks.getSettings,
    saveSettings: mocks.saveSettings,
  }),
}))

vi.mock('~/components/dialog/SchedulerStatusPanel.vue', () => ({
  default: { name: 'SchedulerStatusPanel', template: '<div>调度器状态</div>' },
}))

function mountSection() {
  return mount(SettingsSectionSchedulers)
}

function saveButton(wrapper: ReturnType<typeof mountSection>) {
  return wrapper.findAll('button, [role="button"]').find(button => button.text() === '保存')!
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.getSettings.mockResolvedValue({
    success: true,
    data: { daily_report_time: '"20:45"' },
  })
  mocks.saveSettings.mockResolvedValue({ success: true })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SettingsSectionSchedulers', () => {
  it('loads the daily report time and renders the scheduler status section', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(mocks.getSettings).toHaveBeenCalledOnce()
    expect((wrapper.get('[type="time"]').element as HTMLInputElement).value).toBe('20:45')
    expect(wrapper.text()).toContain('日报生成时刻')
    expect(wrapper.text()).toContain('调度器状态')
  })

  it('saves an edited time explicitly and shows the saved state', async () => {
    const wrapper = mountSection()
    await flushPromises()

    await wrapper.get('[type="time"]').setValue('21:30')
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    expect(mocks.saveSettings).toHaveBeenCalledExactlyOnceWith({ daily_report_time: '21:30' })
    expect(wrapper.text()).toContain('已保存')
  })

  it('shows the API error when saving fails', async () => {
    mocks.saveSettings.mockResolvedValue({ success: false, error: '时间格式无效' })
    const wrapper = mountSection()
    await flushPromises()

    await saveButton(wrapper).trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('时间格式无效')
    expect(wrapper.text()).not.toContain('已保存')
  })

  it('disables saving while the request is pending and re-enables it afterwards', async () => {
    let resolveSave!: (value: unknown) => void
    mocks.saveSettings.mockReturnValue(new Promise((resolve) => { resolveSave = resolve }))
    const wrapper = mountSection()
    await flushPromises()

    const pendingClick = saveButton(wrapper).trigger('click')
    await flushPromises()

    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(mocks.saveSettings).toHaveBeenCalledOnce()

    resolveSave({ success: true })
    await pendingClick
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('已保存')
  })
})
