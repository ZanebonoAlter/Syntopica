/**
 * 首页脉络地图诊断 / 派生纯函数（add-home-pipeline-status-page §2.3）。
 *
 * - 无副作用：不读 localStorage、不落库、不存 flag；入参全是归一后的 `HomeMapSnapshot`。
 * - **诊断两层归属**（同一件事不在两处说）：
 *   - 顶栏层 `globalStatus()`：只承载没有具体站可挂的全局问题，按 spec 表**顺序取首个命中**或 null；
 *   - 站点层 `stationAlerts()`：能挂到具体站的问题，**可多站同时命中**，按 spec 表序输出。
 *   条件与文案骨架照 `specs/home-pipeline-map/spec.md` 两张表，MUST NOT 自行增删。
 * - **节点停机判定独立于诊断归属**：`isPipelineHalted()` = `analysisPaused || !aiHealthy`，只回答
 *   「③④ 的活有没有停」，不参与「该挂哪」；只看 `analysisPaused` 会误判。
 * - 「没取到 ≠ 0」：判据段为 null（端点没拿到 / poll 未对账 / embedding 段缺失）→ 该条不命中、
 *   不写数字；`attention === null` 的版块行不进头条、不占位。
 *
 * 量纲：tag_queue 单位 = **文章**，embedding_queue 单位 = **标签**，MUST NOT 相加或混用。
 */
import { tierLabel, type RadarTier } from '~/features/tags/components/console/boardRadarHelpers'
import { HOME_AI_CAPABILITY, type HomeAiCapability, type HomeAiHealthRoute, type HomeMapSnapshot } from '~/api'

export { HOME_AI_CAPABILITY } from '~/api'
export type { HomeAiCapability, HomeMapSnapshot } from '~/api'

// ── 常量 ─────────────────────────────────────────────────────────────────────

/** 站编号（①…⑩）；站名与坐标归地图骨架（HANDOFF §1），本文件只持有文案骨架里的编号符号。 */
export type HomeStationId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

export const HOME_STATION_MARK: Record<HomeStationId, string> = {
  1: '①',
  2: '②',
  3: '③',
  4: '④',
  5: '⑤',
  6: '⑥',
  7: '⑦',
  8: '⑧',
  9: '⑨',
  10: '⑩',
}

/** ③ 打标车间队列的单位。 */
export const TAG_QUEUE_UNIT = '文章'
/** ④ 向量炉队列的单位。 */
export const EMBEDDING_QUEUE_UNIT = '标签'

/** ③ 排队积压阈值（spec 站点层表：`tag.pending > 200`）。 */
export const TAG_PENDING_BACKLOG_THRESHOLD = 200
/** ⑧ 热度头条条数。 */
export const TOP3_HEADLINES_LIMIT = 3

/** 动作去向（两条 settings section 路由已核实存在：SettingsWorkspace.vue）。 */
export const SETTINGS_PATH_FEEDS = '/settings?section=feeds'
export const SETTINGS_PATH_AI_PROVIDERS = '/settings?section=ai-providers'
export const SETTINGS_PATH_CAPABILITY_ROUTES = '/settings?section=capability-routes'
export const SETTINGS_PATH_RUNTIME_SCHEDULERS = '/settings?section=runtime-status&tab=schedulers'
/** 首页阅读层动作标识，不是路由。 */
export const DAILY_REPORT_DESTINATION = 'daily-report'
export function settingsPathRuntimeQueue(queue: 'tag' | 'embedding'): string {
  return `/settings?section=runtime-status&tab=queues&queue=${queue}`
}

// ── 引擎可达性与「去配 AI」去向 ──────────────────────────────────────────────

export type CapabilityState = 'reachable' | 'unreachable' | 'unknown'

/** 该 capability 在 poll 分发的引擎路由表（`aiHealthRoutes`）里的全部路由。 */
export function capabilityRoutes(snapshot: HomeMapSnapshot, capability: string): HomeAiHealthRoute[] {
  return snapshot.aiHealthRoutes.filter(r => r.capability === capability)
}

/**
 * 引擎可达性（按 capability）：poll 尚未对账 → `unknown`（不打「不可达」标，避免首帧误报）；
 * 没有任何 route、或有 route 但全部 `reachable=false` → `unreachable`。
 */
export function capabilityState(snapshot: HomeMapSnapshot, capability: string): CapabilityState {
  if (!snapshot.pollReconciled) return 'unknown'
  const routes = capabilityRoutes(snapshot, capability)
  if (routes.length === 0) return 'unreachable'
  return routes.some(r => r.reachable) ? 'reachable' : 'unreachable'
}

