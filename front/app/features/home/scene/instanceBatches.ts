import type { InstancedMesh, Mesh, MeshBasicMaterial } from 'three'
import type { GeoKit } from './geometry'
import { positionOf } from './geometry'
import { LANE_TIER } from './stationHall'
import { FLAP_ROLES } from './stationsTown'
import type { HallParts } from './stationHall'
import type { DiscoveryParts, ReaderParts } from './stationsTown'

interface RoleBatch {
  mesh: InstancedMesh
  used: number
  dirty: boolean
}

/** Keep the original pose/material logic, but submit only visible poses to the matching opaque batch. */
function batch(k: GeoKit, sources: Mesh[], materials: MeshBasicMaterial[]): () => void {
  const geometry = sources[0]!.geometry
  const roles = new Map<MeshBasicMaterial, RoleBatch>(materials.map((material) => {
    const mesh = new k.T.InstancedMesh(geometry, material, sources.length)
    mesh.instanceMatrix.setUsage(k.T.DynamicDrawUsage)
    // Animation moves the populated range; a bounding sphere computed at the first pose is stale.
    mesh.frustumCulled = false
    mesh.count = 0
    k.scene.add(mesh)
    return [material, { mesh, used: 0, dirty: false }]
  }))
  // 工位合批后仍按原组的显隐和局部坐标提交，不能让隐藏跨的货物单独浮出来。
  const parents = sources.map(m => m.parent === k.scene ? null : m.parent)
  const pose = new k.T.Matrix4()
  const outlines = sources.map((source) => {
    // Transparent flap ink keeps its original per-object sorting and shares the face pose.
    const ink = source.children[0]
    if (ink) {
      ink.matrixAutoUpdate = false
      ink.matrix = source.matrix
      k.scene.add(ink)
    }
    source.removeFromParent()
    if (source.geometry !== geometry) {
      k.releaseGeometry(source.geometry)
      source.geometry = geometry
    }
    return ink
  })
  return () => {
    for (const role of roles.values()) {
      role.used = 0
      role.dirty = false
    }
    for (const [i, source] of sources.entries()) {
      const ink = outlines[i]
      if (ink) ink.visible = source.visible
      const parent = parents[i]
      if (!source.visible || parent?.visible === false) continue
      const role = roles.get(source.material as MeshBasicMaterial)!
      source.updateMatrix()
      if (ink) ink.matrixWorldNeedsUpdate = true
      const { mesh } = role
      const index = role.used++
      const data = mesh.instanceMatrix.array
      const matrix = parent ? pose.multiplyMatrices(parent.matrix, source.matrix) : source.matrix
      const elements = matrix.elements
      if (elements.some((value, j) => Math.fround(value) !== data[index * 16 + j])) {
        mesh.setMatrixAt(index, matrix)
        role.dirty = true
      }
    }
    for (const { mesh, used, dirty } of roles.values()) {
      mesh.count = used
      if (dirty) mesh.instanceMatrix.needsUpdate = true
    }
  }
}

export function batchStationMovers(k: GeoKit, hall: HallParts, discovery: DiscoveryParts, reader: ReaderParts): { sync: () => void, syncBays: () => void } {
  // 同角色的窗、屋顶可能同顶点数却不同形，建城时只合并坐标完全相同的件。
  const fixed: Mesh[][] = []
  for (const bay of hall.bays) {
    bay.g.updateMatrix()
    for (const m of bay.fixed) {
      const pos = positionOf(m.geometry).array
      const group = fixed.find(([first]) => {
        if (first!.material !== m.material) return false
        const other = positionOf(first!.geometry).array
        return pos.length === other.length && pos.every((v, i) => v === other[i])
      })
      if (group) group.push(m)
      else fixed.push([m])
    }
  }
  const syncFixed = fixed.map(group => batch(k, group, [group[0]!.material as MeshBasicMaterial]))
  const sync = [
    ...LANE_TIER.map((role, tier) => batch(k, hall.plates.map(row => row[tier]!), [k.matOf(role)])),
    batch(k, hall.beltItems.map(({ m }) => m), ['crateA', ...LANE_TIER].map(role => k.matOf(role))),
    // ⑨ 翻牌与建件时一样用该站的站级开关材质，停机才跟着整站去饱和
    batch(k, discovery.flaps.map(({ m }) => m), FLAP_ROLES.map(role => k.stationMat(9, role))),
    batch(k, reader.papers.map(({ m }) => m), [k.matOf('sign')]),
  ]
  return {
    sync() {
      for (const update of sync) update()
    },
    syncBays() {
      for (const update of syncFixed) update()
    },
  }
}
