export const DAY_SECONDS = 96
const TIMELINE_END_HOUR = 23.99

export type ClockMode = 'live' | 'demo' | 'frozen'

interface ClockOptions {
  now?: () => number
  playing?: boolean | (() => boolean)
}

export interface DayClock {
  /** 0–24 的小时数（恒在 [0, 24) 内） */
  hour: number
  playing: boolean
  readonly mode: ClockMode
  tick(dt: number): void
  setHour(hour: number): void
  goNow(): void
  toggleDemo(): void
}

export function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24
}

export function createClock(options: ClockOptions | boolean = {}): DayClock {
  const { now = () => Date.now(), playing: autoPlay = true } = typeof options === 'boolean' ? { playing: options } : options
  const date = new Date()
  function localHour(): number {
    date.setTime(now())
    return date.getHours() + (date.getMinutes() * 60_000 + date.getSeconds() * 1_000 + date.getMilliseconds()) / 3_600_000
  }

  let mode: ClockMode = 'live'
  // 拖动只定格当前画面，不覆盖用户之前明确选择的播放 / 暂停。
  let playPreference: boolean | undefined
  const clock: DayClock = {
    hour: localHour(),
    get mode() { return mode },
    get playing() {
      return mode !== 'frozen' && (playPreference ?? (mode === 'demo' || (typeof autoPlay === 'function' ? autoPlay() : autoPlay)))
    },
    set playing(value) { playPreference = value },
    tick(dt) {
      if (!clock.playing) return
      if (mode === 'live') clock.hour = localHour()
      if (mode === 'demo') clock.hour = (clock.hour + 24 * Math.min(0.5, Math.max(0, dt)) / DAY_SECONDS) % 24
    },
    setHour(hour) {
      // 滑杆最右端停在当日最后一格，不回绕到次日 0 点。
      clock.hour = hour === 24 ? TIMELINE_END_HOUR : wrapHour(hour)
      mode = 'frozen'
    },
    goNow() {
      mode = 'live'
      clock.hour = localHour()
    },
    toggleDemo() {
      if (mode === 'demo') clock.goNow()
      else mode = 'demo'
    },
  }
  return clock
}

export function setClockHour(clock: DayClock, hour: number): void {
  clock.setHour(hour)
}

export function toggleClock(clock: DayClock): void {
  if (clock.mode !== 'frozen') clock.playing = !clock.playing
}

/** 顶栏时钟文本 `HH:MM`：向下取整到分钟，加 1e-6 吸掉浮点误差（17.0 时不会显示成 16:59）。 */
export function formatClock(hour: number, mode: ClockMode = 'frozen'): string {
  // 滑杆 max=24，但内部 hour 恒在 [0, 24)；最右格用 24:00 表达当日结尾。
  if (mode === 'frozen' && hour >= TIMELINE_END_HOUR && hour < 24) return '24:00'
  const m = Math.floor(wrapHour(hour) * 60 + 1e-6)
  const hh = String(Math.floor(m / 60)).padStart(2, '0')
  const mm = String(m % 60).padStart(2, '0')
  return `${hh}:${mm}`
}
