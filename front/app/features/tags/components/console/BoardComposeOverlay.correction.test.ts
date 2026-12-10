import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import BoardComposeOverlay from './BoardComposeOverlay.vue'
import AppButton from '~/components/ui/AppButton.vue'

enableAutoUnmount(afterEach)

const { persistentMock } = vi.hoisted(() => ({
  persistentMock: { getComposeCandidates: vi.fn(), createManualLane: vi.fn(), embedQuery: vi.fn() },
}))

const { reportsMock } = vi.hoisted(() => ({
  reportsMock: {
    listBoardTopics: vi.fn(),
    updateTopic: vi.fn(),
    getTopicLifeline: vi.fn(),
    getTopicAnchor: vi.fn(),
    getBoardSectionTimeline: vi.fn(),
    setSectionAssignment: vi.fn(),
    updateTopicAnchor: vi.fn(),
    getTopicLaneConstraints: vi.fn(),
    putTopicLaneConstraints: vi.fn(),
  },
}))

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
}))

const { narrowState } = vi.hoisted(() => ({ narrowState: { value: false } }))
const searchTags = vi.hoisted(() => vi.fn())

vi.mock('~/api/topicTagSearch', () => ({ useTopicTagSearchApi: () => ({ searchTags }) }))
vi.mock('~/api/persistentTopics', () => ({ usePersistentTopicsApi: () => persistentMock }))
vi.mock('~/api/dailyReports', () => ({ useDailyReportsApi: () => reportsMock }))
vi.mock('~/api/laneDynamicsWindow', () => ({ useLaneDynamicsWindowApi: () => dynamicsMock }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => notifyMock }))
vi.mock('~/composables/useMediaQuery', () => ({ useIsNarrowViewport: () => narrowState }))

const { dynamicsMock } = vi.hoisted(() => ({ dynamicsMock: { loadLaneDynamics: vi.fn() } }))

const SECTIONS = [
  { id: '101', reportId: '1', periodDate: '2026-11-10', clusterLabel: '成员一', embedding: [1, 0], persistentTopicId: '7' },
  { id: '103', reportId: '1', periodDate: '2026-11-11', clusterLabel: '候选节点', embedding: [0.8, 0.2] },
]

/** 整版块时间线（挑选首义的候选池；含一条无向量行与一条别泳道行）。 */
const TIMELINE = [
  { id: 101, report_id: 1, period_date: '2026-11-10', cluster_label: '成员一', status: 'continuing', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 7, persistent_topic: { id: '7', label: 'AI 前沿', status: 'active' } },
  { id: 103, report_id: 1, period_date: '2026-11-11', cluster_label: '候选节点', status: 'emerging', article_count: 1, thread_count: 1, has_embedding: true },
  { id: 104, report_id: 1, period_date: '2026-11-11', cluster_label: '别泳道段落', status: 'continuing', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 9, persistent_topic: { id: '9', label: '别的泳道', status: 'active' } },
  { id: 105, report_id: 1, period_date: '2026-11-12', cluster_label: '没有向量的段落', status: 'ending', article_count: 1, thread_count: 1, has_embedding: false },
]

function beginMountCorrection(overrides: Record<string, unknown> = {}) {
  return mount(BoardComposeOverlay, {
    props: { boardId: 1974, boardLabel: '测试版块', mode: 'correction', topicId: 7, laneLabel: 'AI 前沿', ...overrides },
    attachTo: document.body,
    global: { stubs: { teleport: true } },
  })
}

async function mountCorrection(overrides: Record<string, unknown> = {}) {
  const w = beginMountCorrection(overrides)
  await flushPromises()
  return w
}

type CorrectionWrapper = Awaited<ReturnType<typeof mountCorrection>>
const byId = (id: string) => `[data-testid="${id}"]`
const saveButton = (w: CorrectionWrapper) => w.get(byId('lane-correction-save'))

function expectNoCorrectionWrites(): void {
  expect(reportsMock.setSectionAssignment).toHaveBeenCalledTimes(0)
  expect(reportsMock.updateTopicAnchor).toHaveBeenCalledTimes(0)
  expect(reportsMock.updateTopic).toHaveBeenCalledTimes(0)
  expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledTimes(0)
}

async function stageRename(w: CorrectionWrapper, label: string): Promise<void> {
  await w.get(byId('lane-correction-name')).trigger('click')
  const input = w.get(`${byId('lane-correction-name-input')} input`)
  await input.setValue(label)
  await input.trigger('keydown', { key: 'Enter' })
}

