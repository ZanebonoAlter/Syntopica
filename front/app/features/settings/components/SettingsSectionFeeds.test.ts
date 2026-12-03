import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

// useGlobalSettings / useApiStore 在组件里是显式 import，mock 其模块即可。
// 返回值给真 ref（模板依赖顶层自动解包），其余方法给 vi.fn()。
// feedsByCategoryRef 经 hoisted 容器暴露：mock 工厂首次执行时创建，
// 深链测试 mount 后往里填数据触发 watch。
const mocks = vi.hoisted(() => ({
  feedsByCategoryRef: undefined as unknown as ReturnType<typeof ref<Record<string, unknown[]>>>,
  routeQueryRef: undefined as unknown as ReturnType<typeof ref<Record<string, string>>>,
  // apiStore.feeds 的替身：轮询据此判断是否还有 refreshing 源（store mock 用 getter 暴露，测试原地改数组）
  apiFeeds: [] as Array<{ id: string; refreshStatus?: string }>,
  refreshFeedMock: vi.fn(),
}))
// Iconify 的 Icon 在此只渲染占位；不 mock 会触发真实图标解析（mdi 未在本地缓存时联网），
// 单跑表现为长时间挂起 + ETIMEDOUT。
vi.mock('@iconify/vue', () => ({
  Icon: { template: '<i />' },
}))

vi.mock('~/composables/useGlobalSettings', async () => {
  const { ref } = await import('vue')
  mocks.feedsByCategoryRef = ref<Record<string, unknown[]>>({})
  return {
    useGlobalSettings: () => ({
      collapsedCategories: ref({}),
      loading: ref(false),
      error: ref<string | null>(null),
      success: ref<string | null>(null),
      feedSaveError: ref<string | null>(null),
      feedsByCategory: mocks.feedsByCategoryRef,
      categories: ref([]),
      refreshOptions: [],
      maxArticlesOptions: [],
      updateFeedSetting: vi.fn(),
      refreshFeed: mocks.refreshFeedMock,
      createCategoryAndAssign: vi.fn(),
      deleteFeed: vi.fn(),
    }),
  }
})

const fetchFeedsMock = vi.fn().mockResolvedValue(undefined)
vi.mock('~/stores/api', () => ({
  useApiStore: () => ({
    fetchFeeds: fetchFeedsMock,
    exportOpml: vi.fn(),
    get feeds() { return mocks.apiFeeds },
  }),
}))

vi.mock('~/api/feeds', () => ({
  useFeedsApi: () => ({
    getBoardHitStats: vi.fn().mockResolvedValue({ success: true, data: { items: [] } }),
  }),
}))

// 深链测试需要 useRoute 返回可控 query；默认无 feed 参数（mock 工厂首次执行时初始化）
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  const { ref } = await import('vue')
  mocks.routeQueryRef = ref<Record<string, string>>({})
  return {
    ...actual,
    useRoute: () => ({ query: mocks.routeQueryRef.value }),
  }
})

import SettingsSectionFeeds from './SettingsSectionFeeds.vue'

// 轮询用例需要按 stub 定义 findComponent 并手动 emit（字符串选择器返回 WrapperLike，无 vm）
const AddFeedDialogStub = { template: '<div class="stub-add-feed-dialog" />' }
const FeedDetailEditorStub = { template: '<div class="stub-feed-detail-editor" />' }

function mountSection(options: { attach?: boolean } = {}) {
  return mount(SettingsSectionFeeds, {
    attachTo: options.attach ? document.body : undefined,
    global: {
      stubs: {
        Icon: { template: '<i />' },
        FeedMasterList: { template: '<div class="stub-feed-master-list"><div class="feed-master__item--active" /></div>' },
        FeedDetailEditor: FeedDetailEditorStub,
        AddFeedDialog: AddFeedDialogStub,
        AddCategoryDialog: { template: '<div class="stub-add-category-dialog" />' },
        ImportOpmlDialog: { template: '<div class="stub-import-opml-dialog" />' },
      },
    },
  })
}

