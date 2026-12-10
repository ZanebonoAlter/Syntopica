import { describe, expect, it } from 'vitest'
import type { Bucket, GeoKit } from './geometry'
import { LIFT, SurfaceIndex, chevrons, crateStack, ground, height, lamp, plinth, tree, westRefluxElbow } from './terrain'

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
  it('箭头尖点在前进方向一侧，正面朝上', () => {
    const r = recordGeometry()
    chevrons(r.kit, [[2, -12], [-2, -9]])
    const [a, b, tip] = r.points('chevron') as [Point, Point, Point]
    const alongRoute = ([x, , z]: Point) => -4 * x + 3 * (z + 10.5)
    expect(alongRoute(tip)).toBeGreaterThan(0)
    expect(alongRoute(a)).toBeLessThan(0)
    expect(alongRoute(b)).toBeLessThan(0)
    expect((b[2] - a[2]) * (tip[0] - a[0]) - (b[0] - a[0]) * (tip[2] - a[2])).toBeGreaterThan(0)
  })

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

  it('西回流转角铺齐四米路面，路缘不伸进横路也不横断开口', () => {
    const r = recordGeometry()
    westRefluxElbow(r.kit)
    function triangles(role: string): Point[][] {
      const points = r.points(role)
      return Array.from({ length: points.length / 3 }, (_, i) => points.slice(i * 3, i * 3 + 3))
    }
    for (const role of ['shoulder', 'curb']) {
      for (const tri of triangles(role)) {
        const overlap = (i: 0 | 2, lo: number, hi: number) =>
          Math.max(...tri.map(p => p[i])) > lo && Math.min(...tri.map(p => p[i])) < hi
        expect(overlap(0, -64, -60) && overlap(2, -57, -53)).toBe(false)
        expect(tri.every(([, , z]) => z === -53) && overlap(0, -64, -60)).toBe(false)
      }
    }
    const road = triangles('road')
    const joins = road.filter(tri => tri.every(([, y]) => y === height(0, -53) + LIFT.road))
    for (const x of [-63.9, -62, -60.1]) {
      for (const z of [-53.1, -53, -52.9]) {
        const inside = joins.some(tri => {
          const cross = tri.map(([ax, , az], i) => {
            const [bx, , bz] = tri[(i + 1) % 3]!
            return (bx - ax) * (z - az) - (bz - az) * (x - ax)
          })
          return cross.every(c => c >= 0) || cross.every(c => c <= 0)
        })
        expect(inside, `${x}, ${z}`).toBe(true)
      }
    }
    expect(road.some(tri => tri.every(([, , z]) => z === -53) && tri.some(([x]) => x < -60))).toBe(false)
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
