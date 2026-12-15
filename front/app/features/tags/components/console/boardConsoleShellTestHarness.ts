/**
 * BoardConsoleShell 与右轨视图切换套件共用装配。
 *
 * `vi.mock` 按 Vitest 约定提升到本模块顶部，故测试文件只要先 import 本 harness 再 import
 * 组件，mock 一定先注册；fixture 由本文件转出，子套件无需二次引用。
 */
import './vitest.consoleStubs'
import { afterEach, beforeEach, vi } from 'vitest'
import { reactive } from 'vue'
import { mount } from '@vue/test-utils'
const routeState = reactive<{ query: Record<string, unknown>, params: Record<string, string>, path: string }>({
  query: {},
  params: { boardId: '1974' },
  path: '/tags/1974',
})
function applyQuery(to: { query: Record<string, unknown> }): Promise<void> {
  routeState.query = { ...to.query }
  return Promise.resolve()
}

const router = {
  push: vi.fn(() => Promise.resolve()),
  replace: vi.fn(applyQuery),
}

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => router,
}))

const getBoardKeyEvents = vi.hoisted(() => vi.fn())
vi.mock('~/api/boardKeyEvents', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/api/boardKeyEvents')>()
  return {
    ...original,
    useBoardKeyEventsApi: () => ({ getBoardKeyEvents }),
  }
})

const getBoards = vi.fn()
const getBoardHealthCheckup = vi.fn()
const addComposition = vi.fn()
const getComposition = vi.fn()
const removeFromComposition = vi.fn()
const getBoardSourceBreakdown = vi.fn()
const listWatches = vi.fn()
const listBoardTopics = vi.fn()
const updateTopic = vi.fn()
const getLaneDynamics = vi.fn()
const getBoardArticles = vi.fn()
const getBoardSectionTimeline = vi.fn()
const getBoardDailyReports = vi.fn()
const getDailyReportDetail = vi.fn()
const getOverview = vi.fn()
const openArticlePreviewMock = vi.hoisted(() => vi.fn())
const mediaControl = vi.hoisted(() => ({ set: (_value: boolean) => {} }))

vi.mock('~/api/semanticBoards', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/api/semanticBoards')>()
  return {
    ...original,
    useSemanticBoardsApi: () => ({
      getBoards,
      getBoardHealthCheckup,
      addComposition,
      getComposition,
      removeFromComposition,
      getBoardSourceBreakdown,
      getBoardArticles,
    }),
    useBoardRadarApi: () => ({ getOverview }),
  }
})
vi.mock('~/api/topicWatches', () => ({
  useTopicWatchesApi: () => ({ listWatches }),
}))
vi.mock('~/api/laneDynamics', () => ({
  useLaneDynamicsApi: () => ({ getLaneDynamics }),
}))
vi.mock('~/api/dailyReports', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/api/dailyReports')>()
  return {
    ...original,
    useDailyReportsApi: () => ({
      getBoardDailyReports,
      getDailyReportDetail,
      getBoardSectionTimeline,
      listBoardTopics,
      updateTopic,
    }),
  }
})
vi.mock('~/composables/useNotify', () => ({
  useNotify: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}))
vi.mock('~/composables/useMediaQuery', async () => {
  const { ref } = await import('vue')
  const narrow = ref(false)
  mediaControl.set = (value: boolean) => { narrow.value = value }
  return { useIsNarrowViewport: () => narrow }
})
vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', template: '<span class="icon-stub" />' },
}))
vi.mock('~/components/ui/ThemeToggle.vue', () => ({
  default: { name: 'ThemeToggle', template: '<button data-testid="theme-toggle-stub" />' },
}))
vi.mock('../ArticlePreviewModal.vue', () => ({
  default: {
    name: 'ArticlePreviewModal',
    props: ['visible'],
    emits: ['close'],
    template: '<div data-testid="article-preview-stub" :data-visible="String(visible)" />',
  },
}))
vi.mock('~/components/dialog/TopicManageDialog.vue', () => ({
  default: { name: 'TopicManageDialog', props: ['modelValue', 'boardId'], template: '<div data-testid="topic-manage-stub" :data-open="String(modelValue)" :data-board="boardId" />' },
}))
vi.mock('../topic-watch/WatchManagePanel.vue', () => ({
  default: {
    name: 'WatchManagePanel',
    props: ['modelValue', 'boardId'],
    template: '<div data-testid="watch-panel-stub" :data-open="String(modelValue)" :data-board="boardId" />',
  },
}))
vi.mock('./BoardWideWorkface.vue', () => ({
  default: {
    name: 'BoardWideWorkface',
    props: ['open', 'tab', 'boardId', 'removedAuxIds'],
    emits: ['update:open', 'update:tab', 'locate-lane', 'open-watch-manage', 'open-topics', 'remove-composition'],
    template: '<div data-testid="workface-stub" :data-open="String(open)" :data-tab="tab" :data-board="boardId" :data-removed-count="(removedAuxIds || []).length">'
      + '<button data-testid="workface-remove" @click="$emit(\'remove-composition\', \'77\')" /></div>',
  },
}))
vi.mock('./BoardComposeOverlay.vue', () => ({
  default: {
    name: 'BoardComposeOverlay',
    props: ['boardId', 'boardLabel'],
    emits: ['close', 'saved'],
    template: '<div data-testid="compose-stub" />',
  },
}))
vi.mock('~/features/tags/composables/useTagsPage', async () => {
  const { ref } = await import('vue')
  return {
    useTagsPage: () => ({
      showArticlePreview: ref(false),
      selectedPreviewArticle: ref(null),
      previewArticles: ref([]),
      loadingPreviewArticle: ref(false),
      openArticlePreview: openArticlePreviewMock,
      closeArticlePreview: vi.fn(),
      handleArticleFavorite: vi.fn(),
      handleArticleUpdate: vi.fn(),
    }),
  }
})

