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

function optionTexts(dialog: ReturnType<typeof setup>): string[] {
  return dialog.findAll('[role="option"]').map(option => option.text())
}

it('一字即搜索；输入非空就能添加，点选结果提交的是标签名', async () => {
  const dialog = setup()
  const input = dialog.get<HTMLInputElement>('input[role="combobox"]')
  await input.setValue(' 以 ')
  expect(dialog.get('[data-testid="lane-constraint-submit"]').attributes('disabled')).toBeUndefined()
  await vi.advanceTimersByTimeAsync(299)
  expect(searchTags).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(searchTags).toHaveBeenCalledExactlyOnceWith('以')
  const option = dialog.get('[role="option"]')
  expect(option.text()).toContain('以色列')
  expect(option.text()).toContain('地区 · 13 条')
  expect(optionTexts(dialog).at(-1)).toBe('直接创建「以」')
  await option.trigger('click')
  expect(input.element.value).toBe('以色列')
  expect(input.attributes('aria-expanded')).toBe('false')
  expect(dialog.get('.sr-only[role="status"]').text()).toBe('匹配到标签')
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['以色列', 'required', 'tag']])
  expect(input.element.value).toBe('')
})

it('有沾边结果时末项常驻直接创建：不点选直接添加按新建提交', async () => {
  const dialog = setup()
  await dialog.get('input').setValue('冲突')
  await advanceSearch()
  expect(optionTexts(dialog)).toEqual(['以色列地区 · 13 条', '以色列科技地区 · 13 条', '直接创建「冲突」'])
  expect(dialog.get('[data-testid="lane-constraint-submit"]').attributes('disabled')).toBeUndefined()
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['冲突', 'required', 'new']])
})

it('不点选按回车提交新建，不会默认选中首条结果', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('冲突')
  await advanceSearch()
  expect(input.attributes('aria-activedescendant')).toBeUndefined()
  await input.trigger('keydown', { key: 'Enter' })
  expect(dialog.emitted('add')).toEqual([['冲突', 'required', 'new']])
})

it('输入词与现有标签同名时按用这条标签提交，且不重复出现创建项', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('以色列')
  await advanceSearch()
  expect(optionTexts(dialog)).toEqual(['以色列地区 · 13 条', '以色列科技地区 · 13 条'])
  // 真实事件顺序：鼠标按下「添加」前输入框先失焦，已完成的搜索结果不能被抹掉
  await input.trigger('focusout')
  expect(input.attributes('aria-expanded')).toBe('false')
  await dialog.get('[data-testid="lane-constraint-submit"]').trigger('click')
  expect(dialog.emitted('add')).toEqual([['以色列', 'required', 'tag']])
})

it('同名判定忽略大小写与首尾空白，失焦后提交仍按用这条标签走', async () => {
  searchTags.mockResolvedValue({ success: true, data: [{ ...tag, id: 3, label: ' Israeli ' }] })
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('  israeli ')
  await advanceSearch()
  expect(optionTexts(dialog)).toHaveLength(1)
  expect(optionTexts(dialog)[0]).toContain('Israeli')
  expect(optionTexts(dialog)[0]).not.toContain('直接创建')
  await input.trigger('focusout')
  await dialog.get('[data-testid="lane-constraint-submit"]').trigger('click')
  expect(dialog.emitted('add')).toEqual([['israeli', 'required', 'tag']])
})

it('失焦后直接添加、没有同名结果时按新建提交', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('冲突')
  await advanceSearch()
  await input.trigger('focusout')
  await dialog.get('[data-testid="lane-constraint-submit"]').trigger('click')
  expect(dialog.emitted('add')).toEqual([['冲突', 'required', 'new']])
})

it('搜索中就能看到并提交直接创建', async () => {
  searchTags.mockReturnValueOnce(new Promise<TopicTagSearchResult[]>(() => {}))
  const dialog = setup()
  await dialog.get('input').setValue('芯')
  await advanceSearch()
  expect(dialog.text()).toContain('搜索中…')
  expect(optionTexts(dialog)).toEqual(['直接创建「芯」'])
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['芯', 'required', 'new']])
})

it('搜索失败提示可直接创建，末项仍能提交新建', async () => {
  searchTags.mockResolvedValue({ success: false, error: '网络异常' })
  const dialog = setup()
  await dialog.get('input').setValue('芯')
  await advanceSearch()
  expect(dialog.text()).toContain('可直接创建')
  expect(optionTexts(dialog)).toEqual(['直接创建「芯」'])
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['芯', 'required', 'new']])
})

