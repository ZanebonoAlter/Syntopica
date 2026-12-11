/**
 * ① 信源港 / ② 抓取码头 / ③ 打标车间 / ④ 向量炉 / ⑤ 标签库（港岸与加工台地带）。
 * 两套风格语汇：①②⑤ 是小镇语汇（暖纸色抹灰），③ 是工业语汇小号版（冷灰钢构 + 警示黄），
 * ④ 砖窑保留暖色作过渡。构件全部走 GeoKit 合批，返回值只带 animate() 要驱动的动态部件。
 */
import type { Mesh, Vector3 } from 'three'
import type { GeoKit } from './geometry'
import { DECK_Y, QUAY_Y, LIFT, crateStack, plinth } from './terrain'

export interface TagCard {
  m: Mesh
  k: number
  x0: number
  x1: number
  y: number
  z: number
}

/** ③ 压头：卡片到位即落下，落下后卡片染成档位色 */
export interface PressState {
  head: Mesh
  x: number
  y: number
  z: number
}

export interface TagLineParts {
  press: PressState
  tags: TagCard[]
}

/** ① 信源港：两层港务楼 + 收纳棚 + 栈桥 + 红白灯塔（轮廓地标） */
export function station01(k: GeoKit): { lighthouse: Vector3 } {
  const x = -38
  const z = 9.6
  const y = QUAY_Y
  plinth(k, x, z, 12, 9)
  k.box('stone', x, y + 0.45, z, 10.5, 3.3, 7.5)
  k.box('cap', x, y + 3.55, z, 11.1, 0.22, 8.1, { ink: false })
  k.box('stone', x, y + 3.75, z, 10.5, 3.0, 7.5)
  k.box('cap', x, y + 6.55, z, 11.1, 0.22, 8.1, { ink: false })
  k.gable('roofGreen', x, y + 6.77, z, 11.4, 2.6, 8.4)
  k.box('stone', x, y + 8.6, z, 2.0, 1.2, 2.0)
  k.hip('roofGreen', x, y + 9.8, z, 2.8, 1.1, 2.8)
  k.box('sign', x, y + 6.2, z + 4.0, 3.2, 0.7, 0.14)
  k.facadeWindows(x, y + 1.3, z, 10.5, 7.5, { nx: 5, nz: 3, ww: 1.0 })
  k.facadeWindows(x, y + 4.4, z, 10.5, 7.5, { nx: 5, nz: 3, ww: 1.0 })
  k.facadeDoor('iron', x, y + 0.45, z + 3.75, 1.6, 2.2)
  const sx = x + 9.5
  const sz = z - 0.4 // 进港收纳棚
  k.box('stone', sx, y, sz, 6.4, 3.3, 5.6)
  k.shed('roofGrey', sx, y + 3.3, sz, 7.4, 1.1, 7.0, { eave: 'iron' })
  for (const dx of [-3.35, 3.35]) k.box('iron', sx + dx, y, sz + 2.88, 0.38, 3.3, 0.38, { ink: false })
  k.facadeWindow('winLit', sx, y + 0.4, sz + 2.8, 4.6, 2.2)
  crateStack(k, sx - 2.4, sz - 4.6, 4, 2)
  k.box('quayDark', x + 4, y - 0.3, z + 8.5, 2.4, 0.3, 9) // 栈桥
  const pierTop = y - 0.3
  const pileToe = -4 // Piles extend below the submerged quay footing.
  for (let i = 0; i < 4; i++) {
    const pz = z + 4.45 + i * 2.45
    k.box('quayWall', x + 4, pierTop - 0.24, pz, 2.65, 0.24, 0.48, { ink: false })
    for (const dx of [-0.92, 0.92]) k.box('quayWall', x + 4 + dx, pileToe, pz, 0.46, pierTop - pileToe, 0.46, { ink: false })
  }
  for (const dz of [0, 0.48, 0.96]) {
    k.box('quayWall', x - 0.25, y + LIFT.seam - 0.01, 12.95 + dz, 12.1, 0.01, 0.09, { ink: false })
  }
  for (let i = 0; i < 6; i++) k.cyl('iron', x - 6 + i * 2.4, y, z + 3.7, 0.22, 0.26, 0.6, 8, { ink: false })
  const lx = x - 9.6
  const lz = z + 1.4
  k.cyl('stone', lx, y, lz, 1.6, 2.0, 2.2, 10)
  k.cyl('plaster', lx, y + 2.2, lz, 1.2, 1.45, 3.2, 10)
  k.cyl('red', lx, y + 5.4, lz, 1.0, 1.2, 2.2, 10)
  k.cyl('plaster', lx, y + 7.6, lz, 0.88, 1.0, 2.0, 10)
  k.cyl('iron', lx, y + 9.6, lz, 1.35, 1.35, 0.25, 10)
  k.cyl('lampHead', lx, y + 9.85, lz, 0.44, 0.44, 1.14, 8, { ink: false })
  for (const [dx, dz] of [[-0.61, -0.61], [-0.61, 0.61], [0.61, -0.61], [0.61, 0.61]] as const) {
    k.box('iron', lx + dx, y + 9.85, lz + dz, 0.27, 1.14, 0.27, { ink: false })
  }
  k.cyl('iron', lx, y + 10.99, lz, 1.04, 1.04, 0.16, 8, { ink: false })
  k.cone('roofGrey', lx, y + 11.15, lz, 1.14, 1.05, 8)
  k.shadow(x, z, 12, 9, 9.5)
  k.shadow(sx, sz, 7, 7, 4.5)
  k.shadow(lx, lz, 3.4, 3.4, 12)
  return { lighthouse: new k.T.Vector3(lx, y + 10.45, lz) }
}

