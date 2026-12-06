import { expect, it, vi } from 'vitest'
import { useTopicTagSearchApi } from './topicTagSearch'

const get = vi.hoisted(() => vi.fn())
vi.mock('./client', () => ({ apiClient: { get } }))

it('编码标签关键词并保留接口返回的分类和订阅数', async () => {
  const response = { success: true, data: [{ id: 2, label: 'AI & 芯片', category: '技术', feed_count: 4 }] }
  get.mockResolvedValue(response)

  await expect(useTopicTagSearchApi().searchTags('AI & 芯片')).resolves.toEqual(response)
  expect(get).toHaveBeenCalledWith('/topic-tags/search?q=AI+%26+%E8%8A%AF%E7%89%87&limit=20')
})
