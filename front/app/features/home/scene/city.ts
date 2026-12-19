/**
 * 城市肌理与物料线：地坪 / 道路 / 回流道 / 城郊 / 树 / 路灯 / 管廊索道 / 货场 / 防波堤。
 * 连接端语汇：管子 / 缆绳不直接插到房子边上，一律经「中继（门套 / 站房 / 立管塔）→ 过渡（栈桥 /
 * 溜槽）→ 建筑上的口（悬挑接货口 / 顶置料斗）」三段进建筑。接货口一律悬挑在立面上，不落地、不压路。
 */
import type { BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { GeoKit } from './geometry'
import { FLOWS as FLOW_SEMANTICS } from './flowSemantics'
import { TRUNK_DASH_SEGMENTS } from './routes'
import { BEACH, DECK_Y, LAND, LIFT, QUAY_Y, ROAD, TOWN_Y, beach, coast, crateStack, dashes, dashesZ, foam, ground, height, lamp, path, quayWall, road, slab, tree, uplands, westRefluxElbow } from './terrain'

export type PipeSegment = 'trunk-tag' | 'trunk-embedding' | 'furnace-feed'
export type CableSegment = 'board-cable' | 'report-cable'

export type FlowDef = {
  a: [number, number]
  b: [number, number]
  y: number
  /** 高位斜管：无门形架 */
  hang?: boolean
  /** 两端是否建索道站房 */
  st?: [boolean, boolean]
} & ({ kind: 'pipe'; segment: PipeSegment } | { kind: 'rope'; segment: CableSegment })

export const FURNACE_RISER = { at: [41.2, -8.6], bottom: DECK_Y + 3.4, top: DECK_Y + 9.5 } as const

/** 三张水泥地坪（与 ground 调用同源）：树 / 中景避让的硬面清单之一。 */
export const SLABS = [
  { x0: 10, x1: 78, z0: -10, z1: -2 },
  { x0: 44, x1: 130, z0: -26, z1: -10 },
  { x0: 14, x1: 108, z0: -52, z1: -39 },
] as const

/** 树心距硬面矩形边界的余量（树冠半径 + 路缘）。 */
export const HARD_MARGIN = 1.0

/** 硬面判定：三张地坪 + `SurfaceIndex` 登记的全部道路 / 小径（可按余量外扩）。 */
export function isHardSurface(k: Pick<GeoKit, 'surfaces'>, x: number, z: number, margin = HARD_MARGIN): boolean {
  return SLABS.some(r => x >= r.x0 - margin && x <= r.x1 + margin && z >= r.z0 - margin && z <= r.z1 + margin)
    || k.surfaces.covers(x, z, margin)
}

// 20 棵原本落在硬面上的树的新落点（最近软地；显式常量，不进共享随机序列）。
const SLAB3_RELOC: readonly (readonly [number, number])[] = [
  [57.5, -60.4], [62.5, -61.2], [67.5, -60.0], [72.5, -61.0], [77.5, -60.1], [82.5, -61.2],
]
const STREET_RELOC = new Map<number, readonly [number, number]>([
  [60, [65.2, -27.4]], [69, [56.8, -29.5]], [87, [101.5, -28.0]], [96, [115.5, -46.5]], [105, [116.5, -42.5]], // 96 / 105 原 (110.6,-45.8) / (110,-40.9) 让开北延路东缘
])
// V3 已删，保留避让坐标以维持共享随机序列（树位与 RELOCATED_TREES 口径不变）
const V3_RELOC = new Map<number, readonly [number, number]>([
  [3, [93.0, -27.6]], [9, [108.5, -27.5]],
])
const SLAB2_RELOC: readonly (readonly [number, number])[] = [
  [68.9, -27.4], [78.3, -27.4], [86.0, -27.4], [58.8, -27.4], [98.5, -27.4],
]
/** 挪位的 20 棵树新坐标（供单测断言余量与禁区）。 */
export const RELOCATED_TREES: readonly (readonly [number, number])[] = [
  ...SLAB3_RELOC, [55.0, -27.5], [52.0, -59.6], ...V3_RELOC.values(), ...SLAB2_RELOC, ...STREET_RELOC.values(),
]

/** 管腔输送 03 → 04 → 05（架空管廊）；索道吊厢 05 → 07 → 08（跨街跨主干道） */
const FLOW_GEOMETRY: readonly Omit<FlowDef, 'kind'>[] = [
  { segment: 'trunk-tag', a: [29, -8.6], b: [...FURNACE_RISER.at], y: FURNACE_RISER.bottom }, // 03 → 04：终点在立管塔
  { segment: 'trunk-embedding', a: [49.4, -6.6], b: [58.3, -6.6], y: DECK_Y + 3.4 }, // 04 → 05：绕开烟囱（z=-8.8），从窑门上方出料
  { segment: 'furnace-feed', a: [...FURNACE_RISER.at], b: [44.4, -5.4], y: FURNACE_RISER.top, hang: true }, // 04 顶置投料
  { segment: 'board-cable', a: [70, -10.8], b: [84.9, -14.6], y: 9.2, st: [true, true] }, // 05 → 07：两端站房
  { segment: 'report-cable', a: [104, -29.6], b: [94.5, -40.1], y: 11.4, st: [true, true] }, // 07 → 08：两端站房
]

export const FLOWS: readonly FlowDef[] = FLOW_GEOMETRY.map((geometry) => {
  const kind = FLOW_SEMANTICS.find(flow => flow.id === geometry.segment)?.carrier
  if (kind !== 'pipe' && kind !== 'rope') throw new Error(`Missing pipe or rope semantics: ${geometry.segment}`)
  return { ...geometry, kind } as FlowDef
})

const PIPE_SIDES = 10
const PIPE_RADIUS: Readonly<Record<PipeSegment, number>> = {
  'trunk-tag': 0.7,
  'furnace-feed': 0.7,
  // At the chimney the centerline has 0.624 of lateral clearance.
  'trunk-embedding': 0.62,
}

export function pipeBoreRadius(segment: PipeSegment): number {
  return PIPE_RADIUS[segment] * Math.cos(Math.PI / PIPE_SIDES)
}

const BOARD_ROPE = { a: [70, -16.1], b: [85.7, -16.1] } as const
export const ROPE_RAIL_LIFT = 0.02
export const ROPE_RAIL_OFFSET = 0.5
const ROPE_RAIL_THICKNESS = 0.09

export function ropeEndpoints(f: FlowDef): { a: readonly [number, number]; b: readonly [number, number] } {
  return f.segment === 'board-cable' ? BOARD_ROPE : f
}

function pipe(k: GeoKit, f: Extract<FlowDef, { kind: 'pipe' }>): BufferGeometry {
  const T = k.T
  const [x0, z0] = f.a
  const [x1, z1] = f.b
  const len = Math.hypot(x1 - x0, z1 - z0)
  const ang = Math.atan2(z0 - z1, x1 - x0)
  const mx = (x0 + x1) / 2
  const mz = (z0 + z1) / 2
  const radius = PIPE_RADIUS[f.segment]
  const underside = f.y - pipeBoreRadius(f.segment)
  if (!f.hang) {
    const legOffset = radius + 0.75
    const beamY = underside - 0.18
    // Keep the first embedding portal entirely beyond the chimney.
    for (let d = f.segment === 'trunk-embedding' ? 3.6 : 1.4; d < len - 0.6; d += 3.2) {
      const px = x0 + ((x1 - x0) * d) / len
      const pz = z0 + ((z1 - z0) * d) / len
      for (const s of [-legOffset, legOffset]) {
        const x = px + Math.sin(ang) * s
        const z = pz + Math.cos(ang) * s
        const gy = height(x, z)
        k.box('iron', x, gy, z, 0.2, beamY - gy, 0.2, { ry: ang })
      }
      k.box('iron', px, beamY, pz, 0.24, 0.18, 2 * legOffset + 0.4, { ry: ang })
    }
    const valve = f.segment === 'trunk-embedding' ? 'embeddingValve' : 'hazard'
    const plinth = 2 * radius - 0.1
    for (const [px, pz] of [f.a, f.b]) {
      k.box('iron', px, underside - 1, pz, plinth, 0.84, plinth)
      k.cyl(valve, px, underside - 0.16, pz, radius + 0.05, radius + 0.05, 0.16, 8, { ink: false })
    }
  }
  return new T.CylinderGeometry(radius, radius, len, PIPE_SIDES, 1, true)
    .rotateZ(Math.PI / 2).rotateY(ang).translate(mx, f.y, mz)
}

function pipePortal(k: GeoKit, x: number, y: number, z: number, radius: number): void {
  for (const s of [-1, 1]) {
    k.box('iron', x, y - radius - 0.2, z + s * (radius + 0.14), 0.4, 2 * radius + 0.28, 0.2, { ink: false })
  }
  k.box('cap', x, y + radius + 0.08, z, 0.68, 0.14, 2 * radius + 0.48, { ink: false })
}

/** 索道站房：缆绳进站房，塔从屋顶升起 */
function ropeStation(k: GeoKit, px: number, pz: number, fy: number, ang: number): void {
  const gy = height(px, pz)
  const w = 2.4
  const d = 2.0
  const h = 2.0
  const th = fy - gy - h
  k.box('stone', px, gy, pz, w, h, d)
  k.box('cap', px, gy + h, pz, w + 0.3, 0.18, d + 0.3, { ink: false })
  k.hip('roofMetal', px, gy + h + 0.18, pz, w + 0.5, 0.7, d + 0.5)
  k.box('winLit', px, gy + 0.8, pz + d / 2 + 0.06, 0.8, 0.9, 0.1, { ink: false })
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) k.box('iron', px + sx * 0.6, gy + h + 0.5, pz + sz * 0.6, 0.16, th - 0.5, 0.16)
  for (let q = 1; q <= 2; q++) k.box('iron', px, gy + h + 0.5 + ((th - 0.5) * q) / 3, pz, 1.5, 0.12, 1.5, { ink: false })
  k.box('iron', px, fy, pz, 0.5, 0.26, 2.4, { ry: ang })
  k.box('neon', px, fy + 0.26, pz, 0.3, 0.3, 0.3, { ink: false })
  k.shadow(px, pz, w, d, h + 1)
}

