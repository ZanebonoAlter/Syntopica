/**
 * 动态体工厂：船 / 货车 / 送报车 / 管道料环 / 索道吊厢 / 帆船 / 灯塔光束 / 回流 token / 走动小人 / 门机。
 * 逐帧驱动在 `animate.ts`。阶段覆盖只改路段可见性，不改基础密度或时钟。
 * 数量只是风格化示意，不按真实队列换算。
 */
import type { CatmullRomCurve3, Color, Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three'
import { STAGE_STATIONS, type HomeStageId } from '../composables/deriveHomeMap'
import { positionOf } from './geometry'
import type { GeoKit } from './geometry'
import type { SurfaceIndex } from './terrain'
import { FLOWS } from './city'
import type { FlowDef, PipeSegment } from './city'
import { BEAM_HEX, CRATES } from './palette'
import { TRUNK_POLYLINE } from './routes'
import type { TagLineParts } from './stationsHarbor'
import type { TowerParts } from './stationTower'
import type { HallParts } from './stationHall'
import type { DiscoveryParts, PrintParts, ReaderParts } from './stationsTown'
import type { SmokePuff } from './dayNight'
import type { HaltStationId, PulseStationId, StationId } from './stations'

export interface Curves {
  ship: CatmullRomCurve3
  truck: CatmullRomCurve3
  trunk: CatmullRomCurve3
  paper: CatmullRomCurve3
}

interface Ring {
  m: Mesh
  f: FlowDef
  ph: number
  cyclesPerSecond: number
}

interface Cabin {
  g: Group
  f: FlowDef
  ph: number
}

interface Boat {
  g: Group
  ph: number
}

interface Token {
  m: Mesh
  ph: number
}

interface Truck {
  g: Group
  load: Mesh
}

export type QueueSegment = 'trunk-tag' | 'trunk-embedding'
export type ThroughputSegment = QueueSegment | 'harbor'

// 跨阶段路段按接收站归属。回流和读者小径不在四阶段物料链上。
const ROUTE_TARGET = {
  harbor: 2,
  'port-road': 3,
  'trunk-tag': 4,
  'trunk-embedding': 5,
  'furnace-feed': 4,
  'board-cable': 7,
  'report-cable': 8,
  paper: 10,
} as const satisfies Record<string, StationId>

type RouteSegment = keyof typeof ROUTE_TARGET
const STAGE_OF = new Map<StationId, number>(Object.entries(STAGE_STATIONS)
  .flatMap(([stage, stations]) => stations.map(id => [id, Number(stage)] as const)))

interface RoutePool {
  objects: Object3D[]
  stage: number
  base: number
  visible: number
}

export interface ThroughputControls {
  setDensity(segment: ThroughputSegment, density: number): void
  setSpeed(segment: QueueSegment, speed: number): void
}

export interface ThroughputSnapshot {
  tagQueue?: { pending: number } | null
  embeddingQueue?: { pending: number } | null
  ingestStats?: { total: number } | null
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

export function applyThroughput(movers: ThroughputControls, snapshot: ThroughputSnapshot): void {
  function applyQueue(segment: QueueSegment, pending: number | undefined): void {
    if (pending === undefined || !Number.isFinite(pending)) return
    const load = clamp01(pending / 300)
    movers.setDensity(segment, 0.4 + 0.6 * load)
    movers.setSpeed(segment, 1 - 0.5 * load)
  }

  applyQueue('trunk-tag', snapshot.tagQueue?.pending)
  applyQueue('trunk-embedding', snapshot.embeddingQueue?.pending)
  const total = snapshot.ingestStats?.total
  if (total !== undefined && Number.isFinite(total)) movers.setDensity('harbor', 0.5 + 0.5 * clamp01(total / 500))
}

interface StationMotion {
  elapsed: number
  rate: number
  halted: boolean
}

export interface Dynamics extends ThroughputControls {
  setDensity(segment: RouteSegment, density: number): void
  setStageCut(halted: HomeStageId | null): void
  setPrinting(printing: boolean): void
  dispatchPaper(): void
  curves: Curves
  ships: Group[]
  shipBodies: { body: Group, cargo: Mesh[] }[]
  trucks: Truck[]
  paperTruck: Truck
  paperElapsed: number | null
  printElapsed: number
  report: PrintParts
  rings: Ring[]
  cabins: Cabin[]
  boats: Boat[]
  beam: Group
  beamMat: MeshBasicMaterial
  backTokens: Token[]
  walkers: Group[]
  crane: Group
  cable: Mesh
  craneLoad: Mesh
  tagLine: TagLineParts
  tower: TowerParts
  hall: HallParts
  discovery: DiscoveryParts
  reader: ReaderParts
  smoke: SmokePuff[]
  clouds: Mesh[]
  /** 动态体换角色时取共享材质（昼夜重着色只改材质，不改网格） */
  matOf: (role: string) => MeshBasicMaterial
  /** 本城的落脚高度索引（随城生灭；动件每帧查它对地） */
  surfaces: SurfaceIndex
  /** 本城的落脚高度：地形 + 该点被路面 / 小径盖住的最高一层 */
  surfaceY: (x: number, z: number) => number
  /** ③④⑨ 的动件换角色时取该站的站级开关材质（与 `GeoKit.dyn` 建件时用的一致） */
  matOfStation: (station: HaltStationId, role: string) => MeshBasicMaterial
  /** 机构累计秒数独立于全城时钟；停机保留已走相位，调速只影响往后的时间。 */
  motion: Record<HaltStationId | PulseStationId, StationMotion>
  /** 累计秒数：暂停时不增长 */
  anim: number
  c1: Color
  c2: Color
}

export interface DynamicsInputs {
  lighthouse: Vector3
  tagLine: TagLineParts
  tower: TowerParts
  hall: HallParts
  report: PrintParts
  discovery: DiscoveryParts
  reader: ReaderParts
  smoke: SmokePuff[]
  clouds: Mesh[]
}

function path3(T: GeoKit['T'], pts: readonly (readonly [number, number])[], y: ((x: number, z: number) => number) | undefined): CatmullRomCurve3 {
  const v = pts.map(([x, z]) => new T.Vector3(x, y ? y(x, z) : 0, z))
  return new T.CatmullRomCurve3(v, false, 'catmullrom', 0.12)
}

export function makeCurves(T: GeoKit['T'], surfaceAt: (x: number, z: number) => number): Curves {
  const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
  return {
    ship: new T.CatmullRomCurve3([
      V(-38.6, 0, 17.6), V(-50, 0, 24), V(-46, 0, 40), V(-20, 0, 46), V(-2, 0, 30),
      V(-5, 0, 12.4), V(-9, 0, 11.8), V(-13.2, 0, 14.8), V(-20, 0, 21), V(-32, 0, 19.4),
    ], true, 'catmullrom', 0.5),
    truck: path3(T, [[-2, 0.7], [10, 0.3], [20, 0.3], [25, 0.9], [20, 1.3], [10, 1.3], [-2, 1.3], [-7, 1.0], [-2, 0.7]], surfaceAt),
    // 起点 = ⑩ 意见箱：反馈不是凭空从 ⑩ 冒出来的
    trunk: path3(T, TRUNK_POLYLINE, surfaceAt),
    paper: path3(T, [[86, -41], [86, -37.2], [80, -36.8], [50, -36.8], [42, -37], [42, -39.8], [42, -37], [50, -34.6], [80, -34.6], [86, -35.4], [86, -41]], surfaceAt),
  }
}

interface ShipRefs {
  g: Group
  body: Group
  cargo: Mesh[]
}

function makeShip(k: GeoKit, hull: string): ShipRefs {
  const g = new k.T.Group()
  const b = new k.T.Group()
  g.add(b)
  const hullG = new k.T.BoxGeometry(2.6, 1.3, 6.4)
  const pos = positionOf(hullG)
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) > 2) {
      pos.setX(i, pos.getX(i) * 0.16)
      pos.setY(i, pos.getY(i) * 0.5 - 0.1)
    }
    if (pos.getY(i) < 0) pos.setX(i, pos.getX(i) * 0.76)
  }
  k.dyn(hull, hullG, b)
  k.dynBox('deck', 2.1, 0.12, 5.8, b).position.y = 0.68
  k.dynBox('plaster', 1.7, 1.3, 1.5, b).position.set(0, 1.35, -1.9)
  k.dynBox('roofGrey', 1.9, 0.16, 1.7, b).position.set(0, 2.08, -1.9)
  k.dynBox('winLit', 1.1, 0.45, 0.1, b, false).position.set(0, 1.5, -1.13)
  const cargo: Mesh[] = []
  for (let i = 0; i < 3; i++) {
    const c = k.dynBox(CRATES[i % 3]!, 1.0, 0.9, 1.0, b)
    c.position.set(0, 1.2, 0.2 + i * 1.15)
    cargo.push(c)
  }
  k.scene.add(g)
  return { g, body: b, cargo }
}