/**
 * 「去配 AI」去向（带降级）：该 capability **无任何 route** → 能力路由；有 route 但不可达 → AI 供应商。
 * 首页只跳转，不改配置。
 */
export function aiConfigDestination(snapshot: HomeMapSnapshot, capability: HomeAiCapability): string {
  return capabilityRoutes(snapshot, capability).length === 0
    ? SETTINGS_PATH_CAPABILITY_ROUTES
    : SETTINGS_PATH_AI_PROVIDERS
}

/**
 * 节点停机判定（③④ 的 `off` / `degraded`）：`analysisPaused || !aiHealthy`。
 * 只回答「活有没有停」，与诊断归属 MUST NOT 混用；判据未知（poll 未对账）时不断言停机。
 */
export function isPipelineHalted(snapshot: HomeMapSnapshot): boolean {
  if (!snapshot.pollReconciled) return false
  return snapshot.analysisPaused || !snapshot.aiHealthy
}

// ── 站点层 ───────────────────────────────────────────────────────────────────

export type StationAlertKind
  = | 'topic_tagging_unreachable'
    | 'embedding_unreachable'
    | 'tag_failed'
    | 'tag_backlog'
    | 'feed_errors'
    | 'content_failed'
    | 'dock_idle'
    | 'no_report_today'
    | 'feed_discovery_unreachable'
    | 'analysis_paused'

export type StationAlertAction = 'configure_ai' | 'view_queue' | 'view_feeds' | 'read_latest_report'
export type StationAlertLevel = 'attention' | 'halted'

export interface StationAlert {
  station: HomeStationId
  kind: StationAlertKind
  level: StationAlertLevel
  /** 因果句（spec 表文案骨架，N / M 已代入；拿不到的数字不出现在句里，不填 0）。 */
  message: string
  action: StationAlertAction
  /** 导航路径或首页阅读层动作标识。 */
  actionPath: string
  /** 「去配 AI」对应的 capability（仅 `configure_ai`）。 */
  capability?: HomeAiCapability
}

/**
 * 站点层按 spec 表序输出。同一站的停摆排在关注前；暂停与引擎不可达并存时优先给可配置的引擎告警。
 */
