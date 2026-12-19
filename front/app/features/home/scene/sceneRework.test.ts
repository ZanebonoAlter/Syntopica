import { describe, expect, it } from 'vitest'
import * as T from 'three'
import { animateDynamics } from './animate'
import { buildCity } from './buildCity'
import {
  buildCityBase, HARD_MARGIN, inMidgroundView, isHardSurface,
  midground, MIDGROUND_ROADS, MIDGROUND_SEED, mulberry32, RELOCATED_TREES,
} from './city'
import { GeoKit } from './geometry'
import type { Bucket } from './geometry'
import { createDynamics } from './movers'
import type { DynamicsInputs } from './movers'
import { PAL } from './palette'
import { AIR_ROUTE, TRUNK_DASH_SEGMENTS, TRUNK_POLYLINE } from './routes'
import { station03 } from './stationsHarbor'
import { station06 } from './stationTower'
import { station07 } from './stationHall'
import { station08, station09, station10 } from './stationsTown'
import { LIFT, SurfaceIndex, westRefluxElbow } from './terrain'

const makeMovers = (kit: GeoKit, tower: ReturnType<typeof station06>) => {
  const inputs: DynamicsInputs = {
    lighthouse: new T.Vector3(), tagLine: station03(kit), tower, hall: station07(kit),
    report: station08(kit), discovery: station09(kit), reader: station10(kit), smoke: [], clouds: [],
  }
  return createDynamics(kit, inputs)
}

describe('⑥ 塔台改造（D1–D3 / D7）', () => {
  it('删坡道 / 平台，围栏整圈 20 根，补圆台基座', () => {
    const kit = new GeoKit(T, new T.Scene())
    const boxes: { role: string, x: number, y: number, z: number }[] = []
    const box = kit.box.bind(kit)
    kit.box = ((role, x, y, z, ...rest) => {
      boxes.push({ role, x, y, z })
      box(role, x, y, z, ...rest)
    }) as typeof kit.box
    const addGeomRoles: string[] = []
    const addGeom = kit.addGeom.bind(kit)
    kit.addGeom = ((role, geom, opt) => {
      addGeomRoles.push(role)
      addGeom(role, geom, opt)
    }) as typeof kit.addGeom
    const cyls: { role: string, x: number, y: number, z: number, rt: number, rb: number, h: number }[] = []
    const cyl = kit.cyl.bind(kit)
    kit.cyl = ((role, x, y, z, rt, rb, h, ...rest) => {
      cyls.push({ role, x, y, z, rt, rb, h })
      cyl(role, x, y, z, rt, rb, h, ...rest)
    }) as typeof kit.cyl
    station06(kit)
    expect(boxes.filter(b => b.role === 'shoulder')).toHaveLength(0)
    expect(addGeomRoles).not.toContain('shoulder') // 坡道（addGeom shoulder）已删
    const curbs = boxes.filter(b => b.role === 'curb')
    expect(curbs).toHaveLength(20)
    // 南侧（a≈π/2）也有柱子，整圈无缺口
    expect(curbs.some(c => Math.abs(c.x - 26) < 0.7 && c.z > -74 + 9.5)).toBe(true)
    const base = cyls.find(c => c.role === 'base')
    expect(base).toMatchObject({ x: 26, z: -74, rt: 12.4, rb: 12.4, h: 0.45 })
    expect(base!.y).toBeCloseTo(6.02, 6)
  })

  it('无 IcosahedronGeometry；dish2 独立 group 存在且随 anim 转动', () => {
    let ico = 0
    const spyT = new Proxy(T, {
      get(target, prop, recv) {
        if (prop === 'IcosahedronGeometry') ico++
        return Reflect.get(target, prop, recv)
      },
    })
    const kit = new GeoKit(spyT, new T.Scene())
    const tower = station06(kit)
    expect(ico).toBe(0)
    expect(tower.dish2).toBeInstanceOf(T.Group)
    expect(tower.dish2).not.toBe(tower.dish)
    expect(tower.dish2.parent).toBe(kit.scene)
    const movers = makeMovers(kit, tower)
    animateDynamics(movers, 1, 0, new T.Color(0xffffff))
    expect(tower.dish2.rotation.y).toBeCloseTo(Math.PI / 4, 6)
  })
})

