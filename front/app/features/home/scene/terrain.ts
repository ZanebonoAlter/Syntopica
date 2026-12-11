/**
 * 地形与通用 kit（贴地几何的唯一高度真源是 `height(x, z)`）。
 * 纵轴 = 业务顺序：海（+z 南）→ 港岸 → 加工台地 → 版块带 → 产出带 → 城界（-z 北）。
 *
 * 厚度约定：地面片仍走 `ground()`（零厚度、靠 lift 分层），但**道路**走 `slab()`——
 * 路肩 / 路缘 / 路面三层各有真实顶面与侧壁；地形前缘 / 侧缘是垂直土立面，不再是浮在水上的纸板。
 */
import type { GeoKit } from './geometry'
import type { Bucket } from './geometry'
import { smooth } from './mathx'
import { CRATES } from './palette'

export const QUAY_Y = 1.6
export const DECK_Y = 4.0
export const TOWN_Y = 6.0

export function height(x: number, z: number): number {
  if (z >= 6) return QUAY_Y
  if (z >= 2) return DECK_Y + (QUAY_Y - DECK_Y) * smooth((z - 2) / 4)
  if (z >= -26) return DECK_Y
  if (z >= -32) return TOWN_Y + (DECK_Y - TOWN_Y) * smooth((z + 32) / 6)
  return TOWN_Y
}

/**
 * 各层顶面相对地形的高度。道路三层是**真实厚度**（`slab()` 给侧壁），不是抬 0.06 的贴片：
 * 路肩 0.10 / 路缘 0.22 / 路面 0.34，层层压叠，近景读得出高度差。
 */
export const LIFT = {
  grass: 0.02,
  plaza: 0.03,
  seam: 0.045,
  /** 步行小径顶面 */
  path: 0.14,
  /** 路肩（路基）顶面 */
  shoulder: 0.1,
  /** 路缘顶面 */
  curb: 0.22,
  /** 路面顶面 */
  road: 0.34,
  /** 压在路面上的标线 / 箭头 */
  mark: 0.36,
  chevron: 0.37,
} as const

/** 道路三层截面：路肩外扩、路缘外扩、侧壁下探到地面以下的深度 */
export const ROAD = { shoulder: 0.62, curb: 0.26, foot: -0.05 } as const

// 各层共用坡带的采样线；小数行对应坡上的固定行道树、路灯。
const SLOPE_ROWS = [[-33, -32, -31.2, -31, -30.4, -30, -29, -28, -27, -26], [2, 2.7, 3, 4, 5, 6]] as const

function isSlopeBand(from: number, to: number): boolean {
  return SLOPE_ROWS.some((rows) => from >= rows[0] && to <= rows[rows.length - 1]!)
}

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

/** 沿 z 的采样切点：坡带里逐格采样，其余按 `step`。地面片与侧壁共用，保证不裂缝。 */
function zCuts(z0: number, z1: number): number[] {
  return [z0, ...SLOPE_ROWS.flat().filter((z) => z > z0 && z < z1), z1]
}

function forEachCell(x0: number, x1: number, z0: number, z1: number, step: number, cb: (xa: number, xb: number, za: number, zb: number) => void): void {
  const cuts = zCuts(z0, z1)
  for (let i = 1; i < cuts.length; i++) {
    const from = cuts[i - 1]!
    const to = cuts[i]!
    // 坡带里只有 z 方向需要逐格采样；height 与 x 无关，x 方向按 step 走不会裂缝
    const stride = isSlopeBand(from, to) ? 1 : step
    for (let za = from; za < to - 1e-6; za += stride) {
      const zb = Math.min(za + stride, to)
      for (let xa = x0; xa < x1 - 1e-6; xa += step) {
        cb(xa, Math.min(xa + step, x1), za, zb)
      }
    }
  }
}

export interface GroundOpt {
  lift?: number
  step?: number
  stripIndex?: number
}

export function ground(k: GeoKit, role: string, x0: number, x1: number, z0: number, z1: number, opt: GroundOpt = {}): void {
  const lift = (opt.lift ?? LIFT.grass) + (opt.stripIndex ?? 0) * 0.005
  const b = k.groundBucket(role)
  forEachCell(x0, x1, z0, z1, opt.step ?? 2, (xa, xb, za, zb) => {
    const ya = sampledHeight(x0, za) + lift
    const yb = sampledHeight(x0, zb) + lift
    k.pushGroundTri(b, xa, ya, za, xa, yb, zb, xb, yb, zb)
    k.pushGroundTri(b, xa, ya, za, xb, yb, zb, xb, ya, za)
  })
}

