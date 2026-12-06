export const TRUNK_POLYLINE = [
  [35.6, -40.6], [33, -41.8], [29.5, -44.6], [25.5, -46.6], [22, -48.6],
  [22, -55], [-20, -55], [-62, -55], [-62, -30], [-62, -6], [-62, 7.4], [-46, 7.4],
] as const

const westCorner = TRUNK_POLYLINE[7]
const quayCorner = TRUNK_POLYLINE[10]

// 纵街止于岸坡底；不在岸边的两段路之间铺箭头。
export const TRUNK_ARROW_SEGMENTS = [
  [TRUNK_POLYLINE[5], westCorner],
  [westCorner, [quayCorner[0], 6]],
  [quayCorner, TRUNK_POLYLINE[11]],
] as const