/** ② 抓取码头：黄色门机（四柱 + 悬臂）+ 单坡装卸棚 */
export function station02(k: GeoKit): void {
  const x = -5
  const z = 7.2
  const y = QUAY_Y
  for (const [dx, dz] of [[-3.2, -1.2], [3.2, -1.2], [-3.2, 1.4], [3.2, 1.4]] as const) k.box('hazard', x + dx, y, z + dz, 0.5, 7.2, 0.5)
  k.box('hazard', x, y + 7.2, z + 0.1, 7.6, 0.6, 4.0)
  k.box('hazard', x, y + 7.8, z + 1.6, 1.0, 0.5, 9.0)
  k.box('iron', x, y + 8.3, z + 1.6, 2.2, 1.5, 2.2)
  k.facadeWindow('winLit', x, y + 8.64, z + 2.7, 1.4, 0.8)
  k.box('roofGrey', x, y + 9.8, z + 1.6, 2.8, 0.25, 2.8)
  k.box('neon', x, y + 10.05, z + 1.6, 0.36, 0.36, 0.36, { ink: false })
  k.box('hazard', x, y + 6.6, z + 1.6, 0.9, 0.5, 0.9, { ink: false }) // 小车
  const sx = x + 10.5
  const sz = z + 0.2 // 单坡装卸棚
  k.box('stone', sx, y, sz, 7.0, 3.0, 3.6)
  k.shed('roofGrey', sx, y + 3.0, sz, 7.8, 1.0, 4.6, { eave: 'iron' })
  k.facadeWindow('winLit', sx, y + 0.4, sz + 1.8, 5, 2)
  for (const dx of [-3.55, 3.55]) k.box('iron', sx + dx, y, sz + 2.04, 0.4, 3.05, 0.4, { ink: false })
  crateStack(k, sx + 4.6, sz - 1.4, 2, 2)
  for (let i = 0; i < 4; i++) k.cyl('iron', x - 7 + i * 1.2, y, z + 1.9, 0.2, 0.24, 0.55, 8, { ink: false })
  k.shadow(x, z, 8, 5, 9)
  k.shadow(sx, sz, 8, 5, 4.2)
}

