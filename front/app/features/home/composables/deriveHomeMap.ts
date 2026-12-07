/**
 * 首页脉络地图诊断 / 派生纯函数（rework-home-flow-status）。
 *
 * - 无副作用：不读 localStorage、不落库、不存 flag；入参全是归一后的 `HomeMapSnapshot`。
 * - **三条管线**，同一件事只在一条里说：
 *   - 顶栏层 `globalStatus()`：没有具体站可挂的全局问题，按 spec 表**顺序取首个命中**或 null；
 *   - 站点层 `stationAlerts()`：能挂到具体站的**通断（卡住）与快慢（关注）**，可多站同时命中，按 spec 表序输出；
 *   - 脚注 `stageNotes()`：瑕疵（几个源报错、终态失败、等首批）与日报日程句——不计数、不铺底、不进徽章。
 * - **节点停机判定独立于诊断归属**：`isPipelineHalted()` = `analysisPaused || !aiHealthy`，只回答
 *   「③④ 的活有没有停」，不参与「该挂哪」。
 * - 「没取到 ≠ 0」：判据段为 null（端点没拿到 / poll 未对账 / embedding 段缺失）→ 该条不命中、
 *   不写数字，所属阶段判 `unknown`（读取失败），MUST NOT 判在流也 MUST NOT 判卡住。
 * - 日报今天出没出按后端真实日程判（到点 → 等双队列清空 → 兜底强制）：时钟与时刻都是服务器的。
 *
 * 量纲：tag_queue 单位 = **文章**，embedding_queue 单位 = **标签**，MUST NOT 相加或混用。
 */
import { tierLabel, type RadarTier } from '~/features/tags/components/console/boardRadarHelpers'
import { HOME_AI_CAPABILITY, type HomeAiCapability, type HomeAiHealthRoute, type HomeMapSnapshot, type HomeQueueCounts } from '~/api'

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

/** 排队积压阈值（打标、向量共用）：`pending > 200` 才算「在消化」。 */
export const TAG_PENDING_BACKLOG_THRESHOLD = 200
/** 报错源占比达到一半才算关注（未全部报错）。 */
export const FEED_ERROR_ATTENTION_RATIO = 0.5
/** 过了兜底时刻再宽限多少分钟仍无日报才算「该出没出」。 */
export const REPORT_OVERDUE_GRACE_MINUTES = 15
/** ⑧ 热度头条条数。 */
export const TOP3_HEADLINES_LIMIT = 3

/** 动作去向（settings 两条 section 路由已核实存在：SettingsWorkspace.vue）。 */
export const SETTINGS_PATH_FEEDS = '/settings?section=feeds'
export const SETTINGS_PATH_AI_PROVIDERS = '/settings?section=ai-providers'
export const SETTINGS_PATH_CAPABILITY_ROUTES = '/settings?section=capability-routes'
export const SETTINGS_PATH_RUNTIME_SCHEDULERS = '/settings?section=runtime-status&tab=schedulers'
/** 「去叙事工坊」「处理日报」。 */
export const TAGS_PATH = '/tags'
/** 首页阅读层动作标识，不是路由。 */
export const DAILY_REPORT_DESTINATION = 'daily-report'
export function settingsPathRuntimeQueue(queue: 'tag' | 'embedding'): string {
  return `/settings?section=runtime-status&tab=queues&queue=${queue}`
}

// ── 动作 ─────────────────────────────────────────────────────────────────────

/**
 * 告警与脚注共用的动作标识；去向由组件层接（`view_queue` / `retry` 开首页内队列 drawer，
 * `read_latest_report` 开阅读层，其余按 `actionPath` 跳）。
 */
export type HomeAlertAction
  = | 'configure_ai'
    | 'view_queue'
    | 'view_feeds'
    | 'view_schedulers'
    | 'go_workbench'
    | 'read_latest_report'
    | 'retry'
export type StationAlertAction = HomeAlertAction

// ── 引擎可达性与「去配 AI」去向 ──────────────────────────────────────────────

export type CapabilityState = 'unconfigured' | 'unreachable' | 'reachable' | 'unknown'

const ENGINE_LABEL: Record<HomeAiCapability, string> = {
  [HOME_AI_CAPABILITY.topicTagging]: '打标引擎',
  [HOME_AI_CAPABILITY.embedding]: '向量引擎',
  [HOME_AI_CAPABILITY.feedDiscovery]: '发现引擎',
}

