import type { ApiResponse } from '~/types'
import type { CatalogStatus, DiscoveryRecommendation } from '~/types/discovery'
import type { RadarOverviewResponse } from './semanticBoards'
import { normalizeArticle, type ArticlePayload } from './normalizers/article'
import { useArticlesApi } from './articles'
import { useAuxiliaryLabelsApi } from './auxiliaryLabels'
import { useCompositeLabelsApi } from './compositeLabels'
import { useContentCompletionApi } from './contentCompletion'
import { useDailyReportsApi } from './dailyReports'
import { useDiscoveryApi } from './discovery'
import { useFeedsApi } from './feeds'
import { useMarginNotesApi } from './marginNotes'
import { useBoardRadarApi, useSemanticBoardsApi } from './semanticBoards'
import {
  normalizeArticleStats,
  normalizeFeedHitStats,
  normalizeReportGaps,
  normalizeTodayReports,
  type FeedIngestStats,
  type HomeArticleStats,
  type HomeBoard,
  type HomeBoardHitStats,
  type HomeContentCompletion,
  type HomeRecentArticle,
  type HomeReportGaps,
  type HomeTodayReports,
} from './normalizers/homeMap'

/** 成功且有 data → 归一；否则透传失败形状（data 置空，调用方据 success=false 走降级）。 */
function mapData<TRaw, T>(res: ApiResponse<TRaw>, fn: (raw: TRaw) => T): ApiResponse<T> {
  if (res.success && res.data !== undefined && res.data !== null) return { ...res, data: fn(res.data) }
  return { ...res, data: undefined }
}

/**
 * 列表响应里的总数：兼容 `{ items, total }`（auxiliary-labels / composite-labels / annotations
 * 的实际形状）与 `{ items, pagination.total }`。读不到 → null（不造 0）。
 */
function readTotal(data: unknown): number | null {
  if (data && typeof data === 'object') {
    const flat = (data as { total?: unknown }).total
    if (typeof flat === 'number' && Number.isFinite(flat)) return flat
    const paged = (data as { pagination?: { total?: unknown } }).pagination?.total
    if (typeof paged === 'number' && Number.isFinite(paged)) return paged
  }
  return null
}

/** 「只读 total」类端点的统一收口：成功但读不到 total 视为失败（不列、不填 0）。 */
function toTotal(res: ApiResponse<unknown>): ApiResponse<number> {
  const total = res.success ? readTotal(res.data) : null
  return total === null ? { ...res, success: false, data: undefined } : { ...res, data: total }
}

/**
 * 首页脉络地图**只读**取数门面（add-home-pipeline-status-page §2.1）。
 *
 * - 全部是 GET；首页 MUST NOT 经本门面发任何写请求（暂停 / 恢复分析、重新打标、
 *   补填等用户主动动作走各自既有入口，不在这里）。
 * - 每个函数返回**归一后**形状（camelCase + 字符串 ID）；端点字符串只存在于 api 层，
 *   `useHomeMapData` / 组件不出现 URL。
 * - 失败响应透传 `success=false`（`data` 置空），由 `useHomeMapData` 决定「保留旧值标过期 /
 *   缺省不列」，本层不清零、不 toast。
 * - 贵端点（`thread-relations` / `section-timeline` / `sections/:id/lifecycle` /
 *   `lane-dynamics`）这里**没有封装**——首页永远调不到（`auxiliary-labels/clusters` 已整体下线）。
 */