function makeTruck(k: GeoKit, col: string, loadRole?: string): Truck {
  const g = new k.T.Group()
  k.dynBox('iron', 1.3, 0.4, 2.7, g).position.y = 0.55
  k.dynBox(col, 1.3, 1.0, 0.9, g).position.set(0, 1.0, 0.9)
  k.dynBox('winLit', 1.0, 0.45, 0.1, g, false).position.set(0, 1.2, 1.36)
  k.dynBox('shoulder', 1.3, 0.16, 1.7, g).position.set(0, 0.8, -0.45)
  const load = k.dynBox(loadRole ?? k.pick(CRATES), 1.0, 0.9, 1.4, g)
  load.position.set(0, 1.33, -0.45)
  for (const [wx, wz] of [[-0.6, 0.85], [0.6, 0.85], [-0.6, -0.8], [0.6, -0.8]] as const) {
    const w = k.dyn('base', new k.T.CylinderGeometry(0.32, 0.32, 0.2, 8), g, false)
    w.rotation.z = Math.PI / 2
    w.position.set(wx, 0.32, wz)
  }
  k.scene.add(g)
  return { g, load }
}

const token = (k: GeoKit, role: string, s = 0.72): Mesh => k.dyn(role, new k.T.BoxGeometry(s, s, s), null, false)

