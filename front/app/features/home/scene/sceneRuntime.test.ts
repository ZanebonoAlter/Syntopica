import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createClock } from './clock'
import { createSceneRuntime, type FrameView, type SceneRuntime } from './sceneRuntime'
import { emptyStationPoints } from './stations'
import type { ThreeModule } from './types'

const mocks = vi.hoisted(() => ({ buildCity: vi.fn() }))
vi.mock('./buildCity', () => ({ buildCity: mocks.buildCity }))

const width = 1440
let hostHeight = 892
let setDrawingBufferSize: ReturnType<typeof vi.fn>
let renderSpy: ReturnType<typeof vi.fn>
let projectStations: ReturnType<typeof vi.fn>
let aim: { aspect: number }
const runtimes: SceneRuntime[] = []

function makeRuntime(): SceneRuntime {
  const host = document.createElement('div')
  Object.defineProperties(host, {
    clientWidth: { value: width },
    clientHeight: { get: () => hostHeight },
  })
  const renderer = class {
    outputColorSpace = ''
    setDrawingBufferSize = setDrawingBufferSize
    render(...args: unknown[]) { renderSpy(...args) }
    dispose() {}
    forceContextLoss() {}
  }
  aim = { aspect: 1 }
  const city = {
    camera: { zoom: 1, near: 0.5, updateProjectionMatrix: vi.fn(), get aspect() { return aim.aspect } },
    orbit: { tTarget: { x: 0, y: 0, z: 0 }, tR: 100, tYaw: 0, tPhi: 0, r: 100, yaw: 0, phi: 0 },
    stations: [],
    setAspect: (aspect: number) => { aim.aspect = aspect },
    projectStations,
    updateCamera: vi.fn(),
    applyHour: vi.fn(),
    animate: vi.fn(),
    pickStation: vi.fn(() => null),
    dispose: vi.fn(),
  }
  mocks.buildCity.mockReturnValue(city)
  const runtime = createSceneRuntime(
    { ...THREE, WebGLRenderer: renderer } as unknown as ThreeModule,
    host, { clock: createClock(true) },
  )
  runtimes.push(runtime)
  return runtime
}

beforeEach(() => {
  hostHeight = 892
  setDrawingBufferSize = vi.fn()
  renderSpy = vi.fn()
  projectStations = vi.fn(() => emptyStationPoints())
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const getContext = HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind, options) {
    return kind === 'webgl2' ? {} as WebGL2RenderingContext : getContext.call(this, kind, options)
  })
})

afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('帧锚点随相机移动，只投可见跨，滑翔机与工位可按投影拾取', async () => {
  const { buildCity } = await vi.importActual<typeof import('./buildCity')>('./buildCity')
  mocks.buildCity.mockImplementationOnce(buildCity)
  const runtime = makeRuntime()
  const { city } = runtime
  const frames: FrameView[] = []
  runtime.onFrame((_, view) => frames.push(view))
  runtime.setBoardBays([{ id: 'one', lanes: [] }])
  runtime.start()
  vi.advanceTimersToNextFrame()
  const first = frames.at(-1)!.anchors!
  expect(first.bays).toHaveLength(1)
  expect(first.trucks).toHaveLength(city.dynamics.trucks.length)
  expect(first.glider).toBeDefined()
  const ndc = ({ x, y }: { x: number, y: number }) => [x * 2 / width - 1, 1 - y * 2 / hostHeight] as const
  expect(city.pickGlider(...ndc(first.glider!))).toBe(true)
  expect(city.pickBay(...ndc(first.bays[0]!))).toBe(0)
  city.orbit.yaw += 0.3
  vi.advanceTimersToNextFrame()
  expect(frames.at(-1)!.anchors!.bays[0]!.x).not.toBe(first.bays[0]!.x)
  runtime.setBoardBays([])
  expect(city.pickBay(...ndc(first.bays[0]!))).toBeNull()
  vi.advanceTimersToNextFrame()
  expect(frames.at(-1)!.anchors!.bays).toHaveLength(0)
})

describe('画布缓冲重分配节流（D3）', () => {
  it('首帧同步分配一次；尺寸连续变化 10 帧不重分配，稳定后补一次', () => {
    const runtime = makeRuntime()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(1)
    expect(setDrawingBufferSize.mock.calls[0]!.slice(0, 2)).toEqual([width, 892])

    for (let frame = 1; frame <= 10; frame++) {
      hostHeight = 892 - frame * 14
      runtime.resize()
      vi.advanceTimersToNextFrame()
    }
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(1)

    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(2)
    expect(setDrawingBufferSize.mock.calls[1]!.slice(0, 2)).toEqual([width, hostHeight])

    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(2)
  })

  it('一次性跳变（减动效瞬切）稳定后只分配一次', () => {
    const runtime = makeRuntime()
    hostHeight = 744
    runtime.resize()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(1)
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(2)
    expect(setDrawingBufferSize.mock.calls[1]!.slice(0, 2)).toEqual([width, 744])
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(2)
  })

  it('resize 同步更新宽高比与投影尺寸，不等缓冲重分配', () => {
    const runtime = makeRuntime()
    hostHeight = 600
    runtime.resize()
    expect(aim.aspect).toBeCloseTo(width / 600, 10)
    runtime.getStationScreenPoints()
    expect(projectStations).toHaveBeenLastCalledWith(width, 600)
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(1)
  })

  it('上下文恢复同步补一次绘图缓冲，不等 rAF', () => {
    const runtime = makeRuntime()
    const canvas = runtime.canvas
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(2)
  })

  it('缓冲重分配后同帧同步补画一次（否则 setDrawingBufferSize 清空画布会闪一帧空白）', () => {
    const seq: string[] = []
    setDrawingBufferSize.mockImplementation(() => { seq.push('buffer') })
    renderSpy.mockImplementation(() => { seq.push('render') })
    const runtime = makeRuntime()
    // 首帧分配也同步补画
    expect(seq.slice(0, 2)).toEqual(['buffer', 'render'])

    seq.length = 0
    hostHeight = 744
    runtime.resize()
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    const at = seq.indexOf('buffer')
    expect(at).toBeGreaterThanOrEqual(0)
    expect(seq[at + 1]).toBe('render')
  })

  it('销毁后不再触发排队中的缓冲检查', () => {
    const runtime = makeRuntime()
    hostHeight = 700
    runtime.resize()
    runtime.dispose()
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(setDrawingBufferSize).toHaveBeenCalledTimes(1)
  })
})
