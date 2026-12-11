import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import type { HomeMapSnapshot } from '~/api'
import { ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import { deriveHomeMap, HOME_AI_CAPABILITY } from '../composables/deriveHomeMap'
import HomeControlBar from './HomeControlBar.vue'
import controlBarSource from './HomeControlBar.vue?raw'

vi.mock('~/components/ui/NotificationBell.vue', () => ({ default: { template: '<button aria-label="通知" />' } }))
vi.mock('@iconify/vue', () => ({ Icon: { template: '<span />' } }))

vi.mock('~/composables/useTheme', () => ({
  useTheme: () => ({ isDark, toggleTheme: () => { isDark.value = !isDark.value } }),
}))
const isDark = ref(false)
const tooltipStub = {
  props: ['content', 'tone'],
  template: '<span :data-tip="content" :data-tone="tone"><slot /></span>',
}

function mountThemedBar() {
  isDark.value = false
  return mount(HomeControlBar, {
    props: {
      status: null, loading: false, hour: 12, playing: false, clockMode: 'live',
      sceneReady: true, analysisPaused: false, analysisLoading: false, theme: 'editorial',
    },
    global: {
      components: { AppButton, AppTooltip: tooltipStub },
      stubs: { AppTooltip: tooltipStub },
    },
  })
}

it('控制条用玻璃外壳且不自带底色，显式使用自托管无衬线', () => {
  const wrapper = mountThemedBar()
  try {
    expect(wrapper.element.matches('header.home-control-bar.app-glass-surface')).toBe(true)
    const rule = controlBarSource.match(/\.home-control-bar\s*\{([^}]+)\}/)?.[1]
    expect(rule).not.toMatch(/^\s*(?:background(?:-color)?|border|box-shadow):/m)
    expect(rule).toContain('border-radius: 16px;')
    expect(rule).toContain('font-family: var(--font-sans);')
  } finally {
    wrapper.unmount()
  }
})

it('主题始终在顶栏，气泡随可访问名称变化且没有原生 title', async () => {
  const wrapper = mountThemedBar()
  try {
    const actions = wrapper.get('.home-actions')
    const toggle = actions.get('button[aria-label="切换为深色模式"]')
    const tip = actions.get('[data-tip="切换为深色模式"]')
    expect(toggle.text()).toBe('')
    expect(toggle.attributes('title')).toBeUndefined()
    expect(tip.attributes('data-tone')).toBe('surface')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-label')).toBe('切换为浅色模式')
    expect(tip.attributes('data-tip')).toBe('切换为浅色模式')
    await wrapper.setProps({ readingOpen: true })
    expect(actions.get('button[aria-label="切换为浅色模式"]').element).toBe(toggle.element)
    expect(controlBarSource).toMatch(/:focus-visible\) \{ outline: 2px solid var\(--bar-focus\); outline-offset: 2px;/)
  } finally {
    wrapper.unmount()
    isDark.value = false
  }
})

it('阅读层打开时首页顶栏也不显示返回地图入口', async () => {
  const wrapper = mountThemedBar()
  try {
    const back = 'button[aria-label="返回地图"]'
    expect(wrapper.find(back).exists()).toBe(false)
    await wrapper.setProps({ readingOpen: true })
    expect(wrapper.find(back).exists()).toBe(false)
  } finally {
    wrapper.unmount()
  }
})

it('阅读层主题传入后，控制条切换双主题仍用同一玻璃外壳', async () => {
  const wrapper = mountThemedBar()
  try {
    const glass = wrapper.get('header.app-glass-surface')
    expect(glass.attributes('data-control-theme')).toBe('editorial')
    await wrapper.setProps({ theme: 'dark' })
    expect(wrapper.get('header.app-glass-surface').element).toBe(glass.element)
    expect(glass.attributes('data-control-theme')).toBe('dark')
    await wrapper.setProps({ theme: 'editorial' })
    expect(glass.attributes('data-control-theme')).toBe('editorial')
  } finally {
    wrapper.unmount()
  }
})

