/**
 * 逐帧驱动全部动线。所有位置都是累计秒数 `anim` 的纯函数；`night` / `tint` 来自当天的昼夜采样。
 */
import type { Color } from 'three'
import { DECK_Y, QUAY_Y, TOWN_Y, height } from './terrain'
import { NEON_GLOW_HEX, PING_DAY_HEX, PING_HEX } from './palette'
import { hash1, lerp, smooth, smoothstep } from './mathx'
import { TOWER_H, TOWER_SEGS } from './stationTower'
import { HALL, LANE_TIER } from './stationHall'
import { FLAP_ROLES } from './stationsTown'
import type { Dynamics } from './movers'

export function animateDynamics(d: Dynamics, dt: number, night: number, tint: Color): void {
  const { curves, matOf } = d
  d.anim += dt
  const anim = d.anim
  d.ships.forEach((s, i) => { // 01 装货 → 出海 → 02 靠泊卸货 → 返航
    const u = (anim / 54 + i / 3) % 1
    const p = curves.ship.getPointAt(u)
    const tg = curves.ship.getTangentAt(u)
    s.position.set(p.x, 0.42 + Math.sin(anim * 1.3 + i) * 0.05, p.z)
    s.rotation.y = Math.atan2(tg.x, tg.z)
    const loaded = u > 0.42 && u < 0.78
    const sb = d.shipBodies[i]!
    for (const c of sb.cargo) c.visible = loaded
    sb.body.position.y = loaded ? -0.09 : 0
  })
  const cyc = (anim % 8) / 8 // 门机抓斗：8s 五拍，靠泊时吊卸
  const g = cyc < 0.25 ? smooth(cyc / 0.25) : cyc < 0.5 ? 1 : cyc < 0.75 ? 1 - smooth((cyc - 0.5) / 0.25) : 0
  const BEAM_Y = QUAY_Y + 8.0
  d.crane.position.set(-5 + Math.sin(anim * 0.35) * 2.4, QUAY_Y + 2.2 + g * 3.4, 10.6 + Math.cos(anim * 0.35) * 0.6)
  d.cable.scale.y = Math.max(0.1, BEAM_Y - d.crane.position.y)
  d.cable.position.set(d.crane.position.x, (BEAM_Y + d.crane.position.y) / 2, d.crane.position.z)
  d.craneLoad.visible = g > 0.6
  d.trucks.forEach((t, i) => { // 02 ↔ 03 港后货运
    const u = (anim / 26 + i / 3) % 1
    const p = curves.truck.getPointAt(u)
    const tg = curves.truck.getTangentAt(u)
    t.g.position.set(p.x, height(p.x, p.z) + 0.02, p.z)
    t.g.rotation.y = Math.atan2(tg.x, tg.z)
    t.load.visible = u < 0.5
  })
  { // 送报车：08 日报社 → ⑩ 阅览室（日报被消费）
    const u = (anim / 30) % 1
    const p = curves.paper.getPointAt(u)
    const tg = curves.paper.getTangentAt(u)
    d.paperTruck.g.position.set(p.x, height(p.x, p.z) + 0.02, p.z)
    d.paperTruck.g.rotation.y = Math.atan2(tg.x, tg.z)
    d.paperTruck.load.visible = u < 0.55
  }
  for (const r of d.rings) { // 管道料环：03 → 04 → 05
    const u = (anim * r.cyclesPerSecond + r.ph) % 1
    r.m.position.set(lerp(r.f.a[0], r.f.b[0], u), r.f.y, lerp(r.f.a[1], r.f.b[1], u))
  }
  for (const c of d.cabins) { // 索道吊厢：05 → 07 → 08，往返
    const t = (anim / 16 + c.ph) % 2
    const u = t < 1 ? t : 2 - t
    c.g.position.set(lerp(c.f.a[0], c.f.b[0], u), c.f.y - 0.05 - 0.9 * 4 * u * (1 - u), lerp(c.f.a[1], c.f.b[1], u))
  }
  d.beam.rotation.y = anim * 0.5
  for (const b of d.boats) {
    b.g.position.y = 0.3 + Math.sin(anim * 0.9 + b.ph) * 0.07
    b.g.rotation.z = Math.sin(anim * 0.7 + b.ph) * 0.035
  }
  for (const bt of d.backTokens) { // 回流 ⑩ 意见箱 → 09 → 01
    const u = (anim / 48 + bt.ph) % 1
    const p = curves.trunk.getPointAt(u)
    const pop = u < 0.03 ? 1 - u / 0.03 : 0 // 从意见箱顶弹出
    bt.m.position.set(p.x, height(p.x, p.z) + 0.8 + pop * 1.2, p.z)
    bt.m.scale.setScalar(u < 0.015 ? lerp(0.3, 1, u / 0.015) : 1)
    bt.m.rotation.y = anim * 0.9 + bt.ph * 6
  }
  animateTower(d, anim, night, tint)
  d.discovery.vane.rotation.y = anim * 0.6 // ⑨ 风向标
  for (const f of d.discovery.flaps) { // ⑨ 翻牌目录墙：每 5s 翻一次，翻到侧面（看不见）时换色
    const t = anim / 5 + f.ph
    const u = t % 1
    const kk = u < 0.1 ? smooth(u / 0.1) : 1
    f.m.rotation.x = (Math.floor(t) + kk) * Math.PI
    const mat = matOf(FLAP_ROLES[(f.i + Math.floor(t + 0.05)) % FLAP_ROLES.length]!)
    if (f.m.material !== mat) f.m.material = mat
  }
  for (const c of d.discovery.cands) { // ⑨ 筛选辊台：候选进 → 待裁决 → 接受走回流口 / 退回原路（8s 一拍）
    const t = anim / 8 + c.ph
    const u = t % 1
    const acc = hash1(Math.floor(t) * 3.1, c.id * 7.7) < 0.66
    let px = 26.6
    let sc = 1
    if (u < 0.35) px = lerp(26.6, 22.6, smooth(u / 0.35))
    else if (u < 0.55) px = 22.6
    else if (u < 0.8) {
      const kk = smooth((u - 0.55) / 0.25)
      px = acc ? lerp(22.6, 17.9, kk) : lerp(22.6, 26.6, kk)
      sc = 1 - smoothstep(0.7, 1, kk)
    } else sc = 0
    c.m.visible = sc > 0.02
    c.m.scale.setScalar(Math.max(0.001, sc))
    c.m.position.set(px, c.y + 1.44 + 0.3 * sc, c.z)
    const mat = matOf(acc && u >= 0.55 ? 'sign' : c.role)
    if (c.m.material !== mat) c.m.material = mat
  }
  animateLanes(d, anim)
  animateTagLine(d, anim)
  for (const p of d.reader.papers) { // ⑩ 翻页：每 6s 绕书脊翻一次
    const t = anim / 6 + p.ph
    const u = t % 1
    const kk = u < 0.085 ? smooth(u / 0.085) : 1
    p.m.rotation.y = (Math.floor(t) + kk) * Math.PI
  }
  { // ⑩ 投信节拍：信落进箱口 → token 从箱顶弹出走回流道（8s 一拍，与 backTokens 出发同步）
    const { mail } = d.reader
    const mu = (anim % 8) / 8
    const lk = mu > 0.86 ? (mu - 0.86) / 0.14 : -1
    mail.letter.visible = lk >= 0
    if (lk >= 0) {
      const kk = smooth(Math.min(1, lk * 1.15))
      mail.letter.position.set(mail.x - 0.75 + 0.75 * kk, mail.y + 2.55 - 0.85 * kk * kk, mail.z + 0.1)
      mail.letter.rotation.z = -0.5 * (1 - kk)
    }
    mail.flag.rotation.y = Math.sin(anim * 1.7) * 0.25
  }
  d.walkers.forEach((w, i) => { // ⑩ → ⑨ 读者小径
    const t = (anim / 18 + i / 2) % 2
    const kk = t < 1 ? smooth(t) : smooth(2 - t)
    w.position.set(lerp(34.2, 26.9, kk), TOWN_Y + Math.abs(Math.sin(anim * 5.5 + i * 2)) * 0.07, -46.2)
    w.rotation.y = t < 1 ? Math.PI : 0
  })
  for (const s of d.smoke) { // ④ 烟囱
    const u = (anim / 7 + s.ph) % 1
    s.m.position.set(51 + u * 5.5 + Math.sin(u * 5 + s.ph * 9) * 0.5, DECK_Y + 17.4 + u * 9, -8.8 - u * 2.2)
    s.m.scale.setScalar(0.5 + u * 2.2)
    s.mat.opacity = 0.55 * (1 - u) * smoothstep(0, 0.12, u)
  }
  for (const c of d.clouds) {
    c.position.x += dt * 1.6
    if (c.position.x > 420) c.position.x = -420
  }
}

