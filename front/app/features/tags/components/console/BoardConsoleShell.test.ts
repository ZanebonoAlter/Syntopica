import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import AppConfirmDialog from '~/components/ui/AppConfirmDialog.vue'
import {
  installShellTestHooks,
  getBoardKeyEvents,
  mountShell,
  mounted,
  routeState,
  getLaneDynamics,
  getOverview,
  getBoardDailyReports,
  BOARD_LABEL,
  emptyResponse,
  overview,
  response,
  TODAY,
  router,
  mediaControl,
  getBoards,
  getBoardHealthCheckup,
  applyQuery,
  getDailyReportDetail,
  openArticlePreviewMock,
  poolResponse,
  lane,
  removeFromComposition,
  getComposition,
  reportDetail,
  getBoardSectionTimeline,
  listBoardTopics,
  updateTopic,
} from './boardConsoleShellTestHarness'
import {
  EARLIER,
  detail,
  laneSection,
  mature,
  mockDetails,
  mountReady,
  otherSectionA,
  otherSectionB,
  reportIndex,
  section,
  thread,
} from './boardConsoleShellOtherFixtures'
import ObservationMatrix from './ObservationMatrix.vue'
import ObservationRangeControls from './ObservationRangeControls.vue'
import LaneChronicle from './LaneChronicle.vue'

describe('BoardConsoleShell — 骨架与最新日报独立锚', () => {
  installShellTestHooks()

  it('渲染顶栏/三区/版块栏；最新日报来自版块 report 元信息', async () => {
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-breadcrumb"]').text()).toContain('叙事工坊')
    expect(wrapper.text()).toContain(BOARD_LABEL)
    expect(wrapper.find('[data-testid="board-rail"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="lane-evolution"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-context-rail"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-rail-item-1974"]').classes()).toContain('is-active')
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/23')
  })

  it('0 active 泳道但已有日报：报日入口仍可见；旧横幅不再出现，网格内联与其他话题组在场，且不被泳道最大日替代', async () => {
    getLaneDynamics.mockResolvedValue({ success: true, data: emptyResponse() })
    getOverview.mockResolvedValue(overview('2026-10-24'))
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/24')
    expect(wrapper.find('[data-testid="console-no-lanes-fallback"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="matrix-empty-no-lanes"]').text()).toContain('0 正式泳道')
    expect(wrapper.find('[data-testid="other-topics-group"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="console-fallback-report"]').exists()).toBe(false)
    await wrapper.find('[data-testid="console-today-report"]').trigger('click')
    expect(router.push).toHaveBeenCalledWith({ path: '/tags/1974/2026-10-24', query: {} })
  })

  it('R28：生成完成先刷新独立元信息再刷新 A；新报告日进入头部与源 axis', async () => {
    const newDay = '2026-10-24'
    getOverview
      .mockResolvedValueOnce(overview(TODAY))
      .mockResolvedValue(overview(newDay))
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/23')

    wrapper.findComponent({ name: 'DailyReportGenerateDialog' }).vm.$emit('completed')
    await flushPromises()
    await flushPromises()
    expect(getOverview).toHaveBeenCalledTimes(2)
    expect(getLaneDynamics).toHaveBeenLastCalledWith(1974, 14)
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/24')
    expect(wrapper.find(`[data-testid="matrix-cell-10-${newDay}"]`).exists()).toBe(true)
  })

  it('R28：生成对话框关闭也刷新元信息与 A（失败不丢旧值）', async () => {
    getOverview
      .mockResolvedValueOnce(overview(TODAY))
      .mockResolvedValue(overview('2026-10-25'))
    const wrapper = mountShell()
    await flushPromises()
    wrapper.findComponent({ name: 'DailyReportGenerateDialog' }).vm.$emit('cancel')
    await flushPromises()
    await flushPromises()
    expect(getOverview).toHaveBeenCalledTimes(2)
    expect(getLaneDynamics).toHaveBeenLastCalledWith(1974, 14)
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/25')
  })

  it('R28：0 active 泳道也随候选新日报更新头部；不靠 active 最大日', async () => {
    getOverview
      .mockResolvedValueOnce(overview(TODAY))
      .mockResolvedValue(overview('2026-10-25'))
    getLaneDynamics
      .mockResolvedValueOnce({ success: true, data: response() })
      .mockResolvedValue({ success: true, data: emptyResponse() })
    const wrapper = mountShell()
    await flushPromises()

    wrapper.findComponent({ name: 'DailyReportGenerateDialog' }).vm.$emit('completed')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/25')
    expect(wrapper.find('[data-testid="console-no-lanes-fallback"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="matrix-empty-no-lanes"]').text()).toContain('0 正式泳道')
  })

  it('R28：显式刷新元信息失败保留上次成功值并标陈旧，重试按钮在场', async () => {
    getOverview.mockResolvedValueOnce(overview(TODAY))
    const wrapper = mountShell()
    await flushPromises()
    getOverview.mockResolvedValue({ success: false, error: 'overview 500' })
    getBoardDailyReports.mockResolvedValue({ success: false, error: '列表 500' })

    await wrapper.find('[data-testid="console-refresh"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/23')
    expect(wrapper.find('[data-testid="console-refresh"]').text()).toContain('元信息陈旧')
    expect(wrapper.find('[data-testid="console-refresh"]').attributes('title')).toContain('保留上次成功元信息')

    getOverview.mockResolvedValue(overview('2026-10-25'))
    await wrapper.find('[data-testid="console-refresh"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-today-report"]').text()).toContain('10/25')
    expect(wrapper.find('[data-testid="console-refresh"]').text()).not.toContain('元信息陈旧')
  })

  it('日报元信息两个来源都失败：按钮禁用且明确「不代表没有历史日报」', async () => {
    getOverview.mockResolvedValue({ success: false, error: 'overview 500' })
    getBoardDailyReports.mockResolvedValue({ success: false, error: '列表 500' })
    const wrapper = mountShell()
    await flushPromises()
    const button = wrapper.find('[data-testid="console-today-report"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.text()).toContain('元信息未取到')
    expect(button.attributes('title')).toContain('不代表该版块没有历史日报')
  })

  it('R27：挂载/卸载不写全局 html 根字号（角色字号由组件局部承担）', async () => {
    const previous = document.documentElement.style.fontSize
    document.documentElement.style.fontSize = '17px'
    const wrapper = mountShell()
    await flushPromises()
    expect(document.documentElement.style.fontSize).toBe('17px')
    wrapper.unmount()
    mounted.pop()
    expect(document.documentElement.style.fontSize).toBe('17px')
    document.documentElement.style.fontSize = previous
  })

  it('?lane= 指向休眠泳道：自动展开并选中（1.3/MD-7）', async () => {
    routeState.query = { lane: '12' }
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="matrix-lane-12"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="lane-evolution"]').text()).toContain('休眠线 C')
  })

  it('点泳道名切换选中并写 query（1.3）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find('[data-testid="matrix-lane-11"]').trigger('click')
    expect(routeState.query.lane).toBe('11')
    expect(wrapper.find('[data-testid="lane-evolution"]').text()).toContain('主线 B')
  })
})

