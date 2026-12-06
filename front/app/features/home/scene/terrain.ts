/**
 * 地形与通用 kit（贴地几何的唯一高度真源是 `height(x, z)`）。
 * 纵轴 = 业务顺序：海（+z 南）→ 港岸 → 加工台地 → 版块带 → 产出带 → 城界（-z 北）。
 */
import type { GeoKit } from './geometry'
import { smooth } from './mathx'
import { CRATES } from './palette'

export const QUAY_Y = 1.6
export const DECK_Y = 4.0
export const TOWN_Y = 6.0

export function height(x: number, z: number): number {
  if (z >= 6) return QUAY_Y
  if (z >= 2) return DECK_Y + (QUAY_Y - DECK_Y) * smooth((z - 2) / 4)
  if (z >= -26) return DECK_Y
  if (z >= -32) return TOWN_Y + (DECK_Y - TOWN_Y) * smooth((-26 - z) / 6)
  return TOWN_Y
}

export const LIFT = { grass: 0.02, plaza: 0.03, seam: 0.045, road: 0.06, curb: 0.08, mark: 0.09, chevron: 0.10 } as const

// 各层共用坡带的采样线；小数行对应坡上的固定行道树、路灯。
const SLOPE_ROWS = [[-33, -32, -31.2, -31, -30.4, -30, -29, -28, -27, -26], [2, 2.7, 3, 4, 5, 6]] as const

function sampledHeight(x: number, z: number): number {
  for (const rows of SLOPE_ROWS) {
    const i = rows.findIndex((row) => row >= z)
    if (i < 1) continue
    const a = rows[i - 1]!
    const b = rows[i]!
    return height(x, a) + (height(x, b) - height(x, a)) * (z - a) / (b - a)
  }
  return height(x, z)
}

export interface GroundOpt {
  lift?: number
  step?: number
  stripIndex?: number
}

export function ground(k: GeoKit, role: string, x0: number, x1: number, z0: number, z1: number, opt: GroundOpt = {}): void {
  const lift = (opt.lift ?? LIFT.grass) + (opt.stripIndex ?? 0) * 0.005
  const step = opt.step ?? 2
  const b = k.groundBucket(role)
  const cuts = [z0, ...SLOPE_ROWS.flat().filter((z) => z > z0 && z < z1), z1]
  for (let i = 1; i < cuts.length; i++) {
    const from = cuts[i - 1]!
    const to = cuts[i]!
    const stride = SLOPE_ROWS.some((rows) => from >= rows[0] && to <= rows[rows.length - 1]!) ? 1 : step
    for (let za = from; za < to - 1e-6; za += stride) {
      const zb = Math.min(za + stride, to)
      const ya = sampledHeight(x0, za) + lift
      const yb = sampledHeight(x0, zb) + lift
      for (let xa = x0; xa < x1 - 1e-6; xa += stride) {
        const xb = Math.min(xa + stride, x1)
        k.pushGroundTri(b, xa, ya, za, xa, yb, zb, xb, yb, zb)
        k.pushGroundTri(b, xa, ya, za, xb, yb, zb, xb, ya, za)
      }
    }
  }
}

export const road = (k: GeoKit, role: string, x0: number, x1: number, z0: number, z1: number, lift: number = LIFT.road, stripIndex = 0): void =>
  ground(k, role, x0, x1, z0, z1, { lift, stripIndex })

export function dashes(k: GeoKit, x0: number, x1: number, z: number, w = 0.22, gap = 3, len = 1.8, lift: number = LIFT.mark): void {
  for (let x = x0; x < x1 - len; x += gap) ground(k, 'mark', x, x + len, z - w / 2, z + w / 2, { lift })
}

export function dashesZ(k: GeoKit, z0: number, z1: number, x: number, w = 0.22, gap = 3, len = 1.8, lift: number = LIFT.mark): void {
  for (let z = z0; z < z1 - len; z += gap) ground(k, 'mark', x - w / 2, x + w / 2, z, z + len, { lift })
}

