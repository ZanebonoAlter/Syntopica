/** 场景层共用的小数学函数（纯函数，无 three 依赖）。 */

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

export function smooth(t: number): number {
  const k = clamp(t, 0, 1)
  return k * k * (3 - 2 * k)
}

export function smoothstep(a: number, b: number, v: number): number {
  return smooth((v - a) / (b - a))
}

/** 由两个整数参数决定的稳定伪随机（0–1），动效分档用；不占建城的 rnd 序列。 */
export function hash1(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}