/** 真实 buildCity 在建站阶段先消耗 190 拍共享 LCG（20261127 → 4160080909），树位才与交付一致。 */
function seededKit(): GeoKit {
  const kit = new GeoKit(T, new T.Scene())
  for (let i = 0; i < 190; i++) kit.rnd()
  return kit
}

describe('树避让硬质面（D4）', () => {
  it('163 棵手摆树不落硬面；20 棵重落位留余量、不进禁区、间距 ≥2.5；共享随机序列不变', () => {
    const kit = seededKit()
    const spots = buildCityBase(kit, new T.Vector3())
    expect(spots).toHaveLength(163)
    expect(spots.filter(([x, z]) => isHardSurface(kit, x, z, 0))).toEqual([])
    // 5b.5：原挡在 ⑦ 站房入口的 (87,-30.4) 已挪到站房北侧草地
    expect(spots.some(([x, z]) => x === 87 && z === -30.4)).toBe(false)
    const entrance = spots.find(([x, z]) => x === 91.5 && z === -30)
    expect(entrance).toBeDefined()
    expect(isHardSurface(kit, entrance![0], entrance![1], HARD_MARGIN)).toBe(false)
    for (const [x, z] of spots) {
      if (x === entrance![0] && z === entrance![1]) continue
      expect(Math.hypot(entrance![0] - x, entrance![1] - z), `${x},${z}`).toBeGreaterThanOrEqual(2.5)
    }
    expect(RELOCATED_TREES).toHaveLength(20)
    for (const [x, z] of RELOCATED_TREES) {
      expect(spots.some(([sx, sz]) => sx === x && sz === z)).toBe(true)
      expect(isHardSurface(kit, x, z, HARD_MARGIN), `${x},${z}`).toBe(false)
      expect(Math.hypot(x - 26, z + 74)).toBeGreaterThan(12.4 + HARD_MARGIN)
      for (const [ox, oz] of spots) {
        if (ox === x && oz === z) continue
        expect(Math.hypot(x - ox, z - oz), `${x},${z} vs ${ox},${oz}`).toBeGreaterThanOrEqual(2.5)
      }
    }
    // 改动前 seed after texture = 3345488643，下一拍随机数应与之一致。
    const next = ((3345488643 * 1664525 + 1013904223) >>> 0) / 4294967296
    expect(kit.rnd()).toBeCloseTo(next, 12)
  })
})

function recordKit() {
  const surfaces = new SurfaceIndex()
  const surfaceItems: { x0: number, x1: number, z0: number, z1: number, top: number }[] = []
  const surfaceView = {
    size: 0,
    add: (s: { x0: number, x1: number, z0: number, z1: number, top: number }) => { surfaceItems.push(s); surfaces.add(s) },
    liftAt: (x: number, z: number) => surfaces.liftAt(x, z),
    covers: (x: number, z: number, margin = 0) => surfaces.covers(x, z, margin),
  }
  const buckets = new Map<string, Bucket>()
  const roles = new Set<string>()
  const boxes: { role: string, x: number, z: number, w: number, d: number }[] = []
  const cyls: { role: string, x: number, z: number }[] = []
  const record = (role: string) => { roles.add(role); return role }
  const bucket = (role: string) => {
    record(role)
    let b = buckets.get(role)
    if (!b) { b = { role, station: null, pos: [], col: [], nrm: [], line: [] }; buckets.set(role, b) }
    return b
  }
  const kit = {
    surfaces: surfaceView,
    rnd(): never { throw new Error('midground 不能碰 k.rnd()') },
    pick(): never { throw new Error('midground 不能碰 k.pick()') },
    groundBucket: (role: string) => bucket(role),
    pushGroundTri: (b: Bucket, ...coords: number[]) => { b.pos.push(...coords) },
    box: (role: string, x: number, _y: number, z: number, w: number, _h: number, d: number) => { record(role); boxes.push({ role, x, z, w, d }) },
    cyl: (role: string, x: number, _y: number, z: number) => { record(role); cyls.push({ role, x, z }) },
    cone: (role: string) => { record(role) },
    gable: (role: string) => { record(role) },
    facadeDoor: (role: string) => { record(role) },
    facadeWindow: (role: string) => { record(role) },
  }
  return { kit: kit as unknown as GeoKit, boxes, cyls, roles, surfaceItems }
}