async function addConstraint(w: CorrectionWrapper, term: string): Promise<void> {
  const dialog = () => w.get(byId('lane-constraint-dialog'))
  // 只认搜索完成后的结果行：loading 态列表里已经有「直接创建」，会点成新建分支
  const matchedOption = () => dialog()
    .findAll('[role="listbox"][aria-busy="false"] [role="option"]')
    .find(option => option.text().includes('技术 · 1 条'))
  searchTags.mockResolvedValue({ success: true, data: [{ id: 1, label: term, category: '技术', feed_count: 1 }] })
  await dialog().get(`${byId('lane-constraint-term')} input`).setValue(term)
  await vi.waitFor(() => expect(matchedOption()).toBeTruthy())
  await matchedOption()!.trigger('click')
  await dialog().get('form').trigger('submit')
}

async function stageThreeChanges(w: CorrectionWrapper): Promise<void> {
  await w.get(byId('lane-member-check-101')).trigger('click')
  await w.get(byId('lane-correction-open-constraints')).trigger('click')
  await addConstraint(w, '模型发布')
  await w.get('.app-dialog__close').trigger('click')
  await stageRename(w, '新泳道名')
}

/** 指针事件：happy-dom 的 Event 不带 clientX/clientY/pointerId（与画布用例同款补齐）。 */
function pointer(type: 'pointerdown' | 'pointermove' | 'pointerup', at: { x: number, y: number }): PointerEvent {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    clientX: { value: at.x, configurable: true },
    clientY: { value: at.y, configurable: true },
    pointerId: { value: 1, configurable: true },
  })
  return event as unknown as PointerEvent
}

beforeEach(() => {
  narrowState.value = false
  document.body.innerHTML = ''
  notifyMock.success.mockReset()
  notifyMock.error.mockReset()
  persistentMock.getComposeCandidates.mockReset()
  reportsMock.getTopicLifeline.mockReset()
  reportsMock.getTopicAnchor.mockReset()
  reportsMock.getBoardSectionTimeline.mockReset()
  reportsMock.updateTopic.mockReset()
  reportsMock.setSectionAssignment.mockReset()
  reportsMock.updateTopicAnchor.mockReset()
  reportsMock.getTopicLaneConstraints.mockReset().mockResolvedValue({
    success: true,
    data: { constraints: [], subject_terms: [], subject_aliases: [] },
  })
  reportsMock.putTopicLaneConstraints.mockReset().mockImplementation(async (_topicId, constraints, subject) => ({
    success: true,
    data: {
      constraints,
      subject_terms: subject?.subject_terms ?? [],
      subject_aliases: subject?.subject_aliases ?? [],
      term_feedback: subject ? {
        hit_sections: 1,
        decidable_sections: 2,
        hit_rate: 0.5,
        state: 'ok',
        window: 30,
        terms: [],
      } : undefined,
    },
  }))
  dynamicsMock.loadLaneDynamics.mockReset().mockResolvedValue({
    success: true,
    data: {
      window: {
        windowDays: 365,
        hasReports: true,
        anchorDate: '2026-11-13',
        lanes: [{ topicId: '7', label: 'AI 前沿', timeline: [{ date: '2026-11-12', clueCount: 3 }] }],
        candidates: [],
      },
    },
  })

  persistentMock.getComposeCandidates.mockResolvedValue({
    success: true,
    data: {
      sections: SECTIONS,
      relations: [],
      candidateChains: [],
      matchThreshold: 0.3,
      window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
    },
  })
  reportsMock.getTopicLifeline.mockResolvedValue({
    success: true,
    data: { sections: [{ id: 101, period_date: '2026-11-10', cluster_label: '成员一', topic_match_distance: 0.09 }], relations: [] },
  })
  reportsMock.getTopicAnchor.mockResolvedValue({
    success: true,
    data: { topic_id: 7, source: 'auto', section_ids: [], override_count: 0, effective_from: '' },
  })
  reportsMock.updateTopic.mockResolvedValue({ success: true, data: null })
  reportsMock.setSectionAssignment.mockResolvedValue({ success: true, data: null })
  reportsMock.updateTopicAnchor.mockResolvedValue({ success: true, data: null })
  reportsMock.getBoardSectionTimeline.mockResolvedValue({ success: true, data: { sections: TIMELINE, relations: [] } })
})

