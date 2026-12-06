/**
 * 几何收集器：纸模城市的全部静态几何按「材质角色」合批，每个角色最终一个 Mesh + 全局一条墨线。
 *
 * 纸模 = MeshBasicMaterial + 顶点色，零光照零贴图。立体感来自两件事：
 * 1. 分面系数烘进顶点色（`faceFactor` 六档）；2. EdgesGeometry 收集成一条 LineSegments。
 * 动态体（船 / 车 / 卡片）走 `dyn`，带同样的分面顶点色，可选描边。
 *
 * r183 适配：顶点色数组由 `Color` 实例填充——ColorManagement 默认开启后顶点色按线性空间解释，
 * 直接写 sRGB 浮点会让整城发白；这里把每个分面系数先 `setRGB(f, f, f, SRGBColorSpace)` 再取分量。
 */
import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshBasicMaterial, Object3D, Scene, Texture } from 'three'
import { INK_HEX, PAL } from './palette'
import type { MatKind } from './palette'
import type { MatReg, ShadowDef } from './dayNight'
import type { ThreeModule } from './types'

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
}

export interface Bucket {
  pos: number[]
  col: number[]
  line: number[]
}

export interface FlushResult {
  shadowMat: MeshBasicMaterial
  shadows: ShadowDef[]
  glowMat: MeshBasicMaterial
  glowTex: Texture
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

const GROUND_LAYER: Readonly<Record<string, number>> = {
  quay: 0, grass1: 0, grass2: 0, grass3: 0,
  slab1: 1, slab2: 1, slab3: 1, field1: 1, field2: 1, field3: 1,
  seam: 2, road: 3, street: 3, shoulder: 3, curb: 4, mark: 5, chevron: 6,
}

export class GeoKit {
  readonly T: ThreeModule
  readonly scene: Scene
  /** 参与昼夜重着色的材质注册表 */
  readonly reg: MatReg[] = []
  readonly shadowSeeds: ShadowSeed[] = []
  readonly glows: GlowDef[] = []

  /** 各材质角色攒的顶点 / 顶点色 / 墨线，flushKit 落地时读 */
  readonly batch = new Map<string, Bucket>()
  readonly groundBatch = new Map<string, Bucket>()
  private readonly mats = new Map<string, MeshBasicMaterial>()
  private readonly owned: BufferGeometry[] = []
  private readonly extraMats: Material[] = []
  private readonly textures: Texture[] = []
  private readonly factorCache = new Map<number, number>()
  readonly inkMat: LineBasicMaterial
  private seed = 20261127

  constructor(T: ThreeModule, scene: Scene) {
    this.T = T
    this.scene = scene
    this.inkMat = new T.LineBasicMaterial({ color: INK_HEX, transparent: true, opacity: 0.72 })
    this.reg.push({ m: this.inkMat, base: new T.Color(INK_HEX), kind: 'ink' })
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
    const def = PAL[role === 'chevron' ? 'mark' : role]
    if (def === undefined) throw new Error(`[home-scene] 调色板没有角色 ${role}`)
    const hex = typeof def === 'string' ? def : def.c
    const kind: MatKind = typeof def === 'string' ? 'base' : def.kind
    m = new this.T.MeshBasicMaterial({ vertexColors: true })
    this.reg.push({ m, base: new this.T.Color(hex), kind })
    if (ground) {
      m.polygonOffset = true
      m.polygonOffsetFactor = -1
      m.polygonOffsetUnits = -(GROUND_LAYER[role] ?? 0)
    }
    this.mats.set(key, m)
    return m
  }

  /** 额外材质（烟 / 云 / 落地影等）登记进来，dispose 时一起释放。 */
  own<T extends Material>(m: T): T {
    this.extraMats.push(m)
    return m
  }

  ownGeometry<T extends BufferGeometry>(g: T): T {
    this.owned.push(g)
    return g
  }

  ownTexture<T extends Texture>(t: T): T {
    this.textures.push(t)
    return t
  }

  private bucket(role: string, batch = this.batch): Bucket {
    let b = batch.get(role)
    if (!b) {
      b = { pos: [], col: [], line: [] }
      batch.set(role, b)
    }
    return b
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
  }

