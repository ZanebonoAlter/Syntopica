/**
 * 首页脉络地图读模型归一（add-home-pipeline-status-page §2.1）。
 *
 * 后端各端点的 snake_case / 数字 ID 协议**不改**；首页地图消费的形状在此唯一归一为
 * camelCase + 字符串 ID（reading.md 红线 1：转换只在 API 模块 / useApiStore，组件层与
 * composable 不散落映射）。`useHomeMapData` / `deriveHomeMap` 与 §3–§5 的组件只消费
 * 本文件导出的归一后类型。
 *
 * 「没取到 ≠ 0」贯穿整套类型：某一端点失败且从没成功过 → 该段整体为 null（不进数字）；
 * 失败但有过旧值 → 保留旧值并由 `HomeMapSnapshot.stale` 标过期。成功响应里 handler 恒
 * 下发的结构字段按 0 兜底，只有语义上「可能未知」的字段才允许 null。
 *
 * 量纲：tag_queue 单位 = **文章**，embedding_queue 单位 = **标签**（embedding_queues 行按
 * tag_id 排），两者 MUST NOT 相加或混用——常量见 `deriveHomeMap.ts`。
 */
import type { CatalogStatus } from '~/types/discovery'
import type { RssFeed } from '~/types/feed'
import type { SchedulerAIHealthRoute } from '~/types/scheduler'
import type { RadarOverview } from './boardRadar'

// ── raw payload（snake_case wire 契约，仅 api 层使用，勿在前端消费）──────────────

/** GET /content-completion/overview（后端 content_completion_service 聚合）。 */
export interface ContentCompletionOverviewRaw {
  ai_configured: boolean
  is_executing: boolean
  pending_count: number
  processing_count: number
  blocked_count: number
  completed_count: number
  failed_count: number
  total_count: number
  next_run: string
  last_error: string
  blocked_reasons?: {
    waiting_for_firecrawl_count: number
    feed_disabled_count: number
    ai_unconfigured_count: number
    ready_but_missing_content_count: number
  }
}

/** GET /semantic-boards 行（只取首页读的字段；`enrichment_enabled` 唯一来源不变）。 */
export interface HomeBoardRaw {
  id: number
  label: string
  slug: string
  ref_count: number
  tag_count: number
  description: string
  display_order: number
  status: string
  protected: boolean
  enrichment_enabled: boolean
}

/** GET /feeds/ingest-stats?hours=24（后端批次 A 并行实现；字段名按约定形状）。 */
export interface FeedIngestStatsRaw {
  hours: number
  total: number
  feeds: FeedIngestCountRaw[]
}

export interface FeedIngestCountRaw {
  feed_id: number
  count: number
}

/** GET /daily-reports/today */
export interface TodayReportsRaw {
  date: string
  reports: TodayReportRaw[]
}

export interface TodayReportRaw {
  report_id: number
  semantic_board_id: number
  period_date: string
  title: string
  status: string
}

/** GET /daily-reports/gaps（窗口 [today-N, today-1]，不含今天）。 */
export interface ReportGapsRaw {
  window_start: string
  window_end: string
  days: number
  retention_days: number
  gaps: ReportGapRaw[]
  missing_days: number
  total_missing: number
}

export interface ReportGapRaw {
  date: string
  board_id: number
  board_label: string
}

/** GET /articles/stats——`total` 带 `WHERE archived=false`，即**未归档在库数**。 */
export interface ArticleStatsRaw {
  total: number
  unread: number
  favorite: number
}

/** GET /feeds/board-hit-stats?window=7 单源行（sourcestats.FeedStat 契约）。 */
export interface FeedHitStatsRaw {
  feed_id: number
  title: string
  tagging_enabled: boolean
  articles: number
  in_board: number
  tagged_no_board: number
  untagged_pending: number
  untagged_settled: number
  hit_rate: number
  boards: FeedHitBoardRaw[]
}

export interface FeedHitBoardRaw {
  board_id: number
  label: string
  articles: number
}

/** poll `schedulers[]` 里首页消费的日报调度器行（daily_report）。 */
export interface DailyReportSchedulerRaw {
  status?: string
  /** 下次触发时刻：后端下发 epoch 秒（0 = 无）；兼容 ISO 字符串。 */
  next_run?: number | string | null
  is_executing?: boolean
  schedule_time?: string
  schedule_deadline?: string
  /** `last_execution_time` 开跑即写（成功、失败都有）；`last_error` 失败才写、成功即清空。 */
  database_state?: { last_error?: string | null, last_execution_time?: string | null } | null
  /** 只在成功那次下发；skip 运行没有 report_count。 */
  last_run_summary?: DailyReportRunSummaryRaw | null
}

