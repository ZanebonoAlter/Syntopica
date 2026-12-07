import { describe, expect, it } from 'vitest'
import type { HomeAiHealthRoute, HomeMapSnapshot, RadarBoard } from '~/api'
import type { DailyTodayState } from './deriveHomeMap'
import {
  DAILY_REPORT_DESTINATION,
  EMBEDDING_QUEUE_UNIT,
  FEED_ERROR_ATTENTION_RATIO,
  HOME_AI_CAPABILITY as CAP,
  REPORT_OVERDUE_GRACE_MINUTES,
  SETTINGS_PATH_AI_PROVIDERS,
  SETTINGS_PATH_CAPABILITY_ROUTES,
  SETTINGS_PATH_FEEDS,
  SETTINGS_PATH_RUNTIME_SCHEDULERS,
  TAG_PENDING_BACKLOG_THRESHOLD,
  TAG_QUEUE_UNIT,
  TAGS_PATH,
  aiConfigDestination,
  attentionStageCount,
  capabilityState,
  dailyReportTodayLabel,
  dailyReportTodayState,
  dailyReportTodayView,
  deriveHomeMap,
  globalStatus,
  isPipelineHalted,
  latestReportDate,
  nextStep,
  reportsOnLatest,
  settingsPathRuntimeQueue,
  stageAlerts,
  stageNotes,
  stationAlerts,
  stuckCount,
  top3Headlines,
} from './deriveHomeMap'

/**
 * 【永久】首页脉络地图诊断（rework-home-flow-status tasks 1.1）。
 * 只收两类：用户故事主线（S1 真实基线 → 全线正常 / 引擎连不上 → 卡住 / 只有关注 → 留意 /
 * 空库 / poll 未对账）与有来源的 Bug 回归（正常快照被判「卡在文章」；出报时刻前未出报被当异常）。
 * 日报日程态机用 it.each 覆盖边界跃迁。断言的都是顶栏 / 坞 / 站点卡可观察的契约。
 */

/** 出报时刻刻意不取真实基线的值：证明文案只跟字段走，也让「不写死出报时刻」的 grep 门禁对测试成立。 */
const WALL = '20:45'
const DEADLINE = '23:30'
/** 服务器本地时刻的 RFC3339 串（`now` 是字符串；`nextRun` 要毫秒数，用 `at(atWall(...))`）。 */
const atWall = (hhmm: string, day = '06') => `2026-12-${day}T${hhmm}:00+08:00`

function route(capability: string, reachable: boolean, routeName = 'default'): HomeAiHealthRoute {
  return { routeName, capability, primaryModel: 'model-x', vendor: 'vendor-x', reachable }
}

function boardRow(overrides: Partial<RadarBoard> & { boardId: string, label: string }): RadarBoard {
  return {
    tagCount: 1,
    reportDate: '2026-12-05',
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

function at(iso: string): number {
  return Date.parse(iso)
}

/** S1：2026-12-06 20:25 本机真实基线（ui-prototype/fixture.json）。 */
function snapshot(overrides: Partial<HomeMapSnapshot> = {}): HomeMapSnapshot {
  return {
    now: '2026-12-06T20:25:00+08:00',
    pollReconciled: true,
    pollFailed: false,
    analysisPaused: false,
    aiHealthy: true,
    aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, true), route(CAP.feedDiscovery, true)],
    tagQueue: { pending: 0, processing: 0, completedToday: 375, failed: 4 },
    embeddingQueue: { pending: 0, processing: 0, completedToday: 793, failed: 1 },
    unreadCount: 0,
    dailyReportScheduler: {
      isExecuting: false,
      status: 'idle',
      scheduleTime: WALL,
      scheduleDeadline: DEADLINE,
      nextRun: at(atWall(WALL)),
      lastRun: null,
      lastError: '',
      lastExecutionTime: null,
    },
    autoRefreshScheduler: { status: 'idle', lastRunStartedAt: '2026-12-06T20:24:14+08:00' },
    dataAsOf: null,
    feeds: { total: 31, errors: 6, autoSummaryEnabled: 4, items: [] },
    articles: { unarchived: 2389, unread: 1831, favorite: 194 },
    boards: [{ id: '1', label: 'A', slug: 'a', tagCount: 1, refCount: 1, description: '', displayOrder: 0, status: 'active', isProtected: false, enrichmentEnabled: false }],
    overview: {
      date: '2026-12-06',
      boards: [
        boardRow({ boardId: '1', label: 'A', reportDate: '2026-12-05', reportTitle: '头条甲', attention: 20 }),
        boardRow({ boardId: '2', label: 'B', reportDate: '2026-12-05', reportTitle: '头条乙', attention: 3 }),
      ],
      topLanes: null,
    },
    todayReports: { date: '2026-12-06', reports: [] },
    contentCompletion: {
      aiConfigured: true,
      isExecuting: false,
      pending: 2,
      processing: 0,
      blocked: 2,
      completed: 84672,
      failed: 11,
      total: 84687,
      nextRun: '',
      lastError: '',
      blockedReasons: { waitingForFirecrawl: 0, feedDisabled: 2, aiUnconfigured: 0, readyButMissingContent: 0 },
    },
    catalogStatus: { total: 3097, ok: 0, broken: 0, unknown: 3097, gone: 0, embedded: 0 },
    ingestStats: { hours: 24, total: 302, feeds: [] },
    annotationCount: 23,
    boardHitStats: null,
    activeAuxiliaryLabelCount: 24684,
    compositeLabelCount: 17,
    stale: {},
    ...overrides,
  }
}

const NO_AUTO_REFRESH = { autoRefreshScheduler: null }

function scheduler(overrides: Partial<NonNullable<HomeMapSnapshot['dailyReportScheduler']>> = {}) {
  return { ...snapshot().dailyReportScheduler!, ...overrides }
}

