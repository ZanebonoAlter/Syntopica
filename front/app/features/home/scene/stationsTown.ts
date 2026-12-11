/**
 * ⑧ 日报社 / ⑨ 订阅咨询处 / ⑩ 读者阅览室（产出带，小镇语汇）。
 * ⑧ 金属屋面 + 采光井 + 霓虹报头；⑨ 瞭望塔楼 + 翻牌目录墙 + 筛选辊台 + 回流口；
 * ⑩ 读书檐廊 + 矮报架 + 三级阶梯坐席 + 八角报刊亭 + 意见箱（反馈从这里开始回流）。
 */
import type { Group, Mesh } from 'three'
import type { GeoKit } from './geometry'
import { TOWN_Y, crateStack, height, plinth } from './terrain'
import { hash1 } from './mathx'
import { CRATES } from './palette'

export interface PrintParts {
  sheet: Mesh
  outletZ: number
}

/** 金属屋面 + 中央采光井 + 霓虹报头 + 排气管 */
export function station08(k: GeoKit): PrintParts {
  const x = 86
  const z = -45.5
  const y = TOWN_Y
  plinth(k, x, z, 14, 11)
  k.box('stone', x, y + 0.45, z, 12.4, 4.8, 9.4)
  k.box('cap', x, y + 5.25, z, 13.2, 0.3, 10.2, { ink: false })
  k.box('roofMetal', x, y + 5.55, z, 13.0, 0.35, 10.0)
  k.box('cap', x, y + 5.9, z, 5.2, 0.5, 0.5)
  k.box('cap', x, y + 5.9, z - 3.4, 5.2, 0.5, 0.5)
  k.box('cap', x - 2.6, y + 5.9, z - 1.7, 0.5, 0.5, 3.4)
  k.box('cap', x + 2.6, y + 5.9, z - 1.7, 0.5, 0.5, 3.4)
  k.box('screen', x, y + 5.9, z - 1.7, 4.7, 0.1, 2.9, { ink: false })
  k.box('neon', x, y + 3.95, z + 4.8, 4.6, 1.1, 0.1, { ink: false }) // 霓虹报头
  k.box('sign', x, y + 4.15, z + 4.88, 4.0, 0.7, 0.08, { ink: false })
  for (const [dx, dz] of [[-4.2, -3.2], [-2.6, -3.6]] as const) {
    k.cyl('iron', x + dx, y + 5.9, z + dz, 0.32, 0.32, 2.0, 8)
    k.cyl('iron', x + dx, y + 7.9, z + dz, 0.44, 0.44, 0.25, 8, { ink: false })
  }
  k.facadeWindows(x, y + 1.6, z, 12.4, 9.4, { nx: 5, nz: 4, ww: 1.0 })
  k.facadeDoor('iron', x, y + 0.45, z + 4.7, 1.8, 2.5)
  k.box('iron', x - 7.2, y + 0.45, z + 3.0, 0.4, 3.4, 0.4, { ink: false })
  k.box('iron', x - 7.2, y + 3.6, z + 1.2, 0.25, 0.25, 4.0)
  crateStack(k, x - 8.6, z - 3.0, 2, 3, 0.2)
  const outletZ = z + 4.8
  const sheet = k.dynBox('sign', 1.55, 0.08, 1.5, null, false)
  sheet.position.set(x, y + 1.75, outletZ)
  sheet.visible = false
  k.shadow(x, z, 14, 11, 6.2)
  return { sheet, outletZ }
}

export const FLAP_ROLES = ['sign', 'crateA', 'crateB', 'crateC'] as const

export interface Flap {
  m: Mesh
  i: number
  ph: number
}

export interface Cand {
  m: Mesh
  ph: number
  role: string
  id: number
  y: number
  z: number
}

export interface DiscoveryParts {
  /** 风向标 */
  vane: Group
  flaps: Flap[]
  cands: Cand[]
}

