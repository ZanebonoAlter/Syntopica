import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import type { HomeMapSnapshot, RadarBoard } from '~/api'
import {
  deriveHomeMap, HOME_AI_CAPABILITY, SETTINGS_PATH_CAPABILITY_ROUTES, SETTINGS_PATH_FEEDS,
} from '../composables/deriveHomeMap'
import AppButton from '~/components/ui/AppButton.vue'
import HomeForegroundDock from './HomeForegroundDock.vue'
import dockSource from './HomeForegroundDock.vue?raw'
import articlesSource from './HomeDockArticles.vue?raw'
import engineSource from './HomeEngineCard.vue?raw'
import boardSource from './HomeBoardRanking.vue?raw'
import reportSource from './HomeStepBar.vue?raw'

vi.mock('@iconify/vue', () => ({ Icon: { props: ['icon'], template: '<span :data-icon="icon" />' } }))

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

function makeFeeds(total: number, errors = 0): NonNullable<HomeMapSnapshot['feeds']> {
  return {
    total, errors, autoSummaryEnabled: 4,
    items: Array.from({ length: total }, (_, i) => ({
      id: String(i + 1), title: `信源 ${i + 1}`, categoryId: '1',
      icon: `https://example.test/${i + 1}.png`, refreshStatus: i < errors ? 'error' : 'success',
      lastRefreshAt: '2026-12-06T20:24:00+08:00', refreshError: i < errors ? `刷新超时 ${i + 1}` : undefined,
      articleSummaryEnabled: true, completionOnRefresh: false,
    })),
  }
}

function makeBoard(overrides: Partial<RadarBoard> = {}): RadarBoard {
  return {
    boardId: '1', label: '生成式 AI 与大模型厂商', tagCount: 42,
    reportDate: '2026-12-05', reportTitle: '生成式 AI 日报 · 新模型集中发布',
    reportArticleCount: null, reportEventCount: null, todayClues: 14,
    last3Clues: 12, prev3Clues: 8, attention: 15.5, heatRuleVersion: '',
    clueDays: Array.from({ length: 14 }, (_, index) => index + 1),
    dataDelayed: false, dataUnavailable: false,
    lanes: [
      { topicId: 't4', label: '厂商商业与定价', clueCounts: null, threadCount14d: 40 },
      { topicId: 't2', label: '开源权重与本地部署', clueCounts: null, threadCount14d: 60 },
      { topicId: 't1', label: '大模型发布与评测', clueCounts: null, threadCount14d: 90 },
      { topicId: 't3', label: '模型安全与治理', clueCounts: null, threadCount14d: 20 },
    ],
    ...overrides,
  }
}

const feeds = makeFeeds(3)
const healthy: HomeMapSnapshot = {
  ...missing,
  now: '2026-12-06T20:25:00+08:00',
  pollReconciled: true,
  aiHealthRoutes: [
    { routeName: 'tag', capability: HOME_AI_CAPABILITY.topicTagging, primaryModel: 'model\\Qwen.gguf', vendor: 'qwen', reachable: true },
    { routeName: 'embedding', capability: HOME_AI_CAPABILITY.embedding, primaryModel: 'qwen-embedding', vendor: 'qwen', reachable: true },
    { routeName: 'discovery', capability: HOME_AI_CAPABILITY.feedDiscovery, primaryModel: 'qwen3', vendor: 'qwen', reachable: true },
    { routeName: 'report', capability: HOME_AI_CAPABILITY.dataEnrichmentNews, primaryModel: 'qwen3', vendor: 'qwen', reachable: true },
  ],
  feeds,
  articles: { unarchived: 2389, unread: 1831, favorite: 194 },
  ingestStats: { hours: 24, total: 775, feeds: [{ feedId: '1', count: 24 }] },
  tagQueue: { pending: 176, processing: 0, completedToday: 29, failed: 13 },
  embeddingQueue: { pending: 0, processing: 0, completedToday: 34, failed: 0 },
  dailyReportScheduler: {
    isExecuting: false, status: 'idle', scheduleTime: '21:00', scheduleDeadline: '23:30',
    nextRun: Date.parse('2026-12-06T21:00:00+08:00'), lastRun: null, lastError: '', lastExecutionTime: null,
  },
  autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '2026-12-06T20:24:14+08:00' },
  overview: { date: '2026-12-06', topLanes: null, boards: [makeBoard()] },
  todayReports: { date: '2026-12-06', reports: [] },
  boardHitStats: {
    windowDays: 7,
    items: [{
      feedId: '1', title: '信源', taggingEnabled: true, articles: 100, inBoard: 53,
      taggedNoBoard: 0, untaggedPending: 0, untaggedSettled: 47, hitRate: 0.53, boards: [],
    }],
  },
}
const date = '2026-12-06'
function activeBoard(id: string, label: string, displayOrder: number) {
  return { id, label, slug: id, tagCount: 5, refCount: 48, description: '', displayOrder,
    status: 'active' as const, isProtected: false, enrichmentEnabled: true }
}
const published: HomeMapSnapshot = {
  ...healthy, boards: [activeBoard('1', '生成式 AI 与大模型厂商', 0)], todayReports: { date, reports: [
    { reportId: '1', boardId: '1', periodDate: date, title: '头条', status: 'published' },
  ] },
}

const prefsKey = 'syntopica-home-dock'
const names = ['01文章', '02打标', '03版块', '04日报']
const actions = ['读文章', '看队列', '进叙事工坊', '读日报']
const primary = '[data-home-dock-primary]'
const summary = '[data-testid="dock-summary"]'
const reportTrack = '[data-testid="dock-report-track"]'

const resize = vi.hoisted(() => ({ width: 288 }))
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vueuse/core')>()),
  useResizeObserver: (_target: unknown, cb: (entries: { contentRect: { width: number } }[]) => void) => {
    cb([{ contentRect: { width: resize.width } }])
  },
}))