export interface DailyReportRunSummaryRaw {
  report_count?: number
}

/** poll `schedulers[]` 里的自动刷新行（auto_refresh）。 */
export interface AutoRefreshSchedulerRaw {
  status?: string
  is_executing?: boolean
  last_run_summary?: { started_at?: string } | null
}

// ── 归一后读模型（camelCase + 字符串 ID；组件 / composable 只消费这一组）──────────

/** 首页关心的三个 capability（ai-summary 红线 2：枚举固定七类，此处只是常量名）。 */
export const HOME_AI_CAPABILITY = {
  topicTagging: 'topic_tagging',
  embedding: 'embedding',
  feedDiscovery: 'feed_discovery',
  dataEnrichmentAnalysis: 'data_enrichment_analysis',
  dataEnrichmentNews: 'data_enrichment_news',
} as const

export type HomeAiCapability = typeof HOME_AI_CAPABILITY[keyof typeof HOME_AI_CAPABILITY]

export interface HomeAiHealthRoute {
  routeName: string
  capability: string
  primaryModel: string
  vendor: string
  reachable: boolean
}

/** poll `tag_queue` 计数（单位 = 文章）。 */
export interface HomeQueueCounts {
  pending: number
  processing: number
  completedToday: number
  failed: number
}

/** 日报调度器最近一次**成功**执行的成稿数（只有成功那次才下发；skip 运行没有 report_count）。 */
export interface HomeDailyReportRun {
  /** 成稿数；后端没给为 null，MUST NOT 当 0。 */
  reportCount: number | null
}

export interface HomeDailyReportScheduler {
  isExecuting: boolean
  status: string
  /** 日报定时时刻（HH:MM，如 21:00），服务器本地时间；缺省空串。 */
  scheduleTime: string
  /** 兜底强制生成时刻（HH:MM），服务器本地时间；缺省空串。 */
  scheduleDeadline: string
  /** 下次触发时刻（epoch 毫秒）；后端给 0 / 缺失为 null。 */
  nextRun: number | null
  /** 没成功跑过（含跑失败那次）为 null。 */
  lastRun: HomeDailyReportRun | null
  /** 最近一次执行的错误：'' = 那次跑成功，null = 没拿到（分不清成功与失败）。 */
  lastError: string | null
  /** 最近一次执行的开跑时刻（RFC3339，服务器时区），成功失败都写；没跑过 / 没拿到为 null。 */
  lastExecutionTime: string | null
}

/** ① 推手与「自动刷新没在跑」判定的来源（poll `schedulers[auto_refresh]`）。 */
export interface HomeAutoRefreshScheduler {
  /** idle / running / stopped。 */
  status: string
  /** 最近一轮自动刷新的开始时刻（RFC3339，服务器时区）；没跑过为空串。 */
  lastRunStartedAt: string
}

/** ① 信源港逐源只读摘要（来自 apiStore.feeds 的独立快照，per_page=10000 全量）。 */
export interface HomeFeedItem {
  id: string
  title: string
  categoryId: string
  icon?: RssFeed['icon']
  iconSource?: RssFeed['icon_source']
  refreshStatus: RssFeed['refreshStatus']
  refreshError?: string
  lastRefreshAt?: string
  articleSummaryEnabled: boolean
  completionOnRefresh: boolean
}

export interface HomeFeedsSummary {
  total: number
  /** `refreshStatus === 'error'` 的源数。 */
  errors: number
  /** 进自动总结链的源数（标记侧与扫描侧双开：articleSummaryEnabled && completionOnRefresh）。 */
  autoSummaryEnabled: number
  items: HomeFeedItem[]
}

/** `unarchived` = 后端 `/articles/stats.total`（WHERE archived=false）。 */
export interface HomeArticleStats {
  unarchived: number
  unread: number
  favorite: number
}

export interface HomeBoard {
  id: string
  label: string
  slug: string
  /** 挂载到该版块的标签数（挂载次数，一标签最多挂 3 板）。 */
  tagCount: number
  refCount: number
  description: string
  displayOrder: number
  status: string
  isProtected: boolean
  /** 循环 B 增强开关（唯一来源仍是 /semantic-boards）。 */
  enrichmentEnabled: boolean
}