/**
 * 后端真实形状：开跑即写 `last_execution_time`（成功、失败都有）；失败那次 `last_run_summary` 不下发，
 * 成功那次带 `report_count`，skip 运行只有 started_at（没有 report_count）。
 */
const RAN_AT = '2026-12-06T20:45:00+08:00'
function ranToday(overrides: Partial<NonNullable<HomeMapSnapshot['dailyReportScheduler']>> = {}) {
  return scheduler({ lastExecutionTime: RAN_AT, ...overrides })
}
const ranOk = (reportCount: number) => ranToday({ lastRun: { reportCount }, lastError: '' })
const ranFailed = () => ranToday({ lastRun: null, lastError: 'failed to collect board IDs: boom' })

function noteTexts(s: HomeMapSnapshot, stage?: number): string[] {
  return stageNotes(s).filter(n => stage === undefined || n.stage === stage).map(n => n.message)
}

const STAGE_NAMES = [
  { stage: 1, name: '文章' },
  { stage: 2, name: '打标' },
  { stage: 3, name: '版块' },
  { stage: 4, name: '日报' },
] as const

function stageLevels(s: HomeMapSnapshot) {
  return Object.fromEntries(stageAlerts(s).map(a => [a.name, a.level])) as Record<'文章' | '打标' | '版块' | '日报', string>
}

describe('用户故事主线', () => {
  it('S1 真实基线（6/31 源报错、终态失败、日报未到点）→ 全线正常，下一步读日报；瑕疵只在脚注', () => {
    const s = snapshot()
    const derived = deriveHomeMap(s)
    expect(derived.global).toBeNull()
    expect(derived.alerts).toEqual([])
    expect(derived.stuckCount).toBe(0)
    expect(derived.attentionStageCount).toBe(0)
    expect(stageLevels(s)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '全线就绪', label: '读日报' })
    expect(noteTexts(s, 1)).toEqual(['6 个源报错', '正文补全 11 篇失败'])
    expect(noteTexts(s, 2)).toEqual(['4 篇打标终态失败', '1 个标签向量终态失败'])
    expect(noteTexts(s, 4)).toEqual([`今晚 ${WALL} 出报 · 还有 20 分`])
  })

  it('S3 向量引擎连不上 → ④ 卡住并拿主动作；顶栏「1 处卡住」同源', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, false), route(CAP.feedDiscovery, true)],
      embeddingQueue: { pending: 42, processing: 0, completedToday: 793, failed: 0 },
    })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toEqual([{
      station: 4,
      kind: 'embedding_unreachable',
      level: 'halted',
      message: '向量引擎连不上，42 标签在等',
      action: 'configure_ai',
      actionPath: SETTINGS_PATH_AI_PROVIDERS,
      capability: CAP.embedding,
    }])
    expect(stageLevels(s)).toEqual({ 文章: 'normal', 打标: 'halted', 版块: 'normal', 日报: 'normal' })
    expect(derived.stuckCount).toBe(1)
    // 向量炉出的事 → 就地去 ④，不再固定 ③
    expect(derived.nextStep).toEqual({ stage: 2, kind: 'in-place', station: 4, reason: '卡在打标', label: '处理打标' })
  })

  it('S2 只有关注（17/31 源报错）→ 琥珀留意、不拿主动作，下一步仍是读日报', () => {
    const s = snapshot({ feeds: { total: 31, errors: 17, autoSummaryEnabled: 4, items: [] } })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toMatchObject([{ station: 1, kind: 'feed_errors_majority', level: 'attention', message: '17 个源报错，超过一半', action: 'view_feeds' }])
    expect(stageLevels(s)).toEqual({ 文章: 'attention', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(derived.stuckCount).toBe(0)
    expect(derived.attentionStageCount).toBe(1)
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '没有卡住的阶段', label: '读日报' })
  })

  it('S8 空库 → 全局问题 + 去添加订阅源', () => {
    const s = snapshot({ feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] }, articles: { unarchived: 0, unread: 0, favorite: 0 } })
    const derived = deriveHomeMap(s)
    expect(derived.global).toEqual({ kind: 'empty_library', message: '空库：整条线在等第一个订阅源', action: 'add_feed' })
    expect(derived.alerts).toEqual([])
    expect(derived.nextStep).toEqual({ stage: 1, kind: 'in-place', station: 1, reason: '还没有订阅源', label: '去添加订阅源' })
  })

  it('poll 未对账 → 不判、全阶段未知、下一步重试；MUST NOT 打不可达标', () => {
    const s = snapshot({ pollReconciled: false, aiHealthRoutes: [], tagQueue: null, embeddingQueue: null, autoRefreshScheduler: null })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toEqual([])
    expect(derived.notes).toEqual([])
    expect(derived.stuckCount).toBe(0)
    expect(stageAlerts(s).map(a => a.level)).toEqual(['unknown', 'unknown', 'unknown', 'unknown'])
    expect(derived.nextStep).toEqual({ stage: null, kind: 'retry', reason: '读取失败', label: '重试' })
  })
})

describe('Bug 回归', () => {
  it('① 几个源报错不再被判「卡在文章」：① 无告警、文章阶段在流、顶栏不聚合', () => {
    const s = snapshot()
    expect(stationAlerts(s).filter(a => a.station === 1)).toEqual([])
    expect(nextStep(s).reason).toBe('全线就绪')
  })

  it('② 出报时刻前未出报不是异常：⑧ 无告警，今日句只由 dailyReportTodayLabel 给出且读调度器字段', () => {
    const s = snapshot()
    expect(stationAlerts(s).filter(a => a.station === 8)).toEqual([])
    expect(dailyReportTodayState(s)).toBe('not-due')
    expect(dailyReportTodayLabel(s)).toBe(`今晚 ${WALL} 出报 · 还有 20 分`)
    // 改掉出报时刻 → 文案跟着字段走
    const moved = snapshot({ dailyReportScheduler: scheduler({ scheduleTime: '20:30', nextRun: at(atWall('20:30')) }) })
    expect(dailyReportTodayLabel(moved)).toBe('今晚 20:30 出报 · 还有 5 分')
  })
})

