const refluxPort = [17.4, -41.7] as const
const laneEntry = [17.4, -36.8] as const
const westLane = [-62, -36.8] as const

export const TRUNK_POLYLINE = [
  refluxPort, laneEntry, westLane, [-62, -6], [-62, 7.4], [-46, 7.4],
] as const

// 纵街止于岸坡底；不在岸边的两段路之间铺标线。回流道标线与全城统一走虚线（只能沿直线段铺）。
// R5 段不单独画线：主干道沿用全城车道中线，回流车沿车道走，不再半路起头第二条平行线。
export const TRUNK_DASH_SEGMENTS = [
  [[-62, -32], [-62, 6]],
  [[-62, 7.4], [-46, 7.4]],
] as const

/** ⑤→⑥ 空中航线（x, y, z）：⑤ 屋顶上方起飞 → 原走廊上空（巡航 y≈16.5，高于 ⑤ 穹顶与灯座）→ ⑥ 塔身东北侧收。 */
export const AIR_ROUTE = [
  [66, 14.3, -6], [60.4, 16.5, -10.4], [56.4, 16.5, -30], [56.4, 16.5, -56],
  [54, 16.2, -63], [44, 16, -66], [36, 15.8, -69], [29.5, 15.5, -70.5],
] as const
