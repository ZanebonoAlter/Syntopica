import { apiClient } from './client'

export interface TopicTagSearchResult {
  id: number
  label: string
  category: string
  feed_count: number
}

export function useTopicTagSearchApi() {
  function searchTags(query: string) {
    const params = new URLSearchParams({ q: query, limit: '20' })
    return apiClient.get<TopicTagSearchResult[]>(`/topic-tags/search?${params}`)
  }

  return { searchTags }
}
