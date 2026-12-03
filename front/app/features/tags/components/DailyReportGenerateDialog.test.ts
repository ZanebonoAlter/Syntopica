/**
 * DailyReportGenerateDialog（R28 + add-daily-report-regenerate-entry 2.1-2.3）：
 * - 真实进度 done 上升沿 emit completed，供壳层刷新独立日报元信息与 A；不触发真实生成；
 * - 默认日期是本地今天（todayKey；不走 toISOString 的 UTC 截断）；
 * - 控制台传入 initialDate/initialBoardId 时预填选中日与当前板块；
 * - 日期输入的下界取服务端 retention_days（不硬编码 7），取不到时只给通用文案；
 * - 目标 (date, board) 已有日报时，提交前必须过危险确认；取消不发请求。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { todayKey } from '~/utils/todayKey'
import { rebuildWindowFloorKey } from '~/utils/rebuildWindow'

const state = vi.hoisted(() => ({ done: null as unknown as { value: boolean } }))
const api = vi.hoisted(() => ({
  generateDailyReport: vi.fn(),
  getDailyReportGaps: vi.fn(),
  getBoardDailyReports: vi.fn(),
}))
const confirmMock = vi.hoisted(() => vi.fn())
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }))

vi.mock('~/composables/useDailyReportProgress', async () => {
  const { ref } = await import('vue')
  const done = ref(false)
  state.done = done
  return {
    useDailyReportProgress: () => ({
      progress: ref(new Map()),
      done,
      jobId: ref(null),
      totalSaved: ref(0),
      totalBoards: ref(0),
      reset: vi.fn(),
    }),
  }
})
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
  api.getBoardDailyReports.mockReset().mockResolvedValue({ success: true, data: { reports: [] } })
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

function startButton(wrapper: Awaited<ReturnType<typeof mountDialog>>): HTMLElement {
  const button = [...wrapper.findAll('button')].find(item => item.text().includes('开始生成'))
  if (!button) throw new Error('未找到「开始生成」按钮')
  return button.element as HTMLElement
}

describe('DailyReportGenerateDialog — 完成事件', () => {
  it('done false→true 时 emit completed（供 R28 刷新元信息/A）', async () => {
    const wrapper = await mountDialog()
    state.done.value = true
    await nextTick()
    expect(wrapper.emitted('completed')).toHaveLength(1)

    state.done.value = false
    await nextTick()
    state.done.value = true
    await nextTick()
    expect(wrapper.emitted('completed')).toHaveLength(2)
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

  it('取不到窗口天数时不设 min，且文案不出现具体天数', async () => {
    api.getDailyReportGaps.mockResolvedValue({ success: false, error: 'boom' })
    const wrapper = await mountDialog()

    const input = wrapper.find('input[type="date"]')
    expect(input.attributes('min')).toBeUndefined()
    const hint = wrapper.find('[data-testid="generate-window-hint"]').text()
    expect(hint).toContain('早于保留窗口的日期由服务端拒绝')
    expect(hint).not.toMatch(/\d+\s*天/)
  })
})

describe('DailyReportGenerateDialog — 已有日报先确认覆盖（2.3）', () => {
  it('目标日期已有该板块日报：取消确认 → 不发请求', async () => {
    api.getBoardDailyReports.mockResolvedValue({
      success: true,
      data: { reports: [{ id: 9, period_date: '2026-11-01T12:00:00Z' }] },
    })
    confirmMock.mockResolvedValue(false)
    const wrapper = await mountDialog({ initialDate: '2026-11-01', initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0]![0]).toMatchObject({ danger: true })
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('确认后按 {date, board_id} 发起生成', async () => {
    api.getBoardDailyReports.mockResolvedValue({
      success: true,
      data: { reports: [{ id: 9, period_date: '2026-11-01T12:00:00Z' }] },
    })
    confirmMock.mockResolvedValue(true)
    const wrapper = await mountDialog({ initialDate: '2026-11-01', initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: '2026-11-01', board_id: 1974 })
  })

  it('目标日期没有日报（首次生成）：不弹确认，直接发起', async () => {
    const wrapper = await mountDialog({ initialDate: '2026-11-01', initialBoardId: 1974 })

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).not.toHaveBeenCalled()
    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: '2026-11-01', board_id: 1974 })
  })

  it('全板块作用域不逐板判定，但按批量破坏性动作弹确认', async () => {
    confirmMock.mockResolvedValue(false)
    const wrapper = await mountDialog({ initialDate: '2026-11-01' })

    startButton(wrapper).click()
    await flushPromises()

    expect(api.getBoardDailyReports).not.toHaveBeenCalled()
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0]![0]).toMatchObject({ danger: true })
    expect(String(confirmMock.mock.calls[0]![0].title)).toContain('全部板块')
    expect(api.generateDailyReport).not.toHaveBeenCalled()
  })

  it('全板块确认后才发起（不带 board_id）', async () => {
    confirmMock.mockResolvedValue(true)
    const wrapper = await mountDialog({ initialDate: '2026-11-01' })

    startButton(wrapper).click()
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: '2026-11-01' })
  })

  it('后端拒绝（超窗/闸占用）时原样透出文案', async () => {
    api.generateDailyReport.mockResolvedValue({
      success: false,
      error: '该日期早于标签边保留窗口（7 天），无法生成',
    })
    const wrapper = await mountDialog({ initialDate: '2021-01-01' })

    startButton(wrapper).click()
    await flushPromises()

    expect(notify.error).toHaveBeenCalledWith('该日期早于标签边保留窗口（7 天），无法生成')
  })
})
