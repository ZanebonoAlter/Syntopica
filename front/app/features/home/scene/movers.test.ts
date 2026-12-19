import { describe, expect, it, vi } from 'vitest'
import * as T from 'three'
import { animateDynamics } from './animate'
import { DEFAULT_ORBIT, orbitPosition } from './cameraRig'
import { buildCityTexture, pipeBoreRadius, ropeEndpoints } from './city'
import { FLOWS as FLOW_SEMANTICS } from './flowSemantics'
import { GeoKit, positionOf } from './geometry'
import { applyThroughput, createDynamics, flowVisualScale, makeCurves } from './movers'
import type { Dynamics, DynamicsInputs } from './movers'
import { PAL } from './palette'
import { station03 } from './stationsHarbor'
import { station06 } from './stationTower'
import { station07 } from './stationHall'
import { station08, station09, station10 } from './stationsTown'

function makeMovers(kit = new GeoKit(T, new T.Scene())) {
  const inputs: DynamicsInputs = {
    lighthouse: new T.Vector3(), tagLine: station03(kit), tower: station06(kit), hall: station07(kit),
    report: station08(kit), discovery: station09(kit), reader: station10(kit), smoke: [], clouds: [],
  }
  return createDynamics(kit, inputs)
}

const fresh = { pollFailed: false, stale: {} }
type PipeCargo = Dynamics['rings'][number]

function paletteHex(role: keyof typeof PAL): string {
  const def = PAL[role]
  if (def === undefined || typeof def === 'string') throw new Error(`missing palette role ${role}`)
  return def.c
}

function pipeAxis({ f }: PipeCargo) {
  const start = new T.Vector3(f.a[0], f.y, f.a[1])
  const delta = new T.Vector3(f.b[0], f.y, f.b[1]).sub(start)
  const length = delta.length()
  return { start, axis: delta.divideScalar(length), length }
}

function pipeProgress({ pipe, inset }: { pipe: PipeCargo; inset: number }): number {
  const { start, axis, length } = pipeAxis(pipe)
  const axial = pipe.m.getWorldPosition(new T.Vector3()).sub(start).dot(axis)
  return (axial - inset) / (length - 2 * inset)
}

function prepareRender(kit: GeoKit, radius: number, viewportHeight = 900): void {
  const camera = new T.PerspectiveCamera(42, 1440 / viewportHeight, 5, 2600)
  const { x, y, z } = orbitPosition({
    target: DEFAULT_ORBIT, r: radius, yaw: DEFAULT_ORBIT.yaw, phi: DEFAULT_ORBIT.phi,
  })
  camera.position.set(x, y, z)
  camera.lookAt(DEFAULT_ORBIT.x, DEFAULT_ORBIT.y, DEFAULT_ORBIT.z)
  camera.updateMatrixWorld()
  kit.scene.updateMatrixWorld(true)
  const renderer = { getSize: (size: T.Vector2) => size.set(1440, viewportHeight) } as T.WebGLRenderer
  kit.scene.onBeforeRender(renderer, kit.scene, camera, null!, null!, null!)
}

function routeMovers(d: Dynamics): Record<(typeof FLOW_SEMANTICS)[number]['id'], T.Object3D[]> {
  return {
    harbor: d.shipBodies.map(({ g }) => g),
    'port-road': d.trucks.map(({ g }) => g),
    'trunk-tag': d.rings.filter(({ f }) => f.segment === 'trunk-tag').map(({ m }) => m),
    'furnace-feed': d.rings.filter(({ f }) => f.segment === 'furnace-feed').map(({ m }) => m),
    'trunk-embedding': d.rings.filter(({ f }) => f.segment === 'trunk-embedding').map(({ m }) => m),
    'board-cable': d.cabins.filter(({ f }) => f.segment === 'board-cable').map(({ g }) => g),
    'report-cable': d.cabins.filter(({ f }) => f.segment === 'report-cable').map(({ g }) => g),
    paper: [d.paperTruck.g],
    reflux: d.backTokens.map(({ g }) => g),
    'reader-path': d.walkers,
    'search-branch': [d.searchBranch.cargo],
  }
}

