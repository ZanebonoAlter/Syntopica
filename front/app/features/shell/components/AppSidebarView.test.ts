import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

/**
 * AppSidebarView 导航区结构（add-article-search 任务 3.5 落点）：
 * 「文章搜索」入口位于「发现订阅源」之后、分隔线之前，点击 navigateTo('/search')。
 */

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" aria-hidden="true" :data-icon="icon" />', props: ['icon'] },
}))

const feedsPublic = vi.hoisted(() => ({ updateSelection: vi.fn() }))

vi.mock('~/features/feeds/public', () => ({
  useRefreshPolling: () => ({ updateSelection: feedsPublic.updateSelection }),
}))

const router = vi.hoisted(() => ({ push: vi.fn() }))

// Nuxt auto-imports：组件内裸引用的 store 与 useNuxtApp（$router）挂 globalThis
const globals = globalThis as unknown as Record<string, unknown>
globals.useApiStore = () => ({})
const uncategorizedFeed = { id: 'feed-1', title: '未分类订阅源', category: null }
globals.useFeedsStore = () => ({
  feeds: [uncategorizedFeed], categories: [], getFeedsByCategory: () => [], unreadCountsByFeed: {},
})
globals.useArticlesStore = () => ({ favoriteCount: 0 })
globals.useNuxtApp = () => ({ $router: router })

import AppSidebarView from './AppSidebarView.vue'
import sidebarSource from './AppSidebarView.vue?raw'

function mountSidebar(props: InstanceType<typeof AppSidebarView>['$props'] = {}) {
  return mount(AppSidebarView, {
    props: { watchedTags: [], ...props },
    global: {
      components: {
        AppTooltip: { name: 'AppTooltip', template: '<span><slot /></span>' },
      },
      stubs: { FeedIcon: true },
    },
  })
}

