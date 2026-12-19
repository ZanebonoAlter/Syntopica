import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { RadarBoard } from '~/api'
import HomeBoardHoverCard from './HomeBoardHoverCard.vue'

function makeBoard(overrides: Partial<RadarBoard> = {}): RadarBoard {
  return {
    boardId: '1',
    label: '俄乌冲突',
    tagCount: 83,
    reportDate: '2026-12-15',
    reportTitle: '',
    reportArticleCount: null,
    reportEventCount: null,
    todayClues: null,
    last3Clues: 12,
    prev3Clues: 8,
    attention: 10,
    heatRuleVersion: '',
    clueDays: null,
    dataDelayed: false,
    dataUnavailable: false,
    lanes: [],
    ...overrides,
  }
}

describe('HomeBoardHoverCard', () => {
  it('缺数不列该项：attention / 环比未知时不渲染占位横线与关注度', () => {
    const wrapper = mount(HomeBoardHoverCard, {
      props: { board: makeBoard({ attention: null, last3Clues: null, prev3Clues: null }) },
    })
    expect(wrapper.text()).not.toContain('\u2014')
    expect(wrapper.text()).not.toContain('关注度')
    expect(wrapper.find('.board-card__attention').exists()).toBe(false)
    expect(wrapper.find('.board-card__trend').exists()).toBe(false)
  })

  it('数据齐全时照常显示关注度与环比', () => {
    const wrapper = mount(HomeBoardHoverCard, { props: { board: makeBoard() } })
    expect(wrapper.get('.board-card__attention').text()).toBe('10.0')
    expect(wrapper.get('.board-card__trend').text()).toBe('+50%')
  })
})
