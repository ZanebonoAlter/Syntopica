/**
 * ⑦ 版块区：工业语汇大号版——深色钢构锯齿厂房（12 跨 × 3 齿 + 北向天窗）+ 南侧货场 12 条并行
 * 流水线（一条线 = 一个版块）+ 泳道牌阵。与 ③ 同族不同量级。
 */
import type { Mesh } from 'three'
import { positionOf } from './geometry'
import type { GeoKit } from './geometry'
import { DECK_Y, plinth } from './terrain'
import { hash1 } from './mathx'

export const HALL = { x0: 86, bw: 3.3, nb: 12, z: -22.1, d: 7, y: DECK_Y } as const
/** 每跨泳道牌数（风格化示意，不绑数据） */
export const LANE_N: readonly number[] = [5, 4, 6, 5, 4, 6, 5, 4, 6, 5, 4, 5]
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

export interface HallParts {
  lanePlates: LanePlate[]
  beltItems: BeltItem[]
}

/**
 * 从街侧到厂房高度递增：街侧进料斗 → 传送带 → 分拣龙门（压到 1.84 高）→ 三档溜槽 → 贴墙结算货架（2.98 高）。
 * 默认相机从南往北看，越靠南（靠镜头）的元素必须越矮，否则把后面的全挡了。
 */
export function station07(k: GeoKit): HallParts {
  const T = k.T
  const { x0, bw, nb, z, d, y } = HALL
  const len = nb * bw
  const cx = x0 + len / 2
  const zs = z + d / 2 // 南墙
  plinth(k, cx, z, len + 1.2, d + 0.8)
  k.box('indWall', cx, y + 0.45, z, len, 4.4, d, { ink: false })
  for (const [start, end, role, rise, rows] of [
    [0, 3, 'indRoofA', 1.1, 1], [3, 7, 'indRoofB', 2.45, 3], [7, 9, 'indRoofC', 2.1, 0], [9, 12, 'indRoofB', 1.65, 2],
  ] as const) {
    const bx = x0 + (start + end) * bw / 2
    const width = (end - start) * bw - 0.04
    if (rows === 0) {
      k.gable(role, bx, y + 4.85, z, width, rise, d + 0.18)
    } else {
      const depth = d / rows
      for (let q = 0; q < rows; q++) {
        const back = zs - (q + 1) * depth
        k.shed(role, bx, y + 4.85, back + depth / 2, width, rise, depth)
        if (rows > 1) k.facadeWindow('win', bx, y + 5.12, back, width * 0.69, rise - 0.5, Math.PI)
      }
    }
    k.box('hazard', bx, y + 4.64, zs + 0.045, width - 0.48, 0.17, 0.1, { ink: false })
  }
  for (let i = 0; i < nb; i++) {
    const bx = x0 + bw * (i + 0.5)
    const broad = i < 3 || i === 7 || i === 8
    k.facadeWindow(i % 3 === 1 ? 'win' : 'winLit', bx, y + (broad ? 3.45 : 3.16), zs, broad ? 2.45 : 1.25, broad ? 0.78 : 1.35)
  }
  for (const i of [0, 3, 7, 9, nb]) k.box('steel', x0 + i * bw, y + 0.45, zs, 0.36, 4.4, 0.45, { ink: false })
  for (const [b, rise] of [[4, 2.45], [10, 1.65]] as const) {
    const sx = x0 + bw * (b + 0.5)
    k.cyl('steel', sx, y + 5.18, z, 0.38, 0.46, rise + 0.95, 8)
    k.cyl('iron', sx, y + 6.13 + rise, z, 0.5, 0.42, 0.3, 8, { ink: false })
  }
  const lanePlates: LanePlate[] = []
  const beltItems: BeltItem[] = []
  for (let i = 0; i < nb; i++) {
    const bx = x0 + bw * (i + 0.5)
    const n = LANE_N[i] ?? 0
    const cnt = [Math.ceil(n / 3), Math.ceil((n - Math.ceil(n / 3)) / 2), 0]
    cnt[2] = n - cnt[0]! - cnt[1]!
    const PITCH = 0.44
    const PW = 0.36
    const GAP = 0.2
    let px = bx - (n * PITCH - (PITCH - PW) + 2 * GAP) / 2
    k.box('steel', bx, y + 0.3, -13.6, 1.5, 0.5, 4.4) // 传送带架
    k.box('belt', bx, y + 0.8, -13.6, 1.22, 0.06, 4.3, { ink: false })
    for (const s of [-0.8, 0.8]) k.box('hazard', bx + s, y + 0.76, -13.6, 0.1, 0.16, 4.4, { ink: false }) // 警示黄护边
    for (const lz of [-12, -15.2]) k.box('steel', bx, y, lz, 1.42, 0.3, 0.32, { ink: false })
    k.box('steel', bx, y, -11.1, 1.9, 0.45, 0.7) // 街侧进料斗
    k.box('hazard', bx, y + 0.45, -11.1, 2.0, 0.08, 0.8, { ink: false })
    for (const s of [-1.0, 1.0]) k.box('steel', bx + s, y, -15.4, 0.32, 1.84, 0.32, { ink: false }) // 分拣龙门：跨在带上，压低免得挡货架
    k.box('steel', bx, y + 1.64, -15.4, 2.3, 0.2, 0.3)
    k.box('scan', bx, y + 1.42, -15.4, 1.3, 0.22, 0.34, { ink: false }) // 扫描屏，夜里发青光
    for (let g = 0; g < 3; g++) k.box(LANE_TIER[g]!, bx - 0.95 + g * 0.95, y + 0.6, -16.6, 0.72, 0.2, 1.6, { rx: -0.35 }) // 三档溜槽
    k.box('cap', bx, y, -17.95, 3.0, 0.16, 1.3) // 结算货架底座
    k.box('slab3', bx, y + 0.16, -18.5, 3.0, 2.7, 0.1) // 背板
    k.box('steel', bx, y + 2.86, -18.5, 3.1, 0.12, 0.18, { ink: false }) // 顶栏
    for (const s of [-1.5, 1.5]) k.box('steel', bx + s, y + 0.16, -18.5, 0.29, 2.7, 0.3, { ink: false }) // 立柱
    for (let g = 0; g < 3; g++) { // 三组：L1 → L2 → L3 从左到右，组内等高紧密排列
      const parts: ArrayLike<number>[] = []
      const cntG = cnt[g]!
      for (let q = 0; q < cntG; q++) {
        const b = new T.BoxGeometry(PW, 1, 0.12).toNonIndexed()
        b.translate(q * PITCH, 0.5, 0)
        parts.push(positionOf(b).array)
        b.dispose()
      }
      const m = k.dyn(LANE_TIER[g]!, k.mergeBoxes(parts), null, false)
      m.position.set(px, y + 0.16, -18.32)
      lanePlates.push({ m, bay: i, g, h0: LANE_G[g]! })
      px += cntG * PITCH - (PITCH - PW) + GAP
    }
    for (let q = 0; q < 2; q++) { // 线上货：2 张文章卡 / 线，上线空白，过龙门染成所属档位色
      const m = k.dynBox('crateA', 0.62, 0.5, 0.62, null, false)
      beltItems.push({ m, id: i * 2 + q, x: bx, y: y + 1.11, ph: q * 0.5 + hash1(i * 3.1, 7.7) * 0.5 })
    }
  }
  k.shadow(cx, z, len + 1.2, d + 0.8, 7)
  return { lanePlates, beltItems }
}
