import { readFileSync } from 'node:fs'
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

/**
 * 首页抽屉空态（rework-glass-panel-visual / home-pipeline-map「面板空态降级不填 0」）：
 * 真空库与「筛选后为空」是两种态。两种态下计数卡、总体进度与「重试失败 (N)」都随态降级——不显示读数、不填 0；
 * 筛选 chip 本身不带计数，保留作切筛选的导航。
 */
describe('EmbeddingQueuePanel — 首页抽屉空态：读数随态降级', () => {
  type PanelWrapper = ReturnType<typeof mount>
  const buttons = (wrapper: PanelWrapper) => wrapper.findAll('button')
  const hasButton = (wrapper: PanelWrapper, text: string) => buttons(wrapper).some(button => button.text() === text)

  it('真空库（无筛选、一条任务都没有）：计数卡、筛选 chip、「重试失败」全收起，只留空因', async () => {
    getStatusMock.mockResolvedValue(statusPayload({ pending: 0, processing: 0, completed: 0, failed: 0, total: 0 }))
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('.grid-cols-3').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('总体进度')
    expect(wrapper.text()).toContain('没有向量任务入队')
    expect(wrapper.text()).not.toContain('没有符合当前筛选')
    expect(hasButton(wrapper, '看全部')).toBe(false)
    expect(hasButton(wrapper, '已完成')).toBe(false)
  })

  it('筛选后为空：计数卡、总体进度与「重试失败 (N)」随态降级，只留筛选空因与「看全部」', async () => {
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('.grid-cols-3').exists()).toBe(true)
    expect(wrapper.text()).toContain('总体进度')
    expect(hasButton(wrapper, '重试失败 (2)')).toBe(true)

    await buttons(wrapper).find(button => button.text() === '已完成')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getTasksMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'completed' }))
    expect(wrapper.text()).toContain('没有符合当前筛选的向量任务')
    expect(wrapper.text()).not.toContain('没有向量任务入队')
    expect(wrapper.find('.grid-cols-3').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('总体进度')
    expect(hasButton(wrapper, '重试失败 (2)')).toBe(false)
    expect(hasButton(wrapper, '失败')).toBe(true)

    await buttons(wrapper).find(button => button.text() === '看全部')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getTasksMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined }))
    expect(wrapper.find('.grid-cols-3').exists()).toBe(true)
    expect(hasButton(wrapper, '重试失败 (2)')).toBe(true)
  })

  it('在两个空筛选之间切换时，只展示列表骨架，不闪出读数或空因（R-17）', async () => {
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    await buttons(wrapper).find(button => button.text() === '已完成')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).toContain('没有符合当前筛选')

    getTasksMock.mockImplementationOnce(() => new Promise(resolve => {
      setTimeout(() => resolve({ success: true, data: { tasks: [], total: 0 } }), 10)
    }))
    await buttons(wrapper).find(button => button.text() === '失败')!.trigger('click')
    expect(wrapper.find('[aria-label="正在读取任务列表"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('没有符合当前筛选')
    expect(wrapper.text()).not.toContain('没有向量任务入队')
    expect(wrapper.find('.grid-cols-3').exists()).toBe(false)
    expect(hasButton(wrapper, '重试失败 (2)')).toBe(false)
    expect(wrapper.text()).not.toContain('总体进度')

    await vi.advanceTimersByTimeAsync(10)
    expect(wrapper.text()).toContain('没有符合当前筛选')
    expect(wrapper.find('.grid-cols-3').exists()).toBe(false)
  })

  it.each([true, false])('筛选末页刷空后只重取一次首页（首页还有任务：%s，R-19）', async (hasTasks) => {
    const row = { id: 1, tag: { label: '仍在队列' }, status: 'completed' }
    const page = { success: true, data: { tasks: [row], total: 21 } }
    getTasksMock.mockResolvedValue(page)
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    await buttons(wrapper).find(button => button.text() === '已完成')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await wrapper.get('[data-testid="pagination-next"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.get('[data-testid="pagination-info"]').text()).toContain('第 2 / 2 页')

    const callsBeforeRefresh = getTasksMock.mock.calls.length
    getTasksMock
      .mockResolvedValueOnce({ success: true, data: { tasks: [], total: hasTasks ? 21 : 0 } })
      .mockResolvedValueOnce(hasTasks ? page : { success: true, data: { tasks: [], total: 0 } })
    await wrapper.get('button[aria-label="刷新队列"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(getTasksMock.mock.calls.slice(callsBeforeRefresh)).toEqual([
      [{ status: 'completed', limit: 20, offset: 20 }],
      [{ status: 'completed', limit: 20, offset: 0 }],
    ])
    if (hasTasks) {
      expect(wrapper.get('[data-testid="pagination-info"]').text()).toContain('第 1 / 2 页')
      expect(wrapper.text()).toContain('仍在队列')
      expect(wrapper.text()).not.toContain('没有符合当前筛选')
    } else {
      expect(wrapper.text()).toContain('没有符合当前筛选')
      await buttons(wrapper).find(button => button.text() === '看全部')!.trigger('click')
      await vi.advanceTimersByTimeAsync(0)
      expect(getTasksMock).toHaveBeenLastCalledWith({ status: undefined, limit: 20, offset: 0 })
      expect(wrapper.get('[data-testid="pagination-info"]').text()).toContain('第 1 / 2 页')
    }
  })

  it('带着筛选撞上真空库（刷新后队列一条不剩）：按真空库给空因，不给「看全部」也不给读数', async () => {
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    await buttons(wrapper).find(button => button.text() === '失败')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).toContain('没有符合当前筛选的向量任务')

    getStatusMock.mockResolvedValue(statusPayload({ pending: 0, processing: 0, completed: 0, failed: 0, total: 0 }))
    await wrapper.get('button[aria-label="刷新队列"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.text()).toContain('没有向量任务入队')
    expect(wrapper.text()).not.toContain('没有符合当前筛选的向量任务')
    expect(hasButton(wrapper, '看全部')).toBe(false)
    expect(hasButton(wrapper, '失败')).toBe(false)
    expect(wrapper.find('.grid-cols-3').exists()).toBe(false)
  })
})