describe('路段实体', () => {
  it('每个流动体都使用所属路段的实体色，不按序号换色', () => {
    const kit = new GeoKit(T, new T.Scene())
    const movers = makeMovers(kit)
    const expected = {
      feed: '#4fd1e0', article: '#f3ead6', tag: '#f2b34a', embedding: '#a98bff',
      clue: '#62d6a4', report: '#ee6f9c', reader: '#8a7560', 'candidate-feed': '#8ea4d2',
    }
    const bySegment = {
      harbor: movers.shipBodies.flatMap(({ cargo }) => cargo),
      'port-road': movers.trucks.map(({ load }) => load),
      'trunk-tag': movers.rings.filter(({ f }) => f.segment === 'trunk-tag').map(({ m }) => m),
      'furnace-feed': movers.rings.filter(({ f }) => f.segment === 'furnace-feed').map(({ m }) => m),
      'trunk-embedding': movers.rings.filter(({ f }) => f.segment === 'trunk-embedding').map(({ m }) => m),
      'board-cable': movers.cabins.filter(({ f }) => f.segment === 'board-cable').map(({ g }) => g),
      'report-cable': movers.cabins.filter(({ f }) => f.segment === 'report-cable').map(({ g }) => g),
      paper: [movers.paperTruck.load],
      reflux: movers.backTokens.map(({ m }) => m),
      'reader-path': movers.walkers,
      'search-branch': [movers.searchBranch.cargo],
    }
    for (const flow of FLOW_SEMANTICS) {
      const entities = typeof flow.entity === 'string' ? [flow.entity] : flow.entity
      const roots = bySegment[flow.id]
      expect(roots.length, flow.id).toBeGreaterThan(0)
      for (const root of roots) {
        const colors: string[] = []
        root.traverse((child) => {
          if (!(child instanceof T.Mesh)) return
          const record = kit.reg.find(({ m }) => m === child.material)
          if (record?.role?.startsWith('semantic')) colors.push(record.base.getHexString())
        })
        expect(colors, flow.id).toEqual(entities.map(kind => expected[kind].slice(1)))
      }
    }
  })

  it('候选源只有 82% 不透明并带虚线墨线，信源保持不透明', () => {
    const movers = makeMovers()
    const candidates = movers.backTokens.map(({ m }) => m)
    expect(candidates.length).toBeGreaterThan(0)
    for (const candidate of candidates) {
      const material = candidate.material as T.MeshBasicMaterial
      expect(material.transparent).toBe(true)
      expect(material.opacity).toBe(0.82)
      expect(material.opacity).toBeLessThan(1)
      const ink = candidate.children.find(child => child instanceof T.LineSegments) as T.LineSegments
      expect(ink).toBeDefined()
      expect(ink.material).toBeInstanceOf(T.LineBasicMaterial)
      expect(positionOf(ink.geometry).count).toBe(14)
    }
    const feed = movers.shipBodies[0]!.cargo[0]!
    expect((feed.material as T.MeshBasicMaterial).transparent).toBe(false)
    expect((feed.material as T.MeshBasicMaterial).opacity).toBe(1)
    // 每件候选 = 1 个半透明实体 + 1 个虚线墨线；相对修复前仅首件有轮廓的基线净增 5 draw、1 个共享材质。
    const candidateDraws = candidates.reduce((sum, candidate) => {
      let draws = 0
      candidate.traverse(child => { if (child instanceof T.Mesh || child instanceof T.LineSegments) draws++ })
      return sum + draws
    }, 0)
    expect(candidateDraws).toBe(candidates.length * 2)
    expect(candidateDraws - (candidates.length + 1)).toBe(5)
    const candidateMaterials = new Set(candidates.map(candidate => candidate.material))
    expect(candidateMaterials.size).toBe(1)
  })

  it('索道只去程带载，回程为空厢', () => {
    const movers = makeMovers()
    const tint = new T.Color(0xffffff)
    for (const time of [0, 16]) {
      animateDynamics(movers, time - movers.anim, 0, tint)
      const before = movers.cabins.map(cabin => cabin.g.position.clone())
      animateDynamics(movers, 0.1, 0, tint)
      for (const [i, cabin] of movers.cabins.entries()) {
        const { a, b } = ropeEndpoints(cabin.f)
        const step = cabin.g.position.clone().sub(before[i]!)
        const outbound = step.x * (b[0] - a[0]) + step.z * (b[1] - a[1]) > 0
        expect(cabin.cargo.visible).toBe(outbound)
      }
    }
  })

  it('每条索道在整个往返周期内恰有一厢载货', () => {
    const movers = makeMovers()
    const tint = new T.Color(0xffffff)
    const routes = ['board-cable', 'report-cable'] as const
    for (let sample = 0; sample <= 256; sample++) {
      animateDynamics(movers, sample / 8 - movers.anim, 0, tint)
      for (const route of routes) {
        const cabins = movers.cabins.filter(cabin => cabin.f.segment === route)
        expect(cabins.filter(cabin => cabin.cargo.visible)).toHaveLength(1)
      }
    }
  })

  it('信源牌的三角数不超过 150', () => {
    const movers = makeMovers()
    const feed = movers.shipBodies[0]!.cargo[0]!
    expect(positionOf(feed.geometry).count / 3).toBeLessThanOrEqual(150)
  })

  it('⑤→⑥ 只读支线用折纸滑翔机运标签和向量：沿 3D 航线前进，积压调速不改速率，翼下两件不贴地', () => {
    const flow = FLOW_SEMANTICS.find(({ id }) => id === 'search-branch')!
    expect(flow.entity).toEqual(['tag', 'embedding'])
    expect(flow.driver).toBeNull()
    expect(flow.carrier).toBe('air')
    const movers = makeMovers()
    const tint = new T.Color(0xffffff)
    const { cargo } = movers.searchBranch
    const expectProgress = (u: number) => {
      const expected = movers.curves.searchBranch.getPoint(u)!
      expect(cargo.position.x).toBeCloseTo(expected.x, 5)
      expect(cargo.position.y).toBeCloseTo(expected.y, 5)
      expect(cargo.position.z).toBeCloseTo(expected.z, 5)
      const entities = cargo.children.filter(c => c.userData.entity) as T.Mesh[]
      expect(entities.map(child => child.position.y)).toEqual([-0.55, -0.55])
    }
    animateDynamics(movers, 1.12, 0, tint)
    expectProgress(0.04)
    animateDynamics(movers, 4.48, 0, tint)
    expectProgress(0.2)
    applyThroughput(movers, fresh, { tag: 300, embedding: 600 }, { tag: 2, embedding: 0.4 })
    animateDynamics(movers, 7, 0, tint)
    expectProgress(0.45)
  })

  it('候选源从 ⑨ 的回流道口发出，不再从两站之间起步', () => {
    const movers = makeMovers()
    animateDynamics(movers, 0, 0, new T.Color(0xffffff))
    const { g, m } = movers.backTokens[0]!
    const truckStart = g.getWorldPosition(new T.Vector3())
    expect([truckStart.x, truckStart.z]).toEqual([17.4, -41.7])
    const { x, y, z } = m.getWorldPosition(new T.Vector3())
    expect(Math.hypot(x - 17.4, z + 41.7)).toBeLessThan(0.17) // 车斗中心距车体轴心 0.15。
    expect(y).toBeCloseTo(movers.surfaceY(17.4, -41.7) + 0.88, 6)
    expect(m.parent).toBe(g)
  })

  it('回流道有独立敞篷车，候选源底面落在敞开的货斗上', () => {
    const kit = new GeoKit(T, new T.Scene())
    const movers = makeMovers(kit)
    animateDynamics(movers, 0, 0, new T.Color(0xffffff))
    expect(movers.backTokens).toHaveLength(6)
    for (const { g, m } of movers.backTokens) {
      expect(g).not.toBe(movers.paperTruck.g)
      expect(g.parent).toBe(kit.scene)
      expect(m.parent).toBe(g)
      g.updateWorldMatrix(true, true)
      const carrier = g.children.filter(child => child instanceof T.Mesh && child !== m) as T.Mesh[]
      expect(carrier.map(part => part.material)).toEqual(expect.arrayContaining([kit.matOf('iron'), kit.matOf('base'), kit.matOf('shoulder')]))
      expect(carrier.map(part => part.material)).not.toContain(kit.matOf('winLit'))
      const origin = m.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 3, 0))
      const floor = new T.Raycaster(origin, new T.Vector3(0, -1, 0)).intersectObjects(carrier, false)[0]!
      expect(floor.object).toBeInstanceOf(T.Mesh)
      expect((floor.object as T.Mesh).material).toBe(kit.matOf('shoulder'))
      expect(floor.point.y).toBeCloseTo(new T.Box3().setFromObject(m).min.y, 6)
    }
  })

  it('三段货物在近远景都留在玻璃管内，④ 自环只运一件', () => {
    const kit = new GeoKit(T, new T.Scene())
    buildCityTexture(kit, new T.Vector3())
    const movers = makeMovers(kit)
    const tint = new T.Color(0xffffff)
    animateDynamics(movers, 0, 0, tint)
    kit.scene.updateMatrixWorld(true)
    const glass = kit.scene.children.find(child => child instanceof T.Mesh && child.material === kit.matOf('pipeGlass'))!
    expect(glass).toBeInstanceOf(T.Mesh)
    const margin = { 'trunk-tag': 0.3558, 'trunk-embedding': 0.0069, 'furnace-feed': 0.3558 }
    const checkCargo = (pipe: PipeCargo, near: boolean) => {
      const { f, m, cargo } = pipe
      const { start, axis, length } = pipeAxis(pipe)
      const center = start.clone().addScaledVector(axis, length / 2)
      const up = new T.Vector3(0, 1, 0), cross = axis.clone().cross(up)
      // 从玻璃外沿十边形壁面的法线射向轴心，量实际管壁，不只读半径常量。
      const normal = up.multiplyScalar(Math.sin(Math.PI / 10)).addScaledVector(cross, Math.cos(Math.PI / 10))
      const rim = new T.Raycaster(center.clone().add(normal), normal.clone().negate(), 0, 1).intersectObject(glass)[0]!
      const bore = center.distanceTo(rim.point)
      expect(bore).toBeCloseTo(pipeBoreRadius(f.segment), 5)
      expect(m.children).toEqual([cargo])
      const vertices = positionOf(cargo.geometry), vertex = new T.Vector3()
      let maxRadius = 0, first = Infinity, last = -Infinity
      for (let i = 0; i < vertices.count; i++) {
        vertex.fromBufferAttribute(vertices, i).applyMatrix4(cargo.matrixWorld).sub(start)
        const axial = vertex.dot(axis)
        first = Math.min(first, axial)
        last = Math.max(last, axial)
        maxRadius = Math.max(maxRadius, vertex.addScaledVector(axis, -axial).length())
      }
      expect(maxRadius, f.segment).toBeLessThan(bore)
      expect(first, f.segment).toBeGreaterThanOrEqual(0.0399)
      expect(last, f.segment).toBeLessThanOrEqual(length - 0.0399)
      if (near) expect(bore - maxRadius, f.segment).toBeCloseTo(margin[f.segment], 4)
    }
    const counts = movers.rings.map(({ f }) => f.segment)
    expect(counts.filter(id => id === 'furnace-feed')).toHaveLength(1)
    expect(counts.filter(id => id === 'trunk-tag')).toHaveLength(2)
    expect(counts.filter(id => id === 'trunk-embedding')).toHaveLength(2)
    for (const pipe of movers.rings) checkCargo(pipe, true)
    const furnace = movers.rings.find(({ f }) => f.segment === 'furnace-feed')!
    prepareRender(kit, 330)
    expect(furnace.m.scale.x).toBeGreaterThan(1.75) // 单件腾出了远景空间，不再卡在双件的 1.15 倍。
    animateDynamics(movers, 6.999, 0, tint)
    prepareRender(kit, 330, 450) // 小视口让管内货物撞到安全放大上限。
    for (const pipe of movers.rings) checkCargo(pipe, false)
  })

  it('远景只放大低于 6 px 的实体，r ≤ 200 倍率为 1 且拉近会复原', () => {
    expect([26, 50, 199, 200].map(r => flowVisualScale(r, 3))).toEqual([1, 1, 1, 1])
    expect(flowVisualScale(241, 3)).toBe(2)
    expect(flowVisualScale(330, 7)).toBe(1)
    const kit = new GeoKit(T, new T.Scene())
    const movers = makeMovers(kit)
    animateDynamics(movers, 0, 0, new T.Color(0xffffff))
    const reader = movers.walkers[0]!.children[0]!
    prepareRender(kit, 200, 450)
    expect(reader.scale.x).toBe(1)
    prepareRender(kit, 241, 450)
    expect(reader.scale.x).toBeGreaterThan(1)
    prepareRender(kit, 26, 450)
    expect(reader.scale.x).toBe(1)
  })

  it('支线远景放大两件货，近景恢复尺寸且不改共用投影', () => {
    const kit = new GeoKit(T, new T.Scene())
    const movers = makeMovers(kit)
    animateDynamics(movers, 3.5, 0, new T.Color(0xffffff)) // u = 3.5 / 28 = 0.125
    const { cargo } = movers.searchBranch
    const [tag, embedding] = cargo.children.filter(c => c.userData.entity) as [T.Mesh, T.Mesh]
    const measure = (mesh: T.Mesh) => mesh.getWorldScale(new T.Vector3()).x
    const near = [measure(tag), measure(embedding)]
    const tagAngle = tag.rotation.y
    prepareRender(kit, 200, 716)
    expect(cargo.scale.x).toBe(1)
    prepareRender(kit, 220, 716)
    const partial = measure(tag)
    prepareRender(kit, 330, 716)
    expect(partial).toBeGreaterThan(near[0]!)
    expect(partial).toBeLessThan(measure(tag))
    // 滑翔机在 y≈16 的高空离相机比贴地近，放大倍率随之变小；仍要显著放大且两件同放大
    expect(measure(tag) / near[0]!).toBeGreaterThanOrEqual(3)
    expect(measure(embedding) / near[1]!).toBeGreaterThanOrEqual(3)
    prepareRender(kit, 50, 716)
    expect([measure(tag), measure(embedding)]).toEqual(near)
    expect(tag.rotation.y).toBe(tagAngle)
  })

  it('低积压也保持两辆货车：一去一回，任何时刻恰有一辆载货在途', () => {
    const movers = makeMovers()
    const tint = new T.Color(0xffffff)
    movers.applyFlow('port-road', 'normal', 1 / 300, null)
    const onRoad = () => movers.trucks.filter(truck => truck.g.visible)
    expect(onRoad().map(truck => truck.ph)).toEqual([0, 0.5])
    const samples = 240
    for (let sample = 0; sample < samples; sample++) {
      movers.anim = sample / samples * 26
      animateDynamics(movers, 0, 0, tint)
      const visible = onRoad()
      expect(visible, `sample ${sample}`).toHaveLength(2)
      const phases = visible.map(truck => T.MathUtils.euclideanModulo(movers.anim * truck.cyclesPerSecond + truck.ph, 1))
      // 两辆相差半圈：一辆在去程（u < 0.5），另一辆正好在回程。
      expect(Math.abs(phases[0]! - phases[1]!), `sample ${sample}`).toBeCloseTo(0.5, 6)
      // 每辆按自身相位载货：去程载货、回程空车；于是任一刻恰有一辆载货车在途。
      for (const truck of visible) {
        const u = T.MathUtils.euclideanModulo(movers.anim * truck.cyclesPerSecond + truck.ph, 1)
        expect(truck.load.visible, `sample ${sample} u=${u.toFixed(3)}`).toBe(u < 0.5)
      }
      expect(visible.filter(truck => truck.load.visible)).toHaveLength(1)
    }
    // 满积压：三辆同时上路，仍按各自相位一去一回，不只是数量。
    movers.applyFlow('port-road', 'normal', 1, null)
    expect(onRoad()).toHaveLength(3)
    let sawLoaded = false
    let sawEmpty = false
    for (let sample = 0; sample < 60; sample++) {
      movers.anim = sample / 60 * 26
      animateDynamics(movers, 0, 0, tint)
      for (const truck of movers.trucks) {
        const loaded = T.MathUtils.euclideanModulo(movers.anim * truck.cyclesPerSecond + truck.ph, 1) < 0.5
        expect(truck.load.visible).toBe(loaded)
        if (loaded) sawLoaded = true
        else if (truck.g.visible) sawEmpty = true
      }
    }
    expect(sawLoaded && sawEmpty).toBe(true)
  })

  it('文章纸页的着色系数是中性米白，语义色与其它实体不动', () => {
    const movers = makeMovers()
    // 材质的 `color` 由昼夜循环写成「语义色 × 环境色」，这里只需把语义色乘上看顶点系数。
    const base = new T.Color(paletteHex('semanticArticle'))
    const load = movers.trucks[0]!.load
    const color = load.geometry.getAttribute('color') as T.BufferAttribute
    const rendered: T.Color[] = []
    for (let i = 0; i < color.count; i++) {
      rendered.push(new T.Color(
        base.r * color.getX(i),
        base.g * color.getY(i),
        base.b * color.getZ(i),
      ))
    }
    const luminance = (c: T.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
    const darkest = rendered.reduce((a, b) => luminance(a) <= luminance(b) ? a : b)
    const brightest = rendered.reduce((a, b) => luminance(a) >= luminance(b) ? a : b)
    // 中性米白：本色 C≈11、h≈91；着色后每一档都落到 C≤6、色相仍在暖半侧（a* ≥ -2、b* > 0），
    // 不会再出现旧版那类绿高过红的混合色（a*≈-6、h≈110）。阈值取判分器的 16 与自身约三分之一。
    const lab = (c: T.Color) => {
      const hex = c.getHexString()
      const srgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      const [r, g, b] = srgb.map(v => v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92)
      const X = (r! * 0.4124 + g! * 0.3576 + b! * 0.1805) / 0.95047
      const Y = r! * 0.2126 + g! * 0.7152 + b! * 0.0722
      const Z = (r! * 0.0193 + g! * 0.1192 + b! * 0.9505) / 1.08883
      const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
      return { a: 500 * (f(X) - f(Y)), b: 200 * (f(Y) - f(Z)) }
    }
    for (const c of [darkest, brightest]) {
      const { a, b } = lab(c)
      expect(Math.hypot(a, b)).toBeLessThanOrEqual(6)
      expect(a).toBeGreaterThanOrEqual(-2)
      expect(b).toBeGreaterThan(0)
    }
    // 暗面仍然按亮度压暗，不是提亮成一块白。
    expect(luminance(darkest)).toBeLessThan(0.5 * luminance(brightest))
    // 语义色值没动；其它实体（例：标签）的着色仍是原色。
    expect(paletteHex('semanticArticle')).toBe('#f3ead6')
    const tag = movers.rings.find(({ f }) => f.segment === 'trunk-tag')!.cargo
    const tagTint = tag.geometry.getAttribute('color') as T.BufferAttribute
    const tagColor = new T.Color(paletteHex('semanticTag')).multiply(
      new T.Color(tagTint.getX(0), tagTint.getY(0), tagTint.getZ(0)),
    )
    expect(`#${tagColor.getHexString()}`).toBe(paletteHex('semanticTag'))
  })

  it('两位读者在整个往返周期内保持间距', () => {
    const movers = makeMovers()
    const tint = new T.Color(0xffffff)
    const [first, second] = movers.walkers as [T.Group, T.Group]
    for (let sample = 0; sample <= 360; sample++) {
      movers.anim = sample / 10
      animateDynamics(movers, 0, 0, tint)
      expect(first.position.distanceTo(second.position)).toBeGreaterThan(3)
    }
  })

  it('远景露出货面而不移动吊杆顶或管轴，回到近景恢复姿态', () => {
    const kit = new GeoKit(T, new T.Scene())
    const movers = makeMovers(kit)
    animateDynamics(movers, 0, 0, new T.Color(0xffffff))
    const tag = movers.rings.find(({ f }) => f.segment === 'trunk-tag')!.m
    const tagRotation = tag.quaternion.clone()
    const { g, cargo } = movers.cabins[0]!
    const frame = g.children[0] as T.Mesh
    const truck = movers.trucks[0]!.load
    const truckRotation = truck.quaternion.clone()
    const cargoFloor = cargo.position.clone()
    const hangerTop = (vertex: number) => frame.getVertexPosition(vertex, new T.Vector3()).y
    const positions = positionOf(frame.geometry)
    const hanger = Array.from({ length: positions.count }, (_, i) => i).find(i => Math.abs(positions.getY(i)) < 1e-6)!
    expect(hangerTop(hanger)).toBeCloseTo(0, 6)
    prepareRender(kit, 330, 692)
    expect(tag.quaternion.angleTo(tagRotation)).toBeGreaterThan(0.1)
    const axis = (q: T.Quaternion) => new T.Vector3(1, 0, 0).applyQuaternion(q)
    expect(axis(tag.quaternion).distanceTo(axis(tagRotation))).toBeCloseTo(0, 8)
    expect(frame.morphTargetInfluences?.[0]).toBe(1)
    expect(hangerTop(hanger)).toBeCloseTo(0, 6)
    expect(truck.scale.x).toBeGreaterThan(1)
    prepareRender(kit, 200, 692)
    expect(frame.morphTargetInfluences?.[0]).toBe(0)
    expect(g.scale.toArray()).toEqual([1, 1, 1])
    expect(cargo.scale.toArray()).toEqual([1, 1, 1])
    expect(cargo.position.toArray()).toEqual(cargoFloor.toArray())
    expect(tag.quaternion.angleTo(tagRotation)).toBeCloseTo(0, 6)
    expect(truck.quaternion.angleTo(truckRotation)).toBeCloseTo(0, 6)
  })

  it('滑翔机两翼与尾翼均为双面三角（正面法线朝上），默认视角不被背面剔除', () => {
    const movers = makeMovers()
    const signs = movers.searchBranch.cargo.children
      .filter((c): c is T.Mesh => c instanceof T.Mesh && !c.userData.entity)
      .filter(mesh => mesh.geometry.getAttribute('position').count === 6)
    expect(signs).toHaveLength(3)
    const wings = signs.filter(mesh => Math.abs(mesh.geometry.getAttribute('normal').getY(0)) > 0.1)
    expect(wings).toHaveLength(2)
    for (const wing of wings) {
      const normal = wing.geometry.getAttribute('normal')
      expect(normal.getY(0)).toBeGreaterThan(0)
      expect(normal.getY(3)).toBeLessThan(0)
    }
    const tail = signs.find(mesh => Math.abs(mesh.geometry.getAttribute('normal').getY(0)) <= 0.1)!
    const tailNormal = tail.geometry.getAttribute('normal')
    expect(tailNormal.getX(0) * tailNormal.getX(3)).toBeLessThan(0)
  })

  it('⑤→⑥ 支线恒可见：滑翔机无贴地影子，密度 / 阶段都清不掉（红线 12）', () => {
    const kit = new GeoKit(T, new T.Scene())
    buildCityTexture(kit, new T.Vector3())
    const movers = makeMovers(kit)
    const { cargo } = movers.searchBranch
    expect('shadow' in movers.searchBranch).toBe(false)
    const tint = new T.Color(0xffffff)
    animateDynamics(movers, 3.75, 0, tint)
    expect(cargo.visible).toBe(true)
    // 积压 / 密度驱动到该段：仍 1 架
    applyThroughput(movers, fresh, { tag: 300, embedding: 600 }, { tag: 2, embedding: 0.4 })
    movers.setDensity('search-branch', 0)
    animateDynamics(movers, 2.5, 0, tint)
    expect(cargo.visible).toBe(true)
    movers.applyFlow('search-branch', 'halted', 0, null)
    animateDynamics(movers, 2.5, 0, tint)
    expect(cargo.visible).toBe(true)
  })
})

