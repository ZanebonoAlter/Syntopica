import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import DailyReportUnmatchedNotice from './DailyReportUnmatchedNotice.vue'

vi.mock('@iconify/vue', () => ({
  Icon: { name: 'Icon', inheritAttrs: true, template: '<span class="icon-stub" />' },
}))

function mountNotice(props: { count?: number, regenerating?: boolean, blockedReason?: string | null } = {}) {
  return mount(DailyReportUnmatchedNotice, {
    props: {
      count: props.count ?? 3,
      regenerating: props.regenerating ?? false,
      blockedReason: props.blockedReason ?? null,
    },
  })
}

describe('DailyReportUnmatchedNotice', () => {
  it('count > 0 渲染状态提示与数量文案', () => {
    const wrapper = mountNotice({ count: 3 })
    const notice = wrapper.find('[data-testid="unmatched-notice"]')
    expect(notice.exists()).toBe(true)
    expect(notice.attributes('role')).toBe('status')
    expect(notice.text()).toContain('3 个分区未能归入话题泳道')
    expect(notice.text()).toContain('暂时不能标记关键事件。重新生成后会重新归属。')
    expect(notice.text()).not.toMatch(/[!！]/)
  })

  it('count = 0 整块不渲染', () => {
    const wrapper = mountNotice({ count: 0 })
    expect(wrapper.find('[data-testid="unmatched-notice"]').exists()).toBe(false)
  })

  it('点击「重新生成这天」emit regenerate', async () => {
    const wrapper = mountNotice({ count: 1 })
    await wrapper.find('[data-testid="unmatched-regenerate"]').trigger('click')
    expect(wrapper.emitted('regenerate')).toHaveLength(1)
    expect(wrapper.emitted('regenerate')?.[0]).toEqual([])
  })

  it('regenerating = true 时按钮 loading 且 disabled', () => {
    const wrapper = mountNotice({ count: 1, regenerating: true })
    const button = wrapper.find('[data-testid="unmatched-regenerate"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('aria-busy')).toBe('true')
    expect(button.text()).toContain('重新生成这天')
  })

  it('blockedReason 非空时按钮 disabled 且 title 为该原因', () => {
    const wrapper = mountNotice({ count: 1, blockedReason: '超出窗口' })
    const button = wrapper.find('[data-testid="unmatched-regenerate"]')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('title')).toBe('超出窗口')
  })

  it("blockedReason 为空串时不拦截，title 回退默认文案", () => {
    const wrapper = mountNotice({ count: 1, blockedReason: '' })
    const button = wrapper.find('[data-testid="unmatched-regenerate"]')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('title')).toBe('整份覆盖这一天（窗口内）')
  })

  it('样式只用主题 token，不写字面色值', () => {
    const src = readFileSync(`${import.meta.dirname}/DailyReportUnmatchedNotice.vue`, 'utf8')
    const style = src.slice(src.indexOf('<style'))
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).toContain('var(--color-warning-subtle)')
    expect(style).toContain('var(--color-warning)')
    expect(style).toContain('var(--color-warning-text)')
  })
})