/** 四边形按期望朝向发两个三角形：法线与 `(nx, ny, nz)` 反向时翻转绕序（免得背向被剔除）。 */
function quadFacing(k: GeoKit, b: Bucket, p: readonly number[], nx: number, ny: number, nz: number): void {
  const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!
  const vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
  if (cx * nx + cy * ny + cz * nz >= 0) {
    k.pushGroundTri(b, p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!, p[6]!, p[7]!, p[8]!)
    k.pushGroundTri(b, p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[9]!, p[10]!, p[11]!)
  } else {
    k.pushGroundTri(b, p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[3]!, p[4]!, p[5]!)
    k.pushGroundTri(b, p[0]!, p[1]!, p[2]!, p[9]!, p[10]!, p[11]!, p[6]!, p[7]!, p[8]!)
  }
}

/** 竖直侧壁：上沿跟着地形走，下沿压到给定的绝对高度（两端各给一个，坡上才不会出现斜底）。 */
function wall(k: GeoKit, b: Bucket, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ayBot: number, byBot: number, nx: number, nz: number): void {
  quadFacing(k, b, [ax, ay, az, bx, by, bz, bx, byBot, bz, ax, ayBot, az], nx, 0, nz)
}

export interface SlabOpt {
  top?: number
  bottom?: number
  step?: number
  stripIndex?: number
  z0Wall?: false
  z1WallFrom?: number
}

/** 有厚度的地面块：顶面 + 四周侧壁（顶面贴地形，侧壁下探到 `bottom`）。 */
export function slab(k: GeoKit, role: string, x0: number, x1: number, z0: number, z1: number, opt: SlabOpt = {}): void {
  const add = (opt.stripIndex ?? 0) * 0.005
  const top = (opt.top ?? LIFT.grass) + add
  const foot = (opt.bottom ?? ROAD.foot) + add
  const step = opt.step ?? 2
  const b = k.groundBucket(role)
  forEachCell(x0, x1, z0, z1, step, (xa, xb, za, zb) => {
    const ya = sampledHeight(x0, za) + top
    const yb = sampledHeight(x0, zb) + top
    k.pushGroundTri(b, xa, ya, za, xa, yb, zb, xb, yb, zb)
    k.pushGroundTri(b, xa, ya, za, xb, yb, zb, xb, ya, za)
  })
  // 南北侧壁：height 与 x 无关，粗步长也不会裂缝
  for (const [z, nz] of [[z0, -1], [z1, 1]] as const) {
    if (nz === -1 && opt.z0Wall === false) continue
    const start = nz === 1 ? (opt.z1WallFrom ?? x0) : x0
    const y = sampledHeight(x0, z) + top
    const yb = sampledHeight(x0, z) + foot
    for (let xa = start; xa < x1 - 1e-6; xa += 8) wall(k, b, xa, y, z, Math.min(xa + 8, x1), y, z, yb, yb, 0, nz)
  }
  // 东西侧壁：沿 z 走，必须跟地形的折线采样
  const cuts = zCuts(z0, z1)
  for (const [x, nx] of [[x0, -1], [x1, 1]] as const) {
    for (let i = 1; i < cuts.length; i++) {
      const from = cuts[i - 1]!
      const to = cuts[i]!
      const stride = isSlopeBand(from, to) ? 1 : step
      for (let za = from; za < to - 1e-6; za += stride) {
        const zb = Math.min(za + stride, to)
        wall(k, b, x, sampledHeight(x, za) + top, za, x, sampledHeight(x, zb) + top, zb, sampledHeight(x, za) + foot, sampledHeight(x, zb) + foot, nx, 0)
      }
    }
  }
}

/** 路面 / 小径覆盖到的落脚高度：动件与路边杆件按它对地，不会陷进路面或悬空。 */
interface Surface {
  x0: number
  x1: number
  z0: number
  z1: number
  top: number
}

/**
 * 落脚高度索引。**跟着当前这座城（`GeoKit`）走**：建城时登记道路 / 小径，销毁即弃——
 * 不再是模块全局，否则重建地图会把上一座城的路表一起带上（越建越慢，且首建 / 重建的同一点高度会不同）。
 */
