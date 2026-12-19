/**
 * ⑦ 版块区：工业语汇大号版——深色钢构锯齿厂房（12 跨 × 3 齿 + 北向天窗）+ 南侧货场 12 条并行
 * 流水线（一条线 = 一个版块）+ 泳道牌阵。与 ③ 同族不同量级。
 */
import type { Group, Mesh } from 'three'
import { GeoKit } from './geometry'
import { DECK_Y } from './terrain'
import { hash1 } from './mathx'

export const HALL = { x0: 86, bw: 3.3, nb: 12, z: -22.1, d: 7, y: DECK_Y } as const
/** L1 / L2 / L3 三档 */
export const LANE_TIER = ['laneL1', 'laneL2', 'laneL3'] as const
/** L1 / L2 / L3 基准牌高：档位越高牌越高 */
export const LANE_G = [2.1, 1.5, 0.95] as const

export interface LanePlate {
  m: Mesh
  bay: number
  g: number
  h0: number
}

export interface BeltItem {
  m: Mesh
  id: number
  x: number
  y: number
  ph: number
}

export interface BayGroup {
  g: Group
  index: number
  cx: number
  fixed: Mesh[]
  east: Mesh
}

export type BoardBays = readonly { id: string, lanes: readonly unknown[] }[] | null

export interface HallParts {
  bays: BayGroup[]
  plinth: Mesh
  plates: Mesh[][]
  /** 每跨三档溜槽，与同档牌同显隐 */
  chutes: Mesh[][]
  lanePlates: LanePlate[]
  beltItems: BeltItem[]
}

const roofs = [
  [3, 'indRoofA', 1.1, 1], [7, 'indRoofB', 2.45, 3], [9, 'indRoofC', 2.1, 0], [12, 'indRoofB', 1.65, 2],
] as const

