import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import type { EffectScope, Ref } from 'vue'
import type { RssFeed } from '~/types'
import type { SchedulerAIHealthRoute, SchedulerStatus } from '~/types/scheduler'
import { createPulse } from '../scene/pulse'
import { dailyReportTodayState, latestReportDate } from './deriveHomeMap'

/**
 * 【永久·契约】首页脉络地图数据层（tasks 2.2 / 11.3）。
 * 只断言用户可观察契约：归一后形状（id 皆 string、camelCase）、单端点失败保留旧值并标过期、
 * 无旧值时缺省不填 0、`ensureStarted()` 只调一次、`/feeds` 不重拉、归板率统计只请求一次、
 * 首屏请求清单里没有任何写方法与贵端点、`dataAsOf` 规则、feeds 快照不被阅读层收窄。
 *
 * mock 打在 HTTP 边界（`~/api/client`）：门面 `useHomeMapApi` 与各 normalizer 都是真实代码，
 * 这样「端点字符串只在 api 层」「归一后形状」都被真实走到。
 */

const { getMock, postMock, putMock, deleteMock, ensureStartedMock, storeHolder } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  putMock: vi.fn(),
  deleteMock: vi.fn(),
  ensureStartedMock: vi.fn(),
  storeHolder: {
    // 与 Pinia setup store 同语义：reactive 包裹，ref 自动解包（apiStore.feeds 直接是数组）
    current: null as null | { feeds: RssFeed[], error: string | null, fetchFeeds: ReturnType<typeof vi.fn> },
  },
}))

vi.mock('~/api/client', () => ({
  apiClient: {
    get: getMock,
    post: postMock,
    put: putMock,
    delete: deleteMock,
    // 与 utils/api-helpers buildQueryString 同款（跳过 undefined / null / ''）
    buildQueryParams: (params: unknown) => {
      if (!params || typeof params !== 'object') return ''
      const sp = new URLSearchParams()
      for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
        if (v !== undefined && v !== null && v !== '') sp.append(k, String(v))
      }
      return sp.toString()
    },
  },
}))
vi.mock('~/composables/usePollBundle', async importOriginal => ({
  ...await importOriginal<typeof import('~/composables/usePollBundle')>(),
  usePollBundle: () => ({ ensureStarted: ensureStartedMock }),
}))
vi.mock('~/stores/api', () => ({ useApiStore: () => storeHolder.current }))

const { useHomeMapData: createHomeMapData } = await import('./useHomeMapData')
let scope: EffectScope

function useHomeMapData() {
  return scope.run(createHomeMapData)!
}

// ── 夹具：raw wire 形状（snake_case + 数字 id）─────────────────────────────────

const STORE_FEEDS: RssFeed[] = [
  { id: '1', title: '源一', description: '', url: 'u', category: '3', lastUpdated: '', articleCount: 1, refreshStatus: 'success', articleSummaryEnabled: true, completionOnRefresh: true },
  { id: '2', title: '源二', description: '', url: 'u', category: '', lastUpdated: '', articleCount: 1, refreshStatus: 'error', refreshError: 'boom', articleSummaryEnabled: true, completionOnRefresh: false },
  { id: '3', title: '源三', description: '', url: 'u', category: '3', lastUpdated: '', articleCount: 1, refreshStatus: 'idle' },
]

/** 首屏 11 个端点的成功响应（key = 实际请求 URL）。 */
function firstScreenResponses(): Map<string, unknown> {
  return new Map([
    ['/articles/stats', { success: true, data: { total: 2387, unread: 1832, favorite: 192 } }],
    ['/semantic-boards?status=active', { success: true, data: { items: [{ id: 1980, label: '生成式 AI', slug: 'gen', ref_count: 500, tag_count: 42, description: '', display_order: 1, status: 'active', protected: false, enrichment_enabled: true }], total: 1 } }],
    ['/semantic-boards/overview', { success: true, data: { date: '2026-12-05', boards: [{ board_id: 1980, label: '生成式 AI', tag_count: 42, report_date: '2026-12-04', report_title: '头条', data_delayed: false, data_unavailable: false, attention: 20, lanes: [] }], top_lanes: null } }],
    ['/daily-reports/today', { success: true, data: { date: '2026-12-05', reports: [{ report_id: 9, semantic_board_id: 1980, period_date: '2026-12-05', title: 't', status: 'completed' }] } }],
    ['/content-completion/overview', { success: true, data: { ai_configured: true, blocked_count: 2, blocked_reasons: { ai_unconfigured_count: 0, feed_disabled_count: 2, ready_but_missing_content_count: 0, waiting_for_firecrawl_count: 0 }, completed_count: 84672, failed_count: 11, is_executing: false, last_error: '', next_run: '2026-12-05T12:09:56+08:00', pending_count: 2, processing_count: 0, total_count: 84687 } }],
    ['/discovery/catalog/status', { success: true, data: { total: 3097, ok: 0, broken: 0, unknown: 3097, gone: 0, embedded: 0 } }],
    ['/feeds/ingest-stats?hours=24', { success: true, data: { hours: 24, total: 12, feeds: [{ feed_id: 1, count: 9 }, { feed_id: 2, count: 3 }] } }],
    ['/annotations?page_size=1', { success: true, data: { annotations: [], total: 23 } }],
    ['/feeds/board-hit-stats?window=7', { success: true, data: { items: [{ feed_id: 1, title: '源一', tagging_enabled: true, articles: 205, in_board: 140, tagged_no_board: 63, untagged_pending: 1, untagged_settled: 1, hit_rate: 0.68, boards: [{ board_id: 1980, label: '生成式 AI', articles: 130 }] }] } }],
    ['/auxiliary-labels?status=active&per_page=1', { success: true, data: { items: [], total: 24684 } }],
    ['/composite-labels', { success: true, data: { items: [], total: 17 } }],
  ])
}

