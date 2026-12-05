/**
 * 天空 / 日月 / 星 / 海 + 烟 / 云。昼夜驱动见 `dayNight.ts`，这里只建对象与 uniform。
 *
 * r183 适配：两段自定义 shader 末尾都加 `#include <colorspace_fragment>`——ShaderMaterial 的
 * 颜色 uniform 以线性工作空间传入，输出前要转回 sRGB，否则天和水会比原型暗一大截。
 */
import type { Mesh, MeshBasicMaterial, Points, PointsMaterial } from 'three'
import { positionOf } from './geometry'
import type { GeoKit, Bucket } from './geometry'
import type { MatReg, SkyUniforms, SmokePuff, WaterUniforms } from './dayNight'
import { CLOUD_HEX, MOON_HEX, STAR_HEX, SUN_HEX } from './palette'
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
  clouds: Mesh[]
}

const FOG_NEAR = 170
const FOG_FAR = 470

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop, uHor, uSun, uGlow;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y * 1.5 + 0.06, 0.0, 1.0);
  vec3 c = mix(uHor, uTop, pow(h, 0.6));
  float s = max(dot(d, uSun), 0.0);
  c += uGlow * (pow(s, 48.0) * 0.55 + pow(s, 6.0) * 0.22);
  gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}`

const WATER_VERTEX = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const WATER_FRAGMENT = /* glsl */ `
uniform float uTime, uFogNear, uFogFar;
uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunCol, uFog;
varying vec3 vW;
void main() {
  vec2 p = vW.xz;
  float w1 = sin(p.x * 0.31 + uTime * 0.8) + sin(p.y * 0.37 - uTime * 0.6) + sin((p.x + p.y) * 0.17 + uTime * 0.45) + sin((p.x - p.y * 1.3) * 0.23 + uTime * 0.7);
  float n = w1 / 4.0;
  vec3 col = mix(uDeep, uShallow, clamp(0.5 + n * 0.26, 0.0, 1.0));
  col = mix(col, uShallow * 1.08, smoothstep(14.0, 24.0, vW.z) * 0.7);
  vec3 nrm = normalize(vec3(n * 0.10, 1.0, w1 * 0.035));
  vec3 v = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(v, nrm), 0.0), 3.0);
  col = mix(col, uSky, fres * 0.55);
  float spec = pow(max(dot(reflect(-v, nrm), uSunDir), 0.0), 90.0);
  col += uSunCol * spec * 0.9;
  col = mix(col, uFog, smoothstep(uFogNear, uFogFar, length(cameraPosition - vW)));
  gl_FragColor = vec4(col, 1.0);
#include <colorspace_fragment>
}`

export function buildSky(k: GeoKit): SkyParts {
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
    uFog: { value: new T.Color() },
    uFogNear: { value: FOG_NEAR },
    uFogFar: { value: FOG_FAR },
  }
  const water = new T.Mesh(
    k.ownGeometry(new T.PlaneGeometry(1500, 1000, 1, 1).rotateX(-Math.PI / 2)),
    k.own(new T.ShaderMaterial({ uniforms: waterU, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, fog: false })),
  )
  water.position.set(40, 0, 300)
  scene.add(water)

  const smoke: SmokePuff[] = [] // ④ 烟囱的烟
  const smokeGeo = k.ownGeometry(new T.IcosahedronGeometry(1, 0))
  for (let i = 0; i < 7; i++) {
    const mat = k.own(new T.MeshBasicMaterial({ color: '#e9e4da', transparent: true, opacity: 0.5, depthWrite: false }))
    const m = new T.Mesh(smokeGeo, mat)
    scene.add(m)
    smoke.push({ m, mat, ph: i / 7 })
  }

  // 云：不分面（底面会发黑），材质不开顶点色，走 cloud 角色
  const cloudMat = k.own(new T.MeshBasicMaterial({ color: CLOUD_HEX, fog: false, transparent: true, opacity: 0.9 }))
  const cloudReg: MatReg = { m: cloudMat, base: color(CLOUD_HEX), kind: 'cloud' }
  const clouds: Mesh[] = []
  const bucket: Bucket = { pos: [], col: [], line: [] }
  const ident = new T.Quaternion()
  for (let i = 0; i < 9; i++) {
    const s = 5 + k.rnd() * 4
    bucket.pos.length = 0
    bucket.col.length = 0
    for (let q = 0; q < 5; q++) {
      const g = new T.BoxGeometry((2.6 + k.rnd() * 2.6) * s, (0.9 + k.rnd() * 0.8) * s, (1.8 + k.rnd() * 1.6) * s).toNonIndexed()
      g.applyMatrix4(new T.Matrix4().compose(new T.Vector3((q - 2) * 2.2 * s + k.rnd() * s, k.rnd() * 0.6 * s, k.rnd() * s * 1.2), ident, new T.Vector3(1, 1, 1)))
      const pos = positionOf(g)
      for (let j = 0; j + 2 < pos.count; j += 3) {
        k.pushGroundTri(
          bucket,
          pos.getX(j), pos.getY(j), pos.getZ(j),
          pos.getX(j + 1), pos.getY(j + 1), pos.getZ(j + 1),
          pos.getX(j + 2), pos.getY(j + 2), pos.getZ(j + 2),
        )
      }
      g.dispose()
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(bucket.pos, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(bucket.col, 3))
    const m = new T.Mesh(k.ownGeometry(geo), cloudMat)
    m.position.set(-300 + i * 78 + k.rnd() * 30, 100 + k.rnd() * 36, -250 - k.rnd() * 140)
    scene.add(m)
    clouds.push(m)
  }
  k.reg.push(cloudReg)
  return { sky, skyU, sunMesh, sunMat, moonMesh, moonMat, stars, starMat, water, waterU, smoke, clouds }
}