describe('日报日程态机：按后端流程取首个命中', () => {
  const emptyToday = { date: '2026-12-06', reports: [] }

  it.each<[string, Partial<HomeMapSnapshot>, DailyTodayState]>([
    ['今天已有日报 → 已出（即使过了兜底、不在执行）', { now: atWall('23:50'), todayReports: { date: '2026-12-06', reports: [{ reportId: '9', boardId: '1', periodDate: '2026-12-06', title: 't', status: 'completed' }] } }, 'out'],
    ['今天已有日报、定时被关 → 仍是已出（今天的事已经办完）', { now: atWall('14:00'), dailyReportScheduler: scheduler({ status: 'stopped' }), todayReports: { date: '2026-12-06', reports: [{ reportId: '9', boardId: '1', periodDate: '2026-12-06', title: 't', status: 'completed' }] } }, 'out'],
    ['14:00 未出报、定时被关 → 定时没开', { now: atWall('14:00'), dailyReportScheduler: scheduler({ status: 'stopped' }) }, 'stopped'],
    ['清单里没有 daily_report 行 → 定时没开', { dailyReportScheduler: null }, 'stopped'],
    ['定时被关但 /today 没拿到（说不清今天有没有报）→ 未知', { now: atWall('14:00'), dailyReportScheduler: scheduler({ status: 'stopped' }), todayReports: null }, 'unknown'],
    ['到点、在执行、打标排队 40 → 等队列', { now: atWall('20:51'), dailyReportScheduler: scheduler({ isExecuting: true }), tagQueue: { pending: 40, processing: 3, completedToday: 375, failed: 0 } }, 'waiting-queue'],
    ['到点、在执行、向量段缺失（证不了清空）→ 仍等队列', { now: atWall('20:51'), dailyReportScheduler: scheduler({ isExecuting: true }), embeddingQueue: null }, 'waiting-queue'],
    ['在执行、两队列都清空 → 正在成稿', { now: atWall('21:05'), dailyReportScheduler: scheduler({ isExecuting: true }) }, 'generating'],
    ['20:25 未到出报时刻 → 未到点', {}, 'not-due'],
    ['恰好在出报时刻 → 已到点（调度器还没起来）→ 等队列', { now: atWall(WALL) }, 'waiting-queue'],
    ['今天跑了、0 板成稿、无错 → 0 板成稿（事实句）', { now: atWall('21:15'), dailyReportScheduler: ranOk(0) }, 'empty-run'],
    ['出报后跑失败（真实形状：有执行记录 + last_error、没有 last_run_summary）→ 没到兜底也立刻判跑失败', { now: atWall('21:15'), dailyReportScheduler: ranFailed() }, 'failed'],
    ['skip 运行（有执行记录、没有 report_count）→ 未知', { now: atWall('21:15'), dailyReportScheduler: ranToday({ lastRun: { reportCount: null } }) }, 'unknown'],
    ['last_error 非空但没有今天的执行记录 → 说不清是哪天的错，不判跑失败', { now: atWall('21:15'), dailyReportScheduler: scheduler({ lastExecutionTime: null, lastRun: null, lastError: 'boom' }) }, 'waiting-queue'],
    ['今天跑了、有成稿但 /today 为空 → 两头说法对不上，不下结论', { now: atWall('21:15'), dailyReportScheduler: ranOk(11) }, 'unknown'],
    ['兜底 + 宽限那一秒 → 还没过', { now: atWall('23:45'), dailyReportScheduler: scheduler({ nextRun: at(atWall(WALL, '07')) }) }, 'waiting-queue'],
    ['兜底 + 宽限后一秒、不在执行 → 该出没出', { now: '2026-12-06T23:45:01+08:00', dailyReportScheduler: scheduler({ nextRun: at(atWall(WALL, '07')) }) }, 'overdue'],
    ['过了兜底但调度器仍在执行、队列已清（强制生成中）→ 正在成稿，不判该出没出', { now: atWall('23:50'), dailyReportScheduler: scheduler({ isExecuting: true }) }, 'generating'],
    ['昨天跑失败、今天 10:00 → 未到点（不拿昨天的错当今天）', { now: atWall('10:00'), dailyReportScheduler: scheduler({ lastExecutionTime: atWall(WALL, '05'), lastRun: null, lastError: 'boom' }) }, 'not-due'],
    ['poll 未对账、清单为空 → 不判定时没开', { pollReconciled: false, dailyReportScheduler: null }, 'unknown'],
    ['没有 poll 服务端时间 → 未知', { now: null }, 'unknown'],
    ['/today 端点没拿到 → 未知', { todayReports: null }, 'unknown'],
    ['出报时刻字段缺失 → 未知（不写死时刻）', { dailyReportScheduler: scheduler({ scheduleTime: '' }) }, 'unknown'],
    ['兜底时刻字段缺失且已到点 → 未知', { now: atWall('22:00'), dailyReportScheduler: scheduler({ scheduleDeadline: '' }) }, 'unknown'],
    ['今天跑了、last_error 没拿到 → 分不清失败还是 0 板 → 未知', { now: atWall('21:15'), dailyReportScheduler: ranToday({ lastRun: { reportCount: 0 }, lastError: null }) }, 'unknown'],
  ])('%s', (_name, overrides, expected) => {
    expect(dailyReportTodayState(snapshot({ todayReports: emptyToday, ...overrides }))).toBe(expected)
  })

  it('今日句逐字对表；卡住两句同时是 ⑧ 的因果句', () => {
    const label = (overrides: Partial<HomeMapSnapshot>) => dailyReportTodayLabel(snapshot({ ...overrides, todayReports: emptyToday }))
    expect(label({ now: atWall('20:51'), dailyReportScheduler: scheduler({ isExecuting: true }), tagQueue: { pending: 40, processing: 3, completedToday: 375, failed: 0 } }))
      .toBe(`等打标清空再出报（还剩 40 篇）· 最晚 ${DEADLINE}`)
    // 向量段缺失 / 打标已空：不写「还剩 0 篇」
    expect(label({ now: atWall('20:51'), dailyReportScheduler: scheduler({ isExecuting: true }), embeddingQueue: null }))
      .toBe(`等打标清空再出报 · 最晚 ${DEADLINE}`)
    expect(label({ now: atWall('21:05'), dailyReportScheduler: scheduler({ isExecuting: true }) })).toBe('正在成稿')
    expect(label({ now: atWall('21:15'), dailyReportScheduler: ranOk(0) })).toBe('今天跑了 · 0 板成稿')
    expect(label({ now: atWall('21:15'), dailyReportScheduler: ranFailed() })).toBe('今天的日报跑失败了')
    expect(label({ now: atWall('23:50'), dailyReportScheduler: scheduler({ nextRun: at(atWall(WALL, '07')) }) }))
      .toBe(`过了兜底时刻（${DEADLINE}）还没出报，调度器没在跑`)
    expect(label({ dailyReportScheduler: null })).toBe('日报定时没开，今晚不会出报')
    expect(dailyReportTodayLabel(snapshot({ dailyReportScheduler: null, pollReconciled: false }))).toBe('读取失败')
    expect(dailyReportTodayLabel(snapshot({ todayReports: { date: '2026-12-06', reports: [{ reportId: '9', boardId: '1', periodDate: '2026-12-06', title: 't', status: 'completed' }] } }))).toBe('今天已出报')
    // 没有 next_run 时不编「还有 N 分」
    expect(label({ dailyReportScheduler: scheduler({ nextRun: null }) })).toBe(`今晚 ${WALL} 出报`)
  })

  it('④ 大字与副行跟状态走，拿不到的数不编', () => {
    expect(dailyReportTodayView(snapshot())).toMatchObject({ state: 'not-due', headline: WALL, detail: '还有 20 分' })
    expect(dailyReportTodayView(snapshot({ now: atWall('20:51'), dailyReportScheduler: scheduler({ isExecuting: true }), tagQueue: { pending: 40, processing: 3, completedToday: 0, failed: 0 } }))).toMatchObject({ state: 'waiting-queue', headline: '等队列', detail: '还剩 40 篇' })
    expect(dailyReportTodayView(snapshot({ now: atWall('23:50'), dailyReportScheduler: scheduler({ nextRun: at(atWall(WALL, '07')) }) }))).toMatchObject({ state: 'overdue', headline: '没出报', detail: null })
    expect(dailyReportTodayView(snapshot({ dailyReportScheduler: null }))).toEqual({ state: 'stopped', headline: '定时没开', detail: null, sentence: '日报定时没开，今晚不会出报' })
    expect(dailyReportTodayView(snapshot({ dailyReportScheduler: null, pollReconciled: false }))).toEqual({ state: 'unknown', headline: '读取失败', detail: null, sentence: '读取失败' })
  })

  it('日报定时没开算卡住：⑧ 停摆级去看调度器、④ 卡住计入 N、下一步跳调度器页；今天已出报不亮灯；未对账不判', () => {
    const stopped = snapshot({ now: atWall('14:00'), dailyReportScheduler: scheduler({ status: 'stopped' }) })
    const derived = deriveHomeMap(stopped)
    expect(derived.alerts).toEqual([{
      station: 8,
      kind: 'daily_report_stopped',
      level: 'halted',
      message: '日报定时没开，今晚不会出报',
      action: 'view_schedulers',
      actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS,
    }])
    expect(stageLevels(stopped)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'halted' })
    expect(derived.stuckCount).toBe(1)
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: SETTINGS_PATH_RUNTIME_SCHEDULERS, reason: '日报定时没开', label: '看调度器' })
    // 清单里没有 daily_report 行同样处理
    expect(stationAlerts({ ...stopped, dailyReportScheduler: null })).toMatchObject([{ kind: 'daily_report_stopped' }])
    // 今天已有日报：今天的事已经办完，不亮灯
    const out = { date: '2026-12-06', reports: [{ reportId: '9', boardId: '1', periodDate: '2026-12-06', title: 't', status: 'completed' }] }
    expect(stationAlerts({ ...stopped, todayReports: out })).toEqual([])
    expect(stuckCount({ ...stopped, todayReports: out })).toBe(0)
    // poll 未对账：清单还没落地，不判
    expect(stationAlerts({ ...stopped, pollReconciled: false, dailyReportScheduler: null })).toEqual([])
  })

  it('跑了但零成稿是事实不是异常：⑧ 无告警、不计数', () => {
    const s = snapshot({ now: atWall('21:15'), dailyReportScheduler: ranOk(0) })
    expect(stationAlerts(s)).toEqual([])
    expect(stuckCount(s)).toBe(0)
    expect(noteTexts(s, 4)).toEqual(['今天跑了 · 0 板成稿'])
  })

  it('兜底后仍无报才是卡住：⑧ 停摆级 + 去叙事工坊，下一步「该出没出 · 处理日报」', () => {
    const s = snapshot({ now: atWall('23:50'), dailyReportScheduler: scheduler({ nextRun: at(atWall(WALL, '07')) }) })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toEqual([{
      station: 8,
      kind: 'daily_report_overdue',
      level: 'halted',
      message: `过了兜底时刻（${DEADLINE}）还没出报，调度器没在跑`,
      action: 'go_workbench',
      actionPath: TAGS_PATH,
    }])
    expect(stageLevels(s)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'halted' })
    expect(derived.stuckCount).toBe(1)
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: TAGS_PATH, reason: '该出没出', label: '处理日报' })
  })

  it('③ 出报后跑失败：没到兜底也立刻亮灯——⑧ 停摆级、④ 卡住、下一步「日报跑失败 · 处理日报」', () => {
    const s = snapshot({ now: atWall('21:15'), dailyReportScheduler: ranFailed() })
    const derived = deriveHomeMap(s)
    expect(derived.alerts).toMatchObject([{ station: 8, kind: 'daily_report_failed', level: 'halted', message: '今天的日报跑失败了', action: 'go_workbench', actionPath: TAGS_PATH }])
    expect(stageLevels(s)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'halted' })
    expect(derived.stuckCount).toBe(1)
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: TAGS_PATH, reason: '日报跑失败', label: '处理日报' })
    // 到了兜底之后原因句仍是「跑失败」，不改口成「该出没出」
    expect(stationAlerts({ ...s, now: atWall('23:50') })).toMatchObject([{ kind: 'daily_report_failed', message: '今天的日报跑失败了' }])
  })
})

