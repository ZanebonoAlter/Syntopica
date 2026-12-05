/**
 * 昼夜时钟契约：DAY = 96s、初始 16.8 时、拖时间轴即暂停、暂停时不走、时钟文本。
 *
 * @see openspec/changes/add-home-pipeline-status-page/specs/home-pipeline-map/spec.md 「渲染栈」
 */
import { describe, expect, it } from 'vitest'
import { DAY_SECONDS, INITIAL_HOUR, advanceClock, createClock, formatClock, setClockHour, toggleClock, wrapHour } from './clock'

describe('dayClock', () => {
  it('初始 16.8 时、96 秒一昼夜', () => {
    expect(INITIAL_HOUR).toBe(16.8)
    expect(DAY_SECONDS).toBe(96)
    const clock = createClock(true)
    expect(clock.hour).toBe(16.8)
    expect(clock.playing).toBe(true)
  })

  it('播放中每 96/24 = 4 秒走一小时', () => {
    const clock = createClock(true)
    advanceClock(clock, 4)
    expect(clock.hour).toBeCloseTo(17.8, 10)
    for (let i = 0; i < 24; i++) advanceClock(clock, 4) // 再走一整天回到同一时刻
    expect(clock.hour).toBeCloseTo(17.8, 10)
  })

  it('暂停时不动', () => {
    const clock = createClock(false)
    advanceClock(clock, 40)
    expect(clock.hour).toBe(INITIAL_HOUR)
  })

  it('拖时间轴：定位并暂停；空格切换播放', () => {
    const clock = createClock(true)
    setClockHour(clock, 21.5)
    expect(clock.hour).toBe(21.5)
    expect(clock.playing).toBe(false)
    advanceClock(clock, 4)
    expect(clock.hour).toBe(21.5)
    toggleClock(clock)
    expect(clock.playing).toBe(true)
    advanceClock(clock, 4)
    expect(clock.hour).toBeCloseTo(22.5, 10)
    toggleClock(clock)
    expect(clock.playing).toBe(false)
  })

  it('拖到滑杆最右端停在 23.99，不回绕到 0', () => {
    const clock = createClock(true)
    setClockHour(clock, 24)
    expect(clock.hour).toBe(23.99)
    expect(clock.playing).toBe(false)
    expect(formatClock(clock.hour)).toBe('24:00')
  })

  it('超出 24 或负数的小时折回 [0, 24)', () => {
    expect(wrapHour(25)).toBe(1)
    expect(wrapHour(-1)).toBe(23)
    expect(wrapHour(24)).toBe(0)
    const clock = createClock(true)
    setClockHour(clock, 25.5)
    expect(clock.hour).toBe(1.5)
    setClockHour(clock, -0.5)
    expect(clock.hour).toBe(23.5)
  })

  it('时钟文本 HH:MM 向下取整到分钟', () => {
    expect(formatClock(16.8)).toBe('16:48')
    expect(formatClock(17)).toBe('17:00')
    expect(formatClock(0.5)).toBe('00:30')
    expect(formatClock(21.999)).toBe('21:59')
    expect(formatClock(23.99)).toBe('24:00')
    expect(formatClock(24.1)).toBe('00:06')
  })
})
