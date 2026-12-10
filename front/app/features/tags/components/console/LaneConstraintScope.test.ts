import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import LaneConstraintScope from './LaneConstraintScope.vue'
import AppTooltip from '~/components/common/AppTooltip.vue'

/**
 * 左栏 · 辅助标签约束（topic-lane-auxiliary-label-constraint 第 6 组）。
 *
 * 判据（机械断言，见 change 的 ui-design.md「验收映射」）：
 * - 块头常驻：标题 + 计数徽标 + 生效徽标「立即生效」；**默认折叠**（aria-expanded=false）
 * - 折叠时**不发请求**（懒加载：展开才 load），展开后渲染空态
 * - 添加 → 提交全量覆盖载荷 → 行出现、计数同步
 * - required / preferred 切换走同一 PUT（term 未变，后端复用锚）
 * - 移除 → 提交省略该条
 * - 计算中禁用该行操作；失败保留短词并可重试
 * - 重复短词在前端拦下，不发请求
 * - **界面不得出现派生机制解释句**（「不影响生命周期」这类）
 */

const { reportsMock } = vi.hoisted(() => ({
  reportsMock: {
    getTopicLaneConstraints: vi.fn(),
    putTopicLaneConstraints: vi.fn(),
  },
}))

vi.mock('~/api/dailyReports', () => ({
  useDailyReportsApi: () => reportsMock,
}))

function constraint(
  term: string,
  mode: 'required' | 'preferred' = 'required',
  margin: number | null = null,
  maxDistance: number | null = null,
) {
  return {
    id: 1,
    topicId: 2,
    term,
    mode,
    margin,
    maxDistance,
    embeddingModel: 'qwen3-embedding',
    createdAt: '2026-11-24T00:00:00Z',
    updatedAt: '2026-11-24T00:00:00Z',
  }
}

