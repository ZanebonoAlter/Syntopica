/**
 * 昼夜系统：三张关键帧表（小时 → 值，线性插值）是氛围的唯一真源——改氛围只改这三张表。
 *
 * 表里的数值按 sRGB 分量书写（与原型 r149 的「写什么显示什么」一致）。`sampleHour` 是纯函数，
 * 返回 sRGB 分量；`applyHour` 再把它们以 sRGB 身份交给 three 的 `Color`（r152+ 的
 * ColorManagement 默认把 `setRGB(…, SRGBColorSpace)` / `new Color(hex)` 转到线性工作空间，
 * 输出时再转回），保证每一档乘色（底色 × 全局 tint × 分面系数）的结果和原型一致。
 */
import type { Color, Fog, IUniform, Material, Mesh, MeshBasicMaterial, PerspectiveCamera, Points, PointsMaterial, Vector3 } from 'three'
import type { MatKind } from './palette'
import * as HEX from './palette'
import { clamp, lerp, smoothstep } from './mathx'
import type { Rgb, ThreeModule, Vec3 } from './types'

/** 关键帧行：`[小时, 值…]`；三个连续数字是一组 RGB，字符串是 `#rrggbb`。 */
export type KeyRow = readonly [hour: number, ...values: Array<number | string>]

/** 天顶 / 地平线 */
export const SKY: readonly KeyRow[] = [
  [0.0, '#0a1226', '#1b2944'],
  [4.6, '#0d1730', '#27344f'],
  [5.9, '#2b3760', '#e58d5c'],
  [7.0, '#6f9ac4', '#f3c89b'],
  [9.0, '#7fb0d8', '#dfe9ee'],
  [12.0, '#6fa8d6', '#d8e6ee'],
  [15.6, '#7aa8cf', '#e9dfc6'],
  [17.6, '#6280b2', '#f2a566'],
  [18.7, '#3c4c7c', '#e2724b'],
  [19.7, '#1b2549', '#5b4b6c'],
  [21.0, '#0c1530', '#1e2a48'],
  [24.0, '#0a1226', '#1b2944'],
]
/** 全局乘色（夜间整体压暗、黄昏偏暖） */
export const TINT: readonly KeyRow[] = [
  [0.0, 0.25, 0.32, 0.54],
  [4.6, 0.27, 0.34, 0.56],
  [5.9, 0.58, 0.48, 0.55],
  [7.0, 0.87, 0.80, 0.76],
  [9.0, 0.98, 0.96, 0.93],
  [12.0, 1, 1, 1],
  [15.6, 1.0, 0.97, 0.92],
  [17.6, 1.0, 0.85, 0.70],
  [18.7, 0.84, 0.62, 0.56],
  [19.7, 0.48, 0.45, 0.64],
  [21.0, 0.27, 0.34, 0.56],
  [24.0, 0.25, 0.32, 0.54],
]
/** 深水 / 浅水 */
export const WATER: readonly KeyRow[] = [
  [0.0, '#0d1c30', '#1a3048'],
  [4.6, '#0f2036', '#1d3550'],
  [5.9, '#2a3d55', '#6a6c78'],
  [7.0, '#4d7486', '#93a9a6'],
  [9.0, '#5f8f98', '#a6c0bd'],
  [12.0, '#5d8d97', '#a9c4c0'],
  [15.6, '#618d94', '#b3bfb0'],
  [17.6, '#5b7f8c', '#c59a78'],
  [18.7, '#4a5b78', '#b8715a'],
  [19.7, '#2a3558', '#5a5068'],
  [21.0, '#101f36', '#1d3249'],
  [24.0, '#0d1c30', '#1a3048'],
]

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16)
  if (!Number.isFinite(n) || hex.length !== 7) throw new Error(`[home-scene] 非法颜色 ${hex}`)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

function lerpRgb(a: Rgb, b: Rgb, k: number): Rgb {
  return { r: lerp(a.r, b.r, k), g: lerp(a.g, b.g, k), b: lerp(a.b, b.b, k) }
}

