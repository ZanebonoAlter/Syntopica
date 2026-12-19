import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h, nextTick } from 'vue'

import { __mediaQueryClient } from '~/composables/useMediaQuery'
import { useTheme } from '~/composables/useTheme'
import type { Article } from '~/types'
import AppButton from '~/components/ui/AppButton.vue'
import HomeControlBar from '~/features/home/components/HomeControlBar.vue'
import HomeReadingLayer from '~/features/home/components/HomeReadingLayer.vue'
import FeedLayoutShell from './FeedLayoutShell.vue'

/**
 * FeedLayoutShell 窄屏集成测试（mobile-viewport-stage1 任务 2.3/3.1/3.2）
 *
 * 环境限制（与 NotificationPanel.test.ts 头注释同款先例）：
 * 本机 happy-dom@20.8.4 + VTU@2.4.6 下 wrapper.emitted() 记录失效——
 * 交互断言一律用「handler spy（store/api stub 调用）+ DOM 断言」替代。
 *
 * mock 策略：三个 Shell 子组件（Header/Sidebar/ArticleListPanel）以轻桩替换——
 * 列表桩渲染可点击文章按钮 + 虚拟列表滚动容器 div 并经滚动桥注册（真实
 * ArticleListPanelView 的注册逻辑同构）；AppSidebarView 桩渲染抽屉内点选按钮。
 * 断点用可控 matchMedia 桩驱动（useMediaQuery.test.ts 同款做法）。
 *
 * 宽屏零变化红线用例：宽屏路径不渲染抽屉/返回条、不进阅读态。
 */

const articlesPublic = vi.hoisted(() => ({
  mocks: null as null | {
    state: { articles: Article[]; hasMore: boolean; total: number; loading: boolean }
    fetchFirstPage: ReturnType<typeof vi.fn>
    loadMore: ReturnType<typeof vi.fn>
    updateArticle: ReturnType<typeof vi.fn>
  },
}))

/** 「全部已读」被拦下时的提示落点：断言「键盘触发只提示、不发全站标记」用（R-15） */
const notifyStub = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => notifyStub }))
vi.mock('~/composables/useTheme', async () => {
  const { ref } = await import('vue')
  const isDark = ref(false)
  return { useTheme: () => ({ isDark, toggleTheme: () => { isDark.value = !isDark.value } }) }
})

vi.mock('~/features/articles/public', async () => {
  const { defineComponent, h, reactive } = await import('vue')
  const state = reactive({
    articles: [] as Article[],
    hasMore: false,
    total: 0,
    loading: false,
  })
  const mocks = {
    state,
    fetchFirstPage: vi.fn(async () => {}),
    loadMore: vi.fn(async () => {}),
    updateArticle: vi.fn(),
  }
  articlesPublic.mocks = mocks
  const stub = defineComponent({
    name: 'Stub',
    props: { article: { type: null, default: null } },
    setup(props: { article?: { title?: string } | null }) {
      return () => h('div', { 'data-testid': 'article-content' }, props.article?.title ?? 'empty')
    },
  })
  return {
    useArticlePagination: () => mocks,
    ArticleContentView: stub,
    ArticleCardView: stub,
    RowStatusPopover: stub,
    getArticlePipelineState: () => null,
    getPipelineStateMeta: () => ({ label: '', tone: 'neutral' }),
  }
})

vi.mock('~/features/shell/components/AppHeaderShell.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'AppHeaderShellStub',
      emits: ['openDrawer', 'toggleSidebar', 'refresh', 'markAllRead', 'settings', 'closeRefreshMessage'],
      setup(_props, { emit }) {
        return () => [
          h(
            'button',
            { 'data-testid': 'header-open-drawer', onClick: () => emit('openDrawer') },
            'menu'
          ),
          h(
            'button',
            { 'data-testid': 'header-mark-all-read', onClick: () => emit('markAllRead') },
            'mark-all'
          ),
        ]
      },
    }),
  }
})

