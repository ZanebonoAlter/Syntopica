import { describe, expect, it } from 'vitest'
import type { HomeAiHealthRoute, HomeMapSnapshot, RadarBoard } from '~/api'
import {
  DAILY_REPORT_DESTINATION,
  EMBEDDING_QUEUE_UNIT,
  HOME_AI_CAPABILITY as CAP,
  SETTINGS_PATH_AI_PROVIDERS,
  SETTINGS_PATH_CAPABILITY_ROUTES,
  SETTINGS_PATH_FEEDS,
  SETTINGS_PATH_RUNTIME_SCHEDULERS,
  TAG_QUEUE_UNIT,
  aiConfigDestination,
  alertedStationCount,
  alertedStations,
  capabilityState,
  dailyReportTodayState,
  deriveHomeMap,
  globalStatus,
  hasReportToday,
  isPipelineHalted,
  latestReportDate,
  nextStep,
  reportsOnLatest,
  settingsPathRuntimeQueue,
  stageAlerts,
  stationAlerts,
  top3Headlines,
} from './deriveHomeMap'

/**
 * 【永久·规则回归】首页脉络地图诊断两层（tasks 11.2）。
 * 诊断规则是 spec 现役契约（顶栏层首个命中 / 站点层多站同时命中 / 去配 AI 两去向 / 停机判定 /
 * top3 过滤 / embedding 缺失不断言清零 / 量纲标注），按真实规则回归保留。
 */

function route(capability: string, reachable: boolean, routeName = 'default'): HomeAiHealthRoute {
  return { routeName, capability, primaryModel: 'model-x', vendor: 'vendor-x', reachable }
}

function boardRow(overrides: Partial<RadarBoard> & { boardId: string, label: string }): RadarBoard {
  return {
    tagCount: 1,
    reportDate: '2026-12-04',
    reportTitle: '头条',
    reportArticleCount: null,
    reportEventCount: null,
    todayClues: null,
    last3Clues: null,
    prev3Clues: null,
    attention: 1,
    heatRuleVersion: '',
    clueDays: null,
    dataDelayed: false,
    dataUnavailable: false,
    lanes: [],
    ...overrides,
  }
}

/** 基线：库非空、未暂停、三引擎可达、有版块、出过报且今天已出——两层都不命中。 */
function snapshot(overrides: Partial<HomeMapSnapshot> = {}): HomeMapSnapshot {
  return {
    pollReconciled: true,
    analysisPaused: false,
    aiHealthy: true,
    aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, true), route(CAP.feedDiscovery, true)],
    tagQueue: { pending: 10, processing: 1, completedToday: 50, failed: 0 },
    embeddingQueue: { pending: 0, processing: 0, completedToday: 5, failed: 0 },
    unreadCount: 0,
    dailyReportScheduler: { isExecuting: false, status: 'idle', scheduleTime: '21:00', scheduleDeadline: '23:30' },
    dataAsOf: null,
    feeds: { total: 31, errors: 0, autoSummaryEnabled: 4, items: [] },
    articles: { unarchived: 2387, unread: 1832, favorite: 192 },
    boards: [{ id: '1', label: 'A', slug: 'a', tagCount: 1, refCount: 1, description: '', displayOrder: 0, status: 'active', isProtected: false, enrichmentEnabled: false }],
    overview: {
      date: '2026-12-05',
      boards: [
        boardRow({ boardId: '1', label: 'A', reportDate: '2026-12-04', reportTitle: '头条甲', attention: 20 }),
        boardRow({ boardId: '2', label: 'B', reportDate: '2026-12-05', reportTitle: '头条乙', attention: 3 }),
      ],
      topLanes: null,
    },
    todayReports: { date: '2026-12-05', reports: [{ reportId: '9', boardId: '2', periodDate: '2026-12-05', title: 't', status: 'completed' }] },
    contentCompletion: {
      aiConfigured: true,
      isExecuting: false,
      pending: 2,
      processing: 0,
      blocked: 2,
      completed: 84672,
      failed: 0,
      total: 84687,
      nextRun: '',
      lastError: '',
      blockedReasons: { waitingForFirecrawl: 0, feedDisabled: 2, aiUnconfigured: 0, readyButMissingContent: 0 },
    },
    catalogStatus: { total: 3097, ok: 0, broken: 0, unknown: 3097, gone: 0, embedded: 0 },
    ingestStats: null,
    annotationCount: 23,
    boardHitStats: null,
    activeAuxiliaryLabelCount: 24684,
    compositeLabelCount: 17,
    stale: {},
    ...overrides,
  }
}

