/**
 * 动态体工厂：船 / 货车 / 送报车 / 管内货物 / 索道吊厢 / 帆船 / 灯塔光束 / 回流小车 / 走动小人 / 门机。
 * 逐帧驱动在 `animate.ts`。停料只遮住该段的流动体，保留基础密度与相位。
 * 数量只是风格化示意，不按真实队列换算。
 */
import type { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Curve, Group, LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { STAGE_STATIONS, type HomeMapSnapshot, type HomeStageId } from '../composables/deriveHomeMap'
import { DEFAULT_ORBIT } from './cameraRig'
import { positionOf } from './geometry'
import type { GeoKit } from './geometry'
import type { SurfaceIndex } from './terrain'
import { FLOWS, FURNACE_RISER, pipeBoreRadius, ropeEndpoints } from './city'
import type { CableSegment, FlowDef } from './city'
import { FLOWS as FLOW_SEMANTICS, type FlowSegment } from './flowSemantics'
import { clamp, smoothstep } from './mathx'
import { BEAM_HEX, INK_HEX, PAL } from './palette'
import { AIR_ROUTE, TRUNK_POLYLINE } from './routes'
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
  searchBranch: CatmullRomCurve3
}

interface Cycle {
  ph: number
  cyclesPerSecond: number
}

interface PipeMover extends Cycle {
  m: Group
  f: Extract<FlowDef, { kind: 'pipe' }>
  cargo: Mesh
  axialHalf: number
  length: number
  maxScale: number
}

interface Cabin {
  g: Group
  f: Extract<FlowDef, { kind: 'rope' }>
  ph: number
  cargo: Mesh
}

interface SearchBranch {
  cargo: Group
}

interface Boat {
  g: Group
  ph: number
}

interface RefluxTruck extends Cycle {
  g: Group
  m: Mesh
}

interface Truck extends Cycle {
  g: Group
  load: Mesh
}

type SegmentId = FlowSegment['id']
type Driver = NonNullable<FlowSegment['driver']>
type FlowState = 'normal' | 'halted' | 'stale'
type SegmentTone = 'normal' | 'desaturated'
type ToneTarget = (desaturated: boolean) => void

const STAGE_OF = new Map<StationId, number>(Object.entries(STAGE_STATIONS)
  .flatMap(([stage, stations]) => stations.map(id => [id, Number(stage)] as const)))

interface RoutePool {
  objects: Object3D[]
  baseCount: number
  visible: number
  state: FlowState
  tone: SegmentTone
  mark: Mesh | null
  speed?: { base: number; movers: readonly Cycle[] }
}

type FlowFreshness = Pick<HomeMapSnapshot, 'stale' | 'pollFailed'>
type StationHalts = Readonly<Partial<Record<StationId, boolean>>>
export type FlowLoads = Partial<Record<Driver, number>>
export type FlowRates = Partial<Record<Driver, number | null>>

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

function flowStateOf(segment: FlowSegment, snapshot: FlowFreshness, halted: StationHalts, stageCut: HomeStageId | null): FlowState {
  if (halted[segment.from] || halted[segment.to]) return 'halted'

  const from = STAGE_OF.get(segment.from)
  const to = STAGE_OF.get(segment.to)
  if (stageCut !== null && ((to !== undefined && to > stageCut) || (from === stageCut && to === stageCut))) return 'halted'

  if (segment.driver === 'ingest' ? snapshot.stale.ingestStats === true : segment.driver !== null && snapshot.pollFailed) return 'stale'
  return 'normal'
}

export function applyThroughput(
  movers: Dynamics,
  snapshot: FlowFreshness,
  loads: FlowLoads,
  rates: FlowRates = {},
  halted: StationHalts = {},
  stageCut: HomeStageId | null = null,
): void {
  for (const segment of FLOW_SEMANTICS) {
    const state = flowStateOf(segment, snapshot, halted, stageCut)
    const pending = segment.loadFrom === undefined ? undefined : loads[segment.loadFrom]
    const load = pending !== undefined && Number.isFinite(pending) ? pending / (segment.loadFrom === 'ingest' ? 500 : 300) : null
    movers.applyFlow(segment.id, state, load, segment.driver === null ? null : rates[segment.driver] ?? null)
  }
}

interface StationMotion {
  elapsed: number
  rate: number
  halted: boolean
}

export interface Dynamics {
  setDensity(segment: SegmentId, density: number): void
  setSpeed(segment: SegmentId, rate: number): void
  setSegmentTone(segment: SegmentId, tone: SegmentTone): void
  setSegmentMark(segment: SegmentId, mark: 'stale' | null): void
  applyFlow(segment: SegmentId, state: FlowState, load: number | null, pulseRate: number | null): void
  syncVehicleCargo(): void
  syncArticleTrucks(): void
  setPrinting(printing: boolean): void
  dispatchPaper(): void
  curves: Curves
  ships: Group[]
  shipBodies: ShipRefs[]
  trucks: Truck[]
  paperTruck: Truck
  paperElapsed: number | null
  printElapsed: number
  report: PrintParts
  rings: PipeMover[]
  cabins: Cabin[]
  boats: Boat[]
  beam: Group
  beamMat: MeshBasicMaterial
  backTokens: RefluxTruck[]
  searchBranch: SearchBranch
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

function searchBranchPath(T: GeoKit['T']): CatmullRomCurve3 {
  const v = AIR_ROUTE.map(([x, y, z]) => new T.Vector3(x, y, z))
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
    trunk: path3(T, TRUNK_POLYLINE, surfaceAt),
    searchBranch: searchBranchPath(T),
    paper: path3(T, [[86, -41], [86, -37.2], [80, -36.8], [50, -36.8], [42, -37], [42, -39.8], [42, -37], [50, -34.6], [80, -34.6], [86, -35.4], [86, -41]], surfaceAt),
  }
}

type Entity = Extract<FlowSegment['entity'], string>
type SingleEntitySegment = Exclude<FlowSegment['id'], 'search-branch'>

const ENTITY_ROLE = {
  feed: 'semanticFeed',
  article: 'semanticArticle',
  tag: 'semanticTag',
  embedding: 'semanticEmbedding',
  clue: 'semanticClue',
  report: 'semanticReport',
  reader: 'semanticReader',
  'candidate-feed': 'semanticCandidateFeed',
} as const satisfies Record<Entity, string>

interface EntityPart {
  geometry: BufferGeometry
  shade: number | Color
}

function paletteColor(T: GeoKit['T'], role: string): Color {
  const def = PAL[role]
  if (!def) throw new Error(`Missing entity palette role: ${role}`)
  return new T.Color(typeof def === 'string' ? def : def.c)
}