const MIDGROUND_ROLES = new Set([
  'road', 'shoulder', 'curb', 'brick', 'plaster', 'brickDark', 'cap',
  'roofRed', 'roofGrey', 'roofGreen', 'roofMetal', 'trunk', 'win', 'winLit', 'leaf', 'leaf2', 'leaf3',
])
const inTrap = (x: number, z: number) => inMidgroundView(x, z) && x <= 126

describe('中景加密（D5）', () => {
  it('独立种子摆放：不落硬面 / 禁区、在可见梯形内、不碰 k.rnd、只用既有角色', () => {
    const base = seededKit()
    const spots = buildCityBase(base, new T.Vector3())
    const rec = recordKit()
    midground(rec.kit, mulberry32(MIDGROUND_SEED), spots)
    const trees = rec.cyls.filter(c => c.role === 'trunk')
    // 每簇至少 1 棵：簇内相邻树彼此靠近、簇间相隔 >15，整簇落空会少一个团（不锁死总棵数）。
    const unvisited = new Set(trees)
    const groves: typeof trees[] = []
    while (unvisited.size > 0) {
      const head = unvisited.values().next().value!
      unvisited.delete(head)
      const grove = [head]
      for (let i = 0; i < grove.length; i++) {
        for (const other of unvisited) {
          if (Math.hypot(grove[i]!.x - other.x, grove[i]!.z - other.z) < 12) {
            unvisited.delete(other)
            grove.push(other)
          }
        }
      }
      groves.push(grove)
    }
    expect(groves.length, '7 个种植簇都要有树').toBeGreaterThanOrEqual(7)
    // 全部过 okTree：可见梯形内、不落硬面、不进塔台 / 田块 / 村舍 / 围栏禁区、间距 ≥2.5
    const inField = (x: number, z: number) => z >= -96 && z <= -42 && ((x >= -200 && x <= -33) || (x >= 124 && x <= 291))
    for (const { x, z } of trees) {
      expect(inTrap(x, z), `tree ${x},${z}`).toBe(true)
      expect(z, `tree ${x},${z}`).toBeLessThanOrEqual(-42)
      expect(z, `tree ${x},${z}`).toBeGreaterThanOrEqual(-120.5)
      expect(isHardSurface(rec.kit, x, z, HARD_MARGIN), `tree ${x},${z}`).toBe(false)
      expect(Math.hypot(x - 26, z + 74), `tree ${x},${z}`).toBeGreaterThanOrEqual(12.4 + 2)
      expect(inField(x, z), `tree ${x},${z}`).toBe(false)
      for (const [sx, sz] of spots) expect(Math.hypot(x - sx, z - sz), `tree ${x},${z}`).toBeGreaterThanOrEqual(2.5)
      for (const b of rec.boxes) {
        if (b.role === 'curb') expect(Math.hypot(x - b.x, z - b.z), `tree ${x},${z} vs fence ${b.x},${b.z}`).toBeGreaterThanOrEqual(1)
        if (b.role === 'brick' || b.role === 'plaster') {
          const hit = x > b.x - b.w / 2 - 1.5 && x < b.x + b.w / 2 + 1.5 && z > b.z - b.d / 2 - 1.5 && z < b.z + b.d / 2 + 1.5
          expect(hit, `tree ${x},${z} vs house ${b.x},${b.z}`).toBe(false)
        }
      }
    }
    for (let i = 0; i < trees.length; i++) {
      for (let j = i + 1; j < trees.length; j++) {
        expect(Math.hypot(trees[i]!.x - trees[j]!.x, trees[i]!.z - trees[j]!.z)).toBeGreaterThanOrEqual(2.5)
      }
    }
    for (const b of rec.boxes) {
      expect(inTrap(b.x, b.z), `${b.role} ${b.x},${b.z}`).toBe(true)
      expect(isHardSurface(rec.kit, b.x, b.z, 0.5), `${b.role} ${b.x},${b.z}`).toBe(false)
      expect(Math.hypot(b.x - 26, b.z + 74), `${b.role} ${b.x},${b.z}`).toBeGreaterThan(12.4)
    }
    expect(rec.surfaceItems.length).toBeGreaterThan(0)
    for (const s of rec.surfaceItems) {
      for (const [x, z] of [[s.x0, s.z0], [s.x1, s.z0], [s.x0, s.z1], [s.x1, s.z1]] as const) {
        expect(inTrap(x, z), `surface ${x},${z}`).toBe(true)
      }
    }
    for (const role of rec.roles) {
      expect(PAL[role], role).toBeDefined()
      expect(MIDGROUND_ROLES.has(role), role).toBe(true)
    }
  })

  it('外延道路不压手摆树，南端 / 西端接驳无草缝', () => {
    const kit = seededKit()
    const spots = buildCityBase(kit, new T.Vector3())
    midground(kit, mulberry32(MIDGROUND_SEED), spots)
    for (const r of MIDGROUND_ROADS) {
      for (const [x, z] of spots) {
        const inside = x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1
        expect(inside, `树 (${x},${z}) 压在路 (${r.x0}..${r.x1}, ${r.z0}..${r.z1}) 上`).toBe(false)
      }
    }
    // 北延路南端伸进 R8 路面（原 0.38 草缝消失）；中带北延路 x -9…-6 让开 F 排 x=-3
    expect(kit.surfaces.covers(110.5, -57.8, 0)).toBe(true)
    expect(kit.surfaces.covers(-7.5, -40, 0)).toBe(true)
    expect(kit.surfaces.covers(-3.5, -40, 0)).toBe(false)
  })
})

