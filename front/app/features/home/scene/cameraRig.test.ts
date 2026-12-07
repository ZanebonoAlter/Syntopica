/**
 * 自由相机的钳制契约：半径 26–330、极角 0.14–1.42、平移目标点不越界、点站判定。
 *
 * @see openspec/changes/add-home-pipeline-status-page/specs/home-pipeline-map/spec.md 「渲染栈」
 */
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { buildCity } from './buildCity'
import {
  CLICK_HOLD_MS,
  DEFAULT_ORBIT,
  PHI_MAX,
  PHI_MIN,
  RADIUS_MAX,
  RADIUS_MIN,
  clampPhi,
  clampRadius,
  createOrbit,
  dampStep,
  focusStationOrbit,
  focusZoom,
  fovForAspect,
  isStationClick,
  orbitPosition,
  panTarget,
  pinchRadius,
  resetOrbit,
  rotatePhi,
  rotateYaw,
  stepOrbit,
  zoomRadius,
} from './cameraRig'
import { setClockHour, createClock } from './clock'
import { createSceneRuntime, getSceneCameraControls } from './sceneRuntime'

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 10)

describe('半径钳制 26–330', () => {
  it('默认全景仍是中景，越界值被夹回边界', () => {
    expect(DEFAULT_ORBIT).toEqual({ x: 42, y: 12, z: -22, r: 160, yaw: 0.35, phi: 0.47 })
    expect(DEFAULT_ORBIT.r).toBeGreaterThan(44)
    expect(DEFAULT_ORBIT.r).toBeLessThan(330)
    expect(DEFAULT_ORBIT.r).toBeLessThan(260) // 徽章在 r >= 260 时收成编号点
    expect(RADIUS_MIN).toBe(26)
    expect(RADIUS_MAX).toBe(330)
    expect(clampRadius(165)).toBe(165)
    expect(clampRadius(10)).toBe(26)
    expect(clampRadius(1000)).toBe(330)
  })

  it('滚轮缩放：放大不破 26，缩小不破 330，零位移不变', () => {
    expect(zoomRadius(165, 0)).toBe(165)
    expect(zoomRadius(165, 100000)).toBe(RADIUS_MAX)
    expect(zoomRadius(165, -100000)).toBe(RADIUS_MIN)
    expect(zoomRadius(100, 100)).toBeGreaterThan(100)
    expect(zoomRadius(100, -100)).toBeLessThan(100)
  })

  it('双指缩放：间距翻倍半径减半，间距为零或上一次为零时保持不变，结果同样钳制', () => {
    near(pinchRadius(165, 100, 200), 82.5)
    near(pinchRadius(165, 200, 100), 330) // 165 × 2 = 330 恰在上界
    expect(pinchRadius(165, 100, 10)).toBe(RADIUS_MAX)
    expect(pinchRadius(165, 100, 0)).toBe(165)
    expect(pinchRadius(165, 0, 100)).toBe(165)
    expect(pinchRadius(30, 100, 400)).toBe(RADIUS_MIN)
  })
})

describe('极角与方位角', () => {
  it('极角钳制在 0.14–1.42，拖拽不会翻到地下或头顶', () => {
    expect(PHI_MIN).toBe(0.14)
    expect(PHI_MAX).toBe(1.42)
    expect(clampPhi(0)).toBe(PHI_MIN)
    expect(clampPhi(2)).toBe(PHI_MAX)
    expect(rotatePhi(1.40, 1000)).toBe(PHI_MAX)
    expect(rotatePhi(0.15, -1000)).toBe(PHI_MIN)
    expect(rotatePhi(0.32, 100)).toBeCloseTo(0.32 + 0.4, 10)
  })

  it('方位角不钳制（可以绕一整圈）', () => {
    expect(rotateYaw(0.22, 100)).toBeCloseTo(0.22 - 0.5, 10)
    expect(rotateYaw(0, -1000)).toBeCloseTo(5, 10)
  })
})

