/**
 * 几何收集器：按材质角色与站点收集静态面、法线和墨线。
 *
 * 纸模 = MeshBasicMaterial + 顶点色，零光照零贴图。立体感来自两件事：
 * 1. 分面系数烘进顶点色（`faceFactor` 六档）；2. EdgesGeometry 收集成一条 LineSegments。
 * 动态体（船 / 车 / 卡片）走 `dyn`，带同样的分面顶点色，可选描边。
 *
 * r183 适配：顶点色数组由 `Color` 实例填充——ColorManagement 默认开启后顶点色按线性空间解释，
 * 直接写 sRGB 浮点会让整城发白；这里把每个分面系数先 `setRGB(f, f, f, SRGBColorSpace)` 再取分量。
 */
import type { BufferAttribute, BufferGeometry, Color, Group, IUniform, InterleavedBufferAttribute, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, Scene, Texture } from 'three'
import { HALT_CHROMA, HALT_INK_CHROMA, HALT_INK_FADE, INK_HEX, PAL, PAL_B } from './palette'
import type { MatKind } from './palette'
import { LIFT, SurfaceIndex, surfaceY } from './terrain'
import type { MatReg, ShadowDef } from './dayNight'
import type { ThreeModule } from './types'
import type { HaltStationId, StationId } from './stations'
import { isHaltStation } from './stations'

export interface PlaceOpt {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  sx?: number
  sy?: number
  sz?: number
  /** 先缩放再旋转（hip 屋顶用） */
  scaleAfter?: boolean
  /** false = 不收墨线（窗片、薄贴片这类不需要） */
  ink?: boolean
  edgeAngle?: number
  /** 屋脊 / 檐口窄条的角色（缺省 `cap`） */
  eave?: string
}

export interface ShadowSeed {
  x: number
  z: number
  w: number
  d: number
  h: number
}

export interface GlowDef {
  x: number
  y: number
  z: number
  r: number
  /** 建在哪一站的院内；停机时随站关闭 */
  station: StationId | null
}

export interface Bucket {
  role: string
  station: StationId | null
  pos: number[]
  col: number[]
  nrm: number[]
  line: number[]
}

/** 墙面洞口（窗洞 / 门洞）：坐标以墙面为基准，`u` 沿墙面、`v` 从墙底起算。 */
export interface FacadeOpening {
  /** 洞口中心沿墙面的横向偏移（墙面中心为 0） */
  u: number
  /** 洞口底边相对墙底的高度 */
  v: number
  w: number
  h: number
  /** 洞底（玻璃 / 门扇）的角色——窗仍是 `win` / `winLit`，站级开关照旧 */
  role: string
  /** 竖中梃（窗）；门不设 */
  mullion?: boolean
}

export type FaceId = 'front' | 'back' | 'left' | 'right'

export interface BoxOpeningsOpt {
  /** 洞底从外墙面向内退的进深（以外墙为基准） */
  depth?: number
  /** 窗框条 / 中梃的角色（缺省 `iron`） */
  frameRole?: string
  ink?: boolean
  front?: readonly FacadeOpening[]
  back?: readonly FacadeOpening[]
  left?: readonly FacadeOpening[]
  right?: readonly FacadeOpening[]
}

export interface WindowOpeningsOpt {
  nx: number
  nz: number
  ww: number
  /** 亮窗比例（与 `facadeWindows` 同口径） */
  lit?: number
  /** 窗高（缺省 1.2，与 `facadeWindows` 一致） */
  wh?: number
  /** 排除某个窗（仍消耗同一个 rnd，城市不换脸）——用来给门洞让位 */
  skip?: (face: FaceId, index: number) => boolean
}

/** 把四边形（12 个数）按期望法线发进 `out`：两个三角形，绕序自动翻转。 */
function pushQuadFacing(out: number[], p: readonly number[], nx: number, ny: number, nz: number): void {
  const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!
  const vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
  if (cx * nx + cy * ny + cz * nz >= 0) {
    out.push(p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!, p[6]!, p[7]!, p[8]!, p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[9]!, p[10]!, p[11]!)
  } else {
    out.push(p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[3]!, p[4]!, p[5]!, p[0]!, p[1]!, p[2]!, p[9]!, p[10]!, p[11]!, p[6]!, p[7]!, p[8]!)
  }
}

/** 面内切点：边界 + 洞口边，去重并按升序（洞口边落在面外的不算）。 */
function faceCuts(bounds: readonly [number, number], extra: readonly number[]): number[] {
  const [lo, hi] = bounds
  const all = [lo, hi, ...extra.filter((v) => v > lo + 1e-6 && v < hi - 1e-6)].sort((a, b) => a - b)
  return all.filter((v, i) => i === 0 || v - all[i - 1]! > 1e-6)
}

function createBucket(role: string, station: StationId | null): Bucket {
  return { role, station, pos: [], col: [], nrm: [], line: [] }
}

export type SceneStyle = 'A' | 'B'

export interface FlushResult {
  stationGroups: ReadonlyMap<StationId, Group>
  /** 建在各站院内的灯晕（停机时随站关闭） */
  stationGlows: ReadonlyMap<StationId, Mesh[]>
  setStyle: (style: SceneStyle) => void
  shadowMat: MeshBasicMaterial
  shadows: ShadowDef[]
  glowMat: MeshBasicMaterial
  glowTex: Texture
  /** 站级开关共用的昼夜 tint 引用（`applyHour` 每帧写它） */
  tint: Color
}

