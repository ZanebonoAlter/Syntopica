import { apiClient } from './client'
import { normalizeIngestStats, type FeedIngestStats, type FeedIngestStatsRaw } from './normalizers/homeMap'
import type {
  ApiResponse,
  CreateFeedData,
  FeedBoardHitStats,
  PaginationParams,
  RssFeed,
  UpdateFeedData,
} from '~/types'

export type { FeedIngestStats, FeedIngestCount } from './normalizers/homeMap'

export function useFeedsApi() {
  async function getFeeds(params: PaginationParams = {}): Promise<ApiResponse<RssFeed[]>> {
    const query = apiClient.buildQueryParams(params)
    return apiClient.get<RssFeed[]>(`/feeds${query ? `?${query}` : ''}`)
  }

  async function fetchFeed(url: string): Promise<ApiResponse<Record<string, unknown>>> {
    return apiClient.post('/feeds/fetch', { url })
  }

  async function createFeed(data: CreateFeedData): Promise<ApiResponse<RssFeed>> {
    return apiClient.post<RssFeed>('/feeds', data)
  }

  async function updateFeed(id: number, data: UpdateFeedData): Promise<ApiResponse<RssFeed>> {
    return apiClient.put<RssFeed>(`/feeds/${id}`, data)
  }

  async function deleteFeed(id: number): Promise<ApiResponse<void>> {
    return apiClient.delete<void>(`/feeds/${id}`)
  }

  async function refreshFeed(id: number): Promise<ApiResponse<{ message?: string }>> {
    return apiClient.post<{ message?: string }>(`/feeds/${id}/refresh`)
  }

  async function refreshAllFeeds(): Promise<ApiResponse<{ message?: string }>> {
    return apiClient.post<{ message?: string }>('/feeds/refresh-all')
  }

  /**
   * 全量订阅源窗口内入板块命中统计（add-source-board-hit-rate，只读）。
   * window 仅允许 7/30/90；响应 data 外层为 { items } 包裹。
   */
  async function getBoardHitStats(windowDays: number): Promise<ApiResponse<{ items: FeedBoardHitStats[] }>> {
    return apiClient.get<{ items: FeedBoardHitStats[] }>(`/feeds/board-hit-stats?window=${windowDays}`)
  }

  /**
   * 各源时间窗内入库篇数（add-home-pipeline-status-page §2.1，只读聚合）。
   * 时间列 = articles.created_at、**不过滤 archived**（article-retention 显式例外）；
   * 静态段 `/feeds/ingest-stats` 先于 `/:feed_id` 注册。响应 `{ hours, total, feeds[]{feed_id, count} }`
   * 在此归一为 camelCase + 字符串 feedId；端点未上线时后端按 `/:feed_id` 解析返回失败，
   * 调用方据 `success=false` 不列该行、MUST NOT 用 pub_date / article_count 冒充。
   */
  async function getIngestStats(hours = 24): Promise<ApiResponse<FeedIngestStats>> {
    const res = await apiClient.get<FeedIngestStatsRaw>(`/feeds/ingest-stats?hours=${hours}`)
    if (!res.success || !res.data) return { ...res, data: undefined }
    return { ...res, data: normalizeIngestStats(res.data) }
  }

  return {
    getFeeds,
    getBoardHitStats,
    getIngestStats,
    fetchFeed,
    createFeed,
    updateFeed,
    deleteFeed,
    refreshFeed,
    refreshAllFeeds,
  }
}
