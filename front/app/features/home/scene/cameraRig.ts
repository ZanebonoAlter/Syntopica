/**
 * 自由相机的轨道状态与钳制（纯函数，不依赖 three）。
 *
 * 相机绕 `target` 转：`yaw` 方位角、`phi` 仰角、`r` 半径。输入先写进 `t*`（目标值），
 * 每帧再由 `stepOrbit` 阻尼追上——手感与原型一致。没有固定变焦档、没有面包屑。
 */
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
  x: 36,
  y: 4,
  z: -22,
  r: 165,
  yaw: 0.22,
  phi: 0.32,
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
export function orbitPosition(state: OrbitState): Vec3 {
  const cp = Math.cos(state.phi)
  return {
    x: state.target.x + Math.sin(state.yaw) * cp * state.r,
    y: state.target.y + Math.sin(state.phi) * state.r,
    z: state.target.z + Math.cos(state.yaw) * cp * state.r,
  }
}

/** 竖屏（宽高比 < 1）用更宽的视野，否则城市左右被裁掉。 */
export function fovForAspect(aspect: number): number {
  return aspect < 1 ? 52 : 42
}

/** 点站判定：左键、位移不超 5px、按住不超 700ms；拖拽中一律不算。 */
export function isStationClick(movedPx: number, heldMs: number, button: number): boolean {
  return button === 0 && movedPx <= CLICK_MOVE_PX && heldMs < CLICK_HOLD_MS
}