/** 分面系数：上 1.10 / 下 0.70 / +z 0.97 / -z 0.78 / -x 0.88 / 其余 0.92。 */
export function faceFactor(nx: number, ny: number, nz: number): number {
  if (ny > 0.5) return 1.10
  if (ny < -0.5) return 0.70
  if (nz > 0.5) return 0.97
  if (nz < -0.5) return 0.78
  if (nx < -0.5) return 0.88
  return 0.92
}

/** 几何体的 position 属性（所有内置几何体都有；这里只是把类型里的 undefined 收掉）。 */
export function positionOf(g: BufferGeometry): BufferAttribute | InterleavedBufferAttribute {
  const p = g.attributes.position
  if (!p) throw new Error('[home-scene] 几何体缺少 position 属性')
  return p
}

interface PatchableShader {
  fragmentShader: string
  uniforms: { [uniform: string]: IUniform }
}

const STATION_LAMPS: ReadonlySet<MatKind> = new Set(['win', 'winLit', 'screen', 'lamp', 'ember', 'neon'])
const STATION_LAMP_PARS = /* glsl */ `
uniform vec3 uStationBase;
uniform vec3 uStationTint;
`
// 熄灯只移除会发光角色的夜间提亮；其余材质保留各自的昼夜色，再一起去饱和。
const STATION_LAMP_FRAG = /* glsl */ `
	diffuseColor.rgb = uStationBase * uStationTint;
	#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
		diffuseColor.rgb *= vColor.rgb;
	#endif
`

function patchStation(shader: PatchableShader, halt: IUniform<number>, chroma: number, decl = '', before = '', after = ''): void {
  shader.uniforms.uStationHalt = halt
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uStationHalt;\n${decl}`)
    .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
if ( uStationHalt > 0.5 ) {
	${before}
	float stationLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	diffuseColor.rgb = mix( vec3( stationLuma ), diffuseColor.rgb, ${chroma} );
	${after}
}`)
}

const GROUND_LAYER: Readonly<Record<string, number>> = {
  quay: 0, grass1: 0, grass2: 0, grass3: 0,
  slab1: 1, slab2: 1, slab3: 1, field1: 1, field2: 1, field3: 1,
  seam: 2, road: 3, street: 3, shoulder: 3, walkway: 3, curb: 4, mark: 5, chevron: 6,
}

/** 非地面批里也要靠深度偏移分层的角色：岸壁立面外移后仍可能与地形前缘土立面抢深度。 */
const ROLE_OFFSET: Readonly<Record<string, readonly [number, number]>> = {
  quayWall: [-1, -1],
}