/** 悬挑接货口：平台 + 托梁 + 雨篷（py = 平台面高度，ry = 墙面朝向） */
function dock(k: GeoKit, px: number, py: number, pz: number, w: number, d: number, ry: number): void {
  k.box('cap', px, py - 0.2, pz, w, 0.2, d, { ry })
  for (const s of [-1, 1]) {
    const ox = Math.cos(ry) * s * (w / 2 - 0.25)
    const oz = -Math.sin(ry) * s * (w / 2 - 0.25)
    k.box('iron', px + ox, py - 0.44, pz + oz, 0.14, 0.24, d + 0.6, { ry, ink: false }) // 托梁，一头插入墙里
    k.box('iron', px + ox, py, pz + oz, 0.1, 1.85, 0.1, { ry, ink: false }) // 雨篷柱
  }
  k.box('roofMetal', px, py + 1.85, pz, w + 0.3, 0.14, d + 0.3, { ry })
}

/** 短栈桥：两条纵梁 + 铺板 + 栏杆（从站房接到接货口，转折就在这里） */
function gangway(k: GeoKit, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const T = k.T
  const dx = bx - ax
  const dz = bz - az
  const len = Math.hypot(dx, dz)
  const ang = Math.atan2(-dz, dx)
  const mx = (ax + bx) / 2
  const mz = (az + bz) / 2
  const my = (ay + by) / 2
  const tilt = Math.atan2(by - ay, len)
  const nx = Math.sin(ang)
  const nz = Math.cos(ang)
  for (const s of [-0.45, 0.45]) k.addGeom('iron', new T.BoxGeometry(len, 0.14, 0.12), { x: mx + nx * s, y: my - 0.1, z: mz + nz * s, ry: ang, rz: tilt, ink: false })
  k.addGeom('shoulder', new T.BoxGeometry(len, 0.08, 1.0), { x: mx, y: my, z: mz, ry: ang, rz: tilt, ink: false })
  for (const s of [-0.5, 0.5]) k.addGeom('iron', new T.BoxGeometry(len, 0.07, 0.07), { x: mx + nx * s, y: my + 0.55, z: mz + nz * s, ry: ang, rz: tilt, ink: false })
}

