/** 昼夜时钟的纯状态：96 秒一昼夜，初始 16.8 时；拖时间轴即暂停，空格切换播放。 */

export const DAY_SECONDS = 96
export const INITIAL_HOUR = 16.8
const TIMELINE_END_HOUR = 23.99

export interface DayClock {
  /** 0–24 的小时数（恒在 [0, 24) 内） */
  hour: number
  playing: boolean
}

export function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24
}

export function createClock(playing = true): DayClock {
  return { hour: INITIAL_HOUR, playing }
}

export function advanceClock(clock: DayClock, dt: number): void {
  if (!clock.playing) return
  clock.hour = wrapHour(clock.hour + (dt * 24) / DAY_SECONDS)
}

/** 拖时间轴：定位到给定小时并暂停；滑杆最右端停在当日最后一格，不回绕到次日 0 点。 */
export function setClockHour(clock: DayClock, hour: number): void {
  clock.hour = hour === 24 ? TIMELINE_END_HOUR : wrapHour(hour)
  clock.playing = false
}

export function toggleClock(clock: DayClock): void {
  clock.playing = !clock.playing
}

/** 顶栏时钟文本 `HH:MM`：向下取整到分钟，加 1e-6 吸掉浮点误差（17.0 时不会显示成 16:59）。 */
export function formatClock(hour: number): string {
  // 滑杆 max=24，但内部 hour 恒在 [0, 24)；最右格用 24:00 表达当日结尾。
  if (hour >= TIMELINE_END_HOUR && hour < 24) return '24:00'
  const m = Math.floor(wrapHour(hour) * 60 + 1e-6)
  const hh = String(Math.floor(m / 60)).padStart(2, '0')
  const mm = String(m % 60).padStart(2, '0')
  return `${hh}:${mm}`
}