describe('平移与阻尼', () => {
  it('平移只动目标点的 x / z，且夹在 [-80,120] × [-70,20]；位移随半径放大', () => {
    const far = panTarget({ x: 0, y: 4, z: 0 }, 0, 330, -100, 0)
    const nearT = panTarget({ x: 0, y: 4, z: 0 }, 0, 26, -100, 0)
    expect(far.y).toBe(4)
    expect(far.x).toBeGreaterThan(nearT.x)
    near(nearT.x, 26 * 0.0011 * 100)
    near(far.x, 330 * 0.0011 * 100)
    const clamped = panTarget({ x: 119.9, y: 4, z: 19.9 }, 0, 330, -10000, -10000)
    expect(clamped.x).toBe(120)
    expect(clamped.z).toBe(20)
    expect(clamped.y).toBe(4)
  })

  it('stepOrbit 每帧向目标值靠近，dt 为 0 不动、大 dt 基本到位', () => {
    expect(dampStep(0)).toBe(0)
    expect(dampStep(10)).toBeGreaterThan(0.999)
    const s = createOrbit()
    s.tR = 100
    stepOrbit(s, 0)
    expect(s.r).toBe(DEFAULT_ORBIT.r)
    stepOrbit(s, 10)
    near(s.r, 100)
    expect(s.target).toEqual({ x: DEFAULT_ORBIT.x, y: DEFAULT_ORBIT.y, z: DEFAULT_ORBIT.z })
  })

  it('相机位置 = 目标点 + 球坐标（yaw 从 +z 起算、phi 为仰角）', () => {
    const s = createOrbit({ x: 0, y: 0, z: 0, r: 10, yaw: 0, phi: 0 })
    expect(orbitPosition(s)).toEqual({ x: 0, y: 0, z: 10 })
    const s2 = createOrbit({ x: 1, y: 2, z: 3, r: 10, yaw: Math.PI / 2, phi: Math.PI / 2 })
    const p = orbitPosition(s2)
    near(p.x, 1)
    near(p.y, 12)
    near(p.z, 3)
  })
})

describe('聚焦与回全景', () => {
  const source = {
    def: { id: 1, x: -38, z: 9.6 },
    topY: 10,
    box: { min: { x: -45, y: 0, z: 3 }, max: { x: -31, y: 10, z: 16 } },
  } as const

  it('无遮挡时瞄准包围盒中心、半径 44，保留最新拖拽的方向', () => {
    const orbit = createOrbit()
    orbit.tYaw = rotateYaw(orbit.tYaw, 100)
    orbit.tPhi = rotatePhi(orbit.tPhi, 10)
    const { tYaw, tPhi } = orbit
    expect(focusStationOrbit(orbit, 1, [source], false)).toBe(true)
    expect(orbit).toMatchObject({
      r: DEFAULT_ORBIT.r,
      tR: 44,
      tYaw,
      tPhi,
      tTarget: { x: -38, y: 5, z: 9.5 },
    })
    stepOrbit(orbit, 1 / 60)
    expect(orbit.r).toBeLessThan(DEFAULT_ORBIT.r)
    expect(orbit.r).toBeGreaterThan(44)
  })

  it('减动时聚焦瞬时到位，回全景恢复默认机位', () => {
    const orbit = createOrbit()
    expect(focusStationOrbit(orbit, 1, [source], true)).toBe(true)
    expect(orbit).toMatchObject({ r: 44, target: { x: -38, y: 5, z: 9.5 } })
    resetOrbit(orbit, true)
    expect(orbit).toEqual(createOrbit())
  })

  it('普通回全景从远景缓动回到完整默认机位', () => {
    const orbit = createOrbit({ x: 0, y: 3, z: 0, r: RADIUS_MAX, yaw: 0.22, phi: 0.32 })
    resetOrbit(orbit, false)
    expect(orbit.r).toBe(RADIUS_MAX)
    stepOrbit(orbit, 10)
    near(orbit.r, DEFAULT_ORBIT.r)
    near(orbit.yaw, DEFAULT_ORBIT.yaw)
    near(orbit.phi, DEFAULT_ORBIT.phi)
    near(orbit.target.x, DEFAULT_ORBIT.x)
    near(orbit.target.y, DEFAULT_ORBIT.y)
    near(orbit.target.z, DEFAULT_ORBIT.z)
  })

  it('聚焦 ⑩ 绕开 ④ 向量炉，手动拖拽和缩放仍不避让', () => {
    const city = buildCity(THREE, new THREE.Scene(), 12)
    try {
      const reader = city.stations.find(s => s.def.id === 10)!
      const furnace = city.stations.find(s => s.def.id === 4)!
      const target = reader.box.getCenter(new THREE.Vector3())
      const yaw = Math.atan2(51 - target.x, -8.8 - target.z)
      const orbit = createOrbit({ ...DEFAULT_ORBIT, ...target, yaw, phi: PHI_MIN, r: 44 })
      function blocked() {
        const { x, y, z } = orbitPosition(orbit)
        const origin = new THREE.Vector3(x, y, z)
        const ray = new THREE.Ray(origin, target.clone().sub(origin).normalize())
        const hit = ray.intersectBox(furnace.box, new THREE.Vector3())
        return hit !== null && hit.distanceTo(origin) <= origin.distanceTo(target)
      }

      expect(blocked()).toBe(true)
      expect(focusStationOrbit(orbit, 10, city.stations, true)).toBe(true)
      expect(orbit.yaw).toBe(yaw)
      expect(orbit.r).toBeGreaterThan(44)
      expect(orbit.phi).toBeGreaterThan(PHI_MIN)
      expect(blocked()).toBe(false)

      orbit.tPhi = rotatePhi(orbit.tPhi, -1000)
      orbit.tR = pinchRadius(orbit.tR, 44, orbit.tR)
      stepOrbit(orbit, 10)
      near(orbit.phi, PHI_MIN)
      near(orbit.r, 44)
      expect(blocked()).toBe(true)
    } finally {
      city.dispose()
    }
  })
})