import BoardConsoleShell from './BoardConsoleShell.vue'
import { BOARD_LABEL, overview, reportList, reportDetail, response } from './boardConsoleShellFixtures'

const mounted: Array<{ unmount: () => void }> = []

function mountShell(boardId = 1974) {
  const wrapper = mount(BoardConsoleShell, {
    props: { boardId },
    attachTo: document.body,
    global: {
      stubs: {
        NuxtLink: {
          name: 'NuxtLink',
          props: ['to'],
          template: '<a :href="to" @click.prevent="$emit(\'click\')"><slot /></a>',
        },
        DailyReportGenerateDialog: {
          name: 'DailyReportGenerateDialog',
          props: ['visible', 'boards', 'initialDate', 'initialBoardId'],
          emits: ['cancel', 'completed', 'window-floor-change'],
          template: '<div data-testid="generate-stub" :data-visible="String(visible)" :data-date="initialDate ?? \'\'" :data-board="initialBoardId ?? \'\'" />',
        },
        AppDialog: { name: 'AppDialog', props: ['modelValue'], template: '<div><slot /></div>' },
      },
    },
  })
  mounted.push(wrapper)
  return wrapper
}

/** 每个 describe 内调用一次：注册通用 afterEach（卸载窗口/清 body/media 复位）与 beforeEach（重置 mock）。 */
export function installShellTestHooks(): void {
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount()
    document.body.innerHTML = ''
    mediaControl.set(false)
  })

  beforeEach(() => {
    routeState.query = {}
    routeState.params = { boardId: '1974' }
    routeState.path = '/tags/1974'
    router.push.mockClear()
    router.replace.mockClear()
    router.replace.mockImplementation(applyQuery)
    window.sessionStorage.clear()
    openArticlePreviewMock.mockClear()
    getBoardKeyEvents.mockReset().mockResolvedValue({ success: true, data: { events: [] } })
    getBoards.mockReset().mockResolvedValue({
      success: true,
      data: {
        items: [
          { id: 1974, label: BOARD_LABEL, tag_count: 128 },
          { id: 1975, label: 'AI 与机器学习', tag_count: 96 },
        ],
        total: 2,
      },
  })
  getLaneDynamics.mockReset().mockResolvedValue({ success: true, data: response() })
  getOverview.mockReset().mockResolvedValue(overview())
  getBoardDailyReports.mockReset().mockResolvedValue(reportList())
  getDailyReportDetail.mockReset().mockResolvedValue(reportDetail())
  getBoardHealthCheckup.mockReset().mockResolvedValue({
    success: true,
    data: { latest: null, trend: [] },
  })
  addComposition.mockReset()
  getComposition.mockReset().mockResolvedValue({
    success: true,
    data: { items: [], composites: [], total: 0 },
  })
  removeFromComposition.mockReset()
  getBoardSourceBreakdown.mockReset().mockResolvedValue({
    success: true,
    data: { total_articles: 0, source_count: 0, sources: [] },
  })
  listWatches.mockReset().mockResolvedValue({ success: true, data: [] })
  listBoardTopics.mockReset().mockResolvedValue({ success: true, data: { topics: [] } })
  updateTopic.mockReset().mockResolvedValue({ success: true, data: null })
  getBoardArticles.mockReset().mockResolvedValue({
    success: true,
    data: [],
    pagination: { pages: 1 },
  })
  getBoardSectionTimeline.mockReset().mockResolvedValue({
    success: true,
    data: { sections: [], relations: [] },
  })
  })
}


export {
  routeState,
  router,
  applyQuery,
  mediaControl,
  openArticlePreviewMock,
  mounted,
  mountShell,
  getBoardKeyEvents,
  getBoards,
  getBoardHealthCheckup,
  addComposition,
  getComposition,
  removeFromComposition,
  getBoardSourceBreakdown,
  listWatches,
  listBoardTopics,
  updateTopic,
  getLaneDynamics,
  getBoardArticles,
  getBoardSectionTimeline,
  getBoardDailyReports,
  getDailyReportDetail,
  getOverview,
}

export * from './boardConsoleShellFixtures'
