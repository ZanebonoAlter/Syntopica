/**
 * 首页脉络地图数据层（add-home-pipeline-status-page §2.2）。
 *
 * 取数三段：
 * 1. **轮询**：只复用 `usePollBundle().ensureStarted()` 的单例对账（既有节奏 idle 30s /
 *    recent 15s / hot 5s，60s ≤ 4 次）；不新开轮询、不改节奏。
 * 2. **首屏**：feeds 复用 `apiStore`，其余 11 个只读端点并行拉取；其中 9 个轻量端点
 *    随 poll 成功对账刷新，两个标签计数不进入刷新循环。
 * 3. **懒加载**：① 最近文章 / ⑧ 缺口 / ⑨ 待定推荐——打开完整卡 / 弹窗才拉，MUST NOT 进首屏。
 *
 * 降级（spec「接口失败与缺数据的降级」）：单端点失败**保留旧值并标 `stale[key]`**；从没成功过
 * 则该段保持 `null`（不列、不填 0）；`embedding_queue` 段缺失（`ready=false`）→ `embeddingQueue`
 * 为 null，MUST NOT 当 0 / 断言已清空。
 *
 * `dataAsOf`：最近一轮轻量快照全成功时对应的 poll 服务端时间；没有该时间时用快照完成时刻。
 * `now`：同一份 poll `server_time` 原样透传，供日报日程判定（出报 / 兜底是服务器本地时刻）。
 * `pollFailed`：usePollBundle 的「最近一次对账失败」原样透传（旧值照用，顶栏据此写「读取失败」）。
 *
 * 本层零 URL、零 snake_case：端点字符串与字段归一都在 `~/api`（门面 `useHomeMapApi`）。
 */