  /** An opaque paper frame, two panes and a tapered reflection below the sill, all in existing buckets. */
  facadeWindow(role: 'win' | 'winLit', x: number, y: number, z: number, w: number, h: number, turn = 0): void {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const quad = (paint: string, b: number, t: number, l: number, r: number, topLeft: number, topRight: number, depth: number, low: number, high = low) => {
      const bucket = this.bucket(paint)
      const px = x + s * depth
      const pz = z + c * depth
      for (const [u, v, f] of [[l, b, low], [r, b, low], [topRight, t, high], [l, b, low], [topRight, t, high], [topLeft, t, high]] as const) {
        bucket.pos.push(px + c * u, y + v, pz - s * u)
        bucket.col.push(f, f, f)
      }
    }
    const half = w / 2
    quad('iron', 0, h, -half, half, -half, half, 0.06, 1)
    const inset = Math.min(0.12, w * 0.14, h * 0.14)
    for (const [left, right] of [[-half + inset, -inset / 2], [inset / 2, half - inset]] as const) {
      quad(role, inset, h - inset, left, right, left, right, 0.07, 0.86)
    }
    if (role === 'winLit') quad(role, -Math.min(h * 0.28, 0.37), 0, -half * 0.74, half * 0.74, -half, half, 0.012, 0.055, 0.25)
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

  /** 屋脊沿 x 的双坡顶 */
  gable(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    const a = w / 2
    const c = d / 2
    this.addGeom(role, this.rawGeom([
      -a, 0, c, a, 0, c, a, h, 0, -a, 0, c, a, h, 0, -a, h, 0,
      a, 0, -c, -a, 0, -c, -a, h, 0, a, 0, -c, -a, h, 0, a, h, 0,
      -a, 0, -c, -a, 0, c, -a, h, 0, a, 0, c, a, 0, -c, a, h, 0,
      -a, 0, -c, a, 0, -c, a, 0, c, -a, 0, -c, a, 0, c, -a, 0, c,
    ]), { x, y, z, ...opt })
  }

  /** 北高南低的单坡顶 */
  shed(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    const a = w / 2
    const c = d / 2
    this.addGeom(role, this.rawGeom([
      -a, 0, c, a, 0, c, a, h, -c, -a, 0, c, a, h, -c, -a, h, -c,
      a, 0, -c, -a, 0, -c, -a, h, -c, a, 0, -c, -a, h, -c, a, h, -c,
      -a, 0, -c, -a, 0, c, -a, h, -c, a, 0, c, a, 0, -c, a, h, -c,
      -a, 0, -c, a, 0, -c, a, 0, c, -a, 0, -c, a, 0, c, -a, 0, c,
    ]), { x, y, z, ...opt })
  }

  /** 四坡顶 */
  hip(role: string, x: number, y: number, z: number, w: number, h: number, d: number, opt: PlaceOpt = {}): void {
    this.addGeom(role, new this.T.ConeGeometry(Math.SQRT1_2, h, 4, 1), { x, y: y + h / 2, z, ry: Math.PI / 4, sx: w, sz: d, scaleAfter: true, ...opt })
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
    const b: Bucket = { pos: [], col: [], line: [] }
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
    this.owned.push(out)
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
    const m = new this.T.Mesh(s.geom, this.matOf(role))
    if (s.line) m.add(s.line)
    ;(parent ?? this.scene).add(m)
    return m
  }

  dynBox(role: string, w: number, h: number, d: number, parent: Object3D | null = null, ink = true): Mesh {
    return this.dyn(role, new this.T.BoxGeometry(w, h, d), parent, ink)
  }

  shadow(x: number, z: number, w: number, d: number, h: number): void {
    this.shadowSeeds.push({ x, z, w, d, h })
  }

  dispose(): void {
    for (const g of this.owned) g.dispose()
    for (const m of this.extraMats) m.dispose()
    for (const m of this.mats.values()) m.dispose()
    for (const t of this.textures) t.dispose()
    this.inkMat.dispose()
    this.batch.clear()
    this.groundBatch.clear()
    this.owned.length = 0
    this.extraMats.length = 0
    this.textures.length = 0
  }
}
