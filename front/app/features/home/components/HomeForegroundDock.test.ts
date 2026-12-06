import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import { deriveHomeMap } from '../composables/deriveHomeMap'
import HomeForegroundDock from './HomeForegroundDock.vue'
import dockSource from './HomeForegroundDock.vue?raw'

vi.mock('@iconify/vue', () => ({ Icon: { template: '<span />' } }))

const missing: HomeMapSnapshot = {
  pollReconciled: false,
  analysisPaused: false,
  aiHealthy: true,
  aiHealthRoutes: [],
  tagQueue: null,
  embeddingQueue: null,
  unreadCount: 0,
  dailyReportScheduler: null,
  dataAsOf: null,
  feeds: null,
  articles: null,
  boards: null,
  overview: null,
  todayReports: null,
  contentCompletion: null,
  catalogStatus: null,
  ingestStats: null,
  annotationCount: null,
  boardHitStats: null,
  activeAuxiliaryLabelCount: null,
  compositeLabelCount: null,
  stale: {},
}
const articles = { unarchived: 9, unread: 4, favorite: 0 }
const feeds = { total: 1, errors: 0, autoSummaryEnabled: 0, items: [] }
const overview = { date: '2026-12-05', boards: [], topLanes: null }
const todayReports = { date: '2026-12-05', reports: [{ reportId: '9', boardId: '2', periodDate: '2026-12-05', title: 't', status: 'completed' }] }
const prefsKey = 'syntopica-home-dock'

function mountDock(
  overrides: Partial<HomeMapSnapshot> = {},
  extra: Partial<Pick<InstanceType<typeof HomeForegroundDock>['$props'], 'loading' | 'snapshotFailed' | 'errors'>> = {},
) {
  const snapshot = { ...missing, ...overrides }
  const collapsed = ref(false)
  const host = mount({
    render: () => h(HomeForegroundDock, {
      snapshot, derived: deriveHomeMap(snapshot), errors: {}, loading: false, snapshotFailed: false, collapsed: collapsed.value,
      'onUpdate:collapsed': (value: boolean) => { collapsed.value = value },
      ...extra,
    }),
  }, { attachTo: document.body })
  return host.getComponent(HomeForegroundDock)
}

enableAutoUnmount(afterEach)
beforeEach(() => localStorage.removeItem(prefsKey))

