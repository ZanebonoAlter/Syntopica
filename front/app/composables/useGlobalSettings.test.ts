import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalSettings } from './useGlobalSettings'

const mocks = vi.hoisted(() => ({
  updateFeed: vi.fn(),
  deleteFeed: vi.fn(),
  confirm: vi.fn(),
  fetchFeeds: vi.fn(),
  notifyError: vi.fn(),
  updateFeedRefresh: vi.fn(),
}))

vi.mock('vue', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue')>(),
  onMounted: vi.fn(),
}))

vi.mock('~/stores/api', () => ({
  useApiStore: () => ({ updateFeed: mocks.updateFeed, fetchFeeds: mocks.fetchFeeds, deleteFeed: mocks.deleteFeed }),
}))
vi.mock('~/stores/feeds', () => ({
  useFeedsStore: () => ({ categories: [] }),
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