describe('站点层：卡住 / 关注两级，照表序', () => {
  it('引擎没配与连不上是两种状态、两种去向；⑨ 同理', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.embedding, false)],
      tagQueue: { pending: 10, processing: 0, completedToday: 0, failed: 0 },
      embeddingQueue: { pending: 0, processing: 0, completedToday: 0, failed: 0 },
    })
    const alerts = stationAlerts(s)
    expect(alerts.map(a => [a.station, a.kind, a.level, a.message, a.actionPath])).toEqual([
      [3, 'topic_tagging_unconfigured', 'halted', '打标引擎没配，10 篇在等', SETTINGS_PATH_CAPABILITY_ROUTES],
      [4, 'embedding_unreachable', 'halted', '向量引擎连不上', SETTINGS_PATH_AI_PROVIDERS],
      [9, 'feed_discovery_unconfigured', 'halted', '发现引擎没配，刷新与问答会失败', SETTINGS_PATH_CAPABILITY_ROUTES],
    ])
    expect(alerts.every(a => a.action === 'configure_ai')).toBe(true)
    // ④ 队列为 0 / 段缺失时不写「0 标签在等」
    expect(stationAlerts({ ...s, embeddingQueue: null })[1]?.message).toBe('向量引擎连不上')
    const discovery = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, true), route(CAP.feedDiscovery, false)] })
    expect(stationAlerts(discovery)).toMatchObject([{ station: 9, kind: 'feed_discovery_unreachable', message: '发现引擎连不上，刷新与问答会失败', actionPath: SETTINGS_PATH_AI_PROVIDERS }])
    expect(stuckCount(discovery)).toBe(1)
    expect(stageLevels(discovery)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
  })

  it('capabilityState 四态：没配 / 连不上 / 可达 / 未知', () => {
    expect(capabilityState(snapshot(), CAP.topicTagging)).toBe('reachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.topicTagging, true, 'backup')] }), CAP.topicTagging)).toBe('reachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false)] }), CAP.topicTagging)).toBe('unreachable')
    expect(capabilityState(snapshot({ aiHealthRoutes: [route(CAP.embedding, true)] }), CAP.topicTagging)).toBe('unconfigured')
    expect(capabilityState(snapshot({ pollReconciled: false, aiHealthRoutes: [] }), CAP.topicTagging)).toBe('unknown')
    expect(aiConfigDestination(snapshot({ aiHealthRoutes: [] }), CAP.topicTagging)).toBe(SETTINGS_PATH_CAPABILITY_ROUTES)
    expect(aiConfigDestination(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false)] }), CAP.topicTagging)).toBe(SETTINGS_PATH_AI_PROVIDERS)
  })

  it('分析已暂停：引擎可达才给暂停行，③④ 停摆级去看队列；引擎连不上时只给引擎告警', () => {
    const s = snapshot({ analysisPaused: true })
    expect(stationAlerts(s)).toEqual([
      { station: 3, kind: 'analysis_paused', level: 'halted', message: '分析已暂停 · 打标不接活', action: 'view_queue', actionPath: settingsPathRuntimeQueue('tag'), queue: 'tag' },
      { station: 4, kind: 'analysis_paused', level: 'halted', message: '分析已暂停 · 向量不接活', action: 'view_queue', actionPath: settingsPathRuntimeQueue('embedding'), queue: 'embedding' },
    ])
    expect(globalStatus(s)?.kind).toBe('analysis_paused')
    expect(stuckCount(s)).toBe(1)
    const both = snapshot({ analysisPaused: true, aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, true), route(CAP.feedDiscovery, true)] })
    expect(stationAlerts(both).map(a => a.kind)).toEqual(['topic_tagging_unreachable', 'analysis_paused'])
  })

  it('自动刷新没在跑算卡住（不在调度列表 / 已关闭）；有源才判、未对账不判', () => {
    expect(stationAlerts(snapshot(NO_AUTO_REFRESH))).toEqual([{ station: 1, kind: 'auto_refresh_stopped', level: 'halted', message: '自动刷新没在跑，31 个源不会更新', action: 'view_schedulers', actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS }])
    expect(stationAlerts(snapshot({ autoRefreshScheduler: { status: 'stopped', lastRunStartedAt: '' } }))).toMatchObject([{ kind: 'auto_refresh_stopped' }])
    expect(stationAlerts(snapshot({ ...NO_AUTO_REFRESH, feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } }))).toEqual([])
    expect(stationAlerts(snapshot({ ...NO_AUTO_REFRESH, pollReconciled: false }))).toEqual([])
  })

  it('全部源报错算卡住，且不再叠一条「过半」', () => {
    const s = snapshot({ feeds: { total: 31, errors: 31, autoSummaryEnabled: 0, items: [] }, ingestStats: { hours: 24, total: 0, feeds: [] } })
    expect(stationAlerts(s)).toEqual([{ station: 1, kind: 'all_feeds_error', level: 'halted', message: '31 个源全部报错', action: 'view_feeds', actionPath: SETTINGS_PATH_FEEDS }])
    expect(stageLevels(s)).toEqual({ 文章: 'halted', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(nextStep(s)).toEqual({ stage: 1, kind: 'in-place', station: 1, reason: '卡在文章', label: '处理订阅源' })
  })

  it('过半的边界：比值 ≥ 1/2 才算关注', () => {
    const feeds = (errors: number) => ({ total: 30, errors, autoSummaryEnabled: 0, items: [] })
    expect(FEED_ERROR_ATTENTION_RATIO).toBe(0.5)
    expect(stationAlerts(snapshot({ feeds: feeds(14) }))).toEqual([])
    expect(stationAlerts(snapshot({ feeds: feeds(15) }))).toMatchObject([{ kind: 'feed_errors_majority', message: '15 个源报错，超过一半' }])
  })

  it('近 24 小时没有新文章进港算关注；自动刷新没在跑时不叠（那是卡住）、全部报错时不叠、没存量时是「等首批」', () => {
    const stalled = (overrides: Partial<HomeMapSnapshot> = {}) => snapshot({ ingestStats: { hours: 24, total: 0, feeds: [] }, ...overrides })
    expect(stationAlerts(stalled())).toMatchObject([{ station: 2, kind: 'ingest_stalled', level: 'attention', message: '近 24 小时没有新文章进港', action: 'view_feeds' }])
    expect(stationAlerts(stalled(NO_AUTO_REFRESH)).map(a => a.kind)).toEqual(['auto_refresh_stopped'])
    expect(stationAlerts(stalled({ feeds: { total: 31, errors: 31, autoSummaryEnabled: 0, items: [] } })).map(a => a.kind)).toEqual(['all_feeds_error'])
    const idle = stalled({ articles: { unarchived: 0, unread: 0, favorite: 0 } })
    expect(stationAlerts(idle)).toEqual([])
    expect(noteTexts(idle, 1)).toContain('等首批')
  })

  it('排队 > 200 算关注（引擎可达且未暂停）；同站引擎停了只出停摆那条', () => {
    expect(TAG_PENDING_BACKLOG_THRESHOLD).toBe(200)
    const backlog = snapshot({
      tagQueue: { pending: 201, processing: 2, completedToday: 0, failed: 0 },
      embeddingQueue: { pending: 201, processing: 0, completedToday: 0, failed: 0 },
    })
    expect(stationAlerts(backlog)).toEqual([
      { station: 3, kind: 'tag_backlog', level: 'attention', message: '排队 201 篇、2 在岗，在消化', action: 'view_queue', actionPath: settingsPathRuntimeQueue('tag'), queue: 'tag' },
      { station: 4, kind: 'embedding_backlog', level: 'attention', message: '排队 201 标签，在消化', action: 'view_queue', actionPath: settingsPathRuntimeQueue('embedding'), queue: 'embedding' },
    ])
    expect(stationAlerts(snapshot({ tagQueue: { pending: 200, processing: 2, completedToday: 0, failed: 0 } }))).toEqual([])
    const stuck = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, true), route(CAP.feedDiscovery, true)], tagQueue: { pending: 246, processing: 1, completedToday: 0, failed: 3 } })
    expect(stationAlerts(stuck).map(a => a.kind)).toEqual(['topic_tagging_unreachable'])
    expect(stationAlerts(snapshot({ analysisPaused: true, tagQueue: { pending: 246, processing: 1, completedToday: 0, failed: 0 } })).map(a => a.kind)).toEqual(['analysis_paused', 'analysis_paused'])
  })

  it('终态失败与几个源报错只是脚注，不打徽章、不计数、不写等重试', () => {
    const s = snapshot()
    const notes = stageNotes(s)
    expect(notes.map(n => [n.stage, n.station, n.kind, n.message, n.action, n.actionPath])).toEqual([
      [1, 1, 'feed_errors_minor', '6 个源报错', 'view_feeds', SETTINGS_PATH_FEEDS],
      [1, 2, 'content_failed', '正文补全 11 篇失败', 'view_schedulers', SETTINGS_PATH_RUNTIME_SCHEDULERS],
      [2, 3, 'tag_failed', '4 篇打标终态失败', 'retry', settingsPathRuntimeQueue('tag')],
      [2, 4, 'embedding_failed', '1 个标签向量终态失败', 'retry', settingsPathRuntimeQueue('embedding')],
      [4, 8, 'report_schedule', `今晚 ${WALL} 出报 · 还有 20 分`, 'read_latest_report', DAILY_REPORT_DESTINATION],
    ])
    expect(JSON.stringify(notes)).not.toMatch(/等重试/)
    expect(stuckCount(s)).toBe(0)
    expect(attentionStageCount(s)).toBe(0)
    // 源报错过半时脚注让位给关注行，不重复说
    expect(noteTexts(snapshot({ feeds: { total: 31, errors: 17, autoSummaryEnabled: 0, items: [] } }), 1)).toEqual(['正文补全 11 篇失败'])
  })

  it('空转：有源、没存量 → 脚注「等首批」去看信源；空库时不出现', () => {
    const idle = snapshot({ articles: { unarchived: 0, unread: 0, favorite: 0 } })
    expect(stationAlerts(idle)).toEqual([])
    expect(noteTexts(idle, 1)).toEqual(['6 个源报错', '正文补全 11 篇失败', '等首批'])
    expect(noteTexts(snapshot({ articles: { unarchived: 0, unread: 0, favorite: 0 }, feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } }), 1)).not.toContain('等首批')
  })
})