const ALL_UNREACHABLE = [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, false)]

/** 头条夹具行：attention=null 的行同时标 data_unavailable。 */
function row(boardId: string, attention: number | null, reportTitle: string, reportDate = '2026-12-04'): RadarBoard {
  return boardRow({ boardId, label: `板${boardId}`, attention, reportTitle, reportDate, dataUnavailable: attention === null })
}

describe('顶栏层 globalStatus：首个命中或 null', () => {
  it('全不命中为 null，站点层也为空', () => {
    const s = snapshot()
    expect(globalStatus(s)).toBeNull()
    expect(stationAlerts(s)).toEqual([])
    expect(alertedStations(s)).toEqual([])
    expect(deriveHomeMap(s)).toMatchObject({ global: null, alerts: [], alertedStations: [], halted: false })
  })

  it('同时满足多行条件时只返回顺序最靠前的一条（空库 > 暂停 > 没版块 > 没成稿）', () => {
    const tag = { pending: 0, processing: 0, completedToday: 7, failed: 0 }
    const noReportOverview = { date: '2026-12-05', boards: [boardRow({ boardId: '1', label: 'A', reportDate: '', reportTitle: '' })], topLanes: null }
    const all = snapshot({
      analysisPaused: true,
      tagQueue: tag,
      feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] },
      boards: [],
      overview: noReportOverview,
      todayReports: { date: '2026-12-05', reports: [] },
    })
    expect(globalStatus(all)?.kind).toBe('empty_library')
    expect(globalStatus({ ...all, feeds: snapshot().feeds })?.kind).toBe('analysis_paused')
    expect(globalStatus({ ...all, feeds: snapshot().feeds, analysisPaused: false })?.kind).toBe('no_boards')
    expect(globalStatus({ ...all, feeds: snapshot().feeds, analysisPaused: false, boards: snapshot().boards })?.kind).toBe('never_reported')
  })

  it('四条文案骨架与动作标识逐字对表', () => {
    expect(globalStatus(snapshot({ feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } }))).toEqual({
      kind: 'empty_library',
      message: '空库：整条线在等第一个订阅源',
      action: 'add_feed',
    })
    expect(globalStatus(snapshot({ analysisPaused: true }))).toEqual({
      kind: 'analysis_paused',
      message: '分析已暂停：③④ 不接活，② 抓取仍在跑',
      action: 'resume_analysis',
    })
    expect(globalStatus(snapshot({ boards: [], tagQueue: { pending: 0, processing: 0, completedToday: 7, failed: 0 } }))).toEqual({
      kind: 'no_boards',
      message: '标签打出来 7 篇，还没有版块接住',
      action: 'create_board',
    })
    expect(globalStatus(snapshot({ overview: { date: '2026-12-05', boards: [boardRow({ boardId: '1', label: 'A', reportDate: '', reportTitle: '' })], topLanes: null } }))).toEqual({
      kind: 'never_reported',
      message: '版块有了，还没成过一次稿',
      action: 'generate_report',
    })
  })

  it('⑧ 单独关注时只进聚合数量，保留读最近一期的动作', () => {
    const s = snapshot({ todayReports: { date: '2026-12-05', reports: [] } })
    expect(globalStatus(s)).toBeNull()
    expect(alertedStationCount(s)).toBe(1)
    expect(stationAlerts(s)).toMatchObject([{ station: 8, level: 'attention', action: 'read_latest_report' }])
  })

  it('③④ 停摆且 ⑧ 关注时，顶栏只聚合 3 站', () => {
    const s = snapshot({
      aiHealthy: false,
      aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, true)],
      todayReports: { date: '2026-12-05', reports: [] },
    })
    expect(deriveHomeMap(s)).toMatchObject({
      global: null, alertedStations: [3, 4, 8], alertedStationCount: 3,
    })
  })

  it('站点层问题（引擎不可达 / 源报错 / 补全失败）不进顶栏', () => {
    const s = snapshot({
      aiHealthRoutes: ALL_UNREACHABLE,
      aiHealthy: false,
      feeds: { total: 31, errors: 4, autoSummaryEnabled: 4, items: [] },
      contentCompletion: { ...snapshot().contentCompletion!, failed: 11 },
    })
    expect(globalStatus(s)).toBeNull()
    expect(alertedStations(s)).toEqual([3, 4, 1, 2, 9])
  })

  it('判据拿不到（段为 null）时该行不命中、不填 0', () => {
    // feeds 未知 → 不报空库
    expect(globalStatus(snapshot({ feeds: null }))).toBeNull()
    // 队列未知 → 不报「没版块」（boards=[] 但 completedToday 未知）
    expect(globalStatus(snapshot({ boards: [], tagQueue: null }))).toBeNull()
    // overview 未知 → 不报「没成过稿」
    expect(globalStatus(snapshot({ overview: null }))).toBeNull()
    // today 未知 → 不标 ⑧「今天未出报」
    expect(stationAlerts(snapshot({ todayReports: null }))).toEqual([])
  })
})

