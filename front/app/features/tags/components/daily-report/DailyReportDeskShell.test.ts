import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DailyReportDeskShell from './DailyReportDeskShell.vue'

const router = { push: vi.fn(), replace: vi.fn() }
const getBoards = vi.fn()
const { getArticle, updateArticle, notifyError, notifyWarn } = vi.hoisted(() => ({
  getArticle: vi.fn(),
  updateArticle: vi.fn(),
  notifyError: vi.fn(),
  notifyWarn: vi.fn(),
}))

vi.mock('vue-router', () => ({
  useRouter: () => router,
}))

vi.mock('~/api/semanticBoards', () => ({
  useSemanticBoardsApi: () => ({ getBoards }),
}))
vi.mock('~/api/articles', () => ({
  useArticlesApi: () => ({ getArticle, updateArticle }),
}))
vi.mock('~/composables/useNotify', () => ({
  useNotify: () => ({ success: vi.fn(), error: notifyError, warn: notifyWarn }),
}))
vi.mock('../ArticlePreviewModal.vue', () => ({
  default: {
    name: 'ArticlePreviewModal',
    props: ['visible', 'selectedPreviewArticle', 'loadingPreviewArticle', 'relatedContext'],
    emits: ['close', 'favorite', 'article-update', 'navigate'],
    template: '<div data-testid="article-preview-stub" />',
  },
}))

const readerStub = {
  name: 'DailyReportReader',
  props: ['boardId', 'boardTitle', 'boards', 'initialDate', 'initialAnnotationId', 'initialClusterId', 'initialLegacyStory', 'mode'],
  emits: ['close', 'selectDate', 'openLane', 'openArticle', 'selectBoard', 'openTodayBoard'],
  template: '<div data-testid="reader-stub" />',
}

const previewStub = {
  name: 'ArticlePreviewModal',
  props: ['visible', 'selectedPreviewArticle', 'loadingPreviewArticle', 'relatedContext'],
  emits: ['close', 'favorite', 'article-update', 'navigate'],
  template: '<div data-testid="article-preview-stub" />',
}

function mountShell(embedded = false) {
  return mount(DailyReportDeskShell, {
    props: { boardId: 1974, date: '2026-10-23', embedded },
    global: {
      stubs: { DailyReportReader: readerStub },
    },
  })
}

/** 线索点击直达预览（daily-report-lead-direct-preview）：
 * reader emit openArticle(id) → shell getArticle → 弹窗直接打开（无抽屉中转层） */
async function openPreviewWith(wrapper: ReturnType<typeof mountShell>, favorite = false) {
  getArticle.mockResolvedValue({ success: true, data: leadArticle(favorite) })
  wrapper.findComponent(readerStub).vm.$emit('openArticle', 158497)
  await flushPromises()
}

function leadArticle(favorite = false) {
  return {
    id: 158497,
    feed_id: 1,
    title: '一篇文章',
    link: 'https://example.com/a',
    pub_date: '2026-10-28T10:00:00+08:00',
    created_at: '2026-10-28T10:00:00+08:00',
    read: false,
    favorite,
  }
}

