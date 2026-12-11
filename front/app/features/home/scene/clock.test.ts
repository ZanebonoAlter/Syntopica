import { describe, expect, it, vi } from 'vitest'
import { createClock, formatClock, wrapHour } from './clock'
import type { ClockMode } from './clock'

const at = (hour: number, minute = 0) => new Date(2026, 11, 5, hour, minute).getTime()

describe('场景时钟', () => {
  it('默认跟本机时间走，每次 tick 取 now，不随 dt 累积', () => {
    const now = vi.fn(() => at(15, 30))
    const clock = createClock({ now })
    expect(clock.mode).toBe('live')
    expect(clock.hour).toBe(15.5)
    clock.tick(100)
    expect(clock.hour).toBe(15.5)
    now.mockReturnValue(at(19, 15))
    clock.tick(0)
    expect(clock.hour).toBe(19.25)
    expect(now).toHaveBeenCalledTimes(3)
  })

  it('演示 96 秒走一昼夜，单帧最多积 0.5 秒且不倒走', () => {
    const clock = createClock({ now: () => at(15) })
    clock.toggleDemo()
    expect(clock.mode).toBe('demo')
    for (let i = 0; i < 191; i++) clock.tick(0.5)
    expect(clock.hour).toBe(14.875)
    clock.tick(10)
    expect(clock.hour).toBe(15)
    clock.tick(-1)
    expect(clock.hour).toBe(15)
  })

  it('拖动进入定格；现在立即回本机时刻并继续实时走', () => {
    const now = vi.fn(() => at(15))
    const clock = createClock({ now })
    clock.setHour(21.5)
    expect(clock.mode).toBe('frozen')
    expect(clock.playing).toBe(false)
    clock.tick(1)
    expect(clock.hour).toBe(21.5)
    now.mockReturnValue(at(16, 15))
    clock.goNow()
    expect(clock.mode).toBe('live')
    expect(clock.hour).toBe(16.25)
    expect(clock.playing).toBe(true)
    now.mockReturnValue(at(16, 30))
    clock.tick(0)
    expect(clock.hour).toBe(16.5)
  })

  it('手动开启演示可覆盖减动默认值，关闭立即回实际时刻并恢复减动默认值', () => {
    const now = vi.fn(() => at(15))
    const clock = createClock({ playing: false, now })
    expect(clock.hour).toBe(15)
    expect(clock.playing).toBe(false)
    clock.toggleDemo()
    expect(clock.mode).toBe('demo')
    expect(clock.playing).toBe(true)
    clock.tick(0.5)
    expect(clock.hour).toBe(15.125)
    now.mockReturnValue(at(17))
    clock.toggleDemo()
    expect(clock.mode).toBe('live')
    expect(clock.hour).toBe(17)
    expect(clock.playing).toBe(false)
  })

  it.each<ClockMode>(['live', 'demo', 'frozen'])('暂停时 %s 不推进', (mode) => {
    const now = vi.fn(() => at(15))
    const clock = createClock({ now })
    clock.playing = false
    if (mode === 'demo') clock.toggleDemo()
    if (mode === 'frozen') clock.setHour(15)
    now.mockReturnValue(at(16))
    clock.tick(1)
    expect(clock.mode).toBe(mode)
    expect(clock.playing).toBe(false)
    expect(clock.hour).toBe(15)
    expect(now).toHaveBeenCalledTimes(1)
  })

  it('拖到滑杆最右端显示 24:00，不回绕到 0；实时仍显示真实分钟', () => {
    const clock = createClock()
    clock.setHour(24)
    expect(clock.hour).toBe(23.99)
    expect(formatClock(clock.hour, clock.mode)).toBe('24:00')
    expect(formatClock(clock.hour, 'live')).toBe('23:59')
  })

  it('超出 24 或负数的小时折回 [0, 24)', () => {
    expect(wrapHour(25)).toBe(1)
    expect(wrapHour(-1)).toBe(23)
    expect(wrapHour(24)).toBe(0)
    const clock = createClock()
    clock.setHour(25.5)
    expect(clock.hour).toBe(1.5)
    clock.setHour(-0.5)
    expect(clock.hour).toBe(23.5)
  })

  it('时钟文本 HH:MM 向下取整到分钟', () => {
    expect(formatClock(16.8)).toBe('16:48')
    expect(formatClock(17)).toBe('17:00')
    expect(formatClock(0.5)).toBe('00:30')
    expect(formatClock(21.999)).toBe('21:59')
    expect(formatClock(24.1)).toBe('00:06')
  })
})
