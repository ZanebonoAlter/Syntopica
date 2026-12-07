import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import {
  dailyReportTodayLabel, deriveHomeMap, HOME_AI_CAPABILITY, SETTINGS_PATH_AI_PROVIDERS,
  SETTINGS_PATH_CAPABILITY_ROUTES, SETTINGS_PATH_RUNTIME_SCHEDULERS,
} from '../composables/deriveHomeMap'
import HomeForegroundDock from './HomeForegroundDock.vue'
import dockSource from './HomeForegroundDock.vue?raw'

vi.mock('@iconify/vue', () => ({ Icon: { template: '<span />' } }))

const missing: HomeMapSnapshot = {
  now: null,
  pollReconciled: false,
  pollFailed: false,
  analysisPaused: false,
  aiHealthy: true,
  aiHealthRoutes: [],
  tagQueue: null,
  embeddingQueue: null,
  unreadCount: 0,
  dailyReportScheduler: null,
  autoRefreshScheduler: null,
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

const feeds = { total: 31, errors: 6, autoSummaryEnabled: 4, items: [] }
const healthy: HomeMapSnapshot = {
  ...missing,
  now: '2026-12-06T20:25:00+08:00',
  pollReconciled: true,
  aiHealthRoutes: [
    { routeName: 'tag', capability: HOME_AI_CAPABILITY.topicTagging, primaryModel: 'model\\Qwen3.5-4B.gguf', vendor: 'qwen', reachable: true },
    { routeName: 'embedding', capability: HOME_AI_CAPABILITY.embedding, primaryModel: 'qwen3-embedding', vendor: 'qwen', reachable: true },
    { routeName: 'discovery', capability: HOME_AI_CAPABILITY.feedDiscovery, primaryModel: 'qwen3', vendor: 'qwen', reachable: true },
  ],
  feeds,
  articles: { unarchived: 2389, unread: 1831, favorite: 194 },
  ingestStats: { hours: 24, total: 302, feeds: [] },
  tagQueue: { pending: 0, processing: 0, completedToday: 375, failed: 4 },
  embeddingQueue: { pending: 0, processing: 0, completedToday: 793, failed: 1 },
  dailyReportScheduler: {
    isExecuting: false, status: 'idle', scheduleTime: '20:50', scheduleDeadline: '23:30',
    nextRun: Date.parse('2026-12-06T20:50:00+08:00'), lastRun: null, lastError: '', lastExecutionTime: null,
  },
  autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '2026-12-06T20:24:14+08:00' },
  overview: {
    date: '2026-12-06', topLanes: null,
    boards: [{
      boardId: '1', label: '生成式 AI 与大模型厂商', tagCount: 5, reportDate: '2026-12-05', reportTitle: '头条',
      reportArticleCount: null, reportEventCount: null, todayClues: null, last3Clues: null, prev3Clues: null,
      attention: 14, heatRuleVersion: '', clueDays: null, dataDelayed: false, dataUnavailable: false, lanes: [],
    }],
  },
  todayReports: { date: '2026-12-06', reports: [] },
  boardHitStats: {
    windowDays: 7,
    items: [{
      feedId: '1', title: '信源', taggingEnabled: true, articles: 100, inBoard: 53,
      taggedNoBoard: 0, untaggedPending: 0, untaggedSettled: 47, hitRate: 0.53, boards: [],
    }],
  },
}
const prefsKey = 'syntopica-home-dock'

type DockProps = InstanceType<typeof HomeForegroundDock>['$props']
function mountDock(snapshot = healthy, extra: Partial<Pick<DockProps, 'loading' | 'snapshotFailed' | 'errors'>> = {}) {
  const derived = deriveHomeMap(snapshot)
  const collapsed = ref(false)
  const host = mount({
    render: () => h(HomeForegroundDock, {
      snapshot, derived, errors: {}, loading: false, snapshotFailed: false, collapsed: collapsed.value,
      'onUpdate:collapsed': (value: boolean) => { collapsed.value = value },
      ...extra,
    }),
  }, { attachTo: document.body, global: { stubs: { AppTooltip: { props: ['content'], template: '<slot />' } } } })
  const dock = host.getComponent(HomeForegroundDock)
  const stage = (id: number) => dock.get(`[data-stage="${id}"]`)
  return { dock, derived, stage }
}

function expectNextStep({ dock, derived }: ReturnType<typeof mountDock>) {
  expect(dock.get('.dock-reason').text()).toBe(derived.nextStep.reason)
  expect(dock.get('[data-home-dock-primary]').text()).toBe(derived.nextStep.label)
  expect(dock.findAll('[data-home-dock-primary]')).toHaveLength(1)
}

enableAutoUnmount(afterEach)
beforeEach(() => localStorage.removeItem(prefsKey))