describe('LaneConstraintScope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reportsMock.getTopicLaneConstraints.mockResolvedValue({ success: true, data: { constraints: [] } })
    reportsMock.putTopicLaneConstraints.mockImplementation((_id: number, rows: Array<{ term: string, mode: 'required' | 'preferred', margin?: number | null, maxDistance?: number | null }>) => Promise.resolve({
      success: true,
      data: { constraints: rows.map((row, i: number) => ({ ...constraint(row.term, row.mode, row.margin ?? null, row.maxDistance ?? null), id: i + 1 })) },
    }))
  })

  it('块头常驻且默认折叠，计数徽标仍需加载数据', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await flushPromises()

    expect(wrapper.find('[data-testid="lane-constraint-panel"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('辅助标签')
    expect(wrapper.text()).toContain('立即生效')
    expect(wrapper.find('[data-testid="lane-constraint-toggle"]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('0')
    // 折叠态徽标要能显示真实条数 → 挂载即加载（不装载的话徽标永远是 0）。
    expect(reportsMock.getTopicLaneConstraints).toHaveBeenCalledWith(2)
  })

  it('展开后加载并渲染空态', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    expect(reportsMock.getTopicLaneConstraints).toHaveBeenCalledWith(2)
    expect(wrapper.find('[data-testid="lane-constraint-empty"]').text()).toContain('未绑定辅助标签')
    expect(wrapper.find('[data-testid="lane-constraint-toggle"]').attributes('aria-expanded')).toBe('true')
  })

  it('添加约束提交全量覆盖并渲染行与计数', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('#lane-constraint-term').setValue('以色列')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).toHaveBeenCalledWith(2, [{ term: '以色列', mode: 'required', margin: null, maxDistance: null }])
    expect(wrapper.findAll('[data-testid="lane-constraint-row"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('1')
  })

  it('切换模式走同一 PUT 全量覆盖', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列')] },
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="lane-constraint-mode"]').trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(2, [{ term: '以色列', mode: 'preferred', margin: null, maxDistance: null }])
  })

  it('移除约束提交省略该条', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列'), constraint('黎巴嫩')] },
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.findAll('[data-testid="lane-constraint-remove"]')[0]!.trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(2, [{ term: '黎巴嫩', mode: 'required', margin: null, maxDistance: null }])
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('1')
  })

  it('PUT 503 时保留既有行与输入，并展示后端错误', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列'), constraint('黎巴嫩')] },
    })
    reportsMock.putTopicLaneConstraints.mockResolvedValueOnce({
      success: false,
      status: 503,
      error: '约束「埃及」锚向量计算失败：embedding 服务不可用',
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('#lane-constraint-term').setValue('埃及')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="lane-constraint-error"]').text()).toContain('约束「埃及」锚向量计算失败：embedding 服务不可用')
    expect(wrapper.findAll('[data-testid="lane-constraint-row"]')).toHaveLength(2)
    expect(wrapper.text()).toContain('以色列')
    expect(wrapper.text()).toContain('黎巴嫩')
    expect((wrapper.find('#lane-constraint-term').element as HTMLInputElement).value).toBe('埃及')
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('2')
    expect(wrapper.find('[data-testid="lane-constraint-empty"]').exists()).toBe(false)
  })

  it('GET 500 时展示读取失败而不是空态，且计数不冒充 0', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValueOnce({
      success: false,
      status: 500,
      error: '读取约束失败：数据库不可用',
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="lane-constraint-error"]').text()).toContain('读取约束失败：数据库不可用')
    expect(wrapper.find('[data-testid="lane-constraint-retry"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="lane-constraint-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('—')
  })

  it('失败后重试成功仍提交全部既有条目', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列')] },
    })
    reportsMock.putTopicLaneConstraints.mockResolvedValueOnce({
      success: false,
      status: 503,
      error: '约束「黎巴嫩」锚向量计算失败：embedding 服务不可用',
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('#lane-constraint-term').setValue('黎巴嫩')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()
    expect((wrapper.find('#lane-constraint-term').element as HTMLInputElement).value).toBe('黎巴嫩')

    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(2, [
      { term: '以色列', mode: 'required', margin: null, maxDistance: null },
      { term: '黎巴嫩', mode: 'required', margin: null, maxDistance: null },
    ])
    expect(wrapper.findAll('[data-testid="lane-constraint-row"]')).toHaveLength(2)
    expect(wrapper.find('[data-testid="lane-constraint-error"]').exists()).toBe(false)
  })

  it('切换另一行模式时保留所有行的 margin 与 max_distance', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: {
        constraints: [
          constraint('以色列', 'required', 0.08, 0.45),
          constraint('黎巴嫩', 'required', 0.12, 0.5),
        ],
      },
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.findAll('[data-testid="lane-constraint-mode"]')[1]!.trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).toHaveBeenLastCalledWith(2, [
      { term: '以色列', mode: 'required', margin: 0.08, maxDistance: 0.45 },
      { term: '黎巴嫩', mode: 'preferred', margin: 0.12, maxDistance: 0.5 },
    ])
  })

  it('重复短词在前端拦下，不发请求', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列')] },
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('#lane-constraint-term').setValue('以色列')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="lane-constraint-error"]').text()).toContain('已存在')
  })

  it('界面不出现派生机制解释句', async () => {
    reportsMock.getTopicLaneConstraints.mockResolvedValue({
      success: true,
      data: { constraints: [constraint('以色列')] },
    })
    const wrapper = mount(LaneConstraintScope, { props: { topicId: 2 } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    const text = wrapper.text()
    expect(text).not.toContain('不影响生命周期')
    expect(text).not.toContain('只影响吸附')
    expect(text).not.toContain('重心')
  })
})