// 文本浮层 → dock-tooltip + content 文本；自绘卡片（#content 插槽，如版块卡）→ board-tooltip + 插槽内容
const tooltipStub = defineComponent({
  name: 'AppTooltip',
  props: { content: String, delay: Number, multiline: Boolean, tone: String, placement: String },
  setup(props, { slots }) {
    const open = ref(false)
    const rich = Boolean(slots.content)
    return () => h('span', { 'data-testid': rich ? 'board-tooltip' : 'dock-tooltip', 'data-placement': props.placement, onMouseenter: () => { open.value = true } }, [
      slots.default?.(),
      open.value ? h('span', { role: 'tooltip' }, rich ? slots.content?.() : props.content) : null,
    ])
  },
})

// AppTooltip 的 stub 根节点就是浮层宿主：mouseenter 不冒泡，只能 hover 宿主本身，不能 hover 它包住的图标。
// `get` / `findAll` 的返回类型去掉了 `exists`，helper 按同一形状声明。
type ElementWrapper = Omit<DOMWrapper<Element>, 'exists'>

function tooltipHost(element: Element): ElementWrapper {
  const host = element.parentElement
  if (!host) throw new Error('找不到 tooltip 宿主元素')
  return new DOMWrapper(host)
}

async function tooltipText(host: ElementWrapper) {
  await host.trigger('mouseenter')
  const nodes = host.findAll('[role="tooltip"]')
  // 宿主内含嵌套浮层时，宿主自己的浮层排在最后。
  return nodes[nodes.length - 1]!.text()
}

function inlineStylePercent(element: ElementWrapper, property: 'width' | 'inset-inline-start') {
  const pattern = new RegExp(`(?:^|;)\\s*${property}:\\s*(-?\\d+(?:\\.\\d+)?)%\\s*(?:;|$)`)
  const match = element.attributes('style')?.match(pattern)
  if (!match?.[1]) throw new Error(`内联样式缺少百分比属性 ${property}`)
  return Number(match[1])
}

const nuxtLinkStub = defineComponent({
  props: { to: String },
  template: '<a :href="to"><slot /></a>',
})

type DockProps = InstanceType<typeof HomeForegroundDock>['$props']
function mountDock(
  snapshot = published,
  extra: Partial<Pick<DockProps, 'loading' | 'snapshotFailed' | 'retrying' | 'errors'>> = {},
  options: { realTransition?: boolean } = {},
) {
  const derived = deriveHomeMap(snapshot)
  const collapsed = ref(false)
  const host = mount({
    render: () => h(HomeForegroundDock, {
      snapshot, derived, errors: {}, loading: false, snapshotFailed: false, collapsed: collapsed.value,
      'onUpdate:collapsed': (value: boolean) => { collapsed.value = value },
      ...extra,
    }),
  }, {
    attachTo: document.body,
    global: {
      components: { NuxtLink: nuxtLinkStub },
      stubs: { AppTooltip: tooltipStub, ...(options.realTransition ? { transition: false } : {}) },
    },
  })
  const dock = host.getComponent(HomeForegroundDock)
  const stage = (id: number) => dock.get(`[data-stage="${id}"]`)
  const head = (id: number) => stage(id).get('header')
  const action = (id: number) => head(id).get('button')
  return { dock, stage, head, action, collapsed }
}

function withRanking(scores: (number | null)[]): HomeMapSnapshot {
  const boards = scores.map((attention, i) => makeBoard({
    boardId: String(i + 1),
    label: i === 1 ? '放不下的超长版块名称' : `版${String.fromCharCode(65 + i)}`,
    attention,
    clueDays: attention === null ? null : Array.from({ length: 14 }, (_, index) => index + 1),
    lanes: attention === null ? [] : makeBoard().lanes,
  }))
  return { ...published, overview: { date, topLanes: null, boards },
    boards: boards.map((board, i) => activeBoard(board.boardId, board.label, i)) }
}

function numericText(wrapper: { element: Element }, { outsideGraphics = false } = {}) {
  const walker = document.createTreeWalker(wrapper.element, NodeFilter.SHOW_TEXT)
  const matches: string[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? ''
    if (outsideGraphics && node.parentElement?.closest('[role="img"]')) continue
    if (outsideGraphics && node.parentElement?.closest('.dock-stage-index')) continue
    if (/\d/.test(text)) matches.push(text)
  }
  return matches
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  localStorage.removeItem(prefsKey)
  resize.width = 288
})

