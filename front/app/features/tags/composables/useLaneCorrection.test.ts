import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLaneCorrection } from './useLaneCorrection'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'

/**
 * 泳道修正工作面状态机用例（test-cases 故事 A / B / D 的取数与写路径落点）。
 *
 * 判据（机械断言）：
 * - 取数：窗口内成员、无归属候选、当前首义来源与节点集；
 * - **草稿与显式保存（I12）**：移除 / 加回 / 加入 / 定首义 / 改名 / 辅助标签都只改草稿，
 *   `draftCount` = 工作副本与基线的差；保存前零写请求；`saveDraft()` 逐项提交、逐项回执，
 *   部分失败只留失败项，重试不重提成功项；
 * - 移除：进草稿 `{topic_id: null}`（直接解除归属，不选去处）+ 节点进「已移出（本次）」；
 * - 首义：挑选弹窗确定直接进草稿；
 * - 选择池 = **同版块全部段落**（topic-lane-subject-evidence 3.4）：本泳道 / 其它泳道 / 无归属三种来源，
 *   无向量行入池但不可选；移出成员不改首义选择集（首义与归属独立）；
 * - 自动首义无节点集 → 无「更早」节点（不虚构）。
 */

const { persistentMock } = vi.hoisted(() => ({
  persistentMock: { getComposeCandidates: vi.fn() },
}))

const { reportsMock } = vi.hoisted(() => ({
  reportsMock: {
    getTopicLifeline: vi.fn(),
    getTopicAnchor: vi.fn(),
    getBoardSectionTimeline: vi.fn(),
    setSectionAssignment: vi.fn(),
    updateTopicAnchor: vi.fn(),
    updateTopic: vi.fn(),
    getTopicLaneConstraints: vi.fn(),
    putTopicLaneConstraints: vi.fn(),
  },
}))

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
}))

vi.mock('~/api/persistentTopics', () => ({ usePersistentTopicsApi: () => persistentMock }))
vi.mock('~/api/dailyReports', () => ({ useDailyReportsApi: () => reportsMock }))
vi.mock('~/composables/useNotify', () => ({ useNotify: () => notifyMock }))

const { dynamicsMock } = vi.hoisted(() => ({
  dynamicsMock: { loadLaneDynamics: vi.fn() },
}))

vi.mock('~/api/laneDynamicsWindow', () => ({ useLaneDynamicsWindowApi: () => dynamicsMock }))

function section(
  id: string,
  date: string,
  label: string,
  topicId?: string,
  embedding: number[] = [1, 0],
  owner?: { label: string, status: string },
) {
  return {
    id,
    reportId: '1',
    periodDate: date,
    clusterLabel: label,
    embedding,
    persistentTopicId: topicId,
    persistentTopic: topicId ? { id: topicId, label: owner?.label ?? 'AI 前沿', status: owner?.status ?? 'active' } : undefined,
  }
}

/** 窗口内：m1 / m2 属本泳道，c1 无归属，r1 属别的泳道。 */
const WINDOW_SECTIONS = [
  section('101', '2026-11-10', '成员一', '7'),
  section('102', '2026-11-12', '成员二', '7', [0.9, 0.1]),
  section('103', '2026-11-11', '候选节点', undefined, [0.8, 0.2]),
  section('104', '2026-11-11', '别的泳道节点', '9', [0.7, 0.3]),
]

/** 泳道全量成员：含窗外节点 f1（也是当前首义集的一员）。 */
const LIFELINE_SECTIONS = [
  { id: 101, period_date: '2026-11-10', cluster_label: '成员一', topic_match_distance: 0.09 },
  { id: 102, period_date: '2026-11-12', cluster_label: '成员二', topic_match_distance: 0.16 },
  { id: 109, period_date: '2026-10-21', cluster_label: '窗外首义节点', topic_match_distance: 0.31 },
  { id: 150, period_date: '2026-10-05', cluster_label: '更早的其它历史节点', topic_match_distance: 0.4 },
]

/** 后端「更早成员」全量口径（窗口外的本话题成员，升序）。 */
const EARLY_MEMBERS = [
  { id: '109', reportId: '2', periodDate: '2026-10-21', clusterLabel: '窗外首义节点', persistentTopicId: '7', topicMatchDistance: 0.31, embedding: [0.9, 0.1] },
  { id: '150', reportId: '3', periodDate: '2026-10-05', clusterLabel: '更早的其它历史节点', persistentTopicId: '7', topicMatchDistance: 0.4, embedding: [0.9, 0.1] },
]

/**
 * 整版块时间线（`GET /semantic-boards/:id/section-timeline?days=0`）：窗口内四条 + 更早四条，
 * 覆盖三种来源与一条无向量行（211）。
 */
const topic = (id: number, label: string, status = 'active') => ({ id, label, status, color: '#000', consecutive_hits: 1, can_activate: false })
const TIMELINE = [
  { id: 101, report_id: 1, period_date: '2026-11-10', cluster_label: '成员一', status: 'continuing', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 7, persistent_topic: topic(7, 'AI 前沿') },
  { id: 102, report_id: 1, period_date: '2026-11-12', cluster_label: '成员二', status: 'continuing', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 7, persistent_topic: topic(7, 'AI 前沿') },
  { id: 103, report_id: 1, period_date: '2026-11-11', cluster_label: '候选节点', status: 'emerging', article_count: 1, thread_count: 1, has_embedding: true },
  { id: 104, report_id: 1, period_date: '2026-11-11', cluster_label: '别的泳道节点', status: 'continuing', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 9, persistent_topic: topic(9, '别的泳道') },
  { id: 109, report_id: 2, period_date: '2026-10-21', cluster_label: '窗外首义节点', status: 'ending', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 7, persistent_topic: topic(7, 'AI 前沿') },
  { id: 150, report_id: 3, period_date: '2026-10-05', cluster_label: '更早的其它历史节点', status: 'ending', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 7, persistent_topic: topic(7, 'AI 前沿') },
  { id: 210, report_id: 4, period_date: '2026-10-15', cluster_label: '别泳道的更早段落', status: 'ending', article_count: 1, thread_count: 1, has_embedding: true, persistent_topic_id: 9, persistent_topic: topic(9, '别的泳道') },
  { id: 211, report_id: 5, period_date: '2026-09-30', cluster_label: '没有向量的历史段落', status: 'ending', article_count: 1, thread_count: 1, has_embedding: false },
]

/** 让整版块时间线可用（挑选弹窗打开时宿主会调 loadAnchorCandidates）。 */
function seedTimeline() {
  reportsMock.getBoardSectionTimeline.mockResolvedValue({ success: true, data: { sections: TIMELINE, relations: [] } })
}

function makeComposableWith(overrides: Partial<Parameters<typeof useLaneCorrection>[0]> = {}) {
  const laneLabel = ref('AI 前沿')
  const renamed: string[] = []
  const state = useLaneCorrection({
    boardId: ref(3),
    topicId: ref(7),
    laneLabel,
    onRenamed: (label) => { renamed.push(label) },
    ...overrides,
  })
  return { state, laneLabel, renamed }
}

function makeComposable() {
  return makeComposableWith()
}