describe('阶段聚合与下一步', () => {
  it('N 处卡住 = 卡住阶段数 + 链外停摆站数；③④ 都卡仍是 1，加 ⑨ 才是 2', () => {
    const both = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, true)] })
    expect(stuckCount(both)).toBe(1)
    expect(deriveHomeMap(both).stuckStations).toEqual([3, 4])
    const plusDiscovery = { ...both, aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, false)] }
    expect(stuckCount(plusDiscovery)).toBe(2)
    expect(deriveHomeMap(plusDiscovery).stuckStations).toEqual([3, 4, 9])
    expect(stageAlerts(plusDiscovery).map(a => a.level)).toEqual(['normal', 'halted', 'normal', 'normal'])
  })

  it('从左到右第一个卡住的阶段拿主动作；关注不拿', () => {
    const s = snapshot({
      aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, false), route(CAP.feedDiscovery, true)],
      feeds: { total: 31, errors: 17, autoSummaryEnabled: 0, items: [] },
      embeddingQueue: { pending: 42, processing: 0, completedToday: 0, failed: 0 },
    })
    expect(nextStep(s)).toEqual({ stage: 2, kind: 'in-place', station: 4, reason: '卡在打标', label: '处理打标' })
    expect(deriveHomeMap(s).highlightedStage).toBe(2)
  })

  it('没配引擎时下一步是去配 AI（跳转型）；连不上 / 已暂停是就地型去出问题的引擎所在站', () => {
    const discovery = route(CAP.feedDiscovery, true)
    const embeddingMissing = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, true), discovery] })
    expect(stationAlerts(embeddingMissing).map(a => a.kind)).toEqual(['embedding_unconfigured'])
    expect(nextStep(embeddingMissing)).toEqual({ stage: 2, kind: 'jump', destination: SETTINGS_PATH_CAPABILITY_ROUTES, reason: '卡在打标', label: '去配 AI' })
    // 打标引擎没配（排在 ③）：同样跳转，去能力路由
    expect(nextStep(snapshot({ aiHealthRoutes: [route(CAP.embedding, true), discovery] }))).toEqual({ stage: 2, kind: 'jump', destination: SETTINGS_PATH_CAPABILITY_ROUTES, reason: '卡在打标', label: '去配 AI' })
    // 两台都没配 → 去排在前面的那台（③ 打标），去向仍是能力路由
    expect(nextStep(snapshot({ aiHealthRoutes: [discovery] }))).toMatchObject({ kind: 'jump', destination: SETTINGS_PATH_CAPABILITY_ROUTES, label: '去配 AI' })
    // 有 route 但连不上 → 就地型，去那台引擎所在的站
    expect(nextStep(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, true), discovery] }))).toEqual({ stage: 2, kind: 'in-place', station: 3, reason: '卡在打标', label: '处理打标' })
    expect(nextStep(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, false), discovery] }))).toEqual({ stage: 2, kind: 'in-place', station: 4, reason: '卡在打标', label: '处理打标' })
    // ③ 连不上排在 ④ 没配前面 → 取第一条停摆告警：就地型去 ③，不跳转
    expect(nextStep(snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), discovery] }))).toEqual({ stage: 2, kind: 'in-place', station: 3, reason: '卡在打标', label: '处理打标' })
    // 分析已暂停 → 就地型（首站 ③）
    expect(nextStep(snapshot({ analysisPaused: true }))).toMatchObject({ kind: 'in-place', station: 3, label: '处理打标' })
  })

  it('空库优先聚焦①，即使打标阶段卡住', () => {
    const s = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, true)], feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] } })
    expect(nextStep(s)).toEqual({ stage: 1, kind: 'in-place', station: 1, reason: '还没有订阅源', label: '去添加订阅源' })
  })

  it('③ 只有链外 ⑨ 卡住：顶栏「1 处卡住」时下一步 MUST NOT 写「全线就绪」，仍是读日报', () => {
    const onlyDiscovery = snapshot({ aiHealthRoutes: [route(CAP.topicTagging, true), route(CAP.embedding, true), route(CAP.feedDiscovery, false)] })
    const derived = deriveHomeMap(onlyDiscovery)
    expect(derived.stuckCount).toBe(1)
    expect(stageLevels(onlyDiscovery)).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(derived.nextStep).toEqual({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '四阶段都通，边上有站卡着', label: '读日报' })
    // 叠加关注仍不变；但有阶段判据缺失时「读取失败」优先（说不清四阶段通不通）
    expect(nextStep({ ...onlyDiscovery, feeds: { total: 31, errors: 17, autoSummaryEnabled: 0, items: [] } }).reason).toBe('四阶段都通，边上有站卡着')
    expect(nextStep({ ...onlyDiscovery, embeddingQueue: null })).toEqual({ stage: null, kind: 'retry', reason: '读取失败', label: '重试' })
    // 没有链外卡住时不写这句
    expect(nextStep(snapshot()).reason).toBe('全线就绪')
  })

  it('poll 失败但有旧值时下一步提示重试，阶段仍沿用旧值', () => {
    const s = snapshot({ pollFailed: true })
    const derived = deriveHomeMap(s)
    const retry = { stage: null, kind: 'retry', reason: '读取失败', label: '重试' }
    expect(nextStep(s)).toEqual(retry)
    expect(derived.nextStep).toEqual(retry)
    expect(derived.stageAlerts.map(a => a.level)).toEqual(['normal', 'normal', 'normal', 'normal'])
  })

  it('判据缺失是未知不是正常：向量段缺失 → 打标阶段读取失败、下一步重试', () => {
    const s = snapshot({ embeddingQueue: null })
    expect(stageLevels(s)).toEqual({ 文章: 'normal', 打标: 'unknown', 版块: 'normal', 日报: 'normal' })
    expect(nextStep(s)).toEqual({ stage: null, kind: 'retry', reason: '读取失败', label: '重试' })
    // 卡住是确定事实，不被同阶段的缺失输入盖掉
    expect(stageLevels({ ...s, aiHealthRoutes: [route(CAP.topicTagging, false), route(CAP.embedding, false), route(CAP.feedDiscovery, true)] })).toEqual({ 文章: 'normal', 打标: 'halted', 版块: 'normal', 日报: 'normal' })
  })

  it('各阶段的判据：文章缺 feeds / 入库统计，版块与日报缺 overview，日报未对账 → 未知', () => {
    expect(stageLevels(snapshot({ feeds: null }))).toEqual({ 文章: 'unknown', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(stageLevels(snapshot({ ingestStats: null }))).toEqual({ 文章: 'unknown', 打标: 'normal', 版块: 'normal', 日报: 'normal' })
    expect(stageLevels(snapshot({ overview: null }))).toMatchObject({ 版块: 'unknown', 日报: 'unknown' })
    expect(stageLevels(snapshot({ now: null }))).toEqual({ 文章: 'normal', 打标: 'normal', 版块: 'normal', 日报: 'unknown' })
  })

  it('快照不可用时重试，不报就绪；overview / today 任一没拿到也不报就绪', () => {
    expect(nextStep(null)).toEqual({ stage: null, kind: 'retry', reason: '读取失败', label: '重试' })
    expect(nextStep(snapshot({ todayReports: null })).reason).toBe('读取失败')
    expect(nextStep(snapshot({ overview: null })).reason).toBe('读取失败')
  })

  it('阶段输出四行、名字与顺序固定', () => {
    expect(stageAlerts(snapshot()).map(a => [a.stage, a.name])).toEqual(STAGE_NAMES.map(s => [s.stage, s.name]))
  })
})

