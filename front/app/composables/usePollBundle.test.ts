import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PollSample } from './usePollBundle'

/**
 * usePollBundle 单测（client-poll-budget 契约）：
 * - 单一合并入口：一次 /api/poll 同时分发三类常驻状态
 * - 间隔硬下限：空闲 ≥30s / 近期反馈 ≥15s / 热态 ≥5s
 * - 频次硬顶：任意 60 秒窗口 ≤4 次
 * - 页面隐藏暂停、恢复可见立即对账
 * - 失败保留旧值 + 退避（下限=空闲间隔）
 * - 字段缺失：缺失类保留旧值，其余正常更新
 */

const { getPollBundleMock } = vi.hoisted(() => ({
  getPollBundleMock: vi.fn(),
}))

vi.mock('~/api/poll', () => ({
  usePollApi: () => ({ getPollBundle: getPollBundleMock }),
}))

const { usePollBundle, POLL_BUDGET_MAX_REQUESTS } = await import('./usePollBundle')

function bundleResponse(overrides: {
  executing?: boolean
  withoutTagQueue?: boolean
  unread?: number
} = {}) {
  const data: Record<string, unknown> = {
    schedulers: [{ name: 'auto_refresh', is_executing: overrides.executing ?? false }],
    tag_queue: {
      pending: 1, processing: 2, completed: 10, failed: 0, total: 13, completed_today: 5,
    },
    notifications: { unread: overrides.unread ?? 7 },
  }
  if (overrides.withoutTagQueue) delete data.tag_queue
  return {
    success: true,
    data,
    analysis_paused: false,
    analysis_paused_at: '',
    ai_healthy: true,
    ai_health_routes: [],
  }
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  getPollBundleMock.mockReset().mockResolvedValue(bundleResponse())
})

afterEach(async () => {
  usePollBundle().__resetPollBundleForTest()
  // 冲净 in-flight 的 fire 异步链：stopTimer 只清已排程 timer，已挂起的
  // reconcile promise 恢复后会重新 scheduleNext —— 先 flush 链、再跑完
  // 新排的 timer，避免泄漏到下一个用例（残留链会污染请求计数断言）。
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  // 恢复 document.hidden（happy-dom 原型链上的 getter）
  delete (document as { hidden?: unknown }).hidden
  vi.useRealTimers()
})

describe('usePollBundle — 单一合并入口', () => {
  it('一次 /api/poll 请求同时分发调度器状态、队列计数与未读数', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)

    expect(getPollBundleMock).toHaveBeenCalledTimes(1)
    expect(poll.schedulers.value).toHaveLength(1)
    expect(useState<{ pending: number }>('tag-queue-progress:status').value).toEqual({
      pending: 1,
      processing: 2,
      completedToday: 5,
      failed: 0,
    })
    expect(useState<number>('notifications:unread-count').value).toBe(7)
    expect(useState<boolean>('scheduler:analysis-paused').value).toBe(false)
    expect(useState<boolean>('scheduler:ai-healthy').value).toBe(true)
  })

  it('从同一次轮询传递向量队列最老任务年龄，排空后为 null', async () => {
    const response = (age: number | null) => {
      const bundle = bundleResponse()
      bundle.data.embedding_queue = { pending: age === null ? 0 : 1, oldest_pending_age_seconds: age }
      return bundle
    }
    getPollBundleMock.mockResolvedValue(response(90))
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    const status = useState<{ oldestPendingAgeSeconds?: number | null }>('embedding-queue-progress:status')
    expect(status.value.oldestPendingAgeSeconds).toBe(90)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)

    getPollBundleMock.mockResolvedValue(response(null))
    await poll.reconcileNow()
    expect(status.value.oldestPendingAgeSeconds).toBeNull()
    const ready = useState<boolean>('embedding-queue-progress:ready')
    expect(ready.value).toBe(true)
    const lastStatus = status.value

    getPollBundleMock.mockResolvedValue(bundleResponse())
    await poll.reconcileNow()
    expect(ready.value).toBe(false)
    expect(status.value).toEqual(lastStatus)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
  })

  it('最近入站：有段进数组、缺段归 null、显式空数组照实落 []', async () => {
    const poll = usePollBundle()
    const recent = useState<unknown[] | null>('poll:recent-ingests')
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    // 初始答复（bundleResponse 不带 recent_ingests 段）→ null（不冒泡）
    expect(recent.value).toBeNull()

    const items = [{ id: 9, feed_id: 1, feed_title: '源', title: '文', created_at: '2026-12-16T00:00:00Z' }]
    const withIngests = bundleResponse()
    withIngests.data.recent_ingests = items as never
    getPollBundleMock.mockResolvedValue(withIngests)
    await poll.reconcileNow()
    expect(recent.value).toEqual(items)

    const empty = bundleResponse()
    empty.data.recent_ingests = []
    getPollBundleMock.mockResolvedValue(empty)
    await poll.reconcileNow()
    expect(recent.value).toEqual([])

    getPollBundleMock.mockResolvedValue(bundleResponse())
    await poll.reconcileNow()
    expect(recent.value).toBeNull()
  })

  it('字段缺失：缺失类保留旧值，其余两类正常更新', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)

    getPollBundleMock.mockResolvedValue(bundleResponse({ withoutTagQueue: true, unread: 9 }))
    await poll.reconcileNow()
    await vi.advanceTimersByTimeAsync(0)

    // 队列计数保留旧值；未读数正常更新
    expect(useState<{ pending: number }>('tag-queue-progress:status').value).toEqual({
      pending: 1,
      processing: 2,
      completedToday: 5,
      failed: 0,
    })
    expect(useState<number>('notifications:unread-count').value).toBe(9)
  })
})