beforeEach(() => {
  persistentMock.getComposeCandidates.mockReset()
  reportsMock.getTopicLifeline.mockReset()
  reportsMock.getTopicAnchor.mockReset()
  reportsMock.getBoardSectionTimeline.mockReset()
  reportsMock.setSectionAssignment.mockReset()
  reportsMock.updateTopicAnchor.mockReset()
  reportsMock.updateTopic.mockReset()
  reportsMock.getTopicLaneConstraints.mockReset()
  reportsMock.putTopicLaneConstraints.mockReset()
  notifyMock.success.mockReset()
  notifyMock.error.mockReset()
  notifyMock.warn.mockReset()

  persistentMock.getComposeCandidates.mockResolvedValue({
    success: true,
    data: {
      sections: WINDOW_SECTIONS,
      relations: [],
      candidateChains: [],
      matchThreshold: 0.3,
      window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
    },
  })
  reportsMock.getTopicLifeline.mockResolvedValue({ success: true, data: { sections: LIFELINE_SECTIONS, relations: [] } })
  reportsMock.getTopicAnchor.mockResolvedValue({
    success: true,
    data: { topic_id: 7, source: 'auto', section_ids: [], override_count: 0, effective_from: '' },
  })
  reportsMock.setSectionAssignment.mockResolvedValue({ success: true, data: { section_id: 1, topic_id: null } })
  reportsMock.updateTopicAnchor.mockResolvedValue({ success: true, data: null })
  reportsMock.updateTopic.mockResolvedValue({ success: true, data: null })
  reportsMock.getTopicLaneConstraints.mockResolvedValue({ success: true, data: { constraints: [] } })
  reportsMock.putTopicLaneConstraints.mockImplementation(async (topicId: number, constraints: Array<{ term: string, mode: 'required' | 'preferred' }>) => ({
    success: true,
    data: { constraints: constraints.map((row, index) => ({ ...row, id: index + 1, topicId, embeddingModel: 'x', createdAt: '', updatedAt: '' })) },
  }))
  seedTimeline()
  dynamicsMock.loadLaneDynamics.mockReset().mockResolvedValue({ success: false, error: 'not seeded' })
})

describe('useLaneCorrection · 失效引用', () => {
  it('只剔除读端确认失效的 id，保留本地未加载的历史节点，并在回执合计读写两端的剔除', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.requestAnchorApply(['101', '9931', '7777', '7788'])).toBe(true)
    reportsMock.getTopicAnchor.mockResolvedValueOnce({
      success: true,
      data: { source: 'manual', section_ids: [101], dropped_section_ids: [9931] },
    })
    await state.reloadAnchor()
    expect(state.droppedAnchorIds.value).toEqual([9931])
    reportsMock.updateTopicAnchor.mockResolvedValue({
      success: true,
      data: { selected_sections: [101, 7777], dropped_section_ids: [7788] },
    })
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: { source: 'manual', section_ids: [101, 7777], dropped_section_ids: [] },
    })

    expect(await state.saveDraft()).toEqual({ saved: 1, failed: 0 })
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledExactlyOnceWith(7, [101, 7777, 7788])
    expect(notifyMock.warn).toHaveBeenCalledWith(expect.stringContaining('已剔除 1 个失效节点'))
    expect(state.draftReceipts.value[0]).toMatchObject({ ok: true, label: '重设首义 · 已剔除 2 个失效节点' })
    expect(state.anchorSectionIds.value).toEqual([101, 7777])
    expect(state.draftCount.value).toBe(0)
  })

  it('一键剔除即使不改变有效节点集，也能进入草稿，显式保存时才重写首义', async () => {
    reportsMock.getTopicAnchor.mockResolvedValueOnce({
      success: true,
      data: { source: 'manual', section_ids: [101], dropped_section_ids: [9931] },
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.requestAnchorApply(['101'], ['9931'])).toBe(true)
    expect(state.draftCount.value).toBe(1)
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
    await state.saveDraft()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledExactlyOnceWith(7, [101])
    expect(state.draftReceipts.value[0]?.label).toContain('已剔除 1 个失效节点')
  })

  it('归属回报节点已被替换时移出草稿，其它项继续保存、普通错误可重试', async () => {
    const { state } = makeComposable()
    await state.load()
    state.removeMember('101')
    state.removeMember('102')
    state.requestAnchorApply(['103'])
    reportsMock.setSectionAssignment
      .mockResolvedValueOnce({ success: false, error: '该节点已被日报重生成替换' })
      .mockResolvedValueOnce({ success: false, error: '不属于当前版块' })

    expect(await state.saveDraft()).toEqual({ saved: 1, failed: 2 })
    expect(state.draftNodeIds.value).toEqual(['102'])
    expect(notifyMock.warn).toHaveBeenCalledWith(expect.stringContaining('#101 已被日报重生成替换'))
    expect(state.draftReceipts.value).toEqual([
      expect.objectContaining({ key: 'assignment:101', ok: false, error: '该节点已被日报重生成替换' }),
      expect.objectContaining({ key: 'assignment:102', ok: false, error: '不属于当前版块' }),
      expect.objectContaining({ key: 'anchor', ok: true }),
    ])
    await state.saveDraft()
    expect(reportsMock.setSectionAssignment.mock.calls).toEqual([[101, null], [102, null], [102, null]])
  })
})