describe('顶栏层 globalStatus：首个命中或 null（不变）', () => {
  it('全不命中为 null；多行同时满足只返回顺序最靠前的一条', () => {
    expect(globalStatus(snapshot())).toBeNull()
    const all = snapshot({
      analysisPaused: true,
      feeds: { total: 0, errors: 0, autoSummaryEnabled: 0, items: [] },
      boards: [],
      overview: { date: '2026-12-06', boards: [boardRow({ boardId: '1', label: 'A', reportDate: '', reportTitle: '' })], topLanes: null },
      todayReports: { date: '2026-12-06', reports: [] },
    })
    expect(globalStatus(all)?.kind).toBe('empty_library')
    expect(globalStatus({ ...all, feeds: snapshot().feeds } as HomeMapSnapshot)?.kind).toBe('analysis_paused')
    expect(globalStatus({ ...all, feeds: snapshot().feeds, analysisPaused: false } as HomeMapSnapshot)?.kind).toBe('no_boards')
    expect(globalStatus({ ...all, feeds: snapshot().feeds, analysisPaused: false, boards: snapshot().boards } as HomeMapSnapshot)?.kind).toBe('never_reported')
  })

  it('判据拿不到（段为 null）时该行不命中、不填 0', () => {
    expect(globalStatus(snapshot({ feeds: null }))).toBeNull()
    expect(globalStatus(snapshot({ boards: [], tagQueue: null }))).toBeNull()
    expect(globalStatus(snapshot({ overview: null }))).toBeNull()
  })
})