export function useHomeMapApi() {
  /** ② `/articles/stats`：`total` 带 `WHERE archived=false` → `unarchived`。 */
  async function getArticleStats(): Promise<ApiResponse<HomeArticleStats>> {
    return mapData(await useArticlesApi().getArticlesStats(), normalizeArticleStats)
  }

  /** ⑦ `/semantic-boards?status=active`（`enrichment_enabled` 唯一来源）。 */
  async function getBoards(): Promise<ApiResponse<HomeBoard[]>> {
    return mapData(await useSemanticBoardsApi().getBoardsNormalized(), data => data.items ?? [])
  }

  /** ⑦⑧⑩ 共用 `/semantic-boards/overview`（useBoardRadarApi 已归一；判别联合原样返回）。 */
  async function getOverview(): Promise<RadarOverviewResponse> {
    return useBoardRadarApi().getOverview()
  }

  /** ⑧ `/daily-reports/today`：有无行 = 今天是否已出报（空数组分不清没生成 / 无料 / 失败）。 */
  async function getTodayReports(): Promise<ApiResponse<HomeTodayReports>> {
    return mapData(await useDailyReportsApi().getTodayReports(), normalizeTodayReports)
  }

  /** ⑧ 完整卡懒加载 `/daily-reports/gaps`（0.36s；窗口不含今天）。MUST NOT 进首屏与轮询。 */
  async function getReportGaps(): Promise<ApiResponse<HomeReportGaps>> {
    return mapData(await useDailyReportsApi().getDailyReportGaps(), normalizeReportGaps)
  }

  /** ② `/feeds/ingest-stats?hours=24`（created_at 口径、不过滤 archived；未接线时失败 → 该行不列）。 */
  async function getIngestStats(hours = 24): Promise<ApiResponse<FeedIngestStats>> {
    return useFeedsApi().getIngestStats(hours)
  }

  /** ⑨ `/discovery/catalog/status`：ok/broken 是死字段，只能标「全部未探活」。 */
  async function getCatalogStatus(): Promise<ApiResponse<CatalogStatus>> {
    return useDiscoveryApi().getCatalogStatus()
  }

  /** ①⑤ 共用 `/feeds/board-hit-stats?window=7`（后端内存缓存；口径唯一实现在 sourcestats）。 */
  async function getBoardHitStats(windowDays = 7): Promise<ApiResponse<HomeBoardHitStats>> {
    return mapData(await useFeedsApi().getBoardHitStats(windowDays), raw => ({
      windowDays,
      items: Array.isArray(raw.items) ? raw.items.map(normalizeFeedHitStats) : [],
    }))
  }

  /** ② `/content-completion/overview`（0.45s）：待补全五态；首屏拉一次，不进轮询。 */
  async function getContentCompletionOverview(): Promise<ApiResponse<HomeContentCompletion>> {
    return useContentCompletionApi().getOverview()
  }

  /** ⑩ `/annotations?page_size=1` 只读 total（页边注数）。 */
  async function getAnnotationCount(): Promise<ApiResponse<number>> {
    return toTotal(await useMarginNotesApi().listAnnotations({ page_size: 1 }))
  }

  /** ⑤ `/auxiliary-labels?status=active&per_page=1` 只读 total（MUST 带 status；标签总数不显示）。 */
  async function getActiveAuxiliaryLabelCount(): Promise<ApiResponse<number>> {
    return toTotal(await useAuxiliaryLabelsApi().getLabels({ status: 'active', per_page: 1 }))
  }

  /** ⑤ `/composite-labels` 只读 total（复合标签数）。 */
  async function getCompositeLabelCount(): Promise<ApiResponse<number>> {
    return toTotal(await useCompositeLabelsApi().getLabels())
  }

  /**
   * ① 完整卡懒加载：某源最近文章（列表窄投影，不含正文字段）。
   * `/articles` 列表接口返回 raw snake_case + 数字 id（归一在 store 层做的历史特例），
   * 这里先过 `normalizeArticle` 再只留首页要的五列；`feed_id` wire 是数字，转换止于本层。
   */
  async function getRecentArticles(feedId: string, limit = 5): Promise<ApiResponse<HomeRecentArticle[]>> {
    const res = await useArticlesApi().getArticles({ feed_id: Number(feedId), per_page: limit })
    const items: unknown = (res.data as { items?: unknown } | undefined)?.items
    if (!res.success || !Array.isArray(items)) return { ...res, data: undefined }
    return {
      ...res,
      data: (items as ArticlePayload[]).map(normalizeArticle).map(a => ({
        id: a.id,
        feedId: a.feedId,
        title: a.title,
        pubDate: a.pubDate,
        link: a.link,
      })),
    }
  }

  /**
   * ⑨ 弹窗懒加载：待定推荐前 `limit` 条。
   * `/discovery/recommendations?status=pending` **忽略 `?limit`、恒返全量（114KB）**，MUST NOT
   * 进首屏与轮询；服务端序 = `created_at DESC`（入选时间），这里只截前 N 条、MUST NOT 按分数重排。
   */
  async function getPendingRecommendations(limit = 3): Promise<ApiResponse<DiscoveryRecommendation[]>> {
    const res = await useDiscoveryApi().getRecommendations('pending')
    if (!res.success) return { ...res, data: [] }
    return { ...res, data: (res.data ?? []).slice(0, limit) }
  }

  return {
    getArticleStats,
    getBoards,
    getOverview,
    getTodayReports,
    getReportGaps,
    getIngestStats,
    getCatalogStatus,
    getBoardHitStats,
    getContentCompletionOverview,
    getAnnotationCount,
    getActiveAuxiliaryLabelCount,
    getCompositeLabelCount,
    getRecentArticles,
    getPendingRecommendations,
  }
}
