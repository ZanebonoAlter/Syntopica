import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import AppSectionHeader from '~/components/ui/AppSectionHeader.vue'

/**
 * EmbeddingQueuePanel 刷新边界测试（首页内嵌 drawer 走 `autoRefresh=false`，红线 8）：
 * - false：不启动面板自带的 5s 状态定时器、不订阅事件流，只首拉一次
 * - true：沿用面板默认（5s 读状态；任务列表不跟着轮询），卸载清掉定时器
 * - 两种模式下首拉、手动刷新、单次「重试失败任务」仍走既有接口
 * 计数语义（打标篇数 vs 向量标签数不相加）归面板侧派生，不在此文件。
 */

const { getStatusMock, getTasksMock, retryFailedMock, streamMock, unsubscribe } = vi.hoisted(() => ({
  getStatusMock: vi.fn(),
  getTasksMock: vi.fn(),
  retryFailedMock: vi.fn(),
  streamMock: vi.fn(),
  unsubscribe: vi.fn(),
}))

vi.mock('~/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useEmbeddingQueueApi: () => ({
    getStatus: getStatusMock,
    getTasks: getTasksMock,
    retryFailed: retryFailedMock,
  }),
}))

// 面板当前不订阅事件流；这里拦住模块调用，将来有人接上推送通道时 autoRefresh=false 会立刻红。
vi.mock('~/composables/useEventStream', () => ({
  useEventStream: () => {
    streamMock()
    return { on: vi.fn(() => unsubscribe), off: vi.fn(), connected: false }
  },
}))

import EmbeddingQueuePanel from './EmbeddingQueuePanel.vue'

// AppSectionHeader 是 Nuxt 自动导入的，vitest 不跑 Nuxt 管线，显式注册才能断言标题。
const globals = { components: { AppSectionHeader } }
const mountPanel = (options: Record<string, unknown> = {}) =>
  mount(EmbeddingQueuePanel, { global: globals, ...options })

function statusPayload(overrides: Record<string, number | undefined> = {}) {
  return {
    success: true,
    data: {
      pending: 4,
      processing: 1,
      completed: 30,
      failed: 2,
      total: 37,
      ...overrides,
    },
  }
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.useFakeTimers()
  streamMock.mockReset()
  unsubscribe.mockClear()
  retryFailedMock.mockReset().mockResolvedValue({ success: true })
  getStatusMock.mockReset().mockResolvedValue(statusPayload())
  getTasksMock.mockReset().mockResolvedValue({ success: true, data: { tasks: [], total: 0 } })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('EmbeddingQueuePanel — 刷新边界', () => {
  it('首页模式（autoRefresh=false）只首拉一次，不启动定时器也不订阅事件流', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval')
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(30_000)

    expect(interval).not.toHaveBeenCalled()
    expect(streamMock).not.toHaveBeenCalled()
    expect(getStatusMock).toHaveBeenCalledTimes(1)
    expect(getTasksMock).toHaveBeenCalledTimes(1)
    expect(retryFailedMock).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Embedding 队列')
  })

  it('默认模式保留 5 秒读状态，任务列表不跟着轮询，卸载后停止', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval')
    const wrapper = mountPanel()
    await vi.advanceTimersByTimeAsync(0)
    expect(getStatusMock).toHaveBeenCalledTimes(1)
    expect(getTasksMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5_000)
    expect(interval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 5_000)
    expect(getStatusMock).toHaveBeenCalledTimes(2)
    expect(getTasksMock).toHaveBeenCalledTimes(1)

    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getStatusMock).toHaveBeenCalledTimes(2)
    expect(getTasksMock).toHaveBeenCalledTimes(1)
  })

  it('首页模式手动刷新与单次「重试失败」仍走既有接口', async () => {
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    await wrapper.get('button[aria-label="刷新队列"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getStatusMock).toHaveBeenCalledTimes(2)
    expect(getTasksMock).toHaveBeenCalledTimes(2)

    const retry = wrapper.findAll('button').find(button => button.text() === '重试失败 (2)')!
    await retry.trigger('click')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(retryFailedMock).toHaveBeenCalledTimes(1)
    expect(getStatusMock).toHaveBeenCalledTimes(3)
    expect(getTasksMock).toHaveBeenCalledTimes(3)
  })

  it('首页模式不宣称「实时追踪」（autoRefresh=false 时不轮询）', async () => {
    // 头部原文案写「实时追踪…」，但首页 drawer 里 autoRefresh=false 并不轮询——面板不能自己说谎。
    const home = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    expect(home.text()).not.toContain('实时追踪')
    expect(home.text()).toContain('手动刷新')

    const settings = mountPanel()
    await vi.advanceTimersByTimeAsync(0)
    expect(settings.text()).toContain('实时追踪')
  })

  it('首页模式不把未返回的队列状态当成零计数', async () => {
    getStatusMock.mockResolvedValue({ success: false })
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('.grid-cols-4').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('总体进度')
    expect(wrapper.find('button[aria-label="刷新队列"]').exists()).toBe(true)
  })
})