export function stationAlerts(snapshot: HomeMapSnapshot): StationAlert[] {
  const alerts: StationAlert[] = []
  const tag = snapshot.tagQueue
  const embedding = snapshot.embeddingQueue
  const feeds = snapshot.feeds
  const content = snapshot.contentCompletion
  const articles = snapshot.articles
  const cap = HOME_AI_CAPABILITY
  const analysisPaused = snapshot.analysisPaused && isPipelineHalted(snapshot)

  if (capabilityState(snapshot, cap.topicTagging) === 'unreachable') {
    alerts.push({
      station: 3,
      kind: 'topic_tagging_unreachable',
      level: 'halted',
      message: tag && tag.pending > 0 ? `引擎不可达 · 打标停摆，${tag.pending} 篇只增不减` : '引擎不可达 · 打标停摆',
      action: 'configure_ai',
      actionPath: aiConfigDestination(snapshot, cap.topicTagging),
      capability: cap.topicTagging,
    })
  } else if (analysisPaused) {
    alerts.push({
      station: 3,
      kind: 'analysis_paused',
      level: 'halted',
      message: '分析已暂停 · 打标不接活',
      action: 'view_queue',
      actionPath: settingsPathRuntimeQueue('tag'),
    })
  }
  if (capabilityState(snapshot, cap.embedding) === 'unreachable') {
    alerts.push({
      station: 4,
      kind: 'embedding_unreachable',
      level: 'halted',
      message: embedding && embedding.pending > 0 ? `引擎不可达 · 停摆，${embedding.pending} 标签只增不减` : '引擎不可达 · 停摆',
      action: 'configure_ai',
      actionPath: aiConfigDestination(snapshot, cap.embedding),
      capability: cap.embedding,
    })
  } else if (analysisPaused) {
    alerts.push({
      station: 4,
      kind: 'analysis_paused',
      level: 'halted',
      message: '分析已暂停 · 向量不接活',
      action: 'view_queue',
      actionPath: settingsPathRuntimeQueue('embedding'),
    })
  }
  if (tag && tag.failed > 0) {
    alerts.push({
      station: 3,
      kind: 'tag_failed',
      level: 'attention',
      message: `${tag.failed} 篇打标失败，等重试`,
      action: 'view_queue',
      actionPath: settingsPathRuntimeQueue('tag'),
    })
  }
  if (tag && tag.pending > TAG_PENDING_BACKLOG_THRESHOLD) {
    alerts.push({
      station: 3,
      kind: 'tag_backlog',
      level: 'attention',
      message: `卡在 ${HOME_STATION_MARK[3]}：${tag.pending} 篇排队、${tag.processing} 在岗`,
      action: 'view_queue',
      actionPath: settingsPathRuntimeQueue('tag'),
    })
  }
  if (feeds && feeds.errors > 0) {
    alerts.push({
      station: 1,
      kind: 'feed_errors',
      level: 'attention',
      message: `${feeds.errors} 个源抓取报错`,
      action: 'view_feeds',
      actionPath: SETTINGS_PATH_FEEDS,
    })
  }
  if (content && content.failed > 0) {
    alerts.push({
      station: 2,
      kind: 'content_failed',
      level: 'attention',
      message: `正文补全 ${content.failed} 篇失败，维护任务会自动重试`,
      action: 'view_queue',
      actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS,
    })
  }
  if (articles && feeds && articles.unarchived === 0 && feeds.total > 0) {
    alerts.push({
      station: 2,
      kind: 'dock_idle',
      level: 'attention',
      // 骨架「等首批 / N 个源报错，② 空转中」：N 为 0 时不说「0 个源报错」
      message: feeds.errors > 0
        ? `等首批 / ${feeds.errors} 个源报错，${HOME_STATION_MARK[2]} 空转中`
        : `等首批，${HOME_STATION_MARK[2]} 空转中`,
      action: 'view_feeds',
      actionPath: SETTINGS_PATH_FEEDS,
    })
  }
  if (latestReportDate(snapshot) !== null && hasReportToday(snapshot) === false) {
    alerts.push({
      station: 8,
      kind: 'no_report_today',
      level: 'attention',
      message: '今天未出报（21:00 生成）',
      action: 'read_latest_report',
      actionPath: DAILY_REPORT_DESTINATION,
    })
  }
  if (capabilityState(snapshot, cap.feedDiscovery) === 'unreachable') {
    alerts.push({
      station: 9,
      kind: 'feed_discovery_unreachable',
      level: 'halted',
      message: '发现引擎不可达，刷新 / 问答会失败',
      action: 'configure_ai',
      actionPath: aiConfigDestination(snapshot, cap.feedDiscovery),
      capability: cap.feedDiscovery,
    })
  }
  return alerts
}

function uniqueAlertedStations(alerts: StationAlert[]): HomeStationId[] {
  return [...new Set(alerts.map(a => a.station))]
}

/** 命中站点层告警的站（去重，按首次出现序）。 */
export function alertedStations(snapshot: HomeMapSnapshot): HomeStationId[] {
  return uniqueAlertedStations(stationAlerts(snapshot))
}

export function alertedStationCount(snapshot: HomeMapSnapshot): number {
  return alertedStations(snapshot).length
}

const STAGE_ORDER = [1, 2, 3, 4] as const
export type HomeStageId = typeof STAGE_ORDER[number]

export const STAGE_STATIONS = { 1: [1, 2], 2: [3, 4], 3: [5, 7], 4: [8, 10] } as const
export const STAGE_FIRST_STATION = { 1: 1, 2: 3, 3: 7, 4: 8 } as const
const STAGE_NAMES = { 1: '文章', 2: '打标', 3: '版块', 4: '日报' } as const
const LEVEL_RANK = { normal: 0, attention: 1, halted: 2 } as const

export interface StageAlert {
  stage: HomeStageId
  name: typeof STAGE_NAMES[HomeStageId]
  level: 'normal' | StationAlertLevel
}

function aggregateStageAlerts(alerts: StationAlert[]): StageAlert[] {
  return STAGE_ORDER.map((stage) => {
    const stations: readonly HomeStationId[] = STAGE_STATIONS[stage]
    const level = alerts.reduce<StageAlert['level']>((highest, alert) => (
      stations.includes(alert.station) && LEVEL_RANK[alert.level] > LEVEL_RANK[highest] ? alert.level : highest
    ), 'normal')
    return { stage, name: STAGE_NAMES[stage], level }
  })
}

export function stageAlerts(snapshot: HomeMapSnapshot): StageAlert[] {
  return aggregateStageAlerts(stationAlerts(snapshot))
}

