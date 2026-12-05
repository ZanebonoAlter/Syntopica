/**
 * 自由相机的钳制契约：半径 26–330、极角 0.14–1.42、平移目标点不越界、点站判定。
 *
 * @see openspec/changes/add-home-pipeline-status-page/specs/home-pipeline-map/spec.md 「渲染栈」
 */
import { describe, expect, it } from 'vitest'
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
  fovForAspect,
  isStationClick,
  orbitPosition,
  panTarget,
  pinchRadius,
  rotatePhi,
  rotateYaw,
  stepOrbit,
  zoomRadius,
} from './cameraRig'
import { setClockHour, createClock } from './clock'

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 10)

describe('半径钳制 26–330', () => {
  it('默认半径 165 在区间内，越界值被夹回边界', () => {
    expect(DEFAULT_ORBIT.r).toBe(165)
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
    expect(s.r).toBe(165)
    stepOrbit(s, 10)
    near(s.r, 100)
    expect(s.target).toEqual({ x: 36, y: 4, z: -22 })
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
