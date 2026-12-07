import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { emptyStationPoints } from './stations'
import { useHomeScene } from './useHomeScene'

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
vi.mock('three', () => ({
  SRGBColorSpace: 'srgb',
  Scene: class {},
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

function makeScene(initiallyMounted = true) {
  const host = document.createElement('div')
  Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  const container = ref<HTMLElement | null>(initiallyMounted ? host : null)
  const enabled = ref(true)
  const hotkey = ref(true)
  const scope = effectScope()
  scopes.push(scope)
  const scene = scope.run(() => useHomeScene(container, enabled, { spaceHotkey: hotkey }))!
  return { container, enabled, host, hotkey, scene }
}

async function settleScene() {
  await nextTick()
  await vi.dynamicImportSettled()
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

describe('首页场景渲染恢复', () => {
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