function num(v: number | string | undefined): number {
  if (typeof v !== 'number') throw new Error('[home-scene] 关键帧 RGB 分量必须是数字')
  return v
}

export function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24
}

/** 在关键帧表里找到 `hour` 所在的段并线性插值；返回顺序与表里值的顺序一致。 */
export function sampleKeys(keys: readonly KeyRow[], hour: number): Rgb[] {
  const t = wrapHour(hour)
  let i = 0
  while (i < keys.length - 2 && (keys[i + 1]?.[0] ?? Infinity) <= t) i++
  const a = keys[i] ?? keys[keys.length - 1]!
  const b = keys[i + 1] ?? a
  const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1)
  const out: Rgb[] = []
  let j = 1
  while (j < a.length) {
    const va = a[j]
    const vb = b[j]
    if (typeof va === 'number' && typeof vb === 'number') {
      out.push({
        r: lerp(va, vb, k),
        g: lerp(num(a[j + 1]), num(b[j + 1]), k),
        b: lerp(num(a[j + 2]), num(b[j + 2]), k),
      })
      j += 3
    } else if (typeof va === 'string' && typeof vb === 'string') {
      out.push(lerpRgb(hexToRgb(va), hexToRgb(vb), k))
      j += 1
    } else {
      throw new Error('[home-scene] 关键帧行两侧类型不一致')
    }
  }
  return out
}

/** 太阳方向：东升西落，正午偏南偏西（海的方向），影子总落在可见一侧。 */
export function sunDirection(hour: number): Vec3 {
  const a = ((wrapHour(hour) - 6) / 12) * Math.PI
  const x = Math.cos(a) - 0.32
  const y = Math.sin(a)
  const z = 0.42 * Math.sin(a) + 0.12
  const l = Math.hypot(x, y, z) || 1
  return { x: x / l, y: y / l, z: z / l }
}

/** 0 = 白天，1 = 深夜；驱动窗灯 / 路灯晕 / 灯塔光束 / 星星 / 窑火 / 霓虹。 */
export function nightFactor(sunY: number): number {
  return 1 - smoothstep(-0.10, 0.16, sunY)
}

export function moonDirection(sun: Vec3): Vec3 {
  const x = -sun.x
  const y = Math.max(0.08, -sun.y * 0.9 + 0.1)
  const z = 0.35
  const l = Math.hypot(x, y, z) || 1
  return { x: x / l, y: y / l, z: z / l }
}

export interface HourSample {
  hour: number
  /** [天顶, 地平线] */
  sky: [Rgb, Rgb]
  tint: Rgb
  /** [深水, 浅水] */
  water: [Rgb, Rgb]
  sunDir: Vec3
  moonDir: Vec3
  sunY: number
  night: number
  day: boolean
}

export function sampleHour(hour: number): HourSample {
  const sky = sampleKeys(SKY, hour)
  const tint = sampleKeys(TINT, hour)
  const water = sampleKeys(WATER, hour)
  const sunDir = sunDirection(hour)
  const sunY = sunDir.y
  const night = nightFactor(sunY)
  return {
    hour: wrapHour(hour),
    sky: [sky[0]!, sky[1]!],
    tint: tint[0]!,
    water: [water[0]!, water[1]!],
    sunDir,
    moonDir: moonDirection(sunDir),
    sunY,
    night,
    day: night < 0.5,
  }
}

/** 参与昼夜重着色的材质：`base` 是表里的原色，`kind` 决定夜里怎么变。 */
export interface MatReg {
  m: Material & { color: Color }
  base: Color
  kind: MatKind
}

export interface ShadowDef {
  x: number
  z: number
  w: number
  d: number
  h: number
  /** 建影时采样到的地面高度，免得每帧再算 height() */
  groundY: number
  m: Mesh
}

export interface SmokePuff {
  m: Mesh
  mat: MeshBasicMaterial
  ph: number
}