describe('useLaneCorrection · 取数与派生', () => {
  it('成员按窗口内归属计数，候选只取无归属节点，其它泳道只读', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.memberNodes.value.map(node => node.id)).toEqual(['101', '102'])
    expect(state.candidateNodes.value.map(node => node.id)).toEqual(['103'])
    expect(state.readonlyNodes.value.map(node => node.id)).toEqual(['104'])
    expect(state.emptyKind.value).toBeNull()
  })

  it('候选口径：无归属 + 属 candidate（动态）泳道的节点进候选；属 active 泳道的只读', async () => {
    persistentMock.getComposeCandidates.mockResolvedValue({
      success: true,
      data: {
        sections: [
          section('101', '2026-11-10', '成员一', '7'),
          section('102', '2026-11-12', '成员二', '7', [0.9, 0.1]),
          section('103', '2026-11-11', '无归属候选', undefined, [0.8, 0.2]),
          section('104', '2026-11-11', '动态泳道节点', '9', [0.7, 0.3], { label: '动态泳道', status: 'candidate' }),
          section('105', '2026-11-11', '正式泳道节点', '11', [0.6, 0.4], { label: '正式泳道', status: 'active' }),
        ],
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
      },
    })
    const { state } = makeComposable()
    await state.load()

    // 候选 = 无归属（103）+ 动态泳道（104）；正式泳道（105）不作候选。
    expect(state.candidateNodes.value.map(node => node.id).sort()).toEqual(['103', '104'])
    // 正式泳道节点仍作只读参照；动态泳道节点不作只读（它已是候选）。
    expect(state.readonlyNodes.value.map(node => node.id)).toEqual(['105'])
    // 候选节点带来源泳道名（改挂来源要看得见）。
    expect(state.candidateNodes.value.find(n => n.id === '104')!.topicLabel).toBe('动态泳道')
  })

  it('成员接近度 = 1 − topic_match_distance；候选接近度按质心实时算', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.memberNodes.value[0]!.proximity).toBeCloseTo(0.91, 5)
    const candidate = state.candidateNodes.value[0]!
    expect(candidate.proximity).not.toBeNull()
    expect(candidate.proximity!).toBeGreaterThan(0)
  })

  it('接近度两把尺子可区分：成员 = 归属快照，关联推荐 = 实时估算', async () => {
    persistentMock.getComposeCandidates.mockResolvedValue({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
        earlyMembers: EARLY_MEMBERS,
      },
    })
    const { state } = makeComposable()
    await state.load()
    // 成员行：归属快照（topic_match_distance 换算，入库即冻结）。
    expect(state.memberNodes.value[0]!.proximityKind).toBe('snapshot')
    expect(state.memberNodes.value[0]!.proximity).toBeCloseTo(0.91, 5)
    // 更早成员：同样是快照。
    expect(state.earlierMemberNodes.value[0]!.proximityKind).toBe('snapshot')
    // 关联推荐：对当前成员质心的实时估算。
    expect(state.candidateNodes.value[0]!.proximityKind).toBe('estimate')
  })

  it('「全部 M」唯一来源 = 成员 section 总数（窗口内 + 窗口外）', async () => {
    persistentMock.getComposeCandidates.mockResolvedValue({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
        earlyMembers: EARLY_MEMBERS,
      },
    })
    const { state } = makeComposable()
    await state.load()
    // 窗口内成员 2 + 窗口外成员 2 = 全部 4（左栏徽标与首义面板同数）。
    expect(state.memberNodes.value).toHaveLength(2)
    expect(state.earlierMemberNodes.value).toHaveLength(2)
    expect(state.totalMemberCount.value).toBe(4)
  })

  it('旧后端（无全量口径）→ 「全部 M」为 null（徽标回退只显示窗口数，不造假）', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.totalMemberCount.value).toBeNull()
  })

  it('首次加载失败 → 错误态，不呈现业务空态', async () => {
    persistentMock.getComposeCandidates.mockResolvedValue({ success: false, error: '泳道成员读取失败' })
    const { state } = makeComposable()
    await state.load()
    expect(state.loadError.value).toBe('泳道成员读取失败')
    expect(state.emptyKind.value).toBeNull()
  })
})

describe('useLaneCorrection · 移除与加回（故事 B）', () => {
  it('取消勾选先把节点移入「已移出（本次）」，显式保存才解除归属', async () => {
    const { state } = makeComposable()
    await state.load()
    const ok = await state.removeMember('101')
    expect(ok).toBe(true)
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    expect(state.memberNodes.value.map(node => node.id)).toEqual(['102'])
    expect(state.removedNodes.value.map(node => node.id)).toEqual(['101'])
    expect(notifyMock.success).toHaveBeenLastCalledWith('已移出，保存后生效')
    await state.saveDraft()
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(101, null)
    expect(state.removedNodes.value.map(node => node.id)).toEqual(['101'])
  })

  it('移除成员不改首义选择集（首义与归属独立）；移出后该段落在候选池里标为无归属', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    expect(state.requestAnchorApply(['101', '102'])).toBe(true)
    await state.removeMember('101')
    expect(state.anchorSectionIds.value).toEqual([101, 102])
    expect(state.anchorCandidates.value.find(node => node.id === '101')?.sourceGroup).toBe('none')
  })

  it('已保存的移出可以加回：暂存时不写，保存才写 topic_id: 本泳道', async () => {
    const { state } = makeComposable()
    await state.load()
    state.removeMember('101')
    await state.saveDraft()
    const ok = state.restoreMember('101')
    expect(ok).toBe(true)
    expect(reportsMock.setSectionAssignment).toHaveBeenCalledExactlyOnceWith(101, null)
    expect(state.memberNodes.value.map(node => node.id)).toContain('101')
    expect(state.removedNodes.value).toHaveLength(0)
    expect(notifyMock.success).toHaveBeenLastCalledWith('已加回本泳道，保存后生效')
    await state.saveDraft()
    expect(reportsMock.setSectionAssignment).toHaveBeenLastCalledWith(101, 7)
  })

  it('未保存的移出再加回即撤销；保存失败仍展示草稿，放弃后回到已保存状态', async () => {
    reportsMock.setSectionAssignment.mockResolvedValue({ success: false, error: '移除失败' })
    const { state } = makeComposable()
    await state.load()
    state.removeMember('101')
    state.restoreMember('101')
    expect(state.draftCount.value).toBe(0)
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    state.removeMember('101')
    expect(await state.saveDraft()).toEqual({ saved: 0, failed: 1 })
    expect(state.memberNodes.value.map(node => node.id)).not.toContain('101')
    expect(state.actionError.value).toBe('移除失败')
    state.discardDraft()
    expect(state.memberNodes.value.map(node => node.id)).toContain('101')
  })

  it('切窗口时保留移出草稿，不把该成员重复显示在更早成员中', async () => {
    const { state } = makeComposable()
    await state.load()
    state.removeMember('101')
    persistentMock.getComposeCandidates.mockResolvedValueOnce({
      success: true,
      data: {
        sections: WINDOW_SECTIONS.filter(row => row.id !== '101'),
        earlyMembers: [WINDOW_SECTIONS[0]],
        relations: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-11', to: '2026-11-13', days: 3 },
      },
    })
    await state.setWindow(14)
    expect(state.draftCount.value).toBe(1)
    expect(state.earlierMemberNodes.value).toHaveLength(0)
    expect(state.removedNodes.value).toMatchObject([{ id: '101', outsideWindow: true }])
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    state.discardDraft()
    expect(state.earlierMemberNodes.value.map(node => node.id)).toEqual(['101'])
  })
})