/**
 * 纸页收彩度的比例：只压彩度、不动亮度，顶点色里做，`palette.ts` 的语义色不动。
 * 依据：远景 1440×900 / r=330 实测纸面自身是暖米白（C≈11, h≈91），改前不达标的昼相位
 * 核心色全是纸页轮廓与草地 / 木色背景的抗锯齿混合（C 17–21, h 104–115）；
 * 把整张纸（含暗面与墨线）一起向自身亮度收，混合像素的彩度随之落到判据 16 以下。
 */
const PAPER_NEUTRAL = 0.6

/** 文章纸页的着色系数：灰色档位先按 sRGB 转线性，再向该档的亮度收彩度。 */
function paperShade(T: GeoKit['T'], shade: number): Color {
  const base = paletteColor(T, ENTITY_ROLE.article)
  const level = new T.Color().setRGB(shade, shade, shade, T.SRGBColorSpace).r
  const r = base.r * level, g = base.g * level, b = base.b * level
  const gray = r * 0.2126 + g * 0.7152 + b * 0.0722
  return new T.Color(r + (gray - r) * PAPER_NEUTRAL, g + (gray - g) * PAPER_NEUTRAL, b + (gray - b) * PAPER_NEUTRAL)
}

function entityParts(T: GeoKit['T'], entity: Entity): EntityPart[] {
  const parts: EntityPart[] = []
  const add = (geometry: BufferGeometry, x = 0, y = 0, z = 0, shade: number | Color = 1) => {
    parts.push({ geometry: geometry.translate(x, y, z), shade })
  }
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, shade?: number | Color) =>
    add(new T.BoxGeometry(w, h, d), x, y, z, shade)
  const shape = (points: readonly (readonly [number, number])[]) => new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  const plate = (outline: InstanceType<typeof T.Shape>, depth: number) =>
    new T.ExtrudeGeometry(outline, { depth, bevelEnabled: false })

  switch (entity) {
    case 'feed':
    case 'candidate-feed': {
      box(0.64, 0.1, 0.38, 0, 0.05, 0)
      box(0.12, 0.43, 0.12, 0, 0.29, 0)
      add(new T.CylinderGeometry(0.48, 0.48, 0.1, 8).rotateX(Math.PI / 2), 0, 0.84)
      for (const side of [1, -1]) {
        const face = (outline: InstanceType<typeof T.Shape>) =>
          add(new T.ShapeGeometry(outline).rotateY(side === 1 ? 0 : Math.PI), 0, 0, side * 0.052, 0.35)
        for (const r of [0.22, 0.36]) {
          const arc = (radius: number) => Array.from({ length: 6 }, (_, i) => {
            const a = i * Math.PI / 10
            return [-0.21 + radius * Math.cos(a), 0.64 + radius * Math.sin(a)] as const
          })
          face(shape([...arc(r), ...arc(r - 0.055).reverse()]))
        }
        face(shape(Array.from({ length: 6 }, (_, i) => {
          const a = i * Math.PI / 3
          return [-0.21 + 0.048 * Math.cos(a), 0.64 + 0.048 * Math.sin(a)] as const
        })))
      }
      break
    }
    case 'article':
      add(plate(shape([[-0.45, 0], [0.45, 0], [0.45, 0.86], [0.18, 1.12], [-0.45, 1.12]]), 0.08), 0, 0, -0.04, paperShade(T, 1))
      add(plate(shape([[0.18, 1.12], [0.18, 0.86], [0.45, 0.86]]), 0.025), 0, 0, 0.041, paperShade(T, 0.66))
      for (const [i, w] of [0.56, 0.52, 0.38].entries()) box(w, 0.045, 0.012, (w - 0.56) / 2, 0.68 - i * 0.18, 0.045, paperShade(T, 0.4))
      break
    case 'tag': {
      const outline = shape([[-0.53, 0.17], [-0.3, 0], [0.5, 0], [0.5, 0.61], [-0.3, 0.61], [-0.53, 0.44]])
      const hole = new T.Path(Array.from({ length: 8 }, (_, i) => {
        const a = -i * Math.PI / 4
        return new T.Vector2(-0.34 + 0.096 * Math.cos(a), 0.3 + 0.096 * Math.sin(a))
      }))
      outline.holes.push(hole)
      add(plate(outline, 0.11), 0, 0, -0.055)
      box(0.21, 0.05, 0.045, -0.55, 0.31, 0.08, 0.52)
      add(new T.OctahedronGeometry(0.084), -0.68, 0.31, 0.08)
      break
    }
    case 'embedding': {
      const nodes = [[-0.37, 0.22, -0.23], [0.37, 0.22, -0.23], [0, 0.22, 0.4], [0, 0.86, 0]]
        .map(([x, y, z]) => new T.Vector3(x, y, z))
      box(0.75, 0.1, 0.62, 0, 0.05, 0)
      for (const [i, a] of nodes.entries()) {
        add(new T.OctahedronGeometry(0.18), a.x, a.y, a.z)
        for (const b of nodes.slice(i + 1)) {
          const dir = b.clone().sub(a)
          const mid = a.clone().lerp(b, 0.5)
          add(new T.BoxGeometry(0.065, dir.length(), 0.065).applyQuaternion(
            new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()),
          ), mid.x, mid.y, mid.z)
        }
      }
      break
    }
    case 'clue':
      for (const [i, shade] of [0.48, 0.72, 1].entries()) box(0.92, 0.17, 0.55, 0.24 * (i - 1), 0.085 + i * 0.17, 0.14 * (i - 1), shade)
      break
    case 'report':
      box(1.08, 0.06, 0.36, 0, 0.03, 0.24)
      add(new T.CylinderGeometry(0.287, 0.287, 1.22, 8).rotateZ(Math.PI / 2), 0, 0.3, -0.11)
      add(new T.CylinderGeometry(0.3, 0.3, 0.22, 8, 1, true).rotateZ(Math.PI / 2), 0.12, 0.3, -0.11, 0.38)
      break
    case 'reader':
      add(new T.CylinderGeometry(0.18, 0.26, 0.72, 6), 0, 0.36)
      add(new T.CylinderGeometry(0.16, 0.17, 0.28, 6), 0, 0.86, 0, paletteColor(T, 'brick'))
      box(0.31, 0.39, 0.055, 0.26, 0.56, 0.115, paletteColor(T, 'sign'))
      break
  }
  return parts
}

