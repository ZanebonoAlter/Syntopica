/**
 * DailyReportGenerateDialog（R28 + add-daily-report-regenerate-entry 2.1-2.3）：
 * - 真实进度 done 上升沿 emit completed，供壳层刷新独立日报元信息与 A；不触发真实生成；
 * - 默认日期是本地今天（todayKey；不走 toISOString 的 UTC 截断）；
 * - 控制台传入 initialDate/initialBoardId 时预填选中日与当前板块；
 * - 日期输入的下界取服务端 retention_days（不硬编码 7），取不到时只给通用文案；
 * - 目标 (date, board) 已有日报时，提交前必须过危险确认；取消不发请求。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { EVENT_TYPES } from '~/utils/eventTypes'
import { todayKey } from '~/utils/todayKey'
import { rebuildWindowFloorKey } from '~/utils/rebuildWindow'

const handlers = vi.hoisted(() => new Map<string, (message: Record<string, unknown>) => void>())
const api = vi.hoisted(() => ({
  generateDailyReport: vi.fn(),
  getDailyReportGaps: vi.fn(),
  getTodayReports: vi.fn(),
}))
const confirmMock = vi.hoisted(() => vi.fn())
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }))

vi.mock('~/composables/useEventStream', () => ({
  useEventStream: () => ({
    on(type: string, handler: (message: Record<string, unknown>) => void) {
      handlers.set(type, handler)
      return () => handlers.delete(type)
    },
  }),
}))
vi.mock('~/api/dailyReports', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/api/dailyReports')>()
  return { ...original, useDailyReportsApi: () => ({ ...api }) }
})
vi.mock('~/composables/useConfirm', () => ({
  useConfirm: () => ({ state: { value: null }, confirm: confirmMock, settle: vi.fn() }),
}))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => notify }))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))

import DailyReportGenerateDialog from './DailyReportGenerateDialog.vue'

enableAutoUnmount(afterEach)

// 默认日期必须按**本地**日判定：把时区钉在 UTC+8（本地日与 UTC 日存在差异的
// 区间才能区分两种实现），并在用例结束后恢复原设置（不污染同 worker 的其他文件）。
const originalTz = process.env.TZ
beforeAll(() => { process.env.TZ = 'Asia/Shanghai' })
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ
  else process.env.TZ = originalTz
})

beforeEach(() => {
  api.generateDailyReport.mockReset().mockResolvedValue({ success: true, data: { job_id: 'job-1', status: 'queued' } })
  api.getDailyReportGaps.mockReset().mockResolvedValue({
    success: true,
    data: {
      window_start: '2026-06-01', window_end: '2026-06-07', days: 7, retention_days: 7,
      gaps: [], missing_days: 0, total_missing: 0,
    },
  })
  api.getTodayReports.mockReset().mockImplementation(async (date: string) => ({ success: true, data: { date, reports: [] } }))
  confirmMock.mockReset().mockResolvedValue(true)
  notify.error.mockClear()
})

const dateInputStub = {
  name: 'AppInput',
  props: ['modelValue', 'min'],
  template: '<input type="date" :value="modelValue" :min="min">',
}

/** 挂载：真实 AppDialog 换成直通容器，AppInput/AppButton 用最小桩。 */
async function mountDialog(props: Record<string, unknown> = {}) {
  const wrapper = mount(DailyReportGenerateDialog, {
    props: { visible: true, boards: [{ id: 1974, label: '中东' }, { id: 1975, label: 'AI 与机器学习' }] as never, ...props },
    global: {
      stubs: {
        AppDialog: { name: 'AppDialog', props: ['modelValue'], template: '<div><slot /><slot name="footer" /></div>' },
        AppInput: dateInputStub,
        AppButton: { name: 'AppButton', template: '<button v-bind="$attrs"><slot /></button>' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

function dateValue(wrapper: Awaited<ReturnType<typeof mountDialog>>): string {
  return (wrapper.find('input[type="date"]').element as HTMLInputElement).value
}

function startButton(wrapper: Awaited<ReturnType<typeof mountDialog>>): HTMLButtonElement {
  const button = [...wrapper.findAll('button')].find(item => item.text().includes('开始生成'))
  if (!button) throw new Error('未找到「开始生成」按钮')
  return button.element as HTMLButtonElement
}

describe('DailyReportGenerateDialog — 完成事件', () => {
  it('只显示本次 job 的进度，只在本次 job 完成时 emit completed 一次', async () => {
    const wrapper = await mountDialog()
    const progress = handlers.get(EVENT_TYPES.DAILY_REPORT_PROGRESS)!
    const done = handlers.get(EVENT_TYPES.DAILY_REPORT_DONE)!

    done({ job_id: 'job-1' }) // 还没收到生成请求返回的 job_id
    await nextTick()
    expect(wrapper.emitted('completed')).toBeUndefined()

    startButton(wrapper).click()
    await flushPromises()
    progress({ job_id: 'scheduled', board_id: 1975, board_name: '定时任务', status: 'completed', progress: '1/1' })
    done({ job_id: 'scheduled' })
    await nextTick()
    expect(wrapper.text()).not.toContain('定时任务')
    expect(wrapper.emitted('completed')).toBeUndefined()

    progress({ job_id: 'job-1', board_id: 1974, board_name: '手动任务', status: 'generating', progress: '1/2' })
    await nextTick()
    expect(wrapper.text()).toContain('手动任务')
    done({ job_id: 'job-1' })
    await nextTick()
    expect(wrapper.emitted('completed')).toHaveLength(1)
    done({ job_id: 'job-1' })
    await nextTick()
    expect(wrapper.emitted('completed')).toHaveLength(1)
  })
})

describe('DailyReportGenerateDialog — 默认日期', () => {
  it('默认日期是本地今天（todayKey；不走 toISOString 的 UTC 截断）', async () => {
    vi.useFakeTimers()
    try {
      // 绝对时刻：UTC 还是 10-24，UTC+8 的本地已是 10-25
      vi.setSystemTime(new Date('2026-10-24T20:00:00Z'))
      const wrapper = await mountDialog()
      await nextTick()

      const value = dateValue(wrapper)
      expect(value).toBe(todayKey())
      expect(value).toBe('2026-10-25')
      // UTC 截断会落到昨天（本地 0–8 点正是这个坑）
      expect(value).not.toBe('2026-10-24')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('DailyReportGenerateDialog — 按选中日预填（add-daily-report-regenerate-entry 2.1/2.4）', () => {
  it('传入 initialDate / initialBoardId → 预填选中日与当前板块', async () => {
    const wrapper = await mountDialog({ initialDate: '2026-11-01', initialBoardId: 1974 })

    expect(dateValue(wrapper)).toBe('2026-11-01')
    expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('1974')
  })

  it('未传预填 → 仍为本地今天 + 全部板块', async () => {
    const wrapper = await mountDialog()

    expect(dateValue(wrapper)).toBe(todayKey())
    const select = wrapper.find('select').element as HTMLSelectElement
    expect(select.selectedIndex).toBe(0)
    expect(select.options[0]!.textContent).toContain('全部板块')
  })
})

describe('DailyReportGenerateDialog — 重建窗口下界（2.2）', () => {
  it('取到 retention_days 时 min = 今天 − 天数，并给具体天数文案', async () => {
    const wrapper = await mountDialog()

    expect(api.getDailyReportGaps).toHaveBeenCalled()
    const input = wrapper.find('input[type="date"]')
    expect(input.attributes('min')).toBe(rebuildWindowFloorKey(7))
    expect(wrapper.find('[data-testid="generate-window-hint"]').text()).toContain('7 天')
  })

  it('日期早于窗口时禁用提交、显示下界，且不查询或提交', async () => {
    const wrapper = await mountDialog({ initialDate: rebuildWindowFloorKey(8), initialBoardId: 1974 })

    expect(startButton(wrapper).disabled).toBe(true)
    expect(wrapper.find('[data-testid="generate-window-hint"]').text()).toContain(`所选日期早于窗口下界（${rebuildWindowFloorKey(7)}），无法重建`)
    startButton(wrapper).click()
    await flushPromises()
    expect(api.getTodayReports).not.toHaveBeenCalled()
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('取不到窗口天数时不设 min、不禁用提交，且文案不出现具体天数', async () => {
    api.getDailyReportGaps.mockResolvedValue({ success: false, error: 'boom' })
    const wrapper = await mountDialog({ initialDate: rebuildWindowFloorKey(8) })
    expect(startButton(wrapper).disabled).toBe(false)

    const input = wrapper.find('input[type="date"]')
    expect(input.attributes('min')).toBeUndefined()
    const hint = wrapper.find('[data-testid="generate-window-hint"]').text()
    expect(hint).toContain('早于保留窗口的日期由服务端拒绝')
    expect(hint).not.toMatch(/\d+\s*天/)
  })
})

describe('DailyReportGenerateDialog — 已有日报先确认覆盖（2.3）', () => {
  it.each(['失败响应', '请求异常', '缺少列表'])('无法确认是否已有日报（%s）：按危险操作确认，取消不提交', async (failure) => {
    if (failure === '请求异常') api.getTodayReports.mockRejectedValue(new Error('boom'))
    else if (failure === '失败响应') api.getTodayReports.mockResolvedValue({ success: false, error: 'boom' })
    else api.getTodayReports.mockResolvedValue({ success: true, data: { date: todayKey() } })
    confirmMock.mockResolvedValue(false)
    const wrapper = await mountDialog({ initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({
      danger: true,
      message: expect.stringContaining('当天的人工改判（移除 / 加回）重建后不会回放'),
    }))
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('窗口调大后，仍精确查目标日：已有日报且取消确认 → 不发请求', async () => {
    const date = rebuildWindowFloorKey(8)
    api.getDailyReportGaps.mockResolvedValue({ success: true, data: { retention_days: 10 } })
    api.getTodayReports.mockResolvedValue({
      success: true,
      data: { date, reports: [{ report_id: 9, semantic_board_id: 1974 }] },
    })
    confirmMock.mockResolvedValue(false)
    const wrapper = await mountDialog({ initialDate: date, initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(api.getTodayReports).toHaveBeenCalledWith(date)
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0]![0]).toMatchObject({ danger: true })
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('确认后按 {date, board_id} 发起生成', async () => {
    const date = rebuildWindowFloorKey(7)
    api.getTodayReports.mockResolvedValue({
      success: true,
      data: { date, reports: [{ report_id: 9, semantic_board_id: 1974 }] },
    })
    confirmMock.mockResolvedValue(true)
    const wrapper = await mountDialog({ initialDate: date, initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(api.generateDailyReport).toHaveBeenCalledWith({ date, board_id: 1974 })
  })

  it('目标日期没有日报（首次生成）：不弹确认，直接发起', async () => {
    const date = todayKey()
    const wrapper = await mountDialog({ initialDate: date, initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).not.toHaveBeenCalled()
    expect(api.generateDailyReport).toHaveBeenCalledWith({ date, board_id: 1974 })
  })

  it('全板块作用域不逐板判定，但按批量破坏性动作弹确认', async () => {
    confirmMock.mockResolvedValue(false)
    const wrapper = await mountDialog()

    startButton(wrapper).click()
    await flushPromises()

    expect(api.getTodayReports).not.toHaveBeenCalled()
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0]![0]).toMatchObject({ danger: true })
    expect(String(confirmMock.mock.calls[0]![0].title)).toContain('全部板块')
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('全板块确认后才发起（不带 board_id）', async () => {
    confirmMock.mockResolvedValue(true)
    const wrapper = await mountDialog()

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: todayKey() })
  })

  it('后端拒绝（超窗/闸占用）时原样透出文案', async () => {
    api.getDailyReportGaps.mockResolvedValue({ success: false, error: '窗口未取到' })
    api.generateDailyReport.mockResolvedValue({
      success: false,
      error: '该日期早于标签边保留窗口（7 天），无法生成',
    })
    const wrapper = await mountDialog({ initialDate: '2021-01-01', initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(api.getTodayReports).not.toHaveBeenCalled()
    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(notify.error).toHaveBeenCalledWith('该日期早于标签边保留窗口（7 天），无法生成')
  })
})
