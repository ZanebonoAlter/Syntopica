import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import type { DiscoveryRecommendation } from '~/types/discovery'
import { useHomeMapApi } from '~/api/homeMap'
import AppConfirmDialog from '~/components/ui/AppConfirmDialog.vue'
import type { HomeMapData } from '../composables/useHomeMapData'
import HomeFunctionDialog from './HomeFunctionDialog.vue'

const { getRecommendations, acceptRecommendation, dismissRecommendation, search } = vi.hoisted(() => ({
  getRecommendations: vi.fn(), acceptRecommendation: vi.fn(), dismissRecommendation: vi.fn(), search: vi.fn(),
}))
vi.mock('~/api/discovery', () => ({ useDiscoveryApi: () => ({ getRecommendations, acceptRecommendation, dismissRecommendation }) }))
vi.mock('~/features/articles/public', () => ({ ArticleCardView: { props: ['article'], template: '<article>{{ article.title }}</article>' } }))
vi.mock('~/api/search', () => ({ useSearchApi: () => ({ search }) }))

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const unmount of cleanup.splice(0)) unmount()
  vi.resetAllMocks()
})

function mountDialog(kind: 'discovery' | 'search') {
  const snapshot = ref({ pollReconciled: true, aiHealthRoutes: [], catalogStatus: { total: 312 }, stale: {} } as unknown as HomeMapSnapshot)
  const recommendations = ref<DiscoveryRecommendation[] | null>(null)
  const getPending = useHomeMapApi().getPendingRecommendations
  const open = ref(false)
  const data = {
    snapshot, recommendations,
    loadPendingRecommendations: async (limit: number) => {
      const result = await getPending(limit)
      if (result.success) recommendations.value = result.data ?? null
      return recommendations.value
    },
  } as HomeMapData
  const read = vi.fn()
  const wrapper = mount(defineComponent(() => () => [
    open.value ? h(HomeFunctionDialog, { kind, data, onClose: () => { open.value = false }, onOpenReading: read }) : null,
    h(AppConfirmDialog),
  ]), {
    attachTo: document.body,
    global: { components: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
  cleanup.push(() => wrapper.unmount())
  return { open, snapshot, read }
}

function notice() {
  return document.querySelector('[data-home-function-notice]')
}

function button(label: string, scope: ParentNode = document) {
  const result = [...scope.querySelectorAll('button')].find(el => el.textContent?.trim() === label)
  if (!result) throw new Error(`找不到「${label}」按钮`)
  return result
}

async function openDiscovery() {
  getRecommendations.mockResolvedValue({ success: true, data: [
    { id: '42', routeNamespace: 'daily', routePath: '/news', llmReason: '与专题相关', boardLabel: '科技', score: 0.2 },
    { id: '43', routeNamespace: 'daily', routePath: '/notes', score: 0.3 },
  ] })
  const { open } = mountDialog('discovery')
  open.value = true
  await flushPromises()
  const dialog = document.querySelector('[role="dialog"]')!
  const row = dialog.querySelector('li')!
  return { open, dialog, row }
}

describe('首页功能弹窗', () => {
  it('标题沿用站点「主名 · 副标」：⑥ 文章搜索、⑨ 发现订阅源各一套，不另起叫法', async () => {
    const searchCase = mountDialog('search')
    searchCase.open.value = true
    await flushPromises()
    const searchDialog = document.querySelector('[role="dialog"]')!
    expect(searchDialog.getAttribute('aria-label')).toBe('文章搜索 · 站内搜索')
    expect(searchDialog.querySelector('h2')?.textContent).toBe('文章搜索 · 站内搜索')
    searchCase.open.value = false
    await flushPromises()
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    getRecommendations.mockResolvedValue({ success: true, data: [] })
    const { dialog } = await openDiscovery()
    expect(dialog.getAttribute('aria-label')).toBe('发现订阅源 · 订阅咨询处')
    expect(dialog.querySelector('h2')?.textContent).toBe('发现订阅源 · 订阅咨询处')
  })

  it('订阅咨询处打开才读待定推荐，沿入选顺序只取前 3 条', async () => {
    getRecommendations.mockResolvedValue({ success: true, data: [0.2, 0.1, 0.5, 0.99].map((score, i) => ({
      id: String(i), routeNamespace: 'daily', routePath: i === 1 ? '/daily/source-1' : `/source-${i}`, routeName: '资讯',
      llmReason: '与专题相关', boardLabel: '科技', score,
    })) })
    const { open } = mountDialog('discovery')
    expect(getRecommendations).not.toHaveBeenCalled()
    open.value = true
    await flushPromises()
    expect(getRecommendations).toHaveBeenCalledExactlyOnceWith('pending')
    const dialog = document.querySelector('[role="dialog"]')!
    expect([...dialog.querySelectorAll('li strong')].map(el => el.textContent)).toEqual(['daily/source-0', 'daily/source-1', 'daily/source-2'])
    expect(dialog.textContent).toContain('按入选时间排序，非最相关')
    expect(dialog.textContent).toContain('科技 · 评分 0.20')
    expect(dialog.textContent).toContain('候选目录 312 条 · 全部未探活')
    expect(dialog.textContent).not.toContain('100% 健康')
    const accept = button('采纳', dialog)
    accept.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    accept.focus()
    await flushPromises()
    expect(acceptRecommendation).not.toHaveBeenCalled()
    expect(dismissRecommendation).not.toHaveBeenCalled()
  })

  it('采纳只发送一次请求，原行显示已订阅和订阅源管理入口', async () => {
    acceptRecommendation.mockResolvedValue({ success: true, data: { id: '9', title: '新闻', url: 'https://example.invalid/news' } })
    const { dialog, row } = await openDiscovery()
    button('采纳', row).click()
    await flushPromises()
    expect(acceptRecommendation).toHaveBeenCalledExactlyOnceWith('42')
    expect(dismissRecommendation).not.toHaveBeenCalled()
    expect(row.textContent).toContain('daily/news')
    expect(row.textContent).toContain('已订阅')
    expect(row.querySelector('a[href="/settings?section=feeds"]')?.textContent).toBe('去订阅源管理')
    expect(row.querySelector('button')).toBeNull()
    expect(dialog.querySelectorAll('li')).toHaveLength(2)
    expect(getRecommendations).toHaveBeenCalledExactlyOnceWith('pending')
  })

  it('采纳失败保留原行和原因，只有点重试才再次发送', async () => {
    acceptRecommendation.mockResolvedValueOnce({ success: false, error: '订阅源暂时不可达' })
      .mockResolvedValueOnce({ success: true, data: { id: '9', title: '新闻' } })
    const { row } = await openDiscovery()
    button('采纳', row).click()
    await flushPromises()
    expect(row.textContent).toContain('daily/news')
    expect(row.textContent).toContain('与专题相关')
    expect(row.textContent).not.toContain('已订阅')
    expect(row.querySelector('[role="alert"]')?.textContent).toBe('订阅失败：订阅源暂时不可达')
    expect(acceptRecommendation).toHaveBeenCalledExactlyOnceWith('42')
    button('重试', row).click()
    await flushPromises()
    expect(acceptRecommendation.mock.calls).toEqual([['42'], ['42']])
    expect(row.textContent).toContain('已订阅')
    expect(getRecommendations).toHaveBeenCalledExactlyOnceWith('pending')
  })

  it('忽略必须二次确认：取消和 Esc 不写且焦点回到忽略按钮，确认才移除该行', async () => {
    dismissRecommendation.mockResolvedValue({ success: true })
    const { open, dialog, row } = await openDiscovery()
    const ignore = button('忽略', row)
    ignore.click()
    await flushPromises()
    expect(dismissRecommendation).not.toHaveBeenCalled()
    const cancel = button('取消')
    const confirmation = cancel.closest<HTMLElement>('.app-dialog')!
    expect(confirmation.style.getPropertyValue('--dialog-w')).toBe('420px')
    expect(confirmation.textContent).toContain('忽略后这条推荐不再出现')
    expect(document.activeElement).toBe(cancel)
    cancel.click()
    await flushPromises()
    expect(dismissRecommendation).not.toHaveBeenCalled()
    expect(dialog.contains(row)).toBe(true)
    expect(document.activeElement).toBe(ignore)

    ignore.click()
    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(open.value).toBe(true)
    expect([...document.querySelectorAll('button')].some(el => el.textContent?.trim() === '确认忽略')).toBe(false)
    expect(dismissRecommendation).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(ignore)

    ignore.click()
    await flushPromises()
    button('确认忽略').click()
    await flushPromises()
    expect(dismissRecommendation).toHaveBeenCalledExactlyOnceWith('42')
    expect(acceptRecommendation).not.toHaveBeenCalled()
    expect(dialog.contains(row)).toBe(false)
    expect([...dialog.querySelectorAll('li strong')].map(el => el.textContent)).toEqual(['daily/notes'])
    expect(dialog.querySelector('[role="status"]')?.textContent).toBe('已忽略「daily/news」。')
    expect(getRecommendations).toHaveBeenCalledExactlyOnceWith('pending')

    open.value = false
    await flushPromises()
    getRecommendations.mockResolvedValueOnce({ success: false, error: '读取失败' })
    open.value = true
    await flushPromises()
    expect([...document.querySelectorAll('[role="dialog"] li strong')].map(el => el.textContent)).toEqual(['daily/notes'])
    expect(dismissRecommendation).toHaveBeenCalledExactlyOnceWith('42')
  })

  it('忽略失败保留该行；点重试仍需先确认', async () => {
    dismissRecommendation.mockRejectedValue(new Error('暂时无法连接'))
    const { dialog, row } = await openDiscovery()
    button('忽略', row).click()
    await flushPromises()
    button('确认忽略').click()
    await flushPromises()
    expect(dialog.contains(row)).toBe(true)
    expect(row.querySelector('[role="alert"]')?.textContent).toBe('忽略失败：暂时无法连接')
    button('重试', row).click()
    await flushPromises()
    expect(button('确认忽略')).toBeTruthy()
    expect(dismissRecommendation).toHaveBeenCalledExactlyOnceWith('42')
    button('取消').click()
    await flushPromises()
  })

  it('提交搜索后用文章行展示结果，可直接把选中条目交给阅读层', async () => {
    search.mockResolvedValue({ success: true, data: {
      hits: [{ article: { id: '1', feedId: '2', title: '运河新闻' }, hitReasons: [], archived: false }], total: 1, page: 1,
    } })
    const { open, read } = mountDialog('search')
    open.value = true
    await flushPromises()
    expect(getRecommendations).not.toHaveBeenCalled()
    expect(search).not.toHaveBeenCalled()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelector('a[href="/search"]')?.textContent).toBe('打开完整搜索')
    const input = dialog.querySelector('input')!
    input.value = '运河'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ q: '运河' }))
    expect(dialog.querySelector('article')?.textContent).toBe('运河新闻')
    dialog.querySelector<HTMLButtonElement>('button[aria-label="阅读：运河新闻"]')!.click()
    expect(read).toHaveBeenCalledWith({ articleId: '1', feedId: '2' })
  })

  it.each([
    ['discovery', 'feed_discovery', '发现引擎'],
    ['search', 'embedding', '语义搜索引擎'],
  ] as const)('%s 区分引擎没配和连不上，健康或未知时不显示横幅', async (kind, capability, engine) => {
    getRecommendations.mockResolvedValue({ success: true, data: [] })
    const { open, snapshot } = mountDialog(kind)
    open.value = true
    await flushPromises()
    expect(notice()?.textContent).toContain(`${engine}没配`)
    expect(notice()?.querySelector('a')?.getAttribute('href')).toBe('/settings?section=capability-routes')
    const route = { capability, routeName: 'default', vendor: 'vendor', primaryModel: 'm', reachable: false }
    snapshot.value = { ...snapshot.value, aiHealthRoutes: [route] }
    await flushPromises()
    expect(notice()?.textContent).toContain(`${engine}连不上`)
    expect(notice()?.querySelector('a')?.getAttribute('href')).toBe('/settings?section=ai-providers')
    snapshot.value = { ...snapshot.value, aiHealthRoutes: [{ ...route, reachable: true }] }
    await flushPromises()
    expect(notice()).toBeNull()
    snapshot.value = { ...snapshot.value, pollReconciled: false, aiHealthRoutes: [] }
    await flushPromises()
    expect(notice()).toBeNull()
  })
})