describe('EmbeddingQueuePanel — 面板内次级按钮底色（R-24）', () => {
  /** scoped 样式里声明了 --ui-bg 的规则：只允许「次级按钮」这一条，不许上移到面板根波及主按钮与 ghost 按钮。 */
  function reboundRules(prop = '--ui-bg') {
    const sheet = document.createElement('style')
    sheet.textContent = readFileSync('app/features/ai/components/EmbeddingQueuePanel.vue', 'utf8').match(/<style scoped>([\s\S]+)<\/style>/)?.[1] ?? ''
    document.head.append(sheet)
    const rules = Array.from(sheet.sheet!.cssRules)
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue(prop) !== '')
    sheet.remove()
    return rules
  }

  it('次级按钮与分页把底色变量重绑到面板冷白 token，ghost 按钮不在作用域内', async () => {
    getStatusMock.mockRejectedValue(new Error('统计读取失败'))
    getTasksMock.mockResolvedValue({ success: true, data: { tasks: [{ id: 1, tag: { label: '仍在队列' }, status: 'completed' }], total: 21 } })
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.findAll('button.queue-panel__secondary').map(button => button.text())).toEqual(['重试'])
    // 分页按钮由 AppPagination 渲染：作用域挂在 nav 上往下继承
    for (const id of ['pagination-prev', 'pagination-next']) {
      expect(wrapper.get(`[data-testid="${id}"]`).element.closest('.queue-panel__secondary')).not.toBeNull()
    }
    expect(wrapper.get('button[aria-label="刷新队列"]').element.closest('.queue-panel__secondary')).toBeNull()
    expect(wrapper.findAll('button').find(button => button.text() === '全部')!.element.closest('.queue-panel__secondary')).toBeNull()

    const rebound = reboundRules()
    expect(rebound.map(rule => rule.selectorText)).toEqual(['.queue-panel__secondary'])
    expect(rebound[0]!.style.getPropertyValue('--ui-bg')).toBe('var(--panel-paper)')
    expect(rebound[0]!.style.getPropertyValue('--ui-bg-elevated')).toBe('var(--glass-card)')
  })

  it('ghost 刷新按钮与未选中筛选 chip 只把 --ui-bg-elevated 重绑到面板冷白（R-25）', async () => {
    const wrapper = mountPanel({ props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.get('button[aria-label="刷新队列"]').classes()).toContain('queue-panel__ghost')
    const chips = wrapper.findAll('button.rounded-full')
    expect(chips.length).toBeGreaterThan(1)
    for (const chip of chips) {
      expect(chip.classes().includes('queue-panel__ghost')).toBe(chip.attributes('data-variant') === 'ghost')
    }

    const ghost = reboundRules('--ui-bg-elevated')
    expect(ghost.map(rule => rule.selectorText)).toEqual(['.queue-panel__secondary', '.queue-panel__ghost'])
    expect(ghost[1]!.style.getPropertyValue('--ui-bg-elevated')).toBe('var(--glass-card)')
    expect(ghost[1]!.style.getPropertyValue('--ui-bg')).toBe('')
  })
})