/** ③ 打标车间：单条打标线（进料 → 压头打标 → 出料） */
export function station03(k: GeoKit): TagLineParts {
  const x = 22
  const z = -6
  const y = DECK_Y
  const bz = -7.6 // 墙体中心：墙体后退到 z∈[-10,-5.2]，把檐下 3.2 留给打标线
  plinth(k, x, z, 16, 8.4)
  // 墙体四面按窗洞分段：玻璃退进外墙 0.34（以外墙为进深基准），不再是在实墙外贴框
  const wallY = y + 0.45
  const openings = k.windowOpenings(15, 4.8, 2.2 - 0.45, { nx: 6, nz: 2, ww: 1.1 })
  openings.back.push({ u: -5.4, v: 0.8 - 0.45, w: 3, h: 1.22, role: 'winLit' })
  k.boxOpenings('indWall', x, wallY, bz, 15, 4.6, 4.8, { depth: 0.34, ...openings })
  k.box('steel', x, y + 0.45, z + 3.0, 15, 0.25, 0.25, { ink: false })
  for (let i = 0; i < 5; i++) k.box('steel', x - 7.2 + i * 3.6, y + 0.45, z + 3.85, 0.44, 4.6, 0.44, { ink: false }) // 前檐钢柱
  k.box('steel', x, y + 5.05, z, 15.8, 0.25, 8.0, { ink: false })
  k.box('hazard', x, y + 4.7, z + 4.02, 15.2, 0.24, 0.1, { ink: false }) // 檐口警示带
  k.gable('indRoofB', x, y + 5.3, z, 16.2, 2.8, 8.6, { eave: 'steel' })
  k.box('indWall', x, y + 7.5, z, 6.2, 0.9, 2.0) // 屋顶气楼
  k.shed('indRoofA', x, y + 8.4, z, 6.8, 0.6, 2.6, { eave: 'steel' })
  k.cyl('steel', x + 4.6, y + 6.5, z - 1.2, 0.36, 0.44, 2.9, 8) // 排气筒
  k.cyl('iron', x + 4.6, y + 9.4, z - 1.2, 0.48, 0.4, 0.28, 8, { ink: false })
  k.box('sign', x, y + 4.2, z + 4.12, 5.2, 0.9, 0.14)
  k.box('red', x - 2.3, y + 4.35, z + 4.2, 0.5, 0.6, 0.08, { ink: false })
  k.box('red', x - 1.6, y + 4.35, z + 4.2, 0.5, 0.6, 0.08, { ink: false })
  k.box('red', x - 0.9, y + 4.35, z + 4.2, 0.5, 0.6, 0.08, { ink: false })
  // 打标线（檐下敞开区）：辊道 + 警示黄护边 + 压头龙门
  const lz = -3.6
  k.box('steel', x, y + 0.45, lz, 13.6, 0.7, 1.0)
  k.box('belt', x, y + 1.15, lz, 13.4, 0.08, 0.8, { ink: false })
  for (const s of [-0.46, 0.46]) k.box('hazard', x, y + 1.13, lz + s, 13.4, 0.12, 0.08, { ink: false })
  k.box('steel', x - 1.8, y + 0.45, lz + 0.85, 0.42, 2.9, 0.42) // 压杆立柱（辊道南侧）
  k.box('steel', x - 1.8, y + 3.0, lz + 0.45, 0.3, 0.3, 1.2) // 横臂
  const press: PressState = { head: k.dynBox('hazard', 0.8, 0.45, 0.8, null, false), x: x - 1.8, y: y + 2.725, z: lz }
  press.head.position.set(press.x, press.y, press.z)
  const tags: TagCard[] = []
  for (let q = 0; q < 3; q++) {
    tags.push({ m: k.dynBox('crateA', 0.9, 0.5, 0.7, null, false), k: q, x0: x - 6.3, x1: x + 6.3, y: y + 1.48, z: lz })
  }
  k.shadow(x, z, 16, 8.4, 8)
  return { press, tags }
}

/** ④ 向量炉：八角砖窑 + 锥形砖烟囱（顶置料斗接 ③ 来料） */
export function station04(k: GeoKit): void {
  const x = 46
  const z = -6
  const y = DECK_Y
  plinth(k, x, z, 12, 9)
  k.cyl('brick', x, y + 0.45, z, 3.5, 4.0, 4.6, 8)
  k.cyl('brickDark', x, y + 5.05, z, 3.6, 3.6, 0.3, 8, { ink: false })
  k.cyl('brick', x, y + 5.35, z, 2.5, 3.3, 1.7, 8)
  k.cone('roofGrey', x, y + 7.05, z, 3.0, 1.6, 8)
  for (const h of [1.6, 3.0, 4.4]) k.cyl('iron', x, y + h, z, 4.02 - (h - 0.45) * 0.06, 4.02 - (h - 0.45) * 0.06, 0.22, 8, { ink: false })
  k.box('iron', x + 3.9, y + 0.45, z, 0.2, 2.2, 1.6)
  k.box('ember', x + 3.5, y + 1.3, z, 0.3, 1.0, 1.0, { ink: false }) // 窑门炉火
  k.box('ember', x - 1.6, y + 9.2, z + 0.6, 1.2, 0.1, 1.2, { ink: false })
  k.box('iron', x - 1.6, y + 7.9, z + 0.6, 1.6, 1.3, 1.6) // 顶置投料斗
  k.box('iron', x - 3.6, y + 5.9, z + 1.6, 3.6, 0.25, 1.0, { rz: 0.6 })
  const cx = x + 5.0
  const cz = z - 2.8 // 烟囱
  k.cyl('brick', cx, y + 0.45, cz, 1.05, 1.7, 15.5, 10)
  k.cyl('brickDark', cx, y + 15.95, cz, 1.25, 1.15, 0.5, 10, { ink: false })
  k.cyl('iron', cx, y + 16.45, cz, 0.05, 0.05, 1.3, 8, { ink: false })
  for (const h of [4, 8, 12]) k.cyl('iron', cx, y + h, cz, 1.75 - h * 0.04, 1.75 - h * 0.04, 0.2, 10, { ink: false })
  k.box('stone', x - 3.6, y + 0.45, z + 2.6, 4.2, 2.6, 2.4) // 控制附楼
  k.shed('roofGrey', x - 3.6, y + 3.05, z + 2.6, 4.8, 0.7, 3.0, { eave: 'iron' })
  k.box('iron', x - 0.8, y + 1.6, z + 1.8, 2.4, 0.5, 0.5)
  k.facadeWindows(x - 3.6, y + 1.4, z + 2.6, 4.2, 2.4, { nx: 2, nz: 1, ww: 0.8, lit: 0.9 })
  k.shadow(x, z, 12, 9, 8)
  k.shadow(cx, cz, 3.2, 3.2, 17)
}