describe('站点层 stationAlerts：多站同时命中、表序输出', () => {
  it('三引擎不可达 + 源报错 + 补全失败 + 空转 → ③④①②⑨ 同时命中，顺序照表', () => {
    const s = snapshot({
      aiHealthRoutes: ALL_UNREACHABLE,
      aiHealthy: false,
      feeds: { total: 31, errors: 4, autoSummaryEnabled: 4, items: [] },
      articles: { unarchived: 0, unread: 0, favorite: 0 },
      contentCompletion: { ...snapshot().contentCompletion!, failed: 11 },
    })
    const alerts = stationAlerts(s)
    expect(alerts.map(a => [a.station, a.kind])).toEqual([
      [3, 'topic_tagging_unreachable'],
      [4, 'embedding_unreachable'],
      [1, 'feed_errors'],
      [2, 'content_failed'],
      [2, 'dock_idle'],
      [9, 'feed_discovery_unreachable'],
    ])
    expect(alerts.map(a => a.message)).toEqual([
      '引擎不可达 · 打标停摆，10 篇只增不减',
      '引擎不可达 · 停摆',
      '4 个源抓取报错',
      '正文补全 11 篇失败，维护任务会自动重试',
      '等首批 / 4 个源报错，② 空转中',
      '发现引擎不可达，刷新 / 问答会失败',
    ])
    expect(alerts.map(a => a.level)).toEqual(['halted', 'halted', 'attention', 'attention', 'attention', 'halted'])
    // 动作去向：三条引擎都是「有 route 但不可达」→ 去配 AI 落 AI 供应商（spec 降级序）
    expect(alerts.map(a => [a.action, a.actionPath])).toEqual([
      ['configure_ai', SETTINGS_PATH_AI_PROVIDERS],
      ['configure_ai', SETTINGS_PATH_AI_PROVIDERS],
      ['view_feeds', SETTINGS_PATH_FEEDS],
      ['view_queue', SETTINGS_PATH_RUNTIME_SCHEDULERS],
      ['view_feeds', SETTINGS_PATH_FEEDS],
      ['configure_ai', SETTINGS_PATH_AI_PROVIDERS],
    ])
    expect(alertedStations(s)).toEqual([3, 4, 1, 2, 9])
  })

  it('同站多条按表序：③ 引擎不可达 → 打标失败 → 排队积压；小卡取首条', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, true), route(CAP.feedDiscovery, true)],
      tagQueue: { pending: 246, processing: 0, completedToday: 1165, failed: 3 },
    })
    const alerts = stationAlerts(s)
    expect(alerts.every(a => a.station === 3)).toBe(true)
    expect(alerts.map(a => a.kind)).toEqual(['topic_tagging_unreachable', 'tag_failed', 'tag_backlog'])
    expect(alerts.map(a => a.message)).toEqual([
      '引擎不可达 · 打标停摆，246 篇只增不减',
      '3 篇打标失败，等重试',
      '卡在 ③：246 篇排队、0 在岗',
    ])
    expect(alerts[0]).toMatchObject({ action: 'configure_ai', capability: CAP.topicTagging })
    expect(alerts[1]?.actionPath).toBe(settingsPathRuntimeQueue('tag'))
    expect(settingsPathRuntimeQueue('embedding')).toBe('/settings?section=runtime-status&tab=queues&queue=embedding')
  })

  it('积压阈值是 > 200：200 不命中、201 命中', () => {
    expect(stationAlerts(snapshot({ tagQueue: { pending: 200, processing: 0, completedToday: 0, failed: 0 } }))).toEqual([])
    expect(stationAlerts(snapshot({ tagQueue: { pending: 201, processing: 2, completedToday: 0, failed: 0 } })).map(a => a.kind)).toEqual(['tag_backlog'])
  })

  it('空转句：有源报错写「等首批 / N 个源报错」，没有源报错不写「0 个源报错」', () => {
    const idle = { unarchived: 0, unread: 0, favorite: 0 }
    const idleMessage = (s: HomeMapSnapshot) => stationAlerts(s).find(a => a.kind === 'dock_idle')?.message
    expect(idleMessage(snapshot({ articles: idle }))).toBe('等首批，② 空转中')
    expect(idleMessage(snapshot({ articles: idle, feeds: { total: 31, errors: 2, autoSummaryEnabled: 0, items: [] } }))).toBe('等首批 / 2 个源报错，② 空转中')
    // 库空（feeds.total=0）时空转不成立（那是顶栏的空库）
    expect(stationAlerts(snapshot({ articles: idle, feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } }))).toEqual([])
  })

  it('引擎可达性按 capability 判：有任一 route 可达即可达；无 route 或全不可达为不可达', () => {
    expect(capabilityState(snapshot(), CAP.topicTagging)).toBe('reachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.topicTagging, true, 'backup')] }), CAP.topicTagging)).toBe('reachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false)] }), CAP.topicTagging)).toBe('unreachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [] }), CAP.topicTagging)).toBe('unreachable')
    // 其它 capability 的 route 不算
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.embedding, true)] }), CAP.topicTagging)).toBe('unreachable')
  })

  it('poll 未对账时引擎可达性未知：不打「不可达」标', () => {
    const s = snapshot({ pollReconciled: false, aiHealthRoutes: [] })
    expect(capabilityState(s, CAP.topicTagging)).toBe('unknown')
    expect(stationAlerts(s)).toEqual([])
  })

  it('队列段缺失时不可达句不带数字，也不出现 0 / 已清空', () => {
    const s = snapshot({ aiHealthRoutes: ALL_UNREACHABLE, tagQueue: null, embeddingQueue: null })
    const messages = stationAlerts(s).map(a => a.message)
    expect(messages).toContain('引擎不可达 · 打标停摆')
    expect(messages).toContain('引擎不可达 · 停摆')
    expect(messages.some(m => m.includes('0'))).toBe(false)
    expect(messages.some(m => m.includes('清空'))).toBe(false)
  })
})