describe('首页前景坞', () => {
  it('几个源报错和日报未到点仍在流，四格各有主视觉', async () => {
    const mounted = mountDock()
    const { dock, stage } = mounted
    expect(dock.findAll('.dock-stage-title').map(el => el.text())).toEqual(['① 文章', '② 打标', '③ 版块', '④ 日报'])
    expect(dock.findAll('.dock-connector')).toHaveLength(3)
    expect(dock.findAll('.dock-stage[data-alert]')).toHaveLength(0)
    expect(stage(1).text()).toContain('近 24 小时入库')
    expect(stage(1).get('[role="img"]').attributes('aria-label')).toBe('25 个源正常，6 个源报错')
    expect(stage(2).findAll('[role="progressbar"]')).toHaveLength(2)
    expect(stage(2).get('[aria-label="向量引擎"]').text()).toContain('qwen3-embedding')
    expect(stage(3).get('[aria-label="今日版块热度前四"]').text()).toContain('14.0')
    expect(stage(3).get('.home-board-ranking__legend').text()).toBe('关注 1 · 常温 0')
    expect(stage(3).text()).toContain('归板率 53%（近 7 天）')
    expect(stage(4).get('.dock-verdict').text()).toBe(dailyReportTodayLabel(healthy))
    expect(stage(4).get('.dock-big-number').text()).toBe('20:50')
    expect(stage(4).get('.home-step-bar').attributes('data-state')).toBe('before')
    expectNextStep(mounted)
    await dock.get('[data-home-dock-primary]').trigger('click')
    expect(dock.emitted('action')).toEqual([[mounted.derived.nextStep]])
  })

  it('关注只铺底；有引擎卡住时它才取得高亮和唯一主动作', async () => {
    const attention = { ...healthy, feeds: { ...feeds, errors: 17 } }
    const observed = mountDock(attention)
    expect(observed.stage(1).attributes('data-alert')).toBe('attention')
    expect(observed.stage(1).attributes('data-highlight')).toBeUndefined()
    expectNextStep(observed)

    const mounted = mountDock({
      ...attention,
      aiHealthRoutes: healthy.aiHealthRoutes.map(route => route.capability === HOME_AI_CAPABILITY.embedding ? { ...route, reachable: false } : route),
      embeddingQueue: { pending: 42, processing: 0, completedToday: 793, failed: 1 },
    })
    expect(mounted.stage(1).attributes('data-alert')).toBe('attention')
    expect(mounted.stage(2).attributes('data-alert')).toBe('halted')
    expect(mounted.stage(2).attributes('data-highlight')).toBe('halted')
    expect(mounted.stage(2).get('.dock-verdict').text()).toBe(mounted.derived.alerts.find(alert => alert.station === 4)?.message)
    expectNextStep(mounted)
    await mounted.stage(2).get('.dock-secondary').trigger('click')
    expect(mounted.dock.emitted('navigate')).toEqual([[SETTINGS_PATH_AI_PROVIDERS]])
  })

  it('只有向量积压时，打标格的看队列打开向量队列', async () => {
    const { dock, stage } = mountDock({
      ...healthy,
      embeddingQueue: { pending: 201, processing: 0, completedToday: 793, failed: 1 },
    })
    expect(stage(2).attributes('data-alert')).toBe('attention')
    const action = stage(2).get('.dock-secondary')
    expect(action.text()).toBe('看队列')
    await action.trigger('click')
    expect(dock.emitted('open-queue')).toEqual([['embedding']])
  })

  it('引擎没配时用配置空槽，下一步原样透传', async () => {
    const mounted = mountDock({
      ...healthy,
      aiHealthRoutes: healthy.aiHealthRoutes.filter(route => route.capability !== HOME_AI_CAPABILITY.embedding),
    })
    const { dock, stage } = mounted
    const engine = stage(2).get('[aria-label="向量引擎"]')
    expect(engine.attributes('data-state')).toBe('unconfigured')
    expect(engine.text()).toContain('还没配')
    expect(engine.find('[role="progressbar"]').exists()).toBe(false)
    expect(stage(2).get('[aria-label="打标引擎"]').find('[role="progressbar"]').exists()).toBe(true)
    await engine.get('button').trigger('click')
    await stage(2).get('.dock-secondary').trigger('click')
    expect(dock.emitted('navigate')).toEqual([[SETTINGS_PATH_CAPABILITY_ROUTES], [SETTINGS_PATH_CAPABILITY_ROUTES]])
    expectNextStep(mounted)
    await dock.get('[data-home-dock-primary]').trigger('click')
    expect(dock.emitted('action')).toEqual([[mounted.derived.nextStep]])
  })

  it('向量段缺失只显示读取失败；只给仍有数据的打标引擎画条', async () => {
    const mounted = mountDock({ ...healthy, embeddingQueue: null })
    const { dock, stage } = mounted
    const engine = stage(2).get('[aria-label="向量引擎"]')
    expect(stage(2).get('.home-stage-pill').text()).toBe('读取失败')
    expect(stage(2).get('.home-stage-pill').attributes('data-tone')).toBe('neutral')
    expect(stage(2).attributes('data-alert')).toBeUndefined()
    expect(engine.text()).toContain('没拿到')
    expect(engine.text()).not.toMatch(/0|已清空/)
    expect(engine.find('[role="progressbar"]').exists()).toBe(false)
    expect(stage(2).findAll('[role="progressbar"]')).toHaveLength(1)
    await engine.get('button').trigger('click')
    const action = stage(2).get('.dock-secondary')
    expect(action.text()).toBe('看队列')
    await action.trigger('click')
    expect(dock.emitted('retry')).toEqual([[]])
    expect(dock.emitted('open-queue')).toEqual([['tag']])
    expectNextStep(mounted)
  })

  it('等队列是日程，定时没开则显示⑧的原因和去向', async () => {
    const waiting = {
      ...healthy,
      now: '2026-12-06T20:56:00+08:00',
      tagQueue: { pending: 40, processing: 0, completedToday: 375, failed: 4 },
      dailyReportScheduler: healthy.dailyReportScheduler && { ...healthy.dailyReportScheduler, isExecuting: true },
    }
    const queued = mountDock(waiting)
    expect(queued.stage(4).get('.dock-verdict').text()).toBe(dailyReportTodayLabel(waiting))
    expect(queued.stage(4).get('.home-step-bar').attributes('data-state')).toBe('waiting')
    expect(queued.stage(4).attributes('data-alert')).toBeUndefined()
    expectNextStep(queued)

    const stopped = mountDock({
      ...healthy,
      dailyReportScheduler: healthy.dailyReportScheduler && { ...healthy.dailyReportScheduler, status: 'stopped' },
    })
    expect(stopped.stage(4).get('.home-step-bar').attributes('data-state')).toBe('before')
    expect(stopped.stage(4).get('.dock-verdict').text()).toBe('日报定时没开，今晚不会出报')
    expect(stopped.stage(4).attributes('data-alert')).toBe('halted')
    await stopped.stage(4).get('.dock-secondary').trigger('click')
    expect(stopped.dock.emitted('navigate')).toEqual([[SETTINGS_PATH_RUNTIME_SCHEDULERS]])
    expectNextStep(stopped)
  })

  it('有版块但没有最近一期时报时照常，并可进入叙事工坊', async () => {
    const snapshot = {
      ...healthy,
      overview: healthy.overview && {
        ...healthy.overview,
        boards: healthy.overview.boards.map(board => ({ ...board, reportDate: '' })),
      },
    }
    const { dock, stage } = mountDock(snapshot)
    expect(stage(4).get('.dock-verdict').text()).toBe(dailyReportTodayLabel(snapshot))
    expect(stage(4).find('.home-dot-matrix').exists()).toBe(false)
    expect(stage(4).find('.home-step-bar').exists()).toBe(true)
    const action = stage(4).get('.dock-secondary')
    expect(action.text()).toBe('进叙事工坊')
    await action.trigger('click')
    expect(dock.emitted('open-boards')).toEqual([[]])
    expect(mountDock().stage(4).get('.dock-secondary').text()).toBe('读最近一期')
  })

  it('首屏显示骨架；读取失败后保留常规动作，不给格底加重试', () => {
    const loading = mountDock(missing, { loading: true })
    expect(loading.dock.findAll('.dock-visual .app-skeleton')).toHaveLength(5)
    expect(loading.dock.find('[data-home-dock-primary]').exists()).toBe(false)

    const failed = mountDock(missing, { snapshotFailed: true })
    expect(failed.dock.findAll('.home-stage-pill').map(pill => pill.text())).toEqual(Array(4).fill('读取失败'))
    expect(failed.dock.findAll('.dock-stage[data-alert]')).toHaveLength(0)
    expect(failed.dock.findAll('.dock-visual [role="progressbar"], .dock-visual [role="img"]')).toHaveLength(0)
    expect(failed.dock.findAll('.dock-stage-action button').map(action => action.text()))
      .toEqual(['读文章', '看队列', '选叙事工坊'])
    expect(failed.dock.findAll('button').filter(action => action.text() === '重试')).toHaveLength(3)
    expect(failed.dock.get('[data-home-dock-primary]').text()).toBe('重试')
    expectNextStep(failed)
  })

  it('poll 失败时仍展示已有数据与最近一期入口', () => {
    const { stage } = mountDock({
      ...healthy, pollReconciled: false, pollFailed: true, tagQueue: null, embeddingQueue: null, todayReports: null,
    })
    expect(stage(1).get('.dock-stage-action').text()).toContain('未读 1,831')
    expect(stage(4).get('.home-stage-pill').text()).toBe('读取失败')
    expect(stage(4).get('.dock-stage-action').text()).toBe('读最近一期')
  })

  it('空库等首批，引擎保留配置但不画排队进度', async () => {
    const mounted = mountDock({
      ...healthy,
      feeds: { ...feeds, total: 0, errors: 0 },
      overview: { date: '2026-12-06', boards: [], topLanes: null },
      boards: [],
    })
    const { dock, stage } = mounted
    expect(dock.findAll('.home-stage-pill').map(pill => pill.text())).toEqual(['等首批', '等文章进来', '还没有版块', '还没出过报'])
    expect(stage(2).text()).toContain('qwen3-embedding')
    expect(dock.findAll('.dock-visual [role="progressbar"], .dock-visual [role="img"]')).toHaveLength(0)
    await stage(1).get('.dock-secondary').trigger('click')
    expect(dock.emitted('manage-feeds')).toEqual([[]])
    expectNextStep(mounted)
  })

  it('自动刷新显示最近一跑投到服务器偏移后的时刻；没跑过则省略', () => {
    const { stage } = mountDock({
      ...healthy,
      autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '2026-12-06T12:04:14Z' },
    })
    expect(stage(1).get('.dock-meta').text()).toContain('自动刷新 20:04')
    const missingRun = mountDock({
      ...healthy,
      autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '' },
    })
    expect(missingRun.stage(1).get('.dock-meta').text()).not.toContain('自动刷新')
  })

  it('两条队列脚注入口都完整保留，不带截断类', () => {
    const { stage } = mountDock()
    const meta = stage(2).get('.dock-meta')
    expect(meta.findAll('.meta-link').map(link => link.attributes('aria-label'))).toEqual([
      '4 篇打标终态失败 · 重试', '1 个标签向量终态失败 · 重试',
    ])
    expect(meta.findAll('.dock-meta-group, .meta-link').flatMap(item => item.classes()).join(' '))
      .not.toMatch(/truncate|ellipsis|line-clamp|overflow-hidden/)
  })

  it('窄屏只隐藏纯说明字；脚注可分别打开各自队列', async () => {
    const { dock, stage } = mountDock()
    expect(stage(1).get('.meta-link').text()).toBe('6 个源报错 →')
    const links = stage(2).findAll('.meta-link')
    expect(links.map(link => link.text())).toEqual(['重试', '重试'])
    const narrowStyles = dockSource.split('@media (width < 1240px)')[1]?.split('\n}\n')[0]
    const terminalStyles = dockSource.split('@container (width < 285px)')[1]?.split('\n}\n')[0]
    const labelStyles = dockSource.split('@container (width < 245px)')[1]?.split('\n}\n')[0]
    expect(terminalStyles).toContain(':deep(.meta-qualifier-terminal) { display: none; }')
    expect(labelStyles).toContain(':deep(.meta-qualifier-label) { display: none; }')
    expect(narrowStyles).toContain(':deep(.meta-qualifier-terminal)')
    expect(narrowStyles).toContain(':deep(.meta-qualifier-label) { display: none; }')
    expect(narrowStyles).not.toMatch(/meta-link|meta-queue-object|dock-stage-action/)
    const objects = stage(2).findAll('.meta-queue-object')
    expect(objects.map(item => item.get('.meta-qualifier-terminal').text())).toEqual(['终态', '终态'])
    expect(objects[1]?.get('.meta-qualifier-label').text()).toBe('标签')
    expect(objects.map(item => item.text())).toEqual(['4 篇打标终态失败', '1 个标签向量终态失败'])
    expect(objects.map(item => item.get('.meta-qualifier-terminal').element.nextSibling?.textContent)).toEqual(['失败', '失败'])
    expect(dockSource).toContain('repeat(4, minmax(240px, 1fr))')
    for (const link of links) await link.trigger('click')
    expect(dock.emitted('open-queue')).toEqual([['tag'], ['embedding']])
  })

  it('折叠摘要沿用下一步判词，偏好跨挂载保存', async () => {
    const initial = mountDock()
    expect(initial.dock.get('.dock-track').isVisible()).toBe(true)
    await initial.dock.get('[aria-label="折叠前景坞"]').trigger('click')
    expect(localStorage.getItem(prefsKey)).toBe('collapsed')
    const restored = mountDock()
    await nextTick()
    expect(restored.dock.get('.dock-track').isVisible()).toBe(false)
    expect(restored.dock.get('.dock-summary').text()).toContain(restored.derived.nextStep.reason)
    await restored.dock.get('[aria-label="展开前景坞"]').trigger('click')
    expect(restored.dock.get('.dock-track').isVisible()).toBe(true)
    expect(localStorage.getItem(prefsKey)).toBe('expanded')
  })
})
