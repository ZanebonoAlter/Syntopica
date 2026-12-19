import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HomeMapSnapshot } from '~/api'
import { SETTINGS_PATH_FEEDS } from '../composables/deriveHomeMap'
import HomeDockArticles from './HomeDockArticles.vue'

vi.mock('@iconify/vue', () => ({ Icon: { props: ['icon'], template: '<span />' } }))
const resize = vi.hoisted(() => ({ width: 288 }))
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vueuse/core')>()),
  useResizeObserver: (_target: unknown, cb: (entries: { contentRect: { width: number } }[]) => void) => {
    cb([{ contentRect: { width: resize.width } }])
  },
}))

const tooltipStub = {
  props: ['content', 'delay', 'multiline', 'placement'],
  template: '<span class="tooltip-host"><slot /></span>',
}

const base: HomeMapSnapshot = {
  now: null,
  pollReconciled: false,
  pollFailed: false,
  analysisPaused: false,
  aiHealthy: true,
  aiHealthRoutes: [],
  tagQueue: null,
  embeddingQueue: null,
  unreadCount: 0,
  dailyReportScheduler: null,
  autoRefreshScheduler: null,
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
}

function makeFeeds(total: number, errors = 0): NonNullable<HomeMapSnapshot['feeds']> {
  return {
    total, errors, autoSummaryEnabled: 4,
    items: Array.from({ length: total }, (_, i) => ({
      id: String(i + 1), title: `信源 ${i + 1}`, categoryId: '1',
      icon: `https://example.test/${i + 1}.png`, refreshStatus: i < errors ? 'error' : 'success',
      lastRefreshAt: '2026-12-06T20:24:00+08:00', refreshError: i < errors ? `刷新超时 ${i + 1}` : undefined,
      articleSummaryEnabled: true, completionOnRefresh: false,
    })),
  }
}

function mountArticles(snapshot: HomeMapSnapshot, props: { failed?: boolean } = {}) {
  return mount(HomeDockArticles, {
    attachTo: document.body,
    props: { snapshot, ...props },
    global: { stubs: { AppTooltip: tooltipStub } },
  })
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  resize.width = 288
})

describe('首页前景坞 ① 格图标墙', () => {
  it('正常源瓦片是可点按钮，点一下按源发 open-reading', async () => {
    const wrapper = mountArticles({ ...base, feeds: makeFeeds(4) })
    const visual = wrapper.get('[role="group"]')
    expect(visual.attributes('aria-label')).toBe('4 个源，0 个报错')
    const tiles = visual.findAll('button.dock-source-tile')
    expect(tiles.map(tile => tile.attributes('aria-label'))).toEqual(['信源 1', '信源 2', '信源 3', '信源 4'])
    expect(tiles.map(tile => tile.attributes('data-feed'))).toEqual(['1', '2', '3', '4'])
    expect(tiles.every(tile => tile.attributes('type') === 'button' && tile.attributes('disabled') === undefined)).toBe(true)
    await tiles[1]!.trigger('click')
    expect(wrapper.emitted('open-reading')).toEqual([[{ feedId: '2' }]])
  })

  it('报错源收进待修托盘不可点，溢出块不进 tab 序列；报错结论仍去设置页', async () => {
    const wrapper = mountArticles({ ...base, feeds: makeFeeds(31, 6) })
    const visual = wrapper.get('[role="group"]')
    expect(visual.attributes('aria-label')).toBe('31 个源，6 个报错')
    expect(visual.findAll('.dock-source-grid .dock-source-tile')).toHaveLength(14)
    const trayTiles = visual.findAll('.dock-pending-tray .dock-source-tile')
    expect(trayTiles).toHaveLength(6)
    expect([...trayTiles, visual.get('.dock-source-overflow')].filter(el => el.element.matches('button, a, [tabindex]')))
      .toHaveLength(0)
    expect(visual.get('.dock-source-overflow').text()).toBe('+11')
    const link = wrapper.findAll('button').find(button => button.text() === '6 个源报错')!
    await link.trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([[SETTINGS_PATH_FEEDS]])
  })

  it('读取失败期间瓦片 disabled，点了也不发 open-reading', async () => {
    const wrapper = mountArticles({ ...base, feeds: makeFeeds(4) }, { failed: true })
    const tiles = wrapper.findAll('button.dock-source-tile')
    expect(tiles).toHaveLength(4)
    for (const tile of tiles) expect(tile.attributes('disabled')).toBeDefined()
    await tiles[0]!.trigger('click')
    expect(wrapper.emitted('open-reading')).toBeUndefined()
  })
})