vi.mock('~/features/shell/components/AppSidebarView.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'AppSidebarViewStub',
      props: { embedded: Boolean },
      emits: [
        'closeReading',
        'categoryClick',
        'feedClick',
        'favoritesClick',
        'allArticlesClick',
        'editCategory',
        'editFeed',
        'deleteCategory',
        'watchedTagsClick',
        'watchedTagClick',
        'boardClick',
      ],
      setup(props, { emit }) {
        return () => [
          props.embedded ? h('button', {
            'aria-label': '返回地图',
            'onClick': () => emit('closeReading'),
          }, '返回地图') : null,
          h(
            'button',
            { 'data-testid': 'drawer-feed-item', onClick: () => emit('feedClick', '1') },
            '订阅源一'
          ),
          h(
            'button',
            { 'data-testid': 'drawer-category-item', onClick: () => emit('categoryClick', 'cat-1') },
            '分类一'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-category-7', onClick: () => emit('categoryClick', '7') },
            '分类七'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-board-item', onClick: () => emit('boardClick', '42') },
            '版块一'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-favorites', onClick: () => emit('favoritesClick') },
            '收藏'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-watched-rsi', onClick: () => emit('watchedTagClick', '8') },
            'RSI'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-watched-tags', onClick: () => emit('watchedTagsClick') },
            '关注标签'
          ),
          h(
            'button',
            { 'data-testid': 'sidebar-all-articles', onClick: () => emit('allArticlesClick') },
            '全部文章'
          ),
        ]
      },
    }),
  }
})

vi.mock('~/features/shell/components/ArticleListPanelShell.vue', async () => {
  const { defineComponent, h, inject, onMounted } = await import('vue')
  const { FEED_LIST_SCROLL_BRIDGE } = await import('./feedListScrollBridge')
  return {
    default: defineComponent({
      name: 'ArticleListPanelShellStub',
      props: [
        'articles',
        'selectedCategory',
        'selectedFeed',
        'selectedArticle',
        'loading',
        'hasMore',
        'scopeLabel',
        'total',
        'startDate',
        'endDate',
        'embedded',
        'markAllReadBlock',
        'markAllReadReasonId',
      ],
      emits: ['articleClick', 'articleFavorite', 'loadMore', 'dateFilterChange', 'dateFilterClear', 'markAllRead'],
      setup(props: { articles?: Article[]; embedded?: boolean; markAllReadBlock?: string; markAllReadReasonId?: string }, { emit }) {
        const bridge = inject(FEED_LIST_SCROLL_BRIDGE, null)
        onMounted(() => {
          // 与真实 ArticleListPanelView 注册 useVirtualList containerProps.ref 同构
          const el = document.querySelector('[data-testid="virtual-list-container"]') as HTMLElement | null
          if (bridge && el) bridge.el = el
        })
        return () =>
          h('div', { class: 'article-list-panel' }, [
            props.embedded ? h('div', { class: 'panel-header' }, [
              h('button', {
                'aria-label': '全部标记已读',
                'aria-disabled': props.markAllReadBlock ? 'true' : undefined,
                'aria-describedby': props.markAllReadBlock ? props.markAllReadReasonId : undefined,
                'onClick': () => emit('markAllRead'),
              }),
              props.markAllReadBlock ? h('span', { id: props.markAllReadReasonId, class: 'sr-only' }, props.markAllReadBlock) : null,
            ]) : null,
            h('div', { 'data-testid': 'virtual-list-container' }),
            h(
              'button',
              { 'data-testid': 'list-date-filter', onClick: () => emit('dateFilterChange', '2026-01-01', '2026-01-31') },
              '日期筛选'
            ),
            h(
              'button',
              { 'data-testid': 'list-date-filter-clear', onClick: () => emit('dateFilterClear') },
              '清除日期'
            ),
            ...(props.articles ?? []).map((a, i) =>
              h(
                'button',
                { key: a.id, 'data-testid': `article-item-${i}`, onClick: () => emit('articleClick', a) },
                a.title
              )
            ),
          ])
      },
    }),
  }
})

vi.mock('~/features/feeds/public', () => ({
  useGlobalAutoRefresh: vi.fn(),
  useRefreshPolling: vi.fn(() => ({ updateSelection: vi.fn() })),
}))

const articleApi = vi.hoisted(() => ({
  getArticle: vi.fn<(id: number) => Promise<{ success: boolean; data?: object }>>(),
  updateArticle: vi.fn(async () => ({ success: true })),
}))

vi.mock('~/api/articles', () => ({
  useArticlesApi: () => ({
    ...articleApi,
    getArticles: vi.fn(async () => ({ success: true, data: { items: [] } })),
  }),
}))

