/**
 * 自由相机的轨道状态与钳制（纯函数，不依赖 three）。
 *
 * 相机绕 `target` 转：`yaw` 方位角、`phi` 仰角、`r` 半径。输入先写进 `t*`（目标值），
 * 每帧再由 `stepOrbit` 阻尼追上——手感与原型一致。没有固定变焦档、没有面包屑。
 */
import type { StationId } from './stations'
import type { Vec3 } from './types'
import { clamp, lerp } from './mathx'

export const RADIUS_MIN = 26
export const RADIUS_MAX = 330
export const PHI_MIN = 0.14
export const PHI_MAX = 1.42
export const TARGET_X_MIN = -80
export const TARGET_X_MAX = 120
export const TARGET_Z_MIN = -70
export const TARGET_Z_MAX = 20

/** 默认机位：⑦ 长街东端 x≈126 要收进画面。 */
export interface OrbitInit {
  x: number
  y: number
  z: number
  r: number
  yaw: number
  phi: number
}

export const DEFAULT_ORBIT: Readonly<OrbitInit> = Object.freeze({
  x: 42,
  y: 12,
  z: -22,
  r: 160,
  yaw: 0.35,
  phi: 0.47,
})

const ROTATE_YAW_PER_PX = 0.005
const ROTATE_PHI_PER_PX = 0.004
const ZOOM_PER_WHEEL_PX = 0.0011
const PAN_PER_PX = 0.0011
/** 拖拽超过这个位移就不算点站 */
export const CLICK_MOVE_PX = 5
/** 按住超过这个时长就不算点站 */
export const CLICK_HOLD_MS = 700

export interface OrbitState {
  target: Vec3
  r: number
  yaw: number
  phi: number
  tTarget: Vec3
  tR: number
  tYaw: number
  tPhi: number
}

export function createOrbit(init: Readonly<OrbitInit> = DEFAULT_ORBIT): OrbitState {
  return {
    target: { x: init.x, y: init.y, z: init.z },
    r: init.r,
    yaw: init.yaw,
    phi: init.phi,
    tTarget: { x: init.x, y: init.y, z: init.z },
    tR: init.r,
    tYaw: init.yaw,
    tPhi: init.phi,
  }
}

export const clampRadius = (r: number): number => clamp(r, RADIUS_MIN, RADIUS_MAX)
export const clampPhi = (phi: number): number => clamp(phi, PHI_MIN, PHI_MAX)
export const clampTargetX = (x: number): number => clamp(x, TARGET_X_MIN, TARGET_X_MAX)
export const clampTargetZ = (z: number): number => clamp(z, TARGET_Z_MIN, TARGET_Z_MAX)

export function zoomRadius(r: number, wheelDeltaY: number): number {
  return clampRadius(r * Math.exp(wheelDeltaY * ZOOM_PER_WHEEL_PX))
}

/** 双指缩放：两指间距从 `prevDist` 变到 `dist`。 */
export function pinchRadius(r: number, prevDist: number, dist: number): number {
  if (!(prevDist > 0) || !(dist > 0)) return clampRadius(r)
  return clampRadius((r * prevDist) / dist)
}

export function rotateYaw(yaw: number, dx: number): number {
  return yaw - dx * ROTATE_YAW_PER_PX
}

export function rotatePhi(phi: number, dy: number): number {
  return clampPhi(phi + dy * ROTATE_PHI_PER_PX)
}

/** 平移：沿屏幕右 / 上方向移动目标点，位移量随半径放大（拉得越远拖得越快）。 */
export function panTarget(tTarget: Vec3, yaw: number, r: number, dx: number, dy: number): Vec3 {
  const k = r * PAN_PER_PX
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return {
    x: clampTargetX(tTarget.x - (dx * c + dy * s) * k),
    y: tTarget.y,
    z: clampTargetZ(tTarget.z - (-dx * s + dy * c) * k),
  }
}

/** 指数阻尼的插值系数：帧率无关地追目标值。 */
export function dampStep(dt: number, rate = 9): number {
  return 1 - Math.exp(-dt * rate)
}

/** 让当前值向目标值靠近一帧；就地修改 `state`。 */
export function stepOrbit(state: OrbitState, dt: number): void {
  const k = dampStep(dt)
  state.r = lerp(state.r, state.tR, k)
  state.yaw = lerp(state.yaw, state.tYaw, k)
  state.phi = lerp(state.phi, state.tPhi, k)
  state.target.x = lerp(state.target.x, state.tTarget.x, k)
  state.target.y = lerp(state.target.y, state.tTarget.y, k)
  state.target.z = lerp(state.target.z, state.tTarget.z, k)
}

