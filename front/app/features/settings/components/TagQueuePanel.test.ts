import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { EVENT_TYPES } from '~/utils/eventTypes'

/**
 * TagQueuePanel 计数语义测试（tag-queue-progress-chip 面板侧，S2 步 7 / 面板计数语义 Scenario）：
 * - 活跃量（pending+leased）主展示
 * - 「今日完成」取 completed_today；旧后端未合入（字段缺省）回退显示累计 completed 并标注「累计」
 * - 累计 total 总体进度条停用
 */

const { getStatusMock, getTasksMock, onMock, unsubscribe, retryFailedMock, retagTodayMock } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  getTasksMock: vi.fn(),
  onMock: vi.fn(),
  unsubscribe: vi.fn(),
  retryFailedMock: vi.fn(),
  retagTodayMock: vi.fn(),
}))

vi.mock('~/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    useTagQueueApi: () => ({
      getStatus: getStatusMock,
      getTasks: getTasksMock,
      retryFailed: retryFailedMock,
      retagToday: retagTodayMock,
    }),
  }
})

vi.mock('~/composables/useEventStream', () => ({
  useEventStream: () => ({
    on: onMock,
    off: vi.fn(),
    connected: false,
  }),
}))

import TagQueuePanel from './TagQueuePanel.vue'

function statusPayload(overrides: Record<string, number | undefined> = {}) {
  return {
    success: true,
    data: {
      pending: 3,
      processing: 2,
      completed: 35,
      failed: 1,
      total: 41,
      completed_today: 20,
      ...overrides,
    },
  }
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.useFakeTimers()
  onMock.mockReset().mockReturnValue(unsubscribe)
  unsubscribe.mockClear()
  retryFailedMock.mockReset().mockResolvedValue({ success: true })
  retagTodayMock.mockClear()
  getStatusMock.mockReset().mockResolvedValue(statusPayload())
  getTasksMock.mockReset().mockResolvedValue({ success: true, data: { tasks: [], total: 0 } })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('TagQueuePanel — 刷新边界', () => {
  it('默认订阅打标事件、每 30 秒读状态并在卸载时清理', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval')
    const wrapper = mount(TagQueuePanel)
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).toContain('重打今日标签')
    expect(onMock.mock.calls.map(([event]) => event)).toEqual([EVENT_TYPES.TAG_COMPLETED, EVENT_TYPES.TAG_FAILED])
    expect(interval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 30_000)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getStatusMock).toHaveBeenCalledTimes(2)
    expect(getTasksMock).toHaveBeenCalledTimes(1)

    onMock.mock.calls[0]![1]()
    await vi.advanceTimersByTimeAsync(500)
    expect(getStatusMock).toHaveBeenCalledTimes(3)
    expect(getTasksMock).toHaveBeenCalledTimes(2)
    onMock.mock.calls[1]![1]()
    wrapper.unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getStatusMock).toHaveBeenCalledTimes(3)
    expect(getTasksMock).toHaveBeenCalledTimes(2)
  })

  it('首页模式仅首拉、手动刷新与单次重试，不启动定时器或订阅事件', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval')
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false, allowRetagToday: false } })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(interval).not.toHaveBeenCalled()
    expect(onMock).not.toHaveBeenCalled()
    expect(getStatusMock).toHaveBeenCalledTimes(1)
    expect(getTasksMock).toHaveBeenCalledTimes(1)
    expect(retryFailedMock).not.toHaveBeenCalled()
    expect(retagTodayMock).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('重打今日标签')

    await wrapper.get('button[aria-label="刷新队列"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getStatusMock).toHaveBeenCalledTimes(2)
    expect(getTasksMock).toHaveBeenCalledTimes(2)
    const retry = wrapper.findAll('button').find(button => button.text() === '重试失败 (1)')!
    await retry.trigger('click')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(retryFailedMock).toHaveBeenCalledTimes(1)
    expect(getStatusMock).toHaveBeenCalledTimes(3)
    expect(getTasksMock).toHaveBeenCalledTimes(3)
  })

  it('首页模式不把未返回的队列状态当成零计数', async () => {
    getStatusMock.mockResolvedValue({ success: false })
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-completed-today"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-failed-count"]').exists()).toBe(false)
  })
})

describe('TagQueuePanel — 队列计数展示语义（S2 步 7）', () => {
  it('活跃量主展示 = pending+leased（5）；今日完成 = completed_today（20）；失败 1', async () => {
    const wrapper = mount(TagQueuePanel)
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-testid="queue-active-count"]').text()).toContain('5')
    expect(wrapper.find('[data-testid="queue-completed-today"]').text()).toContain('20')
    expect(wrapper.find('[data-testid="queue-completed-today"]').text()).toContain('今日完成')
    expect(wrapper.find('[data-testid="queue-failed-count"]').text()).toContain('1')
  })

  it('旧后端未合入 completed_today（undefined）→ 回退显示累计 completed 并标注「累计」', async () => {
    getStatusMock.mockResolvedValue(statusPayload({ completed_today: undefined }))
    const wrapper = mount(TagQueuePanel)
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-testid="queue-completed-today"]').text()).toContain('35')
    expect(wrapper.find('[data-testid="queue-completed-today"]').text()).toContain('累计')
  })

  it('累计 total 总体进度条停用（不再渲染「总体进度」区块）', async () => {
    const wrapper = mount(TagQueuePanel)
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).not.toContain('总体进度')
  })

  it('V21 变体（空队列）：计数全 0 不报错', async () => {
    getStatusMock.mockResolvedValue(statusPayload({ pending: 0, processing: 0, completed_today: 0, failed: 0, total: 0 }))
    const wrapper = mount(TagQueuePanel)
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-testid="queue-active-count"]').text()).toContain('0')
    expect(wrapper.find('[data-testid="queue-failed-count"]').text()).toContain('0')
  })
})
