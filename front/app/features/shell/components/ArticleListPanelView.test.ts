import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, toRef, type SetupContext, type VNode } from 'vue'
import { TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui'

function isVNode(value: unknown): value is VNode {
  return !!value && typeof value === 'object' && 'type' in value
}

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

vi.mock('~/features/articles/public', () => ({
  ArticleCardView: { template: '<div />' },
}))

vi.mock('~/components/ui/AppButton.vue', () => ({
  default: {
    props: ['disabled'],
    template: '<button :disabled="disabled"><slot /></button>',
  },
}))

vi.mock('~/components/ui/AppPopover.vue', async () => {
  const { cloneVNode, Fragment, h } = await import('vue')
  interface PopoverProps { open?: boolean }
  return {
    default: {
      props: ['open'],
      emits: ['update:open'],
      setup(props: PopoverProps, { slots, emit }: SetupContext) {
        return () => {
          const node = slots.default?.()[0]
          const trigger = node?.type === Fragment
            ? (Array.isArray(node.children) ? node.children[0] : undefined)
            : node
          return [
            isVNode(trigger) ? cloneVNode(trigger, { onClick: () => emit('update:open', !props.open) }) : null,
            props.open ? h('div', { class: 'popover-stub' }, slots.content?.()) : null,
          ]
        }
      },
    },
  }
})

vi.mock('~/components/ui/AppDatePicker.vue', () => ({
  default: {
    props: { modelValue: null, range: Boolean, embedded: Boolean },
    emits: ['update:modelValue', 'change'],
    setup(_props: { modelValue: unknown; range: boolean; embedded: boolean }) {
      return { json: (value: unknown) => JSON.stringify(value) }
    },
    template: '<div class="date-picker-stub" :data-model-value="json(modelValue)" :data-range="range ? \'true\' : \'false\'" :data-embedded="embedded ? \'true\' : \'false\'" />',
  },
}))

import AppButton from '~/components/ui/AppButton.vue'
import AppPopover from '~/components/ui/AppPopover.vue'
import AppDatePicker from '~/components/ui/AppDatePicker.vue'
import ArticleListPanelView from './ArticleListPanelView.vue'
import panelSource from './ArticleListPanelView.vue?raw'

vi.stubGlobal('useFeedsStore', () => ({ feeds: [] }))
vi.stubGlobal('toRef', toRef)

const UTooltip = {
  components: { TooltipProvider, TooltipRoot, TooltipTrigger },
  props: { open: { type: Boolean, default: undefined } },
  emits: ['update:open'],
  template: `
    <TooltipProvider>
      <TooltipRoot :open="open" @update:open="$emit('update:open', $event)" v-slot="state">
        <TooltipTrigger as-child><slot /></TooltipTrigger>
        <div v-if="state.open" role="tooltip"><slot name="content" /></div>
      </TooltipRoot>
    </TooltipProvider>
  `,
}

function mountPanel(props: Record<string, unknown> = {}) {
  const listeners = { onDateFilterChange: vi.fn(), onDateFilterClear: vi.fn(), onMarkAllRead: vi.fn() }
  const wrapper = mount(ArticleListPanelView, {
    attachTo: document.body,
    props: { articles: [], ...props },
    attrs: listeners,
    global: { components: { AppButton, AppPopover, AppDatePicker, UTooltip } },
  })
  return { wrapper, ...listeners }
}

function byName(name: string): HTMLElement {
  const matches = [...document.body.querySelectorAll<HTMLElement>('[role="button"], button')]
    .filter((el) => (el.getAttribute('aria-label') || el.textContent?.trim()) === name)
  expect(matches, `control named ${name}`).toHaveLength(1)
  return matches[0]!
}

async function click(name: string): Promise<void> {
  byName(name).click()
  await nextTick()
}

function datePicker(wrapper: ReturnType<typeof mountPanel>['wrapper']) {
  const picker = wrapper.findComponent(AppDatePicker)
  expect(picker.exists()).toBe(true)
  return picker
}

async function changeDate(wrapper: ReturnType<typeof mountPanel>['wrapper'], value: [string, string]): Promise<void> {
  datePicker(wrapper).vm.$emit('update:modelValue', value)
  await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

it('区分文章列表空态和错误态，失败后可重试且不显示 0', async () => {
  const { wrapper } = mountPanel()
  expect(wrapper.text()).toContain('当前范围内没有文章')
  expect(wrapper.find('.article-count').exists()).toBe(false)
  await wrapper.setProps({ failed: true })
  expect(wrapper.get('[role="alert"]').text()).toBe('文章列表读取失败')
  expect(wrapper.text()).not.toContain('暂无文章')
  await click('重试读取文章列表')
  expect(wrapper.emitted('retry')).toHaveLength(1)
  wrapper.unmount()
})

it('全部标记已读在标题行，拦截时可聚焦并在点击后重开原因气泡', async () => {
  const reason = '按版块筛选时不能一键已读，先在左栏点回「全部」'
  const { wrapper, onMarkAllRead } = mountPanel({
    embedded: true, scopeLabel: '版块', markAllReadBlock: reason, markAllReadReasonId: 'mark-reason',
  })
  const header = wrapper.get('.panel-header')
  const button = header.get<HTMLButtonElement>('button[aria-label="全部标记已读"]')
  expect(header.get('h2').text()).toBe('版块')
  expect(header.find('button[aria-label="刷新文章"]').exists()).toBe(true)
  expect(button.attributes('aria-disabled')).toBe('true')
  expect(button.element.disabled).toBe(false)
  expect(header.get('#mark-reason.sr-only').text()).toBe(reason)
  expect(button.attributes('aria-describedby')).toBe('mark-reason')
  button.element.focus()
  expect(document.activeElement).toBe(button.element)
  await nextTick()
  expect(header.get('[role="tooltip"]').text()).toContain(reason)
  expect(button.attributes('aria-describedby')).toBe('mark-reason')
  await button.trigger('pointerdown')
  expect(header.find('[role="tooltip"]').exists()).toBe(false)
  await button.trigger('pointerup')
  await button.trigger('click')
  expect(header.get('[role="tooltip"]').text()).toContain(reason)
  expect(onMarkAllRead).not.toHaveBeenCalled()
  button.element.blur()
  await nextTick()
  expect(header.find('[role="tooltip"]').exists()).toBe(false)
  await button.trigger('click')
  expect(header.get('[role="tooltip"]').text()).toContain(reason)
  await wrapper.setProps({ markAllReadBlock: null })
  expect(header.find('[role="tooltip"]').exists()).toBe(false)
  expect(button.attributes('aria-disabled')).toBeUndefined()
  expect(button.attributes('aria-describedby')).toBeUndefined()
  expect(header.find('#mark-reason').exists()).toBe(false)
  await button.trigger('click')
  expect(onMarkAllRead).toHaveBeenCalledOnce()
  wrapper.unmount()
})

describe('ArticleListPanelView 当前范围', () => {
  it('列表标题行的全部标记已读按钮有键盘焦点环', () => {
    expect(panelSource).toMatch(/\.panel-header\s+\.mark-all-read:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-input-focus\);/)
  })

  function range(wrapper: ReturnType<typeof mountPanel>['wrapper']) {
    return [wrapper.get('.header-title').text(), wrapper.get('.article-count').text()].join(' ')
  }

  it.each([
    ['收藏', 215, '收藏 · 215 篇'],
    ['关注 · RSI', 142, '关注 · RSI · 142 篇'],
    ['全部文章', 2449, '全部文章 2449'],
    ['版块 · 市场', 30, '版块 · 市场 · 30 篇'],
  ])('有文章时标题行显示 %s 与分页总数', (scopeLabel, total, text) => {
    const { wrapper } = mountPanel({ embedded: true, articles: [{ id: '1' }], scopeLabel, total })
    expect(range(wrapper)).toBe(text)
    wrapper.unmount()
  })

  it.each([
    { scopeLabel: '未分类文章', total: 0 },
    { scopeLabel: '全部文章', total: 2449, loading: true },
    { scopeLabel: '收藏', total: 2449, failed: true },
  ])('没有文章时只显示一遍范围 $scopeLabel，不显示条数', (props) => {
    const { wrapper } = mountPanel({ embedded: true, ...props })
    expect(wrapper.findAll('h2').map(title => title.text())).toEqual([props.scopeLabel])
    expect(wrapper.find('.article-count').exists()).toBe(false)
    wrapper.unmount()
  })

  it('范围和总数变化只更新标题、不发请求或触发刷新/加载', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      const { wrapper } = mountPanel({ embedded: true, articles: [{ id: '1' }], scopeLabel: '全部文章', total: 2449 })
      expect(range(wrapper)).toBe('全部文章 2449')
      await wrapper.setProps({ scopeLabel: '关注 · RSI', total: 142 })
      expect(range(wrapper)).toBe('关注 · RSI · 142 篇')
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(wrapper.emitted('refresh')).toBeUndefined()
      expect(wrapper.emitted('retry')).toBeUndefined()
      expect(wrapper.emitted('loadMore')).toBeUndefined()
      wrapper.unmount()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe('ArticleListPanelView 日期筛选 API', () => {
  it('打开面板显示四个快捷日期与内嵌区间日历，不渲染原生日期输入', async () => {
    const { wrapper } = mountPanel()
    expect(wrapper.text()).toContain('暂无文章')
    expect(byName('日期筛选')).toBeTruthy()
    await click('日期筛选')

    for (const label of ['1天内', '3天内', '7天内', '30天内', '应用筛选', '清除筛选']) {
      expect(byName(label)).toBeTruthy()
    }
    const picker = datePicker(wrapper)
    expect(picker.find('.date-picker-stub').attributes('data-range')).toBe('true')
    expect(picker.find('.date-picker-stub').attributes('data-embedded')).toBe('true')
    expect(picker.find('.date-picker-stub').attributes('data-model-value')).toBe('null')
    expect(document.body.querySelectorAll('input[type="date"]')).toHaveLength(0)
  })

  it('四个快捷日期均写区间并显示 chip，再点已选项取消并清除', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-18T08:00:00Z'))
    for (const days of [1, 3, 7, 30]) {
      const { wrapper, onDateFilterChange, onDateFilterClear } = mountPanel()
      await click('日期筛选')
      await click(`${days}天内`)

      const expected = [new Date(Date.UTC(2026, 8, 18 - days)).toISOString().slice(0, 10), '2026-09-18']
      expect(onDateFilterChange).toHaveBeenCalledWith(...expected)
      expect(wrapper.text()).toContain(`${days}天内`)
      expect(datePicker(wrapper).find('.date-picker-stub').attributes('data-model-value')).toBe(JSON.stringify(expected))

      await click(`${days}天内`)
      expect(onDateFilterClear).toHaveBeenCalledTimes(1)
      expect(document.body.querySelector('[aria-label="清除日期筛选"]')).toBeNull()
      expect(wrapper.find('.date-picker-stub').exists()).toBe(false)
      wrapper.unmount()
      document.body.innerHTML = ''
    }
  })

  it('自定义日期应用：按起止值抛出 dateFilterChange 并关闭面板', async () => {
    const { wrapper, onDateFilterChange, onDateFilterClear } = mountPanel()
    await click('日期筛选')
    await changeDate(wrapper, ['2026-09-01', '2026-09-10'])
    await click('应用筛选')

    expect(onDateFilterChange).toHaveBeenCalledWith('2026-09-01', '2026-09-10')
    expect(onDateFilterClear).not.toHaveBeenCalled()
    expect(wrapper.find('.date-picker-stub').exists()).toBe(false)
    expect(wrapper.text()).toContain('2026-09-01 ~ 2026-09-10')
  })

  it('清除筛选：清空区间、关闭面板并只抛出 dateFilterClear', async () => {
    const { wrapper, onDateFilterChange, onDateFilterClear } = mountPanel({ startDate: '2026-09-01', endDate: '2026-09-10' })
    expect(wrapper.text()).toContain('2026-09-01 ~ 2026-09-10')
    await click('清除日期筛选')

    expect(onDateFilterClear).toHaveBeenCalledTimes(1)
    expect(onDateFilterChange).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('2026-09-01 ~ 2026-09-10')
  })

  it('外部传入日期同步到面板本地值，清除后恢复空区间', async () => {
    const { wrapper, onDateFilterClear } = mountPanel()
    await wrapper.setProps({ startDate: '2026-09-02', endDate: '2026-09-12' })
    await click('日期筛选')
    expect(datePicker(wrapper).find('.date-picker-stub').attributes('data-model-value')).toBe(JSON.stringify(['2026-09-02', '2026-09-12']))
    await click('清除筛选')
    await click('日期筛选')
    expect(datePicker(wrapper).find('.date-picker-stub').attributes('data-model-value')).toBe('null')
    expect(onDateFilterClear).toHaveBeenCalledTimes(1)
  })
})
