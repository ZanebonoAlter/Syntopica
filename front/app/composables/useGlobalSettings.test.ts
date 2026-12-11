import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalSettings } from './useGlobalSettings'
import type { Category, RssFeed } from '~/types'

const mocks = vi.hoisted(() => ({
  updateFeed: vi.fn(),
  deleteFeed: vi.fn(),
  confirm: vi.fn(),
  fetchFeeds: vi.fn(),
  notifyError: vi.fn(),
  updateFeedRefresh: vi.fn(),
}))

/** store 替身数据：用例里直接改写，useGlobalSettings() 调用时取用 */
const storeState = vi.hoisted(() => ({
  feeds: [] as RssFeed[],
  categories: [] as Category[],
}))

vi.mock('vue', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue')>(),
  onMounted: vi.fn(),
}))

vi.mock('~/stores/api', () => ({
  useApiStore: () => ({
    updateFeed: mocks.updateFeed,
    fetchFeeds: mocks.fetchFeeds,
    deleteFeed: mocks.deleteFeed,
    feeds: storeState.feeds,
  }),
}))
vi.mock('~/stores/feeds', () => ({
  useFeedsStore: () => ({ categories: storeState.categories }),
}))
vi.mock('~/features/feeds/public', () => ({
  useGlobalAutoRefresh: () => ({ updateFeedRefresh: mocks.updateFeedRefresh }),
}))
vi.mock('~/composables/useNotify', () => ({
  useNotify: () => ({ error: mocks.notifyError }),
}))

vi.mock('~/composables/useConfirm', () => ({
  useConfirm: () => ({ confirm: mocks.confirm }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchFeeds.mockResolvedValue(undefined)
  storeState.feeds = []
  storeState.categories = []
})

function category(id: string, name: string): Category {
  return { id, name, slug: name, icon: '', color: '', description: '', feedCount: 0 }
}

function feed(id: string, categoryId: string): RssFeed {
  return { id, title: id, url: `https://example.com/${id}`, category: categoryId, description: '' } as RssFeed
}

describe('useGlobalSettings feedsByCategory 按全量分类建组（fix-feed-create-untitled-empty-category 1.1）', () => {
  it('空分类产出空数组键，键顺序跟 categories 而不是跟订阅源出现顺序', () => {
    storeState.categories = [category('1', '空分类A'), category('2', '技术社区'), category('3', '财经')]
    // 故意让「财经」的源排在「技术社区」之前：建组顺序仍以分类列表为准
    storeState.feeds = [feed('f9', '3'), feed('f1', '2')]

    const grouped = useGlobalSettings().feedsByCategory.value

    expect(Object.keys(grouped)).toEqual(['空分类A', '技术社区', '财经'])
    expect(grouped['空分类A']).toEqual([])
    expect(grouped['技术社区']!.map(f => f.id)).toEqual(['f1'])
    expect(grouped['财经']!.map(f => f.id)).toEqual(['f9'])
  })

  it('无分类的订阅源落「未分类」：按需创建、排在全部分类之后', () => {
    storeState.categories = [category('1', '技术社区')]
    storeState.feeds = [feed('f0', ''), feed('f1', '1'), feed('fx', '不存在的分类id')]

    const grouped = useGlobalSettings().feedsByCategory.value

    expect(Object.keys(grouped)).toEqual(['技术社区', '未分类'])
    expect(grouped['未分类']!.map(f => f.id)).toEqual(['f0', 'fx'])
  })

  it('没有分类也没有订阅源时为空对象（FeedMasterList 整体空态的依据）', () => {
    expect(useGlobalSettings().feedsByCategory.value).toEqual({})
  })
})

it('取消危险确认时不删除订阅源，并保留连带删除文案', async () => {
  mocks.confirm.mockResolvedValueOnce(false)
  expect(await useGlobalSettings().deleteFeed('7', '日报', 12)).toBe(false)
  expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith({
    title: '删除订阅源',
    message: '确定删除「日报」？将同时删除其下 12 篇文章，此操作不可撤销。',
    danger: true,
  })
  expect(mocks.deleteFeed).not.toHaveBeenCalled()
})

describe('useGlobalSettings 订阅源即时保存反馈', () => {
  it('成功不提示，也不设置行内成功消息', async () => {
    mocks.updateFeed.mockResolvedValue({ success: true })
    const settings = useGlobalSettings()

    await settings.updateFeedSetting('7', 'tagging_enabled', false)

    expect(mocks.updateFeed).toHaveBeenCalledWith('7', { tagging_enabled: false })
    expect(mocks.notifyError).not.toHaveBeenCalled()
    expect(settings.success.value).toBeNull()
    expect(settings.feedSaveError.value).toBeNull()
  })

  it('失败沿用错误文案通知，并暴露回滚信号', async () => {
    mocks.updateFeed.mockResolvedValue({ success: false, error: '无权修改订阅源' })
    const settings = useGlobalSettings()

    await settings.updateFeedSetting('7', 'tagging_enabled', false)

    expect(mocks.notifyError).toHaveBeenCalledExactlyOnceWith('无权修改订阅源')
    expect(settings.feedSaveError.value).toBe('无权修改订阅源')
    expect(settings.error.value).toBeNull()
    expect(settings.success.value).toBeNull()
  })

  it('刷新间隔失败不更新自动刷新调度', async () => {
    mocks.updateFeed.mockResolvedValue({ success: false })
    const settings = useGlobalSettings()

    await settings.updateFeedSetting('7', 'refresh_interval', 15)

    expect(mocks.notifyError).toHaveBeenCalledWith('更新失败')
    expect(mocks.updateFeedRefresh).not.toHaveBeenCalled()
  })
})
