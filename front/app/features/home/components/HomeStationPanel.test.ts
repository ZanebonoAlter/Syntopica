import { readFileSync } from 'node:fs'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import type { HomeBoard, HomeMapDataKey, HomeMapSnapshot, RadarBoard } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import EmbeddingQueuePanel from '~/features/ai/components/EmbeddingQueuePanel.vue'
import TagQueuePanel from '~/features/settings/components/TagQueuePanel.vue'
import { deriveHomeMap } from '../composables/deriveHomeMap'
import type { HomeSceneHandle } from '../scene/useHomeScene'
import HomeMap from './HomeMap.vue'
import HomeStationPanel from './HomeStationPanel.vue'
import { fitStationCard, placeStationCard } from './homeStationPlacement'
import type { PanelStation } from './homeStationSummary'

const base: HomeMapSnapshot = {
  now: null, autoRefreshScheduler: null,
  pollReconciled: false, pollFailed: false, analysisPaused: false, aiHealthy: true, aiHealthRoutes: [],
  tagQueue: null, embeddingQueue: null, unreadCount: 0, dailyReportScheduler: null, dataAsOf: null,
  feeds: null, articles: null, boards: null, overview: null, todayReports: null, contentCompletion: null,
  catalogStatus: null, ingestStats: null, annotationCount: null, boardHitStats: null,
  activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
}
const queue = { pending: 46, processing: 3, completedToday: 8, failed: 2 }
const board: HomeBoard = {
  id: '12', label: '技术', slug: 'tech', tagCount: 47, refCount: 0, description: '',
  displayOrder: 0, status: 'active', isProtected: false, enrichmentEnabled: true,
}
const radar: RadarBoard = {
  boardId: '12', label: '技术', tagCount: 0, reportDate: '2026-12-03', reportTitle: '芯片头条',
  reportArticleCount: null, reportEventCount: null, attention: null, todayClues: null, last3Clues: null,
  prev3Clues: null, heatRuleVersion: '', clueDays: null, dataDelayed: true, dataUnavailable: true, lanes: [],
}
const mapSnapshot = ref<HomeMapSnapshot>({ ...base })

