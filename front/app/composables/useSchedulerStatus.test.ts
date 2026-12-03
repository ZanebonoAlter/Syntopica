import { describe, expect, it, vi } from 'vitest'
import { useSchedulerStatus } from './useSchedulerStatus'

const { trigger, reconcileNow } = vi.hoisted(() => ({
  trigger: vi.fn(),
  reconcileNow: vi.fn(),
}))

vi.mock('~/api', () => ({ useSchedulerApi: () => ({ triggerScheduler: trigger }) }))
vi.mock('~/composables/usePollBundle', () => ({ usePollBundle: () => ({ reconcileNow }) }))

describe('手动触发调度器', () => {
  it.each([
    [{ name: 'daily_report', accepted: false, started: false, message: '正在执行' }, '正在执行'],
    [undefined, '请求被拒绝'],
  ])('HTTP 成功但未接受时只展示失败反馈（%j）', async (data, message) => {
    trigger.mockResolvedValueOnce({ success: true, data })
    const scheduler = useSchedulerStatus()

    await scheduler.triggerScheduler('daily_report')

    expect(scheduler.schedulerTriggerFeedback.value.daily_report).toMatchObject({ accepted: false, message })
    expect(scheduler.schedulerSuccess.value).toBeNull()
    expect(reconcileNow).not.toHaveBeenCalled()
  })

  it('HTTP 失败继续显示原始错误，不产生成功反馈', async () => {
    trigger.mockResolvedValueOnce({ success: false, error: '触发请求失败' })
    const scheduler = useSchedulerStatus()

    await scheduler.triggerScheduler('daily_report')

    expect(scheduler.schedulerTriggerFeedback.value.daily_report).toMatchObject({ accepted: false, message: '触发请求失败' })
    expect(scheduler.schedulerSuccess.value).toBeNull()
  })

  it('accepted=true 时展示接受反馈并对账状态', async () => {
    trigger.mockResolvedValueOnce({ success: true, data: { accepted: true, started: false } })
    const scheduler = useSchedulerStatus()

    await scheduler.triggerScheduler('daily_report')

    expect(scheduler.schedulerTriggerFeedback.value.daily_report).toMatchObject({ accepted: true, message: '已接受请求' })
    expect(reconcileNow).toHaveBeenCalledOnce()
  })
})