function ropeTower(k: GeoKit, x: number, z: number, y: number, flanks: readonly [number, number] = [z - 1.3, z + 1.3]): void {
  const head = y + ROPE_RAIL_LIFT + ROPE_RAIL_THICKNESS
  for (const pz of flanks) {
    const gy = height(x, pz)
    const h = head - gy
    for (const sx of [-1, 1]) k.box('iron', x + sx * 0.75, gy, pz, 0.2, h, 0.2)
    for (const q of [0.25, 0.5, 0.75]) k.box('iron', x, gy + h * q, pz, 1.7, 0.14, 0.2, { ink: false })
  }
  const [lo, hi] = flanks
  k.box('iron', x, head, (lo + hi) / 2, 1.7, 0.26, hi - lo + 0.2)
}

/** 跨街索道：格构塔（或站房）+ 双索 */
function ropeway(k: GeoKit, f: FlowDef): void {
  const { a, b } = ropeEndpoints(f)
  const [x0, z0] = a
  const [x1, z1] = b
  const dx = x1 - x0
  const dz = z1 - z0
  const hlen = Math.hypot(dx, dz)
  const ang = Math.atan2(-dz, dx)
  const mx = (x0 + x1) / 2
  const mz = (z0 + z1) / 2
  const nx = Math.sin(ang)
  const nz = Math.cos(ang)
  ;[a, b].forEach(([px, pz], i) => {
    if (f.st?.[i]) ropeStation(k, px, pz, f.y, ang)
    else ropeTower(k, px, pz, f.y)
  })
  // 报社索道跨主干道，中塔两侧落脚，不能在路中间种塔腿。
  ropeTower(k, mx, mz, f.y, f.segment === 'report-cable' ? [-40, -31] : undefined)
  for (const s of [-ROPE_RAIL_OFFSET, ROPE_RAIL_OFFSET]) k.box('iron', mx + nx * s, f.y + ROPE_RAIL_LIFT, mz + nz * s, hlen, ROPE_RAIL_THICKNESS, ROPE_RAIL_THICKNESS, { ry: ang, ink: false })
  k.shadow(mx, mz, Math.abs(dx) + 2, Math.abs(dz) + 2, 0.4)
}

function harborDetails(k: GeoKit, lighthouse: { x: number; z: number }): void {
  for (const x of [-55, -43, -23, 8, 20, 42, 54, 66]) {
    k.cyl('iron', x, QUAY_Y + 0.2, 14.5, 0.25, 0.31, 0.51, 8, { ink: false })
    k.cyl('iron', x, QUAY_Y + 0.71, 14.5, 0.38, 0.26, 0.16, 8, { ink: false })
  }
  for (const x of [-55, -23, 8, 42, 54, 66]) {
    ground(k, 'mark', x - 0.12, x + 0.12, 12.2, 13.3, { lift: 0.05 })
    ground(k, 'mark', x - 1.15, x + 1.15, 12.1, 12.33, { lift: 0.05 })
  }
  k.cyl('quayWall', lighthouse.x, QUAY_Y - 0.08, lighthouse.z, 2.42, 2.66, 0.22, 10, { ink: false })
  k.cyl('cap', lighthouse.x, QUAY_Y + 0.14, lighthouse.z, 2.16, 2.39, 0.2, 10, { ink: false })

  for (const [x, z, role] of [[-61, 29, 'red'], [-47, 42, 'red'], [-31, 51, 'red'], [-19, 32, 'leaf'], [-5, 45, 'leaf'], [11, 55, 'leaf']] as const) {
    k.cyl('iron', x, -0.23, z, 0.78, 0.65, 0.52, 8, { ink: false })
    k.cyl(role, x, 0.29, z, 0.48, 0.65, 0.72, 8, { ink: false })
    k.cyl('cap', x, 1.01, z, 0.38, 0.47, 0.15, 8, { ink: false })
  }
}

export function buildCityTexture(k: GeoKit, lighthouse: { x: number; z: number }): void {
  midground(k, mulberry32(MIDGROUND_SEED), buildCityBase(k, lighthouse))
}

