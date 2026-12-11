type Box = Pick<DOMRectReadOnly, 'left' | 'top' | 'right' | 'bottom'>

const GAP = 8
const MAX_SHIFT = 96
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** 锚点自己不能当障碍物：否则「上方」可用高度恒等于到锚点的距离、「下方」直接算成负数。 */
function withoutAnchor(obstacles: readonly Box[], anchor: Box): readonly Box[] {
  return obstacles.filter(o => !(Math.abs(o.left - anchor.left) < 0.5 && Math.abs(o.top - anchor.top) < 0.5
    && Math.abs(o.right - anchor.right) < 0.5 && Math.abs(o.bottom - anchor.bottom) < 0.5))
}

export function fitStationCard(anchorIn: Box, obstaclesIn: readonly Box[], area: Box, width: number, naturalHeight: number) {
  if (width > area.right - area.left) return null
  const anchor = anchorIn
  const obstacles = withoutAnchor(obstaclesIn, anchor)
  const centerX = clamp((anchor.left + anchor.right - width) / 2, area.left, area.right - width)
  const centerY = (anchor.top + anchor.bottom) / 2
  const minX = Math.max(area.left, centerX - MAX_SHIFT)
  const maxX = Math.min(area.right - width, centerX + MAX_SHIFT)
  const xs = [...new Set([centerX, minX, maxX, ...obstacles.flatMap(o => [o.left - width - GAP, o.right + GAP])])]
    .filter(x => x >= minX && x <= maxX)
    .sort((a, b) => Math.abs(a - centerX) - Math.abs(b - centerX))
  const blockers = (x: number) => obstacles.filter(o => x + width > o.left - GAP && x < o.right + GAP)
  const above = anchor.top - GAP
  const below = anchor.bottom + GAP
  const candidates = [true, false].flatMap(up => xs.map((x) => {
    const edge = up ? above : below
    const limit = blockers(x).reduce((y, o) => {
      if (up && o.top - GAP < edge) return Math.max(y, o.bottom + GAP)
      if (!up && o.bottom + GAP > edge) return Math.min(y, o.top - GAP)
      return y
    }, up ? area.top : area.bottom)
    const height = up ? edge - limit : limit - edge
    return { x, y: up ? edge - Math.min(height, naturalHeight) : edge, height }
  }))
  // 紧贴锚点放不下时，允许「越过挡路的那排徽章」再摆：
  // 否则像 ⑧（下方同一行有 ⑤⑤⑦⑦ 与 ⑩）只能挤在锚点上方两百多像素里。
  for (const x of xs) {
    const bs = blockers(x)
    const stackedBelow = bs.map(o => o.bottom + GAP).filter(v => v > below)
    const stackedAbove = bs.map(o => o.top - GAP).filter(v => v < above)
    if (stackedBelow.length > 0) {
      const start = Math.max(...stackedBelow)
      const height = area.bottom - start
      if (height > 0) candidates.push({ x, y: start, height })
    }
    if (stackedAbove.length > 0) {
      const end = Math.min(...stackedAbove)
      const height = end - area.top
      if (height > 0) candidates.push({ x, y: area.top, height })
    }
  }
  for (const x of [anchor.right + GAP, anchor.left - width - GAP]) {
    if (x < area.left || x + width > area.right) continue
    let top = area.top
    for (const bottom of [...blockers(x).sort((a, b) => a.top - b.top), { top: area.bottom + GAP, bottom: area.bottom }]) {
      const end = Math.min(area.bottom, bottom.top - GAP)
      const height = end - top
      const visibleHeight = Math.min(height, naturalHeight)
      const centered = centerY - visibleHeight / 2
      const y = clamp(centered, top, end - visibleHeight)
      if (height > 0 && Math.abs(y - centered) <= MAX_SHIFT) candidates.push({ x, y, height })
      top = Math.max(top, bottom.bottom + GAP)
    }
  }
  // Stable order breaks equal budgets: above, below, right, then left.
  return candidates.reduce<(typeof candidates)[number] | null>(
    (best, c) => c.height > (best?.height ?? 0) && c.y >= area.top && c.y + Math.min(c.height, naturalHeight) <= area.bottom ? c : best, null,
  )
}

export function placeStationCard(anchorIn: Box, obstaclesIn: readonly Box[], area: Box, width: number, height: number) {
  if (width > area.right - area.left || height > area.bottom - area.top) return null
  const anchor = anchorIn
  const obstacles = withoutAnchor(obstaclesIn, anchor)
  const centerX = (anchor.left + anchor.right - width) / 2
  const centerY = (anchor.top + anchor.bottom - height) / 2
  function aligned(center: number, min: number, max: number, offsets: number[]) {
    return [...new Set([center, min, max, ...offsets].map(value => Math.min(max, Math.max(min, value))))]
      .filter(value => Math.abs(value - Math.min(max, Math.max(min, center))) <= MAX_SHIFT)
      .sort((a, b) => Math.abs(a - center) - Math.abs(b - center))
  }
  const xs = aligned(centerX, area.left, area.right - width,
    obstacles.flatMap(o => [o.left - width - GAP, o.right + GAP]))
  const ys = aligned(centerY, area.top, area.bottom - height,
    obstacles.flatMap(o => [o.top - height - GAP, o.bottom + GAP]))
  const above = anchor.top - height - GAP
  const below = anchor.bottom + GAP
  const left = anchor.left - width - GAP
  const right = anchor.right + GAP
  const candidates = [
    ...xs.flatMap(x => [{ x, y: above }, { x, y: below }]),
    ...ys.flatMap(y => [{ x: right, y }, { x: left, y }]),
  ]
  return candidates.find(({ x, y }) => x >= area.left && y >= area.top
    && x + width <= area.right && y + height <= area.bottom
    && obstacles.every(o => x + width <= o.left - GAP || x >= o.right + GAP
      || y + height <= o.top - GAP || y >= o.bottom + GAP)) ?? null
}