describe('节点停机判定独立于诊断归属（红线 3）', () => {
  it('paused=false 且 ai_healthy=false → 停机；手动暂停 → 停机；未对账不断言', () => {
    expect(isPipelineHalted(snapshot({ analysisPaused: false, aiHealthy: false }))).toBe(true)
    expect(isPipelineHalted(snapshot({ analysisPaused: true }))).toBe(true)
    expect(isPipelineHalted(snapshot())).toBe(false)
    expect(isPipelineHalted(snapshot({ pollReconciled: false }))).toBe(false)
  })
})

describe('日报派生（不变）', () => {
  it('最近一期 = 各板 report_date 最大值；N/M 板有报', () => {
    const s = snapshot({
      overview: {
        date: '2026-12-06',
        boards: [boardRow({ boardId: '1', label: 'a', reportDate: '2026-12-04' }), boardRow({ boardId: '2', label: 'b', reportDate: '2026-12-05' }), boardRow({ boardId: '3', label: 'c', reportDate: '2026-12-05' }), boardRow({ boardId: '4', label: 'd', reportDate: '', reportTitle: '' })],
        topLanes: null,
      },
    })
    expect(latestReportDate(s)).toBe('2026-12-05')
    expect(reportsOnLatest(s)).toEqual({ date: '2026-12-05', boardsWithReport: 2, boardsTotal: 4 })
    expect(latestReportDate(snapshot({ overview: null }))).toBeNull()
    expect(reportsOnLatest(snapshot({ overview: { date: '', boards: [], topLanes: null } }))).toBeNull()
  })
})