function createEntityFactory(k: GeoKit, toneTargets: ReadonlyMap<SegmentId, ToneTarget[]>) {
  const T = k.T
  const shapes = new Map<Entity, Mesh>()
  const templates = new Map<string, Mesh>()
  let candidateMaterial: MeshBasicMaterial | null = null
  let candidateInk: LineBasicMaterial | null = null
  function store(segment: SegmentId, entity: Entity, mesh: Mesh): Mesh {
    mesh.userData.entity = entity
    const template = mesh.clone(entity === 'candidate-feed')
    templates.set(`${segment}:${entity}`, template)
    if (!shapes.has(entity)) shapes.set(entity, template)
    const base = k.reg.find(entry => entry.m === mesh.material)!.base
    toneTargets.get(segment)!.push(vertexTone(mesh.geometry.getAttribute('color') as BufferAttribute, base))
    return mesh
  }
  return (segment: SegmentId, entity: Entity, parent: Object3D | null): Mesh => {
    const template = templates.get(`${segment}:${entity}`)
    const shape = template ?? shapes.get(entity)
    if (shape) {
      const mesh = shape.clone(entity === 'candidate-feed')
      ;(parent ?? k.scene).add(mesh)
      if (template) return mesh
      // 日夜仍共用同一份材质；需要改色的顶点缓冲不能跨段共享。
      mesh.geometry = k.ownGeometry(shape.geometry.clone())
      return store(segment, entity, mesh)
    }
    const role = ENTITY_ROLE[entity]
    const base = paletteColor(T, role)
    const vertices: number[] = []
    const colors: number[] = []
    for (const { geometry, shade } of entityParts(T, entity)) {
      const position = positionOf(geometry)
      const tint = typeof shade === 'number'
        ? new T.Color().setRGB(shade, shade, shade, T.SRGBColorSpace)
        : new T.Color(shade.r / base.r, shade.g / base.g, shade.b / base.b)
      const count = geometry.index?.count ?? position.count
      for (let i = 0; i < count; i++) {
        const j = geometry.index?.getX(i) ?? i
        vertices.push(position.getX(j), position.getY(j), position.getZ(j))
        colors.push(tint.r, tint.g, tint.b)
      }
      geometry.dispose()
    }
    // Folds and accents share one mesh draw; the candidate's dashes have their own line draw.
    const mesh = k.dyn(role, k.rawGeom(vertices), parent, false)
    mesh.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    if (entity === 'candidate-feed') {
      const record = k.reg.find(entry => entry.m === mesh.material)!
      if (!candidateMaterial) {
        candidateMaterial = k.own(new T.MeshBasicMaterial({
          color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.82, depthWrite: false,
        }))
        k.reg.push({ m: candidateMaterial, base: record.base.clone(), kind: 'flow', role: record.role })
      }
      mesh.material = candidateMaterial
      candidateInk ??= k.own(new T.LineBasicMaterial({ color: INK_HEX, toneMapped: false }))
      const dashes: number[] = []
      for (let i = 1; i < 8; i++) {
        const a = i * Math.PI / 4, b = (i + 1) * Math.PI / 4
        for (const u of [0.15, 0.85]) {
          const x = Math.sin(a) * (1 - u) + Math.sin(b) * u
          const y = Math.cos(a) * (1 - u) + Math.cos(b) * u
          dashes.push(0.44 * x, 0.84 - 0.44 * y, 0.057)
        }
      }
      mesh.add(new T.LineSegments(k.ownGeometry(k.rawGeom(dashes)), candidateInk))
    }
    return store(segment, entity, mesh)
  }
}

export const SEARCH_SHADOW_RX = 1.3
export const SEARCH_SHADOW_RZ = 0.53

/** 折纸滑翔机：两片三角翼（sign 纸面）+ 中脊（iron）+ 一片尾翼；翼下挂标签 + 向量一组。无贴地影子（在空中）。 */
function makeGlider(k: GeoKit, cargo: Group): void {
  const T = k.T
  // 翼面顶点：机尖、翼根后、翼尖；左右各抬 12° 形成折纸 V 形。
  const lift = Math.tan((12 * Math.PI) / 180) * 1.2
  const wing = (side: 1 | -1): BufferGeometry => {
    const g = new T.BufferGeometry()
    const tip: [number, number, number] = [0, 0, 1.3]
    const root: [number, number, number] = [side * 0.15, 0, -0.9]
    const corner: [number, number, number] = [side * 1.2, lift, -0.75]
    // 单面材质（sign 共享 FrontSide）下每片翼写正反两份三角：正面统一绕序让法线朝上，反面反向补一份。
    const front: [number, number, number][] = side === 1 ? [tip, corner, root] : [tip, root, corner]
    g.setAttribute('position', new T.Float32BufferAttribute([
      ...front[0]!, ...front[1]!, ...front[2]!,
      ...front[2]!, ...front[1]!, ...front[0]!,
    ], 3))
    g.computeVertexNormals()
    return g
  }
  k.dyn('sign', wing(1), cargo, false)
  k.dyn('sign', wing(-1), cargo, false)
  k.dynBox('iron', 0.08, 0.08, 2.2, cargo, false).position.z = 0.1
  const tail = new T.BufferGeometry()
  const tailFront: [number, number, number][] = [[0, 0, -0.7], [0, 0.45, -1.15], [0, 0, -1.15]]
  tail.setAttribute('position', new T.Float32BufferAttribute([
    ...tailFront[0]!, ...tailFront[1]!, ...tailFront[2]!,
    ...tailFront[2]!, ...tailFront[1]!, ...tailFront[0]!,
  ], 3))
  tail.computeVertexNormals()
  k.dyn('sign', tail, cargo, false)
}

function makeSearchBranch(k: GeoKit, makeEntity: ReturnType<typeof createEntityFactory>): SearchBranch {
  const T = k.T
  const entities = FLOW_SEMANTICS.find(flow => flow.id === 'search-branch')?.entity
  if (!entities || typeof entities === 'string') throw new Error('Missing search branch pair')
  const cargo = new T.Group()
  makeGlider(k, cargo)
  for (const [i, kind] of entities.entries()) {
    const mesh = makeEntity('search-branch', kind, cargo)
    mesh.position.x = (0.5 - i) * 1.04
    mesh.position.y = -0.55
    mesh.scale.setScalar(0.73)
  }
  k.scene.add(cargo)
  // 只读支线无 driver：不随阶段裁剪、不受密度影响，恒 1 架在航线上单向循环（红线 12）。
  return { cargo }
}

const PIPE_END_GAP = 0.04

function makePipeMover(k: GeoKit, f: PipeMover['f'], entity: SegmentEntityFactory, ph: number, count: 1 | 2): PipeMover {
  const m = new k.T.Group()
  const cargo = entity(f.segment, m)
  const dx = f.b[0] - f.a[0], dz = f.b[1] - f.a[1]
  const length = Math.hypot(dx, dz)
  // Local X runs along the pipe: the face of a tag, not its thin edge, is then visible from the side.
  m.rotation.y = Math.atan2(-dz, dx)
  cargo.geometry.computeBoundingBox()
  const bounds = cargo.geometry.boundingBox!
  const center = bounds.getCenter(new k.T.Vector3())
  if (f.segment === 'trunk-embedding') {
    // Transverse circle through the rear base corner, the top node, and the front node.
    center.y = 0.4593
    center.z = 0.0487
  } else {
    center.z = 0 // The tag's plate, not its small hanging fastener, straddles the axis.
  }
  cargo.position.copy(center).negate()

  const pos = positionOf(cargo.geometry)
  let radial = 0
  for (let i = 0; i < pos.count; i++) radial = Math.max(radial, Math.hypot(pos.getY(i) - center.y, pos.getZ(i) - center.z))
  const axialHalf = (bounds.max.x - bounds.min.x) / 2
  // A single load only needs end clearance; two half-cycle-spaced loads need clearance from each other too.
  const axialScale = count === 1 ? (length - 2 * PIPE_END_GAP) / (2 * axialHalf) : (length - 4 * PIPE_END_GAP) / (6 * axialHalf)
  const maxScale = Math.min((pipeBoreRadius(f.segment) - 0.003) / radial, axialScale)
  k.scene.add(m)
  return { m, cargo, f, axialHalf, length, maxScale, ph, cyclesPerSecond: PIPE_CYCLE }
}

