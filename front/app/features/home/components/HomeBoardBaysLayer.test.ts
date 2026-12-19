import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type { RadarBoard } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'
import type { FrameCallback } from '../scene/sceneRuntime'
import { emptyStationPoints } from '../scene/stations'
import HomeBoardBaysLayer from './HomeBoardBaysLayer.vue'

function makeBoard(boardId: string, label: string): RadarBoard {
  return {
    boardId,
    label,
    tagCount: 3,
    reportDate: '2026-12-15',
    reportTitle: '',
    reportArticleCount: null,
    reportEventCount: null,
    todayClues: null,
    last3Clues: null,
    prev3Clues: null,
    attention: 10,
    heatRuleVersion: '',
    clueDays: null,
    dataDelayed: false,
    dataUnavailable: false,
    lanes: [],
  }
}

const bayAnchors = [
  { x: 120, y: 300, visible: true, index: 0 },
  { x: 220, y: 300, visible: true, index: 1 },
  { x: 320, y: 300, visible: false, index: 2 },
]

function mountLayer(
  boards: RadarBoard[] | null = [makeBoard('1', '版块一'), makeBoard('2', '版块二'), makeBoard('3', '版块三')],
  frameBays: typeof bayAnchors = bayAnchors,
) {
  const bayBoards = boards
    ? boards.map(board => ({ id: board.boardId, lanes: [] }))
    : [{ id: '1', lanes: [] }, { id: '2', lanes: [] }, { id: '3', lanes: [] }]
  let draw: FrameCallback = () => { throw new Error('Scene frame was not subscribed') }
  const wrapper = mount(HomeBoardBaysLayer, {
    props: {
      scene: {
        onFrame: (callback: FrameCallback) => {
          draw = callback
          return () => {}
        },
      },
      boards,
      bayBoards,
    },
    global: { components: { AppButton } },
  })
  const drawFrame = () => {
    draw(emptyStationPoints(), {
      r: 100,
      phi: 0.5,
      anchors: { bays: frameBays, trucks: [] },
    })
  }
  return { wrapper, drawFrame }
}

describe('HomeBoardBaysLayer', () => {
  it('热区数 = 可见跨数；镜头外跨 tabindex=-1 且 aria-hidden', async () => {
    const { wrapper, drawFrame } = mountLayer()
    try {
      drawFrame()
      await nextTick()
      const hits = wrapper.findAll('[data-home-bay]')
      expect(hits).toHaveLength(bayAnchors.length)
      expect(hits.map(hit => hit.attributes('aria-label'))).toEqual(['版块一', '版块二', '版块三'])
      expect(hits[0]!.attributes('tabindex')).toBe('0')
      expect(hits[1]!.attributes('tabindex')).toBe('0')
      expect(hits[2]!.attributes('tabindex')).toBe('-1')
      expect(hits[2]!.attributes('aria-hidden')).toBe('true')
    } finally {
      wrapper.unmount()
    }
  })

  it('hover 出 hover 卡，click emit open-reading', async () => {
    const { wrapper, drawFrame } = mountLayer()
    try {
      drawFrame()
      await nextTick()
      const hit = wrapper.findAll('[data-home-bay]')[0]!
      await hit.trigger('pointerenter')
      await nextTick()
      expect(wrapper.find('[data-home-bay-card]').exists()).toBe(true)
      expect(wrapper.get('[data-home-bay-card]').text()).toContain('版块一')
      // 工位卡独立档位压过站徽章；热区层仍与徽章同档。
      expect(wrapper.get('[data-home-bay-card]').attributes('style')).toContain(`z-index: ${Z_INDEX.homeBayCard}`)
      expect(hit.attributes('style')).toContain(`z-index: ${Z_INDEX.homeBadges}`)
      expect(Z_INDEX.homeBayCard).toBeGreaterThan(Z_INDEX.homeBadges)
      await hit.trigger('pointerleave')
      await nextTick()
      expect(wrapper.find('[data-home-bay-card]').exists()).toBe(false)

      await hit.trigger('click')
      expect(wrapper.emitted('open-reading')).toEqual([[{ boardId: '1' }]])
    } finally {
      wrapper.unmount()
    }
  })

  it('热区宽按相邻跨锚点间距自适应：间距 28px → 宽 24px，点第 4 跨出第 4 块板', async () => {
    const boards = [
      makeBoard('1', '版块一'), makeBoard('2', '版块二'), makeBoard('3', '版块三'), makeBoard('4', '版块四'),
    ]
    const anchors = boards.map((_, i) => ({ x: 100 + i * 28, y: 300, visible: true, index: i }))
    const { wrapper, drawFrame } = mountLayer(boards, anchors)
    try {
      drawFrame()
      await nextTick()
      const hits = wrapper.findAll('[data-home-bay]')
      expect(hits).toHaveLength(4)
      for (const hit of hits) expect((hit.element as HTMLElement).style.width).toBe('24px')
      await hits[3]!.trigger('click')
      expect(wrapper.emitted('open-reading')).toEqual([[{ boardId: '4' }]])
    } finally {
      wrapper.unmount()
    }
  })

  it('boards 为 null 时热区仍渲染但不填占位卡', async () => {
    const { wrapper, drawFrame } = mountLayer(null)
    try {
      drawFrame()
      await nextTick()
      const hit = wrapper.findAll('[data-home-bay]')[0]!
      await hit.trigger('pointerenter')
      await nextTick()
      expect(wrapper.find('[data-home-bay-card]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })
})