/** 该 capability 在 poll 分发的引擎路由表（`aiHealthRoutes`）里的全部路由。 */
export function capabilityRoutes(snapshot: HomeMapSnapshot, capability: string): HomeAiHealthRoute[] {
  return snapshot.aiHealthRoutes.filter(r => r.capability === capability)
}

/**
 * 引擎可达性（按 capability）：poll 尚未对账 → `unknown`（不打「不可达」标，避免首帧误报）；
 * 没有任何 route → `unconfigured`（没配）；有 route 但全部 `reachable=false` → `unreachable`（连不上）。
 */
export function capabilityState(snapshot: HomeMapSnapshot, capability: string): CapabilityState {
  if (!snapshot.pollReconciled) return 'unknown'
  const routes = capabilityRoutes(snapshot, capability)
  if (routes.length === 0) return 'unconfigured'
  return routes.some(r => r.reachable) ? 'reachable' : 'unreachable'
}

/** 「去配 AI」的两个去向。 */
export type AiConfigDestination = typeof SETTINGS_PATH_CAPABILITY_ROUTES | typeof SETTINGS_PATH_AI_PROVIDERS

/**
 * 「去配 AI」去向（带降级）：该 capability **无任何 route** → 能力路由；有 route 但不可达 → AI 供应商。
 * 首页只跳转，不改配置。
 */