const FIRST_SCREEN_URLS = [...firstScreenResponses().keys()]
const POLL_REFRESH_URLS = FIRST_SCREEN_URLS.filter(url => !/^\/(auxiliary|composite)-labels/.test(url))

function publishPoll(reconciledAt: number, serverTime: string | null = null) {
  useState<string | null>('poll:server-time').value = serverTime
  useState<number>('tag-queue-progress:last').value = reconciledAt
  return nextTick()
}

const GAPS_RESPONSE = { success: true, data: { window_start: '2026-11-28', window_end: '2026-12-04', days: 7, retention_days: 7, gaps: [{ date: '2026-12-03', board_id: 1980, board_label: '生成式 AI' }], missing_days: 1, total_missing: 1 } }
const ARTICLES_RESPONSE = { success: true, data: { items: [{ id: 501, feed_id: 1, title: '文章甲', link: 'https://x/1', pub_date: '2026-12-05T08:00:00+08:00', created_at: '2026-12-05T08:00:00+08:00', read: false, favorite: false }], pagination: { page: 1, pages: 1, per_page: 5, total: 1 } } }
const RECOMMENDATIONS_RESPONSE = {
  success: true,
  data: [1, 2, 3, 4, 5].map(n => ({ id: n, route_id: 100 + n, board_id: null, source: 'qa', score: 0.5, llm_reason: `理由${n}`, status: 'pending', created_at: `2026-12-0${n}T00:00:00Z`, route_namespace: 'ns', route_path: `/p${n}`, route_name: '资讯', route_example: '', usable_directly: true, requires_parameters: false, parameters: '{}', board_label: '' })),
}

function requestedUrls(): string[] {
  return getMock.mock.calls.map(call => call[0] as string)
}

function feedStore(feeds: RssFeed[], error: string | null = null) {
  return reactive({ feeds: ref(feeds) as Ref<RssFeed[]>, error: ref(error) as Ref<string | null>, fetchFeeds: vi.fn() })
}

beforeEach(() => {
  scope = effectScope()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-05T10:00:00Z'))
  getMock.mockReset().mockImplementation(async (url: string) => firstScreenResponses().get(url) ?? { success: false, error: `no mock for ${url}` })
  postMock.mockReset()
  putMock.mockReset()
  deleteMock.mockReset()
  ensureStartedMock.mockReset()
  storeHolder.current = feedStore([...STORE_FEEDS])
})

afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