describe('LaneConstraintScope · 草稿模式（新建泳道）', () => {
  it('草稿模式不发任何请求，只维护本地行集并上报', async () => {
    vi.clearAllMocks()
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await flushPromises()

    // 不加载、不落库
    expect(reportsMock.getTopicLaneConstraints).not.toHaveBeenCalled()
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="lane-constraint-empty"]').exists()).toBe(true)

    await wrapper.find('#lane-constraint-term').setValue('以色列')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    // 依然零请求；行出现在本地
    expect(reportsMock.getTopicLaneConstraints).not.toHaveBeenCalled()
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-testid="lane-constraint-row"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('1')

    const emitted = wrapper.emitted('update:draftConstraints')
    expect(emitted).toBeTruthy()
    expect(emitted!.at(-1)).toEqual([[{ term: '以色列', mode: 'required' }]])
  })

  it('辅助标签占位不再误称主体词，新输入使用独立 id', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('#lane-constraint-term').attributes('placeholder')).toBe('输入辅助标签，如：以色列')
    expect(wrapper.find('#lane-constraint-term').attributes('placeholder')).not.toContain('主体词')
    expect(wrapper.find('#lane-subject-term').exists()).toBe(true)
    expect(wrapper.findAll('#lane-subject-term')).toHaveLength(1)
  })

  it('必须、偏好、主体词与别名使用固定 tooltip 口径', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()
    await wrapper.find('#lane-constraint-term').setValue('以色列')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await wrapper.find('[data-testid="lane-constraint-draft-mode"]').trigger('click')
    await wrapper.find('#lane-subject-term').setValue('DeepSeek')
    await wrapper.find('[data-testid="lane-subject-submit"]').trigger('click')
    await wrapper.find('[data-testid="lane-subject-kind-aliases"]').trigger('click')
    await wrapper.find('#lane-subject-term').setValue('dsh')
    await wrapper.find('[data-testid="lane-subject-submit"]').trigger('click')
    await flushPromises()
    const contents = wrapper.findAllComponents(AppTooltip).map(node => node.props('content'))
    expect(contents).toEqual(expect.arrayContaining([
      '含这个词的内容才进这条泳道；配多条时每条都得沾',
      '两条泳道打平时优先选这条，不拦内容',
      '有效标签里含任一主体词或别名，才算这条泳道的内容',
      '主体词的其它写法，和主体词一样算命中',
    ]))
  })

  it('草稿模式可删行，变更继续上报', async () => {
    vi.clearAllMocks()
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()

    await wrapper.find('#lane-constraint-term').setValue('以色列')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()
    await wrapper.find('#lane-constraint-term').setValue('黎巴嫩')
    await wrapper.find('[data-testid="lane-constraint-submit"]').trigger('click')
    await flushPromises()

    await wrapper.findAll('[data-testid="lane-constraint-remove"]')[0]!.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('1')
    const emitted = wrapper.emitted('update:draftConstraints')
    expect(emitted!.at(-1)).toEqual([[{ term: '黎巴嫩', mode: 'required' }]])
  })

  it('主体词与别名进入同一草稿并单独上报，计数包含两类', async () => {
    vi.clearAllMocks()
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()
    await wrapper.find('#lane-subject-term').setValue('DeepSeek')
    await wrapper.find('[data-testid="lane-subject-submit"]').trigger('click')
    await wrapper.find('[data-testid="lane-subject-kind-aliases"]').trigger('click')
    await wrapper.find('#lane-subject-term').setValue('dsh')
    await wrapper.find('#lane-subject-term').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(wrapper.emitted('update:draftSubjectTerms')?.at(-1)).toEqual([
      { subject_terms: ['DeepSeek'], subject_aliases: ['dsh'] },
    ])
    expect(wrapper.findAll('[data-testid="lane-subject-row"]')).toHaveLength(2)
    expect(wrapper.find('[data-testid="lane-constraint-count"]').text()).toBe('2')
    expect(reportsMock.getTopicLaneConstraints).not.toHaveBeenCalled()
    expect(reportsMock.putTopicLaneConstraints).not.toHaveBeenCalled()
  })

  it('空列表时切换按钮仍带说明；长度按码点计，超限提示不截断', async () => {
    const wrapper = mount(LaneConstraintScope, { props: { topicId: null, draft: true } })
    await wrapper.find('[data-testid="lane-constraint-toggle"]').trigger('click')
    await flushPromises()
    const contents = wrapper.findAllComponents(AppTooltip).map(node => node.props('content'))
    expect(contents).toContain('主体词的其它写法，和主体词一样算命中')
    expect(contents).toContain('有效标签里含任一主体词或别名，才算这条泳道的内容')

    const input = wrapper.find('#lane-subject-term')
    expect(input.attributes('maxlength')).toBeUndefined()
    await input.setValue('🚀'.repeat(100))
    await wrapper.find('[data-testid="lane-subject-submit"]').trigger('click')
    expect(wrapper.emitted('update:draftSubjectTerms')?.at(-1)).toEqual([
      { subject_terms: ['🚀'.repeat(100)], subject_aliases: [] },
    ])

    await input.setValue('🚀'.repeat(101))
    await wrapper.find('[data-testid="lane-subject-submit"]').trigger('click')
    expect(wrapper.get('[data-testid="lane-subject-error"]').text()).toBe('主体词或别名不能超过 100 字')
    // 超限只提示、不截断：输入框里仍是用户敲进去的 101 个 emoji。
    expect((input.element as HTMLInputElement).value).toBe('🚀'.repeat(101))
  })
})
