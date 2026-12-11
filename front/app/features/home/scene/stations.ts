/**
 * 十站定义。坐标真源是 `ui-prototype/coastal-daynight/HANDOFF.md` §1，不得另造：
 * 纵轴 = 业务顺序，海（+z 南）→ 港岸 → 加工台地 → 版块带 → 产出带 → 城界（-z 北）。
 *
 * 世界坐标里的锚点（建筑顶部上方）取决于实际建出来的几何高度，由 `buildCity` 在建站时
 * 按 `pickRadius` 收集站体顶点算出，不在这里写死。
 */
import type { StationPoint } from './types'

export type StationId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

/** 有停机信号的站：③④ 认 `isPipelineHalted()`，⑨ 认 `capabilityState('feed_discovery')`；只有它们建站级开关。 */
export const HALT_STATIONS = [3, 4, 9] as const
export type HaltStationId = (typeof HALT_STATIONS)[number]
/** 有脉搏的机构：② 门机 / ③ 压头 / ④ 烟。 */
export type PulseStationId = 2 | 3 | 4

export function isHaltStation(id: StationId): id is HaltStationId {
  return (HALT_STATIONS as readonly StationId[]).includes(id)
}

export interface StationDef {
  id: StationId
  /** 编号字形（①–⑩）；徽章文本只含它和站名 */
  mark: string
  name: string
  subtitle: string
  x: number
  z: number
  /** 站体拾取半径：只认落在中心这个半径内的顶点，用来算包围盒与顶部锚点 */
  pickRadius: number
}

export const STATION_DEFS: readonly StationDef[] = [
  { id: 1, mark: '①', name: '订阅源', subtitle: '信源港', x: -38, z: 9.6, pickRadius: 9 },
  { id: 2, mark: '②', name: '抓取码头', subtitle: '抓取码头', x: -5, z: 7.2, pickRadius: 8 },
  { id: 3, mark: '③', name: '打标车间', subtitle: '打标车间', x: 22, z: -6, pickRadius: 8 },
  { id: 4, mark: '④', name: '向量炉', subtitle: '向量炉', x: 46, z: -6, pickRadius: 7 },
  { id: 5, mark: '⑤', name: '标签库', subtitle: '标签库', x: 66, z: -6, pickRadius: 9 },
  { id: 6, mark: '⑥', name: '文章搜索', subtitle: '站内搜索', x: 26, z: -74, pickRadius: 9 },
  { id: 7, mark: '⑦', name: '叙事工坊', subtitle: '版块区', x: 105.8, z: -22.1, pickRadius: 14 },
  { id: 8, mark: '⑧', name: '日报', subtitle: '日报社', x: 86, z: -45.5, pickRadius: 8 },
  { id: 9, mark: '⑨', name: '发现订阅源', subtitle: '订阅咨询处', x: 22, z: -45.5, pickRadius: 7 },
  { id: 10, mark: '⑩', name: '读日报', subtitle: '读者阅览室', x: 42, z: -45.5, pickRadius: 8 },
]

export const STATION_COUNT = 10

/** 主环（闭环）：① → ② → ③ → ④ → ⑤ → ⑦ → ⑧ → ⑩ → ⑨ → ① */
export const MAIN_LOOP: readonly StationId[] = [1, 2, 3, 4, 5, 7, 8, 10, 9, 1]
/** 支线：⑤ → ⑥，只读检索，不把物料搬回主环 */
export const BRANCH: readonly (readonly [from: StationId, to: StationId])[] = [[5, 6]]

export function stationById(id: StationId): StationDef {
  const def = STATION_DEFS[id - 1]
  if (!def) throw new Error(`[home-scene] 未知站点 ${id}`)
  return def
}

export function stationTitle(id: StationId): string {
  const { name, subtitle } = stationById(id)
  return name === subtitle ? name : `${name} · ${subtitle}`
}

export type StationPoints = Record<StationId, StationPoint>

export function emptyStationPoints(): StationPoints {
  const out = {} as StationPoints
  for (const def of STATION_DEFS) out[def.id] = { x: 0, y: 0, inFrustum: false }
  return out
}