describe('BoardComposeOverlay · 修正模式两栏（topic-lane-subject-evidence 3.6 / I7 / S1.1）', () => {
  it('修正工作面只有画布、右栏两列；画布保留轨道标签', async () => {
    const w = await mountCorrection()
    const board = w.get('.bco__workbench--correction')
    const canvas = board.get('.bco__center-correction')
    const right = board.get(byId('lane-correction-right'))
    expect(Array.from(board.element.children)).toEqual([canvas.element, right.element])
    const svg = canvas.get(byId('lane-correction-canvas-svg'))
    expect(svg.get('.lcc-band-title').text()).toBe('本泳道话题带')
    expect(svg.findAll('.lcc-zone-label').map(el => el.text())).toContain('候选区')
  })

  it('右栏动作区独立于列表，紧接着是待选推荐、已选成员和已移出', async () => {
    const w = await mountCorrection()
    const right = w.get(byId('lane-correction-right'))
    expect(Array.from(right.element.children)).toEqual([
      right.get(byId('lane-correction-commands')).element,
      right.get(byId('lane-recommend-panel')).element,
      right.get(byId('lane-members-panel')).element,
      right.get(byId('lane-removed-group')).element,
    ])
    expect(right.find(byId('lane-removed-empty')).exists()).toBe(true)
    expect(right.find(byId('lane-anchor-panel')).exists()).toBe(false)
    expect(right.find(byId('lane-constraint-panel')).exists()).toBe(false)
  })

  it('全工作面只有一份成员清单、一份已移出、一份推荐', async () => {
    const w = await mountCorrection()
    expect(w.findAll('[data-testid="lane-members-panel"]')).toHaveLength(1)
    expect(w.findAll('[data-testid="lane-removed-group"]')).toHaveLength(1)
    expect(w.findAll('[data-testid="lane-recommend-panel"]')).toHaveLength(1)
  })

  it('已保存的人工首义在画布显示实线环', async () => {
    // 宿主必须把 anchor_ids 传给画布——漏传时 prop 默认 []，环永远不渲染，
    // 且单测因直接传 props 无法暴露。这里从宿主层校验接线。
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: {
        topic_id: 7,
        source: 'manual',
        section_ids: [101],
        override_count: 1,
        effective_from: 'immediate',
      },
    })
    const w = await mountCorrection()
    await flushPromises()
    const canvas = w.find('[data-testid="lane-correction-canvas"]')
    const effective = canvas.findAll('.lcc-anchor-ring--effective')
    expect(effective.length).toBeGreaterThan(0)
  })

  it('顶部提示保存后生效；右栏保存是首个主按钮，草稿为空时禁用', async () => {
    const w = await mountCorrection()
    expect(w.get(byId('lane-correction-effect-badges')).text()).toBe('保存后生效')
    const commands = w.get(byId('lane-correction-commands'))
    const buttons: VueWrapper<InstanceType<typeof AppButton>>[] = commands.findAllComponents(AppButton)
    expect(buttons.map(button => [button.text(), button.props('variant')]))
      .toEqual([['保存 · 0', 'primary'], ['挑选首义', 'secondary'], ['辅助标签与主体词 0', 'secondary']])
    expect(saveButton(w).attributes('disabled')).toBeDefined()
    expectNoCorrectionWrites()
  })
})

describe('BoardComposeOverlay · 节点卡快捷加入与移除（unify 4.2 / S1.5 / S1.6）', () => {
  it('点候选节点只聚焦；点卡上「＋加入本泳道」后显示草稿', async () => {
    const w = await mountCorrection()
    // 点节点本体：0 次写（查看与选入分离在宿主层保留）
    await w.find('[data-testid="lane-node-103"]').trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    expect(w.find('[data-testid="lane-node-card"]').exists()).toBe(true)
    await w.get(byId('lane-card-add')).trigger('click')
    expect(w.get(byId('lane-card-draft')).text()).toBe('未保存')
    expect(w.get(byId('lane-member-103')).text()).toContain('未保存')
    expectNoCorrectionWrites()
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(103, 7)
  })

  it('点空白画布取消聚焦：节点卡收起、零写请求；再点节点可重新聚焦（实机反馈补丁）', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-node-103"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="lane-node-card"]').exists()).toBe(true)

    // 空白处轻点：起手与松手都落在滚动容器的空白上（不命中节点 / 卡片）
    const surface = w.find('[data-testid="lane-correction-canvas"]').element
    surface.dispatchEvent(pointer('pointerdown', { x: 400, y: 300 }))
    await nextTick()
    surface.dispatchEvent(pointer('pointerup', { x: 400, y: 300 }))
    await flushPromises()
    expect(w.find('[data-testid="lane-node-card"]').exists()).toBe(false)
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()

    // 再点节点重新聚焦
    await w.find('[data-testid="lane-node-103"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="lane-node-card"]').exists()).toBe(true)
  })

  it('成员卡移出先进入草稿，无去处选择器，保存才写 topic_id:null', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-node-101"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="lane-card-remove"]').trigger('click')
    await flushPromises()
    expectNoCorrectionWrites()
    expect(w.find('.app-dialog').exists()).toBe(false)
    expect(w.get(byId('lane-removed-101')).text()).toContain('未保存')
    expect(w.find(byId('lane-restore-101')).exists()).toBe(true)
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(101, null)
  })

  it('右栏推荐行「＋加入」与节点卡同一语义（同一份状态/同一写路径）', async () => {
    const w = await mountCorrection()
    // 候选 103 距离成员质心近 → 出现在右栏推荐
    const row = w.find('[data-testid="lane-recommend-add-103"]')
    expect(row.exists()).toBe(true)
    await row.trigger('click')
    expectNoCorrectionWrites()
    expect(w.get(byId('lane-member-103')).text()).toContain('未保存')
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(103, 7)
  })
})

