import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getMock, postMock, putMock, patchMock, deleteMock, buildQueryParamsMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  putMock: vi.fn(),
  patchMock: vi.fn(),
  deleteMock: vi.fn(),
  buildQueryParamsMock: vi.fn(() => 'days=7'),
}))

vi.mock('./client', () => ({
  apiClient: {
    get: getMock,
    post: postMock,
    put: putMock,
    patch: patchMock,
    delete: deleteMock,
    buildQueryParams: buildQueryParamsMock,
  },
}))

import { useDailyReportsApi } from './dailyReports'

it('GET 和 PUT 的辅助标签响应保留锚来源、裸词提示、主体词与反馈', async () => {
  getMock.mockResolvedValueOnce({
    success: true,
    data: {
      constraints: [{ term: '芯片', mode: 'required', anchor_source: 'term', anchor_hint: '未找到可用向量' }],
      subject_terms: ['DeepSeek'],
      subject_aliases: ['深度求索'],
    },
  })
  const feedback = {
    hit_sections: 12,
    decidable_sections: 40,
    hit_rate: 0.3,
    state: 'low',
    hint: '术语可能与标签用词不一致',
    window: 30,
    terms: [],
  }
  putMock.mockResolvedValueOnce({
    success: true,
    data: {
      constraints: [{ term: '芯片', mode: 'required', anchor_source: 'tag' }],
      subject_terms: ['DeepSeek'],
      subject_aliases: ['深度求索'],
      term_feedback: feedback,
    },
  })
  const api = useDailyReportsApi()
  const loaded = await api.getTopicLaneConstraints(7)
  const saved = await api.putTopicLaneConstraints(
    7,
    [{ term: '芯片', mode: 'required' }],
    { subject_terms: ['DeepSeek'], subject_aliases: ['深度求索'] },
  )
  expect(loaded.data?.constraints[0]).toMatchObject({ anchor_source: 'term', anchor_hint: '未找到可用向量' })
  expect(loaded.data?.subject_terms).toEqual(['DeepSeek'])
  expect(loaded.data?.subject_aliases).toEqual(['深度求索'])
  expect(saved.data?.constraints[0]).toMatchObject({ anchor_source: 'tag' })
  expect(saved.data?.subject_terms).toEqual(['DeepSeek'])
  expect(saved.data?.term_feedback).toEqual(feedback)
  expect(putMock).toHaveBeenCalledWith('/daily-reports/topics/7/constraints', {
    constraints: [{ term: '芯片', mode: 'required', margin: null, max_distance: null }],
    subject_terms: ['DeepSeek'],
    subject_aliases: ['深度求索'],
  })
})

it('旧约束响应缺少主体词字段时回空数组，未传主体词时不发这两列', async () => {
  getMock.mockResolvedValueOnce({ success: true, data: { constraints: [] } })
  putMock.mockResolvedValueOnce({ success: true, data: { constraints: [] } })
  const api = useDailyReportsApi()
  const loaded = await api.getTopicLaneConstraints(7)
  const saved = await api.putTopicLaneConstraints(7, [])
  expect(loaded.data?.subject_terms).toEqual([])
  expect(loaded.data?.subject_aliases).toEqual([])
  expect(saved.data?.subject_terms).toEqual([])
  expect(saved.data?.subject_aliases).toEqual([])
  expect(saved.data?.term_feedback).toBeUndefined()
  expect(putMock).toHaveBeenCalledWith('/daily-reports/topics/7/constraints', { constraints: [] })
})

it('约束按 snake_case 归一化：行内覆写、向量空间与外键都不丢', async () => {
  getMock.mockResolvedValueOnce({
    success: true,
    data: {
      constraints: [{
        id: 6, topic_id: 2888, term: 'DeepSeek', mode: 'required', margin: 0.12, max_distance: 0.4,
        embedding_model: 'qwen3-embedding', anchor_source: 'tag',
        created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z',
      }],
    },
  })
  const api = useDailyReportsApi()
  const loaded = await api.getTopicLaneConstraints(2888)
  expect(loaded.data?.constraints[0]).toEqual({
    id: 6, topicId: 2888, term: 'DeepSeek', mode: 'required', margin: 0.12, maxDistance: 0.4,
    embeddingModel: 'qwen3-embedding', anchor_source: 'tag', anchor_hint: undefined,
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  })
})

