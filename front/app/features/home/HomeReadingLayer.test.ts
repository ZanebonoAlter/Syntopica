import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, nextTick, ref, toRef, type Component } from 'vue'
import { readFileSync } from 'node:fs'
import type { Article } from '~/types'
import type { ArticleFilters } from '~/types/article'
import ArticleCardView from '~/features/articles/components/ArticleCardView.vue'
import AppPopover from '~/components/ui/AppPopover.vue'
import AppButton from '~/components/ui/AppButton.vue'
import HomePage from '~/pages/index.vue'
import readingLayerSource from './components/HomeReadingLayer.vue?raw'
import articleListPanelSource from '~/features/shell/components/ArticleListPanelView.vue?raw'
const feedLayoutCss = readFileSync('app/components/FeedLayout.css', 'utf8')
const sidebarCss = readFileSync('app/components/layout/AppSidebar.css', 'utf8')
const articleListCss = readFileSync('app/components/layout/ArticleListPanel.css', 'utf8')

const calls = vi.hoisted(() => ({
  fetchFirstPage: vi.fn(), getArticle: vi.fn(), retagArticle: vi.fn(),
  updateArticle: vi.fn(), refreshFeed: vi.fn(), refreshAllFeeds: vi.fn(), autoRefresh: vi.fn(),
}))
const route = { query: {} as { article?: string } }
const narrow = ref(false)
const theme = ref<'editorial' | 'dark'>('editorial')
const article: Article = {
  id: '73', feedId: '41', title: '最近文章', pubDate: '', content: '', description: '', link: '',
  category: '', read: true, favorite: false,
}
const feeds = [{ id: '41', title: '海边通讯', category: '7' }, { id: '51', title: '散装通讯' }]
const folders = [{ id: '7', name: '海岸', icon: 'mdi:folder', feedCount: 1 }, { id: '8', name: '内陆' }]

vi.mock('@iconify/vue', () => ({ Icon: { template: '<span aria-hidden="true" />' } }))
vi.mock('~/composables/useMediaQuery', () => ({ useIsNarrowViewport: () => narrow }))
vi.mock('~/composables/useTheme', () => ({
  useTheme: () => ({ theme, isDark: computed(() => theme.value === 'dark'), toggleTheme: () => { theme.value = theme.value === 'editorial' ? 'dark' : 'editorial' } }),
}))
vi.mock('~/composables/useOnboarding', () => ({ useOnboarding: () => ({ startTour: vi.fn() }) }))
vi.mock('~/features/feeds/public', () => ({
  useGlobalAutoRefresh: calls.autoRefresh,
  useRefreshPolling: () => ({ updateSelection: vi.fn() }),
}))
vi.mock('~/api/articles', () => ({ useArticlesApi: () => calls }))
vi.mock('~/api/watchedTags', () => ({
  useWatchedTagsApi: () => ({ listWatchedTags: async () => ({ success: true, data: [] }) }),
}))
vi.mock('~/features/articles/public', async () => ({
  ArticleCardView: (await import('~/features/articles/components/ArticleCardView.vue')).default,
  ArticleContentView: { props: ['article'], template: '<div>{{ article?.title }}</div>' },
  useArticlePagination: () => ({
    state: { articles: [article], loading: false, hasMore: false, total: 1 },
    fetchFirstPage: calls.fetchFirstPage, loadMore: vi.fn(), updateArticle: vi.fn(), refreshCurrentPage: vi.fn(),
  }),
}))
vi.mock('~/features/home/components/HomeMap.vue', () => ({
  default: {
    props: ['overlayActive', 'controlTheme'],
    emits: ['open-reading'],
    setup: () => ({ narrow }),
    template: `<section style="--scene-color: teal" :data-theme="controlTheme" :data-overlay="overlayActive">
      <canvas v-if="!narrow" />
      <div v-if="!narrow" data-home-control>
        <button data-home-target="articles" @click="$emit('open-reading', {})">文章</button>
        <button @click="$emit('open-reading', {})">阅读全部文章</button>
        <button @click="$emit('open-reading', { feedId: '41', articleId: '73' })">打开最近文章</button>
      </div>
      <div class="home-narrow" v-else><button @click="$emit('open-reading', {})">打开阅读</button></div>
      <slot name="reading-layer" />
    </section>`,
  },
}))

const globals = globalThis as unknown as Record<string, unknown>
let mounted: VueWrapper | undefined
let empty = false