export function station07(k: GeoKit): HallParts {
  const T = k.T
  const { x0, bw, nb, z, d, y } = HALL
  const len = nb * bw
  const zs = z + d / 2
  const plinth = k.dynBox('base', len + 1.2, 0.45, d + 0.8, null, false)
  plinth.geometry.translate((len + 1.2) / 2, 0.225, 0)
  plinth.position.set(x0 - 0.6, y, z)
  const bays: BayGroup[] = []
  const lanePlates: LanePlate[] = []
  const beltItems: BeltItem[] = []
  const plates: Mesh[][] = []
  const chutes: Mesh[][] = []
  // 独立的跨内几何桶复用锯齿顶、窗框和描边原语，不混入 flushKit 的整站静态批。
  const parts = new GeoKit(T, k.scene)
  for (let i = 0; i < nb; i++) {
    const cx = x0 + bw * (i + 0.5)
    const group = new T.Group()
    group.position.x = cx
    k.scene.add(group)
    const [, role, rise, rows] = roofs.find(([end]) => i < end)!
    parts.box('indWall', 0, y + 0.45, z, bw, 4.4, d, { ink: false })
    if (!rows) parts.gable(role, 0, y + 4.85, z, bw, rise, d + 0.18)
    else {
      const depth = d / rows
      for (let q = 0; q < rows; q++) {
        const back = zs - (q + 1) * depth
        parts.shed(role, 0, y + 4.85, back + depth / 2, bw, rise, depth)
        if (rows > 1) parts.facadeWindow('win', 0, y + 5.12, back, bw * 0.69, rise - 0.5, Math.PI)
      }
    }
    parts.box('hazard', 0, y + 4.64, zs + 0.045, bw - 0.48, 0.17, 0.1, { ink: false })
    const broad = rows <= 1
    parts.facadeWindow(i % 3 === 1 ? 'win' : 'winLit', 0, y + (broad ? 3.45 : 3.16), zs, broad ? 2.45 : 1.25, broad ? 0.78 : 1.35)
    parts.box('steel', -bw / 2, y + 0.45, zs, 0.36, 4.4, 0.45, { ink: false })
    const east = k.dynBox('steel', 0.36, 4.4, 0.45, group, false)
    east.position.set(bw / 2, y + 2.65, zs)
    east.visible = i === nb - 1
    if (i === 4 || i === 10) {
      parts.cyl('steel', 0, y + 5.18, z, 0.38, 0.46, rise + 0.95, 8)
      parts.cyl('iron', 0, y + 6.13 + rise, z, 0.5, 0.42, 0.3, 8, { ink: false })
    }
    parts.box('steel', 0, y + 0.3, -13.6, 1.5, 0.5, 4.4) // 传送带架
    parts.box('belt', 0, y + 0.8, -13.6, 1.22, 0.06, 4.3, { ink: false })
    for (const s of [-0.8, 0.8]) parts.box('hazard', s, y + 0.76, -13.6, 0.1, 0.16, 4.4, { ink: false }) // 警示黄护边
    for (const lz of [-12, -15.2]) parts.box('steel', 0, y, lz, 1.42, 0.3, 0.32, { ink: false })
    parts.box('steel', 0, y, -11.1, 1.9, 0.45, 0.7) // 街侧进料斗
    parts.box('hazard', 0, y + 0.45, -11.1, 2.0, 0.08, 0.8, { ink: false })
    for (const s of [-1.0, 1.0]) parts.box('steel', s, y, -15.4, 0.32, 1.84, 0.32, { ink: false }) // 分拣龙门：跨在带上，压低免得挡货架
    parts.box('steel', 0, y + 1.64, -15.4, 2.3, 0.2, 0.3)
    parts.box('scan', 0, y + 1.42, -15.4, 1.3, 0.22, 0.34, { ink: false }) // 扫描屏，夜里发青光
    parts.box('cap', 0, y, -17.95, 3.0, 0.16, 1.3) // 结算货架底座
    parts.box('slab3', 0, y + 0.16, -18.5, 3.0, 2.7, 0.1) // 背板
    parts.box('steel', 0, y + 2.86, -18.5, 3.1, 0.12, 0.18, { ink: false }) // 顶栏
    for (const s of [-1.5, 1.5]) parts.box('steel', s, y + 0.16, -18.5, 0.29, 2.7, 0.3, { ink: false }) // 立柱

    const fixed: Mesh[] = []
    const lines: number[] = []
    for (const b of parts.batch.values()) {
      const mesh = k.dyn(b.role, k.mergeBoxes([b.pos]), group, false)
      mesh.name = b.role
      fixed.push(mesh)
      lines.push(...b.line)
    }
    parts.batch.clear()
    group.add(new T.LineSegments(k.ownGeometry(k.mergeBoxes([lines])), k.inkMat))
    bays.push({ g: group, index: i, cx, fixed, east })
    // 三档溜槽与同档泳道牌绑定：该板没有第 g 热的泳道，就不画那一档的溜槽与牌（牌数 = lanes 数，红线 4 不填示意值）。
    chutes.push(LANE_TIER.map((tier, g) => {
      const m = k.dyn(tier, new T.BoxGeometry(0.72, 0.2, 1.6), group, false)
      m.position.set((g - 1) * 0.95, y + 0.6, -16.6)
      m.rotation.x = -0.35
      return m
    }))
    plates.push(LANE_TIER.map((tier, g) => {
      const m = k.dyn(tier, new T.BoxGeometry(0.72, 1, 0.12).translate(0, 0.5, 0), group, false)
      m.position.set((g - 1) * 0.95, y + 0.16, -18.32)
      m.scale.y = LANE_G[g]!
      lanePlates.push({ m, bay: i, g, h0: m.scale.y })
      return m
    }))
    for (let q = 0; q < 2; q++) {
      const m = k.dynBox('crateA', 0.62, 0.5, 0.62, group, false)
      // 首次动画前已采样站体边界，不能把原点也算进拾取盒。
      m.position.set(0, y + 1.11, -11.5)
      beltItems.push({ m, id: i * 2 + q, x: 0, y: y + 1.11, ph: q * 0.5 + hash1(i * 3.1, 7.7) * 0.5 })
    }
  }
  parts.dispose()
  return { bays, plinth, plates, chutes, lanePlates, beltItems }
}
