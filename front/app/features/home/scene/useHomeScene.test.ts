import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import * as T from 'three'
import type { HomeMapSnapshot } from '~/api'
import type { PollSample } from '~/composables/usePollBundle'
import type { HomeStageId } from '../composables/deriveHomeMap'
import type { HomeIngestSample } from '../composables/useHomeMapData'
import { animateDynamics } from './animate'
import { FLOWS } from './flowSemantics'
import { GeoKit } from './geometry'
import { createDynamics } from './movers'
import { emptyStationPoints, type HaltStationId } from './stations'
import { station03 } from './stationsHarbor'
import { station07 } from './stationHall'
import { station06 } from './stationTower'
import { station08, station09, station10 } from './stationsTown'
import { useHomeScene, type HomeSceneOptions } from './useHomeScene'

const mocks = vi.hoisted(() => ({
  buildCity: vi.fn(),
  render: vi.fn(),
  animate: vi.fn(),
  applyHour: vi.fn(),
  setDrawingBufferSize: vi.fn(),
  dispose: vi.fn(),
  setSpaceHotkey: vi.fn(),
  reduced: 'no-preference',
}))

vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  return { usePreferredReducedMotion: () => ref(mocks.reduced) }
})
vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof T>(),
  WebGLRenderer: class {
    render = mocks.render
    setDrawingBufferSize = mocks.setDrawingBufferSize
    dispose = mocks.dispose
    forceContextLoss() {}
  },
}))
vi.mock('./buildCity', () => ({
  buildCity: mocks.buildCity,
}))
vi.mock('./sceneRuntime', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sceneRuntime')>()
  return {
    ...real,
    createSceneRuntime: (...args: Parameters<typeof real.createSceneRuntime>) => {
      const runtime = real.createSceneRuntime(...args)
      const setSpaceHotkey = runtime.setSpaceHotkey
      runtime.setSpaceHotkey = (enabled) => {
        mocks.setSpaceHotkey(enabled)
        setSpaceHotkey(enabled)
      }
      return runtime
    },
  }
})

const hiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden')
const scopes: ReturnType<typeof effectScope>[] = []
const at = (hour: number) => new Date(2026, 11, 5, hour).getTime()