beforeEach(() => {
  vi.clearAllMocks()
  narrow.value = false
  theme.value = 'editorial'
  empty = false
  route.query = {}
  window.history.replaceState(null, '', '/')
  calls.getArticle.mockResolvedValue({ success: true, data: { id: 73, feed_id: 41, title: '最近文章' } })
  calls.retagArticle.mockResolvedValue({ success: true })
  calls.refreshAllFeeds.mockResolvedValue({ success: false })
  Object.assign(globals, {
    toRef,
    useRoute: () => route,
    useApiStore: () => calls,
    useFeedsStore: () => ({
      feeds: empty ? [] : feeds, categories: empty ? [] : folders, unreadCountsByFeed: {},
      getFeedsByCategory: (id: string) => feeds.filter(feed => feed.category === id),
    }),
    useArticlesStore: () => ({ fetchArticlesStats: async () => ({ success: true, data: { unread: 1 } }) }),
    useNuxtApp: () => ({ $router: null }),
  })
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

function mountReading(view: Component = HomePage) {
  mounted = mount(view, {
    attachTo: document.body,
    global: {
      mocks: { $dayjs: () => ({ fromNow: () => '刚刚' }) },
      components: {
        AppPopover, AppButton,
        UDropdownMenu: {
          props: ['open', 'items'],
          emits: ['update:open'],
          template: `<span @click.capture="$emit('update:open', true)"><slot /></span>
            <div v-if="open" role="menu">
              <button v-for="item in items" :key="item.label" role="menuitem" @click.stop="item.onSelect(); $emit('update:open', false)">{{ item.label }}</button>
            </div>`,
        },
      },
      stubs: {
        AppPageShell: { template: '<main><slot /></main>' },
        FeedIcon: true, FeedActionMenu: true, AppDatePicker: true,
      },
    },
    ...(view === ArticleCardView ? { props: { article } } : {}),
  })
  return mounted
}

async function escape() {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await nextTick()
}

function button(wrapper: VueWrapper, label: string) {
  const result = wrapper.findAll('button').find(node => node.text() === label || node.attributes('aria-label') === label)
  if (!result) throw new Error(`找不到按钮：${label}`)
  return result
}

async function open(wrapper: VueWrapper, label = '文章') {
  const trigger = button(wrapper, label)
  trigger.element.focus()
  await trigger.trigger('click')
  await flushPromises()
  return trigger.element
}

const layer = '[aria-label="文章阅读"]'

describe('首页文章阅读层', () => {
  it.each(['文章', '阅读全部文章', '打开最近文章'])('%s 打开同一层、不跳转，Esc 退回触发入口', async (entry) => {
    const wrapper = mountReading()
    const trigger = await open(wrapper, entry)
    expect(wrapper.findAll(layer)).toHaveLength(1)
    expect(wrapper.get(layer).find('.app-sidebar').exists()).toBe(true)
    expect(wrapper.get(layer).find('.article-list-panel').exists()).toBe(true)
    expect(wrapper.get(layer).find('.content-panel').exists()).toBe(true)
    expect(wrapper.find('.app-header').exists()).toBe(false)
    expect(window.location.pathname).toBe('/')
    expect(calls.autoRefresh).not.toHaveBeenCalled()
    expect(calls.updateArticle).not.toHaveBeenCalled()
    if (entry === '打开最近文章') {
      expect(calls.getArticle).toHaveBeenCalledWith(73)
      await escape()
      expect(wrapper.get(layer).find('.content-panel').text()).not.toContain(article.title)
    }
    await escape()
    expect(wrapper.find(layer).exists()).toBe(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('阅读层顶边让开控制条、底边停在坞顶，三栏各自内滚且页面级不滚', async () => {
    const heightDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 72 })
    const wrapper = mountReading()
    await open(wrapper)
    // Vitest 默认不注入 SFC 样式；挂真实样式后测浏览器会使用的计算值，不留 CSS 快照。
    const style = document.createElement('style')
    style.textContent = [
      ...[readingLayerSource, articleListPanelSource].flatMap(source => [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]),
      { 1: feedLayoutCss }, { 1: sidebarCss }, { 1: articleListCss },
    ].map(match => match[1]).join('\n')
    document.head.append(style)
    await nextTick()
    try {
      const layerStyle = getComputedStyle(wrapper.get(layer).element)
      expect(layerStyle.top).toBe('72px')
      // 底边贴定位父级（.home-map 已扣掉坞高），不写死视口高：坞折叠 / 展开两档都停在坞顶。
      expect(layerStyle.bottom).toBe('0px')
      expect(layerStyle.overflow).toBe('hidden')
      // 当前 happy-dom 不计算独立 overflow-y 长属性，直接读取它已解析的真实样式规则。
      const rules = [...style.sheet!.cssRules].filter((rule): rule is CSSStyleRule => rule.type === CSSRule.STYLE_RULE)
      for (const className of ['sidebar-content', 'virtual-list', 'content-panel']) {
        const rule = rules.findLast(candidate => candidate.selectorText.split(',').some(selector => selector.trim() === `.${className}`))
        expect(rule?.style.overflowY || rule?.style.overflow, className).toBe('auto')
      }
    }
    finally {
      style.remove()
      if (heightDescriptor) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', heightDescriptor)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight
    }
  })

  it('旧文章深链保持原地址并直接定位正文', async () => {
    route.query = { article: '73' }
    window.history.replaceState(null, '', '/?article=73')
    const wrapper = mountReading()
    await flushPromises()
    expect(wrapper.get('.content-panel').text()).toContain(article.title)
    expect(window.location.search).toBe('?article=73')
  })

  it('切换文件夹两级，收藏与源筛选叠加，不自动刷新源', async () => {
    const wrapper = mountReading()
    await open(wrapper)
    // 1.5：embedded 阅读层保留三项跳转（曾因 embedded 被隐藏）
    expect(wrapper.find('[aria-label="叙事工坊"], [aria-label="发现订阅源"], [aria-label="文章搜索"]').exists()).toBe(true)
    expect(wrapper.get('.app-sidebar').text()).toContain('关注标签')
    await wrapper.findAll('.category-btn')[0]!.trigger('click')
    // 二级列表只留 feed：三项让位给「‹ 返回 + 文件夹名 + N 个源」
    expect(wrapper.find('[aria-label="叙事工坊"], [aria-label="发现订阅源"], [aria-label="文章搜索"]').exists()).toBe(false)
    expect(wrapper.get('.reading-folder-name strong').text()).toBe('海岸')
    expect(wrapper.get('.reading-folder-name span').text()).toBe('1 个源')
    expect(wrapper.get('.app-sidebar').text()).not.toContain('内陆')
    await button(wrapper, '海边通讯').trigger('click')
    const favorites = wrapper.findAll('.reading-sidebar-top [role="radio"]')[1]!
    await favorites.trigger('click')
    expect(favorites.attributes('aria-checked')).toBe('true')
    expect(calls.fetchFirstPage).toHaveBeenLastCalledWith({ favorite: true, feed_id: 41 } satisfies ArticleFilters)
    expect(calls.refreshFeed).not.toHaveBeenCalled()
    await button(wrapper, '返回文件夹').trigger('click')
    expect(wrapper.get('.app-sidebar').text()).toContain('内陆')
    expect(calls.fetchFirstPage).toHaveBeenLastCalledWith({ favorite: true })
    await button(wrapper, '刷新文章').trigger('click')
    expect(calls.refreshAllFeeds).toHaveBeenCalledOnce()
  })

  it('控制条随产品主题，与阅读层开关无关；空库指引仍在内容区', async () => {
    empty = true
    const wrapper = mountReading()
    expect(wrapper.get('[data-overlay]').attributes('data-theme')).toBe('editorial')
    await open(wrapper)
    expect(wrapper.get('[data-overlay]').attributes('data-theme')).toBe('editorial')
    await button(wrapper, '切换为深色模式').trigger('click')
    expect(wrapper.get('[data-overlay]').attributes('data-theme')).toBe('dark')
    expect(wrapper.get('[data-overlay]').attributes('style')).toContain('--scene-color: teal')
    expect(wrapper.get('.content-panel').text()).toContain('添加 RSS 源')
    await button(wrapper, '返回地图').trigger('click')
    expect(wrapper.get('[data-overlay]').attributes('data-theme')).toBe('dark')
  })

  it('375px 降级：打开抽屉，Esc 先关抽屉；正文单栏先退列表', async () => {
    narrow.value = true
    const wrapper = mountReading()
    await flushPromises()
    expect(wrapper.find('canvas').exists()).toBe(false)
    const drawer = button(wrapper, '文件夹')
    drawer.element.focus()
    await drawer.trigger('click')
    expect(document.querySelector('.app-sidebar-drawer.is-open [role="dialog"]')?.getAttribute('style')).toContain('min(80vw, 320px)')
    await escape()
    expect(document.querySelector('.app-sidebar-drawer.is-open')).toBeNull()
    expect(document.activeElement).toBe(drawer.element)
    await wrapper.get('.article-row').trigger('click')
    expect(wrapper.get('.main-content').classes()).toContain('is-reading')
    await escape()
    expect(wrapper.get('.main-content').classes()).not.toContain('is-reading')
    await escape()
    expect(wrapper.find(layer).exists()).toBe(false)
    expect(document.activeElement).toBe(button(wrapper, '打开阅读').element)
  })

  it('文章行可主动重新打标，反馈两秒清除', async () => {
    const wrapper = mountReading()
    await open(wrapper)
    vi.useFakeTimers()
    await button(wrapper, '文章操作').trigger('click')
    await button(wrapper, '重新打标').trigger('click')
    expect(calls.retagArticle).toHaveBeenCalledWith(73)
    expect(wrapper.get('.reader-row-feedback').text()).toBe('已提交打标')
    await vi.advanceTimersByTimeAsync(2000)
    expect(wrapper.get('.reader-row-feedback').text()).toBe('')
  })

  it('独立文章行默认没有更多菜单', () => {
    const wrapper = mountReading(ArticleCardView)
    expect(wrapper.find('[aria-label="文章操作"]').exists()).toBe(false)
  })
})