/** 正文补全五态 + 阻塞原因（只数开了自动总结的源——口径由后端聚合保证）。 */
export interface HomeContentCompletion {
  aiConfigured: boolean
  isExecuting: boolean
  pending: number
  processing: number
  blocked: number
  completed: number
  failed: number
  total: number
  nextRun: string
  lastError: string
  blockedReasons: {
    waitingForFirecrawl: number
    feedDisabled: number
    aiUnconfigured: number
    readyButMissingContent: number
  }
}

export interface FeedIngestCount {
  feedId: string
  count: number
}

/** GET /feeds/ingest-stats 归一后形状（时间列 = articles.created_at，不过滤 archived）。 */
export interface FeedIngestStats {
  hours: number
  total: number
  /** 原始答复没给有效总量；归一的默认值不能当作业务数据。 */
  totalMissing?: true
  feeds: FeedIngestCount[]
}

export interface HomeTodayReport {
  reportId: string
  boardId: string
  periodDate: string
  title: string
  status: string
}

export interface HomeTodayReports {
  date: string
  reports: HomeTodayReport[]
}

export interface HomeReportGap {
  date: string
  boardId: string
  boardLabel: string
}

export interface HomeReportGaps {
  windowStart: string
  windowEnd: string
  days: number
  retentionDays: number
  gaps: HomeReportGap[]
  missingDays: number
  /** 缺口格总数（= 篇数）；窗口不含今天。 */
  totalMissing: number
}

export interface HomeFeedHitBoard {
  boardId: string
  label: string
  articles: number
}

/** 单源窗口内入板块命中统计（含已归档、按文章去重；窗口白名单 7/30/90）。 */
export interface HomeFeedHitStats {
  feedId: string
  title: string
  taggingEnabled: boolean
  articles: number
  inBoard: number
  taggedNoBoard: number
  untaggedPending: number
  untaggedSettled: number
  hitRate: number
  boards: HomeFeedHitBoard[]
}

/** /feeds/board-hit-stats 归一后形状；`windowDays` 供卡面写「近 N 天」。 */
export interface HomeBoardHitStats {
  windowDays: number
  items: HomeFeedHitStats[]
}

/** ① 完整卡「最近文章」行（懒加载 `/articles?feed_id=`，列表窄投影）。 */
export interface HomeRecentArticle {
  id: string
  feedId: string
  title: string
  pubDate: string
  link: string
}

// ── 快照 ─────────────────────────────────────────────────────────────────────

/**
 * 可标「过期」的数据段：11 个首屏只读端点 + 3 个懒加载。feeds 来自 apiStore 快照
 * （随 store 同步，不存在「本次拉取失败」），不在此列。
 */
export type HomeMapDataKey
  = 'articles'
    | 'boards'
    | 'overview'
    | 'todayReports'
    | 'contentCompletion'
    | 'catalogStatus'
    | 'ingestStats'
    | 'annotations'
    | 'boardHitStats'
    | 'auxiliaryLabels'
    | 'compositeLabels'
    | 'reportGaps'
    | 'recentArticles'
    | 'recommendations'

/** 各段是否「本次拉取失败、沿用的是旧值」；缺省 / false = 新鲜。 */
export type HomeMapStale = Partial<Record<HomeMapDataKey, boolean>>

/**
 * 首页脉络地图快照：`deriveHomeMap.ts` 全部纯函数的唯一入参。
 *
 * - poll 分发态：来自 usePollBundle 既有 useState 键（本文件不新开轮询）。
 * - 端点段：`null` = 从未成功拿到（缺省，不列、不填 0）；有值且 `stale[key]` = 沿用旧值。
 */