export interface SkyUniforms extends Record<string, IUniform> {
  uTop: IUniform<Color>
  uHor: IUniform<Color>
  uSun: IUniform<Vector3>
  uGlow: IUniform<Color>
}

export interface WaterUniforms extends Record<string, IUniform> {
  uTime: IUniform<number>
  uDeep: IUniform<Color>
  uShallow: IUniform<Color>
  uSky: IUniform<Color>
  uSunDir: IUniform<Vector3>
  uSunCol: IUniform<Color>
  uFog: IUniform<Color>
  uFogNear: IUniform<number>
  uFogFar: IUniform<number>
}

interface Scratch {
  c1: Color
  c2: Color
  tint: Color
  sunDir: Vector3
  moonDir: Vector3
}

/** 建场景时一次装好的昼夜上下文；`applyHour` 只改它，不读时钟、不读全局。 */
export interface DayNightCtx {
  T: ThreeModule
  camera: PerspectiveCamera
  fog: Fog
  reg: MatReg[]
  shadows: ShadowDef[]
  smoke: SmokePuff[]
  glowMat: MeshBasicMaterial
  beamMat: MeshBasicMaterial
  shadowMat: MeshBasicMaterial
  skyU: SkyUniforms
  waterU: WaterUniforms
  sunMesh: Mesh
  sunMat: MeshBasicMaterial
  moonMesh: Mesh
  moonMat: MeshBasicMaterial
  stars: Points
  starMat: PointsMaterial
  warm: Color
  cool: Color
  inkNight: Color
  scratch: Scratch
  /** 最近一次采样的夜间程度，动效（ping 环亮度等）读它 */
  night: number
  /** 最近一次采样的全局乘色（线性工作空间），与 `scratch.tint` 是同一实例，动效里给 ping 环 / 航空灯乘色用 */
  tint: Color
}

