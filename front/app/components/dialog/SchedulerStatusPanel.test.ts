import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { SchedulerStatus, SchedulerTask, SchedulerTriggerResult } from '~/types/scheduler'
import SchedulerStatusPanel from './SchedulerStatusPanel.vue'

const mocks = vi.hoisted(() => ({
  statuses: [] as SchedulerStatus[],
  feedback: {} as Record<string, SchedulerTriggerResult | undefined>,
  loading: false,
  triggerLoading: false,
  scheduleTimeLoading: false,
  error: null as string | null,
  success: null as string | null,
  loadSchedulersStatus: vi.fn(),
  triggerScheduler: vi.fn(),
  updateScheduleTime: vi.fn(),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span />' },
}))

vi.mock('~/composables/useSchedulerStatus', async () => {
  const { ref } = await import('vue')
  return {
    useSchedulerStatus: () => ({
      schedulerStatuses: ref(mocks.statuses),
      schedulerTriggerFeedback: ref(mocks.feedback),
      schedulerLoading: ref(mocks.loading),
      schedulerTriggerLoading: ref(mocks.triggerLoading),
      scheduleTimeLoading: ref(mocks.scheduleTimeLoading),
      schedulerError: ref(mocks.error),
      schedulerSuccess: ref(mocks.success),
      loadSchedulersStatus: mocks.loadSchedulersStatus,
      triggerScheduler: mocks.triggerScheduler,
      updateScheduleTime: mocks.updateScheduleTime,
    }),
  }
})

function scheduler(overrides: Partial<SchedulerStatus> = {}): SchedulerStatus {
  return {
    name: 'auto_refresh',
    check_interval: 60,
    status: 'idle',
    database_state: task({ status: 'idle' }),
    ...overrides,
  }
}

function task(overrides: Partial<SchedulerTask> = {}): SchedulerTask {
  return {
    id: 1,
    name: 'auto_refresh',
    description: '',
    check_interval: 60,
    last_execution_time: null,
    next_execution_time: null,
    status: 'running',
    last_error: '',
    last_error_time: null,
    total_executions: 1,
    successful_executions: 0,
    failed_executions: 0,
    consecutive_failures: 0,
    last_execution_duration: null,
    last_execution_result: '',
    created_at: '',
    updated_at: '',
    success_rate: 0,
    ...overrides,
  }
}

function mountPanel() {
  return mount(SchedulerStatusPanel)
}

function action(wrapper: ReturnType<typeof mountPanel>, label: string) {
  return wrapper.findAll('button, [role="button"]').find(button => button.text() === label)!
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.statuses = [scheduler()]
  mocks.feedback = {}
  mocks.loading = false
  mocks.triggerLoading = false
  mocks.scheduleTimeLoading = false
  mocks.error = null
  mocks.success = null
  mocks.loadSchedulersStatus.mockResolvedValue(undefined)
  mocks.triggerScheduler.mockResolvedValue(undefined)
  mocks.updateScheduleTime.mockResolvedValue(true)
})

describe('SchedulerStatusPanel', () => {
  it('loads scheduler status and renders display names with their state', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(mocks.loadSchedulersStatus).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('后台刷新')
    expect(wrapper.text()).toContain('auto_refresh')
    expect(wrapper.text()).toContain('空闲')
  })

  it('triggers the selected scheduler by name', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await action(wrapper, '执行').trigger('click')

    expect(mocks.triggerScheduler).toHaveBeenCalledExactlyOnceWith('auto_refresh')
  })

  it('disables execution for busy schedulers and for every scheduler during a trigger request', async () => {
    mocks.statuses = [
      scheduler({ is_executing: true }),
      scheduler({ name: 'daily_report', status: 'idle', database_state: task({ status: 'idle' }) }),
    ]
    const wrapper = mountPanel()
    await flushPromises()
    const executeButtons = wrapper.findAll('button, [role="button"]').filter(button => button.text() === '执行')

    expect(executeButtons[0]!.attributes('disabled')).toBeDefined()
    expect(executeButtons[1]!.attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('执行中…')
    wrapper.unmount()

    mocks.triggerLoading = true
    const pendingWrapper = mountPanel()
    await flushPromises()
    const pendingButtons = pendingWrapper.findAll('button, [role="button"]').filter(button => button.text() === '执行')
    expect(pendingButtons.every(button => button.attributes('disabled') !== undefined)).toBe(true)
  })

  it('shows accepted and rejected trigger feedback for the matching scheduler', async () => {
    mocks.statuses = [scheduler(), scheduler({ name: 'daily_report', status: 'idle' })]
    mocks.feedback = {
      auto_refresh: { name: 'auto_refresh', accepted: true, started: true, message: '刷新请求已接受' },
      daily_report: { name: 'daily_report', accepted: false, started: false, message: '已有任务执行中' },
    }
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.text()).toContain('刷新请求已接受')
    expect(wrapper.text()).toContain('已有任务执行中')
  })

  it('edits a wall-clock schedule and saves it by scheduler name and time', async () => {
    mocks.statuses = [scheduler({ name: 'daily_report', status: 'idle', schedule_time: '21:00' })]
    const wrapper = mountPanel()
    await flushPromises()

    await action(wrapper, '编辑').trigger('click')
    await wrapper.get('[type="time"]').setValue('22:15')
    await action(wrapper, '保存').trigger('click')
    await flushPromises()

    expect(mocks.updateScheduleTime).toHaveBeenCalledExactlyOnceWith('daily_report', '22:15')
    expect(wrapper.find('[type="time"]').exists()).toBe(false)
  })
})
