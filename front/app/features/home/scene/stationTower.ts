/**
 * ⑥ 站内搜索：山顶天线塔站（城市最高地标）——台地 + 四段收分格构塔 + 雷达罩 + 控制屋，
 * 扫描环 / 塔顶 ping 环 / 抛物面缓转 / 航空灯呼吸。换 ⑦ 风格时屋面不得抬过 y≈13。
 */
import type { Group, Mesh, MeshBasicMaterial, Color } from 'three'
import type { GeoKit } from './geometry'
import { TOWN_Y } from './terrain'
import { BEACON_HEX, PING_HEX } from './palette'

/** 四段收分格构：[边长, 段高] */
export const TOWER_SEGS: readonly (readonly [number, number])[] = [[4.6, 8.5], [3.6, 8], [2.6, 7.5], [1.6, 7]]
export const TOWER_H = 31 // 8.5 + 8 + 7.5 + 7

export interface TowerParts {
  x: number
  z: number
  ty: number
  /** 航空灯材质：独立于调色板，1.4s 呼吸 */
  beacon: { mat: MeshBasicMaterial, base: Color }
  /** 抛物面：外层保持倾斜，这层绕自身轴缓转 */
  dish: Group
  /** 塔身扫描环：方形细框上下往返，边长跟塔的收分插值 */
  scan: { g: Group, y0: number, h: number, bars: Mesh[] }
  /** 塔顶 ping 环：水平扩散并淡出 */
  ping: { m: Mesh, mat: MeshBasicMaterial }
}