export function aiConfigDestination(snapshot: HomeMapSnapshot, capability: HomeAiCapability): AiConfigDestination {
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

/** 后端没有 enabled 标志，「已关闭」= `status: stopped`（disabled 一并认）。 */
function schedulerStopped(status: string | undefined): boolean {
  return status === 'stopped' || status === 'disabled'
}

/** 自动刷新是否在跑：调度列表里有该行且没被关。poll 未对账时列表还没落地，不算在跑。 */
function autoRefreshRunning(snapshot: HomeMapSnapshot): boolean {
  if (!snapshot.pollReconciled) return false
  const status = snapshot.autoRefreshScheduler?.status
  return status !== undefined && !schedulerStopped(status)
}

/** ③ 打标车间 / ④ 向量炉共用一条判定骨架：引擎 → 暂停 → 排队。 */
interface PipelineEngine {
  capability: HomeAiCapability
  station: 3 | 4
  /** 单位见 TAG_QUEUE_UNIT / EMBEDDING_QUEUE_UNIT，两者 MUST NOT 相加。 */
  unit: string
  queue: 'tag' | 'embedding'
  pausedText: string
  backlog: (queue: HomeQueueCounts) => string
}

const PIPELINE_ENGINES: readonly PipelineEngine[] = [
  {
    capability: HOME_AI_CAPABILITY.topicTagging,
    station: 3,
    unit: '篇',
    queue: 'tag',
    pausedText: '打标不接活',
    backlog: q => `排队 ${q.pending} 篇、${q.processing} 在岗，在消化`,
  },
  {
    capability: HOME_AI_CAPABILITY.embedding,
    station: 4,
    unit: '标签',
    queue: 'embedding',
    pausedText: '向量不接活',
    backlog: q => `排队 ${q.pending} 标签，在消化`,
  },
]

// ── 站点层 ───────────────────────────────────────────────────────────────────

export type StationAlertKind
  = | `${HomeAiCapability}_unconfigured`
    | `${HomeAiCapability}_unreachable`
    | 'analysis_paused'
    | 'tag_backlog'
    | 'embedding_backlog'
    | 'auto_refresh_stopped'
    | 'all_feeds_error'
    | 'feed_errors_majority'
    | 'ingest_stalled'
    | 'daily_report_stopped'
    | 'daily_report_failed'
    | 'daily_report_overdue'
export type StationAlertLevel = 'halted' | 'attention'

export interface StationAlert {
  station: HomeStationId
  kind: StationAlertKind
  level: StationAlertLevel
  /** 因果句（spec 表文案骨架，N / M 已代入；拿不到的数字不出现在句里，不填 0）。 */
  message: string
  action: HomeAlertAction
  /** 导航路径或首页阅读层动作标识。 */
  actionPath: string
  /** 「去配 AI」对应的 capability（仅 `configure_ai`）。 */
  capability?: HomeAiCapability
  /** 「看队列」对应的队列（仅 `view_queue`）：开首页内 drawer。 */
  queue?: 'tag' | 'embedding'
}

/** 引擎没配 / 连不上那一条；可达或未知返回 null。`tail` 是能力相关的事实后半句。 */
function engineAlert(
  snapshot: HomeMapSnapshot,
  capability: HomeAiCapability,
  station: HomeStationId,
  tail: string,
): StationAlert | null {
  const state = capabilityState(snapshot, capability)
  if (state !== 'unconfigured' && state !== 'unreachable') return null
  return {
    station,
    kind: `${capability}_${state}`,
    level: 'halted',
    message: `${ENGINE_LABEL[capability]}${state === 'unconfigured' ? '没配' : '连不上'}${tail}`,
    action: 'configure_ai',
    actionPath: aiConfigDestination(snapshot, capability),
    capability,
  }
}

/** 「，N 单位在等」：排队为 0 或队列段缺失时只写前半句。 */
function waitingTail(queue: HomeQueueCounts | null, unit: string): string {
  return queue && queue.pending > 0 ? `，${queue.pending} ${unit}在等` : ''
}

/**
 * 站点层按 spec 表序输出，只有卡住 / 关注两级。同一站的停摆排在关注前；引擎没配 / 连不上与手动暂停
 * 并存时优先给引擎告警（引擎停了谈不上消化，同站不重复提示停摆）。poll 未对账不判。
 */
export function stationAlerts(snapshot: HomeMapSnapshot): StationAlert[] {
  if (!snapshot.pollReconciled) return []
  const alerts: StationAlert[] = []
  const cap = HOME_AI_CAPABILITY
  const feeds = snapshot.feeds
  const queues = { tag: snapshot.tagQueue, embedding: snapshot.embeddingQueue }
  for (const engine of PIPELINE_ENGINES) {
    const queue = queues[engine.queue]
    const halted = engineAlert(snapshot, engine.capability, engine.station, waitingTail(queue, engine.unit))
    if (halted) {
      alerts.push(halted)
      continue
    }
    const actionPath = settingsPathRuntimeQueue(engine.queue)
    if (snapshot.analysisPaused) {
      alerts.push({
        station: engine.station,
        kind: 'analysis_paused',
        level: 'halted',
        message: `分析已暂停 · ${engine.pausedText}`,
        action: 'view_queue',
        actionPath,
        queue: engine.queue,
      })
      continue
    }
    if (queue && queue.pending > TAG_PENDING_BACKLOG_THRESHOLD) {
      alerts.push({
        station: engine.station,
        kind: engine.queue === 'tag' ? 'tag_backlog' : 'embedding_backlog',
        level: 'attention',
        message: engine.backlog(queue),
        action: 'view_queue',
        actionPath,
        queue: engine.queue,
      })
    }
  }

  const hasFeeds = feeds !== null && feeds.total > 0
  if (hasFeeds && !autoRefreshRunning(snapshot)) {
    alerts.push({
      station: 1,
      kind: 'auto_refresh_stopped',
      level: 'halted',
      message: `自动刷新没在跑，${feeds.total} 个源不会更新`,
      action: 'view_schedulers',
      actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS,
    })
  }
  // 「全部报错」已经卡住，同站不再叠一条「过半」
  const allFeedsError = hasFeeds && feeds.errors === feeds.total
  if (allFeedsError) {
    alerts.push({
      station: 1,
      kind: 'all_feeds_error',
      level: 'halted',
      message: `${feeds.total} 个源全部报错`,
      action: 'view_feeds',
      actionPath: SETTINGS_PATH_FEEDS,
    })
  } else if (hasFeeds && feeds.errors > 0 && feeds.errors >= feeds.total * FEED_ERROR_ATTENTION_RATIO) {
    alerts.push({
      station: 1,
      kind: 'feed_errors_majority',
      level: 'attention',
      message: `${feeds.errors} 个源报错，超过一半`,
      action: 'view_feeds',
      actionPath: SETTINGS_PATH_FEEDS,
    })
  }
  const ingest = snapshot.ingestStats?.total
  if (hasFeeds && snapshot.articles && snapshot.articles.unarchived > 0 && ingest === 0 && autoRefreshRunning(snapshot) && feeds.errors < feeds.total) {
    alerts.push({
      station: 2,
      kind: 'ingest_stalled',
      level: 'attention',
      message: '近 24 小时没有新文章进港',
      action: 'view_feeds',
      actionPath: SETTINGS_PATH_FEEDS,
    })
  }

  const daily = dailyReportTodayState(snapshot)
  if (daily === 'stopped') {
    alerts.push({
      station: 8,
      kind: 'daily_report_stopped',
      level: 'halted',
      message: dailyReportTodayLabel(snapshot),
      action: 'view_schedulers',
      actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS,
    })
  } else if (daily === 'failed' || daily === 'overdue') {
    alerts.push({
      station: 8,
      kind: daily === 'failed' ? 'daily_report_failed' : 'daily_report_overdue',
      level: 'halted',
      message: dailyReportTodayLabel(snapshot),
      action: 'go_workbench',
      actionPath: TAGS_PATH,
    })
  }
  const discovery = engineAlert(snapshot, cap.feedDiscovery, 9, '，刷新与问答会失败')
  if (discovery) alerts.push(discovery)
  return alerts
}

function uniqueAlertedStations(alerts: StationAlert[]): HomeStationId[] {
  return [...new Set(alerts.map(a => a.station))]
}

/** 卡住的站（去重，按首次出现序）：顶栏「N 处卡住」点击后逐个聚焦的就是这一列。 */
export function stuckStations(snapshot: HomeMapSnapshot): HomeStationId[] {
  return uniqueAlertedStations(stationAlerts(snapshot).filter(a => a.level === 'halted'))
}

// ── 脚注与日程句 ─────────────────────────────────────────────────────────────

export type StageNoteKind
  = | 'feed_errors_minor'
    | 'content_failed'
    | 'awaiting_first_batch'
    | 'tag_failed'
    | 'embedding_failed'
    | 'report_schedule'

export interface StageNote {
  stage: HomeStageId
  station: HomeStationId
  kind: StageNoteKind
  /** 事实句（不含动作词）；动作由 `action` 另给。 */
  message: string
  action?: HomeAlertAction
  actionPath?: string
}

/**
 * 瑕疵与日程：不计数、不铺底、不进徽章。过半源报错已是关注行，这里不再重复说。
 * poll 未对账不判。
 */
export function stageNotes(snapshot: HomeMapSnapshot): StageNote[] {
  if (!snapshot.pollReconciled) return []
  const notes: StageNote[] = []
  const { feeds, articles, contentCompletion: content, tagQueue: tag, embeddingQueue: embedding } = snapshot

  if (feeds && feeds.errors > 0 && feeds.errors < feeds.total * FEED_ERROR_ATTENTION_RATIO) {
    notes.push({ stage: 1, station: 1, kind: 'feed_errors_minor', message: `${feeds.errors} 个源报错`, action: 'view_feeds', actionPath: SETTINGS_PATH_FEEDS })
  }
  if (content && content.failed > 0) {
    notes.push({ stage: 1, station: 2, kind: 'content_failed', message: `正文补全 ${content.failed} 篇失败`, action: 'view_schedulers', actionPath: SETTINGS_PATH_RUNTIME_SCHEDULERS })
  }
  if (articles && feeds && articles.unarchived === 0 && feeds.total > 0) {
    notes.push({ stage: 1, station: 2, kind: 'awaiting_first_batch', message: '等首批', action: 'view_feeds', actionPath: SETTINGS_PATH_FEEDS })
  }
  if (tag && tag.failed > 0) {
    notes.push({ stage: 2, station: 3, kind: 'tag_failed', message: `${tag.failed} 篇打标终态失败`, action: 'retry', actionPath: settingsPathRuntimeQueue('tag') })
  }
  if (embedding && embedding.failed > 0) {
    notes.push({ stage: 2, station: 4, kind: 'embedding_failed', message: `${embedding.failed} 个标签向量终态失败`, action: 'retry', actionPath: settingsPathRuntimeQueue('embedding') })
  }

  const daily = dailyReportTodayState(snapshot)
  if (daily === 'not-due' || daily === 'waiting-queue') {
    notes.push({ stage: 4, station: 8, kind: 'report_schedule', message: dailyReportTodayLabel(snapshot), action: 'read_latest_report', actionPath: DAILY_REPORT_DESTINATION })
  } else if (daily === 'generating') {
    notes.push({ stage: 4, station: 8, kind: 'report_schedule', message: dailyReportTodayLabel(snapshot) })
  } else if (daily === 'empty-run') {
    notes.push({ stage: 4, station: 8, kind: 'report_schedule', message: dailyReportTodayLabel(snapshot), action: 'go_workbench', actionPath: TAGS_PATH })
  }
  return notes
}

// ── 阶段层 ───────────────────────────────────────────────────────────────────

const STAGE_ORDER = [1, 2, 3, 4] as const
export type HomeStageId = typeof STAGE_ORDER[number]

export const STAGE_STATIONS = { 1: [1, 2], 2: [3, 4], 3: [5, 7], 4: [8, 10] } as const
export const STAGE_FIRST_STATION = { 1: 1, 2: 3, 3: 7, 4: 8 } as const
const STAGE_NAMES = { 1: '文章', 2: '打标', 3: '版块', 4: '日报' } as const
/** 不在四阶段链上的站：卡住只计入顶栏 N，不点亮任何阶段。 */
const OFF_CHAIN_STATIONS: readonly HomeStationId[] = [6, 9]

export type StageLevel = 'normal' | 'attention' | 'halted' | 'unknown'
/** 卡住是确定事实，不被同阶段的缺失输入盖掉；未知排在关注前，因为排除不了卡住。 */
const STAGE_RANK: Record<StageLevel, number> = { normal: 0, attention: 1, unknown: 2, halted: 3 }

export interface StageAlert {
  stage: HomeStageId
  name: typeof STAGE_NAMES[HomeStageId]
  level: StageLevel
}

/** 该阶段判定所需的输入齐不齐；缺一项就是「读取失败」，不判在流也不判卡住。 */
function stageInputsMissing(snapshot: HomeMapSnapshot, stage: HomeStageId): boolean {
  if (!snapshot.pollReconciled) return true
  switch (stage) {
    case 1: return snapshot.feeds === null || snapshot.articles === null || snapshot.ingestStats === null
    case 2: return snapshot.tagQueue === null || snapshot.embeddingQueue === null
    case 3: return snapshot.overview === null
    case 4: return snapshot.overview === null || dailyReportTodayState(snapshot) === 'unknown'
  }
}

export function stageAlerts(snapshot: HomeMapSnapshot): StageAlert[] {
  return aggregateStageAlerts(snapshot, stationAlerts(snapshot))
}

function aggregateStageAlerts(snapshot: HomeMapSnapshot, alerts: StationAlert[]): StageAlert[] {
  return STAGE_ORDER.map((stage) => {
    const stations: readonly HomeStationId[] = STAGE_STATIONS[stage]
    const base: StageLevel = stageInputsMissing(snapshot, stage) ? 'unknown' : 'normal'
    const level = alerts.reduce<StageLevel>((highest, alert) => (
      stations.includes(alert.station) && STAGE_RANK[alert.level] > STAGE_RANK[highest] ? alert.level : highest
    ), base)
    return { stage, name: STAGE_NAMES[stage], level }
  })
}

/** 顶栏「N 处卡住」= 卡住的阶段数 + 链外停摆的 ⑥⑨ 站数。 */
function countStuck(stages: StageAlert[], stuck: HomeStationId[]): number {
  return stages.filter(s => s.level === 'halted').length + stuck.filter(station => OFF_CHAIN_STATIONS.includes(station)).length
}

export function stuckCount(snapshot: HomeMapSnapshot): number {
  return countStuck(stageAlerts(snapshot), stuckStations(snapshot))
}

/** 顶栏「M 处留意」= 关注阶段数。 */
export function attentionStageCount(snapshot: HomeMapSnapshot): number {
  return stageAlerts(snapshot).filter(s => s.level === 'attention').length
}

export type NextStep = { reason: string, label: string } & (
  | { stage: 1 | 2, kind: 'in-place', station: HomeStationId }
  | {
    stage: 2 | 4
    kind: 'jump'
    destination: typeof TAGS_PATH | typeof DAILY_REPORT_DESTINATION | typeof SETTINGS_PATH_CAPABILITY_ROUTES | typeof SETTINGS_PATH_AI_PROVIDERS | typeof SETTINGS_PATH_RUNTIME_SCHEDULERS
  }
  | { stage: null, kind: 'retry' }
)

function retryStep(): NextStep {
  return { stage: null, kind: 'retry', reason: '读取失败', label: '重试' }
}

/**
 * 只有卡住拿主动作；关注不拿。没有卡住时先排除未知，再给 ④ 日报。
 * 打标阶段按该阶段第一条停摆告警分流：引擎没配 = 去另一个工作面（跳转型「去配 AI」）；
 * 连不上 / 已暂停 = 就地型去出问题的引擎所在站（③ 或 ④）。
 */
function selectNextStep(snapshot: HomeMapSnapshot, stages: StageAlert[], alerts: StationAlert[]): NextStep {
  if (snapshot.pollFailed === true) return retryStep()
  if (snapshot.feeds?.total === 0) {
    return { stage: 1, kind: 'in-place', station: STAGE_FIRST_STATION[1], reason: '还没有订阅源', label: '去添加订阅源' }
  }
  const stuck = stages.find(s => s.level === 'halted')
  if (stuck?.stage === 2) {
    const stations: readonly HomeStationId[] = STAGE_STATIONS[2]
    const first = alerts.find(a => a.level === 'halted' && stations.includes(a.station))
    if (first?.kind.endsWith('_unconfigured') && first.capability) {
      return { stage: 2, kind: 'jump', destination: aiConfigDestination(snapshot, first.capability), reason: '卡在打标', label: '去配 AI' }
    }
    return { stage: 2, kind: 'in-place', station: first?.station ?? STAGE_FIRST_STATION[2], reason: '卡在打标', label: '处理打标' }
  }
  if (stuck?.stage === 4) {
    return dailyReportTodayState(snapshot) === 'stopped'
      ? { stage: 4, kind: 'jump', destination: SETTINGS_PATH_RUNTIME_SCHEDULERS, reason: '日报定时没开', label: '看调度器' }
      : {
          stage: 4,
          kind: 'jump',
          destination: TAGS_PATH,
          reason: dailyReportTodayState(snapshot) === 'failed' ? '日报跑失败' : '该出没出',
          label: '处理日报',
        }
  }
  if (stuck?.stage === 1) {
    return { stage: 1, kind: 'in-place', station: STAGE_FIRST_STATION[1], reason: '卡在文章', label: '处理订阅源' }
  }
  const readReport = (reason: string): NextStep => ({ stage: 4, kind: 'jump', destination: DAILY_REPORT_DESTINATION, reason, label: '读日报' })
  if (stages.some(s => s.level === 'unknown') || !hasReportStatusInputs(snapshot)) return retryStep()
  // 只有链外 ⑥⑨ 卡住：四阶段都通，但不能写「全线就绪」——那会与顶栏「N 处卡住」同屏矛盾
  if (countStuck(stages, stuckStations(snapshot)) > 0) return readReport('四阶段都通，边上有站卡着')
  if (stages.some(s => s.level === 'attention')) return readReport('没有卡住的阶段')
  return readReport('全线就绪')
}

export function nextStep(snapshot: HomeMapSnapshot | null | undefined): NextStep {
  if (!snapshot) return retryStep()
  const alerts = stationAlerts(snapshot)
  return selectNextStep(snapshot, aggregateStageAlerts(snapshot, alerts), alerts)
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

// ── 服务器时钟 ───────────────────────────────────────────────────────────────

const SERVER_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/
const CLOCK_TIME_RE = /^(\d{2}):(\d{2})$/
const DAY_MS = 24 * 3600_000

interface ServerClock {
  /** 服务器「今天」零点的 epoch 毫秒。 */
  dayStartMs: number
  /** poll `server_time` 的 epoch 毫秒。 */
  nowMs: number
}

/**
 * 出报 / 兜底是服务器本地 HH:MM，所以日期与时区都取 `poll.server_time` 的，浏览器时区不参与。
 * 没带偏移的时间串按 UTC 理解。
 */
function serverClock(now: string | null | undefined): ServerClock | null {
  if (!now) return null
  const m = SERVER_TIME_RE.exec(now)
  if (!m) return null
  const [, year, month, day, hour, minute, second = '0', zone = 'Z'] = m
  const offsetMs = zone === 'Z' ? 0 : (zone.startsWith('-') ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(-2))) * 60_000
  const dayStartMs = Date.UTC(Number(year), Number(month) - 1, Number(day)) - offsetMs
  return { dayStartMs, nowMs: dayStartMs + (Number(hour) * 3600 + Number(minute) * 60 + Number(second)) * 1000 }
}

/** 服务器本地 HH:MM 落在「今天」的 epoch 毫秒；格式不对 → null（判据缺失，不写死时刻）。 */
function serverDayTime(clock: ServerClock, hhmm: string): number | null {
  const m = CLOCK_TIME_RE.exec(hhmm)
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null
  return clock.dayStartMs + (Number(m[1]) * 3600 + Number(m[2]) * 60) * 1000
}

/** 某时刻是否落在服务器「今天」（日报按开跑那天的日期成稿）。 */
function isOnServerDay(clock: ServerClock, iso: string): boolean {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) && ms >= clock.dayStartMs && ms < clock.dayStartMs + DAY_MS
}

