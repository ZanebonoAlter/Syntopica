import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import * as T from 'three'
import type { HomeMapSnapshot } from '~/api'
import type { PollSample } from '~/composables/usePollBundle'
import { FLOWS } from './city'
import { GeoKit } from './geometry'
import { applyThroughput, createDynamics } from './movers'
import type { DynamicsInputs } from './movers'
import { emptyStationPoints } from './stations'
import { station03 } from './stationsHarbor'
import { station06 } from './stationTower'
import { station07 } from './stationHall'
import { station08, station09, station10 } from './stationsTown'
import { useHomeScene } from './useHomeScene'

const mocks = vi.hoisted(() => ({ buildCity: vi.fn() }))
vi.mock('./buildCity', () => ({ buildCity: mocks.buildCity }))
vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  return { usePreferredReducedMotion: () => ref('no-preference') }
})
vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof T>(),
  WebGLRenderer: class {
    render() {}
    setDrawingBufferSize() {}
    dispose() {}
    forceContextLoss() {}
  },
}))

function makeMovers() {
  const kit = new GeoKit(T, new T.Scene())
  const inputs: DynamicsInputs = {
    lighthouse: new T.Vector3(), tagLine: station03(kit), tower: station06(kit), hall: station07(kit),
    report: station08(kit), discovery: station09(kit), reader: station10(kit), smoke: [], clouds: [],
  }
  return createDynamics(kit, inputs)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('车流吞吐示意', () => {
  it('积压上升时两段料环都变密、变慢，并沿用原管道与相位', () => {
    const movers = makeMovers()
    applyThroughput(movers, { tagQueue: { pending: 0 }, embeddingQueue: { pending: 0 } })
    movers.anim = 19
    const changed = movers.rings.filter(r => r.f === FLOWS[0] || r.f === FLOWS[1])
    const phases = changed.map(r => movers.anim * r.cyclesPerSecond + r.ph)
    expect(changed.map(r => r.cyclesPerSecond)).toEqual([1 / 7, 1 / 7])

    applyThroughput(movers, { tagQueue: { pending: 300 }, embeddingQueue: { pending: 600 } })

    expect(movers.rings.map(r => r.f)).toEqual([FLOWS[0], FLOWS[0], FLOWS[1], FLOWS[1], FLOWS[2], FLOWS[2]])
    expect(changed.map(r => r.cyclesPerSecond)).toEqual([0.5 / 7, 0.5 / 7])
    changed.forEach((r, i) => expect(movers.anim * r.cyclesPerSecond + r.ph).toBeCloseTo(phases[i]!))
  })

  it('缺失的队列与入库段不改动上一次密度和速度', () => {
    const movers = makeMovers()
    applyThroughput(movers, { tagQueue: { pending: 200 }, embeddingQueue: { pending: 200 }, ingestStats: { total: 0 } })
    const { rings, ships } = movers
    const rates = rings.map(r => r.cyclesPerSecond)
    expect(ships).toHaveLength(2)

    applyThroughput(movers, { tagQueue: null, embeddingQueue: null, ingestStats: null })
    expect(movers.rings).toBe(rings)
    expect(movers.rings.map(r => r.cyclesPerSecond)).toEqual(rates)
    expect(movers.ships).toBe(ships)

    applyThroughput(movers, { tagQueue: { pending: 0 }, ingestStats: { total: 500 } })
    expect(movers.rings.filter(r => r.f === FLOWS[0])).toHaveLength(1)
    const embedding = movers.rings.filter(r => r.f === FLOWS[1])
    expect(embedding).toHaveLength(2)
    expect(embedding.map(r => r.cyclesPerSecond)).toEqual([rates[2], rates[3]])
    expect(movers.ships).toHaveLength(3)
  })

  it('收到 poll 才采样；正常渲染多帧不重新读取或映射快照', async () => {
    const movers = makeMovers()
    const animate = vi.fn()
    mocks.buildCity.mockReturnValue({
      dynamics: movers, camera: {}, orbit: {}, animate, applyHour: vi.fn(),
      updateCamera: () => {}, setAspect: () => {}, projectStations: emptyStationPoints, dispose: () => {},
    })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({}) as WebGL2RenderingContext)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const poll = ref<PollSample | null>(null)
    const snapshot = ref<HomeMapSnapshot>({
      pollReconciled: true, pollFailed: false, analysisPaused: false, aiHealthy: true, aiHealthRoutes: [],
      tagQueue: { pending: 300, processing: 0, completedToday: 0, failed: 0 },
      embeddingQueue: null, unreadCount: 0, dailyReportScheduler: null, autoRefreshScheduler: null,
      dataAsOf: null, now: null, feeds: null, articles: null, boards: null, overview: null,
      todayReports: null, contentCompletion: null, catalogStatus: null, ingestStats: null, annotationCount: null,
      boardHitStats: null, activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
    })
    const readSnapshot = vi.fn(() => snapshot.value)
    const setDensity = vi.spyOn(movers, 'setDensity')
    const setSpeed = vi.spyOn(movers, 'setSpeed')
    const host = document.createElement('div')
    Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
    const scope = effectScope()
    const scene = scope.run(() => useHomeScene(ref(host), true, { flow: { poll, ingest: ref(null), readSnapshot } }))!
    try {
      await vi.dynamicImportSettled()
      expect(scene.ready.value).toBe(true)
      expect(readSnapshot).not.toHaveBeenCalled()
      poll.value = {
        receivedAt: 1, hasSchedulers: false, hasAnalysisState: false, hasHealthRoutes: false,
        hasTagCompletedToday: true, hasEmbeddingCompletedToday: false, hasBothQueueLoads: false,
      }
      await nextTick()
      expect(readSnapshot).toHaveBeenCalledTimes(1)
      expect(setDensity).toHaveBeenCalledExactlyOnceWith('trunk-tag', 1)
      expect(setSpeed).toHaveBeenCalledExactlyOnceWith('trunk-tag', 0.5)

      snapshot.value.tagQueue!.pending = 0
      await nextTick()
      for (let i = 0; i < 4; i++) vi.advanceTimersToNextFrame()
      expect(animate.mock.calls.length).toBeGreaterThanOrEqual(4)
      expect(readSnapshot).toHaveBeenCalledTimes(1)
      expect(setDensity).toHaveBeenCalledTimes(1)
      expect(setSpeed).toHaveBeenCalledTimes(1)
    } finally {
      scope.stop()
    }
  })
})