export function movePipeCargo({ m, f, axialHalf, length, cyclesPerSecond, ph }: PipeMover, anim: number): void {
  const inset = (axialHalf * m.scale.x + PIPE_END_GAP) / length
  const u = inset + (1 - 2 * inset) * wrap(anim * cyclesPerSecond + ph)
  m.position.set(f.a[0] + (f.b[0] - f.a[0]) * u, f.y, f.a[1] + (f.b[1] - f.a[1]) * u)
}

const CABIN_FLOOR = -2.16

const FAR_CABIN_FLOOR = -2.5
const CABIN_WIDTH = 0.98
const FAR_CABIN_WIDTH = { 'board-cable': 1.9, 'report-cable': 2.45 } as const

function cabinOutset(segment: CableSegment, lane: number): number {
  return (FAR_CABIN_WIDTH[segment] - CABIN_WIDTH) / 2 * (lane === 0 ? 1 : -1)
}

function makeCabin(k: GeoKit, g: Group, segment: CableSegment, lane: number): void {
  function frame(width: number, x: number, roof: number, floor: number) {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
      new k.T.BoxGeometry(w, h, d).translate(x, y, z)
    const length = 1.78, post = 0.045
    const cornerX = (width - post) / 2, cornerZ = (length - post) / 2
    const parts = [box(0.09, -roof, 0.09, 0, roof / 2, 0), box(width, 0.1, length, x, floor - 0.05, 0)]
    // Open roof frame with one crossbar under the hanger, whose top stays on the rail.
    parts.push(box(width - 2 * post, 0.1, 0.09, x, roof - 0.05, 0))
    for (const z of [-cornerZ, cornerZ]) parts.push(box(width - 2 * post, 0.1, post, x, roof - 0.05, z))
    for (const dx of [-cornerX, cornerX]) {
      parts.push(box(post, 0.1, length, x + dx, roof - 0.05, 0))
      for (const z of [-cornerZ, cornerZ]) parts.push(box(post, roof - 0.1 - floor, post, x + dx, (floor + roof - 0.1) / 2, z))
    }
    const geometry = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    return geometry
  }
  const near = frame(CABIN_WIDTH, 0, -0.9, CABIN_FLOOR)
  // Enlarge the openings outward from the lane, not into the other cabin's clearance.
  const indexedFar = frame(FAR_CABIN_WIDTH[segment], cabinOutset(segment, lane), -0.29, FAR_CABIN_FLOOR)
  const far = indexedFar.toNonIndexed()
  const mesh = k.dyn('iron', near, g, false)
  mesh.geometry.morphAttributes.position = [positionOf(far) as BufferAttribute]
  mesh.updateMorphTargets()
  far.dispose()
  indexedFar.dispose()
}

type SegmentEntityFactory = (segment: SingleEntitySegment, parent: Object3D | null) => Mesh

const SHIP_CYCLE = 1 / 54
const TRUCK_CYCLE = 1 / 26
const PIPE_CYCLE = 1 / 7
const REFLUX_COUNT = 6

/**
 * 港后道路三辆货车的相位（同一套同时服务着三辆与低积压两辆）：
 * 前两辆相差半圈——一辆去程载货时另一辆正好空车返程，任何时刻都恰有一辆在途载货；
 * 第三辆留在原来那 2/3 的位置，三辆时只中间那辆从 1/3 挪到 1/2。
 */
const TRUCK_PHASES = [0, 0.5, 2 / 3] as const

interface ShipRefs extends Cycle {
  g: Group
  body: Group
  cargo: Mesh[]
}

function makeShip(k: GeoKit, hull: string, entity: SegmentEntityFactory, index: number): ShipRefs {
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
    const c = entity('harbor', b)
    c.position.set(0, 0.74, 0.2 + i * 1.15)
    cargo.push(c)
  }
  k.scene.add(g)
  return { g, body: b, cargo, ph: index / 3, cyclesPerSecond: SHIP_CYCLE }
}

function makeTruck(k: GeoKit, col: string, entity: SegmentEntityFactory, segment: 'port-road' | 'paper' | 'reflux', index = 0): Truck {
  const T = k.T
  const g = new T.Group()
  const open = segment === 'reflux'
  const bedZ = open ? -0.15 : -0.45
  k.dynBox('iron', 1.3, 0.4, 2.7, g, !open).position.y = 0.55
  if (open) {
    const floor = new T.BoxGeometry(1.3, 0.16, 2.4).translate(0, 0.8, bedZ)
    const sides = [-0.6, 0.6].map(x => new T.BoxGeometry(0.08, 0.16, 2.4).translate(x, 0.96, bedZ))
    const ends = [-1.16, 1.16].map(z => new T.BoxGeometry(1.12, 0.16, 0.08).translate(0, 0.96, bedZ + z))
    const parts = [floor, ...sides, ...ends]
    k.dyn('shoulder', mergeGeometries(parts), g, false)
    for (const part of parts) part.dispose()
  } else {
    k.dynBox(col, 1.3, 1.0, 0.9, g).position.set(0, 1.0, 0.9)
    k.dynBox('winLit', 1.0, 0.45, 0.1, g, false).position.set(0, 1.2, 1.36)
    k.dynBox('shoulder', 1.3, 0.16, 1.7, g).position.set(0, 0.8, bedZ)
  }
  if (segment === 'port-road') k.rnd() // 货物不再随机选色；保留后面的点景船随机序列。
  const load = entity(segment, g)
  load.position.set(0, 0.88, bedZ)
  if (open) {
    load.rotation.y = Math.PI / 3
    load.scale.setScalar(1.35)
  }
  const wheels: BufferGeometry[] = []
  for (const [wx, wz] of [[-0.6, 0.85], [0.6, 0.85], [-0.6, -0.8], [0.6, -0.8]] as const) {
    const wheel = new T.CylinderGeometry(0.32, 0.32, 0.2, 8)
    if (open) wheels.push(wheel.rotateZ(Math.PI / 2).translate(wx, 0.32, wz))
    else {
      const mesh = k.dyn('base', wheel, g, false)
      mesh.rotation.z = Math.PI / 2
      mesh.position.set(wx, 0.32, wz)
    }
  }
  if (open) {
    k.dyn('base', mergeGeometries(wheels), g, false)
    for (const wheel of wheels) wheel.dispose()
  }
  k.scene.add(g)
  return { g, load, ph: segment === 'port-road' ? TRUCK_PHASES[index]! : index / (open ? REFLUX_COUNT : 3), cyclesPerSecond: open ? 1 / 48 : segment === 'port-road' ? TRUCK_CYCLE : 1 / 30 }
}