/** 建动态体。必须在 sky 之后调用：共用同一个 rnd 序列，顺序变了城市就换了一张脸。 */
export function createDynamics(k: GeoKit, inputs: DynamicsInputs): Dynamics {
  const T = k.T
  const curves = makeCurves(T, (x, z) => k.surfaceY(x, z))
  const ships = [makeShip(k, 'hullA'), makeShip(k, 'hullB'), makeShip(k, 'hullC')]
  const trucks = [makeTruck(k, 'crateB'), makeTruck(k, 'crateC'), makeTruck(k, 'crateA')]
  const paperTruck = makeTruck(k, 'plaster', 'sign') // 送报车：08 → ⑩
  const shipPool = ships.map(s => s.g)
  const routes = new Map<RouteSegment, RoutePool>()
  function route(segment: RouteSegment, objects: Object3D[]): void {
    routes.set(segment, { objects, stage: STAGE_OF.get(ROUTE_TARGET[segment])!, base: objects.length, visible: objects.length })
  }
  route('harbor', shipPool)
  route('port-road', trucks.map(t => t.g))
  route('paper', [paperTruck.g])

  const ringsBySegment = new Map<PipeSegment, Ring[]>()
  const cabins: Cabin[] = []
  FLOWS.forEach((f, fi) => {
    if (f.kind === 'pipe') {
      const rings: Ring[] = []
      const ang = Math.atan2(-(f.b[1] - f.a[1]), f.b[0] - f.a[0])
      for (let i = 0; i < 2; i++) {
        const m = k.dyn(['flowA', 'flowB', 'flowC'][(fi + i) % 3]!, new T.CylinderGeometry(0.68, 0.68, 0.42, 10), null, false)
        m.rotation.set(0, ang, Math.PI / 2)
        rings.push({ m, f, ph: i / 2 + fi * 0.2, cyclesPerSecond: 1 / 7 })
      }
      ringsBySegment.set(f.segment, rings)
      route(f.segment, rings.map(r => r.m))
    } else {
      const groups: Group[] = []
      for (let i = 0; i < 2; i++) {
        const g = new T.Group()
        k.dynBox('iron', 0.09, 0.9, 0.09, g, false).position.y = -0.45
        k.dynBox(CRATES[(fi + i) % 3]!, 1.5, 1.15, 1.15, g).position.y = -1.45
        k.dynBox('winLit', 1.15, 0.45, 0.06, g, false).position.set(0, -1.35, 0.6)
        k.dynBox('winLit', 1.15, 0.45, 0.06, g, false).position.set(0, -1.35, -0.6)
        k.scene.add(g)
        cabins.push({ g, f, ph: i / 2 + fi * 0.31 })
        groups.push(g)
      }
      route(f.segment, groups)
    }
  })
  const boats: Boat[] = [] // 远处帆船（点景）
  for (const [bx, bz, bs, role] of [[44, 44, 1.0, 'hullA'], [-74, 50, 1.25, 'hullB'], [96, 58, 1.15, 'hullC']] as const) {
    const g = new T.Group()
    k.dyn(role, new T.BoxGeometry(1.5 * bs, 0.7 * bs, 3.8 * bs), g).position.y = 0.25 * bs
    k.dynBox('iron', 0.1 * bs, 4.6 * bs, 0.1 * bs, g, false).position.y = 2.6 * bs
    const tri = (a: number[], b: number[], c: number[]) => {
      k.dyn('sign', k.rawGeom([...a, ...b, ...c]), g, false)
    }
    tri([0, 0.9 * bs, 0.15], [0, 4.8 * bs, 0.15], [0, 0.9 * bs, -2.2 * bs])
    tri([0, 0.9 * bs, 0.15], [0, 0.9 * bs, -2.2 * bs], [0, 4.8 * bs, 0.15])
    g.position.set(bx, 0.3, bz)
    g.rotation.y = 0.4 + k.rnd() * 2.4
    k.scene.add(g)
    boats.push({ g, ph: k.rnd() * 6 })
  }
  // 灯塔光束：顶点色 0/1 两端，加色混合
  const beamMat = k.own(new T.MeshBasicMaterial({ color: BEAM_HEX, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }))
  const beam = new T.Group()
  beam.position.copy(inputs.lighthouse)
  k.scene.add(beam)
  for (const s of [0, Math.PI]) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([0, 0.3, 0, 34, 4, 0, 34, -4, 0, 0, 0.3, 0, 34, -4, 0, 0, -0.3, 0], 3))
    g.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0], 3))
    const m = new T.Mesh(k.ownGeometry(g), beamMat)
    m.rotation.y = s
    beam.add(m)
  }
  const backTokens: Token[] = [] // 6 个 × 48s 一环 = 每 8s 从意见箱弹出一个
  for (let i = 0; i < 6; i++) backTokens.push({ m: token(k, CRATES[i % 3]!, 0.8), ph: i / 6 })
  const walkers: Group[] = [] // 读者小径上的走动小人（⑩ → ⑨）
  for (let i = 0; i < 2; i++) {
    const g = new T.Group()
    k.dynBox(i ? 'crateC' : 'crateB', 0.42, 0.9, 0.3, g, false).position.y = 0.45
    k.dynBox('plaster', 0.3, 0.3, 0.3, g, false).position.y = 1.05
    k.dynBox('sign', 0.3, 0.4, 0.05, g, false).position.set(0.32, 0.62, 0)
    k.scene.add(g)
    walkers.push(g)
  }
  const crane = new T.Group()
  k.scene.add(crane)
  k.dynBox('iron', 1.3, 0.5, 1.3, crane)
  k.dynBox('iron', 0.9, 0.35, 0.9, crane).position.y = -0.5
  const craneLoad = k.dynBox('crateA', 1.0, 0.9, 1.0, crane)
  craneLoad.position.y = -1.15
  const cable = k.dynBox('iron', 0.08, 1, 0.08, null, false)
  let stageCut: HomeStageId | null = null
  function syncVisibility(pool: RoutePool): void {
    const count = stageCut !== null && pool.stage > stageCut ? 0 : pool.base
    if (count === pool.visible) return
    pool.visible = count
    for (const [index, object] of pool.objects.entries()) object.visible = index < count
  }
  const dynamics: Dynamics = {
    curves,
    ships: shipPool.slice(),
    shipBodies: ships.map(s => ({ body: s.body, cargo: s.cargo })),
    trucks,
    paperTruck,
    paperElapsed: null,
    printElapsed: 0,
    report: inputs.report,
    rings: [...ringsBySegment.values()].flat(),
    cabins,
    boats,
    beam,
    beamMat,
    backTokens,
    walkers,
    crane,
    cable,
    craneLoad,
    tagLine: inputs.tagLine,
    tower: inputs.tower,
    hall: inputs.hall,
    discovery: inputs.discovery,
    reader: inputs.reader,
    smoke: inputs.smoke,
    clouds: inputs.clouds,
    matOf: role => k.matOf(role),
    surfaces: k.surfaces,
    surfaceY: (x, z) => k.surfaceY(x, z),
    matOfStation: (station, role) => k.stationMat(station, role),
    motion: {
      2: { elapsed: 0, rate: 1, halted: false },
      3: { elapsed: 0, rate: 1, halted: false },
      4: { elapsed: 0, rate: 1, halted: false },
      9: { elapsed: 0, rate: 1, halted: false },
    },
    anim: 0,
    c1: new T.Color(),
    c2: new T.Color(),
    setDensity(segment, density) {
      const pool = routes.get(segment)!
      const count = Math.round(pool.objects.length * clamp01(density))
      if (count === pool.base) return
      pool.base = count
      syncVisibility(pool)
      if (segment === 'harbor') dynamics.ships = shipPool.slice(0, count)
      if (segment === 'trunk-tag' || segment === 'trunk-embedding' || segment === 'furnace-feed') {
        dynamics.rings = [...ringsBySegment].flatMap(([key, rings]) => rings.slice(0, routes.get(key)!.base))
      }
    },
    setStageCut(halted) {
      if (stageCut === halted) return
      stageCut = halted
      for (const pool of routes.values()) syncVisibility(pool)
    },
    setPrinting(printing) {
      const { sheet, outletZ } = dynamics.report
      if (sheet.visible === printing) return
      sheet.visible = printing
      if (printing) {
        dynamics.printElapsed = 0
        sheet.position.z = outletZ
      }
    },
    dispatchPaper() {
      if (dynamics.paperElapsed === null) dynamics.paperElapsed = 0
    },
    setSpeed(segment, speed) {
      const rate = speed / 7
      for (const ring of ringsBySegment.get(segment)!) {
        // 换速时保留已走过的相位，不让料环随 poll 跳位置。
        ring.ph += dynamics.anim * (ring.cyclesPerSecond - rate)
        ring.cyclesPerSecond = rate
      }
    },
  }
  dynamics.setDensity('paper', 0)
  return dynamics
}