describe('DailyReportDeskShell — 内嵌日报导航', () => {
  it('换板、换日（含早一期和晚一期）与打开今日只发出目标，不碰路由', async () => {
    getBoards.mockResolvedValue({ success: true, data: { items: [] } })
    const navigateTo = vi.fn()
    vi.stubGlobal('navigateTo', navigateTo)
    const wrapper = mountShell(true)
    try {
      const reader = wrapper.findComponent(readerStub)
      reader.vm.$emit('selectBoard', 1975)
      reader.vm.$emit('selectDate', '2026-10-20')
      reader.vm.$emit('selectDate', '2026-10-22')
      reader.vm.$emit('selectDate', '2026-10-24')
      reader.vm.$emit('openTodayBoard', { boardId: 1976, date: '2026-10-25' })
      expect(wrapper.emitted('navigate')).toEqual([
        [{ boardId: 1975, date: '2026-10-23' }],
        [{ boardId: 1974, date: '2026-10-20' }],
        [{ boardId: 1974, date: '2026-10-22' }],
        [{ boardId: 1974, date: '2026-10-24' }],
        [{ boardId: 1976, date: '2026-10-25' }],
      ])
      expect(router.push).not.toHaveBeenCalled()
      expect(router.replace).not.toHaveBeenCalled()
      expect(navigateTo).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })
})

describe('DailyReportDeskShell — 线索文章直达站内阅读预览（daily-report-lead-direct-preview）', () => {
  beforeEach(() => {
    router.push.mockClear()
    router.replace.mockClear()
    getArticle.mockReset().mockResolvedValue({ success: true, data: leadArticle() })
    updateArticle.mockReset().mockResolvedValue({ success: true, data: {} })
    notifyError.mockReset()
    notifyWarn.mockReset()
    getBoards.mockReset().mockResolvedValue({
      success: true,
      data: { items: [{ id: 1974, label: '中东' }], total: 1 },
    })
  })

  it('点线索文章：直达预览弹窗并填充文章（无中间抽屉层）', async () => {
    const wrapper = mountShell()
    await flushPromises()

    // 直达性锚：openArticle 直接使弹窗可见即为「无抽屉中转」——旧链路必须经抽屉 emit open-article 才会开
    await openPreviewWith(wrapper)

    expect(wrapper.findComponent(previewStub).props('visible')).toBe(true)
    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toMatchObject({ id: '158497', favorite: false })
    expect(wrapper.findComponent(previewStub).props('loadingPreviewArticle')).toBe(false)
  })

  it('详情加载中：弹窗先开并呈现加载态，返回后替换为文章', async () => {
    const wrapper = mountShell()
    await flushPromises()

    let resolveFetch!: (value: { success: boolean, data: unknown }) => void
    getArticle.mockReturnValue(new Promise(resolve => { resolveFetch = resolve }))
    wrapper.findComponent(readerStub).vm.$emit('openArticle', 158497)
    await flushPromises()

    expect(wrapper.findComponent(previewStub).props('visible')).toBe(true)
    expect(wrapper.findComponent(previewStub).props('loadingPreviewArticle')).toBe(true)
    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toBeNull()

    resolveFetch({ success: true, data: leadArticle() })
    await flushPromises()

    expect(wrapper.findComponent(previewStub).props('loadingPreviewArticle')).toBe(false)
    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toMatchObject({ id: '158497' })
  })

  it('详情加载失败：可见提示且不留空白弹窗', async () => {
    getArticle.mockResolvedValue({ success: false, error: '加载失败' })
    const wrapper = mountShell()
    await flushPromises()

    wrapper.findComponent(readerStub).vm.$emit('openArticle', 158497)
    await flushPromises()

    expect(wrapper.findComponent(previewStub).props('visible')).toBe(false)
    expect(notifyWarn).toHaveBeenCalledWith('文章加载失败，请稍后重试')
  })

  // ── review R-1：chip 点击带相关度上下文，弹窗内多一行阅读上下文 ──
  it('数字入参（普通文章行）：relatedContext 为 null，弹窗不多渲染一行', async () => {
    const wrapper = mountShell()
    await flushPromises()

    await openPreviewWith(wrapper)
    expect(wrapper.findComponent(previewStub).props('relatedContext')).toBeNull()
  })

  it('对象入参（相关线索 chip）：上下文透传给预览弹窗，关闭后清空', async () => {
    const wrapper = mountShell()
    await flushPromises()

    wrapper.findComponent(readerStub).vm.$emit('openArticle', {
      articleId: 158497,
      score: 0.89,
      level: 'strong',
      periodDate: '2026-11-02',
    })
    await flushPromises()

    expect(getArticle).toHaveBeenCalledWith(158497)
    expect(wrapper.findComponent(previewStub).props('visible')).toBe(true)
    expect(wrapper.findComponent(previewStub).props('relatedContext')).toEqual({
      score: 0.89,
      level: 'strong',
      periodDate: '2026-11-02',
    })

    wrapper.findComponent(previewStub).vm.$emit('close')
    await flushPromises()
    expect(wrapper.findComponent(previewStub).props('visible')).toBe(false)
    expect(wrapper.findComponent(previewStub).props('relatedContext')).toBeNull()
  })
})

describe('DailyReportDeskShell — 站内阅读预览的状态同步（2026-10-28 用户反馈修复，契约继承）', () => {
  beforeEach(() => {
    router.push.mockClear()
    router.replace.mockClear()
    getArticle.mockReset().mockResolvedValue({ success: true, data: leadArticle() })
    updateArticle.mockReset().mockResolvedValue({ success: true, data: {} })
    notifyError.mockReset()
    notifyWarn.mockReset()
    getBoards.mockReset().mockResolvedValue({
      success: true,
      data: { items: [{ id: 1974, label: '中东' }], total: 1 },
    })
  })

  it('点收藏：立即翻转并落库（不再是空实现无响应）', async () => {
    const wrapper = mountShell()
    await openPreviewWith(wrapper)

    wrapper.findComponent(previewStub).vm.$emit('favorite', '158497')
    await flushPromises()

    expect(updateArticle).toHaveBeenCalledWith(158497, { favorite: true })
    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toMatchObject({ id: '158497', favorite: true })
    expect(notifyError).not.toHaveBeenCalled()
  })

  it('收藏失败：回滚到点击前状态并提示', async () => {
    updateArticle.mockResolvedValue({ success: false, error: '写入失败' })
    const wrapper = mountShell()
    await openPreviewWith(wrapper)

    wrapper.findComponent(previewStub).vm.$emit('favorite', '158497')
    await flushPromises()

    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toMatchObject({ favorite: false })
    expect(notifyError).toHaveBeenCalledWith('写入失败')
  })

  it('预览内文章状态更新回流到当前文章', async () => {
    const wrapper = mountShell()
    await openPreviewWith(wrapper)

    wrapper.findComponent(previewStub).vm.$emit('article-update', '158497', { read: true })
    await flushPromises()

    expect(wrapper.findComponent(previewStub).props('selectedPreviewArticle')).toMatchObject({ id: '158497', read: true })
  })

})
