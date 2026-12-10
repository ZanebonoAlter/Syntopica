import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AppGlassSurface from './AppGlassSurface.vue'

const component = readFileSync('app/components/ui/AppGlassSurface.vue', 'utf8')
const theme = readFileSync('app/assets/css/main.css', 'utf8')
const selector = '.app-glass-surface'

describe('AppGlassSurface', () => {
  it('renders a div with its slot and forwards root attributes', () => {
    const wrapper = mount(AppGlassSurface, {
      attrs: { class: 'station', id: 'hud', 'aria-label': '建筑状态' },
      slots: { default: '任务状态' },
    })

    expect(wrapper.element.tagName).toBe('DIV')
    expect(wrapper.classes()).toEqual(['app-glass-surface', 'station'])
    expect(wrapper.attributes('id')).toBe('hud')
    expect(wrapper.attributes('aria-label')).toBe('建筑状态')
    expect(wrapper.text()).toBe('任务状态')
  })

  it('renders the element specified by as without forwarding as as an attribute', () => {
    const wrapper = mount(AppGlassSurface, { props: { as: 'section' } })

    expect(wrapper.element.tagName).toBe('SECTION')
    expect(wrapper.attributes('as')).toBeUndefined()
  })
})

describe('AppGlassSurface styles', () => {
  let sheet: HTMLStyleElement
  let rules: CSSRule[]

  beforeEach(() => {
    sheet = document.createElement('style')
    sheet.textContent = component.match(/<style scoped>([\s\S]+)<\/style>/)?.[1] ?? ''
    document.head.append(sheet)
    rules = Array.from(sheet.sheet!.cssRules)
  })

  afterEach(() => sheet.remove())

  function styleFor(rules: CSSRule[], target: string) {
    const rule = rules.find((rule): rule is CSSStyleRule =>
      rule instanceof CSSStyleRule && rule.selectorText === target,
    )
    if (!rule) throw new Error(`Missing style rule for ${target}`)
    return rule.style
  }

  it.each([
    ['无模糊支持', CSSSupportsRule, 'not (backdrop-filter: blur(1px))'],
    ['减少透明', CSSMediaRule, '(prefers-reduced-transparency: reduce)'],
  ] as const)('%s时仅替换底色并关闭模糊', (_name, ruleType, condition) => {
    // Happy DOM 不模拟合成；只把该条件命中的声明叠加到基态。
    const fallback = rules.find((rule): rule is CSSSupportsRule | CSSMediaRule =>
      rule instanceof ruleType && rule.conditionText === condition,
    )
    expect(fallback).toBeDefined()
    const base = styleFor(rules, selector)
    const override = styleFor(Array.from(fallback!.cssRules), selector)
    expect(base.backgroundColor).toBe('var(--glass-bg)')
    expect(base.getPropertyValue('backdrop-filter')).toBe('blur(var(--glass-blur)) saturate(var(--glass-saturate))')
    expect(Object.fromEntries(Array.from(override, key => [key, override.getPropertyValue(key)]))).toEqual({
      'background-color': 'var(--glass-card)',
      'backdrop-filter': 'none',
    })
  })

  it('draws both edges with borders and uses one outer shadow per theme', () => {
    const base = styleFor(rules, selector)
    const highlight = styleFor(rules, `${selector}::before`)
    expect(base.getPropertyValue('border-color')).toBe('var(--glass-edge)')
    expect(highlight.getPropertyValue('border-color')).toBe('var(--glass-highlight)')
    expect(highlight.getPropertyValue('box-shadow')).toBe('')
    expect(base.getPropertyValue('box-shadow')).toBe('var(--glass-shadow)')

    const shadows = Array.from(theme.matchAll(/--glass-shadow:\s*([^;]+);/g), match => match[1])
    expect(shadows).toHaveLength(2)
    for (const shadow of shadows) {
      expect(shadow).toMatch(/^0 12px 32px rgba\([^)]+\)$/)
    }
  })
})