/** ⑥ 检索动画：塔身扫描环（上行=查询 / 下行=命中）+ 塔顶 ping 环 + 抛物面缓转 + 航空灯呼吸 */
function animateTower(d: Dynamics, anim: number, night: number, tint: Color): void {
  const { tower, c1, c2 } = d
  const u = anim % 10
  const kk = u < 4.5 ? smooth(u / 4.5) : u < 5 ? 1 : u < 9.5 ? 1 - smooth((u - 5) / 4.5) : 0
  const hy = tower.scan.y0 + kk * tower.scan.h
  const w = lerp(TOWER_SEGS[0]![0], TOWER_SEGS[3]![0], Math.min(Math.max((hy - tower.ty) / TOWER_H, 0), 1)) + 1.3
  tower.scan.g.position.set(tower.x, hy, tower.z)
  for (const b of tower.scan.bars) {
    const ud = b.userData as { axis: 'x' | 'z', s: number }
    if (ud.axis === 'x') {
      b.scale.x = w
      b.position.set(0, 0, ud.s * (w / 2))
    } else {
      b.scale.z = w
      b.position.set(ud.s * (w / 2), 0, 0)
    }
  }
  const pu = (anim % 6) / 3.5
  const ping = tower.ping
  ping.m.visible = pu < 1
  if (pu < 1) {
    ping.m.scale.setScalar(lerp(1.2, 26, pu))
    ping.mat.opacity = (1 - pu) * lerp(0.6, 1, night)
    ping.mat.color.copy(c2.set(PING_DAY_HEX)).multiply(tint).lerp(c1.set(PING_HEX), 0.15 + night * 0.85)
  }
  tower.dish.rotation.y = (anim * Math.PI) / 4
  tower.beacon.mat.color.copy(tower.beacon.base).multiply(tint).lerp(c1.set(NEON_GLOW_HEX), night * 0.92).multiplyScalar(0.35 + 0.65 * Math.sin((anim * Math.PI) / 1.4) ** 2)
}