/** 红瓦小楼 + 西侧瞭望塔楼 + 条纹遮阳篷 + 翻牌目录墙 5×4 + 筛选辊台 + 回流口 */
export function station09(k: GeoKit): DiscoveryParts {
  const T = k.T
  const x = 22
  const z = -45.5
  const y = TOWN_Y
  plinth(k, x - 0.9, z, 12, 8)
  k.box('plaster', x, y + 0.45, z - 0.6, 7.4, 3.2, 5.4)
  k.box('cap', x, y + 3.65, z - 0.6, 8.0, 0.22, 6.0, { ink: false })
  k.gable('roofRed', x, y + 3.87, z - 0.6, 8.4, 1.9, 6.4, { eave: 'cap' })
  k.box('sign', x, y + 2.6, z + 2.16, 2.6, 0.6, 0.12)
  k.facadeWindow('win', x - 1.6, y + 1, z + 2.16, 1.8, 1.4)
  k.facadeWindow('winLit', x + 1.6, y + 0.76, z + 2.16, 1.6, 1.99)
  for (let i = 0; i < 6; i++) k.box(i % 2 ? 'sign' : 'red', x - 3.2 + i * 1.28, y + 2.9, z + 2.75, 1.28, 0.18, 1.3, { ink: false }) // 条纹遮阳篷
  for (let i = 0; i < 3; i++) k.cyl('iron', x - 3.4 + i * 3.4, y + 0.45, z + 3.1, 0.18, 0.19, 2.45, 8, { ink: false })
  k.facadeWindows(x, y + 1.6, z - 0.6, 7.4, 5.4, { nx: 3, nz: 2, ww: 0.9, lit: 0.8 })
  k.box('street', x, y + 0.02, z + 4.4, 8.0, 0.08, 2.6, { ink: false })
  k.box('cap', x - 3.9, y, z + 4.4, 0.25, 0.6, 2.6, { ink: false })
  k.box('cap', x + 3.9, y, z + 4.4, 0.25, 0.6, 2.6, { ink: false })
  k.box('cap', x, y, z + 5.6, 8.0, 0.6, 0.25, { ink: false })
  const tx = x - 4.7
  const tz = z - 0.6 // 瞭望塔楼：西侧与主屋咬合，把剪影和 ⑩ 拉开
  k.box('stone', tx, y + 0.45, tz, 2.6, 7.5, 2.6)
  k.box('cap', tx, y + 7.95, tz, 3.0, 0.22, 3.0, { ink: false })
  k.hip('roofGrey', tx, y + 8.17, tz, 3.2, 1.6, 3.2, { eave: 'cap' })
  for (const yy of [y + 2.6, y + 5.2]) {
    k.facadeWindow('winLit', tx, yy, tz + 1.3, 0.8, 1)
    k.facadeWindow('win', tx + 1.3, yy, tz, 0.8, 1, Math.PI / 2)
  }
  k.cyl('iron', tx, y + 9.6, tz, 0.07, 0.07, 1.8, 8, { ink: false })
  const vane = new T.Group()
  vane.position.set(tx, y + 11.0, tz)
  k.scene.add(vane)
  k.dynBox('iron', 1.5, 0.1, 0.08, vane, false)
  k.dynBox('red', 0.42, 0.34, 0.06, vane, false).position.x = 0.85
  k.dynBox('sign', 0.5, 0.3, 0.06, vane, false).position.x = -0.8
  const fx = x + 6.8
  const fz = z + 4.4 // 翻牌目录墙（朝南），立在主屋与 ⑩ 之间的空地上
  for (const s of [-2.45, 2.45]) k.cyl('iron', fx + s, y, fz, 0.18, 0.18, 3.9, 8, { ink: false })
  k.box('iron', fx, y + 1.0, fz - 0.1, 5.2, 2.9, 0.1)
  k.box('neon', fx, y + 3.9, fz, 5.4, 0.14, 0.14, { ink: false })
  const flaps: Flap[] = []
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      const m = k.dynBox('sign', 0.9, 0.6, 0.08, null, true)
      m.position.set(fx + (c - 2) * 0.98, y + 1.35 + r * 0.68, fz + 0.06)
      flaps.push({ m, i: r * 5 + c, ph: hash1(r * 5 + c, 3.7) })
    }
  }
  const rz = z + 3.8 // 筛选辊台：候选东侧进 → 待裁决 → 接受走西端回流口 / 退回原路
  for (let i = 0; i < 9; i++) k.addGeom('pipe', new T.CylinderGeometry(0.14, 0.14, 1.0, 8), { x: 19.8 + i * 0.7, y: y + 1.3, z: rz, rx: Math.PI / 2, ink: false })
  for (const s of [-0.55, 0.55]) k.box('iron', 22.6, y + 1.16, rz + s, 6.2, 0.14, 0.1, { ink: false })
  for (const [lx, lz] of [[19.8, -0.5], [19.8, 0.5], [25.4, -0.5], [25.4, 0.5]] as const) k.box('iron', lx, y, rz + lz, 0.31, 1.16, 0.31, { ink: false })
  k.box('base', 17.4, y, rz, 1.2, 1.5, 1.3) // 回流口
  k.box('cap', 17.4, y + 1.5, rz, 1.4, 0.16, 1.5, { ink: false })
  k.box('neon', 17.4, y + 1.66, rz, 0.9, 0.12, 0.9, { ink: false })
  const cands: Cand[] = []
  for (let i = 0; i < 2; i++) {
    const role = CRATES[i]!
    cands.push({ m: k.dynBox(role, 0.6, 0.6, 0.6, null, true), ph: i / 2, role, id: i, y, z: rz })
  }
  k.shadow(x, z, 9, 8, 5.4)
  k.shadow(tx, tz, 3.2, 3.2, 9)
  return { vane, flaps, cands }
}

