import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LaneMemberPanel from './LaneMemberPanel.vue'
import type { LaneCorrectionNode } from '~/features/tags/composables/useLaneCorrection'

/**
 * 右栏「已选成员」段（topic-lane-subject-evidence 3.6 / I7；由原左栏 `LaneMemberList` 拆出）。
 *
 * 判据（机械断言）：
 * - 取消勾选成员 → 抛 remove（**直接移除，不弹任何选择器**）；破坏性动作与「取消选中」区分；
 * - 成员行标「首义」（该节点 ∈ 当前首义集）；成员接近度 = 归属快照口径；
 * - 计数徽标「窗口内 N · 全部 M」（M = 窗口成员 + 更早成员）；无全量口径回退「N 条」；
 * - 「更早成员 · N」折叠分组按月分堆、点开节点卡；
 * - 段内没有「已移出」与关联推荐（右栏三段各司其职）。
 */

function node(
  id: string,
  date: string,
  title: string,
  extra: Partial<LaneCorrectionNode> = {},
): LaneCorrectionNode {
  return {
    id,
    date,
    title,
    topicId: '7',
    topicLabel: 'AI 前沿',
    proximity: null,
    proximityKind: 'snapshot',
    outsideWindow: false,
    ...extra,
  }
}

const MEMBERS = [
  node('m1', '2026-11-10', '成员一', { proximity: 0.93 }),
  node('m2', '2026-11-12', '成员二', { proximity: 0.81 }),
]

/** 更早成员（窗口外；跨两个月 → 按月分堆）。 */
const EARLY_MEMBERS = [
  node('e1', '2026-10-21', '十月成员', { outsideWindow: true, proximity: 0.72 }),
  node('e2', '2026-10-03', '十月初成员', { outsideWindow: true }),
  node('e3', '2026-09-28', '九月成员', { outsideWindow: true }),
]

function mountPanel(overrides: Record<string, unknown> = {}) {
  return mount(LaneMemberPanel, {
    props: {
      members: MEMBERS,
      anchorIds: [],
      pendingIds: [],
      ...overrides,
    },
  })
}

describe('LaneMemberPanel · 移除（取消勾选 = 移出）', () => {
  it('取消勾选成员 → 抛 remove，且不出现任何选择器/弹窗', async () => {
    const w = mountPanel()
    await w.find('[data-testid="lane-member-check-m1"]').trigger('click')
    expect(w.emitted('remove')).toEqual([['m1']])
    expect(w.find('.app-dialog').exists()).toBe(false)
    expect(w.find('select').exists()).toBe(false)
  })

  it('成员按钮保留选中语义与移出提示', () => {
    const w = mountPanel()
    const check = w.get('[data-testid="lane-member-check-m1"]')
    expect(check.attributes('role')).toBe('checkbox')
    expect(check.attributes('aria-checked')).toBe('true')
    expect(check.attributes('title')).toBe('取消勾选即移出本泳道')
  })

  it('提交中的成员复选框禁用（防重复提交）', () => {
    const w = mountPanel({ pendingIds: ['m2'] })
    expect(w.find('[data-testid="lane-member-check-m2"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="lane-member-check-m1"]').attributes('disabled')).toBeUndefined()
  })

  it('「定位」→ 抛 focus（只改画布选中态）', async () => {
    const w = mountPanel()
    await w.find('[data-testid="lane-member-locate-m2"]').trigger('click')
    expect(w.emitted('focus')).toEqual([['m2']])
  })

  it('没有成员时给段内空态（段不消失）', () => {
    const w = mountPanel({ members: [] })
    expect(w.find('[data-testid="lane-members-panel"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-members-empty"]').text()).toContain('没有已选成员')
  })
})