function changeVisibility(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

function makeScene(initiallyMounted = true, flow?: HomeSceneOptions['flow']) {
  const host = document.createElement('div')
  Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  const container = ref<HTMLElement | null>(initiallyMounted ? host : null)
  const enabled = ref(true)
  const hotkey = ref(true)
  const scope = effectScope()
  scopes.push(scope)
  const scene = scope.run(() => useHomeScene(container, enabled, { spaceHotkey: hotkey, flow }))!
  return { container, enabled, host, hotkey, scene }
}

async function settleScene() {
  await nextTick()
  await vi.dynamicImportSettled()
}

const queue = (pending: number, completedToday: number) => ({ pending, completedToday, failed: 0, processing: 0 })

async function makeFlowScene() {
  const world = new T.Scene()
  const kit = new GeoKit(T, world)
  const d = createDynamics(kit, {
    lighthouse: new T.Vector3(), tagLine: station03(kit), tower: station06(kit), hall: station07(kit),
    report: station08(kit), discovery: station09(kit), reader: station10(kit), smoke: [], clouds: [],
  })
  const tint = new T.Color(0xffffff)
  mocks.buildCity.mockReturnValue({
    dynamics: d, camera: {}, orbit: {}, animate: (dt: number) => animateDynamics(d, dt, 0, tint), applyHour: vi.fn(),
    setStationHalt: (station: HaltStationId, halted: boolean) => { d.motion[station].halted = halted },
    updateCamera: () => {}, setAspect: () => {}, projectStations: emptyStationPoints, dispose: () => kit.dispose(),
  })
  const snapshot = ref<HomeMapSnapshot>({
    pollReconciled: true, pollFailed: false, analysisPaused: false, aiHealthy: true, aiHealthRoutes: [],
    tagQueue: queue(300, 10), embeddingQueue: queue(300, 20), ingestStats: { total: 500, hours: 24, feeds: [] },
    unreadCount: 0, dailyReportScheduler: null, autoRefreshScheduler: null,
    dataAsOf: null, now: '2026-12-05T19:00:00+08:00', feeds: null, articles: null, boards: null, overview: null,
    todayReports: null, contentCompletion: null, catalogStatus: null, annotationCount: null,
    boardHitStats: null, activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
  })
  const poll = ref<PollSample | null>(null)
  const ingest = ref<HomeIngestSample | null>(null)
  const stageCut = ref<HomeStageId | null>(null)
  const { scene } = makeScene(true, { poll, ingest, stageCut, readSnapshot: () => snapshot.value })
  await settleScene()
  expect(scene.ready.value).toBe(true)
  const tick = async (receivedAt: number, data: Partial<HomeMapSnapshot> = {}, flags: Partial<PollSample> = {}) => {
    snapshot.value = { ...snapshot.value, ...data }
    poll.value = {
      receivedAt, hasSchedulers: true, hasAnalysisState: true, hasHealthRoutes: true,
      hasTagCompletedToday: true, hasEmbeddingCompletedToday: true, hasBothQueueLoads: true, ...flags,
    }
    await nextTick()
  }
  const mark = (id: string) => world.getObjectByName(`flow-stale:${id}`) as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> | undefined
  const ship = d.shipBodies[0]!
  const truck = d.trucks[0]!
  const tag = d.rings.find(r => r.f.segment === 'trunk-tag')!
  const selfFeed = d.rings.find(r => r.f.segment === 'furnace-feed')!
  const embedding = d.rings.find(r => r.f.segment === 'trunk-embedding')!
  const rates = () => [ship.cyclesPerSecond * 54, truck.cyclesPerSecond * 26, tag.cyclesPerSecond * 7,
    selfFeed.cyclesPerSecond * 7, embedding.cyclesPerSecond * 7]
  const expectRates = (expected: number[]) => rates().forEach((rate, i) => expect(rate).toBeCloseTo(expected[i]!, 10))
  return { d, snapshot, poll, ingest, stageCut, mark, tick, rates, expectRates, truck, tag, embedding }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.reduced = 'no-preference'
  mocks.buildCity.mockReturnValue({
    camera: {}, orbit: {}, animate: mocks.animate, applyHour: mocks.applyHour,
    updateCamera: () => {}, setAspect: () => {}, projectStations: emptyStationPoints, dispose: () => {},
  })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({}) as WebGL2RenderingContext)
  vi.spyOn(Date, 'now').mockReturnValue(at(15))
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  changeVisibility(false)
})

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  if (hiddenDescriptor) Object.defineProperty(document, 'hidden', hiddenDescriptor)
  else Reflect.deleteProperty(document, 'hidden')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('首页场景订阅生命周期', () => {
  it('boot 前订阅后取消，不再接收下一帧的回调', async () => {
    const { host, container, scene } = makeScene(false)
    const frame = vi.fn()
    const offFrame = scene.onFrame(frame)
    container.value = host
    await settleScene()
    vi.advanceTimersToNextFrame()
    expect(frame).toHaveBeenCalledTimes(1)
    offFrame()
    vi.advanceTimersToNextFrame()
    expect(frame).toHaveBeenCalledTimes(1)
  })

  it('容器卸载即停掉运行时 watcher，重挂后不积累旧回调', async () => {
    const { host, container, hotkey } = makeScene()
    await settleScene()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledExactlyOnceWith(true)

    container.value = null
    await nextTick()
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
    hotkey.value = false
    await nextTick()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(1)

    container.value = host
    await settleScene()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(2)
    expect(mocks.setSpaceHotkey).toHaveBeenLastCalledWith(false)
    hotkey.value = true
    await nextTick()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(3)
  })
})