export type DailyTodayState
  = | 'out'
    | 'stopped'
    | 'waiting-queue'
    | 'generating'
    | 'not-due'
    | 'empty-run'
    | 'failed'
    | 'overdue'
    | 'unknown'

/**
 * ④ 今天的出报态，按后端真实流程依次取首个命中：已出 → 调度器没开（不在清单或已关闭，今晚不会出报）→
 * 在执行（队列没清 = 等队列，清了 = 正在成稿）→ 未到墙钟时刻 → 今天有执行记录（`lastExecutionTime`
 * 落在服务器今天：记了错 = 跑失败，成功且成稿 0 篇 = 0 板成稿，说不清 = 未知）→ 过了兜底 + 宽限 =
 * 该出没出 → 其余 = 过了出报点、调度器还没起来（等队列）。
 *
 * 「今天那次跑完」看 `last_execution_time` 而不是 `last_run_summary`：后端跑失败时只写 `last_error`、
 * 不下发 `last_run_summary`，靠它判「跑失败」是永远到不了的分支。
 *
 * 「未到点」比的是 `scheduleTime` 墙钟而不是 `nextRun`：后端在墙钟到兜底之间把 next_run 滚成
 * 「一分钟后再看」，兜底后又滚到明天，拿它判会两头都错。`nextRun` 只用来算「还有 N 分」。
 * 判据缺失返回 `unknown`：MUST NOT 猜成未出、0 板或失败。
 */
