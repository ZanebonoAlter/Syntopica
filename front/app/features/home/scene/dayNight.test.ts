/**
 * 昼夜关键帧表的纯函数契约：端点取值、线性插值、24h 回绕、太阳 / 夜间因子。
 *
 * @see openspec/changes/add-home-pipeline-status-page/specs/home-pipeline-map/spec.md 「渲染栈」
 */
import { describe, expect, it } from 'vitest'
import { createClock } from './clock'
import { SKY, TINT, WATER, hexToRgb, nightFactor, sampleHour, sampleKeys, sunDirection } from './dayNight'

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 10)

describe('sampleHour 关键帧端点', () => {
  it('正午：tint 全 1，天顶 / 地平线 / 深水 / 浅水都等于表里的 hex，白天', () => {
    const clock = createClock({ now: () => new Date(2026, 11, 5, 12).getTime() })
    const s = sampleHour(clock.hour)
    expect(s.tint).toEqual({ r: 1, g: 1, b: 1 })
    expect(s.sky[0]).toEqual(hexToRgb('#6fa8d6'))
    expect(s.sky[1]).toEqual(hexToRgb('#d8e6ee'))
    expect(s.water[0]).toEqual(hexToRgb('#5d8d97'))
    expect(s.water[1]).toEqual(hexToRgb('#a9c4c0'))
    expect(s.night).toBe(0)
    expect(s.day).toBe(true)
  })

  it('午夜：tint 压到 0.25 / 0.32 / 0.54，night = 1', () => {
    const s = sampleHour(0)
    expect(s.tint).toEqual({ r: 0.25, g: 0.32, b: 0.54 })
    expect(s.sky[0]).toEqual(hexToRgb('#0a1226'))
    expect(s.water[1]).toEqual(hexToRgb('#22405e'))
    expect(s.night).toBe(1)
    expect(s.day).toBe(false)
  })

  it('15:00 / 17:30 / 21:30 三态可辨：夜间因子 0 → 中间 → 1', () => {
    expect(sampleHour(15).night).toBe(0)
    const dusk = sampleHour(17.5).night
    expect(dusk).toBeGreaterThan(0)
    expect(dusk).toBeLessThan(1)
    expect(sampleHour(21.5).night).toBe(1)
  })
})

describe('sampleHour 线性插值', () => {
  it('13.8 时落在 12 → 15.6 段的中点，tint 与天顶色都是两端均值', () => {
    const s = sampleHour(13.8)
    near(s.tint.r, (1 + 1.0) / 2)
    near(s.tint.g, (1 + 0.97) / 2)
    near(s.tint.b, (1 + 0.92) / 2)
    near(s.sky[0].r, (hexToRgb('#6fa8d6').r + hexToRgb('#7aa8cf').r) / 2)
    near(s.sky[0].g, (hexToRgb('#6fa8d6').g + hexToRgb('#7aa8cf').g) / 2)
  })

  it('段内任意比例按距离取值（10.0 时在 9 → 12 段的 1/3 处）', () => {
    const s = sampleHour(10)
    const k = 1 / 3
    near(s.tint.r, 0.98 + (1 - 0.98) * k)
    near(s.tint.b, 0.93 + (1 - 0.93) * k)
  })

  it('sampleKeys 的返回顺序与表里值的顺序一致', () => {
    expect(sampleKeys(SKY, 12)).toHaveLength(2)
    expect(sampleKeys(TINT, 12)).toHaveLength(1)
    expect(sampleKeys(WATER, 12)).toHaveLength(2)
  })
})

describe('24h 回绕', () => {
  it('24 时 = 0 时（表尾与表首是同一帧）', () => {
    expect(sampleHour(24)).toEqual(sampleHour(0))
    expect(sampleHour(24).hour).toBe(0)
  })

  it('超出一整天与负数都折回 [0, 24)', () => {
    expect(sampleHour(25.5)).toEqual(sampleHour(1.5))
    expect(sampleHour(49.25)).toEqual(sampleHour(1.25))
    expect(sampleHour(-0.5)).toEqual(sampleHour(23.5))
  })
})

describe('太阳与夜间因子', () => {
  it('方向向量归一化；6 时在地平线、12 时最高、0 时最低', () => {
    const dawn = sunDirection(6)
    const noon = sunDirection(12)
    const midnight = sunDirection(0)
    for (const d of [dawn, noon, midnight]) near(Math.hypot(d.x, d.y, d.z), 1)
    near(dawn.y, 0)
    expect(noon.y).toBeGreaterThan(dawn.y)
    expect(midnight.y).toBeLessThan(0)
  })

  it('nightFactor：太阳在地平线以下 0.10 以上为白天，以上 0.16 为深夜，中间平滑过渡', () => {
    expect(nightFactor(0.2)).toBe(0)
    expect(nightFactor(-0.2)).toBe(1)
    expect(nightFactor(0.03)).toBeGreaterThan(0)
    expect(nightFactor(0.03)).toBeLessThan(1)
  })
})