vi.mock('~/api/watchedTags', () => ({
  useWatchedTagsApi: () => ({
    listWatchedTags: vi.fn(async () => ({ success: true, data: [{ id: 8, label: 'RSI' }] })),
  }),
}))

vi.mock('~/api/semanticBoards', () => ({
  useSemanticBoardsApi: () => ({
    getBoardsNormalized: vi.fn(async () => ({ success: true, data: { items: [], total: 0 } })),
  }),
}))

vi.mock('@iconify/vue', () => ({
  Icon: { props: ['icon'], template: '<span aria-hidden="true" :data-icon="icon" />' },
}))

// ── Nuxt 自动导入的全局桩（FeedLayoutShell 以裸标识符消费） ──
const apiStoreStub = {
  fetchFeeds: vi.fn(async () => ({ success: true })),
  refreshFeed: vi.fn(async () => ({ success: true })),
  refreshAllFeeds: vi.fn(async () => ({ success: true })),
  deleteCategory: vi.fn(async () => ({ success: true })),
}
const feedsStoreStub = {
  feeds: [] as unknown[],
  categories: [{ id: 'cat-1', name: '分类一', icon: 'mdi:folder', feedCount: 0 }],
  getFeedsByCategory: () => [] as unknown[],
  unreadCountsByFeed: {} as Record<string, number>,
}
const articlesStoreStub = {
  fetchArticlesStats: vi.fn(async () => ({ success: true, data: { unread: 0 } })),
  markAllAsRead: vi.fn(async () => ({ success: true })),
  favoriteCount: 0,
}

function makeArticle(id: number, title: string): Article {
  return {
    id: String(id),
    feedId: '1',
    title,
    description: '',
    content: '',
    link: '',
    pubDate: '2026-09-18T00:00:00Z',
    category: '',
    read: false,
    favorite: false,
  }
}

/**
 * matchMedia 可控桩（useMediaQuery.test.ts 同款）：按视口宽对 (max-width: Npx)
 * 求值并播发 change——断点跨转用 resizeTo 驱动。
 */
type ChangeListener = (event: MediaQueryListEvent) => void

function createMatchMediaStub() {
  let viewportWidth = 1280
  const created: {
    media: string
    readonly matches: boolean
    addEventListener: (type: string, listener: ChangeListener) => void
    removeEventListener: (type: string, listener: ChangeListener) => void
    listeners: Set<ChangeListener>
  }[] = []

  const matchMedia = vi.fn((query: string) => {
    const listeners = new Set<ChangeListener>()
    const evaluate = (): boolean => {
      const hit = /^\(max-width:\s*([\d.]+)px\)$/.exec(query)
      return hit !== null && viewportWidth <= Number.parseFloat(hit[1] ?? '')
    }
    const list = {
      media: query,
      get matches() {
        return evaluate()
      },
      addEventListener(type: string, listener: ChangeListener) {
        if (type === 'change') listeners.add(listener)
      },
      removeEventListener(type: string, listener: ChangeListener) {
        if (type === 'change') listeners.delete(listener)
      },
      listeners,
    }
    created.push(list)
    return list
  })

  function resizeTo(width: number): void {
    viewportWidth = width
    for (const list of created) {
      for (const listener of [...list.listeners]) {
        listener(new MediaQueryListEvent('change', { matches: list.matches, media: list.media }))
      }
    }
  }

  return { matchMedia, resizeTo }
}

type MatchMediaStub = ReturnType<typeof createMatchMediaStub>

/** happy-dom 无布局引擎：直接覆盖几何属性供滚动恢复逻辑消费 */
function setScrollGeometry(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
}

function listContainerEl(): HTMLElement {
  const el = document.querySelector('[data-testid="virtual-list-container"]')
  expect(el).toBeTruthy()
  return el as HTMLElement
}

function mainContentEl(): HTMLElement {
  const el = document.querySelector('.main-content')
  expect(el).toBeTruthy()
  return el as HTMLElement
}

async function clickTestId(testId: string, scope = ''): Promise<void> {
  const el = document.querySelector(`${scope}[data-testid="${testId}"]`)
  expect(el, `element ${testId} not found`).toBeTruthy()
  ;(el as HTMLElement).click()
  await nextTick()
}