describe('首屏并行拉取', () => {
  it('11 个只读端点各 GET 一次：归板率统计只一次、/feeds 不重拉、无写方法、无贵端点', async () => {
    const store = storeHolder.current!
    const data = useHomeMapData()
    await data.load()

    const urls = requestedUrls()
    expect([...urls].sort()).toEqual([...FIRST_SCREEN_URLS].sort())
    expect(urls.filter(u => u.startsWith('/feeds/board-hit-stats'))).toHaveLength(1)
    expect(urls.some(u => u === '/feeds' || u.startsWith('/feeds?'))).toBe(false)
    expect(urls.some(u => /gaps|recommendations|thread-relations|section-timeline|lifecycle|lane-dynamics|clusters/.test(u))).toBe(false)
    expect(postMock).not.toHaveBeenCalled()
    expect(putMock).not.toHaveBeenCalled()
    expect(deleteMock).not.toHaveBeenCalled()
    expect(store.fetchFeeds).not.toHaveBeenCalled()
  })

  it('ensureStarted() 只调一次：实例化调、load 两次不重复', async () => {
    const data = useHomeMapData()
    expect(ensureStartedMock).toHaveBeenCalledTimes(1)
    await Promise.all([data.load(), data.load()])
    await data.load()
    expect(ensureStartedMock).toHaveBeenCalledTimes(1)
    expect(requestedUrls().sort()).toEqual([...FIRST_SCREEN_URLS].sort())
  })

  it('并发重入 load() 共享同一个 in-flight：首屏端点不被重复请求', async () => {
    const data = useHomeMapData()
    await Promise.all([data.load(), data.load()])
    expect(requestedUrls().filter(u => u === '/articles/stats')).toHaveLength(1)
    expect(data.loading.value).toBe(false)
  })

  it('归一后形状：id 皆 string、字段 camelCase、队列量纲分开、engines 路由 camelCase', async () => {
    useState<SchedulerAIHealthRoute[]>('scheduler:ai-health-routes').value = [
      { route_name: 'default', capability: 'topic_tagging', primary_model: 'm', vendor: 'v', reachable: false },
    ]
    useState<SchedulerStatus[]>('poll:schedulers').value = schedulerRows()
    useState<number>('tag-queue-progress:last').value = 1
    useState<number>('notifications:unread-count').value = 7
    const data = useHomeMapData()
    await data.load()
    const s = data.snapshot.value

    expect(s.feeds).toMatchObject({ total: 3, errors: 1, autoSummaryEnabled: 1 })
    expect(s.feeds?.items[1]).toMatchObject({ id: '2', categoryId: '', refreshStatus: 'error', refreshError: 'boom' })
    expect(s.articles).toEqual({ unarchived: 2387, unread: 1832, favorite: 192 })
    expect(s.boards).toEqual([{ id: '1980', label: '生成式 AI', slug: 'gen', tagCount: 42, refCount: 500, description: '', displayOrder: 1, status: 'active', isProtected: false, enrichmentEnabled: true }])
    expect(s.overview?.boards[0]).toMatchObject({ boardId: '1980', label: '生成式 AI', reportDate: '2026-12-04', reportTitle: '头条', attention: 20 })
    expect(s.todayReports).toEqual({ date: '2026-12-05', reports: [{ reportId: '9', boardId: '1980', periodDate: '2026-12-05', title: 't', status: 'completed' }] })
    expect(s.contentCompletion).toEqual({
      aiConfigured: true,
      isExecuting: false,
      pending: 2,
      processing: 0,
      blocked: 2,
      completed: 84672,
      failed: 11,
      total: 84687,
      nextRun: '2026-12-05T12:09:56+08:00',
      lastError: '',
      blockedReasons: { waitingForFirecrawl: 0, feedDisabled: 2, aiUnconfigured: 0, readyButMissingContent: 0 },
    })
    expect(s.catalogStatus).toEqual({ total: 3097, ok: 0, broken: 0, unknown: 3097, gone: 0, embedded: 0 })
    expect(s.ingestStats).toEqual({ hours: 24, total: 12, feeds: [{ feedId: '1', count: 9 }, { feedId: '2', count: 3 }] })
    expect(s.annotationCount).toBe(23)
    expect(s.boardHitStats).toEqual({
      windowDays: 7,
      items: [{ feedId: '1', title: '源一', taggingEnabled: true, articles: 205, inBoard: 140, taggedNoBoard: 63, untaggedPending: 1, untaggedSettled: 1, hitRate: 0.68, boards: [{ boardId: '1980', label: '生成式 AI', articles: 130 }] }],
    })
    expect(s.activeAuxiliaryLabelCount).toBe(24684)
    expect(s.compositeLabelCount).toBe(17)
    // poll 分发态
    expect(s.pollReconciled).toBe(true)
    expect(s.tagQueue).toEqual({ pending: 0, processing: 0, completedToday: 0, failed: 0 })
    expect(s.embeddingQueue).toBeNull()
    expect(s.unreadCount).toBe(7)
    expect(s.aiHealthRoutes).toEqual([{ routeName: 'default', capability: 'topic_tagging', primaryModel: 'm', vendor: 'v', reachable: false }])
    expect(s.dailyReportScheduler).toEqual({
      isExecuting: false,
      status: 'idle',
      scheduleTime: '20:45',
      scheduleDeadline: '23:30',
      nextRun: Date.parse('2026-12-06T20:45:00+08:00'),
      lastRun: { reportCount: 11 },
      lastError: '',
      lastExecutionTime: '2026-12-06T20:45:00+08:00',
    })
    expect(s.autoRefreshScheduler).toEqual({ status: 'idle', lastRunStartedAt: '2026-12-06T20:24:14+08:00' })
    // 组件层 / composable 可见的形状里不该残留 snake_case，也不该把其余 15 个调度器整段透传
    expect(JSON.stringify(s)).not.toMatch(/_enabled|_count|_id"|tag_count|ref_count|report_date|feed_id|log_cleanup|firecrawl/)
    expect(s).not.toHaveProperty('schedulers')
    expect(Object.values(s.stale).some(Boolean)).toBe(false)
  })
})

/** poll `schedulers[]` 的真实 wire 形状（2026-12-06 本机实测，节选三行）：next_run 是 epoch 秒。 */
function schedulerRows(): SchedulerStatus[] {
  return [
    { name: 'log_cleanup', status: 'idle', check_interval: 3600, next_run: 1796572876, is_executing: false, description: '清理日志' } as SchedulerStatus,
    {
      name: 'auto_refresh',
      status: 'idle',
      check_interval: 60,
      next_run: 1796569276,
      is_executing: false,
      last_run_summary: { started_at: '2026-12-06T20:24:14+08:00', scanned_feeds: 31, due_feeds: 11, triggered_feeds: 11, trigger_source: 'scheduled' },
    } as SchedulerStatus,
    {
      name: 'daily_report',
      status: 'idle',
      check_interval: 0,
      next_run: 1796561100,
      is_executing: false,
      schedule_time: '20:45',
      schedule_deadline: '23:30',
      database_state: { last_error: '', last_execution_time: '2026-12-06T20:45:00+08:00', success_rate: 100 } as SchedulerStatus['database_state'],
      last_run_summary: {
        started_at: '2026-12-06T20:45:00+08:00',
        finished_at: '2026-12-06T20:56:31+08:00', report_count: 11, trigger_source: 'scheduled', backfilled_count: 0,
      } as SchedulerStatus['last_run_summary'],
    } as SchedulerStatus,
  ]
}

describe('调度器行归一：放开日报字段、只留首页要用的两行', () => {
  it('跑失败的真实形状：有 last_execution_time + last_error、没有 last_run_summary；skip 运行没有 report_count；都没给就是 null', () => {
    useState<SchedulerStatus[]>('poll:schedulers').value = [{
      name: 'daily_report',
      status: 'idle',
      next_run: 0,
      is_executing: false,
      schedule_time: '20:45',
      schedule_deadline: '23:30',
      database_state: { last_error: 'failed to collect board IDs: boom', last_execution_time: '2026-12-06T20:45:00+08:00' } as SchedulerStatus['database_state'],
    } as SchedulerStatus]
    useState<number>('tag-queue-progress:last').value = 1
    const data = useHomeMapData()
    expect(data.snapshot.value.dailyReportScheduler).toEqual({
      isExecuting: false,
      status: 'idle',
      scheduleTime: '20:45',
      scheduleDeadline: '23:30',
      nextRun: null,
      lastRun: null,
      lastError: 'failed to collect board IDs: boom',
      lastExecutionTime: '2026-12-06T20:45:00+08:00',
    })
    // skip 运行：有 last_run_summary 但没有 report_count → null（不兜 0）；后端没给 last_error / last_execution_time → null
    useState<SchedulerStatus[]>('poll:schedulers').value = [{
      name: 'daily_report',
      status: 'idle',
      is_executing: true,
      schedule_time: '20:45',
      schedule_deadline: '23:30',
      last_run_summary: { started_at: '2026-12-06T20:45:00+08:00' } as SchedulerStatus['last_run_summary'],
    } as SchedulerStatus]
    expect(useHomeMapData().snapshot.value.dailyReportScheduler).toEqual({
      isExecuting: true,
      status: 'idle',
      scheduleTime: '20:45',
      scheduleDeadline: '23:30',
      nextRun: null,
      lastRun: { reportCount: null },
      lastError: null,
      lastExecutionTime: null,
    })
    // 清单里没有 auto_refresh → null（对账成功后即「没在跑」）
    expect(data.snapshot.value.autoRefreshScheduler).toBeNull()
  })

  it('next_run 兼容 ISO 字符串与毫秒；非法值不编', () => {
    const row = (nextRun: unknown) => ({ name: 'daily_report', status: 'idle', next_run: nextRun, schedule_time: '20:45', schedule_deadline: '23:30' }) as SchedulerStatus
    useState<number>('tag-queue-progress:last').value = 1
    const nextRunOf = (value: unknown) => {
      useState<SchedulerStatus[]>('poll:schedulers').value = [row(value)]
      return useHomeMapData().snapshot.value.dailyReportScheduler?.nextRun
    }
    expect(nextRunOf('2026-12-06T20:45:00+08:00')).toBe(Date.parse('2026-12-06T20:45:00+08:00'))
    expect(nextRunOf(1796561100000)).toBe(Date.parse('2026-12-06T20:45:00+08:00'))
    expect(nextRunOf(null)).toBeNull()
    expect(nextRunOf('not a time')).toBeNull()
  })
})

describe('now：日报日程判定用的服务器时钟', () => {
  it('取 poll.server_time；未对账为 null', async () => {
    const data = useHomeMapData()
    expect(data.snapshot.value.now).toBeNull()
    await publishPoll(1, '2026-12-06T20:25:00+08:00')
    expect(data.snapshot.value.now).toBe('2026-12-06T20:25:00+08:00')
  })
})

describe('降级：失败保留旧值标过期，无旧值缺省不填 0', () => {
  it('单端点 reject：旧值保留、该段标过期、其余新鲜、dataAsOf 不刷新', async () => {
    const data = useHomeMapData()
    await data.load()
    const firstAsOf = data.snapshot.value.dataAsOf
    expect(firstAsOf).toBe('2026-12-05T10:00:00.000Z')
    const oldBoards = data.snapshot.value.boards

    vi.setSystemTime(new Date('2026-12-05T10:05:00Z'))
    getMock.mockImplementation(async (url: string) => {
      if (url === '/semantic-boards?status=active') throw new Error('network down')
      return firstScreenResponses().get(url)
    })
    await publishPoll(1)
    await data.load()

    const s = data.snapshot.value
    expect(s.boards).toBe(oldBoards)
    expect(s.stale).toMatchObject({ boards: true })
    expect(Object.entries(s.stale).filter(([, v]) => v).map(([k]) => k)).toEqual(['boards'])
    expect(data.errors.boards).toBe('network down')
    expect(s.dataAsOf).toBe(firstAsOf)
  })

  it('success=false 且无旧值：该段保持 null、不标过期、记错误；0 是合法值不当缺省', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === '/content-completion/overview') return { success: false, error: 'boom' }
      if (url === '/feeds/ingest-stats?hours=24') return { success: false, error: 'Invalid feed ID' }
      if (url === '/annotations?page_size=1') return { success: true, data: { annotations: [], total: 0 } }
      return firstScreenResponses().get(url)
    })
    const data = useHomeMapData()
    await data.load()
    const s = data.snapshot.value
    expect(s.contentCompletion).toBeNull()
    expect(s.ingestStats).toBeNull()
    expect(s.stale).toMatchObject({ contentCompletion: false, ingestStats: false })
    expect(data.errors.contentCompletion).toBe('boom')
    expect(data.errors.ingestStats).toBe('Invalid feed ID')
    expect(s.annotationCount).toBe(0)
    expect(s.boards).not.toBeNull()
  })

  it('全部失败且无旧值：各段 null、dataAsOf 为 null', async () => {
    getMock.mockImplementation(async () => ({ success: false, error: 'down' }))
    const data = useHomeMapData()
    await data.load()
    const s = data.snapshot.value
    expect(s.dataAsOf).toBeNull()
    expect(s.articles).toBeNull()
    expect(s.boards).toBeNull()
    expect(s.overview).toBeNull()
    expect(s.catalogStatus).toBeNull()
    expect(Object.values(s.stale).some(Boolean)).toBe(false)
    expect(data.snapshotReadFailed.value).toBe(true)
  })
})