export function dailyReportTodayState(snapshot: HomeMapSnapshot): DailyTodayState {
  if (snapshot.todayReports?.reports.length) return 'out'
  const scheduler = snapshot.dailyReportScheduler
  const clock = serverClock(snapshot.now)
  // 「定时没开」要能证明今天尚无日报：/today 没拿到时不拿调度器的毛病替它下结论
  if (snapshot.pollReconciled && snapshot.todayReports && (!scheduler || schedulerStopped(scheduler.status))) return 'stopped'
  if (!snapshot.todayReports || !scheduler || !clock) return 'unknown'

  const tag = snapshot.tagQueue
  const embedding = snapshot.embeddingQueue
  // 向量段缺失时证不了「已清空」（红线 5）：在执行只能判等队列，不能判正在成稿
  const drained = tag && embedding ? tag.pending + tag.processing === 0 && embedding.pending + embedding.processing === 0 : null
  if (scheduler.isExecuting) return drained ? 'generating' : 'waiting-queue'

  const dueAt = serverDayTime(clock, scheduler.scheduleTime)
  if (dueAt === null) return 'unknown'
  if (clock.nowMs < dueAt) return 'not-due'

  // 日报按开跑那天的日期成稿，所以「今天那次执行」看开跑时刻
  if (scheduler.lastExecutionTime !== null && isOnServerDay(clock, scheduler.lastExecutionTime)) {
    if (scheduler.lastError === null) return 'unknown'
    if (scheduler.lastError) return 'failed'
    // 成功那次才有 summary：成稿 0 篇 = 0 板成稿；skip 运行没有成稿数、成了稿但 /today 为空（两头说法对不上）——都不下结论
    return scheduler.lastRun?.reportCount === 0 ? 'empty-run' : 'unknown'
  }

  const deadline = serverDayTime(clock, scheduler.scheduleDeadline)
  if (deadline === null) return 'unknown'
  if (clock.nowMs > deadline + REPORT_OVERDUE_GRACE_MINUTES * 60_000) return 'overdue'
  return 'waiting-queue'
}