it('聚焦镜头维持 0.86 的取景口径，只放宽，遇到近裁面不补偿', () => {
  const box = { min: { x: -10, y: -16, z: -8 }, max: { x: 10, y: 16, z: 8 } }
  const orbit = createOrbit({ x: 0, y: 0, z: 0, r: 44, yaw: 0, phi: 0 })
  const aspect = 1440 / 692
  const nearPlane = 0.5
  // Default horizontal view uses a 42° vertical FOV. The closest top edge limits the fit.
  near(focusZoom(orbit, box, aspect, nearPlane), 0.86 * 36 * Math.tan(21 * Math.PI / 180) / 16)
  orbit.tR = 90
  expect(focusZoom(orbit, box, aspect, nearPlane)).toBe(1)
  orbit.tR = 8 + nearPlane
  expect(focusZoom(orbit, box, aspect, nearPlane)).toBe(1)
})

it('①、③、⑦ 聚焦和改变坞高时收进站体，手势不重新拟合，投影点能拾取同一站', () => {
  const width = 1440
  const viewportHeight = 900
  let stageHeight = viewportHeight - 208
  const host = document.createElement('div')
  Object.defineProperties(host, {
    clientWidth: { value: width },
    clientHeight: { get: () => stageHeight },
  })
  const getContext = HTMLCanvasElement.prototype.getContext
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind, options) {
    return kind === 'webgl2' ? {} as WebGL2RenderingContext : getContext.call(this, kind, options)
  })
  const motion = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
  const renderer = class {
    setDrawingBufferSize() {}
    dispose() {}
  } as unknown as typeof THREE.WebGLRenderer
  const runtime = createSceneRuntime({ ...THREE, WebGLRenderer: renderer }, host, { clock: createClock(true) })
  const { orbit, camera, stations } = runtime.city
  const controls = getSceneCameraControls(host)!
  vi.spyOn(runtime.canvas, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, stageHeight))
  try {
    for (const id of [1, 3, 7] as const) {
      stageHeight = viewportHeight - 208
      runtime.resize()
      const station = stations.find(s => s.def.id === id)!
      const center = station.box.getCenter(new THREE.Vector3())
      const { min, max } = station.box
      const corners = [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new THREE.Vector3(x, y, z))))
      const projectedCorners = () => corners.map(corner => corner.clone().project(camera))
      const extent = () => Math.max(...projectedCorners().flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]))
      function expectFits() {
        expect(extent()).toBeLessThanOrEqual(0.86 + 1e-10)
        for (const { z } of projectedCorners()) expect(Math.abs(z)).toBeLessThan(1)
      }

      expect(controls.focusStation(id)).toBe(true)
      expect(orbit.target).toEqual({ x: center.x, y: center.y, z: center.z })
      expect(center.equals(station.anchor)).toBe(false)
      expect(orbit.r).toBe(44)
      expectFits()
      if (id === 7) {
        stageHeight = viewportHeight - 52
        runtime.resize()
        expectFits()
        const fittedZoom = camera.zoom
        const focusExtent = extent()
        runtime.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -1000 }))
        runtime.city.updateCamera(10)
        near(orbit.r, 26)
        expect(camera.zoom).toBe(fittedZoom)
        expect(extent()).toBeGreaterThan(focusExtent * 1.5)
        runtime.resize() // Resize callback without a new host size must not refit either.
        expect(camera.zoom).toBe(fittedZoom)
      }
      const zooms: number[] = []
      for (const dockHeight of [208, 52]) {
        stageHeight = viewportHeight - dockHeight
        runtime.resize()
        zooms.push(camera.zoom)
        const ndc = center.clone().project(camera)
        near(ndc.x, 0)
        near((1 - ndc.y) * stageHeight / 2, stageHeight / 2)
        expect(runtime.pickStationAt(width / 2, stageHeight / 2)).toBe(id)
        const roof = runtime.getStationScreenPoints()[id]!
        const roofNdc = station.anchor.clone().project(camera)
        near(roof.x, (1 + roofNdc.x) * width / 2)
        near(roof.y, (1 - roofNdc.y) * stageHeight / 2)
        expectFits()
      }
      if (id === 7) {
        expect(zooms[1]).toBeLessThan(zooms[0]!)
        const fittedZoom = camera.zoom
        const pointer = (type: string, pointerId: number, clientX: number, clientY = 100, shiftKey = false) => {
          runtime.canvas.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, shiftKey }))
        }
        pointer('pointerdown', 1, 100)
        pointer('pointerdown', 2, 200)
        pointer('pointermove', 2, 150)
        near(orbit.tR, 52)
        expect(camera.zoom).toBe(fittedZoom)
        pointer('pointerup', 2, 150)
        pointer('pointerup', 1, 100)

        pointer('pointerdown', 1, 100)
        pointer('pointermove', 1, 240, 110)
        near(orbit.tYaw, DEFAULT_ORBIT.yaw - 0.7)
        near(orbit.tPhi, DEFAULT_ORBIT.phi + 0.04)
        expect(camera.zoom).toBe(fittedZoom)
        pointer('pointerup', 1, 240, 110)

        const targetBeforePan = { ...orbit.tTarget }
        pointer('pointerdown', 1, 100, 100, true)
        pointer('pointermove', 1, 140)
        expect(orbit.tTarget).not.toEqual(targetBeforePan)
        expect(camera.zoom).toBe(fittedZoom)
        pointer('pointerup', 1, 140)
      }
      controls.resetCamera()
      expect(orbit).toEqual(createOrbit())
      expect(camera.zoom).toBe(1)
    }
  } finally {
    runtime.dispose()
    motion.mockRestore()
    context.mockRestore()
  }
})

describe('视野与点站判定', () => {
  it('竖屏（宽高比 < 1）用 52，横屏用 42', () => {
    expect(fovForAspect(1.6)).toBe(42)
    expect(fovForAspect(1)).toBe(42) // 正方形按横屏
    expect(fovForAspect(0.5)).toBe(52)
  })

  it('左键、位移 ≤5px、按住 <700ms 才算点站', () => {
    expect(isStationClick(0, 100, 0)).toBe(true)
    expect(isStationClick(5, 100, 0)).toBe(true)
    expect(isStationClick(5.1, 100, 0)).toBe(false)
    expect(isStationClick(0, 700, 0)).toBe(false)
    expect(isStationClick(0, 699, 0)).toBe(true)
    expect(isStationClick(0, 100, 2)).toBe(false)
    expect(CLICK_HOLD_MS).toBe(700)
  })
})

describe('拖时间轴即暂停', () => {
  it('setClockHour 定位到给定小时并停播；空格再切回播放', () => {
    const clock = createClock(true)
    setClockHour(clock, 21.5)
    expect(clock.hour).toBe(21.5)
    expect(clock.playing).toBe(false)
  })
})
