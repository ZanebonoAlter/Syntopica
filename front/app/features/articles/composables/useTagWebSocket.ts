/**
 * 文章处理 WebSocket 连接管理器 — 基于 useEventStream
 *
 * 现有消费者（ArticleContentView）的 API 完全兼容：
 *   onResult(handler), onError(handler), watchArticle(id), clearWatch()
 * 翻译完成 / 失败复用同一条事件流，但暴露独立 Handler 与 pending 身份。
 */

import { useEventStream } from '~/composables/useEventStream'
import { EVENT_TYPES } from '~/utils/eventTypes'
import type { ArticleTag } from '~/types/article'

interface TagCompletedItem {
  slug: string
  label: string
  category: string
  score: number
  icon: string
}

interface TagCompletedMessage {
  type: 'tag_completed'
  article_id: number
  job_id: number
  tags: TagCompletedItem[]
}

interface TagFailedMessage {
  type: 'tag_failed'
  article_id: number
  job_id: number
  error: string
}

interface TranslationCompletedMessage {
  type: 'translation_completed'
  article_id: number
  job_id: number
}

interface TranslationFailedMessage {
  type: 'translation_failed'
  article_id: number
  job_id: number
  error: string
}

type TagResultHandler = (articleId: number, tags: ArticleTag[], jobId: number) => void
type TagErrorHandler = (articleId: number, error: string, jobId: number) => void
type TranslationResultHandler = (articleId: number, jobId: number) => void
type TranslationErrorHandler = (articleId: number, error: string, jobId: number) => void

export function useTagWebSocket() {
  const stream = useEventStream()
  const connected = ref(false)
  const pendingArticleId = ref<number | null>(null)
  const pendingTranslationArticleId = ref<number | null>(null)

  const resultHandlers = ref<TagResultHandler[]>([])
  const errorHandlers = ref<TagErrorHandler[]>([])
  const translationResultHandlers = ref<TranslationResultHandler[]>([])
  const translationErrorHandlers = ref<TranslationErrorHandler[]>([])

  // 订阅 tag_completed
  const unsubResult = stream.on<TagCompletedMessage>(EVENT_TYPES.TAG_COMPLETED, (msg) => {
    const tags: ArticleTag[] = msg.tags.map(t => ({
      slug: t.slug,
      label: t.label,
      category: t.category,
      score: t.score,
      icon: t.icon,
    }))
    for (const handler of resultHandlers.value) {
      handler(msg.article_id, tags, msg.job_id)
    }
    if (pendingArticleId.value === msg.article_id) {
      pendingArticleId.value = null
    }
  })

  // 订阅 tag_failed
  const unsubError = stream.on<TagFailedMessage>(EVENT_TYPES.TAG_FAILED, (msg) => {
    for (const handler of errorHandlers.value) {
      handler(msg.article_id, msg.error, msg.job_id)
    }
    if (pendingArticleId.value === msg.article_id) {
      pendingArticleId.value = null
    }
  })

  // 订阅 translation_completed / translation_failed：与标签共用同一条事件流，
  // 但Handler 与 pending 身份独立，避免翻译完成误清打标等待。
  const unsubTranslationResult = stream.on<TranslationCompletedMessage>(EVENT_TYPES.TRANSLATION_COMPLETED, (msg) => {
    for (const handler of translationResultHandlers.value) {
      handler(msg.article_id, msg.job_id)
    }
    if (pendingTranslationArticleId.value === msg.article_id) {
      pendingTranslationArticleId.value = null
    }
  })

  const unsubTranslationError = stream.on<TranslationFailedMessage>(EVENT_TYPES.TRANSLATION_FAILED, (msg) => {
    for (const handler of translationErrorHandlers.value) {
      handler(msg.article_id, msg.error, msg.job_id)
    }
    if (pendingTranslationArticleId.value === msg.article_id) {
      pendingTranslationArticleId.value = null
    }
  })

  // 连接状态
  watchEffect(() => {
    connected.value = stream.connected
  })

  function onResult(handler: TagResultHandler) {
    resultHandlers.value.push(handler)
  }

  function onError(handler: TagErrorHandler) {
    errorHandlers.value.push(handler)
  }

  function onTranslationResult(handler: TranslationResultHandler) {
    translationResultHandlers.value.push(handler)
  }

  function onTranslationError(handler: TranslationErrorHandler) {
    translationErrorHandlers.value.push(handler)
  }

  function watchArticle(articleId: number) {
    pendingArticleId.value = articleId
  }

  function watchTranslationArticle(articleId: number) {
    pendingTranslationArticleId.value = articleId
  }

  function clearWatch() {
    pendingArticleId.value = null
    pendingTranslationArticleId.value = null
  }

  // 清理
  onUnmounted(() => {
    unsubResult()
    unsubError()
    unsubTranslationResult()
    unsubTranslationError()
  })

  return {
    connected,
    pendingArticleId,
    pendingTranslationArticleId,
    onResult,
    onError,
    onTranslationResult,
    onTranslationError,
    watchArticle,
    watchTranslationArticle,
    clearWatch,
  }
}
