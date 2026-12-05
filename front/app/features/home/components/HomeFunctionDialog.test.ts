import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import type { HomeMapSnapshot } from '~/api'
import type { DiscoveryRecommendation } from '~/types/discovery'
import { useHomeMapApi } from '~/api/homeMap'
import type { HomeMapData } from '../composables/useHomeMapData'
import HomeFunctionDialog from './HomeFunctionDialog.vue'

const { getRecommendations, search } = vi.hoisted(() => ({ getRecommendations: vi.fn(), search: vi.fn() }))
vi.mock('~/api/discovery', () => ({ useDiscoveryApi: () => ({ getRecommendations }) }))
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
      recommendations.value = result.data ?? null
      return recommendations.value
    },
  } as HomeMapData
  const read = vi.fn()
  const wrapper = mount(defineComponent(() => () => open.value ? h(HomeFunctionDialog, { kind, data, onOpenReading: read }) : null), {
    attachTo: document.body,
    global: { components: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
  cleanup.push(() => wrapper.unmount())
  return { open, snapshot, read }
}

function notice() {
  return document.querySelector('[data-home-function-notice]')
}

describe('首页功能弹窗', () => {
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
    ['discovery', 'feed_discovery', '发现引擎未配置 · 刷新与问答会失败，候选目录仍可浏览'],
    ['search', 'embedding', '语义搜索未配置，仅关键词可用'],
  ] as const)('%s 只在对应能力不可达时显示横幅，两条去配 AI 入口', async (kind, capability, message) => {
    getRecommendations.mockResolvedValue({ success: true, data: [] })
    const { open, snapshot } = mountDialog(kind)
    open.value = true
    await flushPromises()
    expect(notice()?.textContent).toContain(message)
    expect(notice()?.querySelector('a')?.getAttribute('href')).toBe('/settings?section=capability-routes')
    const route = { capability, routeName: 'default', vendor: 'vendor', primaryModel: 'm', reachable: false }
    snapshot.value = { ...snapshot.value, aiHealthRoutes: [route] }
    await flushPromises()
    expect(notice()?.querySelector('a')?.getAttribute('href')).toBe('/settings?section=ai-providers')
    snapshot.value = { ...snapshot.value, aiHealthRoutes: [{ ...route, reachable: true }] }
    await flushPromises()
    expect(notice()).toBeNull()
  })
})