describe('useLaneCorrection · 首义范围（故事 A）', () => {
  it('确认选定节点先进入草稿，保存后写 section_ids 并重读首义来源', async () => {
    const { state } = makeComposable()
    await state.load()
    // 写成功后重读首义（纯读）会看到刚落库的 override → 来源转为人工、节点集为刚提交的两个
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: {
        topic_id: 7,
        source: 'manual',
        section_ids: [101, 102],
        override_count: 1,
        effective_from: 'immediate',
        anchor_origin: { resolved: true, section_id: 101, title: '成员一', period_date: '2026-11-10' },
      },
    })
    expect(state.draftCount.value).toBe(0)
    expect(state.requestAnchorApply(['101', '102'])).toBe(true)
    expect(state.draftCount.value).toBe(1)
    expect(notifyMock.success).toHaveBeenLastCalledWith('首义已加入待保存')
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
    expect(state.anchorDirty.value).toBe(true)
    expect(state.anchorSourceLabel.value).toBe('自动（创建话题时写入）')
    await state.saveDraft()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledExactlyOnceWith(7, [101, 102])
    expect(state.anchorSource.value).toBe('manual')
    expect(state.anchorSourceLabel.value).toBe('人工（选定的 2 个节点）')
    expect(state.anchorDirty.value).toBe(false)
    // 写后重读一次（load 一次 + 写后一次），让只读块反映真实结果而不是写前的旧值
    expect(reportsMock.getTopicAnchor).toHaveBeenCalledTimes(2)
    expect(state.anchorOriginKind.value).toBe('resolved')
  })

  it('写成功后重读失败：不抹掉刚写入的写入结论，但也不伪造「可考」', async () => {
    const { state } = makeComposable()
    await state.load()
    reportsMock.getTopicAnchor.mockResolvedValue({ success: false, error: '读挂了' })
    expect(state.requestAnchorApply(['101'])).toBe(true)
    await state.saveDraft()
    expect(state.anchorSourceLabel.value).toBe('人工（选定的 1 个节点）')
    // 来源节点回到「读失败」态（保守），不得变成「创建时写入·来源不可考」
    expect(state.anchorOriginKind.value).toBe('error')
  })

  it('重新挑选替换同一项首义草稿，选回已保存的集合则撤销该项', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: { topic_id: 7, source: 'manual', section_ids: [109], override_count: 1, effective_from: 'immediate' },
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.requestAnchorApply(['101'])).toBe(true)
    expect(state.draftCount.value).toBe(1)
    expect(state.requestAnchorApply(['102'])).toBe(true)
    expect(state.anchorSectionIds.value).toEqual([102])
    expect(state.draftCount.value).toBe(1)
    expect(state.requestAnchorApply([])).toBe(false)
    expect(state.anchorSectionIds.value).toEqual([102])
    expect(state.requestAnchorApply(['109'])).toBe(true)
    expect(state.draftCount.value).toBe(0)
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
  })

  it('提交时忽略无可用向量的行并提示被忽略条数（不让一次提交整体失败）', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    expect(state.requestAnchorApply(['101', '211'])).toBe(true)
    await state.saveDraft()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledWith(7, [101])
    expect(notifyMock.warn).toHaveBeenCalledWith('已忽略 1 条无可用向量的段落')
  })

  it('所选段落全部无向量：拒绝提交并说明原因（不发请求）', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    expect(state.requestAnchorApply(['211'])).toBe(false)
    expect(state.draftCount.value).toBe(0)
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
    expect(state.actionError.value).toContain('没有可用向量')
  })

  it('写入口单一：改名 / 归属 / 首义 / 标签都只在保存时调用 submitChange', async () => {
    const submitted: string[] = []
    const { state } = makeComposableWith({
      submitChange: async (change) => {
        submitted.push(change.kind)
        return { success: true }
      },
    })
    await state.load()
    await state.removeMember('101')
    await state.addMember('103')
    state.requestAnchorApply(['101'])
    state.commitRename('新名字')
    state.addConstraint('模型')
    expect(submitted).toEqual([])
    await state.saveDraft()
    expect(submitted).toEqual(['rename', 'assignment', 'assignment', 'anchor', 'constraint'])
    expect(reportsMock.setSectionAssignment).not.toHaveBeenCalled()
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
    expect(reportsMock.updateTopic).not.toHaveBeenCalled()
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
  })
})