/** 把 `hour` 的天色 / 水色 / 全局乘色 / 日月星 / 材质 / 落地影全部套到场景上。 */
export function applyHour(ctx: DayNightCtx, hour: number): HourSample {
  const { T, camera, scratch: sc, skyU, waterU, fog } = ctx
  const S = T.SRGBColorSpace
  const s = sampleHour(hour)
  const { sunY, night, day } = s

  skyU.uTop.value.setRGB(s.sky[0].r, s.sky[0].g, s.sky[0].b, S)
  skyU.uHor.value.setRGB(s.sky[1].r, s.sky[1].g, s.sky[1].b, S)
  sc.tint.setRGB(s.tint.r, s.tint.g, s.tint.b, S)
  waterU.uDeep.value.setRGB(s.water[0].r, s.water[0].g, s.water[0].b, S)
  waterU.uShallow.value.setRGB(s.water[1].r, s.water[1].g, s.water[1].b, S)

  sc.sunDir.set(s.sunDir.x, s.sunDir.y, s.sunDir.z)
  sc.moonDir.set(s.moonDir.x, s.moonDir.y, s.moonDir.z)
  skyU.uSun.value.copy(day ? sc.sunDir : sc.moonDir)
  if (day) {
    skyU.uGlow.value.copy(sc.c1.copy(ctx.warm).multiplyScalar(1 - smoothstep(0.0, 0.5, sunY)))
  } else {
    skyU.uGlow.value.copy(sc.c1.copy(ctx.cool).multiplyScalar(0.35 * night))
  }
  waterU.uSunDir.value.copy(skyU.uSun.value)
  waterU.uSunCol.value.copy(day ? ctx.warm : ctx.cool).multiplyScalar(day ? 0.9 * (1 - night * 0.7) : 0.5 * night)
  waterU.uSky.value.setRGB(s.sky[1].r, s.sky[1].g, s.sky[1].b, S).lerp(sc.c2.setRGB(s.sky[0].r, s.sky[0].g, s.sky[0].b, S), 0.4)
  waterU.uFog.value.setRGB(s.sky[1].r, s.sky[1].g, s.sky[1].b, S)
  fog.color.setRGB(s.sky[1].r, s.sky[1].g, s.sky[1].b, S).lerp(sc.c2.setRGB(s.sky[0].r, s.sky[0].g, s.sky[0].b, S), 0.18)

  ctx.sunMesh.position.copy(camera.position).addScaledVector(sc.sunDir, 1000)
  ctx.sunMesh.lookAt(camera.position)
  ctx.sunMat.color.copy(ctx.warm).lerp(sc.c1.set(HEX.SUN_HIGH_HEX), smoothstep(0.05, 0.5, sunY))
  ctx.sunMesh.visible = sunY > -0.14
  ctx.moonMesh.position.copy(camera.position).addScaledVector(sc.moonDir, 1000)
  ctx.moonMesh.lookAt(camera.position)
  ctx.moonMat.opacity = night
  ctx.starMat.opacity = smoothstep(0.55, 0.95, night) * 0.9
  ctx.stars.position.copy(camera.position)

  const tint = sc.tint
  for (const e of ctx.reg) {
    switch (e.kind) {
      case 'base':
        e.m.color.copy(e.base).multiply(tint)
        break
      case 'win':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.copy(ctx.warm).multiplyScalar(0.34), night * 0.75)
        break
      case 'winLit':
        e.m.color.copy(e.base).multiply(tint).lerp(ctx.warm, night * 0.92)
        break
      case 'screen':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.set(HEX.SCREEN_GLOW_HEX), night * 0.9)
        break
      case 'lamp':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.set(HEX.GLOW_HEX), night)
        break
      case 'ember':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.set(HEX.EMBER_GLOW_HEX), night * 0.92)
        break
      case 'neon':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.set(HEX.NEON_GLOW_HEX), night * 0.92)
        break
      case 'flow':
        e.m.color.copy(e.base).multiply(tint).lerp(e.base, night * 0.4)
        break
      case 'lane':
        // 泳道牌夜里也要读得出三档，所以向原色提亮得更多
        e.m.color.copy(e.base).multiply(tint).lerp(e.base, night * 0.75)
        break
      case 'ink':
        e.m.color.copy(e.base).multiply(tint).lerp(ctx.inkNight, night * 0.35)
        e.m.opacity = lerp(0.72, 0.5, night)
        break
      case 'cloud':
        e.m.color.copy(e.base).multiply(tint).lerp(sc.c1.set(HEX.CLOUD_NIGHT_HEX), night * 0.75)
        break
    }
  }
  for (const p of ctx.smoke) {
    p.mat.color.copy(sc.c1.set(HEX.SMOKE_HEX)).multiply(tint).lerp(sc.c2.set(HEX.SMOKE_NIGHT_HEX), night * 0.5)
  }
  ctx.glowMat.opacity = night * 0.85
  ctx.beamMat.opacity = night * 0.42
  ctx.shadowMat.opacity = lerp(0.07, 0.34, smoothstep(-0.05, 0.25, sunY))

  // 落地影：footprint 沿光线反方向平移 + 拉伸（贴片是单位平面，尺寸全靠 scale）
  const dx = day ? -s.sunDir.x : 0.45
  const dz = day ? -s.sunDir.z : 0.35
  const l = Math.hypot(dx, dz) || 1
  const k = day ? lerp(2.6, 1.0, smoothstep(0.0, 0.8, sunY)) : 0.6
  for (const sd of ctx.shadows) {
    const ex = Math.abs(dx / l) * sd.h * 0.42 * k
    const ez = Math.abs(dz / l) * sd.h * 0.42 * k
    sd.m.scale.set(sd.w + ex, sd.d + ez, 1)
    sd.m.position.set(sd.x + (Math.sign(dx) * ex) / 2, sd.groundY + 0.11, sd.z + (Math.sign(dz) * ez) / 2)
  }

  ctx.night = night
  return s
}