describe('dataAsOf：首屏并行拉取成功完成的时刻', () => {
  it('全部成功 → 记为完成时刻', async () => {
    vi.setSystemTime(new Date('2026-12-05T09:00:00Z'))
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value.dataAsOf).toBe('2026-12-05T09:00:00.000Z')
  })

  it('有端点失败且保留了旧值 → 不刷新（仍是上次成功那一刻）', async () => {
    const data = useHomeMapData()
    await data.load()
    vi.setSystemTime(new Date('2026-12-05T11:00:00Z'))
    getMock.mockImplementation(async (url: string) => (url === '/articles/stats' ? { success: false, error: 'x' } : firstScreenResponses().get(url)))
    await publishPoll(1)
    await data.load()
    expect(data.snapshot.value.dataAsOf).toBe('2026-12-05T10:00:00.000Z')
    expect(data.snapshot.value.stale.articles).toBe(true)
  })

  it('严格口径：某端点首次失败即使无旧值（该行不列）也不记为完成时刻', async () => {
    getMock.mockImplementation(async (url: string) => (url === '/feeds/ingest-stats?hours=24' ? { success: false, error: 'Invalid feed ID' } : firstScreenResponses().get(url)))
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value.ingestStats).toBeNull()
    // 混着缺失的端点时不写「数据截至」——宁可不写，也不给一个把缺失段也算进去的时刻
    expect(data.snapshot.value.dataAsOf).toBeNull()
  })

  it('懒加载不影响 dataAsOf', async () => {
    const data = useHomeMapData()
    await data.load()
    vi.setSystemTime(new Date('2026-12-05T15:00:00Z'))
    getMock.mockImplementation(async (url: string) => firstScreenResponses().get(url) ?? (url === '/daily-reports/gaps' ? GAPS_RESPONSE : { success: false, error: 'x' }))
    await data.loadReportGaps()
    expect(data.snapshot.value.dataAsOf).toBe('2026-12-05T10:00:00.000Z')
  })
})