describe('useLaneCorrection · 首义选择池 = 同版块全部段落（topic-lane-subject-evidence 3.4 / 故事 D）', () => {
  it('自动首义无节点集 → 无「更早」节点（不虚构）', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.anchorNodes.value).toHaveLength(0)
    expect(state.earlierAnchorNodes.value).toHaveLength(0)
  })

  it('人工首义集含窗外节点 → 进「更早」分组（日期如实），首义集里不在窗口 / 成员里的节点由时间线补全', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: { topic_id: 7, source: 'manual', section_ids: [109, 101], override_count: 1, effective_from: 'immediate' },
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.earlierAnchorNodes.value.map(node => node.id)).toEqual(['109'])
    expect(state.earlierAnchorNodes.value[0]!.date).toBe('2026-10-21')
  })

  it('人工首义集含既不在窗口也不在成员里的段落 → 打开时自动取时间线补全（不丢节点）', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue({
      success: true,
      data: { topic_id: 7, source: 'manual', section_ids: [210, 101], override_count: 1, effective_from: 'immediate' },
    })
    const { state } = makeComposable()
    await state.load()
    await flushPromises()
    expect(reportsMock.getBoardSectionTimeline).toHaveBeenCalledWith(3, 0)
    // 210 是别泳道的更早段落：首义可考、可展示，归属不动
    expect(state.anchorNodes.value.map(node => node.id).sort()).toEqual(['101', '210'])
    expect(state.earlierAnchorNodes.value[0]!.topicLabel).toBe('别的泳道')
  })

  it('后端给了全量口径 → 更早成员进池（接近度 = 1 − 锚定距离），计数 = 窗口 + 更早', async () => {
    persistentMock.getComposeCandidates.mockResolvedValue({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
        earlyMembers: EARLY_MEMBERS,
      },
    })
    const { state } = makeComposable()
    await state.load()

    // 更早成员 = 窗口外的本话题成员（接近度 = 1 − 锚定距离）。
    expect(state.earlierMemberNodes.value.map(node => node.id)).toEqual(['109', '150'])
    expect(state.earlierMemberNodes.value[0]!.proximity).toBeCloseTo(0.69, 5)
    expect(state.earlierMemberNodes.value[0]!.outsideWindow).toBe(true)

    // 全量计数（徽标「窗口内 N · 全部 M」的 M）。
    expect(state.totalMemberCount.value).toBe(4)

    await state.loadAnchorCandidates()
    // 成员（含更早）在池里都是本泳道来源，接近度来自归属快照（更早成员行覆盖时间线行）
    const pool = Object.fromEntries(state.anchorCandidates.value.map(node => [node.id, node]))
    expect(pool['109']!.sourceGroup).toBe('self')
    expect(pool['109']!.proximity).toBeCloseTo(0.69, 5)
    expect(pool['150']!.sourceGroup).toBe('self')
  })

  it('窗口内成员为 0 但更早成员有向量 → 质心仍可算，候选区非空（回归：质心空导致候选全空）', async () => {
    // 窗口内没有任何本话题成员；无归属候选 103 与质心同向（距离 0 ≤ 阈值）。
    const orphanWindow = WINDOW_SECTIONS.filter(section => section.id === '103')
    persistentMock.getComposeCandidates.mockResolvedValue({
      success: true,
      data: {
        sections: orphanWindow,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
        earlyMembers: EARLY_MEMBERS,
      },
    })
    const { state } = makeComposable()
    await state.load()

    // 窗口内成员 0；质心由更早成员向量撑起；候选 103（无归属）按距离入推荐。
    expect(state.memberNodes.value).toHaveLength(0)
    expect(state.recommendations.value.map(node => node.id)).toContain('103')
  })

  it('后端未给全量口径（旧后端）→ 更早成员不可得，成员计数回退只显示窗口数', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.earlyMembers.value).toBeNull()
    expect(state.totalMemberCount.value).toBeNull()
  })

  it('候选池覆盖三种来源：本泳道 / 其它泳道 / 无归属；无向量行入池但不可选；计数「窗口内 N · 全部 M」', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    const byId = Object.fromEntries(state.anchorCandidates.value.map(node => [node.id, node]))
    expect(Object.keys(byId).sort()).toEqual(['101', '102', '103', '104', '109', '150', '210', '211'])
    expect(byId['101']!.sourceGroup).toBe('self')
    expect(byId['102']!.sourceGroup).toBe('self')
    expect(byId['103']!.sourceGroup).toBe('none')
    expect(byId['104']!.sourceGroup).toBe('other')
    expect(byId['210']!.sourceGroup).toBe('other')
    expect(byId['210']!.topicLabel).toBe('别的泳道')
    expect(byId['211']!.sourceGroup).toBe('none')
    expect(byId['211']!.hasEmbedding).toBe(false)
    for (const id of ['101', '102', '103', '104', '109', '150', '210']) expect(byId[id]!.hasEmbedding).toBe(true)
    // 窗口内 4 / 全部 8（M = 版块候选总数，与成员计数「全部 M」不是一把尺子）
    expect(state.anchorWindowCount.value).toBe(4)
    expect(state.anchorTotalCount.value).toBe(8)
    // 默认时间范围 = 窗口内：池里只有窗口内 4 条
    expect(state.anchorPool.value.map(node => node.id).sort()).toEqual(['101', '102', '103', '104'])
    expect(state.anchorRangeCount.value).toBe(4)
  })

  it('来源分组过滤：self / other / none / all（纯前端）', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    state.anchorDateRange.value = 'all'
    const ids = (scope: 'all' | 'self' | 'other' | 'none') => {
      state.anchorScope.value = scope
      return state.anchorPool.value.map(node => node.id).sort()
    }
    expect(ids('all')).toEqual(['101', '102', '103', '104', '109', '150', '210', '211'])
    expect(ids('self')).toEqual(['101', '102', '109', '150'])
    expect(ids('other')).toEqual(['104', '210'])
    expect(ids('none')).toEqual(['103', '211'])
  })

  it('时间范围过滤：窗口内 / 更早 / 近 30 天 / 全部（纯前端，不重新取数）', async () => {
    const { state } = makeComposable()
    await state.load()
    await state.loadAnchorCandidates()
    reportsMock.getBoardSectionTimeline.mockClear()
    const ids = (range: 'window' | 'early' | 'd30' | 'd90' | 'all') => {
      state.anchorDateRange.value = range
      return state.anchorPool.value.map(node => node.id).sort()
    }
    expect(ids('window')).toEqual(['101', '102', '103', '104'])
    expect(ids('early')).toEqual(['109', '150', '210', '211'])
    // 以最新日报日（窗口 to = 11-13）为底：近 30 天 = 10-15 ~ 11-13
    expect(ids('d30')).toEqual(['101', '102', '103', '104', '109', '210'])
    expect(ids('d90')).toEqual(['101', '102', '103', '104', '109', '150', '210', '211'])
    expect(ids('all')).toEqual(['101', '102', '103', '104', '109', '150', '210', '211'])
    expect(reportsMock.getBoardSectionTimeline).not.toHaveBeenCalled()
  })

  it('跨泳道节点归一：加入别泳道 / 无归属节点后它在池里变成本泳道；时间线未取时窗口内节点照样入池', async () => {
    const { state } = makeComposable()
    await state.load()
    // 时间线未取：窗口内节点（带向量）已在池里
    expect(state.anchorCandidates.value.map(node => node.id).sort()).toEqual(['101', '102', '103', '104'])
    await state.addMember('103')
    await state.addMember('104')
    const byId = Object.fromEntries(state.anchorCandidates.value.map(node => [node.id, node]))
    expect(byId['103']!.sourceGroup).toBe('self')
    expect(byId['103']!.topicLabel).toBe('AI 前沿')
    expect(byId['104']!.sourceGroup).toBe('self')
  })

  it('时间线按版块取一次（缓存），切版块重取；失败置错误且下次重试', async () => {
    const { state } = makeComposable()
    reportsMock.getBoardSectionTimeline.mockResolvedValueOnce({ success: false, error: '时间线读取超时' })
    expect(await state.loadAnchorCandidates()).toBe(false)
    expect(state.anchorPoolError.value).toBe('时间线读取超时')
    expect(state.anchorPoolLoading.value).toBe(false)
    expect(await state.loadAnchorCandidates()).toBe(true)
    expect(state.anchorPoolError.value).toBeNull()
    expect(reportsMock.getBoardSectionTimeline).toHaveBeenCalledTimes(2)
    // 已取到：再调不重取
    await state.loadAnchorCandidates()
    expect(reportsMock.getBoardSectionTimeline).toHaveBeenCalledTimes(2)
    // 强制重试入口（弹窗「重试」）会重取
    await state.loadAnchorCandidates(true)
    expect(reportsMock.getBoardSectionTimeline).toHaveBeenCalledTimes(3)
  })

  it('迟到的旧版块时间线响应丢弃（切泳道 / 切版块后不改池）', async () => {
    const boardId = ref(3)
    const laneLabel = ref('AI 前沿')
    const state = useLaneCorrection({ boardId, topicId: ref(7), laneLabel })
    let resolveSlow!: (value: unknown) => void
    reportsMock.getBoardSectionTimeline.mockImplementationOnce(() => new Promise(resolve => { resolveSlow = resolve }))
    const slow = state.loadAnchorCandidates()
    boardId.value = 4
    reportsMock.getBoardSectionTimeline.mockResolvedValueOnce({
      success: true,
      data: { sections: [{ ...TIMELINE[0]!, id: 301, cluster_label: '新版块段落' }], relations: [] },
    })
    await state.loadAnchorCandidates()
    resolveSlow({ success: true, data: { sections: TIMELINE, relations: [] } })
    await slow
    // 本实例未 load()（窗口内无节点）：时间线只落新版块的 301，旧版块的迟到响应被丢弃
    expect(state.anchorCandidates.value.map(node => node.id)).toEqual(['301'])
  })
})

describe('useLaneCorrection · 泳道名就地编辑', () => {
  it('草稿改名抵御宿主刷新，显式保存后再通知宿主', async () => {
    const { state, laneLabel, renamed } = makeComposable()
    await state.load()
    expect(state.commitRename('新名字')).toBe(true)
    state.syncLaneLabel('服务端旧名')
    expect(laneLabel.value).toBe('新名字')
    expect(reportsMock.updateTopic).not.toHaveBeenCalled()
    expect(renamed).toEqual([])
    await state.saveDraft()
    expect(reportsMock.updateTopic).toHaveBeenCalledExactlyOnceWith(7, { label: '新名字' })
    expect(renamed).toEqual(['新名字'])
  })

  it('空名拒绝（不发请求）', async () => {
    const { state } = makeComposable()
    await state.load()
    const ok = await state.commitRename('   ')
    expect(ok).toBe(false)
    expect(reportsMock.updateTopic).not.toHaveBeenCalled()
    expect(state.renameError.value).toBe('泳道名不能为空')
  })
})