const embeddingApi = vi.hoisted(() => ({ getStatus: vi.fn(), getTasks: vi.fn(), retryFailed: vi.fn() }))
vi.mock('~/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('~/api')>(),
  useEmbeddingQueueApi: () => embeddingApi,
}))
vi.mock('@iconify/vue', () => ({ Icon: { template: '<span />' } }))
vi.mock('../composables/useHomeMapData', () => ({
  useHomeMapData: () => ({
    snapshot: mapSnapshot, load: vi.fn(), loading: ref(false), snapshotReadFailed: ref(false), errors: {}, recentArticles: ref(null),
    reportGaps: ref(null), recommendations: ref(null), loadRecentArticles: vi.fn(),
    loadReportGaps: vi.fn(), loadPendingRecommendations: vi.fn(),
  }),
}))
vi.mock('../scene/useHomeScene', async () => {
  const { ref } = await import('vue')
  const { emptyStationPoints } = await import('../scene/stations')
  return {
    useHomeScene: () => ({
      ready: ref(true), failed: ref(false), hour: ref(16.8), playing: ref(true), clockMode: ref('live'),
      getStationScreenPoints: emptyStationPoints, setSpaceHotkey: vi.fn(),
      onStationPick: () => () => {}, onFrame: () => () => {}, pickStationAt: () => null,
      setHour: vi.fn(), togglePlaying: vi.fn(), toggleDemo: vi.fn(), goNow: vi.fn(),
    }),
  }
})
vi.mock('~/composables/useMediaQuery', async () => {
  const { ref } = await import('vue')
  return { useIsNarrowViewport: () => ref(false) }
})
vi.mock('~/composables/useSchedulerStatus', () => ({
  useSchedulerStatus: () => ({ analysisPaused: ref(false), aiHealthy: ref(true), setAnalysisPaused: vi.fn() }),
}))
vi.mock('~/composables/useAnalysisPauseFavicon', () => ({ useAnalysisPauseFavicon: () => {} }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('~/components/dialog/AddFeedDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./HomeFunctionDialog.vue', () => ({
  default: { props: ['kind'], emits: ['close'], template: '<div role="dialog" :aria-label="kind === \'search\' ? \'站内搜索\' : \'订阅咨询处\'" />' },
}))

const cleanup: (() => void)[] = []
function panel(station: PanelStation, mode: 'preview' | 'full', state: Partial<HomeMapSnapshot> = {}, loading = false, errors: Partial<Record<HomeMapDataKey, string>> = {}) {
  const snapshot = { ...base, ...state }
  const wrapper = mount(HomeStationPanel, {
    props: {
      station, mode, snapshot, derived: deriveHomeMap(snapshot), map: document.createElement('div'), loading, errors,
      scene: { onFrame: () => () => {} } as unknown as HomeSceneHandle,
    },
    global: { components: { AppButton } },
  })
  cleanup.push(() => wrapper.unmount())
  return wrapper
}

function rect(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom }
}

afterEach(() => {
  for (const unmount of cleanup.splice(0)) unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('站体面板', () => {
  it('小卡只展示第一条因果和数据，不重复站名也没有动作', () => {
    const wrapper = panel(3, 'preview', { pollReconciled: true, aiHealthy: false, tagQueue: queue })
    expect(wrapper.findAll('button, [role="button"]')).toHaveLength(0)
    expect(wrapper.findAll('[data-panel-cause]')).toHaveLength(1)
    expect(wrapper.get('[data-panel-cause]').text()).toBe('打标引擎没配，46 篇在等')
    expect(wrapper.text()).toContain('46 篇排队')
    expect(wrapper.text()).not.toContain('打标车间')
    const normal = panel(3, 'preview', { tagQueue: { ...queue, failed: 0 } })
    expect(normal.find('[data-panel-cause]').exists()).toBe(false)
  })

  it('完整卡给告警动作，不弹模态；有路由不可达和无路由的去向不同', async () => {
    const tag = panel(3, 'full', { pollReconciled: true, tagQueue: queue })
    expect(tag.find('[aria-modal], dialog, [data-overlay]').exists()).toBe(false)
    expect(tag.findAll('button').map(b => b.text())).toEqual(['去配 AI', '看队列', '重试'])
    await tag.get('button').trigger('click')
    expect(tag.emitted('navigate')).toEqual([['/settings?section=capability-routes']])
    const embedding = panel(4, 'full', {
      pollReconciled: true,
      embeddingQueue: { ...queue, oldestPendingAgeSeconds: 90 },
      aiHealthRoutes: [{ capability: 'embedding', routeName: 'default', primaryModel: 'm', vendor: 'v', reachable: false }],
    })
    expect(embedding.get('h3').text()).toBe('④ 向量炉')
    expect(embedding.text()).toContain('46 标签排队')
    expect(embedding.get('dl').text()).toContain('最老任务年龄1 分钟')
    await embedding.get('button').trigger('click')
    expect(embedding.emitted('navigate')).toEqual([['/settings?section=ai-providers']])
    expect(embedding.get('[data-panel-cause]').text()).toBe('向量引擎连不上，46 标签在等')
  })

  it.each([
    [3, 'tag', { tagQueue: queue }],
    [4, 'embedding', { embeddingQueue: { ...queue, oldestPendingAgeSeconds: 90 } }],
  ] as const)('站点 %i 看队列发出 %s 事件，不跳设置页', async (station, kind, state) => {
    const wrapper = panel(station, 'full', { pollReconciled: true, ...state })
    await wrapper.findAll('button').find(button => button.text() === '看队列')!.trigger('click')
    expect(wrapper.emitted('open-queue')).toEqual([[kind]])
    await wrapper.findAll('button').find(button => button.text() === '重试')!.trigger('click')
    expect(wrapper.emitted('open-queue')).toEqual([[kind], [kind]])
    expect(wrapper.emitted('navigate')).toBeUndefined()
  })

  it.each([
    [3, 'tag', { tagQueue: queue }],
    [4, 'embedding', { embeddingQueue: { ...queue, oldestPendingAgeSeconds: 90 } }],
  ] as const)('站点 %i 读失败的「重试」与脚注的「重试」去向不同，各占一个按钮互不覆盖（R-16）', async (station, kind, state) => {
    // 读失败只在 poll 未对账时判、脚注只在已对账时出，真实数据流里二者不同时出现；
    // 这里把已对账时算出的脚注塞给未对账的卡，钉住「去重键不是展示文案」。
    const reconciled = deriveHomeMap({ ...base, ...state, pollReconciled: true })
    expect(reconciled.notes.some(note => note.station === station && note.action === 'retry')).toBe(true)
    const wrapper = mount(HomeStationPanel, {
      props: {
        station, mode: 'full', snapshot: { ...base, ...state, pollFailed: true }, derived: reconciled,
        map: document.createElement('div'), loading: false, errors: {},
        scene: { onFrame: () => () => {} } as unknown as HomeSceneHandle,
      },
      global: { components: { AppButton } },
    })
    cleanup.push(() => wrapper.unmount())

    const retries = wrapper.findAll('button').filter(button => button.text() === '重试')
    expect(retries).toHaveLength(2)
    await retries[0]!.trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
    expect(wrapper.emitted('open-queue')).toBeUndefined()
    await retries[1]!.trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
    expect(wrapper.emitted('open-queue')).toEqual([[kind]])
  })

  it('① 空库主操作是去添加订阅源', async () => {
    const wrapper = panel(1, 'full', {
      feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] },
    })
    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['去添加订阅源'])
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([['/settings?section=feeds']])
    expect(wrapper.emitted('open-reading')).toBeUndefined()
  })

  it('① 完整卡阅读全部文章，源报错另有看信源', async () => {
    const normal = panel(1, 'full')
    expect(normal.findAll('button').map(button => button.text())).toEqual(['阅读全部文章'])
    await normal.get('button').trigger('click')
    expect(normal.emitted('open-reading')).toEqual([[{}]])

    const error = panel(1, 'full', {
      pollReconciled: true, autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '' },
      feeds: { total: 3, errors: 1, autoSummaryEnabled: 0, items: [
        { id: 'a', title: '报错源', categoryId: '', refreshStatus: 'error', refreshError: '超时', articleSummaryEnabled: false, completionOnRefresh: false },
        { id: 'b', title: '正常源', categoryId: '', refreshStatus: 'success', articleSummaryEnabled: false, completionOnRefresh: false },
        { id: 'c', title: '另一正常源', categoryId: '', refreshStatus: 'success', articleSummaryEnabled: false, completionOnRefresh: false },
      ] },
    })
    expect(error.findAll('button').map(button => button.text())).toEqual(['看信源', '阅读全部文章'])
    expect(error.text()).toContain('报错源')
    expect(error.text()).toContain('超时')
    expect(error.text()).toContain('1 个源报错')
    expect(error.find('[data-panel-cause]').exists()).toBe(false)
    await error.get('button').trigger('click')
    expect(error.emitted('navigate')).toEqual([['/settings?section=feeds']])
  })

  it('① 动作超过 3 个也不截断：脚注与指定动作都留在卡上（R-3）', async () => {
    const wrapper = panel(1, 'full', {
      pollReconciled: true,
      feeds: { total: 3, errors: 1, autoSummaryEnabled: 0, items: [
        { id: 'a', title: '报错源', categoryId: '', refreshStatus: 'error', refreshError: '超时', articleSummaryEnabled: false, completionOnRefresh: false },
        { id: 'b', title: '正常源', categoryId: '', refreshStatus: 'success', articleSummaryEnabled: false, completionOnRefresh: false },
        { id: 'c', title: '另一正常源', categoryId: '', refreshStatus: 'success', articleSummaryEnabled: false, completionOnRefresh: false },
      ] },
    }, false, { boardHitStats: 'boom' })
    // 读取失败「重试」+ 自动刷新停了「看调度器」+ 脚注「看信源」+ 指定动作「阅读全部文章」
    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['重试', '看调度器', '看信源', '阅读全部文章'])
    await wrapper.findAll('button').find(button => button.text() === '阅读全部文章')!.trigger('click')
    expect(wrapper.emitted('open-reading')).toEqual([[{}]])
    await wrapper.findAll('button').find(button => button.text() === '看信源')!.trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([['/settings?section=feeds']])
  })

  it('④ 「最老任务年龄」在完整卡与 hover 小卡上都有位置，挤下去的「失败」进 hover 明细（R-10）', () => {
    const full = panel(4, 'full', { pollReconciled: true, embeddingQueue: { ...queue, oldestPendingAgeSeconds: 5400 } })
    expect(full.get('dl').text()).toBe('在岗3 标签今日完成8 标签最老任务年龄1 小时 30 分钟')
    const hover = (full.vm as unknown as { hoverDetails: string }).hoverDetails
    expect(hover).toContain('失败 · 2 标签')
    expect(hover).not.toContain('最老任务年龄')

    const preview = panel(4, 'preview', { pollReconciled: true, embeddingQueue: { ...queue, oldestPendingAgeSeconds: 5400 } })
    expect(preview.get('dl').text()).toBe('今日完成8 标签失败2 标签最老任务年龄1 小时 30 分钟')
  })

  it('② 补全失败看调度器、等首批看信源，待补全量纲是篇', async () => {
    const completion = {
      aiConfigured: true, isExecuting: false, pending: 2, processing: 1, completed: 8, blocked: 0, failed: 3,
      total: 14, nextRun: '', lastError: '',
      blockedReasons: { waitingForFirecrawl: 0, feedDisabled: 0, aiUnconfigured: 0, readyButMissingContent: 0 },
    }
    const failed = panel(2, 'full', {
      pollReconciled: true, feeds: { total: 2, errors: 0, autoSummaryEnabled: 1, items: [] },
      articles: { unarchived: 1, unread: 0, favorite: 0 }, contentCompletion: completion,
    })
    expect(failed.findAll('button').map(button => button.text())).toEqual(['看调度器'])
    expect(failed.text()).toContain('正文补全 3 篇失败')
    expect(failed.find('[data-panel-cause]').exists()).toBe(false)
    expect(failed.get('dl').text()).toContain('待补全2 篇')
    expect(failed.text()).toContain('失败3 篇')
    const hover = (failed.vm as unknown as { hoverDetails: string }).hoverDetails
    expect(hover).not.toContain('待补全')
    expect(hover).toContain('已补全 · 8 篇')
    await failed.get('button').trigger('click')
    expect(failed.emitted('navigate')).toEqual([['/settings?section=runtime-status&tab=schedulers']])
    expect(failed.emitted('open-queue')).toBeUndefined()

    const idle = panel(2, 'full', {
      pollReconciled: true, feeds: { total: 2, errors: 0, autoSummaryEnabled: 0, items: [] },
      articles: { unarchived: 0, unread: 0, favorite: 0 },
    })
    expect(idle.findAll('button').map(button => button.text())).toEqual(['看信源'])
  })

  it('⑤ 标签库展示归板数据，并可进入叙事工坊', () => {
    const wrapper = panel(5, 'full', {
      boards: [board], activeAuxiliaryLabelCount: 22, compositeLabelCount: 2,
      boardHitStats: { windowDays: 7, items: [] },
    })
    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['进叙事工坊'])
    expect(wrapper.text()).toContain('归板率分布 · 近 7 天')
    expect(wrapper.text()).toContain('辅助标签22 个')
  })

  it.each([
    [6, '文章搜索', '站内搜索', 'search'], [9, '发现订阅源', '订阅咨询处', 'discovery'],
  ] as const)('⑥⑨ 的 %i 站体只打开居中功能弹窗，不渲染站点面板', async (id, name, dialogLabel, kind) => {
    mapSnapshot.value = { ...base }
    const wrapper = mount(HomeMap, {
      attachTo: document.body,
      global: {
        components: {
          AppButton, AppPopover: { template: '<span><slot /></span>' }, AppTooltip: { template: '<span><slot /></span>' },
          NotificationBell: { template: '<button aria-label="通知" />' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        },
      },
    })
    cleanup.push(() => wrapper.unmount())
    const station = wrapper.get(`button[data-home-station="${id}"]`)
    expect(station.text()).toContain(name)
    await station.trigger('click')
    expect(wrapper.emitted('open-function')).toEqual([[kind]])
    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe(dialogLabel)
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
  })

  it.each([
    [3, '③ 打标车间 · 打标队列', TagQueuePanel],
    [4, '④ 向量炉 · 向量队列', EmbeddingQueuePanel],
  ] as const)('首页从 %i 站打开队列，Esc 关抽屉并还焦点', async (id, title, panelType) => {
    mapSnapshot.value = { ...base, tagQueue: queue, embeddingQueue: { ...queue, oldestPendingAgeSeconds: 90 } }
    const navigate = vi.fn()
    vi.stubGlobal('navigateTo', navigate)
    const wrapper = mount(HomeMap, {
      attachTo: document.body,
      global: {
        components: {
          AppButton, AppPopover: { template: '<span><slot /></span>' }, AppTooltip: { template: '<span><slot /></span>' },
          NotificationBell: { template: '<button aria-label="通知" />' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        },
        stubs: { TagQueuePanel: true, EmbeddingQueuePanel: true, transition: false },
      },
    })
    cleanup.push(() => wrapper.unmount())
    expect(wrapper.findComponent(TagQueuePanel).exists()).toBe(false)
    expect(wrapper.findComponent(EmbeddingQueuePanel).exists()).toBe(false)
    await wrapper.get(`button[data-home-station="${id}"]`).trigger('click')
    const trigger = wrapper.get('[data-home-panel]').findAll('button').find(button => button.text() === '看队列')!
    trigger.element.focus()
    await trigger.trigger('click')

    const drawer = document.body.querySelector('[data-testid="app-drawer"]')!
    expect(drawer.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(title)
    expect(wrapper.getComponent(panelType).props('autoRefresh')).toBe(false)
    expect(document.activeElement).toBe(drawer.querySelector('h2'))
    expect(navigate).not.toHaveBeenCalled()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    // 抽屉先播退场（期间整块不可聚焦），卸载后才把焦点交还触发按钮。
    expect(document.body.querySelector('[data-testid="app-drawer"] [role="dialog"]')?.hasAttribute('inert')).toBe(true)
    await vi.waitFor(() => expect(document.body.querySelector('[data-testid="app-drawer"]')).toBeNull())
    expect(document.activeElement).toBe(trigger.element)
    expect(wrapper.find('[data-home-panel]').exists()).toBe(true)
  })

  it.each([false, true])('向量队列仅默认开启 5 秒轮询（autoRefresh=%s）', async (autoRefresh) => {
    vi.useFakeTimers()
    const interval = vi.spyOn(globalThis, 'setInterval')
    embeddingApi.getStatus.mockReset().mockResolvedValue({ success: false })
    embeddingApi.getTasks.mockReset().mockResolvedValue({ success: false })
    embeddingApi.retryFailed.mockClear()
    const wrapper = mount(EmbeddingQueuePanel, autoRefresh ? {} : { props: { autoRefresh: false } })
    cleanup.push(() => wrapper.unmount())
    await flushPromises()
    expect(embeddingApi.getStatus).toHaveBeenCalledTimes(1)
    expect(embeddingApi.getTasks).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    if (autoRefresh) {
      expect(interval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 5000)
      expect(embeddingApi.getStatus).toHaveBeenCalledTimes(2)
    } else {
      expect(interval).not.toHaveBeenCalled()
      expect(embeddingApi.getStatus).toHaveBeenCalledTimes(1)
      expect(wrapper.find('.grid-cols-4').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('暂无任务')
    }
    expect(embeddingApi.retryFailed).not.toHaveBeenCalled()
  })

  it('⑩ 站体直接打开最近一期日报阅读层，不渲染站点面板', async () => {
    mapSnapshot.value = { ...base, overview: { boards: [radar], date: '2026-12-04', topLanes: null } }
    const wrapper = mount(HomeMap, {
      attachTo: document.body,
      global: {
        components: {
          AppButton, AppPopover: { template: '<span><slot /></span>' }, AppTooltip: { template: '<span><slot /></span>' },
          NotificationBell: { template: '<button aria-label="通知" />' }, NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        },
      },
    })
    cleanup.push(() => wrapper.unmount())
    await wrapper.get('button[data-home-station="10"]').trigger('click')
    expect(wrapper.emitted('open-daily-report')).toEqual([[{ date: '2026-12-03' }]])
    expect(wrapper.find('[data-home-panel]').exists()).toBe(false)
  })

  it('compact=1 只保留首条告警动作，并保留完整卡的指针交互', async () => {
    const wrapper = panel(3, 'full', { pollReconciled: true, tagQueue: queue })
    const state = wrapper.vm as unknown as { compact: number }
    state.compact = 1
    await nextTick()

    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['去配 AI'])
    expect(wrapper.classes()).toContain('station-panel--full')
    expect(wrapper.attributes('data-home-panel')).toBe('full')
    expect(wrapper.text()).not.toContain('失败任务明细')
  })

  it('compact=2 才隐藏全部动作', async () => {
    const wrapper = panel(3, 'full', { pollReconciled: true, tagQueue: queue })
    const state = wrapper.vm as unknown as { compact: number }
    state.compact = 2
    await nextTick()

    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('首屏读取中只显示一句状态，不编数字或占位符', () => {
    const wrapper = panel(2, 'full', {}, true)
    expect(wrapper.get('[data-panel-loading]').text()).toBe('还在取…')
    expect(wrapper.text()).not.toMatch(/—|\b0\b|入库/)

    const loaded = panel(2, 'full', { ingestStats: { hours: 24, total: 7, feeds: [] } })
    expect(loaded.find('[data-panel-loading]').exists()).toBe(false)
    expect(loaded.text()).toContain('近 24 小时入库 7 篇')
  })

  it('抓取入库与向量排队缺段时不列，不用其它计数替代', () => {
    const dock = panel(2, 'full', { articles: { unarchived: 150, unread: 12, favorite: 3 } })
    expect(dock.text()).not.toContain('入库')
    expect(dock.text()).not.toContain('150')
    const dockWithIngest = panel(2, 'preview', { ingestStats: { hours: 24, total: 7, feeds: [{ feedId: 'a', count: 7 }] } })
    expect(dockWithIngest.text()).toContain('近 24 小时入库 7 篇')
    const embedding = panel(4, 'preview', { pollReconciled: true, aiHealthy: false })
    expect(embedding.text()).not.toMatch(/排队|清空|最老任务/)
    expect(embedding.text()).toContain('向量引擎没配')
  })

  it('版块区只列有效版块，缺关注度不填档位，也不显示头条', async () => {
    const wrapper = panel(7, 'full', {
      boards: [board, { ...board, id: 'old', label: '停用版块', status: 'disabled' }],
      overview: { boards: [radar], date: '2026-12-04', topLanes: null },
    })
    expect(wrapper.text()).toContain('技术')
    expect(wrapper.text()).toContain('挂载 47')
    expect(wrapper.text()).toContain('滞后')
    expect(wrapper.text()).not.toMatch(/停用版块|芯片头条|常温/)
    expect(wrapper.find('[data-panel-tier]').exists()).toBe(false)
    const [row, workshop] = wrapper.findAll('button')
    await row!.trigger('click')
    await workshop!.trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([['/tags?board=12'], ['/tags']])
  })

  it('日报社显示最近一期，头条详情使用条目日期而非最近一期日期', async () => {
    const state = {
      now: '2026-12-05T20:00:00+08:00', pollReconciled: true,
      overview: { boards: [
        { ...radar, attention: 18, dataUnavailable: false },
        { ...radar, boardId: '13', reportDate: '2026-12-04', reportTitle: '' },
      ], date: '2026-12-04', topLanes: null },
      todayReports: { date: '2026-12-05', reports: [] },
      dailyReportScheduler: {
        isExecuting: false, scheduleTime: '20:45', scheduleDeadline: '23:30', status: 'idle',
        nextRun: null, lastRun: null, lastError: '', lastExecutionTime: null,
      },
    }
    const preview = panel(8, 'preview', { ...state, dataAsOf: '2026-12-05T12:00:00Z' })
    expect(preview.text()).toContain('最近一期 2026-12-04 · 1/2 板有报')
    expect(preview.text()).toContain('今晚 20:45 出报')
    expect(preview.find('[data-panel-cause]').exists()).toBe(false)
    expect(preview.text()).not.toContain('今日')
    expect(preview.text()).not.toContain('数据截至')
    const full = panel(8, 'full', { ...state, dataAsOf: '2026-12-05T12:00:00Z' })
    expect(full.text()).toContain('数据截至')
    const buttons = full.findAll('button')
    await buttons.find(button => button.text() === '读最近一期')!.trigger('click')
    await buttons.find(button => button.text().includes('进详情'))!.trigger('click')
    expect(full.emitted('open-daily-report')).toEqual([[{ date: '2026-12-04' }], [{ boardId: '12', date: '2026-12-03' }]])
    expect(full.emitted('open-reading')).toBeUndefined()
  })

  it.each([[2, '看订阅源', '/settings?section=feeds'], [5, '进叙事工坊', '/tags']] as const)(
    '健康态的 %s 站可继续查看对应页面',
    async (station, label, path) => {
      const wrapper = panel(station, 'full')
      expect(wrapper.text()).toContain('该站暂无数据')
      const action = wrapper.get('button')
      expect(action.text()).toBe(label)
      await action.trigger('click')
      expect(wrapper.emitted('navigate')).toEqual([[path]])
    },
  )

  it('标签库按六档显示归板率，不逐个列源', () => {
    const wrapper = panel(5, 'full', {
      boards: [board], activeAuxiliaryLabelCount: 22, compositeLabelCount: 2,
      boardHitStats: { windowDays: 7, items: [0, 0.25, 0.5, 0.75, 0.99, 1, 1].map((hitRate, i) => ({
        hitRate, feedId: String(i), title: `源名 ${i}`, articles: 100, inBoard: hitRate * 100,
        taggingEnabled: true, taggedNoBoard: 0, untaggedPending: 0, untaggedSettled: 0, boards: [],
      })) },
    })
    expect(wrapper.findAll('.station-panel__histogram dt').map(row => row.text())).toEqual(['0%', '1–25%', '26–50%', '51–75%', '76–99%', '100%'])
    expect(wrapper.findAll('.station-panel__histogram dd').map(row => row.text())).toEqual(['1 个源', '1 个源', '1 个源', '1 个源', '1 个源', '2 个源'])
    expect(wrapper.text()).toContain('归板率分布 · 近 7 天')
    expect(wrapper.text()).toContain('0 命中源1 / 7')
    expect(wrapper.text()).toContain('关系条数，可重复计')
    expect(wrapper.text()).not.toMatch(/入板.*率|源名/)
  })

  it('日报社在 1440×900 优先选更宽裕的下方，过高才内滚', () => {
    const area = rect(48, 84, 1392, 852)
    const badge = rect(660, 321, 780, 347)
    const control = rect(90, 15, 1350, 127)
    const neighbors = [rect(490, 560, 555, 590), rect(940, 560, 1010, 590)]
    const obstacles = [badge, control, ...neighbors]
    expect(fitStationCard(badge, obstacles, area, 360, 410)).toEqual({ x: 563, y: 355, height: 497 })
    expect(fitStationCard(badge, obstacles, area, 360, 600)).toEqual({ x: 563, y: 355, height: 497 })
  })

  it('徽章上方被占时优先试下方，安全区都放不下就不摆卡', () => {
    const area = rect(48, 84, 780, 650)
    const badge = rect(340, 230, 460, 260)
    const control = rect(120, 20, 660, 175)
    expect(placeStationCard(badge, [badge], area, 252, 130)).toEqual({ x: 274, y: 92 })
    expect(placeStationCard(badge, [badge, control], area, 252, 130)).toEqual({ x: 274, y: 268 })
    expect(placeStationCard(badge, [area], area, 252, 130)).toBeNull()
  })
})

describe('站体面板样式（回退态描边与次级按钮底色）', () => {
  const source = readFileSync('app/features/home/components/HomeStationPanel.vue', 'utf8')
  const cards = '.station-panel__visual,.station-panel__rows'

  // Happy DOM 不做玻璃合成：把 scoped 样式喂给样式表，按规则层核对「哪条分支写了什么」。
  function scopedRules() {
    const sheet = document.createElement('style')
    sheet.textContent = source.match(/<style scoped>([\s\S]+)<\/style>/)?.[1] ?? ''
    document.head.append(sheet)
    const rules = Array.from(sheet.sheet!.cssRules)
    sheet.remove()
    return rules
  }
  function styleOf(rules: CSSRule[], selector: string) {
    const rule = rules.find((rule): rule is CSSStyleRule =>
      rule instanceof CSSStyleRule && rule.selectorText.replace(/\s/g, '') === selector)
    return rule?.style
  }

  it('正常玻璃态下主视觉卡与明细卡不加描边', () => {
    const base = styleOf(scopedRules(), cards)
    expect(base?.getPropertyValue('border-top-width')).toBe('')
    expect(base?.getPropertyValue('border-color')).toBe('')
  })

  it.each([
    ['无模糊支持', CSSSupportsRule, 'not (backdrop-filter: blur(1px))'],
    ['减少透明', CSSMediaRule, '(prefers-reduced-transparency: reduce)'],
  ] as const)('%s回退态给主视觉卡与明细卡补一圈细描边（R-23）', (_name, ruleType, condition) => {
    const fallback = scopedRules().find((rule): rule is CSSSupportsRule | CSSMediaRule =>
      rule instanceof ruleType && rule.conditionText === condition)
    expect(fallback).toBeDefined()
    // Happy DOM 把 border 简写拆成长效属性存放（border-width / border-style 读数不可靠），只读可靠的三个
    const style = styleOf(Array.from(fallback!.cssRules), cards)
    expect(style?.getPropertyValue('border-top-width')).toBe('1px')
    expect(style?.getPropertyValue('border-top-style')).toBe('solid')
    expect(style?.getPropertyValue('border-color')).toBe('var(--glass-edge)')
  })

  it('动作按钮都是次级按钮，底色变量只在这类按钮自身重绑到面板冷白（R-24）', () => {
    const wrapper = panel(3, 'full', { pollReconciled: true, tagQueue: queue })
    const actions = wrapper.findAll('.station-panel__actions button')
    expect(actions.map(button => button.text())).toEqual(['去配 AI', '看队列', '重试'])
    for (const button of actions) expect(button.classes()).toContain('station-panel__action')

    // 重绑面只有次级按钮这一条规则：不上移到面板根，ghost 行按钮与文字色都不受波及
    const rebound = scopedRules()
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue('--ui-bg') !== '')
    expect(rebound.map(rule => rule.selectorText)).toEqual(['.station-panel__action'])
    expect(rebound[0]!.style.getPropertyValue('--ui-bg')).toBe('var(--panel-paper)')
    expect(rebound[0]!.style.getPropertyValue('--ui-bg-elevated')).toBe('var(--glass-card)')
  })

  it('明细行 ghost 按钮的 hover / 按下只把 --ui-bg-elevated 重绑到下一档冷白（R-25）', () => {
    const wrapper = panel(7, 'full', {
      boards: [board],
      overview: { boards: [radar], date: '2026-12-04', topLanes: null },
    })
    expect(wrapper.findAll('button.station-panel__row-button').length).toBeGreaterThan(0)

    // ghost 静息透明，只重绑 hover / 按下读的那一个变量，不动 --ui-bg（与其他按钮的静息底色解耦）
    const ghost = scopedRules().filter((rule): rule is CSSStyleRule =>
      rule instanceof CSSStyleRule && rule.selectorText === '.station-panel__row-button'
      && rule.style.getPropertyValue('--ui-bg-elevated') !== '')
    expect(ghost).toHaveLength(1)
    // 行卡底色是 --glass-card，hover 取 --panel-paper，白上白才看得出反馈
    expect(ghost[0]!.style.getPropertyValue('--ui-bg-elevated')).toBe('var(--panel-paper)')
    expect(ghost[0]!.style.getPropertyValue('--ui-bg')).toBe('')

    // 重绑面只有这两条元素级规则：不上移到面板根，范围外面板保持原样
    const allRebinds = scopedRules()
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue('--ui-bg-elevated') !== '')
    expect(allRebinds.map(rule => rule.selectorText)).toEqual(['.station-panel__action', '.station-panel__row-button'])
  })
})