export interface HomeMapSnapshot {
  // ── poll 分发态 ──
  /**
   * poll 至少成功对账过一次（以既有键 `tag-queue-progress:last` 为证）；false 时引擎可达性 /
   * 队列计数都还是初始值，诊断按「未知」处理，不打「不可达」标。
   */
  pollReconciled: boolean
  /**
   * 最近一次 poll 对账失败（`usePollBundle` 的 `poll:failed`，成功即清）：旧值照用、判定照算，
   * 顶栏据此显示「读取失败」。与 `pollReconciled` 互不影响。
   */
  pollFailed: boolean
  analysisPaused: boolean
  aiHealthy: boolean
  aiHealthRoutes: HomeAiHealthRoute[]
  /** 单位 = 文章；poll 未对账为 null。 */
  tagQueue: HomeQueueCounts | null
  /** 单位 = 标签；段缺失（ready=false）或未对账为 null，MUST NOT 当 0 / 断言已清空。 */
  embeddingQueue: (HomeQueueCounts & { oldestPendingAgeSeconds?: number | null }) | null
  unreadCount: number
  /** poll `schedulers[daily_report]` 归一；清单里没有该行为 null。 */
  dailyReportScheduler: HomeDailyReportScheduler | null
  /** poll `schedulers[auto_refresh]` 归一；对账成功后清单里没有该行 = 自动刷新没在跑。 */
  autoRefreshScheduler: HomeAutoRefreshScheduler | null
  // ── 首屏只读端点 ──
  /**
   * 卡底「数据截至」：最近一轮首屏轻量快照全部成功时对应的 poll `server_time`（ISO）；
   * 没有该时间时用快照完成时刻。规则：本轮至少一个端点成功且没有任何一段沿用了旧值（无 stale）
   * 才刷新；任一端点失败但保留旧值 → 不刷新；从未成功过 → null。懒加载不影响它。
   */
  dataAsOf: string | null
  /**
   * poll `server_time`（RFC3339，带服务器时区偏移）= 日报日程判定的「现在」。
   * 出报 / 兜底时刻是服务器本地 HH:MM，必须用这个时钟的日期与时区拼当天时刻再比较，
   * 与浏览器时钟无关。poll 未对账为 null。
   */
  now: string | null
  feeds: HomeFeedsSummary | null
  articles: HomeArticleStats | null
  /** 只含 status=active。 */
  boards: HomeBoard[] | null
  /** /semantic-boards/overview（⑦⑧⑩ 共用，已归一）。 */
  overview: RadarOverview | null
  todayReports: HomeTodayReports | null
  contentCompletion: HomeContentCompletion | null
  /** /discovery/catalog/status；ok/broken 是死字段，只能标「全部未探活」。 */
  catalogStatus: CatalogStatus | null
  /** /feeds/ingest-stats?hours=24；端点未上线时恒 null（② 该行不列）。 */
  ingestStats: FeedIngestStats | null
  /** /annotations?page_size=1 的 total（⑩ 页边注数）。 */
  annotationCount: number | null
  /** /feeds/board-hit-stats?window=7（①⑤ 共用同一请求）。 */
  boardHitStats: HomeBoardHitStats | null
  /** /auxiliary-labels?status=active&per_page=1 的 total。 */
  activeAuxiliaryLabelCount: number | null
  /** /composite-labels 的 total。 */
  compositeLabelCount: number | null
  stale: HomeMapStale
}

