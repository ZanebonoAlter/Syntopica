import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import AppProgress from './AppProgress.vue'

describe('AppProgress 可访问性契约', () => {
  it('单段进度带可访问名及范围', () => {
    const wrapper = mount(AppProgress, { props: { label: '打标进度', value: 3, max: 8 } })
    const bar = wrapper.get('[role="progressbar"]')

    expect(bar.attributes()).toMatchObject({
      'aria-label': '打标进度',
      'aria-valuemin': '0',
      'aria-valuenow': '3',
      'aria-valuemax': '8',
    })
  })

  it('今日完成与排队共享一个范围，渲染为两段', () => {
    const wrapper = mount(AppProgress, {
      props: {
        label: '向量进度',
        value: 30,
        secondary: 10,
        max: 50,
        status: 'warning',
        valueText: '今日完成 30 个标签，排队 10 个标签',
      },
    })
    expect(wrapper.findAll('[role="progressbar"]')).toHaveLength(1)
    const bar = wrapper.get('[role="progressbar"]')

    expect(bar.attributes()).toMatchObject({
      'aria-label': '向量进度',
      'aria-valuemin': '0',
      'aria-valuenow': '30',
      'aria-valuemax': '50',
      'aria-valuetext': '今日完成 30 个标签，排队 10 个标签',
    })
    expect(Array.from(bar.element.children, segment => (segment as HTMLElement).style.inlineSize))
      .toEqual(['60%', '20%'])
  })

  it('不确定态保留可访问名及范围，但没有现在值', () => {
    const wrapper = mount(AppProgress, { props: { label: '打标进度', value: null, max: 12 } })
    const bar = wrapper.get('[role="progressbar"]')

    expect(bar.attributes()).toMatchObject({
      'aria-label': '打标进度',
      'aria-valuemin': '0',
      'aria-valuemax': '12',
    })
    expect(bar.attributes('aria-valuenow')).toBeUndefined()
  })
})
