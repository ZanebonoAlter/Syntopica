import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LaneRemovedPanel from './LaneRemovedPanel.vue'
import type { LaneCorrectionNode } from '~/features/tags/composables/useLaneCorrection'

/**
 * 右栏「已移出（本次）」段（topic-lane-subject-evidence 3.6 / I7；由原左栏 `LaneMemberList` 拆出）。
 *
 * 判据（机械断言）：
 * - 本次移出的节点在段里；点「加回来」抛 restore（不弹任何选择器）；
 * - 段常驻：没有移出节点时给段内空态（右栏三段不因数据为空而消失）；
 * - 段内没有成员清单（成员在「已选成员」段）。
 */

function node(id: string, date: string, title: string): LaneCorrectionNode {
  return {
    id,
    date,
    title,
    topicId: '',
    topicLabel: '',
    proximity: null,
    proximityKind: 'snapshot',
    outsideWindow: false,
  }
}

const REMOVED = [node('m4', '2026-11-11', '误入节点')]

describe('LaneRemovedPanel · 已移出与加回', () => {
  it('本次移出的节点在段里，标题带删除线语义（移出态）', () => {
    const w = mount(LaneRemovedPanel, { props: { removed: REMOVED, pendingIds: [] } })
    expect(w.find('[data-testid="lane-removed-group"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-removed-list"]').text()).toContain('误入节点')
    expect(w.find('[data-testid="lane-removed-count"]').text()).toBe('1 条')
  })

  it('点「加回来」→ 抛 restore（不弹任何选择器）', async () => {
    const w = mount(LaneRemovedPanel, { props: { removed: REMOVED, pendingIds: [] } })
    await w.find('[data-testid="lane-restore-m4"]').trigger('click')
    expect(w.emitted('restore')).toEqual([['m4']])
    expect(w.find('.app-dialog').exists()).toBe(false)
    expect(w.find('select').exists()).toBe(false)
  })

  it('提交中的节点「加回来」禁用（防重复提交）', async () => {
    const w = mount(LaneRemovedPanel, { props: { removed: REMOVED, pendingIds: ['m4'] } })
    const restore = w.find('[data-testid="lane-restore-m4"]')
    expect(restore.attributes('disabled')).toBeDefined()
    await restore.trigger('click')
    expect(w.emitted('restore')).toBeUndefined()
  })

  it('没有移出节点 → 段仍在，给段内空态', () => {
    const w = mount(LaneRemovedPanel, { props: { removed: [], pendingIds: [] } })
    expect(w.find('[data-testid="lane-removed-group"]').exists()).toBe(true)
    expect(w.find('[data-testid="lane-removed-count"]').text()).toBe('0 条')
    expect(w.find('[data-testid="lane-removed-empty"]').text()).toContain('本次未移出节点')
  })

  it('段内没有成员清单与关联推荐', () => {
    const w = mount(LaneRemovedPanel, { props: { removed: REMOVED, pendingIds: [] } })
    expect(w.find('[data-testid="lane-members-panel"]').exists()).toBe(false)
    expect(w.find('[data-testid="lane-recommend-panel"]').exists()).toBe(false)
  })
})
