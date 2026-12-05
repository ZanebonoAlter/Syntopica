import { apiClient } from './client'
import { normalizeContentCompletion, type ContentCompletionOverviewRaw, type HomeContentCompletion } from './normalizers/homeMap'
import type { ApiResponse } from '~/types'

/**
 * 正文补全（content_completion 调度器）只读聚合——首页 ② 抓取码头「待补全五态」数据源。
 * 后端 `GET /api/content-completion/overview`（reader/routes.go，实测 0.43–0.45s）：首页只在
 * 首屏拉一次、MUST NOT 进轮询。snake_case → camelCase 在 normalizer 完成。
 */
export function useContentCompletionApi() {
  async function getOverview(): Promise<ApiResponse<HomeContentCompletion>> {
    const res = await apiClient.get<ContentCompletionOverviewRaw>('/content-completion/overview')
    if (!res.success || !res.data) return { ...res, data: undefined }
    return { ...res, data: normalizeContentCompletion(res.data) }
  }

  return { getOverview }
}