describe('LaneMemberPanel · 计数与接近度口径（fix-lane-metric-provenance）', () => {
  it('成员计数与清单同源；徽标「窗口内 N · 全部 M」', () => {
    const w = mountPanel({ totalCount: 108 })
    expect(w.find('[data-testid="lane-members-count"]').text()).toBe('窗口内 2 · 全部 108')
    expect(w.find('[data-testid="lane-members-list"]').findAll('li')).toHaveLength(2)
  })

  it('后端未提供全量口径 → 回退只显示窗口数（旧后端兼容）', () => {
    const w = mountPanel()
    expect(w.find('[data-testid="lane-members-count"]').text()).toBe('2 条')
  })

  it('成员接近度 = 归属快照口径（估算口径在待选推荐，不同名不同形）', () => {
    const w = mountPanel()
    const memberProx = w.find('[data-testid="lane-member-prox"]').text()
    expect(memberProx).toContain('接近度 0.93')
    expect(memberProx).toContain('快照')
    expect(memberProx).not.toContain('估算')
  })

  it('首义节点在成员行标「首义」', () => {
    const w = mountPanel({ anchorIds: ['m2'] })
    expect(w.find('[data-testid="lane-member-m2"]').text()).toContain('首义')
    expect(w.find('[data-testid="lane-member-m1"]').text()).not.toContain('首义')
  })
})

describe('LaneMemberPanel · 更早成员（数据全量、展示分层）', () => {
  it('「更早成员 · N」分组默认折叠（折叠态不占高）', () => {
    const w = mountPanel({ earlyMembers: EARLY_MEMBERS, totalCount: 5 })
    expect(w.find('[data-testid="lane-early-group"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-early-toggle"]').text()).toBe('更早成员 · 3')
    expect((w.find('[data-testid="lane-early-group"]').element as HTMLDetailsElement).open).toBe(false)
  })

  it('展开后按月分堆，每条显示日期 + 标题', async () => {
    const w = mountPanel({ earlyMembers: EARLY_MEMBERS, totalCount: 5 })
    const details = w.find('[data-testid="lane-early-group"]')
    ;(details.element as HTMLDetailsElement).open = true
    await details.trigger('toggle')
    expect((details.element as HTMLDetailsElement).open).toBe(true)
    const october = w.find('[data-testid="lane-early-month-2026-10"]')
    expect(october.exists()).toBe(true)
    expect(october.text()).toContain('10月')
    expect(october.text()).toContain('十月成员')
    expect(october.text()).toContain('十月初成员')
    const september = w.find('[data-testid="lane-early-month-2026-09"]')
    expect(september.text()).toContain('九月成员')
  })

  it('点更早成员 → 打开节点卡（标题/日期/接近度/身份标，无画布定位）', async () => {
    const w = mountPanel({ earlyMembers: EARLY_MEMBERS, totalCount: 5 })
    const details = w.find('[data-testid="lane-early-group"]')
    ;(details.element as HTMLDetailsElement).open = true
    await details.trigger('toggle')
    expect(w.find('[data-testid="lane-early-card-e1"]').exists()).toBe(false)
    await w.find('[data-testid="lane-early-peek-e1"]').trigger('click')
    const card = w.find('[data-testid="lane-early-card-e1"]')
    expect(card.exists()).toBe(true)
    expect(card.text()).toContain('十月成员')
    expect(card.text()).toContain('2026-10-21')
    expect(card.text()).toContain('接近度 0.72')
    expect(card.text()).toContain('更早成员')
    // 更早成员不在画布上：卡片里没有「定位」动作。
    expect(card.find('[data-testid^="lane-member-locate-"]').exists()).toBe(false)
    expect(w.emitted('focus')).toBeUndefined()
  })

  it('没有更早成员 → 不渲染该分组', () => {
    const w = mountPanel({ earlyMembers: [], totalCount: 2 })
    expect(w.find('[data-testid="lane-early-group"]').exists()).toBe(false)
  })
})

describe('LaneMemberPanel · 段内只有成员（右栏三段各司其职）', () => {
  it('段内没有「已移出」分组，也没有关联推荐', () => {
    const w = mountPanel({ earlyMembers: EARLY_MEMBERS, totalCount: 5 })
    expect(w.find('[data-testid="lane-removed-group"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-recommend-panel"]').exists()).toBe(false)
    expect(w.text()).not.toContain('已移出')
    expect(w.text()).not.toContain('关联推荐')
  })
})