describe('BoardComposeOverlay · 修正模式时间视窗（unify 6.4 / S3.1）', () => {
  it('顶部时间视窗条在场：档位 7/14/30/365、本泳道曲线、无 URL query 写回', async () => {
    const w = await mountCorrection()
    const range = w.find('[data-testid="lane-correction-range"]')
    expect(range.exists()).toBe(true)
    expect(w.findAll('.orc-tier').map(b => b.text())).toEqual(['7 天', '14 天', '30 天', '近 1 年'])
    expect(range.text()).toContain('本泳道逐日线索数')
    expect(dynamicsMock.loadLaneDynamics).toHaveBeenCalledWith(1974, 365)
    // 模态内本地 state：不写 URL query（无 router 交互痕迹可断，断控件不受路由）
    expect(w.find('[data-testid="observation-range-controls"]').exists()).toBe(true)
  })

  it('档位切换取数一次；失败保旧（档位回退）', async () => {
    const w = await mountCorrection()
    persistentMock.getComposeCandidates.mockClear()
    persistentMock.getComposeCandidates.mockResolvedValueOnce({ success: false, error: '网络抖动' })
    await w.findAll('.orc-tier')[1]!.trigger('click')
    await flushPromises()
    await flushPromises()
    expect(persistentMock.getComposeCandidates).toHaveBeenCalledWith(1974, { days: 14, allMembersTopicId: 7 })
    // 失败保旧：当前窗口档仍在 7（无未生效激活态）
    expect(w.findAll('.orc-tier')[0]!.classes()).toContain('is-active')
  })
})

describe('BoardComposeOverlay · 右栏挑选首义', () => {
  it('右栏「挑选首义」→ 弹窗（lg）取整版块时间线；跨泳道行带来源、无向量行禁用', async () => {
    const w = await mountCorrection()
    expect(w.find('.app-dialog').exists()).toBe(false)
    await w.find('[data-testid="lane-correction-open-picker"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(reportsMock.getBoardSectionTimeline).toHaveBeenCalledWith(1974, 0)
    const dialog = w.find('.app-dialog')
    expect(dialog.exists()).toBe(true)
    expect(dialog.classes()).toContain('is-sized')
    expect((dialog.element as HTMLElement).style.getPropertyValue('--dialog-w')).toBe('760px')
    expect(dialog.find('.app-dialog__title').text()).toBe('挑选首义 · 不改变段落归属')
    // 候选池 = 同版块全部段落（成员 101 / 候选 103 / 别泳道 104 / 无向量 105）
    expect(w.find('[data-testid="lane-anchor-pick-check-101"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-anchor-pick-check-103"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-anchor-pick-104"]').text()).toContain('别的泳道')
    expect(w.find('[data-testid="lane-anchor-pick-check-105"]').attributes('disabled')).toBeDefined()
    // 弹窗内没有落库动作
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
  })

  it('弹窗确定即关闭、草稿 +1 且零写请求；保存只改首义不改归属', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-correction-open-picker"]').trigger('click')
    await flushPromises()
    await flushPromises()
    // 勾一条别泳道段落（104）：只改首义定义，不改归属
    await w.find('[data-testid="lane-anchor-pick-check-104"]').setValue(true)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 1')
    await w.find('[data-testid="lane-anchor-picker-confirm"]').trigger('click')
    await flushPromises()
    expect(w.find('.app-dialog').exists()).toBe(false)
    expectNoCorrectionWrites()
    expect(notifyMock.success).toHaveBeenLastCalledWith('首义已加入待保存')
    expect(saveButton(w).text()).toBe('保存 · 1')
    expect(saveButton(w).attributes('disabled')).toBeUndefined()
    expect(w.get(byId('lane-correction-commands')).findAllComponents(AppButton)[0]?.props('variant')).toBe('primary')
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledExactlyOnceWith(7, [104])
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    expect(saveButton(w).attributes('disabled')).toBeDefined()
  })

  it('再次挑选预勾首义草稿，取消只丢弃本次勾选', async () => {
    const w = await mountCorrection()
    const open = () => w.get(byId('lane-correction-open-picker')).trigger('click')
    await open()
    await flushPromises()
    await w.get(byId('lane-anchor-pick-check-101')).setValue(true)
    await w.get(byId('lane-anchor-picker-confirm')).trigger('click')

    await open()
    expect(w.get<HTMLInputElement>(byId('lane-anchor-pick-check-101')).element.checked).toBe(true)
    await w.get(byId('lane-anchor-pick-check-103')).setValue(true)
    await w.get(byId('lane-anchor-picker-cancel')).trigger('click')

    expectNoCorrectionWrites()
    expect(saveButton(w).text()).toBe('保存 · 1')
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledExactlyOnceWith(7, [101])
  })

  it('弹窗里按 Esc 只关弹窗，工作面不退出（不 emit close）', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-correction-open-picker"]').trigger('click')
    await flushPromises()
    // 从弹窗内的元素起冒泡：先到 document（AppDialog 自己的 Esc 监听关弹窗），再到 window（工作面）
    document.body.querySelector('.app-dialog__title')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(w.find('.app-dialog').exists()).toBe(false)
    expect(w.emitted('close')).toBeUndefined()
  })
})

