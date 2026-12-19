import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import type { RecentIngest } from '~/api/poll'
import type { FrameCallback } from '../scene/sceneRuntime'
import { emptyStationPoints } from '../scene/stations'
import HomeMoverBubbles from './HomeMoverBubbles.vue'
import source from './HomeMoverBubbles.vue?raw'

function anchors(glider = { x: 200, y: 300, visible: true, index: 0 }) {
  return {
    bays: [],
    trucks: [
      { x: 100, y: 200, visible: true, index: 0 },
      { x: 300, y: 200, visible: true, index: 1 },
      { x: 500, y: 200, visible: true, index: 2 },
    ],
    glider,
  }
}

function makeIngest(id: number, title: string): RecentIngest {
  return { id, feed_id: 1, feed_title: '源A', title, created_at: '2026-12-16T00:00:00Z' }
}

function mountBubbles(recentIngests: RecentIngest[] | null, failed = ref(false)) {
  const ingest = ref<RecentIngest[] | null>(recentIngests)
  let draw: FrameCallback = () => { throw new Error('Scene frame was not subscribed') }
  const wrapper = mount(HomeMoverBubbles, {
    props: {
      scene: {
        onFrame: (callback: FrameCallback) => {
          draw = callback
          return () => {}
        },
      },
      recentIngests: ingest,
      failed,
    },
  })
  const drawFrame = (now: number, viewAnchors = anchors()) => {
    clock.now = now
    draw(emptyStationPoints(), { r: 100, phi: 0.5, anchors: viewAnchors })
  }
  return { wrapper, ingest, failed, drawFrame }
}

const clock = { now: 0 }

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('HomeMoverBubbles', () => {
  it('无数据（null 或空数组）不冒卡气泡', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const nullData = mountBubbles(null)
    nullData.drawFrame(0)
    await nextTick()
    expect(nullData.wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)

    const emptyData = mountBubbles([])
    emptyData.drawFrame(0)
    await nextTick()
    expect(emptyData.wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)
    emptyData.drawFrame(7000)
    await nextTick()
    expect(emptyData.wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)

    nullData.wrapper.unmount()
    emptyData.wrapper.unmount()
  })

  it('同时只冒 1 条，文案为「源名 · 标题」，7s 换拍换条', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, drawFrame } = mountBubbles([
      makeIngest(1, '第一条'),
      makeIngest(2, '第二条'),
    ])
    try {
      drawFrame(0)
      await nextTick()
      expect(wrapper.findAll('[data-home-mover-bubble]')).toHaveLength(1)
      expect(wrapper.get('[data-home-mover-bubble]').text()).toBe('源A · 第一条')

      drawFrame(1000)
      await nextTick()
      expect(wrapper.findAll('[data-home-mover-bubble]')).toHaveLength(1)
      expect(wrapper.get('[data-home-mover-bubble]').text()).toBe('源A · 第一条')

      drawFrame(7000)
      await nextTick()
      expect(wrapper.findAll('[data-home-mover-bubble]')).toHaveLength(1)
      expect(wrapper.get('[data-home-mover-bubble]').text()).toBe('源A · 第二条')

      // 3.2s 生命周期到点自然消
      drawFrame(10300)
      await nextTick()
      expect(wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('poll 失败（failed）时不冒泡，正在显示的立刻收起', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, failed, drawFrame } = mountBubbles([makeIngest(1, '第一条')])
    try {
      drawFrame(0)
      await nextTick()
      expect(wrapper.find('[data-home-mover-bubble]').exists()).toBe(true)

      failed.value = true
      drawFrame(1000)
      await nextTick()
      expect(wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)

      // 失败期间即使到下一个节拍也不冒
      drawFrame(7000)
      await nextTick()
      expect(wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('货车整组隐藏（锚点不可见）时不冒气泡', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, drawFrame } = mountBubbles([makeIngest(1, '第一条')])
    try {
      const hidden = anchors()
      drawFrame(0, {
        ...hidden,
        trucks: hidden.trucks.map(truck => ({ ...truck, visible: false })),
      })
      await nextTick()
      expect(wrapper.find('[data-home-mover-bubble]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('气泡长标题自动换行不截断（模板与样式口径）', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, drawFrame } = mountBubbles([makeIngest(1, '非常长的标题')])
    try {
      drawFrame(0)
      await nextTick()
      expect(wrapper.get('[data-home-mover-bubble]').classes()).toContain('mover-bubble')
      expect(source).toMatch(/max-width:\s*220px/)
      expect(source).toMatch(/white-space:\s*normal/)
      expect(source).toMatch(/overflow-wrap:\s*anywhere/)
    } finally {
      wrapper.unmount()
    }
  })

  it('滑翔机说明泡 showGliderNote 后 3.5s 自动消，hide 立刻关', async () => {
    vi.useFakeTimers()
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, drawFrame } = mountBubbles(null)
    try {
      drawFrame(0)
      await nextTick()
      const vm = wrapper.vm as unknown as { showGliderNote: () => void; hide: () => boolean }
      vm.showGliderNote()
      await nextTick()
      const note = wrapper.get('[data-home-glider-note]')
      expect(note.text()).toBe('只读检索支线 · 标签 + 向量一组 → 文章搜索')
      expect(note.attributes('role')).toBe('status')
      expect(note.attributes('aria-live')).toBe('polite')

      vi.advanceTimersByTime(3500)
      await nextTick()
      expect(wrapper.find('[data-home-glider-note]').exists()).toBe(false)

      vm.showGliderNote()
      await nextTick()
      expect(vm.hide()).toBe(true)
      await nextTick()
      expect(wrapper.find('[data-home-glider-note]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('滑翔机 DOM 热区：24px 可聚焦、Enter 触发说明泡，说明泡带旁侧引线与 260px 宽', async () => {
    vi.useFakeTimers()
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    const { wrapper, drawFrame } = mountBubbles(null)
    try {
      drawFrame(0)
      await nextTick()
      const hit = wrapper.get('[data-home-glider]')
      expect(hit.attributes('tabindex')).toBe('0')
      expect(hit.attributes('aria-label')).toBe('⑤→⑥ 只读检索支线')
      expect(hit.attributes('data-off')).toBeUndefined()
      await hit.trigger('keydown', { key: 'Enter' })
      await nextTick()
      expect(wrapper.find('[data-home-glider-note]').exists()).toBe(true)
      expect(wrapper.get('[data-home-glider-note]').classes()).toContain('mover-bubble--glider')
      expect(source).toMatch(/\.mover-bubble--glider::after/)
      expect(source).toMatch(/max-width:\s*260px/)
      expect(source).toMatch(/border-right:\s*6px solid var\(--glass-edge\)/)
      expect(source).toMatch(/width:\s*24px/)
      expect(source).toMatch(/height:\s*24px/)
    } finally {
      wrapper.unmount()
    }
  })
})