describe('useLaneCorrection · 辅助标签全量接口', () => {
  it('增删和切模式只改草稿，保存时才提交，且不发送来源标记', async () => {
    const base = { term: '模型', mode: 'required', margin: null, maxDistance: null }
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints: [{ ...base, anchor_source: 'term', anchor_hint: '裸词提示' }] },
    })
    const { state } = makeComposable()
    await state.load()

    expect(state.constraintDraft.value[0]).toMatchObject({ anchorSource: 'term', anchorHint: '裸词提示' })
    expect(state.addConstraint('新词', 'required', 'new')).toBe(true)
    expect(state.setConstraintMode('新词', 'preferred')).toBe(true)
    expect(state.removeConstraint(base.term)).toBe(true)
    expect(state.constraintDraft.value).toMatchObject([{ term: '新词', mode: 'preferred', selection: 'new' }])
    expect(state.constraintDeleted.value[0]?.anchorSource).toBe('term')
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()

    expect(await state.saveDraft()).toEqual({ saved: 2, failed: 0 })
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(7, [
      { term: '新词', mode: 'preferred', margin: null, maxDistance: null },
    ])
  })

  it('初始化保留服务端行；部分失败只重试对应意图，PUT 不夹带前一个失败项', async () => {
    const base = { term: '模型', mode: 'required', margin: 0.12, maxDistance: 0.3 }
    const failed = { term: '失败项', mode: 'required', margin: null, maxDistance: null }
    const saved = { term: '成功项', mode: 'preferred', margin: null, maxDistance: null }
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({ success: true, data: { constraints: [base] } })
    reportsMock.putTopicLaneConstraints.mockResolvedValueOnce({ success: false, error: '标签向量暂不可用' })
    const { state } = makeComposable()
    await state.load()
    expect(state.constraintCount.value).toBe(1)
    expect(state.draftCount.value).toBe(0)
    state.addConstraint(failed.term, 'required')
    state.addConstraint(saved.term, 'preferred')
    await state.load()
    expect(reportsMock.getTopicLaneConstraints).toHaveBeenCalledTimes(1)
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
    expect(await state.saveDraft()).toEqual({ saved: 1, failed: 1 })
    expect(reportsMock.putTopicLaneConstraints.mock.calls).toEqual([[7, [base, failed]], [7, [base, saved]]])
    expect(state.draftCount.value).toBe(1)
    expect(state.constraintDirtyTerms.value).toEqual(new Set([failed.term]))
    expect(state.draftReceipts.value[0]?.error).toBe('标签向量暂不可用')
    expect(await state.saveDraft()).toEqual({ saved: 1, failed: 0 })
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledTimes(3)
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(7, [base, saved, failed])
    expect(state.draftCount.value).toBe(0)
  })

  it('首读失败时禁止编辑；重试取到现有行才允许提交', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({ success: false, error: '读取超时' })
    const { state } = makeComposable()
    await state.load()
    expect(state.constraintsError.value).toBe('读取超时')
    expect(state.addConstraint('短词')).toBe(false)
    await state.loadConstraints()
    expect(state.addConstraint('短词')).toBe(true)
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
  })
})

describe('useLaneCorrection · 主体词与别名草稿', () => {
  const constraints = [
    { term: 'DeepSeek', mode: 'required' as const, margin: null, maxDistance: null },
    { term: 'Harness', mode: 'preferred' as const, margin: 0.1, maxDistance: 0.4 },
  ]
  const feedback = {
    hit_sections: 12,
    decidable_sections: 40,
    hit_rate: 0.3,
    state: 'low' as const,
    hint: '术语可能与标签用词不一致',
    window: 30,
    terms: [],
  }

  it('加载即进入基线，新增与移除只改草稿且不计请求', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: ['DeepSeek'], subject_aliases: ['深度求索'] },
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.subjectDraft.value).toEqual({ subject_terms: ['DeepSeek'], subject_aliases: ['深度求索'] })
    expect(state.constraintCount.value).toBe(4)
    expect(state.draftCount.value).toBe(0)

    expect(state.addSubjectTerm('aliases', 'dsh')).toBe(true)
    expect(state.removeSubjectTerm('terms', 'DeepSeek')).toBe(true)
    expect(state.subjectDraft.value).toEqual({ subject_terms: [], subject_aliases: ['深度求索', 'dsh'] })
    expect(state.subjectDirtyKeys.value).toEqual(new Set(['aliases:dsh']))
    expect(state.draftCount.value).toBe(2)
    expect(state.constraintCount.value).toBe(4)
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
  })

  it('只改主体词也带完整约束，成功推进基线、反馈与逐项回执', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: ['DeepSeek'], subject_aliases: [] },
    })
    reportsMock.putTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: ['DeepSeek', 'DSH'], subject_aliases: [], term_feedback: feedback },
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.addSubjectTerm('terms', 'DSH')).toBe(true)
    expect(await state.saveDraft()).toEqual({ saved: 1, failed: 0 })
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledWith(
      7,
      constraints,
      { subject_terms: ['DeepSeek', 'DSH'], subject_aliases: [] },
    )
    expect(state.subjectDraft.value.subject_terms).toEqual(['DeepSeek', 'DSH'])
    expect(state.subjectFeedback.value).toEqual(feedback)
    expect(state.draftReceipts.value[0]).toMatchObject({ ok: true, label: '新增主体词：DSH' })
  })

  it('保存失败保留主体词草稿与完整约束，重试仍带约束', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: [], subject_aliases: ['dsh'] },
    })
    reportsMock.putTopicLaneConstraints.mockResolvedValueOnce({ success: false, error: '保存失败' })
    const { state } = makeComposable()
    await state.load()
    expect(state.removeSubjectTerm('aliases', 'dsh')).toBe(true)
    expect(await state.saveDraft()).toEqual({ saved: 0, failed: 1 })
    expect(state.subjectDraft.value.subject_aliases).toEqual([])
    expect(state.constraintDraft.value.map(row => row.term)).toEqual(['DeepSeek', 'Harness'])
    expect(state.draftReceipts.value[0]).toMatchObject({ ok: false, label: '移除别名：dsh', error: '保存失败' })
    expect(state.subjectFeedback.value).toBeNull()
    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledWith(
      7,
      constraints,
      { subject_terms: [], subject_aliases: [] },
    )
  })

  it('满额替换：同列先删后加，每次 PUT 都不超 30 上限', async () => {
    const full = Array.from({ length: 30 }, (_, i) => `别名${i + 1}`)
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: true,
      data: { constraints, subject_terms: [], subject_aliases: full },
    })
    // 与后端同口径：单列超过 30 个整单拒绝。
    reportsMock.putTopicLaneConstraints.mockImplementation(async (_id: number, rows: unknown, subject: { subject_aliases: string[] }) => {
      if (subject.subject_aliases.length > 30) return { success: false, error: 'lane subject aliases: at most 30 entries' }
      return { success: true, data: { constraints: rows, ...subject } }
    })
    const { state } = makeComposable()
    await state.load()
    expect(state.removeSubjectTerm('aliases', '别名1')).toBe(true)
    expect(state.addSubjectTerm('aliases', '新别名')).toBe(true)
    expect(await state.saveDraft()).toEqual({ saved: 2, failed: 0 })

    const sizes = reportsMock.putTopicLaneConstraints.mock.calls.map(call => call[2].subject_aliases.length)
    expect(sizes).toEqual([29, 30])
    expect(state.draftReceipts.value.map(receipt => receipt.label)).toEqual(['移除别名：别名1', '新增别名：新别名'])
    expect(state.subjectDraft.value.subject_aliases).toHaveLength(30)
    expect(state.subjectDraft.value.subject_aliases).toContain('新别名')
    expect(state.subjectDraft.value.subject_aliases).not.toContain('别名1')
    expect(state.draftCount.value).toBe(0)
  })

  it('长度按码点校验：100 个 emoji 可加，第 101 个被拒', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.addSubjectTerm('terms', '🚀'.repeat(100))).toBe(true)
    expect(state.addSubjectTerm('aliases', '🚀'.repeat(101))).toBe(false)
    expect(state.subjectError.value).toBe('主体词或别名不能超过 100 字')
  })

  it('旧响应缺主体词字段时按空数组加载', async () => {
    const { state } = makeComposable()
    await state.load()
    expect(state.subjectDraft.value).toEqual({ subject_terms: [], subject_aliases: [] })
    expect(state.constraintCount.value).toBe(0)
  })
})