beforeEach(() => {
  router.push.mockReset()
  feedsPublic.updateSelection.mockReset()
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('AppSidebarView — 文章搜索入口（add-article-search）', () => {
  it('入口顺序：全部文章 → 收藏夹 → 叙事工坊 → 发现订阅源 → 文章搜索（分隔线之前）', () => {
    const w = mountSidebar()
    // 展开态：主导航按钮 + 关注标签空态内无 sidebar-item 主导航
    const labels = w.findAll('.sidebar-item').map(b => b.text().replace(/\d+$/, '').trim())
    expect(labels).toEqual(['全部文章', '收藏夹', '叙事工坊', '发现订阅源', '文章搜索'])

    // 文章搜索按钮位于第一个 divider 之前（DOM 顺序锚）
    const searchBtn = w.findAll('.sidebar-item').find(b => b.text().includes('文章搜索'))
    const firstDivider = w.find('.divider')
    expect(searchBtn).toBeDefined()
    expect((searchBtn!.element as HTMLElement).compareDocumentPosition(firstDivider.element as HTMLElement)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('点击「文章搜索」→ navigateTo /search（与发现订阅源同款 router 跳转）', async () => {
    const w = mountSidebar()
    const searchBtn = w.findAll('.sidebar-item').find(b => b.text().includes('文章搜索'))
    await searchBtn!.trigger('click')
    expect(router.push).toHaveBeenCalledWith('/search')
    expect(router.push).toHaveBeenCalledTimes(1)
  })

  it('点击「发现订阅源」仍跳 /discovery（既有行为回归）', async () => {
    const w = mountSidebar()
    const discoveryBtn = w.findAll('.sidebar-item').find(b => b.text().includes('发现订阅源'))
    await discoveryBtn!.trigger('click')
    expect(router.push).toHaveBeenCalledWith('/discovery')
  })
})

describe('AppSidebarView — 首页阅读层 embedded 保留三项跳转（rework-home-map-content-first 1.5）', () => {
  function jumpLabels(w: ReturnType<typeof mountSidebar>) {
    return w.findAll('.sidebar-item')
      .map(b => b.text().replace(/\d+$/, '').trim())
      .filter(label => ['叙事工坊', '发现订阅源', '文章搜索'].includes(label))
  }

  it('左栏顶部没有折叠按钮，仍能按折叠状态显示 48px 窄条', async () => {
    const w = mountSidebar({ embedded: true })
    expect(w.find('button[aria-label="折叠左栏"]').exists()).toBe(false)
    await w.setProps({ sidebarCollapsed: true })
    expect(w.get('aside').attributes('style')).toContain('width: 48px')
    expect(w.find('button[aria-label="展开左栏"]').exists()).toBe(false)
  })

  it('embedded 模式仍渲染三项，不因内嵌而隐藏', () => {
    const w = mountSidebar({ embedded: true })
    expect(jumpLabels(w)).toEqual(['叙事工坊', '发现订阅源', '文章搜索'])
  })

  it('embedded 模式下三项仍可点击跳转', async () => {
    const w = mountSidebar({ embedded: true })
    await w.findAll('.sidebar-item').find(b => b.text().includes('叙事工坊'))!.trigger('click')
    expect(router.push).toHaveBeenCalledWith('/tags')
  })

  it('点开文件夹后的二级列表只留 feed：三项让位给 ‹ 返回 + 文件夹名', () => {
    const w = mountSidebar({ embedded: true, selectedCategory: 'uncategorized' })
    expect(jumpLabels(w)).toEqual([])
    expect(w.find('[aria-label="返回文件夹"]').exists()).toBe(true)
  })
})

describe('AppSidebarView — 订阅源行无行尾操作菜单（remove-sidebar-feed-action-menu）', () => {
  it('未分类订阅源行不渲染操作菜单容器与「更多操作」按钮，标题仍可见', () => {
    const w = mountSidebar({ embedded: true, selectedCategory: 'uncategorized' })
    expect(w.find('.feed-action-wrapper').exists()).toBe(false)
    expect(w.find('button[aria-label="更多操作"]').exists()).toBe(false)
    expect(w.get('.feed-item').text()).toContain(uncategorizedFeed.title)
    w.unmount()
  })

  it('分类下的订阅源行同样不渲染操作菜单容器与「更多操作」按钮，标题仍可见', () => {
    const categorizedFeed = { id: 'feed-2', title: '分类订阅源', category: 'cat-1' }
    const prevUseFeedsStore = globals.useFeedsStore
    globals.useFeedsStore = () => ({
      feeds: [categorizedFeed],
      categories: [{ id: 'cat-1', name: 'AI', icon: 'mdi:folder', feedCount: 1 }],
      getFeedsByCategory: (id: string) => id === 'cat-1' ? [categorizedFeed] : [],
      unreadCountsByFeed: {},
    })
    try {
      const w = mountSidebar({ embedded: true, selectedCategory: 'cat-1' })
      expect(w.find('.feed-action-wrapper').exists()).toBe(false)
      expect(w.find('button[aria-label="更多操作"]').exists()).toBe(false)
      expect(w.get('.feed-item').text()).toContain(categorizedFeed.title)
      w.unmount()
    } finally {
      globals.useFeedsStore = prevUseFeedsStore
    }
  })
})

describe('AppSidebarView — 阅读范围入口', () => {
  it('我的关注里仅有一个收藏入口，开启和取消都沿用 favoritesClick', async () => {
    const onFavoritesClick = vi.fn()
    const w = mountSidebar({
      embedded: true, onFavoritesClick,
      watchedTags: [
        { id: 1, label: 'RSI', slug: 'rsi', category: '', watchedAt: null, isAbstract: false, childSlugs: [] },
        { id: 2, label: '技术指标', slug: 'technical-indicators', category: '', watchedAt: null, isAbstract: true, childSlugs: ['rsi'] },
      ],
    })
    const heading = w.findAll('h2').find(h => h.text() === '我的关注')!
    const favorite = w.get('button[aria-label="收藏"]')
    expect(heading.element.nextElementSibling).toBe(favorite.element)
    expect(w.find('[aria-label="文章范围"]').exists()).toBe(false)
    expect(w.find('[aria-label="收藏夹"]').exists()).toBe(false)
    expect(favorite.find('[data-icon="mdi:star"]').exists()).toBe(true)
    const tagButtons = w.findAll('.watched-tags-section button')
    expect(tagButtons.find(b => b.text() === 'RSI')?.find('[data-icon="mdi:tag"]').exists()).toBe(true)
    expect(tagButtons.find(b => b.text() === '技术指标')?.find('[data-icon="mdi:tag-multiple"]').exists()).toBe(true)
    await favorite.trigger('click')
    expect(onFavoritesClick).toHaveBeenCalledOnce()
    await w.setProps({ favoritesOnly: true })
    expect(favorite.attributes('aria-pressed')).toBe('true')
    await favorite.trigger('click')
    expect(onFavoritesClick).toHaveBeenCalledTimes(2)
    for (const label of [favorite.get('span.truncate'), ...tagButtons.map(button => button.get('span.truncate'))]) {
      expect(label.classes()).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']))
    }
    w.unmount()
  })

  it('返回控件按层级处理：文件夹二级 → 一级，阅读层一级 → 地图，独立页 → 全部文章', async () => {
    const w = mountSidebar({ embedded: true, selectedCategory: 'uncategorized' })
    const back = w.get('.reading-sidebar-top button')
    expect(back.text()).toBe('返回文件夹')
    await back.trigger('click')
    expect(w.emitted('allArticlesClick')).toHaveLength(1)
    expect(w.emitted('closeReading')).toBeUndefined()

    await w.setProps({ selectedCategory: null, favoritesOnly: true })
    expect(back.text()).toBe('返回地图')
    expect(back.find('[data-icon="mdi:map"]').exists()).toBe(true)
    await back.trigger('click')
    expect(w.emitted('closeReading')).toHaveLength(1)

    await w.setProps({ embedded: false, selectedCategory: 'favorites', favoritesOnly: false })
    expect(back.text()).toBe('返回全部文章')
    await back.trigger('click')
    expect(w.emitted('allArticlesClick')).toHaveLength(2)
    w.unmount()
  })

  it.each([
    { embedded: true, open: false, entersFolder: true },
    { embedded: true, open: true, entersFolder: false },
    { embedded: false, open: false, entersFolder: true },
    { embedded: false, open: true, entersFolder: true },
  ])('未分类只渲染一份：embedded=$embedded，选中=$open', async ({ embedded, open, entersFolder }) => {
    const onCategoryClick = vi.fn()
    const w = mountSidebar({ embedded, selectedCategory: open ? 'uncategorized' : null, onCategoryClick })
    const groups = w.findAll('.uncategorized')
    expect(groups).toHaveLength(1)
    const group = groups[0]!
    const entry = group.find('button.category-btn')
    expect(entry.exists()).toBe(entersFolder)
    if (entersFolder) {
      expect(group.element.parentElement?.querySelector('h2')?.textContent).toBe('分类')
      await entry.trigger('click')
      expect(onCategoryClick).toHaveBeenCalledWith('uncategorized')
    }
    expect(group.text().includes(uncategorizedFeed.title)).toBe(open)
    if (embedded && open) expect(w.get('.reading-folder-name strong').text()).toBe('未分类')
    w.unmount()
  })
})

/**
 * 回归（2026-12-11 实机）：版块行右侧的标签数被侧栏右缘裁掉（「130」显示成「13」）。
 * 成因两层：① 折叠钮当年是和内容并排的 flex 列，抢掉 48px 宽度；② 行内 nowrap 标签
 * 把 .sidebar-content 撑到比侧栏还宽（min-width: auto），溢出部分被 aside 的 overflow 裁掉。
 * 契约：数字恒完整可见 → 容器不能比侧栏宽、标签该省略时省略、数字不缩不换行。
 */
describe('AppSidebarView — 行右侧计数不被裁', () => {
  const css = readFileSync('app/components/layout/AppSidebar.css', 'utf8')
  const block = (selector: string) => new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''

  it('滚动容器不会宽过侧栏：APP 侧栏是列向 + .sidebar-content 有 min-width: 0', () => {
    expect(block('.app-sidebar')).toMatch(/flex-direction:\s*column/)
    expect(block('.sidebar-content')).toMatch(/min-width:\s*0/)
  })

  it('数字不缩不换行并贴右；标签可省略', () => {
    expect(block('.count')).toMatch(/flex:\s*0 0 auto/)
    expect(block('.count')).toMatch(/white-space:\s*nowrap/)
    expect(block('.category-btn')).toMatch(/min-width:\s*0/)
  })

  it('计数行标签可省略（版块 / 未分类 / 分类），数字是行内最后一格', () => {
    const board = {
      id: 'b1', label: '生成式 AI 与大模型厂商', slug: 'ai', tagCount: 1456, refCount: 0,
      description: '', displayOrder: 0, status: 'active', isProtected: false, enrichmentEnabled: false,
    }
    const w = mountSidebar({ embedded: true, boards: [board] })
    const boardBtn = w.findAll('.category-btn').find(b => b.text().includes(board.label))!
    const label = boardBtn.findAll('span')[0]!
    expect(label.classes()).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']))
    expect(boardBtn.element.lastElementChild?.textContent?.trim()).toBe('1456 个标签')
    w.unmount()
    // 未分类 / 分类两处标签模板同样带 min-w-0（无 board fixture 的路径也覆盖）
    expect(sidebarSource.match(/class="min-w-0 flex-1 truncate text-sm font-medium"/g)).toHaveLength(2)
  })
})