describe('BoardComposeOverlay · 泳道名就地编辑（A-8）', () => {
  it('点标题变输入框 → Enter 进草稿 → 显式保存后通知宿主，全程零弹窗', async () => {
    const w = await mountCorrection()
    expect(w.find('[data-testid="lane-correction-name"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-correction-name-input"]').exists()).toBe(false)

    await w.find('[data-testid="lane-correction-name"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="lane-correction-name-input"]').exists()).toBe(true)

    const input = w.find('[data-testid="lane-correction-name-input"] input')
    await input.setValue('新泳道名')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expectNoCorrectionWrites()
    expect(w.emitted('renamed')).toBeUndefined()
    expect(w.get(byId('lane-correction-name')).text()).toBe('新泳道名')
    expect(w.get(byId('lane-correction-rename-draft')).text()).toBe('未保存')
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.updateTopic).toHaveBeenCalledExactlyOnceWith(7, { label: '新泳道名' })
    expect(w.emitted('renamed')).toEqual([['新泳道名']])
    // 零弹窗：没有对话框被渲染
    expect(w.find('.app-dialog').exists()).toBe(false)
    expect(document.querySelector('.app-dialog')).toBeNull()
  })

  it('Esc 取消就地编辑（不写库）', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-correction-name"]').trigger('click')
    await flushPromises()
    const input = w.find('[data-testid="lane-correction-name-input"] input')
    await input.setValue('不该保存')
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(reportsMock.updateTopic).not.toHaveBeenCalled()
    expect(w.find('[data-testid="lane-correction-name"]').exists()).toBe(true)
  })

  // 回归（2026-11-15 实测）：就地编辑的 Esc 只取消编辑，不得连带关掉整个工作面
  // （window 级 Esc 监听会在 nameEditing 已置 false 后接手 → emit('close')）。
  it('就地编辑按 Esc：不写库、只取消编辑，工作面不退出（不 emit close）', async () => {
    const w = await mountCorrection()
    await w.find('[data-testid="lane-correction-name"]').trigger('click')
    await flushPromises()
    const input = w.find('[data-testid="lane-correction-name-input"] input')
    await input.setValue('不该保存')
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(reportsMock.updateTopic).not.toHaveBeenCalled()
    expect(w.emitted('close')).toBeUndefined()
    expect(w.find('[data-testid="lane-correction-right"]').exists()).toBe(true)
  })
})

