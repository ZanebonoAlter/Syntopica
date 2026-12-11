import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, watchEffect } from 'vue'
import { mount } from '@vue/test-utils'

/**
 * useTagWebSocket — 翻译事件订阅（add-feed-auto-translate review R-1 前端部分）。
 *
 * 该 composable 依赖 Nuxt 自动导入的 watchEffect，单测环境不是 Nuxt 管线，
 * 这里把它补到全局；事件流整块 mock 成可手动触发的 handler 表——
 * 断言只锁契约：订阅哪两个事件、转发时是否带 `article_id`（及失败文案 / job_id）。
 */
const { streamHandlers, onMock } = vi.hoisted(() => {
  const streamHandlers = new Map<string, (data: unknown) => void>()
  const onMock = vi.fn((type: string, handler: (data: unknown) => void) => {
    streamHandlers.set(type, handler)
    return () => { streamHandlers.delete(type) }
  })
  return { streamHandlers, onMock }
})

vi.mock('~/composables/useEventStream', () => ({
  useEventStream: () => ({ on: onMock, off: vi.fn(), connected: true }),
}))

vi.stubGlobal('watchEffect', watchEffect)

import { useTagWebSocket } from './useTagWebSocket'

function mountTagWebSocket() {
  let ws!: ReturnType<typeof useTagWebSocket>
  const Harness = defineComponent({
    setup() {
      ws = useTagWebSocket()
      return () => h('div')
    },
  })
  mount(Harness)
  return ws
}

beforeEach(() => {
  streamHandlers.clear()
})

describe('useTagWebSocket — 翻译事件订阅', () => {
  it('translation_completed 到达时通知完成 handler，并带上 article_id / job_id', () => {
    const ws = mountTagWebSocket()
    const handler = vi.fn()
    ws.onTranslationResult(handler)
    ws.watchTranslationArticle(7)

    streamHandlers.get('translation_completed')!({ type: 'translation_completed', article_id: 7, job_id: 42 })

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(7, 42)
    expect(ws.pendingTranslationArticleId.value).toBeNull()
  })

  it('translation_failed 到达时通知失败 handler，并带上 article_id 与错误文案', () => {
    const ws = mountTagWebSocket()
    const handler = vi.fn()
    ws.onTranslationError(handler)
    ws.watchTranslationArticle(7)

    streamHandlers.get('translation_failed')!({ type: 'translation_failed', article_id: 7, job_id: 43, error: '模型返回超时' })

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(7, '模型返回超时', 43)
    expect(ws.pendingTranslationArticleId.value).toBeNull()
  })
})