describe('feeds 快照：不读会被阅读层收窄的那份', () => {
  it('load() 时拷一份；store 被按分类收窄（更短）时快照不动；变长时同步', async () => {
    const store = feedStore([...STORE_FEEDS])
    storeHolder.current = store
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value.feeds?.total).toBe(3)

    store.feeds = STORE_FEEDS.filter(f => f.category === '3')
    await nextTick()
    expect(data.snapshot.value.feeds?.total).toBe(3)

    store.feeds = [...STORE_FEEDS, { ...STORE_FEEDS[0]!, id: '4', title: '源四' }]
    await nextTick()
    expect(data.snapshot.value.feeds?.total).toBe(4)
    expect(data.snapshot.value.feeds?.items.map(i => i.id)).toEqual(['1', '2', '3', '4'])
  })

  it('store 空且启动拉取出错 → feeds 未知（null），不当空库；store 空且无错 → total 0', async () => {
    storeHolder.current = feedStore([], 'Failed to fetch feeds')
    const failed = useHomeMapData()
    await failed.load()
    expect(failed.snapshot.value.feeds).toBeNull()

    storeHolder.current = feedStore([], null)
    const empty = useHomeMapData()
    await empty.load()
    expect(empty.snapshot.value.feeds).toMatchObject({ total: 0, errors: 0 })
  })
})