describe('⑦ 工位数据驱动（change C）', () => {
  it('null → 0 跨；首屏数据到 → 逐跨建造 + 烟；9→12 不放烟；12 → 9 → 0 同步', () => {
    const city = buildCity(T, new T.Scene(), 10)
    try {
      const { bays, plates, chutes, plinth } = city.dynamics.hall
      const visible = () => bays.filter(b => b.g.visible).length
      const smoke = () => city.scene.children.filter((o): o is T.Mesh => o instanceof T.Mesh && o.name === 'bay-smoke')
      const boards = Array.from({ length: 12 }, (_, i) => ({ id: String(i), lanes: Array([3, 0, 2][i] ?? 3) }))
      const camera = city.camera.position.clone()
      expect(bays).toHaveLength(12)
      for (const { fixed } of bays) {
        expect(fixed.map(m => m.name)).toEqual(expect.arrayContaining([
          'indWall', 'belt', 'steel', 'hazard', 'scan', 'cap', 'slab3',
        ]))
      }
      // 未收到真实板块（null）：0 跨可见、基座隐藏（不画空厂房）。
      expect(visible()).toBe(0)
      expect(plinth.visible).toBe(false)

      city.setBoardBays(boards)
      city.animate(0)
      expect(visible()).toBe(12)
      expect(bays[0]!.g.scale.y).toBeLessThan(0.01)
      expect(bays[11]!.g.scale.y).toBeLessThan(0.01)
      const smokeCount = smoke().length
      expect(smokeCount).toBeGreaterThanOrEqual(5)
      expect(smokeCount).toBeLessThanOrEqual(7)
      expect(smoke().some(m => m.visible)).toBe(true)
      city.animate(2)
      expect(bays.every(b => Math.abs(b.g.scale.y - 1) < 1e-3)).toBe(true)
      expect(smoke().every(m => !m.visible)).toBe(true)
      expect(plates.slice(0, 3).map(row => row.filter(m => m.visible).length)).toEqual([3, 0, 2])
      // 溜槽与同档牌绑定：没有那条泳道就不画那一档溜槽（俯视能分辨 0 / 1 / 2 / 3 条泳道）
      expect(chutes.slice(0, 3).map(row => row.filter(m => m.visible).length)).toEqual([3, 0, 2])

      city.setBoardBays(boards.slice(0, 9))
      expect(visible()).toBe(9)
      expect(plinth.scale.x).toBe(0.75)
      expect(bays[8]!.east.visible).toBe(true)
      city.setBoardBays(boards)
      expect(smoke()).toHaveLength(smokeCount)
      expect(smoke().every(m => !m.visible)).toBe(true)
      expect(bays[11]!.g.scale.y).toBeLessThan(0.01)

      // 收到过真实板块后 null 保上次，不闪回 0。
      city.setBoardBays(null)
      expect(visible()).toBe(12)
      city.setBoardBays([])
      city.animate(1)
      expect(visible()).toBe(0)
      expect(plinth.visible).toBe(false)
      const wall = bays[0]!.fixed.find(m => m.name === 'indWall')!
      const batch = city.scene.children.find(m => m instanceof T.InstancedMesh && m.geometry === wall.geometry) as T.InstancedMesh
      expect(batch.count).toBe(0)
      expect(city.camera.position).toEqual(camera)
    } finally {
      city.dispose()
    }
  })
})

