import { defineComponent, h, nextTick, ref } from 'vue'
import { HoverCard, Popover } from 'reka-ui/namespaced'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import AppPopover from './AppPopover.vue'
import { nestedOverlayZ, Z_INDEX } from './layout-contract'

// 只替换 Nuxt UI 外壳；交互与焦点仍由真实 reka Primitive 执行。
const UPopoverStub = defineComponent({
  props: {
    open: Boolean,
    mode: { type: String, default: 'click' },
    content: Object,
    ui: Object,
    openDelay: { type: Number, default: 0 },
    closeDelay: { type: Number, default: 0 },
  },
  emits: ['update:open'],
  setup(props, { slots, emit }) {
    return () => {
      const Root = props.mode === 'hover' ? HoverCard.Root : Popover.Root
      const Trigger = props.mode === 'hover' ? HoverCard.Trigger : Popover.Trigger
      const Content = props.mode === 'hover' ? HoverCard.Content : Popover.Content
      return h(Root, {
        open: props.open,
        openDelay: props.openDelay,
        closeDelay: props.closeDelay,
        'onUpdate:open': (value: boolean) => emit('update:open', value),
      }, {
        default: () => [
          h(Trigger, { asChild: true }, { default: slots.default }),
          h(Popover.Portal, {}, {
            default: () => h(Content, {
              ...props.content,
              'data-testid': 'popover-content',
              // happy-dom 不执行浏览器式焦点移入，避免自动聚焦被误判为 focus-outside。
              onFocusOutside: (event: Event) => event.preventDefault(),
            }, {
              default: slots.content,
            }),
          }),
        ],
      })
    }
  },
})

let wrapper: ReturnType<typeof mount> | undefined

function mountPopover(hostZ?: number, mode: 'click' | 'hover' = 'click') {
  const Host = defineComponent({
    setup() {
      const open = ref(false)
      return () => h(AppPopover, {
        open: open.value,
        hostZ,
        mode,
        'onUpdate:open': (value: boolean) => { open.value = value },
      }, {
        default: () => h('button', { 'aria-label': '触发器', 'data-testid': 'trigger' }, '打开'),
        content: () => h('div', '面板内容'),
      })
    },
  })
  wrapper = mount(Host, {
    attachTo: document.body,
    global: { components: { UPopover: UPopoverStub } },
  })
  return wrapper
}

async function openPopover() {
  await wrapper!.get('[data-testid="trigger"]').trigger('click')
  await nextTick()
  await nextTick()
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('AppPopover', () => {
  it('点击打开，再点触发控件关闭', async () => {
    mountPopover()
    await openPopover()
    expect(document.body.textContent).toContain('面板内容')
    await openPopover()
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    expect(document.body.textContent).not.toContain('面板内容')
  })

  it('hover 模式沿用 reka HoverCard 打开与关闭', async () => {
    mountPopover(undefined, 'hover')
    await wrapper!.get('[data-testid="trigger"]').trigger('pointerenter', { pointerType: 'mouse' })
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.textContent).toContain('面板内容')
    await wrapper!.get('[data-testid="trigger"]').trigger('focus')
    await wrapper!.get('[data-testid="trigger"]').trigger('blur')
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 10))
    await nextTick()
    expect(document.body.textContent).not.toContain('面板内容')
  })

  it('Esc 关闭并把焦点还给触发控件', async () => {
    mountPopover()
    await openPopover()
    ;(wrapper!.get('[data-testid="trigger"]').element as HTMLElement).focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(document.body.textContent).not.toContain('面板内容')
    expect(document.activeElement).toBe(wrapper!.get('[data-testid="trigger"]').element)
  })

  it('点外部关闭', async () => {
    mountPopover()
    await openPopover()
    await new Promise(resolve => setTimeout(resolve, 0))
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    expect(document.body.textContent).not.toContain('面板内容')
  })

  it.each([
    [undefined, Z_INDEX.popover],
    [Z_INDEX.dialog, nestedOverlayZ(Z_INDEX.dialog)],
    [Z_INDEX.readingDialog, nestedOverlayZ(Z_INDEX.readingDialog)],
  ])('hostZ=%s 将最终内容层级绑为 %s', async (hostZ, expected) => {
    mountPopover(hostZ)
    await openPopover()
    const content = document.body.querySelector('[data-testid="popover-content"]') as HTMLElement
    const popper = content.closest('[data-reka-popper-content-wrapper]') as HTMLElement
    expect(content.style.zIndex).toBe(String(expected))
    expect(popper.style.zIndex).toBe(String(expected))
    expect(expected).toBeLessThanOrEqual(Z_INDEX.toast)
  })

  it('aria-label / data-testid 落到触发器而非额外包裹层', () => {
    const wrapper = mount(AppPopover, {
      attrs: { 'aria-label': '状态', 'data-testid': 'outer' },
      slots: { default: '<button>触发</button>', content: '<p>内容</p>' },
      global: { components: { UPopover: UPopoverStub } },
    })
    expect(wrapper.find('button').attributes('aria-label')).toBe('状态')
    expect(wrapper.find('button').attributes('data-testid')).toBe('outer')
    expect(wrapper.findComponent(UPopoverStub).exists()).toBe(true)
  })

  it('disabled 禁用触发控件且不打开', async () => {
    const wrapper = mount(AppPopover, {
      props: { disabled: true },
      slots: { default: '<button>触发</button>', content: '<p>内容</p>' },
      global: { components: { UPopover: UPopoverStub } },
    })
    expect(wrapper.find('button').attributes('disabled')).toBeDefined()
    await wrapper.find('button').trigger('click')
    expect(wrapper.text()).not.toContain('内容')
  })
})