/** 建城肌理本体（地坪 / 道路 / 树 / 管线…），返回 163 棵手摆树坐标供中景避让与单测断言。 */
export function buildCityBase(k: GeoKit, lighthouse: { x: number; z: number }): [number, number][] {
  const spots: [number, number][] = []
  const plant = (x: number, z: number, s?: number, kind?: string, lift?: number): void => {
    spots.push([x, z])
    tree(k, x, z, s, kind, lift)
  }
  const { left: L, right: R, dockLeft, dockRight } = LAND
  ground(k, 'grass2', L, dockLeft, 6, 14, { step: 6 })
  ground(k, 'quay', dockLeft, -14, 6, 14, { step: 4 })
  ground(k, 'quay', -14, 4, 6, 9, { step: 1.5 })
  ground(k, 'quay', 4, dockRight, 6, 14, { step: 4 })
  ground(k, 'grass2', dockRight, R, 6, 14, { step: 6 })
  ground(k, 'grass2', L, R, 2, 6, { step: 2 })
  ground(k, 'grass1', L, R, -26, 2, { step: 4 })
  ground(k, 'grass3', L, R, -32, -26, { step: 2 })
  // 田野是平的，省出的三角形留给海岸轮廓；坡带仍由 ground 保持原采样。
  ground(k, 'grass1', L, R, LAND.back, -32, { step: 12 })
  coast(k)
  beach(k)
  // 岸壁：整条海岸（港池缺口与沙滩段除外）。码头段陆侧是混凝土岸肩，郊外段是草坡。
  // 末两位标两端是否真端头：接缝处（dockLeft / dockRight）不出挑、不补收口，避免同高重面。
  const WALLS: [number, number, string, boolean, boolean][] = [
    [L, dockLeft, 'grass2', true, false], [dockLeft, -14.5, 'quay', false, true], [4.5, dockRight, 'quay', true, false],
    [dockRight, BEACH.x0, 'grass2', false, true], [BEACH.x1, R, 'grass2', true, true],
  ]
  for (const [a, b, bank, openA, openB] of WALLS) quayWall(k, a, b, bank, [openA, openB])
  foam(k, WALLS.map(([a, b]) => [a, b] as const))
  k.box('quayWall', -5, -3, 9.2, 18.8, QUAY_Y + 3, 0.6, { ink: false })
  k.box('quayWall', -14.2, -3, 11.6, 0.6, QUAY_Y + 3, 5.2, { ink: false })
  k.box('quayWall', 4.2, -3, 11.6, 0.6, QUAY_Y + 3, 5.2, { ink: false })
  k.box('cap', -5, QUAY_Y, 9.3, 18.8, 0.16, 0.7, { ink: false })

  // 三张共享地坪（slab2 从 x=44 铺到 130：⑦ 长街专用）
  ground(k, 'slab1', SLABS[0].x0, SLABS[0].x1, SLABS[0].z0, SLABS[0].z1, { lift: LIFT.plaza, step: 2 })
  ground(k, 'slab2', SLABS[1].x0, SLABS[1].x1, SLABS[1].z0, SLABS[1].z1, { lift: LIFT.plaza, step: 2 })
  ground(k, 'slab3', SLABS[2].x0, SLABS[2].x1, SLABS[2].z0, SLABS[2].z1, { lift: LIFT.plaza, step: 2 })
  for (let x = 12; x < 78; x += 8) ground(k, 'seam', x, x + 0.12, -10, -2, { lift: LIFT.seam, step: 2 })
  for (let x = 46; x < 130; x += 8) ground(k, 'seam', x, x + 0.12, -26, -10, { lift: LIFT.seam, step: 2 })
  for (let x = 16; x < 108; x += 8) ground(k, 'seam', x, x + 0.12, -52, -39, { lift: LIFT.seam, step: 2 })

  road(k, 'road', -16, 78, -2, 2, 0, [{ at: -16, half: 2 }]) // R3 港后货运路（V1 路口让口：V1 宽 4 → 半宽 2）
  // R3 东端收口：东端改到 x=78，横一条路缘封住端口（不留断头开口）
  slab(k, 'curb', 77.74, 78.26, -2.62, 2.62, { top: LIFT.curb })
  k.surfaces.add({ x0: 77.74, x1: 78.26, z0: -2.62, z1: 2.62, top: LIFT.curb })
  road(k, 'street', 14, 108, -14, -10, 0, [{ at: 37.5, half: 1.5 }]) // R2 版块街（V2 路口让口）
  road(k, 'road', L, R, -39, -32, 0, [
    { at: -16, half: 2 }, { at: 37.5, half: 1.5 }, { at: 110.5, half: 1.5 }, { at: -62, half: 2 }, { at: -7.5, half: 1.5 },
  ]) // R5 城区主干道（各纵街 / 回流道 / 中带北延路让口）
  road(k, 'road', -18, -14, -32, 9.4, 1) // V1 纵街：港 → 城
  road(k, 'street', 36, 39, -32, -14) // V2
  road(k, 'street', -24, 34, 9.4, 11.4, 0, [{ at: -16, half: 2 }]) // R1 港前路（V1 路口让口）
  dashes(k, -16, 78, 0)
  dashes(k, L + 10, R - 10, -35.5, 0.3, 5, 2.6)
  dashesZ(k, -32, 11, -16)

  // 回流道 ⑩ → ⑨ → ①：改走 R5 主干道，南北段从 R5 南缘起不再切西田块
  const turnWest = -64 - ROAD.shoulder
  westRefluxElbow(k)
  road(k, 'road', turnWest, -44, 5.4, 9.4)
  path(k, 26.5, 34.5, -47, -45.4) // 读者步行小径：阅览室 → 咨询处
  for (const [a, b] of TRUNK_DASH_SEGMENTS) { // 回流道标线：与全城统一用虚线（不再是箭头）
    if (a[1] === b[1]) dashes(k, Math.min(a[0], b[0]), Math.max(a[0], b[0]), a[1], 0.3, 5, 2.6, LIFT.chevron)
    else dashesZ(k, Math.min(a[1], b[1]), Math.max(a[1], b[1]), a[0], 0.3, 5, 2.6, LIFT.chevron)
  }
  crateStack(k, 58, -49, 4, 2, 0.25, LIFT.plaza) // 08 西侧空地：货场 + 树
  for (let i = 0; i < 6; i++) {
    k.rnd(); k.rnd() // 保持共享随机序列（原 x / z 取样）
    const s = 0.8 + k.rnd() * 0.25
    const [tx, tz] = SLAB3_RELOC[i]!
    plant(tx, tz, s)
  }

  const fields = ['field1', 'field2', 'field3'] as const
  for (let i = 0; i < 14; i++) {
    const x0 = -200 + i * 12
    ground(k, fields[i % 3]!, x0, x0 + 11, -96, -64, { lift: LIFT.plaza, step: 6 })
    ground(k, fields[(i + 1) % 3]!, x0, x0 + 11, -64, -42, { lift: LIFT.plaza, step: 6 })
    const x1 = 124 + i * 12
    ground(k, fields[(i + 2) % 3]!, x1, x1 + 11, -96, -64, { lift: LIFT.plaza, step: 6 })
    ground(k, fields[i % 3]!, x1, x1 + 11, -64, -42, { lift: LIFT.plaza, step: 6 })
  }
  const FARMS: readonly (readonly [number, number])[] = [[-150, -72], [-96, -78], [-40, -72], [150, -74], [206, -68], [-180, -112], [250, -106], [20, -100]]
  for (let i = 0; i < FARMS.length; i++) {
    const [fx, fz] = FARMS[i]!
    // 农舍变体：开间 / 进深 / 檐高 / 屋面 / 墙色 / 烟囱都不同，不再是八栋一模一样的盒子
    const y = height(fx, fz)
    const w = 5.4 + (i % 3) * 0.8
    const d = 4.2 + (i % 2) * 0.9
    const h = 2.6 + (i % 4) * 0.25
    k.box(i % 2 ? 'plaster' : 'brick', fx, y, fz, w, h, d)
    k.gable(['roofRed', 'roofGrey', 'roofGreen', 'roofMetal'][i % 4]!, fx, y + h, fz, w + 0.6, 1.5 + (i % 3) * 0.25, d + 0.6)
    k.facadeDoor('trunk', fx - w * 0.22, y, fz + d / 2, 1.0, 1.9)
    k.facadeWindow(i % 2 ? 'winLit' : 'win', fx + w * 0.22, y + 1.0, fz + d / 2, 1.0, 1.0)
    if (i % 2 === 0) {
      k.box('brickDark', fx + w * 0.28, y + h + 0.3, fz - d * 0.16, 0.6, 1.7, 0.6)
      k.box('cap', fx + w * 0.28, y + h + 2.0, fz - d * 0.16, 0.8, 0.14, 0.8, { ink: false })
    }
  }
  for (let i = 0; i < 16; i++) {
    const x = -140 + i * 6 + k.rnd() * 2
    plant(x, -61 + k.rnd() * 2, 0.9 + k.rnd() * 0.5, 'leaf2', (x + 200) % 12 <= 11 ? LIFT.plaza : LIFT.grass)
  }
  for (let i = 0; i < 12; i++) {
    const x = 130 + i * 7 + k.rnd() * 2
    plant(x, -59 + k.rnd() * 2, 0.9 + k.rnd() * 0.5, 'leaf', (x - 124) % 12 <= 11 ? LIFT.plaza : LIFT.grass)
  }
  for (let i = 0; i < 22; i++) plant(-230 + k.rnd() * 500, -102 - k.rnd() * 18, 1.0 + k.rnd() * 0.8)
  uplands(k)

  // 行道树与路灯。x∈[12,60] 让开：原来这排正挡在 ⑨/⑩ 正面；⑦ 货场（x≥86）不放路灯，12 条线就是主角
  for (let x = -120; x <= 200; x += 9) {
    // V3 已删，保留避让 predicate 以维持共享随机序列
    if (Math.abs(x - 82) < 5 || Math.abs(x + 16) < 5 || (x > 12 && x < 60)) continue
    const reloc = STREET_RELOC.get(x)
    if (reloc) plant(reloc[0], reloc[1], 0.8 + k.rnd() * 0.3)
    else plant(x, -40.8, 0.8 + k.rnd() * 0.3, undefined, x >= 14 && x <= 108 ? LIFT.plaza : LIFT.grass)
  }
  plant(13.4, -42.6, 0.85)
  plant(55.0, -27.5, 0.85) // 原 (54.6,-42.2) 在 slab3 硬面上
  plant(52.0, -59.6, 0.8) // 原 (56.8,-46.6) 在 slab3 硬面上
  for (let x = -120; x <= 200; x += 9) {
    // V3 已删，保留避让 predicate 以维持共享随机序列
    if (Math.abs(x - 82) < 5 || Math.abs(x + 16) < 5) continue
    // 5b.5：原挡在 ⑦ 站房入口的 x=87 那棵挪到站房北侧草地（只改坐标，plant+tree 的 3 拍共享随机不变）
    if (x === 87) plant(91.5, -30.0, 0.8 + k.rnd() * 0.3)
    else plant(x, -30.4, 0.8 + k.rnd() * 0.3)
  }
  for (let x = -110; x <= 190; x += 18) lamp(k, x, -31.2)
  for (let x = -12; x <= 80; x += 14) lamp(k, x, 2.7)
  for (let x = 18; x <= 82; x += 16) lamp(k, x, -14.4, undefined, x >= 44 ? LIFT.plaza : LIFT.grass)
  for (let x = 40; x <= 108; x += 17) lamp(k, x, -52.6)
  for (const z of [-48, -22, -6, 4]) lamp(k, -13.2, z)
  lamp(k, 85.4, -12.5, undefined, LIFT.plaza) // ⑦ 西山墙外人行道侧：-12.5 在 slab2、索道站房以北（原 -48 已删）
  lamp(k, 85.4, -4) // 同上：-4 在 slab2 北缘 -10 外，落草地；原 -30 与 R5 路灯 (88,-31.2) 成对已删
  for (let i = 0; i < 10; i++) {
    const tx = 14 + k.rnd() * 90
    const z = -27.8 - k.rnd() * 0.4
    const reloc = V3_RELOC.get(i)
    if (reloc) plant(reloc[0], reloc[1], 0.7)
    else plant(tx > 99 && tx < 109 ? tx + 14 : tx, z, 0.7) // x∈[99,109] 让开 07 出发站房
  }
  for (let i = 0; i < 12; i++) plant(-40 + k.rnd() * 24, -4 - k.rnd() * 6, 0.8)
  for (let i = 0; i < 8; i++) plant(134 + k.rnd() * 14, -26 + k.rnd() * 20, 0.8) // 07 长街往东扩到 x≈126，树挪到东侧外
  for (let i = 0; i < 6; i++) plant(24 + k.rnd() * 10, -24 + k.rnd() * 8, 0.75)

  const pipeShells: BufferGeometry[] = []
  for (const f of FLOWS) {
    if (f.kind === 'pipe') pipeShells.push(pipe(k, f))
    else ropeway(k, f)
  }
  pipePortal(k, 29.6, DECK_Y + 3.4, -8.6, PIPE_RADIUS['trunk-tag'])
  pipePortal(k, 49.7, DECK_Y + 3.4, -6.6, PIPE_RADIUS['trunk-embedding'])
  pipePortal(k, 57.9, DECK_Y + 3.4, -6.6, PIPE_RADIUS['trunk-embedding'])
  { // 04 顶置投料：立管塔接高位斜管，横撑绕开管腔。
    const { at: [rx, rz], bottom: y0, top: y1 } = FURNACE_RISER
    const radius = PIPE_RADIUS['furnace-feed']
    const flank = radius + 0.24
    pipeShells.push(new k.T.CylinderGeometry(radius, radius, y1 - y0, PIPE_SIDES, 1, true).translate(rx, (y0 + y1) / 2, rz))
    for (const s of [-flank, flank]) {
      k.box('iron', rx + s, DECK_Y, rz, 0.18, y1 - DECK_Y, 0.18)
      for (const q of [0.34, 0.68]) k.box('iron', rx + s, DECK_Y + (y1 - DECK_Y) * q, rz, 0.16, 0.12, 2 * flank, { ink: false })
    }
    k.shadow(rx, rz, 2 * flank + 0.5, 1.2, y1 - DECK_Y)
  }
  // 静态批次在 B 风格下会切成 Lambert；管壁单独合批，保留共享无光照材质。
  const pipeGlass = mergeGeometries(pipeShells)
  for (const shell of pipeShells) shell.dispose()
  k.dyn('pipeGlass', pipeGlass, null, false).name = 'pipeGlass|env'
  { // 索道接货口：站房 → 短栈桥 → 立面悬挑平台
    const { a: [ax, az], b: [bx, bz] } = BOARD_ROPE
    const y5 = DECK_Y + 2.6 // 05 北墙（出发）
    dock(k, ax, y5, -10.4, 2.2, 1.6, Math.PI)
    gangway(k, ax, y5, az + 1, ax, y5, -11.2)
    const y7 = DECK_Y + 2.2 // 07 西山墙（到达）
    dock(k, 85.25, y7, -20, 2.2, 1.5, -Math.PI / 2)
    k.box('win', 85.8, y7, -20, 0.12, 1.7, 1.2, { ink: false })
    gangway(k, bx, y7, bz - 1, 85.25, y7, -18.9)
    const y7n = height(104, -29.6) + 2.2 // 07 北墙（出发）
    dock(k, 104, y7n, -26.35, 2.2, 1.5, Math.PI)
    k.box('win', 104, y7n, -25.65, 1.2, 1.7, 0.12, { ink: false })
    gangway(k, 104, y7n, -28.6, 104, y7n, -27.1)
    const y8 = TOWN_Y + 2.2 // 08 东墙（到达）
    dock(k, 92.95, y8, -44, 2.2, 1.5, Math.PI / 2)
    k.box('win', 92.25, y8, -44, 0.12, 1.7, 1.2, { ink: false })
    gangway(k, 93.3, y8, -40.1, 92.95, y8, -42.9)
  }
  // ⑤ 标签库 → ⑥ 搜索的步行小径整条删除（含斑马线与虚线）；只保留上方阅览室 → 咨询处小径。
  crateStack(k, 47, -23, 5, 3, 0.25, LIFT.plaza) // 版块带前场：分拣货场（06 搬走后腾出的地块）
  crateStack(k, 58.5, -24.5, 4, 2, 0.3, LIFT.plaza)
  k.box('shoulder', 64, DECK_Y + 0.02, -17.5, 9, 0.08, 5.5, { ink: false })
  for (let i = 0; i < 4; i++) k.box('mark', 61 + i * 2.2, DECK_Y + 0.1, -17.5, 0.14, 0.02, 4.4, { ink: false })
  for (let i = 0; i < 5; i++) {
    k.rnd() // 保持共享随机序列（原 z 取样）
    const [tx, tz] = SLAB2_RELOC[i]!
    plant(tx, tz, 0.78)
  }
  // 防波堤 + 堤头灯
  k.box('quayWall', 12, -2.5, 20, 2.4, 3.6, 12)
  k.box('quayWall', 22, -2.5, 25, 22, 3.6, 2.4)
  k.box('cap', 12, 1.1, 20, 2.9, 0.2, 12.4, { ink: false })
  k.box('cap', 22, 1.1, 25, 22.4, 0.2, 2.9, { ink: false })
  k.cyl('stone', 32, 1.1, 25, 0.8, 1.05, 2.3, 8)
  k.box('lampHead', 32, 3.4, 25, 0.75, 0.55, 0.75, { ink: false })
  k.glow(32, 1.36, 25, 5)
  harborDetails(k, lighthouse)
  return spots
}

