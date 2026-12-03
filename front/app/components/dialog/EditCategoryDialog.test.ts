import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

import AppButton from '~/components/ui/AppButton.vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import AppInput from '~/components/ui/AppInput.vue'

import EditCategoryDialog from './EditCategoryDialog.vue'

const apiStore = { updateCategory: vi.fn() }
vi.stubGlobal('useApiStore', () => apiStore)

const category = {
  id: '12',
  name: '技术博客',
  icon: 'mdi:folder',
  color: '#3b6b87',
  description: '原描述',
  slug: 'tech-blog',
  feedCount: 0,
}

function mountDialog() {
  const onClose = vi.fn()
  const onUpdated = vi.fn()
  const wrapper = mount(EditCategoryDialog, {
    attachTo: document.body,
    props: { category },
    attrs: { onClose, onUpdated },
    global: { components: { AppButton, AppDialog, AppInput } },
  })
  return { wrapper, onClose, onUpdated }
}

function button(label: string): HTMLButtonElement {
  const el = [...document.body.querySelectorAll<HTMLButtonElement>('button')]
    .find((item) => item.textContent?.trim() === label)
  expect(el, `button ${label}`).toBeTruthy()
  return el!
}

async function setName(value: string): Promise<void> {
  const input = document.body.querySelector<HTMLInputElement>('input[type="text"]')!
  input.value = value
  await input.dispatchEvent(new Event('input'))
  await nextTick()
}

beforeEach(() => {
  apiStore.updateCategory.mockResolvedValue({ success: true })
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('EditCategoryDialog API', () => {
  it('打开显示现有名称，取消与 Escape 均只发出 close', async () => {
    const { onClose, onUpdated } = mountDialog()
    expect(document.body.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('技术博客')
    expect(button('保存更改').disabled).toBe(false)
    button('取消').click()
    await nextTick()
    expect(onClose).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(apiStore.updateCategory).not.toHaveBeenCalled()
  })

  it('名称为空时保存禁用，重新输入后恢复', async () => {
    mountDialog()
    await setName('   ')
    expect(button('保存更改').disabled).toBe(false)
    await setName('')
    expect(button('保存更改').disabled).toBe(true)
    await setName('新分类')
    expect(button('保存更改').disabled).toBe(false)
  })

  it('保存传递原分类 id 与修改字段，成功依次发出 updated/close', async () => {
    let resolveUpdate!: (value: { success: boolean }) => void
    apiStore.updateCategory.mockReturnValue(new Promise((resolve) => { resolveUpdate = resolve }))
    const { onClose, onUpdated } = mountDialog()
    await setName('新分类')
    const description = document.body.querySelector('textarea')!
    description.value = '新描述'
    await description.dispatchEvent(new Event('input'))
    await nextTick()
    button('保存更改').click()
    await flushPromises()
    expect(apiStore.updateCategory).toHaveBeenCalledWith('12', {
      name: '新分类', icon: 'mdi:folder', color: '#3b6b87', description: '新描述',
    })
    expect(button('保存中...').disabled).toBe(true)
    expect(onUpdated).not.toHaveBeenCalled()
    resolveUpdate({ success: true })
    await flushPromises()
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('保存失败显示错误、不关闭弹窗，允许重试', async () => {
    apiStore.updateCategory.mockResolvedValueOnce({ success: false, error: '分类名称已存在' })
    const { onClose, onUpdated } = mountDialog()
    button('保存更改').click()
    await flushPromises()
    expect(document.body.textContent).toContain('分类名称已存在')
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(button('保存更改').disabled).toBe(false)
    button('保存更改').click()
    await flushPromises()
    expect(apiStore.updateCategory).toHaveBeenCalledTimes(2)
    expect(onUpdated).toHaveBeenCalledTimes(1)
  })
})
