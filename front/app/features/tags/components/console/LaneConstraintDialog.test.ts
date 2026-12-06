import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import LaneConstraintDialog from './LaneConstraintDialog.vue'
import type { TopicTagSearchResult } from '~/api/topicTagSearch'
import type { LaneConstraintRow } from '~/features/tags/composables/useLaneConstraint'

const searchTags = vi.hoisted(() => vi.fn())
vi.mock('~/api/topicTagSearch', () => ({ useTopicTagSearchApi: () => ({ searchTags }) }))

const tag = { id: 1, label: '以色列', category: '地区', feed_count: 13 }
const secondTag = { ...tag, id: 2, label: '以色列科技' }
const row = { term: '芯片', mode: 'required', margin: null, maxDistance: null, computing: false, error: null } as const

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useFakeTimers()
  searchTags.mockReset().mockResolvedValue({ success: true, data: [tag, secondTag] })
})
afterEach(() => vi.useRealTimers())

function setup(rows: LaneConstraintRow[] = []) {
  return mount(LaneConstraintDialog, {
    attachTo: document.body,
    props: { modelValue: true, rows, deleted: [], dirtyTerms: new Set<string>(), loading: false, error: null, disabled: false },
    global: { stubs: { teleport: true, transition: false } },
  })
}

async function advanceSearch() {
  await vi.advanceTimersByTimeAsync(300)
  await nextTick()
}

it('一字即搜索；点选已有标签后才能添加，并保留结果的分类和订阅数', async () => {
  const dialog = setup()
  const input = dialog.get<HTMLInputElement>('input[role="combobox"]')
  await input.setValue(' 以 ')
  expect(dialog.get('[data-testid="lane-constraint-submit"]').attributes('disabled')).toBeDefined()
  await vi.advanceTimersByTimeAsync(299)
  expect(searchTags).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(searchTags).toHaveBeenCalledExactlyOnceWith('以')
  const option = dialog.get('[role="option"]')
  expect(option.text()).toContain('以色列')
  expect(option.text()).toContain('地区 · 13 条')
  await option.trigger('click')
  expect(input.element.value).toBe('以色列')
  expect(input.attributes('aria-expanded')).toBe('false')
  expect(dialog.get('.sr-only[role="status"]').text()).toBe('匹配到标签')
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['以色列', 'required', 'tag']])
  expect(input.element.value).toBe('')
})

it('无匹配才提供直接创建；新建草稿与服务端裸词用不同标记', async () => {
  searchTags.mockResolvedValue({ success: true, data: [] })
  const dialog = setup([
    { ...row, anchorSource: 'term', anchorHint: '未找到同名语义标签' },
    { ...row, term: '以色列', anchorSource: 'tag' },
    { ...row, term: '自定义', selection: 'new' },
  ])
  await dialog.get('input').setValue('自定义词')
  await advanceSearch()
  expect(dialog.text()).toContain('没有匹配的标签')
  const option = dialog.get('[role="option"]')
  expect(option.text()).toBe('直接创建「自定义词」')
  await option.trigger('click')
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['自定义词', 'required', 'new']])
  const [bare, matched, manual] = dialog.findAll('[data-testid="lane-constraint-row"]')
  expect(bare?.get('[title]').text()).toBe('裸词近似')
  expect(bare?.get('[title]').attributes('title')).toBe('未找到同名语义标签')
  expect(matched?.text()).not.toMatch(/裸词近似|新建词|匹配到标签/)
  expect(manual?.text()).toContain('新建词')
})

it('后发结果不被先发覆盖；关闭弹窗取消尚未发出的搜索', async () => {
  let resolveFirst!: (result: { success: boolean, data: TopicTagSearchResult[] }) => void
  searchTags.mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('旧')
  await advanceSearch()
  await input.setValue('新')
  await advanceSearch()
  resolveFirst({ success: true, data: [{ ...tag, label: '过时结果' }] })
  await nextTick()
  await nextTick()
  expect(dialog.get('[role="option"]').text()).toContain(tag.label)
  expect(dialog.text()).not.toContain('过时结果')

  await input.setValue('待取消')
  await dialog.setProps({ modelValue: false })
  await advanceSearch()
  expect(searchTags.mock.calls).toEqual([['旧'], ['新']])
})

it('搜索失败不当成无结果，也不能绕过搜索直接添加', async () => {
  searchTags.mockResolvedValue({ success: false, error: '网络异常' })
  const dialog = setup()
  await dialog.get('input').setValue('芯')
  await advanceSearch()
  expect(dialog.text()).toContain('搜索失败')
  expect(dialog.find('[role="option"]').exists()).toBe(false)
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toBeUndefined()
})

it('方向键移动高亮、Enter 确认；首次 Esc 只关闭下拉，下一次才关闭弹窗', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('以')
  await advanceSearch()
  await input.trigger('keydown', { key: 'ArrowDown' })
  const options = dialog.findAll('[role="option"]')
  expect(input.attributes('aria-activedescendant')).toBe(options[0]?.attributes('id'))
  await input.trigger('keydown', { key: 'ArrowUp' })
  expect(options[1]?.attributes('aria-selected')).toBe('true')
  await input.trigger('keydown', { key: 'Enter' })
  expect(input.element.value).toBe(secondTag.label)
  expect(dialog.emitted('add')).toBeUndefined()

  await input.setValue('以')
  await input.trigger('keydown', { key: 'Escape' })
  expect(input.attributes('aria-expanded')).toBe('false')
  expect(dialog.emitted('update:modelValue')).toBeUndefined()
  await input.trigger('keydown', { key: 'Escape' })
  expect(dialog.emitted('update:modelValue')).toEqual([[false]])
  await advanceSearch()
  expect(searchTags).toHaveBeenCalledTimes(1)
})

it('常量文案节点不超过 12（排除约束行和结果行）', async () => {
  const dialog = setup()
  searchTags.mockResolvedValue({ success: true, data: [] })
  await dialog.get('input').setValue('无匹配')
  await advanceSearch()
  function phraseCount() {
    const walker = document.createTreeWalker(dialog.get('[role="dialog"]').element, NodeFilter.SHOW_TEXT)
    let count = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() && !node.parentElement?.closest('.lcd-row, [role="option"]')) count++
    }
    return count + dialog.findAll('input[placeholder]').length
  }
  expect(phraseCount()).toBe(8)
})