it('无匹配时只有一项直接创建；新建草稿与服务端裸词用不同标记', async () => {
  searchTags.mockResolvedValue({ success: true, data: [] })
  const dialog = setup([
    { ...row, anchorSource: 'term', anchorHint: '未找到同名语义标签' },
    { ...row, term: '以色列', anchorSource: 'tag' },
    { ...row, term: '自定义', selection: 'new' },
  ])
  await dialog.get('input').setValue('自定义词')
  await advanceSearch()
  expect(dialog.text()).toContain('没有匹配的标签')
  expect(optionTexts(dialog)).toEqual(['直接创建「自定义词」'])
  await dialog.get('[role="option"]').trigger('click')
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['自定义词', 'required', 'new']])
  const [bare, matched, manual] = dialog.findAll('[data-testid="lane-constraint-row"]')
  expect(bare?.get('[title]').text()).toBe('裸词近似')
  expect(bare?.get('[title]').attributes('title')).toBe('未找到同名语义标签')
  expect(matched?.text()).not.toMatch(/裸词近似|新建词|匹配到标签/)
  expect(manual?.text()).toContain('新建词')
})

it('输入为空时添加禁用、下拉无候选项', async () => {
  const dialog = setup()
  const submit = () => dialog.get('[data-testid="lane-constraint-submit"]')
  expect(submit().attributes('disabled')).toBeDefined()
  await dialog.get('input').setValue('   ')
  expect(submit().attributes('disabled')).toBeDefined()
  expect(dialog.findAll('[role="option"]')).toHaveLength(0)
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toBeUndefined()
})

it('表单按钮按下不抢焦点：mousedown 被取消，下拉保持展开', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('以')
  await advanceSearch()
  expect(input.attributes('aria-expanded')).toBe('true')
  for (const testId of ['lane-constraint-submit', 'lane-constraint-draft-mode']) {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    dialog.get(`[data-testid="${testId}"]`).element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  }
  expect(input.attributes('aria-expanded')).toBe('true')
})

it('搜索中按方向键不产生高亮，结果返回后回车仍提交输入的词', async () => {
  let resolveSearch!: (result: { success: boolean, data: TopicTagSearchResult[] }) => void
  searchTags.mockReturnValueOnce(new Promise(resolve => { resolveSearch = resolve }))
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('冲突')
  await advanceSearch()
  expect(dialog.text()).toContain('搜索中…')
  await input.trigger('keydown', { key: 'ArrowDown' })
  expect(input.attributes('aria-activedescendant')).toBeUndefined()
  resolveSearch({ success: true, data: [tag, secondTag] })
  await nextTick()
  await nextTick()
  expect(input.attributes('aria-activedescendant')).toBeUndefined()
  expect(dialog.findAll('[role="option"]')[0]?.text()).toContain(tag.label)
  await input.trigger('keydown', { key: 'Enter' })
  expect(dialog.emitted('add')).toEqual([['冲突', 'required', 'new']])
})

it('方向键把高亮移到末项后回车里选中直接创建', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('冲突')
  await advanceSearch()
  const options = dialog.findAll('[role="option"]')
  expect(options).toHaveLength(3)
  await input.trigger('keydown', { key: 'ArrowUp' })
  expect(input.attributes('aria-activedescendant')).toBe(options[2]?.attributes('id'))
  expect(options[2]?.attributes('aria-selected')).toBe('true')
  await input.trigger('keydown', { key: 'Enter' })
  expect(input.element.value).toBe('冲突')
  expect(input.attributes('aria-expanded')).toBe('false')
  await dialog.get('form').trigger('submit')
  expect(dialog.emitted('add')).toEqual([['冲突', 'required', 'new']])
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

it('方向键移动高亮、Enter 确认；首次 Esc 只关闭下拉，下一次才关闭弹窗', async () => {
  const dialog = setup()
  const input = dialog.get('input')
  await input.setValue('以')
  await advanceSearch()
  await input.trigger('keydown', { key: 'ArrowDown' })
  const options = dialog.findAll('[role="option"]')
  expect(input.attributes('aria-activedescendant')).toBe(options[0]?.attributes('id'))
  await input.trigger('keydown', { key: 'ArrowDown' })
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
