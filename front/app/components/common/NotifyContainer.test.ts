import { mount, enableAutoUnmount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import AppDialog from '~/components/ui/AppDialog.vue'
import { useNotify } from '~/composables/useNotify'
import NotifyContainer from './NotifyContainer.vue'

vi.mock('@iconify/vue', () => ({ Icon: () => null }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

it('已有通知时打开模态框，新通知仍在弹窗内重新进入 top layer', async () => {
  const notify = useNotify()
  mount(NotifyContainer, { attachTo: document.body })
  notify.success('第一条')
  await nextTick()
  const container = document.body.querySelector<HTMLElement>('[popover="manual"]')!
  const show = vi.spyOn(container, 'showPopover')
  const hide = vi.spyOn(container, 'hidePopover')
  const modal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
  const wrapper = mount(AppDialog, { props: { modelValue: true }, attachTo: document.body })
  await nextTick()
  expect(document.querySelector('dialog[open]')?.contains(container)).toBe(true)
  expect(modal).toHaveBeenCalledBefore(show)
  show.mockClear()
  hide.mockClear()
  notify.error('日报生成失败')
  await nextTick()
  expect(container.textContent).toContain('日报生成失败')
  expect(hide).toHaveBeenCalledBefore(show)
  await wrapper.setProps({ modelValue: false })
  await nextTick()
  expect(container.parentElement).toBe(document.body)
})