export interface Paper {
  m: Mesh
  ph: number
}

export interface MailState {
  flag: Group
  letter: Mesh
  x: number
  y: number
  z: number
}

export interface ReaderParts {
  papers: Paper[]
  mail: MailState
}

/** 坐姿读者（静态身体；报纸右页在 papers 里动态翻页） */
function person(k: GeoKit, x: number, y: number, z: number): void {
  k.box('crateC', x, y, z, 0.42, 0.5, 0.3, { ink: false })
  k.box('plaster', x, y + 0.5, z, 0.3, 0.3, 0.3, { ink: false })
  k.box('crateB', x, y, z + 0.25, 0.4, 0.16, 0.5, { ink: false })
  k.box('sign', x - 0.16, y + 0.28, z + 0.36, 0.3, 0.42, 0.05, { ink: false }) // 报纸左页
}

/** 立姿读者 */
function stander(k: GeoKit, x: number, y: number, z: number): void {
  k.box('crateC', x, y, z, 0.42, 0.9, 0.3, { ink: false })
  k.box('plaster', x, y + 0.9, z, 0.3, 0.3, 0.3, { ink: false })
  k.box('sign', x - 0.16, y + 0.5, z + 0.3, 0.3, 0.42, 0.05, { ink: false })
}

/** 报纸右页：绕书脊翻页 */
function paper(k: GeoKit, papers: Paper[], x: number, y: number, z: number, ph: number): void {
  const g = new k.T.BoxGeometry(0.3, 0.42, 0.05)
  g.translate(0.15, 0, 0)
  const m = k.dyn('sign', g, null, false)
  m.position.set(x, y, z)
  papers.push({ m, ph })
}