describe('usePollBundle — 重叠对账', () => {
  // rework-home-scene-flow-and-art R-1：手动对账撞上在途请求，最终只认较新的状态与计数。
  it.each([
    { oldPaused: true, reverse: false },
    { oldPaused: true, reverse: true },
    { oldPaused: false, reverse: false },
    { oldPaused: false, reverse: true },
  ])('旧暂停=$oldPaused、反序返回=$reverse，最终保留新样本', async ({ oldPaused, reverse }) => {
    const older = Promise.withResolvers<unknown>()
    const newer = Promise.withResolvers<unknown>()
    getPollBundleMock.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const poll = usePollBundle()
    const oldRequest = poll.reconcileNow()
    const newRequest = poll.reconcileNow()
    const sample = useState<PollSample | null>('poll:sample')
    const paused = useState<boolean>('scheduler:analysis-paused')
    const tag = useState<{ completedToday: number }>('tag-queue-progress:status')

    const replyOld = async () => {
      older.resolve({ ...bundleResponse(), analysis_paused: oldPaused, server_time: '2026-12-07T20:00:04+08:00' })
      await oldRequest
    }
    const replyNew = async () => {
      const reply = bundleResponse({ unread: 10 })
      reply.data.tag_queue = { pending: 0, processing: 0, completed_today: 11 }
      newer.resolve({ ...reply, analysis_paused: !oldPaused, server_time: '2026-12-07T20:00:10+08:00' })
      await newRequest
    }

    if (reverse) {
      await replyNew()
      const fresh = sample.value
      await vi.advanceTimersByTimeAsync(6_000)
      await replyOld()
      expect(sample.value).toBe(fresh)
    } else {
      await replyOld()
      expect(paused.value).toBe(oldPaused)
      expect(tag.value.completedToday).toBe(5)
      await vi.advanceTimersByTimeAsync(6_000)
      await replyNew()
    }

    expect(paused.value).toBe(!oldPaused)
    expect(tag.value.completedToday).toBe(11)
    expect(useState<string>('poll:server-time').value).toBe('2026-12-07T20:00:10+08:00')
    expect(useState<number>('tag-queue-progress:last').value).toBe(sample.value?.receivedAt)
    expect(useState<number>('notifications:unread-count').value).toBe(10)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
  })

  it('迟到答复的最近入站被淘汰：只认较新请求的条目', async () => {
    const older = Promise.withResolvers<unknown>()
    const newer = Promise.withResolvers<unknown>()
    getPollBundleMock.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const poll = usePollBundle()
    const oldRequest = poll.reconcileNow()
    const newRequest = poll.reconcileNow()
    const recent = useState<unknown[] | null>('poll:recent-ingests')
    const fresh = [{ id: 2, feed_id: 2, feed_title: '新', title: '新文', created_at: '2026-12-16T00:00:02Z' }]
    const stale = [{ id: 1, feed_id: 1, feed_title: '旧', title: '旧文', created_at: '2026-12-16T00:00:00Z' }]

    const replyNew = async () => {
      const reply = bundleResponse()
      reply.data.recent_ingests = fresh as never
      newer.resolve(reply)
      await newRequest
    }
    const replyOld = async () => {
      const reply = bundleResponse()
      reply.data.recent_ingests = stale as never
      older.resolve(reply)
      await oldRequest
    }

    await replyNew()
    expect(recent.value).toEqual(fresh)
    await vi.advanceTimersByTimeAsync(6_000)
    await replyOld()
    expect(recent.value).toEqual(fresh)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
  })

  it.each([false, true])('旧请求失败（reject=%s）不清除新成功样本或触发退避', async (rejects) => {
    const older = Promise.withResolvers<unknown>()
    getPollBundleMock.mockReturnValueOnce(older.promise)
    const poll = usePollBundle()
    poll.ensureStarted()
    await poll.reconcileNow()
    const sample = useState<PollSample | null>('poll:sample')
    const fresh = sample.value
    expect(fresh).not.toBeNull()

    if (rejects) older.reject(new Error('旧请求失败'))
    else older.resolve({ success: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(sample.value).toBe(fresh)
    expect(poll.failed.value).toBe(false)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
  })
})

describe('usePollBundle — 间隔下限与频次预算', () => {
  it('空闲态相邻两次对账间隔 ≥ 30 秒', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(29_999)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
  })

  it('热态（调度器执行中）间隔 ≥ 5s；执行结束后回到 ≥ 30s', async () => {
    getPollBundleMock.mockResolvedValue(bundleResponse({ executing: true }))
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)

    await vi.advanceTimersByTimeAsync(4_999)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)

    // 执行结束 → 回到空闲档（30s 后才下一次）
    getPollBundleMock.mockResolvedValue(bundleResponse({ executing: false }))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
  })

  it('近期触发反馈进入 ≥ 15s 档（20s 反馈窗口内）', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)

    // 模拟触发动作写反馈时间戳后立即对账（同 triggerScheduler → reconcileNow）
    useState<number>('poll:last-feedback').value = Date.now()
    await poll.reconcileNow()

    await vi.advanceTimersByTimeAsync(14_999)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
  })

  it(`单页频次上限：热态驱动下 60 秒窗口内 ≤ ${POLL_BUDGET_MAX_REQUESTS} 次`, async () => {
    getPollBundleMock.mockResolvedValue(bundleResponse({ executing: true }))
    const poll = usePollBundle()
    poll.ensureStarted()
    // 热态 5s 基线会被预算硬顶：60 秒窗口内最多 4 次
    await vi.advanceTimersByTimeAsync(60_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(4)
    // 窗口滑出后恢复放行
    await vi.advanceTimersByTimeAsync(200)
    expect(getPollBundleMock).toHaveBeenCalledTimes(5)
  })
})

