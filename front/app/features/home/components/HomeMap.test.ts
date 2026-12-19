import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import type { Mesh, MeshLambertMaterial, WebGLRenderer } from 'three'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import AppPopover from '~/components/ui/AppPopover.vue'
import NotificationBell from '~/components/ui/NotificationBell.vue'
import { __mediaQueryClient, NARROW_VIEWPORT_QUERY } from '~/composables/useMediaQuery'
import { usePollBundle } from '~/composables/usePollBundle'
import { useTheme } from '~/composables/useTheme'
import Index from '~/pages/index.vue'
import HomeControlBar from './HomeControlBar.vue'
import HomeForegroundDock from './HomeForegroundDock.vue'
import dockSource from './HomeForegroundDock.vue?raw'
import HomeMap from './HomeMap.vue'
import mapSource from './HomeMap.vue?raw'
import { HOME_AI_CAPABILITY } from '../composables/deriveHomeMap'
import { buildCity, type CityModel } from '../scene/buildCity'
import * as movers from '../scene/movers'
import { emptyStationPoints, STATION_DEFS } from '../scene/stations'
import type { ThreeModule } from '../scene/types'

const { importThree, load, navigateTo, notifyError, notifySuccess, retryFailed, setAnalysisPaused } = vi.hoisted(() => ({
  importThree: vi.fn(),
  load: vi.fn(),
  navigateTo: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
  retryFailed: vi.fn(),
  setAnalysisPaused: vi.fn(),
}))
vi.mock('~/api/createQueueApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/api/createQueueApi')>()
  return { createQueueApi: (endpoint: Parameters<typeof actual.createQueueApi>[0]) => ({
    ...actual.createQueueApi(endpoint), retryFailed: () => retryFailed(endpoint),
  }) }
})
const snapshot = ref<HomeMapSnapshot>({
  now: null,
  autoRefreshScheduler: null,
  pollReconciled: false,
  pollFailed: false,
  analysisPaused: false,
  aiHealthy: true,
  aiHealthRoutes: [],
  tagQueue: null,
  embeddingQueue: null,
  unreadCount: 37,
  dailyReportScheduler: null,
  dataAsOf: null,
  feeds: null,
  articles: null,
  boards: null,
  overview: null,
  todayReports: null,
  contentCompletion: null,
  catalogStatus: null,
  ingestStats: null,
  annotationCount: null,
  boardHitStats: null,
  activeAuxiliaryLabelCount: null,
  compositeLabelCount: null,
  stale: {},
})
const initial = snapshot.value
/** 空板 / 空报仍是端点成功，顶栏可展示已知的态势。 */
const reportStatusReady = {
  now: '2026-12-05T20:00:00+08:00',
  dailyReportScheduler: {
    status: 'idle', isExecuting: false, scheduleTime: '20:45', scheduleDeadline: '23:30',
    nextRun: null, lastRun: null, lastError: '', lastExecutionTime: null,
  },
  overview: { date: '2026-12-05', topLanes: null, boards: [] },
  todayReports: { date: '2026-12-05', reports: [] },
} satisfies Pick<HomeMapSnapshot, 'overview' | 'todayReports' | 'now' | 'dailyReportScheduler'>
const mediaClientDefault = __mediaQueryClient.value
let pick: ((id: number | null) => void) | undefined
let pickStationAt: () => number | null = () => 3
let pickGliderAt: () => boolean = () => false
let pickBayAt: () => number | null = () => null
let liveFlow = false
let city: CityModel | undefined

vi.mock('@iconify/vue', () => ({ Icon: { template: '<span />' } }))
vi.mock('#imports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#imports')>()),
  useHead: vi.fn(),
}))
const loadRecentArticles = vi.fn()
const loadReportGaps = vi.fn()
const loadPendingRecommendations = vi.fn()
const setSpaceHotkey = vi.fn()
const focusStation = vi.fn(() => true)
const reconcileNow = vi.fn()
vi.mock('~/features/articles/public', () => ({ ArticleCardView: { template: '<article />' } }))
vi.mock('~/api/search', () => ({ useSearchApi: () => ({ search: vi.fn() }) }))
vi.mock('~/stores/api', () => ({
  useApiStore: () => ({ error: null, feeds: [
    { id: '1', title: '正常源', refreshStatus: 'success' },
    { id: '2', title: '抓取出错的源', refreshStatus: 'error' },
  ] }),
}))
vi.mock('../composables/useHomeMapData', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composables/useHomeMapData')>()
  return {
    ...real,
    useHomeMapData: () => liveFlow ? real.useHomeMapData() : {
      snapshot, recentIngests: ref(null), pollSample: ref(null), ingestSample: ref(null), load, loading: ref(false), errors: {}, snapshotReadFailed: ref(false),
      recentArticles: ref(null), reportGaps: ref(null), recommendations: ref(null),
      loadRecentArticles, loadReportGaps, loadPendingRecommendations,
    },
  }
})
vi.mock('~/composables/useSchedulerStatus', () => ({
  useSchedulerStatus: () => ({ analysisPaused: ref(false), aiHealthy: ref(true), setAnalysisPaused }),
}))
vi.mock('~/composables/usePollBundle', async (importOriginal) => {
  const real = await importOriginal<typeof import('~/composables/usePollBundle')>()
  return { ...real, usePollBundle: () => liveFlow ? real.usePollBundle() : { reconcileNow } }
})
vi.mock('~/composables/useAnalysisPauseFavicon', () => ({ useAnalysisPauseFavicon: () => {} }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => ({ success: notifySuccess, error: notifyError }) }))
vi.mock('~/composables/useNotifications', () => ({
  useNotifications: () => ({ unreadCount: ref(37), openPanel: vi.fn(), closePanel: vi.fn() }),
}))
vi.mock('~/components/dialog/AddFeedDialog.vue', () => ({ default: { template: '<div>添加订阅源对话框</div>' } }))
vi.mock('../scene/sceneRuntime', () => ({
  getSceneCameraControls: () => ({ focusStation, resetCamera: vi.fn() }),
  createSceneRuntime: (T: ThreeModule, host: HTMLElement) => {
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    host.append(canvas)
    const model = liveFlow ? buildCity(T, new T.Scene(), 21.5) : undefined
    city = model
    return {
      canvas,
      city: model ?? { dynamics: { applyFlow: vi.fn(), syncVehicleCargo: vi.fn() } },
      dispose: () => { model?.dispose(); canvas.remove() },
      getStationScreenPoints: emptyStationPoints,
      start: () => {},
      setSpaceHotkey,
      onFrame: () => () => {},
      pickStationAt: () => pickStationAt(),
      pickBayAt: () => pickBayAt(),
      pickGliderAt: () => pickGliderAt(),
      setBoardBays: () => {},
      onStationPick: (cb: (id: number | null) => void) => {
        pick = cb
        return () => { pick = undefined }
      },
    }
  },
}))

