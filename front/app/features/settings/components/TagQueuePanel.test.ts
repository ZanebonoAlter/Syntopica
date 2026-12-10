import { readFileSync } from 'node:fs'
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

/**
 * 首页抽屉空态（rework-glass-panel-visual / home-pipeline-map「面板空态降级不填 0」）：
 * 真空库与「筛选后为空」是两种态。两种态下三数卡与「重试失败 (N)」都随态降级——不显示读数、不填 0；
 * 筛选 chip 本身不带计数，保留作切筛选的导航。
 */
describe('TagQueuePanel — 首页抽屉空态：读数随态降级', () => {
  type PanelWrapper = ReturnType<typeof mount>
  const buttons = (wrapper: PanelWrapper) => wrapper.findAll('button')
  const hasButton = (wrapper: PanelWrapper, text: string) => buttons(wrapper).some(button => button.text() === text)

  it('真空库（无筛选、一条任务都没有）：三数卡、筛选 chip、「重试失败」全收起，只留空因', async () => {
    getStatusMock.mockResolvedValue(statusPayload({ pending: 0, processing: 0, completed: 0, completed_today: 0, failed: 0, total: 0 }))
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-completed-today"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-failed-count"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('没有打标任务入队')
    expect(wrapper.text()).not.toContain('没有符合当前筛选')
    expect(hasButton(wrapper, '看全部')).toBe(false)
    expect(hasButton(wrapper, '已完成')).toBe(false)
  })

  it('筛选后为空：三数卡与「重试失败 (N)」随态降级，只留筛选空因与「看全部」', async () => {
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(true)
    expect(hasButton(wrapper, '重试失败 (1)')).toBe(true)

    await buttons(wrapper).find(button => button.text() === '已完成')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getTasksMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'completed' }))
    expect(wrapper.text()).toContain('没有符合当前筛选的打标任务')
    expect(wrapper.text()).not.toContain('没有打标任务入队')
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-completed-today"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-failed-count"]').exists()).toBe(false)
    expect(hasButton(wrapper, '重试失败 (1)')).toBe(false)
    expect(hasButton(wrapper, '失败')).toBe(true)

    await buttons(wrapper).find(button => button.text() === '看全部')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(getTasksMock).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined }))
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(true)
    expect(hasButton(wrapper, '重试失败 (1)')).toBe(true)
  })

  it('在两个空筛选之间切换时，只展示列表骨架，不闪出读数或空因（R-17）', async () => {
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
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
    expect(wrapper.text()).not.toContain('没有打标任务入队')
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
    expect(hasButton(wrapper, '重试失败 (1)')).toBe(false)

    await vi.advanceTimersByTimeAsync(10)
    expect(wrapper.text()).toContain('没有符合当前筛选')
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
  })

  it.each([true, false])('筛选末页刷空后只重取一次首页（首页还有任务：%s，R-19）', async (hasTasks) => {
    const row = { id: 1, article_title: '仍在队列', status: 'completed' }
    const page = { success: true, data: { tasks: [row], total: 21 } }
    getTasksMock.mockResolvedValue(page)
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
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
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
    await vi.advanceTimersByTimeAsync(0)
    await buttons(wrapper).find(button => button.text() === '失败')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.text()).toContain('没有符合当前筛选的打标任务')

    getStatusMock.mockResolvedValue(statusPayload({ pending: 0, processing: 0, completed: 0, failed: 0, total: 0 }))
    await wrapper.get('button[aria-label="刷新队列"]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.text()).toContain('没有打标任务入队')
    expect(wrapper.text()).not.toContain('没有符合当前筛选的打标任务')
    expect(hasButton(wrapper, '看全部')).toBe(false)
    expect(hasButton(wrapper, '失败')).toBe(false)
    expect(wrapper.find('[data-testid="queue-active-count"]').exists()).toBe(false)
  })
})

describe('TagQueuePanel — 面板内次级按钮底色（R-24）', () => {
  /** scoped 样式里声明了 --ui-bg 的规则：只允许「次级按钮」这一条，不许上移到面板根波及主按钮与 ghost 按钮。 */
  function reboundRules(prop = '--ui-bg') {
    const sheet = document.createElement('style')
    sheet.textContent = readFileSync('app/features/settings/components/TagQueuePanel.vue', 'utf8').match(/<style scoped>([\s\S]+)<\/style>/)?.[1] ?? ''
    document.head.append(sheet)
    const rules = Array.from(sheet.sheet!.cssRules)
      .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.getPropertyValue(prop) !== '')
    sheet.remove()
    return rules
  }

  it('次级按钮与分页把底色变量重绑到面板冷白 token，ghost 按钮不在作用域内', async () => {
    getStatusMock.mockRejectedValue(new Error('统计读取失败'))
    getTasksMock.mockResolvedValue({ success: true, data: { tasks: [{ id: 1, article_title: '仍在队列', status: 'completed' }], total: 21 } })
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false } })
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
    const wrapper = mount(TagQueuePanel, { props: { autoRefresh: false, allowRetagToday: false } })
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