export class SurfaceIndex {
  private readonly items: Surface[] = []

  get size(): number {
    return this.items.length
  }

  add(surface: Surface): void {
    this.items.push(surface)
  }

  /** 该点被路面 / 小径盖住的最高一层（没有路面时是 0）。 */
  liftAt(x: number, z: number): number {
    let top = 0
    for (const s of this.items) {
      if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && s.top > top) top = s.top
    }
    return top
  }
}

/** 落脚高度：地形 + 该点被路面 / 小径盖住的最高一层（没有路面时就是 `lift`）。 */
export function surfaceY(x: number, z: number, lift: number = LIFT.grass, surfaces?: SurfaceIndex): number {
  return height(x, z) + Math.max(lift, surfaces ? surfaces.liftAt(x, z) : 0)
}

type LandPoint = readonly [x: number, y: number, z: number]

export const LAND = { left: -240, right: 320, back: -122, front: 14, dockLeft: -66, dockRight: 84 } as const

/** 港池缺口（x∈[-14,4]）由港池自己的岸壁收口，前缘土立面在这里断开。 */
const BASIN = { x0: -14.5, x1: 4.5 } as const

/**
 * 沙滩段：岸壁在这里开口。沙面先平（陆侧看得见）后降（海侧看得见），
 * 水线落在台地边界之内，两端由收口面封住。
 */
export const BEACH = { x0: 98, x1: 146, zs: LAND.front, zf: 20.5, ze: 26.5, ys: QUAY_Y + 0.04, ye: -0.3 } as const

/** 侧缘斜坡宽：与 `uplands` 向外延伸的那一列同宽（x=left-38 / right+38，y=-0.8），两头正好对上。 */
const SIDE_BANK = 38

/**
 * 地形四缘：前缘是垂直土立面（岸线厚度由它 + 岸壁读出），**侧缘改成入水斜坡**——
 * 垂直切边在远景平移后仍会露在画面里（硬边 / 侧壁），斜坡落到水下就读作岸坡。
 * 角色仍复用 `seam`（不新增材质）。
 */
export function coast(k: GeoKit): void {
  const { left, right, back, front } = LAND
  const b = k.groundBucket('seam')
  const sideZ = [back, -116, -80, -52, -39, ...SLOPE_ROWS[0], ...SLOPE_ROWS[1], front]
  for (const side of [-1, 1]) {
    const x = side < 0 ? left : right
    const xo = x + side * SIDE_BANK
    for (let i = 1; i < sideZ.length; i++) {
      const za = sideZ[i - 1]!
      const zb = sideZ[i]!
      quadFacing(k, b, [x, height(x, za) + LIFT.grass, za, x, height(x, zb) + LIFT.grass, zb, xo, -0.8, zb, xo, -0.8, za], side, 1, 0)
    }
    // 斜坡在前缘那一头的收口（否则从海侧看进去是个开口三角形）；绕序按 +z 法线给
    const y = QUAY_Y + LIFT.grass
    if (side > 0) k.pushGroundTri(b, x, y, front, x, -0.8, front, xo, -0.8, front)
    else k.pushGroundTri(b, x, y, front, xo, -0.8, front, x, -0.8, front)
  }
  // 前缘：y 恒为 QUAY_Y，粗步长即可；沙滩段与港池缺口留给沙滩 / 港池岸壁
  for (const [xa, xb] of [[left, BASIN.x0], [BASIN.x1, BEACH.x0], [BEACH.x1, right]] as const) {
    const y = QUAY_Y + LIFT.grass
    for (let x = xa; x < xb - 1e-6; x += 8) wall(k, b, x, y, front, Math.min(x + 8, xb), y, front, -0.8, -0.8, 0, 1)
  }
}

/** 沙滩：平沙带 + 沙坡 + 两端收口。 */
export function beach(k: GeoKit): void {
  const { x0, x1, zs, zf, ze, ys, ye } = BEACH
  const b = k.groundBucket('field3') // 沙色复用 `field3`，不新增材质
  quadFacing(k, b, [x0, ys, zs, x1, ys, zs, x1, ys, zf, x0, ys, zf], 0, 1, 0)
  quadFacing(k, b, [x0, ys, zf, x1, ys, zf, x1, ye, ze, x0, ye, ze], 0, 1, 0)
  for (const [x, nx] of [[x0, -1], [x1, 1]] as const) {
    quadFacing(k, b, [x, ys, zs, x, ys, zf, x, -0.8, zf, x, -0.8, zs], nx, 0, 0)
    quadFacing(k, b, [x, ys, zf, x, ye, ze, x, -0.8, ze, x, -0.8, zf], nx, 0, 0)
  }
}

