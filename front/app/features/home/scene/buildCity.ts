/**
 * 组装整座城：建站（同时切出各站包围盒与顶部锚点）→ 城市肌理 → 静态批次落地 → 天空 → 动态体。
 *
 * rnd 是一条固定种子的共享序列，各段必须按原型顺序调用（站体 → 肌理 → 星 / 云 → 车船），
 * 顺序一变城市就换了一张脸（窗灯 / 树种 / 货箱色全变）。
 *
 * 相机：PerspectiveCamera 绕 `orbit` 自由旋转 / 缩放 / 平移，无固定变焦档、无面包屑。
 */
import type { Box3, Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import type { SceneStyle } from './geometry'
import { GeoKit } from './geometry'
import type { ProjectedAnchor, ThreeModule } from './types'
import { STATION_DEFS } from './stations'
import type { HaltStationId, StationDef, StationId, StationPoints } from './stations'
import { emptyStationPoints } from './stations'
import { height } from './terrain'
import { buildCityTexture } from './city'
import { flushKit } from './flush'
import { station01, station02, station03, station04, station05 } from './stationsHarbor'
import type { TagLineParts } from './stationsHarbor'
import { station06 } from './stationTower'
import type { TowerParts } from './stationTower'
import { HALL, station07 } from './stationHall'
import type { BoardBays, HallParts } from './stationHall'
import { station08, station09, station10 } from './stationsTown'
import type { DiscoveryParts, PrintParts, ReaderParts } from './stationsTown'
import { buildSky } from './sky'
import type { SkyParts } from './sky'
import { createDynamics } from './movers'
import type { Dynamics } from './movers'
import { animateDynamics } from './animate'
import { batchStationMovers } from './instanceBatches'
import { applyHour } from './dayNight'
import type { DayNightCtx, HourSample, SmokePuff } from './dayNight'
import { INK_NIGHT_HEX, COOL_HEX, SMOKE_HEX, WARM_HEX } from './palette'
import { createOrbit, fovForAspect, orbitPosition, stepOrbit } from './cameraRig'
import type { OrbitState } from './cameraRig'
import { lerp, smoothstep } from './mathx'

/** 锚点被前排站体挡住时最多抬这么高（步长 3） */
const ANCHOR_LIFT_MAX = 18
const ANCHOR_LIFT_STEP = 3
const FOG_HEX = '#d8e6ee'
const FOG_NEAR = 170
const FOG_FAR = 470
/** ⑦ 工位建造节拍：从西到东每跨延迟 0.06s，各用 0.35s smoothstep 立到 1；烟 1.5s 散开淡出。 */
const BAY_BUILD_DELAY = 0.06
const BAY_BUILD_DURATION = 0.35
const BAY_SMOKE_DURATION = 1.5
const BAY_SMOKE_COUNT = 6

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

export interface SceneAnchor {
  x: number
  y: number
  visible: boolean
  index: number
}

export interface SceneAnchors {
  bays: SceneAnchor[]
  trucks: SceneAnchor[]
  glider?: SceneAnchor
}

export interface CityModel {
  readonly anchors: SceneAnchors
  setBoardBays(boards: BoardBays): void
  pickBay(ndcX: number, ndcY: number): number | null
  pickGlider(ndcX: number, ndcY: number): boolean
  readonly T: ThreeModule
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly orbit: OrbitState
  readonly stations: readonly StationNode[]
  readonly dayNight: DayNightCtx
  readonly dynamics: Dynamics
  readonly stationGroups: ReadonlyMap<StationId, Group>
  setStyle(style: SceneStyle): void
  setStationHalt(station: HaltStationId, halted: boolean): void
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
  k.buildStation(def.id, build)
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
  let report!: PrintParts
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
    8: () => { report = station08(k) },
    9: () => { discovery = station09(k) },
    10: () => { reader = station10(k) },
  }
  const stations: StationNode[] = []
  for (const def of STATION_DEFS) {
    const b = captureStation(T, k, def, builders[def.id])
    // ⑦ 全部改为动态件，静态批的 verticesSince 不再包含厂房。
    if (def.id === 7) {
      b.box.setFromObject(hall.plinth)
      for (const bay of hall.bays) b.box.expandByObject(bay.g)
      b.topY = b.box.max.y
    }
    const fallbackY = b.box.min.y + (b.topY - b.box.min.y) * 0.4
    stations.push({
      def, box: b.box, topY: b.topY, lift: 0,
      anchor: new T.Vector3(def.x, b.topY + 0.4, def.z),
      roofAnchor: new T.Vector3(def.x, b.topY + 0.4, def.z),
      fallbackAnchor: new T.Vector3(def.x, fallbackY, def.z),
    })
  }
  buildCityTexture(k, lighthouse)
  const farBand = { value: 0 }
  const flushed = flushKit(k, height, farBand)
  const skyParts: SkyParts = buildSky(k, farBand)
  // ⑦ 建造烟：复用 ④ 烟的几何与色（不新增 role），只在首屏 0 → N 时放一次。
  const baySmoke: SmokePuff[] = []
  const baySmokeGeo = skyParts.smoke[0]!.m.geometry
  for (let i = 0; i < BAY_SMOKE_COUNT; i++) {
    const mat = k.own(new T.MeshBasicMaterial({ color: SMOKE_HEX, transparent: true, opacity: 0, depthWrite: false }))
    const m = new T.Mesh(baySmokeGeo, mat)
    m.name = 'bay-smoke'
    m.visible = false
    scene.add(m)
    baySmoke.push({ m, mat, ph: i / BAY_SMOKE_COUNT })
  }
  const dynamics = createDynamics(k, { lighthouse, tagLine, tower, hall, report, discovery, reader, smoke: skyParts.smoke, clouds: [] })

  const { sync: syncStationMovers, syncBays } = batchStationMovers(k, hall, discovery, reader)
  const { x0, bw, z, y, d, nb } = HALL
  const workshop = stations.find(s => s.def.id === 7)!
  const bayBoxes = hall.bays.map(({ cx }) => new T.Box3(
    new T.Vector3(cx - bw / 2, y, z - d / 2 - 4),
    new T.Vector3(cx + bw / 2, y + 5, z + d / 2),
  ))
  const bayAnchors: Vector3[] = []
  let bayShown = 0
  let bayKnown = false
  let baySmokePlayed = false
  let baySmokeStart: number | null = null
  const bayBuildStart: (number | null)[] = Array.from({ length: nb }, () => null)
  const gliderBox = new T.Box3()
  const gliderSize = new T.Vector3(3.2, 3.2, 3.2)
  // 不进 flushKit 烘焙的接触阴影；昼夜系统按当前基座尺寸更新投影。
  const shadow = new T.Mesh(k.ownGeometry(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), flushed.shadowMat)
  shadow.renderOrder = 3
  scene.add(shadow)
  const hallShadow = { m: shadow, x: workshop.def.x, z, w: nb * bw + 1.2, d: d + 0.8, h: 7, groundY: height(workshop.def.x, z) }
  flushed.shadows.push(hallShadow)

  const scratch: DayNightCtx['scratch'] = {
    c1: new T.Color(),
    c2: new T.Color(),
    tint: flushed.tint,
    baseTint: new T.Color(),
    horizon: new T.Color(),
    sunDir: new T.Vector3(),
    moonDir: new T.Vector3(),
  }
  const dayNight: DayNightCtx = {
    T,
    camera,
    fog,
    reg: k.reg,
    shadows: flushed.shadows,
    smoke: [...skyParts.smoke, ...baySmoke],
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
    hillLift: 0,
  }

  /**
   * 远景雾带（D9）：`r>250` 时雾密度降一档 + 岛色略提，保住「岛陆亮度高出海面 ≥ 8 级」；
   * 中景 `r≈165` 保持海天相融不变。
   * 跨带改为 240–260 的**窄带连续过渡**（分 32 档、无滞回）：逐帧过带不跳色，
   * 且只在档位真变了才写（静止时零写）。
   */
  const FAR_FOG = { near: 280, far: 900 } as const
  const FAR_BAND = { from: 240, to: 260, steps: 32 } as const
  let farStep = 0
  function syncFarBand(r: number): void {
    const step = Math.round(smoothstep(FAR_BAND.from, FAR_BAND.to, r) * FAR_BAND.steps)
    if (step === farStep) return
    farStep = step
    const t = step / FAR_BAND.steps
    fog.near = lerp(FOG_NEAR, FAR_FOG.near, t)
    fog.far = lerp(FOG_FAR, FAR_FOG.far, t)
    skyParts.waterU.uFogNear.value = fog.near
    skyParts.waterU.uFogFar.value = fog.far
    farBand.value = t
    dayNight.hillLift = t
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
      if (s === self || (s === workshop && !hall.plinth.visible)) continue
      const h = ray.intersectBox(s.box, hit)
      if (h && h.distanceTo(camera.position) < dist - 0.5) return false
    }
    return true
  }

  function updateAnchor(s: StationNode): void {
    const base = s.topY + 0.4
    let lift = 0
    for (; lift <= ANCHOR_LIFT_MAX; lift += ANCHOR_LIFT_STEP) {
      s.anchor.set(s.roofAnchor.x, base + lift, s.def.z)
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

  const world = new T.Vector3()
  let anchors: SceneAnchors = { bays: [], trucks: [] }
  let style: SceneStyle = 'B'
  let hour = initialHour
  flushed.setStyle(style)
  /** ⑦ 建造动画与首屏烟：用场景时钟 dynamics.anim 驱动，不新开定时器。 */
  function updateBays(anim: number): boolean {
    let changed = false
    for (const { index, g } of hall.bays) {
      const start = bayBuildStart[index]
      if (!g.visible || start == null) continue
      const p = Math.min(1, Math.max(0, (anim - start) / BAY_BUILD_DURATION))
      const next = Math.max(0.001, smoothstep(0, 1, p))
      if (Math.abs(g.scale.y - next) > 1e-4) {
        g.scale.y = next
        g.updateMatrix()
        changed = true
      }
      if (p >= 1) bayBuildStart[index] = null
    }
    if (baySmokeStart !== null) {
      const t = (anim - baySmokeStart) / BAY_SMOKE_DURATION
      if (t >= 1) {
        baySmokeStart = null
        baySmoke.forEach((p) => { p.m.visible = false; p.mat.opacity = 0 })
      } else if (t >= 0) {
        const cx = x0 + (bayShown * bw) / 2
        for (const [i, p] of baySmoke.entries()) {
          const spread = (i - (baySmoke.length - 1) / 2) * 1.6
          const drift = (i % 2 === 0 ? -1 : 1) * (0.8 + i * 0.15)
          p.m.position.set(cx + spread + drift * t * 2.3, y + 6 + t * 4.8, z - t * 1.4)
          p.m.scale.setScalar(0.7 + t * 2.2)
          p.mat.opacity = 0.55 * (1 - t) * smoothstep(0, 0.15, t)
          p.m.visible = true
        }
      }
    }
    return changed
  }

  const model: CityModel = {
    T,
    scene,
    camera,
    orbit,
    stations,
    dayNight,
    dynamics,
    stationGroups: flushed.stationGroups,
    get anchors() { return anchors },

    setBoardBays(boards) {
      // null：从没收到过真实板块 → 0 跨（不画空厂房，红线 4）；收到过 → 保上次（poll 失败不闪回 0）。
      if (boards === null && bayKnown) return
      const n = boards === null ? 0 : Math.min(nb, boards.length)
      const prev = bayShown
      if (boards !== null) bayKnown = true
      bayAnchors.length = n
      for (const { index, g, east, cx } of hall.bays) {
        const visible = index < n
        g.visible = visible
        if (visible) {
          bayAnchors[index] ??= new T.Vector3(cx, y + 4.2, z)
          if (index >= prev) {
            g.scale.y = 0.001
            bayBuildStart[index] = dynamics.anim + index * BAY_BUILD_DELAY
          }
        } else {
          bayBuildStart[index] = null
        }
        east.visible = index === n - 1
        // 牌数是数据：未知（null）就不画牌，不填示意值（红线 4）。
        const count = boards === null ? 0 : boards[index]?.lanes.length ?? 0
        hall.plates[index]!.forEach((m, j) => { m.visible = visible && j < count })
        hall.chutes[index]!.forEach((m, j) => { m.visible = visible && j < count })
      }
      if (n > 0 && prev === 0 && !baySmokePlayed) {
        baySmokePlayed = true
        baySmokeStart = dynamics.anim
        baySmoke.forEach((p) => { p.m.visible = true })
      }
      bayShown = n
      for (const { g } of hall.bays) g.updateMatrix()
      hall.plinth.visible = shadow.visible = n > 0
      hall.plinth.scale.x = Math.max(0.001, n / nb)
      hallShadow.w = (nb * bw + 1.2) * hall.plinth.scale.x
      hallShadow.x = hall.plinth.position.x + hallShadow.w / 2
      workshop.box.max.x = x0 + n * bw + 0.6
      workshop.roofAnchor.x = workshop.fallbackAnchor.x = x0 + n * bw / 2
      syncBays()
      syncStationMovers()
      applyHour(dayNight, hour)
    },

    pickBay(nx, ny) {
      raycaster.setFromCamera(ndc.set(nx, ny), camera)
      let nearest = Infinity
      let result: number | null = null
      for (const { index, g } of hall.bays) {
        if (!g.visible || !raycaster.ray.intersectBox(bayBoxes[index]!, hit)) continue
        const distance = hit.distanceToSquared(camera.position)
        if (distance < nearest) {
          nearest = distance
          result = index
        }
      }
      return result
    },

    pickGlider(nx, ny) {
      raycaster.setFromCamera(ndc.set(nx, ny), camera)
      gliderBox.setFromCenterAndSize(dynamics.searchBranch.cargo.getWorldPosition(world), gliderSize)
      return raycaster.ray.intersectsBox(gliderBox)
    },

    setStyle(next) {
      if (next === style) return
      style = next
      flushed.setStyle(next)
      applyHour(dayNight, hour)
    },

    setAspect(aspect) {
      camera.aspect = aspect
      camera.fov = fovForAspect(aspect)
      camera.updateProjectionMatrix()
    },

    updateCamera(dt) {
      stepOrbit(orbit, dt)
      syncFarBand(orbit.r)
      const p = orbitPosition(orbit)
      camera.position.set(p.x, p.y, p.z)
      camera.lookAt(orbit.target.x, orbit.target.y, orbit.target.z)
      camera.updateMatrixWorld()
      skyParts.sky.position.copy(camera.position)
      skyParts.stars.position.copy(camera.position)
    },

    setStationHalt(station, halted) {
      if (!k.setStationHalt(station, halted)) return
      dynamics.motion[station].halted = halted
      for (const glow of flushed.stationGlows.get(station) ?? []) glow.visible = !halted
    },

    animate(dt) {
      animateDynamics(dynamics, dt, dayNight.night, dayNight.tint)
      if (updateBays(dynamics.anim)) syncBays()
      syncStationMovers()
      skyParts.waterU.uTime.value = dynamics.anim
    },

    applyHour(nextHour) {
      hour = nextHour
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
      const project = (point: Vector3, index: number): SceneAnchor => {
        const { x, y, inFrustum } = projectAnchor(point, width, height)
        return { x, y, index, visible: inFrustum }
      }
      const projectTruck = ({ g }: { g: Group }, i: number): SceneAnchor => {
        const anchor = project(g.getWorldPosition(world), i)
        // 停机时货车整组隐藏：锚点跟着不可见，气泡不会悬在空位。
        return { ...anchor, visible: anchor.visible && g.visible }
      }
      anchors = {
        bays: bayAnchors.map(project),
        trucks: dynamics.trucks.map(projectTruck),
        glider: project(dynamics.searchBranch.cargo.getWorldPosition(world), 0),
      }
      return out
    },

    pickStation(ndcX, ndcY) {
      ndc.set(ndcX, ndcY)
      raycaster.setFromCamera(ndc, camera)
      let best: StationId | null = null
      let bestD = Infinity
      for (const s of stations) {
        if (s === workshop && !hall.plinth.visible) continue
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
      scene.traverse((obj) => {
        if (obj instanceof T.InstancedMesh) obj.dispose()
      })
      k.dispose()
      scene.clear()
    },
  }
  model.setBoardBays(null)
  model.animate(0) // 减动或首拍即停时也有正确的初始位姿。
  return model
}
