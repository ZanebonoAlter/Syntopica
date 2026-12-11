import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { Article } from '~/types'
import type { SetupContext, VNode } from 'vue'

function isVNode(value: unknown): value is VNode {
  return !!value && typeof value === 'object' && 'type' in value
}

/**
 * ArticleStatusMenu（redesign-reading-pane task 2.2）：
 * 状态图标四态（语义同 reading-list-panel）、处理详情浮层开合（点开/再点/点外/Esc）、
 * ⋯ 菜单项按 feed 能力显隐、busy 禁用、双源切换控件条件渲染、emit 事件断言。
 *
 * emit 断言用 attrs 事件 spy——emitted() 捕获链在 vue3.5+VTU 组合下失效
 * （同 ArticleCardView.test.ts 已验证的口径，走真实 Vue 事件传播）。
 */

vi.mock('@iconify/vue', () => ({
  Icon: {
    name: 'Icon',
    inheritAttrs: true,
    props: ['icon'],
    template: '<span class="icon-stub" :data-icon="icon" aria-hidden="true" />',
  },
}))

vi.mock('~/components/ui/AppButton.vue', () => ({
  default: {
    props: { disabled: Boolean },
    template: '<button :disabled="disabled"><slot /></button>',
  },
}))

vi.mock('~/components/common/AppTooltip.vue', () => ({
  default: {
    setup(_: unknown, { slots }: SetupContext) {
      return () => slots.default?.()[0]
    },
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

vi.mock('~/components/ui/AppDropdownMenu.vue', async () => {
  const { cloneVNode, Fragment, h } = await import('vue')
  interface MenuItem {
    type?: string
    slot?: string
    label?: string
    disabled?: boolean
    onSelect?: () => void
  }
  interface MenuProps { open?: boolean; items: MenuItem[] }
  return {
    default: {
      props: ['open', 'items'],
      emits: ['update:open', 'select'],
      setup(props: MenuProps, { slots, emit }: SetupContext) {
        return () => {
          const node = slots.default?.()[0]
          const trigger = node?.type === Fragment
            ? (Array.isArray(node.children) ? node.children[0] : undefined)
            : node
          const content = props.open
            ? h('div', { class: 'menu-stub', role: 'menu' }, props.items.map((item, index) => {
              if (item.type === 'separator') return h('div', { key: index, role: 'separator' })
              // Nuxt UI dispatches labels and actions through item.slot || 'item'.
              const body = slots[item.slot || 'item']?.({ item, index }) ?? item.label
              if (item.type === 'label') return h('div', { key: index, 'data-slot': 'label' }, body)
              return h('button', {
                key: index,
                role: 'menuitem',
                disabled: item.disabled,
                onClick: (event: MouseEvent) => {
                  event.stopPropagation()
                  item.onSelect?.()
                  emit('select', item)
                  emit('update:open', false)
                },
              }, body)
            }))
            : null
          return [
            isVNode(trigger) ? cloneVNode(trigger, { onClick: () => emit('update:open', !props.open) }) : null,
            content,
          ]
        }
      },
    },
  }
})

import ArticleStatusMenu from './ArticleStatusMenu.vue'

function article(over: Partial<Article> = {}): Article {
  return {
    id: 'a1',
    feedId: 'f1',
    title: '测试文章标题',
    description: '',
    content: '<p>Original body</p>',
    firecrawlContent: '# Firecrawl body',
    link: '',
    pubDate: '2026-09-18T00:00:00Z',
    category: '',
    firecrawlStatus: 'completed',
    summaryStatus: 'complete',
    aiDetectionStatus: 'unknown',
    tagCount: 3,
    ...over,
  }
}

function baseProps(over: Record<string, unknown> = {}) {
  return {
    article: article(),
    showManualFirecrawlAction: true,
    showManualSummaryAction: true,
    showManualTaggingAction: true,
    actionBusy: false,
    manualFirecrawlLoading: false,
    manualSummaryLoading: false,
    manualTaggingLoading: false,
    manualTranslationLoading: false,
    manualFirecrawlLabel: '手动抓取全文',
    manualSummaryLabel: '手动生成总结',
    manualTaggingLabel: '手动打标签',
    manualActionError: null,
    taggingError: null,
    translationActionError: null,
    detailLines: ['抓取时间：2026-09-18 10:00', '总结时间：2026-09-18 10:05'],
    showTranslationDetail: false,
    showContentSourceToggle: false,
    activeContentSource: 'firecrawl',
    ...over,
  }
}

describe('ArticleStatusMenu', () => {
  it('renders the four pipeline states with matching icon shape and color', () => {
    const cases = [
      { over: { firecrawlStatus: 'pending', summaryStatus: 'incomplete' }, title: '处理状态：排队中', icon: 'mdi:clock-outline', color: 'var(--color-warning)' },
      { over: { firecrawlStatus: 'processing' }, title: '处理状态：进行中', icon: 'mdi:loading', color: 'var(--color-info)', spin: true },
      { over: { firecrawlStatus: 'failed' }, title: '处理状态：失败', icon: 'mdi:alert-circle', color: 'var(--color-error)' },
      { over: { firecrawlStatus: 'completed', summaryStatus: 'complete' }, title: '处理状态：完成', icon: 'mdi:check-circle', color: 'var(--color-text-muted)' },
    ] as const

    for (const c of cases) {
      const wrapper = mount(ArticleStatusMenu, { props: baseProps({ article: article({ ...c.over }) }) })
      const btn = wrapper.find('.status-btn')
      expect(btn.exists(), c.title).toBe(true)
      expect(btn.attributes('aria-label')).toBe(c.title)
      const icon = btn.find('.icon-stub')
      expect(icon.attributes('data-icon')).toBe(c.icon)
      expect(icon.attributes('style')).toContain(c.color)
      if ('spin' in c && c.spin) {
        expect(icon.classes()).toContain('animate-spin')
      } else {
        expect(icon.classes()).not.toContain('animate-spin')
      }
      wrapper.unmount()
    }
  })

  it('hides the status icon when there is no processing signal at all', () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({ firecrawlStatus: undefined, summaryStatus: undefined, tagCount: 0 }),
        showManualFirecrawlAction: false,
        showManualSummaryAction: false,
        detailLines: [],
      }),
    })
    expect(wrapper.find('.status-btn').exists()).toBe(false)
  })

  it('opens the detail popover with three rows and meta lines, closes on second click / outside / Esc', async () => {
    const wrapper = mount(ArticleStatusMenu, { props: baseProps() })

    await wrapper.find('.status-btn').trigger('click')
    const pop = wrapper.find('.asm-status-pop')
    expect(pop.exists()).toBe(true)
    expect(pop.text()).toContain('处理详情')
    expect(pop.text()).toContain('全文抓取')
    expect(pop.text()).toContain('AI 总结')
    expect(pop.text()).toContain('标签')
    expect(pop.text()).toContain('已标记 3')
    expect(pop.text()).toContain('抓取时间：2026-09-18 10:00')

    // 再点图标 → 关闭
    await wrapper.find('.status-btn').trigger('click')
    expect(wrapper.find('.asm-status-pop').exists()).toBe(false)

    // 点开 → 点外部 → 关闭
    await wrapper.find('.status-btn').trigger('click')
    expect(wrapper.find('.asm-status-pop').exists()).toBe(true)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.asm-status-pop').exists()).toBe(false)

    // 点开 → Esc → 关闭
    await wrapper.find('.status-btn').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.asm-status-pop').exists()).toBe(false)
  })

  it('shows the full error text in the popover when processing failed', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ article: article({ firecrawlStatus: 'failed', firecrawlError: '抓取超时：上游服务 504' }) }),
    })
    await wrapper.find('.status-btn').trigger('click')
    const pop = wrapper.find('.asm-status-pop')
    expect(pop.text()).toContain('抓取失败')
    expect(pop.find('.asm-error').text()).toContain('抓取超时：上游服务 504')
  })

  it('opens the ⋯ menu with items by capability and closes it via outside click', async () => {
    const wrapper = mount(ArticleStatusMenu, { props: baseProps() })
    const moreBtn = wrapper.find('[aria-label="更多操作"]')
    expect(moreBtn.exists()).toBe(true)

    await moreBtn.trigger('click')
    const menu = wrapper.find('[role="menu"]')
    expect(menu.exists()).toBe(true)
    expect(menu.text()).toContain('手动抓取全文')
    expect(menu.text()).toContain('手动生成总结')
    expect(menu.text()).toContain('手动打标签')
    // 无双源时切换控件不出现
    expect(menu.find('.asm-seg').exists()).toBe(false)

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  })

  it('always keeps the ⋯ menu available because manual translation is unconditional', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ showManualFirecrawlAction: false, showManualSummaryAction: false, showManualTaggingAction: false }),
    })
    const moreBtn = wrapper.get('[aria-label="更多操作"]')
    await moreBtn.trigger('click')
    expect(wrapper.get('[role="menu"]').text()).toContain('翻译本篇')
  })

  it('disables all manual items while a manual action is busy', async () => {
    const wrapper = mount(ArticleStatusMenu, { props: baseProps({ actionBusy: true }) })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const items = wrapper.findAll('.asm-menu-item')
    expect(items.length).toBe(4)
    for (const item of items) expect((item.element as HTMLElement).closest('button')?.disabled).toBe(true)
  })

  it('renders the source segmented control only when both sources exist, and emits source change', async () => {
    const onSourceChange = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ showContentSourceToggle: true, activeContentSource: 'original' }),
      attrs: { 'onUpdate:activeContentSource': onSourceChange },
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const seg = wrapper.find('.asm-seg')
    expect(seg.exists()).toBe(true)
    expect(seg.text()).toContain('原始内容')
    expect(seg.text()).toContain('Firecrawl 全文')

    const buttons = seg.findAll('button')
    await buttons[1]!.trigger('click')
    expect(onSourceChange).toHaveBeenCalledWith('firecrawl')
  })

  it('emits manual-firecrawl / manual-summary / manual-tagging / manual-translation on item click', async () => {
    const onFirecrawl = vi.fn()
    const onSummary = vi.fn()
    const onTagging = vi.fn()
    const onTranslation = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps(),
      attrs: { onManualFirecrawl: onFirecrawl, onManualSummary: onSummary, onManualTagging: onTagging, onManualTranslation: onTranslation },
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const items = wrapper.findAll('.asm-menu-item')

    await items[0]!.trigger('click')
    expect(onFirecrawl).toHaveBeenCalledTimes(1)
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const summaryItem = wrapper.findAll('.asm-menu-item')[1]!
    await summaryItem.trigger('click')
    expect(onSummary).toHaveBeenCalledTimes(1)
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const taggingItem = wrapper.findAll('.asm-menu-item')[2]!
    await taggingItem.trigger('click')
    expect(onTagging).toHaveBeenCalledTimes(1)
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const translationItem = wrapper.findAll('.asm-menu-item')[3]!
    await translationItem.trigger('click')
    expect(onTranslation).toHaveBeenCalledTimes(1)
  })

  it('shows inline manual action errors inside the menu popover', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ manualActionError: '手动抓取失败', taggingError: '提交标签任务失败' }),
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const errors = wrapper.findAll('.asm-menu-error')
    expect(errors.length).toBe(2)
    expect(errors[0]!.text()).toBe('手动抓取失败')
    expect(errors[1]!.text()).toBe('提交标签任务失败')
  })

  it('shows only one popover at a time (opening menu closes status popover)', async () => {
    const wrapper = mount(ArticleStatusMenu, { props: baseProps() })
    await wrapper.find('.status-btn').trigger('click')
    expect(wrapper.find('.asm-status-pop').exists()).toBe(true)

    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    expect(wrapper.find('.asm-status-pop').exists()).toBe(false)
    expect(wrapper.find('[role="menu"]').exists()).toBe(true)
  })

  // ===== 文章翻译（add-feed-auto-translate）=====

  it('「翻译本篇」与「重新翻译」进行中都禁用并显示转圈图标', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ article: article({ translationStatus: 'pending' }) }),
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')
    const item = wrapper.findAll('.asm-menu-item').find(item => item.text().includes('翻译本篇'))!
    expect(item.exists()).toBe(true)
    expect((item.element as HTMLElement).closest('button')?.disabled).toBe(true)
    expect(item.get('.icon-stub.animate-spin').attributes('data-icon')).toBe('mdi:loading')

    await wrapper.setProps({
      article: article({ translatedContent: '# 中文译文', translationStatus: 'complete' }),
      manualTranslationLoading: true,
    })
    const retranslate = wrapper.findAll('.asm-menu-item').find(item => item.text().includes('重新翻译'))!
    expect((retranslate.element as HTMLElement).closest('button')?.disabled).toBe(true)
    expect(retranslate.get('.icon-stub.animate-spin').attributes('data-icon')).toBe('mdi:loading')

    await wrapper.setProps({ manualTranslationLoading: false })
    expect((retranslate.element as HTMLElement).closest('button')?.disabled).toBe(false)
    expect(retranslate.find('.animate-spin').exists()).toBe(false)
  })

  it('翻译失败时以菜单内联错误样式显示原因，且「重新翻译」仍可点击', async () => {
    const onTranslation = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({
          translatedContent: '# 旧译文',
          translationStatus: 'failed',
          translationError: '模型超时',
        }),
      }),
      attrs: { onManualTranslation: onTranslation },
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')
    expect(wrapper.get('[data-slot="label"] .asm-menu-error').text()).toBe('模型超时')
    const retranslate = wrapper.findAll('.asm-menu-item').find(item => item.text().includes('重新翻译'))!
    expect((retranslate.element as HTMLElement).closest('button')?.disabled).toBe(false)
    await retranslate.trigger('click')
    expect(onTranslation).toHaveBeenCalledTimes(1)
  })

  it('手动翻译提交失败（如 409 无可翻译正文）在菜单内显示错误且可重试', async () => {
    const onTranslation = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ translationActionError: '没有可翻译的正文' }),
      attrs: { onManualTranslation: onTranslation },
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')
    expect(wrapper.get('[data-slot="label"] .asm-menu-error').text()).toBe('没有可翻译的正文')
    const item = wrapper.findAll('.asm-menu-item').find(item => item.text().includes('翻译本篇'))!
    expect((item.element as HTMLElement).closest('button')?.disabled).toBe(false)
    await item.trigger('click')
    expect(onTranslation).toHaveBeenCalledTimes(1)
  })

  it('「译文」源仅有有效译文时出现并默认选中，可切回原文', async () => {
    const onSourceChange = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({ translatedContent: '# 中文译文', translationStatus: 'complete' }),
        showContentSourceToggle: true,
        activeContentSource: 'translation',
      }),
      attrs: { 'onUpdate:activeContentSource': onSourceChange },
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')
    const seg = wrapper.get('[data-slot="label"] .asm-seg')
    expect(seg.findAll('button').map(button => button.text())).toEqual(['原始内容', 'Firecrawl 全文', '译文'])
    const translationButton = seg.findAll('button').find(button => button.text() === '译文')!
    expect(translationButton.classes()).toContain('asm-seg-on')
    expect(seg.findAll('[aria-pressed="true"]').map(button => button.text())).toEqual(['译文'])
    await seg.findAll('button').find(button => button.text() === '原始内容')!.trigger('click')
    expect(onSourceChange).toHaveBeenCalledWith('original')

    await wrapper.setProps({ article: article({ content: '', firecrawlContent: '', translatedContent: '# 中文译文' }) })
    expect(seg.findAll('button').map(button => button.text())).toEqual(['译文'])

    await wrapper.setProps({ article: article({ translatedContent: '   ', translationStatus: 'incomplete' }) })
    expect(seg.findAll('button').map(button => button.text())).toEqual(['原始内容', 'Firecrawl 全文'])
  })

  it('处理详情「翻译」行按需出现，显示状态、完成时间与失败原因，状态图标四态不变', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({
          translationStatus: 'complete',
          translatedAt: '2026-12-09T10:00:00+08:00',
        }),
        showTranslationDetail: true,
      }),
    })
    expect(wrapper.get('.status-btn').attributes('aria-label')).toBe('处理状态：完成')
    await wrapper.get('.status-btn').trigger('click')
    const pop = wrapper.get('.asm-status-pop')
    expect(pop.text()).toContain('翻译')
    expect(pop.text()).toContain('已翻译')
    expect(pop.text()).toContain('翻译时间：2026-12-09 10:00')

    await wrapper.setProps({
      article: article({ translationStatus: 'failed', translationError: '翻译服务不可用' }),
    })
    expect(wrapper.get('.asm-status-pop').text()).toContain('失败')
    expect(wrapper.get('.asm-status-pop').text()).toContain('翻译服务不可用')
    expect(wrapper.get('.status-btn').attributes('aria-label')).toBe('处理状态：完成')

    await wrapper.setProps({ showTranslationDetail: false, article: article({ translationStatus: 'incomplete' }) })
    expect(wrapper.get('.asm-status-pop').text()).not.toContain('翻译')
  })

  it('翻译在途（pending）时出现状态图标，可点开处理详情看到「翻译中」', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({ firecrawlStatus: undefined, summaryStatus: undefined, tagCount: 0, translationStatus: 'pending' }),
        showManualFirecrawlAction: false,
        showManualSummaryAction: false,
        showTranslationDetail: true,
        detailLines: [],
      }),
    })
    await wrapper.get('.status-btn').trigger('click')
    const pop = wrapper.get('.asm-status-pop')
    expect(pop.text()).toContain('翻译')
    expect(pop.text()).toContain('翻译中')
  })

  it('翻译完成不单独撑起状态图标（四态取值不因翻译变化）', () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({ firecrawlStatus: undefined, summaryStatus: undefined, tagCount: 0, translationStatus: 'complete' }),
        showManualFirecrawlAction: false,
        showManualSummaryAction: false,
        showTranslationDetail: true,
        detailLines: [],
      }),
    })
    expect(wrapper.find('.status-btn').exists()).toBe(false)
  })

  it('翻译未开始 + feed 开自动翻译：不因翻译出现状态图标，浮层「翻译」行仍按 showTranslationDetail 显示', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: article({ firecrawlStatus: undefined, summaryStatus: undefined, tagCount: 0, translationStatus: 'incomplete' }),
        showManualFirecrawlAction: false,
        showManualSummaryAction: false,
        showTranslationDetail: true,
        detailLines: [],
      }),
    })
    expect(wrapper.find('.status-btn').exists()).toBe(false)

    // 其它处理信号出现时图标照常出现，浮层里「翻译」行不受影响
    await wrapper.setProps({ article: article({ firecrawlStatus: 'completed', summaryStatus: 'complete', translationStatus: 'incomplete' }) })
    await wrapper.get('.status-btn').trigger('click')
    const pop = wrapper.get('.asm-status-pop')
    expect(pop.text()).toContain('翻译')
    expect(pop.text()).toContain('未翻译')
  })

  // ===== 人工标记疑似 AI（add-ai-generated-article-detection）=====

  it.each([
    ['unknown', '标记为疑似 AI 生成', '取消疑似 AI 标记', 'mdi:robot-outline', 'suspect'],
    ['suspect', '取消疑似 AI 标记', '标记为疑似 AI 生成', 'mdi:check-circle-outline', 'not_ai'],
    ['not_ai', '标记为疑似 AI 生成', '取消疑似 AI 标记', 'mdi:robot-outline', 'suspect'],
    [null, '标记为疑似 AI 生成', '取消疑似 AI 标记', 'mdi:robot-outline', 'suspect'],
  ] as const)('判定状态为 %s 时只显示「%s」', async (status, label, absentLabel, icon, result) => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({
        article: status === null ? null : article({ aiDetectionStatus: status }),
        showManualDetectionAction: true,
      }),
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')
    const menu = wrapper.get('[role="menu"]')
    expect(menu.text()).toContain(label)
    expect(menu.text()).not.toContain(absentLabel)

    // 模型判定入口在任何判定状态下都必须同时在（spec 三条状态 Scenario 的「AND」）
    const recheckItems = menu.findAll('.asm-menu-item').filter(item => item.text() === '判定是否AI生成')
    expect(recheckItems).toHaveLength(1)

    const action = menu.findAll('.asm-menu-item').find(item => item.text() === label)!
    expect(action.get('.icon-stub').attributes('data-icon')).toBe(icon)
    await action.trigger('click')
    expect(wrapper.emitted('manual-ai-detection')).toEqual([[result]])
    // 人工标记点击不得顺带触发模型重判
    expect(wrapper.emitted('recheck-ai-detection')).toBeUndefined()
  })

  it('同一挂载实例随判定状态写回即时换项（不靠重挂载）', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ article: article({ aiDetectionStatus: 'unknown' }), showManualDetectionAction: true }),
    })
    await wrapper.get('[aria-label="更多操作"]').trigger('click')

    const expectOnly = (present: string, absent: string) => {
      const menu = wrapper.get('[role="menu"]')
      expect(menu.text()).toContain(present)
      expect(menu.text()).not.toContain(absent)
    }

    expectOnly('标记为疑似 AI 生成', '取消疑似 AI 标记')

    // 人工标记成功 → 宿主把新判定状态写回同一条 article
    await wrapper.setProps({ article: article({ aiDetectionStatus: 'suspect' }) })
    expectOnly('取消疑似 AI 标记', '标记为疑似 AI 生成')

    await wrapper.setProps({ article: article({ aiDetectionStatus: 'not_ai' }) })
    expectOnly('标记为疑似 AI 生成', '取消疑似 AI 标记')
  })

  it('人工标记失败走菜单内联错误位（不弹窗、不做整页错误）', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ showManualDetectionAction: true, manualActionError: '标记失败：服务不可用' }),
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const errors = wrapper.findAll('.asm-menu-error')
    expect(errors.length).toBe(1)
    expect(errors[0]!.text()).toContain('标记失败：服务不可用')
  })

  it('人工标记项默认不出现（宿主显式开才渲染）', async () => {
    const wrapper = mount(ArticleStatusMenu, { props: baseProps() })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    expect(wrapper.find('[role="menu"]').text()).not.toContain('疑似 AI')
  })

  // ===== 显式重新判定（review R-6）=====

  it('显示「判定是否AI生成」，点击发出 recheck 事件', async () => {
    const onRecheck = vi.fn()
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ showManualDetectionAction: true }),
      attrs: { onRecheckAiDetection: onRecheck },
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const recheck = wrapper.findAll('.asm-menu-item').find(item => item.text() === '判定是否AI生成')!
    expect(recheck.get('.icon-stub').attributes('data-icon')).toBe('mdi:refresh')

    await recheck.trigger('click')
    expect(onRecheck).toHaveBeenCalledTimes(1)
    // 交给模型的入口不得顺带发人工标记事件
    expect(wrapper.emitted('manual-ai-detection')).toBeUndefined()
  })

  it('重判 pending 时按钮置灰（不重复入队）', async () => {
    const wrapper = mount(ArticleStatusMenu, {
      props: baseProps({ showManualDetectionAction: true, manualRecheckLoading: true }),
    })
    await wrapper.find('[aria-label="更多操作"]').trigger('click')
    const recheck = wrapper.findAll('.asm-menu-item').find(item => item.text() === '判定是否AI生成')!
    expect((recheck.element as HTMLElement).closest('button')?.disabled).toBe(true)
  })
})