// ── 中景加密（D5）：独立种子 PRNG，不碰 `k.rnd()` 共享序列 ──────────────────────────────

/** 中景独立随机种子；与建城共享 LCG（`k.rnd()`）完全隔离。 */
export const MIDGROUND_SEED = 0x5eed

/** 32 位独立种子 PRNG（mulberry32）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function midgroundViewBounds(z: number): readonly [number, number] | null {
  if (z < -122 || z > -32) return null
  if (z <= -64) {
    const t = (z + 122) / 58
    return [-204 + 66 * t, Math.min(126, 145 - 8 * t)]
  }
  if (z <= -42) {
    const t = (z + 64) / 22
    return [-138 + 25 * t, Math.min(126, 137 - 3 * t)]
  }
  return [-113, 126]
}

/** 默认机位可见梯形（东侧封顶 x=126）：中景新增只落在其中。 */
export function inMidgroundView(x: number, z: number): boolean {
  const b = midgroundViewBounds(z)
  return b !== null && x >= b[0] && x <= b[1]
}

function inField(x: number, z: number): boolean {
  if (z < -96 || z > -42) return false
  return (x >= -200 && x <= -33) || (x >= 124 && x <= 291)
}

interface Rect { x0: number; x1: number; z0: number; z1: number }

export const MIDGROUND_ROADS = [
  { x0: 109, x1: 112, z0: -108, z1: -39, strip: 0 }, // 北延路：南北端分别收口 / 接 R5 北缘
  { x0: -9, x1: -6, z0: -122, z1: -39, strip: 1 }, // 中带北延路：西挪让开 F 排行道树 x=-12 / -3；南端接 R5 北缘
  { x0: -153, x1: -9, z0: -101, z1: -98, strip: 2 }, // 北带横路：西端对到 -153 田埂列边，东端接中带北延路西缘
] as const