export function station06(k: GeoKit): TowerParts {
  const T = k.T
  const x = 26
  const z = -74
  const gy = TOWN_Y
  const ty = TOWN_Y + 3.2
  k.cyl('quayWall', x, gy - 1, z, 10.6, 11.6, 4.2, 16) // 台地挡墙
  k.cyl('grass2', x, ty - 0.12, z, 10.5, 10.5, 0.14, 16, { ink: false })
  const rampRun = 8.4
  const rise = ty - gy
  const rampAngle = Math.atan2(rise, rampRun)
  k.addGeom('shoulder', new T.BoxGeometry(3, 0.34, Math.hypot(rampRun, rise)), {
    x: 27, y: (gy + ty) / 2 - 0.17 * Math.cos(rampAngle), z: -61.7 - 0.17 * Math.sin(rampAngle), rx: rampAngle,
  })
  k.box('shoulder', 27, ty - 0.08, -68, 3, 0.1, 4.4, { ink: false })
  let y0 = ty
  for (const [w, h] of TOWER_SEGS) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) k.box('iron', x + (sx * w) / 2, y0, z + (sz * w) / 2, 0.44, h, 0.44, { ink: false })
    k.box('iron', x, y0 + h - 0.2, z, w + 0.4, 0.2, w + 0.4, { ink: false })
    k.box('iron', x, y0 + h * 0.5 - 0.08, z, w + 0.1, 0.14, w + 0.1, { ink: false })
    if (w > 3) { // 上面两段不挂斜撑：远景偏密
      const L = Math.hypot(w, h)
      const a = Math.atan2(h, w)
      k.box('iron', x, y0 + h / 2, z + w / 2, L, 0.16, 0.16, { rz: a, ink: false })
      k.box('iron', x, y0 + h / 2, z - w / 2, L, 0.16, 0.16, { rz: -a, ink: false })
      k.box('iron', x + w / 2, y0 + h / 2, z, L, 0.16, 0.16, { ry: Math.PI / 2, rz: a, ink: false })
      k.box('iron', x - w / 2, y0 + h / 2, z, L, 0.16, 0.16, { ry: Math.PI / 2, rz: -a, ink: false })
    }
    y0 += h
  }
  k.cyl('iron', x, y0, z, 0.22, 0.22, 5.4, 6, { ink: false })
  for (const [dx, dy] of [[-1.7, 1.0], [1.7, 1.0], [-1.2, 2.5], [1.2, 2.5]] as const) {
    k.box('iron', x + dx, y0 + dy, z, 1.3, 0.1, 0.1, { ink: false })
    k.box('plaster', x + dx, y0 + dy - 0.1, z, 0.42, 1.0, 0.24, { ink: false })
  }
  const beacon = { mat: k.own(new T.MeshBasicMaterial({ color: BEACON_HEX, vertexColors: true })), base: new T.Color(BEACON_HEX) }
  for (const [bx, by, bz, s] of [[x, y0 + 5.4, z, 0.55], [x, ty + 16.4, z + 1.7, 0.36], [x, ty + 24.2, z + 1.2, 0.34]] as const) {
    const sh = k.shaded(new T.BoxGeometry(s, s, s), false)
    const m = new T.Mesh(sh.geom, beacon.mat)
    m.position.set(bx, by + s / 2, bz)
    k.scene.add(m)
  }
  const rx = x + 6.6
  const rz = z + 3.6 // 雷达罩
  k.cyl('stone', rx, ty, rz, 1.5, 1.8, 1.7, 10)
  k.addGeom('plaster', new T.IcosahedronGeometry(2.1, 0), { x: rx, y: ty + 3.4, z: rz, ry: 0.4 })
  const hx = x - 6.2
  const hz = z + 3.2 // 控制屋
  k.box('stone', hx, ty, hz, 5.4, 2.9, 4.2)
  k.box('cap', hx, ty + 2.9, hz, 6.0, 0.2, 4.8, { ink: false })
  k.hip('roofRed', hx, ty + 3.1, hz, 6.2, 1.3, 5.0)
  k.facadeWindows(hx, ty + 1, hz, 5.4, 4.2, { nx: 2, nz: 2, ww: 0.95, lit: 0.9 })
  k.facadeWindow('winLit', hx, ty + 0.32, hz + 2.1, 1.26, 1.78)
  const dg = new T.Group()
  dg.position.set(hx + 3.6, ty + 1.83, hz - 2.8)
  dg.rotation.z = 1.2
  k.scene.add(dg)
  const dish = new T.Group()
  dg.add(dish)
  k.dyn('plaster', new T.ConeGeometry(1.4, 0.65, 10), dish, false)
  k.dynBox('iron', 0.12, 0.12, 1.5, dish, false).position.set(0, 0.12, 0.75)
  k.box('iron', hx + 3.6, ty, hz - 2.8, 0.4, 1.83, 0.4, { ink: false })
  for (let i = 0; i < 20; i++) { // 台地围栏，南侧留坡道口
    const a = (i / 20) * Math.PI * 2
    if (Math.abs(a - Math.PI / 2) < 0.42) continue
    k.box('curb', x + Math.cos(a) * 9.7, ty, z + Math.sin(a) * 9.7, 0.6, 0.55, 0.6, { ry: a, ink: false })
  }
  k.shadow(x, z, 21, 21, 3.2)
  k.shadow(x, z, 5, 5, 20)
  k.shadow(hx, hz, 6, 5, 4.4)
  const sg = new T.Group()
  k.scene.add(sg)
  const scan: TowerParts['scan'] = { g: sg, y0: ty + 1, h: TOWER_H - 2, bars: [] }
  for (const s of [-1, 1]) {
    const a = k.dynBox('scan', 1, 0.3, 0.3, sg, false)
    const b = k.dynBox('scan', 0.3, 0.3, 1, sg, false)
    a.userData = { axis: 'x', s }
    b.userData = { axis: 'z', s }
    scan.bars.push(a, b)
  }
  const pingMat = k.own(new T.MeshBasicMaterial({ color: PING_HEX, transparent: true, opacity: 0, depthWrite: false, fog: false, side: T.DoubleSide }))
  const pingMesh = new T.Mesh(k.ownGeometry(new T.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2)), pingMat)
  pingMesh.position.set(x, ty + TOWER_H + 2.2, z)
  pingMesh.renderOrder = 6
  pingMesh.visible = false
  k.scene.add(pingMesh)
  return { x, z, ty, beacon, dish, scan, ping: { m: pingMesh, mat: pingMat } }
}