describe('阶段告警与前景坞下一步', () => {
  it('阶段取所属站最严重级，排在停摆之后的积压不降级', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, false), route(CAP.feedDiscovery, true)],
      tagQueue: { pending: 246, processing: 1, completedToday: 50, failed: 3 },
    })
    expect(stationAlerts(s).map(a => [a.station, a.level])).toEqual([[4, 'halted'], [3, 'attention'], [3, 'attention']])
    expect(stageAlerts(s)).toEqual([
      { stage: 1, name: '文章', level: 'normal' },
      { stage: 2, name: '打标', level: 'halted' },
      { stage: 3, name: '版块', level: 'normal' },
      { stage: 4, name: '日报', level: 'normal' },
    ])
  })

  it('空库优先聚焦①，即使打标阶段停摆', () => {
    const s = snapshot({ aiHealthRoutes: ALL_UNREACHABLE, feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } })
    expect(nextStep(s)).toEqual({ stage: 1, kind: 'in-place', station: 1, reason: '还没有订阅源', label: '去添加订阅源' })
  })

  it('全正常直接进入日报阅读层', () => {
    expect(nextStep(snapshot())).toEqual({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '全线就绪', label: '读日报' })
  })

  it('从左到右选第一个异常，而不是选整个流程最严重的一站', () => {
    const s = snapshot({ aiHealthRoutes: ALL_UNREACHABLE, feeds: { ...snapshot().feeds!, errors: 1 } })
    expect(nextStep(s)).toEqual({ stage: 1, kind: 'in-place', station: 1, reason: '卡在文章', label: '处理订阅源' })
  })

  it('快照不可用时重试，不报就绪', () => {
    expect(nextStep(null)).toEqual({ stage: null, kind: 'retry', reason: '读取失败', label: '重试' })
  })

  it('有最近一期且确认今日未出时才挂⑧关注，动作跳进日报阅读层', () => {
    const s = snapshot({
      overview: { date: '2026-12-05', boards: [row('1', 1, '头条')], topLanes: null },
      todayReports: { date: '2026-12-05', reports: [] },
    })
    const alerts = stationAlerts(s)
    expect(alerts).toEqual([{
      station: 8,
      kind: 'no_report_today',
      level: 'attention',
      message: '今天未出报（21:00 生成）',
      action: 'read_latest_report',
      actionPath: DAILY_REPORT_DESTINATION,
    }])
    expect(alerts[0]?.message).not.toContain('今日 0/12')
    expect(stationAlerts({ ...s, todayReports: null })).toEqual([])
    expect(stationAlerts({ ...s, overview: null })).toEqual([])
    expect(nextStep(s)).toEqual({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '今日未出报', label: '读日报' })
  })

  it('③④ 停摆、⑧ 关注：去重站数和阶段同源，主动作聚焦③', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, true)],
      tagQueue: { pending: 246, processing: 0, completedToday: 50, failed: 3 },
      todayReports: { date: '2026-12-05', reports: [] },
    })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toHaveLength(5)
    expect([...new Set(derived.alerts.map(a => a.station))]).toEqual([3, 4, 8])
    expect(alertedStationCount(s)).toBe(3)
    expect(derived.alertedStationCount).toBe(3)
    expect(derived.stageAlerts).toEqual(stageAlerts(s))
    expect(derived.stageAlerts.filter(a => a.level !== 'normal')).toEqual([
      { stage: 2, name: '打标', level: 'halted' },
      { stage: 4, name: '日报', level: 'attention' },
    ])
    expect(derived.nextStep).toEqual(nextStep(s))
    expect(nextStep(s)).toEqual({ stage: 2, kind: 'in-place', station: 3, reason: '卡在打标', label: '处理打标' })
  })
})