describe('BoardComposeOverlay · 辅助标签草稿', () => {
  it('搜索中的 Esc 不关闭辅助标签弹窗或工作面', async () => {
    const w = await mountCorrection()
    await w.get(byId('lane-correction-open-constraints')).trigger('click')
    await flushPromises()
    const input = () => w.get(`${byId('lane-constraint-term')} input`)
    await input().setValue('以')
    expect(input().attributes('aria-expanded')).toBe('true')
    await input().trigger('keydown', { key: 'Escape' })
    expect(input().attributes('aria-expanded')).toBe('false')
    await input().trigger('keydown', { key: 'Escape' })
    expect(w.find(byId('lane-constraint-dialog')).exists()).toBe(false)
    expect(w.emitted('close')).toBeUndefined()
    expectNoCorrectionWrites()
  })

  it('新增、移除、切换模式不写接口，关窗后徽标同步', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints: [{ term: '模型', mode: 'required' }, { term: '芯片', mode: 'preferred' }] },
    })
    const w = await mountCorrection()
    const trigger = () => w.get(byId('lane-correction-open-constraints'))
    expect(trigger().text()).toBe('辅助标签与主体词 2')
    await trigger().trigger('click')
    await addConstraint(w, '开源')
    expect(w.findAll(byId('lane-constraint-row'))).toHaveLength(3)
    await w.get('.app-dialog__close').trigger('click')
    expect(trigger().text()).toBe('辅助标签与主体词 3')
    expect(saveButton(w).text()).toBe('保存 · 1')

    await trigger().trigger('click')
    const rows = () => w.findAll(byId('lane-constraint-row'))
    expect(rows()[2]!.text()).toContain('开源')
    expect(rows()[2]!.text()).not.toContain('新建词')
    await rows()[0]!.get(byId('lane-constraint-mode')).trigger('click')
    expect(rows()[0]!.get(byId('lane-constraint-mode')).text()).toBe('偏好')
    await rows()[1]!.get(byId('lane-constraint-remove')).trigger('click')
    expect(w.get(byId('lane-constraint-deleted')).text()).toContain('芯片')
    await w.get('.app-dialog__close').trigger('click')
    expect(trigger().text()).toBe('辅助标签与主体词 2')
    expect(saveButton(w).text()).toBe('保存 · 3')
    expectNoCorrectionWrites()
  })
  it('主体词与别名计入徽标和保存计数，并逐项回执', async () => {
    const constraints = [{ term: 'DeepSeek', mode: 'required' }]
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: ['DeepSeek'], subject_aliases: ['dsh'] },
    })
    const w = await mountCorrection()
    const trigger = () => w.get(byId('lane-correction-open-constraints'))
    expect(trigger().text()).toBe('辅助标签与主体词 3')
    await trigger().trigger('click')
    await w.get('[data-testid="lane-subject-term"] input').setValue('DSH')
    await w.get('[data-testid="lane-subject-submit"]').trigger('click')
    await w.findAll('[data-testid="lane-subject-remove"]')[2]!.trigger('click')
    await w.get('.app-dialog__close').trigger('click')
    expect(trigger().text()).toBe('辅助标签与主体词 3')
    expect(saveButton(w).text()).toBe('保存 · 2')
    expectNoCorrectionWrites()

    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenNthCalledWith(
      1,
      7,
      constraints,
      { subject_terms: ['DeepSeek', 'DSH'], subject_aliases: ['dsh'] },
    )
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenNthCalledWith(
      2,
      7,
      constraints,
      { subject_terms: ['DeepSeek', 'DSH'], subject_aliases: [] },
    )
    expect(w.get(byId('lane-correction-receipts')).text()).toContain('新增主体词：DSH · 已保存')
    expect(w.get(byId('lane-correction-receipts')).text()).toContain('移除别名：dsh · 已保存')
    expect(trigger().text()).toBe('辅助标签与主体词 3')
  })
})