describe('poll 分发态：只读既有键，不自己发请求', () => {
  it('poll 未对账：pollReconciled=false、队列段为 null；embedding 段缺失不断言清空', async () => {
    const data = useHomeMapData()
    await data.load()
    const s = data.snapshot.value
    expect(s.pollReconciled).toBe(false)
    expect(s.pollFailed).toBe(false)
    expect(s.tagQueue).toBeNull()
    expect(s.embeddingQueue).toBeNull()
    expect(requestedUrls().some(u => u === '/poll' || u.startsWith('/schedulers') || u.startsWith('/tag-queue') || u.startsWith('/embedding'))).toBe(false)
  })

  it('对账后：embedding 段 ready 才给数；analysisPaused / aiHealthy 原样进快照', async () => {
    useState<number>('tag-queue-progress:last').value = 1
    useState('tag-queue-progress:status').value = { pending: 24, processing: 0, completedToday: 208, failed: 3 }
    useState<boolean>('scheduler:analysis-paused').value = true
    useState<boolean>('scheduler:ai-healthy').value = false
    useState<boolean>('embedding-queue-progress:ready').value = true
    useState('embedding-queue-progress:status').value = { pending: 2, processing: 0, completedToday: 641, failed: 0 }
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value).toMatchObject({
      pollReconciled: true,
      pollFailed: false,
      tagQueue: { pending: 24, processing: 0, completedToday: 208, failed: 3 },
      embeddingQueue: { pending: 2, processing: 0, completedToday: 641, failed: 0 },
      analysisPaused: true,
      aiHealthy: false,
    })
  })

  it('最近一次对账失败原样进快照（pollFailed），不影响 pollReconciled；数据层不自己重试', async () => {
    useState<number>('tag-queue-progress:last').value = 1
    useState<boolean>('poll:failed').value = true
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value).toMatchObject({ pollReconciled: true, pollFailed: true, tagQueue: { pending: 0, processing: 0, completedToday: 0, failed: 0 } })
    expect(requestedUrls().some(u => u === '/poll')).toBe(false)
  })
})