/** 由轨道状态算相机位置（target 为球心，yaw 从 +z 起算、phi 为仰角）。 */
export function orbitPosition(state: Pick<OrbitState, 'target' | 'r' | 'yaw' | 'phi'>): Vec3 {
  const cp = Math.cos(state.phi)
  return {
    x: state.target.x + Math.sin(state.yaw) * cp * state.r,
    y: state.target.y + Math.sin(state.phi) * state.r,
    z: state.target.z + Math.cos(state.yaw) * cp * state.r,
  }
}

interface FocusStationBounds {
  def: { id: StationId }
  box: { min: Vec3, max: Vec3 }
}

function intersectsSegment(from: Vec3, to: Vec3, box: FocusStationBounds['box']): boolean {
  let enter = 0
  let exit = 1
  for (const axis of ['x', 'y', 'z'] as const) {
    const delta = to[axis] - from[axis]
    if (delta === 0) {
      if (from[axis] < box.min[axis] || from[axis] > box.max[axis]) return false
      continue
    }
    const a = (box.min[axis] - from[axis]) / delta
    const b = (box.max[axis] - from[axis]) / delta
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
    if (enter > exit) return false
  }
  return true
}

function aimOrbit(state: OrbitState, target: Vec3, r: number, yaw: number, phi: number, instant: boolean): void {
  state.tTarget = target
  state.tR = r
  state.tYaw = yaw
  state.tPhi = phi
  if (!instant) return
  state.target = { ...target }
  state.r = r
  state.yaw = yaw
  state.phi = phi
}

export function focusStationOrbit(state: OrbitState, id: StationId, stations: readonly FocusStationBounds[], instant: boolean): boolean {
  const station = stations.find(s => s.def.id === id)
  if (!station) return false
  const { min, max } = station.box
  const target = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
  const yaw = state.tYaw
  let phi = state.tPhi
  let r = 44
  for (let attempt = 0; attempt <= 6; attempt++) {
    const camera = orbitPosition({ target, r, yaw, phi })
    if (!stations.some(s => s !== station && intersectsSegment(camera, target, s.box))) {
      aimOrbit(state, target, r, yaw, phi, instant)
      return true
    }
    r = clampRadius(r * 1.25)
    if (attempt >= 3) phi = clampPhi(phi + 0.12)
  }
  return false
}

// Keep a little breathing room at the edges of the canvas (which ends at the dock).
const FOCUS_NDC_LIMIT = 0.86

/** Fit all eight corners in the settled focus pose without moving the eye or its sightline. */
export function focusZoom(state: OrbitState, box: FocusStationBounds['box'], aspect: number, near: number): number {
  const { tYaw: yaw, tPhi: phi, tR: radius, tTarget: target } = state
  const sy = Math.sin(yaw), cy = Math.cos(yaw)
  const sp = Math.sin(phi), cp = Math.cos(phi)
  const halfFov = Math.tan(fovForAspect(aspect) * Math.PI / 360)
  let extent = 0
  for (const bx of [box.min.x, box.max.x]) {
    for (const by of [box.min.y, box.max.y]) {
      for (const bz of [box.min.z, box.max.z]) {
        const x = bx - target.x, y = by - target.y, z = bz - target.z
        const forward = x * sy + z * cy
        const depth = radius - (forward * cp + y * sp)
        // Free orbit can move inside a station; changing the lens cannot fix near-plane clipping.
        if (depth <= near) return 1
        const right = x * cy - z * sy
        const up = y * cp - forward * sp
        extent = Math.max(extent, Math.abs(right) / (depth * halfFov * aspect), Math.abs(up) / (depth * halfFov))
      }
    }
  }
  return Math.min(1, FOCUS_NDC_LIMIT / extent)
}

export function resetOrbit(state: OrbitState, instant: boolean): void {
  const { x, y, z, r, yaw, phi } = DEFAULT_ORBIT
  aimOrbit(state, { x, y, z }, r, yaw, phi, instant)
}

/** 竖屏（宽高比 < 1）用更宽的视野，否则城市左右被裁掉。 */
export function fovForAspect(aspect: number): number {
  return aspect < 1 ? 52 : 42
}

/** 点站判定：左键、位移不超 5px、按住不超 700ms；拖拽中一律不算。 */
export function isStationClick(movedPx: number, heldMs: number, button: number): boolean {
  return button === 0 && movedPx <= CLICK_MOVE_PX && heldMs < CLICK_HOLD_MS
}