export interface DailyReportTodayView {
  state: DailyTodayState
  /** ④ 大字：时刻或状态词。 */
  headline: string
  /** 大字下的一行（还有 N 分 / 还剩 N 篇）；拿不到为 null，不编数字。 */
  detail: string | null
  /** 日程句 / 事实句 / 因果句：④ 说明句与 ⑧ 小卡、⑧ 停摆告警共用同一句。 */
  sentence: string
}

/**
 * 今日句的唯一出处（红线 9、D9）：`homeStationSummary` 与前景坞都调它，MUST NOT 各自拼句或兜底时刻。
 * 「还剩 N 篇」只数打标篇数（红线 5：不与向量标签数相加），打标已空或段缺失就不写。
 */
export function dailyReportTodayView(snapshot: HomeMapSnapshot): DailyReportTodayView {
  const state = dailyReportTodayState(snapshot)
  const scheduler = snapshot.dailyReportScheduler
  const clock = serverClock(snapshot.now)
  const minutesUntil = (target: number | null): number | null => {
    if (target === null || !clock) return null
    const minutes = Math.round((target - clock.nowMs) / 60_000)
    return minutes > 0 ? minutes : null
  }
  switch (state) {
    case 'out':
      return { state, headline: '已出报', detail: null, sentence: '今天已出报' }
    case 'waiting-queue': {
      const tagPending = snapshot.tagQueue?.pending
      const remaining = tagPending ? `（还剩 ${tagPending} 篇）` : ''
      const deadline = scheduler?.scheduleDeadline ?? ''
      // 跟在括号后面不加空格，与 spec 文案逐字一致
      const latest = deadline ? `${remaining ? '' : ' '}· 最晚 ${deadline}` : ''
      return {
        state,
        headline: '等队列',
        detail: tagPending ? `还剩 ${tagPending} 篇` : null,
        sentence: `等打标清空再出报${remaining}${latest}`,
      }
    }
    case 'generating':
      return { state, headline: '正在成稿', detail: null, sentence: '正在成稿' }
    case 'not-due': {
      const minutes = minutesUntil(scheduler?.nextRun ?? null)
      const scheduleTime = scheduler?.scheduleTime ?? ''
      return {
        state,
        headline: scheduleTime,
        detail: minutes ? `还有 ${minutes} 分` : null,
        sentence: minutes ? `今晚 ${scheduleTime} 出报 · 还有 ${minutes} 分` : `今晚 ${scheduleTime} 出报`,
      }
    }
    case 'stopped':
      return { state, headline: '定时没开', detail: null, sentence: '日报定时没开，今晚不会出报' }
    case 'empty-run':
      return { state, headline: '0 板成稿', detail: null, sentence: '今天跑了 · 0 板成稿' }
    case 'failed':
      return { state, headline: '跑失败了', detail: null, sentence: '今天的日报跑失败了' }
    case 'overdue':
      return {
        state,
        headline: '没出报',
        detail: null,
        sentence: `过了兜底时刻（${scheduler?.scheduleDeadline ?? ''}）还没出报，调度器没在跑`,
      }
    default:
      return { state: 'unknown', headline: '读取失败', detail: null, sentence: '读取失败' }
  }
}