export type NextStep = { reason: string, label: string } & (
  | { stage: 1 | 2, kind: 'in-place', station: HomeStationId }
  | { stage: 3 | 4, kind: 'jump', destination: '/tags' | typeof DAILY_REPORT_DESTINATION }
  | { stage: null, kind: 'retry' }
)

function selectNextStep(snapshot: HomeMapSnapshot, stages: StageAlert[]): NextStep {
  if (snapshot.feeds?.total === 0) {
    return { stage: 1, kind: 'in-place', station: STAGE_FIRST_STATION[1], reason: '还没有订阅源', label: '去添加订阅源' }
  }
  switch (stages.find(s => s.level !== 'normal')?.stage) {
    case 1:
      return { stage: 1, kind: 'in-place', station: STAGE_FIRST_STATION[1], reason: '卡在文章', label: '处理订阅源' }
    case 2:
      return { stage: 2, kind: 'in-place', station: STAGE_FIRST_STATION[2], reason: '卡在打标', label: '处理打标' }
    case 3:
      return { stage: 3, kind: 'jump', destination: '/tags', reason: '卡在版块', label: '进叙事工坊' }
    case 4:
      return { stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '今日未出报', label: '读日报' }
    default:
      return hasReportStatusInputs(snapshot)
        ? { stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason: '全线就绪', label: '读日报' }
        : retryStep()
  }
}

function retryStep(): NextStep {
  return { stage: null, kind: 'retry', reason: '读取失败', label: '重试' }
}

export function nextStep(snapshot: HomeMapSnapshot | null | undefined): NextStep {
  if (!snapshot) return retryStep()
  return selectNextStep(snapshot, stageAlerts(snapshot))
}

// ── 顶栏层 ───────────────────────────────────────────────────────────────────

export type GlobalStatusKind
  = | 'empty_library'
    | 'analysis_paused'
    | 'no_boards'
    | 'never_reported'

/** 态势动作标识；去向（对话框 / 既有入口 / 阅读层）由组件层接。 */
export type GlobalStatusAction
  = | 'add_feed'
    | 'resume_analysis'
    | 'create_board'
    | 'generate_report'
    | 'view_report'

export interface GlobalStatus {
  kind: GlobalStatusKind
  /** 一句话（spec 表文案骨架，N / X 已代入；只陈述事实，不编数字）。 */
  message: string
  action: GlobalStatusAction
}

/** 最近一期 = overview 各板 `report_date` 最大值；没取到 overview 或全空 → null。 */
export function latestReportDate(snapshot: HomeMapSnapshot): string | null {
  const dates = (snapshot.overview?.boards ?? []).map(b => b.reportDate).filter(d => d !== '')
  return dates.length === 0 ? null : dates.reduce((max, d) => (d > max ? d : max))
}

/** 今天是否已出报 = `/daily-reports/today` 有无行；端点没拿到 → null（未知，不当「未出」）。 */
export function hasReportToday(snapshot: HomeMapSnapshot): boolean | null {
  if (!snapshot.todayReports) return null
  return snapshot.todayReports.reports.length > 0
}

/**
 * 顶栏层：按 spec 表顺序取**首个命中**或 null。
 * ① 空库 → ② 手动暂停 → ③ 没版块（打出来的 N = tag.completedToday）→ ④ 没成过稿。
 * 判据段为 null 的行不命中（拿不到的判据不列、不填 0）。
 */
export function globalStatus(snapshot: HomeMapSnapshot): GlobalStatus | null {
  if (snapshot.feeds && snapshot.feeds.total === 0) {
    return { kind: 'empty_library', message: '空库：整条线在等第一个订阅源', action: 'add_feed' }
  }
  if (snapshot.analysisPaused === true) {
    return { kind: 'analysis_paused', message: `分析已暂停：${HOME_STATION_MARK[3]}${HOME_STATION_MARK[4]} 不接活，${HOME_STATION_MARK[2]} 抓取仍在跑`, action: 'resume_analysis' }
  }
  const tag = snapshot.tagQueue
  if (snapshot.boards && snapshot.boards.length === 0 && tag && tag.completedToday > 0) {
    return { kind: 'no_boards', message: `标签打出来 ${tag.completedToday} 篇，还没有版块接住`, action: 'create_board' }
  }
  const latest = latestReportDate(snapshot)
  // ④ 要能证明「没有任何一板出过报」：overview 取到了且有板、但全部没有日报日期
  if (snapshot.boards && snapshot.boards.length > 0 && snapshot.overview && snapshot.overview.boards.length > 0 && latest === null) {
    return { kind: 'never_reported', message: '版块有了，还没成过一次稿', action: 'generate_report' }
  }
  return null
}