describe('路段三态', () => {
  it.each([
    [1, ['harbor', 'port-road', 'paper'], []],
    [2, ['trunk-tag', 'furnace-feed', 'trunk-embedding', 'board-cable', 'report-cable', 'paper'], ['harbor', 'port-road']],
    [3, ['board-cable', 'report-cable', 'paper'], ['trunk-tag', 'trunk-embedding']],
    [4, ['paper'], ['board-cable', 'report-cable']],
  ] as const)('cut=%i 清阶段内与下游关键段，不误清跨阶段进料或链外段', (cut, cleared, retained) => {
    const movers = makeMovers()
    movers.setDensity('paper', 1)
    const roots = routeMovers(movers)
    applyThroughput(movers, fresh, {}, {}, {}, cut)

    for (const id of cleared) {
      expect(roots[id].length, id).toBeGreaterThan(0)
      expect(roots[id].filter(o => o.visible), id).toHaveLength(0)
    }
    for (const id of [...retained, 'reflux', 'reader-path'] as const) {
      expect(roots[id].length, id).toBeGreaterThan(0)
      expect(roots[id].filter(o => o.visible), id).toHaveLength(roots[id].length)
    }
    // ⑤→⑥ 只读支线：阶段切开也照飞（红线 12）
    expect(roots['search-branch'].length).toBeGreaterThan(0)
    expect(roots['search-branch'].filter(o => o.visible)).toHaveLength(1)
  })

  it('回流道密度归零或 ⑨ 停机时车货一起隐藏，恢复时一起回来', () => {
    const movers = makeMovers()
    const cars = movers.backTokens
    const visibility = () => cars.map(({ g, m }) => [g.visible, m.visible])
    const all = (visible: boolean) => Array.from({ length: 6 }, () => [visible, visible])
    expect(visibility()).toEqual(all(true))
    movers.setDensity('reflux', 1 / 3)
    expect(visibility()).toEqual([[true, true], [true, true], ...all(false).slice(2)])
    movers.setDensity('reflux', 0)
    expect(visibility()).toEqual(all(false))
    movers.setDensity('reflux', 1)
    expect(visibility()).toEqual(all(true))
    applyThroughput(movers, fresh, {}, {}, { 9: true })
    animateDynamics(movers, 1, 0, new T.Color(0xffffff))
    expect(visibility()).toEqual(all(false))
    applyThroughput(movers, fresh, {})
    expect(visibility()).toEqual(all(true))
  })

  it('④ 顶置投料独自停料时，立管和顶管一起变灰，两条主管不串色', () => {
    const kit = new GeoKit(T, new T.Scene())
    buildCityTexture(kit, new T.Vector3())
    const movers = makeMovers(kit)
    const glass = kit.scene.getObjectByName('pipeGlass|env') as T.Mesh
    const positions = positionOf(glass.geometry)
    const color = glass.geometry.getAttribute('color') as T.BufferAttribute
    const before = color.array.slice()
    const mainY = movers.rings.find(r => r.f.segment === 'trunk-tag')!.f.y
    const feedY = movers.rings.find(r => r.f.segment === 'furnace-feed')!.f.y

    movers.setSegmentTone('furnace-feed', 'desaturated')
    for (let i = 0; i < positions.count; i += 3) {
      const midY = (positions.getY(i) + positions.getY(i + 1) + positions.getY(i + 2)) / 3
      const actual = color.array.slice(i * 3, i * 3 + 9)
      const original = before.slice(i * 3, i * 3 + 9)
      if (midY < mainY + 1) expect(actual).toEqual(original)
      else expect(actual, midY < feedY - 1 ? '④ 立管' : '④ 顶管').not.toEqual(original)
    }
    const version = color.version
    movers.setSegmentTone('furnace-feed', 'desaturated')
    expect(color.version).toBe(version)
  })

  it('同款标签不跨段串色；重复同一状态不写颜色，恢复时原样还原', () => {
    const movers = makeMovers()
    const pipes = ['trunk-tag', 'furnace-feed'] as const
    const segments = [...pipes, 'search-branch'] as const
    const cargo = [...pipes.map(id => movers.rings.find(({ f }) => f.segment === id)!.cargo), movers.searchBranch.cargo.children.find(c => c.userData.entity) as T.Mesh]
    const attrs = cargo.map(m => m.geometry.getAttribute('color') as T.BufferAttribute)
    const original = attrs.map(attr => attr.array.slice())
    for (const [i, segment] of segments.entries()) {
      movers.setSegmentTone(segment, 'desaturated')
      attrs.forEach((attr, j) => {
        if (i === j) expect(attr.array, segments[j]).not.toEqual(original[j])
        else expect(attr.array, segments[j]).toEqual(original[j])
      })
      movers.setSegmentTone(segment, 'normal')
      expect(attrs.map(attr => attr.array)).toEqual(original)
    }

    const before = attrs.map(attr => attr.version)
    applyThroughput(movers, fresh, {}, {}, {}, 2)
    const first = attrs.map(attr => attr.version)
    expect(first[0]).toBeGreaterThan(before[0]!)
    expect(first[1]).toBeGreaterThan(before[1]!)
    expect(first[2]).toBe(before[2])
    const toned = attrs.map(attr => attr.array.slice())
    const toneWrites = vi.spyOn(movers, 'setSegmentTone')
    const materialWrites = vi.fn()
    const materials = [...new Set(cargo.map(m => m.material as T.MeshBasicMaterial))]
    const materialVersions = materials.map(material => material.version)
    for (const material of materials) {
      material.color = new Proxy(material.color, {
        set(target, key, value) {
          materialWrites()
          return Reflect.set(target, key, value)
        },
      })
    }
    applyThroughput(movers, fresh, {}, {}, {}, 2)
    expect(toneWrites).not.toHaveBeenCalled()
    expect(materialWrites).not.toHaveBeenCalled()
    expect(materials.map(material => material.version)).toEqual(materialVersions)
    expect(attrs.map((attr, i) => attr.version - first[i]!)).toEqual([0, 0, 0])
    expect(attrs.map(attr => attr.array)).toEqual(toned)
    applyThroughput(movers, fresh, {})
    expect(attrs.map(attr => attr.array)).toEqual(original)
  })
})