/** 读书檐廊 + 矮报架 + 三级阶梯坐席 + 八角报刊亭 + 红色意见箱（反馈从这里开始回流） */
export function station10(k: GeoKit): ReaderParts {
  const T = k.T
  const x = 42
  const z = -45.5
  const y = TOWN_Y
  plinth(k, x, z - 0.55, 15, 7.9)
  k.box('stone', x, y + 0.45, z - 0.8, 13, 3.4, 5.6)
  k.box('cap', x, y + 3.85, z - 0.8, 13.6, 0.22, 6.2, { ink: false })
  k.gable('roofGreen', x, y + 4.07, z - 0.8, 14, 2.2, 6.6)
  k.box('sign', x, y + 3.0, z + 2.05, 3.0, 0.6, 0.12)
  k.facadeWindows(x, y + 1.5, z - 0.8, 13, 5.6, { nx: 6, nz: 2, ww: 1.0, lit: 0.85 })
  for (let i = 0; i < 6; i++) k.box('steel', x - 6.2 + i * 2.48, y + 0.45, z + 3.15, 0.38, 2.6, 0.38, { ink: false })
  k.box('cap', x, y + 3.05, z + 2.96, 13.4, 0.23, 2.12, { ink: false })
  k.box('shoulder', x, y + 0.45, z + 2.5, 12.4, 1.0, 0.4) // 矮报架：压到窗台以下，夜里让窗透光
  for (let i = 0; i < 9; i++) k.box(CRATES[i % 3]!, x - 5.6 + i * 1.4, y + 1.45, z + 2.5, 0.9, 0.5, 0.06, { rx: -0.3, ink: false })
  // 檐下三盏灯：夜里全城最暖的一块（灯晕必须高过基座与阶梯，否则被埋在里面看不见）
  for (const dx of [-4.4, 0, 4.4]) {
    k.box('iron', x + dx, y + 2.65, z + 3.3, 0.28, 0.4, 0.28, { ink: false })
    k.box('lampHead', x + dx, y + 2.4, z + 3.3, 0.34, 0.26, 0.34, { ink: false })
    k.glow(x + dx, y + 0.74, z + 4.0, 5)
  }
  for (let i = 0; i < 3; i++) k.box(i % 2 ? 'base' : 'stone', x, y, z + 3.85 + i * 0.9, 12, 0.6 - i * 0.2, 0.9) // 三级阶梯坐席
  const papers: Paper[] = []
  let n = 0
  for (const [dx, tier, jx] of [[-4.6, 0, 0.0], [-1.9, 0, 0.25], [1.6, 0, -0.2], [4.9, 0, 0.15], [-3.2, 1, -0.15], [0.4, 1, 0.3], [3.7, 1, 0.0], [-5.2, 2, 0.2], [2.2, 2, -0.25]] as const) {
    const sy = y + 0.6 - tier * 0.2
    const px = x + dx + jx
    const pz = z + 3.85 + tier * 0.9 - 0.12
    person(k, px, sy, pz)
    paper(k, papers, px, sy + 0.28, pz + 0.36, hash1(n * 3.3, tier * 7.1))
    n++
  }
  const mx = x - 6.4
  const mz = z + 4.9 // 意见箱：阶梯西侧显眼处
  k.box('base', mx, y, mz, 0.9, 0.12, 0.9, { ink: false })
  k.cyl('red', mx, y + 0.12, mz, 0.42, 0.48, 1.5, 8)
  k.cyl('red', mx, y + 1.62, mz, 0.54, 0.54, 0.18, 8, { ink: false })
  k.box('iron', mx, y + 1.2, mz + 0.44, 0.5, 0.08, 0.06, { ink: false })
  k.cyl('iron', mx, y + 1.8, mz, 0.15, 0.15, 1.1, 8, { ink: false })
  const flag = new T.Group()
  flag.position.set(mx, y + 2.6, mz)
  k.scene.add(flag)
  k.dynBox('red', 0.6, 0.36, 0.05, flag, false).position.x = 0.3
  const mail: MailState = { flag, letter: k.dynBox('sign', 0.34, 0.24, 0.04, null, false), x: mx, y, z: mz }
  stander(k, mx - 0.95, y, mz + 0.2)
  paper(k, papers, mx - 0.95, y + 0.5, mz + 0.5, 0.61)
  const px = x + 9.6
  const pz = z + 0.6 // 八角报刊亭 + 展示报板
  k.cyl('stone', px, y + 0.02, pz, 1.9, 2.0, 0.5, 8)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39
    k.box('iron', px + Math.cos(a) * 1.6, y + 0.5, pz + Math.sin(a) * 1.6, 0.36, 2.3, 0.36, { ry: -a, ink: false })
  }
  k.cyl('plaster', px, y + 0.5, pz, 1.53, 1.53, 1.1, 8)
  k.cone('roofRed', px, y + 2.8, pz, 2.4, 1.3, 8)
  k.box('lampHead', px, y + 2.5, pz, 0.5, 0.3, 0.5, { ink: false })
  k.glow(px, height(px, pz) + 0.14, pz, 4)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26
    k.box('sign', px + Math.cos(a) * 1.55, y + 1.0, pz + Math.sin(a) * 1.55, 0.9, 0.6, 0.32, { ry: -a + Math.PI / 2, ink: false })
  }
  stander(k, px + 2.7, y, pz + 1.5)
  paper(k, papers, px + 2.7, y + 0.5, pz + 1.8, 0.37)
  k.shadow(x, z, 15, 9, 5)
  k.shadow(px, pz, 4, 4, 3.4)
  return { papers, mail }
}
