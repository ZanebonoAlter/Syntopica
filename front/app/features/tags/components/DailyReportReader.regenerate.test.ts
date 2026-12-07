/**
 * 日报阅读页 · 「重新生成这天」（add-daily-report-regenerate-entry 1.1-1.4 / 4.1）。
 *
 * 判据（机械断言，见 change 的 ui-design.md「验收映射」）：
 * - 空态不出现重生成入口（沿用既有「生成这一天」）；
 * - 有日报时入口存在可点，请求参数取**当前渲染报告**的 period_date（不是 URL 初始日、
 *   不是客户端今天）与当前板块；
 * - 取消危险确认 → 零请求；
 * - 进度事件只认自己的 job_id：别人的终态不刷新，自己的终态才 loadReports + 重取详情；
 * - 4xx/409 原样透出后端文案，按钮恢复可点。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { __mediaQueryClient } from '~/composables/useMediaQuery'
import type { DailyReport, DailyReportListItem } from '~/api/dailyReports'

const api = vi.hoisted(() => ({
  getBoardDailyReports: vi.fn(),
  getTodayReports: vi.fn().mockResolvedValue({ success: true, data: { date: '2026-06-21', reports: [] } }),
  getDailyReportDetail: vi.fn(),
  getDailyReportGaps: vi.fn(),
  getTopicLifeline: vi.fn(),
  getArticle: vi.fn(),
  getWatchHits: vi.fn(),
  getLaneDynamics: vi.fn(),
  listContexts: vi.fn(),
  getReportAnnotations: vi.fn(),
  anchorAnnotation: vi.fn(),
  askAnnotation: vi.fn(),
  deleteAnnotation: vi.fn(),
  rebucketSection: vi.fn(),
  generateDailyReport: vi.fn(),
  getThreadRelations: vi.fn().mockResolvedValue({
    success: true,
    data: {
      report_id: 1, days: 7, window_start: '', window_end: '', status: 'empty', threads: {}, total: 0, skipped_no_embedding: 0,
    },
  }),
  getReportKeyEvents: vi.fn().mockResolvedValue({ success: true, data: { status: 'idle', markers: [] } }),
  getTopicKeyEvents: vi.fn().mockResolvedValue({ success: true, data: { topic_id: 1, days: 14, markers: [] } }),
  putThreadKeyEvent: vi.fn(),
  patchKeyEventMarker: vi.fn(),
}))

const notify = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), success: vi.fn() }))
const confirmMock = vi.hoisted(() => vi.fn())

/** WS 桩：把注册的处理器抓出来，用例里手动派发事件（真实用例走真 WebSocket 不稳）。 */
const stream = vi.hoisted(() => {
  const handlers = new Map<string, Set<(msg: Record<string, unknown>) => void>>()
  return {
    on(type: string, handler: (msg: Record<string, unknown>) => void) {
      if (!handlers.has(type)) handlers.set(type, new Set())
      handlers.get(type)!.add(handler)
      return () => { handlers.get(type)?.delete(handler) }
    },
    emit(type: string, msg: Record<string, unknown>) {
      for (const handler of [...(handlers.get(type) ?? [])]) handler(msg)
    },
    reset() { handlers.clear() },
  }
})

vi.mock('~/composables/useNotify', () => ({ useNotify: () => notify }))
vi.mock('~/composables/useConfirm', () => ({
  useConfirm: () => ({ state: { value: null }, confirm: confirmMock, settle: vi.fn() }),
}))
vi.mock('~/composables/useEventStream', () => ({ useEventStream: () => ({ on: stream.on }) }))

vi.mock('~/api/dailyReports', () => ({
  useDailyReportsApi: () => ({
    getBoardDailyReports: api.getBoardDailyReports,
    getTodayReports: api.getTodayReports,
    getDailyReportDetail: api.getDailyReportDetail,
    getDailyReportGaps: api.getDailyReportGaps,
    getTopicLifeline: api.getTopicLifeline,
    rebucketSection: api.rebucketSection,
    generateDailyReport: api.generateDailyReport,
    getThreadRelations: api.getThreadRelations,
    getReportKeyEvents: api.getReportKeyEvents,
    getTopicKeyEvents: api.getTopicKeyEvents,
    putThreadKeyEvent: api.putThreadKeyEvent,
    patchKeyEventMarker: api.patchKeyEventMarker,
  }),
}))
vi.mock('~/api/articles', () => ({ useArticlesApi: () => ({ getArticle: api.getArticle }) }))
vi.mock('~/api/topicWatches', () => ({ useTopicWatchesApi: () => ({ getWatchHits: api.getWatchHits }) }))
vi.mock('~/api/laneDynamics', () => ({ useLaneDynamicsApi: () => ({ getLaneDynamics: api.getLaneDynamics }) }))
vi.mock('~/api/boardEnrichment', () => ({ useBoardEnrichmentApi: () => ({ listContexts: api.listContexts }) }))
vi.mock('~/api/marginNotes', () => ({
  useMarginNotesApi: () => ({
    getReportAnnotations: api.getReportAnnotations,
    anchorAnnotation: api.anchorAnnotation,
    askAnnotation: api.askAnnotation,
    deleteAnnotation: api.deleteAnnotation,
  }),
}))
vi.mock('@floating-ui/vue', () => ({ useFloating: () => ({ floatingStyles: { value: {} } }) }))
vi.mock('@floating-ui/dom', () => ({ autoUpdate: vi.fn(), offset: vi.fn(), shift: vi.fn(), flip: vi.fn() }))
vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" />' },
}))

