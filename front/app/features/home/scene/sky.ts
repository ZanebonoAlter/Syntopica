/**
 * 天空 / 日月 / 星 / 海 + 烟 / 云。昼夜驱动见 `dayNight.ts`，这里只建对象与 uniform。
 *
 * r183 适配：两段自定义 shader 末尾都加 `#include <colorspace_fragment>`——ShaderMaterial 的
 * 颜色 uniform 以线性工作空间传入，输出前要转回 sRGB，否则天和水会比原型暗一大截。
 */
import type { Mesh, MeshBasicMaterial, Points, PointsMaterial } from 'three'
import type { GeoKit } from './geometry'
import type { SkyUniforms, SmokePuff, WaterUniforms } from './dayNight'
import { CLOUD_HEX, MOON_HEX, SMOKE_HEX, STAR_HEX, SUN_HEX } from './palette'
import { lerp } from './mathx'

export interface SkyParts {
  sky: Mesh
  skyU: SkyUniforms
  sunMesh: Mesh
  sunMat: MeshBasicMaterial
  moonMesh: Mesh
  moonMat: MeshBasicMaterial
  stars: Points
  starMat: PointsMaterial
  water: Mesh
  waterU: WaterUniforms
  smoke: SmokePuff[]
}

const FOG_NEAR = 170
const FOG_FAR = 470

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

// 与天空穹顶共用的着色（天空本身与海面雾终点用同一段 GLSL，改一处两边一起变）
const SKY_COLOR = /* glsl */ `
uniform vec3 uTop, uHor, uSun, uGlow;
vec3 skyColor(vec3 d) {
  float h = clamp(d.y * 1.6 + 0.025, 0.0, 1.0);
  float horizon = 1.0 - smoothstep(0.0, 0.18, abs(d.y));
  vec3 c = mix(uHor, uTop, pow(h, 0.6)) + uHor * (horizon * 0.075);
  float s = max(dot(d, uSun), 0.0);
  float s2 = s * s;
  return c + uGlow * (pow(s, 48.0) * 0.55 + s2 * s2 * s2 * 0.22);
}`

const SKY_FRAGMENT = /* glsl */ `
${SKY_COLOR}
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
#include <colorspace_fragment>
}`

const WATER_VERTEX = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

// 海面雾终点必须是**片元所在观察方向**的天空色（含方向性辉光），否则黄昏转相机时远海会在天空下形成硬线。
// 常色塞不平海天，也不回顶点重染。
const WATER_FRAGMENT = /* glsl */ `
uniform float uTime, uFogNear, uFogFar, uFarBand;
uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunCol;
${SKY_COLOR}
varying vec3 vW;
void main() {
  vec2 p = vW.xz;
  float swell = sin(p.x * 0.09 - p.y * 0.12 - uTime * 0.5);
  float ripple = sin(p.x * 0.19 + p.y * 0.63 + swell * 1.9 + uTime * 0.75);
  float shore = max(abs(p.x - 40.0) - 220.0, max(p.y - 17.0 + swell * 2.0, -342.0 - p.y));
  float shelf = 1.0 - smoothstep(1.0, 33.0, shore);
  vec3 delta = cameraPosition - vW;
  float dist = length(delta);
  // Restrain the bright shelf around the island at far zoom, not the outer water that joins the haze.
  float farCoast = uFarBand * smoothstep(0.08, 0.22, uDeep.g) * (1.0 - smoothstep(475.0, 640.0, dist));
  vec3 col = mix(uDeep, uShallow, 0.19 + shelf * 0.67 * (1.0 - 0.9 * farCoast) + ripple * 0.024 + swell * 0.044);
  vec3 nrm = normalize(vec3(ripple * 0.022, 1.0, swell * 0.044));
  vec3 v = delta / dist;
  float grazing = 1.0 - max(dot(v, nrm), 0.0);
  col = mix(col, uSky, grazing * grazing * grazing * 0.45);
  float spec = pow(max(dot(reflect(-v, nrm), uSunDir), 0.0), 90.0);
  col = (col + uSunCol * spec * 0.9) * (1.0 - 0.18 * farCoast);
  // 雾终点 = 同一观察方向的天空色（天空 uniform 与天空穹顶共用同一批对象）
  col = mix(col, skyColor(-v), smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(col, 1.0);
#include <colorspace_fragment>
}`

