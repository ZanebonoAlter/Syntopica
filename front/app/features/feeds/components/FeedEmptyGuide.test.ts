import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AppButton from '~/components/ui/AppButton.vue'

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

import FeedEmptyGuide from './FeedEmptyGuide.vue'

function mountGuide() {
  const onAdd = vi.fn()
  const wrapper = mount(FeedEmptyGuide, {
    attachTo: document.body,
    attrs: { onAdd },
    global: { components: { AppButton } },
  })
  return { wrapper, onAdd }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('FeedEmptyGuide API', () => {
  it('挂载显示引导文案与添加操作', () => {
    const { wrapper } = mountGuide()
    expect(wrapper.text()).toContain('添加你的第一个 RSS 源')
    expect(wrapper.text()).toContain('订阅博客、新闻或任意 RSS 地址')
    const add = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
      .find((el) => el.textContent?.trim() === '添加 RSS 源')
    expect(add).toBeTruthy()
    expect(add!.disabled).toBe(false)
  })

  it('点击后仍保留引导空态，不自行跳转或关闭', async () => {
    const { wrapper, onAdd } = mountGuide()
    const add = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
      .find((el) => el.textContent?.trim() === '添加 RSS 源')!
    add.click()
    await Promise.resolve()
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('添加你的第一个 RSS 源')
    expect(document.body.querySelectorAll('button')).toHaveLength(1)
  })
})