/**
 * 岸壁：临水立面 + 压顶亮带 + 陆侧草坡。立面整体外移，不与地形前缘土立面共面（否则 z-fighting 成横向锯齿）。
 * `exposed` 标出两端是否真的是端头：只有端头才让压顶出挑 / 补收口三角形，
 * 相邻岸段接缝处不再叠出同高重面。
 */
export function quayWall(k: GeoKit, x0: number, x1: number, bank = 'grass2', exposed: readonly [boolean, boolean] = [true, true]): void {
  const { front } = LAND
  const y = QUAY_Y + LIFT.grass
  const w = x1 - x0
  const cx = (x0 + x1) / 2
  // 立面 z∈[front+0.15, front+0.85]：前缘土立面在 z=front，两者差 0.15
  k.box('quayWall', cx, -3, front + 0.5, w, y + 3, 0.7, { ink: false })
  // 压顶 z∈[front-0.05, front+0.95]，顶面高过地形 0.18；出挑只给真正暴露的端头
  const capX0 = x0 - (exposed[0] ? 0.05 : 0)
  const capX1 = x1 + (exposed[1] ? 0.05 : 0)
  k.box('cap', (capX0 + capX1) / 2, y, front + 0.45, capX1 - capX0, 0.18, 1.0, { ink: false })
  // 陆侧坡：坡顶贴平压顶顶面，把压顶读作「坡顶上的压顶石」，不再像浮在地上的细灰条
  const b = k.groundBucket(bank)
  const zb = front - 0.6
  const zt = front - 0.05
  quadFacing(k, b, [x0, y, zb, x1, y, zb, x1, y + 0.18, zt, x0, y + 0.18, zt], 0, 1, 0)
  // 两端收口三角形：x0 朝 -x、x1 朝 +x；接缝处两端都不补（相邻岸段的坡面已经接上）
  if (exposed[0]) k.pushGroundTri(b, x0, y, zb, x0, y, zt, x0, y + 0.18, zt)
  if (exposed[1]) k.pushGroundTri(b, x1, y, zb, x1, y + 0.18, zt, x1, y, zt)
}

/**
 * 浪线：岸壁脚下一道、沙滩水线一道，都是**连续长条**（原来 15 段虚线与沙滩那道不一致）。
 * 底面压在水下，不与海面共面。
 */
export function foam(k: GeoKit, walls: readonly (readonly [number, number])[]): void {
  const { x0, x1, zf, ze, ys, ye } = BEACH
  // 沙坡与海面（y = 0）的交线
  const zl = zf + ((ze - zf) * ys) / (ys - ye)
  // 浪线角色复用 `mark`（不新增材质）；底面压在水下，不与海面共面
  k.box('mark', (x0 + x1) / 2, 0.02, zl - 0.28, x1 - x0, 0.12, 0.5, { ink: false })
  for (const [a, b] of walls) {
    k.box('mark', (a + b) / 2, 0.02, LAND.front + 1.0, b - a, 0.1, 0.34, { ink: false })
  }
}

