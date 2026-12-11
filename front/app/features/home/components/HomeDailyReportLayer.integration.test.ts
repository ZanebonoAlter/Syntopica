import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { HomeMapSnapshot } from '~/api'
import HomePage from '~/pages/index.vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppPageShell from '~/components/ui/AppPageShell.vue'
import HomeStationPanel from './HomeStationPanel.vue'
import HomeDailyReportLayer from './HomeDailyReportLayer.vue'
import { deriveHomeMap } from '../composables/deriveHomeMap'

const { getOverview, getBoardDailyReports, getTodayReports, push, replace, navigateTo } = vi.hoisted(() => ({
  getOverview: vi.fn(), getBoardDailyReports: vi.fn(), getTodayReports: vi.fn(),
  push: vi.fn(), replace: vi.fn(), navigateTo: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push, replace }) }))
vi.mock('~/api/semanticBoards', () => ({ useBoardRadarApi: () => ({ getOverview }) }))
vi.mock('~/api/dailyReports', () => ({ useDailyReportsApi: () => ({ getBoardDailyReports, getTodayReports }) }))
vi.mock('~/composables/useTheme', async () => {
  const { ref } = await import('vue')
  return { useTheme: () => ({ theme: ref('dark') }) }
})
vi.mock('~/composables/useMediaQuery', async () => {
  const { ref } = await import('vue')
  return { useIsNarrowViewport: () => ref(false) }
})
vi.mock('./HomeMap.vue', () => ({ default: { name: 'HomeMap', template: '<div />' } }))
vi.mock('./HomeReadingLayer.vue', () => ({ default: { template: '<div data-testid="reading-layer" />' } }))
vi.mock('~/components/ui/ThemeToggle.vue', () => ({ default: { template: '<span />' } }))
vi.mock('~/features/tags/components/daily-report/DailyReportDeskShell.vue', () => ({
  default: {
    name: 'DailyReportDeskShell', props: { boardId: Number, date: String, embedded: Boolean },
    emits: ['navigate', 'close', 'openLane', 'dismiss'],
    template: '<div><slot name="actions" /></div>',
  },
}))

const snapshot: HomeMapSnapshot = {
  now: null, autoRefreshScheduler: null,
  pollReconciled: false, pollFailed: false, analysisPaused: false, aiHealthy: true, aiHealthRoutes: [],
  tagQueue: null, embeddingQueue: null, unreadCount: 0, dailyReportScheduler: null, dataAsOf: null,
  feeds: null, articles: null, boards: null, todayReports: null, contentCompletion: null,
  catalogStatus: null, ingestStats: null, annotationCount: null, boardHitStats: null,
  activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
  overview: { date: '2026-12-05', topLanes: null, boards: [{
    boardId: '12', label: '技术', tagCount: 0, reportDate: '2026-12-03', reportTitle: '芯片头条',
    reportArticleCount: null, reportEventCount: null, attention: 18, todayClues: null, last3Clues: null,
    prev3Clues: null, heatRuleVersion: '', clueDays: null, dataDelayed: true, dataUnavailable: false, lanes: [],
  }] },
}
const homeMapStub = {
  props: ['overlayActive', 'controlTheme'],
  emits: ['openDailyReport', 'openReading'],
  components: { HomeStationPanel },
  setup: () => ({ snapshot, derived: deriveHomeMap(snapshot), map: document.createElement('div'), scene: { onFrame: () => () => {} } }),
  template: `<section :data-theme="controlTheme">
    <button data-home-station="8">日报社</button>
    <button data-home-target="articles" @click="$emit('openReading', {})">文章</button>
    <HomeStationPanel v-if="!overlayActive" :station="8" mode="full" :snapshot="snapshot" :derived="derived"
      :map="map" :scene="scene" @open-daily-report="$emit('openDailyReport', $event)" />
    <slot name="reading-layer" /><slot name="daily-report-layer" />
  </section>`,
}
const desk = { name: 'DailyReportDeskShell' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('navigateTo', navigateTo)
})
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