describe('useLaneCorrection · 时间视窗与本泳道曲线（unify-lane-workbench 6.2/6.3）', () => {
  it('S3.1 模态本地范围：preview 只改显示；commit 才取候选（带 from/to/allMembersTopicId）', async () => {
    const { state } = makeComposable()
    await state.load()
    persistentMock.getComposeCandidates.mockClear()
    state.previewWindow({ start: '2026-11-11', end: '2026-11-12' })
    expect(state.windowRange.value).toEqual({ start: '2026-11-11', end: '2026-11-12' })
    expect(persistentMock.getComposeCandidates).not.toHaveBeenCalled() // preview 0 请求
    persistentMock.getComposeCandidates.mockResolvedValueOnce({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-11', to: '2026-11-12', days: 2, latestCompletedDate: '2026-11-13' },
      },
    })
    const ok = await state.commitWindow({ start: '2026-11-11', end: '2026-11-12' })
    expect(ok).toBe(true)
    expect(persistentMock.getComposeCandidates).toHaveBeenCalledWith(3, { from: '2026-11-11', to: '2026-11-12', allMembersTopicId: 7 })
    expect(state.windowFrom.value).toBe('2026-11-11')
    expect(state.windowRange.value).toEqual({ start: '2026-11-11', end: '2026-11-12' }) // 回显接管
  })

  it('非法范围（超 365 天）：行内报错并保旧（不静默截断）', async () => {
    const { state } = makeComposable()
    await state.load()
    const ok = await state.commitWindow({ start: '2025-11-13', end: '2026-11-13' }) // 366 天
    expect(ok).toBe(false)
    expect(state.windowError.value).toContain('365')
    expect(state.windowFrom.value).toBe('2026-11-10') // 保旧
    expect(state.windowRange.value).toEqual({ start: '2026-11-10', end: '2026-11-13' })
  })

  it('切档失败保旧：档位回退到生效值（不留在未生效范围）', async () => {
    const { state } = makeComposable()
    await state.load()
    persistentMock.getComposeCandidates.mockResolvedValueOnce({ success: false, error: '网络抖动' })
    const ok = await state.setWindow(30)
    expect(ok).toBe(false)
    expect(state.windowDays.value).toBe(7) // 保旧
  })

  it('S3.2 曲线只取目标泳道：anchor 定轴、断档为 null 不补 0、目标未返回为未知', async () => {
    const { state } = makeComposable()
    dynamicsMock.loadLaneDynamics.mockResolvedValueOnce({
      success: true,
      data: {
        window: {
          windowDays: 365,
          hasReports: true,
          anchorDate: '2026-11-13',
          lanes: [
            { topicId: '7', label: 'AI 前沿', timeline: [
              { date: '2026-11-12', clueCount: 3 },
              { date: '2026-11-13', clueCount: 0 },
            ] },
            { topicId: '9', label: '别的泳道', timeline: [{ date: '2026-11-13', clueCount: 99 }] },
          ],
          candidates: [],
        },
      },
    })
    const ok = await state.reloadCurve()
    expect(ok).toBe(true)
    expect(dynamicsMock.loadLaneDynamics).toHaveBeenCalledWith(3, 365)
    expect(state.curveTargetKnown.value).toBe(true)
    const series = state.curveSeries.value!
    // 轴长 365；末两天 3 / 已知 0；中间断档全部 null（别的泳道 99 不影响）
    expect(series).toHaveLength(365)
    expect(series.at(-2)).toEqual({ date: '2026-11-12', value: 3 })
    expect(series.at(-1)).toEqual({ date: '2026-11-13', value: 0 })
    expect(series.filter(p => p.value === null)).toHaveLength(363) // 断档 = 未知，不补 0
    expect(state.curveBounds.value).toEqual({ start: '2025-11-14', end: '2026-11-13' })
  })

  it('曲线目标泳道未出现在响应里：未知（不造全 0），画布/左栏仍可用', async () => {
    const { state } = makeComposable()
    dynamicsMock.loadLaneDynamics.mockResolvedValueOnce({
      success: true,
      data: { window: { windowDays: 365, hasReports: true, anchorDate: '2026-11-13', lanes: [], candidates: [] } },
    })
    await state.reloadCurve()
    expect(state.curveTargetKnown.value).toBe(false)
    expect(state.curveSeries.value).toBeNull()
    expect(state.curveError.value).toBeNull() // 未知 ≠ 错误
  })

  it('曲线失败保旧并可重试；归属保存成功后自动重取', async () => {
    const { state } = makeComposable()
    await state.load()
    dynamicsMock.loadLaneDynamics.mockResolvedValueOnce({
      success: true,
      data: { window: { windowDays: 365, hasReports: true, anchorDate: '2026-11-13', lanes: [
        { topicId: '7', label: 'AI 前沿', timeline: [{ date: '2026-11-13', clueCount: 2 }] },
      ], candidates: [] } },
    })
    await state.reloadCurve()
    expect(state.curveSeries.value!.at(-1)!.value).toBe(2)
    dynamicsMock.loadLaneDynamics.mockResolvedValueOnce({ success: false, error: '曲线失败' })
    await state.reloadCurve()
    expect(state.curveError.value).toBe('曲线失败')
    expect(state.curveSeries.value!.at(-1)!.value).toBe(2) // 保旧
    // 归属草稿不触发重取，保存成功才刷新曲线。
    dynamicsMock.loadLaneDynamics.mockResolvedValueOnce({
      success: true,
      data: { window: { windowDays: 365, hasReports: true, anchorDate: '2026-11-13', lanes: [
        { topicId: '7', label: 'AI 前沿', timeline: [{ date: '2026-11-13', clueCount: 5 }] },
      ], candidates: [] } },
    })
    state.removeMember('101')
    expect(dynamicsMock.loadLaneDynamics).toHaveBeenCalledTimes(2)
    await state.saveDraft()
    await Promise.resolve() // fire-and-forget 重取落定
    await Promise.resolve()
    expect(dynamicsMock.loadLaneDynamics).toHaveBeenCalledTimes(3)
    expect(state.curveSeries.value!.at(-1)!.value).toBe(5)
  })

  it('5.1 候选响应 relations 保留（相关高亮共享入口的输入）', async () => {
    const { state } = makeComposable()
    persistentMock.getComposeCandidates.mockResolvedValueOnce({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [
          { fromId: '103', toId: '104', distance: 0.1, relationType: 'similarity' },
        ],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
      },
    })
    await state.load()
    expect(state.relations.value).toEqual([
      { fromId: '103', toId: '104', distance: 0.1, relationType: 'similarity' },
    ])
  })

  it('B9 迟到候选响应丢弃：旧窗口的回来不改新清单', async () => {
    const { state } = makeComposable()
    await state.load()
    let resolveSlow!: (value: unknown) => void
    persistentMock.getComposeCandidates.mockImplementationOnce(() => new Promise(resolve => { resolveSlow = resolve }))
    const slow = state.setWindow(30)
    persistentMock.getComposeCandidates.mockResolvedValueOnce({
      success: true,
      data: {
        sections: [section('201', '2026-11-12', '新窗口节点', '7')],
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-10-15', to: '2026-11-13', days: 30 },
      },
    })
    await state.setWindow(14)
    expect(state.memberNodes.value.map(n => n.id)).toEqual(['201'])
    resolveSlow({
      success: true,
      data: {
        sections: WINDOW_SECTIONS,
        relations: [],
        candidateChains: [],
        matchThreshold: 0.3,
        window: { from: '2026-11-10', to: '2026-11-13', days: 4 },
      },
    })
    await slow
    expect(state.memberNodes.value.map(n => n.id)).toEqual(['201']) // 旧响应被丢弃
  })
})

