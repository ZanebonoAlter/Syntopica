import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('@iconify/vue', () => ({
  Icon: { template: '<span aria-hidden="true" />' },
}))

vi.mock('~/components/ui/AppButton.vue', () => ({
  default: {
    props: ['disabled'],
    template: '<button :disabled="disabled"><slot /></button>',
  },
}))

import RowStatusPopover from './RowStatusPopover.vue'

const lines = [
  { label: '抓取', value: '失败', tone: 'danger' as const },
  { label: '总结', value: '未开始', tone: 'neutral' as const },
  { label: '标签', value: '已标记 4', tone: 'success' as const },
]

function mountPopover(props: Record<string, unknown> = {}) {
  const onClose = vi.fn()
  const wrapper = mount(RowStatusPopover, {
    attachTo: document.body,
    props: { lines, ...props },
    attrs: { onClose },
  })
  return { wrapper, onClose }
}

function dialog(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('[role="dialog"]')
  expect(el).toBeTruthy()
  return el!
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('RowStatusPopover API', () => {
  it('挂载后显示处理详情标题、每条状态行，关闭按钮可点击', async () => {
    const { onClose } = mountPopover()
    const el = dialog()
    expect(el.getAttribute('aria-label')).toBe('处理详情')
    expect(el.textContent).toContain('处理详情')
    for (const line of lines) {
      expect(el.textContent).toContain(line.label)
      expect(el.textContent).toContain(line.value)
    }
    const close = el.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!
    expect(close).toBeTruthy()
    close.click()
    await Promise.resolve()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('失败原因与补充说明可见，失败标题覆盖默认标题', () => {
    mountPopover({ title: '抓取失败', titleTone: 'error', error: 'HTTP 503 upstream unavailable', hint: '请稍后重试' })
    const text = dialog().textContent
    expect(text).toContain('抓取失败')
    expect(text).not.toContain('处理详情')
    expect(text).toContain('HTTP 503 upstream unavailable')
    expect(text).toContain('请稍后重试')
  })

  it('无状态行时只显示标题与关闭操作，不伪造状态', () => {
    mountPopover({ lines: [] })
    const text = dialog().textContent ?? ''
    expect(text).toContain('处理详情')
    expect(text).not.toContain('抓取')
    expect(text).not.toContain('总结')
    expect(text).not.toContain('标签')
  })
})
