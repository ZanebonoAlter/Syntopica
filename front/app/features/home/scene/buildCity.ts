/**
 * 组装整座城：建站（同时切出各站包围盒与顶部锚点）→ 城市肌理 → 静态批次落地 → 天空 → 动态体。
 *
 * rnd 是一条固定种子的共享序列，各段必须按原型顺序调用（站体 → 肌理 → 星 / 云 → 车船），
 * 顺序一变城市就换了一张脸（窗灯 / 树种 / 货箱色全变）。
 *
 * 相机：PerspectiveCamera 绕 `orbit` 自由旋转 / 缩放 / 平移，无固定变焦档、无面包屑。
 */
import type { Box3, PerspectiveCamera, Scene, Vector3 } from 'three'
import { GeoKit } from './geometry'
import type { ProjectedAnchor, ThreeModule } from './types'
import { STATION_DEFS } from './stations'
import type { StationDef, StationId, StationPoints } from './stations'
import { emptyStationPoints } from './stations'
import { height } from './terrain'
import { buildCityTexture } from './city'
import { flushKit } from './flush'
import { station01, station02, station03, station04, station05 } from './stationsHarbor'
import type { TagLineParts } from './stationsHarbor'
import { station06 } from './stationTower'
import type { TowerParts } from './stationTower'
import { station07 } from './stationHall'
import type { HallParts } from './stationHall'
import { station08, station09, station10 } from './stationsTown'
import type { DiscoveryParts, ReaderParts } from './stationsTown'
import { buildSky } from './sky'
import type { SkyParts } from './sky'
import { createDynamics } from './movers'
import type { Dynamics } from './movers'
import { animateDynamics } from './animate'
import { applyHour } from './dayNight'
import type { DayNightCtx, HourSample } from './dayNight'
import { INK_NIGHT_HEX, COOL_HEX, WARM_HEX } from './palette'
import { createOrbit, fovForAspect, orbitPosition, stepOrbit } from './cameraRig'
import type { OrbitState } from './cameraRig'

/** 锚点被前排站体挡住时最多抬这么高（步长 3） */
const ANCHOR_LIFT_MAX = 18
const ANCHOR_LIFT_STEP = 3
const FOG_HEX = '#d8e6ee'
const FOG_NEAR = 170
const FOG_FAR = 470

export interface StationNode {
  def: StationDef
  /** 拾取包围盒：站体静态几何的 AABB */
  box: Box3
  /** 拾取半径内的最高点，锚点贴在它上方 0.4 */
  topY: number
  anchor: Vector3
  roofAnchor: Vector3
  fallbackAnchor: Vector3
  lift: number
}

export interface CityModel {
  readonly T: ThreeModule
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly orbit: OrbitState
  readonly stations: readonly StationNode[]
  readonly dayNight: DayNightCtx
  readonly dynamics: Dynamics
  /** 竖屏用更宽视野；resize 时按舞台宽高比调用 */
  setAspect(aspect: number): void
  updateCamera(dt: number): void
  animate(dt: number): void
  applyHour(hour: number): HourSample
  /** 把 10 站锚点投到舞台 CSS 像素坐标（宽高用画布 CSS 尺寸，不是缓冲尺寸） */
  projectStations(width: number, height: number): StationPoints
  /** 鼠标射线 × 10 站包围盒，取最近命中；NDC 分量范围 [-1, 1] */
  pickStation(ndcX: number, ndcY: number): StationId | null
  dispose(): void
}

interface StationBounds {
  box: Box3
  topY: number
}