describe('节点停机判定独立于诊断归属', () => {
  it('paused=false 且 ai_healthy=false → 停机，且顶栏无态势、站点层按 capability 打标', () => {
    const s = snapshot({ analysisPaused: false, aiHealthy: false, aiHealthRoutes: ALL_UNREACHABLE })
    expect(isPipelineHalted(s)).toBe(true)
    expect(globalStatus(s)).toBeNull()
    expect(alertedStations(s)).toEqual([3, 4, 9])
  })

  it('手动暂停 → 停机且顶栏是「分析已暂停」；未暂停且健康 → 不停机', () => {
    const s = snapshot({ analysisPaused: true })
    expect(isPipelineHalted(s)).toBe(true)
    expect(globalStatus(s)?.kind).toBe('analysis_paused')
    expect(stationAlerts(s).map(a => [a.station, a.kind, a.level])).toEqual([
      [3, 'analysis_paused', 'halted'],
      [4, 'analysis_paused', 'halted'],
    ])
    expect(stageAlerts(s)[1]?.level).toBe('halted')
    expect(isPipelineHalted(snapshot())).toBe(false)
  })

  it('判据未知（poll 未对账）不断言停机', () => {
    expect(isPipelineHalted(snapshot({ pollReconciled: false }))).toBe(false)
  })
})

describe('去配 AI 两去向', () => {
  it('该 capability 无任何 route → 能力路由', () => {
    const s = snapshot({ aiHealthRoutes: [] })
    expect(aiConfigDestination(s, CAP.topicTagging)).toBe(SETTINGS_PATH_CAPABILITY_ROUTES)
    expect(stationAlerts(s).find(a => a.station === 3)?.actionPath).toBe('/settings?section=capability-routes')
  })

  it('有 route 但不可达 → AI 供应商', () => {
    const s = snapshot({ aiHealthRoutes: [route(CAP.embedding, false)] })
    expect(aiConfigDestination(s, CAP.embedding)).toBe(SETTINGS_PATH_AI_PROVIDERS)
    expect(stationAlerts(s).find(a => a.station === 4)?.actionPath).toBe('/settings?section=ai-providers')
  })
})