function vertexTone(color: BufferAttribute, base: Color, vertices = Array.from({ length: color.count }, (_, i) => i)): ToneTarget {
  const original = Float32Array.from(vertices.flatMap(i => [color.getX(i), color.getY(i), color.getZ(i)]))
  return (desaturated) => {
    // 中和纸面底色，保留原有分面明暗与环境光色；恢复时直接用备份，避免累积误差。
    const gray = base.r * 0.2126 + base.g * 0.7152 + base.b * 0.0722
    const factor = (channel: number) => desaturated ? 0.18 + 0.82 * gray / Math.max(1e-6, channel) : 1
    const r = factor(base.r), g = factor(base.g), b = factor(base.b)
    vertices.forEach((vertex, i) => color.setXYZ(vertex, original[i * 3]! * r, original[i * 3 + 1]! * g, original[i * 3 + 2]! * b))
    color.needsUpdate = true
  }
}

function makeTracks(T: GeoKit['T'], curves: Curves): Map<SegmentId, Curve<Vector3>> {
  const line = (a: readonly [number, number], b: readonly [number, number], y: number) =>
    new T.LineCurve3(new T.Vector3(a[0], y, a[1]), new T.Vector3(b[0], y, b[1]))
  const tracks = new Map<SegmentId, Curve<Vector3>>([
    ['harbor', curves.ship], ['port-road', curves.truck], ['paper', curves.paper], ['reflux', curves.trunk],
    ['reader-path', line([34.2, -46.2], [26.9, -46.2], 0)], ['search-branch', curves.searchBranch],
  ])
  for (const f of FLOWS) {
    const { a, b } = f.kind === 'rope' ? ropeEndpoints(f) : f
    tracks.set(f.segment, line(a, b, f.y))
  }
  return tracks
}

function bindCarrierTones(k: GeoKit, tracks: ReadonlyMap<SegmentId, Curve<Vector3>>, toneTargets: ReadonlyMap<SegmentId, ToneTarget[]>): void {
  const T = k.T
  const groundRoles = new Set(['road', 'street', 'shoulder', 'curb', 'mark', 'chevron', 'slab3'])
  const spans = FLOW_SEMANTICS.filter(flow => flow.carrier !== 'sea').map((flow) => {
    const track = tracks.get(flow.id)!
    const aerial = flow.carrier === 'pipe' || flow.carrier === 'rope' || flow.carrier === 'air'
    const width = flow.carrier === 'road' ? 2.6 : flow.carrier === 'pipe' ? 1.5 : flow.carrier === 'air' ? 2.5 : 1
    const points = track.getSpacedPoints(aerial ? 1 : Math.ceil(track.getLength() / 3))
    // 立管属于炉顶投料的管壁，但不是料件或门形架的路径。
    const { at: [x, z], bottom } = FURNACE_RISER
    const glassPoints = flow.id === 'furnace-feed' ? [new T.Vector3(x, bottom, z), ...points] : points
    return { id: flow.id, carrier: flow.carrier, aerial, width, points, glassPoints, bounds: new T.Box3().setFromPoints(glassPoints).expandByScalar(width + 1) }
  })
  const baseColors = new Map(k.reg.map(entry => [entry.m, entry.base]))
  const mid = new T.Vector3(), nearest = new T.Vector3(), span = new T.Line3()
  for (const mesh of k.scene.children) {
    if (!(mesh instanceof T.Mesh) || !mesh.name.endsWith('|env')) continue
    const role = mesh.name.slice(0, -4)
    const glass = role === 'pipeGlass'
    const pipe = role === 'pipe' || glass
    const aerial = pipe || role === 'iron'
    if (mesh.geometry.index || (!aerial && (!groundRoles.has(role) || mesh.material !== k.matOf(role, true)))) continue
    const base = baseColors.get(mesh.material)
    const color = mesh.geometry.getAttribute('color') as BufferAttribute | undefined
    if (!base || !color) continue
    const pos = positionOf(mesh.geometry)
    const owned = new Map<SegmentId, number[]>()
    for (let i = 0; i + 2 < pos.count; i += 3) {
      mid.set((pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3,
        aerial ? (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 : 0,
        (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3)
      let owner: SegmentId | undefined
      let best = Infinity
      for (const track of spans) {
        if (aerial !== track.aerial || (pipe && track.carrier !== 'pipe')) continue
        if (role === 'slab3' && track.id !== 'paper') continue
        if (!aerial && (mid.x < track.bounds.min.x || mid.x > track.bounds.max.x || mid.z < track.bounds.min.z || mid.z > track.bounds.max.z)) continue
        if (aerial && !track.bounds.containsPoint(mid)) continue
        const points = glass ? track.glassPoints : track.points
        for (let j = 1; j < points.length; j++) {
          span.set(points[j - 1]!, points[j]!)
          if (!aerial) span.start.y = span.end.y = 0
          const dist = span.closestPointToPoint(mid, true, nearest).distanceToSquared(mid)
          if (dist < best && dist <= track.width ** 2) {
            best = dist
            owner = track.id
          }
        }
      }
      if (owner !== undefined) {
        let vertices = owned.get(owner)
        if (!vertices) owned.set(owner, vertices = [])
        vertices.push(i, i + 1, i + 2)
      }
    }
    for (const [id, vertices] of owned) toneTargets.get(id)!.push(vertexTone(color, base, vertices))
  }

  // 航线没有独立网格：在现有海面上只给港池一带降饱和，沿用同一套海面 shader 和 uniform。
  for (const mesh of k.scene.children) {
    if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.ShaderMaterial) || !('uShallow' in mesh.material.uniforms)) continue
    const bounds = new T.Box3().setFromPoints(tracks.get('harbor')!.getSpacedPoints(24)).expandByScalar(4)
    const { x, z } = bounds.getCenter(new T.Vector3())
    const size = bounds.getSize(new T.Vector3())
    const tone = { value: 0 }
    mesh.material.uniforms.uHarborTone = tone
    mesh.material.uniforms.uHarborArea = { value: new T.Vector4(x, z, size.x / 2, size.z / 2) }
    mesh.material.fragmentShader = `uniform float uHarborTone; uniform vec4 uHarborArea;\n${mesh.material.fragmentShader}`.replace(
      '#include <colorspace_fragment>',
      `if (uHarborTone > 0.0) {
        vec2 dist = abs(vW.xz - uHarborArea.xy) / uHarborArea.zw;
        float mask = 1.0 - smoothstep(0.82, 1.0, max(dist.x, dist.y));
        float gray = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(gray), uHarborTone * mask);
      }
      #include <colorspace_fragment>`,
    )
    toneTargets.get('harbor')!.push(desaturated => { tone.value = desaturated ? 0.82 : 0 })
    break
  }
}

function makeStaleMarks(k: GeoKit, tracks: ReadonlyMap<SegmentId, Curve<Vector3>>): Map<SegmentId, Mesh> {
  const T = k.T
  const material = k.own(new T.MeshBasicMaterial({ color: paletteColor(T, 'semanticStaleMark'), side: T.DoubleSide, toneMapped: false }))
  const marks = new Map<SegmentId, Mesh>()
  for (const flow of FLOW_SEMANTICS) {
    if (flow.driver === null) continue
    const track = tracks.get(flow.id)!
    const length = track.getLength()
    const endOfRoute = length * (flow.id === 'port-road' ? 0.5 : 1)
    const offset = flow.id === 'furnace-feed' ? 1.4 : 2.2
    const verts: number[] = []
    function edge(distance: number, side: number): number[] {
      const u = distance / length
      const p = track.getPointAt(u)
      const dir = track.getTangentAt(u)
      const d = (offset + side * 0.45) / (Math.hypot(dir.x, dir.z) || 1)
      const x = p.x + dir.z * d, z = p.z - dir.x * d
      return [x, (flow.carrier === 'sea' ? 0 : k.surfaceY(x, z)) + 0.20, z]
    }
    for (let start = 0; start + 1.4 <= endOfRoute; start += 2.4) {
      const end = start + 1.4
      const a = edge(start, -1), b = edge(start, 1), c = edge(end, -1), d = edge(end, 1)
      verts.push(...a, ...b, ...c, ...c, ...b, ...d)
    }
    const mesh = new T.Mesh(k.ownGeometry(k.rawGeom(verts)), material)
    mesh.name = `flow-stale:${flow.id}`
    mesh.visible = false
    k.scene.add(mesh)
    marks.set(flow.id, mesh)
  }
  return marks
}

const wrap = (u: number) => u - Math.floor(u)

/**
 * 位置和切线经过同一个相位校正。`phaseShift` 为 true 时把首件的 `ph` 也加进去（船：
 * animate.ts 用硬编码的相位）；货车自己带相位，只补偿调速。
 */
function retimeCurve(curve: CatmullRomCurve3, cycle: Cycle, base: number, now: () => number, phaseShift = true): void {
  const pointAt = curve.getPointAt.bind(curve)
  const tangentAt = curve.getTangentAt.bind(curve)
  // 位置和切线经过同一个相位校正；保留 animate.ts 的调用与车辆间距。
  const adjusted = (u: number) => {
    const shift = now() * (cycle.cyclesPerSecond - base) + (phaseShift ? cycle.ph : 0)
    return shift === 0 ? u : wrap(u + shift)
  }
  curve.getPointAt = (u, target) => pointAt(adjusted(u), target)
  curve.getTangentAt = (u, target) => tangentAt(adjusted(u), target)
}

const FAR_FLOW_START = 200
const FAR_FLOW_FULL = 240
const MIN_FLOW_PIXELS = 6

function blendFlowScale(radius: number, target: number): number {
  return 1 + (target - 1) * smoothstep(FAR_FLOW_START, FAR_FLOW_FULL, radius)
}

export function flowVisualScale(radius: number, designPixels: number): number {
  if (radius <= FAR_FLOW_START || designPixels >= MIN_FLOW_PIXELS || designPixels <= 0) return 1
  return blendFlowScale(radius, MIN_FLOW_PIXELS / designPixels)
}

type FlowPositions = ReturnType<typeof positionOf>

function projectedSpan(pos: FlowPositions, e: Matrix4['elements']): number {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const px = e[0]! * x + e[4]! * y + e[8]! * z
    const py = e[1]! * x + e[5]! * y + e[9]! * z
    minX = Math.min(minX, px)
    maxX = Math.max(maxX, px)
    minY = Math.min(minY, py)
    maxY = Math.max(maxY, py)
  }
  return Math.max(maxX - minX, maxY - minY)
}

