import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import { deriveHomeMap, HOME_AI_CAPABILITY, type StationAlert } from '../composables/deriveHomeMap'
import type { FrameCallback } from '../scene/sceneRuntime'
import { emptyStationPoints, STATION_DEFS } from '../scene/stations'
import HomeBadgesLayer from './HomeBadgesLayer.vue'

it('告警只标在对应站；同站停摆优先，徽章文字仍只展示编号和主名', async () => {
  const alerts: StationAlert[] = [
    { station: 3, kind: 'analysis_paused', level: 'halted', message: '分析已暂停', action: 'view_queue', actionPath: '/settings' },
    { station: 3, kind: 'tag_backlog', level: 'attention', message: '排队 201 篇，在消化', action: 'view_queue', actionPath: '/settings' },
    { station: 1, kind: 'feed_errors_majority', level: 'attention', message: '17 个源报错，超过一半', action: 'view_feeds', actionPath: '/settings' },
  ]
  const wrapper = mount(HomeBadgesLayer, {
    props: {
      scene: { ready: ref(false), onFrame: () => () => {}, getStationScreenPoints: emptyStationPoints },
      control: null, alerts, activeStation: 3,
    },
    global: { components: { AppButton } },
  })
  try {
    const tag = wrapper.get('[data-home-station="3"]')
    const feed = wrapper.get('[data-home-station="1"]')
    expect(tag.attributes('data-level')).toBe('halted')
    expect(tag.attributes('data-active')).toBeDefined()
    expect(feed.attributes('data-level')).toBe('attention')
    expect(wrapper.findAll('[data-level]')).toHaveLength(2)
    expect(wrapper.findAll('[data-home-station]').map(badge => badge.text().replace(/\s/g, '')))
      .toEqual(STATION_DEFS.map(station => `${station.mark}${station.name}`))
    await feed.trigger('click')
    expect(wrapper.emitted('open-station')).toEqual([[1]])
  } finally {
    wrapper.unmount()
  }
})

function mountProjection(alerts: readonly StationAlert[] = [], stageHeight = 600) {
  const dimensions = [
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(stageHeight),
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(90),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30),
  ]
  const control = document.createElement('div')
  Object.defineProperties(control, {
    offsetLeft: { value: 400 }, offsetWidth: { value: 300 },
    offsetTop: { value: 20 }, offsetHeight: { value: 90 },
  })
  let draw: FrameCallback = () => { throw new Error('Scene frame was not subscribed') }
  const wrapper = mount(HomeBadgesLayer, {
    props: {
      scene: {
        ready: ref(false),
        onFrame: (callback) => { draw = callback; return () => {} },
        getStationScreenPoints: emptyStationPoints,
      },
      control, alerts, activeStation: null,
    },
    global: { components: { AppButton } },
  })
  return {
    draw: (...args: Parameters<FrameCallback>) => draw(...args),
    wrapper,
    cleanup: () => {
      wrapper.unmount()
      for (const dimension of dimensions) dimension.mockRestore()
    },
  }
}

it('源小部分报错、终态失败和未到出报点都不打徽章', () => {
  const snapshot: HomeMapSnapshot = {
    now: '2026-12-06T20:00:00+08:00', pollReconciled: true, pollFailed: false, analysisPaused: false, aiHealthy: true,
    aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({
      capability, routeName: 'default', primaryModel: 'm', vendor: 'v', reachable: true,
    })),
    tagQueue: { pending: 0, processing: 0, completedToday: 30, failed: 4 },
    embeddingQueue: null, unreadCount: 0, dataAsOf: null,
    autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '' },
    dailyReportScheduler: {
      status: 'idle', isExecuting: false, scheduleTime: '20:45', scheduleDeadline: '23:30',
      nextRun: null, lastRun: null, lastError: '', lastExecutionTime: null,
    },
    feeds: { total: 31, errors: 6, autoSummaryEnabled: 0, items: [] },
    articles: null, boards: null, overview: null, todayReports: { date: '2026-12-06', reports: [] },
    contentCompletion: null, catalogStatus: null, ingestStats: null, annotationCount: null, boardHitStats: null,
    activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
  }
  const { alerts, notes } = deriveHomeMap(snapshot)
  const { wrapper, cleanup } = mountProjection(alerts)
  try {
    expect(notes.map(note => note.kind)).toEqual(['feed_errors_minor', 'tag_failed', 'report_schedule'])
    expect(wrapper.findAll('[data-level]')).toHaveLength(0)
  } finally {
    cleanup()
  }
})