describe('首页前景坞', () => {
  it('默认展开，折叠和重新展开的偏好可跨挂载保存', async () => {
    const initial = mountDock({ articles })
    expect(initial.get('.dock-track').isVisible()).toBe(true)
    expect(initial.findAll('.dock-stage-title').map(el => el.text())).toEqual(['① 文章', '② 打标', '③ 版块', '④ 日报'])
    expect(initial.findAll('.dock-stage-title > .dock-connector').map(el => el.attributes('aria-hidden')))
      .toEqual(['true', 'true', 'true'])
    await initial.get('[aria-label="折叠前景坞"]').trigger('click')
    await nextTick()
    expect(initial.get('.dock-track').isVisible()).toBe(false)
    expect(localStorage.getItem(prefsKey)).toBe('collapsed')

    const restored = mountDock({ articles, overview, todayReports })
    await nextTick()
    await nextTick()
    expect(restored.get('.dock-track').isVisible()).toBe(false)
    expect(restored.get('.dock-summary').text()).toContain('全线就绪')
    await restored.get('[aria-label="展开前景坞"]').trigger('click')
    await nextTick()
    expect(restored.get('.dock-track').isVisible()).toBe(true)
    expect(localStorage.getItem(prefsKey)).toBe('expanded')
  })

  it('折叠/展开控件在两主题共用同一组可见度 token，图标走本地子集', async () => {
    const dock = mountDock({ articles })
    // 32px 方形热区（≥ prototype-content 的 24×24 下限），控件本体不带文字。
    expect(dock.get('[aria-label="折叠前景坞"]').classes()).toContain('size-8')
    // 边框 / 图标 / 焦点环全用正文级 token：坞底在暗色是 --color-bg-base，
    // 旧的 --color-border-medium 对它只有约 1.3:1，折叠态只剩这一圈轮廓时等于没画。
    expect(dockSource).toMatch(/\.dock-toggle\s*\{[^}]*border: 1px solid var\(--color-text-secondary\);/)
    expect(dockSource).toMatch(/\.dock-toggle\s*\{[^}]*background: var\(--color-bg-base\);/)
    expect(dockSource).toMatch(/\.dock-toggle\s*\{[^}]*color: var\(--color-text-primary\);/)
    expect(dockSource).toMatch(/\.dock-toggle:hover\s*\{[^}]*border-color: var\(--color-text-primary\);[^}]*background: var\(--color-bg-hover\);/)
    expect(dockSource).toMatch(/\.dock-toggle:focus-visible\s*\{[^}]*outline: 2px solid var\(--color-accent\);[^}]*outline-offset: 2px;/)
    // 单一套声明随 data-theme 换算：本文件不得按主题分支，也不得写死色值。
    expect(dockSource).not.toMatch(/\[data-theme/)
    expect(dockSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    // lucide 不在 iconify-subset.json 的本地子集里，只会走 api.iconify.design 异步取；
    // 取不到时 <svg> 渲染成空壳（2026-12-07 暗色折叠态实拍：整颗按钮只剩一圈描边）。
    expect(dockSource).toContain('mdi:chevron-up')
    expect(dockSource).toContain('mdi:chevron-down')
    expect(dockSource).not.toContain('lucide:')
  })

  it('折叠态控件收在 52px 坞高内，收起时不裁焦点环', async () => {
    const dock = mountDock({ articles })
    await dock.get('[aria-label="折叠前景坞"]').trigger('click')
    await nextTick()
    expect(dock.get('.foreground-dock').classes()).toContain('is-collapsed')
    expect(dock.get('[aria-label="展开前景坞"]').classes()).toContain('size-8')
    expect(dock.find('.dock-summary').exists()).toBe(true)

    const collapsedHeight = Number(
      dockSource.match(/\.foreground-dock\.is-collapsed\s*\{\s*height: var\(--home-dock-height, (\d+)px\);/)?.[1],
    )
    const insetStep = Number(
      dockSource.match(/\.dock-toggle\s*\{[^}]*inset: calc\(var\(--spacing\) \* (\d+)\)/)?.[1],
    )
    const spacing = 4 // Tailwind 默认 --spacing
    const buttonSize = 32 // size-8
    expect(collapsedHeight).toBe(52)
    // 绝对定位：上偏移 8px + 控件 32px = 40px，仍在 52px 内，折叠时不撑高也不被裁。
    expect(collapsedHeight - insetStep * spacing).toBeGreaterThanOrEqual(buttonSize)
    // 焦点环 2px + 2px 偏移同样落在这条余量里；坞本身不得设 overflow 把它裁掉。
    const dockRule = dockSource.match(/\n\.foreground-dock\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(dockRule).not.toMatch(/overflow/)
  })

  it('首个异常有底色，其余异常仅标自身等级，主动作仍携带首站', async () => {
    const dock = mountDock({ articles, feeds: { ...feeds, errors: 1 }, pollReconciled: true, aiHealthy: false })
    const highlights = dock.findAll('[data-highlight]')
    expect(highlights.map(el => [el.attributes('data-stage'), el.attributes('data-highlight')])).toEqual([['1', 'attention']])
    expect(dock.findAll('[data-alert]').map(el => [el.attributes('data-stage'), el.attributes('data-alert')]))
      .toEqual([['1', 'attention'], ['2', 'halted']])
    // 竖线、标题色由告警级驱动，浅底只认 data-highlight。
    expect(dockSource).toMatch(/\.dock-stage\[data-alert\]::before\s*\{[^}]*width: 2px;[^}]*background: var\(--dock-rule\);/)
    expect(dockSource).toMatch(/\.dock-stage\[data-alert='attention'\]\s*\{\s*--dock-rule: var\(--color-warning\);\s*--dock-heading: var\(--color-warning-text\);\s*\}/)
    expect(dockSource).toMatch(/\.dock-stage\[data-alert='halted'\]\s*\{\s*--dock-rule: var\(--color-error\);\s*--dock-heading: var\(--color-error-text\);\s*\}/)
    expect(dockSource).toMatch(/\.dock-stage-title\s*\{[^}]*color: var\(--dock-heading, var\(--color-text-secondary\)\);/)
    expect(dockSource).toMatch(/\.dock-stage\[data-highlight='attention'\]\s*\{\s*background: var\(--color-warning-subtle\);/)
    expect(dockSource).toMatch(/\.dock-stage\[data-highlight='halted'\]\s*\{\s*background: var\(--color-error-subtle\);/)
    const primary = dock.findAll('[data-home-dock-primary]')
    expect(primary).toHaveLength(1)
    await primary[0]!.trigger('click')
    expect(dock.emitted('action')).toEqual([[{
      stage: 1, kind: 'in-place', station: 1, label: '处理订阅源', reason: '卡在文章',
    }]])
  })

  it('空库主动作先定位订阅源，入口仍是次操作', () => {
    const dock = mountDock({ feeds: { ...feeds, total: 0 }, boards: [] })
    expect(dock.get('[data-stage="1"]').attributes('data-highlight')).toBe('attention')
    expect(dock.get('[data-stage="1"]').text()).toContain('还没有文章')
    expect(dock.get('[data-home-dock-primary]').text()).toBe('去添加订阅源')
  })

  it('正常态走日报跳转，不把缺失的数当成零', async () => {
    const dock = mountDock({ articles, overview, todayReports })
    expect(dock.findAll('[data-highlight], [data-alert]')).toHaveLength(0)
    expect(dock.get('[data-stage="1"]').text()).toContain('未读 4')
    expect(dock.text()).not.toMatch(/今日入库|排队 0|今日完成 0|已清空|今日 0\/|未读 0|^—$/)
    expect(dock.get('[data-stage="2"]').text()).toContain('拿不到队列')
    await dock.get('[data-home-dock-primary]').trigger('click')
    expect(dock.emitted('action')).toEqual([[{
      stage: 4, kind: 'jump', destination: 'daily-report', label: '读日报', reason: '全线就绪',
    }]])
  })

  it.each(['overview', 'todayReports'] as const)('%s 从未成功时，仅下一步重试且保留可用阶段', async (key) => {
    const dock = mountDock({ articles, overview, todayReports, [key]: null }, { errors: { [key]: '读取失败' } })
    expect(dock.text()).not.toContain('全线就绪')
    expect(dock.get('[aria-label="下一步"]').text()).toContain('读取失败')
    expect(dock.get('[data-stage="1"] .dock-metrics').text()).toBe('未读 4')
    expect(dock.get('[data-stage="1"] button').text()).toBe('读文章')
    const retries = dock.findAll('button').filter(button => button.text() === '重试')
    expect(retries).toHaveLength(1)
    expect(retries[0]!.element).toBe(dock.get('[data-home-dock-primary]').element)
    await retries[0]!.trigger('click')
    expect(dock.emitted('action')).toEqual([[{ stage: null, kind: 'retry', label: '重试', reason: '读取失败' }]])
  })

  it('日报端点本轮失败但有 stale 旧值时，下一步仍使用旧值', () => {
    const dock = mountDock({ articles, overview, todayReports, stale: { todayReports: true } }, {
      errors: { todayReports: '读取失败' },
    })
    expect(dock.get('[aria-label="下一步"]').text()).toContain('全线就绪')
    expect(dock.get('[data-stage="4"]').text()).toContain('今天已出报')
  })

  it('九个轻量端点全失败时，只在「下一步」提供一次重试', async () => {
    const dock = mountDock({}, { snapshotFailed: true })
    expect(dock.findAll('.dock-stage').map(stage => stage.get('.dock-metrics').text()))
      .toEqual(['读取失败', '读取失败', '读取失败', '读取失败'])
    expect(dock.findAll('.dock-stage button')).toHaveLength(0)
    const retries = dock.findAll('button').filter(button => button.text() === '重试')
    expect(retries).toHaveLength(1)
    expect(retries[0]!.element).toBe(dock.get('[aria-label="下一步"] [data-home-dock-primary]').element)
    await retries[0]!.trigger('click')
    expect(dock.emitted('action')).toEqual([[{
      stage: null, kind: 'retry', label: '重试', reason: '读取失败',
    }]])
  })

  it('入库数读取失败时保留未读数和读文章入口，不补入库数或阶段重试', async () => {
    const dock = mountDock({ articles }, { errors: { ingestStats: '读取失败' } })
    const stage = dock.get('[data-stage="1"]')
    expect(stage.get('.dock-metrics').text()).toBe('未读 4')
    const buttons = stage.findAll('button')
    expect(buttons.map(button => button.text())).toEqual(['读文章'])
    await buttons[0]!.trigger('click')
    expect(dock.emitted('open-reading')).toEqual([[]])
  })

  it('轻量快照读取失败时，即使有 poll 队列也不显示全线就绪', async () => {
    const dock = mountDock({
      pollReconciled: true, tagQueue: { pending: 4, processing: 1, completedToday: 8, failed: 0 },
    }, { snapshotFailed: true })
    expect(dock.text()).toContain('读取失败')
    expect(dock.text()).not.toContain('全线就绪')
    expect(dock.get('[data-stage="2"] .dock-metrics').text()).toBe('排队 4 · 今日完成 8')
    expect(dock.findAll('button').filter(button => button.text() === '重试')).toHaveLength(1)
    expect(dock.get('[data-home-dock-primary]').text()).toBe('重试')
    await dock.get('[data-home-dock-primary]').trigger('click')
    expect(dock.emitted('action')).toEqual([[{
      stage: null, kind: 'retry', label: '重试', reason: '读取失败',
    }]])
  })

  it('首读显示阶段骨架，不提前提供重试主动作', () => {
    const dock = mountDock({}, { loading: true })
    expect(dock.text()).toContain('正在读取日报状态')
    expect(dock.find('[data-home-dock-primary]').exists()).toBe(false)
    expect(dock.text()).not.toContain('全线就绪')
  })
})