describe('轻量快照随 poll 对账刷新', () => {
  it('同周期仅九个轻量 GET 各一次；不新增定时器、轮询源或焦点触发器', async () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    const interval = vi.spyOn(globalThis, 'setInterval')
    const data = useHomeMapData()
    await data.load()
    getMock.mockClear()

    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    expect(requestedUrls()).toEqual([])
    await publishPoll(1, '2026-12-05T18:00:00+08:00')
    expect(requestedUrls().sort()).toEqual([...POLL_REFRESH_URLS].sort())
    await data.load()
    await publishPoll(1, '2026-12-05T18:00:00+08:00')
    await data.load()
    expect(requestedUrls().sort()).toEqual([...POLL_REFRESH_URLS].sort())
    expect(ensureStartedMock).toHaveBeenCalledTimes(1)
    expect(postMock).not.toHaveBeenCalled()
    expect(putMock).not.toHaveBeenCalled()
    expect(deleteMock).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(timeout).not.toHaveBeenCalled()
    expect(interval).not.toHaveBeenCalled()
    timeout.mockRestore()
    interval.mockRestore()
  })

  it('慢请求跨周期不并发，完成后只补最新一轮', async () => {
    const data = useHomeMapData()
    await data.load()
    getMock.mockClear()
    const responses = firstScreenResponses()
    let finishSlowRequest!: (value: unknown) => void
    const slow = new Promise(resolve => { finishSlowRequest = resolve })
    let overviewCalls = 0
    getMock.mockImplementation((url: string) => url === '/semantic-boards/overview' && ++overviewCalls === 1
      ? slow : Promise.resolve(responses.get(url)))

    await publishPoll(1, '2026-12-05T18:00:00+08:00')
    await publishPoll(2, '2026-12-05T18:01:00+08:00')
    await publishPoll(3, '2026-12-05T18:02:00+08:00')
    expect(overviewCalls).toBe(1)
    expect(requestedUrls().sort()).toEqual([...POLL_REFRESH_URLS].sort())
    const refreshed = data.load()
    finishSlowRequest(responses.get('/semantic-boards/overview'))
    await refreshed
    expect(overviewCalls).toBe(2)
    expect(requestedUrls().sort()).toEqual([...POLL_REFRESH_URLS, ...POLL_REFRESH_URLS].sort())
    expect(data.snapshot.value.dataAsOf).toBe('2026-12-05T18:02:00+08:00')
  })

  it('入库 total 缺失不造 0 基线；真实 0 仍可作为基线（rework-home-scene-flow-and-art R-6）', async () => {
    const ingestUrl = '/feeds/ingest-stats?hours=24'
    const responses = firstScreenResponses()
    let wire: { hours: number; total?: number; feeds: [] } = { hours: 24, total: 4, feeds: [] }
    getMock.mockImplementation(async (url: string) => url === ingestUrl
      ? { success: true, data: wire } : responses.get(url))
    const data = useHomeMapData()
    const pulse = createPulse()

    async function observe(total?: number) {
      wire = { hours: 24, feeds: [], ...(total === undefined ? {} : { total }) }
      vi.setSystemTime(Date.now() + 5_000)
      await publishPoll(Date.now())
      await data.load()
      return pulse.sample(data.ingestSample.value)
    }

    expect(await observe(4)).toBeNull()
    expect(data.ingestSample.value?.total).toBe(4)
    expect(await observe()).toBeNull()
    expect(data.ingestSample.value).toBeNull()
    expect(data.snapshot.value.ingestStats?.total).toBe(4)
    expect(data.snapshot.value.stale.ingestStats).toBe(true)
    expect(await observe(4)).toBeNull()
    expect(data.ingestSample.value?.total).toBe(4)
    expect(data.snapshot.value.stale.ingestStats).toBe(false)
    expect(pulse.rate).toBe(1)

    expect(await observe(0)).toBeNull() // 24h 滚动窗真实回落：本拍不调速，下拍可用 0 做基线。
    expect(data.ingestSample.value?.total).toBe(0)
    expect(await observe(4)).toBe(1.5)
    expect(requestedUrls().filter(url => url === ingestUrl)).toHaveLength(5)
  })

  it('overview 重拉失败保留旧值和上次服务端时刻；恢复后清 stale', async () => {
    const responses = firstScreenResponses()
    const firstTime = '2026-12-05T18:00:00+08:00'
    await publishPoll(1, firstTime)
    const data = useHomeMapData()
    await data.load()
    const oldOverview = data.snapshot.value.overview
    expect(data.snapshot.value.dataAsOf).toBe(firstTime)
    getMock.mockImplementation(async (url: string) => {
      if (url === '/semantic-boards/overview') throw new Error('overview down')
      return responses.get(url)
    })

    await publishPoll(2, '2026-12-05T18:01:00+08:00')
    await data.load()
    expect(data.snapshot.value.overview).toBe(oldOverview)
    expect(data.snapshot.value.stale.overview).toBe(true)
    expect(data.snapshot.value.dataAsOf).toBe(firstTime)
    expect(data.snapshotReadFailed.value).toBe(false)
    expect(data.errors.overview).toBe('overview down')

    getMock.mockImplementation(async (url: string) => responses.get(url))
    const recoveryTime = '2026-12-05T18:02:00+08:00'
    await publishPoll(3, recoveryTime)
    await data.load()
    expect(data.snapshot.value.stale.overview).toBe(false)
    expect(data.snapshot.value.dataAsOf).toBe(recoveryTime)
  })

  it('今天出报与最近一期独立更新；最新 poll 缺 embedding 段即回 null', async () => {
    const responses = firstScreenResponses()
    getMock.mockImplementation(async (url: string) => url === '/daily-reports/today'
      ? { success: true, data: { date: '2026-12-05', reports: [] } } : responses.get(url))
    useState<boolean>('embedding-queue-progress:ready').value = true
    const data = useHomeMapData()
    await data.load()
    expect(data.snapshot.value.todayReports?.reports).toEqual([])
    expect(latestReportDate(data.snapshot.value)).toBe('2026-12-04')
    expect(data.snapshot.value.embeddingQueue).not.toBeNull()

    getMock.mockImplementation(async (url: string) => responses.get(url))
    useState<boolean>('embedding-queue-progress:ready').value = false
    await publishPoll(1, '2026-12-05T21:01:00+08:00')
    await data.load()
    // /today 有行就判「已出」，即使此时向量段缺失、调度器行没落地
    expect(dailyReportTodayState(data.snapshot.value)).toBe('out')
    expect(latestReportDate(data.snapshot.value)).toBe('2026-12-04')
    expect(data.snapshot.value.embeddingQueue).toBeNull()
  })
})