/** 中景道路的路口让口（按 MIDGROUND_ROADS 下标）：中带北延路让开北带横路接口。 */
const MIDGROUND_ROAD_MOUTHS: readonly (readonly { at: number; half: number }[])[] = [
  [],
  [{ at: -99.5, half: 1.5 }],
  [],
]

const MIDGROUND_FENCES = [
  { x0: -160, z0: -102.8, x1: -100, z1: -102.8 }, // 西田块北侧（西段）
  { x0: -95, z0: -102.8, x1: -40, z1: -102.8 }, // 西田块北侧（东段）
  { x0: 123.2, z0: -96, x1: 123.2, z1: -64 }, // 东田块西缘
  { x0: 113.5, z0: -104, x1: 113.5, z1: -68 }, // 北延路东侧
  { x0: -32.2, z0: -96, x1: -32.2, z1: -64 }, // 西田块东缘
] as const

const MIDGROUND_VILLAGES = [
  { wall: 'brick', roof: 'roofRed', houses: [[-63.5, -108.6], [-57.0, -106.8], [-56.0, -113.0], [-63.0, -116.0]] }, // 北带西村落
  { wall: 'plaster', roof: 'roofGrey', houses: [[16.5, -116.5], [23.5, -112.0], [24.5, -118.5]] }, // 北带中村落
  { wall: 'brick', roof: 'roofGreen', houses: [[-22.0, -61.0], [-14.8, -57.8], [-13.8, -64.2]] }, // 中带西村落（原东外圈位不在可见梯形内）
  { wall: 'plaster', roof: 'roofMetal', houses: [[103.5, -107.5], [117.5, -109], [117, -114.5]] }, // 北带东村落
] as const