describe('预算护栏（D6）', () => {
  it('可见 Mesh / LineSegments / InstancedMesh 的 draw call ≤ 600、三角形 ≤ 120,000', () => {
    const scene = new T.Scene()
    const city = buildCity(T, scene, 10.5)
    try {
      let calls = 0
      let tris = 0
      const trianglesOf = (geometry: T.BufferGeometry): number => {
        const position = geometry.getAttribute('position')
        if (!position) return 0
        const count = geometry.index ? geometry.index.count : position.count
        return Math.floor(count / 3)
      }
      scene.traverseVisible((object) => {
        if (object instanceof T.InstancedMesh) {
          if (object.count <= 0) return
          calls += 1
          tris += trianglesOf(object.geometry) * object.count
        } else if (object instanceof T.Mesh || object instanceof T.LineSegments) {
          calls += 1
          if (object instanceof T.Mesh) tris += trianglesOf(object.geometry)
        }
      })
      console.info(`[home-scene budget] calls=${calls} tris=${tris}`)
      expect(calls).toBeLessThanOrEqual(600)
      expect(tris).toBeLessThanOrEqual(120_000)
    } finally {
      city.dispose()
    }
  })
})

describe('回流道改走 R5（D9）与删 ⑤→⑥ 小径（D8）', () => {
  it('车流折线与回流道虚线同源：每条虚线段都落在折线路径上', () => {
    const onPolyline = (x: number, z: number) => TRUNK_POLYLINE.some((p, i) => {
      const q = TRUNK_POLYLINE[i + 1]
      if (!q) return false
      const [px, pz] = p
      const [qx, qz] = q
      const cross = (px - x) * (qz - z) - (pz - z) * (qx - x)
      return Math.abs(cross) < 1e-6
        && x >= Math.min(px, qx) - 1e-6 && x <= Math.max(px, qx) + 1e-6
        && z >= Math.min(pz, qz) - 1e-6 && z <= Math.max(pz, qz) + 1e-6
    })
    for (const [[ax, az], [bx, bz]] of TRUNK_DASH_SEGMENTS) {
      for (let k = 0; k <= 20; k++) {
        const t = k / 20
        const x = ax + (bx - ax) * t
        const z = az + (bz - az) * t
        expect(onPolyline(x, z), `虚线段 ${ax},${az} → ${bx},${bz} 的 (${x},${z}) 不在折线上`).toBe(true)
      }
    }
  })

  it('旧东西段 / 北侧连接段 / ⑤→⑥ 小径路面消失，R8 已删，阅览室小径保留', () => {
    const kit = seededKit()
    buildCityBase(kit, new T.Vector3())
    // 旧回流道走廊与北侧连接段变回草地
    expect(kit.surfaces.covers(-30, -55, 0)).toBe(false)
    expect(kit.surfaces.covers(22, -52.5, 0)).toBe(false)
    // R8 已删：北后场道（x 30…112 / z -57…-53）连同西端收口一起不再登记
    expect(kit.surfaces.covers(60, -55, 0)).toBe(false)
    expect(kit.surfaces.liftAt(29.5, -55.5)).toBe(0)
    // ⑤→⑥ 小径（城段 / 台地段）全删
    for (const [x, z] of [[56.4, -20], [56.4, -50], [35, -63]] as const) {
      expect(kit.surfaces.covers(x, z, 0), `${x},${z}`).toBe(false)
    }
    // 阅览室 → 咨询处小径保留
    expect(kit.surfaces.covers(30, -46.2, 0)).toBe(true)
    expect(kit.surfaces.liftAt(30, -46.2)).toBeCloseTo(LIFT.path, 6)
  })

  it('删路与路网收口：V3 / R8 矩形消失，R3 东端 78，北延路南端接 R5，两端收口存在', () => {
    const kit = seededKit()
    const spots = buildCityBase(kit, new T.Vector3())
    midground(kit, mulberry32(MIDGROUND_SEED), spots)
    // V3 东脊纵街（x 80.5…83.5, z -53…2）矩形不再登记
    for (const [x, z] of [[82, -20], [82, -52], [82, 0.5]] as const) {
      expect(kit.surfaces.covers(x, z, 0), `${x},${z}`).toBe(false)
      expect(kit.surfaces.liftAt(x, z)).toBe(0)
    }
    // R3 东端改到 x=78：79…84 变回草地，东端收口路缘存在
    expect(kit.surfaces.covers(79, 0, 0)).toBe(false)
    expect(kit.surfaces.covers(83.5, 0, 0)).toBe(false)
    expect(kit.surfaces.covers(77.5, 0, 0)).toBe(true)
    expect(kit.surfaces.liftAt(78, -2.5)).toBeCloseTo(LIFT.curb, 6)
    // 北延路 surface z1 = -39（补齐原 -56…-39 的草缝）
    expect(MIDGROUND_ROADS[0]!.z1).toBe(-39)
    expect(kit.surfaces.covers(110.5, -45, 0)).toBe(true)
    // 北端收口路缘存在
    expect(kit.surfaces.covers(110.5, -108.4, 0)).toBe(true)
    expect(kit.surfaces.liftAt(110.5, -108.4)).toBeCloseTo(LIFT.curb, 6)
  })

  it('新南北段从 R5 南缘起，只铺外露路缘', () => {
    const rec = recordKit()
    westRefluxElbow(rec.kit)
    expect(rec.surfaceItems.some(s => s.z1 <= -32)).toBe(false)
    for (const s of rec.surfaceItems) {
      expect(s.z0).toBeGreaterThanOrEqual(-32 - 1e-6)
      expect(s.z1).toBeLessThanOrEqual(5.4 + 1e-6)
      expect(s.x0).toBeGreaterThanOrEqual(-64.62 - 1e-6)
      expect(s.x1).toBeLessThanOrEqual(-59.38 + 1e-6)
    }
  })
})