/** ④ 今日句（供 `homeStationSummary` 与前景坞共用）。 */
export function dailyReportTodayLabel(snapshot: HomeMapSnapshot): string {
  return dailyReportTodayView(snapshot).sentence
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
  /** 站点层告警（spec 表序，只有卡住 / 关注）。 */
  alerts: StationAlert[]
  /** 脚注与日程句（不计数、不铺底）。 */
  notes: StageNote[]
  /** 卡住的站（去重）。 */
  stuckStations: HomeStationId[]
  /** 顶栏「N 处卡住」。 */
  stuckCount: number
  /** 顶栏「M 处留意」。 */
  attentionStageCount: number
  stageAlerts: StageAlert[]
  /** 第一个卡住的阶段；没有卡住为 null。 */
  highlightedStage: HomeStageId | null
  nextStep: NextStep
  /** ④ 今天的出报态。 */
  dailyReport: DailyTodayState
  /** ③④ 节点停机态（与 alerts / global 无关）。 */
  halted: boolean
  headlines: HomeHeadline[]
  latestReportDate: string | null
}

/** 页面层单入口：一次算齐三条管线 + 常用派生。 */
export function deriveHomeMap(snapshot: HomeMapSnapshot): HomeMapDerivation {
  const alerts = stationAlerts(snapshot)
  const stages = aggregateStageAlerts(snapshot, alerts)
  const stuck = uniqueAlertedStations(alerts.filter(a => a.level === 'halted'))
  return {
    global: globalStatus(snapshot),
    alerts,
    notes: stageNotes(snapshot),
    stuckStations: stuck,
    stuckCount: countStuck(stages, stuck),
    attentionStageCount: stages.filter(s => s.level === 'attention').length,
    stageAlerts: stages,
    highlightedStage: stages.find(s => s.level === 'halted')?.stage ?? null,
    nextStep: selectNextStep(snapshot, stages, alerts),
    dailyReport: dailyReportTodayState(snapshot),
    halted: isPipelineHalted(snapshot),
    headlines: top3Headlines(snapshot),
    latestReportDate: latestReportDate(snapshot),
  }
}