// ── 日报派生 ─────────────────────────────────────────────────────────────────

/** 两个端点须各有一次成功值；失败时沿用的 stale 值仍可用。 */
export function hasReportStatusInputs(snapshot: HomeMapSnapshot): boolean {
  return snapshot.overview !== null && snapshot.todayReports !== null
}

export interface LatestReportCoverage {
  date: string
  /** `report_date` 等于最近一期的版块数。 */
  boardsWithReport: number
  /** overview 下发的版块行数。 */
  boardsTotal: number
}

/** 「最近一期 X · N/M 板有报」的三个数；没取到 overview 或无日报 → null。 */
export function reportsOnLatest(snapshot: HomeMapSnapshot): LatestReportCoverage | null {
  const rows = snapshot.overview?.boards ?? []
  const latest = latestReportDate(snapshot)
  if (!latest) return null
  return {
    date: latest,
    boardsWithReport: rows.filter(b => b.reportDate === latest).length,
    boardsTotal: rows.length,
  }
}

/**
 * ⑧ 小卡「今天 …」子句的事实态：
 * - `out`：今天已有日报；
 * - `generating`：今天还没有行、但日报调度器正在执行；
 * - `notOut`：今天没有行且不在生成中——「没出 / 无料 / 失败」三者分不清，卡面只能写「今天未出报（HH:MM 生成）」；
 * - null：今天是否有报未知（端点没拿到）且不在生成中——不写「今天…」。
 */
export type DailyReportTodayState = 'out' | 'generating' | 'notOut'

export function dailyReportTodayState(snapshot: HomeMapSnapshot): DailyReportTodayState | null {
  const today = hasReportToday(snapshot)
  if (today === true) return 'out'
  if (snapshot.dailyReportScheduler?.isExecuting === true) return 'generating'
  return today === false ? 'notOut' : null
}

export interface HomeHeadline {
  boardId: string
  boardLabel: string
  /** 头条自己的日期（各板可能滞后）。 */
  reportDate: string
  title: string
  /** 加权线索数（不是篇数）。 */
  attention: number
  tier: RadarTier
}

/**
 * ⑧ 热度 top3：取 overview **前 3 行、不二次排序**（服务端已按 attention 降序、null 沉底）；
 * 先过滤 `attention === null`（data_unavailable，不当 0、不占位）与 `report_title` 为空的行，再截前 3。
 */
export function top3Headlines(snapshot: HomeMapSnapshot): HomeHeadline[] {
  return (snapshot.overview?.boards ?? [])
    .filter(b => b.attention !== null && b.reportTitle !== '')
    .slice(0, TOP3_HEADLINES_LIMIT)
    .map((b) => {
      // 已过滤 attention === null，tierLabel 不会返回 null；兜底只为收窄类型
      const attention = b.attention as number
      return {
        boardId: b.boardId,
        boardLabel: b.label,
        reportDate: b.reportDate,
        title: b.reportTitle,
        attention,
        tier: tierLabel(attention) ?? '常温',
      }
    })
}

// ── 一次性派生 ───────────────────────────────────────────────────────────────

export interface HomeMapDerivation {
  /** 顶栏层首个命中或 null。 */
  global: GlobalStatus | null
  /** 站点层告警（spec 表序）。 */
  alerts: StationAlert[]
  /** 命中告警的站（去重）。 */
  alertedStations: HomeStationId[]
  alertedStationCount: number
  stageAlerts: StageAlert[]
  nextStep: NextStep
  /** ③④ 节点停机态（与 alerts / global 无关）。 */
  halted: boolean
  headlines: HomeHeadline[]
  latestReportDate: string | null
  hasReportToday: boolean | null
}

/** 页面层单入口：一次算齐两层诊断 + 常用派生。 */
export function deriveHomeMap(snapshot: HomeMapSnapshot): HomeMapDerivation {
  const alerts = stationAlerts(snapshot)
  const stations = uniqueAlertedStations(alerts)
  const stages = aggregateStageAlerts(alerts)
  return {
    global: globalStatus(snapshot),
    alerts,
    alertedStations: stations,
    alertedStationCount: stations.length,
    stageAlerts: stages,
    nextStep: selectNextStep(snapshot, stages),
    halted: isPipelineHalted(snapshot),
    headlines: top3Headlines(snapshot),
    latestReportDate: latestReportDate(snapshot),
    hasReportToday: hasReportToday(snapshot),
  }
}
