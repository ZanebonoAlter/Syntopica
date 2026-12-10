/**
 * 城市肌理与物料线：地坪 / 道路 / 回流道 / 城郊 / 树 / 路灯 / 管廊索道 / 货场 / 防波堤。
 * 连接端语汇：管子 / 缆绳不直接插到房子边上，一律经「中继（门套 / 站房 / 立管塔）→ 过渡（栈桥 /
 * 溜槽）→ 建筑上的口（悬挑接货口 / 顶置料斗）」三段进建筑。接货口一律悬挑在立面上，不落地、不压路。
 */
import type { BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { GeoKit } from './geometry'
import { FLOWS as FLOW_SEMANTICS } from './flowSemantics'
import { TRUNK_ARROW_SEGMENTS } from './routes'
import { BEACH, DECK_Y, LAND, LIFT, QUAY_Y, ROAD, TOWN_Y, beach, chevrons, coast, crateStack, dashes, dashesZ, foam, ground, height, lamp, path, quayWall, road, tree, uplands, westRefluxElbow } from './terrain'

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
  ground(k, 'slab1', 10, 78, -10, -2, { lift: LIFT.plaza, step: 2 })
  ground(k, 'slab2', 44, 130, -26, -10, { lift: LIFT.plaza, step: 2 })
  ground(k, 'slab3', 14, 108, -52, -39, { lift: LIFT.plaza, step: 2 })
  for (let x = 12; x < 78; x += 8) ground(k, 'seam', x, x + 0.12, -10, -2, { lift: LIFT.seam, step: 2 })
  for (let x = 46; x < 130; x += 8) ground(k, 'seam', x, x + 0.12, -26, -10, { lift: LIFT.seam, step: 2 })
  for (let x = 16; x < 108; x += 8) ground(k, 'seam', x, x + 0.12, -52, -39, { lift: LIFT.seam, step: 2 })

  road(k, 'road', -16, 84, -2, 2) // R3 港后货运路
  road(k, 'street', 14, 108, -14, -10) // R2 版块街
  road(k, 'road', L, R, -39, -32) // R5 城区主干道
  road(k, 'road', 30, 112, -57, -53) // R8 北后场道
  road(k, 'road', -18, -14, -32, 9.4, 1) // V1 纵街：港 → 城
  road(k, 'street', 36, 39, -32, -14) // V2
  road(k, 'road', 80.5, 83.5, -53, 2, 1) // V3 东脊纵街
  road(k, 'street', -24, 34, 9.4, 11.4) // R1 港前路
  dashes(k, -16, 84, 0)
  dashes(k, L + 10, R - 10, -35.5, 0.3, 5, 2.6)
  dashesZ(k, -32, 11, -16)
  dashesZ(k, -53, 2, 82)
  dashes(k, 30, 112, -55)

  // 回流道 ⑩ → ⑨ → ①：读者的意见与订阅建议沿城界绕回信源港
  const turnWest = -64 - ROAD.shoulder
  westRefluxElbow(k)
  road(k, 'road', 20, 24, -55, -50, 1)
  road(k, 'road', turnWest, -44, 5.4, 9.4)
  path(k, 26.5, 34.5, -47, -45.4) // 读者步行小径：阅览室 → 咨询处
  for (const segment of TRUNK_ARROW_SEGMENTS) chevrons(k, segment)
  crateStack(k, 58, -49, 4, 2, 0.25, LIFT.plaza) // 08 西侧空地：货场 + 树
  for (let i = 0; i < 6; i++) tree(k, 60 + i * 3.1 + k.rnd(), -43.4 + k.rnd() * 1.2, 0.8 + k.rnd() * 0.25, undefined, LIFT.plaza)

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
    tree(k, x, -61 + k.rnd() * 2, 0.9 + k.rnd() * 0.5, 'leaf2', (x + 200) % 12 <= 11 ? LIFT.plaza : LIFT.grass)
  }
  for (let i = 0; i < 12; i++) {
    const x = 130 + i * 7 + k.rnd() * 2
    tree(k, x, -59 + k.rnd() * 2, 0.9 + k.rnd() * 0.5, 'leaf', (x - 124) % 12 <= 11 ? LIFT.plaza : LIFT.grass)
  }
  for (let i = 0; i < 22; i++) tree(k, -230 + k.rnd() * 500, -102 - k.rnd() * 18, 1.0 + k.rnd() * 0.8)
  uplands(k)

  // 行道树与路灯。x∈[12,60] 让开：原来这排正挡在 ⑨/⑩ 正面；⑦ 货场（x≥86）不放路灯，12 条线就是主角
  for (let x = -120; x <= 200; x += 9) {
    if (Math.abs(x - 82) < 5 || Math.abs(x + 16) < 5 || (x > 12 && x < 60)) continue
    tree(k, x, -40.8, 0.8 + k.rnd() * 0.3, undefined, x >= 14 && x <= 108 ? LIFT.plaza : LIFT.grass)
  }
  tree(k, 13.4, -42.6, 0.85)
  tree(k, 54.6, -42.2, 0.85, undefined, LIFT.plaza)
  tree(k, 56.8, -46.6, 0.8, undefined, LIFT.plaza)
  for (let x = -120; x <= 200; x += 9) {
    if (Math.abs(x - 82) < 5 || Math.abs(x + 16) < 5) continue
    tree(k, x, -30.4, 0.8 + k.rnd() * 0.3)
  }
  for (let x = -110; x <= 190; x += 18) lamp(k, x, -31.2)
  for (let x = -12; x <= 80; x += 14) lamp(k, x, 2.7)
  for (let x = 18; x <= 82; x += 16) lamp(k, x, -14.4, undefined, x >= 44 ? LIFT.plaza : LIFT.grass)
  for (let x = 40; x <= 108; x += 17) lamp(k, x, -52.6)
  for (const z of [-48, -22, -6, 4]) lamp(k, -13.2, z)
  for (const z of [-48, -16]) lamp(k, 84.3, z, undefined, LIFT.plaza)
  for (const z of [-30, -4]) lamp(k, 84.3, z)
  for (let i = 0; i < 10; i++) {
    const tx = 14 + k.rnd() * 90
    tree(k, tx > 99 && tx < 109 ? tx + 14 : tx, -27.8 - k.rnd() * 0.4, 0.7) // x∈[99,109] 让开 07 出发站房
  }
  for (let i = 0; i < 12; i++) tree(k, -40 + k.rnd() * 24, -4 - k.rnd() * 6, 0.8)
  for (let i = 0; i < 8; i++) tree(k, 134 + k.rnd() * 14, -26 + k.rnd() * 20, 0.8) // 07 长街往东扩到 x≈126，树挪到东侧外
  for (let i = 0; i < 6; i++) tree(k, 24 + k.rnd() * 10, -24 + k.rnd() * 8, 0.75)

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
  // 只读支线 05 → 06：窄路 + 斑马线，跨主干道上山
  path(k, 55.4, 57.4, -32, -9.4)
  path(k, 57.4, 61, -11.4, -9.4)
  path(k, 55.4, 57.4, -64, -39)
  path(k, 25.5, 57.4, -64, -62)
  for (let z = -38.6; z < -32.4; z += 0.9) ground(k, 'mark', 55.5, 57.3, z, z + 0.45, { lift: LIFT.mark })
  dashes(k, 56.0, 56.8, -21, 0.16, 1.4, 0.7, LIFT.path + 0.02)
  dashes(k, 56.0, 56.8, -51, 0.16, 1.4, 0.7, LIFT.path + 0.02)
  dashes(k, 30, 55, -63.2, 0.16, 1.6, 0.8, LIFT.path + 0.02)
  crateStack(k, 47, -23, 5, 3, 0.25, LIFT.plaza) // 版块带前场：分拣货场（06 搬走后腾出的地块）
  crateStack(k, 58.5, -24.5, 4, 2, 0.3, LIFT.plaza)
  k.box('shoulder', 64, DECK_Y + 0.02, -17.5, 9, 0.08, 5.5, { ink: false })
  for (let i = 0; i < 4; i++) k.box('mark', 61 + i * 2.2, DECK_Y + 0.1, -17.5, 0.14, 0.02, 4.4, { ink: false })
  for (let i = 0; i < 5; i++) tree(k, 68.5 + i * 2.3, -24.6 + k.rnd(), 0.78)
  // 防波堤 + 堤头灯
  k.box('quayWall', 12, -2.5, 20, 2.4, 3.6, 12)
  k.box('quayWall', 22, -2.5, 25, 22, 3.6, 2.4)
  k.box('cap', 12, 1.1, 20, 2.9, 0.2, 12.4, { ink: false })
  k.box('cap', 22, 1.1, 25, 22.4, 0.2, 2.9, { ink: false })
  k.cyl('stone', 32, 1.1, 25, 0.8, 1.05, 2.3, 8)
  k.box('lampHead', 32, 3.4, 25, 0.75, 0.55, 0.75, { ink: false })
  k.glow(32, 1.36, 25, 5)
  harborDetails(k, lighthouse)
}