describe('懒加载：打开完整卡 / 弹窗才拉', () => {
  it('首屏不拉缺口 / 最近文章 / 推荐；调用时才各拉一次且归一', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === '/daily-reports/gaps') return GAPS_RESPONSE
      if (url === '/articles?feed_id=1&per_page=5') return ARTICLES_RESPONSE
      if (url === '/discovery/recommendations?status=pending') return RECOMMENDATIONS_RESPONSE
      return firstScreenResponses().get(url)
    })
    const data = useHomeMapData()
    await data.load()
    expect(requestedUrls().some(u => /gaps|articles\?|recommendations/.test(u))).toBe(false)

    const gaps = await data.loadReportGaps()
    expect(gaps).toEqual({ windowStart: '2026-11-28', windowEnd: '2026-12-04', days: 7, retentionDays: 7, gaps: [{ date: '2026-12-03', boardId: '1980', boardLabel: '生成式 AI' }], missingDays: 1, totalMissing: 1 })

    const articles = await data.loadRecentArticles('1')
    expect(articles).toEqual([{ id: '501', feedId: '1', title: '文章甲', pubDate: '2026-12-05T08:00:00+08:00', link: 'https://x/1' }])

    // 接口恒返 5 条：前端自己截前 3 条、不重排
    const recs = await data.loadPendingRecommendations()
    expect(recs?.map(r => r.id)).toEqual(['1', '2', '3'])
    expect(requestedUrls().filter(u => u === '/discovery/recommendations?status=pending')).toHaveLength(1)
  })

  it('换源拉最近文章：旧源的文章不作过期值沿用；失败且无旧值 → null', async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === '/articles?feed_id=1&per_page=5') return ARTICLES_RESPONSE
      if (url === '/articles?feed_id=2&per_page=5') return { success: false, error: 'x' }
      return firstScreenResponses().get(url)
    })
    const data = useHomeMapData()
    await data.load()
    expect(await data.loadRecentArticles('1')).toHaveLength(1)
    expect(await data.loadRecentArticles('2')).toBeNull()
    expect(data.recentArticles.value).toBeNull()
    expect(data.stale.recentArticles).toBe(false)
  })

  it('懒加载失败有旧值 → 保留并标过期', async () => {
    getMock.mockImplementation(async (url: string) => firstScreenResponses().get(url) ?? (url === '/daily-reports/gaps' ? GAPS_RESPONSE : { success: false, error: 'gaps down' }))
    const data = useHomeMapData()
    await data.load()
    await data.loadReportGaps()
    getMock.mockImplementation(async (url: string) => firstScreenResponses().get(url) ?? { success: false, error: 'gaps down' })
    const again = await data.loadReportGaps()
    expect(again?.totalMissing).toBe(1)
    expect(data.stale.reportGaps).toBe(true)
    expect(data.errors.reportGaps).toBe('gaps down')
  })
})