/** 在建站前后切 BATCH，得到该站真实包围盒（拾取命中区）与主建筑顶高（锚点）。 */
function captureStation(T: ThreeModule, k: GeoKit, def: StationDef, build: () => void): StationBounds {
  const marks = k.marks()
  build()
  const v = k.verticesSince(marks)
  const bb = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, topY: -Infinity }
  const r2 = def.pickRadius * def.pickRadius
  for (let i = 0; i + 2 < v.length; i += 3) {
    const x = v[i]!
    const y = v[i + 1]!
    const z = v[i + 2]!
    if (x < bb.minX) bb.minX = x
    if (x > bb.maxX) bb.maxX = x
    if (y < bb.minY) bb.minY = y
    if (y > bb.maxY) bb.maxY = y
    if (z < bb.minZ) bb.minZ = z
    if (z > bb.maxZ) bb.maxZ = z
    const dx = x - def.x
    const dz = z - def.z
    if (dx * dx + dz * dz <= r2 && y > bb.topY) bb.topY = y
  }
  const box = new T.Box3(new T.Vector3(bb.minX, bb.minY, bb.minZ), new T.Vector3(bb.maxX, bb.maxY, bb.maxZ))
  return { box, topY: bb.topY }
}

export function buildCity(T: ThreeModule, scene: Scene, initialHour: number): CityModel {
  const k = new GeoKit(T, scene)
  const fog = new T.Fog(FOG_HEX, FOG_NEAR, FOG_FAR)
  scene.fog = fog
  const camera = new T.PerspectiveCamera(fovForAspect(1), 1, 5, 2600)
  const orbit = createOrbit()

  let lighthouse!: Vector3
  let tagLine!: TagLineParts
  let tower!: TowerParts
  let hall!: HallParts
  let discovery!: DiscoveryParts
  let reader!: ReaderParts
  const builders: Record<StationId, () => void> = {
    1: () => { lighthouse = station01(k).lighthouse },
    2: () => station02(k),
    3: () => { tagLine = station03(k) },
    4: () => station04(k),
    5: () => station05(k),
    6: () => { tower = station06(k) },
    7: () => { hall = station07(k) },
    8: () => station08(k),
    9: () => { discovery = station09(k) },
    10: () => { reader = station10(k) },
  }
  const stations: StationNode[] = []
  for (const def of STATION_DEFS) {
    const b = captureStation(T, k, def, builders[def.id])
    const fallbackY = b.box.min.y + (b.topY - b.box.min.y) * 0.4
    stations.push({
      def, box: b.box, topY: b.topY, lift: 0,
      anchor: new T.Vector3(def.x, b.topY + 0.4, def.z),
      roofAnchor: new T.Vector3(def.x, b.topY + 0.4, def.z),
      fallbackAnchor: new T.Vector3(def.x, fallbackY, def.z),
    })
  }
  buildCityTexture(k, lighthouse)
  const flushed = flushKit(k, height)
  const skyParts: SkyParts = buildSky(k)
  const dynamics = createDynamics(k, { lighthouse, tagLine, tower, hall, discovery, reader, smoke: skyParts.smoke, clouds: [] })

  const scratch: DayNightCtx['scratch'] = {
    c1: new T.Color(),
    c2: new T.Color(),
    tint: new T.Color(),
    sunDir: new T.Vector3(),
    moonDir: new T.Vector3(),
  }
  const dayNight: DayNightCtx = {
    T,
    camera,
    fog,
    reg: k.reg,
    shadows: flushed.shadows,
    smoke: skyParts.smoke,
    glowMat: flushed.glowMat,
    beamMat: dynamics.beamMat,
    shadowMat: flushed.shadowMat,
    skyU: skyParts.skyU,
    waterU: skyParts.waterU,
    sunMesh: skyParts.sunMesh,
    sunMat: skyParts.sunMat,
    moonMesh: skyParts.moonMesh,
    moonMat: skyParts.moonMat,
    stars: skyParts.stars,
    starMat: skyParts.starMat,
    warm: new T.Color(WARM_HEX),
    cool: new T.Color(COOL_HEX),
    inkNight: new T.Color(INK_NIGHT_HEX),
    scratch,
    night: 0,
    tint: scratch.tint,
  }

  const ray = new T.Ray()
  const raycaster = new T.Raycaster()
  const ndc = new T.Vector2()
  const hit = new T.Vector3()
  const tmp = new T.Vector3()
  const frustum = new T.Frustum()
  const projScreen = new T.Matrix4()

  /** 锚点可见性：被前排站体挡住时抬高锚点（被挡的 ⑨/⑩ 也要能出徽章） */
  function visibleFrom(pt: Vector3, self: StationNode): boolean {
    ray.origin.copy(camera.position)
    ray.direction.copy(pt).sub(camera.position)
    const dist = ray.direction.length()
    ray.direction.divideScalar(dist)
    for (const s of stations) {
      if (s === self) continue
      const h = ray.intersectBox(s.box, hit)
      if (h && h.distanceTo(camera.position) < dist - 0.5) return false
    }
    return true
  }

  function updateAnchor(s: StationNode): void {
    const base = s.topY + 0.4
    let lift = 0
    for (; lift <= ANCHOR_LIFT_MAX; lift += ANCHOR_LIFT_STEP) {
      s.anchor.set(s.def.x, base + lift, s.def.z)
      if (visibleFrom(s.anchor, s)) break
    }
    s.lift = Math.min(lift, ANCHOR_LIFT_MAX)
  }

  function projectAnchor(anchor: Vector3, width: number, height: number): ProjectedAnchor {
    tmp.copy(anchor).project(camera)
    return {
      x: (tmp.x * 0.5 + 0.5) * width,
      y: (-tmp.y * 0.5 + 0.5) * height,
      inFrustum: frustum.containsPoint(anchor),
    }
  }

  const model: CityModel = {
    T,
    scene,
    camera,
    orbit,
    stations,
    dayNight,
    dynamics,

    setAspect(aspect) {
      camera.aspect = aspect
      camera.fov = fovForAspect(aspect)
      camera.updateProjectionMatrix()
    },

    updateCamera(dt) {
      stepOrbit(orbit, dt)
      const p = orbitPosition(orbit)
      camera.position.set(p.x, p.y, p.z)
      camera.lookAt(orbit.target.x, orbit.target.y, orbit.target.z)
      camera.updateMatrixWorld()
      skyParts.sky.position.copy(camera.position)
      skyParts.stars.position.copy(camera.position)
    },

    animate(dt) {
      animateDynamics(dynamics, dt, dayNight.night, dayNight.tint)
      skyParts.waterU.uTime.value = dynamics.anim
    },

    applyHour(hour) {
      return applyHour(dayNight, hour)
    },

    projectStations(width, height) {
      const out = emptyStationPoints()
      for (const s of stations) updateAnchor(s)
      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(projScreen)
      for (const s of stations) {
        out[s.def.id] = {
          ...projectAnchor(s.anchor, width, height),
          roof: projectAnchor(s.roofAnchor, width, height),
          fallback: projectAnchor(s.fallbackAnchor, width, height),
        }
      }
      return out
    },

    pickStation(ndcX, ndcY) {
      ndc.set(ndcX, ndcY)
      raycaster.setFromCamera(ndc, camera)
      let best: StationId | null = null
      let bestD = Infinity
      for (const s of stations) {
        const h = raycaster.ray.intersectBox(s.box, hit)
        if (!h) continue
        const d = h.distanceTo(camera.position)
        if (d < bestD) {
          bestD = d
          best = s.def.id
        }
      }
      return best
    },

    dispose() {
      type Disposable = { geometry?: { dispose(): void }, material?: { map?: { dispose(): void } | null, dispose(): void } | { map?: { dispose(): void } | null, dispose(): void }[] }
      scene.traverse((obj) => {
        const o = obj as Disposable
        o.geometry?.dispose()
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
        for (const m of mats) {
          m.map?.dispose()
          m.dispose()
        }
      })
      scene.clear()
    },
  }
  model.applyHour(initialHour)
  return model
}
