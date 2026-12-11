import { defineComponent, h, nextTick } from 'vue'
import { Tooltip } from 'reka-ui/namespaced'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import AppTooltip from './AppTooltip.vue'
import { Z_INDEX } from '~/components/ui/layout-contract'

const UTooltipStub = defineComponent({
  props: {
    text: String,
    disabled: Boolean,
    placement: String,
    delayDuration: Number,
    content: Object,
    ui: Object,
  },
  setup(props, { slots, attrs }) {
    return () => h(Tooltip.Provider, { delayDuration: props.delayDuration }, {
      default: () => h(Tooltip.Root, {
        delayDuration: props.delayDuration,
        disabled: props.disabled || (!props.text && !slots.content),
      }, {
        default: () => [
          h(Tooltip.Trigger, { asChild: true, ...attrs }, { default: slots.default }),
          h(Tooltip.Portal, {}, {
            default: () => h(Tooltip.Content, { ...props.content, 'data-testid': 'tooltip-content' }, {
              default: () => (slots.content ? slots.content() : props.text),
            }),
          }),
        ],
      }),
    })
  },
})

let wrapper: ReturnType<typeof mount> | undefined

function mountTooltip(props: Record<string, unknown> = {}) {
  wrapper = mount(AppTooltip, {
    props: { content: '提示内容', delay: 0, ...props },
    attrs: { 'data-testid': 'tooltip-trigger' },
    slots: { default: '<button aria-label="关闭">关闭</button>' },
    attachTo: document.body,
    global: { components: { UTooltip: UTooltipStub } },
  })
  return wrapper
}

async function openTooltip() {
  const trigger = wrapper!.get('button').element as HTMLElement
  trigger.focus()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('AppTooltip', () => {
  it('multiline 走 content 插槽而不是 text prop（绕开 Nuxt UI 内层 truncate）', async () => {
    mountTooltip({ content: '打标引擎\n排队 13 · 失败 13', multiline: true })
    await openTooltip()
    const content = document.body.querySelector('[data-testid="tooltip-content"]')
    expect(content?.textContent).toContain('打标引擎')
    expect(content?.querySelector('.whitespace-pre-line')).not.toBeNull()
  })
  it('聚焦打开提示，保留 content / placement / delay API', async () => {
    mountTooltip({ placement: 'bottom' })
    expect(wrapper!.findComponent(UTooltipStub).props()).toMatchObject({
      text: '提示内容',
      placement: 'bottom',
      delayDuration: 0,
    })
    await openTooltip()
    expect(document.body.querySelector('[data-testid="tooltip-content"]')?.textContent).toContain('提示内容')
    expect(wrapper!.find('button').attributes('data-testid')).toBe('tooltip-trigger')
  })

  it('Esc 关闭且焦点留在触发控件', async () => {
    mountTooltip()
    await openTooltip()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.querySelector('[data-testid="tooltip-content"]')).toBeNull()
    expect(document.activeElement).toBe(wrapper!.get('button').element)
  })

  it('点外部关闭', async () => {
    mountTooltip()
    await openTooltip()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.querySelector('[data-testid="tooltip-content"]')).toBeNull()
  })

  it('内容与 reka popper wrapper 均取 toast 层级', async () => {
    mountTooltip()
    await openTooltip()
    const content = document.body.querySelector('[data-testid="tooltip-content"]') as HTMLElement
    const popper = content.closest('[data-reka-popper-content-wrapper]') as HTMLElement
    expect(content.style.zIndex).toBe(String(Z_INDEX.toast))
    expect(popper.style.zIndex).toBe(String(Z_INDEX.toast))
  })

  it('disabled 或空内容不打开', async () => {
    mountTooltip({ disabled: true })
    await openTooltip()
    expect(document.body.querySelector('[data-testid="tooltip-content"]')).toBeNull()
    wrapper!.unmount()
    mountTooltip({ content: '' })
    await openTooltip()
    expect(document.body.querySelector('[data-testid="tooltip-content"]')).toBeNull()
  })
})