function unliftedRoof(x: number, y: number) {
  const roof = { x, y, inFrustum: true }
  return { ...roof, roof }
}

type Segment = { from: string; to: string }

function leaderSegments(wrapper: VueWrapper, selector: string): Segment[] {
  const d = wrapper.get(selector).attributes('d') ?? ''
  return d.split('M').filter(Boolean).map((segment) => {
    const [from, to] = segment.split('L') as [string, string]
    return { from: from!, to: to! }
  })
}

/** 徽章盒在测试夹具里固定 90x30，中心 = transform + 半个盒。 */
function badgeCenter(wrapper: VueWrapper, id: number) {
  const transform = wrapper.get<HTMLButtonElement>(`[data-home-station="${id}"]`).element.style.transform
  const match = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0\)/.exec(transform)
  if (!match) throw new Error(`badge ${id} has no transform: ${transform}`)
  return { x: Number(match[1]) + 45, y: Number(match[2]) + 15 }
}

it('普通与告警引线分别连接屋顶，碰撞推开后只移动徽章侧端点', () => {
  const { wrapper, draw, cleanup } = mountProjection([
    { station: 2, kind: 'ingest_stalled', level: 'attention', message: '近 24 小时没有新文章进港', action: 'view_feeds', actionPath: '/settings' },
    { station: 3, kind: 'analysis_paused', level: 'halted', message: '分析已暂停', action: 'view_queue', actionPath: '/settings' },
  ])
  try {
    const points = emptyStationPoints()
    points[1] = unliftedRoof(100, 220)
    points[2] = unliftedRoof(230, 220)
    points[3] = unliftedRoof(500, 300)
    draw(points, { r: 165, phi: 0.32 })
    const normal = wrapper.get('.station-leaders__normal')
    const attention = wrapper.get('.station-leaders__attention')
    const halted = wrapper.get('.station-leaders__halted')
    const badge = wrapper.get<HTMLButtonElement>('[data-home-station="2"]')
    expect(wrapper.get('svg').attributes('aria-hidden')).toBe('true')
    expect(normal.attributes('d')).toBe('M100.0 195.0L100.0 220.0')
    expect(attention.attributes('d')).toBe('M230.0 195.0L230.0 220.0')
    expect(halted.attributes('d')).toBe('M500.0 275.0L500.0 300.0')

    points[1] = unliftedRoof(220, 220)
    draw(points, { r: 165, phi: 0.32 })
    expect(badge.element.style.transform).toBe('translate3d(277.0px, 180.0px, 0)')
    expect(attention.attributes('d')).toBe('M322.0 195.0L230.0 220.0')
  } finally {
    cleanup()
  }
})

it.each([
  { r: 44, phi: 0.32 },
  { r: 165, phi: 0.14 },
])('近景或低仰角不钳贴边，不往屋顶上方推，也不显示视锥外徽章（%o）', (view) => {
  const { wrapper, draw, cleanup } = mountProjection()
  try {
    const points = emptyStationPoints()
    points[1] = unliftedRoof(65, 180)
    points[2] = unliftedRoof(380, 55)
    points[3] = { x: 380, y: -5, inFrustum: false }
    points[4] = { x: 500, y: 590, inFrustum: true }
    draw(points, view)

    const badge = (id: number) => wrapper.get<HTMLButtonElement>(`[data-home-station="${id}"]`)
    expect(badge(1).attributes('data-no-anchor')).toBeUndefined()
    expect(badge(1).element.style.transform).toBe('translate3d(66.0px, 186.0px, 0)')
    expect(badge(2).attributes('data-no-anchor')).toBeUndefined()
    expect(badge(2).element.style.transform).toBe('translate3d(335.0px, 133.0px, 0)')
    expect(badge(3).attributes('data-no-anchor')).toBeDefined()
    expect(badge(4).attributes('data-no-anchor')).toBeDefined()
    expect(wrapper.get('.station-leaders__normal').attributes('d')).toBe('M111.0 201.0L65.0 180.0M380.0 148.0L380.0 55.0')
  } finally {
    cleanup()
  }
})