it('顶栏全局态与告警互斥，告警逐站循环，缺少日报判据不显示全线正常', async () => {
  const queue = { pending: 0, processing: 0, completedToday: 4, failed: 2 }
  const snapshot: HomeMapSnapshot = {
    analysisPaused: true, aiHealthy: true, pollReconciled: true, pollFailed: false, now: '2026-12-05T20:00:00+08:00',
    aiHealthRoutes: Object.values(HOME_AI_CAPABILITY).map(capability => ({ capability, routeName: 'default', primaryModel: 'm', vendor: 'v', reachable: true })),
    tagQueue: queue, embeddingQueue: { ...queue, oldestPendingAgeSeconds: null }, unreadCount: 0, dataAsOf: null,
    dailyReportScheduler: {
      isExecuting: false, scheduleTime: '20:45', scheduleDeadline: '23:30', status: 'idle',
      nextRun: null, lastRun: null, lastError: '', lastExecutionTime: null,
    },
    autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '' },
    feeds: { total: 31, errors: 17, autoSummaryEnabled: 0, items: [] },
    articles: { unarchived: 1, unread: 1, favorite: 0 }, boards: null, contentCompletion: null,
    overview: { date: '2026-12-05', boards: [], topLanes: null },
    todayReports: { date: '2026-12-05', reports: [] },
    catalogStatus: null, ingestStats: { hours: 24, total: 302, feeds: [] }, annotationCount: null, boardHitStats: null,
    activeAuxiliaryLabelCount: null, compositeLabelCount: null, stale: {},
  }
  const wrapper = mount(HomeControlBar, {
    props: { snapshot, derivation: deriveHomeMap(snapshot), status: deriveHomeMap(snapshot).global, loading: false, hour: 12, playing: false, clockMode: 'live', sceneReady: true, analysisPaused: true, analysisLoading: false },
    global: { components: { AppButton, AppTooltip: { template: '<span><slot /></span>' } } },
  })
  try {
    expect(wrapper.find('[data-testid="home-global-status"]').exists()).toBe(true)
    expect(wrapper.text()).not.toMatch(/处卡住|处留意|全线正常/)
    await wrapper.setProps({ status: null })
    expect(wrapper.text()).not.toMatch(/处留意|全线正常/)
    const focus = wrapper.findAll('button').find(button => button.text() === '1 处卡住')!
    expect(focus.classes()).not.toContain('home-status--global')
    for (let press = 0; press < 3; press++) await focus.trigger('click')
    expect(wrapper.emitted('focus-station')).toEqual([[3], [4], [3]])
    const attention = { ...snapshot, analysisPaused: false }
    await wrapper.setProps({ snapshot: attention, derivation: deriveHomeMap(attention) })
    expect(wrapper.get('span.home-status--attention').text()).toBe('1 处留意')
    expect(wrapper.find('button.home-status').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/处卡住|全线正常|订阅源|17 个源/)
    const healthy = { ...attention, feeds: { ...snapshot.feeds!, errors: 6 } }
    await wrapper.setProps({ snapshot: healthy, derivation: deriveHomeMap(healthy) })
    expect(wrapper.text()).toContain('全线正常')
    for (const incomplete of [{ ...healthy, overview: null }, { ...healthy, todayReports: null }, null]) {
      await wrapper.setProps({ snapshot: incomplete })
      expect(wrapper.text()).not.toContain('全线正常')
      expect(wrapper.text()).toContain('读取失败')
      expect(wrapper.findAll('button').some(button => button.text() === '重试')).toBe(false)
    }
    const missingEmbedding = { ...healthy, embeddingQueue: null }
    await wrapper.setProps({ snapshot: missingEmbedding, derivation: deriveHomeMap(missingEmbedding) })
    expect(wrapper.text()).toContain('读取失败')
    expect(wrapper.text()).not.toMatch(/全线正常|1 处留意|重试/)

    const skeleton = '[aria-label="正在读取今日态势"]'
    await wrapper.setProps({ snapshot: { ...healthy, pollReconciled: false }, derivation: deriveHomeMap(healthy) })
    // 首拍 poll 还没回来：继续显示骨架，不闪「读取失败」
    expect(wrapper.find(skeleton).exists()).toBe(true)
    expect(wrapper.text()).not.toMatch(/读取失败|全线正常/)

    await wrapper.setProps({ snapshot: { ...healthy, pollFailed: true } })
    expect(wrapper.text()).toContain('读取失败')
    expect(wrapper.text()).not.toContain('全线正常')
    expect(wrapper.find(skeleton).exists()).toBe(false)

    await wrapper.setProps({ loading: true })
    expect(wrapper.find(skeleton).exists()).toBe(true)
    expect(wrapper.text()).not.toMatch(/读取失败|全线正常/)
    await wrapper.setProps({ loading: false })
    await wrapper.setProps({ snapshot: { ...healthy, stale: { overview: true, todayReports: true } } })
    expect(wrapper.text()).toContain('全线正常')
  } finally {
    wrapper.unmount()
  }
})

it('长态势可省略文字，入口空间不足时顶栏可换行', async () => {
  const message = '版块有了，还没成过一次稿'.repeat(5)
  const wrapper = mount(HomeControlBar, {
    props: {
      status: { kind: 'never_reported', action: 'generate_report', message },
      loading: false,
      hour: 12, playing: false, clockMode: 'live', sceneReady: true, analysisPaused: false, analysisLoading: false,
    },
    global: { components: { AppButton, AppTooltip: { template: '<span><slot /></span>' } } },
  })
  try {
    const bar = wrapper.get('.home-control-bar')
    const status = bar.get(':scope > .home-status--global')
    const entries = bar.get(':scope > .home-actions')
    expect(entries.findAll('[aria-label]').map(el => el.attributes('aria-label')))
      .toEqual(['新手指引', '设置', '通知', '暂停分析', '文章', '叙事工坊', '切换为深色模式'])
    const text = status.get('.home-status-message')
    const action = status.get('button')
    expect(text.text()).toBe(message)
    expect(text.attributes('title')).toBe(message)
    expect(action.attributes('aria-describedby')).toBe(text.attributes('id'))
    expect(action.text()).toBe('生成日报')
    await action.trigger('click')
    expect(wrapper.emitted('status-action')).toEqual([['generate_report']])

    // Happy DOM 不计算布局；顶栏和动作组在空间不足时均可换行。
    expect(controlBarSource).toMatch(/\.home-control-bar\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;/)
    expect(controlBarSource).toMatch(/\.home-actions\s*\{\s*flex: none;\s*flex-wrap: wrap;/)
    expect(controlBarSource).toMatch(/\.home-status--global\s*\{[^}]*flex: 0 1 auto;[^}]*min-width: 0;/)
    expect(controlBarSource).toMatch(/\.home-status-message\s*\{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/)
    expect(controlBarSource).toMatch(/\.home-status-action\s*\{\s*flex: none;/)
  } finally {
    wrapper.unmount()
  }
})
