import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'
import { usePortal } from '@nuxt/ui/composables/usePortal'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import AppDialog from './AppDialog.vue'
import { effectiveDialogWidth, Z_INDEX } from './layout-contract'

/**
 * 布局契约单元锚点（standard/frontend/layout.md「弹窗拒绝随手宽度」）：
 * 结构与行为（Teleport 渲染/Escape/overlay/close/size 档）在此锁定；
 * 92vw 视觉行为由 effectiveDialogWidth 数值边界断言，截图构图留给验收分流。
 */

function mountDialog(props: Record<string, unknown> = {}) {
  return mount(AppDialog, {
    props: { modelValue: true, ...props },
    attachTo: document.body,
  })
}

function dialogEl(): HTMLDialogElement {
  return document.body.querySelector('dialog.app-dialog') as HTMLDialogElement
}

function overlayEl(): HTMLElement {
  return document.body.querySelector('.app-dialog-overlay') as HTMLElement
}

enableAutoUnmount(afterEach)

afterEach(() => {
  document.body.innerHTML = ''
})

describe('AppDialog 尺寸档', () => {
  it.each([
    ['sm', '420px'],
    ['md', '560px'],
    ['lg', '760px'],
    ['xl', '1040px'],
  ] as const)('size=%s → is-sized + --dialog-w=%s（宽度 min(var, 92vw) 由样式表统一约束）', (size, px) => {
    mountDialog({ size })
    const el = dialogEl()
    expect(el.classList.contains('is-sized')).toBe(true)
    expect(el.style.getPropertyValue('--dialog-w')).toBe(px)
    // 不走旧自由宽度通道
    expect(el.style.maxWidth).toBe('')
  })

  it('旧 width prop 渲染兼容：仍按 maxWidth 生效且不进尺寸档样式', () => {
    mountDialog({ width: '672px' })
    const el = dialogEl()
    expect(el.style.maxWidth).toBe('672px')
    expect(el.classList.contains('is-sized')).toBe(false)
  })

  it('size 优先于旧 width（同时传时走尺寸档）', () => {
    mountDialog({ size: 'md', width: '672px' })
    const el = dialogEl()
    expect(el.classList.contains('is-sized')).toBe(true)
    expect(el.style.getPropertyValue('--dialog-w')).toBe('560px')
    expect(el.style.maxWidth).toBe('')
  })
})

describe('AppDialog 浮层层级（浮层层级契约）', () => {
  it('弹窗内的 Nuxt UI 浮层挂到当前 dialog，避免被原生模态层隔离', async () => {
    const probe = {
      setup() {
        const portal = usePortal(ref(true))
        return () => h('span', portal.value.to === dialogEl() ? 'inside' : 'outside')
      },
    }
    mount(AppDialog, {
      props: { modelValue: true },
      slots: { default: () => h(probe) },
      attachTo: document.body,
    })
    await nextTick()
    expect(dialogEl().textContent).toContain('inside')
  })

  it('默认遮罩层级取基础档 Z_INDEX.dialog（1000）', () => {
    mountDialog()
    expect(overlayEl().style.zIndex).toBe(String(Z_INDEX.dialog))
  })

  it('显式传 z-index 时按传入值渲染（高于基础档的宿主用法）', () => {
    mountDialog({ zIndex: Z_INDEX.readingDialog })
    expect(overlayEl().style.zIndex).toBe(String(Z_INDEX.readingDialog))
  })
})

