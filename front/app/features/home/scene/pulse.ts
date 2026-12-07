import { POLL_HOT_INTERVAL_MS } from '~/composables/usePollBundle'

export interface PulseSample {
  cycle: number
  observedAt: number
  total: number
  /** 打标与向量的计数按服务器本地日期重置，入库滚动窗不填。 */
  day?: string
}

// 原型的 3 / 12 / 24 档；K 抬到 0.5，让三档在 EMA 和 0.05 门槛后仍可辨。
const BASE_PER_MIN = 12
const GAIN = 0.5
const EMA_ALPHA = 0.5
const MIN_RATE_CHANGE = 0.05

function pulsePerMinute(previous: PulseSample, current: PulseSample): number | null {
  const elapsed = current.observedAt - previous.observedAt
  const delta = current.total - previous.total
  if (!Number.isFinite(elapsed) || elapsed < POLL_HOT_INTERVAL_MS || !Number.isFinite(delta) || delta < 0) return null
  if (previous.day && current.day && previous.day !== current.day) return null
  return delta * (60_000 / elapsed)
}

export function createPulse() {
  let previous: PulseSample | null = null
  let lastCycle: number | undefined
  let smoothed = 1
  let rate = 1
  return {
    get rate() { return rate },
    sample(current: PulseSample | null): number | null {
      if (current) {
        if (lastCycle !== undefined && current.cycle <= lastCycle) return null
        lastCycle = current.cycle
      }
      const last = previous
      previous = current
      if (!current || !last) return null
      const perMinute = pulsePerMinute(last, current)
      if (perMinute === null) return null
      const target = Math.min(2, Math.max(0.4, 1 + GAIN * perMinute / BASE_PER_MIN))
      smoothed += (target - smoothed) * EMA_ALPHA
      if (Math.abs(smoothed - rate) >= MIN_RATE_CHANGE) rate = smoothed
      return rate
    },
  }
}