// Usable colored spans, excluding stands, hems and contrasting details. The two
// tower-to-tower loads have separate along-rail and vertical clearance limits.
const FAR_FACE = {
  feed: 0.58, article: 0.57, 'candidate-feed': 0.54, reader: 0.34, report: 0.46,
} as const
const FACE_PIXELS = 5.5
const SHIP_FACE_PIXELS = 6.25
const BRANCH_FAR_SPACING = 3.2
const BRANCH_TAG_FAR_SCALE = 1.19
const BRANCH_EMBEDDING_FAR_SCALE = 1.33

function bindFlowVisualScale(k: GeoKit, dynamics: Dynamics): void {
  const T = k.T
  const targets: {
    object: Object3D; pos: FlowPositions; cargoScale: number; base: number; factor: number; roll: number; pipe?: PipeMover
  }[] = []
  function track(cargo: Mesh, object: Object3D, pipe?: PipeMover): void {
    targets.push({ object, pos: positionOf(cargo.geometry), cargoScale: cargo.scale.x, base: object.scale.x, factor: 1, roll: 0, pipe })
  }
  for (const pipe of dynamics.rings) track(pipe.cargo, pipe.m, pipe)

  const branch = dynamics.searchBranch.cargo
  const tag = branch.children[0]!, embedding = branch.children[1]!
  const tagScale = tag.scale.x, embeddingScale = embedding.scale.x
  const tagYaw = tag.rotation.y
  const faces = [
    ...dynamics.shipBodies.flatMap(({ cargo }) => cargo.map(load => ({ load, span: FAR_FACE.feed, limit: 4, goal: SHIP_FACE_PIXELS }))),
    ...dynamics.trucks.map(({ load }) => ({ load, span: FAR_FACE.article, limit: 4 })),
    { load: dynamics.paperTruck.load, span: FAR_FACE.report, limit: 4 },
    ...dynamics.backTokens.map(({ m: load }) => ({ load, span: FAR_FACE['candidate-feed'], limit: 4 })),
    ...dynamics.walkers.map(walker => ({ load: walker.children[0] as Mesh, span: FAR_FACE.reader, limit: 7 })),
  ].map(face => ({ ...face, goal: 'goal' in face ? face.goal : FACE_PIXELS, yaw: face.load.rotation.y, scale: face.load.scale.x }))
  const view = new T.Matrix4(), viewport = new T.Vector2(), direction = new T.Vector3(), local = new T.Vector3()
  const loadPosition = new T.Vector3(), unroll = new T.Matrix4(), axisX = new T.Vector3(1, 0, 0)
  let wasFar = false
  // Scene render prep also runs while the clock is paused. The camera's aim intersects the default orbit plane.
  k.scene.onBeforeRender = (renderer, _scene, camera) => {
    if (!(camera instanceof T.PerspectiveCamera)) return
    const down = -camera.getWorldDirection(direction).y
    const radius = down > 0 ? (camera.position.y - DEFAULT_ORBIT.y) / down : 0
    const far = radius > FAR_FLOW_START
    if (!far && !wasFar) return
    wasFar = far
    const focalPixels = far ? renderer.getSize(viewport).y * camera.projectionMatrix.elements[5]! / 2 : 0
    const blend = smoothstep(FAR_FLOW_START, FAR_FLOW_FULL, radius)
    const pixelsAt = (object: Object3D) => {
      const depth = -loadPosition.setFromMatrixPosition(object.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z
      return depth > camera.near ? focalPixels / depth : 0
    }
    for (const { load, span, limit, yaw, scale, goal } of faces) {
      const pixels = pixelsAt(load)
      const boost = pixels > 0 ? clamp(goal / (pixels * span * scale), 1, limit) : 1
      // Face the viewer only in the distance, where end-on plates disappear even when enlarged.
      if (far) load.parent!.worldToLocal(local.copy(camera.position))
      const targetYaw = far ? Math.atan2(local.x - load.position.x, local.z - load.position.z) : yaw
      load.rotation.y = yaw + blend * (wrap((targetYaw - yaw) / (2 * Math.PI) + 0.5) - 0.5) * 2 * Math.PI
      load.scale.setScalar(scale * (1 + blend * (boost - 1)))
      load.updateMatrixWorld(true)
    }
    // Enlarge the pair about its shared path anchor; neither item drives the bob or shadow.
    branch.scale.setScalar(blendFlowScale(radius, BRANCH_FAR_SPACING))
    tag.scale.setScalar(tagScale * blendFlowScale(radius, BRANCH_TAG_FAR_SCALE))
    embedding.scale.setScalar(embeddingScale * blendFlowScale(radius, BRANCH_EMBEDDING_FAR_SCALE))
    branch.updateMatrixWorld(true)
    if (far) branch.worldToLocal(local.copy(camera.position))
    const branchYaw = far ? Math.atan2(local.x - tag.position.x, local.z - tag.position.z) : tagYaw
    tag.rotation.y = tagYaw + blend * (wrap((branchYaw - tagYaw) / (2 * Math.PI) + 0.5) - 0.5) * 2 * Math.PI
    tag.updateMatrixWorld(true)
    for (const [i, { g, f, cargo }] of dynamics.cabins.entries()) {
      const pixels = pixelsAt(g)
      // Grow the window and its load along the rail, never into the opposite lane.
      // The origin stays at the top of the hanger, on the cable.
      const along = f.segment === 'board-cable' ? 0.72 : 0.85
      g.scale.z = 1 + blend * (pixels > 0 ? clamp(11 / (along * pixels), 1, 4.5) - 1 : 0)
      const frame = g.children[0] as Mesh
      frame.morphTargetInfluences![0] = blend
      cargo.position.x = cabinOutset(f.segment, i % 2) * blend
      cargo.position.y = CABIN_FLOOR + (FAR_CABIN_FLOOR - CABIN_FLOOR) * blend
      cargo.scale.y = 1 + 2.4 * blend
      cargo.scale.z = 1 + (f.segment === 'board-cable' ? 0.9 : 1.6) * blend
      g.updateMatrixWorld(true)
    }
    for (const target of targets) {
      const { object, pos, cargoScale, base, pipe, factor } = target
      let next = 1
      if (far) {
        view.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)
        // Keep the existing bore-limited scale independent of the plate's display angle.
        if (target.roll !== 0) view.multiply(unroll.makeRotationX(-target.roll))
        const e = view.elements
        const depth = -e[14]!
        if (depth > camera.near && focalPixels > 0) {
          const pixels = focalPixels * cargoScale / depth
          next = Math.min(pipe?.maxScale ?? 4, flowVisualScale(radius, projectedSpan(pos, e) * pixels / factor))
        }
      }
      let roll = 0
      if (far && pipe) {
        object.worldToLocal(local.copy(camera.position)).applyAxisAngle(axisX, target.roll)
        // Show the lattice's broad base or the tag's flat face. Roll about the pipe axis,
        // so the same radial and end clearances hold at every angle.
        const angle = pipe.f.segment === 'trunk-embedding' ? Math.atan2(local.z, local.y) : Math.atan2(-local.y, local.z)
        roll = blend * (wrap(angle / Math.PI + 0.5) - 0.5) * Math.PI
      }
      const scaleChanged = next !== factor && (next === 1 || Math.abs(next - factor) >= 1e-5)
      if (!scaleChanged && roll === target.roll) continue
      object.rotateX(roll - target.roll)
      target.roll = roll
      if (scaleChanged) {
        target.factor = next
        object.scale.setScalar(base * next)
        if (pipe) movePipeCargo(pipe, dynamics.anim)
      }
      // Three has already updated the scene graph; refresh this subtree before culling and sorting.
      object.updateMatrixWorld(true)
    }
  }
}