// ── 8.5：首义来源与滚动窗口的归一（align-lane-correction-workface R-3） ─────
//
// 本组是本 change 新增的归一逻辑（normalizeAnchorOrigin / normalizeCentroid）与
// 失败隔离路径（getTopicAnchor 失败不阻断写入口）的用例——此前只有 LaneAnchorScope
// 的纯 props 单测（测组件不测归一）。

describe('useLaneCorrection · 首义来源与滚动窗口归一（8.5）', () => {
  /** 后端 anchor 响应的最小骨架（source=auto，无节点集）。 */
  function anchorState(extra: Record<string, unknown> = {}) {
    return {
      success: true,
      data: { topic_id: 7, source: 'auto', section_ids: [], override_count: 0, effective_from: '', ...extra },
    }
  }

  it('8.5-a anchor_origin 可考：标题 + 日期如实透出（来源节点有值，不改造事实）', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState({
      source: 'manual',
      section_ids: [109],
      anchor_origin: { resolved: true, section_id: 109, title: '窗外首义节点', period_date: '2026-10-21' },
    }))
    const { state } = makeComposable()
    await state.load()
    expect(state.anchorOriginKind.value).toBe('resolved')
    expect(state.anchorOrigin.value).toEqual({
      resolved: true,
      sectionId: 109,
      title: '窗外首义节点',
      periodDate: '2026-10-21',
    })
    expect(state.anchorError.value).toBeNull()
  })

  it('8.5-b anchor_origin resolved=false：不可考且三个节点字段一律 null（不用推测节点顶替）', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState({
      anchor_origin: { resolved: false, section_id: null, title: null, period_date: null },
    }))
    const { state } = makeComposable()
    await state.load()
    expect(state.anchorOriginKind.value).toBe('unresolved')
    expect(state.anchorOrigin.value).toEqual({ resolved: false, sectionId: null, title: null, periodDate: null })
    // 不可考 ≠ 读失败：没有错误，也不弹重试。
    expect(state.anchorError.value).toBeNull()
  })

  it('8.5-c anchor_origin 整段缺失（旧后端）：按不可考处理，不造节点', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState())
    const { state } = makeComposable()
    await state.load()
    expect(state.anchorOriginKind.value).toBe('unresolved')
    expect(state.anchorOrigin.value).toBeNull()
    expect(state.anchorError.value).toBeNull()
  })

  it('8.5-d centroid 齐备：窗口 / α / 节点集合与明细按 camelCase 归一，degraded 原样透出', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState({
      centroid: {
        window_size: 30,
        anchor_weight: 0.4,
        section_ids: [11, 12],
        section_count: 2,
        members: [
          { section_id: 11, title: '滚动节点一', period_date: '2026-11-10' },
          { section_id: 12, title: '滚动节点二', period_date: '2026-11-11' },
        ],
        degraded: true,
      },
    }))
    const { state } = makeComposable()
    await state.load()
    const scope = state.centroidScope.value!
    expect(scope.windowSize).toBe(30)
    expect(scope.anchorWeight).toBeCloseTo(0.4, 6)
    expect(scope.sectionIds).toEqual([11, 12])
    expect(scope.sectionCount).toBe(2)
    expect(scope.members.map(m => m.sectionId)).toEqual([11, 12])
    expect(scope.members[0]!.title).toBe('滚动节点一')
    // degraded 是单一布尔标记，原样透出（文案分支在组件层，不在这里断言）。
    expect(scope.degraded).toBe(true)
    expect(state.centroidDegraded.value).toBe(true)
    expect(state.centroidSectionCount.value).toBe(2)
  })

  it('8.5-e centroid 缺失（旧后端）：按空处理不抛；section_count 缺席时按 section_ids.length 回退', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState())
    const { state } = makeComposable()
    await expect(state.load()).resolves.toBe(true)
    expect(state.centroidScope.value).toBeNull()
    expect(state.centroidDegraded.value).toBe(false)
    expect(state.centroidSectionCount.value).toBeNull() // 未知，不写 0

    // 齐备但无 section_count（旧后端）→ 回退到 section_ids 条数
    reportsMock.getTopicAnchor.mockResolvedValue(anchorState({
      centroid: {
        window_size: 14,
        anchor_weight: 0.5,
        section_ids: [21, 22, 23],
        members: [],
        degraded: false,
      },
    }))
    const second = makeComposable().state
    await second.load()
    expect(second.centroidScope.value!.sectionCount).toBe(3)
    expect(second.centroidSectionCount.value).toBe(3)
  })

  it('8.5-f getTopicAnchor reject：load() 仍成功（成员/候选照常落地），anchorError 有值且不输出「自动」断言', async () => {
    reportsMock.getTopicAnchor.mockRejectedValue(new Error('gateway timeout'))
    const { state } = makeComposable()
    await expect(state.load()).resolves.toBe(true)

    // 写入口不被只读块拖死：成员 / 候选照常落地。
    expect(state.memberNodes.value.map(node => node.id)).toEqual(['101', '102'])
    expect(state.candidateNodes.value.map(node => node.id)).toEqual(['103'])
    expect(state.loadError.value).toBeNull()

    expect(state.anchorError.value).toBe('gateway timeout')
    expect(state.anchorOriginKind.value).toBe('error')
    // 没读到就不能断言来源：标签为空串（不得回退成「自动」）。
    expect(state.anchorSourceLabel.value).toBe('')
    expect(state.anchorSourceLabel.value).not.toContain('自动')

    expect(state.requestAnchorApply(['101'])).toBe(true)
    expect(reportsMock.updateTopicAnchor).not.toHaveBeenCalled()
    await state.saveDraft()
    expect(reportsMock.updateTopicAnchor).toHaveBeenCalledWith(7, [101])
  })

  it('8.5-g getTopicAnchor success:false：同样只落到只读块，不阻断 load()', async () => {
    reportsMock.getTopicAnchor.mockResolvedValue({ success: false, error: '话题不存在' })
    const { state } = makeComposable()
    await expect(state.load()).resolves.toBe(true)
    expect(state.anchorError.value).toBe('话题不存在')
    expect(state.anchorSourceLabel.value).toBe('')
    expect(state.memberNodes.value).toHaveLength(2)
  })
})