export function uplands(k: GeoKit): void {
  const { left, right, back } = LAND
  // 两道山用同一张地皮，山脚没有独立叠片的平接缝。保留山体取样对共享种子的推进。
  const peaks = (count: number, start: number, stride: number, span: number, tall: number) => Array.from({ length: count }, (_, i) => ({
    x: start + i * stride + k.rnd() * 22,
    drift: (k.rnd() - 0.5) * 30,
    span: span + k.rnd() * 24,
    rise: tall + k.rnd() * tall,
    tilt: k.rnd() - 0.5,
  }))
  const near = peaks(12, -250, 52, 41, 22)
  const far = peaks(11, -282, 60, 45, 29)
  const xs = [left - 38, ...Array.from({ length: 41 }, (_, i) => left + (right - left) * i / 40), right + 38].reverse()
  const row = (z: number, base: number, hills: typeof near = [], gain = 0): LandPoint[] => xs.map((x) => {
    const taper = smooth(Math.max(0, Math.min(1, (x - left) / 70, (right - x) / 70)))
    const touch = hills.map((peak) => {
      const d = (x - peak.x) / peak.span
      const w = Math.max(0, 1 - Math.abs(d))
      return { y: w * peak.rise, z: w * (peak.drift + d * peak.tilt * 16) }
    })
    const rise = Math.max(0, ...touch.map((p) => p.y))
    const drift = touch.reduce((a, p) => a + p.z, 0)
    const end = x < left || x > right
    return [x, end ? -0.8 : base + rise * gain * taper, z + drift * gain * taper]
  })
  const rows = [
    row(back, TOWN_Y + LIFT.grass),
    row(-140, 8, near, 0.22),
    row(-166, 11, near, 0.92),
    row(-200, 8, near, 0.24),
    row(-244, 12, far, 0.95),
    row(-291, 4, far, 0.26),
    row(-342, -0.8),
  ]
  // 近山 / 远山分别走 `hill` / `hillFar` 角色：它们不吃方向光（背面不死黑），
  // 夜里压成比天空更暗的剪影、黄昏提前进剪影。走普通批（不是地面批）才能复用既有材质，不新增 reg。
  const hills: [string, number[]][] = [['hill', []], ['hillFar', []]]
  for (let i = 1; i < rows.length; i++) {
    const inner = rows[i - 1]!
    const outer = rows[i]!
    const out = hills[i <= 3 ? 0 : 1]![1]
    for (let j = 1; j < inner.length; j++) {
      const a = inner[j - 1]!
      const b = inner[j]!
      const c = outer[j]!
      const d = outer[j - 1]!
      out.push(...a, ...d, ...c, ...a, ...c, ...b)
    }
  }
  for (const [role, v] of hills) if (v.length) k.addGeom(role, k.rawGeom(v), { x: 0, y: 0, z: 0, ink: false })

  const islands: number[] = []
  for (const [x, z, w, d, h, phase] of [
    [-180, -420, 72, 24, 28, 0.4], [-46, -447, 92, 32, 55, 2.1],
    [119, -451, 68, 25, 35, 1.5], [230, -416, 47, 22, 23, 2.7],
    [390, -132, 49, 42, 24, 1.2], [469, -204, 65, 52, 36, 2.7],
  ] as const) {
    const rim = (i: number, upper: boolean): LandPoint => {
      const a = i * Math.PI / 6
      const shape = 1 + 0.15 * Math.sin(a * 3 + phase)
      const scale = upper ? 0.53 : 1
      return [x + Math.cos(a) * w * shape * scale, upper ? h * (0.32 + 0.16 * Math.sin(a * 2 + phase)) : -0.8, z + Math.sin(a) * d * shape * scale]
    }
    const peak: LandPoint = [x - w * 0.17, h, z - d * 0.28]
    for (let i = 0; i < 12; i++) {
      const a = rim(i, false)
      const b = rim(i + 1, false)
      const c = rim(i, true)
      const d1 = rim(i + 1, true)
      islands.push(...a, ...c, ...d1, ...a, ...d1, ...b, ...c, ...peak, ...d1)
    }
  }
  k.addGeom('hillFar', k.rawGeom(islands), { x: 0, y: 0, z: 0, ink: false })
}

/** 道路：路肩（最宽最矮）→ 路缘 → 路面三层真实厚度；同时登记落脚高度供动件 / 杆件对地。 */
export function road(k: GeoKit, role: string, x0: number, x1: number, z0: number, z1: number, stripIndex = 0): void {
  const { left, right } = LAND
  const alongX = x1 - x0 >= z1 - z0
  const grow = (d: number): [number, number, number, number] => alongX
    ? [x0, x1, z0 - d, z1 + d]
    : [Math.max(x0 - d, left), Math.min(x1 + d, right), z0, z1]
  const layers: [string, number, number][] = [['shoulder', ROAD.shoulder, LIFT.shoulder], ['curb', ROAD.curb, LIFT.curb]]
  for (const [layer, d, top] of layers) {
    const [a, b, c, e] = grow(d)
    // 路肩和路缘用粗步长：顶面大部分被上层盖住。
    slab(k, layer, a, b, c, e, { top, bottom: ROAD.foot, stripIndex, step: 8 })
    k.surfaces.add({ x0: a, x1: b, z0: c, z1: e, top: top + stripIndex * 0.005 })
  }
  slab(k, role, x0, x1, z0, z1, { top: LIFT.road, bottom: ROAD.foot, stripIndex })
  k.surfaces.add({ x0, x1, z0, z1, top: LIFT.road + stripIndex * 0.005 })
}

