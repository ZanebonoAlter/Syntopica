import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalSettings } from './useGlobalSettings'

const mocks = vi.hoisted(() => ({
  updateFeed: vi.fn(),
  fetchFeeds: vi.fn(),
  notifyError: vi.fn(),
  updateFeedRefresh: vi.fn(),
}))

vi.mock('vue', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue')>(),
  onMounted: vi.fn(),
}))

vi.mock('~/stores/api', () => ({
  useApiStore: () => ({ updateFeed: mocks.updateFeed, fetchFeeds: mocks.fetchFeeds }),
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

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchFeeds.mockResolvedValue(undefined)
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