const components = {
  AppButton, AppPageShell, AppPopover, AppTooltip: { template: '<span><slot /></span>' },
  UTooltip: { template: '<span><slot /></span>' },
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
}
const reportDate = '2026-12-04'
const push = vi.fn()
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push }),
}))
function reportSnapshot(boardId = '12'): HomeMapSnapshot {
  return {
    ...initial, ...reportStatusReady, pollReconciled: true,
    aiHealthRoutes: [{ capability: HOME_AI_CAPABILITY.dataEnrichmentNews, reachable: true, routeName: 'report', primaryModel: 'x', vendor: 'x' }],
    overview: {
      date: '2026-12-05',
      topLanes: null,
      boards: [{
        boardId, label: '技术', tagCount: 0, reportDate, reportTitle: '芯片头条',
        reportArticleCount: null, reportEventCount: null, attention: 18, todayClues: null, last3Clues: null,
        prev3Clues: null, heatRuleVersion: '', clueDays: null, dataDelayed: true, dataUnavailable: false, lanes: [],
      }],
    },
  }
}

function mountReportIndex() {
  const wrapper = mount(Index, {
    global: { components, stubs: { HomeReadingLayer: true, HomeDailyReportLayer: true } },
    attachTo: document.body,
  })
  cleanup.push(() => wrapper.unmount())
  return wrapper
}

const cleanup: (() => void)[] = []
function mountMap() {
  const wrapper = mount(HomeMap, { attachTo: document.body, global: { components } })
  cleanup.push(() => wrapper.unmount())
  return wrapper
}