describe('top3Headlines：取前 3 行、不二次排序', () => {
  it('过滤空标题与 attention=null（不占位），保持服务端顺序，每条带自己的日期', () => {
    const s = snapshot({
      overview: {
        date: '2026-12-05',
        boards: [
          row('1', 20, '头条甲', '2026-12-03'),
          row('2', 3, ''),
          row('3', null, '未取到'),
          row('4', 3.5, '头条丁', '2026-12-05'),
          row('5', 0, '头条戊（0 仍有报）', '2026-12-04'),
          row('6', 1, '头条己'),
        ],
        topLanes: null,
      },
    })
    const headlines = top3Headlines(s)
    // 2 号空标题、3 号 null attention 都不占位；取到 1/4/5 三条，顺序与服务端一致
    expect(headlines.map(h => [h.boardId, h.attention, h.reportDate, h.tier])).toEqual([
      ['1', 20, '2026-12-03', '热点'],
      ['4', 3.5, '2026-12-05', '关注'],
      ['5', 0, '2026-12-04', '常温'],
    ])
    expect(headlines[0]?.title).toBe('头条甲')
    expect(headlines[0]?.boardLabel).toBe('板1')
  })

  it('不按 attention 二次排序：服务端序 [3, 20] 结果仍是 [3, 20]', () => {
    const s = snapshot({ overview: { date: '2026-12-05', boards: [row('a', 3, '低'), row('b', 20, '高')], topLanes: null } })
    expect(top3Headlines(s).map(h => h.attention)).toEqual([3, 20])
  })

  it('最多 3 条；overview 缺省为空数组', () => {
    const s = snapshot({ overview: { date: '2026-12-05', boards: ['1', '2', '3', '4', '5'].map(id => row(id, 1, `头条${id}`)), topLanes: null } })
    expect(top3Headlines(s)).toHaveLength(3)
    expect(top3Headlines(snapshot({ overview: null }))).toEqual([])
  })
})

describe('日报派生', () => {
  it('最近一期 = 各板 report_date 最大值；N/M 板有报', () => {
    const s = snapshot({
      overview: {
        date: '2026-12-05',
        boards: [row('1', 1, 'a', '2026-12-04'), row('2', 1, 'b', '2026-12-05'), row('3', 1, 'c', '2026-12-05'), row('4', 1, '', '')],
        topLanes: null,
      },
    })
    expect(latestReportDate(s)).toBe('2026-12-05')
    expect(reportsOnLatest(s)).toEqual({ date: '2026-12-05', boardsWithReport: 2, boardsTotal: 4 })
    expect(latestReportDate(snapshot({ overview: null }))).toBeNull()
    expect(reportsOnLatest(snapshot({ overview: { date: '', boards: [], topLanes: null } }))).toBeNull()
  })

  it('今天是否已出 = today 有无行；未知为 null', () => {
    expect(hasReportToday(snapshot())).toBe(true)
    expect(hasReportToday(snapshot({ todayReports: { date: '2026-12-05', reports: [] } }))).toBe(false)
    expect(hasReportToday(snapshot({ todayReports: null }))).toBeNull()
  })

  it('「今天…」事实态：已出 / 正在生成 / 未出（分不清原因）/ 未知不写', () => {
    expect(dailyReportTodayState(snapshot())).toBe('out')
    const emptyToday = { date: '2026-12-05', reports: [] }
    expect(dailyReportTodayState(snapshot({ todayReports: emptyToday, dailyReportScheduler: { isExecuting: true, status: 'running', scheduleTime: '21:00', scheduleDeadline: '23:30' } }))).toBe('generating')
    expect(dailyReportTodayState(snapshot({ todayReports: emptyToday }))).toBe('notOut')
    expect(dailyReportTodayState(snapshot({ todayReports: null }))).toBeNull()
  })
})

describe('量纲常量', () => {
  it('③ 文章 / ④ 标签，两者不同、不相加', () => {
    expect(TAG_QUEUE_UNIT).toBe('文章')
    expect(EMBEDDING_QUEUE_UNIT).toBe('标签')
    expect(TAG_QUEUE_UNIT).not.toBe(EMBEDDING_QUEUE_UNIT)
  })
})