const MIDGROUND_CLUSTERS = [
  { x: -150, z: -111, r: 10, count: 9 }, // 北带西北
  { x: -95, z: -110, r: 9, count: 7 }, // 北带西
  { x: -25, z: -110, r: 10, count: 11 }, // 北带中
  { x: 55, z: -112, r: 8, count: 6 }, // 北带中东
  { x: 94, z: -112, r: 9, count: 12 }, // 北带东
  { x: -16, z: -80, r: 9, count: 8 }, // 中带西（让开中带北延路）
  { x: 95, z: -80, r: 11, count: 10 }, // 中带东
] as const

function midgroundFarm(k: GeoKit, wall: string, roof: string, x: number, z: number, i: number): void {
  const y = height(x, z)
  const w = 5.4 + (i % 3) * 0.8
  const d = 4.2 + (i % 2) * 0.9
  const h = 2.6 + (i % 4) * 0.25
  k.box(wall, x, y, z, w, h, d)
  k.gable(roof, x, y + h, z, w + 0.6, 1.5 + (i % 3) * 0.25, d + 0.6)
  k.facadeDoor('trunk', x - w * 0.22, y, z + d / 2, 1.0, 1.9)
  k.facadeWindow(i % 2 ? 'winLit' : 'win', x + w * 0.22, y + 1.0, z + d / 2, 1.0, 1.0)
  if (i % 2 === 0) {
    k.box('brickDark', x + w * 0.28, y + h + 0.3, z - d * 0.16, 0.6, 1.7, 0.6)
    k.box('cap', x + w * 0.28, y + h + 2.0, z - d * 0.16, 0.8, 0.14, 0.8, { ink: false })
  }
}