describe('SettingsSectionFeeds 订阅源管理工具条', () => {
  beforeEach(() => {
    fetchFeedsMock.mockClear()
    mocks.feedsByCategoryRef.value = {}
    mocks.routeQueryRef.value = {}
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('渲染 4 个管理入口：添加订阅源 / 添加分类 / 导入 / 导出', () => {
    const wrapper = mountSection()
    const buttons = wrapper.findAll('.feeds-toolbar__btn')
    expect(buttons).toHaveLength(4)
    const labels = buttons.map(b => b.text())
    expect(labels).toContain('添加订阅源')
    expect(labels).toContain('添加分类')
    expect(labels).toContain('导入')
    expect(labels).toContain('导出')
  })

  it('点击「添加订阅源」打开 AddFeedDialog', async () => {
    const wrapper = mountSection()
    expect(wrapper.find('.stub-add-feed-dialog').exists()).toBe(false)

    const btn = wrapper
      .findAll('.feeds-toolbar__btn')
      .find(b => b.text().includes('添加订阅源'))
    expect(btn).toBeTruthy()
    await btn!.trigger('click')

    expect(wrapper.find('.stub-add-feed-dialog').exists()).toBe(true)
  })

  it('点击「添加分类」打开 AddCategoryDialog', async () => {
    const wrapper = mountSection()
    const btn = wrapper
      .findAll('.feeds-toolbar__btn')
      .find(b => b.text().includes('添加分类'))
    await btn!.trigger('click')
    expect(wrapper.find('.stub-add-category-dialog').exists()).toBe(true)
  })

  it('点击「导入」打开 ImportOpmlDialog', async () => {
    const wrapper = mountSection()
    const btn = wrapper
      .findAll('.feeds-toolbar__btn')
      .find(b => b.text().includes('导入'))
    await btn!.trigger('click')
    expect(wrapper.find('.stub-import-opml-dialog').exists()).toBe(true)
  })
})

describe('SettingsSectionFeeds 深链定位（unify-feed-summary-toggles DL-1/DL-2）', () => {
  beforeEach(() => {
    fetchFeedsMock.mockClear()
    mocks.feedsByCategoryRef.value = {}
    mocks.routeQueryRef.value = {}
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('DL-1: ?feed=<存在id> 列表就绪后选中定位并滚动', async () => {
    mocks.routeQueryRef.value = { feed: 'f2', section: 'feeds' }
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView

    const wrapper = mountSection({ attach: true })
    // 列表尚未就绪：默认空态
    expect(wrapper.find('.feeds-detail__empty').exists()).toBe(true)

    // feeds 就绪后触发深链 watch（FeedDetailEditor 被 stub，选中后由空态切换为编辑器 stub）
    mocks.feedsByCategoryRef.value = {
      分类A: [
        { id: 'f1', title: 'F1', url: 'https://example.com/1', category: '', description: '' },
        { id: 'f2', title: 'F2', url: 'https://example.com/2', category: '', description: '' },
      ],
    }
    await vi.dynamicImportSettled()
    await new Promise(r => setTimeout(r, 0))

    expect(wrapper.find('.stub-feed-detail-editor').exists()).toBe(true)
    expect(scrollIntoView).toHaveBeenCalled()
  })

  it('DL-2: ?feed=<不存在id> 优雅降级到默认视图，不报错', async () => {
    mocks.routeQueryRef.value = { feed: 'gone', section: 'feeds' }
    Element.prototype.scrollIntoView = vi.fn()

    const wrapper = mountSection()
    mocks.feedsByCategoryRef.value = {
      分类A: [{ id: 'f1', title: 'F1', url: 'https://example.com/1', category: '', description: '' }],
    }
    await vi.dynamicImportSettled()
    await new Promise(r => setTimeout(r, 0))

    // 目标不存在：落默认视图（无选中 → 空态），不报错
    expect(wrapper.find('.feeds-detail__empty').exists()).toBe(true)
    expect(wrapper.find('.stub-feed-detail-editor').exists()).toBe(false)
  })
})

describe('SettingsSectionFeeds 「刷新中…」有界轮询（fix-feed-create-untitled-empty-category D7 / review R-2）', () => {
  const refreshing = (id: string) => ({ id, refreshStatus: 'refreshing' })

  async function openAddFeedDialog(wrapper: ReturnType<typeof mountSection>) {
    const btn = wrapper
      .findAll('.feeds-toolbar__btn')
      .find(b => b.text().includes('添加订阅源'))
    await btn!.trigger('click')
    return wrapper.findComponent(AddFeedDialogStub)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    fetchFeedsMock.mockClear()
    mocks.refreshFeedMock.mockClear()
    mocks.apiFeeds.length = 0
    mocks.feedsByCategoryRef.value = {}
    mocks.routeQueryRef.value = {}
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('@added 后列表里有 refreshing 源 → 每 2s 重取一次，直到某次返回没有 refreshing 就不再调', async () => {
    const wrapper = mountSection()
    await flushPromises()
    expect(fetchFeedsMock).toHaveBeenCalledTimes(1) // 挂载拉取；此时无 refreshing，不起轮询

    mocks.apiFeeds.push(refreshing('f1'))
    const dialog = await openAddFeedDialog(wrapper)
    dialog.vm.$emit('added')
    await flushPromises()
    expect(fetchFeedsMock).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(4)

    mocks.apiFeeds[0]!.refreshStatus = 'idle' // 首刷结束
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(20000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(5) // 已收敛，不再增长
  })

  it('一直 refreshing → 到 60s 上限后停止轮询', async () => {
    mocks.apiFeeds.push(refreshing('f1'))
    mountSection()
    await flushPromises()
    expect(fetchFeedsMock).toHaveBeenCalledTimes(1) // 挂载拉取后即起轮询

    await vi.advanceTimersByTimeAsync(60000) // 2s × 30 次
    expect(fetchFeedsMock).toHaveBeenCalledTimes(31)
    await vi.advanceTimersByTimeAsync(60000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(31) // 到顶后不再增长
  })

  it('卸载后不再触发 fetchFeeds（定时器被清）', async () => {
    mocks.apiFeeds.push(refreshing('f1'))
    const wrapper = mountSection()
    await flushPromises()
    expect(fetchFeedsMock).toHaveBeenCalledTimes(1)

    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(10000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(1)
  })

  it('列表里没有 refreshing 源时 @added 不起轮询（fetchFeeds 只被调预期次数）', async () => {
    const wrapper = mountSection()
    await flushPromises()
    const dialog = await openAddFeedDialog(wrapper)
    dialog.vm.$emit('added')
    await flushPromises()

    expect(fetchFeedsMock).toHaveBeenCalledTimes(2) // 挂载 + @added，仅此两次
    await vi.advanceTimersByTimeAsync(10000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(2)
  })

  it('详情面板手动刷新后同样起轮询', async () => {
    mocks.routeQueryRef.value = { feed: 'f1' }
    const wrapper = mountSection()
    await flushPromises()
    expect(fetchFeedsMock).toHaveBeenCalledTimes(1)

    mocks.feedsByCategoryRef.value = {
      分类A: [{ id: 'f1', title: 'F1', url: 'https://example.com/1', category: '', description: '' }],
    }
    await flushPromises()
    mocks.apiFeeds.push(refreshing('f1'))
    wrapper.findComponent(FeedDetailEditorStub).vm.$emit('refresh-feed', 'f1')
    await flushPromises()
    expect(mocks.refreshFeedMock).toHaveBeenCalledWith('f1')

    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchFeedsMock).toHaveBeenCalledTimes(2)
  })
})