it('只改主体词时整套约束连同距离覆写原样回传', async () => {
  // 读回的行当作基线 → 只动主体词再保存（修正工作面的保存路径）：
  // 请求体里的 margin / max_distance 必须与读回的一致，不能被归一化吞成 null。
  const stored = { id: 6, topic_id: 2888, term: 'DeepSeek', mode: 'required', margin: 0.12, max_distance: 0.4 }
  getMock.mockResolvedValueOnce({ success: true, data: { constraints: [stored] } })
  putMock.mockResolvedValueOnce({ success: true, data: { constraints: [stored] } })
  const api = useDailyReportsApi()
  const baseline = (await api.getTopicLaneConstraints(2888)).data?.constraints ?? []
  const saved = await api.putTopicLaneConstraints(
    2888,
    baseline.map(row => ({ term: row.term, mode: row.mode, margin: row.margin, maxDistance: row.maxDistance })),
    { subject_terms: ['DeepSeek'], subject_aliases: ['dsh'] },
  )
  expect(putMock).toHaveBeenCalledWith('/daily-reports/topics/2888/constraints', {
    constraints: [{ term: 'DeepSeek', mode: 'required', margin: 0.12, max_distance: 0.4 }],
    subject_terms: ['DeepSeek'],
    subject_aliases: ['dsh'],
  })
  expect(saved.data?.constraints[0]).toMatchObject({ topicId: 2888, margin: 0.12, maxDistance: 0.4 })
})

describe('useDailyReportsApi — active watch summaries', () => {
  beforeEach(() => {
    getMock.mockReset()
    getMock.mockResolvedValue({
      success: true,
      data: {
        reports: [{
          id: 9,
          semantic_board_id: 1974,
          period_date: '2026-06-29',
          title: '日报',
          summary: '',
          status: 'done',
          cluster_count: 1,
          article_count: 2,
          event_tag_count: 1,
          created_at: '2026-06-29',
          active_watch_summaries: [{ watch_id: 7, label: 'ASML', type: 'keyword' }],
        }],
      },
    })
  })

  it('normalizes the batched activeWatchSummaries field without another request per report', async () => {
    const api = useDailyReportsApi()
    const response = await api.getBoardDailyReports(1974, { days: 7 })
    expect(response.data?.reports[0]?.activeWatchSummaries).toEqual([
      { watchId: 7, label: 'ASML', type: 'keyword' },
    ])
    expect(getMock).toHaveBeenCalledOnce()
  })
})

describe('useDailyReportsApi — getBoardSectionTimeline time-range params (task 2.5)', () => {
  beforeEach(() => {
    getMock.mockReset()
    getMock.mockResolvedValue({ success: true, data: { sections: [], relations: [] } })
  })

  it('sends ?days=7 for the 7-day window', async () => {
    const api = useDailyReportsApi()
    await api.getBoardSectionTimeline(1974, 7)
    expect(getMock).toHaveBeenCalledWith('/semantic-boards/1974/section-timeline?days=7')
  })

  it('sends ?days=14 for the default 14-day window', async () => {
    const api = useDailyReportsApi()
    await api.getBoardSectionTimeline(1974, 14)
    expect(getMock).toHaveBeenCalledWith('/semantic-boards/1974/section-timeline?days=14')
  })

  it('sends ?days=30 for the 30-day window', async () => {
    const api = useDailyReportsApi()
    await api.getBoardSectionTimeline(1974, 30)
    expect(getMock).toHaveBeenCalledWith('/semantic-boards/1974/section-timeline?days=30')
  })

  it('sends ?days=0 for 全部 (all history), not an empty query', async () => {
    // "全部" 约定：days=0 → 显式 ?days=0，后端 <=0 即不限天。
    const api = useDailyReportsApi()
    await api.getBoardSectionTimeline(1974, 0)
    expect(getMock).toHaveBeenCalledWith('/semantic-boards/1974/section-timeline?days=0')
  })

  it('omits the query when days is undefined (backend default)', async () => {
    const api = useDailyReportsApi()
    await api.getBoardSectionTimeline(1974)
    expect(getMock).toHaveBeenCalledWith('/semantic-boards/1974/section-timeline')
  })
})

