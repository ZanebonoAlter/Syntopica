import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

const feedsApi = { fetchFeed: vi.fn() }
vi.mock('~/api/feeds', () => ({ useFeedsApi: () => feedsApi }))

import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'

import AddFeedDialog from './AddFeedDialog.vue'

const apiStore = {
  categories: [{ id: 3, name: '技术' }],
  createFeed: vi.fn(),
}

vi.stubGlobal('useApiStore', () => apiStore)
vi.stubGlobal('useFeedsStore', () => ({ feeds: [] }))

function mountDialog() {
  const onClose = vi.fn()
  const onAdded = vi.fn()
  const wrapper = mount(AddFeedDialog, {
    attachTo: document.body,
    attrs: { onClose, onAdded },
    global: { components: { AppButton, AppDialog, AppInput } },
  })
  return { wrapper, onClose, onAdded }
}

function button(label: string): HTMLButtonElement {
  const el = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
    .find((item) => item.textContent?.trim() === label)
  expect(el, `button ${label}`).toBeTruthy()
  return el!
}

function urlInput(): HTMLInputElement {
  return document.body.querySelector<HTMLInputElement>('input[type="url"]')!
}

async function selectCategory(value: string): Promise<void> {
  const select = document.body.querySelector('select')!
  select.value = value
  await select.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

async function enterUrl(value = 'https://example.com/feed.xml'): Promise<void> {
  urlInput().value = value
  await urlInput().dispatchEvent(new Event('input'))
  await nextTick()
}

beforeEach(() => {
  apiStore.createFeed.mockResolvedValue({ success: true })
  feedsApi.fetchFeed.mockResolvedValue({ success: true, data: { title: '示例订阅源' } })
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('AddFeedDialog API', () => {
  it('打开时地址为空，预览与添加均禁用', async () => {
    mountDialog()
    expect(document.body.textContent).toContain('添加订阅源')
    expect(button('添加订阅源').disabled).toBe(true)
    const preview = urlInput().parentElement!.parentElement!.querySelector<HTMLButtonElement>('button')!
    expect(preview.disabled).toBe(true)
  })

  it('输入地址后启用操作，预览携带地址与分类', async () => {
    mountDialog()
    await enterUrl()
    expect(button('添加订阅源').disabled).toBe(false)
    await selectCategory('3')
    const preview = urlInput().parentElement!.parentElement!.querySelector<HTMLButtonElement>('button')!
    preview.click()
    await flushPromises()
    expect(feedsApi.fetchFeed).toHaveBeenCalledWith('https://example.com/feed.xml')
    expect(document.body.textContent).toContain('示例订阅源')
    expect(apiStore.createFeed).not.toHaveBeenCalled()
  })

  it('取消与 Escape 均只发出 close，不创建订阅源', async () => {
    const { onClose, onAdded } = mountDialog()
    button('取消').click()
    await nextTick()
    expect(onClose).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onAdded).not.toHaveBeenCalled()
    expect(apiStore.createFeed).not.toHaveBeenCalled()
  })

  it('添加提交传递地址与数值分类，成功依次发出 added/close', async () => {
    let resolveCreate!: (value: { success: boolean }) => void
    apiStore.createFeed.mockReturnValue(new Promise((resolve) => { resolveCreate = resolve }))
    const { onClose, onAdded } = mountDialog()
    await enterUrl()
    await selectCategory('3')
    button('添加订阅源').click()
    await flushPromises()
    expect(apiStore.createFeed).toHaveBeenCalledWith({ url: 'https://example.com/feed.xml', category_id: 3 })
    expect(button('添加中...').disabled).toBe(true)
    expect(onAdded).not.toHaveBeenCalled()

    resolveCreate({ success: true })
    await flushPromises()
    expect(onAdded).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('添加失败显示错误且不发出 added/close，可重试', async () => {
    apiStore.createFeed.mockResolvedValueOnce({ success: false, error: '订阅地址无效' })
    const { onClose, onAdded } = mountDialog()
    await enterUrl()
    button('添加订阅源').click()
    await flushPromises()
    expect(document.body.textContent).toContain('订阅地址无效')
    expect(onAdded).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(button('添加订阅源').disabled).toBe(false)
    button('添加订阅源').click()
    await flushPromises()
    expect(apiStore.createFeed).toHaveBeenCalledTimes(2)
    expect(onAdded).toHaveBeenCalledTimes(1)
  })
})