describe('首页日报层', () => {
  it('从日报社头条定位该板该期，换板换期不改路由，关闭回到触发站', async () => {
    const page = mount(HomePage, {
      attachTo: document.body,
      global: { stubs: { HomeMap: homeMapStub }, components: { AppButton, AppPageShell } },
    })
    const trigger = page.get<HTMLButtonElement>('[data-home-station="8"]')
    trigger.element.focus()
    const action = page.findAll('button').find(button => button.text().includes('芯片头条'))!
    await action.trigger('click')
    await flushPromises()
    const reader = page.getComponent(desk)
    expect(reader.props()).toMatchObject({ boardId: 12, date: '2026-12-03', embedded: true })
    expect(getOverview).not.toHaveBeenCalled()
    expect(page.find('[data-testid="reading-layer"]').exists()).toBe(false)
    expect(page.get('section').attributes('data-theme')).toBe('dark')
    expect(page.text()).not.toContain('精简日报阅读台')
    for (const target of [{ boardId: 13, date: '2026-12-03' }, { boardId: 13, date: '2026-12-02' }, { boardId: 13, date: '2026-12-04' }]) {
      reader.vm.$emit('navigate', target)
      await flushPromises()
      expect(reader.props()).toMatchObject(target)
    }
    expect(push).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
    await reader.get('button').trigger('click')
    await flushPromises()
    expect(page.findComponent(desk).exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
    // 控制条主题始终跟产品主题，关闭阅读层也不回退到固定的 map 浅色。
    expect(page.get('section').attributes('data-theme')).toBe('dark')
  })

  it('无定位时使用最大日报日期，并按返回顺序取该期第一板', async () => {
    getOverview.mockResolvedValue({ success: true, data: { boards: [
      { boardId: '7', reportDate: '2026-12-03' }, { boardId: '8', reportDate: '2026-12-04' },
      { boardId: '9', reportDate: '2026-12-04' },
    ] } })
    const layer = mount(HomeDailyReportLayer, { props: { target: {} } })
    await flushPromises()
    expect(layer.getComponent(desk).props()).toMatchObject({ boardId: 8, date: '2026-12-04' })
  })

  it('只给版块或给了非法日期时回查该板最近一期', async () => {
    getBoardDailyReports.mockResolvedValue({ success: true, data: { reports: [{ period_date: '2026-12-03T00:00:00Z' }] } })
    const layer = mount(HomeDailyReportLayer, { props: { target: { boardId: 7 } } })
    await flushPromises()
    expect(getBoardDailyReports).toHaveBeenCalledWith(7, { days: 90 })
    expect(layer.getComponent(desk).props()).toMatchObject({ boardId: 7, date: '2026-12-03' })
    await layer.setProps({ target: { boardId: 7, date: '2026-02-31' } })
    await flushPromises()
    expect(getBoardDailyReports).toHaveBeenCalledTimes(2)
  })

  it('只给日期时保留该期，选择当天第一个出报版块', async () => {
    getTodayReports.mockResolvedValue({ success: true, data: { reports: [{ semantic_board_id: 8 }] } })
    const layer = mount(HomeDailyReportLayer, { props: { target: { date: '2026-12-04' } } })
    await flushPromises()
    expect(getTodayReports).toHaveBeenCalledWith('2026-12-04')
    expect(layer.getComponent(desk).props()).toMatchObject({ boardId: 8, date: '2026-12-04' })
  })

  it('等待日报时 Esc 关闭；有日报时仅矩阵入口真跳转', async () => {
    getOverview.mockResolvedValue({ success: true, data: { boards: [] } })
    const layer = mount(HomeDailyReportLayer, { props: { target: {} } })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(layer.emitted('close')).toHaveLength(1)
    expect(push).not.toHaveBeenCalled()
    await layer.setProps({ target: { boardId: 12, date: '2026-12-03' } })
    await flushPromises()
    layer.getComponent(desk).vm.$emit('dismiss')
    expect(layer.emitted('close')).toHaveLength(2)
    expect(push).not.toHaveBeenCalled()
    layer.getComponent(desk).vm.$emit('openLane', 88)
    expect(layer.emitted('close')).toHaveLength(3)
    expect(push).toHaveBeenCalledWith({ path: '/tags/12', query: { lane: '88' } })
  })
})