describe('首页场景送料', () => {
  it.each([
    ['分析暂停', { analysisPaused: true }, ['port-road', 'trunk-tag', 'furnace-feed', 'trunk-embedding']],
    ['发现不可达', { aiHealthRoutes: [{ capability: 'feed_discovery', reachable: false, routeName: 'default', primaryModel: '', vendor: '' }] }, ['reflux', 'reader-path']],
  ] as const)('只清与停机站相邻的路段：%s（无 stageCut）', async (_, data, hidden) => {
    const { d, tick } = await makeFlowScene()
    d.setDensity('paper', 1)
    const roots = {
      harbor: d.ships, 'port-road': d.trucks.map(t => t.g),
      'trunk-tag': d.rings.filter(r => r.f.segment === 'trunk-tag').map(r => r.m),
      'furnace-feed': d.rings.filter(r => r.f.segment === 'furnace-feed').map(r => r.m),
      'trunk-embedding': d.rings.filter(r => r.f.segment === 'trunk-embedding').map(r => r.m),
      'board-cable': d.cabins.filter(c => c.f.segment === 'board-cable').map(c => c.g),
      'report-cable': d.cabins.filter(c => c.f.segment === 'report-cable').map(c => c.g),
      paper: [d.paperTruck.g], reflux: d.backTokens.map(t => t.m), 'reader-path': d.walkers, 'search-branch': [d.searchBranch.cargo],
    }
    const cleared = new Set<string>(hidden)
    await tick(30_000, 'aiHealthRoutes' in data ? { aiHealthRoutes: [...data.aiHealthRoutes] } : data)
    for (const [id, objects] of Object.entries(roots)) {
      expect(objects.filter(o => o.visible), id).toHaveLength(cleared.has(id) ? 0 : objects.length)
    }
  })

  it('poll 失败保留 mover 数与周期，只给对应驱动显示静止色带', async () => {
    const { d, tick, snapshot, poll, ingest, rates, expectRates, mark, embedding } = await makeFlowScene()
    ingest.value = { cycle: 30_000, observedAt: 30_000, total: 0 }
    await tick(30_000, { tagQueue: queue(0, 10), embeddingQueue: queue(0, 20), ingestStats: { total: 0, hours: 24, feeds: [] } })
    ingest.value = { cycle: 60_000, observedAt: 60_000, total: 6 }
    await tick(60_000, { tagQueue: queue(0, 16), embeddingQueue: queue(0, 26), ingestStats: { total: 6, hours: 24, feeds: [] } })
    const counts = () => [d.ships.length, d.trucks.filter(t => t.g.visible).length,
      ...(['trunk-tag', 'furnace-feed', 'trunk-embedding'] as const).map(segment => d.rings.filter(r => r.f.segment === segment && r.m.visible).length)]
    const beforeCounts = counts(), beforeRates = rates()
    expect(beforeCounts).toEqual([1, 2, 1, 1, 1])
    expectRates([1.25, 1.25, 1.25, 1.25, 1.25])
    const band = mark('trunk-embedding')!
    expect(band.visible).toBe(false)

    snapshot.value = { ...snapshot.value, pollFailed: true, tagQueue: queue(300, 300), embeddingQueue: queue(300, 300) }
    poll.value = null
    await nextTick()
    expect(counts()).toEqual(beforeCounts)
    expect(rates()).toEqual(beforeRates)
    for (const id of ['port-road', 'trunk-tag', 'furnace-feed', 'trunk-embedding']) expect(mark(id)?.visible, id).toBe(true)
    expect(mark('harbor')?.visible).toBe(false) // 入库有单独的过期信号。
    for (const flow of FLOWS.filter(f => f.driver === null)) expect(mark(flow.id)?.visible ?? false, flow.id).toBe(false)

    snapshot.value.stale = { ingestStats: true }
    ingest.value = null
    await nextTick()
    expect(mark('harbor')?.visible).toBe(true)
    expect(counts()).toEqual(beforeCounts)
    expect(rates()).toEqual(beforeRates)
    expect(band.material.color.getHexString()).toBe('6f86ad')
    const transform = band.matrix.toArray()
    const vertices = band.geometry.getAttribute('position').array.slice()
    expect(vertices.length).toBeGreaterThan(0)
    const before = embedding.m.position.clone()
    for (let i = 0; i < 4; i++) vi.advanceTimersToNextFrame()
    band.updateMatrix()
    expect(band.matrix.toArray()).toEqual(transform)
    expect(band.geometry.getAttribute('position').array).toEqual(vertices)
    expect(embedding.m.position.distanceTo(before)).toBeGreaterThan(0.01)
    await tick(90_000, { pollFailed: false, stale: {} })
    expect(band.visible).toBe(false)
    expect(mark('harbor')?.visible).toBe(false)
  })

  it('失败时保留已确认的 stageCut 与站点停机，两种门控都优先于过期', async () => {
    const { tick, tag, truck, stageCut, poll, snapshot, mark } = await makeFlowScene()
    stageCut.value = 2
    await tick(30_000)
    expect(tag.m.visible).toBe(false)
    expect(truck.g.visible).toBe(true)
    poll.value = null
    stageCut.value = null // HomeMap 在轮询失败时不产出新 cut。
    snapshot.value.pollFailed = true
    await nextTick()
    expect(tag.m.visible).toBe(false)
    expect(mark('trunk-tag')?.visible).toBe(false)
    expect(mark('port-road')?.visible).toBe(true)

    await tick(60_000, { pollFailed: false, analysisPaused: true })
    expect(truck.g.visible).toBe(false)
    poll.value = null
    snapshot.value = { ...snapshot.value, pollFailed: true, analysisPaused: false }
    await nextTick()
    expect(truck.g.visible).toBe(false)
    expect(mark('port-road')?.visible).toBe(false)
  })

  it('打标积压不借完成数与向量队列的可信位，缺可选项仍更新货车密度并保速', async () => {
    const { tick, d, truck } = await makeFlowScene()
    await tick(20_000, { tagQueue: queue(0, 0), embeddingQueue: null }, {
      hasTagCompletedToday: false, hasEmbeddingCompletedToday: false, hasBothQueueLoads: false,
    })
    expect(d.trucks.filter(({ g }) => g.visible)).toHaveLength(2)
    const baseRate = truck.cyclesPerSecond
    await tick(40_000, { tagQueue: queue(300, 0), embeddingQueue: null }, {
      hasTagCompletedToday: false, hasEmbeddingCompletedToday: false, hasBothQueueLoads: false,
    })
    expect(d.trucks.filter(({ g }) => g.visible)).toHaveLength(3)
    expect(truck.cyclesPerSecond).toBe(baseRate)
  })

  it('入库、打标、向量各用自己的两次采样，空 pulse 不改上次倍率', async () => {
    const { d, tick, rates, expectRates, ingest } = await makeFlowScene()
    ingest.value = { cycle: 30_000, observedAt: 30_000, total: 10 }
    await tick(30_000)
    expectRates([1, 1, 1, 1, 1])
    await tick(60_000, { tagQueue: queue(300, 22), embeddingQueue: null }, { hasEmbeddingCompletedToday: false, hasBothQueueLoads: false })
    expectRates([1, 1.5, 1.5, 1.5, 1])
    await tick(90_000, { embeddingQueue: queue(300, 20) }, { hasTagCompletedToday: false })
    expectRates([1, 1.5, 1.5, 1.5, 1])
    await tick(120_000, { embeddingQueue: queue(300, 26) }, { hasTagCompletedToday: false })
    expectRates([1, 1.5, 1.5, 1.5, 1.25])
    ingest.value = { cycle: 120_000, observedAt: 120_000, total: 37 }
    await nextTick()
    expectRates([1.375, 1.5, 1.5, 1.5, 1.25])
    const beforeMissing = rates()
    await tick(150_000, { embeddingQueue: null }, { hasTagCompletedToday: false, hasEmbeddingCompletedToday: false, hasBothQueueLoads: false })
    expect(rates()).toEqual(beforeMissing)
    expect(d.paperTruck.cyclesPerSecond).toBe(1 / 30)
  })
})

