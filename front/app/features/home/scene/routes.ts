const southCorner = [22, -55] as const
const westCorner = [-62, -55] as const
const quayCorner = [-62, 7.4] as const
const quayEnd = [-46, 7.4] as const

export const TRUNK_POLYLINE = [
  [22, -50], southCorner, [-20, -55], westCorner, [-62, -30], [-62, -6], quayCorner, quayEnd,
] as const

// 纵街止于岸坡底；不在岸边的两段路之间铺箭头。
export const TRUNK_ARROW_SEGMENTS = [
  [southCorner, westCorner],
  [westCorner, [quayCorner[0], 6]],
  [quayCorner, quayEnd],
] as const