describe('AppDialog 语义 opt-in（R38）', () => {
  it('默认使用原生语义，不额外设置 role、aria-modal 或 tabindex', () => {
    mountDialog({ title: '旧弹窗' })
    const el = dialogEl()
    expect(el.getAttribute('role')).toBeNull()
    expect(el.getAttribute('aria-modal')).toBeNull()
    expect(el.getAttribute('tabindex')).toBeNull()
  })

  it('semanticDialog=true：role=dialog/aria-modal/label 在 dialog 本体，初始焦点进入', async () => {
    mountDialog({ semanticDialog: true, dialogLabel: '站内原文阅读', title: '文章预览' })
    await nextTick()
    const el = dialogEl()
    expect(el.getAttribute('role')).toBe('dialog')
    expect(el.getAttribute('aria-modal')).toBe('true')
    expect(el.getAttribute('aria-label')).toBe('站内原文阅读')
    expect(el.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(el)
  })
})

describe('AppDialog 关闭行为', () => {
  it('跟随 modelValue 打开和关闭原生模态框', async () => {
    const wrapper = mountDialog({ modelValue: false })
    await wrapper.setProps({ modelValue: true })
    const dialog = dialogEl()
    expect(dialog.open).toBe(true)
    await wrapper.setProps({ modelValue: false })
    expect(dialog.open).toBe(false)
  })

  it('真实 Transition 退场期间保持 open，移除后关闭并归还焦点', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const wrapper = mount(AppDialog, {
      props: { modelValue: true, semanticDialog: true },
      global: { stubs: { transition: false } },
      attachTo: document.body,
    })
    const dialog = dialogEl()
    await wrapper.setProps({ modelValue: false })
    expect(dialog.classList.contains('dialog-leave-active')).toBe(true)
    expect(dialog.open).toBe(true)
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false))
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('挂载弹窗前因禁用失焦，仍能找到本轮更新的触发按钮', async () => {
    const wrapper = mountDialog({ modelValue: false, semanticDialog: true })
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const opening = wrapper.setProps({ modelValue: true })
    trigger.disabled = true
    trigger.blur()
    await opening
    trigger.disabled = false
    await wrapper.setProps({ modelValue: false })
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('关闭时触发按钮仍禁用，下一 tick 恢复可用后再归还焦点', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const wrapper = mountDialog({ semanticDialog: true })
    trigger.disabled = true
    dialogEl().dispatchEvent(new Event('cancel', { cancelable: true }))
    await wrapper.setProps({ modelValue: false })
    expect(document.activeElement).not.toBe(trigger)
    await nextTick()
    trigger.disabled = false
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  it('冒泡 Esc 只关闭最上层，后续 cancel 不重复通知，关闭后归还焦点', async () => {
    const host = mountDialog({ title: '宿主' })
    const trigger = dialogEl().querySelector('button')!
    trigger.focus()
    const nested = mountDialog({ semanticDialog: true })
    const dialog = document.querySelectorAll('dialog')[1]!
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    dialog.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    expect(nested.emitted('update:modelValue')).toEqual([[false]])
    expect(host.emitted('update:modelValue')).toBeUndefined()
    await nested.setProps({ modelValue: false })
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('内层已消费的 Esc 不关闭弹窗', () => {
    const wrapper = mountDialog({ title: '宿主' })
    const child = dialogEl().querySelector('button')!
    child.addEventListener('keydown', event => event.stopPropagation(), { once: true })
    child.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('Escape 触发 update:modelValue(false)（初始即打开也能生效）', async () => {
    const wrapper = mountDialog()
    const cancel = new Event('cancel', { cancelable: true })
    dialogEl().dispatchEvent(cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(dialogEl().open).toBe(true)
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([false])
  })

  it('closeOnEscape=false 时 Escape 不关闭', () => {
    const wrapper = mountDialog({ closeOnEscape: false })
    const cancel = new Event('cancel', { cancelable: true })
    dialogEl().dispatchEvent(cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
  })

  it('点击 overlay 关闭；closeOnOverlay=false 时不关闭', async () => {
    const a = mountDialog()
    await overlayEl().click()
    expect(a.emitted('update:modelValue')?.[0]).toEqual([false])

    document.body.innerHTML = ''
    const b = mountDialog({ closeOnOverlay: false })
    await overlayEl().click()
    expect(b.emitted('update:modelValue')).toBeFalsy()
  })

  it('close 按钮触发关闭；showClose=false 不渲染按钮', async () => {
    const a = mountDialog({ title: 'T' })
    const btn = document.body.querySelector('.app-dialog__close') as HTMLButtonElement
    expect(btn).toBeTruthy()
    await btn.click()
    expect(a.emitted('update:modelValue')?.[0]).toEqual([false])

    document.body.innerHTML = ''
    mountDialog({ showClose: false })
    expect(document.body.querySelector('.app-dialog__close')).toBeNull()
  })
})

describe('弹窗 92vw 边界值（effectiveDialogWidth）', () => {
  it('窄于档位：受 92vw 限制（无横向溢出）', () => {
    expect(effectiveDialogWidth(400, 'md')).toBe(Math.floor(0.92 * 400)) // 368 < 560
    expect(effectiveDialogWidth(456, 'sm')).toBe(Math.floor(0.92 * 456)) // 419 < 420
  })

  it('恰达档位边界：92vw 首次覆盖档位值', () => {
    // sm=420：92vw ≥ 420 的最小整数视口是 ceil(420/0.92)=457
    expect(effectiveDialogWidth(457, 'sm')).toBe(420)
  })

  it('宽于档位：取档位宽度（1440/1920 下四档均不超上限）', () => {
    for (const size of ['sm', 'md', 'lg', 'xl'] as const) {
      expect(effectiveDialogWidth(1440, size)).toBeLessThanOrEqual(Math.floor(0.92 * 1440))
      expect(effectiveDialogWidth(1920, size)).toBeLessThanOrEqual(Math.floor(0.92 * 1920))
    }
    expect(effectiveDialogWidth(1920, 'xl')).toBe(1040)
  })
})