describe('BoardConsoleShell — 版块切换/归档/失败态', () => {
  installShellTestHooks()

  it('切版块：push 新路由、重取数据并清选中日', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find(`[data-testid="matrix-cell-10-${TODAY}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain(TODAY)

    await wrapper.find('[data-testid="board-rail-item-1975"]').trigger('click')
    expect(router.push).toHaveBeenCalledWith('/tags/1975')

    routeState.params = { boardId: '1975' }
    routeState.path = '/tags/1975'
    await wrapper.setProps({ boardId: 1975 })
    await flushPromises()
    // 新板块 A 档重取（末位还有首屏背景曲线预取的 365 池请求，故不用「最后一次调用」断言）
    expect(getLaneDynamics).toHaveBeenCalledWith(1975, 14)
  })

  it('归档视图可切换：矩阵卸载、归档挂载，切回不重取泳道（R-9）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    const callsBefore = getLaneDynamics.mock.calls.length
    await wrapper.find('[data-testid="console-view-archive"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="board-archive"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lane-chronicle"]').exists()).toBe(false)
    expect(getLaneDynamics.mock.calls.length).toBe(callsBefore)

    await wrapper.find('[data-testid="console-view-matrix"]').trigger('click')
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(true)
    expect(getLaneDynamics.mock.calls.length).toBe(callsBefore)
  })

  it('矩阵加载失败：内联错误但右轨照常（2.5）', async () => {
    getLaneDynamics.mockResolvedValue({ success: false, error: '泳道接口挂了' })
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="matrix-error"]').text()).toContain('泳道接口挂了')
    expect(wrapper.find('[data-testid="board-context-rail"]').exists()).toBe(true)
  })

  it('健康刷新失败保留上次快照（stale）而不是伪空 0', async () => {
    getBoardHealthCheckup
      .mockResolvedValueOnce({
        success: true,
        data: {
          latest: {
            id: 1,
            semantic_board_id: 1974,
            checked_at: '2026-10-23T23:00:00+08:00',
            metrics: { board: { matched_tags: 10, reason_dist: {}, ghost_matches: 0, vector_missing: 0 }, labels: [] },
            uncaptured_candidates: [],
            llm_score: 82,
            llm_comment: '构成贴合。',
            created_at: '',
          },
          trend: [],
        },
      })
      .mockResolvedValueOnce({ success: false, error: '刷新挂了' })
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="rail-health-score"]').text()).toBe('82')

    // 成功后刷新失败：保留上次快照并标 stale（首错才是空态，不伪 0）
    await wrapper.find('[data-testid="rail-health-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="rail-health-stale"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="rail-health-score"]').text()).toBe('82')
  })

  it('版块栏加载失败：重试重新拉取', async () => {
    getBoards.mockReset()
      .mockResolvedValueOnce({ success: false, error: '版块列表挂了' })
      .mockResolvedValueOnce({ success: true, data: { items: [{ id: 1974, label: '中东', tag_count: 1 }], total: 1 } })
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="board-rail-retry"]').exists()).toBe(true)
    await wrapper.find('[data-testid="board-rail-retry"]').trigger('click')
    await flushPromises()
    expect(getBoards).toHaveBeenCalledTimes(2)
  })

  // ── 关键事件视图（add-key-event-matrix-view 3.x）──────────────────────────

  it('关键事件视图可切换：保留选中态与观察窗、URL 写 ?view=events、切回矩阵删除该键', async () => {
    getBoardKeyEvents.mockReset().mockResolvedValue({ success: true, data: { events: [] } })
    const wrapper = mountShell()
    await flushPromises()
    // 先在矩阵选中一个格（lane + date 落 query）
    await wrapper.find(`[data-testid="matrix-cell-10-${TODAY}"]`).trigger('click')
    await flushPromises()
    expect(routeState.query.lane).toBeDefined()

    await wrapper.find('[data-testid="console-view-events"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="key-event-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(false)
    // 分段按钮 aria-pressed 跟随当前视图
    expect(wrapper.find('[data-testid="console-view-events"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-testid="console-view-matrix"]').attributes('aria-pressed')).toBe('false')
    // 切换 MUST NOT 重置选中泳道/选中日/观察窗（D6/spec）
    expect(routeState.query.lane).toBeDefined()
    expect(routeState.query.view).toBe('events')
    expect(routeState.query.days).toBeUndefined()
    // A 档不因视图切换重取
    const callsBefore = getLaneDynamics.mock.calls.length
    await wrapper.find('[data-testid="console-view-matrix"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="console-view-matrix"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-testid="console-view-events"]').attributes('aria-pressed')).toBe('false')
    expect(routeState.query.view).toBeUndefined()
    expect(routeState.query.lane).toBeDefined()
    expect(getLaneDynamics.mock.calls.length).toBe(callsBefore)
  })

  it('URL ?view=events 直接进入事件视图；非法值回落 matrix', async () => {
    getBoardKeyEvents.mockReset().mockResolvedValue({ success: true, data: { events: [] } })
    routeState.query = { view: 'events' }
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="key-event-view"]').exists()).toBe(true)
    wrapper.unmount()

    routeState.query = { view: 'bogus' }
    const wrapper2 = mountShell()
    await flushPromises()
    expect(wrapper2.find('[data-testid="key-event-view"]').exists()).toBe(false)
    expect(wrapper2.find('[data-testid="board-matrix"]').exists()).toBe(true)
  })

  it('窄屏（<768px）不渲染关键事件按钮与视图，沿用版块摘要降级', async () => {
    getBoardKeyEvents.mockReset().mockResolvedValue({ success: true, data: { events: [] } })
    const wrapper = mountShell()
    await flushPromises()
    mediaControl.set(true)
    await flushPromises()
    // 窄屏：关键事件按钮与视图都不渲染（矩阵按钮是既有全宽入口，不在本 change 范围）
    expect(wrapper.find('[data-testid="console-view-events"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="key-event-view"]').exists()).toBe(false)
    // 窄屏摘要（BoardNarrowSummary）照常
    expect(wrapper.find('[data-testid="board-narrow-summary"]').exists()).toBe(true)
  })

  it('窄屏 + ?view=events 深链：回落矩阵（不渲染事件视图），阅读槽与窄屏摘要照常（review R-8）', async () => {
    getBoardKeyEvents.mockReset().mockResolvedValue({ success: true, data: { events: [] } })
    mediaControl.set(true)
    routeState.query = { view: 'events' }
    const wrapper = mountShell()
    await flushPromises()

    // 窄屏深链不得把用户卡在空舞台：不进事件视图形态
    expect(wrapper.find('[data-testid="key-event-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-narrow-summary"]').exists(), '窄屏摘要照常').toBe(true)
    // 阅读槽不得被连带隐藏（否则窄屏下无处可读）
    const hasReadingSlot = wrapper.find('[data-testid="console-reading-empty"]').exists()
      || wrapper.find('[data-testid="lane-chronicle"]').exists()
      || wrapper.find('[data-testid="other-topic-reading"]').exists()
    expect(hasReadingSlot, '窄屏深链不得把阅读槽一起隐藏').toBe(true)
    // URL 与画面一致（不再挂在 events 上）
    expect(routeState.query.view).toBeUndefined()
  })
})

describe('BoardConsoleShell — 唯一选中日与就地下读', () => {
  installShellTestHooks()

  it('点有分区格：共享 selectedDate、编年就地显示全量真实 thread，不打开抽屉', async () => {
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="lane-chronicle"]').exists()).toBe(true)
    await wrapper.find(`[data-testid="matrix-cell-10-${TODAY}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(routeState.query.lane).toBe('10')
    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain(TODAY)
    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain('完整线索标题')
    expect(getDailyReportDetail).toHaveBeenCalledWith(60)
  })

  it('编年文章主点击接既有站内原文 reader（不加导语中间层）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    wrapper.findComponent(LaneChronicle).vm.$emit('openArticle', '42')
    expect(openArticlePreviewMock).toHaveBeenCalledWith(42)
  })

  it('矩阵/演进/编年共用选中日：演进节点 click 改日，编年跟随', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find(`[data-testid="evolution-node-${TODAY}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain(TODAY)
  })
})

describe('BoardConsoleShell — 档 vs 自由观察范围', () => {
  installShellTestHooks()

  it('仅独立档按钮切 sourceDays；自由范围恰 7 日不换档、不重发其他档', async () => {
    const wrapper = mountShell()
    await flushPromises()
    const callsAfterInitial = getLaneDynamics.mock.calls.length
    const controls = wrapper.findComponent(ObservationRangeControls)

    controls.vm.$emit('commit', { start: '2026-10-17', end: '2026-10-23' })
    await flushPromises()
    expect(getLaneDynamics.mock.calls.length).toBe(callsAfterInitial)

    const tierButtons = wrapper.findAll('.orc-tier')
    const thirty = tierButtons.find(button => button.text().includes('30 天'))
    expect(thirty).toBeTruthy()
    await thirty!.trigger('click')
    await flushPromises()
    expect(getLaneDynamics).toHaveBeenLastCalledWith(1974, 30)
  })

  it('R29：B 池失败独立提示/重试；只重发 365，A/选中/范围不变，成功恢复历史', async () => {
    let poolOk = false
    getLaneDynamics.mockImplementation((_boardId: number, days: number) => Promise.resolve(
      days === 365
        ? (poolOk ? { success: true, data: poolResponse() } : { success: false, error: 'pool 500' })
        : { success: true, data: response() },
    ))
    const wrapper = mountShell()
    await flushPromises()
    const aCallsBefore = getLaneDynamics.mock.calls.filter(([, days]) => days === 14).length

    wrapper.findComponent(ObservationRangeControls).vm.$emit('commit', { start: '2026-06-15', end: '2026-10-23' })
    await flushPromises()
    await flushPromises()
    const notice = wrapper.find('[data-testid="matrix-pool-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('pool 500')
    const aCallsAfterFailure = getLaneDynamics.mock.calls.filter(([, days]) => days === 14).length
    const poolCallsAfterFailure = getLaneDynamics.mock.calls.filter(([, days]) => days === 365).length
    expect(wrapper.find('[data-testid="matrix-lane-10"]').classes()).toContain('is-selected')
    expect(wrapper.find('[data-testid="matrix-tier-note"]').text()).toBe('历史仅补数据，泳道名单不变')
    expect(routeState.query.start).toBe('2026-06-15')
    expect(routeState.query.end).toBe('2026-10-23')

    poolOk = true
    await wrapper.find('[data-testid="matrix-pool-retry"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(getLaneDynamics.mock.calls.filter(([, days]) => days === 365).length).toBe(poolCallsAfterFailure + 1)
    expect(getLaneDynamics.mock.calls.filter(([, days]) => days === 14).length).toBe(aCallsAfterFailure)
    expect(getLaneDynamics.mock.calls.filter(([, days]) => days === 14).length).toBe(aCallsBefore)
    expect(wrapper.find('[data-testid="matrix-pool-notice"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="matrix-cell-10-2026-06-15"]').exists()).toBe(true)
  })

  it('池首取失败：首屏即提示 + 可重试（不等用户拖出档窗；A 侧照常可读）', async () => {
    let poolOk = false
    getLaneDynamics.mockImplementation((_boardId: number, days: number) => Promise.resolve(
      days === 365
        ? (poolOk ? { success: true, data: poolResponse() } : { success: false, error: 'pool 500' })
        : { success: true, data: response() },
    ))
    const wrapper = mountShell()
    await flushPromises()
    // 用户未做任何拖动：池失败提示已出现（此前被 needsPool 门控，首屏静默）
    const notice = wrapper.find('[data-testid="matrix-pool-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('pool 500')
    // A 侧照常可读（名单/矩阵/选中泳道不受池失败影响）
    expect(wrapper.find('[data-testid="matrix-lane-10"]').exists()).toBe(true)
    // 重试成功 → 提示消失，历史格可读
    poolOk = true
    await wrapper.find('[data-testid="matrix-pool-retry"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="matrix-pool-notice"]').exists()).toBe(false)
  })

  it('池失败后切「近 1 年」档：池提示消失（365 档即池，无独立池可失败）', async () => {
    let poolFail = true
    getLaneDynamics.mockImplementation((_boardId: number, days: number) => Promise.resolve(
      days === 365
        ? (poolFail ? { success: false, error: 'pool 500' } : { success: true, data: poolResponse() })
        : { success: true, data: response() },
    ))
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="matrix-pool-notice"]').exists()).toBe(true)

    poolFail = false
    const yearButton = wrapper.findAll('.orc-tier').find(button => button.text().includes('近 1 年'))
    expect(yearButton).toBeTruthy()
    await yearButton!.trigger('click')
    await flushPromises()
    await flushPromises()
    // 365 档下没有独立的池可失败 → 提示条不得残留误述
    expect(wrapper.find('[data-testid="matrix-pool-notice"]').exists()).toBe(false)
  })

  it('R35：手动 deferred 导航未提交时，缓存续体已跑也不吃回旧 2 日范围', async () => {
    let hold365 = false
    let release365: (() => void) | null = null
    router.replace.mockImplementation((to: { query: Record<string, unknown> }) => {
      const apply = () => { routeState.query = { ...to.query } }
      if (hold365 && String(to.query?.days) === '365') {
        return new Promise<void>((resolve) => {
          release365 = () => { apply(); resolve() }
        })
      }
      apply()
      return Promise.resolve()
    })
    const wrapper = mountShell()
    await flushPromises()

    const tierButton = (label: string) => wrapper.findAll('.orc-tier').find(button => button.text().includes(label))!
    // 预热 365 缓存
    await tierButton('近 1 年').trigger('click')
    await flushPromises()
    await flushPromises()
    // 30 档自定义 2 日
    await tierButton('30 天').trigger('click')
    await flushPromises()
    wrapper.findComponent(ObservationRangeControls).vm.$emit('commit', { start: '2026-10-15', end: '2026-10-16' })
    await flushPromises()
    expect(routeState.query.start).toBe('2026-10-15')

    // 目标档已缓存；导航 deferred 未提交，query 仍旧，缓存续体先完成
    hold365 = true
    await tierButton('近 1 年').trigger('click')
    await flushPromises()
    await flushPromises()

    const range = wrapper.findComponent(ObservationRangeControls).props('range') as { start: string, end: string }
    const matrixAxis = wrapper.findComponent(ObservationMatrix).props('axis') as string[]
    expect(range.end).toBe(TODAY)
    expect(range.start).not.toBe('2026-10-15')
    expect(matrixAxis).toHaveLength(365)
    expect(routeState.query.days).toBe('30')
    expect(routeState.query.start).toBe('2026-10-15')
    expect(routeState.query.end).toBe('2026-10-16')
    expect(release365).not.toBeNull()

    // 真正提交导航后，默认范围/轴/URL 一致且旧 start/end 被替换
    release365!()
    await flushPromises()
    await flushPromises()
    expect(routeState.query.days).toBe('365')
    expect('start' in routeState.query).toBe(false)
    expect('end' in routeState.query).toBe(false)
    expect((wrapper.findComponent(ObservationRangeControls).props('range') as { start: string, end: string }).start).toBe(range.start)
    expect((wrapper.findComponent(ObservationMatrix).props('axis') as string[])).toHaveLength(365)
    router.replace.mockImplementation(applyQuery)
  })

  it('A 名单行随响应更新：切 30 档后新名单立即进入矩阵（computed 不冻结）', async () => {
    getLaneDynamics.mockImplementation((_boardId: number, days: number) => Promise.resolve({
      success: true,
      data: days === 30
        ? {
            window_days: 30,
            has_reports: true,
            lanes: [lane(77, '三十日新名单', { [TODAY]: 2 })],
            candidates: [],
          }
        : response(),
    }))
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.text()).toContain('主线 A')

    const thirty = wrapper.findAll('.orc-tier').find(button => button.text().includes('30 天'))
    await thirty!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('三十日新名单')
    // 断言范围限定在矩阵区（切 30 档后名单换成「三十日新名单」）：
    // 右轨「当日其他话题」子块（add-other-topics-to-context-rail）也会渲染分区名「主线 A」，
    // 那是右轨内容、与矩阵名单无关，故不拿整页文本断言。
    expect(wrapper.find('[data-testid="board-matrix"]').text()).not.toContain('主线 A')
  })
})

/**
 * BoardConsoleShell — 共享描述修复宿主接线（board-health-triage-advice seam C3 / tasks 3.4）。
 *
 * 接线链（真实既有链，不新写删除算法）：
 *   工作面 `remove-composition`（canonical 字符串 ID）
 *     → 壳层 `handleRemoveComposition` → Number(auxId)
 *     → 既有 `removeFromComposition(boardId, auxId)`（DELETE /semantic-boards/:id/composition/:auxId）
 *     → 成功才回填 `removedAuxIds`（工作面据此显示「已摘除」）；失败不谎称已摘除。
 *
 * 失败通知由既有链发一次（`useBoardComposition.removeLabel` 内 notifyError），壳层不叠加 toast。
 */

describe('BoardConsoleShell — 摘除接线（工作面 → 既有 DELETE 链 → 回填已摘除）', () => {
  installShellTestHooks()

  beforeEach(() => {
    removeFromComposition.mockReset().mockResolvedValue({ success: true, data: { board_id: 1974, auxiliary_label_id: 77 } })
    getComposition.mockResolvedValue({ success: true, data: { items: [], composites: [], total: 0 } })
  })

  it('工作面发出摘除 → 走既有 DELETE 链（数字 ID）→ 成功后回填 removedAuxIds', async () => {
    const wrapper = mountShell(1974)
    await wrapper.find('[data-testid="workface-remove"]').trigger('click')
    await flushPromises()

    expect(removeFromComposition).toHaveBeenCalledWith(1974, 77)
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-removed-count')).toBe('1')
  })

  it('摘除失败：不回填 removedAuxIds（不谎称已摘除）', async () => {
    removeFromComposition.mockResolvedValue({ success: false, error: '移除失败' })
    const wrapper = mountShell(1974)
    await wrapper.find('[data-testid="workface-remove"]').trigger('click')
    await flushPromises()

    expect(removeFromComposition).toHaveBeenCalledWith(1974, 77)
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-removed-count')).toBe('0')
  })
})

describe('BoardConsoleShell — 入口/管理/真实路由', () => {
  installShellTestHooks()

  it('撤旧窗口 select 与更多菜单；右轨无全局六项，无重复新建版块', async () => {
    routeState.query = { days: '7' }
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="console-window-select"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="console-more"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="gov-advanced"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-rail-add"]').exists()).toBe(false)
  })

  it('研究工作台走真实路由，并保存返回上下文（泳道/日期/档/范围/滚动）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find('[data-testid="console-view-research"]').trigger('click')
    expect(router.push).toHaveBeenCalledWith('/tags/1974/research')
    const stored = window.sessionStorage.getItem('syntopica:board-console:return:1974')
    expect(stored).not.toBeNull()
    const parsed = JSON.parse(stored!) as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['laneId', 'date', 'days', 'start', 'end', 'scrollTop'])
    expect(parsed).not.toHaveProperty('report')
    expect(parsed).not.toHaveProperty('annotation')
  })

  it('板块管理菜单：设置/构成进入单级宽工作面；泳道管理打开既有面板', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find('[data-testid="console-manage-settings"]').trigger('click')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-tab')).toBe('settings')

    await wrapper.find('[data-testid="console-manage-composition"]').trigger('click')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-tab')).toBe('quality')

    // 泳道实体管理项显示为「泳道管理」（lane-manual-correction-loop 6.4）
    const manageTopics = wrapper.find('[data-testid="console-manage-topics"]')
    expect(manageTopics.text()).toBe('泳道管理')
    await manageTopics.trigger('click')
    expect(wrapper.find('[data-testid="topic-manage-stub"]').attributes('data-open')).toBe('true')
  })

  it('中等宽度上下文入口打开同一工作面 context 页（不是空抽屉）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find('[data-testid="console-gov-toggle"]').trigger('click')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-tab')).toBe('context')
  })

  it('从阅读台返回：URL 显式 lane 优先，缓存恢复范围/日期/滚动，焦点回选中泳道', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 14,
      start: '2026-10-10',
      end: '2026-10-23',
      scrollTop: 120,
    }))
    routeState.query = { focus: 'report', lane: '11' }
    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()

    // URL 显式 lane 不被缓存覆盖；范围来自缓存并写回 URL；focus 消费后移除
    expect(routeState.query.lane).toBe('11')
    expect(routeState.query.start).toBe('2026-10-10')
    expect(routeState.query.end).toBe('2026-10-23')
    expect(routeState.query.focus).toBeUndefined()
    expect(wrapper.find('[data-testid="lane-evolution"]').text()).toContain('主线 B')
    expect(document.activeElement).toBe(wrapper.find('[data-testid="matrix-lane-11"]').element)
  })

  it('R30：异步 router 下返回上下文合并为一次完整 query，start/end/lane/days 不互相取消', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 14,
      start: '2026-10-10',
      end: '2026-10-23',
      scrollTop: 0,
    }))
    const applied: Array<Record<string, unknown>> = []
    router.replace.mockImplementation(async (to: { query: Record<string, unknown> }) => {
      await Promise.resolve()
      routeState.query = { ...to.query }
      applied.push({ ...to.query })
    })

    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()
    expect(applied.length).toBe(1)
    expect(applied[0]).toMatchObject({
      lane: '10',
      days: '14',
      start: '2026-10-10',
      end: '2026-10-23',
    })
    expect(routeState.query).toMatchObject({
      lane: '10',
      days: '14',
      start: '2026-10-10',
      end: '2026-10-23',
    })
    wrapper.unmount()
    mounted.pop()
    router.replace.mockImplementation(applyQuery)
  })

  it('R30：URL 显式范围/lane 与非法 days 优先，不被返回缓存覆盖', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 30,
      start: '2026-10-01',
      end: '2026-10-05',
      scrollTop: 0,
    }))
    routeState.query = { days: '8', start: '2026-10-10', end: '2026-10-23', lane: '11' }
    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()
    expect(getLaneDynamics).toHaveBeenCalledWith(1974, 14)
    expect(routeState.query.days).toBe('8')
    expect(routeState.query.start).toBe('2026-10-10')
    expect(routeState.query.end).toBe('2026-10-23')
    expect(routeState.query.lane).toBe('11')
    expect(wrapper.find('[data-testid="observation-range-feedback"]').text()).toContain('days 参数不合法')
  })

  it('R34：阅读 pending 不耗布局帧；详情就绪且内容增高后恢复深滚动', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 14,
      start: '2026-10-10',
      end: TODAY,
      scrollTop: 382,
    }))
    let resolveDetail!: (value: unknown) => void
    getDailyReportDetail.mockReturnValue(new Promise((resolve) => { resolveDetail = resolve }))
    const frames: FrameRequestCallback[] = []
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()
    const stage = wrapper.find('.console-stage').element as HTMLElement
    let scrollHeight = 402 // clientHeight 100 → max 302（旧失败位置）
    Object.defineProperty(stage, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(stage, 'scrollHeight', { get: () => scrollHeight, configurable: true })
    stage.scrollTop = 0

    // 详情仍未返回：不得开始布局恢复，也不得消耗任何帧
    for (let i = 0; i < 250 && frames.length > 0; i += 1) frames.shift()!(0)
    expect(frames).toHaveLength(0)
    expect(stage.scrollTop).toBe(0)

    resolveDetail(reportDetail())
    await flushPromises()
    await flushPromises()
    expect(frames.length).toBeGreaterThan(0)
    frames.shift()!(0)
    await nextTick()
    expect(stage.scrollTop).toBe(302)

    scrollHeight = 482 // 高度终态 → max 382
    frames.shift()!(0)
    await nextTick()
    expect(stage.scrollTop).toBe(382)
    expect(removeSpy.mock.calls.some(call => String(call[0]) === 'wheel')).toBe(true)

    rafSpy.mockRestore()
    removeSpy.mockRestore()
    cafSpy.mockRestore()
  })

  it('R34：pending 等详情期间 wheel 取消并摘监听，详情回来后不得强拉', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 14,
      start: '2026-10-10',
      end: TODAY,
      scrollTop: 382,
    }))
    let resolveDetail!: (value: unknown) => void
    getDailyReportDetail.mockReturnValue(new Promise((resolve) => { resolveDetail = resolve }))
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()
    const stage = wrapper.find('.console-stage').element as HTMLElement
    Object.defineProperty(stage, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(stage, 'scrollHeight', { value: 402, configurable: true })
    stage.scrollTop = 0

    // pending 建立即挂监听（不是等 settled 才挂）
    expect(addSpy.mock.calls.some(call => String(call[0]) === 'wheel')).toBe(true)
    window.dispatchEvent(new Event('wheel'))
    expect(removeSpy.mock.calls.some(call => String(call[0]) === 'wheel')).toBe(true)

    resolveDetail(reportDetail())
    await flushPromises()
    await flushPromises()
    expect(stage.scrollTop).toBe(0)

    addSpy.mockRestore()
    removeSpy.mockRestore()
  })

  it('reader 关闭回到打开前的焦点，不清空矩阵/日期/范围', async () => {
    const wrapper = mountShell()
    await flushPromises()
    const laneButton = wrapper.find('[data-testid="matrix-lane-10"]').element as HTMLElement
    laneButton.focus()
    wrapper.findComponent(LaneChronicle).vm.$emit('openArticle', '42')
    expect(openArticlePreviewMock).toHaveBeenCalledWith(42)
    wrapper.findComponent({ name: 'ArticlePreviewModal' }).vm.$emit('close')
    await flushPromises()
    expect(document.activeElement).toBe(laneButton)
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(true)
  })

  it('窄屏：不渲染矩阵/右轨，泳道摘要仍可换泳道并进入同一上下文工作面', async () => {
    mediaControl.set(true)
    const wrapper = mountShell()
    await flushPromises()
    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="board-narrow-summary"]').exists()).toBe(true)

    await wrapper.find('[data-testid="narrow-lane-11"]').trigger('click')
    expect(routeState.query.lane).toBe('11')

    await wrapper.find('[data-testid="narrow-open-context"]').trigger('click')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="workface-stub"]').attributes('data-tab')).toBe('context')
  })

  it('R31：非滚动 stage（手机/1280）保存实际 windowY，而不是 stage.scrollTop=0', async () => {
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
    const wrapper = mountShell()
    await flushPromises()
    const stage = wrapper.find('.console-stage').element as HTMLElement
    Object.defineProperty(stage, 'scrollHeight', { value: 100, configurable: true })
    Object.defineProperty(stage, 'clientHeight', { value: 200, configurable: true })
    await wrapper.find('[data-testid="console-view-research"]').trigger('click')
    const stored = JSON.parse(window.sessionStorage.getItem('syntopica:board-console:return:1974')!) as Record<string, unknown>
    expect(stored.scrollTop).toBe(120)
    wrapper.unmount()
    mounted.pop()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('R31：非滚动 stage 恢复用 window.scrollTo（单一宿主）', async () => {
    window.sessionStorage.setItem('syntopica:board-console:return:1974', JSON.stringify({
      laneId: '10',
      date: TODAY,
      days: 14,
      start: '2026-10-10',
      end: '2026-10-23',
      scrollTop: 120,
    }))
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 1000, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const wrapper = mountShell()
    await flushPromises()
    await flushPromises()
    expect(scrollSpy).toHaveBeenCalledWith(0, 120)
    scrollSpy.mockRestore()
    wrapper.unmount()
    mounted.pop()
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 0, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true })
  })

  it('R31：桌面真实滚动 stage 保存 stage.scrollTop（不混用 windowY）', async () => {
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
    const wrapper = mountShell()
    await flushPromises()
    const stage = wrapper.find('.console-stage').element as HTMLElement
    Object.defineProperty(stage, 'scrollHeight', { value: 500, configurable: true })
    Object.defineProperty(stage, 'clientHeight', { value: 200, configurable: true })
    stage.scrollTop = 80
    await wrapper.find('[data-testid="console-view-research"]').trigger('click')
    const stored = JSON.parse(window.sessionStorage.getItem('syntopica:board-console:return:1974')!) as Record<string, unknown>
    expect(stored.scrollTop).toBe(80)
    wrapper.unmount()
    mounted.pop()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('追踪管理只以 boardId 打开（rail 管理入口）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    await wrapper.find('[data-testid="rail-watch-manage"]').trigger('click')
    const panel = wrapper.find('[data-testid="watch-panel-stub"]')
    expect(panel.attributes('data-open')).toBe('true')
    expect(panel.attributes('data-board')).toBe('1974')

    // R33：话题候选接本板块话题管理，不误开新建泳道编排
    await wrapper.find('[data-testid="rail-topic-candidates"]').trigger('click')
    expect(wrapper.find('[data-testid="topic-manage-stub"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="topic-manage-stub"]').attributes('data-board')).toBe('1974')
    expect(wrapper.find('[data-testid="compose-stub"]').exists()).toBe(false)
  })

  it('新建泳道：打开编排态；保存后关闭并重取泳道（5.4）', async () => {
    const wrapper = mountShell()
    await flushPromises()
    const callsBefore = getLaneDynamics.mock.calls.length
    await wrapper.find('[data-testid="console-new-lane"]').trigger('click')
    expect(wrapper.find('[data-testid="compose-stub"]').exists()).toBe(true)

    wrapper.findComponent({ name: 'BoardComposeOverlay' }).vm.$emit('saved', { id: 300 })
    await flushPromises()
    expect(wrapper.find('[data-testid="compose-stub"]').exists()).toBe(false)
    expect(getLaneDynamics.mock.calls.length).toBe(callsBefore + 1)
  })
})

/**
 * BoardConsoleShell 集成用例（8C G4b）：真实 Shell → Body → Stage → Matrix/Narrow → OtherReading 链。
 *
 * 只 mock API/复杂弹层（见 harness），主链是真实组件：报日列头可选性、当日其他话题组默认态/行、
 * 单一阅读槽（其他阅读隐藏旧演进并抑制泳道高亮）、受控重试链（force 索引 → force 当日报告）、
 * 生成完成后的 lane 编年重建、内部归档同实例返回、窄屏同源报日条与观察带节点。
 * 不覆盖真实像素/触摸/服务端生成时序（归 8C.7）。fixture 见 `boardConsoleShellOtherFixtures.ts`。
 *
 * 末段「8E review R-41」是本轮回归：报日索引缺该日时，**已验证的观察记录日**（黄点）仍原子
 * 保留日期与阅读目标，不被选中日普通回落搬走（桌面列头 / 窄屏日期条 / 连续第二次点击）。
 */

/** 全局二次确认弹窗（`AppConfirmDialog`）的确认按钮——按文案定位，避开其他弹层的同名按钮。 */
function confirmAcceptButton(): HTMLButtonElement {
  const dialog = [...document.body.querySelectorAll('.app-dialog')]
    .find(el => el.querySelector('.confirm-dialog__message'))
  const button = dialog?.querySelector('.app-dialog__footer button:last-child') as HTMLButtonElement | undefined
  if (!button) throw new Error('未找到二次确认的确认按钮')
  return button
}

describe('BoardConsoleShell 集成 — 报日轴与当日其他话题组（真实组件链）', () => {
  installShellTestHooks()

  it('0 正式泳道：真实报日列头可点、其他组默认展开、真实分区可读，网格不被旧空态挡', async () => {
    getLaneDynamics.mockResolvedValue({ success: true, data: emptyResponse() })
    getBoardDailyReports.mockResolvedValue(reportIndex())
    mockDetails()

    const wrapper = await mountReady()

    // 报日索引接线：只有真实报日是 button，非报日仍是不可交互文本
    expect(wrapper.find(`[data-testid="matrix-dayhead-${TODAY}"]`).element.tagName).toBe('BUTTON')
    expect(wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`).element.tagName).toBe('BUTTON')
    expect(wrapper.find('[data-testid="matrix-dayhead-2026-10-22"]').element.tagName).toBe('DIV')

    // 0 正式泳道：组默认展开（不是大空态替换网格），真实行可见
    expect(wrapper.find('[data-testid="matrix-grid"]').exists()).toBe(true)
    const toggle = wrapper.find('[data-testid="other-topics-toggle"] button')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-testid="other-topic-row-1200"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="other-topic-row-1200"]').text()).toContain('别的分区甲')
    expect(wrapper.find('[data-testid="other-topics-count"]').text()).toContain('4 条线索')

    // 0 泳道且未选其他：阅读槽给方向提示（诚实空态，不是无路可走）
    expect(wrapper.find('[data-testid="console-reading-empty"]').text()).toContain('当日其他话题')

    expect(wrapper.find('[data-testid="lane-evolution"]').exists()).toBe(false)

    // 列头选日 = 同一 selectedDate（与日格/组同源），不改 A 档/范围
    await wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)
  })

  it('成熟板块：其他组默认收起（计数可见）→ 展开点行 → 单一阅读槽显逐字内容，旧演进隐藏且泳道高亮抑制', async () => {
    mature()
    const wrapper = await mountReady()

    const toggle = wrapper.find('[data-testid="other-topics-toggle"] button')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="other-topics-count"]').text()).toContain('3 条线索')
    expect(wrapper.find('[data-testid="other-topic-row-1200"]').exists()).toBe(false)
    const detailCallsAfterMount = getDailyReportDetail.mock.calls.length

    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    expect(wrapper.find('[data-testid="other-topic-row-1200"]').exists()).toBe(true)
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()

    const reading = wrapper.find('[data-testid="other-topic-reading"]')
    expect(reading.exists()).toBe(true)
    expect(reading.text()).toContain('别的分区甲')
    expect(reading.text()).toContain('其他线索一')
    // 单一阅读槽：旧 lane 编年与演进都不在（不叠两个阅读/演进面）
    expect(wrapper.find('[data-testid="lane-chronicle"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lane-evolution"]').exists()).toBe(false)
    // 泳道高亮抑制（底层 lane 选中保留供切回）
    expect(wrapper.find('[data-testid="matrix-lane-10"]').classes()).not.toContain('is-selected')

    // 点行不额外请求：报告详情与壳层共享同一份缓存
    expect(getDailyReportDetail.mock.calls.length).toBe(detailCallsAfterMount)

    // 单条就地展开逐字摘要（复用既有 LaneChronicleThread）
    await wrapper.find('[data-testid="lane-chronicle-thread-toggle-11"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').text()).toContain('其他摘要一')
  })

  it('点同一底层已选泳道 / 普通格都显式清其他选择（不靠 laneKey 变化 watcher）', async () => {
    mature()
    const wrapper = await mountReady()

    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(true)

    // 点已选中的同一泳道名：仍必须清掉其他阅读槽
    await wrapper.find('[data-testid="matrix-lane-10"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lane-chronicle"]').exists()).toBe(true)

    // 再选其他行后点普通日格：同理清场并就地读该泳道
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()
    await wrapper.find(`[data-testid="matrix-cell-11-${TODAY}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lane-evolution"]').text()).toContain('主线 B')
  })

  it('日期表头黄点：跨日原子切选中日与首分区，保留阅读目标；取消选择清点', async () => {
    mature()
    getBoardSectionTimeline.mockResolvedValue({
      success: true,
      data: {
        sections: [
          { id: 2101, report_id: 60, period_date: TODAY, cluster_label: '观察乙', thread_count: 2, persistent_topic_id: 77 },
          { id: 2100, report_id: 59, period_date: EARLIER, cluster_label: '观察甲', thread_count: 1, persistent_topic_id: 77 },
          { id: 2102, report_id: 59, period_date: EARLIER, cluster_label: '同日另一区原题', thread_count: 3, persistent_topic_id: 77 },
          { id: 999, report_id: 59, period_date: EARLIER, cluster_label: '异ID不能串入', thread_count: 3, persistent_topic_id: 88 },
        ],
        relations: [],
      },
    })
    getDailyReportDetail.mockImplementation((id: number) => Promise.resolve(
      id === 59
        ? detail(59, EARLIER, [
            section({
              id: 2100, clusterIndex: 0, label: '观察甲', persistentTopicId: 77, statusAtReport: 'active',
              threads: [thread(2100, 31, '前日线索', '前日摘要')],
            }),
          ])
        : detail(60, TODAY, [laneSection(), otherSectionA(), otherSectionB()]),
    ))
    const wrapper = await mountReady()
    await flushPromises()

    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await flushPromises()
    // 缺 ID 不画点、不读观察；切至可靠 ID 才加载单份板块缓存。
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="date-association-marker"]')).toHaveLength(0)
    expect(getBoardSectionTimeline).not.toHaveBeenCalled()
    await wrapper.find('[data-testid="other-topic-row-1201"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="date-association-marker"]')).toHaveLength(2)
    const initialRequests = getBoardSectionTimeline.mock.calls.length
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="date-association-marker"]')).toHaveLength(0)
    await wrapper.find('[data-testid="other-topic-row-1201"]').trigger('click')
    await flushPromises()
    expect(getBoardSectionTimeline.mock.calls.length).toBe(initialRequests)

    expect(wrapper.find('[data-testid="other-observe-nodes"]').exists()).toBe(false)
    const header = wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`)
    expect(header.findAll('[data-testid="date-association-marker"]')).toHaveLength(1)
    expect(header.attributes('title')).toContain('观察甲；同日另一区原题')
    expect(header.attributes('title')).not.toContain('异ID不能串入')
    const requests = getBoardSectionTimeline.mock.calls.length
    await header.trigger('click')
    await flushPromises()
    await flushPromises()

    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)
    const reading = wrapper.find('[data-testid="other-topic-reading"]')
    expect(reading.text()).toContain('观察甲')
    expect(reading.text()).toContain('前日线索')
    expect(getBoardSectionTimeline.mock.calls.length).toBe(requests)
    // 同 ID 投影仍在；明确选普通泳道清其他选择及所有点。
    expect(wrapper.findAll('[data-testid="date-association-marker"]').length).toBeGreaterThan(0)
    await wrapper.find('[data-testid="matrix-lane-10"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="date-association-marker"]').length).toBe(0)
  })
})