/** 回流道西侧等宽转角：每层共边，接缝只铺顶面，不留横穿开口的侧壁。 */
export function westRefluxElbow(k: GeoKit): void {
  // At the harbor end, butt against the existing asphalt instead of overlapping it at the same height.
  const west = -64, inner = -60, east = 30, north = -57, join = -53, south = 5.4
  for (const [role, edge, top] of [['shoulder', ROAD.shoulder, LIFT.shoulder], ['curb', ROAD.curb, LIFT.curb]] as const) {
    // Only the exposed rim: no curb under the other road where depth bias can bring it through.
    for (const [x0, x1, z0, z1] of [
      [west - edge, west, north - edge, south], [west, east, north - edge, north],
      [inner, east, join, join + edge], [inner, inner + edge, join + edge, south],
    ] as const) {
      slab(k, role, x0, x1, z0, z1, { top, step: 8 })
      k.surfaces.add({ x0, x1, z0, z1, top })
    }
  }
  const top = LIFT.road
  slab(k, 'road', west, east, north, join, { top, z1WallFrom: inner })
  slab(k, 'road', west, inner, join, south, { top, z0Wall: false, z1WallFrom: inner })
  k.surfaces.add({ x0: west, x1: east, z0: north, z1: join, top })
  k.surfaces.add({ x0: west, x1: inner, z0: join, z1: south, top })
}

/** 步行小径：石色路面，两侧用低窄路缘收边。 */
export function path(k: GeoKit, x0: number, x1: number, z0: number, z1: number): void {
  const edge = 0.12
  const lift = LIFT.path - 0.03
  if (x1 - x0 >= z1 - z0) {
    ground(k, 'curb', x0, x1, z0 - edge, z0, { lift })
    ground(k, 'curb', x0, x1, z1, z1 + edge, { lift })
  } else {
    ground(k, 'curb', x0 - edge, x0, z0, z1, { lift })
    ground(k, 'curb', x1, x1 + edge, z0, z1, { lift })
  }
  slab(k, 'walkway', x0, x1, z0, z1, { top: LIFT.path, bottom: ROAD.foot })
  k.surfaces.add({ x0, x1, z0, z1, top: LIFT.path })
}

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

export const plinth = (k: GeoKit, x: number, z: number, w: number, d: number, h = 0.45, lift: number = LIFT.grass): void => {
  k.box('base', x, surfaceY(x, z, lift, k.surfaces), z, w, h, d)
}

export function lamp(k: GeoKit, x: number, z: number, h = 3.2, lift: number = LIFT.grass): void {
  const y = surfaceY(x, z, lift, k.surfaces)
  k.cyl('iron', x, y, z, 0.07, 0.09, h, 8, { ink: false })
  k.box('lampHead', x, y + h, z, 0.34, 0.26, 0.34, { ink: false })
  k.glow(x, y + 0.14, z, 5.4)
}

/** 树：锥形分层冠（不再是两个方块叠罗汉）；树干按细杆口径给 8 边。 */
export function tree(k: GeoKit, x: number, z: number, s = 1, kind?: string, lift: number = LIFT.grass): void {
  const y = surfaceY(x, z, lift, k.surfaces)
  const role = kind ?? k.pick(['leaf', 'leaf2', 'leaf3'])
  const turn = k.rnd() * Math.PI
  k.cyl('trunk', x, y, z, 0.15 * s, 0.22 * s, 1.4 * s, 8, { ink: false })
  k.cone(role, x, y + 0.95 * s, z, 1.32 * s, 2.5 * s, 8, { ry: turn })
  k.cone(role, x, y + 2.1 * s, z, 0.96 * s, 2.1 * s, 8, { ry: turn + 0.45 })
}

export function crateStack(k: GeoKit, x: number, z: number, cols: number, rows: number, skip = 0, lift: number = LIFT.grass): void {
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (k.rnd() < 0.12 + skip) continue
      const cx = x + c * 1.25
      const cz = z + r * 1.25
      k.box(k.pick(CRATES), cx, surfaceY(cx, cz, lift, k.surfaces), cz, 1.1, 1.1, 1.1, { ry: (k.rnd() - 0.5) * 0.12 })
    }
  }
}