async function mountShell(): Promise<ReturnType<typeof mount<typeof FeedLayoutShell>>> {
  const wrapper = mount(FeedLayoutShell, {
    attachTo: document.body,
    global: { components: { AppButton } },
  })
  await flushPromises()
  return wrapper
}

describe('FeedLayoutShell 窄屏集成（mobile-viewport-stage1）', () => {
  let stub: MatchMediaStub
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    __mediaQueryClient.value = true
    const { isDark, toggleTheme } = useTheme()
    if (isDark.value) toggleTheme()
    stub = createMatchMediaStub()
    window.matchMedia = stub.matchMedia as unknown as typeof window.matchMedia
    vi.stubGlobal('useApiStore', () => apiStoreStub)
    vi.stubGlobal('useFeedsStore', () => feedsStoreStub)
    vi.stubGlobal('useArticlesStore', () => articlesStoreStub)
    vi.stubGlobal('CAT_FAVORITES', 'favorites')
    vi.stubGlobal('CAT_UNCATEGORIZED', 'uncategorized')
    vi.stubGlobal('CAT_WATCHED_TAGS', 'watched-tags')

    articleApi.getArticle.mockReset().mockImplementation(async id => ({
      success: true,
      data: { id, title: id === 1 ? '标题一' : '标题二', feed_id: 1 },
    }))

    const mocks = articlesPublic.mocks!
    Object.assign(mocks.state, {
      articles: [makeArticle(1, '标题一'), makeArticle(2, '标题二')],
      hasMore: false,
      total: 2,
      loading: false,
    })
    mocks.loadMore.mockReset()
    mocks.loadMore.mockResolvedValue(undefined)
    mocks.fetchFirstPage.mockReset()
    mocks.fetchFirstPage.mockResolvedValue(undefined)
  })

  afterEach(() => {
    window.matchMedia = originalMatchMedia
    __mediaQueryClient.value = false
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  describe('宽屏零变化（≥768px 渲染路径不经过窄屏态）', () => {
    it('宽屏挂载：不渲染抽屉/返回条，主内容无窄屏类', async () => {
      stub.resizeTo(1280)
      await mountShell()
      expect(document.querySelector('.app-sidebar-drawer')).toBeNull()
      expect(document.querySelector('.reading-back-bar')).toBeNull()
      expect(mainContentEl().classList.contains('is-narrow')).toBe(false)
      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
      expect(mainContentEl().classList.contains('is-content-empty')).toBe(false)
    })

    it('宽屏点列表项：双栏联动（selectedArticle 更新）且不进阅读态', async () => {
      stub.resizeTo(1280)
      await mountShell()
      await clickTestId('article-item-0')
      await flushPromises()

      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
      expect(document.querySelector('.reading-back-bar')).toBeNull()
      expect(document.body.textContent).toContain('标题一')
    })
  })

  it('正文失败只重试详情，不重发标记已读', async () => {
    stub.resizeTo(1280)
    articleApi.getArticle.mockResolvedValueOnce({ success: false })
    const wrapper = await mountShell()
    await clickTestId('article-item-0')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('文章正文读取失败')

    const retry = wrapper.findAll('button').find(button => button.text() === '重试读取文章正文')
    await retry!.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="article-content"]').text()).toBe('标题一')
    expect(articleApi.getArticle).toHaveBeenCalledTimes(2)
    expect(articleApi.updateArticle).toHaveBeenCalledTimes(1)
  })

  describe('单栏切换与滚动记忆（任务 3.1）', () => {
    it('窄屏点列表项进阅读态：is-reading + 返回条出现 + 内容显示所选文章', async () => {
      stub.resizeTo(375)
      await mountShell()
      expect(mainContentEl().classList.contains('is-narrow')).toBe(true)
      expect(mainContentEl().classList.contains('is-reading')).toBe(false)

      await clickTestId('article-item-0')
      await flushPromises()

      expect(mainContentEl().classList.contains('is-reading')).toBe(true)
      expect(document.querySelector('.reading-back-bar')).toBeTruthy()
      expect(document.body.textContent).toContain('标题一')
    })

    it('返回列表态：恢复离开时 scrollTop', async () => {
      stub.resizeTo(375)
      await mountShell()
      const el = listContainerEl()
      setScrollGeometry(el, 5000, 400)
      el.scrollTop = 1200

      await clickTestId('article-item-0')
      await clickTestId('reading-back-bar')
      await flushPromises()

      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
      expect(el.scrollTop).toBe(1200)
    })

    it('恢复点超出已加载范围：先补一页再恢复（上限一次）', async () => {
      stub.resizeTo(375)
      await mountShell()
      const el = listContainerEl()
      setScrollGeometry(el, 1000, 400) // 可滚动范围 600 < 1200
      el.scrollTop = 1200
      articlesPublic.mocks!.state.hasMore = true
      articlesPublic.mocks!.loadMore.mockImplementation(async () => {
        // 补页后内容高度抬升
        setScrollGeometry(el, 6000, 400)
      })

      await clickTestId('article-item-0')
      await clickTestId('reading-back-bar')
      await flushPromises()

      expect(articlesPublic.mocks!.loadMore).toHaveBeenCalledTimes(1)
      expect(el.scrollTop).toBe(1200)
    })

    it('补页后仍不足：落顶且只补一页', async () => {
      stub.resizeTo(375)
      await mountShell()
      const el = listContainerEl()
      setScrollGeometry(el, 1000, 400)
      el.scrollTop = 1200
      articlesPublic.mocks!.state.hasMore = true
      // 补页后几何不变（模拟数据不足以覆盖恢复点）

      await clickTestId('article-item-0')
      await clickTestId('reading-back-bar')
      await flushPromises()

      expect(articlesPublic.mocks!.loadMore).toHaveBeenCalledTimes(1)
      expect(el.scrollTop).toBe(0)
    })

    it('无更多数据（hasMore=false）：恢复点超范围直接落顶，不触发补页', async () => {
      stub.resizeTo(375)
      await mountShell()
      const el = listContainerEl()
      setScrollGeometry(el, 1000, 400)
      el.scrollTop = 1200

      await clickTestId('article-item-0')
      await clickTestId('reading-back-bar')
      await flushPromises()

      expect(articlesPublic.mocks!.loadMore).not.toHaveBeenCalled()
      expect(el.scrollTop).toBe(0)
    })
  })

  describe('跨断点状态保持（任务 3.2）', () => {
    it('窄屏阅读态放宽 → 恢复宽屏形态，selectedArticle 保留', async () => {
      stub.resizeTo(375)
      await mountShell()
      await clickTestId('article-item-0')
      await flushPromises()
      expect(mainContentEl().classList.contains('is-reading')).toBe(true)

      stub.resizeTo(1280)
      await nextTick()

      expect(mainContentEl().classList.contains('is-narrow')).toBe(false)
      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
      expect(document.querySelector('.reading-back-bar')).toBeNull()
      // 宽屏双栏联动：选中文章仍在内容面板
      expect(document.body.textContent).toContain('标题一')
    })

    it('宽屏缩窄 → 置回列表态（is-narrow 出现且无 is-reading）', async () => {
      stub.resizeTo(1280)
      await mountShell()
      await clickTestId('article-item-0')

      stub.resizeTo(375)
      await nextTick()

      expect(mainContentEl().classList.contains('is-narrow')).toBe(true)
      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
    })
  })

  describe('抽屉接入（任务 2.3）', () => {
    it('窄屏点汉堡 → 抽屉打开且渲染 AppSidebarView 桩内容', async () => {
      stub.resizeTo(375)
      await mountShell()
      await clickTestId('header-open-drawer')

      const drawer = document.body.querySelector('.app-sidebar-drawer')
      expect(drawer).toBeTruthy()
      expect(drawer!.classList.contains('is-open')).toBe(true)
      const panel = document.body.querySelector('.app-sidebar-drawer__panel')
      expect(panel!.querySelector('[data-testid="drawer-feed-item"]')).toBeTruthy()
    })

    it('阅读态下点汉堡仍可开抽屉；抽屉内选订阅源 → 应用筛选 + 关抽屉 + 回列表态顶部', async () => {
      stub.resizeTo(375)
      await mountShell()
      const el = listContainerEl()
      setScrollGeometry(el, 5000, 400)
      el.scrollTop = 1200

      await clickTestId('article-item-0')
      expect(mainContentEl().classList.contains('is-reading')).toBe(true)

      await clickTestId('header-open-drawer')
      expect(document.body.querySelector('.app-sidebar-drawer')!.classList.contains('is-open')).toBe(true)

      // 常驻侧栏（窄屏仅 CSS 隐藏）与抽屉是同一桩组件两处实例：必须限定抽屉面板内点选
      await clickTestId('drawer-feed-item', '.app-sidebar-drawer__panel ')
      await flushPromises()

      // 应用筛选（复用宽屏 handleFeedClick 逻辑）
      expect(apiStoreStub.refreshFeed).toHaveBeenCalledWith('1')
      // 关抽屉 + 回列表态
      expect(document.body.querySelector('.app-sidebar-drawer')!.classList.contains('is-open')).toBe(false)
      expect(mainContentEl().classList.contains('is-reading')).toBe(false)
      // 重置到列表态顶部（ui-design Interaction Contract）
      expect(el.scrollTop).toBe(0)
    })

    it('点遮罩 → 抽屉收起', async () => {
      stub.resizeTo(375)
      await mountShell()
      await clickTestId('header-open-drawer')
      expect(document.body.querySelector('.app-sidebar-drawer')!.classList.contains('is-open')).toBe(true)

      const scrim = document.body.querySelector('.app-sidebar-drawer__scrim') as HTMLElement
      scrim.click()
      await nextTick()

      expect(document.body.querySelector('.app-sidebar-drawer')!.classList.contains('is-open')).toBe(false)
    })

    it('宽屏点汉堡：抽屉不进入渲染路径（零变化红线）', async () => {
      stub.resizeTo(1280)
      await mountShell()
      await clickTestId('header-open-drawer')

      expect(document.querySelector('.app-sidebar-drawer')).toBeNull()
    })
  })

  describe('「全部已读」的作用域（rework-glass-panel-visual R-4）', () => {
    async function mountEmbedded() {
      stub.resizeTo(1280)
      const wrapper = mount(FeedLayoutShell, {
        attachTo: document.body,
        props: { embedded: true },
        global: { components: { AppButton } },
      })
      await flushPromises()
      return wrapper
    }

    function markAllReadButton(wrapper: Awaited<ReturnType<typeof mountEmbedded>>) {
      return wrapper.get('.panel-header button[aria-label="全部标记已读"]')
    }

    /** 被拦下时不打原生 disabled（键盘能停、悬停能出 tooltip），只打 aria-disabled（R-15） */
    function expectMarkAllReadBlocked(wrapper: Awaited<ReturnType<typeof mountEmbedded>>, blocked: boolean) {
      const button = markAllReadButton(wrapper)
      expect(button.attributes('disabled'), '拦截不得用原生 disabled：不可聚焦、不派发指针事件，tooltip 与键盘都拿不到原因').toBeUndefined()
      expect(button.attributes('aria-disabled')).toBe(blocked ? 'true' : undefined)
      const describedBy = button.attributes('aria-describedby')
      if (blocked) expect(describedBy, '被拦下时 aria-describedby 必须指向说明节点').toMatch(/\S/)
      else expect(describedBy).toBeUndefined()
    }

    it('阅读顶栏与左栏折叠入口不再显示；已读、主题、返回仍可聚焦并操作', async () => {
      stub.resizeTo(1280)
      const onClose = vi.fn()
      const wrapper = mount({
        setup() {
          return () => h('div', [
            h(HomeControlBar, {
              status: null, loading: false, hour: 12, playing: false, clockMode: 'live',
              sceneReady: true, analysisPaused: false, analysisLoading: false,
              readingOpen: true,
            }),
            h(HomeReadingLayer, { target: {}, onClose }),
          ])
        },
      }, { attachTo: document.body, global: { components: { AppButton }, stubs: { NotificationBell: true } } })
      await flushPromises()
      const reading = wrapper.getComponent(FeedLayoutShell)
      expect(reading.find('.embedded-list-tools').exists()).toBe(false)
      expect(reading.find('.narrow-reading-header').exists()).toBe(false)
      expect(reading.find('button[aria-label="折叠左栏"]').exists()).toBe(false)
      const markRead = reading.get<HTMLButtonElement>('.panel-header button[aria-label="全部标记已读"]')
      const controls = wrapper.get('.home-control-bar .home-actions')
      const theme = controls.get<HTMLButtonElement>('button[aria-label="切换为深色模式"]')
      const back = reading.get<HTMLButtonElement>('button[aria-label="返回地图"]')
      expect(controls.find('button[aria-label="返回地图"]').exists()).toBe(false)
      for (const button of [markRead, theme, back]) {
        button.element.focus()
        expect(document.activeElement).toBe(button.element)
      }
      await markRead.trigger('click')
      expect(articlesStoreStub.markAllAsRead).toHaveBeenCalledWith()
      await theme.trigger('click')
      expect(theme.attributes('aria-label')).toBe('切换为浅色模式')
      await back.trigger('click')
      expect(onClose).toHaveBeenCalledOnce()
      wrapper.unmount()
    })

    it('窄屏阅读层顶部只留抽屉与主题，返回地图从抽屉触发', async () => {
      stub.resizeTo(375)
      const wrapper = mount(HomeReadingLayer, {
        props: { target: {} },
        global: { components: { AppButton } },
      })
      await flushPromises()
      const header = wrapper.get('.narrow-reading-header')
      expect(header.findAll('button').map(button => button.attributes('aria-label'))).toEqual([
        '文件夹', '切换为深色模式',
      ])
      const theme = header.get('button[aria-label="切换为深色模式"]')
      expect(theme.attributes('title')).toBeUndefined()
      await theme.trigger('click')
      expect(theme.attributes('aria-label')).toBe('切换为浅色模式')
      await header.get('button[aria-label="文件夹"]').trigger('click')
      const drawer = document.querySelector('.app-sidebar-drawer.is-open')
      const back = drawer?.querySelector<HTMLButtonElement>('button[aria-label="返回地图"]')
      expect(back).toBeTruthy()
      back!.click()
      await flushPromises()
      expect(wrapper.emitted('close')).toHaveLength(1)
      wrapper.unmount()
    })

    it('收藏切换和全部关注都只拉一次对应范围，标题不产生额外请求', async () => {
      const wrapper = await mountEmbedded()
      const { fetchFirstPage } = articlesPublic.mocks!
      const list = wrapper.getComponent({ name: 'ArticleListPanelShellStub' })
      expect(list.props('scopeLabel')).toBe('全部文章')
      for (const [entry, filters, label] of [
        ['sidebar-favorites', { favorite: true }, '收藏'],
        ['sidebar-category-7', { favorite: true, category_id: 7 }, '收藏 · 分类文章'],
        ['drawer-feed-item', { favorite: true, feed_id: 1 }, '收藏 · 订阅源文章'],
        ['sidebar-all-articles', { favorite: true }, '收藏'],
        ['sidebar-favorites', {}, '全部文章'],
        ['sidebar-favorites', { favorite: true }, '收藏'],
        ['sidebar-watched-tags', { watched_tags: true, sort_by: 'relevance' }, '全部关注'],
        ['sidebar-watched-rsi', { watched_tag_ids: '8', sort_by: 'date' }, '关注 · RSI'],
        ['sidebar-board-item', { concept_id: 42 }, '版块'],
        ['sidebar-all-articles', {}, '全部文章'],
      ] as const) {
        fetchFirstPage.mockClear()
        await clickTestId(entry)
        await flushPromises()
        expect(fetchFirstPage).toHaveBeenCalledExactlyOnceWith(filters)
        expect(list.props('scopeLabel')).toBe(label)
      }
      wrapper.unmount()
    })

    it('按版块筛选：按钮标 aria-disabled，即使事件到达也不发全站 all=true；版块复位后恢复', async () => {
      const wrapper = await mountEmbedded()
      expectMarkAllReadBlocked(wrapper, false)

      await clickTestId('sidebar-board-item')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, true)
      // handler 自己也拦得住：键盘 Enter/Space 到达也只提示、不发请求
      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).not.toHaveBeenCalled()

      await clickTestId('sidebar-board-item')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, false)
    })

    it('被拦下时仍可聚焦，原因经 aria-describedby 读得到；键盘触发只提示不标记（R-15）', async () => {
      const wrapper = await mountEmbedded()
      const reason = '按版块筛选时不能一键已读，先在左栏点回「全部」'

      // 未被拦下时不渲染说明节点，也不挂 aria-describedby
      expect(wrapper.find('.panel-header .sr-only').exists()).toBe(false)
      expectMarkAllReadBlocked(wrapper, false)
      await clickTestId('sidebar-board-item')
      await flushPromises()

      const button = markAllReadButton(wrapper)
      const describedBy = button.attributes('aria-describedby')!
      const description = document.getElementById(describedBy)
      expect(description?.textContent).toBe(reason)
      expect(description?.classList.contains('sr-only')).toBe(true)

      // 键盘用户：按钮能拿到焦点（原生 disabled 做不到）；Enter/Space 由浏览器合成 click，happy-dom 不合成，直接派发
      const element = button.element as HTMLElement
      element.focus()
      expect(document.activeElement).toBe(element)
      element.click()
      await flushPromises()
      expect(notifyStub.warn).toHaveBeenCalledWith(reason)
      expect(articlesStoreStub.markAllAsRead).not.toHaveBeenCalled()

      // 清掉筛选后说明节点撤掉、按钮恢复可点
      await clickTestId('sidebar-board-item')
      await flushPromises()
      expect(document.getElementById(describedBy)).toBeNull()
      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).toHaveBeenCalledTimes(1)
    })

    it('收藏 / 关注标签 / 日期范围：同样拦下，清掉筛选后才按原作用域发出', async () => {
      const wrapper = await mountEmbedded()

      await clickTestId('sidebar-favorites')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, true)
      await clickTestId('sidebar-favorites')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, false)

      await clickTestId('sidebar-watched-tags')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, true)
      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).not.toHaveBeenCalled()
      await clickTestId('sidebar-all-articles')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, false)

      await clickTestId('list-date-filter')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, true)
      await clickTestId('list-date-filter-clear')
      await flushPromises()
      expectMarkAllReadBlocked(wrapper, false)

      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).toHaveBeenCalledTimes(1)
      expect(articlesStoreStub.markAllAsRead).toHaveBeenCalledWith()
    })

    it('从版块换到源 / 普通分类时重置版块，列表与全部已读都使用新作用域（R-20）', async () => {
      const wrapper = await mountEmbedded()
      const { fetchFirstPage } = articlesPublic.mocks!

      await clickTestId('sidebar-board-item')
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({ concept_id: 42 })
      expectMarkAllReadBlocked(wrapper, true)

      await clickTestId('drawer-feed-item')
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({ feed_id: 1 })
      expectMarkAllReadBlocked(wrapper, false)
      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).toHaveBeenLastCalledWith({ feedId: '1' })

      await clickTestId('sidebar-board-item')
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({ concept_id: 42 })
      expectMarkAllReadBlocked(wrapper, true)

      await clickTestId('sidebar-category-7')
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({ category_id: 7 })
      expectMarkAllReadBlocked(wrapper, false)
      await markAllReadButton(wrapper).trigger('click')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).toHaveBeenLastCalledWith({ categoryId: 7 })
    })

    it('带 boardId 打开阅读：左栏选中该板、拉取按 concept_id 过滤；不带时仍清空版块', async () => {
      const wrapper = await mountEmbedded()
      const { fetchFirstPage } = articlesPublic.mocks!
      const shell = wrapper.findComponent(FeedLayoutShell)
      await (shell.vm as unknown as { openReading: (target: { boardId?: string }) => Promise<void> })
        .openReading({ boardId: '42' })
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({ concept_id: 42 })
      expectMarkAllReadBlocked(wrapper, true)

      await (shell.vm as unknown as { openReading: (target: { boardId?: string }) => Promise<void> })
        .openReading({})
      await flushPromises()
      expect(fetchFirstPage).toHaveBeenLastCalledWith({})
      expectMarkAllReadBlocked(wrapper, false)
    })

    it('独立阅读页顶栏触发：关注标签视图下不调用批量已读', async () => {
      stub.resizeTo(1280)
      const wrapper = await mountShell()
      await clickTestId('header-mark-all-read')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).toHaveBeenCalledWith()

      ;(articlesStoreStub.markAllAsRead as ReturnType<typeof vi.fn>).mockClear()
      await clickTestId('sidebar-watched-tags')
      await flushPromises()
      await clickTestId('header-mark-all-read')
      await flushPromises()
      expect(articlesStoreStub.markAllAsRead).not.toHaveBeenCalled()
      expect(wrapper).toBeTruthy()
    })
  })
})
