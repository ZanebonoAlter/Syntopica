import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SettingsSectionScheduleSettings from './SettingsSectionScheduleSettings.vue'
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

const triggerScheduler = vi.fn()
const updateScheduleTime = vi.fn()
vi.mock('~/composables/useSchedulerStatus', async () => {
  const { ref } = await import('vue')
  return {
    useSchedulerStatus: () => ({
      schedulerStatuses: ref([
        { name: 'daily_report', schedule_time: '20:45' },
        { name: 'board_upgrade_suggest', schedule_time: '06:15' },
      ]),
      updateScheduleTime,
      schedulerTriggerFeedback: ref({}),
      loadSchedulersStatus: vi.fn(),
      triggerScheduler,
    }),
  }
})

function mountSection() {
  return mount(SettingsSectionScheduleSettings)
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
  it('调度器状态只读，保留执行按钮，不展示日报时刻', async () => {
    const wrapper = mount(SettingsSectionSchedulers)
    expect(wrapper.find('input, textarea, select, [role="switch"]').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/20:45|06:15|编辑|日报生成时刻/)
    expect(wrapper.findAll('button').map(btn => btn.text())).toEqual(['执行', '执行'])
    expect(mocks.getSettings).not.toHaveBeenCalled()
    await wrapper.get('button').trigger('click')
    expect(triggerScheduler).toHaveBeenCalledWith('daily_report')
  })

  it('定时与自动化加载真实日报生成时刻', async () => {
    const wrapper = mountSection()
    await flushPromises()

    expect(mocks.getSettings).toHaveBeenCalledOnce()
    expect((wrapper.get('[type="time"]').element as HTMLInputElement).value).toBe('20:45')
    expect(wrapper.text()).toContain('日报生成时刻')
    expect(wrapper.text()).not.toContain('执行')
  })

  it('版块升级建议时刻沿用调度器接口，不改日报设置', async () => {
    const wrapper = mountSection()
    await flushPromises()
    const input = wrapper.get('[aria-label="版块升级建议生成时刻"]')
    expect((input.element as HTMLInputElement).value).toBe('06:15')
    await input.setValue('07:30')
    await wrapper.findAll('button').filter(btn => btn.text() === '保存')[1]!.trigger('click')
    expect(updateScheduleTime).toHaveBeenCalledWith('board_upgrade_suggest', '07:30')
    expect(mocks.saveSettings).not.toHaveBeenCalled()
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