/** ⑦ 泳道展架（每 2.5s 结算一跨，30s 自西向东扫一遍）+ ⑦ 流水线（上线 → 过龙门染档位色 → 落溜槽） */
function animateLanes(d: Dynamics, anim: number): void {
  const { matOf } = d
  {
    const slot = anim / 2.5
    const s = Math.floor(slot)
    const kk = slot - s
    const nb = HALL.nb
    const bay = s % nb
    const blend = smooth(Math.min(1, (kk * 2.5) / 1.2))
    const stepAt = (b: number, gg: number, w: number) => [-0.25, 0, 0.25][Math.floor(hash1(b * 17 + gg * 5, w) * 3)]!
    for (const p of d.hall.lanePlates) {
      const c = p.bay + nb * Math.floor((s - p.bay) / nb) // 该跨最近一次结算窗口
      p.m.scale.y = p.h0 + (p.bay === bay ? lerp(stepAt(p.bay, p.g, c - nb), stepAt(p.bay, p.g, c), blend) : stepAt(p.bay, p.g, c))
    }
  }
  for (const it of d.hall.beltItems) {
    const t = anim / 10 + it.ph
    const u = t % 1
    const tier = Math.floor(hash1(Math.floor(t) * 1.7, it.id * 5.3) * 3)
    let x = it.x
    let y = it.y
    let z: number
    let sc = smoothstep(0, 0.05, u)
    if (u < 0.7) z = lerp(-11.5, -15.4, u / 0.7)
    else {
      const kk = (u - 0.7) / 0.3
      z = lerp(-15.4, -17.2, kk)
      x = lerp(it.x, it.x - 0.95 + tier * 0.95, smooth(Math.min(1, kk * 1.6)))
      y = lerp(it.y, it.y - 0.4, kk)
      sc = 1 - smoothstep(0.5, 1, kk)
    }
    it.m.visible = sc > 0.02
    it.m.scale.setScalar(Math.max(0.001, sc))
    it.m.position.set(x, y, z)
    const mat = matOf(u >= 0.7 ? LANE_TIER[tier]! : 'crateA')
    if (it.m.material !== mat) it.m.material = mat
  }
}

/** ③ 打标线：卡片到位 → 压头落下 → 卡片染成档位色 → 出料（3 张卡轮转，9s 一圈） */
function animateTagLine(d: Dynamics, anim: number): void {
  const { press, tags } = d.tagLine
  let dn = 0
  for (const c of tags) {
    const t = anim / 9 + c.k / 3
    const u = t % 1
    const tier = Math.floor(hash1(Math.floor(t) * 2.3, c.k * 9.1) * 3)
    let px: number
    let sc = smoothstep(0, 0.04, u)
    let role: string = 'crateA'
    if (u < 0.34) px = lerp(c.x0, press.x, smooth(u / 0.34))
    else if (u < 0.56) {
      px = press.x
      if (u > 0.45) role = LANE_TIER[tier]!
    } else if (u < 0.9) {
      px = lerp(press.x, c.x1, smooth((u - 0.56) / 0.34))
      role = LANE_TIER[tier]!
    } else {
      px = c.x1
      sc = 0
    }
    if (u > 0.36 && u < 0.54) dn = Math.sin(((u - 0.36) / 0.18) * Math.PI)
    c.m.visible = sc > 0.02
    c.m.scale.setScalar(Math.max(0.001, sc))
    c.m.position.set(px, c.y, c.z)
    const mat = d.matOf(role)
    if (c.m.material !== mat) c.m.material = mat
  }
  press.head.position.y = press.y - 0.75 * dn
}