describe('BoardComposeOverlay · 显式保存', () => {
  it('成员移出 + 新增约束 + 改名 → 保存 · 3，逐项保存后归零', async () => {
    const w = await mountCorrection()
    await stageThreeChanges(w)
    expect(saveButton(w).text()).toBe('保存 · 3')
    expect(saveButton(w).attributes('disabled')).toBeUndefined()
    expectNoCorrectionWrites()

    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(101, null)
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledExactlyOnceWith(7, [expect.objectContaining({ term: '模型发布', mode: 'required' })])
    expect(reportsMock.updateTopic).toHaveBeenCalledExactlyOnceWith(7, { label: '新泳道名' })
    expect(saveButton(w).text()).toBe('保存 · 0')
    expect(saveButton(w).attributes('disabled')).toBeDefined()
    const receipts = w.get(byId('lane-correction-receipts'))
    expect(receipts.findAll('li').map(row => row.text())).toEqual([
      '泳道改名：新泳道名 · 已保存', '移出成员：成员一 · 已保存', '新增辅助标签：模型发布 · 已保存',
    ])
    expect(notifyMock.success).toHaveBeenLastCalledWith('已保存 3 项')
  })

  it('部分失败：保留失败项和失败回执，重试不重复提交成功项', async () => {
    reportsMock.setSectionAssignment.mockResolvedValueOnce({ success: false, error: '写入被拒' })
    const w = await mountCorrection()
    await stageThreeChanges(w)
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(saveButton(w).text()).toBe('保存 · 1')
    expect(w.get(byId('lane-correction-receipts')).text()).toContain('移出成员：成员一 · 保存失败：写入被拒')
    expect(w.get(byId('lane-removed-101')).text()).toContain('未保存')
    expect(w.get(byId('lane-node-101')).classes()).toContain('is-error')
    expect(w.find(byId('lane-correction-rename-draft')).exists()).toBe(false)
    expect(notifyMock.error).toHaveBeenLastCalledWith('已保存 2 项，1 项失败，请重试')

    await saveButton(w).trigger('click')
    await flushPromises()
    expect(reportsMock.setSectionAssignment.mock.calls).toEqual([[101, null], [101, null]])
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledTimes(1)
    expect(reportsMock.updateTopic).toHaveBeenCalledTimes(1)
    expect(saveButton(w).text()).toBe('保存 · 0')
    expect(w.get(byId('lane-removed-101')).text()).not.toContain('未保存')
  })

  it('拖拽成员只改变草稿；保存期间锁住其他写入口和离开', async () => {
    let resolveWrite!: (result: { success: boolean }) => void
    reportsMock.setSectionAssignment.mockReturnValueOnce(new Promise(resolve => { resolveWrite = resolve }))
    const w = await mountCorrection()
    const surface = w.get(byId('lane-correction-canvas')).element
    const target = w.get(byId('lane-dropzone-candidate'))
    const to = { x: 400, y: Number(target.attributes('y')) + Number(target.attributes('height')) / 2 }
    w.get(byId('lane-node-101')).element.dispatchEvent(pointer('pointerdown', { x: 400, y: 65 }))
    surface.dispatchEvent(pointer('pointermove', to))
    surface.dispatchEvent(pointer('pointerup', to))
    await nextTick()
    expect(w.get(byId('lane-removed-101')).text()).toContain('未保存')
    expectNoCorrectionWrites()

    await saveButton(w).trigger('click')
    expect(saveButton(w).attributes('disabled')).toBeDefined()
    expect(w.get(byId('lane-correction-receipts')).text()).toContain('正在保存')
    for (const id of ['lane-correction-name', 'lane-restore-101', 'lane-correction-open-picker', 'lane-correction-open-constraints', 'compose-cancel']) {
      expect(w.get(byId(id)).attributes('disabled')).toBeDefined()
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toBeUndefined()
    expect(w.find(byId('lane-correction-leave')).exists()).toBe(false)
    resolveWrite({ success: true })
    await flushPromises()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(101, null)
  })
})

describe('BoardComposeOverlay · 离开确认', () => {
  it('无变更直接关闭', async () => {
    const w = await mountCorrection()
    await w.get(byId('compose-cancel')).trigger('click')
    expect(w.emitted('close')).toEqual([[]])
    expect(w.find(byId('lane-correction-leave')).exists()).toBe(false)
    expectNoCorrectionWrites()
  })

  it('点返回后继续编辑：草稿保留，未离开也未保存', async () => {
    const w = await mountCorrection()
    await stageRename(w, '新泳道名')
    await w.get(byId('compose-cancel')).trigger('click')
    expect(w.get('.app-dialog').findAll('button').map(button => button.text()))
      .toEqual(['保存并关闭', '放弃变更', '继续编辑'])
    await w.get(byId('lane-correction-stay')).trigger('click')
    expect(w.find(byId('lane-correction-leave')).exists()).toBe(false)
    expect(saveButton(w).text()).toBe('保存 · 1')
    expect(w.emitted('close')).toBeUndefined()
    expectNoCorrectionWrites()
  })

  it('Esc 打开确认，放弃变更后关闭且不写接口', async () => {
    const w = await mountCorrection()
    await w.get(byId('lane-member-check-101')).trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(w.get(byId('lane-correction-leave')).text()).toContain('关闭前要保存吗')
    await w.get(byId('lane-correction-discard')).trigger('click')
    expect(w.emitted('close')).toEqual([[]])
    expect(w.find(byId('lane-member-101')).exists()).toBe(true)
    expect(saveButton(w).text()).toBe('保存 · 0')
    expectNoCorrectionWrites()
  })

  it('切泳道先确认，保存并关闭成功后才切到目标泳道', async () => {
    const w = await mountCorrection({ laneOptions: [{ label: '另一个泳道', value: '9' }] })
    await stageRename(w, '新泳道名')
    await w.get(byId('lane-correction-switch')).setValue('9')
    expect(w.get(byId('lane-correction-leave')).text()).toContain('切换泳道前要保存吗')
    expect(w.emitted('switchLane')).toBeUndefined()
    expectNoCorrectionWrites()
    await w.get(byId('lane-correction-save-leave')).trigger('click')
    await flushPromises()
    expect(reportsMock.updateTopic).toHaveBeenCalledExactlyOnceWith(7, { label: '新泳道名' })
    expect(w.emitted('switchLane')).toEqual([[9]])
  })

  it('保存并关闭如果部分失败，不离开也不丢失失败项', async () => {
    reportsMock.updateTopic.mockResolvedValueOnce({ success: false, error: '不能改名' })
    const w = await mountCorrection()
    await stageThreeChanges(w)
    await w.get(byId('compose-cancel')).trigger('click')
    await w.get(byId('lane-correction-save-leave')).trigger('click')
    await flushPromises()
    expect(w.emitted('close')).toBeUndefined()
    expect(saveButton(w).text()).toBe('保存 · 1')
    expect(w.get(byId('lane-correction-receipts')).text()).toContain('不能改名')
  })
})

describe('BoardComposeOverlay · 右栏三段请求状态', () => {
  it.each(['lane-recommend', 'lane-members', 'lane-removed'])('%s：骨架覆盖空态，读取失败可在段内重试', async (prefix) => {
    let finishRead!: (result: { success: boolean, error: string }) => void
    persistentMock.getComposeCandidates.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve }))
    const w = beginMountCorrection()
    await nextTick()
    expect(w.find(byId(`${prefix}-loading`)).exists()).toBe(true)
    expect(w.find(byId(`${prefix}-empty`)).exists()).toBe(false)
    finishRead({ success: false, error: '清单读取失败' })
    await flushPromises()
    expect(w.get(byId(`${prefix}-error`)).text()).toContain('清单读取失败')
    expect(w.find(byId(`${prefix}-empty`)).exists()).toBe(false)
    await w.get(byId(`${prefix}-retry`)).trigger('click')
    await flushPromises()
    expect(persistentMock.getComposeCandidates).toHaveBeenCalledTimes(2)
    expect(w.find(byId(`${prefix}-error`)).exists()).toBe(false)
    expectNoCorrectionWrites()
  })
})

