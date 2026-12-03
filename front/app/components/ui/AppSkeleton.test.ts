import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AppSkeleton from './AppSkeleton.vue'

describe('AppSkeleton', () => {
  it('text 默认隐藏于辅助技术，按 lines 渲染共享 shimmer 行', () => {
    const wrapper = mount(AppSkeleton, { props: { lines: 3 } })
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    const lines = wrapper.findAll('.app-skeleton__line')
    expect(lines).toHaveLength(3)
    expect(lines.every(line => line.classes().includes('animate-skeleton'))).toBe(true)
    expect(wrapper.classes()).toContain('app-skeleton--text')
  })

  it('rect / circle 形态与尺寸正确，label 提供可访问名称', () => {
    const rect = mount(AppSkeleton, { props: { variant: 'rect', width: 120, height: 56 } })
    expect(rect.classes()).toContain('app-skeleton--rect')
    expect(rect.attributes('style')).toContain('width: 120px')
    expect(rect.attributes('style')).toContain('height: 56px')

    const circle = mount(AppSkeleton, { props: { variant: 'circle', label: '正在加载' } })
    expect(circle.classes()).toContain('app-skeleton--circle')
    expect(circle.attributes('role')).toBe('img')
    expect(circle.attributes('aria-label')).toBe('正在加载')
    expect(circle.attributes('aria-hidden')).toBeUndefined()
  })
})
