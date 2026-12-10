import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AppSkeleton from './AppSkeleton.vue'

function expectSheenOnly(wrapper: ReturnType<typeof mount<typeof AppSkeleton>>, lineCount: number) {
  const lines = wrapper.findAll('.app-skeleton__line')
  expect(lines).toHaveLength(lineCount)
  for (const line of lines) {
    expect(line.classes()).not.toContain('animate-skeleton')
    const sheens = line.findAll(':scope > .app-skeleton__sheen')
    expect(sheens).toHaveLength(1)
    expect(sheens[0]?.classes()).toContain('animate-skeleton')
  }
  expect(wrapper.findAll('.app-skeleton__sheen')).toHaveLength(lineCount)
}

describe('AppSkeleton', () => {
  it('text 默认隐藏于辅助技术，每行只让高光层运动', () => {
    const wrapper = mount(AppSkeleton, { props: { lines: 3 } })
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.classes()).toContain('app-skeleton--text')
    expectSheenOnly(wrapper, 3)
  })

  it('rect / circle 形态与尺寸正确，label 提供可访问名称', () => {
    const rect = mount(AppSkeleton, { props: { variant: 'rect', width: 120, height: 56 } })
    expect(rect.classes()).toContain('app-skeleton--rect')
    expect(rect.attributes('style')).toContain('width: 120px')
    expect(rect.attributes('style')).toContain('height: 56px')
    expectSheenOnly(rect, 1)

    const circle = mount(AppSkeleton, { props: { variant: 'circle', label: '正在加载' } })
    expect(circle.classes()).toContain('app-skeleton--circle')
    expect(circle.attributes('role')).toBe('img')
    expect(circle.attributes('aria-label')).toBe('正在加载')
    expect(circle.attributes('aria-hidden')).toBeUndefined()
    expectSheenOnly(circle, 1)
  })

  it('rect / circle 不传 height 时可见行填满根容器，text 每行仍默认 14px', () => {
    const rect = mount(AppSkeleton, { props: { variant: 'rect', width: 120 } })
    expect(rect.attributes('style')).toContain('height: 56px')
    expect(rect.get('.app-skeleton__line').attributes('style')).toContain('height: 100%')

    const circle = mount(AppSkeleton, { props: { variant: 'circle' } })
    expect(circle.get('.app-skeleton__line').attributes('style')).toContain('height: 100%')

    const text = mount(AppSkeleton)
    expect(text.get('.app-skeleton__line').attributes('style')).toContain('height: 14px')
  })
})
