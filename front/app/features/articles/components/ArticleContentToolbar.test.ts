import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { SetupContext } from 'vue'

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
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

import ArticleContentToolbar from './ArticleContentToolbar.vue'

function mountToolbar(props: Record<string, unknown> = {}) {
  const listeners = {
    onToggleFavorite: vi.fn(),
    onToggleViewMode: vi.fn(),
    onToggleFullscreen: vi.fn(),
    onOpenOriginal: vi.fn(),
    onNavigatePrev: vi.fn(),
    onNavigateNext: vi.fn(),
  }
  const wrapper = mount(ArticleContentToolbar, {
    props: { feed: null, hasPrev: false, hasNext: false, showBackButton: false, showNavButtons: false, articleTitle: '测试文章', articleFavorite: false, viewMode: 'preview', ...props },
    attrs: listeners,
  })
  return { wrapper, ...listeners }
}

function button(name: string): HTMLButtonElement {
  const matches = [...wrapperRoot.querySelectorAll<HTMLButtonElement>('button')]
    .filter((el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent?.trim()) === name)
  expect(matches, `button named ${name}`).toHaveLength(1)
  return matches[0]!
}

let wrapperRoot: HTMLElement

async function click(name: string): Promise<void> {
  button(name).click()
  await Promise.resolve()
}

afterEach(() => {
  wrapperRoot.innerHTML = ''
})

describe('ArticleContentToolbar API', () => {
  it('默认只显示四个文章操作；导航与返回按钮按显隐条件渲染', async () => {
    const { wrapper } = mountToolbar()
    wrapperRoot = wrapper.element as HTMLElement
    expect(wrapper.text()).toContain('测试文章')
    for (const name of ['切换到内嵌网页', '收藏', '全屏', '在新窗口打开原文']) {
      expect(button(name)).toBeTruthy()
    }
    expect(wrapperRoot.querySelector('[title="上一篇文章"]')).toBeNull()
    expect(wrapperRoot.querySelector('[title="下一篇文章"]')).toBeNull()
    expect(wrapper.text()).not.toContain('退出全屏')

    await wrapper.setProps({ showNavButtons: true, showBackButton: true })
    expect(button('上一篇文章')).toBeTruthy()
    expect(button('下一篇文章')).toBeTruthy()
    expect(wrapper.findAll('button').some((el) => el.text() === '退出全屏')).toBe(true)
  })

  it('上一/下一篇请求分别发出导航事件，无相邻文章时禁用', async () => {
    const { wrapper, onNavigatePrev, onNavigateNext } = mountToolbar({ showNavButtons: true })
    wrapperRoot = wrapper.element as HTMLElement
    expect(button('上一篇文章').disabled).toBe(true)
    expect(button('下一篇文章').disabled).toBe(true)
    await click('上一篇文章')
    await click('下一篇文章')
    expect(onNavigatePrev).not.toHaveBeenCalled()
    expect(onNavigateNext).not.toHaveBeenCalled()

    await wrapper.setProps({ hasPrev: true, hasNext: true })
    expect(button('上一篇文章').disabled).toBe(false)
    expect(button('下一篇文章').disabled).toBe(false)
    await click('上一篇文章')
    await click('下一篇文章')
    expect(onNavigatePrev).toHaveBeenCalledTimes(1)
    expect(onNavigateNext).toHaveBeenCalledTimes(1)
  })

  it('视图/收藏/全屏/原文按钮各自只发出对应事件', async () => {
    const { wrapper, onToggleViewMode, onToggleFavorite, onToggleFullscreen, onOpenOriginal } = mountToolbar()
    wrapperRoot = wrapper.element as HTMLElement
    await click('切换到内嵌网页')
    await click('收藏')
    await click('全屏')
    await click('在新窗口打开原文')
    expect(onToggleViewMode).toHaveBeenCalledTimes(1)
    expect(onToggleFavorite).toHaveBeenCalledTimes(1)
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1)
    expect(onOpenOriginal).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ viewMode: 'iframe', articleFavorite: true, showBackButton: true })
    expect(button('切换到内容预览')).toBeTruthy()
    expect(button('取消收藏')).toBeTruthy()
    await click('切换到内容预览')
    await click('取消收藏')
    expect(onToggleViewMode).toHaveBeenCalledTimes(2)
    expect(onToggleFavorite).toHaveBeenCalledTimes(2)
  })
})