function buildCloudSheets(k: GeoKit, mat: MeshBasicMaterial): void {
  const pos: number[] = []
  const col: number[] = []
  for (let i = 0; i < 9; i++) {
    const scale = 5 + k.rnd() * 4
    // 保留每朵云的取样次数，后续船只和车流仍拿同一段随机序列。
    const lobes = Array.from({ length: 5 }, (_, j) => ({
      x: (j - 2) * 0.39 + (k.rnd() - 0.5) * 0.2,
      width: 0.26 + k.rnd() * 0.21,
      rise: 0.28 + k.rnd() * 0.72,
      drop: 0.19 + k.rnd() * 0.36,
      shift: (k.rnd() - 0.5) * 0.34,
      deckle: (k.rnd() - 0.5) * 0.16,
    }))
    const angle = (i - 4) * 0.35 + (k.rnd() - 0.5) * 0.18
    const bank = i % 3 === 1
    const cy = (bank ? 24 : 65) + k.rnd() * (bank ? 17 : 38)
    const radius = (bank ? 580 : 310) + k.rnd() * 130
    const cx = 38 + Math.sin(angle) * radius
    const cz = -70 - Math.cos(angle) * radius
    const across = (x: number, y: number) => {
      const dx = x * scale * (bank ? 13 : 3.6 + (i % 3) * 0.75)
      return [cx + dx * Math.cos(angle), cy + y * scale * (bank ? 0.82 : 1), cz + dx * Math.sin(angle) + y * scale * 0.42]
    }
    const rows = Array.from({ length: 23 }, (_, j) => {
      const x = j / 11 - 1
      const taper = 1 - x * x
      const profile = (top: boolean) => Math.max(...lobes.map((lobe) => {
        const u = (x - lobe.x - (top ? 0 : lobe.shift)) / lobe.width
        return Math.sqrt(Math.max(0, 1 - u * u)) * (top ? lobe.rise : lobe.drop) + lobe.deckle
      }))
      return [across(x, taper * profile(false) * -0.55), across(x, 0), across(x, taper * profile(true) * 1.4)]
    })
    const push = (p: number[], light: number) => {
      pos.push(...p)
      col.push(light, light, light)
    }
    for (let j = 1; j < rows.length; j++) {
      for (let band = 0; band < 2; band++) {
        const a = rows[j - 1]!
        const b = rows[j]!
        const light0 = band === 0 ? 0.79 : 0.94
        const light1 = band === 0 ? 0.94 : 1
        if (j < rows.length - 1) {
          push(a[band]!, light0)
          push(b[band]!, light0)
          push(b[band + 1]!, light1)
        }
        if (j > 1) {
          push(a[band]!, light0)
          push(b[band + 1]!, light1)
          push(a[band + 1]!, light1)
        }
      }
    }
  }
  const geo = k.rawGeom(pos)
  geo.setAttribute('color', new k.T.Float32BufferAttribute(col, 3))
  const mesh = new k.T.Mesh(k.ownGeometry(geo), mat)
  mesh.matrixAutoUpdate = false
  k.scene.add(mesh)
}

export function buildSky(k: GeoKit, farBand: WaterUniforms['uFarBand']): SkyParts {
  const T = k.T
  const scene = k.scene
  const color = (hex: string) => new T.Color(hex)

  const skyU: SkyUniforms = {
    uTop: { value: new T.Color() },
    uHor: { value: new T.Color() },
    uSun: { value: new T.Vector3(0, 1, 0) },
    uGlow: { value: new T.Color() },
  }
  const sky = new T.Mesh(
    k.ownGeometry(new T.SphereGeometry(1200, 32, 16)),
    k.own(new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: skyU, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT })),
  )
  sky.renderOrder = -10
  scene.add(sky)

  const sunMat = k.own(new T.MeshBasicMaterial({ color: SUN_HEX, fog: false }))
  const sunMesh = new T.Mesh(k.ownGeometry(new T.CircleGeometry(30, 32)), sunMat)
  scene.add(sunMesh)
  const moonMat = k.own(new T.MeshBasicMaterial({ color: MOON_HEX, fog: false, transparent: true, opacity: 0, depthWrite: false }))
  const moonMesh = new T.Mesh(k.ownGeometry(new T.CircleGeometry(22, 32)), moonMat)
  scene.add(moonMesh)

  const starPos: number[] = []
  for (let i = 0; i < 900; i++) {
    const u = k.rnd() * Math.PI * 2
    const v = Math.acos(lerp(0.0, 0.62, k.rnd() ** 1.6))
    starPos.push(Math.cos(u) * Math.sin(v) * 1100, Math.cos(v) * 1100, Math.sin(u) * Math.sin(v) * 1100)
  }
  const starGeo = new T.BufferGeometry()
  starGeo.setAttribute('position', new T.Float32BufferAttribute(starPos, 3))
  const starMat = k.own(new T.PointsMaterial({ color: STAR_HEX, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }))
  const stars = new T.Points(k.ownGeometry(starGeo), starMat)
  stars.renderOrder = -9
  scene.add(stars)

  const waterU: WaterUniforms = {
    uTime: { value: 0 },
    uDeep: { value: new T.Color() },
    uShallow: { value: new T.Color() },
    uSky: { value: new T.Color() },
    uSunDir: { value: new T.Vector3(0, 1, 0) },
    uSunCol: { value: new T.Color() },
    // 天空 uniform 与天空穹顶共用同一批对象：海面雾终点算的是同一套天空色
    uTop: skyU.uTop,
    uHor: skyU.uHor,
    uSun: skyU.uSun,
    uGlow: skyU.uGlow,
    uFogNear: { value: FOG_NEAR },
    uFogFar: { value: FOG_FAR },
    uFarBand: farBand,
  }
  const water = new T.Mesh(
    k.ownGeometry(new T.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2)),
    k.own(new T.ShaderMaterial({ uniforms: waterU, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, fog: false })),
  )
  water.position.set(40, 0, -30)
  scene.add(water)

  const smoke: SmokePuff[] = [] // ④ 烟囱的烟
  const smokeGeo = k.ownGeometry(new T.IcosahedronGeometry(1, 0))
  for (let i = 0; i < 7; i++) {
    const mat = k.own(new T.MeshBasicMaterial({ color: SMOKE_HEX, transparent: true, opacity: 0.5, depthWrite: false }))
    k.bindStationBody(mat, 4)
    const m = new T.Mesh(smokeGeo, mat)
    scene.add(m)
    smoke.push({ m, mat, ph: i / 7 })
  }

  const cloudMat = k.own(new T.MeshBasicMaterial({
    color: CLOUD_HEX, vertexColors: true, fog: false, transparent: true, opacity: 0.9,
    side: T.DoubleSide, forceSinglePass: true, depthWrite: false,
  }))
  k.reg.push({ m: cloudMat, base: color(CLOUD_HEX), kind: 'cloud' })
  buildCloudSheets(k, cloudMat)
  return { sky, skyU, sunMesh, sunMat, moonMesh, moonMat, stars, starMat, water, waterU, smoke }
}