import { computed, reactive, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { usePollBundle, type PollSample } from '~/composables/usePollBundle'
import type { RecentIngest } from '~/api/poll'
import { useApiStore } from '~/stores/api'
import {
  normalizeAiHealthRoute,
  normalizeAutoRefreshScheduler,
  normalizeDailyReportScheduler,
  useHomeMapApi,
} from '~/api'
import type { ApiResponse, RssFeed } from '~/types'
import type { CatalogStatus, DiscoveryRecommendation } from '~/types/discovery'
import type { SchedulerAIHealthRoute, SchedulerStatus } from '~/types/scheduler'
import type {
  FeedIngestStats,
  HomeArticleStats,
  HomeBoard,
  HomeBoardHitStats,
  HomeContentCompletion,
  HomeFeedsSummary,
  HomeMapDataKey,
  HomeMapSnapshot,
  HomeQueueCounts,
  HomeRecentArticle,
  HomeReportGaps,
  HomeTodayReports,
  RadarOverview,
} from '~/api'

export type {
  HomeMapDataKey,
  HomeMapSnapshot,
  HomeMapStale,
} from '~/api'

/** poll 里日报调度器的规范名（`schedulers[daily_report]`）。 */
export const DAILY_REPORT_SCHEDULER = 'daily_report'
/** poll 里自动刷新调度器的规范名（`schedulers[auto_refresh]`）。 */
export const AUTO_REFRESH_SCHEDULER = 'auto_refresh'

const LIGHT_SNAPSHOT_KEYS = [
  'articles',
  'boards',
  'overview',
  'todayReports',
  'contentCompletion',
  'catalogStatus',
  'ingestStats',
  'annotations',
  'boardHitStats',
] as const

export const HOME_MAP_FIRST_SCREEN_KEYS: readonly HomeMapDataKey[] = [
  ...LIGHT_SNAPSHOT_KEYS,
  'auxiliaryLabels',
  'compositeLabels',
]

/** 首屏入库统计的时间窗（小时）；② 卡面「近 24h」。 */
export const INGEST_STATS_HOURS = 24
/** 归板率窗口（天）；①⑤ 共用同一请求，白名单 7/30/90。 */
export const BOARD_HIT_STATS_WINDOW_DAYS = 7
/** ① 完整卡「最近文章」条数。 */
export const RECENT_ARTICLES_LIMIT = 5
/** ⑨ 弹窗待定推荐条数（接口忽略 `?limit`，前端自己截）。 */
export const PENDING_RECOMMENDATIONS_LIMIT = 3

const EMPTY_QUEUE_COUNTS: HomeQueueCounts = { pending: 0, processing: 0, completedToday: 0, failed: 0 }

/** ① 最近文章槽位：按源区分，换源时旧值不作「过期值」沿用。 */
export interface HomeRecentArticles {
  feedId: string
  items: HomeRecentArticle[]
}

export interface HomeIngestSample {
  cycle: number
  observedAt: number
  total: number
}

/**
 * ① 源统计的独立快照：`FeedLayoutShell.fetchFeeds({category})` 会按分类重取并**替换** store 的
 * feeds——① 不能读那份会被阅读层收窄的列表。
 * - store 空 且 `apiStore.error` 非空 = 启动拉取失败 → 未知（null），不当空库。
 * - 卡面口径：`errors` = `refreshStatus === 'error'`；`autoSummaryEnabled` = 进自动总结链的源
 *   （标记侧与扫描侧双开：articleSummaryEnabled && completionOnRefresh，content-enrichment 红线 12）。
 */
export function summarizeFeeds(list: RssFeed[], storeError: string | null): HomeFeedsSummary | null {
  if (list.length === 0 && storeError) return null
  const items = list.map(f => ({
    id: f.id,
    title: f.title,
    categoryId: f.category,
    icon: f.icon,
    iconSource: f.icon_source,
    refreshStatus: f.refreshStatus,
    refreshError: f.refreshError,
    lastRefreshAt: f.lastRefreshAt,
    articleSummaryEnabled: f.articleSummaryEnabled === true,
    completionOnRefresh: f.completionOnRefresh === true,
  }))
  return {
    total: items.length,
    errors: items.filter(i => i.refreshStatus === 'error').length,
    autoSummaryEnabled: items.filter(i => i.articleSummaryEnabled && i.completionOnRefresh).length,
    items,
  }
}

export function useHomeMapData() {
  const apiStore = useApiStore()
  const api = useHomeMapApi()

  // 轮询：复用单例对账（幂等，多次调用只生效一次）；本层不持有任何 timer。
  usePollBundle().ensureStarted()

  // ── poll 分发态：既有 useState 键，只读（初始值与 usePollBundle.bindStates 逐字一致）──
  const schedulers = useState<SchedulerStatus[]>('poll:schedulers', () => [])
  const analysisPaused = useState<boolean>('scheduler:analysis-paused', () => false)
  const aiHealthy = useState<boolean>('scheduler:ai-healthy', () => true)
  const aiHealthRoutes = useState<SchedulerAIHealthRoute[]>('scheduler:ai-health-routes', () => [])
  const tagQueueStatus = useState<HomeQueueCounts>('tag-queue-progress:status', () => ({ ...EMPTY_QUEUE_COUNTS }))
  /** 最近一次 poll 对账成功时间戳（0 = 从未成功）——当作「poll 已对账过」的凭证。 */
  const tagQueueLastReconciledAt = useState<number>('tag-queue-progress:last', () => 0)
  const pollServerTime = useState<string | null>('poll:server-time', () => null)
  const pollFailed = useState<boolean>('poll:failed', () => false)
  const pollSample = useState<PollSample | null>('poll:sample', () => null)
  const embeddingQueueStatus = useState<NonNullable<HomeMapSnapshot['embeddingQueue']>>('embedding-queue-progress:status', () => ({ ...EMPTY_QUEUE_COUNTS }))
  const embeddingQueueReady = useState<boolean>('embedding-queue-progress:ready', () => false)
  const unreadCount = useState<number>('notifications:unread-count', () => 0)
  /** 最近入站：null = 缺段 / 未知（不冒泡）；[] = 明确无数据。 */
  const recentIngests = useState<RecentIngest[] | null>('poll:recent-ingests', () => null)

  // ── 端点槽位：null = 从未成功（缺省，不列）；stale[key] = 本次失败沿用了旧值 ──
  const feeds = ref<HomeFeedsSummary | null>(null)
  const articles = ref<HomeArticleStats | null>(null)
  const boards = ref<HomeBoard[] | null>(null)
  const overview = ref<RadarOverview | null>(null)
  const todayReports = ref<HomeTodayReports | null>(null)
  const contentCompletion = ref<HomeContentCompletion | null>(null)
  const catalogStatus = ref<CatalogStatus | null>(null)
  const ingestStats = ref<FeedIngestStats | null>(null)
  const ingestSample = ref<HomeIngestSample | null>(null)
  const annotationCount = ref<number | null>(null)
  const boardHitStats = ref<HomeBoardHitStats | null>(null)
  const activeAuxiliaryLabelCount = ref<number | null>(null)
  const compositeLabelCount = ref<number | null>(null)
  const reportGaps = ref<HomeReportGaps | null>(null)
  const recentArticles = ref<HomeRecentArticles | null>(null)
  const recommendations = ref<DiscoveryRecommendation[] | null>(null)

  const stale = reactive<Record<HomeMapDataKey, boolean>>(
    Object.fromEntries(
      [...HOME_MAP_FIRST_SCREEN_KEYS, 'reportGaps', 'recentArticles', 'recommendations'].map(k => [k, false]),
    ) as Record<HomeMapDataKey, boolean>,
  )
  const errors = reactive<Partial<Record<HomeMapDataKey, string>>>({})
  const dataAsOf = ref<string | null>(null)
  const loading = ref(false)
  const hasSnapshotData = ref(false)
  const snapshotReadFailed = computed(() => !hasSnapshotData.value && LIGHT_SNAPSHOT_KEYS.every(key => errors[key] !== undefined))

  /**
   * 单端点落地规则（纯）：成功 → 新值 + 清 stale；失败且有旧值 → 旧值 + stale；失败且无旧值 → 仍缺省。
   * `data` 为 0 是合法值（只有 undefined / null 算没拿到）。
   */
  function resolve<T>(current: T | null, key: HomeMapDataKey, res: ApiResponse<T>): { value: T | null, ok: boolean } {
    if (res.success && res.data !== undefined && res.data !== null) {
      stale[key] = false
      delete errors[key]
      return { value: res.data, ok: true }
    }
    errors[key] = res.error || '加载失败'
    stale[key] = current !== null
    return { value: current, ok: false }
  }

  function settle<T>(slot: Ref<T | null>, key: HomeMapDataKey, res: ApiResponse<T>): boolean {
    const { value, ok } = resolve(slot.value, key, res)
    slot.value = value
    return ok
  }

  /** 接口 reject（网络层抛错、mock 拒绝）也按失败落地，不让 allSettled 之外的链路漏掉 stale 标记。 */
  async function run<T>(slot: Ref<T | null>, key: HomeMapDataKey, promise: Promise<ApiResponse<T>>): Promise<boolean> {
    try {
      return settle(slot, key, await promise)
    } catch (e) {
      return settle(slot, key, { success: false, error: e instanceof Error ? e.message : '请求失败' })
    }
  }

  // ── feeds：独立快照 + 跟随 store ──
  function syncFeedsSnapshot() {
    feeds.value = summarizeFeeds(apiStore.feeds, apiStore.error)
  }
  // store 变化且**未被收窄**（长度 ≥ 快照长度）才同步：覆盖新增源 / 刷新状态变化；被阅读层按分类
  // 筛选（更短的列表）时快照不动。已知取舍：在阅读层删源后列表更短，快照要到下次挂载才更新。
  watch(() => apiStore.feeds, (next) => {
    const summary = summarizeFeeds(next, apiStore.error)
    if (summary === null) return
    if (feeds.value !== null && summary.total < feeds.value.total) return
    feeds.value = summary
  }, { deep: true })

  type PollCycle = { reconciledAt: number, serverTime: string | null }
  let inflight: Promise<void> | null = null
  let pendingCycle: PollCycle | null = null
  let lastStartedCycle = 0
  let activated = false

  function currentCycle(): PollCycle {
    return { reconciledAt: tagQueueLastReconciledAt.value, serverTime: pollServerTime.value }
  }

  async function refreshIngest(cycle: PollCycle): Promise<boolean> {
    const response = api.getIngestStats(INGEST_STATS_HOURS).then(res =>
      res.data?.totalMissing ? { success: false, error: '入库统计缺少有效总数' } : res,
    )
    const ok = await run(ingestStats, 'ingestStats', response)
    // 入库端点没有服务端时间戳；记响应成功时刻，不能借这轮 poll 的时间。
    ingestSample.value = ok && ingestStats.value && cycle.reconciledAt > 0
      ? { cycle: cycle.reconciledAt, observedAt: Date.now(), total: ingestStats.value.total }
      : null
    return ok
  }

  async function refreshSnapshot(cycle: PollCycle, firstLoad: boolean): Promise<void> {
    lastStartedCycle = cycle.reconciledAt
    const [light, oneOff = []] = await Promise.all([
      Promise.all([
        run(articles, 'articles', api.getArticleStats()),
        run(boards, 'boards', api.getBoards()),
        // radar 的失败分支 data 是原始形状，只把失败原因交给 run。
        run(overview, 'overview', api.getOverview().then(res => res.success ? res : { success: false, error: res.error })),
        run(todayReports, 'todayReports', api.getTodayReports()),
        run(contentCompletion, 'contentCompletion', api.getContentCompletionOverview()),
        run(catalogStatus, 'catalogStatus', api.getCatalogStatus()),
        refreshIngest(cycle),
        run(annotationCount, 'annotations', api.getAnnotationCount()),
        run(boardHitStats, 'boardHitStats', api.getBoardHitStats(BOARD_HIT_STATS_WINDOW_DAYS)),
      ]),
      firstLoad ? Promise.all([
        run(activeAuxiliaryLabelCount, 'auxiliaryLabels', api.getActiveAuxiliaryLabelCount()),
        run(compositeLabelCount, 'compositeLabels', api.getCompositeLabelCount()),
      ]) : undefined,
    ])
    if (light.some(Boolean)) hasSnapshotData.value = true
    if (light.every(Boolean) && oneOff.every(Boolean)) dataAsOf.value = cycle.serverTime ?? new Date().toISOString()
  }

  function refresh(cycle: PollCycle, firstLoad = false): Promise<void> {
    if (inflight) {
      // 慢请求跨过多个节拍时只补最新周期，不积攒重拉队列。
      if (cycle.reconciledAt !== lastStartedCycle) pendingCycle = cycle
      return inflight
    }
    inflight = (async () => {
      try {
        await refreshSnapshot(cycle, firstLoad)
        while (pendingCycle) {
          const next = pendingCycle
          pendingCycle = null
          await refreshSnapshot(next, false)
        }
      } finally {
        loading.value = false
        inflight = null
      }
    })()
    return inflight
  }

  function load(): Promise<void> {
    if (activated) return inflight ?? Promise.resolve()
    activated = true
    syncFeedsSnapshot()
    loading.value = true
    return refresh(currentCycle(), true)
  }

  watch(tagQueueLastReconciledAt, (reconciledAt, _, onCleanup) => {
    if (!activated || reconciledAt === 0 || reconciledAt === lastStartedCycle) return
    void refresh(currentCycle())
    onCleanup(() => {
      if (pendingCycle?.reconciledAt === reconciledAt) pendingCycle = null
    })
  })

  /** ⑧ 完整卡：近 N 天缺口（0.36s，打开才拉；窗口不含今天）。失败返回旧值或 null。 */
  async function loadReportGaps(): Promise<HomeReportGaps | null> {
    await run(reportGaps, 'reportGaps', api.getReportGaps())
    return reportGaps.value
  }

  /** ① 完整卡：某源最近文章（换源时旧源的文章不作过期值沿用）。 */
  async function loadRecentArticles(feedId: string, limit = RECENT_ARTICLES_LIMIT): Promise<HomeRecentArticle[] | null> {
    const prev = recentArticles.value && recentArticles.value.feedId === feedId ? recentArticles.value.items : null
    recentArticles.value = null
    let res: ApiResponse<HomeRecentArticle[]>
    try {
      res = await api.getRecentArticles(feedId, limit)
    } catch (e) {
      res = { success: false, error: e instanceof Error ? e.message : '请求失败' }
    }
    const outcome = resolve(prev, 'recentArticles', res)
    recentArticles.value = outcome.value === null ? null : { feedId, items: outcome.value }
    return outcome.value
  }

  /** ⑨ 弹窗：待定推荐前 3 条（114KB，打开才拉；服务端序 = 入选时间，不按分数重排）。 */
  async function loadPendingRecommendations(limit = PENDING_RECOMMENDATIONS_LIMIT): Promise<DiscoveryRecommendation[] | null> {
    await run(recommendations, 'recommendations', api.getPendingRecommendations(limit))
    return recommendations.value
  }

  const dailyReportScheduler = computed(() =>
    normalizeDailyReportScheduler(schedulers.value.find(s => s.name === DAILY_REPORT_SCHEDULER)),
  )
  const autoRefreshScheduler = computed(() =>
    normalizeAutoRefreshScheduler(schedulers.value.find(s => s.name === AUTO_REFRESH_SCHEDULER)),
  )

  const snapshot = computed<HomeMapSnapshot & { reportStatusLoading: boolean }>(() => ({
    reportStatusLoading: loading.value && (
      (overview.value === null && errors.overview === undefined)
      || (todayReports.value === null && errors.todayReports === undefined)
    ),
    // poll 已成功对账过（以 tag-queue-progress:last 为证）：之前引擎可达性 / 队列计数都是初始值
    pollReconciled: tagQueueLastReconciledAt.value > 0,
    pollFailed: pollFailed.value,
    analysisPaused: analysisPaused.value,
    aiHealthy: aiHealthy.value,
    aiHealthRoutes: aiHealthRoutes.value.map(normalizeAiHealthRoute),
    tagQueue: tagQueueLastReconciledAt.value > 0 ? { ...tagQueueStatus.value } : null,
    // 段缺失（ready=false）→ null：不断言已清空、不显示 0（daily-report 红线 37）
    embeddingQueue: embeddingQueueReady.value ? { ...embeddingQueueStatus.value } : null,
    unreadCount: unreadCount.value,
    dailyReportScheduler: dailyReportScheduler.value,
    autoRefreshScheduler: autoRefreshScheduler.value,
    now: pollServerTime.value,
    dataAsOf: dataAsOf.value,
    feeds: feeds.value,
    articles: articles.value,
    boards: boards.value,
    overview: overview.value,
    todayReports: todayReports.value,
    contentCompletion: contentCompletion.value,
    catalogStatus: catalogStatus.value,
    ingestStats: ingestStats.value,
    annotationCount: annotationCount.value,
    boardHitStats: boardHitStats.value,
    activeAuxiliaryLabelCount: activeAuxiliaryLabelCount.value,
    compositeLabelCount: compositeLabelCount.value,
    stale: { ...stale },
  }))

  return {
    snapshot,
    recentIngests,
    pollSample,
    /** 最近一次 poll 对账是否失败（旧值仍沿用，气泡据此不冒）。 */
    failed: pollFailed,
    ingestSample,
    loading,
    /** 各段最近一次失败原因（成功后清除）；纯读。 */
    errors,
    /** 轻量快照全失败且从未有可沿用的数据。 */
    snapshotReadFailed,
    /** 各段是否沿用旧值；纯读（由 load / 懒加载维护）。 */
    stale,
    reportGaps,
    recentArticles,
    recommendations,
    load,
    loadReportGaps,
    loadRecentArticles,
    loadPendingRecommendations,
  }
}

export type HomeMapData = ReturnType<typeof useHomeMapData>