/** 田埂：沿既有田块列间草缝与可见外缘铺细带（只铺整条落在可见梯形内的段）。 */
function midgroundRidges(k: GeoKit): void {
  const bands = [[-96, -64], [-64, -42]] as const
  for (const [z0, z1] of bands) {
    for (let i = 0; i < 13; i++) {
      const xa = -189 + i * 12
      const xb = xa + 1
      if (!(inMidgroundView(xa, z0) && inMidgroundView(xb, z0) && inMidgroundView(xa, z1) && inMidgroundView(xb, z1))) continue
      ground(k, 'shoulder', xa, xb, z0, z1, { lift: LIFT.plaza, step: 8 })
    }
    const edgeW: readonly [number, number] = [-33, -32.5]
    if (inMidgroundView(edgeW[0], z0) && inMidgroundView(edgeW[0], z1) && inMidgroundView(edgeW[1], z0) && inMidgroundView(edgeW[1], z1)) {
      ground(k, 'shoulder', edgeW[0], edgeW[1], z0, z1, { lift: LIFT.plaza, step: 8 })
    }
    // 东侧田块在 x≤126 内只露出西缘
    ground(k, 'shoulder', 123.5, 124, z0, z1, { lift: LIFT.plaza, step: 8 })
  }
}

export function midground(k: GeoKit, rng: () => number, handSpots: readonly (readonly [number, number])[]): void {
  for (let i = 0; i < MIDGROUND_ROADS.length; i++) {
    const r = MIDGROUND_ROADS[i]!
    road(k, 'road', r.x0, r.x1, r.z0, r.z1, r.strip, MIDGROUND_ROAD_MOUTHS[i])
  }
  // 北延路北端收口：横一条路缘封住端口（不留断头开口）
  slab(k, 'curb', 108.38, 112.62, -108.62, -108, { top: LIFT.curb })
  k.surfaces.add({ x0: 108.38, x1: 112.62, z0: -108.62, z1: -108, top: LIFT.curb })

  const fencePosts: [number, number][] = []
  for (const f of MIDGROUND_FENCES) {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0)
    const n = Math.max(1, Math.floor(len / 1.5))
    const ry = Math.atan2(f.z1 - f.z0, f.x1 - f.x0)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const x = f.x0 + (f.x1 - f.x0) * t
      const z = f.z0 + (f.z1 - f.z0) * t
      k.box('curb', x, height(x, z), z, 0.6, 0.55, 0.6, { ry, ink: false })
      fencePosts.push([x, z])
    }
    // 横杆：相邻立柱之间连两根细条（下 0.18 / 上 0.40），围栏读成栅栏而不是一排孤立的柱。
    const span = len / n
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const cx = f.x0 + (f.x1 - f.x0) * t
      const cz = f.z0 + (f.z1 - f.z0) * t
      for (const h of [0.18, 0.40]) k.box('curb', cx, height(cx, cz) + h, cz, span, 0.08, 0.14, { ry, ink: false })
    }
  }

  const houseBoxes: Rect[] = []
  for (const v of MIDGROUND_VILLAGES) {
    v.houses.forEach(([x, z], i) => {
      midgroundFarm(k, v.wall, v.roof, x, z, i)
      const w = 5.4 + (i % 3) * 0.8
      const d = 4.2 + (i % 2) * 0.9
      houseBoxes.push({ x0: x - (w + 0.6) / 2, x1: x + (w + 0.6) / 2, z0: z - (d + 0.6) / 2, z1: z + (d + 0.6) / 2 })
    })
  }

  const trees: [number, number][] = handSpots.map(([x, z]) => [x, z])
  const kinds = ['leaf', 'leaf2', 'leaf3'] as const
  const okTree = (x: number, z: number): boolean => {
    if (!inMidgroundView(x, z) || z > -42 || z < -120.5) return false
    if (isHardSurface(k, x, z, HARD_MARGIN)) return false
    if (Math.hypot(x - 26, z + 74) < 12.4 + 2) return false
    if (inField(x, z)) return false
    for (const [tx, tz] of trees) if ((x - tx) ** 2 + (z - tz) ** 2 < 2.5 ** 2) return false
    for (const h of houseBoxes) if (x > h.x0 - 1.2 && x < h.x1 + 1.2 && z > h.z0 - 1.2 && z < h.z1 + 1.2) return false
    for (const [fx, fz] of fencePosts) if ((x - fx) ** 2 + (z - fz) ** 2 < 1.0 ** 2) return false
    return true
  }

  for (const c of MIDGROUND_CLUSTERS) {
    let placed = 0
    for (let attempt = 0; attempt < 2000 && placed < c.count; attempt++) {
      const a = rng() * Math.PI * 2
      const d = Math.sqrt(rng()) * c.r
      const x = c.x + Math.cos(a) * d
      const z = c.z + Math.sin(a) * d
      if (!okTree(x, z)) continue
      const s = 0.85 + rng() * 0.5
      const kind = kinds[Math.floor(rng() * kinds.length)]!
      tree(k, x, z, s, kind, LIFT.grass, rng)
      trees.push([x, z])
      placed++
    }
  }

  midgroundRidges(k)
}