it('徽章仍按抬升锚点和禁区定位，引线优先墙身点、视锥外退到未抬升屋顶、都不在视锥内不画', () => {
  const { wrapper, draw, cleanup } = mountProjection()
  try {
    const points = emptyStationPoints()
    points[1] = {
      x: 160, y: 240, inFrustum: true,
      roof: { x: 170, y: 280, inFrustum: true }, fallback: { x: 180, y: 300, inFrustum: true },
    }
    points[4] = {
      x: 350, y: -9, inFrustum: false,
      roof: { x: 350, y: -3, inFrustum: false }, fallback: { x: 350, y: 165, inFrustum: true },
    }
    points[6] = {
      x: 680, y: 445, inFrustum: true,
      roof: { x: 680, y: 615, inFrustum: false }, fallback: { x: 680, y: 635, inFrustum: false },
    }
    points[9] = {
      x: 500, y: 81, inFrustum: true,
      roof: { x: 505, y: 95, inFrustum: true }, fallback: { x: 500, y: 100, inFrustum: true },
    }
    points[10] = { x: 610, y: -50, inFrustum: false, fallback: { x: 610, y: -8, inFrustum: false } }
    draw(points, { r: 44, phi: 0.32 })

    const badge = (id: number) => wrapper.get<HTMLButtonElement>(`[data-home-station="${id}"]`)
    for (const id of [1, 4, 6, 9]) expect(badge(id).attributes('data-no-anchor')).toBeUndefined()
    expect(badge(10).attributes('data-no-anchor')).toBeDefined()
    expect(badge(1).element.style.transform).toBe('translate3d(115.0px, 246.0px, 0)')
    expect(badge(6).element.style.transform).toBe('translate3d(635.0px, 451.0px, 0)')
    expect(badge(9).element.style.transform).toBe('translate3d(455.0px, 130.0px, 0)')
    expect(wrapper.get('.station-leaders__normal').attributes('d')).toBe('M160.0 261.0L180.0 300.0M350.0 186.0L350.0 165.0M500.0 145.0L500.0 100.0')
  } finally {
    cleanup()
  }
})

it('引线终点优先用墙身点，抬升锚点与屋顶点都不落到终点', () => {
  const { wrapper, draw, cleanup } = mountProjection()
  try {
    const points = emptyStationPoints()
    points[1] = {
      x: 300, y: 180, inFrustum: true,
      roof: { x: 310, y: 230, inFrustum: true },
      fallback: { x: 320, y: 300, inFrustum: true },
    }
    draw(points, { r: 165, phi: 0.32 })
    const center = badgeCenter(wrapper, 1)
    expect(leaderSegments(wrapper, '.station-leaders__normal')).toEqual([
      { from: `${center.x.toFixed(1)} ${center.y.toFixed(1)}`, to: '320.0 300.0' },
    ])
    const d = wrapper.get('.station-leaders__normal').attributes('d') ?? ''
    expect(d).not.toContain('310.0 230.0')
    expect(d).not.toContain('300.0 180.0')
  } finally {
    cleanup()
  }
})

it('墙身点出视锥时引线退回未抬升屋顶点', () => {
  const { wrapper, draw, cleanup } = mountProjection()
  try {
    const points = emptyStationPoints()
    points[1] = {
      x: 300, y: 180, inFrustum: true,
      roof: { x: 310, y: 230, inFrustum: true },
      fallback: { x: 320, y: 300, inFrustum: false },
    }
    draw(points, { r: 165, phi: 0.32 })
    const center = badgeCenter(wrapper, 1)
    expect(leaderSegments(wrapper, '.station-leaders__normal')).toEqual([
      { from: `${center.x.toFixed(1)} ${center.y.toFixed(1)}`, to: '310.0 230.0' },
    ])
  } finally {
    cleanup()
  }
})

it('墙身点与屋顶点都不在视锥内时不画引线，徽章靠落点归位', () => {
  const { wrapper, draw, cleanup } = mountProjection()
  try {
    const points = emptyStationPoints()
    points[1] = {
      x: 300, y: 180, inFrustum: true,
      roof: { x: 310, y: 230, inFrustum: false },
      fallback: { x: 320, y: 300, inFrustum: false },
    }
    draw(points, { r: 165, phi: 0.32 })
    expect(wrapper.get('[data-home-station="1"]').attributes('data-no-anchor')).toBeUndefined()
    expect(leaderSegments(wrapper, '.station-leaders__normal')).toEqual([])
  } finally {
    cleanup()
  }
})