describe('首页前景坞现代化', () => {
  it('展开态把手骑在坞上沿、气泡在按钮上方避开右侧 01 格，四格保持原位', async () => {
    const { dock } = mountDock()
    const handle = dock.get('[data-testid="dock-handle"]')
    expect(handle.element.closest('.dock-track')).toBeNull()
    const button = handle.get('button[aria-label="折叠前景坞"]')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(button.attributes('aria-controls')).toBe(dock.get('.dock-content').attributes('id'))
    expect(tooltipHost(button.element).attributes('data-placement')).toBe('top')
    expect(await tooltipText(tooltipHost(button.element))).toBe('点击收起')
    expect(handle.findAll('[aria-label="读取失败，重试"]')).toHaveLength(0)
    expect(dock.findAll('[data-stage]').map(cell => [cell.attributes('data-stage'), cell.get('h2').text()]))
      .toEqual(names.map((name, index) => [String(index + 1), name]))
  })

  it('折叠态悬停折叠竖条提示点击展开，点击后恢复四格', async () => {
    localStorage.setItem(prefsKey, 'collapsed')
    const { dock } = mountDock()
    await flushPromises()
    const button = dock.get('[data-testid="dock-handle"] button[aria-label="展开前景坞"]')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(tooltipHost(button.element).attributes('data-placement')).toBe('right')
    expect(await tooltipText(tooltipHost(button.element))).toBe('点击展开')
    await button.trigger('click')
    await flushPromises()
    expect(dock.findAll('[data-stage]').map(cell => cell.get('h2').text())).toEqual(names)
    expect(localStorage.getItem(prefsKey)).toBe('expanded')
  })

  it('静息态四格只有格头动作与图上数字，没有说明句和大数字', () => {
    const { dock, stage, action } = mountDock()
    expect(dock.findAll('[data-stage]').map(cell => cell.get('h2').text())).toEqual(names)
    expect(actions.map((_, i) => action(i + 1).text())).toEqual(actions)
    for (let id = 1; id <= 4; id++) {
      expect(numericText(stage(id).get('.dock-stage-action'))).toEqual([])
      expect(numericText(stage(id), { outsideGraphics: true })).toEqual([])
    }
    // ① 格的图标墙容器必须用 role=group：role=img 会把瓦片按钮从可访问树里压掉
    expect(stage(1).findAll('[role="group"]').length).toBeGreaterThan(0)
    for (const id of [2, 3, 4]) expect(stage(id).findAll('[role="img"]').length).toBeGreaterThan(0)
    expect(dock.findAll('[data-stage] p, [data-stage] .report-remaining')).toHaveLength(0)
    expect(dock.text()).not.toMatch(/在流|下一步|自动刷新器|日报调度|正文补全失败|覆盖|归板率|1,831|775/)
    // 空闲（排队 0）不出进度线（满条会成为卡里最亮的元素，ui-review L-1）：在跑的打标 1 条、空闲的向量 0 条
    expect(stage(2).findAll('[role="progressbar"]')).toHaveLength(1)
    expect(dock.findAll('[role="tooltip"]')).toHaveLength(0)
    expect(dockSource).toMatch(/--dock-visual-height:\s*128px/)
    expect(dockSource).toMatch(/height:\s*var\(--home-dock-height,\s*200px\)/)
  })

  it('报错源抽离到待修托盘，正常源保持两行且溢出数长在图上', async () => {
    const sourceFeeds = makeFeeds(31, 6)
    const { dock, stage } = mountDock({ ...published, feeds: sourceFeeds })
    const visual = stage(1).get('[role="group"]')
    expect(visual.attributes('aria-label')).toBe('31 个源，6 个报错')
    expect(visual.findAll('.dock-source-grid .dock-source-tile')).toHaveLength(14)
    expect(visual.findAll('.dock-source-grid [data-status="error"]')).toHaveLength(0)
    expect(visual.findAll('.dock-pending-tray .dock-source-tile')).toHaveLength(6)
    expect(visual.get('.dock-pending-tray__label').text()).toBe('待修 6')

    // 浮层粒度降到单源（fix-home-dock-pending-and-track）：悬停哪个图标就只出哪个源
    const tiles = visual.findAll('[data-testid="pending-tile-tooltip"]')
    expect(tiles.map(tile => tile.attributes('aria-label')))
      .toEqual(['信源 1', '信源 2', '信源 3', '信源 4', '信源 5', '信源 6'])
    // 汇总浮层只挂托盘右端文本（fix-home-dock-pending-and-track 复修）：
    // 外层浮层再包住整个托盘就会成为图标浮层的祖先，悬停图标时两个框同时弹出。
    const tray = visual.get('.dock-pending-tray').element
    expect(tray.closest('[data-testid="dock-tooltip"], [data-testid="board-tooltip"]')).toBeNull()
    const tileGroup = visual.get('.dock-pending-tray__tiles').element
    expect(tileGroup.parentElement).toBe(tray)
    const tileHosts = tiles.map(tile => tooltipHost(tile.element))
    expect(new Set(tileHosts.map(host => host.element)).size).toBe(tiles.length)
    const labelHost = tooltipHost(visual.get('.dock-pending-tray__label').element)
    expect(labelHost.attributes('data-testid')).toBe('dock-tooltip')
    expect(labelHost.element.parentElement).toBe(tray)
    const summaryText = await tooltipText(labelHost)
    expect(summaryText).toBe('6 个源待修 · 悬停图标看单个报错')
    expect(summaryText).not.toContain('刷新超时')
    const errorFeeds = sourceFeeds.items.filter(feed => feed.refreshStatus === 'error')
    for (const [index, host] of tileHosts.entries()) {
      expect(host.attributes('data-testid')).toBe('dock-tooltip')
      expect(host.element.contains(tray)).toBe(false)
      expect(host.element.parentElement).toBe(tileGroup)
      const own = errorFeeds[index]!
      const text = await tooltipText(host)
      expect(text).toContain(own.title)
      expect(text).toContain(`最近一跑报错：${own.refreshError}`)
      expect(text).not.toContain(summaryText)
      for (const other of errorFeeds) {
        if (other === own) continue
        expect(text, `${own.title} 的浮层混进了 ${other.title}`).not.toContain(other.title)
        expect(text, `${own.title} 的浮层混进了其他源的报错`).not.toContain(other.refreshError)
      }
    }
    expect(visual.get('.dock-source-overflow').text()).toBe('+11')
    // 正常源瓦片可聚焦、在 tab 序列内；待修托盘图标与「+N」不可聚焦
    const liveTiles = visual.findAll('.dock-source-grid .dock-source-tile')
    expect(liveTiles).toHaveLength(14)
    for (const tile of liveTiles) {
      expect(tile.element.tagName).toBe('BUTTON')
      expect(tile.attributes('type')).toBe('button')
      expect(tile.attributes('data-feed')).toBeTruthy()
      expect(tile.attributes('disabled')).toBeUndefined()
    }
    const inert = [...visual.findAll('.dock-pending-tray .dock-source-tile'), visual.get('.dock-source-overflow')]
    expect(inert).toHaveLength(7)
    expect(inert.filter(wrapper => wrapper.element.matches('button, a, [tabindex]'))).toHaveLength(0)
    expect(articlesSource).not.toMatch(/inset 0 0 0 1px|--tile-ring/)
    expect(articlesSource).toMatch(/filter:\s*saturate\(/)
    const errorLink = stage(1).findAll('button').find(button => button.text() === '6 个源报错')!
    await errorLink.trigger('click')
    expect(dock.emitted('navigate')).toEqual([[SETTINGS_PATH_FEEDS]])

    const clean = mountDock()
    expect(clean.stage(1).find('.dock-source-grid').classes()).not.toContain('is-compact')
    expect(clean.stage(1).find('.dock-pending-tray').exists()).toBe(false)
    expect(clean.stage(1).text()).not.toMatch(/个源报错|\+\d+/)
  })

  it('有 favicon 的源先展示，无 icon 的兜底靠后并降透明度', () => {
    const sourceFeeds = makeFeeds(4)
    const items = sourceFeeds.items.map((feed, index) => index % 2 === 0 ? { ...feed, icon: '' } : feed)
    const { stage } = mountDock({ ...published, feeds: { ...sourceFeeds, items } })
    const visual = stage(1).get('[role="group"]')
    expect(visual.findAll('.dock-source-tile').map(tile => tile.attributes('aria-label'))).toEqual(['信源 2', '信源 4', '信源 1', '信源 3'])
    expect(visual.findAll('.tile--fallback').map(tile => tile.attributes('aria-label'))).toEqual(['信源 1', '信源 3'])
    expect(articlesSource).toMatch(/\.tile--fallback[^}]*opacity:\s*\.4/)
  })

  it('加工线四态：在跑流动、空闲静止、不可达只停自己并保留失败徽章', async () => {
    const { dock, stage } = mountDock()
    const tagging = stage(2).get('[aria-label="打标引擎"]')
    const vector = stage(2).get('[aria-label="向量引擎"]')
    expect(tagging.attributes('data-state')).toBe('running')
    expect(tagging.get('.engine-flow').classes()).toContain('is-flowing')
    expect(tagging.get('.engine-queued').text()).toBe('排队 176')
    expect(tagging.get('.engine-completed').text()).toBe('今日 29')
    expect(tagging.get('.engine-model').text()).toBe('Qwen')
    expect(vector.attributes('data-state')).toBe('idle')
    expect(vector.find('.engine-flow').exists()).toBe(false)
    expect(vector.get('.engine-hint').text()).toBe('空闲')
    expect(vector.get('.engine-queued').text()).toBe('排队 0')
    expect(vector.get('.engine-completed').text()).toBe('今日 34')
    expect(vector.findAll('.is-flowing')).toHaveLength(0)
    expect(tagging.findAll('[role="progressbar"]')).toHaveLength(1)
    expect(vector.findAll('[role="progressbar"]')).toHaveLength(0)

    const retry = tagging.get('[aria-label="重试打标引擎的 13 个失败任务"]')
    expect(retry.get('[role="img"]').text()).toBe('失败 13')
    // 结构守卫（fix-home-dock-retry-pill）：药丸是格头流内成员，不是卡片的绝对定位子元素——
    // jsdom 不做命中测试，只能靠这条断言把「位置」变成可回归的结果。
    expect(retry.element.parentElement?.classList.contains('engine-head')).toBe(true)
    await retry.trigger('click')
    expect(dock.emitted('retry-queue')).toEqual([['tag']])

    const offline = mountDock({
      ...published,
      aiHealthRoutes: published.aiHealthRoutes.map(route => route.capability === HOME_AI_CAPABILITY.topicTagging
        ? { ...route, reachable: false }
        : route),
    }).stage(2)
    expect(offline.get('[aria-label="打标引擎"]').attributes('data-state')).toBe('unreachable')
    expect(offline.get('[aria-label="打标引擎"] .engine-flow').classes()).not.toContain('is-flowing')
    expect(offline.get('[aria-label="打标引擎"] .engine-hint').text()).toBe('连不上')
    expect(offline.get('[aria-label="向量引擎"]').attributes('data-state')).toBe('idle')
    expect(offline.get('[aria-label="向量引擎"] .engine-hint').text()).toBe('空闲')
  })

  it('三位数失败数收紧药丸但保留完整卡名与全称 aria-label', () => {
    const { stage } = mountDock({ ...published, tagQueue: { ...published.tagQueue!, failed: 100 } })
    const retry = stage(2).get('[aria-label="重试打标引擎的 100 个失败任务"]')
    expect(retry.classes()).toContain('is-compact')
    expect(retry.get('[role="img"]').text()).toBe('失败 100')
    expect(stage(2).get('.engine-name').text()).toBe('打标引擎')
  })

  it('引擎卡结构守卫：格头列模板、药丸流内定位、装饰层与横向预算', () => {
    const style = engineSource.split('<style scoped>')[1]!
    const containerPattern = /@container engine \(max-width:\s*172px\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/
    const container = style.match(containerPattern)?.[1]
    expect(container, '@container engine').toBeTruthy()
    const baseStyle = style.replace(containerPattern, '')!
    // 精确匹配选择器并收集全部规则体，后置覆盖或更具体的定位规则也会进入断言。
    const rules = (selector: string, source = baseStyle) => {
      const css = source.replace(/\/\*[\s\S]*?\*\//g, '')
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return [...css.matchAll(new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`, 'g'))]
        .map(match => match[1]!.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim())
    }
    const rule = (selector: string, source = baseStyle) => {
      const found = rules(selector, source)
      expect(found, selector).toHaveLength(1)
      return found[0]!
    }
    const columns = (selector: string, source = baseStyle) => rule(selector, source)
      .match(/(?:^|;)\s*grid-template-columns:\s*([^;]+)/)?.[1]?.trim()
    expect(rule('.engine-head')).toMatch(/display:\s*grid/)
    expect(columns('.engine-head')).toBe('auto minmax(0, 1fr)')
    expect(columns('.engine-head:has(.engine-retry)')).toBe('auto minmax(0, 1fr) auto')

    const retryRules = rules('.engine-retry')
    expect(retryRules).toHaveLength(1)
    const css = baseStyle.replace(/\/\*[\s\S]*?\*\//g, '')
    const retrySelectors = [...css.matchAll(/(?:^|[{}])\s*([^{}]+)\{([^{}]*)\}/g)]
      .filter(match => /^\.engine-retry(?:$|[\s.:])/.test(match[1]!.trim()))
    for (const match of retrySelectors) {
      const body = match[2]!.replace(/\s+/g, ' ').trim()
      expect(body, `${match[1]!.trim()} 必须保持流内布局`).not.toMatch(/(?:^|;)\s*(?:position|top|right):/)
    }
    const retry = retryRules[0]!
    expect(retry).toMatch(/(?:^|;)\s*height:\s*24px(?:;|$)/)
    expect(retry).toMatch(/(?:^|;)\s*min-height:\s*24px(?:;|$)/)
    for (const selector of ['.engine-line', '.engine-flow', '.engine-counts', '.engine-hint']) {
      expect(rule(selector), selector).toMatch(/(?:^|;)\s*pointer-events:\s*none(?:;|$)/)
    }
    expect(rule('.engine-retry.is-compact .engine-retry__word', style)).toMatch(/display:\s*none/)

    expect(columns('.engine-head:has(.engine-retry)', container)).toBe('minmax(0, 1fr) auto')
    expect(rule('.engine-head:has(> .engine-retry) .engine-avatar', container)).toMatch(/display:\s*none/)
    expect(rule('.engine-retry__word', container)).toMatch(/display:\s*none/)
    expect(container).not.toMatch(/(?:^|[{}])\s*\.engine-avatar\s*\{/)

    // 数值守卫：先保卡名，再紧药丸。单数字全称内容宽 53.4px，紧凑「N ⟳」22.2px；
    // 三位数比紧凑单数字多两个等宽数字（14.4px），走 is-compact 后仍要给卡名留足空间。
    const gap = Number.parseFloat(rule('.engine-head').match(/(?:^|;)\s*gap:\s*([\d.]+)px/)?.[1] ?? '')
    const padX = Number.parseFloat(retry.match(/(?:^|;)\s*padding:\s*[\d.]+(?:px)?\s+([\d.]+)px/)?.[1] ?? '')
    expect(Number.isFinite(gap)).toBe(true)
    expect(Number.isFinite(padX)).toBe(true)
    expect(padX, '药丸左右 padding 下限：再窄文字就贴边了').toBeGreaterThanOrEqual(4)
    expect(gap, 'gap 下限：头像 / 药丸与身份列至少要留 4px').toBeGreaterThanOrEqual(4)
    const nameWidth = 59.41
    const fullPill = 2 * padX + 53.4
    const compactPill = 2 * padX + 22.2
    const threeDigitPill = 2 * padX + 22.2 + 14.4
    expect(180 - 40 - 2 * gap - fullPill, '1920（180px）单数字身份列可用宽').toBeGreaterThanOrEqual(nameWidth + 4)
    expect(180 - 40 - 2 * gap - compactPill, '1440（120px）窄卡身份列可用宽').toBeGreaterThanOrEqual(nameWidth + 4)
    expect(180 - 40 - 2 * gap - threeDigitPill, '1920 三位数紧凑药丸身份列可用宽').toBeGreaterThanOrEqual(nameWidth + 4)
    const breakpoint = Number.parseFloat(style.match(/@container engine \(max-width:\s*([\d.]+)px\)/)?.[1] ?? '')
    expect(breakpoint).toBe(172)
    // 149–172px 全部走两列紧凑形态，173px 起才允许三列全称。
    for (const width of [149, 149.5, 150, 172]) {
      expect(width <= breakpoint, `${width}px 应命中窄卡规则`).toBe(true)
    }
    expect(173 <= breakpoint, '173px 不应命中窄卡规则').toBe(false)
  })

  it('没配与段缺失都是空槽，不把缺失画成 0 或已清空', async () => {
    const unconfigured = mountDock({
      ...published,
      aiHealthRoutes: healthy.aiHealthRoutes.filter(route => route.capability !== HOME_AI_CAPABILITY.embedding),
    })
    const noEngine = unconfigured.stage(2).get('[aria-label="向量引擎"]')
    expect(noEngine.attributes('data-state')).toBe('unconfigured')
    expect(noEngine.text()).toContain('还没配')
    expect(noEngine.find('[role="progressbar"]').exists()).toBe(false)
    await noEngine.get('button').trigger('click')
    expect(unconfigured.dock.emitted('navigate')).toEqual([[SETTINGS_PATH_CAPABILITY_ROUTES]])

    const unavailable = mountDock({ ...published, embeddingQueue: null })
    const engine = unavailable.stage(2).get('[aria-label="向量引擎"]')
    expect(engine.attributes('data-state')).toBe('missing')
    expect(engine.text()).toContain('没拿到')
    expect(engine.text()).not.toMatch(/0|已清空/)
    expect(engine.find('[role="progressbar"]').exists()).toBe(false)
    await engine.get('button').trigger('click')
    expect(unavailable.dock.emitted('retry')).toEqual([[]])
  })

  it('排行条取前 5、按关注度降序、null 不排名，其他可展开且行是版块链接', async () => {
    const { stage } = mountDock(withRanking([15.5, 11.5, 10.5, 8, 7, 6, null]))
    const group = stage(3).get('[role="group"]')
    expect(group.attributes('aria-label')).toBe('活跃版块 7，热点 1 / 关注 5')
    const links = group.findAll('a.rank-row')
    expect(links.map(link => link.attributes('href'))).toEqual(['/tags/1', '/tags/2', '/tags/3', '/tags/4', '/tags/5'])
    expect(links.map(link => link.get('.rank-row__name').text())).toEqual(['版A', '放不下的超长版块名称', '版C', '版D', '版E'])
    expect(links[0]!.get<HTMLElement>('.rank-row__fill').element.style.width).toBe('100%')
    expect(Number.parseFloat(links[1]!.get<HTMLElement>('.rank-row__fill').element.style.width)).toBeCloseTo(74.19, 1)
    expect(group.get('.rank-row--unknown').text()).toBe('1 个版块热度未知—')
    expect(group.findAll('a[href="/tags/7"]')).toHaveLength(0)
    expect(group.get('.rank-row--summary').text()).toBe('其他 1 板')
    await group.get('.rank-row--summary').trigger('click')
    expect(group.findAll('a.rank-row')).toHaveLength(6)
    expect(group.get('a[href="/tags/6"]').isVisible()).toBe(true)
  })

  it('版块 hover 卡只读真实 overview 字段，矩阵 14 格、泳道按 14 天合计取 top3', async () => {
    const { stage } = mountDock(withRanking([15.5, 11.5, 10.5, 8, 7, 6]))
    const trigger = stage(3).findAll('[data-testid="board-tooltip"]')[0]!
    await trigger.trigger('mouseenter')
    const card = trigger.get('[role="tooltip"]')
    expect(card.text()).toContain('版A')
    expect(card.text()).toContain('热点')
    expect(card.text()).toContain('15.5')
    expect(card.text()).toContain('+50%')
    expect(card.text()).toContain('挂 42 个标签')
    expect(card.findAll('.board-card__cell')).toHaveLength(14)
    expect(card.findAll('.board-card__lane-name').map(row => row.text())).toEqual(['大模型发布与评测', '开源权重与本地部署', '厂商商业与定价'])
    expect(card.text()).toContain('生成式 AI 日报 · 新模型集中发布')
    expect(card.text()).toContain('点击进版块')
    expect(card.findAll('button, [role="button"], a, [tabindex="0"]')).toHaveLength(0)
  })

  it('信位置按 8 + 44 × now/due，到点后沿轨道前进且不越过 100%', () => {
    const before = mountDock({ ...healthy, now: '2026-12-06T14:00:00+08:00' }).stage(4).get(reportTrack)
    const letter = before.get('.report-letter')
    const letterPosition = inlineStylePercent(letter, 'inset-inline-start')
    expect(letterPosition).toBeCloseTo(37.33, 1)
    expect(letter.classes()).toContain('is-heartbeat')
    expect(before.find('.return-stamp').exists()).toBe(false)
    expect(before.get('.report-node--due .report-node__time').text()).toBe('21:00')
    expect(before.get('.report-node--fallback .report-node__time').text()).toBe('23:30')
    expect(before.get('.paper-stack').text()).toBe('上期 · 1 板')
    expect(before.get('.date-stamp').text()).toBe('2026-12-05')

    // 实墨段与信件同源（fix-home-dock-pending-and-track）：起点归零后宽度 = 信件位置
    const fill = before.get('.report-route__fill')
    expect(inlineStylePercent(fill, 'width')).toBeCloseTo(letterPosition, 6)
    const fillRule = reportSource.match(/\.report-route__fill\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(fillRule).toMatch(/(?:^|;)\s*left:\s*0(?:;|$)/)
    expect(fillRule).not.toMatch(/(?:^|;)\s*left:\s*8%/)

    const after = mountDock({ ...healthy, now: '2026-12-06T22:00:00+08:00' }).stage(4).get(reportTrack)
    const position = inlineStylePercent(after.get('.report-letter'), 'inset-inline-start')
    expect(position).toBeCloseTo(64.8, 1)
    expect(position).toBeLessThanOrEqual(100)
    expect(inlineStylePercent(after.get('.report-route__fill'), 'width')).toBeCloseTo(position, 6)
  })

  it('只有跑失败或该出没出才盖退回戳，AI 未配整条降透明度', () => {
    const overdue = mountDock({ ...healthy, now: '2026-12-06T23:50:00+08:00' }).stage(4).get(reportTrack)
    expect(overdue.attributes('data-state')).toBe('overdue')
    expect(overdue.get('.return-stamp').text()).toBe('退回')
    expect(overdue.get('.track-current').text()).toBe('今天 没出报')
    expect(overdue.get('.report-node--fallback').attributes('data-kind')).toBe('error')

    const failed = mountDock({
      ...healthy,
      now: '2026-12-06T22:00:00+08:00',
      dailyReportScheduler: { ...healthy.dailyReportScheduler!, lastExecutionTime: '2026-12-06T21:00:00+08:00', lastError: 'boom' },
    }).stage(4).get(reportTrack)
    expect(failed.attributes('data-state')).toBe('failed')
    expect(failed.find('.return-stamp').exists()).toBe(true)

    const aiMissing = mountDock({
      ...healthy,
      aiHealthRoutes: healthy.aiHealthRoutes.filter(route => route.capability !== HOME_AI_CAPABILITY.dataEnrichmentNews),
    }).stage(4).get(reportTrack)
    expect(aiMissing.attributes('data-ai-missing')).toBeDefined()

    // 已出报：实墨段从轨道左端起、止于投递口（duePosition 52）
    const out = mountDock().stage(4).get(reportTrack)
    expect(out.attributes('data-state')).toBe('out')
    expect(inlineStylePercent(out.get('.report-route__fill'), 'width')).toBeCloseTo(52, 6)
  })

  it('第一个卡住阶段独占实底，其他格只留文字动作；关注不抢主动作', async () => {
    const snapshot = {
      ...healthy, feeds: makeFeeds(31, 17),
      aiHealthRoutes: healthy.aiHealthRoutes.map(route => route.capability === HOME_AI_CAPABILITY.embedding
        ? { ...route, reachable: false } : route),
      dailyReportScheduler: { ...healthy.dailyReportScheduler!, status: 'stopped' },
    }
    const { dock, head, stage, action } = mountDock(snapshot)
    expect(stage(1).attributes('data-alert')).toBe('attention')
    expect(stage(2).attributes('data-alert')).toBe('halted')
    expect(stage(4).attributes('data-alert')).toBe('halted')
    expect(head(1).text()).toMatch(/关注 ·\s*读文章/)
    expect(head(2).text()).toMatch(/卡住 ·\s*看队列/)
    expect(dock.findAll(primary)).toHaveLength(1)
    expect(head(2).get(primary).element).toBe(action(2).element)
    expect([1, 2, 3, 4].map(id => head(id).getComponent(AppButton).props('variant')))
      .toEqual(['ghost', 'primary', 'ghost', 'ghost'])
    await action(2).trigger('click')
    expect(dock.emitted('open-queue')).toEqual([['embedding']])
  })

  it('全部源报错时动作是看订阅源；无卡住时读日报为主动作', async () => {
    const allError = mountDock({ ...published, feeds: makeFeeds(31, 31) })
    expect(allError.head(1).text()).toMatch(/卡住 ·\s*看订阅源/)
    await allError.action(1).trigger('click')
    expect(allError.dock.emitted('navigate')).toEqual([[SETTINGS_PATH_FEEDS]])

    const normal = mountDock({ ...published, feeds: makeFeeds(31, 17) })
    expect(normal.dock.findAll(primary)).toHaveLength(1)
    expect(normal.head(4).get(primary).text()).toBe('读日报')
    await normal.action(4).trigger('click')
    expect(normal.dock.emitted('open-report')).toEqual([[]])
  })

  it('读取中显示四格同形骨架，读取失败时全坞唯一重试在把手上', async () => {
    const loading = mountDock(missing, { loading: true })
    for (const name of ['articles', 'tagging', 'boards', 'report']) {
      expect(loading.dock.get(`[data-testid="dock-skeleton-${name}"]`).attributes('aria-hidden')).toBe('true')
    }
    expect(loading.dock.find(primary).exists()).toBe(false)

    // 首屏全失败且没有旧值：四格状态词读取失败、四枚动作 disabled、重试只在把手
    const failed = mountDock(missing, { snapshotFailed: true })
    for (const [i, name] of actions.entries()) {
      expect(failed.head(i + 1).text()).toMatch(new RegExp(`读取失败 ·\\s*${name}`))
      expect(failed.action(i + 1).attributes('disabled')).toBeDefined()
    }
    expect(failed.dock.find(primary).exists()).toBe(false)
    expect(failed.dock.findAll('.dock-problem')).toHaveLength(0)
    const handle = failed.dock.get('[data-testid="dock-handle"]')
    expect(handle.find('[aria-label="折叠前景坞"]').exists()).toBe(true)
    const failedRetries = failed.dock.findAll('[aria-label="读取失败，重试"]')
    expect(failedRetries).toHaveLength(1)
    expect(handle.element.contains(failedRetries[0]!.element)).toBe(true)
    await handle.get('[aria-label="读取失败，重试"]').trigger('click')
    expect(failed.dock.emitted('retry')).toEqual([[]])

    // 轮询失败但旧快照还在（U-2）：四格不清空，旧内容降透明、瓦片 disabled，重试仍只在把手
    const stale = mountDock(published, { snapshotFailed: true })
    for (const [i, name] of actions.entries()) {
      expect(stale.head(i + 1).text()).toMatch(new RegExp(`读取失败 ·\\s*${name}`))
      expect(stale.action(i + 1).attributes('disabled')).toBeDefined()
    }
    expect(stale.dock.find(primary).exists()).toBe(false)
    expect(stale.dock.findAll('.dock-stage-metric[data-failed]')).toHaveLength(4)
    expect(stale.dock.findAll('.dock-problem')).toHaveLength(0)
    const tiles = stale.dock.findAll('.dock-source-grid .dock-source-tile')
    expect(tiles.length).toBeGreaterThan(0)
    for (const tile of tiles) expect(tile.attributes('disabled')).toBeDefined()
    const staleRetries = stale.dock.findAll('[aria-label="读取失败，重试"]')
    expect(staleRetries).toHaveLength(1)
    expect(stale.dock.get('[data-testid="dock-handle"]').element.contains(staleRetries[0]!.element)).toBe(true)
  })

  it('单端点读取失败时该格只留状态文案，重试统一在把手', async () => {
    const { dock, stage } = mountDock(published, { errors: { articles: '加载失败' } })
    const problem = stage(1).get('.dock-problem')
    expect(problem.attributes('role')).toBe('status')
    expect(problem.text()).toBe('文章统计读取失败')
    expect(problem.findAll('button')).toHaveLength(0)
    expect(stage(1).find('.dock-stage-metric[data-failed]').exists()).toBe(false)
    expect(stage(1).get('.dock-stage-status').text()).toContain('读取失败')
    expect(dock.findAll('.dock-problem')).toHaveLength(1)
    for (const id of [2, 3, 4]) {
      expect(stage(id).find('.dock-problem').exists()).toBe(false)
      expect(stage(id).find('.dock-stage-metric').exists()).toBe(true)
    }
    const retry = dock.findAll('[aria-label="读取失败，重试"]')
    expect(retry).toHaveLength(1)
    const handle = dock.get('[data-testid="dock-handle"]')
    expect(handle.element.contains(retry[0]!.element)).toBe(true)
    await retry[0]!.trigger('click')
    expect(dock.emitted('retry')).toEqual([[]])
  })

  it('窄屏保留四个动作与失败徽章，数字仍包在图形语义里', async () => {
    resize.width = 180
    const { dock, stage, action } = mountDock({ ...published, tagQueue: { ...healthy.tagQueue!, failed: 13 } })
    expect(actions.map((_, i) => action(i + 1).isVisible())).toEqual(Array(4).fill(true))
    const retry = stage(2).get('[aria-label="打标引擎"]').get('[aria-label="重试打标引擎的 13 个失败任务"]')
    expect(retry.isVisible()).toBe(true)
    expect(retry.get('[role="img"]').text()).toBe('失败 13')
    expect(numericText(stage(2), { outsideGraphics: true })).toEqual([])
    expect(stage(2).get('[aria-label="向量引擎"]').find('button').exists()).toBe(false)
    await retry.trigger('click')
    expect(dock.emitted('retry-queue')).toEqual([['tag']])
  })

  it('折叠有高度过渡且与内容并行起步；摘要条零数字并持久化', async () => {
    const css = dockSource.split('<style scoped>')[1]!
    const name = dockSource.match(/<Transition name="([^"]+)"/)?.[1]
    expect(name).toBeTruthy()
    for (const phase of ['enter', 'leave']) {
      const active = css.match(new RegExp(`\\.${name}-${phase}-active\\s*\\{([^}]+)\\}`))?.[1]
      expect(active).toMatch(/transition:\s*opacity var\(--duration-base\)[^,]*,\s*transform var\(--duration-base\)/)
    }
    expect(css).toMatch(/opacity:\s*0/)
    expect(css).toMatch(/transform:\s*translateY\(-?\d+px\)/)
    expect(css).toMatch(/height:\s*var\(--home-dock-height,\s*52px\)/)
    expect(css).not.toMatch(/transition-all/)
    expect(css).toMatch(/\.foreground-dock\.foreground-dock\s*\{[^}]*transition:\s*height var\(--duration-base\) var\(--ease-spring\)/)

    const initial = mountDock()
    await initial.dock.get('[aria-label="折叠前景坞"]').trigger('click')
    const row = initial.dock.get(summary)
    expect(row.findAll('li').map(el => el.text())).toEqual(['文章', '打标', '版块', '日报'])
    expect(numericText(row)).toEqual([])
    expect(row.findAll('button')).toHaveLength(1)
    expect(row.get(primary).text()).toBe('读日报')
    expect(initial.dock.find('[data-stage]').exists()).toBe(false)

    const restored = mountDock()
    await nextTick()
    expect(restored.dock.get(summary).isVisible()).toBe(true)
    await restored.dock.get('[aria-label="展开前景坞"]').trigger('click')
    await flushPromises()
    expect(restored.dock.find(summary).exists()).toBe(false)
    expect(restored.dock.findAll('[data-stage]')).toHaveLength(4)
  })

  it('四格铺满整条坞：栅格无控制列、最小宽 960，把手骑上沿正中不压格头', () => {
    const css = dockSource.split('<style scoped>')[1]!.replace(/\/\*[\s\S]*?\*\//g, '')
    const block = (selector: string) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const found = [...css.matchAll(new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`, 'g'))]
      return found.map(match => match[1]!.replace(/\s+/g, ' ').trim()).join('; ')
    }
    expect(block('.dock-track')).toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
    expect(block('.dock-track')).toMatch(/min-width:\s*960px/)
    expect(dockSource).not.toMatch(/56px|dock-controls/)

    const handle = block('.dock-handle')
    expect(handle).toMatch(/position:\s*absolute/)
    expect(handle).toMatch(/top:\s*-10px/)
    expect(handle).toMatch(/left:\s*50%/)
    expect(handle).toMatch(/transform:\s*translateX\(-50%\)/)
    expect(handle).toMatch(/background:\s*var\(--glass-bg\)/)
    expect(handle).toMatch(/border:\s*1px solid var\(--glass-edge\)/)
    expect(handle).toMatch(/border-radius:\s*8px 8px 0 0/)
    // 不遮挡任一格头：把手压进坞顶的深度 ≤ 格头 padding-top
    const overlap = Number(handle.match(/height:\s*(\d+)px/)?.[1]) - Number(handle.match(/top:\s*-(\d+)px/)?.[1])
    const stagePadding = Number(dockSource.match(/\.dock-stage\s*\{[^}]*padding:\s*(\d+)px/)?.[1])
    expect(overlap).toBeGreaterThan(0)
    expect(overlap).toBeLessThanOrEqual(stagePadding)

    const { dock } = mountDock()
    const handleEl = dock.get('[data-testid="dock-handle"]').element
    expect(handleEl.closest('.dock-track')).toBeNull()
    expect(handleEl.closest('.foreground-dock')).toBe(dock.get('.foreground-dock').element)
    // 把手在树序最前（Tab 顺序第一），压顶不靠树序而靠 absolute 定位
    expect(dock.get('.foreground-dock').element.firstElementChild).toBe(handleEl)
  })

  it('折叠态把手贴着坞顶，图标翻成展开并朝右出气泡', async () => {
    localStorage.setItem(prefsKey, 'collapsed')
    const { dock } = mountDock()
    await flushPromises()
    const handle = dock.get('[data-testid="dock-handle"]')
    expect(dock.get('.foreground-dock').classes()).toContain('is-collapsed')
    expect(handle.find('[data-icon="mdi:chevron-up"]').exists()).toBe(true)
    const button = handle.get('button[aria-label="展开前景坞"]')
    expect(tooltipHost(button.element).attributes('data-placement')).toBe('right')
    const css = dockSource.split('<style scoped>')[1]!
    expect(css).toMatch(/\.dock-handle\s*\{[^}]*top:\s*-10px/)
    expect(css).not.toMatch(/\.is-collapsed[^{]*\.dock-handle/)
  })

  it('折叠高度与内容并行；out-in 不叠骨架（旧内容离场完才挂新内容）', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    try {
      const { dock, collapsed } = mountDock(published, {}, { realTransition: true })
      await nextTick()
      await dock.get('[aria-label="折叠前景坞"]').trigger('click')
      await nextTick()
      // 高度不等内容离场，与 dock-view 同帧起步
      expect(collapsed.value).toBe(true)
      expect(dock.get('.foreground-dock').classes()).toContain('is-collapsed')
      // 但旧内容（四格）仍在商场，摘要条还没挂——两者不同时在场
      expect(dock.find('[data-stage]').exists()).toBe(true)
      expect(dock.find(summary).exists()).toBe(false)
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(dock.find(summary).exists()).toBe(false)
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(dock.find('[data-stage]').exists()).toBe(false)
      expect(dock.find(summary).exists()).toBe(true)

      await dock.get('[aria-label="展开前景坞"]').trigger('click')
      await nextTick()
      expect(collapsed.value).toBe(false)
      expect(dock.find(summary).exists()).toBe(true)
      expect(dock.find('[data-stage]').exists()).toBe(false)
      vi.advanceTimersToNextFrame()
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(dock.find(summary).exists()).toBe(false)
      expect(dock.findAll('[data-stage]')).toHaveLength(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('点正常源瓦片发 open-reading 带 feedId；待修托盘与「读文章」仍走既有入口', async () => {
    const { dock, stage } = mountDock({ ...published, feeds: makeFeeds(31, 6) })
    const tiles = stage(1).findAll('.dock-source-grid .dock-source-tile')
    expect(tiles).toHaveLength(14)
    await tiles[0]!.trigger('click')
    expect(dock.emitted('open-reading')).toEqual([[{ feedId: '7' }]])

    await stage(1).get('.dock-pending-tray .dock-source-tile').trigger('click')
    expect(dock.emitted('open-reading')).toHaveLength(1)

    const clean = mountDock(published)
    await clean.action(1).trigger('click')
    expect(clean.dock.emitted('open-reading')).toEqual([[{}]])
  })

  it('坞内样式不写死颜色、不用 transition-all，入场基态可见', () => {
    for (const source of [dockSource, articlesSource, engineSource, boardSource, reportSource]) {
      expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
      expect(source).not.toMatch(/transition-all/)
    }
    expect(boardSource).toMatch(/\.rank-row__fill\s*\{[^}]*opacity:\s*1[^}]*animation:[^}]*backwards/s)
    expect(articlesSource).toMatch(/\.dock-source-tile\s*\{[^}]*transition:[^}]*transform/s)
  })
})