describe('前景坞接线', () => {
  it('就地动作聚焦首站、开完整卡，不请求昂贵详情', async () => {
    snapshot.value = { ...initial, pollReconciled: true, feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } }
    const wrapper = mountMap()
    await settleScene()
    await wrapper.get('[data-home-dock-primary]').trigger('click')
    expect(focusStation).toHaveBeenCalledExactlyOnceWith(1)
    expect(wrapper.get('[data-home-panel="full"]').attributes('data-panel-station')).toBe('1')
    expect(wrapper.text()).toContain('回全景')
    expect(loadRecentArticles).not.toHaveBeenCalled()
    expect(loadReportGaps).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('没有最近一期日期时留在首页并提示，不猜今天', async () => {
    const queue = { pending: 0, processing: 0, completedToday: 0, failed: 0 }
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      feeds: { total: 1, errors: 0, autoSummaryEnabled: 0, items: [] },
      articles: { unarchived: 4, unread: 2, favorite: 0 }, ingestStats: { hours: 24, total: 4, feeds: [] },
      autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '' },
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: true, routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
      tagQueue: queue, embeddingQueue: queue,
    }
    const wrapper = mountMap()
    await settleScene()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await wrapper.get('[data-home-dock-primary]').trigger('click')
    expect(notifyError).toHaveBeenCalledExactlyOnceWith('暂时找不到这期日报，请稍后再试。')
    expect(wrapper.emitted('open-daily-report')).toBeUndefined()
    expect(wrapper.emitted('navigate-daily-report')).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(focusStation).not.toHaveBeenCalled()
  })

  it.each([
    [false, '去配 AI', '/settings?section=capability-routes'],
    [true, '看调度器', '/settings?section=runtime-status&tab=schedulers'],
  ] as const)('格头动作直接交给设置（日报定时关闭：%s）', async (reportStopped, label, path) => {
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      dailyReportScheduler: reportStopped ? null : reportStatusReady.dailyReportScheduler,
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY)
        .filter(capability => reportStopped || capability !== HOME_AI_CAPABILITY.topicTagging)
        .map(capability => ({ capability, reachable: true, routeName: 'default', primaryModel: 'x', vendor: 'x' })),
    }
    const wrapper = mountMap()
    await settleScene()
    const dock = wrapper.getComponent(HomeForegroundDock)
    const primary = dock.get(`[data-stage="${reportStopped ? 4 : 2}"][data-alert="halted"] header [data-home-dock-primary]`)
    expect(dock.findAll('[data-home-dock-primary]')).toHaveLength(1)
    expect(primary.text()).toBe(label)
    await primary.trigger('click')
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith(path)
    expect(wrapper.emitted('open-daily-report')).toBeUndefined()
    expect(focusStation).not.toHaveBeenCalled()
  })

  it('顶栏依次聚焦③④并打开对应的完整卡', async () => {
    snapshot.value = {
      ...initial, ...reportStatusReady, articles: { unarchived: 4, unread: 2, favorite: 0 }, pollReconciled: true,
      aiHealthy: false,
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: capability === HOME_AI_CAPABILITY.feedDiscovery,
        routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
    }
    const wrapper = mountMap()
    await settleScene()
    const control = wrapper.findComponent(HomeControlBar)
    const button = control.get('button.home-status--error')
    expect(button.text()).toBe('1 处卡住')
    await button.trigger('click')
    expect(wrapper.get('[data-home-panel="full"]').attributes('data-panel-station')).toBe('3')
    await button.trigger('click')
    expect(wrapper.get('[data-home-panel="full"]').attributes('data-panel-station')).toBe('4')
    expect(focusStation.mock.calls).toEqual([[3], [4]])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('顶栏聚焦⑨只移相机（⑨ 例外），不开弹窗也不拉待定推荐', async () => {
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true, aiHealthy: true,
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: capability !== HOME_AI_CAPABILITY.feedDiscovery,
        routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
    }
    const wrapper = mountMap()
    await settleScene()
    const button = wrapper.getComponent(HomeControlBar).get('button.home-status--error')
    expect(button.text()).toBe('1 处卡住')
    expect(wrapper.get('[data-stage="4"] header [data-home-dock-primary]').text()).toBe('读日报')
    await button.trigger('click')
    expect(focusStation).toHaveBeenCalledExactlyOnceWith(9)
    expect(wrapper.text()).toContain('回全景')
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    expect(wrapper.emitted('open-function')).toBeUndefined()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(loadPendingRecommendations).not.toHaveBeenCalled()
  })

  it('聚焦⑩打开最近一期日报阅读层，不渲染站点面板', async () => {
    const wrapper = mountMap()
    await settleScene()
    // ⑩ 不发告警，顶栏循环到不了它；直接驱动控制条的聚焦事件，锁定 focusAndOpenStation 的接线。
    wrapper.findComponent(HomeControlBar).vm.$emit('focus-station', 10)
    await nextTick()
    expect(focusStation).toHaveBeenCalledExactlyOnceWith(10)
    expect(wrapper.text()).toContain('回全景')
    expect(wrapper.emitted('open-daily-report')).toEqual([[{}]])
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
  })

  it('坞的导航与双队列动作复用现有入口，未指定队列时打开打标', async () => {
    const wrapper = mount(HomeMap, {
      attachTo: document.body,
      global: { components, stubs: { TagQueuePanel: true, EmbeddingQueuePanel: true, transition: false } },
    })
    cleanup.push(() => wrapper.unmount())
    await settleScene()
    const dock = wrapper.getComponent(HomeForegroundDock)
    const trigger = dock.get('[data-testid="dock-handle"] button').element as HTMLButtonElement
    trigger.focus()
    dock.vm.$emit('navigate', '/settings?section=runtime-status&tab=schedulers')
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/settings?section=runtime-status&tab=schedulers')
    dock.vm.$emit('open-queue', 'embedding')
    await nextTick()
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toContain('向量队列')
    dock.vm.$emit('open-queue')
    await nextTick()
    const heading = document.querySelector('[role="dialog"] h2')!
    expect(heading.textContent).toContain('打标队列')
    expect(document.activeElement).toBe(heading)
    const drawer = document.querySelector<HTMLElement>('[data-testid="app-drawer"]')!
    drawer.querySelector<HTMLButtonElement>('[data-testid="app-drawer-close"]')!.click()
    await nextTick()
    expect(drawer.isConnected).toBe(true)
    expect(heading.textContent).toContain('打标队列')
    await vi.waitFor(() => expect(drawer.isConnected).toBe(false))
    expect(document.activeElement).toBe(trigger)
  })

  it.each([
    { kind: 'tag', endpoint: 'tag-queue', title: '打标引擎', success: true },
    { kind: 'embedding', endpoint: 'embedding/queue', title: '向量引擎', success: false },
  ] as const)('$title 失败徽章调用对应队列，在途禁用，完成后按结果更新', async ({ kind, endpoint, title, success }) => {
    const queue = { pending: 0, processing: 0, completedToday: 10, failed: 0 }
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      articles: { unarchived: 4, unread: 2, favorite: 0 },
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: true, routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
      tagQueue: { ...queue, failed: kind === 'tag' ? 13 : 0 },
      embeddingQueue: { ...queue, failed: kind === 'embedding' ? 13 : 0 },
    }
    const wrapper = mountMap()
    await settleScene()
    const badge = `[aria-label="重试${title}的 13 个失败任务"]`
    const error = '队列暂时无法重试'
    let finish!: (result: { success: boolean, message?: string, error?: string }) => void
    retryFailed.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    if (success) load.mockImplementationOnce(() => { snapshot.value = { ...snapshot.value, tagQueue: queue } })
    await wrapper.get(badge).trigger('click')
    expect(retryFailed).toHaveBeenCalledExactlyOnceWith(endpoint)
    expect(wrapper.get(badge).attributes('disabled')).toBeDefined()
    await wrapper.get(badge).trigger('click')
    expect(retryFailed).toHaveBeenCalledTimes(1)
    expect(reconcileNow).not.toHaveBeenCalled()

    const message = `已重试 13 个失败任务`
    finish({ success, message: success ? message : undefined, error: success ? undefined : error })
    await flushPromises()
    if (success) {
      expect(reconcileNow).toHaveBeenCalledTimes(1)
      expect(load).toHaveBeenCalledTimes(2)
      expect(wrapper.find(badge).exists()).toBe(false)
      expect(notifySuccess).toHaveBeenCalledExactlyOnceWith(message)
      expect(notifyError).not.toHaveBeenCalled()
    } else {
      expect(notifyError).toHaveBeenCalledExactlyOnceWith(error)
      expect(wrapper.get(badge).text()).toBe('失败 13')
      expect(wrapper.get(badge).attributes('disabled')).toBeUndefined()
      expect(reconcileNow).not.toHaveBeenCalled()
      expect(load).toHaveBeenCalledTimes(1)
    }
  })

  it.each([5, 0])('重试成功后展示顶层 message（真实回包重试 %i 个，不带 data）', async (count) => {
    const queue = { pending: 0, processing: 0, completedToday: 10, failed: 5 }
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      articles: { unarchived: 4, unread: 2, favorite: 0 },
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: true, routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
      tagQueue: queue, embeddingQueue: queue,
    }
    const wrapper = mountMap()
    await settleScene()
    const message = `已重试 ${count} 个失败任务`
    retryFailed.mockResolvedValueOnce({ success: true, message })
    await wrapper.get('[aria-label="重试打标引擎的 5 个失败任务"]').trigger('click')
    await flushPromises()
    expect(notifySuccess).toHaveBeenCalledExactlyOnceWith(message)
    expect(notifyError).not.toHaveBeenCalled()
    expect(reconcileNow).toHaveBeenCalledTimes(1)
  })

  it('成功回包缺 message 时只说明请求完成，不声称重排了任务', async () => {
    const queue = { pending: 0, processing: 0, completedToday: 10, failed: 5 }
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      articles: { unarchived: 4, unread: 2, favorite: 0 },
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: true, routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
      tagQueue: queue, embeddingQueue: queue,
    }
    const wrapper = mountMap()
    await settleScene()
    retryFailed.mockResolvedValueOnce({ success: true })
    await wrapper.get('[aria-label="重试打标引擎的 5 个失败任务"]').trigger('click')
    await flushPromises()
    expect(notifySuccess).toHaveBeenCalledExactlyOnceWith('重试请求已完成，请查看队列结果')
  })

  it('poll 对账失败时顶栏显示读取失败，重试入口留在坞的把手', async () => {
    snapshot.value = { ...initial, ...reportStatusReady, pollReconciled: false, pollFailed: true }
    const wrapper = mountMap()
    await settleScene()

    const bar = wrapper.getComponent(HomeControlBar)
    expect(bar.text()).toContain('读取失败')
    expect(bar.text()).not.toMatch(/全线正常|重试/)
    expect(bar.find('[aria-label="正在读取今日态势"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="读取失败，重试"]').exists()).toBe(true)
  })

  it('重试走已有 poll 对账与首页快照入口', async () => {
    snapshot.value = { ...initial, pollFailed: true }
    const wrapper = mountMap()
    await nextTick()
    await wrapper.get('[aria-label="读取失败，重试"]').trigger('click')
    await flushPromises()
    expect(reconcileNow).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('坞里点正常源瓦片，open-reading 带 feedId 沿层传到页', async () => {
    const feed = (id: string, title: string) => ({
      id, title, categoryId: '1', icon: `https://example.test/${id}.png`, refreshStatus: 'success' as const,
      articleSummaryEnabled: true, completionOnRefresh: false,
    })
    snapshot.value = {
      ...initial, ...reportStatusReady, pollReconciled: true,
      feeds: { total: 2, errors: 0, autoSummaryEnabled: 0, items: [feed('7', '源七'), feed('8', '源八')] },
    }
    const wrapper = mountMap()
    await settleScene()
    const dock = wrapper.getComponent(HomeForegroundDock)
    const tiles = dock.findAll('.dock-source-grid .dock-source-tile')
    expect(tiles).toHaveLength(2)
    await tiles[0]!.trigger('click')
    expect(wrapper.emitted('open-reading')).toEqual([[{ feedId: '7' }]])
  })

  it('坞与地图用同一条 height 过渡，减动效时各自退回瞬切', () => {
    const dockCss = dockSource.split('<style scoped>')[1]!
    const mapCss = mapSource.split('<style scoped>')[1]!
    const heightTransition = 'height var(--duration-base) var(--ease-spring)'
    // 坞侧与 AppGlassSurface 的 box-shadow 过渡并列（简写会整个覆盖掉它）——两边都要在
    expect(dockCss).toContain(heightTransition)
    expect(dockCss).toContain('box-shadow var(--duration-fast) var(--ease-standard)')
    expect(dockCss).toMatch(/transition:\s*height var\(--duration-base\) var\(--ease-spring\),\s*box-shadow/)
    expect(mapCss).toContain(`transition: ${heightTransition}`)
    expect(dockCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.foreground-dock\.foreground-dock\s*\{\s*transition:\s*none/)
    expect(mapCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.home-map\s*\{\s*transition:\s*none/)
  })
})

function mockViewport(width: number, reduced = false) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === NARROW_VIEWPORT_QUERY ? width < 768 : reduced && query.includes('prefers-reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

async function settleScene() {
  await nextTick()
  await vi.dynamicImportSettled()
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  snapshot.value = initial
  pickStationAt = () => 3
  pickGliderAt = () => false
  pickBayAt = () => null
  localStorage.removeItem('syntopica-home-dock')
  importThree.mockImplementation(() => ({}))
  vi.doMock('three', () => importThree())
  setAnalysisPaused.mockResolvedValue({ ok: true, message: '分析已恢复' })
  __mediaQueryClient.value = true
  mockViewport(1440)
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
})

afterEach(() => {
  for (const unmount of cleanup.splice(0)) unmount()
  city = undefined
  liveFlow = false
  pickStationAt = () => 3
  pickGliderAt = () => false
  pickBayAt = () => null
  vi.doUnmock('three')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  __mediaQueryClient.value = mediaClientDefault
})

describe('首页 API 到画面', () => {
  it('有效对账驱动停站、调速、阶段停料与当天送报；打标引擎告警不冒充停站', async () => {
    liveFlow = true
    importThree.mockReturnValue(await vi.importActual('three'))
    const date = '2026-12-05'
    const tag = { pending: 1, processing: 0, completed_today: 10, failed: 1 }
    const embedding = { ...tag, completed_today: 20 }
    const refresh = { name: 'auto_refresh', status: 'idle' }
    const daily = {
      name: 'daily_report', status: 'idle', is_executing: false,
      schedule_time: '20:45', schedule_deadline: '23:30', next_run: Date.parse(`${date}T20:45:00+08:00`) / 1000,
    }
    const discovery = { capability: HOME_AI_CAPABILITY.feedDiscovery, reachable: true }
    const tagging = { capability: HOME_AI_CAPABILITY.topicTagging, reachable: true }
    const wire = {
      server_time: `${date}T20:00:00+08:00`, analysis_paused: false, ai_healthy: true,
      ai_health_routes: [discovery, tagging, { capability: HOME_AI_CAPABILITY.embedding, reachable: true }],
      data: { schedulers: [refresh, daily], tag_queue: tag, embedding_queue: embedding, notifications: { unread: 0 } },
    }
    const ingest = { hours: 24, total: 4, feeds: [] }
    const today: { date: string; reports: Record<string, unknown>[] } = { date, reports: [] }
    const fetchMock = vi.fn(async (url: string, _init: RequestInit) => {
      const path = new URL(url).pathname
      if (path === '/api/poll') return Response.json(wire)
      const payload: Record<string, unknown> = {
        '/api/articles/stats': { total: 4, unread: 2 },
        '/api/semantic-boards': { items: [] },
        '/api/semantic-boards/overview': { date, boards: [] },
        '/api/daily-reports/today': today,
        '/api/feeds/ingest-stats': ingest,
      }
      return Response.json({ data: payload[path] ?? { items: [], total: 0 } })
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(Date, 'now').mockImplementation(() => Date.parse(wire.server_time))
    const poll = usePollBundle()
    cleanup.push(poll.__resetPollBundleForTest)
    poll.ensureStarted()
    await flushPromises()
    const wrapper = mountMap()
    await settleScene()
    const model = city!
    const { motion, trucks, paperTruck, report } = model.dynamics
    const halted = () => [motion[3].halted, motion[4].halted, motion[9].halted]
    const trucksPassing = () => trucks.some(t => t.g.visible)
    async function tick(time: string) {
      wire.server_time = `${date}T${time}+08:00`
      await poll.reconcileNow()
      await flushPromises()
    }

    tag.pending = 250 // 关注，不是停机或清空路段；源报错和终态失败也不冻站。
    tag.completed_today = 16
    embedding.completed_today = 32
    ingest.total = 10
    await tick('20:00:30')
    expect(halted()).toEqual([false, false, false])
    expect(trucksPassing()).toBe(true)
    expect([motion[2].rate, motion[3].rate, motion[4].rate]).toEqual([1.25, 1.25, 1.5])

    refresh.status = 'disabled'
    await tick('20:01:00')
    expect(trucksPassing()).toBe(false)
    expect(model.dynamics.shipBodies.every(s => !s.g.visible)).toBe(true)
    expect(halted()).toEqual([false, false, false])

    refresh.status = 'idle'
    wire.analysis_paused = true
    discovery.reachable = false
    await tick('20:01:30')
    expect(trucksPassing()).toBe(false)
    expect(halted()).toEqual([true, true, true])

    wire.analysis_paused = false
    wire.ai_healthy = false
    wire.ai_health_routes = wire.ai_health_routes.filter(r => r !== discovery)
    await tick('20:02:00')
    expect(halted()).toEqual([true, true, false])

    wire.ai_healthy = true
    daily.is_executing = true
    await tick('23:46:00') // 过了兜底也分不清成稿：两个队列都还有活。
    expect(halted()).toEqual([false, false, false])
    expect(wrapper.get('[data-home-station="8"]').attributes('data-level')).not.toBe('halted')
    expect(report.sheet.visible).toBe(false)
    model.animate(0.1)
    expect(paperTruck.g.visible).toBe(false)

    tag.pending = embedding.pending = 0
    await tick('23:46:30')
    expect(report.sheet.visible).toBe(true)
    model.animate(0.1)
    expect(paperTruck.g.visible).toBe(false)

    today.reports = [{ report_id: 9, semantic_board_id: 1, period_date: date, title: '今日头条', status: 'completed' }]
    await tick('23:47:00')
    expect(report.sheet.visible).toBe(false)
    model.animate(0.1)
    expect(paperTruck.g.visible).toBe(true)

    // 先抓住在流的对象，避免用被过滤后的 rings 列表做空断言。
    const { rings, cabins, tagLine } = model.dynamics
    const downstream = [...rings.map(r => r.m), ...cabins.map(c => c.g), paperTruck.g]
    expect(new Set(rings.map(r => r.f.segment))).toEqual(new Set(['trunk-tag', 'furnace-feed', 'trunk-embedding']))
    expect(downstream).toHaveLength(8) // 每条管道仍有一个、两条索道各两个、送报车一个。
    expect(downstream.every(object => object.visible)).toBe(true)
    const pipe = model.scene.getObjectByName('pipeGlass|env') as Mesh
    const road = model.scene.getObjectByName('road|env') as Mesh
    const pipeColor = pipe.geometry.getAttribute('color')
    const pipePositions = pipe.geometry.getAttribute('position')
    const { a, b } = rings.find(r => r.f.segment === 'trunk-tag')!.f
    // 取 ③ 侧半截管壁，避开与 ④ 的立管相接处。
    const tagVertices = Array.from({ length: pipePositions.count }, (_, i) => i)
      .filter(i => pipePositions.getX(i) < (a[0] + b[0]) / 2)
    expect(tagVertices.length).toBeGreaterThan(0)
    const tagColors = () => tagVertices.flatMap(i => [pipeColor.getX(i), pipeColor.getY(i), pipeColor.getZ(i)])
    const beforeTag = tagColors()
    const beforePipe = pipeColor.array.slice()
    const roadPositions = road.geometry.getAttribute('position')
    // road|env 也合了已停料路段旁的路面，只取仍在送料的 ②→③ 港后路。
    const portVertices = Array.from({ length: roadPositions.count }, (_, i) => i).filter((i) => {
      const x = roadPositions.getX(i), z = roadPositions.getZ(i)
      return x >= -8 && x <= 26 && z >= -2 && z <= 2
    })
    expect(portVertices.length).toBeGreaterThan(0)
    const roadColor = road.geometry.getAttribute('color').array
    const roadBytes = new Uint8Array(roadColor.buffer, roadColor.byteOffset, roadColor.byteLength)
    const stride = roadColor.BYTES_PER_ELEMENT * 3
    const portRoadBytes = () => portVertices.flatMap(i => Array.from(roadBytes.subarray(i * stride, (i + 1) * stride)))
    const beforeRoad = portRoadBytes()
    const applyFlow = vi.spyOn(movers, 'applyThroughput')
    tagging.reachable = false // analysis_paused=false、ai_healthy=true，只有 topic_tagging 不可达。
    await tick('23:47:10')
    const lastFlow = applyFlow.mock.lastCall!
    expect(lastFlow[5]).toBe(2)
    expect(lastFlow[4]?.[3]).toBe(false)
    expect(downstream.every(object => !object.visible)).toBe(true)
    expect(trucksPassing()).toBe(true)
    expect(model.dynamics.ships.some(s => s.visible)).toBe(true)
    expect(tagColors()).not.toEqual(beforeTag)
    expect(portRoadBytes()).toEqual(beforeRoad)
    expect(halted()).toEqual([false, false, false])

    const win = model.stationGroups.get(3)!.getObjectByName('winLit|3') as Mesh<never, MeshLambertMaterial>
    const shader = { vertexShader: '', fragmentShader: '#include <common>\n#include <color_fragment>', uniforms: {} } as Parameters<MeshLambertMaterial['onBeforeCompile']>[0]
    win.material.onBeforeCompile(shader, {} as WebGLRenderer)
    expect(shader.uniforms.uStationHalt?.value).toBe(0)
    expect(win.visible).toBe(true)
    const elapsed = motion[3].elapsed
    const pressY = tagLine.press.head.position.y
    model.animate(0.5)
    expect(motion[3].elapsed).toBeGreaterThan(elapsed)
    expect(tagLine.press.head.position.y).not.toBe(pressY)

    model.animate(30)
    model.animate(0.1)
    tagging.reachable = true
    await tick('23:47:30')
    model.animate(0.1)
    expect(pipeColor.array).toEqual(beforePipe)
    expect(paperTruck.g.visible).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(12 + 9 * 10) // 首拍 poll + 11 GET；后续每拍 poll + 9 GET。
    expect(fetchMock.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
  })
})

describe('首页脉络地图骨架', () => {
  it('在画布之前显示顶栏和恰好十个站名，未读只显示红点', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 5, 15, 30).getTime())
    const wrapper = mount(Index, { global: { components } })
    cleanup.push(() => wrapper.unmount())
    expect(wrapper.findComponent(HomeMap).exists()).toBe(true)
    expect(wrapper.get('[data-shell-mode="workspace"]').classes()).toContain('home-page')
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.findAll('button[data-home-station]').map(b => b.attributes('aria-label'))).toEqual(STATION_DEFS.map(s => `${s.mark} ${s.name}`))
    expect(wrapper.find('[data-testid="home-global-status"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="notification-badge"]').text()).toBe('')
    expect(wrapper.text().match(/[0-9]+:[0-9]+/g)).toEqual(['15:30'])
    const outsideDock = wrapper.text().replace(wrapper.getComponent(HomeForegroundDock).text(), '')
    expect(outsideDock.replace('15:30', '')).not.toMatch(/[0-9]/)
    await settleScene()
    expect(importThree).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    expect(wrapper.get('canvas').attributes('aria-hidden')).toBe('true')
  })

  it('告警只上对应徽章；空库才显示添加订阅源动作', async () => {
    snapshot.value = {
      ...initial,
      ...reportStatusReady,
      pollReconciled: true,
      aiHealthy: false,
      aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
        capability, reachable: false, routeName: 'default', primaryModel: 'x', vendor: 'x',
      })),
    }
    const wrapper = mountMap()
    expect(wrapper.find('[data-testid="home-global-status"]').exists()).toBe(false)
    const alerts = wrapper.findAll('[data-home-station][data-level]')
    expect(alerts.map(b => [b.attributes('data-home-station'), b.attributes('data-level')])).toEqual([
      ['3', 'halted'], ['4', 'halted'], ['9', 'halted'],
    ])
    expect(alerts.map(b => b.text()).join('')).not.toMatch(/[!！]/)
    snapshot.value = { ...snapshot.value, feeds: { total: 0, errors: 0, items: [], autoSummaryEnabled: 0 } }
    await nextTick()
    const status = wrapper.get('[data-testid="home-global-status"]')
    expect(status.text()).toContain('空库：整条线在等第一个订阅源')
    await status.get('button').trigger('click')
    expect(wrapper.text()).toContain('添加订阅源对话框')
  })

  it('暂停态势操作复用恢复分析和通知，不在渲染时执行', async () => {
    snapshot.value = { ...initial, ...reportStatusReady, pollReconciled: true, analysisPaused: true }
    const wrapper = mountMap()
    expect(setAnalysisPaused).not.toHaveBeenCalled()
    await nextTick()
    const action = wrapper.get('[data-testid="home-global-status"] button')
    expect(action.text()).toBe('恢复分析')
    await action.trigger('click')
    await flushPromises()
    expect(setAnalysisPaused).toHaveBeenCalledWith(false)
    expect(notifySuccess).toHaveBeenCalledWith('分析已恢复')
  })

  it('HUD 按 Esc 后先禁用旧卡、归还焦点，再移除退场画面', async () => {
    const wrapper = mount(HomeMap, { attachTo: document.body, global: { components, stubs: { transition: false } } })
    cleanup.push(() => wrapper.unmount())
    await settleScene()
    const badge = wrapper.get('button[data-home-station="7"]')
    await badge.trigger('click')
    const panel = wrapper.get<HTMLElement>('[data-home-panel="full"]')
    await panel.trigger('keydown', { key: 'Escape' })
    expect(panel.element.isConnected).toBe(true)
    expect(panel.attributes('inert')).toBeDefined()
    expect(document.activeElement).toBe(badge.element)
    await vi.waitFor(() => expect(panel.element.isConnected).toBe(false))
  })

  it('点画布滑翔机优先于站体包围盒（R-6）：直接出说明泡，Esc 关泡', async () => {
    pickStationAt = () => 6
    pickGliderAt = () => true
    const wrapper = mountMap()
    await settleScene()
    await wrapper.get('canvas').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-home-glider-note]').exists()).toBe(true)
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)

    await wrapper.get('.home-map-shell').trigger('keydown', { key: 'Escape' })
    await nextTick()
    expect(wrapper.find('[data-home-glider-note]').exists()).toBe(false)
  })

  it('画布点跨（pickBay）优先于站体：emit open-reading 带该板 boardId，不开站面板', async () => {
    snapshot.value = {
      ...initial, pollReconciled: true,
      boards: ['1', '2', '3', '4'].map((id, i) => ({
        id, label: `板${id}`, slug: id, tagCount: 0, refCount: 0, description: '',
        displayOrder: i, status: 'active', isProtected: false, enrichmentEnabled: false,
      })),
    }
    pickBayAt = () => 3
    pickStationAt = () => 6
    const wrapper = mountMap()
    await settleScene()
    await wrapper.get('canvas').trigger('click')
    await nextTick()
    expect(wrapper.emitted('open-reading')).toEqual([[{ boardId: '4' }]])
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
  })

  it('真实站点按钮和画布拾取走同一入口，Esc 清理选中并把焦点交还徽章', async () => {
    const wrapper = mountMap()
    await settleScene()
    expect(wrapper.find('canvas').exists()).toBe(true)
    const station = (id: number) => wrapper.get<HTMLButtonElement>(`button[data-home-station="${id}"]`)
    expect(loadPendingRecommendations).not.toHaveBeenCalled()
    for (const [id, title] of [[6, '文章搜索 · 站内搜索'], [9, '发现订阅源 · 订阅咨询处']] as const) {
      station(id).element.focus()
      await station(id).trigger('click')
      await nextTick()
      const dialog = document.querySelector('[role="dialog"]')!
      expect(dialog.getAttribute('aria-label')).toBe(title)
      expect(document.activeElement).toBe(dialog)
      expect(setSpaceHotkey).toHaveBeenLastCalledWith(false)
      expect(wrapper.findAll('[data-home-station]')).toHaveLength(10)
      expect(wrapper.find('canvas').exists()).toBe(true)
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      expect(document.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(station(id).element)
      expect(setSpaceHotkey).toHaveBeenLastCalledWith(true)
    }
    expect(loadPendingRecommendations).toHaveBeenCalledExactlyOnceWith(3)
    pick?.(6)
    await nextTick()
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('文章搜索 · 站内搜索')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    await station(1).trigger('click')
    expect(wrapper.get('[data-home-panel="full"]').attributes('data-panel-station')).toBe('1')
    await wrapper.get('[data-home-panel="full"] button').trigger('click')
    await station(10).trigger('click')
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    await wrapper.get('button[aria-label="文章"]').trigger('click')
    await wrapper.get('button[aria-label="新手指引"]').trigger('click')
    expect(wrapper.emitted('open-function')).toEqual([['search'], ['discovery'], ['search']])
    expect(wrapper.emitted('open-reading')).toEqual([[{}], [{}]])
    expect(wrapper.emitted('open-daily-report')).toEqual([[{}]])
    expect(wrapper.emitted('tour-request')).toEqual([[]])
    await wrapper.get('[aria-label="关闭指引"]').trigger('click')
    await station(2).trigger('click')
    expect(station(2).attributes('data-active')).toBeDefined()
    await station(7).trigger('click')
    expect(wrapper.findAll('[data-home-panel]').map(panel => panel.attributes('data-panel-station'))).toEqual(['7'])
    await wrapper.get('[data-home-panel] button').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    expect(document.activeElement).toBe(station(7).element)
    expect(station(7).attributes('data-active')).toBeUndefined()
    expect(pick).toBeDefined()
    pick?.(7)
    await nextTick()
    expect(wrapper.get('[data-home-panel="full"]').attributes('data-panel-station')).toBe('7')
    expect(station(7).attributes('data-active')).toBeDefined()
    await wrapper.get('[data-home-panel] button').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    expect(station(7).attributes('data-active')).toBeUndefined()
    expect(document.activeElement).toBe(station(7).element)
    pick?.(7)
    await nextTick()
    pick?.(null)
    await nextTick()
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
  })

  it('首次不弹指引，手动开始后依次走完 14 步并归还焦点', async () => {
    const wrapper = mountMap()
    const trigger = wrapper.get('button[aria-label="新手指引"]')
    const tour = () => wrapper.get('[data-home-tour]')
    expect(wrapper.find('[data-home-tour]').exists()).toBe(false)
    await trigger.trigger('click')
    const titles = [
      '这是首页脉络地图', '拖动看一天的昼夜变化', '设置', '通知', '暂停 / 恢复分析', '文章', '新手指引',
      '每栋楼是一个站', '文章沿管线变成日报', '悬停与点击', '点击打开弹窗', '原始文章从这里读', '日报从这里读', '随时再看一遍',
    ]
    for (const [i, title] of titles.entries()) {
      expect(tour().text()).toContain(`${i + 1} / 14`)
      expect(tour().get('h2').text()).toBe(title)
      const button = tour().findAll('button').at(-1)!
      expect(button.text()).toBe(i === 13 ? '完成' : '下一步')
      await button.trigger('click')
    }
    expect(wrapper.find('[data-home-tour]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('指引跳过缺席目标，遮罩不接管地图拖动，Esc 先关弹窗', async () => {
    const wrapper = mountMap()
    await settleScene()
    const trigger = wrapper.get('button[aria-label="新手指引"]')
    const tour = () => wrapper.get<HTMLElement>('[data-home-tour]')
    wrapper.get('[data-home-target="settings"]').element.removeAttribute('data-home-target')
    await trigger.trigger('click')
    for (let i = 0; i < 2; i++) await tour().findAll('button').at(-1)!.trigger('click')
    expect(tour().text()).toContain('4 / 14')
    expect(tour().text()).toContain('可拖动地图寻找')
    expect(tour().element.style.pointerEvents).toBe('none')
    const canvas = wrapper.get('canvas')
    const drag = vi.fn()
    canvas.element.addEventListener('pointermove', drag)
    await canvas.trigger('pointerdown', { buttons: 1 })
    await canvas.trigger('pointermove', { buttons: 1, clientX: 100, clientY: 150 })
    await canvas.trigger('pointerup')
    expect(drag).toHaveBeenCalledTimes(1)
    expect(tour().text()).toContain('4 / 14')
    await wrapper.get('[data-home-station="6"]').trigger('click')
    expect(tour().element.style.display).toBe('none')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(tour().element.style.display).not.toBe('none')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    await nextTick()
    expect(wrapper.find('[data-home-tour]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('只为可预览站显示小卡；离开就关闭，缺口只点开日报社才拉', async () => {
    const wrapper = mountMap()
    await settleScene()
    const station = (id: number) => wrapper.get(`[data-home-station="${id}"]`)
    await station(6).trigger('pointermove')
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    await wrapper.get('canvas').trigger('pointermove')
    expect(wrapper.get('[data-home-panel="preview"]').attributes('data-panel-station')).toBe('3')
    await station(8).trigger('pointermove')
    expect(wrapper.get('[data-home-panel="preview"]').attributes('data-panel-station')).toBe('8')
    expect(loadReportGaps).not.toHaveBeenCalled()
    await wrapper.get('.home-map').trigger('pointerleave')
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
    await station(8).trigger('click')
    expect(loadReportGaps).toHaveBeenCalledTimes(1)
  })

  it('窄屏没有画布也不加载 three，保留阅读入口', async () => {
    mockViewport(375)
    const wrapper = mountMap()
    await flushPromises()
    expect(importThree).not.toHaveBeenCalled()
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.find('[data-home-station]').exists()).toBe(false)
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('open-reading')).toEqual([[{}]])
  })

  it('three 加载失败只警告一次，十站和顶栏仍能用', async () => {
    importThree.mockImplementation(() => { throw new Error('加载失败') })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = mountMap()
    await settleScene()
    expect(warn.mock.calls.filter(([message]) => String(message).startsWith('[home-scene]'))).toEqual([
      [expect.stringContaining('纯 DOM 层'), expect.any(Error)],
    ])
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.findAll('button[data-home-station]')).toHaveLength(10)
    await wrapper.get('button[data-home-station="9"]').trigger('click')
    await wrapper.get('button[aria-label="文章"]').trigger('click')
    expect(wrapper.emitted('open-function')).toEqual([['discovery']])
    expect(wrapper.emitted('open-reading')).toEqual([[{}]])
  })

  it('演示加速按钮往返切换时钟模式，控制条反映按下状态', async () => {
    const wrapper = mountMap()
    await settleScene()
    const controls = wrapper.getComponent(HomeControlBar)
    const demo = controls.get('button[aria-pressed]')
    expect(demo.text()).toBe('演示加速')
    expect(controls.props('clockMode')).toBe('live')
    expect(demo.attributes('aria-pressed')).toBe('false')
    await demo.trigger('click')
    expect(controls.props('clockMode')).toBe('demo')
    expect(demo.attributes('aria-pressed')).toBe('true')
    expect(controls.get('button[aria-label="暂停昼夜循环"]').attributes()).not.toHaveProperty('disabled')
    await demo.trigger('click')
    expect(controls.props('clockMode')).toBe('live')
    expect(demo.attributes('aria-pressed')).toBe('false')
  })

  it('现在仅在定格时可用，点击取当前时刻并回实时', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 5, 15).getTime())
    const wrapper = mountMap()
    await settleScene()
    const controls = wrapper.getComponent(HomeControlBar)
    const now = controls.findAll('button').find(button => button.text() === '现在')!
    expect(now.attributes()).toHaveProperty('disabled')
    await wrapper.get('input[type="range"]').setValue('20')
    expect(controls.props('clockMode')).toBe('frozen')
    expect(now.attributes()).not.toHaveProperty('disabled')
    expect(wrapper.get('.home-clock').text()).toBe('20:00')
    await now.trigger('click')
    expect(controls.props('clockMode')).toBe('live')
    expect(wrapper.get('.home-clock').text()).toBe('15:00')
    expect(now.attributes()).toHaveProperty('disabled')
  })

  it('阅读层打开时顶栏只留主题切换；返回地图已并入左栏顶行的返回控件', async () => {
    const wrapper = mount(Index, {
      attachTo: document.body,
      global: {
        components,
        stubs: { FeedLayoutShell: { methods: { openReading: vi.fn() }, template: '<div />' } },
      },
    })
    cleanup.push(() => wrapper.unmount())
    const { setTheme } = useTheme()
    const barTheme = () => wrapper.get('[data-home-control] header.app-glass-surface').attributes('data-control-theme')
    try {
      expect(barTheme()).toBe('editorial')
      // 2026-12-12 二次改道：返回地图并入左栏顶行的返回控件，顶栏控制条不再放它
      expect(wrapper.find('.home-actions button[aria-label="返回地图"]').exists()).toBe(false)
      const articles = wrapper.get<HTMLButtonElement>('button[aria-label="文章"]')
      articles.element.focus()
      await articles.trigger('click')
      await nextTick()
      expect(wrapper.find('.home-reading-layer').exists()).toBe(true)
      expect(barTheme()).toBe('editorial')
      await wrapper.get('.home-actions button[aria-label="切换为深色模式"]').trigger('click')
      expect(barTheme()).toBe('dark')
      // 主题切换留在顶栏：阅读层打开时也可用，且切的是全局主题
      expect(wrapper.find('.home-actions button[aria-label="切换为浅色模式"]').exists()).toBe(true)
      expect(barTheme()).toBe('dark')
    } finally {
      setTheme('editorial')
    }
  })

  it('减动模式不自动播放；拖动时间轴立即定位并暂停', async () => {
    mockViewport(1440, true)
    const wrapper = mountMap()
    await settleScene()
    const play = wrapper.get('button[aria-label="播放昼夜循环"]')
    expect(play.attributes()).not.toHaveProperty('disabled')
    await play.trigger('click')
    expect(wrapper.find('[aria-label="暂停昼夜循环"]').exists()).toBe(true)
    await wrapper.get('input[type="range"]').setValue('21.5')
    expect(wrapper.get('.home-clock').text()).toBe('21:30')
    expect(wrapper.get('button[aria-label="定格中：点「现在」回到实时"]').attributes()).toHaveProperty('disabled')
    await wrapper.get('input[type="range"]').setValue('24')
    expect(wrapper.get('.home-clock').text()).toBe('24:00')
    expect(wrapper.get<HTMLInputElement>('input[type="range"]').element.value).toBe('23.99')
  })

  it('点「读日报」以最近一期的版块进入独立页，不额外发请求', async () => {
    const current = reportSnapshot()
    const overview = current.overview!
    const [board] = overview.boards
    snapshot.value = { ...current, overview: {
      ...overview, boards: [{ ...board!, boardId: '5', reportDate: '2026-12-03' }, board!],
    } }
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mountReportIndex()
    await settleScene()
    const action = wrapper.get('[data-stage="4"] .dock-action')
    expect(action.text()).toBe('读日报')
    await action.trigger('click')
    expect(push).toHaveBeenCalledExactlyOnceWith(`/tags/12/${reportDate}`)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledTimes(1)
    expect(wrapper.find('home-daily-report-layer-stub').exists()).toBe(false)
    expect(focusStation).not.toHaveBeenCalled()
  })

  it.each([true, false])('日报快照版块不可用时按日期回落到今日端点（找到日报：%s）', async (found) => {
    snapshot.value = reportSnapshot('')
    const fetchMock = vi.fn(async (_url: string) => Response.json({
      data: { date: reportDate, reports: found ? [{ semantic_board_id: 21 }] : [] },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mountReportIndex()
    await settleScene()
    await wrapper.get('[data-stage="4"] .dock-action').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = new URL(fetchMock.mock.calls[0]![0])
    expect(url.pathname + url.search).toBe(`/api/daily-reports/today?date=${reportDate}`)
    if (found) {
      expect(push).toHaveBeenCalledExactlyOnceWith(`/tags/21/${reportDate}`)
      expect(notifyError).not.toHaveBeenCalled()
    } else {
      expect(push).not.toHaveBeenCalled()
      expect(notifyError).toHaveBeenCalledExactlyOnceWith('暂时找不到这期日报，请稍后再试。')
      expect(wrapper.find('home-daily-report-layer-stub').exists()).toBe(false)
    }
  })

  it('⑩ 日报社仍打开首页日报浮层', async () => {
    snapshot.value = reportSnapshot()
    const wrapper = mountMap()
    await settleScene()
    await wrapper.get('button[data-home-station="10"]').trigger('click')
    expect(wrapper.emitted('open-daily-report')).toEqual([[{ date: reportDate }]])
    expect(wrapper.emitted('navigate-daily-report')).toBeUndefined()
  })

  it('其他页面的通知铃铛默认保留数字', () => {
    const wrapper = mount(NotificationBell, { global: { components } })
    cleanup.push(() => wrapper.unmount())
    expect(wrapper.get('[data-testid="notification-badge"]').text()).toBe('37')
  })
})