describe('BoardComposeOverlay · 窄屏（A-5）', () => {
  it('窄屏只提示「需要宽屏或横屏」，不渲染残缺工作台', async () => {
    narrowState.value = true
    const w = await mountCorrection()
    expect(w.find('[data-testid="lane-correction-narrow"]').text()).toContain('泳道修正需要宽屏或横屏')
    expect(w.find('[data-testid="lane-correction-left"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-correction-canvas"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-correction-right"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-correction-commands"]').exists()).toBe(false)
    narrowState.value = false
  })
})

describe('BoardComposeOverlay · 新建模式不变', () => {
  it('新建模式仍是三栏（候选栏 / 画布 / 右栏），没有修正模式的两栏栅格', async () => {
    const w = mount(BoardComposeOverlay, {
      props: { boardId: 1974, boardLabel: '测试版块' },
      attachTo: document.body,
      global: { stubs: { teleport: true } },
    })
    await flushPromises()
    await flushPromises()
    expect(w.find('.bco__right').exists()).toBe(true)
    expect(w.find('.bco__left-compose').exists()).toBe(true)
    expect(w.find('[data-testid="lane-correction-left"]').exists()).toBe(false)
    expect(w.find('.bco__workbench--correction').exists()).toBe(false)
    expect(w.find('[data-testid="lane-compose-canvas"]').exists()).toBe(true)
  })

  it('新建模式不渲染生效时机徽标组（出口是「起名并创建」）', async () => {
    const w = mount(BoardComposeOverlay, {
      props: { boardId: 1974, boardLabel: '测试版块' },
      attachTo: document.body,
      global: { stubs: { teleport: true } },
    })
    await flushPromises()
    await flushPromises()
    // 正锚：新建工作面确实渲染了（避免 mount 异常/窄屏分支导致假绿）
    expect(w.find('[data-testid="lane-compose-canvas"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-correction-effect-badges"]').exists()).toBe(false)
  })
})