describe('useDailyReportsApi — 人工修正三个写端点（lane-manual-correction-loop 6.7）', () => {
  beforeEach(() => {
    patchMock.mockReset()
    postMock.mockReset()
    patchMock.mockResolvedValue({ success: true, data: null })
    postMock.mockResolvedValue({ success: true, data: null })
  })

  it('updateTopicAnchor → PATCH /daily-reports/topics/:id/anchor，body 为 section_ids', async () => {
    const api = useDailyReportsApi()
    await api.updateTopicAnchor(42, [7, 9])
    expect(patchMock).toHaveBeenCalledWith('/daily-reports/topics/42/anchor', { section_ids: [7, 9] })
  })

  it('setSectionAssignment → PATCH /daily-reports/sections/:id/assignment，body 为 topic_id', async () => {
    const api = useDailyReportsApi()
    await api.setSectionAssignment(7149, 42)
    expect(patchMock).toHaveBeenCalledWith('/daily-reports/sections/7149/assignment', { topic_id: 42 })
  })

  it('setSectionAssignment(null) → 解除归属（内容不删，仍可再参与候选）', async () => {
    const api = useDailyReportsApi()
    await api.setSectionAssignment(7149, null)
    expect(patchMock).toHaveBeenCalledWith('/daily-reports/sections/7149/assignment', { topic_id: null })
  })

  it('detachTopicDate → POST /daily-reports/topics/:id/detach-date，body 为 period_date', async () => {
    const api = useDailyReportsApi()
    await api.detachTopicDate(42, '2026-10-23')
    expect(postMock).toHaveBeenCalledWith('/daily-reports/topics/42/detach-date', { period_date: '2026-10-23' })
  })

  it('getTopicAnchor → GET /daily-reports/topics/:id/anchor（当前首义：来源 + 人工节点集）', async () => {
    getMock.mockReset()
    getMock.mockResolvedValue({
      success: true,
      data: { topic_id: 42, source: 'manual', section_ids: [7, 9], override_count: 2, effective_from: 'immediate' },
    })
    const api = useDailyReportsApi()
    const res = await api.getTopicAnchor(42)
    expect(getMock).toHaveBeenCalledWith('/daily-reports/topics/42/anchor')
    expect(res.data?.source).toBe('manual')
    expect(res.data?.section_ids).toEqual([7, 9])
  })
})

describe('useDailyReportsApi — rebucketSection（add-intra-lane-theme-bucketing）', () => {
  beforeEach(() => {
    postMock.mockReset()
  })

  it('posts section_id to the rebucket endpoint and returns buckets + sections', async () => {
    postMock.mockResolvedValue({
      success: true,
      data: { buckets: 2, sections: [{ id: 201, cluster_index: 3, bucket_index: 0 }] },
    })

    const api = useDailyReportsApi()
    const response = await api.rebucketSection(100, 7149)

    expect(postMock).toHaveBeenCalledWith('/daily-reports/100/rebucket', { section_id: 7149 })
    expect(response.data?.buckets).toBe(2)
    expect(response.data?.sections[0]?.bucket_index).toBe(0)
  })

  it('propagates the no-op response (buckets=1) unchanged', async () => {
    postMock.mockResolvedValue({ success: true, data: { buckets: 1, sections: [] } })

    const api = useDailyReportsApi()
    const response = await api.rebucketSection(100, 7149)

    expect(response.data?.buckets).toBe(1)
  })
})