describe('usePollBundle — 页面可见性', () => {
  it('后台标签页 10 分钟 0 请求；恢复可见立即对账 1 次', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)
    getPollBundleMock.mockClear()

    setHidden(true)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(getPollBundleMock).not.toHaveBeenCalled()

    setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(1)
  })
})

describe('usePollBundle — 失败退避与旧值保留', () => {
  it('最近一次对账是否失败落 `poll:failed`：失败置 true、成功即清；不改节拍、不动旧值', async () => {
    const poll = usePollBundle()
    const failed = useState<boolean>('poll:failed')
    expect(failed.value).toBe(false)
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    expect(failed.value).toBe(false)

    getPollBundleMock.mockRejectedValue(new Error('down'))
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(failed.value).toBe(true)
    expect(useState<number>('notifications:unread-count').value).toBe(7)

    // success=false 同样算失败，不清标
    getPollBundleMock.mockResolvedValue({ ...bundleResponse(), success: false, data: null })
    await vi.advanceTimersByTimeAsync(60_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
    expect(failed.value).toBe(true)

    // 恢复成功即清（节拍仍按退避走：2 次失败 → 120s 后才第 4 次）
    getPollBundleMock.mockResolvedValue(bundleResponse())
    await vi.advanceTimersByTimeAsync(90_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(4)
    expect(failed.value).toBe(false)
  })
  it('对账失败保留旧值；下次对账间隔不小于空闲下限（连续失败指数退避）', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)
    expect(poll.schedulers.value).toHaveLength(1)

    // 第 2 次对账失败：旧值保留、不转错误态
    getPollBundleMock.mockRejectedValue(new Error('network down'))
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
    expect(poll.schedulers.value).toHaveLength(1)
    expect(useState<number>('notifications:unread-count').value).toBe(7)

    // 退避：连续 1 次失败 → 下一次间隔 = 2×30s = 60s（≥ 空闲下限）
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
  })

  it('失败后恢复成功：退避计数清零、回到空闲间隔', async () => {
    const poll = usePollBundle()
    poll.ensureStarted()
    await vi.advanceTimersByTimeAsync(0)

    getPollBundleMock.mockRejectedValueOnce(new Error('down'))
    await vi.advanceTimersByTimeAsync(30_000)
    // 第 3 次恢复成功（60s 退避后）
    await vi.advanceTimersByTimeAsync(60_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(3)
    expect(poll.schedulers.value).toHaveLength(1)

    // 恢复后回到空闲 30s 档
    await vi.advanceTimersByTimeAsync(30_000)
    expect(getPollBundleMock).toHaveBeenCalledTimes(4)
  })
})