describe('首页场景渲染恢复', () => {
  it('暂停时钟只在首帧和 seek 时应用昼夜，连续帧不写材质', async () => {
    const { scene } = makeScene()
    await settleScene()
    scene.togglePlay()
    expect(scene.playing.value).toBe(false)
    vi.advanceTimersToNextFrame()
    expect(mocks.applyHour).toHaveBeenCalledTimes(1)
    mocks.applyHour.mockClear()
    vi.advanceTimersToNextFrame()
    expect(mocks.applyHour).not.toHaveBeenCalled()
    scene.setHour(18)
    await nextTick()
    vi.advanceTimersToNextFrame()
    expect(mocks.applyHour).toHaveBeenCalledTimes(1)
    expect(mocks.applyHour).toHaveBeenLastCalledWith(18)
    mocks.applyHour.mockClear()
    vi.advanceTimersToNextFrame()
    expect(mocks.applyHour).not.toHaveBeenCalled()
  })

  it('切回标签页后继续渲染，实时钟直接跳到当前时刻', async () => {
    const { scene } = makeScene()
    await settleScene()
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(1)
    changeVisibility(true)
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(1)
    vi.mocked(Date.now).mockReturnValue(at(16))
    changeVisibility(false)
    changeVisibility(false)
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(2)
    expect(scene.hour.value).toBe(16)
  })

  it('用户暂停播放后切回仍停在原时刻，小车也不恢复移动', async () => {
    const { scene } = makeScene()
    await settleScene()
    vi.advanceTimersToNextFrame()
    expect(mocks.animate).toHaveBeenCalledTimes(1)
    scene.togglePlay()
    changeVisibility(true)
    vi.mocked(Date.now).mockReturnValue(at(16))
    changeVisibility(false)
    vi.advanceTimersToNextFrame()
    expect(scene.playing.value).toBe(false)
    expect(scene.hour.value).toBe(15)
    expect(mocks.animate).toHaveBeenCalledTimes(1)
  })

  it('地图停用后切回标签页也不重启渲染', async () => {
    const { enabled } = makeScene()
    await settleScene()
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(1)
    enabled.value = false
    await nextTick()
    changeVisibility(true)
    changeVisibility(false)
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(1)
    enabled.value = true
    await nextTick()
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(2)
  })

  it('上下文丢失停帧，恢复时重设尺寸和天色并继续绘制', async () => {
    const { host } = makeScene()
    await settleScene()
    vi.advanceTimersToNextFrame()
    const canvas = host.querySelector('canvas')!
    const lost = new Event('webglcontextlost', { cancelable: true })
    canvas.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    changeVisibility(false)
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(1)
    const resizeCount = mocks.setDrawingBufferSize.mock.calls.length
    const hourCount = mocks.applyHour.mock.calls.length
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(mocks.setDrawingBufferSize).toHaveBeenCalledTimes(resizeCount + 1)
    expect(mocks.applyHour).toHaveBeenCalledTimes(hourCount + 1)
    expect(mocks.applyHour).toHaveBeenLastCalledWith(15)
    vi.advanceTimersToNextFrame()
    expect(mocks.render).toHaveBeenCalledTimes(2)
  })

  it('销毁后迟到的 visible / restored 不会重建或重画画布', async () => {
    const { host, scene } = makeScene()
    await settleScene()
    vi.advanceTimersToNextFrame()
    const canvas = host.querySelector('canvas')!
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    scene.destroy()
    changeVisibility(false)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    vi.advanceTimersToNextFrame()
    expect(mocks.buildCity).toHaveBeenCalledTimes(1)
    expect(mocks.render).toHaveBeenCalledTimes(1)
    expect(mocks.applyHour).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('减动模式首帧取真实时刻，默认不继续推进', async () => {
    mocks.reduced = 'reduce'
    const { scene } = makeScene()
    await settleScene()
    expect(mocks.buildCity).toHaveBeenCalledWith(expect.anything(), expect.anything(), 15)
    expect(scene.hour.value).toBe(15)
    expect(scene.playing.value).toBe(false)
    vi.mocked(Date.now).mockReturnValue(at(16))
    vi.advanceTimersToNextFrame()
    expect(mocks.applyHour).toHaveBeenLastCalledWith(15)
    expect(scene.hour.value).toBe(15)
  })
})