describe('⑤→⑥ 空中航线（change C）', () => {
  it('AIR_ROUTE 全程高于 ⑤ 灯座；空中段离 ⑥ 塔心 ≥ 4.5（塔身 y=15.5 处半径 3.6），不穿塔', () => {
    const tower = { x: 26, z: -74 }
    for (const [x, y, z] of AIR_ROUTE) {
      expect(y).toBeGreaterThan(13.35)
      // 全程在台地顶（9.22）以上，塔身各段半径最大 4.6
      expect(y).toBeGreaterThan(9.22)
      expect(Math.hypot(x - tower.x, z - tower.z)).toBeGreaterThanOrEqual(4.5)
    }
    // 起点在 ⑤ 屋顶上方（⑤ 中心 (66,-6)，台地 y=4）
    expect(AIR_ROUTE[0]![0]).toBeGreaterThan(60)
    expect(AIR_ROUTE[0]![2]).toBeGreaterThan(-12)
    // 终点在 ⑥ 塔东北侧（不落到台地外的低空）
    const [ex, ey, ez] = AIR_ROUTE[AIR_ROUTE.length - 1]!
    expect(ex).toBeGreaterThan(tower.x)
    expect(ez).toBeGreaterThan(tower.z)
    expect(ey).toBeGreaterThan(9.22)
  })
})