/** 建动态体。必须在 sky 之后调用：共用同一个 rnd 序列，顺序变了城市就换了一张脸。 */
export function createDynamics(k: GeoKit, inputs: DynamicsInputs): Dynamics {
  const T = k.T
  const curves = makeCurves(T, (x, z) => k.surfaceY(x, z))
  const tracks = makeTracks(T, curves)
  const toneTargets = new Map(FLOW_SEMANTICS.map(({ id }) => [id, [] as ToneTarget[]]))
  bindCarrierTones(k, tracks, toneTargets)
  const marks = makeStaleMarks(k, tracks)
  const makeEntity = createEntityFactory(k, toneTargets)
  const entity: SegmentEntityFactory = (segment, parent) => {
    const kind = FLOW_SEMANTICS.find(flow => flow.id === segment)?.entity
    if (typeof kind !== 'string') throw new Error(`Missing single entity: ${segment}`)
    return makeEntity(segment, kind, parent)
  }
  const ships = ['hullA', 'hullB', 'hullC'].map((role, i) => makeShip(k, role, entity, i))
  const trucks = ['crateB', 'crateC', 'crateA'].map((role, i) => makeTruck(k, role, entity, 'port-road', i))
  const paperTruck = makeTruck(k, 'plaster', entity, 'paper')
  const shipPool = ships.map(s => s.g)
  const routes = new Map<SegmentId, RoutePool>()
  function route(segment: SegmentId, objects: Object3D[], speed?: RoutePool['speed']): void {
    routes.set(segment, {
      objects, baseCount: objects.length, visible: objects.length, state: 'normal', tone: 'normal',
      mark: marks.get(segment) ?? null, speed,
    })
  }
  route('harbor', shipPool, { base: SHIP_CYCLE, movers: ships })
  route('port-road', trucks.map(t => t.g), { base: TRUCK_CYCLE, movers: trucks })
  route('paper', [paperTruck.g])

  const ringsBySegment = new Map<SegmentId, PipeMover[]>()
  const cabins: Cabin[] = []
  FLOWS.forEach((f, fi) => {
    if (f.kind === 'pipe') {
      const count = f.segment === 'furnace-feed' ? 1 : 2
      const rings = Array.from({ length: count }, (_, i) => makePipeMover(k, f, entity, i / count + fi * 0.2, count))
      ringsBySegment.set(f.segment, rings)
      route(f.segment, rings.map(r => r.m), { base: PIPE_CYCLE, movers: rings })
    } else {
      const groups: Group[] = []
      for (let i = 0; i < 2; i++) {
        const g = new T.Group()
        const { a, b } = ropeEndpoints(f)
        g.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1])
        makeCabin(k, g, f.segment, i)
        const cargo = entity(f.segment, g)
        cargo.position.y = CABIN_FLOOR
        cargo.rotation.y = Math.PI / 2
        k.scene.add(g)
        cabins.push({ g, f, ph: fi * 0.31, cargo })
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
  const backTokens = Array.from({ length: REFLUX_COUNT }, (_, i): RefluxTruck => {
    const { g, load: m, ph, cyclesPerSecond } = makeTruck(k, 'shoulder', entity, 'reflux', i)
    return { g, m, ph, cyclesPerSecond }
  })
  const searchBranch = makeSearchBranch(k, makeEntity)
  const walkers = Array.from({ length: 2 }, () => {
    const g = new T.Group()
    entity('reader-path', g).rotation.y = -Math.PI / 2
    k.scene.add(g)
    return g
  })
  route('reflux', backTokens.map(({ g }) => g))
  route('reader-path', walkers)
  // 共用投影跟着整组隐藏，不单计为一个 mover。
  route('search-branch', [searchBranch.cargo])
  const crane = new T.Group()
  k.scene.add(crane)
  k.dynBox('iron', 1.3, 0.5, 1.3, crane)
  k.dynBox('iron', 0.9, 0.35, 0.9, crane).position.y = -0.5
  const craneLoad = k.dynBox('crateA', 1.0, 0.9, 1.0, crane)
  craneLoad.position.y = -1.15
  const cable = k.dynBox('iron', 0.08, 1, 0.08, null, false)
  function syncArticleTrucks(): void {
    const count = routes.get('port-road')!.visible
    for (const [index, truck] of trucks.entries()) {
      const loaded = wrap(dynamics.anim * truck.cyclesPerSecond + truck.ph) < 0.5
      truck.load.visible = loaded
      truck.g.visible = index < count
    }
  }

  function syncVisibility(segment: SegmentId, pool: RoutePool): void {
    const count = pool.state === 'halted' ? 0 : pool.baseCount
    if (count === pool.visible) return
    pool.visible = count
    if (segment === 'port-road') {
      syncArticleTrucks()
      return
    }
    for (const [index, object] of pool.objects.entries()) {
      object.visible = index < count
      if (segment === 'reflux') backTokens[index]!.m.visible = object.visible
    }
    if (segment === 'harbor') dynamics.ships = shipPool.slice(0, count)
    if (ringsBySegment.has(segment)) {
      dynamics.rings = [...ringsBySegment].flatMap(([id, rings]) => rings.slice(0, routes.get(id)!.visible))
    }
  }
  let cargoAt = 0
  const dynamics: Dynamics = {
    curves,
    ships: shipPool.slice(),
    shipBodies: ships,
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
    searchBranch,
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
      // The port road keeps two trucks at low backlog (one loaded out, one empty back);
      // the short feed pipe keeps one load, because rounding a normal 0.4 to zero would look halted.
      const minimum = segment === 'port-road' ? 2 : segment === 'furnace-feed' && density > 0 ? 1 : 0
      pool.baseCount = segment === 'search-branch' ? 1 : Math.max(minimum, Math.round(pool.objects.length * clamp01(density)))
      syncVisibility(segment, pool)
    },
    setSegmentTone(segment, tone) {
      const pool = routes.get(segment)!
      if (pool.tone === tone) return
      pool.tone = tone
      for (const write of toneTargets.get(segment)!) write(tone === 'desaturated')
    },
    setSegmentMark(segment, mark) {
      const mesh = routes.get(segment)!.mark
      const visible = mark === 'stale'
      if (mesh && mesh.visible !== visible) mesh.visible = visible
    },
    applyFlow(segment, state, load, pulseRate) {
      const pool = routes.get(segment)!
      // 红线 12：⑤→⑥ 只读支线永不因阶段裁剪被清，也不受积压密度影响。
      if (segment === 'search-branch') {
        if (pool.state !== 'normal') {
          pool.state = 'normal'
          dynamics.setSegmentTone(segment, 'normal')
          dynamics.setSegmentMark(segment, null)
        }
        return
      }
      const changed = pool.state !== state
      pool.state = state
      if (changed) {
        dynamics.setSegmentTone(segment, state === 'halted' ? 'desaturated' : 'normal')
        dynamics.setSegmentMark(segment, state === 'stale' ? 'stale' : null)
      }
      if (state === 'normal' && load !== null) dynamics.setDensity(segment, 0.4 + 0.6 * clamp01(load))
      else if (changed) syncVisibility(segment, pool)
      if (state === 'normal' && pulseRate !== null) dynamics.setSpeed(segment, pulseRate)
    },
    syncArticleTrucks,
    syncVehicleCargo() {
      if (cargoAt === dynamics.anim) return
      cargoAt = dynamics.anim
      // 船的装卸区间要跟随调速后的实际行程。
      if (ships[0]!.cyclesPerSecond !== SHIP_CYCLE || ships[0]!.ph !== 0) {
        for (const ship of ships) {
          if (!ship.g.visible) continue
          const u = wrap(dynamics.anim * ship.cyclesPerSecond + ship.ph)
          const loaded = u > 0.42 && u < 0.78
          for (const cargo of ship.cargo) cargo.visible = loaded
          ship.body.position.y = loaded ? -0.09 : 0
        }
      }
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
    setSpeed(segment, rate) {
      const speed = routes.get(segment)!.speed
      if (!speed) return // 无业务 driver 的段保留基础周期。
      const next = rate * speed.base
      for (const mover of speed.movers) {
        if (mover.cyclesPerSecond === next) continue
        mover.ph += dynamics.anim * (mover.cyclesPerSecond - next)
        mover.cyclesPerSecond = next
      }
    },
  }
  retimeCurve(curves.ship, ships[0]!, SHIP_CYCLE, () => dynamics.anim)
  retimeCurve(curves.truck, trucks[0]!, TRUCK_CYCLE, () => dynamics.anim, false)
  dynamics.setDensity('paper', 0)
  bindFlowVisualScale(k, dynamics)
  return dynamics
}