describe('车流吞吐示意', () => {
  it('打标 pending 为零仍送料；0→300 只增加打标链密度，不改变速度和向量密度', () => {
    const movers = makeMovers()
    const roots = routeMovers(movers)
    const count = (id: keyof typeof roots) => roots[id].filter(o => o.visible).length
    const rates = () => movers.trucks.map(truck => truck.cyclesPerSecond)
    applyThroughput(movers, fresh, { tag: 0, embedding: 0 })
    expect(count('port-road')).toBe(2)
    expect(count('trunk-tag')).toBe(1)
    expect(count('furnace-feed')).toBe(1)
    expect(count('trunk-embedding')).toBe(1)
    const originalRates = rates()
    applyThroughput(movers, fresh, { tag: 300 })
    expect(count('port-road')).toBe(3)
    expect(count('trunk-tag')).toBe(2)
    expect(count('furnace-feed')).toBe(1)
    expect(count('trunk-embedding')).toBe(1)
    expect(rates()).toEqual(originalRates)
    applyThroughput(movers, fresh, { tag: 0 }, {}, {}, 2)
    expect(count('furnace-feed')).toBe(0)
    applyThroughput(movers, fresh, { tag: 0 })
    expect(count('furnace-feed')).toBe(1)
  })

  it('船、车和管内货物调速当拍不跳相位，下一拍按新周期走在原轨迹上', () => {
    const movers = makeMovers()
    const moved = [...movers.shipBodies, ...movers.trucks, ...movers.rings]
    const obj = (m: (typeof moved)[number]) => 'g' in m ? m.g : m.m
    const phase = (m: (typeof moved)[number]) => movers.anim * m.cyclesPerSecond + m.ph
    const tint = new T.Color(0xffffff)
    animateDynamics(movers, 18.875, 0, tint)
    const phases = moved.map(phase)
    const positions = moved.map(m => obj(m).getWorldPosition(new T.Vector3()))
    const offsetOf = ({ cargo, m }: PipeCargo) => cargo.getWorldPosition(new T.Vector3()).sub(m.getWorldPosition(new T.Vector3()))
    const samples = movers.rings.map((pipe) => {
      const extent = new T.Box3().setFromBufferAttribute(positionOf(pipe.cargo.geometry) as T.BufferAttribute)
      const inset = (extent.max.x - extent.min.x) / 2 + 0.04
      const u = pipeProgress({ pipe, inset })
      expect(u).toBeCloseTo(T.MathUtils.euclideanModulo(phase(pipe), 1), 6)
      return { pipe, inset, u, offset: offsetOf(pipe) }
    })
    applyThroughput(movers, fresh, {}, { ingest: 1.5, tag: 2, embedding: 0.4 })
    animateDynamics(movers, 0, 0, tint)
    moved.forEach((m, i) => {
      expect(phase(m) - phases[i]!).toBeCloseTo(0, 4)
      expect(obj(m).getWorldPosition(new T.Vector3()).distanceTo(positions[i]!)).toBeCloseTo(0, 4)
    })
    for (const sample of samples) {
      expect(pipeProgress(sample) - sample.u).toBeCloseTo(0, 4)
      expect(offsetOf(sample.pipe).distanceTo(sample.offset)).toBeCloseTo(0, 6)
    }
    animateDynamics(movers, 0.1, 0, tint)
    const original = makeCurves(T, movers.surfaceY)
    const u = (i: number, cycles: number) => (phases[i]! + 0.1 * cycles) % 1
    const ship = original.ship.getPointAt(u(0, 1.5 / 54))
    const truck = original.truck.getPointAt(u(3, 2 / 26))
    expect(movers.ships[0]!.position.x).toBeCloseTo(ship.x, 6)
    expect(movers.ships[0]!.position.z).toBeCloseTo(ship.z, 6)
    expect(movers.trucks[0]!.g.position.x).toBeCloseTo(truck.x, 6)
    expect(movers.trucks[0]!.g.position.z).toBeCloseTo(truck.z, 6)
    for (const sample of samples) {
      const rate = sample.pipe.f.segment === 'trunk-embedding' ? 0.4 : 2
      const advance = T.MathUtils.euclideanModulo(pipeProgress(sample) - sample.u, 1)
      expect(advance, sample.pipe.f.segment).toBeCloseTo(0.1 * rate / 7, 6)
      expect(offsetOf(sample.pipe).distanceTo(sample.offset)).toBeCloseTo(0, 6)
    }

    animateDynamics(movers, 2.9, 0, tint)
    movers.syncVehicleCargo()
    expect(movers.shipBodies[0]!.cargo.every(cargo => cargo.visible)).toBe(true)
    animateDynamics(movers, 1, 0, tint)
    movers.syncVehicleCargo()
    expect(movers.trucks[0]!.load.visible).toBe(true)
  })
})