import DailyReportReader from './DailyReportReader.vue'

const reports: DailyReportListItem[] = [
  {
    id: 60,
    semantic_board_id: 1974,
    period_date: '2026-06-21T12:00:00Z',
    title: '6 月 21 日日报',
    summary: '今日摘要',
    status: 'completed',
    cluster_count: 1,
    article_count: 4,
    event_tag_count: 2,
    created_at: '2026-06-21T12:00:00Z',
  },
  {
    id: 52,
    semantic_board_id: 1974,
    period_date: '2026-06-20T12:00:00Z',
    title: '6 月 20 日日报',
    summary: '昨日摘要',
    status: 'completed',
    cluster_count: 1,
    article_count: 2,
    event_tag_count: 1,
    created_at: '2026-06-20T12:00:00Z',
  },
]

function makeDetail(id: number): DailyReport {
  return {
    ...reports.find(report => report.id === id)!,
    highlights: [],
    dynamics: '',
    sections: [],
    updated_at: '2026-06-21T12:00:00Z',
  }
}

async function mountReader(overrides: Record<string, unknown> = {}) {
  const wrapper = mount(DailyReportReader, {
    attachTo: document.body,
    props: {
      boardId: 1974,
      boardTitle: '中东',
      mode: 'desk',
      initialDate: '2026-06-21',
      today: '2026-06-21',
      ...overrides,
    },
    global: {
      stubs: {
        DailyReportTopicSection: { name: 'DailyReportTopicSection', props: ['locateThread'], template: '<div />' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

function regenerateButton(wrapper: Awaited<ReturnType<typeof mountReader>>) {
  return wrapper.find('[data-testid="reader-regenerate"]')
}

let wrapper: Awaited<ReturnType<typeof mountReader>> | null = null

describe('DailyReportReader · 重新生成这天', () => {
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    stream.reset()
    api.getBoardDailyReports.mockResolvedValue({ success: true, data: { reports } })
    api.getDailyReportDetail.mockImplementation(async (id: number) => ({ success: true, data: { report: makeDetail(id) } }))
    api.getDailyReportGaps.mockResolvedValue({
      success: true,
      data: {
        window_start: '2026-06-14', window_end: '2026-06-20', days: 7, retention_days: 7,
        gaps: [], missing_days: 0, total_missing: 0,
      },
    })
    api.getArticle.mockResolvedValue({ success: true, data: { id: 99, title: '航运恢复观察' } })
    api.getWatchHits.mockResolvedValue({ success: true, data: [] })
    api.getLaneDynamics.mockResolvedValue({ success: true, data: { window_days: 14, has_reports: true, lanes: [], candidates: [] } })
    api.listContexts.mockResolvedValue({ success: true, data: [] })
    api.getReportAnnotations.mockResolvedValue({ success: true, data: { annotations: [] } })
    api.generateDailyReport.mockResolvedValue({ success: true, data: { job_id: 'job-mine', status: 'queued' } })
    confirmMock.mockReset().mockResolvedValue(true)
    notify.error.mockClear()
    notify.warn.mockClear()
    localStorage.clear()
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
    vi.clearAllMocks()
    window.matchMedia = originalMatchMedia
    __mediaQueryClient.value = false
  })

  it('空态：只有「生成这一天」，不出现重生成入口', async () => {
    api.getBoardDailyReports.mockResolvedValue({ success: true, data: { reports: [] } })
    wrapper = await mountReader({ initialDate: '2026-06-19' })

    expect(wrapper.find('[data-testid="desk-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="desk-empty-generate"]').exists()).toBe(true)
    expect(regenerateButton(wrapper).exists()).toBe(false)
  })

  it('有日报：入口常驻可点', async () => {
    wrapper = await mountReader()
    const button = regenerateButton(wrapper)
    expect(button.exists()).toBe(true)
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.text()).toContain('重新生成这天')
  })

  it('取消危险确认 → 零请求、日报不变', async () => {
    confirmMock.mockResolvedValue(false)
    wrapper = await mountReader()

    await regenerateButton(wrapper).trigger('click')
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0]![0]).toMatchObject({
      danger: true,
      message: expect.stringContaining('当天的人工改判（移除 / 加回）重建后不会回放'),
    })
    assertNoGenerate()
    expect(regenerateButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('确认后按当前渲染日 + 当前板块请求，并进 pending 态', async () => {
    wrapper = await mountReader()

    await regenerateButton(wrapper).trigger('click')
    await flushPromises()

    expect(api.generateDailyReport).toHaveBeenCalledTimes(1)
    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: '2026-06-21', board_id: 1974 })
    const button = regenerateButton(wrapper)
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.text()).toContain('正在重新生成…')
  })

  it('翻到较早一期后重生成 → 日期取当期（不是页面初始日期）', async () => {
    wrapper = await mountReader()
    // 「较早一期」= 索引 +1（列表按日期降序）
    const older = wrapper.findAll('.drm-toolbar button').find(button => button.text().includes('较早一期'))
    expect(older).toBeTruthy()
    await older!.trigger('click')
    await flushPromises()
    expect(api.getDailyReportDetail).toHaveBeenCalledWith(52)

    await regenerateButton(wrapper).trigger('click')
    await flushPromises()

    expect(api.generateDailyReport).toHaveBeenCalledWith({ date: '2026-06-20', board_id: 1974 })
  })

  it('别人的 job 终态不刷新；自己的 job 终态触发 loadReports 与详情重取', async () => {
    wrapper = await mountReader()
    await regenerateButton(wrapper).trigger('click')
    await flushPromises()

    const listCalls = api.getBoardDailyReports.mock.calls.length
    const detailCalls = api.getDailyReportDetail.mock.calls.length
    const annotationCalls = api.getReportAnnotations.mock.calls.length

    // 定时任务/其它入口的进度与终态：job_id 不匹配 → 一律忽略
    stream.emit('daily_report_progress', {
      type: 'daily_report_progress', job_id: 'job-other', status: 'completed', board_id: 1974, progress: '1/1', saved: 3,
    })
    stream.emit('daily_report_done', { type: 'daily_report_done', job_id: 'job-other', total_saved: 3, total_boards: 1 })
    await flushPromises()

    expect(api.getBoardDailyReports).toHaveBeenCalledTimes(listCalls)
    expect(api.getDailyReportDetail).toHaveBeenCalledTimes(detailCalls)
    expect(regenerateButton(wrapper).attributes('disabled')).toBeDefined()

    // 自己的终态 → 重取列表 + 重取正文（section id 已整份换掉）
    stream.emit('daily_report_done', { type: 'daily_report_done', job_id: 'job-mine', total_saved: 1, total_boards: 1 })
    await flushPromises()

    expect(api.getBoardDailyReports.mock.calls.length).toBeGreaterThan(listCalls)
    expect(api.getDailyReportDetail.mock.calls.length).toBeGreaterThan(detailCalls)
    // 同日覆盖 report id 不变 → 页边注靠强制重拉跟上（否则批注与高亮停留在上一版）
    expect(api.getReportAnnotations.mock.calls.length).toBeGreaterThan(annotationCalls)
    expect(regenerateButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('409/4xx：原样透出后端文案，按钮恢复可点', async () => {
    api.generateDailyReport.mockResolvedValueOnce({ success: false, error: '日报生成正在进行中（already_running）' })
    wrapper = await mountReader()

    await regenerateButton(wrapper).trigger('click')
    await flushPromises()

    expect(notify.error).toHaveBeenCalledWith('日报生成正在进行中（already_running）')
    const button = regenerateButton(wrapper)
    expect(button.attributes('disabled')).toBeUndefined()

    // 恢复可点后可再次触发
    await button.trigger('click')
    await flushPromises()
    expect(api.generateDailyReport).toHaveBeenCalledTimes(2)
  })

  it('展示日早于保留窗口 → 入口禁用并说明原因，点也不发请求', async () => {
    api.getBoardDailyReports.mockResolvedValue({
      success: true,
      data: {
        reports: [{
          ...reports[0]!,
          id: 44,
          period_date: '2026-06-01T12:00:00Z',
          title: '6 月 1 日日报',
        }],
      },
    })
    // 该期日报不在默认 fixture 列表里：先钉住详情，再挂载（深链首屏就会取它）
    api.getDailyReportDetail.mockResolvedValue({
      success: true,
      data: {
        report: {
          ...makeDetail(60),
          id: 44,
          period_date: '2026-06-01T12:00:00Z',
          title: '6 月 1 日日报',
        },
      },
    })
    wrapper = await mountReader({ initialDate: '2026-06-01' })
    await flushPromises()

    const button = regenerateButton(wrapper)
    expect(button.exists()).toBe(true)
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('title')).toContain('7 天')

    await button.trigger('click')
    await flushPromises()
    assertNoGenerate()
  })
})

function assertNoGenerate() {
  expect(api.generateDailyReport).not.toHaveBeenCalled()
}
