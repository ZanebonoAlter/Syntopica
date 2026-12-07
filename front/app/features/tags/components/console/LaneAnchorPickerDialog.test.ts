import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import LaneAnchorPickerDialog from './LaneAnchorPickerDialog.vue'
import type { LaneAnchorCandidate, LaneCentroidScope } from '~/features/tags/composables/useLaneCorrection'

/**
 * 挑选首义弹窗（topic-lane-subject-evidence 3.5）。
 *
 * 判据（机械断言）：
 * - 四态：默认列表 / 搜索无结果（空态 + 清空筛选）/ 加载骨架 / 错误 + 重试（保留已选）；
 * - 计数联动：「已选 N（其中 K 条不在当前筛选内）」；骨架期不带 K；错误态标「已保留」；
 * - 只改定义不改归属：标题说明在场，弹窗内没有「收进本泳道」类动作，确定只 emit 不落库；
 * - 跨泳道行带来源泳道文字徽标（I3）；无向量行禁用并标注；
 * - 列表分「窗口内」「更早成员」两组；窗口内范围下展开「更早成员」= 切到全部时间；
 * - 已提交选择集优先预勾；为空时预勾当前首义集。
 */

function candidate(
  id: string,
  date: string,
  title: string,
  extra: Partial<LaneAnchorCandidate> = {},
): LaneAnchorCandidate {
  const outsideWindow = date < '2026-11-10'
  return {
    id,
    date,
    title,
    topicId: '7',
    topicLabel: 'AI 前沿',
    topicStatus: 'active',
    proximity: null,
    proximityKind: 'snapshot',
    outsideWindow,
    sourceGroup: 'self',
    hasEmbedding: true,
    ...extra,
  }
}

/** 窗口内：s1/s2 本泳道、o1 其它泳道、n1 无归属、v1 无向量；更早：e1 本泳道。 */
const BOARD = [
  candidate('s1', '2026-11-12', '成员甲'),
  candidate('s2', '2026-11-11', '成员乙'),
  candidate('o1', '2026-11-11', '别泳道段落', { topicId: '9', topicLabel: '动态泳道', topicStatus: 'candidate', sourceGroup: 'other' }),
  candidate('n1', '2026-11-10', '无归属段落', { topicId: '', topicLabel: '', topicStatus: '', sourceGroup: 'none' }),
  candidate('v1', '2026-11-10', '没有向量的段落', { hasEmbedding: false, sourceGroup: 'none', topicId: '', topicLabel: '' }),
  candidate('e1', '2026-10-21', '更早成员', { sourceGroup: 'self' }),
]
const IN_WINDOW = BOARD.filter(node => !node.outsideWindow)