describe('top3Headlines：取前 3 行、不二次排序（不变）', () => {
  it('过滤空标题与 attention=null，保持服务端顺序', () => {
    const s = snapshot({
      overview: {
        date: '2026-12-06',
        boards: [
          boardRow({ boardId: '1', label: '板1', reportDate: '2026-12-03', reportTitle: '头条甲', attention: 20 }),
          boardRow({ boardId: '2', label: '板2', reportTitle: '', attention: 3 }),
          boardRow({ boardId: '3', label: '板3', reportTitle: '未取到', attention: null, dataUnavailable: true }),
          boardRow({ boardId: '4', label: '板4', reportDate: '2026-12-06', reportTitle: '头条丁', attention: 3.5 }),
          boardRow({ boardId: '5', label: '板5', reportTitle: '低', attention: 1 }),
        ],
        topLanes: null,
      },
    })
    const headlines = top3Headlines(s)
    expect(headlines.map(h => [h.boardId, h.attention, h.reportDate, h.tier])).toEqual([
      ['1', 20, '2026-12-03', '热点'],
      ['4', 3.5, '2026-12-06', '关注'],
      ['5', 1, '2026-12-05', '常温'],
    ])
  })
})

describe('阈值与量纲常量', () => {
  it('队列 200、报错源 1/2、兜底后宽限 15 分钟；③ 文章 / ④ 标签不相加', () => {
    expect(REPORT_OVERDUE_GRACE_MINUTES).toBe(15)
    expect(TAG_QUEUE_UNIT).toBe('文章')
    expect(EMBEDDING_QUEUE_UNIT).toBe('标签')
  })
})
