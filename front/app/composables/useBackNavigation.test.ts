import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'

/**
 * 返回键判据（rework-home-map-content-first 1.6）：有来源回上一处，无来源回各自默认家。
 * 判据源是 vue-router 的 `history.state.back`——这里按它真会出现的三种取值验边界：
 * 上一处 fullPath / 空（直接打开、外链、新标签页）/ 非字符串（历史状态被写坏）。
 */

const router = vi.hoisted(() => ({
  back: vi.fn(),
  push: vi.fn(),
  options: { history: { state: {} as { back?: unknown } } },
}))

vi.mock('vue-router', () => ({ useRouter: () => router }))

import { useBackNavigation } from './useBackNavigation'

type BackApi = ReturnType<typeof useBackNavigation>

function mountBack(defaultHome: string) {
  const holder: { api?: BackApi } = {}
  const Comp = defineComponent({
    setup() {
      holder.api = useBackNavigation(defaultHome)
      return () => h('a', { href: holder.api!.href.value, onClick: holder.api!.goBack })
    },
  })
  const wrapper = mount(Comp)
  return { wrapper, nav: holder.api! }
}

beforeEach(() => {
  router.back.mockReset()
  router.push.mockReset()
  router.options.history.state = {}
})

describe('useBackNavigation - 有来源回上一处', () => {
  it('history.state.back 有值时 href 指向上一处，点击走 router.back()', async () => {
    router.options.history.state = { back: '/tags/1974?lane=3' }
    const { wrapper, nav } = mountBack('/tags')
    // 挂载后读历史 → 触发一次重渲染，href 由默认家换成上一处
    await nextTick()

    expect(nav.hasSource.value).toBe(true)
    expect(nav.href.value).toBe('/tags/1974?lane=3')
    expect(wrapper.find('a').attributes('href')).toBe('/tags/1974?lane=3')

    await wrapper.find('a').trigger('click')
    expect(router.back).toHaveBeenCalledTimes(1)
    expect(router.push).not.toHaveBeenCalled()
  })
})

describe('useBackNavigation - 无来源回默认家', () => {
  it('直接打开（back 为空）时 href 是默认家，点击 push 默认家而不是 back', async () => {
    const { wrapper, nav } = mountBack('/search')

    expect(nav.hasSource.value).toBe(false)
    expect(nav.href.value).toBe('/search')

    await wrapper.find('a').trigger('click')
    expect(router.push).toHaveBeenCalledWith('/search')
    expect(router.back).not.toHaveBeenCalled()
  })

  it('back 不是字符串（历史状态异常）不当作来源', async () => {
    router.options.history.state = { back: null }
    const { nav } = mountBack('/discovery')

    expect(nav.hasSource.value).toBe(false)
    expect(nav.href.value).toBe('/discovery')
  })
})

describe('useBackNavigation - 原生链接行为', () => {
  it('带修饰键的点击（Ctrl / ⌘）交给浏览器开新标签，不自己导航', async () => {
    router.options.history.state = { back: '/tags' }
    const { wrapper } = mountBack('/search')
    await nextTick()

    await wrapper.find('a').trigger('click', { ctrlKey: true })
    expect(router.back).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })
})
