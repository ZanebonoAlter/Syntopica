import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import type { FrameCallback, StationPickCallback } from './sceneRuntime'
import { emptyStationPoints } from './stations'
import { useHomeScene } from './useHomeScene'

const mocks = vi.hoisted(() => ({
  frameCallbacks: new Set<FrameCallback>(),
  pickCallbacks: new Set<StationPickCallback>(),
  dispose: vi.fn(),
  setSpaceHotkey: vi.fn(),
}))

vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  return { usePreferredReducedMotion: () => ref(false) }
})
vi.mock('./sceneRuntime', () => ({
  createSceneRuntime: () => ({
    canvas: document.createElement('canvas'),
    dispose: mocks.dispose,
    getStationScreenPoints: emptyStationPoints,
    start: () => {},
    stop: () => {},
    resize: () => {},
    setSpaceHotkey: mocks.setSpaceHotkey,
    onFrame: (cb: FrameCallback) => {
      mocks.frameCallbacks.add(cb)
      return () => mocks.frameCallbacks.delete(cb)
    },
    onStationPick: (cb: StationPickCallback) => {
      mocks.pickCallbacks.add(cb)
      return () => mocks.pickCallbacks.delete(cb)
    },
    pickStationAt: () => null,
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.frameCallbacks.clear()
  mocks.pickCallbacks.clear()
  vi.doMock('three', () => ({}))
})

afterEach(() => {
  vi.doUnmock('three')
})

describe('首页场景订阅生命周期', () => {
  it('boot 前订阅后取消，会移除当前运行时上的回调', async () => {
    const host = document.createElement('div')
    const container = ref<HTMLElement | null>(null)
    const scene = useHomeScene(container, () => true)
    const frame = vi.fn()
    const pick = vi.fn()

    container.value = host
    const offFrame = scene.onFrame(frame)
    const offPick = scene.onStationPick(pick)
    expect(mocks.frameCallbacks.size).toBe(0)
    expect(mocks.pickCallbacks.size).toBe(0)

    await vi.dynamicImportSettled()
    await vi.waitFor(() => expect(mocks.frameCallbacks.has(frame)).toBe(true))
    expect(mocks.pickCallbacks.has(pick)).toBe(true)

    offFrame()
    offPick()
    expect(mocks.frameCallbacks.size).toBe(0)
    expect(mocks.pickCallbacks.size).toBe(0)
    scene.destroy()
  })

  it('容器卸载即停掉运行时 watcher，重挂后不积累旧回调', async () => {
    const host = document.createElement('div')
    const container = ref<HTMLElement | null>(null)
    const hotkey = ref(true)
    const scene = useHomeScene(container, () => true, { spaceHotkey: hotkey })

    container.value = host
    await nextTick()
    await vi.dynamicImportSettled()
    await vi.waitFor(() => expect(mocks.setSpaceHotkey).toHaveBeenCalledExactlyOnceWith(true))

    container.value = null
    await nextTick()
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
    hotkey.value = false
    await nextTick()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(1)

    container.value = host
    await nextTick()
    await vi.dynamicImportSettled()
    await vi.waitFor(() => expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(2))
    expect(mocks.setSpaceHotkey).toHaveBeenLastCalledWith(false)
    hotkey.value = true
    await nextTick()
    expect(mocks.setSpaceHotkey).toHaveBeenCalledTimes(3)
    scene.destroy()
  })
})