// ── normalizer ───────────────────────────────────────────────────────────────

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function id(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function bool(value: unknown): boolean {
  return value === true
}

/** 语义上「可能未知」的字段：没下发就是 null，不兜 0 / 空串。 */
function optionalNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function optionalStr(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** 后端 `next_run` 是 epoch 秒；兼容 ISO 字符串与毫秒，0 / 非法 → null。 */
function epochMs(value: unknown): number | null {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && value !== ''
      ? (/^\d+$/.test(value) ? Number(value) : Date.parse(value))
      : Number.NaN
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed > 1e11 ? parsed : parsed * 1000
}

export function normalizeAiHealthRoute(raw: SchedulerAIHealthRoute): HomeAiHealthRoute {
  return {
    routeName: str(raw?.route_name),
    capability: str(raw?.capability),
    primaryModel: str(raw?.primary_model),
    vendor: str(raw?.vendor),
    reachable: bool(raw?.reachable),
  }
}

export function normalizeDailyReportScheduler(raw: DailyReportSchedulerRaw | undefined): HomeDailyReportScheduler | null {
  if (!raw) return null
  const summary = raw.last_run_summary
  return {
    isExecuting: raw.is_executing === true,
    status: str(raw.status),
    scheduleTime: str(raw.schedule_time),
    scheduleDeadline: str(raw.schedule_deadline),
    nextRun: epochMs(raw.next_run),
    lastRun: summary ? { reportCount: optionalNum(summary.report_count) } : null,
    lastError: optionalStr(raw.database_state?.last_error),
    lastExecutionTime: optionalStr(raw.database_state?.last_execution_time),
  }
}

export function normalizeAutoRefreshScheduler(raw: AutoRefreshSchedulerRaw | undefined): HomeAutoRefreshScheduler | null {
  if (!raw) return null
  return {
    status: str(raw.status),
    lastRunStartedAt: str(raw.last_run_summary?.started_at),
  }
}

export function normalizeArticleStats(raw: ArticleStatsRaw): HomeArticleStats {
  return {
    unarchived: num(raw?.total),
    unread: num(raw?.unread),
    favorite: num(raw?.favorite),
  }
}

export function normalizeHomeBoard(raw: HomeBoardRaw): HomeBoard {
  return {
    id: id(raw?.id),
    label: str(raw?.label),
    slug: str(raw?.slug),
    tagCount: num(raw?.tag_count),
    refCount: num(raw?.ref_count),
    description: str(raw?.description),
    displayOrder: num(raw?.display_order),
    status: str(raw?.status),
    isProtected: bool(raw?.protected),
    enrichmentEnabled: bool(raw?.enrichment_enabled),
  }
}

export function normalizeContentCompletion(raw: ContentCompletionOverviewRaw): HomeContentCompletion {
  return {
    aiConfigured: bool(raw?.ai_configured),
    isExecuting: bool(raw?.is_executing),
    pending: num(raw?.pending_count),
    processing: num(raw?.processing_count),
    blocked: num(raw?.blocked_count),
    completed: num(raw?.completed_count),
    failed: num(raw?.failed_count),
    total: num(raw?.total_count),
    nextRun: str(raw?.next_run),
    lastError: str(raw?.last_error),
    blockedReasons: {
      waitingForFirecrawl: num(raw?.blocked_reasons?.waiting_for_firecrawl_count),
      feedDisabled: num(raw?.blocked_reasons?.feed_disabled_count),
      aiUnconfigured: num(raw?.blocked_reasons?.ai_unconfigured_count),
      readyButMissingContent: num(raw?.blocked_reasons?.ready_but_missing_content_count),
    },
  }
}

export function normalizeIngestStats(raw: FeedIngestStatsRaw): FeedIngestStats {
  const total = optionalNum(raw?.total)
  return {
    hours: num(raw?.hours),
    total: total ?? 0,
    ...(total === null ? { totalMissing: true } : {}),
    feeds: Array.isArray(raw?.feeds)
      ? raw.feeds.map(f => ({ feedId: id(f?.feed_id), count: num(f?.count) }))
      : [],
  }
}

export function normalizeTodayReports(raw: TodayReportsRaw): HomeTodayReports {
  return {
    date: str(raw?.date),
    reports: Array.isArray(raw?.reports)
      ? raw.reports.map(r => ({
          reportId: id(r?.report_id),
          boardId: id(r?.semantic_board_id),
          periodDate: str(r?.period_date),
          title: str(r?.title),
          status: str(r?.status),
        }))
      : [],
  }
}

export function normalizeReportGaps(raw: ReportGapsRaw): HomeReportGaps {
  return {
    windowStart: str(raw?.window_start),
    windowEnd: str(raw?.window_end),
    days: num(raw?.days),
    retentionDays: num(raw?.retention_days),
    gaps: Array.isArray(raw?.gaps)
      ? raw.gaps.map(g => ({ date: str(g?.date), boardId: id(g?.board_id), boardLabel: str(g?.board_label) }))
      : [],
    missingDays: num(raw?.missing_days),
    totalMissing: num(raw?.total_missing),
  }
}

export function normalizeFeedHitStats(raw: FeedHitStatsRaw): HomeFeedHitStats {
  return {
    feedId: id(raw?.feed_id),
    title: str(raw?.title),
    taggingEnabled: bool(raw?.tagging_enabled),
    articles: num(raw?.articles),
    inBoard: num(raw?.in_board),
    taggedNoBoard: num(raw?.tagged_no_board),
    untaggedPending: num(raw?.untagged_pending),
    untaggedSettled: num(raw?.untagged_settled),
    hitRate: num(raw?.hit_rate),
    boards: Array.isArray(raw?.boards)
      ? raw.boards.map(b => ({ boardId: id(b?.board_id), label: str(b?.label), articles: num(b?.articles) }))
      : [],
  }
}