describe('BoardConsoleShell 集成 — 8E review R-41：缺索引观察日黄点点击不被回落搬走', () => {
  installShellTestHooks()

  const OTHER_REPORT_DAY = '2026-10-16'
  const SECOND_OBSERVED = '2026-10-20'

  /**
   * 报日索引含 OTHER_REPORT_DAY 与 TODAY、**缺**观察记录日（EARLIER / SECOND_OBSERVED）：
   * 模拟索引陈旧/不全，而观察带（另一条只读链）仍有该日真实记录 → 黄点可点。
   */
  function indexWithoutObservedDays(): void {
    getBoardDailyReports.mockResolvedValue({
      success: true,
      data: {
        reports: [
          { id: 58, semantic_board_id: 1974, period_date: OTHER_REPORT_DAY, title: '更早日报', created_at: '' },
          { id: 60, semantic_board_id: 1974, period_date: TODAY, title: '已有日报', created_at: '' },
        ],
      },
    })
  }

  /** OTHER_REPORT_DAY 的详情与其他话题行（1201 带稳定 ID 77 → 有黄点）。 */
  function detailsWithOtherRow(): void {
    getDailyReportDetail.mockImplementation((id: number) => Promise.resolve(
      id === 58
        ? detail(58, OTHER_REPORT_DAY, [laneSection(), otherSectionA(), otherSectionB()])
        : detail(60, TODAY, [laneSection(), otherSectionA(), otherSectionB()]),
    ))
  }

  /** 观察带：给定日期各有同 ID（77）真实记录 → 对应日期画黄点。 */
  function observedTimeline(dates: string[]): void {
    getBoardSectionTimeline.mockResolvedValue({
      success: true,
      data: {
        sections: dates.map((date, index) => ({
          id: 2100 + index, report_id: 59 + index, period_date: date,
          cluster_label: `观察${date}`, thread_count: 1, persistent_topic_id: 77,
        })),
        relations: [],
      },
    })
  }

  /** 从非默认回落日出发：先切到另一个真实报日（否则回落值与当前日相同、看不出搬走）。 */
  async function switchToOtherReportDay(wrapper: Awaited<ReturnType<typeof mountReady>>): Promise<void> {
    await wrapper.find(`[data-testid="matrix-dayhead-${OTHER_REPORT_DAY}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(OTHER_REPORT_DAY)
  }

  it('桌面：黄点点击原子保留日期与目标；索引缺该日也不回落到别的报日（诚实 no-report 态）', async () => {
    mature()
    indexWithoutObservedDays()
    detailsWithOtherRow()
    observedTimeline([EARLIER])
    const wrapper = await mountReady()
    await flushPromises()

    await switchToOtherReportDay(wrapper)
    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="other-topic-row-1201"]').trigger('click')
    await flushPromises()

    const head = wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`)
    expect(head.find('[data-testid="date-association-marker"]').exists()).toBe(true)

    await head.trigger('click')
    await flushPromises()
    await flushPromises()

    // 选中日不被普通回落搬走（索引没有该日、该泳道当日也无分区）
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)
    const reading = wrapper.find('[data-testid="other-topic-reading"]')
    expect(reading.exists()).toBe(true)
    expect(reading.find('time').attributes('datetime')).toBe(EARLIER)
    // 目标实际无日报：诚实 no-report 态，不借旧正文、不显示别日内容
    expect(wrapper.find('[data-testid="other-reading-no-report"]').exists()).toBe(true)
  })

  it('窄屏：同源日期条黄点点击同样原子保留日期与目标', async () => {
    mature()
    indexWithoutObservedDays()
    detailsWithOtherRow()
    observedTimeline([EARLIER])
    mediaControl.set(true)
    const wrapper = await mountReady()
    await flushPromises()

    await wrapper.find(`[data-testid="narrow-dayhead-${OTHER_REPORT_DAY}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    await wrapper.find('[data-testid="narrow-other-toggle"]').trigger('click')
    await wrapper.find('[data-testid="narrow-other-row-1201"]').trigger('click')
    await flushPromises()

    const head = wrapper.find(`[data-testid="narrow-dayhead-${EARLIER}"]`)
    expect(head.find('[data-testid="date-association-marker"]').exists()).toBe(true)

    await head.trigger('click')
    await flushPromises()
    await flushPromises()

    const reading = wrapper.find('[data-testid="other-topic-reading"]')
    expect(reading.exists()).toBe(true)
    expect(reading.find('time').attributes('datetime')).toBe(EARLIER)
    expect(wrapper.find('[data-testid="other-reading-no-report"]').exists()).toBe(true)
  })

  it('普通报日仍按旧语义清旧其他选择（保护只覆盖当前观察目标）', async () => {
    mature()
    indexWithoutObservedDays()
    detailsWithOtherRow()
    observedTimeline([EARLIER])
    const wrapper = await mountReady()
    await flushPromises()

    await switchToOtherReportDay(wrapper)
    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="other-topic-row-1201"]').trigger('click')
    await flushPromises()
    await wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)

    // 点另一个真实报日：日期过去、旧其他选择被清（普通报日语义不变），保护同步失效
    await wrapper.find(`[data-testid="matrix-dayhead-${TODAY}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(TODAY)
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(false)
  })

  it('连续第二次黄点点击：日期与目标原子换到第二个观察日（不被排队 watcher 竞态清空）', async () => {
    mature()
    indexWithoutObservedDays()
    detailsWithOtherRow()
    observedTimeline([EARLIER, SECOND_OBSERVED])
    const wrapper = await mountReady()
    await flushPromises()

    await switchToOtherReportDay(wrapper)
    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="other-topic-row-1201"]').trigger('click')
    await flushPromises()

    await wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(true)

    // 第二次点另一个观察日：目标与日期一起换，不回到第一次也不被清空
    await wrapper.find(`[data-testid="matrix-dayhead-${SECOND_OBSERVED}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(SECOND_OBSERVED)
    const reading = wrapper.find('[data-testid="other-topic-reading"]')
    expect(reading.exists()).toBe(true)
    expect(reading.find('time').attributes('datetime')).toBe(SECOND_OBSERVED)
  })
})

describe('BoardConsoleShell 集成 — 受控重试与生成后刷新', () => {
  installShellTestHooks()

  it('报日链失败：Stage 最小重试入口走 force 索引 → force 当日报告（不只刷 A）', async () => {
    mature()
    getDailyReportDetail.mockResolvedValueOnce({ success: false, error: '详情挂了' })
    const wrapper = await mountReady()

    const notice = wrapper.find('[data-testid="matrix-report-chain-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('当日报告读取失败')

    const indexCallsBefore = getBoardDailyReports.mock.calls.length
    getDailyReportDetail.mockClear()
    await wrapper.find('[data-testid="matrix-report-chain-retry"]').trigger('click')
    await flushPromises()
    await flushPromises()

    expect(wrapper.find('[data-testid="matrix-report-chain-notice"]').exists()).toBe(false)
    expect(getBoardDailyReports.mock.calls.length).toBe(indexCallsBefore + 1)
    expect(getDailyReportDetail).toHaveBeenCalledWith(60)
    // 顺序：force 索引先于 force 当日详情
    expect(getBoardDailyReports.mock.invocationCallOrder.at(-1)!)
      .toBeLessThan(getDailyReportDetail.mock.invocationCallOrder.at(-1)!)
  })

  it('G3 阅读槽重试：force 索引 → force 详情，缺分区给中性「报告已更新」，重试后真实内容回来', async () => {
    mature()
    const wrapper = await mountReady()

    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()

    // 报告重建后缺该分区：不借别日/别区，给中性提示 + 刷新
    mockDetails({ withOtherA: false })
    wrapper.findComponent({ name: 'DailyReportGenerateDialog' }).vm.$emit('completed')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="other-reading-missing-section"]').exists()).toBe(true)

    getBoardDailyReports.mockClear()
    getDailyReportDetail.mockClear()
    mockDetails()
    await wrapper.find('[data-testid="other-reading-refresh"]').trigger('click')
    await flushPromises()
    await flushPromises()

    expect(wrapper.find('[data-testid="other-topic-reading"]').text()).toContain('别的分区甲')
    expect(getBoardDailyReports.mock.calls.length).toBeGreaterThan(0)
    expect(getDailyReportDetail).toHaveBeenCalledWith(60)
    expect(getBoardDailyReports.mock.invocationCallOrder.at(-1)!)
      .toBeLessThan(getDailyReportDetail.mock.invocationCallOrder.at(-1)!)
  })

  it('生成完成：lane 编年基于刷新后共享缓存重建，无其他选择时观察零 GET', async () => {
    mature()
    const wrapper = await mountReady()

    await wrapper.find(`[data-testid="matrix-cell-10-${TODAY}"]`).trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain('完整线索标题')

    mockDetails({ laneTitle: '刷新后线索标题' })
    getBoardSectionTimeline.mockClear()
    wrapper.findComponent({ name: 'DailyReportGenerateDialog' }).vm.$emit('completed')
    await flushPromises()
    await flushPromises()

    expect(wrapper.find('[data-testid="lane-chronicle"]').text()).toContain('刷新后线索标题')
    expect(getBoardSectionTimeline).not.toHaveBeenCalled()
  })

  it('内部归档 → 矩阵同实例返回：其他阅读槽/报日/滚动位置都恢复', async () => {
    mature()
    const wrapper = await mountReady()

    await wrapper.find('[data-testid="other-topics-toggle"] button').trigger('click')
    await wrapper.find('[data-testid="other-topic-row-1200"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(true)

    const stage = wrapper.find('.console-stage').element as HTMLElement
    Object.defineProperty(stage, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(stage, 'scrollHeight', { value: 500, configurable: true })
    stage.scrollTop = 120

    await wrapper.find('[data-testid="console-view-archive"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="board-archive"]').exists()).toBe(true)

    await wrapper.find('[data-testid="console-view-matrix"]').trigger('click')
    await flushPromises()
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="other-topic-reading"]').text()).toContain('别的分区甲')
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(TODAY)
    expect(stage.scrollTop).toBe(120)
  })

  it('窄屏同源：报日条可点 + 其他组行 → 下方同一阅读槽', async () => {
    mature()
    mediaControl.set(true)
    const wrapper = await mountReady()

    expect(wrapper.find('[data-testid="board-matrix"]').exists()).toBe(false)
    expect(wrapper.find(`[data-testid="narrow-dayhead-${EARLIER}"]`).element.tagName).toBe('BUTTON')

    await wrapper.find(`[data-testid="narrow-dayhead-${EARLIER}"]`).trigger('click')
    await flushPromises()
    // 切到前一报日后，窄屏其他组按该日报真实分区列出（2100 是那天唯一未进泳道的分区）
    await wrapper.find('[data-testid="narrow-other-toggle"]').trigger('click')
    await wrapper.find('[data-testid="narrow-other-row-2100"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="other-topic-reading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="other-topic-reading"]').text()).toContain('观察甲')
  })

  it('窄屏复用同源日期条标点，focus 可见真实标题，点击仍原子保留目标', async () => {
    mature()
    mediaControl.set(true)
    getBoardSectionTimeline.mockResolvedValue({ success: true, data: { sections: [
      { id: 2100, report_id: 59, period_date: EARLIER, cluster_label: '观察甲', thread_count: 1, persistent_topic_id: 77 },
    ], relations: [] } })
    const wrapper = await mountReady()
    await wrapper.find('[data-testid="narrow-other-toggle"]').trigger('click')
    await wrapper.find('[data-testid="narrow-other-row-1201"]').trigger('click')
    await flushPromises()
    const head = wrapper.find(`[data-testid="narrow-dayhead-${EARLIER}"]`)
    expect(head.find('[data-testid="date-association-marker"]').exists()).toBe(true)
    expect(head.attributes('aria-label')).toContain('观察甲')
    await head.trigger('focus')
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain('观察甲')
    await head.trigger('blur')
    await head.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="other-topic-reading"]').text()).toContain('前日线索')
    expect(wrapper.find('[data-testid="other-observe-nodes"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

/**
 * `lane-matrix-coverage-and-others-row` 壳层接线（真实组件链）：
 *  - 覆盖组：板块话题清单 → 「窗口内未进日报」折叠条（名字常显）→ 列表项（名字 + 最近命中 + ⋯）；
 *  - 行头就地改名：⋯ → 「重命名」→ 行内输入框 → Enter → 既有 PATCH；
 *  - 「其他话题（未入泳道）」整行：点有日报的格 → 同一 selectedDate + 展开当日其他话题组。
 */
describe('BoardConsoleShell 集成 — 覆盖组 / 就地改名 / 其他话题整行', () => {
  installShellTestHooks()

  it('覆盖组：活跃但窗口内无分区的泳道进折叠条（名字常显），展开后列表项写「最近命中」；窗口内泳道与候选不重复', async () => {
    mature()
    listBoardTopics.mockResolvedValue({
      success: true,
      data: {
        topics: [
          { id: 10, semantic_board_id: 1974, label: '主线 A', description: '', status: 'active', first_seen_date: '2026-10-01', last_seen_date: '2026-10-23', hit_count: 3, consecutive_hits: 1, section_count: 3, color: '#fff', can_activate: true },
          { id: 99, semantic_board_id: 1974, label: '以色列内部选举', description: '', status: 'active', first_seen_date: '2026-10-27', last_seen_date: '2026-11-09', hit_count: 5, consecutive_hits: 1, section_count: 5, color: '#fff', can_activate: true },
          { id: 98, semantic_board_id: 1974, label: '候选话题', description: '', status: 'candidate', first_seen_date: '2026-10-27', last_seen_date: '2026-11-09', hit_count: 1, consecutive_hits: 0, section_count: 0, color: '#fff', can_activate: true },
        ],
      },
    })
    const wrapper = await mountReady()

    const summary = wrapper.find('[data-testid="coverage-group-summary"]')
    expect(summary.exists()).toBe(true)
    expect(summary.text()).toContain('窗口内未进日报')
    expect(summary.text()).toContain('以色列内部选举')
    // 默认折叠：日期不在折叠条上，矩阵网格里也没有它的行
    expect(summary.text()).toContain('展开查看')
    expect(summary.text()).not.toContain('最近命中')
    expect(wrapper.find('[data-testid="coverage-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="matrix-lane-99"]').exists()).toBe(false)
    // 窗口内泳道与候选话题不进覆盖组（不重复、不混口径）
    expect(summary.text()).not.toContain('主线 A')
    expect(summary.text()).not.toContain('候选话题')

    await wrapper.find('[data-testid="coverage-toggle"]').trigger('click')
    const items = wrapper.findAll('[data-testid="coverage-list"] > li')
    expect(items).toHaveLength(1)
    expect(items[0]!.text()).toContain('以色列内部选举')
    expect(items[0]!.text()).toContain('最近命中 11-09')
  })

  it('列表项 ⋯「重命名」→ 行内输入框 → Enter 走既有 PATCH 并重取清单（展开态保持）', async () => {
    mature()
    listBoardTopics.mockResolvedValue({
      success: true,
      data: {
        topics: [
          { id: 99, semantic_board_id: 1974, label: '以色列内部选举', description: '', status: 'active', first_seen_date: '2026-10-27', last_seen_date: '2026-11-09', hit_count: 5, consecutive_hits: 1, section_count: 5, color: '#fff', can_activate: true },
        ],
      },
    })
    const wrapper = await mountReady()

    await wrapper.find('[data-testid="coverage-toggle"]').trigger('click')
    expect(wrapper.find('[data-testid="coverage-list"] > li').exists()).toBe(true)
    const callsBefore = listBoardTopics.mock.calls.length

    ;(document.body.querySelector('[data-testid="lane-menu-trigger-99"]') as HTMLButtonElement).click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="lane-menu-trigger-99-rename"]') as HTMLButtonElement).click()
    await flushPromises()

    const input = wrapper.find('[data-testid="matrix-lane-rename-99"]')
    expect(input.exists()).toBe(true)
    await input.setValue('改名后的覆盖泳道')
    await input.trigger('keydown.enter')
    await flushPromises()

    expect(updateTopic).toHaveBeenCalledWith(99, { label: '改名后的覆盖泳道' })
    expect(wrapper.find('[data-testid="matrix-lane-rename-99"]').exists()).toBe(false)
    // 成功后重取覆盖清单；展开态不因清单刷新而被重置
    expect(listBoardTopics.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(wrapper.find('[data-testid="coverage-toggle"]').attributes('aria-expanded')).toBe('true')
  })

  it('列表项 ⋯「归档泳道」→ 弹层文案带泳道名 → 二次确认后走既有归档接口，项消失且展开态保持', async () => {
    mature()
    const coverageTopic = (id: number, label: string) => ({
      id, semantic_board_id: 1974, label, description: '', status: 'active',
      first_seen_date: '2026-10-27', last_seen_date: '2026-11-09', hit_count: 5,
      consecutive_hits: 1, section_count: 5, color: '#fff', can_activate: true,
    })
    listBoardTopics.mockResolvedValue({
      success: true,
      data: { topics: [coverageTopic(99, '以色列内部选举'), coverageTopic(97, '欧洲能源')] },
    })
    const wrapper = await mountReady()
    // 二次确认的渲染端（生产挂在 app.vue）：测试里同挂一份，点其确认按钮 = 用户确认。
    mounted.push(mount(AppConfirmDialog, { attachTo: document.body }))

    await wrapper.find('[data-testid="coverage-toggle"]').trigger('click')
    expect(wrapper.find('[data-testid="coverage-list"] > li').exists()).toBe(true)

    ;(document.body.querySelector('[data-testid="lane-menu-trigger-99"]') as HTMLButtonElement).click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="lane-menu-trigger-99-archive"]') as HTMLButtonElement).click()
    await flushPromises()

    // R-1：覆盖泳道不在 A 档名单，名字靠板块话题清单回退取到（不再是空「」）。
    // 归档弹层内的 `AppDialog` 会 Teleport 出壳层，所以文案与按钮都查 `document.body`。
    const archiveText = document.body.querySelector('[data-testid="lane-archive-text"]')?.textContent ?? ''
    expect(archiveText).toContain('以色列内部选举')
    expect(archiveText).not.toContain('「」')

    // 归档成功后清单里只剩另一条覆盖泳道（组仍在 → 展开态可断言）。
    listBoardTopics.mockResolvedValue({
      success: true,
      data: { topics: [coverageTopic(97, '欧洲能源')] },
    })

    ;(document.body.querySelector('[data-testid="lane-archive-confirm"]') as HTMLButtonElement).click()
    await flushPromises()
    // 危险操作必须过二次确认：确认前不落库
    expect(updateTopic).not.toHaveBeenCalled()
    confirmAcceptButton().click()
    await flushPromises()

    expect(updateTopic).toHaveBeenCalledWith(99, { status: 'archived' })
    const items = wrapper.findAll('[data-testid="coverage-list"] > li')
    expect(items).toHaveLength(1)
    expect(items[0]!.text()).toContain('欧洲能源')
    expect(wrapper.find('[data-testid="coverage-toggle"]').attributes('aria-expanded')).toBe('true')
    // 归档弹层已关，不再悬在页面上
    expect(document.body.querySelector('[data-testid="lane-archive-text"]')).toBeNull()
  })

  it('覆盖清单失败：矩阵底部一行提示 + 重试（既有行照常渲染）', async () => {
    mature()
    listBoardTopics.mockResolvedValue({ success: false, error: '接口挂了' })
    const wrapper = await mountReady()

    expect(wrapper.find('[data-testid="coverage-error-row"]').text()).toContain('窗口外泳道清单未取到')
    expect(wrapper.find('[data-testid="matrix-lane-10"]').exists()).toBe(true)
    await wrapper.find('[data-testid="coverage-retry"]').trigger('click')
    await flushPromises()
    expect(listBoardTopics.mock.calls.length).toBeGreaterThan(1)
  })

  it('行头 ⋯「重命名」→ 行内输入框 → Enter 走既有 PATCH 并退出编辑', async () => {
    mature()
    const wrapper = await mountReady()

    ;(document.body.querySelector('[data-testid="lane-menu-trigger-10"]') as HTMLButtonElement).click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="lane-menu-trigger-10-rename"]') as HTMLButtonElement).click()
    await flushPromises()

    const input = wrapper.find('[data-testid="matrix-lane-rename-10"]')
    expect(input.exists()).toBe(true)
    await input.setValue('改名后的泳道')
    await input.trigger('keydown.enter')
    await flushPromises()

    expect(updateTopic).toHaveBeenCalledWith(10, { label: '改名后的泳道' })
    expect(wrapper.find('[data-testid="matrix-lane-rename-10"]').exists()).toBe(false)
  })

  it('改名失败：输入框保留（不伪装成功）', async () => {
    mature()
    updateTopic.mockResolvedValue({ success: false, error: '改名被拒' })
    const wrapper = await mountReady()

    ;(document.body.querySelector('[data-testid="lane-menu-trigger-10"]') as HTMLButtonElement).click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="lane-menu-trigger-10-rename"]') as HTMLButtonElement).click()
    await flushPromises()

    const input = wrapper.find('[data-testid="matrix-lane-rename-10"]')
    await input.setValue('改名后的泳道')
    await input.trigger('keydown.enter')
    await flushPromises()

    expect(updateTopic).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="matrix-lane-rename-10"]').exists()).toBe(true)
  })

  it('「其他话题（未入泳道）」整行：点有日报的格 → 切选中日 + 展开当日其他话题组', async () => {
    mature()
    getLaneDynamics.mockResolvedValue({
      success: true,
      data: {
        ...response(),
        other_topics: [{ date: TODAY, sections: 2, clues: 3 }],
      },
    })
    const wrapper = await mountReady()

    const row = wrapper.find('[data-testid="matrix-other-row"]')
    expect(row.exists()).toBe(true)
    expect(wrapper.find('[data-testid="matrix-other-cell-2026-10-23"]').text()).toBe('3')

    await wrapper.find('[data-testid="matrix-other-cell-2026-10-23"]').trigger('click')
    await flushPromises()

    // 同一份 selectedDate（矩阵/组/阅读槽共用）+ 「当日其他话题」组展开
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(TODAY)
    expect(wrapper.find('[data-testid="other-topics-toggle"] button').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-testid="other-topic-row-1200"]').exists()).toBe(true)
  })

  it('旧后端无 other_topics → 整行不渲染（矩阵其余行为不变）', async () => {
    mature()
    const wrapper = await mountReady()

    expect(wrapper.find('[data-testid="matrix-other-row"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="matrix-lane-10"]').exists()).toBe(true)
  })

  it('选中历史日期后打开生成对话框：预填该选中日与当前板块（不锁今天/全板块）', async () => {
    mature()
    const wrapper = await mountReady()

    await wrapper.find(`[data-testid="matrix-dayhead-${EARLIER}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(ObservationMatrix).props('selectedDate')).toBe(EARLIER)

    // 顶栏「重生成选中日」入口（add-daily-report-regenerate-entry）：选中日后出现，点击复用生成对话框并预填该日
    const generateBtn = wrapper.find('[data-testid="console-generate"]')
    expect(generateBtn.exists()).toBe(true)
    expect(generateBtn.text()).toContain('重生成')
    const dialog = wrapper.findComponent({ name: 'DailyReportGenerateDialog' })
    dialog.vm.$emit('window-floor-change', TODAY)
    await nextTick()
    expect(generateBtn.attributes('disabled')).toBeDefined()
    expect(generateBtn.attributes('title')).toContain(`所选日期早于窗口下界（${TODAY}），无法重建`)
    await generateBtn.trigger('click')
    const stub = wrapper.find('[data-testid="generate-stub"]')
    expect(stub.attributes('data-visible')).toBe('false')

    dialog.vm.$emit('window-floor-change', EARLIER)
    await nextTick()
    expect(generateBtn.attributes('disabled')).toBeUndefined()
    await generateBtn.trigger('click')
    await flushPromises()

    expect(stub.attributes('data-visible')).toBe('true')
    expect(stub.attributes('data-date')).toBe(EARLIER)
    expect(stub.attributes('data-board')).toBe('1974')
  })
})