/** 局部坐标里的轴对齐盒子（12 个三角形），给屋脊 / 檐口这类窄条用。 */
function boxVerts(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number[] {
  return [
    x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z1, x1, y1, z0, x0, y1, z0,
    x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z0, x1, y0, z1, x0, y0, z1,
    x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y0, z1, x1, y1, z1, x0, y1, z1,
    x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y0, z0, x0, y1, z0, x1, y1, z0,
    x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y0, z1, x1, y1, z0, x1, y1, z1,
    x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y0, z0, x0, y1, z1, x0, y1, z0,
  ]
}

export class GeoKit {
  readonly T: ThreeModule
  readonly scene: Scene
  /** 参与昼夜重着色的材质注册表 */
  readonly reg: MatReg[] = []
  /** 落脚高度索引（道路 / 小径登记进来）：随本城生灭，不跨城累积 */
  readonly surfaces = new SurfaceIndex()
  readonly shadowSeeds: ShadowSeed[] = []
  readonly glows: GlowDef[] = []

  /** 各材质角色攒的顶点 / 顶点色 / 墨线，flushKit 落地时读 */
  readonly batch = new Map<string, Bucket>()
  readonly groundBatch = new Map<string, Bucket>()
  private readonly mats = new Map<string, MeshBasicMaterial>()
  private readonly paint = new Map<string, { base: Color; a: string; b: string }>()
  private style: SceneStyle = 'A'
  private readonly owned = new Set<BufferGeometry>()
  private readonly extraMats: Material[] = []
  private readonly textures: Texture[] = []
  private readonly factorCache = new Map<number, number>()
  readonly inkMat: LineBasicMaterial
  /** 站级开关的「灯灭色」= 底色 × 昼夜 tint：tint 引用这一个 Color（`applyHour` 每帧写它，不另写） */
  readonly stationTint: Color
  private readonly regs = new Map<string, MatReg>()
  private readonly switches = new Map<HaltStationId, IUniform<number>>()
  private readonly stationMats = new Map<string, MeshBasicMaterial | MeshLambertMaterial>()
  private readonly stationInks = new Map<HaltStationId, LineBasicMaterial>()
  private seed = 20261127
  private station: StationId | null = null

  buildStation(station: StationId, build: () => void): void {
    const previous = this.station
    this.station = station
    try {
      build()
    } finally {
      this.station = previous
    }
  }

  constructor(T: ThreeModule, scene: Scene) {
    this.T = T
    this.scene = scene
    this.inkMat = new T.LineBasicMaterial({ color: INK_HEX, transparent: true, opacity: 0.72 })
    this.reg.push({ m: this.inkMat, base: new T.Color(INK_HEX), kind: 'ink' })
    this.stationTint = new T.Color(1, 1, 1)
  }

  /** 建城用的固定种子 LCG：同样的调用顺序得到同样的城市（窗灯 / 树种 / 货箱色）。 */
  rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.rnd() * arr.length)]!
  }

  /** 分面系数（sRGB 口径）→ 线性空间的顶点色分量。 */
  private linearFactor(f: number): number {
    let v = this.factorCache.get(f)
    if (v === undefined) {
      v = new this.T.Color().setRGB(f, f, f, this.T.SRGBColorSpace).r
      this.factorCache.set(f, v)
    }
    return v
  }

  matOf(role: string, ground = false): MeshBasicMaterial {
    const key = ground ? `ground:${role}` : role
    let m = this.mats.get(key)
    if (m) return m
    const paletteRole = role === 'chevron' ? 'mark' : role
    const def = PAL[paletteRole]
    if (def === undefined) throw new Error(`[home-scene] 调色板没有角色 ${role}`)
    const hex = typeof def === 'string' ? def : def.c
    const kind: MatKind = typeof def === 'string' ? 'base' : def.kind
    m = new this.T.MeshBasicMaterial({ vertexColors: true })
    if (role === 'pipeGlass') {
      m.transparent = true
      m.opacity = 0.26
      m.depthWrite = false
    }
    const b = PAL_B[paletteRole] ?? hex
    const base = new this.T.Color(this.style === 'A' ? hex : b)
    this.paint.set(key, { base, a: hex, b })
    const reg: MatReg = { m, base, kind, role }
    this.reg.push(reg)
    this.regs.set(key, reg)
    const offset = ground ? [-1, -(GROUND_LAYER[role] ?? 0)] : ROLE_OFFSET[role]
    if (offset) {
      m.polygonOffset = true
      m.polygonOffsetFactor = offset[0]
      m.polygonOffsetUnits = offset[1]
    }
    this.mats.set(key, m)
    return m
  }

  setStylePalette(style: SceneStyle): void {
    if (style === this.style) return
    this.style = style
    for (const { base, a, b } of this.paint.values()) base.set(style === 'A' ? a : b)
  }

  private stationSwitch(station: HaltStationId): IUniform<number> {
    let sw = this.switches.get(station)
    if (!sw) {
      sw = { value: 0 }
      this.switches.set(station, sw)
    }
    return sw
  }

  /** 同站材质共用一个 uniform：每次翻转只写一次，不重染顶点。 */
  setStationHalt(station: HaltStationId, halted: boolean): boolean {
    const sw = this.stationSwitch(station)
    const next = halted ? 1 : 0
    if (sw.value === next) return false
    sw.value = next
    return true
  }

  /** 烟自带透明度和昼夜色，只叠站级去饱和；窗灯等另保留未点亮的底色。 */
  bindStationBody(material: Material, station: HaltStationId, reg?: MatReg): void {
    const sw = this.stationSwitch(station)
    const unlitBase = reg && STATION_LAMPS.has(reg.kind) ? reg.base : undefined
    material.onBeforeCompile = (shader) => {
      if (unlitBase) {
        shader.uniforms.uStationBase = { value: unlitBase }
        shader.uniforms.uStationTint = { value: this.stationTint }
      }
      patchStation(shader, sw, HALT_CHROMA, unlitBase ? STATION_LAMP_PARS : '', unlitBase ? STATION_LAMP_FRAG : '')
    }
    material.customProgramCacheKey = () => unlitBase ? 'syntopica-station-lamp' : 'syntopica-station-body'
  }

  /** 站内材质：色仍引用共享角色的 Color（`applyHour` 每帧照旧只写一次），另挂该站的站级开关。 */
  stationMat(station: HaltStationId, role: string, ground = false): MeshBasicMaterial {
    const key = `${station}|${ground ? 'g:' : ''}${role}`
    let m = this.stationMats.get(key) as MeshBasicMaterial | undefined
    if (m) return m
    const shared = this.matOf(role, ground)
    m = this.own(shared.clone())
    m.color = shared.color
    this.bindStationBody(m, station, this.regs.get(ground ? `ground:${role}` : role)!)
    this.stationMats.set(key, m)
    return m
  }

  stationLambert(station: HaltStationId, role: string, ground = false): MeshLambertMaterial {
    const key = `l:${station}|${ground ? 'g:' : ''}${role}`
    let lit = this.stationMats.get(key) as MeshLambertMaterial | undefined
    if (lit) return lit
    const shared = this.matOf(role, ground)
    lit = this.own(new this.T.MeshLambertMaterial({
      vertexColors: true,
      polygonOffset: shared.polygonOffset,
      polygonOffsetFactor: shared.polygonOffsetFactor,
      polygonOffsetUnits: shared.polygonOffsetUnits,
    }))
    lit.color = shared.color
    this.bindStationBody(lit, station, this.regs.get(ground ? `ground:${role}` : role)!)
    this.stationMats.set(key, lit)
    return lit
  }

  /**
   * 站内墨线：色引用全城墨线那一个 Color，透明度读全城墨线的当前值（昼夜每帧改的是共享材质），
   * 站级只另挂「转灰 / 变淡」两个系数——所以停机期间它仍跟昼夜走。
   */
  stationInk(station: HaltStationId): LineBasicMaterial {
    let m = this.stationInks.get(station)
    if (m) return m
    const shared = this.inkMat
    const sw = this.stationSwitch(station)
    m = this.own(shared.clone())
    m.color = shared.color
    Object.defineProperty(m, 'opacity', {
      get: () => shared.opacity,
      set: (v: number) => { shared.opacity = v },
      enumerable: true,
      configurable: true,
    })
    m.onBeforeCompile = shader => patchStation(shader, sw, HALT_INK_CHROMA, '', '', `diffuseColor.a *= ${HALT_INK_FADE};`)
    m.customProgramCacheKey = () => 'syntopica-station-ink'
    this.stationInks.set(station, m)
    return m
  }

  /** 站内动件的材质：③④⑨ 用带站级开关的版本，其余站沿用共享角色材质。 */
  partMat(station: StationId | null, role: string): MeshBasicMaterial {
    return station !== null && isHaltStation(station) ? this.stationMat(station, role) : this.matOf(role)
  }

  /** 额外材质（烟 / 云 / 落地影等）登记进来，dispose 时一起释放。 */
  own<T extends Material>(m: T): T {
    this.extraMats.push(m)
    return m
  }

  ownGeometry<T extends BufferGeometry>(g: T): T {
    this.owned.add(g)
    return g
  }

  releaseGeometry(g: BufferGeometry): void {
    if (this.owned.delete(g)) g.dispose()
  }

  ownTexture<T extends Texture>(t: T): T {
    this.textures.push(t)
    return t
  }

  private bucket(role: string, batch = this.batch): Bucket {
    const key = `${role}|${this.station ?? 'env'}`
    let b = batch.get(key)
    if (!b) {
      b = createBucket(role, this.station)
      batch.set(key, b)
    }
    return b
  }

  /** 落脚高度：地形 + 该点被本城路面 / 小径盖住的最高一层。 */
  surfaceY(x: number, z: number, lift: number = LIFT.grass): number {
    return surfaceY(x, z, lift, this.surfaces)
  }

  /** 地面 / 标线路径：拿到角色桶后用 `pushGroundTri` 直接推三角形（不走 addGeom 的矩阵与墨线）。 */
  groundBucket(role: string): Bucket {
    return this.bucket(role, this.groundBatch)
  }

  pushGroundTri(b: Bucket, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
    this.pushTri(b, ax, ay, az, bx, by, bz, cx, cy, cz)
  }

  /** 各角色当前已收集的坐标数：`captureStation` 靠它在建站前后切片算包围盒。 */
  marks(): Map<string, number> {
    const m = new Map<string, number>()
    for (const [role, b] of this.batch) m.set(role, b.pos.length)
    return m
  }

  /** `marks()` 之后新增的静态顶点：`[x, y, z]` 扁平数组。 */
  verticesSince(marks: Map<string, number>): number[] {
    const out: number[] = []
    for (const [role, b] of this.batch) {
      const s = marks.get(role) ?? 0
      for (let i = s; i < b.pos.length; i++) out.push(b.pos[i]!)
    }
    return out
  }

  private pushTri(b: Bucket, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
    const ux = bx - ax
    const uy = by - ay
    const uz = bz - az
    const vx = cx - ax
    const vy = cy - ay
    const vz = cz - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    const f = this.linearFactor(faceFactor(nx / l, ny / l, nz / l))
    b.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    b.col.push(f, f, f, f, f, f, f, f, f)
    for (let i = 0; i < 3; i++) b.nrm.push(nx / l, ny / l, nz / l)
  }

  /** 四边形按期望朝向发两个三角形（法线与期望反向时翻转绕序）。 */
  private quad(role: string, p: readonly number[], nx: number, ny: number, nz: number): void {
    const b = this.bucket(role)
    const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!
    const vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
    if (cx * nx + cy * ny + cz * nz >= 0) {
      this.pushTri(b, p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!, p[6]!, p[7]!, p[8]!)
      this.pushTri(b, p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[9]!, p[10]!, p[11]!)
    } else {
      this.pushTri(b, p[0]!, p[1]!, p[2]!, p[6]!, p[7]!, p[8]!, p[3]!, p[4]!, p[5]!)
      this.pushTri(b, p[0]!, p[1]!, p[2]!, p[9]!, p[10]!, p[11]!, p[6]!, p[7]!, p[8]!)
    }
  }

  /**
   * 窗：窗框凸出墙面 `out`，玻璃退到框后 `glass`——近景看得到窗洞边壁与内凹进深，
   * 不是偏移 0.06 的贴脸四边形。`turn` 是墙面朝向（0 = +z，π/2 = +x）。
   */
  facadeWindow(role: 'win' | 'winLit', x: number, y: number, z: number, w: number, h: number, turn = 0): void {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const at = (u: number, v: number, depth: number): number[] => [x + s * depth + c * u, y + v, z + c * depth - s * u]
    // 期望法线：u 轴 = (c,0,-s)，v 轴 = (0,1,0)，墙面法线 = (s,0,c)
    const facing = (paint: string, u0: number, v0: number, u1: number, v1: number, d0: number, d1: number, nu: number, nv: number, nf: number) => {
      this.quad(paint, [...at(u0, v0, d0), ...at(u1, v0, d0), ...at(u1, v1, d1), ...at(u0, v1, d1)], c * nu + s * nf, nv, -s * nu + c * nf)
    }
    // 固定 u、沿进深 + 高度展开的面（窗洞边壁 / 窗框外侧 / 中梃侧）
    const facingU = (paint: string, u: number, v0: number, v1: number, d0: number, d1: number, nu: number) => {
      this.quad(paint, [...at(u, v0, d0), ...at(u, v0, d1), ...at(u, v1, d1), ...at(u, v1, d0)], c * nu, 0, -s * nu)
    }
    const frame = 0.14
    const out = 0.2
    const glass = 0.02
    const half = w / 2
    const mullion = Math.min(0.1, w * 0.12)
    // 玻璃（退到框后）+ 中梃
    facing(role, -half, 0, half, h, glass, glass, 0, 0, 1)
    facing('iron', -mullion / 2, 0, mullion / 2, h, out, out, 0, 0, 1)
    for (const side of [-1, 1]) facingU('iron', side * mullion / 2, 0, h, glass, out, -side)
    // 窗洞边壁（朝窗心）
    for (const side of [-1, 1]) facingU('iron', side * half, 0, h, glass, out, -side)
    facing('iron', -half, h, half, h, glass, out, 0, -1, 0)
    facing('iron', -half, 0, half, 0, glass, out, 0, 1, 0)
    // 窗框正面（朝外）+ 外侧面
    for (const side of [-1, 1]) {
      facing('iron', side * half, -frame, side * (half + frame), h + frame, out, out, 0, 0, 1)
      facingU('iron', side * (half + frame), -frame, h + frame, 0, out, side)
    }
    facing('iron', -half, h, half, h + frame, out, out, 0, 0, 1)
    facing('iron', -half, -frame, half, 0, out, out, 0, 0, 1)
    facing('iron', -half - frame, h + frame, half + frame, h + frame, 0, out, 0, 1, 0)
    facing('iron', -half - frame, -frame, half + frame, -frame, 0, out, 0, -1, 0)
  }

  /** 门：门框凸出墙面、门扇退到框后（看得见门洞厚度），底下带一级门槛。 */
  facadeDoor(role: string, x: number, y: number, z: number, w: number, h: number, turn = 0): void {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const at = (u: number, v: number, depth: number): number[] => [x + s * depth + c * u, y + v, z + c * depth - s * u]
    const facing = (paint: string, u0: number, v0: number, u1: number, v1: number, d0: number, d1: number, nu: number, nv: number, nf: number) => {
      this.quad(paint, [...at(u0, v0, d0), ...at(u1, v0, d0), ...at(u1, v1, d1), ...at(u0, v1, d1)], c * nu + s * nf, nv, -s * nu + c * nf)
    }
    const facingU = (paint: string, u: number, v0: number, v1: number, d0: number, d1: number, nu: number) => {
      this.quad(paint, [...at(u, v0, d0), ...at(u, v0, d1), ...at(u, v1, d1), ...at(u, v1, d0)], c * nu, 0, -s * nu)
    }
    const frame = 0.18
    const out = 0.24
    const leaf = 0.06
    const half = w / 2
    // 门扇（退到框后）+ 门洞边壁
    facing(role, -half, 0, half, h, leaf, leaf, 0, 0, 1)
    for (const side of [-1, 1]) facingU('iron', side * half, 0, h, leaf, out, -side)
    facing('iron', -half, h, half, h, leaf, out, 0, -1, 0)
    // 门框正面 + 外侧面
    for (const side of [-1, 1]) {
      facing('iron', side * half, 0, side * (half + frame), h + frame, out, out, 0, 0, 1)
      facingU('iron', side * (half + frame), 0, h + frame, 0, out, side)
    }
    facing('iron', -half, h, half, h + frame, out, out, 0, 0, 1)
    facing('iron', -half - frame, h + frame, half + frame, h + frame, 0, out, 0, 1, 0)
    // 门槛：门扇前的一级台阶，比门框再出挑一截
    const step = out + 0.2
    facing('cap', -half - frame, 0, half + frame, 0.1, step, step, 0, 0, 1)
    facing('cap', -half - frame, 0.1, half + frame, 0.1, leaf, step, 0, 1, 0)
    for (const side of [-1, 1]) facingU('cap', side * (half + frame), 0, 0.1, 0, step, side)
    // 把手
    facing('cap', half - 0.34, h * 0.46, half - 0.2, h * 0.54, leaf + 0.06, leaf + 0.06, 0, 0, 1)
  }

  /**
   * 带洞口的墙体外壳（`box` 的近景版本）：四面按洞口分段铺墙（洞口处不铺墙），
   * 洞口四壁从外墙面向内退 `depth`，玻璃 / 门扇落在洞底——**进深以外墙为基准**，
   * 洞口之间天然不互穿。框条仍略凸出外墙，保留近景可读的窗框厚度。
   */
  boxOpenings(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: BoxOpeningsOpt = {}): void {
    const depth = opt.depth ?? 0.34
    const shell: number[] = []
    const frame: number[] = []
    const faces: readonly (readonly [turn: number, half: number, width: number, openings: readonly FacadeOpening[]])[] = [
      [0, d / 2, w, opt.front ?? []],
      [Math.PI, d / 2, w, opt.back ?? []],
      [Math.PI / 2, w / 2, d, opt.right ?? []],
      [-Math.PI / 2, w / 2, d, opt.left ?? []],
    ]
    for (const [turn, half, width, openings] of faces) {
      this.openFace(x, y, z, turn, half, width, h, openings, depth, opt.frameRole ?? 'iron', shell, frame)
    }
    const x0 = x - w / 2
    const x1 = x + w / 2
    const z0 = z - d / 2
    const z1 = z + d / 2
    pushQuadFacing(shell, [x0, y + h, z1, x1, y + h, z1, x1, y + h, z0, x0, y + h, z0], 0, 1, 0)
    pushQuadFacing(shell, [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 0, -1, 0)
    const ink = opt.ink ?? true
    this.addGeom(role, this.rawGeom(shell), { ink })
    if (frame.length) this.addGeom(opt.frameRole ?? 'iron', this.rawGeom(frame), { ink })
  }

  /** 一面墙：外立面网格（洞口处不铺）+ 洞口四壁 + 洞底玻璃 / 门扇 + 凸出框条。 */
  private openFace(x: number, y: number, z: number, turn: number, half: number, width: number, h: number, openings: readonly FacadeOpening[], depth: number, frameRole: string, shell: number[], frame: number[]): void {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const at = (u: number, v: number, dep: number): number[] => [x + s * dep + c * u, y + v, z + c * dep - s * u]
    /** 固定进深的面（外立面 / 玻璃 / 框条正面） */
    const plane = (out: number[], u0: number, v0: number, u1: number, v1: number, dep: number, nf: number) => {
      pushQuadFacing(out, [...at(u0, v0, dep), ...at(u1, v0, dep), ...at(u1, v1, dep), ...at(u0, v1, dep)], s * nf, 0, c * nf)
    }
    /** 固定 u、沿进深 × 高度展开的面（边壁 / 框条侧面） */
    const alongU = (out: number[], u: number, v0: number, v1: number, d0: number, d1: number, nu: number) => {
      pushQuadFacing(out, [...at(u, v0, d0), ...at(u, v0, d1), ...at(u, v1, d1), ...at(u, v1, d0)], c * nu, 0, -s * nu)
    }
    /** 固定 v、沿进深 × 横向展开的面（洞口上壁 / 下壁 / 框条顶底） */
    const alongV = (out: number[], u0: number, u1: number, v: number, d0: number, d1: number, nv: number) => {
      pushQuadFacing(out, [...at(u0, v, d0), ...at(u1, v, d0), ...at(u1, v, d1), ...at(u0, v, d1)], 0, nv, 0)
    }
    const us = faceCuts([-width / 2, width / 2], openings.flatMap((o) => [o.u - o.w / 2, o.u + o.w / 2]))
    const vs = faceCuts([0, h], openings.flatMap((o) => [o.v, o.v + o.h]))
    for (let i = 1; i < us.length; i++) {
      for (let j = 1; j < vs.length; j++) {
        const cu = (us[i - 1]! + us[i]!) / 2
        const cv = (vs[j - 1]! + vs[j]!) / 2
        if (openings.some((o) => cu > o.u - o.w / 2 && cu < o.u + o.w / 2 && cv > o.v && cv < o.v + o.h)) continue
        plane(shell, us[i - 1]!, vs[j - 1]!, us[i]!, vs[j]!, half, 1)
      }
    }
    const fw = 0.08
    const fo = 0.06
    const out = half + fo
    const inner = half - depth
    for (const o of openings) {
      const u0 = o.u - o.w / 2
      const u1 = o.u + o.w / 2
      const v0 = o.v
      const v1 = o.v + o.h
      const sill = v0 > 1e-6
      // 洞口四壁：从外墙面退到洞底（门洞落地，不补下壁）
      alongU(shell, u0, v0, v1, half, inner, 1)
      alongU(shell, u1, v0, v1, half, inner, -1)
      alongV(shell, u0, u1, v1, half, inner, -1)
      if (sill) alongV(shell, u0, u1, v0, half, inner, 1)
      // 洞底玻璃 / 门扇（角色不变：窗仍是 win / winLit，站级开关照旧）
      this.quad(o.role, [...at(u0, v0, inner), ...at(u1, v0, inner), ...at(u1, v1, inner), ...at(u0, v1, inner)], s, 0, c)
      if (o.mullion) {
        const mw = Math.min(0.1, o.w * 0.12) / 2
        const mOut = inner + 0.04
        plane(frame, o.u - mw, v0, o.u + mw, v1, mOut, 1)
        alongU(frame, o.u - mw, v0, v1, inner, mOut, -1)
        alongU(frame, o.u + mw, v0, v1, inner, mOut, 1)
      }
      // 框条：正面四边 + 外侧面 + 朝洞口心的内侧面
      const vLo = sill ? v0 - fw : v0
      plane(frame, u0 - fw, v0, u0, v1, out, 1)
      plane(frame, u1, v0, u1 + fw, v1, out, 1)
      plane(frame, u0 - fw, v1, u1 + fw, v1 + fw, out, 1)
      if (sill) plane(frame, u0 - fw, vLo, u1 + fw, v0, out, 1)
      alongU(frame, u0 - fw, vLo, v1 + fw, half, out, -1)
      alongU(frame, u1 + fw, vLo, v1 + fw, half, out, 1)
      alongV(frame, u0 - fw, u1 + fw, v1 + fw, half, out, 1)
      if (sill) alongV(frame, u0 - fw, u1 + fw, vLo, half, out, -1)
      alongU(frame, u0, v0, v1, half, out, 1)
      alongU(frame, u1, v0, v1, half, out, -1)
      alongV(frame, u0, u1, v1, half, out, -1)
      if (sill) alongV(frame, u0, u1, v0, half, out, 1)
    }
  }

  /**
   * 按 `facadeWindows` 的同一位姿与 rnd 次序给出四面的洞口表（`w` / `d` 是墙体宽深，`v` 是窗底相对墙底的高度）。
   * `skip` 排除某个窗时仍消耗同一个 rnd，城市不会换脸。
   */
  windowOpenings(w: number, d: number, v: number, o: WindowOpeningsOpt): Record<FaceId, FacadeOpening[]> {
    const lit = o.lit ?? 0.55
    const wh = o.wh ?? 1.2
    const out: Record<FaceId, FacadeOpening[]> = { front: [], back: [], left: [], right: [] }
    const pane = (face: FaceId, index: number, u: number) => {
      const role = this.rnd() < lit ? 'winLit' : 'win'
      if (o.skip?.(face, index)) return
      out[face].push({ u, v, w: o.ww, h: wh, role, mullion: true })
    }
    for (let i = 0; i < o.nx; i++) {
      const off = ((i + 0.5) / o.nx - 0.5) * w
      pane('front', i, off)
      pane('back', i, -off)
    }
    for (let i = 0; i < o.nz; i++) {
      const off = ((i + 0.5) / o.nz - 0.5) * d
      pane('right', i, -off)
      pane('left', i, off)
    }
    return out
  }

  facadeWindows(x: number, y: number, z: number, w: number, d: number, { nx, nz, ww, lit = 0.55 }: { nx: number, nz: number, ww: number, lit?: number }): void {
    const pane = (px: number, pz: number, turn: number) => this.facadeWindow(this.rnd() < lit ? 'winLit' : 'win', px, y, pz, ww, 1.2, turn)
    for (let i = 0; i < nx; i++) {
      const px = x + ((i + 0.5) / nx - 0.5) * w
      pane(px, z + d / 2, 0)
      pane(px, z - d / 2, Math.PI)
    }
    for (let i = 0; i < nz; i++) {
      const pz = z + ((i + 0.5) / nz - 0.5) * d
      pane(x + w / 2, pz, Math.PI / 2)
      pane(x - w / 2, pz, -Math.PI / 2)
    }
  }

  private place(opt: PlaceOpt): Matrix4 {
    const T = this.T
    const q = new T.Quaternion().setFromEuler(new T.Euler(opt.rx ?? 0, opt.ry ?? 0, opt.rz ?? 0))
    const s = new T.Vector3(opt.sx ?? 1, opt.sy ?? 1, opt.sz ?? 1)
    const p = new T.Vector3(opt.x ?? 0, opt.y ?? 0, opt.z ?? 0)
    if (opt.scaleAfter) {
      return new T.Matrix4().compose(p, new T.Quaternion(), s).multiply(new T.Matrix4().makeRotationFromQuaternion(q))
    }
    return new T.Matrix4().compose(p, q, s)
  }

  addGeom(role: string, geom: BufferGeometry, opt: PlaceOpt = {}): void {
    const T = this.T
    const g = geom.index ? geom.toNonIndexed() : geom
    g.applyMatrix4(this.place(opt))
    const b = this.bucket(role)
    const pos = positionOf(g)
    for (let i = 0; i + 2 < pos.count; i += 3) {
      this.pushTri(
        b,
        pos.getX(i), pos.getY(i), pos.getZ(i),
        pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1),
        pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2),
      )
    }
    if (opt.ink !== false) {
      const e = new T.EdgesGeometry(g, opt.edgeAngle ?? 28)
      const ep = positionOf(e)
      for (let i = 0; i < ep.count; i++) b.line.push(ep.getX(i), ep.getY(i), ep.getZ(i))
      e.dispose()
    }
    if (g !== geom) g.dispose()
    geom.dispose()
  }

  /** `y` 是底面高度 */
  box(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    this.addGeom(role, new this.T.BoxGeometry(w, h, d), { x, y: y + h / 2, z, ...opt })
  }

  cyl(role: string, x: number, y: number, z: number, rt: number, rb: number, h: number, seg = 8, opt: PlaceOpt = {}): void {
    this.addGeom(role, new this.T.CylinderGeometry(rt, rb, h, seg), { x, y: y + h / 2, z, ...opt })
  }

  cone(role: string, x: number, y: number, z: number, r: number, h: number, seg = 8, opt: PlaceOpt = {}): void {
    this.addGeom(role, new this.T.ConeGeometry(r, h, seg), { x, y: y + h / 2, z, ...opt })
  }

  rawGeom(v: number[]): BufferGeometry {
    const g = new this.T.BufferGeometry()
    g.setAttribute('position', new this.T.Float32BufferAttribute(v, 3))
    return g
  }

  /** 屋脊沿 x 的双坡顶：脊顶在 y=h，两片坡面外侧法线朝上（不是 V 形槽）+ 屋脊窄条 + 贴屋面檐口条。 */
  gable(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    const a = w / 2
    const c = d / 2
    const { eave, ...place } = opt
    this.addGeom(role, this.rawGeom([
      -a, 0, c, a, 0, c, a, h, 0, -a, 0, c, a, h, 0, -a, h, 0,
      a, 0, -c, -a, 0, -c, -a, h, 0, a, 0, -c, -a, h, 0, a, h, 0,
      -a, 0, -c, -a, 0, c, -a, h, 0, a, 0, c, a, 0, -c, a, h, 0,
      -a, 0, -c, a, 0, -c, a, 0, c, -a, 0, -c, a, 0, c, -a, 0, c,
    ]), { x, y, z, ...place })
    // 屋脊窄条：骑在脊上，两端略出挑
    this.addGeom(role, this.rawGeom(boxVerts(-a - 0.05, a + 0.05, h - 0.06, h + 0.1, -0.11, 0.11)), { x, y, z, ...place, ink: false })
    // 檐口条：贴屋面下沿，两端收进屋面端头 0.12、前后只出挑 0.06（不浮空、端头不露亮面）
    for (const s of [-1, 1]) {
      this.addGeom(eave ?? 'cap', this.rawGeom(boxVerts(-a + 0.12, a - 0.12, -0.02, 0.13, s > 0 ? c - 0.12 : -c - 0.06, s > 0 ? c + 0.06 : -c + 0.12)), { x, y, z, ...place, ink: false })
    }
  }

  /** 北高南低的单坡顶：高沿在 -z 侧（屋脊窄条），低沿在 +z 侧（檐口条）。 */
  shed(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    const a = w / 2
    const c = d / 2
    const { eave, ...place } = opt
    this.addGeom(role, this.rawGeom([
      -a, 0, c, a, 0, c, a, h, -c, -a, 0, c, a, h, -c, -a, h, -c,
      a, 0, -c, -a, 0, -c, -a, h, -c, a, 0, -c, -a, h, -c, a, h, -c,
      -a, 0, -c, -a, 0, c, -a, h, -c, a, 0, c, a, 0, -c, a, h, -c,
      -a, 0, -c, a, 0, -c, a, 0, c, -a, 0, -c, a, 0, c, -a, 0, c,
    ]), { x, y, z, ...place })
    this.addGeom(role, this.rawGeom(boxVerts(-a - 0.05, a + 0.05, h - 0.06, h + 0.1, -c - 0.05, -c + 0.11)), { x, y, z, ...place, ink: false })
    this.addGeom(eave ?? 'cap', this.rawGeom(boxVerts(-a + 0.12, a - 0.12, -0.02, 0.13, c - 0.12, c + 0.06)), { x, y, z, ...place, ink: false })
  }

  /** 四坡顶：没有屋脊，补一圈贴屋面的檐口板。 */
  hip(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    const { eave, ...place } = opt
    this.addGeom(role, new this.T.ConeGeometry(Math.SQRT1_2, h, 4, 1), { x, y: y + h / 2, z, ry: Math.PI / 4, sx: w, sz: d, scaleAfter: true, ...place })
    this.addGeom(eave ?? 'cap', this.rawGeom(boxVerts(-w / 2 - 0.05, w / 2 + 0.05, -0.02, 0.12, -d / 2 - 0.05, d / 2 + 0.05)), { x, y, z, ...place, ink: false })
  }

  /** 多块盒子合成一个几何体（同一角色的动态体只占一个 draw call）。 */
  mergeBoxes(list: ArrayLike<number>[]): BufferGeometry {
    let n = 0
    for (const a of list) n += a.length
    const P = new Float32Array(n)
    let o = 0
    for (const a of list) {
      P.set(a, o)
      o += a.length
    }
    const g = new this.T.BufferGeometry()
    g.setAttribute('position', new this.T.Float32BufferAttribute(P, 3))
    return g
  }

  /** 给任意几何体补分面顶点色；`ink` 时附一条描边。 */
  shaded(geom: BufferGeometry, ink: boolean): { geom: BufferGeometry, line: LineSegments | null } {
    const T = this.T
    const g = geom.index ? geom.toNonIndexed() : geom
    const b = createBucket('', null)
    const pos = positionOf(g)
    for (let i = 0; i + 2 < pos.count; i += 3) {
      this.pushTri(
        b,
        pos.getX(i), pos.getY(i), pos.getZ(i),
        pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1),
        pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2),
      )
    }
    const out = new T.BufferGeometry()
    out.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
    out.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
    out.setAttribute('normal', new T.Float32BufferAttribute(b.nrm, 3))
    this.ownGeometry(out)
    let line: LineSegments | null = null
    if (ink) {
      const e = this.ownGeometry(new T.EdgesGeometry(out, 28))
      line = new T.LineSegments(e, this.inkMat)
    }
    if (g !== geom) g.dispose()
    geom.dispose()
    return { geom: out, line }
  }

  /** 动态体：带分面顶点色的独立 Mesh，挂到 `parent`（缺省挂场景）。 */
  dyn(role: string, geom: BufferGeometry, parent: Object3D | null = null, ink = true): Mesh {
    const s = this.shaded(geom, ink)
    const station = this.station
    const m = new this.T.Mesh(s.geom, this.partMat(station, role))
    if (s.line) {
      if (station !== null && isHaltStation(station)) s.line.material = this.stationInk(station)
      m.add(s.line)
    }
    ;(parent ?? this.scene).add(m)
    return m
  }

  dynBox(role: string, w: number, h: number, d: number, parent: Object3D | null = null, ink = true): Mesh {
    return this.dyn(role, new this.T.BoxGeometry(w, h, d), parent, ink)
  }

  shadow(x: number, z: number, w: number, d: number, h: number): void {
    this.shadowSeeds.push({ x, z, w, d, h })
  }

  /** 灯晕：建在当前站院内就登记归属，停机时随站关闭。 */
  glow(x: number, y: number, z: number, r: number): void {
    this.glows.push({ x, y, z, r, station: this.station })
  }

  dispose(): void {
    for (const g of this.owned) g.dispose()
    for (const m of this.extraMats) m.dispose()
    for (const m of this.mats.values()) m.dispose()
    for (const t of this.textures) t.dispose()
    this.inkMat.dispose()
    this.batch.clear()
    this.groundBatch.clear()
    this.owned.clear()
    this.extraMats.length = 0
    this.textures.length = 0
  }
}