/** 回流道上的箭头标线 */
export function chevrons(k: GeoKit, pts: readonly (readonly [number, number])[], lift: number = LIFT.chevron): void {
  const b = k.groundBucket('chevron')
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!
    const [bx, bz] = pts[i + 1]!
    const len = Math.hypot(bx - ax, bz - az)
    const n = Math.max(1, Math.floor(len / 7))
    const dx = (bx - ax) / len
    const dz = (bz - az) / len
    const px = -dz
    const pz = dx
    const s = 0.85
    for (let q = 0; q < n; q++) {
      const cx = ax + dx * ((q + 0.5) * len) / n
      const cz = az + dz * ((q + 0.5) * len) / n
      const leftX = cx - dx * s - px * s
      const leftZ = cz - dz * s - pz * s
      const rightX = cx - dx * s + px * s
      const rightZ = cz - dz * s + pz * s
      const tipX = cx + dx * s * 0.6
      const tipZ = cz + dz * s * 0.6
      k.pushGroundTri(
        b,
        leftX, sampledHeight(leftX, leftZ) + lift, leftZ,
        rightX, sampledHeight(rightX, rightZ) + lift, rightZ,
        tipX, sampledHeight(tipX, tipZ) + lift, tipZ,
      )
    }
  }
}

export interface WindowsOpt {
  nx?: number
  nz?: number
  ww?: number
  wh?: number
  /** 亮灯比例 */
  lit?: number
}

/** 四面墙开窗：窗片不描边；按 `lit` 比例随机一部分是夜里会亮的 `winLit`。 */
export function windows(k: GeoKit, x: number, y: number, z: number, w: number, d: number, opt: WindowsOpt = {}): void {
  const nx = opt.nx ?? Math.max(1, Math.round(w / 2.2))
  const nz = opt.nz ?? Math.max(1, Math.round(d / 2.2))
  const ww = opt.ww ?? 1.0
  const wh = opt.wh ?? 1.2
  const lit = opt.lit ?? 0.55
  const gap = 0.06
  for (let i = 0; i < nx; i++) {
    const px = x - w / 2 + ((i + 0.5) * w) / nx
    k.box(k.rnd() < lit ? 'winLit' : 'win', px, y, z + d / 2 + gap, ww, wh, 0.12, { ink: false })
    k.box(k.rnd() < lit ? 'winLit' : 'win', px, y, z - d / 2 - gap, ww, wh, 0.12, { ink: false })
  }
  for (let i = 0; i < nz; i++) {
    const pz = z - d / 2 + ((i + 0.5) * d) / nz
    k.box(k.rnd() < lit ? 'winLit' : 'win', x + w / 2 + gap, y, pz, 0.12, wh, ww, { ink: false })
    k.box(k.rnd() < lit ? 'winLit' : 'win', x - w / 2 - gap, y, pz, 0.12, wh, ww, { ink: false })
  }
}

export const plinth = (k: GeoKit, x: number, z: number, w: number, d: number, h = 0.45, lift: number = LIFT.grass): void => {
  k.box('base', x, height(x, z) + lift, z, w, h, d)
}

export function lamp(k: GeoKit, x: number, z: number, h = 3.2, lift: number = LIFT.grass): void {
  const y = height(x, z) + lift
  k.cyl('iron', x, y, z, 0.07, 0.09, h, 6, { ink: false })
  k.box('lampHead', x, y + h, z, 0.34, 0.26, 0.34, { ink: false })
  k.glows.push({ x, y: y + 0.14, z, r: 5.4 })
}

export function tree(k: GeoKit, x: number, z: number, s = 1, kind?: string, lift: number = LIFT.grass): void {
  const y = height(x, z) + lift
  const role = kind ?? k.pick(['leaf', 'leaf2', 'leaf3'])
  k.cyl('trunk', x, y, z, 0.16 * s, 0.22 * s, 1.3 * s, 5, { ink: false })
  if (k.rnd() < 0.5) {
    k.cone(role, x, y + 1.0 * s, z, 1.25 * s, 2.6 * s, 6)
  } else {
    k.box(role, x, y + 1.1 * s, z, 1.9 * s, 1.7 * s, 1.9 * s, { ry: k.rnd() * 0.6 })
    k.box(role, x, y + 2.3 * s, z, 1.2 * s, 0.9 * s, 1.2 * s, { ry: k.rnd() * 0.6 })
  }
}

export function crateStack(k: GeoKit, x: number, z: number, cols: number, rows: number, skip = 0, lift: number = LIFT.grass): void {
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (k.rnd() < 0.12 + skip) continue
      const cx = x + c * 1.25
      const cz = z + r * 1.25
      k.box(k.pick(CRATES), cx, height(cx, cz) + lift, cz, 1.1, 1.1, 1.1, { ry: (k.rnd() - 0.5) * 0.12 })
    }
  }
}
