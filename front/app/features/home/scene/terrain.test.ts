import { describe, expect, it } from 'vitest'
import type { Bucket, GeoKit } from './geometry'
import { LIFT, ROAD, SurfaceIndex, crateStack, ground, height, lamp, plinth, road, tree, westRefluxElbow } from './terrain'

type Point = [x: number, y: number, z: number]

function recordGeometry() {
  const buckets = new Map<string, Bucket>()
  const bases: { role: string, point: Point }[] = []
  const kit: Pick<GeoKit, 'groundBucket' | 'pushGroundTri' | 'box' | 'cyl' | 'cone' | 'glow' | 'rnd' | 'pick' | 'surfaces'> = {
    surfaces: new SurfaceIndex(),
    groundBucket(role) {
      let bucket = buckets.get(role)
      if (!bucket) {
        bucket = { role, station: null, pos: [], col: [], nrm: [], line: [] }
        buckets.set(role, bucket)
      }
      return bucket
    },
    pushGroundTri(bucket, ...coords) { bucket.pos.push(...coords) },
    box(role, x, y, z) { bases.push({ role, point: [x, y, z] }) },
    cyl(role, x, y, z) { bases.push({ role, point: [x, y, z] }) },
    cone() {},
    glow() {},
    rnd: () => 0.4,
    pick: (items) => items[0]!,
  }
  const points = (role: string): Point[] => {
    const pos = buckets.get(role)!.pos
    const points: Point[] = []
    for (let i = 0; i < pos.length; i += 3) points.push([pos[i]!, pos[i + 1]!, pos[i + 2]!])
    return points
  }
  return { kit: kit as GeoKit, bases, points }
}

