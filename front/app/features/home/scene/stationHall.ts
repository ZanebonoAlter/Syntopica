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
  const TD = d / 3
  const zs = z + d / 2 // 南墙
  plinth(k, cx, z, len + 1.2, d + 0.8)
  const ROOFS = ['indRoofA', 'indRoofB', 'indRoofC'] as const
  for (let i = 0; i < nb; i++) {
    const bx = x0 + bw * (i + 0.5)
    const role = ROOFS[i % 3]!
    for (let q = 0; q < 3; q++) { // 每跨 3 齿锯齿屋面，北向天窗
      const pz = zs - TD / 2 - q * TD
      k.box('indWall', bx, y + 0.45, pz, bw, 4.4, TD)
      k.shed(role, bx, y + 4.85, pz, bw, 2.2, TD + 0.1)
      k.box('screen', bx, y + 4.9, pz - TD / 2 - 0.02, bw - 0.5, 1.8, 0.12, { ink: false })
    }
    k.box(i % 2 ? 'win' : 'winLit', bx, y + 3.15, zs + 0.06, 1.8, 1.4, 0.12, { ink: false }) // 南立面高窗：越过货架顶
  }
  for (let i = 0; i <= nb; i++) k.box('steel', x0 + i * bw, y + 0.45, z, 0.3, 7.3, d + 0.3) // 跨间钢构山墙
  k.box('hazard', cx, y + 4.6, zs + 0.07, len, 0.24, 0.1, { ink: false }) // 檐口警示带
  for (const b of [3, 9]) { // 排气筒 ×2，压在 y<13 不抢 ⑥ 的天际线
    const sx = x0 + bw * (b + 0.5)
    k.cyl('steel', sx, y + 5.6, z, 0.38, 0.46, 3.0, 8)
    k.cyl('iron', sx, y + 8.6, z, 0.5, 0.42, 0.3, 8, { ink: false })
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
    for (const lz of [-12.0, -15.2]) for (const s of [-0.62, 0.62]) k.box('steel', bx + s, y, lz, 0.14, 0.3, 0.14, { ink: false })
    k.box('steel', bx, y, -11.1, 1.9, 0.45, 0.7) // 街侧进料斗
    k.box('hazard', bx, y + 0.45, -11.1, 2.0, 0.08, 0.8, { ink: false })
    for (const s of [-1.0, 1.0]) k.box('steel', bx + s, y, -15.4, 0.16, 1.84, 0.16) // 分拣龙门：跨在带上，压低免得挡货架
    k.box('steel', bx, y + 1.64, -15.4, 2.3, 0.2, 0.3)
    k.box('scan', bx, y + 1.42, -15.4, 1.3, 0.22, 0.34, { ink: false }) // 扫描屏，夜里发青光
    for (let g = 0; g < 3; g++) k.box(LANE_TIER[g]!, bx - 0.95 + g * 0.95, y + 0.6, -16.6, 0.72, 0.2, 1.6, { rx: -0.35 }) // 三档溜槽
    k.box('cap', bx, y, -17.95, 3.0, 0.16, 1.3) // 结算货架底座
    k.box('slab3', bx, y + 0.16, -18.5, 3.0, 2.7, 0.1) // 背板
    k.box('steel', bx, y + 2.86, -18.5, 3.1, 0.12, 0.18, { ink: false }) // 顶栏
    for (const s of [-1.5, 1.5]) k.box('steel', bx + s, y + 0.16, -18.5, 0.12, 2.7, 0.16, { ink: false }) // 立柱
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