/** ⑤ 标签库：柱廊馆舍 + 石板蓝灰屋顶 + 穹顶 + 档案侧翼 */
export function station05(k: GeoKit): void {
  const x = 66
  const z = -6
  const y = DECK_Y
  plinth(k, x, z, 18, 8)
  // 前墙按门洞 / 窗洞分段：中间那扇窗给门洞让位（仍消耗同一个 rnd），门窗不再互穿
  const wallY = y + 0.45
  const openings = k.windowOpenings(16, 6.2, 1.5 - 0.45, { nx: 7, nz: 3, ww: 0.95, skip: (face, i) => face === 'front' && i === 3 })
  openings.front.push({ u: 0, v: 0, w: 2.2, h: 2.8, role: 'iron' })
  k.boxOpenings('stone', x, wallY, z - 0.6, 16, 4.4, 6.2, { depth: 0.34, ...openings })
  k.box('cap', x, y + 4.85, z - 0.6, 16.6, 0.25, 6.8, { ink: false })
  k.hip('slate', x, y + 5.1, z - 0.6, 17, 2.0, 7.2)
  k.cyl('stone', x, y + 5.6, z - 0.6, 2.5, 2.8, 1.3, 12) // 阅览穹顶
  k.cone('slate', x, y + 6.9, z - 0.6, 2.9, 2.0, 12)
  k.box('lampHead', x, y + 8.85, z - 0.6, 0.42, 0.5, 0.42, { ink: false })
  k.box('sign', x, y + 4.0, z + 2.55, 3.4, 0.7, 0.14)
  for (let i = 0; i < 6; i++) k.cyl('stone', x - 6.6 + i * 2.64, y + 0.45, z + 3.0, 0.28, 0.32, 3.9, 8)
  k.box('cap', x, y + 4.35, z + 3.0, 14.6, 0.45, 1.3)
  k.box('base', x, y + 0.45, z + 3.0, 14.6, 0.2, 1.5, { ink: false })
  k.box('stone', x + 10.6, y + 0.45, z - 0.8, 4.4, 2.8, 5.4) // 档案侧翼
  k.box('cap', x + 10.6, y + 3.25, z - 0.8, 5.0, 0.3, 6.0, { ink: false })
  for (let i = 0; i < 3; i++) k.box('win', x + 9.2 + i * 1.4, y + 3.55, z - 0.8, 0.8, 0.2, 0.8)
  for (let i = 0; i < 4; i++) k.box('iron', x - 9.4, y + 0.45 + i * 0.9, z - 2.2, 0.2, 0.12, 3.4, { ink: false }) // 出库货架
  for (const dz of [-3.8, -0.6]) k.box('iron', x - 9.4, y + 0.45, z + dz, 0.36, 3.6, 0.36, { ink: false })
  crateStack(k, x - 11.8, z - 3.4, 2, 3, 0.2)
  k.shadow(x, z, 18, 8, 7)
  k.shadow(x + 10.6, z - 0.8, 5, 6, 3.4)
}