it.each([208, 52])('地图高度扣掉 %ipx 前景坞后，近景徽章仍留在坞上，引线连到近底部的站身', (dockHeight) => {
  const stageHeight = 800 - dockHeight
  const { wrapper, draw, cleanup } = mountProjection([], stageHeight)
  try {
    const points = emptyStationPoints()
    const y = stageHeight - 15
    points[4] = { x: 350, y: -9, inFrustum: false, fallback: { x: 350, y, inFrustum: true } }
    draw(points, { r: 44, phi: 0.32 })

    const badge = wrapper.get<HTMLButtonElement>('[data-home-station="4"]')
    expect(badge.attributes('data-no-anchor')).toBeUndefined()
    expect(badge.element.style.transform).toBe(`translate3d(305.0px, ${(y - 84).toFixed(1)}px, 0)`)
    expect(wrapper.get('.station-leaders__normal').attributes('d')).toBe(`M350.0 ${(y - 69).toFixed(1)}L350.0 ${y.toFixed(1)}`)
  } finally {
    cleanup()
  }
})

it('回全景控件出现后只挡徽章本体；连续帧不再量控件，移除后恢复原位', async () => {
  const { wrapper, draw, cleanup } = mountProjection()
  const overview = document.createElement('div')
  const measure = vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue(new DOMRect(48, 110, 100, 35))
  try {
    const points = emptyStationPoints()
    points[6] = unliftedRoof(95, 115)
    const view = { r: 44, phi: 0.32 }
    const badge = wrapper.get<HTMLButtonElement>('[data-home-station="6"]')
    draw(points, view)
    expect(badge.element.style.transform).toBe('translate3d(50.0px, 121.0px, 0)')
    await wrapper.setProps({ overview })
    const measured = measure.mock.calls.length
    expect(measured).toBeGreaterThan(0)
    draw(points, view)
    draw(points, view)
    expect(measure).toHaveBeenCalledTimes(measured)
    expect(badge.attributes('data-no-anchor')).toBeUndefined()
    expect(badge.element.style.transform).toBe('translate3d(50.0px, 169.0px, 0)')
    expect(wrapper.get('.station-leaders__normal').attributes('d')).toBe('M95.0 184.0L95.0 115.0')
    await wrapper.setProps({ overview: null })
    draw(points, view)
    expect(badge.element.style.transform).toBe('translate3d(50.0px, 121.0px, 0)')
  } finally {
    cleanup()
  }
})

it('远景移除穿过其它徽章的告警引线，保留徽章与不相交的引线', () => {
  const { wrapper, draw, cleanup } = mountProjection([
    { station: 2, kind: 'ingest_stalled', level: 'attention', message: '近 24 小时没有新文章进港', action: 'view_feeds', actionPath: '/settings' },
  ])
  try {
    const points = emptyStationPoints()
    points[1] = unliftedRoof(95, 255)
    points[2] = { x: 40, y: 240, inFrustum: true, roof: { x: 45, y: 275, inFrustum: true }, fallback: { x: 45, y: 290, inFrustum: true } }
    points[3] = unliftedRoof(600, 300)
    draw(points, { r: 330, phi: 0.32 })
    const badge = wrapper.get<HTMLButtonElement>('[data-home-station="2"]')
    expect(badge.attributes('data-level')).toBe('attention')
    expect(badge.element.style.transform).toBe('translate3d(48.0px, 176.0px, 0)')
    expect(wrapper.get('.station-leaders__attention').attributes('d')).toBe('')
    expect(wrapper.get('.station-leaders__normal').attributes('d')).toBe('M95.0 230.0L95.0 255.0M600.0 275.0L600.0 300.0')
  } finally {
    cleanup()
  }
})

it('远景仍在半径 260 开启编号点，并保留告警和建筑引线', () => {
  const { wrapper, draw, cleanup } = mountProjection([
    { station: 4, kind: 'analysis_paused', level: 'halted', message: '分析已暂停', action: 'view_queue', actionPath: '/settings' },
  ])
  try {
    const points = emptyStationPoints()
    points[4] = { ...unliftedRoof(350, 260), fallback: { x: 350, y: 300, inFrustum: true } }
    draw(points, { r: 259, phi: 0.32 })
    expect(wrapper.attributes('data-distant')).toBeUndefined()
    draw(points, { r: 260, phi: 0.32 })
    expect(wrapper.attributes('data-distant')).toBeDefined()
    expect(wrapper.get('[data-home-station="4"]').attributes('data-level')).toBe('halted')
    expect(wrapper.get('.station-leaders__halted').attributes('d')).toBe('M350.0 235.0L350.0 300.0')
  } finally {
    cleanup()
  }
})