const CENTROID: LaneCentroidScope = {
  windowSize: 30,
  anchorWeight: 0.5,
  sectionIds: [11, 12],
  sectionCount: 2,
  members: [
    { sectionId: 11, title: '滚动节点一', periodDate: '2026-11-10' },
    { sectionId: 12, title: '滚动节点二', periodDate: '2026-11-11' },
  ],
  degraded: false,
}

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(LaneAnchorPickerDialog, {
    props: {
      modelValue: true,
      candidates: IN_WINDOW,
      boardCandidates: BOARD,
      anchorIds: [],
      dateRange: 'window',
      scope: 'all',
      loading: false,
      error: null,
      windowCount: IN_WINDOW.length,
      totalCount: BOARD.length,
      sourceLabel: '自动（创建话题时写入）',
      originKind: 'unresolved',
      originTitle: null,
      originDate: null,
      centroid: CENTROID,
      ...props,
    },
    attachTo: document.body,
    global: { stubs: { teleport: true } },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function typeSearch(w: ReturnType<typeof mountDialog>, text: string) {
  await w.find('[data-testid="lane-anchor-picker-search"] input').setValue(text)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
}

describe('LaneAnchorPickerDialog · 失效节点', () => {
  const droppedBlock = '[data-testid="lane-anchor-picker-dropped"]'

  it('无失效节点时提示区整块不渲染', () => {
    expect(mountDialog({ droppedIds: [] }).find(droppedBlock).exists()).toBe(false)
  })

  it('只列节点 id 和失效原因，一键剔除不提交，确定时才交给草稿', async () => {
    const w = mountDialog({ anchorIds: ['s1'], droppedIds: ['9931'] })
    expect(w.get(droppedBlock).get('li').findAll('span').map(span => span.text())).toEqual(['#9931', '已随日报重生成失效'])
    expect(w.get('[data-testid="lane-anchor-picker-count"]').text()).toContain('已选 2')

    await w.get('[data-testid="lane-anchor-picker-drop"]').trigger('click')
    expect(w.get(droppedBlock).text()).toBe('已剔除 1 个失效节点，首义范围已更新')
    expect(w.get('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 1')
    expect(w.emitted('confirm')).toBeUndefined()
    expect(w.emitted('update:modelValue')).toBeUndefined()

    await w.get('[data-testid="lane-anchor-picker-confirm"]').trigger('click')
    expect(w.emitted('confirm')).toEqual([[['s1'], ['9931']]])
  })

  it('读取中与读取失败都不在失效节点区重复渲染：读取态与重试只由首义来源只读块承担', async () => {
    const w = mountDialog({ originKind: 'loading' })
    expect(w.find(droppedBlock).exists()).toBe(false)
    expect(w.get('[data-testid="lane-anchor-picker-origin-loading"]').text()).toBe('读取中…')

    await w.setProps({ originKind: 'error' })
    expect(w.find(droppedBlock).exists()).toBe(false)
    await w.get('[data-testid="lane-anchor-picker-origin-retry"]').trigger('click')
    expect(w.emitted('retryOrigin')).toHaveLength(1)
  })
})

describe('LaneAnchorPickerDialog · 默认态', () => {
  it('标题说明「不改变段落归属」；列表分窗口内一组（更早成员在窗口内范围下只给预告数、折叠）', () => {
    const w = mountDialog()
    expect(w.find('.app-dialog__title').text()).toBe('挑选首义 · 不改变段落归属')
    const list = w.find('[data-testid="lane-anchor-picker-list"]')
    expect(list.exists()).toBe(true)
    expect(w.find('[data-testid="lane-anchor-picker-window-group"]').text()).toContain('窗口内 5 · 全部 6')
    expect(w.findAll('[data-testid^="lane-anchor-pick-check-"]').map(node => node.attributes('data-testid'))).toEqual([
      'lane-anchor-pick-check-s1',
      'lane-anchor-pick-check-s2',
      'lane-anchor-pick-check-o1',
      'lane-anchor-pick-check-n1',
      'lane-anchor-pick-check-v1',
    ])
    const earlier = w.find('[data-testid="lane-anchor-picker-earlier-group"]')
    expect(earlier.exists()).toBe(true)
    expect(earlier.text()).toBe('更早成员 · 1')
    expect(w.find('[data-testid="lane-anchor-picker-earlier-list"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 0')
    expect(w.find('[data-testid="lane-anchor-picker-confirm"]').attributes('disabled')).toBeDefined()
  })

  it('弹窗内没有「收进本泳道」类动作（I4：只改首义定义，不改归属）', () => {
    const w = mountDialog()
    expect(w.text()).not.toContain('收进本泳道')
    expect(w.text()).not.toContain('加入本泳道')
    expect(w.find('[data-testid^="lane-anchor-pick-o1"]').text()).toContain('动态泳道')
  })

  it('跨泳道行带来源泳道文字徽标（I3，不只靠颜色）；无向量行禁用并标注', () => {
    const w = mountDialog()
    const other = w.find('[data-testid="lane-anchor-pick-o1"]')
    expect(other.find('[data-testid="lane-anchor-pick-lane"]').text()).toBe('动态泳道')
    const noVector = w.find('[data-testid="lane-anchor-pick-v1"]')
    expect(noVector.find('[data-testid="lane-anchor-pick-novector"]').text()).toBe('无向量')
    const check = noVector.find('[data-testid="lane-anchor-pick-check-v1"]')
    expect(check.attributes('disabled')).toBeDefined()
    expect(noVector.classes()).toContain('is-disabled')
    expect(check.attributes('aria-label')).toContain('无向量，不可选')
  })

  it('属当前首义集的行带「首义」标', () => {
    const w = mountDialog({ anchorIds: ['s2'] })
    expect(w.find('[data-testid="lane-anchor-pick-s2"]').find('[data-testid="lane-anchor-pick-anchor-tag"]').text()).toBe('首义')
    expect(w.find('[data-testid="lane-anchor-pick-s1"]').find('[data-testid="lane-anchor-pick-anchor-tag"]').exists()).toBe(false)
  })

  it('时间范围 = 全部：窗口内与更早成员两组都在，更早成员默认展开', () => {
    const w = mountDialog({ dateRange: 'all', candidates: BOARD })
    expect(w.find('[data-testid="lane-anchor-picker-window-group"]').exists()).toBe(true)
    const earlier = w.find('[data-testid="lane-anchor-picker-earlier-group"]')
    expect(earlier.text()).toContain('更早成员 · 1')
    expect(w.find('[data-testid="lane-anchor-pick-check-e1"]').exists()).toBe(true)
  })

  it('窗口内范围下展开「更早成员」= 切到全部时间（emit update:dateRange）', async () => {
    const w = mountDialog()
    const details = w.find('[data-testid="lane-anchor-picker-earlier-group"]')
    ;(details.element as HTMLDetailsElement).open = true
    await details.trigger('toggle')
    expect(w.emitted('update:dateRange')).toEqual([['all']])
  })

  it('来源与时间范围用下拉（不是分段控件），切换发 update', async () => {
    const w = mountDialog()
    expect((w.find('[data-testid="lane-anchor-picker-range"]').element as HTMLElement).tagName).toBe('SELECT')
    expect((w.find('[data-testid="lane-anchor-picker-source"]').element as HTMLElement).tagName).toBe('SELECT')
    expect(w.find('[role="radiogroup"], [role="tablist"]').exists()).toBe(false)
    await w.find('[data-testid="lane-anchor-picker-range"]').setValue('d30')
    await w.find('[data-testid="lane-anchor-picker-source"]').setValue('other')
    expect(w.emitted('update:dateRange')).toEqual([['d30']])
    expect(w.emitted('update:scope')).toEqual([['other']])
  })
})

describe('LaneAnchorPickerDialog · 顶部只读首义来源区', () => {
  it('来源结论 / 不可考 / 参与滚动计算的节点（与成员计数分开命名）', async () => {
    const w = mountDialog()
    const source = w.find('[data-testid="lane-anchor-picker-source-block"]')
    expect(source.text()).toContain('首义来源')
    expect(w.find('[data-testid="lane-anchor-picker-source-label"]').text()).toContain('当前首义来源：自动（创建话题时写入）')
    expect(w.find('[data-testid="lane-anchor-picker-origin-unresolved"]').text()).toBe('创建时写入 · 来源不可考')
    expect(w.find('[data-testid="lane-anchor-picker-origin-node"]').exists()).toBe(false)
    const roll = w.find('[data-testid="lane-anchor-picker-centroid"]')
    expect(roll.text()).toContain('参与滚动计算的节点（2/30）')
    expect(roll.text()).not.toContain('窗口内')
    expect(w.find('[data-testid="lane-anchor-picker-centroid-list"]').exists()).toBe(false)
    ;(roll.element as HTMLDetailsElement).open = true
    await roll.trigger('toggle')
    await flushPromises()
    expect(w.find('[data-testid="lane-anchor-picker-centroid-list"]').text()).toContain('滚动节点一')
  })

  it('来源可考：标题 + 日期；读失败：只读区给「读取失败 · 重试」，不阻断勾选与确定', async () => {
    const resolved = mountDialog({ originKind: 'resolved', originTitle: '成员甲', originDate: '2026-11-12' })
    expect(resolved.find('[data-testid="lane-anchor-picker-origin-node"]').text()).toBe('成员甲 · 2026-11-12')
    resolved.unmount()

    const w = mountDialog({ sourceLabel: '', originKind: 'error' })
    expect(w.find('[data-testid="lane-anchor-picker-source-label"]').exists()).toBe(false)
    await w.find('[data-testid="lane-anchor-picker-origin-retry"]').trigger('click')
    expect(w.emitted('retryOrigin')).toEqual([[]])
    // 写入口不受只读块影响
    await w.find('[data-testid="lane-anchor-pick-check-s1"]').setValue(true)
    expect(w.find('[data-testid="lane-anchor-picker-confirm"]').attributes('disabled')).toBeUndefined()
  })
})

describe('LaneAnchorPickerDialog · 计数联动（I6）', () => {
  it('勾选 3 条后搜索筛掉 2 条：「已选 3（其中 2 条不在当前筛选内）」；确定仍可用', async () => {
    const w = mountDialog()
    for (const id of ['s1', 'o1', 'n1']) {
      await w.find(`[data-testid="lane-anchor-pick-check-${id}"]`).setValue(true)
    }
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 3')
    await typeSearch(w, '别泳道')
    expect(w.findAll('[data-testid^="lane-anchor-pick-check-"]')).toHaveLength(1)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 3（其中 2 条不在当前筛选内）')
    expect(w.find('[data-testid="lane-anchor-picker-confirm"]').attributes('disabled')).toBeUndefined()
  })

  it('骨架期只给 N、不带 K；错误态标「已保留」', async () => {
    const w = mountDialog({ anchorIds: ['s1', 's2'] })
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 2')
    await w.setProps({ loading: true })
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 2')
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).not.toContain('其中')
    await w.setProps({ loading: false, error: '时间线读取超时' })
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 2 · 已保留')
  })

  it('重开时按宿主首义草稿预勾，窗外段落也保留在已选计数里', async () => {
    const w = mountDialog({ anchorIds: ['s2'] })
    expect(w.get<HTMLInputElement>('[data-testid="lane-anchor-pick-check-s2"]').element.checked).toBe(true)
    await w.setProps({ modelValue: false, anchorIds: ['n1', 'hidden-anchor'] })
    await w.setProps({ modelValue: true })
    expect(w.get<HTMLInputElement>('[data-testid="lane-anchor-pick-check-n1"]').element.checked).toBe(true)
    expect(w.get<HTMLInputElement>('[data-testid="lane-anchor-pick-check-s2"]').element.checked).toBe(false)
    expect(w.get('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 2（其中 1 条不在当前筛选内）')
  })
})

describe('LaneAnchorPickerDialog · 空态（筛选无结果）', () => {
  it('搜索无结果：空态 + 「清空筛选」清掉搜索与来源；已选计数保持', async () => {
    const w = mountDialog({ anchorIds: ['s1', 's2', 'n1'], scope: 'other', candidates: [BOARD.find(n => n.id === 'o1')!] })
    await typeSearch(w, '不存在的段落')
    const empty = w.find('[data-testid="lane-anchor-picker-empty"]')
    expect(empty.exists()).toBe(true)
    expect(empty.text()).toContain('没有匹配的段落')
    expect(w.find('[data-testid="lane-anchor-picker-list"]').exists()).toBe(false)
    // 筛选把 3 条已选全部筛掉：K 如实带出
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 3（其中 3 条不在当前筛选内）')
    await w.find('[data-testid="lane-anchor-picker-clear"]').trigger('click')
    expect(w.emitted('update:scope')).toEqual([['all']])
    // 搜索已清空；宿主把来源切回 all 后列表回来，已选计数不变
    expect((w.find('[data-testid="lane-anchor-picker-search"] input').element as HTMLInputElement).value).toBe('')
    await w.setProps({ scope: 'all', candidates: IN_WINDOW })
    expect(w.find('[data-testid="lane-anchor-picker-list"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 3')
  })

  it('时间范围内没有段落：「该时间范围内没有段落」+「查看全部时间」', async () => {
    const w = mountDialog({ dateRange: 'early', candidates: [], boardCandidates: BOARD })
    const empty = w.find('[data-testid="lane-anchor-picker-empty"]')
    expect(empty.text()).toContain('该时间范围内没有段落')
    await w.find('[data-testid="lane-anchor-picker-clear"]').trigger('click')
    expect(w.find('[data-testid="lane-anchor-picker-clear"]').text()).toBe('查看全部时间')
    expect(w.emitted('update:dateRange')).toEqual([['all']])
    expect(w.emitted('update:scope')).toBeUndefined()
  })
})

describe('LaneAnchorPickerDialog · 加载与错误', () => {
  it('加载：骨架（非裸 spinner）+「正在读取版块段落…」；列表不渲染', () => {
    const w = mountDialog({ loading: true })
    const loading = w.find('[data-testid="lane-anchor-picker-loading"]')
    expect(loading.exists()).toBe(true)
    expect(loading.text()).toContain('正在读取版块段落')
    expect(w.find('[data-testid="lane-anchor-picker-list"]').exists()).toBe(false)
    expect(w.find('.app-skeleton').exists()).toBe(true)
    expect(w.find('[data-testid="lane-anchor-picker-scroll"]').attributes('aria-busy')).toBe('true')
  })

  it('错误：错误文案 + 重试（emit retry），已选保留，列表与骨架都不渲染', async () => {
    const w = mountDialog({ error: '段落服务不可用', anchorIds: ['s1'] })
    const error = w.find('[data-testid="lane-anchor-picker-error"]')
    expect(error.exists()).toBe(true)
    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('段落列表读取失败')
    expect(error.text()).toContain('段落服务不可用')
    expect(w.find('[data-testid="lane-anchor-picker-list"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-anchor-picker-loading"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 1 · 已保留')
    await w.find('[data-testid="lane-anchor-picker-retry"]').trigger('click')
    expect(w.emitted('retry')).toEqual([[]])
  })
})

describe('LaneAnchorPickerDialog · 确定 / 取消', () => {
  it('勾选不提交；确定交出完整草稿选择并关闭', async () => {
    const w = mountDialog({ anchorIds: ['s2'] })
    await w.find('[data-testid="lane-anchor-pick-check-o1"]').setValue(true)
    expect(w.emitted('confirm')).toBeUndefined()
    await w.find('[data-testid="lane-anchor-picker-confirm"]').trigger('click')
    expect(w.emitted('confirm')).toEqual([[['s2', 'o1']]])
    expect(w.emitted('update:modelValue')).toEqual([[false]])
    for (const name of ['retry', 'retryOrigin', 'update:scope', 'update:dateRange']) {
      expect(w.emitted(name)).toBeUndefined()
    }
  })

  it('取消：只关闭，不 emit confirm（会话勾选丢弃）', async () => {
    const w = mountDialog()
    await w.find('[data-testid="lane-anchor-pick-check-s1"]').setValue(true)
    await w.find('[data-testid="lane-anchor-picker-cancel"]').trigger('click')
    expect(w.emitted('update:modelValue')).toEqual([[false]])
    expect(w.emitted('confirm')).toBeUndefined()
  })

  it('取消勾选全部后再确定：确定禁用（N=0）', async () => {
    const w = mountDialog({ anchorIds: ['s1'] })
    await w.find('[data-testid="lane-anchor-pick-check-s1"]').setValue(false)
    expect(w.find('[data-testid="lane-anchor-picker-count"]').text()).toBe('已选 0')
    const confirm = w.find('[data-testid="lane-anchor-picker-confirm"]')
    expect(confirm.attributes('disabled')).toBeDefined()
    await confirm.trigger('click')
    expect(w.emitted('confirm')).toBeUndefined()
  })
})