describe('首页城市地面', () => {
  it('同一多边形 step 1 与 step 2 在平地的采样高度一致', () => {
    const r = recordGeometry()
    ground(r.kit, 'fine', -3, 3, -14, -8, { step: 1 })
    ground(r.kit, 'coarse', -3, 3, -14, -8, { step: 2 })
    const sampledYs = (role: string) => new Set(r.points(role).map(([, y]) => y))
    expect(r.points('fine').length).toBeGreaterThan(r.points('coarse').length)
    expect(sampledYs('fine')).toEqual(sampledYs('coarse'))
  })

  it('坡带从城区平顺降到台地，两端不跳高', () => {
    for (const [z, expected] of [[-33, 6], [-32, 6], [-29, 5], [-26, 4], [-25, 4]] as const) {
      expect(height(0, z)).toBeCloseTo(expected)
    }
    for (let z = -32; z < -26; z += 0.25) {
      expect(height(0, z)).toBeGreaterThan(height(0, z + 0.25))
    }
  })

  it('坡面剪裁边仍采用共用采样线，避免斜坡上标线陷进地面', () => {
    const r = recordGeometry()
    ground(r.kit, 'grass', 0, 2, -33, -26, { step: 2, lift: 0.02 })
    ground(r.kit, 'mark', 0.3, 1.7, -28.75, -28.25, { step: 1, lift: 0.09 })
    const heights = new Map(r.points('grass').map(([, y, z]) => [z, y]))
    for (const [, y, z] of r.points('mark')) {
      const a = heights.get(-29)!
      const b = heights.get(-28)!
      expect(y - (a + (b - a) * (z + 29))).toBeCloseTo(0.07)
    }
  })

  it('回流道只保留从 R5 南缘到港前段的南北段，旧东西段不再铺路', () => {
    const r = recordGeometry()
    westRefluxElbow(r.kit)
    // 旧东西段 / 北侧连接走廊已变回草地
    expect(r.kit.surfaces.liftAt(-62, -55)).toBe(0)
    expect(r.kit.surfaces.covers(-30, -55, 0)).toBe(false)
    // 新南北段 x -64…-60 / z -32…5.4 铺齐路面
    for (const [x, z] of [[-63.9, -32], [-62, -20], [-60.1, 5.4], [-62, -31], [-62, 4]] as const) {
      expect(r.kit.surfaces.liftAt(x, z), `${x},${z}`).toBeCloseTo(LIFT.road, 6)
    }
    const triangles = (role: string): Point[][] => {
      const points = r.points(role)
      return Array.from({ length: points.length / 3 }, (_, i) => points.slice(i * 3, i * 3 + 3))
    }
    // 路缘只铺外露侧边，且不伸进 R5 / 港前段已有同层（无同高层叠）
    for (const role of ['shoulder', 'curb']) {
      const edge = role === 'shoulder' ? ROAD.shoulder : ROAD.curb
      for (const tri of triangles(role)) {
        expect(tri.every(([, , z]) => z >= -32 + edge - 1e-6 && z <= 5.4 - edge + 1e-6)).toBe(true)
        for (const [x] of tri) expect(x).toBeGreaterThanOrEqual(-64 - edge - 1e-6)
        for (const [x] of tri) expect(x).toBeLessThanOrEqual(-60 + edge + 1e-6)
      }
    }
    for (const tri of triangles('road')) {
      for (const [x, , z] of tri) {
        expect(x).toBeGreaterThanOrEqual(-64 - 1e-6)
        expect(x).toBeLessThanOrEqual(-60 + 1e-6)
        expect(z).toBeGreaterThanOrEqual(-32 - 1e-6)
        expect(z).toBeLessThanOrEqual(5.4 + 1e-6)
      }
    }
  })

  it('road 带 mouths 时让口处不铺路肩 / 路缘，路面仍连续', () => {
    const r = recordGeometry()
    road(r.kit, 'road', 0, 40, -2, 2, 0, [{ at: 20, half: 3 }])
    for (const role of ['shoulder', 'curb']) {
      const edge = role === 'shoulder' ? ROAD.shoulder : ROAD.curb
      const lo = 20 - 3 - edge
      const hi = 20 + 3 + edge
      for (const [x] of r.points(role)) {
        expect(x <= lo + 1e-6 || x >= hi - 1e-6, `${role} 顶点 ${x} 落进让口`).toBe(true)
      }
      expect(r.points(role).some(([x]) => x < lo)).toBe(true)
      expect(r.points(role).some(([x]) => x > hi)).toBe(true)
    }
    // 路面层照常铺满 0..40，让口处仍可通行
    const xs = r.points('road').map(([x]) => x)
    expect(Math.min(...xs)).toBeCloseTo(0, 6)
    expect(Math.max(...xs)).toBeCloseTo(40, 6)
    expect(r.kit.surfaces.liftAt(20, 0)).toBeCloseTo(LIFT.road, 6)
    // 路肩 / 路缘表面仍登记完整矩形：让口处落脚高度不变
    expect(r.kit.surfaces.liftAt(20, 2.5)).toBeCloseTo(LIFT.shoulder, 6)

    // 不带 mouths 行为不变：三层铺满整条路
    const plain = recordGeometry()
    road(plain.kit, 'road', 0, 40, -2, 2)
    for (const role of ['shoulder', 'curb', 'road']) {
      const pxs = plain.points(role).map(([x]) => x)
      expect(Math.min(...pxs)).toBeCloseTo(0, 6)
      expect(Math.max(...pxs)).toBeCloseTo(40, 6)
    }
  })

  it('V1 路口让口按 V1 实宽（半宽 2）切：R3 与 V1 的路肩 / 路缘不出现硬叠顶点', () => {
    const r = recordGeometry()
    road(r.kit, 'road', -16, 78, -2, 2, 0, [{ at: -16, half: 2 }])
    road(r.kit, 'road', -18, -14, -32, 9.4, 1)
    for (const [role, edge] of [['shoulder', ROAD.shoulder], ['curb', ROAD.curb]] as const) {
      const lo = -16 - 2 - edge + 1e-6
      const hi = -16 + 2 + edge - 1e-6
      const inside = r.points(role).filter(([x]) => x > lo && x < hi)
      expect(inside, `${role} 顶点落进 V1 让口`).toEqual([])
    }
  })

  it('同层重叠条带按序号每级抬高 5 毫米', () => {
    const r = recordGeometry()
    ground(r.kit, 'base', 0, 1, -8, -7, { lift: 0.06 })
    ground(r.kit, 'raised', 0, 1, -8, -7, { lift: 0.06, stripIndex: 2 })
    expect(r.points('raised')[0]![1] - r.points('base')[0]![1]).toBeCloseTo(0.01)
  })

  it('路灯、树、货箱和底座按各自位置取 height + lift', () => {
    const r = recordGeometry()
    const lift = 0.06
    lamp(r.kit, 2, 3, undefined, lift)
    tree(r.kit, 3, 4, undefined, 'leaf', lift)
    crateStack(r.kit, 4, 3, 1, 2, 0, lift)
    plinth(r.kit, 5, 5, 1, 1, undefined, lift)
    const bases = r.bases.filter(({ role }) => role !== 'lampHead')
    expect(bases.map(({ role }) => role)).toEqual(['iron', 'trunk', 'crateA', 'crateA', 'base'])
    for (const { point: [x, y, z] } of bases) expect(y).toBeCloseTo(height(x, z) + lift)
  })
})
